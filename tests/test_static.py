"""Controlli statici: versioni allineate, contratti, pannello."""

import json
import os
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")
PKG = os.path.join(ROOT, "custom_components", "habix_shortcuts")


def read(*parts):
    with open(os.path.join(*parts), encoding="utf-8") as handle:
        return handle.read()


class StaticTest(unittest.TestCase):
    def test_manifest_order_and_version_alignment(self):
        manifest = json.loads(read(PKG, "manifest.json"))
        self.assertEqual(list(manifest)[:2], ["domain", "name"])
        self.assertEqual(list(manifest)[2:], sorted(list(manifest)[2:]))
        self.assertEqual(manifest["domain"], "habix_shortcuts")
        self.assertEqual(manifest["after_dependencies"],
                         ["habix_confirm", "smart_basket"])
        version = manifest["version"]
        self.assertIn(f'VERSION = "{version}"', read(PKG, "const.py"))
        panel = read(PKG, "frontend", "habix-shortcuts-panel.js")
        self.assertIn(f"habix-shortcuts-panel-{version.replace('.', '-')}",
                      panel)
        self.assertTrue(os.path.exists(
            os.path.join(ROOT, f"RELEASE-{version}.md")))

    def test_websocket_async_response_and_panel_rules(self):
        websocket = read(PKG, "websocket.py")
        self.assertIn("websocket_api.async_response", websocket)
        for command in ("list", "save", "delete", "run", "run_status"):
            self.assertIn(f'"{command}"', websocket)
        init = read(PKG, "__init__.py")
        self.assertIn("require_admin=False", init)
        self.assertIn("@callback", init)
        panel = read(PKG, "frontend", "habix-shortcuts-panel.js")
        for token in ("ha-menu-button", "#101112", "#1B1C1E",
                      "#1F4E5F", "#2F4F74", "#4B3F6E", "max-width:980px",
                      "Caricamento", "Riprova", "snapshot"):
            self.assertIn(token, panel)

    def test_fingerprint_origin_fixed_server_side(self):
        websocket = read(PKG, "websocket.py")
        self.assertIn('source="panel"', websocket)
        # Lo schema run accetta solo shortcut_id: nessun flag origine
        # o impronta dichiarato dal client.
        self.assertIn('"run": {vol.Required("shortcut_id"): str}',
                      websocket)
        http = read(PKG, "http_views.py")
        self.assertIn('source="phone"', http)
        init = read(PKG, "__init__.py")
        self.assertIn('source="service"', init)
        panel = read(PKG, "frontend", "habix-shortcuts-panel.js")
        self.assertIn("Conferma identità da widget", panel)
        self.assertIn("mai da questo pannello", panel)

    def test_entity_picker_replaces_native_selects(self):
        panel = read(PKG, "frontend", "habix-shortcuts-panel.js")
        self.assertNotIn("<select", panel)
        self.assertNotIn("_entityOptions", panel)
        for token in (
                "Prima scegli cosa deve fare, poi l'entità giusta",
                "picker-sheet", "picker-search", "Mostra altre",
                "Mostra anche helper tecnici", "visualViewport",
                "Disarmato", "Chiusa", "Accesa", "Spenta",
                "Recente", "Consigliata", "picker-cancel",
                "picker-confirm", "change-entity", "PICKER_PAGE = 8"):
            self.assertIn(token, panel)
        manager = read(PKG, "manager.py")
        for token in ('"area": area', '"icon":', '"device_class":',
                      '"helper":', '"hidden":'):
            self.assertIn(token, manager)

    def test_phone_contract_routes(self):
        http = read(PKG, "http_views.py")
        for route in (
                "/api/habix_shortcuts/phone/bootstrap",
                "/api/habix_shortcuts/phone/shopping/suggestions",
                "/api/habix_shortcuts/phone/shopping/add",
                "/api/habix_shortcuts/phone/shortcuts/{shortcut_id}/run",
                "/api/habix_shortcuts/phone/runs/{run_id}",
                "device_for_token", "401", "503"):
            self.assertIn(route, http)

    def test_panel_uses_integration_logo(self):
        panel = read(PKG, "frontend", "habix-shortcuts-panel.js")
        self.assertNotIn("TAP_SVG", panel)
        self.assertIn("LOGO_SVG", panel)
        self.assertIn("brand/icon.png", panel)
        self.assertIn("#f5b301", panel)
        self.assertIn("habix-shortcuts-grad-", panel)
        self.assertGreaterEqual(panel.count("${LOGO_SVG()}"), 3)

    def test_brand_files(self):
        for name in ("icon.png", "icon@2x.png", "logo.png", "logo@2x.png"):
            self.assertTrue(os.path.getsize(
                os.path.join(PKG, "brand", name)) > 0, name)


if __name__ == "__main__":
    unittest.main()
