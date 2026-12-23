"""Habix Shortcuts: sequenze di azioni configurabili da interfaccia.

Esecuzione in Home Assistant, conferma identità via Habix Confirm per le
azioni sensibili da widget/servizio (mai dal pannello autenticato),
API telefono per i widget dell'app Habix (stesso
device_token dell'abbinamento Confirm, nessun token HA sul telefono).
"""

from __future__ import annotations

import logging
import os

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import (
    HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback,
)
import homeassistant.helpers.config_validation as cv

from .const import (
    DOMAIN, EVENT_CONFIRMED, EVENT_DENIED, FRONTEND_URL, PANEL_ELEMENT,
    PANEL_ICON, PANEL_TITLE, PANEL_URL, PANEL_URL_PATH, VERSION,
)
from .core import ShortcutError
from .http_views import async_register_views
from .manager import HabixShortcutsManager
from .websocket import async_register_websocket

_LOGGER = logging.getLogger(__name__)
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def _async_register_frontend(hass: HomeAssistant) -> None:
    """Pannello in barra laterale, visibile a tutti gli utenti."""
    if "frontend" not in hass.config.components or \
            "http" not in hass.config.components:
        return
    try:
        from homeassistant.components.frontend import (
            async_register_built_in_panel, async_remove_panel)
        from homeassistant.components.http import StaticPathConfig

        frontend_dir = os.path.join(os.path.dirname(__file__), "frontend")
        await hass.http.async_register_static_paths(
            [StaticPathConfig(FRONTEND_URL, frontend_dir, False)])
        try:
            async_remove_panel(hass, PANEL_URL_PATH)
        except (KeyError, ValueError):
            pass
        async_register_built_in_panel(
            hass, component_name="custom", sidebar_title=PANEL_TITLE,
            sidebar_icon=PANEL_ICON, frontend_url_path=PANEL_URL_PATH,
            config={"_panel_custom": {
                "name": PANEL_ELEMENT,
                "module_url": f"{PANEL_URL}?v={VERSION}",
                "embed_iframe": False, "trust_external": False}},
            require_admin=False)
    except Exception:  # noqa: BLE001
        _LOGGER.exception("Registrazione pannello Habix Shortcuts fallita")


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    async_register_websocket(hass)
    await _async_register_frontend(hass)
    return True


async def async_setup_entry(hass: HomeAssistant,
                            entry: ConfigEntry) -> bool:
    manager = HabixShortcutsManager(hass)
    await manager.async_load()
    hass.data[DOMAIN] = manager
    async_register_views(hass)

    @callback
    def _confirmed(event) -> None:
        manager.handle_confirm_event(event.data, True)

    @callback
    def _denied(event) -> None:
        manager.handle_confirm_event(event.data, False)

    entry.async_on_unload(
        hass.bus.async_listen(EVENT_CONFIRMED, _confirmed))
    entry.async_on_unload(hass.bus.async_listen(EVENT_DENIED, _denied))

    async def run_service(call: ServiceCall) -> ServiceResponse:
        """habix_shortcuts.run per automazioni.

        Richiede un utente nel contesto (chi esegue): senza, niente
        esecuzione anonima. Un'automazione non è una sessione HA
        interattiva, quindi qui la conferma identità resta obbligatoria se lo
        shortcut è sensibile o la richiede: parte la richiesta sul
        telefono di quell'utente e senza conferma non parte nulla.
        """
        user_id = call.context.user_id
        if not user_id:
            raise vol.Invalid(
                "Serve un utente nel contesto per eseguire uno shortcut")
        user = await hass.auth.async_get_user(user_id)
        try:
            return await manager.async_start_run(
                call.data["shortcut_id"], user_id,
                bool(user and user.is_admin),
                device_id=None, notify=True, source="service")
        except ShortcutError as err:
            raise vol.Invalid(str(err)) from err

    hass.services.async_register(
        DOMAIN, "run", run_service,
        schema=vol.Schema({vol.Required("shortcut_id"): cv.string}),
        supports_response=SupportsResponse.OPTIONAL,
    )
    return True


async def async_unload_entry(hass: HomeAssistant,
                             entry: ConfigEntry) -> bool:
    hass.data.pop(DOMAIN, None)
    hass.services.async_remove(DOMAIN, "run")
    return True
