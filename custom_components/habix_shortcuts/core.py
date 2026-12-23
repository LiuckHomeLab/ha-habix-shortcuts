"""Logica pura Habix Shortcuts: validazione, permessi, sensibilità.

Nessun import di Home Assistant: questo modulo è testabile fuori da HA
(tests/) e contiene le regole che il server applica sempre, anche se
pannello o telefono provassero a aggirarle.
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Callable

# Azioni curate: solo queste, dominio per dominio. Niente servizi
# arbitrari: uno shortcut non è un'automazione travestita.
ACTIONS: dict[str, tuple[str, ...]] = {
    "light": ("turn_on", "turn_off", "toggle"),
    "switch": ("turn_on", "turn_off", "toggle"),
    "input_boolean": ("turn_on", "turn_off", "toggle"),
    "fan": ("turn_on", "turn_off", "toggle"),
    "cover": ("open_cover", "close_cover", "stop_cover"),
    "lock": ("lock", "unlock"),
    "alarm_control_panel": ("alarm_arm_away", "alarm_disarm"),
    "script": ("turn_on",),
    "scene": ("turn_on",),
}
CURATED_DOMAINS = tuple(ACTIONS)

# Azioni sensibili: dal widget/app Habix (e dal servizio) conferma identità
# obbligatoria, non disattivabile, forzata lato server. Dal pannello
# HA l'utente è già autenticato: niente conferma identità, restano i permessi
# per utente. script.turn_on è sensibile perché uno script può
# contenere qualsiasi cosa.
SENSITIVE_ACTIONS = {
    ("alarm_control_panel", "alarm_disarm"),
    ("cover", "open_cover"),
    ("lock", "unlock"),
    ("script", "turn_on"),
}

# Icone ammesse (lista chiusa, mdi).
ICONS = (
    "mdi:gesture-tap-button",
    "mdi:home",
    "mdi:home-import-outline",
    "mdi:home-export-outline",
    "mdi:weather-night",
    "mdi:white-balance-sunny",
    "mdi:movie-open",
    "mdi:sofa",
    "mdi:bed",
    "mdi:garage",
    "mdi:gate",
    "mdi:shield-home",
    "mdi:lightbulb",
    "mdi:fan",
    "mdi:lock",
    "mdi:car",
    "mdi:briefcase",
    "mdi:coffee",
    "mdi:party-popper",
    "mdi:play-circle",
)

MAX_NAME_LEN = 60
MAX_STEPS = 30
MAX_WAIT_SECONDS = 3600
MAX_WAIT_STATE_TIMEOUT = 600
DEFAULT_WAIT_STATE_TIMEOUT = 60
MAX_CONDITION_STATE_LEN = 64

_ENTITY_RE = re.compile(r"^[a-z][a-z0-9_]*\.[a-z0-9_]+$")
_FORBIDDEN_DATA_KEYS = ("code", "password", "token", "secret", "pin")

ACTION_LABELS = {
    "turn_on": "Accendi",
    "turn_off": "Spegni",
    "toggle": "Inverti",
    "open_cover": "Apri",
    "close_cover": "Chiudi",
    "stop_cover": "Ferma",
    "lock": "Chiudi a chiave",
    "unlock": "Apri la serratura",
    "alarm_arm_away": "Inserisci l'allarme",
    "alarm_disarm": "Disarma l'allarme",
}

# Stato atteso dopo un'azione (verifica esito). toggle/script/scena e
# stop_cover non hanno uno stato atteso univoco: vale l'esito del
# servizio.
EXPECTED_STATE: dict[tuple[str, str], str] = {
    ("light", "turn_on"): "on",
    ("light", "turn_off"): "off",
    ("switch", "turn_on"): "on",
    ("switch", "turn_off"): "off",
    ("input_boolean", "turn_on"): "on",
    ("input_boolean", "turn_off"): "off",
    ("fan", "turn_on"): "on",
    ("fan", "turn_off"): "off",
    ("cover", "open_cover"): "open",
    ("cover", "close_cover"): "closed",
    ("lock", "lock"): "locked",
    ("lock", "unlock"): "unlocked",
    ("alarm_control_panel", "alarm_arm_away"): "armed_away",
    ("alarm_control_panel", "alarm_disarm"): "disarmed",
}


class ShortcutError(Exception):
    """Errore mostrato all'utente, con codice per HTTP/websocket."""

    def __init__(self, message: str, code: str = "invalid") -> None:
        super().__init__(message)
        self.code = code


def domain_of(entity_id: str) -> str:
    return entity_id.split(".", 1)[0] if "." in entity_id else ""


def is_sensitive_step(step: dict[str, Any]) -> bool:
    if step.get("type") != "action":
        return False
    return (domain_of(step.get("entity_id", "")), step.get("action")) \
        in SENSITIVE_ACTIONS


def is_sensitive(shortcut: dict[str, Any]) -> bool:
    return any(is_sensitive_step(s) for s in shortcut.get("steps", []))


