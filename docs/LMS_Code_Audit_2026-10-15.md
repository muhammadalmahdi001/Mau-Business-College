# LMS Code Audit — 2026-10-15

Static review of `openinstitute-main-updated.zip` (LMS only). Nothing was executed: no database or network was available, so every verdict means "the code is present and wired", not "it has been run".

## Result
- 550 features were "Not audited". 412 now have a status; **138 remain unaudited** (ACC 25, ANL 21, ADM 20, DEV 16, SEC 14, REG 12, AI 10, STU 5, LIVE 5, TRN 4, COM 4, EXM 1, LIB 1).
- Whole file now: Done 432, Partial 125, Not implemented 105, Not audited 138.

## Confidence
- **Traced route to UI to behaviour:** CNT, EXM, most STU/TRN, LIB, AI actions, SEC email/MFA.
- **Endpoint or page existence only (lower confidence):** REG, PRG, ANL, LIVE, COM, DEV, ADM "Done" rows. Treat these as "built, unproven" until run.

## Critical findings
1. **Email and SMS are never sent.** `lib/notify.ts` logs "would send" and returns success; `nodemailer` is not a dependency. Password-reset links, fee reminders and email notifications never leave the server. Password recovery is therefore not usable.
2. **MFA is not implemented.** Only a status report of an `mfaEnabled` flag exists.
3. **No backup, restore, disaster-recovery or malware-scanning code.**
4. **Grade scale and pass mark are hard-coded** (`lib/grade-scale.ts`, 40%).
5. **No PDF or Excel report writers** (CSV and print-HTML only).
6. **Exam gaps:** no registration, sections, paper versions, scripts archive, rescheduling, mock/supplementary/special types; incident API has no UI.
7. **Content gaps:** tables, math, `.txt` upload, drag-drop upload, autosave, lesson prerequisites, co-editing, H5P; lesson delete is permanent.
8. **Forums have no moderation; study groups cannot be joined by students.**

## Code that is not executed
- Never imported: `backend/src/lib/authz.ts`; `lib/resilience.ts` (tests only); `frontend/src/components/CourseCataloguePanel.tsx`; `StudentDashboardEnhanced.tsx` (also calls non-existent `/me/current-semester`).
- Exported but never called in `src`: `postSimpleEntry`, `unenrolStudent`, `invalidateAccountState`; `finalScoreWithManual`, `paginate`, `canTransition` (tests only).
- Backend endpoints with no frontend caller (candidates; dynamic URLs may hide a few): exam incidents, and `/insights/` reports for exam incidents, Moodle health, record access, issuance register, status lifecycle, attachment completion, finance report, student register CSV, pseudonymised results.
- All routers are mounted.

## Tests and CI
CI runs Prisma validate, `tsc`, a route/ownership audit, OpenAPI generation, 39 unit test files and 8 DB test files against Postgres. There are no frontend, accessibility, load or backup-recovery tests, and the e2e script is not in CI.

## Doc drift
`docs/feature-audit-400.md` marks items done that its own notes say were never run against a live database.
