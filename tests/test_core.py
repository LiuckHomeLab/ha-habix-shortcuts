"""Logica pura: validazione, sensibilità, permessi, hash passi."""

import os
import sys
import unittest

import types
_pkg = types.ModuleType("habix_shortcuts")
_pkg.__path__ = [os.path.join(os.path.dirname(__file__), "..",
                              "custom_components", "habix_shortcuts")]
sys.modules.setdefault("habix_shortcuts", _pkg)

from habix_shortcuts.core import (  # noqa: E402
    ShortcutError, can_edit, can_run, can_view,
    fingerprint_required_for_source, is_sensitive,
    requires_fingerprint, steps_hash, validate_shopping_add,
    validate_shortcut,
)

ENTITIES = {
    "light.soggiorno", "cover.basculante", "lock.porta",
    "alarm_control_panel.casa", "script.buonanotte", "scene.film",
    "switch.tv", "binary_sensor.porta",
}
exists = ENTITIES.__contains__


def payload(**over):
    base = {
        "name": "Arrivo a casa",
        "icon": "mdi:home-import-outline",
        "user_ids": ["elena"],
        "steps": [
            {"type": "action", "action": "alarm_disarm",
             "entity_id": "alarm_control_panel.casa"},
            {"type": "action", "action": "open_cover",
             "entity_id": "cover.basculante"},
            {"type": "condition", "entity_id": "binary_sensor.porta",
             "operator": "is", "state": "on"},
            {"type": "action", "action": "turn_on",
             "entity_id": "light.soggiorno"},
        ],
    }
    base.update(over)
    return base


class ValidateTest(unittest.TestCase):
    def test_sensitive_forces_fingerprint(self):
        out = validate_shortcut(payload(require_fingerprint=False),
                                exists, {"elena", "marco"})
        self.assertTrue(out["require_fingerprint"])
        self.assertTrue(is_sensitive(out))
        self.assertTrue(requires_fingerprint(out))
        self.assertTrue(out["stop_on_failure"])  # default

    def test_fingerprint_only_from_widget_or_service(self):
        sensitive = validate_shortcut(
            payload(require_fingerprint=False), exists, {"elena"})
        plain = validate_shortcut(payload(
            steps=[{"type": "action", "action": "turn_on",
                    "entity_id": "light.soggiorno"}],
            require_fingerprint=True), exists)
        # Pannello HA autenticato: mai impronta, anche se sensibile
        # o opzione attivata.
        self.assertFalse(
            fingerprint_required_for_source(sensitive, "panel"))
        self.assertFalse(
            fingerprint_required_for_source(plain, "panel"))
        # Widget/app e servizio: obbligatoria se sensibile o attivata.
        for source in ("phone", "service"):
            self.assertTrue(
                fingerprint_required_for_source(sensitive, source))
            self.assertTrue(
                fingerprint_required_for_source(plain, source))
        # Origine sconosciuta: nessuna impronta decisa qui, il
        # manager la rifiuta (test motore).
        self.assertFalse(
            fingerprint_required_for_source(sensitive, "client"))

    def test_script_is_sensitive_light_is_not(self):
        script = validate_shortcut(payload(steps=[
            {"type": "action", "action": "turn_on",
             "entity_id": "script.buonanotte"}]), exists)
        self.assertTrue(script["require_fingerprint"])
        light = validate_shortcut(payload(steps=[
            {"type": "action", "action": "turn_on",
             "entity_id": "light.soggiorno"}]), exists)
        self.assertFalse(light["require_fingerprint"])

    def test_rejects_unknown_entity_and_wrong_domain_action(self):
        with self.assertRaises(ShortcutError):
            validate_shortcut(payload(steps=[
                {"type": "action", "action": "turn_on",
                 "entity_id": "light.non_esiste"}]), exists)
        with self.assertRaises(ShortcutError):
            validate_shortcut(payload(steps=[
                {"type": "action", "action": "open_cover",
                 "entity_id": "light.soggiorno"}]), exists)
        with self.assertRaises(ShortcutError):  # dominio non curato
            validate_shortcut(payload(steps=[
                {"type": "action", "action": "turn_on",
                 "entity_id": "binary_sensor.porta"}]), exists)

    def test_rejects_code_in_data_and_bad_limits(self):
        with self.assertRaises(ShortcutError):
            validate_shortcut(payload(steps=[
                {"type": "action", "action": "alarm_disarm",
                 "entity_id": "alarm_control_panel.casa",
                 "data": {"code": "1234"}}]), exists)
        with self.assertRaises(ShortcutError):
            validate_shortcut(payload(steps=[
                {"type": "wait", "seconds": 99999},
                {"type": "action", "action": "turn_on",
                 "entity_id": "light.soggiorno"}]), exists)
        with self.assertRaises(ShortcutError):
            validate_shortcut(payload(name="x" * 61), exists)
        with self.assertRaises(ShortcutError):
            validate_shortcut(payload(icon="mdi:non-in-lista"), exists)
        with self.assertRaises(ShortcutError):
            validate_shortcut(payload(user_ids=["sconosciuto"]),
                              exists, {"elena"})
        with self.assertRaises(ShortcutError):  # nessuna azione
            validate_shortcut(payload(steps=[
                {"type": "wait", "seconds": 5}]), exists)

    def test_steps_hash_changes_with_steps(self):
        a = payload()["steps"]
        b = [dict(s) for s in a]
        self.assertEqual(steps_hash(a), steps_hash(b))
        b[1] = {"type": "action", "action": "close_cover",
                "entity_id": "cover.basculante"}
        self.assertNotEqual(steps_hash(a), steps_hash(b))

    def test_permissions(self):
        shortcut = {"owner_id": "marco", "user_ids": ["elena"],
                    "enabled": True}
        self.assertTrue(can_view(shortcut, "elena", False))
        self.assertTrue(can_run(shortcut, "elena", False))
        self.assertFalse(can_edit(shortcut, "elena", False))
        self.assertFalse(can_view(shortcut, "luca", False))
        self.assertTrue(can_edit(shortcut, "admin", True))
        shortcut["enabled"] = False
        self.assertFalse(can_run(shortcut, "marco", False))

    def test_shopping_add(self):
        self.assertEqual(
            validate_shopping_add({"name": " Latte ", "quantity": 2,
                                   "unit": "pz"}),
            {"name": "Latte", "quantity": 2, "unit": "pz"})
        with self.assertRaises(ShortcutError):
            validate_shopping_add({"name": "", "quantity": 1})


if __name__ == "__main__":
    unittest.main()
