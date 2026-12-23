"""Motore di esecuzione con hass finto, fuori da Home Assistant."""

import asyncio
import os
import sys
import unittest

import types
_pkg = types.ModuleType("habix_shortcuts")
_pkg.__path__ = [os.path.join(os.path.dirname(__file__), "..",
                              "custom_components", "habix_shortcuts")]
sys.modules.setdefault("habix_shortcuts", _pkg)

from habix_shortcuts.core import ShortcutError  # noqa: E402
from habix_shortcuts.manager import HabixShortcutsManager  # noqa: E402


class FakeState:
    def __init__(self, entity_id, state, attributes=None):
        self.entity_id = entity_id
        self.state = state
        self.attributes = {"friendly_name": entity_id.split(".")[1],
                           **(attributes or {})}


class FakeStates:
    def __init__(self, states):
        self._states = {}
        for eid, value in states.items():
            if isinstance(value, tuple):
                self._states[eid] = FakeState(eid, value[0], value[1])
            else:
                self._states[eid] = FakeState(eid, value)

    def get(self, entity_id):
        return self._states.get(entity_id)

    def async_all(self, domain=None):
        return list(self._states.values())

    def set(self, entity_id, state):
        self._states[entity_id].state = state


class FakeServices:
    """Applica l'effetto atteso, salvo entità in `broken`."""

    EFFECTS = {"turn_on": "on", "turn_off": "off", "open_cover": "open",
               "close_cover": "closed", "unlock": "unlocked",
               "lock": "locked", "alarm_disarm": "disarmed",
               "alarm_arm_away": "armed_away"}

    def __init__(self, states, broken=()):
        self.states = states
        self.broken = set(broken)
        self.calls = []

    async def async_call(self, domain, service, data=None, blocking=False,
                         context=None):
        self.calls.append((domain, service, data,
                           getattr(context, "user_id", None)))
        entity_id = (data or {}).get("entity_id")
        if entity_id in self.broken:
            return
        effect = self.EFFECTS.get(service)
        if effect and entity_id:
            self.states.set(entity_id, effect)


class FakeConfirm:
    def __init__(self):
        self.challenges = []
        self.notify_service = "mobile_app_telefono"

    def create_challenge(self, notify=None, **kwargs):
        kwargs["notify"] = notify
        self.challenges.append(kwargs)
        return {"challenge_id": f"ch{len(self.challenges)}", **kwargs}

    def notify_service_for_user(self, user_id):
        return self.notify_service


class FakeHass:
    def __init__(self, broken=()):
        self.states = FakeStates({
            "light.soggiorno": "off",
            "cover.basculante": "closed",
            "alarm_control_panel.casa": "armed_away",
            "binary_sensor.buio": "off",
        })
        self.services = FakeServices(self.states, broken)
        self.data = {"habix_confirm": FakeConfirm()}


async def settle(manager):
    for _ in range(500):
        pending = [t for t in manager._tasks
                    if t not in manager._expire_tasks.values()]
        if not pending:
            return
        await asyncio.gather(*pending, return_exceptions=True)
        await asyncio.sleep(0)


