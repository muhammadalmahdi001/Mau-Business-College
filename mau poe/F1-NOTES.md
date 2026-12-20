# Batch F1 - new learner frontend (handover)

## What is new
- `src/frontend/app/design/` - the design system (tokens, light/dark, 40+ components, shell, navigation, tables, charts). Plain CSS with `poe-` classes.
- `src/frontend/app/` - the learner app: sign-in, Home, My portfolio, Evidence detail, Add evidence (4 steps, offline-safe resumable upload), My progress, Feedback and results, Submit (checklist, declaration, receipt), Notifications, Profile and help. English and Kiswahili.
- `src/backend/bff/` - read models and learner actions under `/api/poe/v1/*`, plain-language errors with a support reference (REF-xxxxxxxx; technical detail goes to the audit log), navigation chosen by role. It calls the existing rule services; no existing service was changed.
- `tools/build-app.mjs` -> `dist-app/` (serve with `POE_STATIC_DIR=dist-app`). The old console build is untouched.
- Tests: `tests/f1/` (BFF 8, app strings 3). Full suite: 2,514 tests.

## Run it
`npm run build:app`, then `POE_SECRET=<40+ chars> POE_DATA_DIR=./data POE_SEED_DEMO=1 POE_DEMO_PASSWORD=<12+ chars> POE_STATIC_DIR=dist-app PORT=8080 npx tsx src/backend/runtime/main.ts serve`; sign in as `demo-learner`.

## Wiring notes
- Pictures/video load with the person's own sign-in (blob URL), keeping the rule that signed links alone are refused.
- Uploads: saved in the browser (IndexedDB), sent in resumable chunks with SHA-256 checks, resumed after offline/reload.
- Withdraw, fix (replace returned evidence), declaration, submit (readiness -> snapshot -> lifecycle) all go through existing services.
- Notifications are derived from real facts (feedback, decisions, returned evidence, outbox) with per-person read state.

## Known gaps / for F2
- Workplace learning and assessor queue screens (navigation hides them until built); other roles see a welcome shell.
- Kiswahili is a first draft for a native-speaking reviewer; untranslated keys fall back to English.
- The top search opens the command palette (screens and actions); the portfolio search endpoint exists (`/v1/search`) but is not yet shown as live results.
- Confidence rating is not collected (no backend field); reflection saves through the existing context reflection (3+ words rules apply).
- Demo seed is small (2 units, 4 criteria); richer visual checks need more seed data.
- Not done: automated contrast/keyboard tests for the design system, component sheet page, axe run.

## Feature status
`F1-FEATURE-STATUS.csv` lists all 759 register rows with an F1 status: Built (wired and tested), Screen built but feature not individually wired, Remaining (F2+), Design system, or No screen needed. Statuses are by screen and by the services I actually call; rows marked "Screen built, feature not individually wired" still need checking one by one in F2.
