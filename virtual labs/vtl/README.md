# Virtual Technology Lab (VTL) — Batch 6

Batch 6 finishes the **four yellow (partial) features** left from batch 2. Each lost its declared limitation, keeps its own dedicated service, and has its own tests, including a run as a standalone HTTP service.

**Register now: 381 green · 21 black · 0 yellow · 0 unbuilt · 0 broken.** Whole suite: **521 tests, 0 failing** (40 new in `tests/b6-*.test.mjs`).

| Feature | Old limitation | What it is now | How it was verified |
|---|---|---|---|
| `IPL-104` ACL analysis | shadowing found against a single earlier rule only | exact: each rule is a 4-D box (src × dst × proto × port or port range); shadowing, redundancy and conflicts are decided against the **union** of earlier rules by box subtraction (`core/lib/aclbox.mjs`). Adds the rules responsible, a witness packet for every live rule, downstream redundancy, order-sensitive overlaps and a first-match packet tester | brute-force oracle over every packet of a small universe on 400 random ACLs, plus hand cases |
| `SDL-103` SQL over learner tables | SELECT only | runs on the SDL-301 engine: joins, aliases, derived tables, correlated subqueries, UNION, CASE, INSERT/UPDATE/DELETE, DDL, constraints, transactions. Column types inferred, measured query plan, `tablesAfter` returned for round-tripping | 40 queries and DML/DDL/transaction scripts compared cell by cell against **real SQLite** (`node:sqlite`) |
| `SDL-107` complexity analyser | regex/brace matching, confused by regex literals | real parse (acorn 8.18, MIT, vendored in `core/lib/vendor/`): McCabe cyclomatic + SonarSource cognitive complexity with a line-by-line breakdown, nesting depth, classes/getters/static blocks/async/generators, syntax errors with line and column | values derived by hand incl. the SonarSource white-paper examples; torture cases that broke the old version |
| `AIL-107` prompt-injection screening | patterns only; no live LLM or semantic attacks | normaliser (invisible chars, tag smuggling, homoglyphs, spacing, leetspeak, reversal, ROT13, base64/hex/percent/entities, nested) + multilingual rules + trained Naive-Bayes classifier scored per sentence; honest leave-one-family-out CV; 20 evasion probes vs the original filter; **red-team harness** against a real model endpoint | CV combined F1 0.91 (2 false alarms in 152 held-out-family examples); harness tested on a local stub model server |

### Why AIL-107 is black, not green
Everything runs and is tested, but the red-team half (`target = configured`) has **never been run against a real LLM**: none was available. It is verified only against a stub server that proves the harness counts successes, blocks and utility correctly. Set `VTL_LLM_URL` (OpenAI-style chat-completions URL; optional `VTL_LLM_KEY`, `VTL_LLM_MODEL`) and run it. The endpoint comes from the server environment only, never from learner input. A screen lowers the attack rate, it does not make a model safe: story-framed requests still evade (reported in `evasionsDefeatingFilter`).

### Things to know
* The only third-party code is `core/lib/vendor/acorn.mjs` (MIT, licence alongside). Everything else is still zero-dependency.
* `SDL-103` output labels changed (SQL engine lower-cases and unqualifies them, e.g. `course`, `avg(score)` instead of `s.course`, `AVG(m.score)`); `rows` are objects, `matrix` holds the raw arrays. The one batch-2 assertion on those labels was updated.
* `IPL-104` does not model source ports, TCP flags/established, ICMP types, time ranges or object groups (the old version never did either).
* The classifier corpus (`core/lib/promptcorpus.mjs`, 152 hand-written examples) is small. After seeing misses I added two rules and four benign families, so treat the cross-validation figure, not the hand-picked unseen examples in the test, as the generalisation estimate.

---
# (Batch 5 notes)


Batch 5 closes the 20-item unbuilt backlog from batch 4. **Every one of the 20 is now a real service with its own tests; nothing is a skeleton or a demo that does nothing.** `docs/UNBUILT_BACKLOG.json` is empty and `docs/BACKLOG_CLOSED.json` maps each old `BL-0nn` to the service that closed it.

