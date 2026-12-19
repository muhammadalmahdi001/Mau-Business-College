# Batch A4 — LMS feature verification (modules IAM, ACL, DASH)

Blue = traced UI -> API -> database, gaps fixed. Not run: backend build, prisma validate/migrate, frontend build (no dependencies in the sandbox).
Tests run with tsx: lms-a4-notify (6), lms-a4-iam (8) plus login-identity, a1-authz, static guards.

## Blue this batch: 35 (IAM 16, ACL 12, DASH 7); 54 blue in total   Gap found, left green: IAM008, DASH003
Not examined, left green: DASH010 (QA dashboard), DASH027 (at-risk alerts), and everything in CRS/CMP onwards.

## Fixes
- Email/SMS were stubs reporting success: dependency-free SMTP client (lib/smtp-client.ts), Africa's Talking SMS (lib/notify.ts). Set SMTP_* / AFRICASTALKING_* (see .env.example).
- Account provisioning: AdminUsers create form, one transaction, temporary password forces change, welcome email, ICT admin cannot create/suspend SUPER_ADMIN/ICT_ADMIN (lib/account-provisioning.ts), no self-suspension.
- Sessions: User.sessionsValidFrom (migration 20261015180000_session_revocation), /auth/logout, /auth/logout-all, revoke on password change/reset/suspension, immediate cache invalidation, client expiry handling.
- Login by staff number; forgot-password case-insensitive.
- /role-permissions/check reachable by all roles; role-permission changes audited and validated.
- Grading: exam grade, rubric grade, practical score and quiz marks/regrade require course ownership (trainers) and are locked after results approval (lib/grade-lock.ts); amendment workflow is the path for changes.
- Withdrawn students lose course access.
- Dashboards: drafts/unreleased items hidden, true unread count, per-course progress, recent activity, loading/error/empty states, trainer counts exclude drafts and withdrawn.

## Behaviour changes to expect
Approved results can no longer be edited directly; withdrawn students lose course content; password change/reset signs out other devices.

## Open decisions
IAM008 external-examiner assignment model; DASH003 LMS statistics endpoint.
