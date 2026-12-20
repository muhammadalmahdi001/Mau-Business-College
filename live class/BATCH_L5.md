# Batch L5 - real screens for features that had none (parts 1 and 2)

Goal (from the brief): every feature that needs a screen gets a hand-made one; no auto-generated forms.

## Where things stood (measured, not estimated)
`node tools/frontend-wiring.mjs` then `node tools/route-coverage.mjs` (new). It counts backend routes that some frontend screen calls.
- Start of L5: 425 of 1,848 routes reachable from a screen.
- After part 1: 725 of 1,848 (274 of the gain is the Automations screen, which reaches every automation's status and settings).
- Not reachable yet: 1,123 routes in 227 groups. Of these about 910 are reads (reports, checks), 460 are writes; ~45 are machine or drill routes that need no screen. Full list: `registers/ROUTE_COVERAGE.json`.

## Built in part 1 (all run against the real server in jsdom: `node --test tools/ui/l5-screens.test.mjs`)
1. Admin > Automations (`views/admin/automations.js`): all 202 automations - search, filter, switch on/off, run once, last result, settings with a box matched to each value (switch / number / text).
2. Admin > Timetable rules (`views/admin/timetable-rules.js`): public + college holidays (add/remove, block-booking switch), assessment weeks per cohort, six timetable health checks.
3. Trainer, in class > Teaching tools, five new screens (`tools/class-controls.js`): Exam mode, Announcements, Chat control (slow mode + timeouts), Poll queue (prepare, reorder, launch), Breakout rooms (preview, create, balance).
Also: Kiswahili for every new sentence (319 unit tests pass), `tools/route-coverage.mjs`, `tools/ui/l5-harness.mjs`.

## Built in part 2
4. Trainer, in class > Live monitor (`tools/class-live.js`): ten plain-sentence tiles (who is here vs quorum, seats, staff ratio, pace feedback, poll cadence, raised hands, waiting room, quiet students, expected arrivals, drop-off), refreshing every 15 seconds.
5. Trainer, in class > Plan and share: what students may share (surface policy), agenda builder with timing check and "use this agenda", links to lessons in the college LMS (add, remove, check).
6. Trainer > After class: students needing attention, competency table, feedback sentiment, why students were late or left early, attendance records to double-check.
7. Admin > Connections (`views/admin/connections.js`): the LMS approved websites and lesson address pattern. Trainers' LMS links are refused until an admin fills this in; the trainer screen says so in words.
Coverage after part 2: see `registers/ROUTE_COVERAGE.json` (run `node tools/frontend-wiring.mjs && node tools/route-coverage.mjs`).

## Not checked
No real browser run: layout, spacing and phone width of these screens are untested. Kiswahili is machine-written and needs a native reader, like the rest of learn-sw.js. Screens reuse existing classes only; no new CSS.

## Next tranches (largest uncovered groups, by who uses them)
- L5-B Trainer in class: sessions/:sid/b11 (40), b7 (25), b4 (21), b5 (21), b8, b12, l4 (18): pin, share policy, lms links, recordings chapters/clips, competency, multi-device.
- L5-C Admin: Privacy and data rights (b6/privacy, b5/governance, b12 retention/transfers), Security watch (b8/secure, b9/secure, b6/security, b10/sec), System health (b8/ops, b7/ops, b9/ops), Capacity (b9/cap 32), Proof/evidence (b9/proof 31, mostly writes), Comms (b8/comms 19).
- L5-D Learner and parent: b4/learners (19), b5/learners (14), b5/student (10), b9/attend, b8/attend, b9/live.
- L5-E Reports: b9/reports (20), b8/reports (14), b9/assess, b8/assess, b5/quality - one reports screen per audience, not one per report.