**Register now: 378 green · 4 yellow (older batch-2 limitations: `AIL-107`, `IPL-104`, `SDL-103`, `SDL-107`) · 20 black · 0 unbuilt · 0 broken.** Whole suite: **481 tests, 0 failing** (78 new in `tests/b5-*.test.mjs`).

| Closed backlog item | Service | Register | What is real | What could not be verified here (why it is black) |
|---|---|---|---|---|
| BL-004 SQL beyond SELECT | `SDL-301` | green | own SQL engine: DDL, DML, joins, correlated subqueries, constraints, transactions, savepoints | — |
| BL-005 Collaborative editing | `SDL-302` | green | RGA text CRDT, RFC 6455 WebSocket server at `/ws/collab`, persistence, access control | — (no browser client is shipped) |
| BL-007 Larger neural networks | `AIL-301` | green | MLP trainer (Adam/SGD, early stopping, gradient-checked), model save/predict | CPU-only: ≤ ~1M parameters, no convolution layers |
| BL-015 Timetable soft constraints | `AUT-302` | green | simulated annealing over AUT-201 timetables; hard rules independently re-audited | — |
| BL-001 Device configuration | `IPL-301` | black | telnet client, config diff/lint/push/verify/rollback | no physical router/switch (tested on a sandbox device over TCP); SSH not implemented |
| BL-002 Wireless survey | `IPL-302` | black | path-loss fitting, AP location, coverage/SINR maps | no survey instrument or site (synthetic RSSI) |
| BL-003 OS installation | `ICTL-301` | black | hardware preflight, partition planner, evidence-gated steps | no physical machine |
| BL-019 SMART / ECC | `ICTL-302` | black | smartctl/edac-util parsers, health rules, trends, `scripts/vtl-agent.mjs` | no real failing hardware |
| BL-006 Vulnerability scanning | `CYB-301` | black | signed scope, four-eyes approval, window, kill switch, non-intrusive checks | no real client engagement or third-party network |
| BL-008 Till reconciliation | `BNK-301` | black | KES denominations, dual count, variance policy, deposit slip, hash-chained log | no real cash |
| BL-018 Mobile-money flow | `BNK-302` | black | Daraja-shaped STK push sandbox, signed callbacks, reconciliation | no provider account or public callback URL |
| BL-009 Archive digitisation | `RM-301` | black | PNG/JPEG/TIFF header QA, fixity manifests, conservation triage | no scanner or physical records |
| BL-020 Barcode / RFID | `RM-302` | black | Code 128 decoder, GS1 SGTIN-96 / GID-96, shelf reconciliation, custody chain | no scanner, reader or tags |
| BL-010 Portal connector | `PTL-301` | black | signed idempotent event push, retry, circuit breaker, dead-letter | real portal's endpoints unknown (stand-in portal) |
| BL-011 CDACC unit mapping | `PTL-302` | black | TF-IDF mapper, gap report, traceability CSV | the official CDACC inventory was not available (SAMPLE units only) |
| BL-017 LTI signature check | `PTL-303` (+ `PTL-202`) | black | RS256/ES256 + JWKS cache/rotation; `PTL-202` now verifies signatures | not run against a real LMS key set |
| BL-012 Employer e-signature | `ATT-301` | black | one-time link + SMS code, Ed25519 signature, public `/api/v1/public/esign/*`, `web/sign.html` | no real employer; legal acceptance not reviewed |
| BL-013 Email / SMS delivery | `AUT-301` | black | SMTP client (STARTTLS/AUTH), SMS adapters, retry, opt-out, quiet hours | no real SMTP relay or SMS account |
| BL-014 ICC colour proofing | `GDL-301` | black | ICC parser, CLUT interpolation, ΔE2000 (published values), separation by inversion | no real press profile; ICC v4 `mAB` tables unsupported |
| BL-016 Exam proctoring | `AUT-303` | black | event validation, explainable scoring, review/appeal, `web/proctor-client.js` | not run in real browsers / with a real webcam |