# Canali d'ingresso, determinati lato server dal punto di entrata
# (websocket pannello / endpoint telefono / servizio), mai da un flag
# dichiarato dal client: gli schemi non accettano nessuna origine.
SOURCE_PANEL = "panel"
SOURCE_PHONE = "phone"
SOURCE_SERVICE = "service"
RUN_SOURCES = (SOURCE_PANEL, SOURCE_PHONE, SOURCE_SERVICE)
# Il pannello è dentro HA con utente autenticato: niente conferma.
# Widget/app e servizio/automazioni non sono una sessione HA
# interattiva: conferma identità (impronta o PIN del telefono, a
# seconda del metodo registrato in Habix Confirm) se sensibile o
# se l'utente l'ha attivata.
FINGERPRINT_SOURCES = (SOURCE_PHONE, SOURCE_SERVICE)


def requires_fingerprint(shortcut: dict[str, Any]) -> bool:
    """Conferma identità da widget/servizio: se richiesta o sensibile."""
    return bool(shortcut.get("require_fingerprint")) or is_sensitive(shortcut)


def fingerprint_required_for_source(shortcut: dict[str, Any],
                                    source: str) -> bool:
    """Decisione conferma per canale d'ingresso (lato server)."""
    return source in FINGERPRINT_SOURCES and requires_fingerprint(shortcut)


def steps_hash(steps: list[dict[str, Any]]) -> str:
    canonical = json.dumps(steps, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def sensitive_summary(shortcut: dict[str, Any],
                      names: dict[str, str] | None = None) -> str:
    labels = [step_label(s, names) for s in shortcut.get("steps", [])
              if is_sensitive_step(s)]
    if labels:
        return "Conferma la tua identità per: " + "; ".join(labels) + "."
    return "Conferma la tua identità per eseguire questo shortcut."


def step_label(step: dict[str, Any],
               names: dict[str, str] | None = None) -> str:
    names = names or {}
    kind = step.get("type")
    if kind == "action":
        name = names.get(step.get("entity_id", ""), step.get("entity_id", ""))
        verb = ACTION_LABELS.get(step.get("action", ""), step.get("action", ""))
        if domain_of(step.get("entity_id", "")) in ("script", "scene"):
            return f"Esegui {name}"
        return f"{verb} {name}".strip()
    if kind == "condition":
        name = names.get(step.get("entity_id", ""), step.get("entity_id", ""))
        op = "è" if step.get("operator") == "is" else "non è"
        return f"Solo se {name} {op} {step.get('state', '')}"
    if kind == "wait":
        return f"Attendi {step.get('seconds', 0)} s"
    if kind == "wait_state":
        name = names.get(step.get("entity_id", ""), step.get("entity_id", ""))
        return f"Attendi che {name} sia {step.get('state', '')}"
    return "Passo"


def verify_timeout(domain: str) -> int:
    """Secondi di attesa per la conferma dello stato dopo un'azione."""
    if domain in ("cover", "alarm_control_panel"):
        return 60
    return 30


# ---------------------------------------------------------------- permessi

def can_view(shortcut: dict[str, Any], user_id: str, is_admin: bool) -> bool:
    return bool(is_admin or shortcut.get("owner_id") == user_id
                or user_id in (shortcut.get("user_ids") or []))


def can_edit(shortcut: dict[str, Any], user_id: str, is_admin: bool) -> bool:
    return bool(is_admin or shortcut.get("owner_id") == user_id)


def can_run(shortcut: dict[str, Any], user_id: str, is_admin: bool) -> bool:
    return bool(shortcut.get("enabled", True)) \
        and can_view(shortcut, user_id, is_admin)


# ------------------------------------------------------------- validazione

def _check_entity(entity_id: Any, exists: Callable[[str], bool],
                  what: str) -> str:
    if not isinstance(entity_id, str) or not _ENTITY_RE.match(entity_id):
        raise ShortcutError(f"{what}: entità non valida")
    if not exists(entity_id):
        raise ShortcutError(f"{what}: entità {entity_id} non trovata")
    return entity_id


def _check_state(value: Any, what: str) -> str:
    if not isinstance(value, str) or not value.strip() \
            or len(value.strip()) > MAX_CONDITION_STATE_LEN:
        raise ShortcutError(f"{what}: stato non valido")
    return value.strip()


def _check_seconds(value: Any, what: str, maximum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)) \
            or int(value) != value or not 1 <= int(value) <= maximum:
        raise ShortcutError(
            f"{what}: durata tra 1 e {maximum} secondi")
    return int(value)


def _validate_data(data: Any, what: str) -> dict[str, Any]:
    if data is None:
        return {}
    if not isinstance(data, dict) or len(data) > 10:
        raise ShortcutError(f"{what}: dati aggiuntivi non validi")
    out: dict[str, Any] = {}
    for key, value in data.items():
        if not isinstance(key, str) or not key \
                or any(bad in key.lower() for bad in _FORBIDDEN_DATA_KEYS):
            raise ShortcutError(
                f"{what}: campo «{key}» non ammesso in uno shortcut")
        if not isinstance(value, (str, int, float, bool)) \
                or (isinstance(value, str) and len(value) > 200):
            raise ShortcutError(f"{what}: valore di «{key}» non valido")
        out[key] = value
    return out


