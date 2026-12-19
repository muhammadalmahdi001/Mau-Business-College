# Batch A15 — security, privacy, data protection

**30 rows marked blue** (444 → 474 verified): SEC002, 003, 004, 005, 007, 010, 011, 012, 013, 016, 018, 023, 024, 025, 039, 040, 041, 042, 043, 050, 054, 056 and PRV005, 010, 014, 015, 016, 024, 025, 028.
Short of the 50–100 target: this batch went deep on one module group. Nothing was compiled against Prisma or run live (no `node_modules`/database here). Backend suite: **495 pass / 11 fail** (A14: 482 / 11). The 11 are the same files that cannot load `@prisma/client` or `express` in this environment. New tests: `lms-a15-security-privacy` (13, pass).

## Services
| Area | Pure rules (tested) | Database service |
|---|---|---|
| CSV export | `csv-export.ts` | used by data-export, KUCCPS, regulatory reports |
| Audit logging | `audit-scrub.ts` | `security-audit-service.ts` |
| Consent | `consent-rules.ts` | `consent-service.ts` |
| Data-subject requests | `data-subject-rules.ts` | `data-subject-service.ts` |
| Student profile | `student-profile-rules.ts` | `routes/me.ts` |
| Security configuration | `security-config.ts` | `routes/ops.ts` |
| Retention schedule | `retention-schedule.ts` | `routes/ops.ts` |
| Anonymity | `anonymity-rules.ts` | `routes/insights.ts` |
| Student analytics access | `analytics-access-rules.ts` | `student-analytics-access.ts` |

## Bugs fixed
- CSV exports (students, staff, courses, results, KUCCPS, regulatory) had no formula protection; results export failed (500) for titles with accents or non-Latin letters.
- Results slip and results CSV ignored the assessment's pass mark (always 50%); the route passed a field the type did not declare.
- Login response time revealed which emails exist.
- Profile update: unbounded text, SVG photos accepted, whole student row returned (profile screen reloads instead).
- API key revoke overwrote the revoke time and returned the hash; create/revoke were not audited.
- Data requests: non-atomic close, any status jump allowed; correction requests changed nothing.
- Research export ignored withdrawal of consent and exposed tiny groups.
- Any trainer could read any student's mastery/weakness; course engagement counted every section of the unit.

## New screens
Student: "My privacy choices". Staff: "Apply correction" on correction requests. Admin Security centre: deployment checks and retention schedule.

## Not reached / noted
PRV001 (public notice page), PRV004, PRV006, FIL rows. API keys have no consumer (nothing authenticates with them). JWT secret minimum is 16 in `jwt-secret.ts` but 32 in `env.ts`. MFA is not implemented, so the "without MFA" list is everyone. HSTS must be set by the TLS terminator. No migration in this batch.