## New endpoints and files
* WebSocket `GET /ws/collab?doc=ID&token=…[&create=1&open=1]` (SDL-302).
* Public, token-authenticated `GET|POST /api/v1/public/esign/<token>` and the page `/sign.html` (ATT-301); rate limited.
* `scripts/vtl-agent.mjs` hardware-health collector (ICTL-302); `web/proctor-client.js` exam-page module (AUT-303).
* Two more autopilot jobs: `AUT-301` (delivery, every 2 min) and `PTL-301` (portal push, every minute): **21 jobs** in total; both are harmless on an empty store (no provider / no portal URL configured).

## Environment variables (all optional)
`VTL_SMTP_HOST/PORT/SECURE/USER/PASS/FROM`, `VTL_SMS_PROVIDER/URL/KEY/USERNAME/SID/TOKEN/FROM`, `VTL_PORTAL_PUSH_URL` (+ the existing `VTL_PORTAL_SECRET`), `VTL_ALLOW_EXTERNAL_SCANS=1` (leave unset unless you have written authority to scan outside your own lab network).

## Defects found while building (fixed)
* `ICTL-301`: the first partition planner sized the root partition from a fractional MiB count, overflowing the disk by one MiB on some sizes (caught by the independent overlap/size checker over 500+ combinations).
* `AUT-303`: the retention purge called a store method that does not exist, so expired exam sessions would never have been deleted (caught by asserting the sessions are really gone).
* `SDL-301`: unknown or ambiguous column names were not reported on empty tables (the column check ran per row).
* `BNK-301`: plain greedy change-making gives 3 pieces for KES 80 where 2 coins of 40 do; replaced by an exact method and checked against dynamic programming up to KES 3,000.

## Honest limits to read before relying on any black item
Black means: written, default run passes, tests pass, but the real-world half (hardware, accounts, a real counterparty) was not available. The `untested` text on each service says exactly what; it appears in the register and in each service's metadata. Nothing here was run against production systems, real money, real cash, real third-party networks or real students.

## Defects found by the batch-4 tests (fixed then)
* `CYB-015`: the hardened rule proposal turned an explicit `deny any any` into `permit any any`.
* `IPL-031`: student answers matched on any shared word, so "Gateway failure" was marked consistent with "DNS failure"; "DNS" itself was ignored (length filter).
* `ICTL-016`: the "price weight +20" sensitivity hard-coded the default 40/60 weights and did not rebalance to 100.
* `ICTL-007`: no advice was given when the 3-2-1 backup rule failed.
* `SDL-009`: cyclomatic complexity counted unconnected nodes, so it was too low (1 instead of 2 for one decision).
* `SDL-043`: `/.env` (and `.env*`) in `.gitignore` was reported as unprotected.
* `STL-021`: `nextPeriodForecast` was the forecast for the last observed period, not the next one; parameter labels showed float noise.

`npm run register` now exports all rows, not only batch 3.

---
# (Batch 3 notes)


Batch 3 adds **109 new feature services** (IDs `xxx-201` and up) on top of batch 2, every one with its **own dedicated service file**, real computation (no CRUD shells, no stubbed results) and its own test that checks the answer against a known value, a hand calculation or an independent re-computation. It also adds **6 more autopilot jobs** (19 now: fee reminders, notification digests, workflow SLA escalation, report cards, data-quality sweeps, storage quotas), two dedicated browser pages (`timetable.html`, `seating.html`) and a **black** status in the register.

## Register colours (updated)
* **Green** = default run passes, a dedicated test names the feature ID, no limitation declared.
* **Black** = fully written and wired, default run passes, **only verification that needs a tool the build environment did not have is outstanding** (named in the `untested` field and shown on hover / in the CSV). Batch 3 has 3: `AUT-201` and `AUT-202` (their browser pages were never opened in a browser) and `RM-204` (the Code 128 SVG was never scanned by a reader). Their backend logic is covered by node tests.
* **Yellow** = runs, but a limitation is declared (`partial`). Batch 3 has 1: `PTL-202` (LTI claims are validated, the RS256 signature is not: that needs the platform key set over the network).
* **Blank** = known but unbuilt (`docs/UNBUILT_BACKLOG.json`, now 20 items).