def validate_step(step: Any, exists: Callable[[str], bool],
                  index: int) -> dict[str, Any]:
    what = f"Passo {index + 1}"
    if not isinstance(step, dict):
        raise ShortcutError(f"{what}: formato non valido")
    kind = step.get("type")
    if kind == "action":
        entity_id = _check_entity(step.get("entity_id"), exists, what)
        domain = domain_of(entity_id)
        if domain not in ACTIONS:
            raise ShortcutError(
                f"{what}: dominio {domain} non ammesso negli shortcut")
        action = step.get("action")
        if action not in ACTIONS[domain]:
            raise ShortcutError(
                f"{what}: azione {action!r} non ammessa per {domain}")
        out: dict[str, Any] = {"type": "action", "action": action,
                               "entity_id": entity_id}
        data = _validate_data(step.get("data"), what)
        if data:
            out["data"] = data
        return out
    if kind == "condition":
        entity_id = _check_entity(step.get("entity_id"), exists, what)
        operator = step.get("operator")
        if operator not in ("is", "is_not"):
            raise ShortcutError(f"{what}: confronto non valido")
        return {"type": "condition", "entity_id": entity_id,
                "operator": operator,
                "state": _check_state(step.get("state"), what)}
    if kind == "wait":
        return {"type": "wait",
                "seconds": _check_seconds(step.get("seconds"), what,
                                          MAX_WAIT_SECONDS)}
    if kind == "wait_state":
        entity_id = _check_entity(step.get("entity_id"), exists, what)
        timeout = step.get("timeout_seconds", DEFAULT_WAIT_STATE_TIMEOUT)
        return {"type": "wait_state", "entity_id": entity_id,
                "state": _check_state(step.get("state"), what),
                "timeout_seconds": _check_seconds(
                    timeout, what, MAX_WAIT_STATE_TIMEOUT)}
    raise ShortcutError(f"{what}: tipo non valido")


def validate_shortcut(payload: Any, exists: Callable[[str], bool],
                      valid_user_ids: set[str] | None = None,
                      ) -> dict[str, Any]:
    """Normalizza e valida uno shortcut dal pannello (senza id/owner).

    La conferma identità da widget/servizio viene forzata a True se c'è
    un'azione sensibile: il client non può spegnerla nemmeno
    mandando require_fingerprint falso. Dal pannello HA autenticato
    non viene mai chiesta.
    """
    if not isinstance(payload, dict):
        raise ShortcutError("Shortcut non valido")
    name = payload.get("name")
    if not isinstance(name, str) or not name.strip() \
            or len(name.strip()) > MAX_NAME_LEN:
        raise ShortcutError(
            f"Nome obbligatorio, massimo {MAX_NAME_LEN} caratteri")
    icon = payload.get("icon") or ICONS[0]
    if icon not in ICONS:
        raise ShortcutError("Icona non ammessa")
    steps_raw = payload.get("steps")
    if not isinstance(steps_raw, list) or not steps_raw:
        raise ShortcutError("Aggiungi almeno un passo")
    if len(steps_raw) > MAX_STEPS:
        raise ShortcutError(f"Massimo {MAX_STEPS} passi per shortcut")
    steps = [validate_step(s, exists, i) for i, s in enumerate(steps_raw)]
    if not any(s["type"] == "action" for s in steps):
        raise ShortcutError("Serve almeno un'azione")
    user_ids_raw = payload.get("user_ids") or []
    if not isinstance(user_ids_raw, list) \
            or not all(isinstance(u, str) for u in user_ids_raw):
        raise ShortcutError("Utenti non validi")
    user_ids = list(dict.fromkeys(user_ids_raw))
    if valid_user_ids is not None:
        unknown = [u for u in user_ids if u not in valid_user_ids]
        if unknown:
            raise ShortcutError("Uno degli utenti scelti non esiste")
    out = {
        "name": name.strip(),
        "icon": icon,
        "user_ids": user_ids,
        "enabled": bool(payload.get("enabled", True)),
        "require_fingerprint": bool(payload.get("require_fingerprint")),
        "stop_on_failure": bool(payload.get("stop_on_failure", True)),
        "notify_on_finish": bool(payload.get("notify_on_finish")),
        "steps": steps,
    }
    if is_sensitive(out):
        out["require_fingerprint"] = True
    return out


def validate_shopping_add(payload: Any) -> dict[str, Any]:
    """Input telefono per la lista spesa (poi delegata a Smart Basket)."""
    if not isinstance(payload, dict):
        raise ShortcutError("Richiesta non valida")
    name = payload.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 120:
        raise ShortcutError("Nome articolo obbligatorio")
    quantity = payload.get("quantity", 1)
    if isinstance(quantity, bool) \
            or not isinstance(quantity, (int, float)) \
            or not 0 < quantity <= 999:
        raise ShortcutError("Quantità non valida")
    unit = payload.get("unit") or ""
    if not isinstance(unit, str) or len(unit) > 20:
        raise ShortcutError("Unità non valida")
    return {"name": name.strip(), "quantity": quantity,
            "unit": unit.strip()}
