# Batch F10: production readiness

Built on F9. Read `docs/PRODUCTION-RUNBOOK.md` first, then `docs/UAT-BY-ROLE.md`.

## What was done, and how it was checked
| Item | Result |
|---|---|
| Production configuration | The server refuses to start in production without a public https address, CORS origins, trusted proxies, a metrics token and a random-looking secret (`none` is accepted for CORS/proxies). Demo seeding was already refused. `purge-demo` removes demo accounts, demo records and their files, after a verified backup, and cuts off signed-in demo sessions. Tested. |
| One server per data volume | The old lock checked only process ids, so two containers on one volume could both start. It now records host name and keeps a heartbeat. Tested (second container refused, crashed lock taken over). |
| Backblaze B2 evidence storage | Dependency-free S3 client (AWS Signature V4, matches AWS published examples), multipart for video, retries, upload confirmed by size before a file is accepted, ciphertext only, local cache with eviction and on-demand fetch, remote delete queue, key rotation, migration of existing files, `check-storage`, `migrate-storage`, metrics. Tested against a stand-in S3 server that verifies every signature. **Not yet run against real Backblaze: run `check-storage --deep` first.** |
| Video evidence | Browser uploads were capped at 30 MB; now 256 MB (`POE_MAX_EVIDENCE_MB`). |
| PostgreSQL / backup / restore / DR | TST-020 ran on real PostgreSQL 16: 6 of 6 pass. A full disaster-recovery rehearsal (lose the disk, restore on an empty machine with the same secret and bucket, every record and file back, wrong secret cannot read) passes against the stand-in bucket. Repeat once on your real PostgreSQL and bucket. |
| Role testing | Cannot be replaced by software. `docs/UAT-BY-ROLE.md` lists tasks per role. Four of the ten tasks that refused on sample data now have tests in the right state and role. |
| Dev codes (item 5) | Results, Raw JSON and downloads show task names, not codes (API ids unchanged). Three tools had junk titles (`${bad}`, `fullName`, `name`) and four showed their code; fixed. Only the 115 tools that run on default input were scanned. |
| Tools forms (item 6) | Storage quotas, retention schedule and legal holds now have proper forms. Their old JSON defaults were wrong (they sent field names the services do not use). About 530 tools still use JSON boxes. |
| Kiswahili (item 7) | All 279 task titles, 15 screen names and 66 group names. First draft: have a Kiswahili speaker review it. Task purposes, field labels and the 718 tool titles are still English. |
| Check-only tasks (item 8) | 208 task screens saved nothing. Decision: 84 that record something a person writes (findings, plans, notes, observations) now keep a record, shown under Records; pure checks stay check-only on purpose. A record never changes a decision or a portfolio state. |
| Accessibility (item 9) | New audit (`tools/a11y-audit.mjs`, axe-core in a real browser). First run found 185 problems; all fixed. All menu pages for all six roles, plus task and tool pages for four roles, report none. Two roles' deep pages were not re-run after the last fix. Screen-reader and keyboard use by real people is still needed. |
| Notifications (item 10) | Direct email (SMTP with STARTTLS/TLS) and SMS (Africa's Talking) added, because without a notification service messages were only written to a log file. `check-notifications` added. Tested against stand-in servers; **real delivery is unchecked until you run it.** |
| Smaller items | Menus are grouped (Work, Results and reports, Manage and set up). Settings has its own icon. AUTO-018 no longer fails because of the machine's free disk (its disk check works; a new test covers the nearly-full case). Load test run: 100 users, ~820 requests/s, 0 errors, p95 170-200 ms, memory 125 to 155 MB; a few requests stalled 4-7 s and the cause is not known. |
| Other fixes | The server defaulted to the old staff console unless `POE_STATIC_DIR` was set; it now prefers `dist-app`. Funnel chart could exceed 100%. |

## New commands
`check-storage [--deep]`, `migrate-storage`, `check-notifications [--email x] [--sms y]`, `purge-demo [--confirm]`.

## Known limits
- Nothing here was run against real Backblaze, a real SMTP server or real Africa's Talking.
- The load test covered reads only, on one machine, with the rate limit raised.
- Six of the ten state-dependent tasks, and the real-user checks, remain for people.
