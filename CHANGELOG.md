# Changelog

## 1.2.0 — Mobile layout and Setup navigation

- Reworked the mobile-first layout with safe-area support, compact controls, full-width source cards, clearer permission rows, and responsive Setup sheet.
- Changed the top-left Setup control into a visible gear link with the explicit `SETUP` label.
- Added `#setupOverlay` navigation, native CSS `:target` fallback, and a direct Setup bookmark path.
- Added cache-busting asset versions to avoid stale mobile CSS/JS after deployment.
- Replaced the previous duplicated stylesheet with one validated responsive stylesheet.
- Added documentation warning that a static-only frontend deployment is not a substitute for the persistent Node.js backend.
