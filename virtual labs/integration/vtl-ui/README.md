# Virtual Technology Lab: user interface

The Technology Lab's own screens, built to look and behave like the Virtual Business Lab (same top bar, side navigation, dashboard of panels, tables, badges and dark mode). It replaces the developer-style pages that used to be served from `vtl/web/`.

It is served by the **gateway** at `/vtl/`. Nothing inside `vtl/` or `vbl/` was changed, so `npm run preservation` still reports every original file byte-identical. The old pages are simply no longer reachable through the gateway.

## What people see

| Screen | For | What it does |
|---|---|---|
| Dashboard | everyone | Continue practising, what to do next, your practice figures, progress by area (and staff shortcuts) |
| Labs, an area | everyone | 17 friendly areas in four groups, with search; each exercise shows whether you have tried it |
| An exercise | everyone | Plain-language description, a proper form, results as figures, tables and notes, "Add to my portfolio" |
| My practice | everyone | Every exercise you have run; reopening one restores your last inputs |
| My portfolio | everyone | Work you submitted, its status, versions, feedback, and a download of your portfolio record |
| Staff tools | trainers, administrators | Timetable generator, exam seating planner and the other planning tools |

Three exercises have their own screens: the **network designer** (drag devices, join them, see weak points highlighted), the **timetable** (a weekly grid per group or lecturer, print, publish) and the **exam seating plan** (hall maps colour-coded by paper, register, print).

## What never reaches the interface

Developer and system features are kept out in three independent ways:

1. **The gateway filters the service list.** `GET /vtl/api/v1/services` returns no system jobs (autopilot), no portal plumbing (`PTL-*`), nothing listed under `hidden` in `catalogue.json`, and none of the developer-only fields (`untested`, `partial`, `auto`).
2. **The gateway only opens the doors the interface uses.** On the browser door (`/vtl/api/*`) the allow-list is: `GET services`, `POST services/<id>/run` (not for hidden services), `GET workspace[/<id>]`, `GET health`, and the employer e-signature links. Everything else, including `register`, `openapi.json`, `system/*`, `audit/*`, `auth/*` and `portal/*`, answers **403** for every role, and each refusal is written to the audit trail (`vtl.api_refused`).
3. **The interface itself never asks.** A test fails the build if any interface file mentions a developer endpoint.

The documented API alias (`/api/v1/vtl/*`) keeps its full contract for trainers and administrators (for example `system/status`) and is exactly as strict as the browser door for learners. The gateway reads the role claim only as a hint: a forged token is rejected by the lab on every path.

Feature codes (`AIL-011` and the like) are internal. They are used only to send a request. Text from the lab is scrubbed so a person reads exercise names instead: other exercises mentioned in advice become their names, operator settings (`VTL_*`) become a plain sentence, and internal account IDs are masked.

## How it is built

No build step and no dependencies: plain ES modules, served as they are.

```
catalogue.json     What the Lab shows: areas, groups, hidden and unlisted services, tools, overrides (read by the gateway AND the browser)
index.html         The shell (same structure as the Business Lab's)
css/base.css       A copy of the Business Lab's stylesheet (app.css), so both Labs share one design system
css/vtl.css        Additions: editors, network designer, timetable, seating, print
js/app.js          Shell, navigation, routing, sign-in handling
js/api.js          The only door to the lab's API (plain-language errors)
js/catalogue.js    Turns services into areas and exercises; picks an editor for each input; scrubs text
js/forms.js        The form engine (see below)
js/results.js      Turns any result into figures, tables, notes and chips; makes figures from the lab safe to show
js/exercise.js     The exercise page
js/tools.js        Network designer, timetable, exam seating
js/views.js        Dashboard, labs, area, practice, portfolio, staff tools, about
js/data.js         Attempts and portfolio, read from the lab's own records
js/ui.js, html.js, labels.js, session.js   Small shared pieces
```

**The page's policy forbids inline code and styles** (`script-src 'self'; style-src 'self'`). So there are no `style=""` attributes or inline handlers anywhere, progress bars are `<progress>`, and figures from the lab have their inline styles turned into attributes before display.

### Forms instead of JSON

Each input gets the editor that suits the example value the lab supplies:

| Example looks like | Editor |
|---|---|
| number, text, choice, long text | the matching control |
| list of numbers / list of text | one box, with a live count |
| list of flat records | editable table (add, remove, paste from a spreadsheet) |
| flat settings | name/value table |
| grid of numbers | number grid |
| nested records, maps of lists, nested settings | a card per item with labelled fields, add and remove, to any depth |
| empty or unknown | validated text box (and every nested editor has an "Edit as text (advanced)" switch) |

Blank cells keep `null` where the example uses it ("no limit"), and columns that mix numbers and text keep their numbers as numbers.

## Changing what is shown (no code)

Edit `catalogue.json`; the gateway reads it at start-up and the browser reads it on every load.

* `areas`, `groups`: friendly names, one-line descriptions, ordering.
* `hidden`: never listed and refused at the gateway. `unlisted`: used by a screen (the portfolio) but not browsable.
* `overrides`: replace an exercise's title or summary with plainer wording.
* `fieldOverrides`: hide an input (it keeps its default), or choose its editor, columns and hint.
* `starters`: exercises suggested to newcomers on the dashboard.
* `tools`: exercises that get a dedicated screen (`topology`, `timetable`, `seating`).

A test (`tests/integration/vtl-ui.test.mjs`) fails if a lab has no friendly area, if a feature code appears in a title or summary, or if two exercises would share an address.

## Gateway changes

`integration/gateway/vtl-ui.mjs` is new; `gateway.mjs` has a small hook (a `vtlApi` door, a filtered `services` response, and serving this folder). If the lab itself is down, `/vtl/` hands over to the usual outage handling (friendly page, JSON 503, audit entry).

## Tests

```
node --test tests/integration/vtl-ui.test.mjs      # this interface (12 tests)
node --test tests/integration/*.test.mjs tests/security/*.test.mjs tests/end-to-end/*.test.mjs
npm run preservation
```

Four older tests were updated because their subject genuinely changed: they asked the browser-facing gateway for the developer endpoints and the old page files. They now ask the lab directly where the lab's own behaviour is the point, and also assert the gateway refuses the same request.

## Known limits

* English only (the Business Lab also offers Kiswahili). Text is in one place per screen, ready to translate.
* No charts are drawn for results; figures the lab itself draws are shown.
* Trainers see their own practice and the staff tools. A class-level view would need new lab endpoints, which the original lab does not provide.
* "My portfolio" lists work through the lab's own portfolio manifest. If that service is unavailable it says so rather than showing an empty list.
