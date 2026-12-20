# Batch F7: Console, so no back-end feature is out of reach

## What the audit showed

The back end has hundreds of services. The F1 to F6 screens call 288 of them. 287 more were reachable only through the old
115-panel console, which is a separate page, and about 10 were reachable from nowhere.

## Console (`/console`, staff roles)

- `GET /console/catalog` lists the services the signed-in roles may run (`bff/f7-console.ts`). The server still checks every call.
- `/console` groups the features, searches by name, code or description, and opens each with its real form (`f7/ConsolePage.tsx`).
  It reuses the old console's declarative panels and form (`b5/kit`), restyled with the app's tokens (`f7/console.css`) and
  sized for a phone (44 px controls, single-column results).
- Available to trainer, assessor, verifier, coordinator and administrator; a learner gets no Console and the catalog reports
  `staff: false`. Feature names and forms are in English (they come from the spec files); the Console's own words are in English and Kiswahili.
- Navigation entry `nav7.console`, shipped by batch F7.

## Bugs found and fixed while doing it

- Raising `CURRENT_BATCH` to F7 without adding F7 to the order list in `bff/personas.ts` made every navigation item except Console
  disappear. Caught by the all-screens sweep, fixed, and covered by a test.
- The F6 "Usage coverage" navigation entry used an icon name that does not exist (`chart-bars`); now `list`.
- The Portfolio status filter bar overflowed a phone screen; now scrolls inside its own bar.

## Finding that needs a decision (not built)

The "Configure ..." services for portfolio templates (ADM-003), sampling rules (ADM-009), export templates (ADM-011),
evidence-quality checklists (ADM-016) and accommodations (ACC-010) are **validators**. They check a settings object and
report problems; none of them stores anything, and no other part of the system reads the result. In the Console they ask for raw
JSON. A designed screen would only be a friendlier checker. Real configuration would need a settings store, a save/approve flow,
and the sampling, export, checklist and accommodation features reading from it. That is a larger piece of work and is proposed for F8.

## Tests

`tests/f7/console.test.ts` (5): catalog per role, every Console panel maps to a real service, navigation entries, Kiswahili parity,
and the batch-order regression.
The older 2,602 tests: 2,600 pass; the 2 failures are the environmental ones that also fail on F5 (`POE-AUTO-018` live health probes, `POE-TST-020` real PostgreSQL). The 9 F6 and F7 tests pass. `npm test` did not list `tests/f6` or `tests/f7` until now; it does from F7.

## Known, not fixed

`/audit` was flagged once by the sideways-scroll check on a phone width and could not be reproduced at the element level.
