"""API telefono Habix Shortcuts (widget app Habix).

Autenticazione: Bearer device_token dell'abbinamento Habix Confirm,
validato dal suo manager. Nessun token HA sul telefono. La lista
spesa è delegata a Smart Basket (hass.data["smart_basket"]
["phone_api"]) se presente; altrimenti risposte oneste
(available: false / 503), mai dati inventati.
"""

from __future__ import annotations

import inspect
import logging
from typing import Any

from aiohttp import web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant

from .const import CONFIRM_DOMAIN, DOMAIN, SMART_BASKET_DOMAIN
from .core import ShortcutError, validate_shopping_add

_LOGGER = logging.getLogger(__name__)


def _bearer(request: web.Request) -> str | None:
    auth = request.headers.get("Authorization", "")
    return auth[7:] if auth.startswith("Bearer ") else None


async def _call_api(func, *args, payload: dict | None = None):
    """Chiama phone_api tollerando le firme plausibili.

    async_summary([user_id]), async_suggestions(q[, user_id]),
    async_add(name, quantity, unit[, user_id]) oppure
    async_add(payload): si adatta ai parametri dichiarati.
    """
    params = list(inspect.signature(func).parameters.values())
    if any(p.kind == p.VAR_POSITIONAL for p in params):
        return await func(*args)
    positional = [p for p in params
                  if p.kind in (p.POSITIONAL_ONLY,
                                p.POSITIONAL_OR_KEYWORD)]
    if payload is not None and len(positional) == 1 and positional[0].name \
            in ("payload", "item", "data", "body", "request"):
        return await func(payload)
    return await func(*args[:len(positional)])


def _phone_api(hass: HomeAssistant):
    basket = hass.data.get(SMART_BASKET_DOMAIN)
    if isinstance(basket, dict):
        return basket.get("phone_api")
    return getattr(basket, "phone_api", None)


def _shopping_unavailable() -> dict[str, Any]:
    return {"available": False, "entity_id": None,
            "title": "Lista spesa", "count": 0, "recent": []}


def _normalize_shopping(summary: Any) -> dict[str, Any]:
    if not isinstance(summary, dict):
        return _shopping_unavailable()
    recent = []
    for item in summary.get("recent") or []:
        if isinstance(item, dict) and item.get("name"):
            recent.append({
                "name": str(item["name"]),
                "quantity": item.get("quantity", 1),
                "unit": item.get("unit") or "",
            })
    return {
        "available": bool(summary.get("available", True)),
        "entity_id": summary.get("entity_id"),
        "title": summary.get("title") or "Lista spesa",
        "count": int(summary.get("count") or 0),
        "recent": recent,
    }


class _BaseView(HomeAssistantView):
    requires_auth = False

    def _device(self, request: web.Request):
        hass = request.app["hass"]
        confirm = hass.data.get(CONFIRM_DOMAIN)
        if confirm is None:
            return None
        return confirm.device_for_token(_bearer(request))

    async def _actor(self, request: web.Request):
        """(hass, manager, device_id, user_id, is_admin) o risposta 401."""
        found = self._device(request)
        if not found:
            return None, self.json(
                {"error": "Dispositivo non autorizzato"}, 401)
        device_id, device = found
        hass = request.app["hass"]
        manager = hass.data.get(DOMAIN)
        if manager is None:
            return None, self.json(
                {"error": "Habix Shortcuts non configurata"}, 503)
        user_id = device["user_id"]
        user = await hass.auth.async_get_user(user_id)
        return (hass, manager, device_id, user_id,
                bool(user and user.is_admin), user), None


class BootstrapView(_BaseView):
    url = "/api/habix_shortcuts/phone/bootstrap"
    name = "api:habix_shortcuts:phone_bootstrap"

    async def get(self, request: web.Request) -> web.Response:
        actor, error = await self._actor(request)
        if error:
            return error
        hass, manager, _device_id, user_id, is_admin, user = actor
        api = _phone_api(hass)
        if api is None:
            shopping = _shopping_unavailable()
        else:
            try:
                shopping = _normalize_shopping(
                    await _call_api(api.async_summary, user_id))
            except Exception:  # noqa: BLE001 - widget onesto, non rotto
                _LOGGER.exception("Smart Basket phone_api summary fallita")
                shopping = _shopping_unavailable()
        return self.json({
            "user": {"id": user_id,
                     "name": (user.name if user else "") or ""},
            "shopping": shopping,
            "shortcuts": manager.phone_shortcuts(user_id, is_admin),
        })


