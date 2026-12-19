# Batch A18 report

Short of the 50–100 target: **25 rows turned blue** (535 -> 560 of 829 Built; 269 Built rows are not yet blue). Each of these rows needed a workflow built, not just traced, so I marked only rows traced screen -> route -> service -> rules. **Nothing was compiled against Prisma or run against a database** (no `node_modules`, no database here). New tests: `lms-a18-quality-examiner` (15, pass). Backend suite: 547 pass / 11 fail; the 11 are the same files that cannot load `@prisma/client`, `express`, `zod` or `jsonwebtoken` here (A17: 532 / 11). Syntax of every new or changed file was checked with `tsc` (no TS1xxx errors); type errors against Prisma are possible and should be looked for on the first real build.

The upload was named A17 and already contained the A17 report, so this is A18.

## Built
- **Quality reviews** (QA001-006, 010, 015, 018, 019, 023-026, 030, DASH010, CMP034): `quality-review-rules/service`, `routes/quality-reviews.ts`, `AdminQualityReviews.tsx`. Ten review types, named reviewer, states (requested, in review, changes requested, approved, rejected, withdrawn), sign-off by someone other than the requester, open corrective actions block approval, evidence links and cross-review search, full event trail, dashboard, register and trail CSV. An approved programme review also writes the existing `ProgrammeReview` log.
- **External examiners** (IAM008, EXT007, EXT011): `examiner-rules/service`, `routes/examiner.ts`, `AdminExaminers.tsx`, `ExaminerWorkspace.tsx`. Appointment to a programme or course for dates; conflict declaration and confidentiality before access; no access to rosters, results or student data; teaching staff cannot be appointed to their own scope.
- **Compliance mapping and gaps** (CMP035, REG009, REG010, REG024): `compliance-mapping-rules/service`, `routes/compliance-mapping.ts`, `AdminComplianceMapping.tsx`; source document/version/effective date on requirements.
- **Enrolment approval** (ENR005): `enrolment-approval-rules/service`, `routes/enrolment-requests.ts`, `AdminEnrolmentRequests.tsx`. Approving runs the registry's own `enrolStudentInUnit`.
- Shared: staff picker and subject search endpoints, `SubjectPicker.tsx`, migration `20261022090000_a18_quality_examiners_enrolment`, `scripts/lms-checklist.py`, `docs/CODEMAP.md`, `docs/NEXT_BATCH.md`.

## Bugs fixed
- External examiners could read every course (roster, results, analytics), review any assessment, flip a recorded outcome, and a super administrator could write an examiner review. All now need an active appointment; the three `/exams/external-moderation` routes go through the examiner service.
- Corrective actions: a closed action could be reopened; the owner id was never checked; an unknown requirement on evidence upload gave a misleading error. The corrective-actions screen asked for a raw user id; it is now a staff picker.
- `EXTERNAL_EXAMINER` removed from the frontend `EXAMS` role group; their landing page is `/admin/examiner`.

## Not verified / not done
- Student-facing enrolment request screen (endpoint accepts students).
- `ASN054`, `LMS031`, `CMP032`, `QA011`, `QA017`, `REG008` left for A19 (see `NEXT_BATCH.md`).
- QA003's review records the review; coverage figures still come from the existing coverage screen.
- Behaviour that depends on Prisma (transactions, `updateMany` race guards, relation names such as `Course.coTrainers`, `Assessment.questionLinks`) is read against the schema, not executed.
