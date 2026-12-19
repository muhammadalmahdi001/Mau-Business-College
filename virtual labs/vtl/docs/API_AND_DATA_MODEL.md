# VTL API & data model (batch 1)

## Feature module contract
```js
export default svc({ id:'IPL-003', lab:'IPLAB', title, summary,
  actor:'student'|'trainer'|'admin',      // minimum role (admin passes all)
  stateful:false,                         // true = service manages its own workspace keys
  fields:[{name,type:'text|number|json|area',default,label}],
  run(input, ctx){ /* pure or stateful; throw VErr(msg) -> HTTP 422, forbid() -> 403 */ } })
```
`ctx = { user:{id,name,role}, ws (own workspace), wsOf(id) (trainer/admin or self only), shared, store, registry, audit(action, ref, detail), now() }`

## HTTP (all JSON, `Authorization: Bearer <token>`)
| Method & path | Purpose |
|---|---|
| `GET /api/v1/health` | liveness, service count |
| `POST /api/v1/auth/login` `{username,password}` | dev identity → HMAC token `base64url(payload).hmac`. **Replace with portal SSO**: the portal issues tokens with the same payload `{id,name,role,exp}` signed with the shared `VTL_SECRET`. |
| `GET /api/v1/services` | catalogue filtered by caller role (includes field schemas) |
| `POST /api/v1/services/:ID/run` `{input}` | validate/coerce → run → persist attempt → audit. Errors: 401, 403, 404, 422, 409, 429 |
| `GET /api/v1/workspace`, `GET /api/v1/workspace/:ID` | caller's saved attempts (own only) |
| `GET /api/v1/audit/verify` | trainer/admin: verifies the hash chain |

## Data (namespaced JSON store; maps 1:1 to PostgreSQL tables later)
* `ws:<userId>` → `attempt:<ID>` {count,last{input,result,at},history}; `svc:<ID>:<key>` service state (submissions, sessions, evidence list).
* `shared` → `rubric:<id>:v<n>` (sealed), `flag:*`, `outbox:msg:*`, `outbox:idem:*`, `hash-index` (evidence duplicate index; owner list never returned to learners).
* `_audit.jsonl` → `{seq,ts,actor,action,ref,detail,prev,hash}`; `hash = sha256(prev + JSON([seq,ts,actor,action,ref,detail]))`.
Migration path: implement the 5-method `Store.scope()` interface over PostgreSQL (`namespace, key, jsonb`) without touching services.

## Events emitted to the audit log (for portal integration)
`service.run`, `service.error`, `submission.create`, `assessment.decision`, `rubric.define`, `task.save`, `task.reset`, `sim.event`, `evidence.register`, `manifest.export`, `flag.set`, `handoff.create`, `handoff.ack`, `isolation.denied`.

## Result handoff contract (EVL-015)
`{type:'PRACTICAL_RESULT', learnerId, unitCode, outcome:'COMPETENT|NOT_YET_COMPETENT', scorePct, evidenceRoot, assessor, registrarGradeOverwrite:false}` + `signature = HMAC-SHA256(VTL_SECRET, canonical JSON)`. Idempotent by content hash; portal replies via `ack` with its receipt and payload hash. The portal remains the owner of official grades.

## Sandbox hardening (SDL-002/013/014)
Current: child `node --permission` (no fs/child_process/worker), empty env, `--max-old-space-size`, vm timeout + wall-clock kill, output caps, 50 KB code cap. Production: run the runner in a separate container/VM with no network, read-only FS, cgroup CPU/memory limits and a dedicated low-privilege user.

## Batch 5 additions
* `GET /ws/collab?doc=<id>&token=<login token>[&create=1][&open=1]` (WebSocket, RFC 6455): messages `{type:'ops',ops:[{t:'i',id:[n,site],after:id|null,ch}|{t:'d',id}]}`, `{type:'cursor',pos}`; server sends `hello`, `join`, `leave`, `ops`, `cursor`, `ack`, `error`. Store scope `collab`: `doc:<id>` = `{id,owner,open,members[],rev,ops[]}` (max 60,000 ops).
* `GET|POST /api/v1/public/esign/<token>` (no login; token + one-time code authenticate). POST body `{otp, typedName, agree:true}`. Store scope `esign`: `req:<id>`, `tok:<sha256(token)>`, `key` (Ed25519 pair).
* New store scopes: `pentest` (engagements), `proctor` (sessions), `tills`, `paysandbox`, `hwhealth`, `osinstall`, `rmtrack`, `devcfg` (device backups). `sys` keys added: `delivery`, `portal-push`, `unit-map`.
* Public/auth boundaries: only `/api/v1/public/esign/*` is reachable without a login besides the existing health/login routes.
