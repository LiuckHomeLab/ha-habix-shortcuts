"""Manager Habix Shortcuts: store, esecuzione, conferma identità, audit.

L'esecuzione avviene in Home Assistant: il telefono è solo pulsante e
conferma identità. Ogni azione è verificata sullo stato reale
dell'entità (dove ha senso) e il primo fallimento ferma gli altri
passi, se stop_on_failure è attivo (default).

Gli import HA sono protetti per poter testare il motore fuori da HA
con un hass finto (tests/test_engine.py); dentro HA sono quelli veri.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid
from typing import Any

try:  # pragma: no cover - dentro Home Assistant
    from homeassistant.core import Context, HomeAssistant, callback
    from homeassistant.helpers import area_registry as ar
    from homeassistant.helpers import device_registry as dr
    from homeassistant.helpers import entity_registry as er
    from homeassistant.helpers.storage import Store
except ImportError:  # fuori da HA (test): sostituti minimi
    HomeAssistant = Any  # type: ignore

    class Context:  # noqa: D101
        def __init__(self, user_id: str | None = None) -> None:
            self.user_id = user_id

    def callback(func):  # noqa: D103
        return func

    ar = dr = er = None  # type: ignore

    class Store:  # noqa: D101
        def __init__(self, hass: Any, version: int, key: str) -> None:
            self._data: dict[str, Any] | None = None

        async def async_load(self) -> dict[str, Any] | None:
            return self._data

        async def async_save(self, data: dict[str, Any]) -> None:
            self._data = data

from .const import (
    CONFIRM_ACTION_ID, CONFIRM_DOMAIN, DOMAIN, FINGERPRINT_TTL_SECONDS,
    FRACARRO_DOMAIN, MAX_AUDIT_RUNS,
)
from .core import (
    RUN_SOURCES, SOURCE_PANEL, ShortcutError, can_edit, can_run,
    can_view, domain_of, EXPECTED_STATE,
    fingerprint_required_for_source, is_sensitive,
    requires_fingerprint, sensitive_summary, step_label, steps_hash,
    validate_shortcut, verify_timeout,
)

_LOGGER = logging.getLogger(__name__)

ACTIVE_STATES = ("awaiting_fingerprint", "running")
_POLL_SECONDS = 0.5


def _now() -> int:
    return int(time.time())


class HabixShortcutsManager:
    """Shortcut persistenti + ultime esecuzioni (audit, max 100)."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, 1, DOMAIN)
        self.shortcuts: dict[str, dict[str, Any]] = {}
        self.runs: list[dict[str, Any]] = []
        self._tasks: set[asyncio.Task] = set()
        self._expire_tasks: dict[str, asyncio.Task] = {}

    # ---------------------------------------------------------------- store
    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self.shortcuts = data.get("shortcuts", {})
        self.runs = data.get("runs", [])[-MAX_AUDIT_RUNS:]
        # Un run rimasto attivo a un riavvio non è mai ripartito: dillo.
        changed = False
        for run in self.runs:
            if run.get("state") in ACTIVE_STATES:
                run["state"] = "failed"
                run["message"] = "Interrotto dal riavvio di Home Assistant"
                run["finished_at"] = run.get("finished_at") or _now()
                changed = True
        if changed:
            await self._async_save()

    async def _async_save(self) -> None:
        self.runs = self.runs[-MAX_AUDIT_RUNS:]
        await self._store.async_save(
            {"shortcuts": self.shortcuts, "runs": self.runs})

    def _spawn(self, coro) -> asyncio.Task:
        task = asyncio.ensure_future(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    # ------------------------------------------------------------- catalogo
    def _entity_exists(self, entity_id: str) -> bool:
        return self.hass.states.get(entity_id) is not None

    def _friendly_names(self) -> dict[str, str]:
        names = {}
        for state in self.hass.states.async_all():
            names[state.entity_id] = (
                state.attributes.get("friendly_name") or state.entity_id)
        return names

    def catalog(self) -> list[dict[str, Any]]:
        """Entità comandabili con i soli metadati del selettore.

        Area/icona/device class servono a filtrare e riconoscere
        l'entità senza aprire un menu nativo enorme; helper tecnici
        (input_boolean e categorie config/diagnostic) e entità
        nascoste sono marcati, così il pannello li tiene fuori di
        default. Nessun dato in più del necessario, permessi
        invariati: la validazione vera resta in core.validate_step.
        """
        from .core import ACTIONS

        def registry(module):
            if module is None:
                return None
            try:
                return module.async_get(self.hass)
            except Exception:  # registro non pronto: metadati parziali
                return None

        entity_reg = registry(er)
        area_reg = registry(ar)
        device_reg = registry(dr)
        default_icons = {
            "light": "mdi:lightbulb", "switch": "mdi:toggle-switch",
            "input_boolean": "mdi:toggle-switch-outline",
            "fan": "mdi:fan", "cover": "mdi:window-shutter",
            "lock": "mdi:lock", "alarm_control_panel": "mdi:shield-home",
            "script": "mdi:script-text", "scene": "mdi:palette",
        }
        out = []
        for state in self.hass.states.async_all():
            domain = domain_of(state.entity_id)
            if domain not in ACTIONS:
                continue
            entry = (entity_reg.async_get(state.entity_id)
                     if entity_reg is not None else None)
            area_id = getattr(entry, "area_id", None)
            device_id = getattr(entry, "device_id", None)
            if not area_id and device_id and device_reg is not None:
                device = device_reg.async_get(device_id)
                area_id = getattr(device, "area_id", None)
            area = None
            if area_id and area_reg is not None:
                area_entry = area_reg.async_get_area(area_id)
                area = getattr(area_entry, "name", None)
            category = getattr(entry, "entity_category", None)
            category = getattr(category, "value", category)
            out.append({
                "entity_id": state.entity_id,
                "domain": domain,
                "friendly_name": state.attributes.get("friendly_name")
                or state.entity_id,
                "state": state.state,
                "actions": list(ACTIONS[domain]),
                "area": area,
                "area_id": area_id,
                "icon": (state.attributes.get("icon")
                         or getattr(entry, "icon", None)
                         or getattr(entry, "original_icon", None)
                         or default_icons.get(domain, "mdi:gesture-tap-button")),
                "device_class": (
                    state.attributes.get("device_class")
                    or getattr(entry, "original_device_class", None)),
                "entity_category": category,
                "helper": bool(domain == "input_boolean"
                               or category in ("config", "diagnostic")),
                "hidden": bool(getattr(entry, "hidden_by", None)),
            })
        out.sort(key=lambda e: (e["domain"], e["friendly_name"].lower()))
        return out

    # ------------------------------------------------------------ shortcut
    def public_shortcut(self, shortcut: dict[str, Any], user_id: str,
                        is_admin: bool) -> dict[str, Any]:
        out = dict(shortcut)
        out["sensitive"] = is_sensitive(shortcut)
        # requires_fingerprint = nome storico dell'API: conferma
        # identità da widget/app (e servizio), impronta o PIN del
        # telefono secondo il metodo registrato in Habix Confirm;
        # dal pannello autenticato non viene mai chiesta.
        out["requires_fingerprint"] = requires_fingerprint(shortcut)
        out["requires_fingerprint_phone"] = requires_fingerprint(shortcut)
        out["requires_identity"] = requires_fingerprint(shortcut)
        out["requires_identity_phone"] = requires_fingerprint(shortcut)
        out["can_edit"] = can_edit(shortcut, user_id, is_admin)
        return out

    def list_for_user(self, user_id: str,
                      is_admin: bool) -> list[dict[str, Any]]:
        visible = [s for s in self.shortcuts.values()
                   if can_view(s, user_id, is_admin)]
        visible.sort(key=lambda s: s.get("name", "").lower())
        return [self.public_shortcut(s, user_id, is_admin)
                for s in visible]

    def phone_shortcuts(self, user_id: str,
                        is_admin: bool) -> list[dict[str, Any]]:
        return [{
            "id": s["id"],
            "name": s["name"],
            "icon": s["icon"],
            "requires_fingerprint": requires_fingerprint(s),
            "requires_identity": requires_fingerprint(s),
            "steps_count": len(s.get("steps", [])),
            "sensitive": is_sensitive(s),
        } for s in self.list_for_user(user_id, is_admin) if s["enabled"]]

    async def async_save_shortcut(
            self, user_id: str, is_admin: bool, payload: Any,
            valid_user_ids: set[str] | None = None) -> dict[str, Any]:
        if not isinstance(payload, dict):
            raise ShortcutError("Shortcut non valido")
        shortcut_id = payload.get("id")
        existing = self.shortcuts.get(shortcut_id) if shortcut_id else None
        if shortcut_id and existing is None:
            raise ShortcutError("Shortcut non trovato", "not_found")
        if existing and not can_edit(existing, user_id, is_admin):
            raise ShortcutError(
                "Puoi modificare solo i tuoi shortcut", "not_allowed")
        clean = validate_shortcut(payload, self._entity_exists,
                                  valid_user_ids)
        now = _now()
        if existing:
            clean.update({
                "id": existing["id"],
                "owner_id": existing["owner_id"],
                "created_at": existing.get("created_at", now),
                "updated_at": now,
            })
        else:
            clean.update({
                "id": uuid.uuid4().hex,
                "owner_id": user_id,
                "created_at": now,
                "updated_at": now,
            })
        clean["user_ids"] = [u for u in clean["user_ids"]
                             if u != clean["owner_id"]]
        self.shortcuts[clean["id"]] = clean
        await self._async_save()
        return self.public_shortcut(clean, user_id, is_admin)

    async def async_delete_shortcut(self, user_id: str, is_admin: bool,
                                    shortcut_id: str) -> None:
        existing = self.shortcuts.get(shortcut_id)
        if existing is None:
            raise ShortcutError("Shortcut non trovato", "not_found")
        if not can_edit(existing, user_id, is_admin):
            raise ShortcutError(
                "Puoi eliminare solo i tuoi shortcut", "not_allowed")
        del self.shortcuts[shortcut_id]
        await self._async_save()

    # ------------------------------------------------------------------ run
    def _active_run(self, shortcut_id: str,
                    user_id: str) -> dict[str, Any] | None:
        for run in reversed(self.runs):
            if run["shortcut_id"] == shortcut_id \
                    and run["user_id"] == user_id \
                    and run["state"] in ACTIVE_STATES:
                return run
        return None

    def public_run(self, run: dict[str, Any]) -> dict[str, Any]:
        return {
            "run_id": run["run_id"],
            "shortcut_id": run["shortcut_id"],
            "name": run["name"],
            "state": run["state"],
            "message": run.get("message", ""),
            "steps": [{"label": s["label"], "state": s["state"],
                       "message": s.get("message", "")}
                      for s in run["steps"]],
            "started_at": run["started_at"],
            "finished_at": run.get("finished_at"),
            "requires_fingerprint": run.get("requires_fingerprint", False),
            "requires_identity": run.get("requires_fingerprint", False),
            # Metodo verificato da Habix Confirm (chiave che ha
            # firmato), per audit: biometric/device_credential.
            "auth_method": run.get("auth_method"),
            "source": run.get("source", SOURCE_PANEL),
            "challenge_id": run.get("challenge_id"),
        }

    def get_run(self, run_id: str, user_id: str,
                is_admin: bool) -> dict[str, Any] | None:
        for run in self.runs:
            if run["run_id"] == run_id and (
                    is_admin or run["user_id"] == user_id):
                return run
        return None

    def recent_runs(self, user_id: str,
                    is_admin: bool) -> list[dict[str, Any]]:
        runs = [r for r in reversed(self.runs)
                if is_admin or r["user_id"] == user_id]
        return [self.public_run(r) for r in runs[:20]]

    async def async_start_run(
            self, shortcut_id: str, user_id: str, is_admin: bool,
            device_id: str | None = None, notify: bool = True,
            source: str = SOURCE_PANEL) -> dict[str, Any]:
        # Origine solo dai punti di entrata server (websocket
        # pannello, endpoint telefono, servizio): mai dal client.
        if source not in RUN_SOURCES:
            raise ShortcutError("Origine di esecuzione non valida")
        shortcut = self.shortcuts.get(shortcut_id)
        if shortcut is None:
            raise ShortcutError("Shortcut non trovato", "not_found")
        if not can_view(shortcut, user_id, is_admin):
            raise ShortcutError(
                "Non puoi usare questo shortcut", "not_allowed")
        if not can_run(shortcut, user_id, is_admin):
            raise ShortcutError("Questo shortcut è disattivato",
                                "disabled")
        # Anti doppio tocco: stesso shortcut+utente già attivo.
        active = self._active_run(shortcut_id, user_id)
        if active is not None:
            return self.public_run(active)

        names = self._friendly_names()
        # Pannello HA autenticato: niente conferma, anche per azioni
        # sensibili. Widget/app e servizio: conferma identità
        # obbligatoria se sensibile o attivata dall'utente.
        needs_print = fingerprint_required_for_source(shortcut, source)
        run: dict[str, Any] = {
            "run_id": uuid.uuid4().hex,
            "shortcut_id": shortcut_id,
            "name": shortcut["name"],
            "user_id": user_id,
            "device_id": device_id,
            "source": source,
            "state": "awaiting_fingerprint" if needs_print else "running",
            "message": "",
            "requires_fingerprint": needs_print,
            "auth_method": None,
            "challenge_id": None,
            "steps_hash": steps_hash(shortcut["steps"]),
            "steps": [{"label": step_label(s, names), "state": "pending",
                       "message": "", "step": s}
                      for s in shortcut["steps"]],
            "started_at": _now(),
            "finished_at": None,
        }
        self.runs.append(run)
        await self._async_save()

        if needs_print:
            challenge = self._create_challenge(run, shortcut, notify)
            if challenge is None:
                await self._finish(
                    run, "failed",
                    "Conferma identità non disponibile: abbina il "
                    "telefono in Habix Confirm (o attiva impronta/PIN "
                    "del telefono) e riprova")
            else:
                run["challenge_id"] = challenge.get("challenge_id")
                await self._async_save()
                self._expire_tasks[run["run_id"]] = self._spawn(
                    self._async_expire(run["run_id"]))
        else:
            self._spawn(self._async_execute(run["run_id"]))
        return self.public_run(run)

    def _create_challenge(self, run: dict[str, Any],
                          shortcut: dict[str, Any],
                          notify: bool) -> dict[str, Any] | None:
        confirm = self.hass.data.get(CONFIRM_DOMAIN)
        if confirm is None:
            return None
        kwargs = dict(
            action_id=CONFIRM_ACTION_ID,
            title=shortcut["name"],
            description=sensitive_summary(shortcut,
                                          self._friendly_names()),
            data={
                "run_id": run["run_id"],
                "shortcut_id": run["shortcut_id"],
                "user_id": run["user_id"],
                "device_id": run["device_id"],
                "steps_hash": run["steps_hash"],
            },
            device_id=run["device_id"],
            user_id=run["user_id"],
        )
        # Contratto nuovo: notify=False dal telefono (è già lì),
        # True dal servizio (notifica Companion). Se Habix
        # Confirm è ancora la versione senza parametro, la notifica
        # parte comunque e la sfida resta valida.
        import inspect
        if "notify" in inspect.signature(
                confirm.create_challenge).parameters:
            kwargs["notify"] = notify
        return confirm.create_challenge(**kwargs)

    async def _async_expire(self, run_id: str) -> None:
        await asyncio.sleep(FINGERPRINT_TTL_SECONDS)
        run = self.get_run(run_id, "", True)
        if run and run["state"] == "awaiting_fingerprint":
            await self._finish(run, "expired",
                               "Conferma identità non completata in tempo")

    # ------------------------------------------------- esito conferma identità
    @callback
    def handle_confirm_event(self, data: dict[str, Any],
                             confirmed: bool) -> None:
        """Listener habix_confirm_confirmed/denied (con @callback)."""
        if not isinstance(data, dict) \
                or data.get("action_id") != CONFIRM_ACTION_ID:
            return
        payload = data.get("data") or {}
        run = self.get_run(payload.get("run_id", ""), "", True)
        if run is None or run["state"] != "awaiting_fingerprint":
            return  # monouso: già chiuso o sconosciuto
        # Verifica identità: utente, dispositivo e passi invariati.
        if payload.get("user_id") != run["user_id"] \
                or data.get("user_id") != run["user_id"] \
                or payload.get("shortcut_id") != run["shortcut_id"] \
                or payload.get("steps_hash") != run["steps_hash"]:
            self._spawn(self._finish(
                run, "failed", "Conferma non valida per questa esecuzione"))
            return
        if run["device_id"] is not None \
                and data.get("device_id") != run["device_id"]:
            self._spawn(self._finish(
                run, "failed", "Conferma da un altro telefono"))
            return
        if not confirmed:
            self._spawn(self._finish(
                run, "denied", "Annullato: nessun passo eseguito"))
            return
        shortcut = self.shortcuts.get(run["shortcut_id"])
        if shortcut is None or not shortcut.get("enabled", True) \
                or steps_hash(shortcut["steps"]) != run["steps_hash"]:
            self._spawn(self._finish(
                run, "failed",
                "Lo shortcut è cambiato dopo la richiesta: riprova"))
            return
        method = data.get("auth_method")
        # Habix Confirm vecchia senza metodo: solo impronta esisteva.
        run["auth_method"] = method if method in (
            "biometric", "device_credential") else "biometric"
        run["state"] = "running"
        self._spawn(self._async_execute(run["run_id"]))

    # ------------------------------------------------------------- esecuzione
    async def _finish(self, run: dict[str, Any], state: str,
                      message: str) -> None:
        if run["state"] not in ACTIVE_STATES:
            return
        expire = self._expire_tasks.pop(run["run_id"], None)
        if expire is not None and expire is not asyncio.current_task():
            expire.cancel()
        run["state"] = state
        run["message"] = message
        run["finished_at"] = _now()
        await self._async_save()
        await self._async_notify_finish(run)

    async def _async_notify_finish(self, run: dict[str, Any]) -> None:
        shortcut = self.shortcuts.get(run["shortcut_id"])
        if not shortcut or not shortcut.get("notify_on_finish"):
            return
        confirm = self.hass.data.get(CONFIRM_DOMAIN)
        resolve = getattr(confirm, "notify_service_for_user", None)
        if resolve is None:
            return
        try:
            service = resolve(run["user_id"])
            if asyncio.iscoroutine(service):
                service = await service
        except Exception:  # noqa: BLE001 - notifica opzionale
            _LOGGER.debug("notify_service_for_user fallito", exc_info=True)
            return
        if not service:
            return
        domain, _, name = str(service).partition(".")
        if not name:
            domain, name = "notify", domain
        ok = run["state"] == "completed"
        try:
            await self.hass.services.async_call(
                domain, name,
                {"title": f"{'✅' if ok else '⚠️'} {run['name']}",
                 "message": run.get("message") or "Esecuzione terminata"},
                blocking=True)
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Notifica fine shortcut fallita", exc_info=True)

    async def _wait_for_state(self, entity_id: str, expected: str,
                              timeout: int) -> bool:
        deadline = asyncio.get_event_loop().time() + timeout
        while True:
            state = self.hass.states.get(entity_id)
            if state is not None and state.state == expected:
                return True
            if asyncio.get_event_loop().time() >= deadline:
                return False
            await asyncio.sleep(_POLL_SECONDS)

    async def _async_call_action(self, step: dict[str, Any],
                                 user_id: str) -> None:
        entity_id = step["entity_id"]
        domain = domain_of(entity_id)
        action = step["action"]
        if domain == "alarm_control_panel" and self._is_fracarro(entity_id):
            await self._async_fracarro(entity_id, action, user_id)
            return
        data = {"entity_id": entity_id, **(step.get("data") or {})}
        try:
            await self.hass.services.async_call(
                domain, action, data, blocking=True,
                context=Context(user_id=user_id))
        except Exception as err:
            if domain == "alarm_control_panel" and "code" in str(err).lower():
                raise ShortcutError(
                    "Questo allarme richiede un codice: da shortcut "
                    "non si può comandare da shortcut") from err
            raise

    def _fracarro_entry(self, entity_id: str):
        if er is None:
            return None
        entry = er.async_get(self.hass).async_get(entity_id)
        if entry is None or entry.platform != FRACARRO_DOMAIN:
            return None
        return entry

    def _is_fracarro(self, entity_id: str) -> bool:
        return self._fracarro_entry(entity_id) is not None

    async def _async_fracarro(self, entity_id: str, action: str,
                              user_id: str) -> None:
        entry = self._fracarro_entry(entity_id)
        coordinators = self.hass.data.get(FRACARRO_DOMAIN) or {}
        coordinator = coordinators.get(entry.config_entry_id)
        if coordinator is None:
            raise ShortcutError("Allarme non attivo")
        match = re.search(r"_partizione_(\d+)$", entry.unique_id or "")
        partition = int(match.group(1)) if match else None
        # Il codice resta dentro Fracarro Defender: qui arriva solo
        # l'esito; i permessi utente sono riverificati da Fracarro.
        result = await coordinator.async_confirmed_command(
            action == "alarm_arm_away", user_id, partition)
        if result is False:
            raise ShortcutError("L'allarme ha rifiutato il comando")

    async def _async_execute(self, run_id: str) -> None:
        run = self.get_run(run_id, "", True)
        if run is None or run["state"] != "running":
            return
        shortcut = self.shortcuts.get(run["shortcut_id"])
        if shortcut is None:
            await self._finish(run, "failed", "Shortcut eliminato")
            return
        stop_on_failure = shortcut.get("stop_on_failure", True)
        skip_next_action = False
        any_failed = False
        any_done = False
        for index, entry in enumerate(run["steps"]):
            step = entry["step"]
            if skip_next_action and step["type"] == "action":
                entry["state"] = "skipped"
                entry["message"] = "Condizione non vera"
                skip_next_action = False
                await self._async_save()
                continue
            entry["state"] = "running"
            await self._async_save()
            try:
                if step["type"] == "condition":
                    state = self.hass.states.get(step["entity_id"])
                    current = state.state if state else None
                    holds = (current == step["state"]) \
                        if step["operator"] == "is" \
                        else (current != step["state"])
                    entry["state"] = "done"
                    entry["message"] = (
                        "Vera" if holds else "Non vera: salto la prossima azione")
                    skip_next_action = not holds
                elif step["type"] == "wait":
                    await asyncio.sleep(step["seconds"])
                    entry["state"] = "done"
                elif step["type"] == "wait_state":
                    ok = await self._wait_for_state(
                        step["entity_id"], step["state"],
                        step["timeout_seconds"])
                    if not ok:
                        raise ShortcutError(
                            f"Stato «{step['state']}» non raggiunto "
                            f"in {step['timeout_seconds']} s")
                    entry["state"] = "done"
                else:  # action
                    await self._async_call_action(step, run["user_id"])
                    expected = EXPECTED_STATE.get(
                        (domain_of(step["entity_id"]), step["action"]))
                    if expected is not None:
                        ok = await self._wait_for_state(
                            step["entity_id"], expected,
                            verify_timeout(domain_of(step["entity_id"])))
                        if not ok:
                            state = self.hass.states.get(step["entity_id"])
                            raise ShortcutError(
                                "Non confermato: stato attuale "
                                f"«{state.state if state else 'sconosciuto'}», "
                                f"atteso «{expected}»")
                    entry["state"] = "done"
                any_done = any_done or entry["state"] == "done"
            except Exception as err:  # noqa: BLE001 - esito per passo
                entry["state"] = "failed"
                entry["message"] = str(err) or err.__class__.__name__
                any_failed = True
                await self._async_save()
                if stop_on_failure:
                    for rest in run["steps"][index + 1:]:
                        if rest["state"] == "pending":
                            rest["state"] = "skipped"
                            rest["message"] = "Non eseguito"
                    await self._finish(
                        run, "failed",
                        f"Fermato al passo {index + 1}: {entry['message']}")
                    return
                continue
            await self._async_save()
        if any_failed:
            state = "completed_with_errors" if any_done else "failed"
            message = "Terminato con errori: controlla i passi"
        else:
            state, message = "completed", "Fatto"
        await self._finish(run, state, message)
