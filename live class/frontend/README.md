# MAU Business College Live Class frontend (batch L1)

No build step. The browser loads `index.html`, which loads ES modules from `js/` and one stylesheet entry, `app.css`.

```
index.html            shell, fonts preload, manifest
app.css               imports css/tokens, base, components, layout, views, room, compat
sw.js                 delegates to sw-offline.js and sw-push.js (earlier batches)
css/                  design tokens and styles in the MAU Business College brand (matches the main portal)
fonts/                Inter, Fraunces and IBM Plex Mono (portal fonts), plus Figtree for old board text, self-hosted
js/app.js             boot, routes, shell
js/core/              dom builder, api client, router, session, errors, i18n, shortcuts, offline
js/ui/                buttons, chips, fields, tables, tabs, dialogs, menus, charts, palette
js/layout/shell.js    sidebar, top bar, search, notifications
js/views/             pages by role; views/admin/ holds the administration tabs
js/room/              classroom: stage, controls, tabs, device test, replay player
js/locales/           English and Kiswahili
js/live, js/shared    browser modules from earlier batches (kept and used by the room)
js/smartkit.js        renders backend catalog features as cards (kept)
```

Wiring check: `node tools/frontend-wiring.mjs` boots the server in memory and proves every API call in `js/` has a matching backend route. It writes `frontend/WIRING.json`.

Formatting: Prettier with `.prettierrc.json` at the repo root.


## Batch L2 (learner experience)

New code lives in `js/learn/` (shared helpers, `lib/` for pure logic), `js/views/learn/` (screens), `js/room/` (captions, My notes,
phone dock), `css/learn.css`, `css/contrast.css`, `css/print.css`, and `js/locales/learn-sw.js` (Kiswahili). Screens use
`lt('English sentence')` for text: the English is the key, and a missing Kiswahili entry shows English. See `BATCH_L2.md`.

## Branding (batch L8): MAU Business College

The app now looks like the MAU Business College main portal: cream page, white sidebar with the college logo centred,
gold group labels, navy primary buttons, gold bar on the current menu item, Fraunces headings and Inter text.

- Name and logo live in one place: `js/core/brand.js` (screens) and `src/lib/brand.js` (server-made documents).
- Logo files: `brand/logo.png` (720px), `brand/logo-small.png` (240px), favicons and app icons in `brand/`, `favicon.png`.
  Full-resolution masters are in `assets/brand/` (not served). To swap the logo, replace those PNGs and regenerate
  `LOGO_DATA_URI` in `src/lib/brand.js` (base64 of `brand/logo-small.png`).
- Colours are the portal's: navy `#1b3a4b`, gold `#e8a33d`, paper `#f7f5ef`, line `#d8d2c4`. Token names in
  `css/tokens.css` (`--green`, `--amber`, `--mint` …) were kept so no screen had to change.
- Internal identifiers (storage keys, package name, service names, the portal SDK element `measur-live-class`) still
  say "measur" on purpose: renaming them would sign people out and break the embed.
