# Batch 6 — what is in it

102 new feature services (B6-001 … B6-102), each one file under `src/services/b6/<group>/`, each with its own code, routes, catalogue entry and (where it needs one) frontend module. Batch 6 is cumulative: it contains batches 1–5 unchanged except for three small edits listed at the end.

Direction: the independent audit workbook (`MEASUR_Live_Class_Register_Audit.xlsx`) showed which spec slots were unbuilt or only partly built. Batch 6 builds code for those gaps first (evidence integrity, retention, security controls, privacy workflows, resilience, observability, portal/SSO, scheduling, relational migration) rather than adding more analytics. `REGISTER.html` has the batch 6 grid and a list of the older LC slots each service advanced.

Colours: green = built · yellow = partial (limit stated on hover) · **black = code complete, only a test that needs missing tools remains** · blank = not built.

| | Count |
|---|---|
| Built (green) | 56 |
| Partial (yellow) | 39 |
| Black (code complete, needs a tool to test) | 7 |

## Black boxes — what you must test
- **B6-003** append-only attribute: run as root on ext4/xfs, then confirm appends work and truncation fails.
- **B6-007** NTP monitor: needs outbound UDP 123.
- **B6-027** media revocation: three browsers; remove one person, the others must drop their peer connection.
- **B6-039** ClamAV: needs a clamd daemon; upload the EICAR file.
- **B6-040** built-in HTTPS: needs a certificate and key.
- **B6-094** PostgreSQL data export: load the generated SQL into a real PostgreSQL.
- **B6-096** S3 signing: the signer matches the published AWS example; the PUT upload needs a real bucket.

## Honest limits (the yellow ones)
Each yellow box states its limit. The main themes: protections that only help if storage is genuinely separate (anchor mirror, witness chain, offsite copy); organisational decisions that code cannot make (legal basis, DPIA outcome, breach notification); no PostgreSQL runtime, no SFU, no speech recognition, no video editing, no real identity-provider login flow.

## Tests
`npm run smoke6` — 150 checks. Generic: every B6 automation is run once and every read-only action is called as each role (no 5xx). Targeted (`tools/tests6/`): independent recomputation where possible — SigV4 against the AWS documented example, TURN credentials against the coturn scheme, WCAG ratios, OIDC with generated keys, archive/restore byte-for-byte, seal verification, erasure, dual-control export, refresh-token reuse, replay, service tokens, maintenance window, scheduled poll opening, anonymous poll unlinking, graceful termination. Earlier suites: `smoke4` 149/149, `smoke5` 179/180 (one test that already flaked before batch 6), `smoke3` 319/320 (disk-space check fails in a sandbox; fails without batch 6 too).
Browser-only items were not tested (no browser here).

## Edits to earlier code
1. `src/core/loader.js` — loads the `b6/` folder.
2. `src/services/b3/00-core/b3-001-ui-catalog.js` — group labels for batch 6.
3. `tools/smoke3.js` — approves monitoring first, because B6-058 now blocks focus tracking until an administrator records an approved assessment (this is the intended behaviour; on a real system an admin does this once under “Privacy”).

## Behaviour changes you will notice
- Focus (attention) tracking answers 403 until approved (B6-058).
- Retention windows change only through a two-administrator proposal (B6-059); the old direct edit is not offered.
- Privileged accounts without TOTP are restricted after a 14-day grace period (B6-032).
- Uploads are content-checked (B6-038); fake PDFs and executables are refused with 422.
- State-changing requests answer 503 while the ledger, signing key, secrets file or disk is unavailable (B6-044).