class EngineTest(unittest.IsolatedAsyncioTestCase):
    async def make(self, broken=()):
        hass = FakeHass(broken)
        manager = HabixShortcutsManager(hass)
        await manager.async_load()
        return hass, manager

    async def save(self, manager, steps, **over):
        payload = {"name": "Prova", "steps": steps, **over}
        return await manager.async_save_shortcut("marco", False, payload)

    async def test_plain_run_completes_with_context_user(self):
        hass, manager = await self.make()
        sc = await self.save(manager, [
            {"type": "action", "action": "turn_on",
             "entity_id": "light.soggiorno"}])
        run = await manager.async_start_run(sc["id"], "marco", False)
        await settle(manager)
        done = manager.get_run(run["run_id"], "marco", False)
        self.assertEqual(done["state"], "completed")
        self.assertEqual(done["steps"][0]["state"], "done")
        self.assertEqual(hass.services.calls[0][3], "marco")

    async def test_condition_skips_only_next_action(self):
        hass, manager = await self.make()
        sc = await self.save(manager, [
            {"type": "condition", "entity_id": "binary_sensor.buio",
             "operator": "is", "state": "on"},
            {"type": "action", "action": "turn_on",
             "entity_id": "light.soggiorno"},
        ])
        run = await manager.async_start_run(sc["id"], "marco", False)
        await settle(manager)
        done = manager.get_run(run["run_id"], "marco", False)
        self.assertEqual(done["state"], "completed")
        self.assertEqual(done["steps"][1]["state"], "skipped")
        self.assertEqual(hass.services.calls, [])

    async def test_sensitive_waits_for_fingerprint_then_runs(self):
        hass, manager = await self.make()
        sc = await self.save(manager, [
            {"type": "action", "action": "alarm_disarm",
             "entity_id": "alarm_control_panel.casa"},
            {"type": "action", "action": "open_cover",
             "entity_id": "cover.basculante"},
        ], user_ids=["elena"])
        run = await manager.async_start_run(
            sc["id"], "elena", False, device_id="tel-elena",
            notify=False, source="phone")
        self.assertEqual(run["state"], "awaiting_fingerprint")
        self.assertEqual(hass.services.calls, [])
        challenge = hass.data["habix_confirm"].challenges[0]
        self.assertFalse(challenge["notify"])
        self.assertEqual(challenge["action_id"], "habix_shortcuts.run")
        manager.handle_confirm_event({
            "action_id": "habix_shortcuts.run",
            "device_id": "tel-elena", "user_id": "elena",
            "auth_method": "device_credential",
            "data": challenge["data"],
        }, True)
        await settle(manager)
        done = manager.get_run(run["run_id"], "elena", False)
        self.assertEqual(done["state"], "completed")
        # Audit: metodo verificato da Habix Confirm, non dal client.
        self.assertEqual(done["auth_method"], "device_credential")
        self.assertEqual(manager.public_run(done)["auth_method"],
                         "device_credential")
        # Monouso: un secondo evento non riesegue niente.
        calls = len(hass.services.calls)
        manager.handle_confirm_event({
            "action_id": "habix_shortcuts.run",
            "device_id": "tel-elena", "user_id": "elena",
            "data": challenge["data"],
        }, True)
        await settle(manager)
        self.assertEqual(len(hass.services.calls), calls)

    async def test_denied_runs_nothing(self):
        hass, manager = await self.make()
        sc = await self.save(manager, [
            {"type": "action", "action": "open_cover",
             "entity_id": "cover.basculante"}])
        run = await manager.async_start_run(
            sc["id"], "marco", False, device_id="tel", notify=False,
            source="phone")
        challenge = hass.data["habix_confirm"].challenges[0]
        manager.handle_confirm_event({
            "action_id": "habix_shortcuts.run", "device_id": "tel",
            "user_id": "marco", "data": challenge["data"],
        }, False)
        await settle(manager)
        done = manager.get_run(run["run_id"], "marco", False)
        self.assertEqual(done["state"], "denied")
        self.assertEqual(hass.services.calls, [])

    async def test_modified_after_challenge_fails(self):
        hass, manager = await self.make()
        sc = await self.save(manager, [
            {"type": "action", "action": "open_cover",
             "entity_id": "cover.basculante"}])
        run = await manager.async_start_run(
            sc["id"], "marco", False, device_id="tel", notify=False,
            source="phone")
        challenge = hass.data["habix_confirm"].challenges[0]
        await manager.async_save_shortcut("marco", False, {
            "id": sc["id"], "name": "Prova", "steps": [
                {"type": "action", "action": "close_cover",
                 "entity_id": "cover.basculante"}]})
        manager.handle_confirm_event({
            "action_id": "habix_shortcuts.run", "device_id": "tel",
            "user_id": "marco", "data": challenge["data"],
        }, True)
        await settle(manager)
        done = manager.get_run(run["run_id"], "marco", False)
        self.assertEqual(done["state"], "failed")
        self.assertEqual(hass.services.calls, [])

    async def test_failure_stops_rest_and_double_run(self):
        hass, manager = await self.make(broken={"light.soggiorno"})
        # Timeout verifica accorciato per il test.
        import habix_shortcuts.manager as mgr
        original = mgr.verify_timeout
        mgr.verify_timeout = lambda domain: 1
        try:
            sc = await self.save(manager, [
                {"type": "action", "action": "turn_on",
                 "entity_id": "light.soggiorno"},
                {"type": "wait", "seconds": 1},
            ])
            run = await manager.async_start_run(sc["id"], "marco", False)
            again = await manager.async_start_run(sc["id"], "marco", False)
            self.assertEqual(again["run_id"], run["run_id"])
            await settle(manager)
        finally:
            mgr.verify_timeout = original
        done = manager.get_run(run["run_id"], "marco", False)
        self.assertEqual(done["state"], "failed")
        self.assertEqual(done["steps"][0]["state"], "failed")
        self.assertEqual(done["steps"][1]["state"], "skipped")

    async def test_panel_sensitive_runs_without_fingerprint(self):
        hass, manager = await self.make()
        sc = await self.save(manager, [
            {"type": "action", "action": "alarm_disarm",
             "entity_id": "alarm_control_panel.casa"},
            {"type": "action", "action": "open_cover",
             "entity_id": "cover.basculante"},
        ], user_ids=["elena"])
        # Pannello autenticato: nessuna sfida, esecuzione diretta,
        # permessi utente comunque applicati (elena assegnata).
        run = await manager.async_start_run(
            sc["id"], "elena", False, source="panel")
        self.assertEqual(run["state"], "running")
        self.assertFalse(run["requires_fingerprint"])
        self.assertEqual(run["source"], "panel")
        await settle(manager)
        done = manager.get_run(run["run_id"], "elena", False)
        self.assertEqual(done["state"], "completed")
        self.assertEqual(hass.data["habix_confirm"].challenges, [])
        # Utente non assegnato dal pannello: rifiutato, niente passi.
        calls = len(hass.services.calls)
        with self.assertRaises(ShortcutError):
            await manager.async_start_run(
                sc["id"], "estraneo", False, source="panel")
        self.assertEqual(len(hass.services.calls), calls)

    async def test_phone_option_and_service_require_fingerprint(self):
        hass, manager = await self.make()
        plain = await self.save(manager, [
            {"type": "action", "action": "turn_on",
             "entity_id": "light.soggiorno"}],
            require_fingerprint=True)
        run = await manager.async_start_run(
            plain["id"], "marco", False, device_id="tel",
            notify=False, source="phone")
        self.assertEqual(run["state"], "awaiting_fingerprint")
        self.assertEqual(hass.services.calls, [])
        manager.handle_confirm_event({
            "action_id": "habix_shortcuts.run", "device_id": "tel",
            "user_id": "marco",
            "data": hass.data["habix_confirm"].challenges[0]["data"],
        }, False)
        await settle(manager)
        self.assertEqual(
            manager.get_run(run["run_id"], "marco", False)["state"],
            "denied")
        self.assertEqual(hass.services.calls, [])
        # Servizio/automazione: conferma identità resta obbligatoria.
        sensitive = await self.save(manager, [
            {"type": "action", "action": "open_cover",
             "entity_id": "cover.basculante"}])
        run = await manager.async_start_run(
            sensitive["id"], "marco", False, notify=True,
            source="service")
        self.assertEqual(run["state"], "awaiting_fingerprint")
        self.assertTrue(
            hass.data["habix_confirm"].challenges[-1]["notify"])
        self.assertEqual(hass.services.calls, [])

    async def test_unknown_source_rejected(self):
        _hass, manager = await self.make()
        sc = await self.save(manager, [
            {"type": "action", "action": "turn_on",
             "entity_id": "light.soggiorno"}])
        with self.assertRaises(ShortcutError):
            await manager.async_start_run(
                sc["id"], "marco", False, source="panel-finto")

    async def test_catalog_picker_metadata_and_helpers(self):
        hass, manager = await self.make()
        hass.states._states["cover.basculante"].attributes.update({
            "friendly_name": "Basculante", "device_class": "garage",
            "icon": "mdi:garage-variant"})
        hass.states._states["input_boolean.blocco"] = FakeState(
            "input_boolean.blocco", "off",
            {"friendly_name": "Blocco basculante"})
        hass.states._states["sensor.temperatura"] = FakeState(
            "sensor.temperatura", "21")
        catalog = {e["entity_id"]: e for e in manager.catalog()}
        self.assertNotIn("sensor.temperatura", catalog)
        cover = catalog["cover.basculante"]
        self.assertEqual(cover["device_class"], "garage")
        self.assertEqual(cover["icon"], "mdi:garage-variant")
        self.assertFalse(cover["helper"])
        self.assertFalse(cover["hidden"])
        self.assertIsNone(cover["area"])
        self.assertTrue(catalog["input_boolean.blocco"]["helper"])
        self.assertEqual(catalog["light.soggiorno"]["icon"],
                         "mdi:lightbulb")

    async def test_permissions_and_disabled(self):
        _hass, manager = await self.make()
        sc = await self.save(manager, [
            {"type": "action", "action": "turn_on",
             "entity_id": "light.soggiorno"}])
        with self.assertRaises(ShortcutError):
            await manager.async_start_run(sc["id"], "estraneo", False)
        with self.assertRaises(ShortcutError):
            await manager.async_delete_shortcut("estraneo", False, sc["id"])
        await manager.async_save_shortcut("marco", False, {
            "id": sc["id"], "name": "Prova", "enabled": False, "steps": [
                {"type": "action", "action": "turn_on",
                 "entity_id": "light.soggiorno"}]})
        with self.assertRaises(ShortcutError):
            await manager.async_start_run(sc["id"], "marco", False)


if __name__ == "__main__":
    unittest.main()
