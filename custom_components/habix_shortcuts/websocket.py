"""Comandi websocket del pannello Habix Shortcuts.

Permessi lato server: admin vede e modifica tutto; un utente normale
crea/modifica/elimina solo i propri shortcut, vede ed esegue i propri
più quelli assegnati. Il pannello non riceve mai shortcut altrui.
"""

from __future__ import annotations

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN
from .core import ACTIONS, ICONS, ShortcutError


async def _users(hass: HomeAssistant) -> list[dict]:
    users = await hass.auth.async_get_users()
    return [{"id": u.id, "name": u.name or "", "is_admin": bool(u.is_admin)}
            for u in users if u.is_active and not u.system_generated]


def _handler(method: str):
    async def _run(hass, connection, msg):
        manager = hass.data.get(DOMAIN)
        if manager is None:
            connection.send_error(
                msg["id"], "not_configured",
                "Habix Shortcuts non è ancora configurata: un "
                "amministratore deve aggiungerla in Impostazioni → "
                "Dispositivi e servizi.")
            return
        user = connection.user
        if not user:
            connection.send_error(msg["id"], "not_allowed",
                                  "Utente non autenticato")
            return
        is_admin = bool(user.is_admin)
        try:
            if method == "list":
                result = {
                    "shortcuts": manager.list_for_user(user.id, is_admin),
                    "users": await _users(hass),
                    "entities": manager.catalog(),
                    "actions": {d: list(a) for d, a in ACTIONS.items()},
                    "icons": list(ICONS),
                    "is_admin": is_admin,
                    "user_id": user.id,
                    "runs": manager.recent_runs(user.id, is_admin),
                }
            elif method == "save":
                users = await _users(hass)
                saved = await manager.async_save_shortcut(
                    user.id, is_admin, msg.get("shortcut"),
                    valid_user_ids={u["id"] for u in users})
                result = {"shortcut": saved}
            elif method == "delete":
                await manager.async_delete_shortcut(
                    user.id, is_admin, msg.get("shortcut_id") or "")
                result = {"ok": True}
            elif method == "run":
                # Canale pannello, utente HA già autenticato: il
                # manager non chiede la conferma identità da qui, anche per
                # azioni sensibili. L'origine è fissata qui, lato
                # server: lo schema non accetta flag del client.
                result = await manager.async_start_run(
                    msg.get("shortcut_id") or "", user.id, is_admin,
                    device_id=None, notify=True, source="panel")
            elif method == "run_status":
                run = manager.get_run(msg.get("run_id") or "",
                                      user.id, is_admin)
                if run is None:
                    raise ShortcutError("Esecuzione non trovata",
                                        "not_found")
                result = manager.public_run(run)
            else:  # pragma: no cover
                raise ShortcutError("Comando sconosciuto")
        except ShortcutError as err:
            connection.send_error(msg["id"], err.code, str(err))
            return
        connection.send_result(msg["id"], result)

    # async_response obbligatorio: senza, HA non awaita mai l'handler
    # e il pannello resta in caricamento (lezione Key Vault 0.1.0).
    return websocket_api.async_response(_run)


_SCHEMAS = {
    "list": {},
    "save": {vol.Required("shortcut"): dict},
    "delete": {vol.Required("shortcut_id"): str},
    "run": {vol.Required("shortcut_id"): str},
    "run_status": {vol.Required("run_id"): str},
}


@callback
def async_register_websocket(hass: HomeAssistant) -> None:
    for name, extra in _SCHEMAS.items():
        websocket_api.async_register_command(
            hass, f"{DOMAIN}/{name}", _handler(name),
            websocket_api.BASE_COMMAND_MESSAGE_SCHEMA.extend({
                vol.Required("type"): f"{DOMAIN}/{name}", **extra}))
