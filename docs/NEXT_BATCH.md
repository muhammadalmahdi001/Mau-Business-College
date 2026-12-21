# Next frontend batch (A68)

Start with `docs/A67_BATCH_NOTES.md`. The A67 register refresh reports 38 router files with generated-only routes. Do not revisit rows already Done; use `docs/MEASUR_FRONTEND_REGISTER.xlsx` as the source of truth and inspect only Partial/Unbuilt rows.

## Build queue priority

Build one task-shaped desk per router file, covering its remaining routes. The first priorities from the refreshed `Build queue` sheet are:

| Priority | Router file | Remaining routes | Suggested desk / portal |
|---:|---|---:|---|
| 1 | `registry-b10-scope` | 14 | Scope desk — admin/trainer |
| 2 | `registry-b6-msg` | 10 | Messaging desk — admin/trainer |
| 3 | `registry-b3-governance` | 9 | Governance desk — admin/trainer |
| 4 | `registry-b4-dpr` | 9 | Privacy desk — admin/trainer |
| 5 | `registry-b3-applicant` | 8 | Applicant desk — admin/trainer |
| 6 | `registry-b9-desk` | 7 | Service desk — admin/trainer |
| 7 | `registry-b3-workflow` | 6 | Workflow desk — admin/trainer |
| 8 | `registry-b10-dpr` | 5 | Security and Privacy — admin/trainer |
| 9 | `registry-b2-hr` | 5 | HR desk — admin/trainer |
| 10 | `registry-b4-hod` | 5 | Department-head desk — admin/trainer |

For each router, read its mount in `backend/src/index.ts`, then filter the `Features` and `Routes` sheets to that router. Pass the complete mounted route paths to `scripts/wire-desk.py`; do not invent route prefixes or start an admin slug with `f`.

## Build and verify

- Put routed pages in `frontend/src/pages/{admin,trainer,student}` and task panels in `frontend/src/components/portal/<area>/`.
- Reuse `components/portal/ui51`–`ui61`; provide named choices instead of IDs/JSON, loading/empty/error states, and two-step destructive confirmation.
- Add the lazy route, role links/access, and a focused `routes<batch>.test.ts`.
- Run `python3 scripts/fe-register.py --batch A68`, then the available spreadsheet recalc tool if installed.
- Verify with `cd frontend && npx tsc --noEmit && npx vitest run && npx vite build`. Note unverified response shapes and whether a live backend was exercised.
- Write `docs/A68_BATCH_NOTES.md` and refresh this queue and `docs/CODEMAP.md` at batch end.
