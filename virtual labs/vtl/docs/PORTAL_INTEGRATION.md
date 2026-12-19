# Portal integration (configuration only)
| Variable | Purpose |
|---|---|
| `VTL_SECRET` | signs VTL session tokens (set a random 32+ byte value) |
| `VTL_PORTAL_SECRET` | HMAC key shared with the portal for `/api/v1/portal/*` |
| `VTL_PORTAL_JWT_SECRET` | HS256 key for portal-issued SSO tokens |
| `VTL_PORTAL_ISSUER`, `VTL_PORTAL_AUDIENCE` | pin `iss` / `aud` of SSO tokens |
| `VTL_BASE_PATH` | mount prefix, e.g. `/vtl` |
| `VTL_CORS_ORIGIN` | allowed portal origin |
| `VTL_AUTOPILOT=1` | run scheduled jobs |

## Signed requests
Headers `X-VTL-Timestamp` (unix seconds) and `X-VTL-Signature` = hex HMAC-SHA256 of `timestamp.METHOD.path+query.body`; 300 s replay window. Verify with PTL-103.
* `GET  /api/v1/portal/events?after=N` — domain events since N (poll; at-least-once).
* `POST /api/v1/portal/ack` — acknowledge an outbox message `{messageId, receipt, hash}`.
* `POST /api/v1/portal/roster` — `{users:[{id,name,role,cohort,active}]}`; AUT-105 provisions workspaces.
* `POST /api/v1/portal/sso/exchange` — `{jwt}` → VTL token. Roles map through a default-deny table (unknown portal role = 403).

## Outbound results
AUT-104 pushes PENDING outbox messages to `portalUrl` + `path` with an `Idempotency-Key` equal to the message id; the portal must de-duplicate. Without a URL it only dry-runs.

## Before go-live
Run PTL-108 (readiness audit) and PTL-105 (OpenAPI lint). Not yet tested against the real portal (BL-010).

## Batch 3: data the portal pushes for the new autopilot jobs
Push these into the `sys` scope through the signed service-to-service route (same mechanism as the roster): the jobs read them on their schedule and do nothing if a key is absent.

| sys key | shape | read by |
|---|---|---|
| `fee-ledger` | `[{learner, due:'YYYY-MM-DD', invoiced, paid}]` | AUT-203 |
| `gradebook` | `{learnerId:{unit:[{weight, mark}]}}` (weights per unit total 100) | AUT-207 |
| `directory`, `provisioned` | existing keys | AUT-209 |
| `outbox` | written by AUT-203/204/206/210: `[{to, channel, stage, message, queuedAt}]`; the portal or notification service delivers and may trim it | consumer |
| `quota-flags` | `{workspaceId:'soft'|'hard'}` written by AUT-210: the gateway/portal should refuse new submissions when `hard` | portal |
| `wf:case:<id>`, `wf:index` | workflow cases created by AUT-205 and swept by AUT-206 | AUT-206 |
| `dunning`, `digest-cursor`, `dq-report`, `dq-history`, `lti-nonces`, `revoked`, `breaker:<target>`, `dsar-log` | internal state: do not write | services |

All of these also work with inline input for testing (`ledger`, `gradebook`, `roster` fields).
