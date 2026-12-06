from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
HTML = (ROOT / "public" / "index.html").read_text(encoding="utf-8")
CSS = (ROOT / "public" / "style.css").read_text(encoding="utf-8")
JS = (ROOT / "public" / "app.js").read_text(encoding="utf-8")


class DashboardUITests(unittest.TestCase):
    def test_setup_link_is_visible_and_points_to_overlay(self):
        self.assertRegex(HTML, r'<a[^>]+id="setupButton"[^>]+href="#setupOverlay"')
        self.assertIn('<span>SETUP</span>', HTML)
        self.assertIn('id="setupOverlay"', HTML)

    def test_setup_has_native_anchor_fallback(self):
        self.assertIn('#setupOverlay:target { display: grid !important; }', CSS)
        self.assertIn("history.pushState({setup:true},'', '#setupOverlay')", JS)

    def test_setup_click_handler_is_delegated(self):
        self.assertIn("event.target.closest('[data-open-setup],#connectionSetup')", JS)
        self.assertIn('openSetup();', JS)

    def test_all_javascript_id_references_exist_in_html(self):
        ids = set(re.findall(r'\bid="([^"]+)"', HTML))
        refs = set(re.findall(r"\$\('([^']+)'\)", JS))
        self.assertFalse(refs - ids, f"Missing HTML IDs: {sorted(refs - ids)}")

    def test_mobile_breakpoints_and_safe_area_exist(self):
        self.assertIn('@media (max-width: 520px)', CSS)
        self.assertIn('@media (max-width: 360px)', CSS)
        self.assertIn('env(safe-area-inset-top)', CSS)
        self.assertIn('viewport-fit=cover', HTML)

    def test_asset_cache_busting_is_enabled(self):
        self.assertIn('/style.css?v=20261206-mobile-final', HTML)
        self.assertIn('/app.js?v=20261206-mobile-final', HTML)


if __name__ == "__main__":
    unittest.main(verbosity=2)
