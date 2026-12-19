# Production-readiness status (this batch: INT-128 to INT-148)

Scope: the work items of the Production-Readiness Feature List that can be done **without editing any VBL or VTL file** (no "O" items), plus the portal-rehearsal pieces. `vbl/` and `vtl/` are still byte-identical (`npm run preservation`). Every new capability is **off by default or additive**: a deployment that was valid before this batch behaves exactly as before.

Legend: **Done and tested** = covered by executed tests against the real VBL and VTL processes (and a real Chromium for UI). **Partial** = built, tested for what is stated, with the gap named. **Black** = fully built but cannot be tested in the build environment (reason given). **Not started** = not in this batch.

## Done and tested

| Item | What now exists | Code | Proof |
|---|---|---|---|
| PRD-FLW-01 | VBL decisions published as `assessment.result` (competency_decision, `official=false`) through VBL's authenticated read API | INT-130 | `prd-publisher` tests, real VBL |
| PRD-FLW-02 | VBL evidence references: pointer, version, VBL's own full 64-hex hash; evidence content never copied (test searches the whole gateway store and audit log for it) | INT-131 | same |
| PRD-FLW-07 | Competency codes published; lookup endpoint returns portal code when the portal has mapped it, otherwise the lab code flagged unofficial | INT-132, INT-144 | same |
| PRD-FLW-08 | VTL poller: interval setting, back-off, counters, cursor inspect/repair (audited); outage loses and repeats nothing | INT-136 | unit + integration |
| PRD-FLW-09 / 10 | Reconciliation report and idempotent backfill | INT-133 | integration |
| PRD-PRT-01 | Portal simulator (library + CLI) speaking the real contracts and HMAC | INT-137 | `prd-portal` |
| PRD-PRT-02 | Portal-issued sign-in into both labs through their native connectors; `MAU_LOGIN_MODE=gateway\|portal\|both` | INT-135 | `prd-portal`, real browser |
| PRD-PRT-04 | Contract kit: examples for all 13 event types (13 valid, 12 invalid), offline validator, signature and assertion checks | INT-138 | unit; kit agrees with the gateway's own validator |
| PRD-PRT-05 | `MAU_REQUIRE_UNIT_REF=1`: portal results must name a unit from the loaded list; unit-list loader in the simulator | INT-139 | integration |
| PRD-PRT-06 | Official (portal) vs lab results returned apart and shown separately on the platform home (no lab page edited) | INT-143 | integration + browser |
| PRD-PRT-07 | Portal suspend/close ends sessions in both labs at once; reactivation allows a new sign-in | INT-134 | integration |
| PRD-SEC-01 | Subscriber and webhook secrets encrypted at rest (AES-256-GCM), rotation CLI `tools/ops/secrets.mjs` | INT-128 | unit; CLI exercised by hand |
| PRD-SEC-05 | Permissions-Policy, COOP, CORP on gateway-owned responses; lab CSPs untouched | INT-140 | integration |
| PRD-DAT-05 | Production refuses the demo portal stand-in and unsafe new settings | INT-140 | unit |
| PRD-OPS-01 | `/metrics` (Prometheus), fixed labels, no personal data, token-protected, disabled in production without a token | INT-129 | unit + integration |
| PRD-OPS-07 | Friendly outage page for browsers; API clients keep JSON 503 | INT-141 | integration |
| PRD-OPS-12 | Status feed JSON and RSS | INT-145 | integration |
| PRD-UXA-03 | "Open in a new tab" hand-off with a one-time code | INT-142 | integration + real browser |
| PRD-UXA-04 | Expiry warning and one-click renew in the shell | INT-146 | real browser |
| PRD-UXA-08 | Administration console `/platform/admin.html` | INT-147 | real browser |

## Partial

| Item | What is covered | Gap |
|---|---|---|
| PRD-VER-01 / 02 / 03 | Chromium tests (Playwright, run here): home sign-in, wrong password, banner, tiles, status, results, sign-out, shell menu and Esc, single sign-on across both labs in one tab, new-tab hand-off, CSP-violation check | not wired to a CI job; no screenshots stored; no keyboard Tab-order audit |
| PRD-UXA-02 | 360 px: no horizontal scroll, buttons at least 44 px on the home page | admin console and shell menu not measured on mobile |
| PRD-FLW-01 | manual and on-demand runs | the automatic timer (`MAU_PUBLISH_VBL=1`) and several institutions are not exercised by a test |
| PRD-FLW-10 | idempotent | VBL's read API exposes only the 200 most recent decisions per call; older history is unreachable and the report says so |
| PRD-PRT-02 | learner sign-in | trainer sign-in needs a VBL staff mapping created by an admin; only the "unmapped" refusal is tested |
| PRD-PRT-07 | all sessions the gateway issued or saw | a VBL session that never touched the gateway cannot be listed |
| PRD-UXA-03 | single gateway | the code lives in memory; replicas would not share it |

## Black (built, cannot be tested here)

| Item | Why |
|---|---|
| PRD-PRT-09 (part), INT-148 | `docker-compose.yml` and `.env.example` pass every new setting through. Syntax validated with `docker compose config`; no Docker daemon here, so images were not built or started. |

## Not started (needs your input, or outside this batch)

* **Needs a decision first:** PRD-FLW-03 (service-account policy), FLW-04 (VTL full hash needs an original-file change or a VTL route that exposes it), PRD-PRT-03 (portal's identity provider), PRT-08 (single origin vs subdomains), PRT-10 (portal role names), all of section J (original-file changes), DAT-01/02/04 (policy and wording), UXA-05 (translations).
* **Needs infrastructure:** VER-05/06/07/09 (Docker, nginx, a real host, VBL's `--browser` suite), PRF-01/05, OPS-05/06/09 (load host, test host).
* **Not built in this batch:** FLW-05 (attendance) and FLW-06 (notification bridge) are blocked by a gap in VBL's read API: attendance is per live session and there is no list of sessions to walk, and notifications are per company. They need a VBL route or a session list to enumerate. SEC-02/03/04/06 to 13, OPS-02 to 04, 08, 10, 11, PRF-02 to 04, UXA-01/06/07, DAT-03/06, QLT-01 to 09, VER-04, 08, 10.
