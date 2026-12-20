# Batch 12 - Agent workflows screen

## Built
Agents > Workflows: list, create, check, edit (saves a new version), trial run, publish, unpublish, version list, go back, run. Run is hidden with an explanation until a version is published. No backend changes.

## Checked
tsc and build clean. browser_smoke.py and browser_smoke11.py passed before the change. After it, browser_smoke11.py was re-run, and the new browser_smoke12.py clicks through check, trial run, publish, unpublish, save, go back and run (staff only).
"Run" is checked only as far as a run being recorded, not that it succeeds (web search may fail offline).

## Fixed while testing (in the new screen)
Confirm button label was wrong; Run was offered on an unpublished workflow (backend answers 409).

## Not done
- Screens: INS decisions, process management; none.
- All never-clicked write actions.
- Staff, trainer and student coverage of Security, Connections and Help desk queue. Workflows not checked as trainer or student.
- Backend gap not worked, BLACK items not attempted (not assessed). API.md unchanged as no routes changed.

## Continued: Teams and Tests
Agents > Teams: list, create (one-after-another and all-at-once only; supervisor and debate need settings this form does not have), run. Agents > Tests: choose an agent, save a test set ("contains" checks only), run, history.
browser_smoke12b.py passes 4 checks as staff. No model was configured, so team and test runs are recorded but fail (score 0); success is not verified. Other roles not checked. Existing smoke scripts not re-run after this addition.

## Continued: Requests screen (/cases)
Start a request, tasks waiting for you (approve or mark done, ask for more, reject, reply), my requests with cancel. Backend: GET /ins/tasks items now also return action and can_reject so the screen only offers allowed actions.
browser_smoke12c.py passes 3 checks (trainer starts, staff sees and completes). Ask for more, reject, reply, cancel, required fields and other roles are not clicked. No Python test was added for the two new fields. Only tests.test_ins_api was run (22 passed).

## Continued: Import records screen (/imports)
Choose a kind, see an example, upload or paste CSV, preview, then import (sent for approval by default). Import is blocked while rows have problems unless they are left out. See browser_smoke12d.py (staff, first kind only, one valid row). File upload, error rows and draft import are not clicked. Other roles not checked.

## Continued: Portal roles, Role changes, full backend suite
/role-map: list, add, edit, turn on or off, with confirmation; changes need intg.admin. /role-changes: list, filter stopped or completed, search. browser_smoke12e.py passes 3 checks as admin. Edit, read-only view, filters and a populated change list are not clicked (the list was not seeded).
Full Python suite run module by module: 59 of 59 modules OK, 1656 tests, no fixes needed. (scripts/run_tests.sh in one go exceeds this environment's time limit.)

## Continued: the last four screens
- /decisions: list, new (options, what matters, score grid), work it out, record, withdraw. The owner cannot record their own decision (backend rule); the screen says so and disables the button.
- /processes: list live request types, create a new one (linear steps), approvals list. Only an approver sees pending items; the author cannot approve their own. Editing a live request type is not offered.
- /reports: make, list, view, send to portal (needs intg.sync). Details are shown as raw JSON, not a friendly layout.
- /signing: shows signature headers for a connection (intg.admin); secret never shown.
browser_smoke12f.py passes 10 checks (staff, registrar, admin, trainer). All earlier browser scripts re-run: all pass.

## Bug found and fixed
GET /ins/processes returned 500 when a live process had "student" in roles_can_start (KeyError in ROLE_SATISFIES); a step role missing from that table would also have crashed advancing. Fixed in silas/ins/processes.py (lines 149, 227). Regression test: tests.test_ins_api (INS024_student_start_role...); 23 tests pass.
Note: staff with ins.desk can start any process on behalf of someone; the list still shows can_start false for them.

## Not done
Write-action tests: agent runs, approvals, report-this-answer; role coverage for Security, Connections and Help desk queue, backend gap (~3,350 lines), BLACK items. Report push, decision withdraw, process step editing and the reports raw view are not clicked. Full Python suite was last run before this fix (only test_ins_api re-run). docs/API.md unchanged (no routes changed).

## Continued: write actions clicked through (browser_smoke12g.py, 12h.py)
Each action is clicked in the browser and the result checked against the backend (API or database), not just the screen.
- 12g (Security, 9 checks): erasure approve (student asked, admin approved); erasure carry-out (typed phrase, status executed); starter retention rules added; schedule switched on and off; retention "Run now" (typed rule name, last-run recorded); AI provider saved; policy written by admin2 and published by admin (second person).
- 12h (Connections, 7 checks, tests/mock_portal.py): connector saved (secret not returned) and tested (call reached the mock); sync preview changed no users; sync apply created users; outbox retry requeued one dead message; outbox discard recorded the reason.
No product bugs found in these. No product code changed.
Limits: the sync check is for "People and accounts" only. Sync preview shows raw JSON in a dialog (not plain language) - worth a later fix. Policy publish by the same person who wrote it (refusal), decline of erasure, hold release, and other roles are not clicked.

## Still untested (not done)
Agent runs, approvals, and "report this answer". They need a model; I did not wire tests/fixtures/ai_stub.py into a browser run. They remain untested, and team and workflow runs remain only "recorded", not verified as successful.
