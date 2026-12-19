# Batch A51 — frontend hardening (not yet production-ready)

## Verified (run in this batch)
- `tsc -b` clean (32 old type errors in `lib/ops-configs` fixed); `npm run build` passes; `vitest` installed, `npm test` = 203 passing.
- Generators `gen-a49-specs.py` / `gen-a50-specs.py` re-run with new portal placement: student tabs 74 -> 216, trainer 123 -> 266 (keyword rule, NOT reviewed page by page).

## Written, type-checked, NOT browser-tested
- Generated forms (`components/feature/Panels.tsx`): structured editor replaces typed JSON (`ValueEditor.tsx`, raw text for staff only); id pickers for userId-style, studentId, assessmentId, lessonId, questionId (`EntityPicker.tsx`, falls back to a text box when a role cannot read the list); file field for assetId/mediaAssetId/fileAssetId (evidence upload route); plain field labels (`lib/labels.ts`); phone-width record cards; keyboard tabs with aria.
- Plain titles/blurbs for ~110 feature pages (`lib/features/friendly.ts`), applied in the hub and page headers.
- Hand-built: `/student/study-desk` (StudentStudyDesk), `/trainer/quiz-desk` (TrainerQuizDesk). Nav links added for both, plus "More Tools" (`/student/f`, `/trainer/f`).
- "Related tools" links (RelatedTools.tsx) on 16 existing student/trainer pages.

## Not done
- No run against a live backend; pickers, uploads and every new screen are untested end to end.
- Still generated-only for students/trainers: late/audio/withdraw submissions, integrity & appeals, wellbeing/support, trainer-self (classes, office hours, referrals), attendance disputes, certificates sharing, live-class feedback, most trainer exam tools.
- Pickers: lessonId/questionId only load for trainers; students get the paste box. Multi-id list fields (assetIds, evidenceIds) still text.
- No screen-reader or phone testing. Portal placement unreviewed. Register not re-marked.
