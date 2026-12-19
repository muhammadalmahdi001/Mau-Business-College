# Batch log

Condensed history + persistent conventions, then full detail for the last few batches only. Older batches are
condensed here each time a new batch lands, to keep this file from growing unbounded — the code and tests are
the real record; this log is just continuity notes for picking the next batch.

## Batches 1-11 (condensed)

| Batch | Scope | Tests after |
|---|---|---|
| 1 | Platform core, RBAC, audit log, company core, competency, evidence, assessment | 58 |
| 2 | Accounting core: chart of accounts, periods, journals, ledger, TB, P&L, balance sheet, integrity checker | 86 |
| 3 | Subledgers (AR/AP), cashbook, bank reconciliation, evidence-linked AC052 | 115 |
| 4 | Order-to-cash, procure-to-pay, inventory, trade documents, `trace()` | 132 |
| 5 | Petty cash, payroll (draft/approve segregation of duties) | 157 |
| 6 | Fixed assets + straight-line depreciation | 181 |
| 7 | Budgets (AC110-114) + variance | 196 |
| 8 | Closing entries + opening balance carry-forward (AX020-021, no new code needed for the latter) | 207 |
| 9 | Tax simulation (TX001-012, 014-015), standalone module | 234 |
| 10 | Tax wired into trade invoices via a reclassification journal | 244 |
| 11 | Tax on credit/debit notes (`reverse` flag) + a reconciliation sign bug caught and fixed | 257 |
| 12 | Management accounting (MA001-015): real-data cost/margin/profitability analysis + pure decision calculators | 299 |

**Standing gap across all of the above, not re-stated per batch going forward:** frontend and HTTP API remain
entirely unbuilt — FastAPI has never been executed in this sandbox (no network to install dependencies).

**Persistent design conventions established across batches 1-11, followed by everything after:**
- New domains are layered on the existing ledger as standalone services (petty cash, fixed assets, budgets, tax,
  management accounting) rather than rewriting a working, tested service's posting path — a corrective/
  reclassifying journal is preferred when two domains need to interact (e.g. tax on trade invoices).
- Draft/approve segregation of duties (the acting user drafts, `accounting.manage` approves) is the standard
  pattern for anything needing sign-off: payroll, budgets, closing entries.
- Historical/transactional tables are immutable via DB triggers; config/classification tables (tax codes, cost
  classifications) are not, since they're policy choices that can legitimately change.
- Money is always integer minor units; percentages/rates are integer basis points (10000 = 100%); proportional
  allocations use a largest-remainder method so integer splits always sum exactly to the total, never drifting
  by a cent.
- Every batch: smoke-test manually before writing formal tests (this caught the batch 6 depreciation-timing bug
  and the batch 11 reconciliation sign bug before either shipped), then write full coverage, run the *entire*
  suite (not just the new file), update `registry/feature_status.json`, regenerate the derived registry files,
  and only then package and deliver.

## Batches 13-16 (condensed)

| Batch | Scope | Tests after |
|---|---|---|
| 13 | Audit & assurance: engagement lifecycle, fieldwork, findings | 344 |
| 14 | Cash & treasury: cash accounts, forecasting, treasury controls | 373 |
| 15 | Advanced journal entries: draft/approve/reject workflow | 398 |
| 16 | Accounting exceptions & controls: suspense, ledger controls | 431 |

## Batches 17-20 (condensed)

| Batch | Scope | Tests after |
|---|---|---|
| 17 | Entity editing and versioning gaps (users, programmes/units, competency versions, company master data) | 469 |
| 18 | Procurement and sales governance | 493 |
| 19 | Opening balances, source documents, lifecycle, sessions, disputes | 528 |
| 20 | Generic register engine, workflows, read-only analytics | 622 |

## Batches 21-26 (condensed)

| Batch | Scope | Tests after |
|---|---|---|
| 21 | ~200 register-driven codes (CRM/HR/sales/procurement/warehouse/ops kinds), institution-level `registers.py`, `settings.py` (config, flags, API keys, rate limits) | - |
| 22 | Honest downgrade of ~120 codes to partial; real postings (returns, refunds, write-offs, dispatch, warehouse stock, payroll approval chain); guarded statuses (PAID/RECEIVED/SHIPPED_BACK/IN_TRANSIT/DISPATCHED/APPROVED only via dedicated operations) | - |
| 23 | Wiring audit and end-to-end wiring of ~70 consumer-less register kinds (supplier governance, sales, HR, projects, stock, evidence pipeline) | - |
| 24 | Printable PDFs (`vbl/pdf.py`, `PrintService`, ~140 documents, record sheets for all 163 kinds, `print_log` + reverify), `vbl/gateway.py`, measured wiring audit (`tools/wiring_audit.py`, run as `tests/test_wiring_audit.py`); fixed the meeting-minutes deadlock | - |
| 25 | Security controls (TOTP MFA, devices, upload validation, retention, export approval, backups) and analytics BI007/BI012/BI018 | 723 |
| 26 | MFA enforced inside `PlatformService.login` (limited session for required-but-unenrolled users), runnable stdlib WSGI API (`vbl/api/wsgi.py`, route table, OpenAPI), role/permission overrides (PA002/003), PO commitments/GRNI (AC014), accounting errors (AC024), API versioning | 763 |

**Standing caveats from these batches (still true):** the FastAPI `vbl/api/app.py` has never been run, so prefer the WSGI adapter (stdlib wsgiref for development; gunicorn/waitress behind TLS for production). Role overrides apply to actors rebuilt from a token, not to a bare `Actor(...)` built in service code, and do not revoke live sessions. Portal SSO (`sso_login`) does not ask for the Lab's MFA (deliberate, decision still open). Registers are validated stores with hooks; where a kind has no consumer its registry note says "PARTIAL:". Run tests per file in parallel batches of four; the whole suite takes about 15 minutes serially.

## Batches 27-31 (condensed)

| Batch | Scope | Tests after |
|---|---|---|
| 27 | Read API for every domain (bearer or `X-API-Key` with `:read` scope), webhook engine (HMAC-signed, retries, SSRF checks), field-level encryption at rest (`VBL_DATA_KEY`), built-in TLS, scenario library and authoring, test tooling (determinism, perf budgets, load test, smoke test) | 825 |
| 28 | Team companies (VB100-102), AI governance layer (providers are plain callables; AI only proposes), import/export framework, .ics feed | 846 |
| 29 | AI regression corpus (TE011), email integration (IN004), HR exports (IN011) | 868 |
| 30 | Simulated world engines (AI036-040), hints and difficulty, SIS roster file exchange, storage, video links, digital library | - |
| 31 | Rule-based assistants (AI029-035), negotiation counterparts (AI016/017), LMS gradebook (IN001), route fuzzing (TE015) | - |

**Standing caveats from these batches (still true):** no language model exists (AI001-015, AI018-026 unbuilt; the assistants are word-overlap and counting rules, hence partial); API keys are read-only by design; SXSEC008 encrypts only three secret columns (use volume encryption for the rest); webhook delivery is at-least-once (receivers de-duplicate on `X-VBL-Event-Id`) and DNS rebinding between check and connect is possible (use egress firewalling); nothing in the Lab queues email by itself; portal SSO still does not ask for the Lab's MFA (open decision from batch 26); FastAPI `app.py` is still unexecuted (use the WSGI adapter); load tests run against wsgiref on one SQLite connection, so they prove correctness, not capacity. Still unbuilt: AI001-015, AI018-026, IN003, IN009, IN012.

## Batch 32 (condensed)

Frontend started: no framework and no build step (plain ES modules served by the same WSGI process at `/app`), `frontend_checklist.csv` (195 rows, checked against the code by `tools/check_frontend_checklist.py`), app shell, hash router, escaping `html` template, 24 screens (sign-in with MFA, dashboard, companies, accounting reports, customers/suppliers/inventory/people/payroll, exports, evidence, assessment, account and security), Node suites in `tests/js/` started from `tests/test_batch32_app.py`. Standing caveat: nothing has been run in a real browser; `tools/demo_server.py` runs the whole app with demo data.

## Batch 33 — frontend wiring: 20 more screens, shared toast/confirm, token refresh, SSO hand-over — 2026-10-08

**Request:** "Continue with batch 33 we are doing frontend wiring and building". Scope: every checklist row planned for 33 whose API already exists (no backend routes added).

