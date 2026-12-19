# Batch A36 report

**Delivered: 72 register rows** (target 70–100): FIL 21, LIB 25, IAM 14, SEC 12. Register: Built 1258, blue 1235, black 23.

## What each cluster does
- **FIL (21)** — uploads now pass `beforeUpload` (global/user/course quota) and `afterUpload` (metadata, malware scan, duplicate check, retention stamp) in the media, assignment and competency routes; downloads pass an access gate with a log; versions, folders, search, bulk upload/download, archival, deletion approval for sensitive files, 30-day recovery, usage report, integrity re-hash sweep, and restricted exam-file storage.
- **LIB (25)** — edition/identifier/citation rules, course reading lists with trainer recommendations, progress and completion, link-availability sweep, access expiry, approval workflow, usefulness, accessible alternatives, download policy, licence notices, outcome mapping, recommendations, CSV import/export, versions, and provider adapters (ISBN, OPDS feed, video oEmbed, licensed database launch, sign-on ticket).
- **IAM (14)** — e-mail and phone verification, TOTP MFA with recovery codes and a challenge-based login (HTTP 202), administrator MFA enforcement with grace period, session limits with per-token session ids checked by the session guard, session revocation, temporary accounts with expiry sweep, login notices, configurable password policy (live in `validatePassword`), archive/restore with last-super-admin guard, duplicate detection, delegated administration, two-person support recovery, profile visibility.
- **SEC (12)** — key-rotation register (names only), scanner report import (npm audit, SARIF, ZAP) into the vulnerability register, pen-test engagements, backup protection and stale-backup alerts, privacy-impact assessments, breach notices with two-person approval and 72-hour countdown, processor inventory with DPA state, cross-border transfer review, RPO/RTO checked against backups and restore tests.

## Black rows (built, not testable here)
FIL005, SEC014 (no clamd daemon); LIB002/003/005/008/027 (no outside providers), LIB024 (no network); IAM014 (real SMS); IAM018 and SEC052 (sign-in page second-step UI not exercised in a browser); SEC031/032/033 (no scanner run or real report).

## Deferred to A37
DATA (14 rows), IAM028 (needs a login-page solver) and IAM009 (no OBSERVER role in the enum), the remaining SEC verification rows, SUP, SIM, REG — all laid out in `docs/NEXT_BATCH.md`.

## Frontend note for the next agent (not done)
The login page must handle the new `202` responses: `{mfaRequired, challenge}` → ask for a code and POST `/api/registry-iam/mfa/verify-login`; `{mfaSetupRequired, challenge}` → `/mfa/forced-setup/begin` then `/finish`; `403/401` with `code: EMAIL_UNVERIFIED | ACCOUNT_ARCHIVED`. The My security tab already offers set-up and sessions, so this only affects the sign-in form (`ACCOUNT` flows stay unchanged while the settings `iam.requireVerifiedEmail` and `iam.adminMfa` are off).

## Bugs found and fixed along the way
- A new SEC route file overwrote the A35 `registry-sec.ts`; restored from the baseline zip and the new router renamed `registry-sec36` (verified with `diff -rq` that only intended files differ).
- Non-existent role names (`HR_MANAGER`, `STUDENT_SUPPORT`) corrected in IAM services.
- The login route's duplicate token minting replaced by `mintToken`; change-password now opens a session so its new token carries a `sid`.

## Verification
`sh scripts/run-checks.sh`: all test files pass (A36: fil 11, lib 9, iam 8, sec 7 tests), migrations consistent, 846 ops-config actions with 0 mismatches, prisma-field audit 0 mismatches. Services were syntax-checked and field-audited, not run against a database.
