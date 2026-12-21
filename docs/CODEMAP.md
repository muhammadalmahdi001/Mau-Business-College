# Code map (updated in A67)

This workspace contains two deployable products: the LMS (`backend/`, `frontend/`) and the Virtual Labs stack (`virtual labs/`). They integrate through the LMS-issued, short-lived SSO assertion.

## LMS frontend

- Routes and lazy pages: `frontend/src/App.tsx`; role navigation is in `frontend/src/pages/{student,trainer,admin}/*Links.ts`.
- Portal desks: `frontend/src/pages/{student,trainer,admin}/` with task panels under `frontend/src/components/portal/<area>/`.
- Shared portal kits: `frontend/src/components/portal/ui51.tsx`–`ui61.tsx`. Reuse the existing kits for data loading, accessible forms, pickers, confirmations, and defensive record rendering.
- Virtual Labs entry points: `frontend/src/pages/shared/VirtualTechnologyLabsHub.tsx`, `frontend/src/lib/virtualLab.ts`, and the role wrappers `StudentTechnologyLabs.tsx` / `TrainerTechnologyLabs.tsx`. Routes are `/student/technology-labs` and `/trainer/technology-labs`.
- Feature register and queue: `docs/MEASUR_FRONTEND_REGISTER.xlsx`; update with `python3 scripts/fe-register.py --batch <id>`. `scripts/a48-spec-paths.mjs` gathers generated feature paths; shared helpers without feature specs are excluded.

## Virtual Labs

- Integration gateway, SSO and public shell: `virtual labs/integration/gateway/`.
- VTL learner catalogue and feature routes: `virtual labs/vtl/web/learner/`. There are 18 named lab areas and 402 feature entries; start at `js/pages/labs.mjs`.
- AILAB service and tests: `virtual labs/vtl/microservices/ailab/`.
- NETLAB service and tests: `virtual labs/vtl/microservices/netlab/`.
- Terminal service, project templates and isolation: `virtual labs/vtl/microservices/terminal/`. `shellenv.mjs` defines the learner environment; the Render supervisor deliberately refuses full shells when user namespaces are unavailable.
- Render workbench image patch and deployment guidance: `virtual labs/deployment/render/patches/workbench.mjs` and `virtual labs/deployment/render/WORKBENCH.md`. Separate VTL services are documented in `virtual labs/deployment/render/README.md`.

## Integration and deployment

- The LMS calls `POST /integration/v1/sso/assertion`; its response contains a one-use assertion and configured `labUrl`. The assertion is kept in the browser fragment and the gateway allows only known same-origin VTL destinations.
- Root `render.yaml` deploys the LMS API and frontend only. Deploy/configure the separate VTL backend and frontend per `virtual labs/deployment/render/README.md`; configure matching SSO/webhook secrets and durable storage before production use.
- Full shell execution on Render is intentionally unavailable without namespaces. Keep `TERM_ALLOW_UNSAFE` disabled; use a namespace-capable host for isolated interactive shells.

## Checks

- Frontend: from `frontend/`, run `npx tsc --noEmit`, `npx vitest run`, and `npx vite build`.
- VTL: from `virtual labs/vtl/`, run `npm test`, `npm run test:ailab`, `npm run test:netlab`, and `npm run test:terminal`.
- No live LMS/VTL backend or live Render deployment was exercised for A67. See `docs/A67_BATCH_NOTES.md` for validation and pending items.