**Built (web app, `backend/vbl/static/app/`):**
- `view-learn.js`: competency browser and detail (status explained from the same decisions the server uses), evidence capture (with optional file), my files (upload, download, delete with confirmation), my results with assessor feedback, decision history for staff, portfolio JSON download and print.
- `view-scenarios.js`: scenario list, seed preview, start, stage-by-stage player. Endings that need evidence show an evidence picker, because the server refuses to finish without the student's own evidence ids.
- `view-team.js`: members and department cover, inbox, compose, threads, requests (raise, filter, status moves limited to the server's flow, history), `.ics` download. The team lead raises requests with `from_dept`.
- `view-ops.js`: accounting errors (record, diagnose a difference, compare a hand-made trial balance), sales and purchasing document lists, stock card, reorder list, supplier scorecard, purchase commitments, print verification and print log. Inventory SKUs and supplier names link to their pages.
- `dom.js` toast and `confirmAction` (`<dialog>`); `session.js` silent token refresh (`refreshIfNeeded`); `/lab` now hands the token to `/app`.
- New nav: Competencies, Scenarios, Results, My files, Verify a printout; company tabs Errors, Documents, Team.

**Tests:** `tests/test_batch33_app.py` (2) running `tests/js/unit33.test.mjs` (6) and `tests/js/integration33.test.mjs` (4 tests: student, company, token refresh, assessor/trainer). All rendered pages go through the accessibility audit. Checklist: 71 built, 23 partial, 44 not started, 57 blocked on a missing API.

**Defect found by the integration test:** a scenario with evidence requirements cannot be finished without `evidence_refs`; the first player had no way to send them. Fixed with the picker above.

**Not done / honest list:**
- Still nothing run in a real browser: every click, submit, file picker, dialog and download handler is untested; only rendered HTML and the API calls behind the buttons are.
- Not started from the 33 plan (moved to 34): dashboard competency progress and trainer class overview (DASH-03/05), company switcher (CO-08), QR code for MFA (AUTH-10), reading list and videos (LRN-02/03), CSV import screen (ADM-10).
- Errors screen has no suggestion/correct/write-off buttons. Scorecard and stock reorder are empty on demo data. Uploads are capped near 700 KB by the JSON body limit.
- Write workflows (journal posting etc.) still have no HTTP routes: batch 34 should start there.

## Batch 34 — frontend: input components, dashboards, switcher, reading/videos, CSV import — 2026-10-09

**Request:** "Continue with batch 34 we are working on the frontend". Scope: checklist rows planned for 34 whose API already exists (no backend routes added). Easy rows first; the QR generator was moved to 35.

**Built (web app, `backend/vbl/static/app/`):**
- `inputs.js`: typeahead (`lookupField`, FE-FND-21), money input (`moneyField`/`readMoney`, FE-FND-22: minor units out, extra decimals refused), date field that warns about closed or missing periods (`periodDateField`, FE-FND-23). Used today by the reading and video screens (typeahead); money and date have no screen yet because posting routes do not exist.
- `view-home.js` dashboard: student competency progress by unit (DASH-03), trainer/admin class overview with cohorts (DASH-05).
- `layout.js`/`session.js`/`app.js`: company switcher in the top bar that keeps the section (CO-08); 60-second cached company list.
- `view-study.js`: reading list per unit, library search, my shelf (LRN-02); teaching videos, my progress, record-progress form (LRN-03). Only http(s) links are clickable.
- `view-admin.js`: CSV import with check-then-confirm for customers, suppliers, products, employees, problems table, "import only the good rows" with confirmation, recent imports (ADM-10). New company tab "Import".
- Fixed an old helper bug: `isIsoDate` accepted impossible dates such as 2026-02-31 (found by the new period test).

**Tests:** `tests/test_batch34_app.py` (2) running `tests/js/unit34.test.mjs` (9) and `tests/js/integration34.test.mjs` (2: student, trainer). Every rendered page goes through the accessibility audit. Checklist: 73 built, 29 partial, 36 not started, 57 blocked on a missing API.

**Not done / honest list:**
- Still nothing run in a real browser: typeahead picking, money/date live checks, shelf buttons, switcher change, import file picker and buttons are untested; only rendered HTML, pure logic and the API calls behind them are.
- Not started: QR code for MFA (AUTH-10, moved to 35). Student dashboard shows progress for the first 60 competencies only.
- Write workflows (journal posting etc.) still have no HTTP routes. The money and period components wait for them; batch 35 should add journal posting routes first, then use these components.

## Batch 35 — accounting write routes, journal entry and approval screens, reversal, chart/period management, MFA QR code — 2026-10-09

**Request:** "From batch 35 we will be dealing with the difficult things, missing apis frontend wiring etc. Continue". Scope chosen: the biggest blocker first (the backend had no HTTP route to post to the ledger), then the screens that use the batch 34 input components, plus the QR code moved over from 34.

**Built (backend):** `api/routes_accounting.py` (34 routes, no new business rules; every handler calls an existing service as the signed-in person): add account, load default chart, activate/deactivate, opening balances; create period, twelve monthly periods, close, reopen; post journal, reverse journal; journal drafts (create, list, get, approve, reject); journal templates (list, create, apply, deactivate); recurring journals (list, create, stop, generate); scheduled reversals (list, schedule, cancel, execute); adjusting journals; accruals; prepayments (create, get, release). Permissions are the services' own: students post and draft in their own company, only `accounting.manage` (staff) approves a draft or closes/reopens a period, other students and other institutions get 404.

**Built (web app, `backend/vbl/static/app/`):**
- `view-post.js`: **New journal** (typeahead account per line, money fields in minor units, period-aware date, live "balanced / out by" message, add/remove lines, start from a template, **Post to the ledger** or **Send for approval**); **Journals for approval** (status filter, approve with confirmation and reject with reason shown to staff only, link to the posted journal); **Reverse this entry** form on the journal page (offered only where the server allows it); chart of accounts: add account, load default chart, activate/deactivate; periods: create twelve monthly periods, close and reopen (staff only).
- `qr.js`: in-house QR encoder (byte mode, level M, versions 1–10, 213 bytes, SVG with attributes only). MFA setup now shows a scannable code with the typed key kept underneath (AUTH-10).
- Routes `/c/:cid/journals/new` and `/journals/drafts`; "New journal" and "For approval" buttons on the journals list.

**Tests:** `tests/test_batch35_http.py` (1: accounts, periods, posting, validation, reversal once only, draft/approve segregation, templates, tenant isolation), `tests/test_batch35_app.py` (3) running `tests/js/unit35.test.mjs` (9) and `tests/js/integration35.test.mjs` (1, student and trainer; 11 rendered pages pass the accessibility audit; a hostile description and memo are escaped). The QR encoder is checked by decoding its output with OpenCV (two independent decoders) across versions 1–10. Full suite: 944 tests, all passing (about 8.5 minutes, longer than a 5-minute shell limit, so run it detached: `setsid nohup sh -c '...' &`). Checklist: 77 built, 32 partial, 36 not started, 50 blocked on a missing API.

**Defects found while building:** (1) closing a period and approving a draft are staff-only: the student who owns a company gets 403, so the screens hide those buttons (they were first assumed to be open to the owner); (2) `qrSvg` called its own escaped-label string as a function, caught by the new unit test before it ever ran in a page.

**Not done / honest list (read before relying on it):**
- **Still nothing run in a real browser.** The entry form's live behaviour (adding and removing lines, the template picker, typeahead, balance message, the two submit buttons, confirmation dialogs, the reject prompt) is wired but untested; only the rendered HTML, the pure line/balance logic and the requests the buttons send are tested. The QR code has been decoded by OpenCV from a rendered bitmap, not scanned from a phone screen with a real authenticator app.
- Still blocked on missing HTTP routes (checklist BLOCKED_API, 50 rows): sales and purchase documents (order-to-cash, procure-to-pay), stock adjustments, payroll, bank reconciliation, petty cash, fixed assets, budgets, tax, management accounting, audit, evidence versions, all register-driven features (about 160 kinds), user/programme/rubric administration, company profile edit and manual company creation, change/reset password. Next backend job: sales and purchase document routes (FE-SAL-05/06, FE-PRO-05), then one generic register route set.
- Screens not built although their routes now exist: accruals, prepayments, adjusting journals, scheduled reversals, recurring journals, template creation (FE-ACW-03/04, planned 36). Renaming an account has no route. Draft approval shows a total, not the lines.
- The QR encoder picks the mask with a simplified penalty rule (valid codes, not always the theoretically best mask). Its limit is 213 bytes; setup addresses are about 150.
- `app.py` (FastAPI) is still unexecuted. The new routes are in the shared route table, so they appear in `/api/v1/openapi.json`.

## Batch 36 — remaining write routes, generic registers, admin, password, and the first real-browser run — 2026-10-09

**Request:** run the demo server and click through; add the HTTP routes still missing (sales/purchase documents, stock adjustments, payroll, bank reconciliation, petty cash, fixed assets, budgets, tax, ~160 register kinds, admin, company profile/creation, change/reset password).

**Real browser (Chromium via Playwright, against `tools/demo_server.py`):** batch 35 screens work: adding/removing journal lines, balance message, post, send for approval, trainer approve dialog, reject prompt, reversal. The MFA QR was decoded from the rendered page and a code generated from its secret was accepted by the server. No defects found. Batch 36 screens were then driven the same way: add customer, new sales order, deliver, invoice (a credit-limit refusal showed inline, correctly), receipt, stock count, create/move/comment on a task record, change password.

**Built (backend):** `api/routes_ops.py` (about 120 routes) and `api/routes_registers.py` (about 40). New services: `PlatformService.change_password` (old password required, all sessions ended, fresh token returned), `PettyCashService.list_floats`. No new business rules elsewhere; every handler calls an existing service as the signed-in person.

**Built (web app):** generic register screens for both engines (forms built from the kind catalogue), sales and purchasing lists/new/detail with the next-step forms, receipt/credit note/invoice/supplier payment forms, add customer/supplier/product/employee, stock count and reorder level, payroll run create/approve/pay, petty cash, fixed assets, budgets, tax, bank reconciliation workspace, users, programmes/units/cohorts/competencies, company edit and lifecycle, create company by hand, change password. Checklist: 86 built, 40 partial, 36 not started, 33 blocked on a missing API.

**Defect found by the new tests:** the budget line parser swallowed the comma after the account code ("6000, 1,200.00"), caught by the unit test.

**Not done / honest list:**
- Forgot-password (self-service reset by e-mail) does not exist: only an administrator can reset a password. FE-AUTH-13 stays blocked.
- Routes exist but no screen yet: RFQs and quote comparison, partial delivery/receipt lines, receivable/payable allocation, refunds, payroll line adjustment, asset transfer, tax postings and adjustments, bank disputes and statement import, supplier evaluation, credit limit requests, rubric builder, evidence versions, role change.
- Management accounting and audit/assurance still have no write routes (not in this batch's scope).
- Browser runs were scripted in Chromium but are not part of the suite; the committed tests render pages in Node and audit them for accessibility. Only the Chromium runs exercised clicking.
- Register forms use plain id fields for some reference kinds (unit, competency, cohort, record refs); employees, customers, suppliers, products and departments get pickers.

### Batch 36 follow-up — screens for routes that already existed, reference pickers, committed browser test — 2026-10-10

**Request:** "Continue with batch 36" with the not-done list.

**Built (web app, `view-more.js` plus small hooks):** RFQ (new, quotes, ranked comparison, award, cancel) at `/c/:cid/purchasing/rfqs/new|:id`; partial delivery and partial receipt (a quantity box per order line; all blank = everything outstanding); allocation of on-account receipts/payments/notes to one open invoice of the same party; customer refund; payroll line adjustment (gross and deductions, draft runs); asset transfer; taxed transaction and tax adjustment forms; bank disputes (raise from the reconciliation, list, follow-up, resolve); rubric builder and version list on the competency page (staff). Register forms now show pickers for unit, competency, cohort and record references.

**Tests:** 4 new unit tests in `unit36.test.mjs`, 1 new integration test (all screens against the real backend, accessibility audit), and `tests/test_batch36_browser.py`: a Chromium click-through (sign in, typeahead, add/remove lines, create order, partial delivery) that skips when Playwright or Chromium is missing.

**Defect found:** the RFQ supplier checkboxes were wrapped in labels the accessibility audit does not accept; they now use for/id.

**Not done / honest list:**
- Forgot-password (self-service reset) still does not exist; only an administrator resets a password.
- No write routes for management accounting or audit/assurance.
- Allocation applies one invoice per submit. RFQ has no list screen (no list route); open it from the link after creating, or by id.
- Still without screens: tax-code deactivation, bank statement import, supplier evaluation, credit limit requests, evidence versions, role change.
- Only one browser flow is committed; the others scripted earlier (journal, receipt, stock count, password) are still not in the suite.
- Full suite was not re-run this session; the batch 32-36 frontend suites and accessibility test were.

## Batch 37 — management accounting and audit/assurance routes and screens — 2026-10-10

**Request:** "Continue with batch 37": write the frontend and wire the missing API features.

**Built (backend):** `api/routes_mgmt_audit.py` (about 50 routes). Management accounting: classification list/set, fixed, variable, contribution, break-even, margins, product profitability, report, and the calculators (department profitability, cost allocation, ABC, relevant costs, make or buy, pricing, capacity). Audit and assurance: engagements (list, plan, get, start fieldwork, close), objectives, risks, fraud triangle, materiality, evidence, sampling, working papers, findings, recommendations, follow-ups, control tests, substantive tests, trail reviews. Handlers hold no rules; each calls the existing service as the signed-in person. No service changed.

**Built (web app):** `view-mgmt.js` (`/c/:cid/management`: classification, costs and contribution, break-even in revenue or units, margins, product profitability; `/management/tools`: seven calculators with line-based inputs and parsers) and `view-audit.js` (`/c/:cid/audit` list and plan; `/audit/:eid` workspace with every section, staff-only completion behind a confirmation). Two new company tabs.

**Tests:** `test_batch37_http.py` (4: ledger-derived figures, calculators, whole engagement life cycle, tenant isolation and validation), `test_batch37_app.py` (unit37: 10 tests; integration37: management, all seven calculators, audit workspace; accessibility audit on every rendered page), `test_batch37_browser.py` (2 Chromium click-throughs, passing here).

**Findings while building:** (1) work may be filed against an engagement in PLANNING as well as FIELDWORK; only COMPLETE refuses it, so the first test assumption was wrong, not the service. (2) follow-up history returns {history, current_status}, not a list; the route passes it through. (3) the app's content-security policy blocks string evaluation, which a first browser wait tripped over (good).

**Not done / honest list:**
- Full suite run once at the end: 961 tests, all passing (about 11 minutes, so run it detached).
- Forgot-password (FE-AUTH-13), rename account, company archive/branches, business calendar, period and multi-year comparison, supporting schedules, suspense and closing screens, treasury forecast, bank error scenarios, evidence versions: still no route.
- Clicked in Chromium: classify, make-or-buy, allocation error, plan/start/objective/working paper/control test/trail review/completion. Not clicked: risk, fraud, materiality, sampling, finding, recommendation, follow-up and substantive-test forms (HTTP and render tested only).
- No screen lists earlier samples (no list route). Break-even units takes price and unit cost through the address bar.
- Batch 37 register-driven checklist rows (CRM, HR processes, projects, documents, warehouse and others) still say BLOCKED_API although batch 36 added generic register routes; they need a per-kind audit, not done here.

## Batch 38 — system administration screens, student roster, and a listener bug fixed in the app shell — 2026-10-10

**Request:** "Continue with batch 38". Easy rows first (standing preference): the checklist rows planned for 38 whose API already exists. No backend routes or rules were added.

**Built (web app, `backend/vbl/static/app/view-system.js`, nav item "System administration" for `user.manage`):**
- `/admin/system` hub (FE-DASH-09, FE-ADM-09): storage usage and quota, webhook queue, email queue, AI use, portal sync health; platform administrators get the platform integration overview (attention list, institutions).
- `/admin/security` (FE-AUTH-14/15/16): security events with a kind filter, MFA policy editor (roles the deployment forces are ticked and locked), reset a person's MFA behind a confirmation.
- `/admin/roles` (FE-ADM-02): permission matrix by role with changes marked, grant/withhold with a reason, restore standard, history.
- `/admin/email` (FE-ADM-08): sender and allowed domains, outbox with cancel/retry, suppressions add/allow.
- `/admin/integration` (FE-INT-01): portal sync health, dead letters with requeue, waiting events, credentials (never secrets). `api.js` now reaches `/integration/v1/...` (it lives beside `/api/v1`, not under it).
- `/admin/webhooks` (FE-ADM-06, webhook half): create (secret shown once), pause/resume, new secret, delete, deliveries with resend.
- `/admin/ai` (FE-AI-04): held-answer queue (release/reject), month usage, budget. `/admin/lms` (FE-INT-02): linked units, gradebook download in three layouts. `/scenarios/library` (FE-SCN-05): browse, filter, import as draft. `/admin/roster` (FE-ADM-04): check a SIS roster, apply, reconcile report, link an entry to a student, download results.

**Defect found by the first real-browser run and fixed:** every render draws into the same `<main>`, and views (`wireActions` and several hand-written handlers) add click listeners to it that were never removed, so after the first save or refresh each button fired its handler twice (two confirmation dialogs, two requests). `app.js` now scopes listeners added to `<main>` to one render. This affects every earlier screen too; earlier batches' browser runs did not click a second action after a refresh, which is why it was not seen.

**Tests:** `test_batch38_app.py` (unit38: 7 Node tests; integration38: administrator, student refused, platform administrator; accessibility audit on every rendered page), `test_batch38_browser.py` (one Chromium click-through: MFA policy, MFA reset refusal shown, role change and restore, email setup and suppression, AI budget, roster check/apply/link). Hostile text is escaped on every new page. Checklist: 95 built, 45 partial, 24 not started, 31 blocked on a missing API.

**Not done / honest list:**
- FE-INT-01 has no resync form or credential issue/revoke buttons; FE-INT-02 cannot link or unlink a unit; FE-AI-04 has no AI proposals screen and no separate kill switch (a zero cap is the stop); FE-ADM-06 has no API key screens because the key routes do not exist; the webhook create form was not exercised against a real receiver in the browser (the server refuses unresolvable hosts).
- Still not started for 38: scenario editor (FE-SCN-06). Moved on: scenario replay/hints/world/AI chat screens (39), analytics pages (40), keyboard shortcuts, localisation, offline, contrast/visual/performance checks (41).
- Still blocked on missing routes: forgot-password, rename account, company archive/branches, business calendar, period comparison, supporting schedules, suspense and closing screens, treasury forecast, bank error scenarios, evidence versions, system configuration, audit explorer, moderation/appeals.
- Student pages were not re-clicked in a browser after the listener fix; the full suite was run (see below).

## Batch 39 — practice and assistant screens (negotiation, replay, hints, world, AI chat, helpers) — 2026-10-11

**Request:** "Continue with batch 39". Easy rows first (standing preference): the seven checklist rows planned for 39, all with an API that already exists. No backend routes or rules were added.

**Built (web app):**
- `view-practice.js`: negotiation list, start, offer and walk away at `/c/:cid/negotiations[/:nid]` (FE-PRO-08; the counterpart's limit and where the deal fell between its opening offer and that limit appear only once closed); replay at `/runs/:id/replay` with a match/altered verdict and a stage-by-stage comparison of two runs of one scenario (FE-SCN-03); difficulty level and recommendation at `/students/:sid/difficulty`, trainer records a level with a reason (FE-SCN-04); the simulated world at `/c/:cid/world[/:wid]` with news, economy, demand, rivals and share, crises to answer, the company's position, and trainer controls to advance, set off a crisis, verify against the seed and close (FE-SCN-07).
- `view-scenarios.js`: the run page gets a hint button (three per stage, staff preview a tier without recording), a "Replay and compare" link, and the scenarios page links a student to their difficulty level.
- `view-assist.js`: `/assistant` chats with a role-played actor, shows each turn's "Why this answer?" panel from the transparency route, lists suggestions with accept/reject (records the decision only), scores practice, and lets an administrator define an actor (FE-AI-01, FE-AI-02); `/assist` holds classify, summary, rubric check, Socratic questions, decision analysis, feedback draft (staff) and the outputs list with staff accept/reject (FE-AI-03).
- Nav item "Assistants"; company tabs "Negotiations" and "Simulated world"; the company switcher drops the id on the new detail pages.

**Tests:** `unit39.test.mjs` (8), `integration39.test.mjs` (6 tests against the real backend, accessibility audit on every rendered page), `test_batch39_app.py`, and `test_batch39_browser.py` (2 Chromium click-throughs, passing here): negotiation start/offer/walk-away, two hints, crisis answer and position, chat/why/reply/score/accept, classify/summary/questions, replay comparison, advance/verify/close. Each flow clicks a second action after a redraw and counts requests (the batch 38 listener bug stays fixed).

**Defects found while building:** (1) the API's 404 for an unknown conversation says only "conversation"; the page now says it was not found. (2) A student may hold only one active run per scenario, so test fixtures finish one run before starting the next. (3) The test api module holds one token, so integration tests must say whose token each call uses (`use(s)`); an earlier draft silently ran student calls as the trainer and passed for the wrong reason until the 403 checks failed.

**Checklist:** 101 built, 46 partial, 17 not started, 31 blocked on a missing API.

**Not done / honest list:**
- FE-AI-02: no route lets a person flag an answer, so there is no flag button (the checks that fired are shown). Needs a route.
- FE-SCN-06 (scenario editor, planned for 38) still not started; it is the largest remaining scenario screen.
- Assistants: an administrator can define an actor but cannot edit prompts, routes or providers from the app (those routes exist; no screen). AI proposals other than accept/reject are not acted on; by design nothing is executed.
- The world page shows the latest twelve months and demand only (prices are in the API); there is no chart yet (planned for 40). The week-by-week crisis expiry is not shown beyond the "answer by month" date.
- Comparison covers two runs; no class-wide comparison. Student names on the replay page need the users list, so a trainer without it sees a short id.
- Not clicked in Chromium: classify with a hostile string, feedback draft, outputs accept/reject, difficulty save, world create form, negotiation as a customer (CUSTOMER side) (HTTP/render tested only).
- Still blocked on missing routes: as listed under batch 38. Still for 40/41: analytics pages, shortcuts, localisation, offline, contrast/visual/performance checks.


## Batch 40 — blocked routes wired, analytics dashboards, controls, comparison, closing and treasury screens — 2026-10-11

**Request:** "Continue with batch 40, solve the blocked APIs and continue". Checking the blocked rows showed that several already had routes (evidence versions, rubric builder, company archive, bank disputes, admin password reset); the checklist was stale there. Where a service existed but no route did, the route was added; no business rules were changed.

**Built (backend, `api/routes_batch40.py`, 41 routes, handlers hold no rules):** ledger controls (suspense designate/items/clear, backdated and unauthorised-posting scans, corrections), period and fiscal-year comparison, fiscal years (create, current, summary, compare), year-end closing (checklist, close, rollover), treasury (accounts, position, daily report, transfers, schedules with approve/execute/cancel, forecast, liquidity), and staff analytics (trainer dashboard, trainers, programme dashboard, cohort heatmap, assessor consistency and workload, company monthly trend).

**Built (web app):** `view-analytics.js` (`/analytics`, cohort with heatmap, programme, quality, `/c/:cid/charts` as inline SVG with a table of the same figures) and `view-controls.js` (`/c/:cid/controls`, `compare`, `closing`, `treasury`). Nav item "Analytics" for staff roles; company tabs for the five new pages.

**Tests:** `test_batch40_http.py` (4: suspense and detection, comparison and closing, treasury, dashboards; tenant isolation, student refused, staff approval, once-only actions), `test_batch40_app.py` running `unit40.test.mjs` (4) and `integration40.test.mjs` (2, 20+ rendered pages through the accessibility audit, hostile text escaped).

**Checklist:** 111 built, 47 partial, 12 not started, 25 blocked on a missing API. FE-CMP-05 and FE-ASM-06 moved from blocked to not started (route exists, no screen).

**Not done / honest list:**
- No page was clicked in a browser (none available); forms are tested by parsing and by the API calls they make, not by clicking.
- FE-DASH-08 has no sampling (no route). The correction form's lines parser is tested, the form itself was not submitted through the page.
- Still blocked on missing routes: forgot-password, audit explorer, system configuration and flags, moderation/appeals/sampling, business calendar, cost/profit centres, student task read route, custom report builder, company branches, and the register-driven rows (CRM, HR, projects, documents, warehouse; they need a per-kind audit against the generic register routes).
- Still for 41: shortcuts, localisation, offline, contrast/visual/performance checks.


## Batch 41 - forgot password, system administration, audit explorer, structure, deadlines, reports (7 sessions of "continue batch 41, solve the blocked routes and APIs")

Most blocked rows were route gaps over services that already existed; only forgot-password needed new service logic. No existing business rule was changed.

**Built (backend):** `services/password_reset.py` + table `password_resets` + public `POST /auth/forgot-password`, `/auth/reset-password` (same answer for any address; SHA-256 of a one-time token stored; 30 minutes; three links an hour; link from `VBL_PUBLIC_URL`, never the Host header; completing a reset ends all sessions, does not sign in, does not bypass MFA; throttled per address and per account). `services/deadlines.py` (`GET /my/deadlines`, `GET /companies/{id}/deadlines`). `api/routes_batch41.py` (58 routes, handlers hold no rules): system configuration, flags, API keys, error log, read-only request limits; audit events and chain check; sampling; calendar and calendar-to-tasks; cost/profit/business-unit/branch reports; dashboards, saved reports, schedules, supporting schedules, statement review; pipeline, targets, commission simulation, price lookup, contract renewal, purchase-return ship-back, dispatch; warehouse stock and bins; notifications, minutes, open and overdue actions, approver lookup, workflow advance, escalations; project status and report; company and document search; vacancy pipeline, employee file, onboarding step; learning reads.

**Fixed:** `objective_coverage` and `learning_progress` answered 200 with empty results for a unit of another institution; they now return 404. OpenAPI accepts body fields typed as any JSON value.

**Built (web app):** `view-batch41.js`: `/forgot-password`, `/reset-password` (public), `/admin/config`, `/admin/audit`, `/quality`, and company pages `calendar`, `deadlines`, `structure`, `reports`, `tools`; a deadlines panel on the student dashboard; links from sign-in and the system hub.

**Per-kind audit (`tests/kind_audit.py`, `test_batch41_kinds.py`):** over HTTP as the owner, 110 of 128 company kinds are created, read back and moved; 18 are refused with a business-rule reason (they need prepared data, for example a dispatch, an open RFQ, a second person); none are broken. Institution registers: 20 of 35 pass; 15 need a verified employer, placement or scenario run first. Moderation, appeals, second reviews and re-assessments are created and read back; their first move is refused without a second person (segregation of duties).

**Tests:** `test_batch41_http.py` (12), `test_batch41_app.py` (unit41 + integration41, every rendered page through the accessibility audit), `test_batch41_kinds.py` (2). Full suite: 75 files, 1,038 tests, all passing, run per file in parallel.

**Checklist:** 119 built, 59 partial, 15 not started, 2 blocked. FE-TRY-02 was a stale row. Moved off blocked: FE-AUTH-13, DASH-02, CO-06/09/10, ACC-13, TRY-02, SAL-08/09, PRO-09, INV-06, HR-05, ASM-05, TEAM-05, LRN-01/04, ENT-02/03/04/05, ADM-05/07, ANL-04.

**Not done / honest list:**
- No page was clicked in a browser; forms are tested through the API calls they make and by rendering the pages against a real backend.
- Routes without a button yet: ship-back, bin put/take, dispatch, onboarding step, minutes, notifications, price lookup, contract renewal, workflow advance, escalations. LRN-01, LRN-04 and ENT-02 have routes and no screen.
- FE-ATT-01 and FE-ATT-02 are still blocked: placement writes and the employer portal are not built.
- Reset emails need the institution's email configured; with none, no link is sent (the audit log says so). Set `VBL_PUBLIC_URL` in production.
- `GET /audit/verify` recomputes the whole chain on every call and reports one global result; slow at scale, and one institution's broken chain shows as not intact to every institution.
- Request limits are environment settings and are shown read-only.
- Still for 42: shortcuts, localisation, offline, contrast, visual and performance checks.

## Batch 42 - partial frontend rows wired end to end
- New `view-batch42.js`: print forms with pickers (customer statement), payroll register CSV, `/adjustments` (accrual, prepayment, release, adjusting journal), `/people/:eid`, `/operations` (dispatch, ship-back, bins, price, renewal), `/inbox`, `/learning`, `/learning/units/:uid`.
- Edits: evidence new version, payables ageing and exceptions, receivables customer filter, all nine ratios on the P&L, payroll run CSV button.
- Tests: `test_batch42_browser.py` (3 Chromium flows), `unit42.test.mjs`.
- Not click-tested: learning pages, notifications, workflow advance, ageing/exceptions, receivables filter, ratios.
- FE-AUTH-11 (device trust/revoke) still has no HTTP route. `exportsPage` in view-account.js is now unused.

## Batch 43 - partial frontend rows: templates, projects, cohorts, LMS links, credentials, proposals
- New `view-batch43.js`: `/c/:cid/journal-setup` (FE-ACW-03), `/c/:cid/projects` (FE-ENT-03), `/admin/cohorts` (FE-ADM-01/04); panels reused elsewhere: LMS link/unlink on `/admin/lms` (FE-INT-02), credential issue/revoke and resend decisions on `/admin/integration` (FE-INT-01), assistant proposals on `/admin/ai` (FE-AI-04), open runs on the student dashboard (FE-DASH-01), one custom period on the chart of accounts page (FE-ACC-04).
- Cohort, template and recurring forms turn typed lines into the request body in pure helpers (`parseTemplateLines`, `parseOverrides`), the same way batch 42 does.
- No backend change. Tests were not run for this batch (by request); syntax and the module imports were checked only. Nothing here is click-tested.
- Still open: FE-AUTH-11 (no device route), role change for users (no route), rename account (no route), period lock stage (no route), inventory transfer/damage/obsolete (no route), shelf notes (no route), reviewer sign-off (no route), FE-SCN-06 scenario editor, FE-FND-24/25/26, FE-QA-05..08, FE-ATT-01/02.

## Batch 44 - remaining partial rows, shortcuts, localisation, offline, accounting-error resolution

**Built (web app):** `view-batch44.js` + `helpers44.js`: scenario editor (`/scenarios/editor`), organisation chart (`/c/:cid/org`), profile history (`/c/:cid/history`), stock checks (`/c/:cid/stock-checks`), tax reconciliation (`/c/:cid/tax-check`), import with column mapping (`/c/:cid/import`, replaces the batch 34 screen), rename programmes and units (`/admin/curriculum`); assessment-queue ageing on the dashboard; stop/resume switch on `/admin/ai`. `shortcuts.js` (FE-FND-24), `i18n.js` with Kiswahili for the shell (FE-FND-25), `offline.js` + `sw.js` (FE-FND-26).
**Finished in the closing pass:** `/c/:cid/errors/:eid` (`errorDetail`), linked from the accounting errors register: suggest the correcting entry for the kinds that have one, edit the lines, post the correction, or write the error off (approver only). These three routes existed with no screen. Pure helpers `parseCorrectionLines`, `correctionLinesToText`, `suggestFields` are unit-tested.

**Checked in the closing pass:** every `api.*` call in `view-batch44.js` resolves to a route in the live route table; all JS modules pass `node --check`; `unit44.test.mjs` 9 of 9 pass; suggestion / correct / write-off run over HTTP against the demo backend (student refused write-off with 403, trainer allowed, a transposition error has no suggestion and answers 422, closed errors read back with resolution, journal and time).

**Checklist:** 132 built, 58 partial, 4 not started, 2 blocked. FE-FND-22 and FE-FND-23 were stale (both used on the journal screen) and are now BUILT. New row FE-ACC-15. `tools/check_frontend_checklist.py` now prints a WARNING, not a failure, for rows that name test files this copy no longer holds (FE-QA-01 to 04).

**Not done / honest list:**
- Nothing in batch 44 has been clicked in a browser (none available here). Screens are checked by syntax, pure-function tests and the API calls they make.
- The only tests in this copy are `tests/js/unit44.test.mjs` and `tests/data/ai_corpus.json`; the Python suite and the other Node suites were removed after batch 43, so the full suite was not run.
- Kiswahili strings need review by a native speaker; screens other than the shell still write English.
- Still no route (so no screen possible): device trust and revoke (FE-AUTH-11), rename account, period lock stage, inventory transfer / damage / obsolete, shelf notes, reviewer sign-off, flag an AI answer, API key routes (FE-ADM-06 beyond webhooks), role change for users, edit or delete departments and positions.
- FE-ATT-01 and FE-ATT-02 (placements, employer portal) still need backend write routes.
- FE-QA-05 to 08 (browser tests, contrast and screen reader pass, visual regression, performance budget) need a browser and people.

## Batch 45 - backend routes and rules the frontend was blocked on (code only; tests deferred by request)

**New files:** `services/batch45.py` (`Batch45Service`, `AttachmentPortal`), `api/routes_batch45.py`. **Edited:** `db.py` (`BATCH45_SCHEMA`, `_migrate45`), `container.py` (`v.b45`, `v.attach`), `services/accounting.py`, `services/ai_governance.py`, `security.py`, `api/wsgi.py`, `api/routes.py`, `frontend_checklist.csv`.

**Group A - routes over existing services**
- Devices: `POST /security/devices/{device}/trust`, `DELETE /security/devices/{device}` (administrators may pass `?user_id=`). The device is the label the person signed in with; a label containing `/` cannot be addressed.
- API keys: the key routes already existed as `/admin/api-keys` (batch 41). Added the plain names `GET/POST /api-keys`, `DELETE /api-keys/{id}` and the one new rule, `POST /api-keys/{id}/rotate` (same name, scopes and remaining life; old key revoked in the same transaction; secret shown once).
- Shelf notes: `PUT /me/shelf/{item_id}` already passed `note` through. Added `PATCH /me/shelf/{item_id}` that changes only the note and refuses an item that is not on the shelf.
- Inventory: the generic records routes could create a transfer or a damage report but could not reach the guarded steps. Added `POST /inventory/damaged/{id}/write-off`, `GET /inventory/obsolete?as_of=&idle_days=`, `GET/POST /inventory/transfers`, `POST /inventory/transfers/{id}/send|receive` (all under `/companies/{id}`).
- Attachment: the register engine already scopes students and employer supervisors, so the writes are named operations over it: placement create / approve / activate / cancel / complete, attendance, logbook (submit, sign-off, return), tasks, incidents, employer feedback, supervisor assessment, generic `records/{kind}`, `GET /employer/inbox`, `GET .../summary`, and `POST /attachments/supervisors/{id}/account` which gives a registered supervisor a sign-in (role `employer_supervisor`) linked to the record. `complete` is the dedicated operation the register guards (staff only; its completion rules still run).

**Group B - new rules**
- Rename account: `PUT /accounts/{id}` name only; control accounts and duplicate names refused; audited with before/after.
- Period lock: stage OPEN -> CLOSED -> LOCKED kept in `period_locks` (the `periods.status` CHECK is untouched, so posting refusal is unchanged). `reopen` refuses a locked period. Unlock needs the new `accounting.unlock` permission (institution administrators; platform admin by wildcard) and a reason. `POST /periods/lock-through` locks every closed period ending on or before a date. `GET /periods` now returns `stage`, `locked_at`, `locked_by`. `period_lock_log` is append-only.
- Role change: `PUT /users/{id}/role` with a reason; not yourself; not the last active institution administrator; only a platform administrator can make an institution administrator; sessions are revoked; audited.
- Departments and positions: `PUT/DELETE` with cycle checks on parents and reporting lines. Delete is refused while any foreign key in any table still points at the row (found from the schema, so later tables are covered). A position with employees cannot move department.
- Flag an AI answer: `POST /ai/turns/{id}/flag` adds an `ai_reviews` row with `source='USER_FLAG'` (columns added by `_migrate45`). The answer stays visible to the asker until a reviewer rejects it. One open flag per person per answer.
- AI kill switch: `GET/PUT /ai/enabled` over the existing `ai.enabled` setting; a reason is required to switch off.
- Reviewer sign-off (item 13): interpreted as the missing step on the automatic statement checks (FE-ACC-13, `run_fs_review_checks`). `POST/GET /reports/statement-review/signoff(s)`: APPROVED or CHANGES_REQUESTED against a snapshot of the checks, immutable rows; the company's own owner or team members cannot review; approval is refused while a check fails. **Confirm this is what "reviewer" meant.**

**Also changed:** `WsgiApp._shape` now accepts a missing body when every field of the body spec is optional (before, it answered 422). This affects every such route.

**Checked (throwaway scripts, not kept):** 37 service-level checks and an HTTP run over the real WSGI app covering devices, keys, lock / unlock, rename, org edits, role change, AI flag and kill switch, sign-off, obsolete stock and a full placement lifecycle with a supervisor's own sign-in. `tools/check_frontend_checklist.py` passes. Not exercised: damage write-off and warehouse transfer over HTTP, shelf PATCH success path, lock-through, the OpenAPI document. No Python or Node suites were run or restored; no HTTP tests were added.

**Checklist:** FE-ATT-01 and FE-ATT-02 are now NOT_STARTED with a READY API (were BLOCKED_API); eleven PARTIAL rows list the new routes. Every one of them still needs its screen.

## Batch 46 - screens for the batch 45 routes (frontend only; no backend change)

**Built:** `view-batch46.js` + `helpers46.js`. New pages: `/admin/api-keys`, `/c/:cid/periods`, `/c/:cid/inventory-moves`, `/attachments`, `/attachments/:pid`, `/employer`. Panels on existing pages: devices (security page; an administrator's view of one person's devices on `/admin/users?devices=`), shelf notes (reading page), rename account (chart of accounts, staff), change role (users), edit/delete departments and positions (org chart), Flag this answer (assistant), assistants on/off (`/admin/ai`, replaces the monthly-limit-of-zero stand-in), reviewer sign-off (reports, statement review). Navigation: Industrial attachment, Employer inbox, API keys; company tabs Period locks and Transfers and write-offs. Employer supervisors land on their inbox and no longer see company, scenario, assistant, learning screens in the menu (`hideFor` in `layout.js`). `api.js`: `patch`. `dom.js`: `askText`. CSS: a few lines at the end of `app.css`.

**Checked:** `node --test tests/js/unit46.test.mjs tests/js/unit44.test.mjs` 19/19. `tests/test_batch46_browser.py` runs in real Chromium against the demo institution seeded with an employer, supervisor, placement and warehouses: 13 pages open for the right roles with no page error; device trust; API key create/rotate (new secret, old key revoked, secret not in the offline copy); period close, lock, unlock refused without a reason then accepted, history shows the reason; transfer request, send, receive; placement approve by staff, hours and logbook by the student, inbox decision, assessment and feedback by the supervisor, menu trimmed for the supervisor; rename account; role change; assistants off (reason required) and on; department add, edit, delete; sign-off with changes requested. 0 failures. `tools/check_frontend_checklist.py` passes. Every `api.*` call in the new views resolves to a route (three dynamic paths checked by hand: device revoke with `?user_id=`, placement record posts, placement moves).

**Checklist:** 140 built, 52 partial, 4 not started (FE-QA-05..08). Moved to BUILT: FE-AUTH-11, FE-ADM-06, FE-ACC-02, FE-ACC-04, FE-ACC-13, FE-ADM-01, FE-AI-04, FE-ATT-02. Still PARTIAL with the screen built: FE-CO-04, FE-INV-05, FE-ATT-01, FE-AI-02, FE-LRN-02.

**Not done / honest list:**
- Built but not clicked: device sign-out, lock-through-a-date, sign-off approve and the preparer's refusal, position edit/delete, damage write-off, obsolete report, placement cancel/complete/incidents/tasks, the supervisor sign-in form, flag an AI answer, shelf note.
- No HTTP route places stock into a warehouse (bins only); a transfer is refused until the source warehouse holds the stock, and the screen says so.
- The Python suite and the other Node suites are still not in this copy. Contrast, screen reader and performance passes (FE-QA-06..08) still need people.
- Kiswahili does not cover the new screens. The supervisor menu hides company screens but the server, not the menu, is the control.
- Reviewer sign-off was read in batch 45 as the statement-check sign-off; still to be confirmed.

## Batch 47 - the missing screens (frontend, plus one read route). Code only: nothing was run, clicked or tested.

**Built:** `view-batch47.js`, `helpers47.js`, `i18n-sw47.js`, `tools/i18n_todo.mjs`.
- **FE-DASH-01** student dashboard: "What to do next" (fixed rules; each line says why it is there) and a competency heatmap by unit (every cell has a mark and text, not colour alone). One shared load (`loadInsight`) now feeds the progress table too; the old `studentProgress` in `view-home.js` is gone.
- **FE-ADM-03** `/admin/curriculum/versions` (history, what changed, revise with a reason, rubric versions) and `/admin/curriculum/mappings` (coverage table, add a mapping). Open to admin, trainer, assessor and QA to read; only an administrator can change.
- **FE-SAL-08** `/c/:cid/crm` hub: lead funnel, pipeline, this month's targets, needs-a-look list, a card per CRM record kind.
- **FE-ENT-03/04/05** `/c/:cid/work/projects|documents|writing`: one generic hub over the Records screens (counts by status, overdue tasks and milestones, expiring documents, drafts first).
- **FE-BUD-01** `/c/:cid/budgets/cash` planner (opening cash from the trial balance the day before, planned growth, expected closing) and a cash position panel on a cash budget's page.
- **FE-ANL-04** `/c/:cid/reports/builder`: pick a dashboard, tick sections with a live preview, save, edit, schedule. Saves through the Records routes as `saved_report` / `report_schedule`. The Reports page now links to it.
- **FE-FND-25** Kiswahili now covers shared components (pager, errors, badges, date forms), the dashboard and all batch 47 screens. Other screens are still English: `node tools/i18n_todo.mjs --all`. Needs a native reader.

**Backend change (one route):** `GET /api/v1/competencies/{competency_id}/versions`. The service method `get_competency_versions` existed; nothing exposed it, so the versions screen could not be built without it.

**Checked:** every JS file passes `node --check`; `routes.js` and the new modules load with all named imports resolving; `tools/check_frontend_checklist.py` is clean; `tools/i18n_todo.mjs` reports every string in the app has a Kiswahili entry. Nothing else.

**Checklist:** FE-DASH-01, FE-ADM-03, FE-SAL-08, FE-ENT-03/04/05, FE-BUD-01, FE-ANL-04 moved to BUILT (code only). FE-FND-25 stays PARTIAL.

**Not done / honest list:**
- Never opened in a browser or against the server. Expect small faults on first run.
- Recommendations are rules in the browser; the API has no recommendations route.
- Cash budgets: the server accepts planned amounts of 0 or more only, so a planned fall in cash cannot be entered. Mappings have no edit or delete route.
- The new route is not covered by any test; the route table count in the docs was not regenerated.
- Contrast, screen reader and performance checks (FE-QA-06..08) and the HTTPS check for offline mode / install (FE-FND-26) were left out as asked.

## Batch 48 - backend: routes for built-but-unreachable code, personas, consent. Tested over real HTTP (42 tests in six files, all passing).

**How the gaps were found (not from the docs):** `tools/orphan_audit.py` compares every public method on every container service with every other place in the code that names it. The first pass found 14, but `tools/wiring_audit.py` lists method names in text and was hiding the rest; with audit tools excluded it found 67. Features the audit file called built had no HTTP route: privacy and consent, retention, secrets, backups, AI prompts and evaluations, leads, refunds, write-offs, recurring billing, scenario tools and more.

**Built:**
- `api/routes_batch48.py`: about 75 routes. Warehouse stock placement (the batch 46 gap), assessor annotations, company restructure, onboarding steps, evidence from a record, follow-ups due, project expense payment, party balance, tax transaction, journal template, scenario draft edit, mapping edit/delete, consent, exports, retention, secrets, suspicious-login scan, backups (no path over HTTP; folder from `VBL_BACKUP_DIR`), security alerts list and acknowledge, AI prompts/memory/evals, next steps, placement suggestions and extension, assessor allocation, review start, workplace evidence promotion, overdue runs, random run, run reset, template revise and calibration, company template, adjustment simulation, financial data export, journal source document, and 25 company business flows. Duplicates of routes that already existed (placement complete, RFQ award) were removed.
- `services/personas.py` (AI001-AI026): one seeded rule engine, 23 persona definitions, formative score, observation sheet for assessed role-plays (AI006), suggested-events director (AI026). No model. Marked PARTIAL.
- Cash budgets may plan a fall; other kinds may not (service check plus two triggers). `Database._migrate48` rebuilds `budget_lines` once on older files; tested on a file made to look old.
- `GET /me/calendar.ics` (IN005): deadlines, scenario-run deadlines, student placements; built for a stated date.
- Consent is honoured: `SecurityControlsService.withdrawn` / `consent_withdrawn`. Gates role-plays (`ai_practice`) and the activity signal (`activity_sync`). Never having answered is not a withdrawal.
- `tests/http_harness.py` serves the demo world over a real port; `tools/orphan_audit.py` has a documented allow-list of six deliberate orphans.

**Bugs found and fixed:** `secrets_due` and the retention run returned 500 for a bad or `+`-bearing `as_at`; AI prompt `key` was not validated. Two of my own routes were wrong and corrected before finishing (alerts are per-institution, not platform; two routes duplicated existing ones).

**Registry:** AI001-AI015, AI018-AI025 and AI026 recorded as PARTIAL (rule-based, no model); IN005, VBI036 and SXSEC018 notes rewritten. The caveat above that says AI001-015 and AI018-026 are unbuilt is out of date; they are partial since this batch. Still unbuilt: IN003, IN009, IN012 (IN012's status was not rechecked: batch 45 added employer sign-in, so it may be stale).

**Not done / honest list:**
- Happy paths are untested for: reset run, revise, calibrate, apply company template, promote workplace evidence, allocate assessor, start review, random run, placement suggestions, payroll approve, write-off, refund, return, complaint, segment refresh, campaign simulation, expense claim payment, invoice from prices, document disposal, process start. They are tested for unknown ids, validation and permission only. Each needs seeded records of its kind.
- Negotiation terms (AI016/AI017: payment days, volume), the erasure workflow (SXSEC018), IN003/IN009/IN012 and recommendation rules moved server-side for the dashboard (the route returns the service's list; the browser still has its own rules).
- VBI036: the portal contract needs a unit on every activity event; company and transaction activity has none. A contract change on the portal side is needed and the portal repo is not in this zip.
- Frontend: no screen uses these routes yet. The route count in the docs was not regenerated; the live server reports its own OpenAPI.
- The other test suites are still not in this copy; only the batch 46 browser test, which needs a browser and was not run.


## Batch 49 - closing partial backend features. Tested: 77 Python tests (35 new) over real HTTP, 49-check real-browser click-through, 19 JS unit tests, new browser accessibility audit; all passing.

**Why the registry looked stuck:** it was read correctly, but (a) four API-key features and two others were already built and tested yet their notes still said they were not (stale), and (b) most of the rest are partial because of a real limit (no language model, an external provider, or data the Lab must not invent). Batch 48 moved the 23 AI personas from unbuilt to partial; that is why the partial count did not fall.

**Verified and moved to BUILT (no new code, tests added):** SXSEC006, SXSEC007, API019, SXSEC013 (read API with keys: scope, revoke, 429 per key, bearer+key refused), AD010 (programme manager routes and screen), IN012 (employer portal, which was recorded unbuilt).

**Built and moved to BUILT:**
- SXSEC018 erasure workflow (`services/batch49.py PrivacyErasure`, routes `/privacy/erasures*`); consent now also honoured by AI chat, negotiation practice and event e-mail.
- IN004 event-driven e-mail: `audit.record` calls listeners (`db.audit_listeners`); `EventMail` turns 10 recorded actions into queued mail through the existing outbox.
- IN005 assessment dates in `/me/calendar.ics` (review window `VBL_REVIEW_SLA_DAYS`, default 7).
- IN011 employee numbers (migration `_migrate49` + trigger), roster import as update-by-number, `hr-absence.csv` feed.
- AI016/AI017 payment days and volume tiers in negotiation (`negotiation_terms`, `negotiation_round_terms`).
- AI030 feedback release (`/assist/outputs/{id}/release-feedback`, `/assessments/attempts/{id}/released-feedback`).
- AI006 role-play to evidence: assessor endorses, student promotes (`/persona-sessions/{id}/endorse|promote|endorsement`).
- SXSEC010 recorded as built by design (fingerprints, no vault); TE004 and TE019 built on real-browser evidence. `tests/test_batch49_a11y_browser.py` (contrast and keyboard, light and dark) found and fixed one real fault: danger buttons in dark mode were 2.04:1.

**Bug found in an existing test:** `test_batch46_browser.py` read the key list before the page redrew it (race); fixed. The app was correct.

**Registry:** 634 built, 38 partial, 2 unbuilt (was 617 / 54 / 3). Remaining partial are: AI001-AI005, AI007-AI015, AI018-AI025 (rule-based personas match words, not meaning), AI026 (only suggests), AI029, AI031, AI034 (templated or word-overlap), API015 (no model), AD012 (official references must come from verified TVETA/CDACC sources), SXSEC008 (SQLite file not encrypted: use disk encryption), IN001, IN002, IN006, IN007, IN008, IN014 (need an external system or provider), VBI027, VBI036, VBI038 (need the portal side). Unbuilt: IN003 (identity provider), IN009 (payment system).

**Not done / honest list:**
- Erasure does not rewrite register records that name a person (e.g. supervisor files); they are listed as retained. It was tested with a student account, not with every role.
- Event e-mail covers 10 actions; others (e.g. deadlines approaching) do not mail. STARTTLS was not exercised.
- No frontend screens yet for the new routes (erasure, feedback release, role-play endorsement, negotiation terms inputs, roster import columns).
- The route-count docs were not regenerated.
- The other test suites (batches 1-47) are still not in this zip, so nothing outside the batch 48/49 tests and the browser tests could be re-run.


## Batch 50 - closing the in-Lab gaps of the file-based integrations, scenario director applies its plan. Tested: 86 Python tests (9 new: 8 at service level, 1 route test over real HTTP), 19 JS tests; orphan audit 0.

**Rule used for the status column:** a feature counts as BUILT only when nothing in its note needs an outside system. The IN series is "external system integration", so IN001, IN002, IN006, IN007, IN008 stay PARTIAL even though every gap that could be closed inside the Lab now is. AI026 moves to BUILT.

**Built (`services/batch50.py`, `api/routes_batch50.py`, `tools/sis_worker.py`):**
- IN007 live attendance: self check-in window, heartbeat minutes, late flag, staff mark/correct, report, CSV, own history.
- IN008 lending: copies, loans, renewals, returns, holds queue with a copy kept for the first in line, overdue list.
- IN002 scheduled roster sync from a drop folder; absent-row policy REPORT or WITHDRAW with a bulk-withdraw guard (30% of 10+ entries needs `confirm_bulk`).
- IN001 grades read-back (generic/Moodle/Canvas headings) and reconciliation against the Lab percentage.
- IN006 stored files sealed at rest (`EncryptedBackend`, `crypto.seal_bytes/unseal_bytes`, `encrypt-existing`); SXSEC008 encrypted backups, verify through decryption, `restore-copy`. Migration `_migrate50` adds `backup_records.encrypted`.
- AI026 `POST /scenario-director/apply`: plan becomes calendar events of one company.

**Registry:** 635 built, 37 partial, 2 unbuilt (was 634 / 38 / 2).

**Not done / honest list:**
- Still partial for a real reason: AI001-AI005, AI007-AI015, AI018-AI025, AI029, AI031, AI034 (rule-based, match words not meaning), API015 (no model), AD012 (needs verified TVETA/CDACC references), IN001/IN002/IN006/IN007/IN008 (connector to an outside system), IN014, SXSEC008 (database file), VBI027/VBI036/VBI038 (portal side). Unbuilt: IN003, IN009.
- Stored-file encryption is off unless `VBL_DATA_KEY` is set or `VBL_STORAGE_ENCRYPT=1`; a key derived from `VBL_SECRET` (development) does not turn it on by itself.
- Attendance is reported inside the Lab; nothing is read from Zoom/Meet/Teams. No fines in lending. No screens yet for any of the new routes. The route-count docs were not regenerated. The browser scripts (`tests/test_batch46_browser.py`, `tests/test_batch49_a11y_browser.py`) were not run; this batch changes no frontend file.
- The other test suites (batches 1-47) are still not in this zip.

## Batch 51 - frontend for the batch 48-50 routes

**What this batch is:** screens for routes that earlier batches built and nothing used. Rules stay on the server; the screens ask, show the answer and show the refusal.

**Backend added (four routes, all found blocking a screen):**
- `GET /privacy/exports` (services/security_controls.py `list_exports`): administrators see the institution's requests, anyone else sees their own; the exported data is never in the listing.
- `GET /privacy/retention`: the rules that are set, how many records are past each, and the valid subjects.
- `GET /assessments/decided` (`AssessmentService.decided`): decided attempts, staff all, a student only their own, with whether feedback was released. Without it a decided attempt could not be reached from the app.
- `placement_competency` is now a listable placement record kind (`api_reads`), so a student can pick which competency to submit verified workplace evidence under.

**Screens (files `view-batch51.js`, `view-batch51b.js`, `view-batch51c.js`, pure helpers in `helpers51.js`):** privacy and data; role-play (catalogue, session, observation, endorse, promote); scenario director and scenario tools; attendance (check-in, staff list, CSV); library lending and "my library"; library catalogue import and reading lists; roster sync; LMS grades import and reconcile; backups and sealing stored files; security operations; AI governance; platform tools (scenario use, dead letters, webhook delivery, storage quota); ledger tools; trainer dashboard; assessment events with assessor allocation; decided attempts with feedback release and the student's read view; assessor notes; task mapping edit and remove; placement extension and workplace evidence; student next steps; placement suggestions; webhook test; team member place and remove.

**Tests:** `tests/test_batch51_browser.py` (about 60 checks in Chromium, three runs in a row with 0 failures), `tests/test_batch51_routes.py` (the four routes), `tests/js/unit51.test.mjs` (15). The accessibility scan (`test_batch49_a11y_browser.py`) now covers the new screens: 0 findings over 64 page views, light and dark. The Python suite (86 tests, batch 51 routes included), both older JS suites and the batch 46 browser script were run again and passed. One check in `test_batch46_browser.py` ("the old key shows as revoked") is intermittent: it reads the key table before it has refreshed. That file was not changed.

**Found while testing (fixed):** "make a draft" reloaded the page and threw away what the assessor had typed; the roster run result was wiped by an automatic refresh; staff could not list students through the admin-only users route (the screens use `/students`); a prompt key may not contain dots.

**Not done / honest list:**
- Not exercised for lack of data in the demo and test worlds: LMS import and reconcile (no LMS link), AI evaluation cases and memory (no AI actor), opening balances, scheduled reversals, restructure and applying a company template, the director's apply step, placing a team member in a department (the test team has one member), acknowledging a login alert, adding a secret, restoring a backup copy.
- Audit sample detail (`GET .../samples/{id}`) has no screen.
- The Kiswahili dictionary has the new mapping labels only; the other new screens are English only (`tools/i18n_todo.mjs` was not re-run).
- The route-count docs and OpenAPI snapshot were not regenerated. `feature_registry` counts are unchanged: this batch built screens, not features.
- Library staff pickers use `/students`, which lists names only. A student with a duplicate name is hard to tell apart.

## Batch 52 - backend: every feature that was partial or unbuilt

**What this batch is:** the 37 partial and 2 unbuilt backend features, closed in code. The old rule ("built only if nothing in the note needs an outside system") could never be met by a feature that talks to one, which is why they stayed stuck. New rule, stated plainly: **built = the Lab's side is complete and tested against a local fake that speaks the outside service's real wire format.** No connector has been run against the live service. Result: 672 built, 2 partial, 0 unbuilt of 674.

**New code:** `services/connectors.py` (outbound client: https only, no private addresses, no redirects, size cap; per-institution connection settings with sealed secrets; Anthropic/OpenAI model adapters), `services/ai_model.py` (model reads meaning, closed-list JSON, rules as fallback), `services/idp.py` (JWT checks, OIDC, LTI 1.3), `services/s3.py` (SigV4), `services/batch52.py` (payments, OneRoster, provider attendance, fines + ISBN, verified references, rubric map), sealed database in `db.py`, `api/routes_batch52.py` (about 50 routes). Tables: `BATCH52_SCHEMA`.

**Closed:** AI001-005, 007-015, 018-025, 029, 031, 034, API015, IN001, IN002, IN003, IN006, IN007, IN008, IN009, IN014, SXSEC008, VBI027, AD012.

**Settings to turn it on:** administrators use `PUT /connectors/{MODEL|OIDC|LTI|ONEROSTER|ZOOM|ISBN|PAYMENT}`. Deployment: `VBL_S3_*` (object storage), `VBL_DB_SEALED=1` + `VBL_DATA_KEY` (sealed database), `VBL_AI_PROVIDER/KEY/MODEL` (model without a connection row), `VBL_OFFICIAL_HOSTS` (extra reference hosts). LTI and OIDC RS256 need the `cryptography` package.

**Tests:** `tests/test_batch52_connectors.py`, `_services.py`, `_routes.py` (20 tests; fakes in `tests/fakes52.py`). Full non-browser suite in this zip: 115 tests passing.

**Still partial (2):** VBI036 needs the portal contract to accept `activity.logged` without a unitId (portal repo). VBI038 has JSON endpoints but no admin page.

**Not done / honest list:**
- SAML sign-in is not offered (OIDC only).
- Live runs against a real model, LMS, Zoom, M-Pesa, S3 or IdP have not happened. Expect first-connection tuning.
- A model improves reading of meaning; it was never evaluated for quality, only for safe handling of its output.
- Sealed database: up to one interval of writes can be lost on a crash; the database must fit in memory.
- No screens yet for the new routes (frontend is next). The route-count docs and OpenAPI snapshot were not regenerated.
- `rubricScores` is an additive optional field; the portal must be updated to use it.

## Batch 52 frontend (screens and click-tests)
- New screens over the batch 52 routes: /admin/connections, /admin/oneroster, /admin/lti, /c/:cid/payments, /library/fines, /library/isbn, /admin/curriculum/references, /admin/curriculum/rubric-map, /videos/:vid/attendance-import, /security/identities, /auth/callback (provider sign-in), /c/:cid/write-offs. `/auth/me` also returns institution_code.
- Verified in Chromium: tests/test_batch52_browser.py (71 checks, 0 failures) and tests/test_batch52_rows.py (row click-tests); tests/js/unit52.test.mjs for the pure rules.
- Bugs found by the click-tests and fixed: the proposer was offered Verify (wrong id field); a refused provider code signed the person out (bearer sent on the callback); verify forced a live link check (now a choice); focus lost after a cancelled action; write-off approve used a route without the company prefix.
- Checklist: 11 rows moved to BUILT with named evidence. Still PARTIAL/NOT_STARTED: see frontend_checklist.csv (36 PARTIAL, 4 NOT_STARTED).
- Not verified: none of the outside connections has run against a live service (fakes only); no screen-reader pass; no native Kiswahili review.

## Batch 53 frontend (click-through of every remaining row)
- Method: every row that was PARTIAL or NOT_STARTED after batch 52 was clicked through in a real Chromium: `backend/tests/test_batch53_rows.py` (7 groups, each in its own process with its own fresh demo institution; 328 checks, 0 failures). One row or several: `... test_batch53_rows.py FE-ROW-ID[,FE-OTHER-ID]`. `tools/apply_batch53.py` records the result in `frontend_checklist.csv` (idempotent).
- Checklist now: 220 BUILT, 1 PARTIAL (FE-FND-25), 1 NOT_STARTED (FE-QA-09). 40 rows moved to BUILT with named evidence; FE-QA-06 split into contrast/keyboard (BUILT) and FE-QA-09 (screen reader pass, manual); 12 rows added for the batch 52 screens (FE-INT-03 to 07, FE-LIB-01/02, FE-CUR-01/02, FE-LRN-05, FE-SAL-10/11).
- Suites re-run after the changes, all passing: tests/js (4 files), the Python suites of batches 48 to 52, and the browser suites of batches 46, 49 (0 contrast/keyboard findings over 64 page views), 51 and 52.
- Bugs found by the click-tests and fixed:
  - Screens compared a person to `me.id`, but `/auth/me` returns `user_id`: separation-of-duties gating on prompts, requests and erasure never matched (a drafter was offered Approve on their own draft).
  - After a successful button action with no page refresh the button stayed disabled (`wireActions`): a second download needed a reload.
  - A student was offered Cancel on a proposed placement and the server refused it; students could not propose a placement at all (employers are staff-only). Openings now carry employer and dates and offer "Propose this placement"; a student may withdraw only while it is PROPOSED.
  - Notifications showed an id fragment instead of their text; added Mark as read. The approver lookup showed "Approver / Status done" when no rule covered an amount.
  - Platform administrator's Analyse on the scenario editor returned 403 and showed nothing. Scheduling a reversal again after cancelling one returned a server error (now a clear Conflict). The parent-company form was shown to students who may not use it.
  - Purchasing exceptions could not be resolved from the screen: a Resolve button (reason required) was added for people who may approve purchases.
  - The quality dashboard said sampling routes "do not exist yet"; the learning page claimed to search notes and bookmarks; the team and scenario hints named the wrong role. Texts corrected.
  - At phone width the top bar pushed every screen to 462 px wide (sideways scrolling); it now wraps.
- Rules the click-tests pinned down (not bugs): tax-inclusive amounts round the net down; a credit note is applied to a customer's open invoices first; a moderation is completed only by its assigned moderator; a second review only by the named reviewer; the team lead may act for either department; a journal has at most one scheduled reversal ever.
- Test infrastructure: layout baselines in `backend/tests/visual_baselines` (text masked, 3% tolerance; `VBL_UPDATE_BASELINES=1` rewrites them); load ceilings are regression guards set from the first measurement, not targets met: first screen 7.1 to 7.6 s on a throttled phone (ceiling 10 s), about 1,038 KB (ceiling 1,300 KB), 69 to 101 requests (ceiling 125). The per-user rate limit is raised inside the test harness only.
- **Not done / honest list:**
  - FE-FND-25 stays PARTIAL: only the navigation and dashboard change in Kiswahili; 1 of 12 other screen titles changes and about 40% of words are identical in both languages. The i18n scan only sees text passed through `t()`, so "447 of 447 translated" does not mean screens are translated. Needs translation work and a native review.
  - FE-QA-09: no screen reader pass (NVDA, TalkBack); it needs a person.
  - FE-FND-26 was checked over TLS with a self-signed local certificate, not a public domain with a CA-signed certificate.
  - None of the outside connections (portal, OneRoster, LTI, provider sign-in, payments, ISBN, meeting platforms) has run against a live service; only fakes.
  - The 12 batch 52 rows rely on the batch 52 browser suite, re-run here but not extended.
  - The platform-admin "create user" route does not pass an institution, so a platform administrator cannot create an institution administrator through the API (the service supports it). Not changed.
  - The first load is heavy on a slow phone (about 1 MB, up to 101 requests); bundling would help. Not done.

## Batch 55 (production-readiness pass over the batch 54 audit)
Scope: the batch 54 audit's gaps. No feature codes changed status.
- Route sweep (`backend/tools/route_sweep.py`): 763 of 804 routes driven over HTTP with schema-built bodies; found and fixed 3 x 500.
- 26 success-path tests (`test_batch55_success.py`), 16 security/deploy/backup tests (`test_batch55_deploy.py`); suite now 157 tests, `backend/run_tests.sh` exists again.
- Screens for routes with no screen: `view-batch55.js` (company "More tools", platform "Platform tools"), 39 company actions, 5 platform actions; `wiring_diff.py` now reads action tables.
- Crawler: `seed()` gives all 27 previously skipped detail screens a sample; 185 screens x roles crawled in chunks, remaining findings fixed (see README).
- Added `tools/preflight.py`, `tools/load_smoke.py`, `docs/DEPLOYMENT.md`.
- Not done / not verified: see `docs/DEPLOYMENT.md` section 5. FastAPI adapter covers 27 of 804 routes. Tests from batches before 44 are still absent.

## Batch 56 (open items of batch 55)
- 49 success tests (`test_batch56_success.py`); `tools/prove_routes.py`: 295 of the 350 routes batch 54 called unproven now have a recorded success (55 left, `audit56/without_a_success.txt`).
- Fixes: payroll line adjustment (route/service type mismatch), payables allocation key, HTTP 500 on unexpected or repeated body fields (central 422), listen-backlog stall (p99 1,018 ms to 39 ms), webhook test isolation.
- `tests/test_batch56_load.py` (burst latency, hostile bodies); crawl re-run on all 185 screens; suite is 208 tests.

