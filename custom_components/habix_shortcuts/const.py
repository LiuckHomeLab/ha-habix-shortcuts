"""Costanti Habix Shortcuts."""

DOMAIN = "habix_shortcuts"
VERSION = "0.1.4"

# Pannello per tutti gli utenti (non solo admin): ognuno crea e usa i
# propri shortcut; i permessi veri sono verificati lato server.
FRONTEND_URL = "/habix_shortcuts"
PANEL_URL_PATH = "habix-shortcuts"
PANEL_ELEMENT = f"habix-shortcuts-panel-{VERSION.replace('.', '-')}"
PANEL_TITLE = "Habix Shortcuts"
PANEL_ICON = "mdi:gesture-tap-button"
PANEL_URL = "/habix_shortcuts/habix-shortcuts-panel.js"

# Conferma identità tramite Habix Confirm (integrazione separata, opzionale a
# runtime: senza, gli shortcut sensibili non partono e lo dicono).
CONFIRM_DOMAIN = "habix_confirm"
CONFIRM_ACTION_ID = "habix_shortcuts.run"
EVENT_CONFIRMED = "habix_confirm_confirmed"
EVENT_DENIED = "habix_confirm_denied"
FINGERPRINT_TTL_SECONDS = 90

# Lista spesa delegata a Smart Basket se presente.
SMART_BASKET_DOMAIN = "smart_basket"

# Allarme Fracarro: comando confermato dal suo coordinator, il codice
# non passa mai da Shortcuts né dal telefono.
FRACARRO_DOMAIN = "fracarro_defender"

MAX_AUDIT_RUNS = 100
