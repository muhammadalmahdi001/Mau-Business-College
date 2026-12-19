# CLAUDE.md: frontend batch brief (read this first, then stop exploring)

You are continuing the MAU Business College LMS **frontend**. Backend is largely complete. The job of every batch from here is to replace generated forms with **real, hand-built screens** and to mark the register when you do.

## Why this exists
Most routes are only reachable through generated forms (designed feature pages in `frontend/src/lib/features`, `lib/ops-configs`, the A42-A46 consoles, the A47 workspace). The owner wants a fully built frontend: real screens people can use without knowing ids, JSON or route names.

## The register: `docs/MEASUR_FRONTEND_REGISTER.xlsx`
Box colours (the Box cell colours itself from the Status column):
- **BLUE = Done**: every route of the feature is called by a hand-built, routed screen.
- **YELLOW = Partial**: some routes hand-built, the rest only on a generated form.
- **BLANK = Unbuilt**: only generated forms.

Sheets: `Summary` (formulas) | `Features` (1,990 rows: 1,915 LMS register codes + 75 `OTH-*` groups for routes with no register code) | `Routes` (4,493 backend routes, one per row) | `Build queue` (router files, most remaining routes first) | `Not needed` (server-side rules, webhooks).
State at A66 (static check): 1,981 Done, 8 Partial, 1 Unbuilt; 4,484 of 4,493 routes (99.8%) are on hand-built screens, 9 are generated-only (machine endpoints and three that need a list route first; see docs/NEXT_BATCH.md).

### How to use it
1. Open `Build queue`. Take the top router files. Open `Features` filtered to those codes and `Routes` filtered to that router to see exactly which routes still lack a screen and which generated page they sit on.
2. Do **not** re-inspect rows that are Done. Only go through what is listed as Partial/Unbuilt.
3. Build the screens (below). Prefer one desk per router file that covers all of its remaining routes, so whole features flip to blue.
4. **Mark when done:** run `python3 scripts/fe-register.py --batch <id>` from the repo root (needs `npm install` in `frontend/` once, because it bundles the feature specs with esbuild). It re-reads the code, recomputes every Status, writes the batch id into **Built in batch** for rows that improved, and keeps the **Override** and **Notes** columns. Then run `python3 /mnt/skills/public/xlsx/scripts/recalc.py docs/MEASUR_FRONTEND_REGISTER.xlsx` if that skill is available so the Summary caches update.
5. If a real screen is not detected (path built at run time), fix it by using a literal or a `const BASE = "/registry-xxx"` plus template literal so the scanner sees it. Only if that is impossible, type `Done` or `Partial` in **Override** and put the file in **Notes**.
6. Never mark a row Done by hand without a screen that calls the routes.

### What the scanner counts as a hand-built screen
A routed file (reachable from a `<Route>` in `App.tsx` by relative imports) outside `lib/features`, `lib/ops-configs`, `lib/workspace`, `pages|components/workspace`, `components/feature`, `pages/features`, `AdminA42..A46Console` and `OpsConsole`. A route counts when a string or template literal in that file resolves (per-file or imported `const`) to the route path, with the same method when readable (`useGet(...)` = GET, `act.run(path, "POST", ...)`, `method: "POST"`). Putting a call in a file nothing routes to does not count. Generated pages are left in place; do not delete them.

## Targets for each batch
- At least **10,000 lines of real frontend code** and **as many real screens as possible** (aim for 8-15 desks, each covering a whole router file or a whole module). Do not stop early; keep going down the queue.
- Do not touch the backend unless a screen cannot work without a fix; note any such fix in the batch notes.
- Every desk must call real routes. No mock data, no placeholder panels, no "coming soon".

## Build recipe (same as A59-A61)
Shared kits (reuse, do not rewrite): `components/portal/ui51.tsx` (`useGet`, `useAction`, `Loaded`), `ui56` (`Meter`, `TwoStep`), `ui57` (`Banner`, `asArr`, `rec`, `str`, `num`, `label`), `ui58` (`PersonPicker`, `useDirectory`), `ui59` (`ItemList`, `Panel`, `Tally`), `ui60` (`FormCard`, `Block`, `Select`, `TickGroup`, `LineList`, `RowGrid`, `State`, `Aside`), `ui61` (unit/assessment/course pickers, `AutoTable`, `FactList`, `YesNoList`, `TextFile`, `postDownload`).
1. Page file `pages/{admin,trainer,student}/XxxDesk.tsx` wrapping `PortalShell`, with tabs; panels in `components/portal/<area>/*.tsx`. Put the list of real routes in each file header.
2. Declare `const BASE = "/registry-xxx";` and call `${BASE}/...` so the scanner can see the path.
3. Wire it: lazy route in `App.tsx`, entry in `pages/admin/adminLinks.ts` / `pages/trainer/trainerLinks.ts` / student links, entry in `lib/role-access.ts` for admin pages, and add the slugs to a new `lib/routes<batch>.test.ts` (copy `routes61.test.ts`).
4. Check: `cd frontend && npx tsc --noEmit && npx vitest run && npx vite build`. All must pass. State plainly that screens were not run against a live backend.

## Design rules (the owner's standard)
- **Nothing asks for an id or JSON.** Pick people, programmes, courses, units, assessments, competencies from lists; edit lists row by row; show names, not uuids.
- Destructive actions use a two-step confirm. Forms say why Save is disabled. Show loading, empty and error states.
- Read response shapes defensively (`rowsIn`, `rec`, `AutoTable`) because the backend returns loosely typed records, and list the unverified shapes in the batch notes.
- Plain language labels; keyboard and screen-reader friendly (labels, roles, 44px targets).
- A desk replaces a generated form with a task-shaped screen (queue, case view, wizard, dashboard), not the same form restyled.

## Priority queue (from the register at A66)
Breadth is done: only 9 routes are generated-only and most are machine endpoints. The next batch's job is depth: run the A65 and A66 desks against a live backend and fix response shapes, states and validation. See `docs/NEXT_BATCH.md`. Always read each router's mount in `backend/src/index.ts`, pass `wire-desk.py` full paths, and never start an admin slug with `f`.

## End of batch (housekeeping)
1. Run the register script (above) and commit the xlsx.
2. Write `docs/A<batch>_BATCH_NOTES.md`: screens, routes, files, line count, unverified shapes, anything not done.
3. Delete the current `docs/CODEMAP.md` and `docs/NEXT_BATCH.md` and create new ones. `NEXT_BATCH.md` must tell the next agent exactly which router files / desks to build next and where (take them from the `Build queue` sheet), so it spends no tokens exploring.
4. Keep this file's queue table in step with the register.

## Caveats
Everything here is a static check: nothing has been clicked through or run against a live backend. Done means a routed hand-built page calls the routes, not that it is correct. 475 Done rows have no route of their own and rest on an earlier text-match check (Evidence type = Text match); treat them as weaker. 'Portal(s) (hint)' is a guess from router roles and the workspace map.
