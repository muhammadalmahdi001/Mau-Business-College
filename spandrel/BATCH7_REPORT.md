# Batch 7 report - SEC, INTG and the INS carry-overs

## Line count: 6,611 real lines - the 10,000 target was NOT met
Measured with `scripts/count_lines.py` (tokenised: no blanks, comments or docstrings) on `silas/`: 51,929 before, 58,540 after = **+6,611**. Short by about 3,400.
By area: SEC 3,058 + routes 527; INTG 2,158 + routes 236; INS carry-overs 307; migrations 150; register 73; remainder is edits to existing files.
ADM (administration dashboards) was started to close the gap and stopped unfinished; it is **not** in the package proper - see `wip/adm_unwired/README.md`. It has never been run.

## Delivered (all with automated tests; full suite result at the bottom)
- **SEC001-030** - authentication (revocation, lockout, service accounts), custom roles and per-person grants, isolation registry and a tenant-isolation probe suite, classification, sensitive-data
  detection, pseudonymisation, prompt-injection and malicious-document detection, content isolation and quarantine, output validation, tool guard wired into the agent engine, key ring and secret vault,
  audit/monitoring/prompt log, retention + legal holds, erasure workflow, consent, usage policies, provider data-handling controls, incidents, security test corpora, compliance self-assessment,
  encrypted backups, AI governance register, human-oversight queue. 30 GREEN/YELLOW as in `register/batch7.py`.
- **INTG001-025** - connector registry and HTTP client (retries, circuit breaker, SSRF guard), SSO with replay protection and role mapping, user/profile/role/course/programme/calendar/timetable/content/
  resource sync (dry run, checksums, mass-change guard), support bridge, own-record gateway (fees, library, registration) with consent, notifications, activity and usage reports, health, signing,
  versions, webhooks, outbox with dead letters, cross-system audit. 25 features.
- **INS carry-overs** - session entity memory, escalate-to-request, flood control (duplicate suppression is opt-in: `ins.flood_duplicates`), starter pack (drafts only), global search, CSV export, and
  the assistant now answers "how much do I owe" from the portal for the signed-in student with consent.
- Core changes: token `jti` + revocation hook, per-person `denied` permissions, `ISSUED_KEYS` exempt from response masking (access_token, client_secret, signing_secret), migrations 13-15.

## Things to know
- INTG is tested only against `tests/mock_portal.py`. Field names, endpoints and event types are my assumptions (BLK-INTG-PORTAL-CONTRACT). Expect to adjust mappings against the real portal.
- Detectors (SEC007-010, 012) are rules; they will miss things. MFA is not implemented. Backup restore is manual.
- Record syncs (courses, programmes, calendar) create *pending drafts*; a person other than the syncing account must approve them.
- Nothing was run against Postgres or a real model provider in this batch.

## Test result
Every test file was run on its own (`python -m unittest tests.<name>`): all pass, 1,316 tests in total, including 88 new ones (SEC 38, INTG 43, INS carry-overs 7). A single `unittest discover`
over the whole tree stalled in my environment after a few tests, so the claim is per file, not one combined run - please run `scripts/run_tests.sh` on your side.
Existing tests changed because the platform changed: public-route list, service list, migration list, privacy-hub area list.
