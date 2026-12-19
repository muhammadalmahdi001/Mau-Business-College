# Batch B6 notes

Base: measur-lms-batch-B5.zip. Scope: finish every Unbuilt row left in the register (alumni, employer, careers, counselling and attachment retention), then deepen Partial rows in data protection, ICT/IAM, quality and attachment. Result: **no Unbuilt rows remain** (was 14); 41 rows now carry B6 work and are Partial pending a browser click-through (see Status).

## Built (7 engines and 5 desks, 43 new tables, 28 screens)
| Rows | Backend (`backend/src/lib/`) | Router | Screens |
|---|---|---|---|
| ALU-008 contact preferences, EMP-011 data-sharing notices | `b6-pref-*` | `registry-b6-pref` | `b6pref/` |
| ALU-004 / CAR-005 / CAR-010 surveys (one engine) | `b6-srv-*` | `registry-b6-srv` | `b6srv/` |
| ALU-006 / EMP-009 / ALU-010 messaging and restricted analytics | `b6-msg-*` | `registry-b6-msg` | `b6msg/` |
| ATT-015 attachment evidence retention, CNL-012 counselling retention (no counselling content in logs) | `b6-ret-*` | `registry-b6-ret` | `b6ret/` |
| ALU-001/005/009 alumni profile, opportunity board, correction requests | `b6-alu-*` | `registry-b6-alu` | `b6alu/` |
| EMP-006/008/010/012 employer team, completion confirmation, supervisor feedback (+ ATT-013 review) | `b6-emp-*`, `b6-org-*` | `registry-b6-emp` | `b6emp/` |
| DPR-004/007 lawful basis and purpose control | `b6-lbs-*` | `registry-b6-dpr` | `b6dpr/` |
| DPR-035/036/037 DPIA screening, scoring, approval, review triggers | `b6-dpa-*` | same | same |
| DPR-045/046/047 vendor risk, agreements, subprocessors | `b6-ven-*` | same | same |
| DPR-030/031/032/033 retention reviews, deletion evidence (SHA-256), backup expiry | `b6-rvw-*` | same | same |
| ICT-012 real TLS probe and domain checks | `b6-tls-*` | `registry-b6-ict` | `b6ict/` |
| ICT-017 patch SLA and `npm audit --json` import | `b6-pat-*` | same | same |
| ICT-021 secret rotation register (refuses secret values) | `b6-sec-*` | same | same |
| IAM-030 inactive-account sweep: proposed, approved by a different person, executed | `b6-ina-*` | same | same |
| IAM-032 compromised-account playbook (locks the account, resets the password) | `b6-cmp-*` | same | same |
| QMS-002 quality objectives, TVC-007 regulatory calendar, TVC-029 ODeL incidents | `b6-obj-*`, `b6-dln-*`, `b6-ode-*` | `registry-b6-qms` | `b6qms/` |
| ATT-005 agreements (draft, student/employer/college sign in order, placement cannot start unsigned) | `b6-agr-*` | `registry-b6-att` | `b6att/` |
| ATT-008 logbook review with rate-limited chase (once per 3 days) | `b6-lgr-*` | same | same |
| ATT-016 placement outcome reports (groups under 5 hidden, CSV) | `b6-out-*` | same | same |

Each engine has a pure `-rules.ts` (no prisma import) and a `-service.ts`. Shared helpers: `lib/b6-util.ts`. Wiring files: `docs/b6-wiring/{eng,dpr,ict,qms,att}.json`, applied by `python3 -I scripts/b6-wire.py`.

New pages: `/admin/attachment-agreements-desk` (not `/admin/attachment-desk`, which is B5's visit and incident desk), `/student/attachment-agreement`, `/employer/attachment-agreements`, plus the 25 earlier B6 pages.

## Verified
- Live flows against PostgreSQL 16 with the engine-less Prisma 6.19 client: eng 155, dpr 71, ict 78, qms 67, att 62 = **433 checks, all pass** (`backend/scripts/b6-flows-*.ts`; each needs a fresh database: `reset-db`).
- Backend `tsc --noEmit` clean. Frontend `tsc`, `vitest` (1025 tests) and `vite build` pass. `check-migrations`: 54 migrations, no missing tables or columns. OpenAPI regenerated (3,203 paths).
- Chromium sweep: all 28 B6 pages opened as a permitted role against the live API: no page errors, no failed API calls. Only external font requests failed (sandbox network).

## Status honesty
B5's rule is kept: a row stays **Partial** until its forms have been submitted in a browser. B6 forms were exercised through the HTTP flows, not clicked. Do that first next batch, then flip rows to Done.

## Line counts
B6-owned files: backend (`lib/b6-*`, `routes/registry-b6-*`, `scripts/b6-*`) **16,020 lines**, frontend (`components/portal/b6*`, `pages/*/B6*`) **10,878 lines**. Be aware: the code was first written in a dense style (about 4,400 backend and 2,500 frontend lines at ~130 characters per line) and then formatted with Prettier at width 100. The functionality is the same as before formatting; the line count is higher because of formatting. All flows were re-run after formatting.

## Known limits
- Postgres, the SMS gateway and TLS probing to real hosts were not exercised against external services (sandbox allowlist); the TLS probe is tested against local and refused connections.
- Employer logins without a `B6EmployerOrgUser` seat fall back to their `EmployerProfile` and are treated as owner-equivalent; see `b6-org.ts`.