class SuggestionsView(_BaseView):
    url = "/api/habix_shortcuts/phone/shopping/suggestions"
    name = "api:habix_shortcuts:phone_suggestions"

    async def get(self, request: web.Request) -> web.Response:
        actor, error = await self._actor(request)
        if error:
            return error
        hass, _manager, _d, user_id, _a, _u = actor
        api = _phone_api(hass)
        if api is None:
            return self.json(
                {"error": "Lista spesa non disponibile"}, 503)
        query = request.query.get("q", "")
        try:
            result = await _call_api(api.async_suggestions, query, user_id)
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Smart Basket phone_api suggestions fallita")
            return self.json(
                {"error": "Lista spesa non disponibile"}, 503)
        items = result.get("suggestions") if isinstance(result, dict) \
            else result
        suggestions = []
        for item in items or []:
            if isinstance(item, dict) and item.get("name"):
                suggestions.append({
                    "name": str(item["name"]),
                    "category": item.get("category") or "",
                    "source": item.get("source") or "",
                })
            elif isinstance(item, str):
                suggestions.append({"name": item, "category": "",
                                    "source": ""})
        return self.json({"suggestions": suggestions})


class ShoppingAddView(_BaseView):
    url = "/api/habix_shortcuts/phone/shopping/add"
    name = "api:habix_shortcuts:phone_shopping_add"

    async def post(self, request: web.Request) -> web.Response:
        actor, error = await self._actor(request)
        if error:
            return error
        hass, _manager, _d, user_id, _a, _u = actor
        api = _phone_api(hass)
        if api is None:
            return self.json(
                {"error": "Lista spesa non disponibile"}, 503)
        try:
            payload = validate_shopping_add(await request.json())
        except ShortcutError as err:
            return self.json({"error": str(err)}, 400)
        except Exception:  # noqa: BLE001 - body non JSON
            return self.json({"error": "Richiesta non valida"}, 400)
        try:
            result = await _call_api(
                api.async_add, payload["name"], payload["quantity"],
                payload["unit"], user_id, payload=payload)
            summary = None
            if isinstance(result, dict):
                summary = result.get("shopping") or result
            if not summary or "count" not in summary:
                summary = await _call_api(api.async_summary, user_id)
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Smart Basket phone_api add fallita")
            return self.json(
                {"error": "Lista spesa non disponibile"}, 503)
        shopping = _normalize_shopping(summary)
        return self.json({"ok": True, "shopping": {
            "count": shopping["count"], "recent": shopping["recent"]}})


class ShortcutRunView(_BaseView):
    url = "/api/habix_shortcuts/phone/shortcuts/{shortcut_id}/run"
    name = "api:habix_shortcuts:phone_shortcut_run"

    async def post(self, request: web.Request,
                   shortcut_id: str) -> web.Response:
        actor, error = await self._actor(request)
        if error:
            return error
        _hass, manager, device_id, user_id, is_admin, _u = actor
        try:
            # Dal telefono/widget: origine fissata qui lato server
            # (dispositivo abbinato autenticato dal token), conferma
            # identità obbligatoria se sensibile o attivata.
            # notify=False:
            # la sfida è già in mano all'utente, niente notifica
            # Companion doppia.
            run = await manager.async_start_run(
                shortcut_id, user_id, is_admin, device_id=device_id,
                notify=False, source="phone")
        except ShortcutError as err:
            status = {"not_found": 404, "not_allowed": 403}.get(
                err.code, 400)
            return self.json({"error": str(err)}, status)
        return self.json({
            "run_id": run["run_id"],
            "state": run["state"],
            "requires_fingerprint": run["requires_fingerprint"],
            "requires_identity": run["requires_fingerprint"],
            "challenge_id": run["challenge_id"],
        })


class RunStatusView(_BaseView):
    url = "/api/habix_shortcuts/phone/runs/{run_id}"
    name = "api:habix_shortcuts:phone_run_status"

    async def get(self, request: web.Request,
                  run_id: str) -> web.Response:
        actor, error = await self._actor(request)
        if error:
            return error
        _hass, manager, _d, user_id, is_admin, _u = actor
        run = manager.get_run(run_id, user_id, is_admin)
        if run is None:
            return self.json({"error": "Esecuzione non trovata"}, 404)
        public = manager.public_run(run)
        return self.json({key: public[key] for key in (
            "run_id", "shortcut_id", "name", "state", "message",
            "steps", "started_at", "finished_at", "auth_method")})


def async_register_views(hass: HomeAssistant) -> None:
    for view in (BootstrapView, SuggestionsView, ShoppingAddView,
                 ShortcutRunView, RunStatusView):
        hass.http.register_view(view())
