# A57 / batch 57 — hand-built LMS screens (frontend only)

Ten real screens replace generated forms. No backend changes. Typecheck, 218 unit tests and a production build pass.

| Portal | Route | File | Replaces generated forms for |
|---|---|---|---|
| Student | /student/live-companion | pages/student/StudentLiveCompanion.tsx | LIVE join, audio, screen share, chat, breakouts, polls, files, recording, calendar, access options, captions, transcript, low bandwidth, feedback, incidents |
| Student | /student/path-coach | pages/student/StudentPathCoach.tsx | PATH prerequisites, mandatory/optional, release, score and competency gates, enrichment, recommendations, goals, certificates, diagnostic, RPL, access |
| Student | /student/ai-companion | pages/student/StudentAiCompanion.tsx | AI usage, abuse status, disclosure, decisions, adaptive study, alternative explanations, simplify, language, support, privacy preview |
| Trainer | /trainer/portfolio-desk | pages/trainer/TrainerPortfolioDesk.tsx | PORT class completion, review queue, trainer/assessor feedback, templates, archives, access log |
| Trainer | /trainer/path-desk | pages/trainer/TrainerPathDesk.tsx (components/portal/PathDesk.tsx) | PATH assign/withdraw, analytics, step rules, remedial/enrichment, referrals |
| Trainer | /trainer/ai-controls | pages/trainer/TrainerAiControls.tsx | AI course switch, budget view, assessment policies, context, grounding, usage |
| Trainer | /trainer/ai-studio | pages/trainer/TrainerAiStudio.tsx | AI flashcards, summaries, examples, comparisons, notes, glossary, translation, distractors, rubrics, classification, blueprints, approvals, checks |
| Admin | /admin/path-desk | pages/admin/AdminPathDesk.tsx | PATH revisions, step rules, analytics, referrals for programme leads |
| Admin | /admin/ai-operations | pages/admin/AdminAiOperations.tsx | AI health, alerts, latency, spend, budgets, fail-over, priority, cache, abuse, privacy, kill switch, tool grants, resources, evaluation |
| Admin | /admin/library-desk | pages/admin/AdminLibraryDesk.tsx | LIB availability, broken queue, approvals, licences, access expiry, quality, import/export, providers |

Shared kit: components/portal/ui57.tsx (+ ui57.test.ts). Wiring: App.tsx routes, studentLinks/trainerLinks/adminLinks, role-access (admin three).

## Known limits (read before A58)
- Nothing was run against a live backend or in a browser. Response shapes were read from routers/services where short, otherwise handled loosely (`asArr`, `first`, `num`). First live run may show empty panels where a field name differs; fix by reading the real JSON, then tighten the types.
- Bandwidth check times a fetch of /manifest.json (a rough measure).
- Accessibility findings in AI Studio are list-only; running a review needs a lesson picker (use Lesson Quality).
- New screens sit under "More tools" in the nav until added to nav-groups.
- Still generated: accounts-access, privacy, communications admin areas.
