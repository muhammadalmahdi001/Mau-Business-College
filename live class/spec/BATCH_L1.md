# Batch L1: live class frontend

What was done: a new frontend for the live class in the Portfolio of Evidence brand, wired to the backend, plus a frontend register.

- Design system, shell, routing, API client, i18n (English, Kiswahili), keyboard shortcuts, quick menu, installable app.
- Screens for learner, trainer, administrator and auditor; the full classroom with 14 tabs.
- `tools/frontend-wiring.mjs` proves every frontend API call matches a backend route.
- `tools/e2e/` holds the browser checks that were run.
- Registers: `registers/FRONTEND_REGISTER_L1.md` and `.xlsx`.

Fixed along the way: `core/http.js` now serves `.woff2`, `.ico` and `.webmanifest` with the right content types.

Left for later: automated test suite, print styles, high-contrast mode, live captions, separate breakout audio, push notification screens, translation of the remaining text.