Batch 3 result: **105 green, 3 black, 1 yellow, 0 broken** (109 features). Whole suite: 338 tests, 0 failing.

## Batch 3 labs
IPLAB 201-209 (IPv6, BGP best-path, Ethernet/CRC-32, EIGRP, link budget, Erlang-B, IPv4 fragmentation, policer/shaper, NTP) · SDLAB 201-210 (expression parser, graph algorithms, hash tables, AVL, encodings, semver, query planner, allocators, race explorer, clone detector) · CYBLAB 201-208 (TOTP/HOTP, KDF calibration, certificate chains, scan analysis, LSB stego forensics, ALE/ROSI, filter-vs-encode, PKCE) · AILAB 201-208 · STATLAB 201-207 · BNKLAB 201-207 · INSLAB 201-205 · FSSLAB 201-205 · PADLAB 201-205 · OFFLAB 201-205 · RMLAB 201-205 · ICTL 201-207 · GDLAB 201-205 · ATTLAB 201-205 · AUTLAB 201-212 · PTLLAB 201-206.

## Running automatically
Six new services declare `auto`: `AUT-203` fee-arrears reminders (6h), `AUT-204` event digests (1h), `AUT-206` workflow SLA sweeper (15m), `AUT-207` report-card compiler (1d), `AUT-209` data-quality sweep (1d), `AUT-210` storage-quota enforcer (6h). They read data the portal pushes into the `sys` scope (keys below), write messages to the shared `outbox`, and are idempotent: re-running changes nothing until something new happens. See `docs/PORTAL_INTEGRATION.md`.

## Caveats specific to batch 3
* Statutory figures (PAYE bands, levies, relief) in `FSS-201` are **editable illustrative defaults**: load the current tables before any real payroll.
* `PTL-205` and the automation jobs act on stored workspace data; with an empty store they report "nothing to do" rather than inventing data.
* Three existing batch-2 tests were updated because batch 3 legitimately changes what they count (19 autopilot jobs, a BLACK status) and one (`PTL-106`) compared a score to a hard-coded `0.1` while the service itself uses `minScore 0.08`; the test now uses the service's own threshold.

---
# (Batch 2 notes)


Batch 2 adds **146 new feature services** (IDs `xxx-101` and up) to the 127 from batch 1, a **drag-and-drop network topology canvas**, an **autopilot** (13 services run themselves on a schedule, no human needed), **portal integration** (signed service-to-service routes, SSO token exchange, OpenAPI) and a **live feature register**. Everything is zero-dependency Node >= 20.

```bash
npm start                 # http://localhost:4100  (dev logins: student1, trainer1, admin1 / vtl-dev)
VTL_AUTOPILOT=1 npm start # same, with the autopilot running scheduled jobs
npm test                  # all suites, including the batch 2 ones
npm run register          # writes docs/register.json, VTL_FEATURE_REGISTER.{csv,html,xlsx}
node scripts/smoke.mjs    # runs every service once on defaults
```

## Register (green / yellow / blank)
Computed from evidence, not typed in (`core/register.mjs`):
* **Green** = default run passes, a dedicated test names the feature ID, and no limitation is declared in the module.
* **Yellow** = it runs, but a limitation is declared (`partial`) or no dedicated test exists yet.
* **Blank** = known but unbuilt, listed in `docs/UNBUILT_BACKLOG.json`.
Open `/register.html` in the app, or the exported `VTL_FEATURE_REGISTER.html` / `.xlsx`.

## Batch 2 labs
IPLAB networking (101-113), SDLAB software (101-114), ICTL (101-113), CYBLAB (101-112), AILAB (101-110), STATLAB (101-109), BNKLAB banking (101-110), INSLAB insurance (101-105), FSSLAB (101-103), PADLAB public administration (101-105), OFFLAB office (101-106), RMLAB records (101-106), GDLAB graphic design (101-108), ATTLAB attachment (101-108), AUTLAB automation (101-116), PTLLAB portal (101-108).

