# Integration batch 2 (INT-149 to INT-210): what was added and how to use it

Batch 1 (INT-101 to INT-148) joined VBL and VTL behind one gateway with one sign-in, one event contract and one audit trail. Batch 2 does four things:

1. **Makes it one application for the person using it**: a progress dashboard, one timeline, one search, a calendar feed, deep links between the labs, English and Kiswahili, help pages, a privacy notice.
2. **Closes the data gaps** that were contract-ready but not flowing: webhook enrichment, notification bridge, VTL evidence bridge (dormant until VTL emits a full hash).
3. **Hardens and operates it**: step-up, abuse protection, shared rate limits, live secret rotation, signed audit export, backup/restore, alerts, systemd units, supply-chain and static analysis, fuzzing and mutation testing.
4. **Prepares the portal hand-over**: OpenID Connect sign-in, per-lab host names, one role-reconciliation table, a mono-repo merge kit, contract versioning, a release process.

Status per feature and per production-readiness item: [BATCH2_STATUS.md](BATCH2_STATUS.md); the colour-coded workbook is `BATCH2_REGISTER.xlsx` in this folder.

`vbl/` and `vtl/` are byte-identical to the originals (`node tools/quality/preservation-gate.mjs`). Nothing below edits an original file. Every new capability is off, or behaves as before, until its setting is switched on; see [ENVIRONMENT_REFERENCE.md](../deployment/ENVIRONMENT_REFERENCE.md) and [INTEGRATION_ENDPOINTS.md](../api/INTEGRATION_ENDPOINTS.md).

## One application

| What | Where | Notes |
|---|---|---|
| Progress dashboard | `GET /me/dashboard`, platform home | Official vs lab results kept apart; evidence by decision; attendance rate; next sessions |
| Timeline | `GET /me/timeline` | Results, evidence, attendance, notifications, timetable, newest first; filters and paging |
| Search | `GET /search?q=` | Units, competencies, timetable, notifications and your own results; ranked; access-scoped |
| Calendar | `GET /me/timetable.ics` | Standards-conforming iCalendar (CRLF, folding, escaping) |
| Staff worklist | `GET /staff/worklist` | Evidence awaiting a decision (latest version only), stale ones flagged, resubmissions |
| Deep links | `/platform/go?lab=vtl&service=EVL-004`, `GET /links/resolve`, `GET /links/unit/{code}` | Only relative `/app` and `/vtl/` targets can be produced: no open redirect |
| Languages | English and Kiswahili, switcher on every platform page | Kiswahili wording needs review by a native speaker |
| Help | `/platform/help.html`, linked from the lab menu | Learner, trainer and administrator guides |
| Privacy notice | `MAU_NOTICE_TEXT` | Shown before sign-in; optional enforcement; acceptance recorded in the audit log |

## Data flows

* **Webhook enrichment** (`MAU_ENRICH_WEBHOOKS=1`): a verified VBL webhook about an assessment, evidence or competency makes the gateway fetch the full record through the scoped service accounts and publish contract events within seconds. The raw webhook is kept too. Refreshes are coalesced per institution.
* **Notification bridge** (`MAU_PULL_VBL_NOTIFICATIONS=1` or `POST /notifications/pull`): the signed-in person's own token is used once to read their VBL notifications; each is relayed once as `notification.created`. The token is never stored.
* **VTL evidence bridge**: built and tested against synthetic events, but dormant: today VTL emits only a 12-character hash prefix, which the contract refuses. It starts working the moment VTL emits the full 64-hex hash.
* Still blocked by the originals: attendance (VBL exposes it per live session with no list to enumerate) and the full VTL hash. Both need a one-line change to an original, which needs your approval (section J of the production-readiness list).

## Security

* **Step-up** (`MAU_STEPUP=1`): identity changes, secret registration, subscriptions, cursor repair, session revocation and erasure need a password re-confirmation in the last five minutes. The grant is signed, short-lived, bound to one administrator, and works on every gateway replica.
* **Abuse protection**: size classes per route family, a deadline for the request body (slow-loris), source address allow-lists for event sources, a per-institution ingest quota, a hard cap on the replay store (fails closed with 503).
* **Sign-in admission control** (`MAU_SIGNIN_CONCURRENCY`, `MAU_SIGNIN_QUEUE`): a burst of sign-ins is queued instead of stampeding VBL. Found by the load test: without it, 300 simultaneous sign-ins failed 84% of the time.
* **Sessions**: administrators can list and end a person's sessions; an ended token is refused on every replica at once.
* **Live reload and rotation**: `SIGHUP`, `POST /admin/reload` or `MAU_ENV_FILE` swap secrets and limits in a running gateway. See [SECRET_ROTATION_RUNBOOK.md](../security/SECRET_ROTATION_RUNBOOK.md).
* **Logs**: every response carries `X-Request-Id`, which is passed to the labs; log lines are scrubbed of e-mail addresses and tokens; the file sink rotates by size.
* **Governance**: [personal-data inventory](../compliance/PERSONAL_DATA_INVENTORY.md) checked against the real schema; data-subject export; erasure by pseudonymisation that keeps the append-only audit chain valid; signed audit export that verifies offline; archive segments that chain end to end.
* **Assurance**: static analysis, SBOM and supply-chain audit, type check, fuzz and property tests, mutation testing of 30 security rules, an unauthenticated attack-surface sweep, a penetration-test checklist and report template.

## Operations

* **Backup and restore** of all three stores together (`node tools/ops/backup.mjs`), with a manifest, optional signature and a restore drill.
* **Alerts and dashboard** generated from one list and checked against the live `/metrics` (`deployment/monitoring/`).
* **systemd units** verified with `systemd-analyze` (`deployment/systemd/`), including reload on `systemctl reload`.
* **Worker supervision**: `MAU_VBL_WORKERS=webhooks,email,sync,sis`, each starting only when configured, each skipped one explained.
* **Load, soak, capacity**: `tools/load/` (see [CAPACITY_PLAN.md](../operations/CAPACITY_PLAN.md)).
* **Release**: `node tools/release/build-release.mjs` makes a reproducible, signed archive; `node tools/release/upstream-diff.mjs` shows exactly what an upstream VBL or VTL update changes and whether an integration touchpoint disappeared.

## Portal readiness

* **OpenID Connect** (`MAU_OIDC_*`): authorisation code with PKCE, ID-token validation (RS256 and ES256 only; issuer, audience, expiry, nonce, signature, key rollover), mapped into the same portal assertion as batch 1.
* **Per-lab host names** (`MAU_VBL_HOST`, `MAU_VTL_HOST`): tested in a real browser with a one-time session hand-over. Example nginx file: `deployment/reverse-proxy/nginx-lab-hosts.conf.example`.
* **Role names**: one table (`integration/authentication/role-table.mjs`), overridable with `MAU_PORTAL_ROLE_MAP` when the portal's real names are known.
* **Mono-repo merge**: `node tools/release/monorepo-merge.mjs --target PORTAL_REPO --dry-run` proves the merge on a throw-away copy.
* **Contract versioning**: the v1 contracts are frozen; `node tools/quality/contracts.mjs check` fails on any breaking change; a v2 migration path is in place and tested.

## Quality gates you can run now

```sh doc-test
node tools/quality/contracts.mjs check
node tools/quality/static-scan.mjs
node tools/compliance/inventory.mjs
node tools/quality/preservation-gate.mjs
```

`npm run quality` runs all the fast gates and prints one line per gate; a gate that cannot run says "not executed", never "passed".
