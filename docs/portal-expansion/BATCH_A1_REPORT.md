# Batch A1 report

## Delivered
- Audit CSVs, 734 new feature codes in 33 collision-checked namespaces, duplicate decisions, registry, regulatory matrix (sources named, section numbers deliberately left TO BE CONFIRMED), data inventory draft.
- FEATURE_STATUS_BOARD.md (green / yellow / red).
- Code (additive): src/lib/authz-core.ts, src/lib/authz.ts, src/lib/account-state.ts, src/middleware/session-guard.ts; HS256 pinning in middleware/auth.ts and role-scope.ts; session guard mounted in index.ts; audit-routes.mjs reviewed-public entry; tests/a1-authz.test.ts.

## Verification
- tests/a1-authz.test.ts: 9/9 pass (tsx --test).
- scripts/audit-routes.mjs: exits 0 (867 routes; previously exited 1 on the admission upload route).
- NOT run: backend build, frontend build, existing test suite, migrations (dependencies not installed, no network). Run `npm ci && npm run build && npm test` in backend before deploying. No schema change in A1.

## Deploy notes
New env vars (optional): AUTH_REVALIDATE_ACCOUNT (default on), AUTH_REVALIDATE_TTL_SECONDS (default 30). In production the guard fails closed (503) if the database cannot be reached.

## Known limits
Statuses are static-audit based. Strict resolver not yet wired into routes. MFA, break-glass, DPIA, breach, retention, vendor modules unbuilt. Official ODPC/TVETA/CDACC documents not fetched.
