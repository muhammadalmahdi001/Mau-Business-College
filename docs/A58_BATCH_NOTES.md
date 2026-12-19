# Batch A58 — real frontend screens (IAM, privacy, communications, files, data, continuity)

Built on A57. After first build, screenshots were taken against sample data; that found and fixed a cut-off notification matrix on phones and a wrong two-step progress state. About 10,070 lines of frontend code in 31 files (plus 189 lines of tests). No backend changes.
`npx tsc -b`, `npx vitest run` (276 tests) and `npx vite build` all pass.

## New shared kit
- `components/portal/ui58.tsx`: person finder (no pasted ids), six-box code input, secret reveal, 24-hour strip, on/off matrix, chip group, select, timeline, password checks.

## Screens added
| Area | Screen | Where |
|---|---|---|
| IAM | `SecurityCentre` (verify e-mail and phone, two-step set-up with recovery codes, sessions, alerts, who sees my profile, password rules) | `/student/security`, `/trainer/security`, `/admin/my-security`, observer tab |
| IAM | `AdminAccessDesk` (session limits, admin two-step enforcement, password policy, temporary and archived accounts, duplicates, delegation, recovery) | `/admin/access-desk` |
| IAM | `AdminIdentityDesk` (invitations, single sign-on, staff two-step, observer access, joiners and leavers, sign-out targets, recovery watch) | `/admin/identity-desk` |
| IAM | `ObserverHome` rebuilt (course outline, learner attendance, plus security, notifications, privacy tabs) | `/observer/home` |
| PRV | `PrivacyCentre` (choices, withdrawal, sharing, deletion, AI choices, notices, guardians, training, incidents) | `/student/privacy`, `/trainer/privacy`, `/admin/my-privacy` |
| PRV | `AdminPrivacyOffice` (health summary, deletion queue, incidents, notices and inventory, retention and archives, register, feature reviews, guardians and examiners, training and AI, audit reports) | `/admin/privacy-office` |
| COM | `CommsPreferences` (consent matrix, muted kinds, quiet hours, sent messages, reachability, exam reminders) | `/student/notification-settings`, `/trainer/notification-settings`, `/admin/my-notifications` |
| COM | `MessageStudio` (group, one person, template, urgent notice, scheduled, large sends) | `/trainer/message-studio`, `/admin/message-studio` |
| COM | `AdminDeliveryDesk` (success by channel, retries, bounces, templates, audit, one person, tests and sweeps) | `/admin/delivery-desk` |
| FIL | `FileManager` (search, folders, versions, space, bin, activity) | `/student/files`, `/trainer/files`, `/admin/my-files` |
| FIL | `CourseFiles` (browse and share into a course) | `/student/course-files`, `/trainer/course-files` |
| FIL | `AdminFileGovernance` (limits, virus scan, deletion approvals, retention, integrity, exam files, access log) | `/admin/file-governance` |
| DATA | `AdminDataDesk` (import wizard, history with rollback, approvals, migration check) | `/admin/data-desk` |
| BKP | `AdminContinuityDesk` (readiness, jobs, runs and integrity, recovery targets, drills and point-in-time, procedures and exercises, alerts and dependencies, continuity plan) | `/admin/continuity-desk` |

Routes are in `App.tsx`, navigation in the three `*Links.ts` files, admin access in `lib/role-access.ts`.
`/student/privacy` now opens the new privacy centre (the old `StudentPrivacyCentre.tsx` is kept but unrouted).

## Decisions worth knowing
- Two-step set-up shows the secret and an app link. It does not use `QrCode`, which would send the secret to a third-party site. A test guards this.
- The A57 generated recovery form sent one tick box; the real route needs four named checks. The new screen sends all four.
- Role lists for the new admin routes are my choice; please review `role-access.ts`.

## Not verified
- Nothing was exercised against a running backend or in a browser. Response shapes for several services were read from code and are parsed defensively (`first`, `asArr`); a few fields may need a small fix on first run (notably the data-import result, retention/usage reports, drill and exercise rows).
- No accessibility pass with a screen reader.

## Next (still generated forms)
training (`registry-trn`), feedback (`registry-fdb`), onboarding help (`registry-onb39`), platform, registry office, external examiners, wellbeing.
