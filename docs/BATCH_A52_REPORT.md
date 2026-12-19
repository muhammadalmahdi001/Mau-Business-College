# Batch A52 report

## Built
- Student: integrity and appeals, support and wellbeing, late/audio submission and withdrawal, certificates and sharing (+ public /shared-certificate/:token).
- Trainer: my desk (classes, office hours, consultation slots, referrals), exam tools, attendance disputes (shared desk component).
- Staff: /admin/casework (first hand-built staff screen; role-access entry added).
- List fields (assetIds, evidenceIds, lessonIds, questionIds, userIds, courseIds) now use uploads/pickers (ListPicker); `listKind` has a unit test.
- Register re-marked (a48-mark, a50-mark; spec-paths script skips non-spec modules). Hand-called routes 955 -> 959.

## Checks
- tsc clean, vitest 206 pass, vite build ok.
- Mocked-API Chromium pass: one real action per new screen (8 screens). This is NOT a real-backend test: Prisma engines can't be downloaded here (403), so the backend couldn't run.

## Backend gaps noticed (not changed)
- Certificate share-link listing has no ownership check.
- /registry-attendance/disputes lists all disputes for teaching roles when no courseId is given.
- Student audio upload capped at 10 MB (support purpose) vs the 50 MB rule.
- calendar/mine returns a limited window.