## Autonomy
`core/autopilot.mjs` runs every service that declares `auto:{every,input}` as the `system` admin through the same code path as HTTP. Job state persists in the store, failures back off, runs never overlap. Admins can trigger a job from `/autopilot.html`. See `docs/PORTAL_INTEGRATION.md`.

## Known caveats (read this)
* The master specification and unit inventory were **not** in the batch 1 zip, so the 1xx feature IDs and the lab split follow the lab prefixes of batch 1, not an official numbering. Renumbering later is a rename of the file plus its ID.
* No CDACC unit mapping is claimed (`BL-011`).
* Declared partials: IPL-104, SDL-103, SDL-107, AIL-107.
* Physical-lab and workplace tasks cannot be simulated: `docs/PHYSICAL_LAB_AND_WORKPLACE_GAPS.md`.

---
# (Batch 1 notes, still accurate)


Zero-dependency Node.js (>= 20) monorepo module: **127 independent feature services**, an HTTP gateway, a learner/trainer web UI, a hash-chained audit log, and 71 automated tests. It runs on its own today and is designed to be mounted into the main portal / VBL later.

```bash
npm start                 # http://localhost:4100   (dev logins: student1, student2, trainer1, admin1 / password vtl-dev)
npm test                  # 71 tests (unit, permission, isolation, sandbox, HTTP end-to-end)
npm run catalogue         # regenerate docs/VTL_FEATURE_CATALOGUE.csv from evidence
node core/standalone.mjs IPL-003 4101    # run ONE feature as its own service
```
No `npm install` is needed. Set `VTL_SECRET`, `VTL_DEV_PASSWORD`, `VTL_DATA`, `PORT` to override defaults.

## Layout
| Path | Purpose |
|---|---|
| `services/<lab>/<ID>.mjs` | One module per feature. Exports `svc({id, lab, title, summary, actor, fields, run})`. File name must equal the feature ID (enforced). |
| `core/registry.mjs` | Loads services; rejects duplicate IDs, wrong lab prefixes, misnamed files. |
| `core/app.mjs` | HTTP gateway: auth, role checks, input coercion/validation, attempt persistence, audit. |
| `core/store.mjs` | Atomic file-backed namespaced store + SHA-256 hash-chained audit log. |
| `core/sandbox.mjs` | Isolated student-JS runner (separate process, Node permission model, limits). |
| `core/stats.mjs`, `core/util.mjs` | Shared maths (t/χ²/normal distributions, OLS, IPv4, PRNG). |
| `web/` | Schema-driven UI generated from each service's field definitions (no per-feature stubs). |
| `tests/` | `node:test` suites. |
| `docs/` | Catalogue, API/data model, validation report, gaps, deployment/rollback. |

## What is real vs. what is not (read this)
* Every service performs genuine computation/simulation on student input and returns assessable output; none is a CRUD form. `tests/registry.test.mjs` fails the build if a service echoes its input or returns a trivial result.
* **Official CDACC unit mapping is NOT populated.** The curriculum PDF and the VBL ZIP were not part of this upload, so Phases 1–3 (repository audit, unit inventory, unit gap analysis) have not been performed. `VTL_UNIT_TO_FEATURE_TRACEABILITY.csv` is an empty template; EVL-020 will compute honest coverage once the inventory is supplied. No CDACC compliance or accreditation is claimed.
* Code execution (SDL-002/013/014) is process-level isolation. Before exposing it to the public internet, run it in a container/VM (see deployment guide).
* Not in batch 1: graphic-design lab (GDL), attachment (ATT), most of PAD/OFF/RM, drag-and-drop topology canvas (IPL-001), SQL engine (SDL-026), real-time collaboration.


## Learner interface

A complete learner-facing app lives in `web/learner/` and is served at `/learner/`. See `docs/LEARNER_UI.md` and `LEARNER_UI_REGISTER.html`.
