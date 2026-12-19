# Deployment & rollback
**Run:** `PORT=4100 VTL_SECRET=<long random> VTL_DATA=/var/lib/vtl node core/server.mjs` behind HTTPS reverse proxy. Do not use the default secret or dev password outside local use.
**Integrate:** mount `core/app.mjs` handler under `/vtl` in the portal gateway, or proxy to this process; issue portal SSO tokens (see API doc). Each service can also run alone: `node core/standalone.mjs <ID> <port>`.
**Feature rollout:** gate new services with SIM-016 flags; the registry refuses to start on ID collisions.
**Backup:** copy `VTL_DATA` (JSON files + `_audit.jsonl`) while stopped, or snapshot the volume. Verify with `GET /api/v1/audit/verify`.
**Rollback:** deploy the previous release directory; data files are forward/backward compatible because services only add keys. To retire one feature, delete its module file (the UI/catalogue update automatically); stored attempts remain readable.
**Before going live:** put the code runner in a container (see API doc), set resource limits, enable log shipping of `_audit.jsonl`, and replace the file store with PostgreSQL via the `Store.scope()` interface.
