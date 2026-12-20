# API contracts (gateway)
Mounted by the host at a prefix of its choice (client default `/api/poe`). **Authentication is the host's**; the gateway needs an `Actor {id, roles[]}` from the existing identity provider.

| Method | Path | Purpose |
|---|---|---|
| GET | `/poe/services` | Lists services visible to the caller's roles `[{code,name}]` |
| GET | `/poe/services/:code` | Metadata `{code,name,roles,covers}` |
| POST | `/poe/services/:code` | Executes a service. Body = service input JSON |

Responses: `200 {data}`; `401 UNAUTHENTICATED`; `403 FORBIDDEN` (role or independence rule); `404 UNKNOWN_SERVICE`; `409 CONFLICT` (invalid transition/locked); `413`; `422 VALIDATION {message,details}`; `400 BAD_REQUEST` (malformed input; no internals echoed).
Input/output types: the TypeScript generics on each `defineService<I,O>` in `src/backend/services/**`.
**Audit hook:** `createGateway({audit})` receives `{at, actor, code, ok, error?}` for every call; host should write these to its audit store (the SQL `poe.audit_log` is provided).
**Not provided:** HTTP persistence endpoints, file upload transport, regulator APIs (none exist/verified).

## Host ports to implement (`core/ports.ts`)
AuditSink, FileStore, GradebookPort, VblPort, Notifier, IdentityPort. Shapes are proposals; align with the real LMS contracts during integration.
