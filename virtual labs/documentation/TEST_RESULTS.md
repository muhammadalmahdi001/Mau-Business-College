# Test Results

Generated 2026-11-08T08:51:14.089Z on Node v22.23.4 by `node tests/run-all.mjs`. Every number below comes from an executed run; raw logs are in `tests/results/`.

## Summary

| Suite | Command | Executed | Result | Tests | Passed | Failed | Skipped |
|---|---|---|---|---|---|---|---|
| VBL original (sh backend/run_tests.sh) | `sh vbl/backend/run_tests.sh` | yes | **PASSED** | 305 | 305 | 0 | 0 |
| VTL original (node --test tests/*.test.mjs) | `node --test vtl/tests/*.test.mjs` | yes | **PASSED** | 521 | 521 | 0 | 0 |
| new-unit | `node --test tests/...` | yes | **PASSED** | 66 | 66 | 0 | 0 |
| new-integration | `node --test tests/...` | yes | **PASSED** | 89 | 89 | 0 | 0 |
| new-security | `node --test tests/...` | yes | **PASSED** | 23 | 23 | 0 | 0 |
| new-end-to-end | `node --test tests/...` | yes | **PASSED** | 3 | 3 | 0 | 0 |
| new-browser | `node --test tests/...` | yes | **PASSED** | 24 | 24 | 0 | 0 |

VBL route sweep (part of its documented command): 804 routes, 763 driven over HTTP, 41 skipped on purpose, **0 problems**.

### Original results preserved
The original suites were also run on pristine extractions of the two uploaded archives *before* integration: VBL 305 tests OK (route sweep 763/804, 0 problems), VTL 521 passed / 0 failed. The integrated tree reproduces the same counts, and `verify-preservation` confirms the run left both trees byte-identical.

## New integration tests (each ran against REAL VBL and VTL processes, nothing mocked)

| Area | Result | Test |
|---|---|---|
| unit | passed | INT-171: a backup of all three stores verifies, restores into a clean directory, and the restored audit chain and VBL database are intact |
| unit | passed | INT-171: tampering, a missing file, a corrupt database, an unlisted file and a broken audit chain are all caught |
| unit | passed | INT-171: a demo VBL (no file) and a missing VTL directory are reported, not faked; the CLI works end to end |
| unit | passed | INT-169: the hot read paths use an index (no full table scan) and the schema upgrades an old database in place |
| unit | passed | INT-168: a real gateway log file contains no e-mail address or token even when a request put one in the path or an error |
| unit | passed | the batch-2 register is complete, contiguous and has a valid status and a reason for every black row |
| unit | passed | every file, test and evidence file the register names exists, and every cited test mentions the code it is cited for |
| unit | passed | every INT-149+ code that appears in the source exists in the register, and the main register holds batch 1 untouched plus batch 2 |
| unit | passed | the readiness-item table covers the whole production-readiness list and refers only to registered features |
| unit | passed | INT-184: the static scan passes the real tree (0 high) and catches each dangerous pattern in a bad file |
| unit | passed | INT-185: the gateway has zero third-party runtime packages; the SBOM lists VBL's optional packages and flags the unpinned ones |
| unit | passed | INT-194: the frozen v1 contracts are unchanged; the compatibility rules classify changes correctly; a v2 migration keeps v1 clients working |
| unit | passed | INT-195: the preservation gate blocks an unapproved change to an original file, accepts an approved one, and catches a tampered tree |
| unit | passed | INT-196: the upstream-update diff reports exactly what changed and whether an integration touchpoint disappeared |
| unit | passed | INT-197: the release builder makes a reproducible, signed archive that verifies, and verification fails after any tampering |
| unit | passed | INT-193: the mono-repo merge kit dry-run into a skeleton portal repo succeeds, namespaces every variable, and refuses an unknown one |
| unit | passed | INT-200: the documentation checks pass, the generated references are complete, and a stale reference, an undocumented variable and a broken link are each reported |
| unit | passed | INT-198: the CI definitions reference only real commands and contain every required gate; a bad one is caught |
| unit | passed | INT-201: the type check over the batch-2 modules reports zero errors (or says honestly that it was not executed) |
| unit | passed | INT-203: the rotation check rejects weak, duplicated, placeholder and mismatched secrets and never prints a value; the runbook covers every secret |
| unit | passed | INT-179: the systemd units verify with systemd-analyze, start the gateway after the labs, and reload on SIGHUP |
| unit | passed | INT-177: the alert rules are valid YAML, reference only declared metrics, every rule has a severity, and the dashboard covers them |
| unit | passed | INT-180: worker supervision plans start only what is configured, say why the rest is skipped, and default to the old behaviour |
| unit | passed | INT-209: the sign-in gate runs at most N at once, serves the queue in order, and refuses only when the queue is full |
| unit | passed | INT-199 / INT-181: the coverage parser reads Node's tree output; the load judge applies error, latency and throughput budgets |
| unit | passed | INT-202: the measured attack-surface map: nothing outside the public-by-design list answers a stranger with data, and nothing answers with a server error |
| unit | passed | INT-211: the timed disaster-recovery drill (release verify, three-store backup, destroy, restore, start, check) passes |
| unit | passed | INT-183: the capacity measurement seeds learners through the real bus, keeps the audit chain valid, and reports storage and read latency |
| unit | passed | INT-182: the soak harness samples memory, heap, descriptors and event-loop delay and fits a trend |
| unit | passed | the originals are still byte-identical after every test in this file (nothing wrote through a symlink) |
| unit | passed | INT-163: CIDR matching accepts the right addresses and fails closed on malformed rules |
| unit | passed | INT-163: size classes, allow-lists and the guard |
| unit | passed | INT-165: two limiters on one database file share one limit; the window resets |
| unit | passed | INT-162: step-up grants are bound to one identity, expire, and cannot be forged |
| unit | passed | INT-168: the scrubber masks e-mail addresses, bearer and signed tokens, secrets by key name, and long hex |
| unit | passed | INT-168: the rotating log file rotates by size and keeps only N files |
| unit | passed | INT-167: env-file parsing |
| unit | passed | INT-167: reload swaps listed secrets and settings in place, never touches what needs a restart, and refuses a bad configuration |
| unit | passed | INT-192: the role table is the single source: round-trips both ways, default-deny, overrides validated |
| unit | passed | INT-149: the dashboard shows a learner only their own records and separates official from lab |
| unit | passed | INT-150: the timeline merges every record type newest first and honours filters and paging |
| unit | passed | INT-151: search covers units, competencies, timetable, notifications and own results, respects access, and rejects bad terms |
| unit | passed | INT-152: the timetable feed is a valid iCalendar file: CRLF, folding, escaping, UTC times, cohort filtering |
| unit | passed | INT-153: the staff worklist lists evidence awaiting a decision (latest version only), flags stale ones, and refuses learners |
| unit | passed | INT-154: deep links are only ever relative, only to /app and /vtl, and strictly validated |
| unit | passed | INT-176: every table and column of the live schema is classified in the personal-data inventory |
| unit | passed | INT-172: a signed audit export verifies offline and any alteration is detected; filtered exports verify per row |
| unit | passed | INT-173: audit archive segments chain end to end, agree with the live log, and detect tampering or a missing file |
| unit | passed | INT-174 / INT-175: subject export is complete, and erasure pseudonymises without breaking the audit chain |
| unit | passed | INT-190: ID-token validation accepts a good token and refuses every defect (alg none, HMAC, wrong key, issuer, audience, expiry, nonce, kid) |
| unit | passed | INT-128 secret box: seal/open round trip, random IV, no key = passthrough, wrong key and tampering refused |
| unit | passed | INT-128 key rotation: plaintext -> sealed -> new key, atomically; inspect shows nothing in the clear |
| unit | passed | INT-128 bus seals subscriber secrets at rest and still signs deliveries with the real secret |
| unit | passed | INT-129 metrics: fixed label vocabulary, histogram buckets, no personal data in any label |
| unit | passed | INT-135 portal assertion: valid, expired, wrong secret, tampered, bad claims, over-long lifetime all decided correctly |
| unit | passed | INT-138 contract kit: every shipped example behaves as the contract requires, and the kit agrees with the real bus validator |
| unit | passed | config: new switches validate, production refuses unsafe combinations, and a configuration that was valid before is still valid |
| unit | passed | INT-136 VTL poller: outage is counted and backs off, nothing lost or repeated across recovery, cursor can be repaired |
| unit | passed | schema validator: types, required, enum, pattern, additionalProperties, nested arrays |
| unit | passed | every event type has a data contract, and all contracts are valid objects with ids |
| unit | passed | JWT: round trip; wrong secret, expiry, nbf, issuer, audience and alg confusion are refused |
| unit | passed | HMAC signing: timestamp window, tamper and missing secret |
| unit | passed | rate limiter: window, per-key isolation, reset |
| unit | passed | role contract: default deny, no broad equivalence |
| unit | passed | store + audit: immutability triggers, re-entrant transactions, savepoint rollback, chain verify |
| unit | passed | config: production refuses to start without strong secrets and an https public URL; dev gets random per-process secrets |
| integration | passed | INT-149..154: dashboard, timeline, search, calendar feed, links and worklist work end to end for a signed-in learner and an assessor |
| integration | passed | INT-191: per-lab host names send "/" to the right lab, advertise the hosts, and leave every other path alone |
| integration | passed | INT-158: the privacy notice is advertised, and acceptance is recorded when the client sends the version |
| integration | passed | INT-162: with step-up on, dangerous admin actions need a fresh re-authentication; the grant is bound to the admin, not transferable, and expires |
| integration | passed | INT-166: an administrator can list and end a person's sessions; the token stops working at once; a learner cannot |
| integration | passed | INT-172 / INT-173: the gateway serves a signed audit export that verifies offline with the public key, and archives segments that verify end to end |
| integration | passed | INT-159: a verified VBL webhook about an assessment makes the gateway fetch the full record and publish contract events within seconds; the raw webhook is kept too |
| integration | passed | INT-160: the notification bridge relays each VBL notification once as notification.created, with dedupe, never storing the token |
| integration | passed | INT-190: OIDC sign-in end to end (code + PKCE): start -> provider -> callback -> assertion -> both labs; every defect is refused |
| integration | passed | INT-192: the role table endpoint is public and matches the built-in table |
| integration | passed | INT-178 (metrics v2): clock-skew and audit-chain gauges are exported after the health probe |
| integration | passed | INT-174 / INT-175: the subject export endpoint returns one person's data; erasure closes the account, ends sessions and keeps the audit chain valid |
| integration | passed | INT-177: every metric named by an alert rule or dashboard panel exists in a live gateway's /metrics after normal use and a few provoked incidents |
| integration | passed | INT-177: in simulated incidents the exact metric each rule watches changes as the rule expects (the alert ENGINE itself needs Prometheus: not executed here) |
| integration | passed | INT-203 / INT-167: hot rotation of the step-up secret and the portal SSO secret on the RUNNING gateway: old values stop working immediately, nothing restarts |
| integration | passed | INT-203: rotating the AT-REST key with tools/ops/secrets.mjs keeps stored webhook secrets usable by a gateway started with the new key |
| integration | passed | INT-163: a login body over its size class is refused with 413 before it is parsed; bigger classes still work |
| integration | passed | INT-163: a body that trickles in too slowly is cut off with 408 |
| integration | passed | INT-163: a source with an allow-list is refused from any other address, before its body is read; sources without one are unaffected |
| integration | passed | INT-163: one institution flooding the ingest hits its own quota while another institution is unaffected |
| integration | passed | INT-164: a stale timestamp is refused with the sender's clock skew, and replays and a full replay store fail closed |
| integration | passed | INT-164: the replay store has a hard cap and fails closed (503) instead of forgetting |
| integration | passed | INT-168: every response carries X-Request-Id; a safe inbound id is kept, an unsafe one is replaced |
| integration | passed | INT-167: reload swaps an event secret with no restart: same port, old secret refused, new accepted, an open connection keeps working |
| integration | passed | INT-167: an env file can carry the rotated secret and limits; limits apply to the live limiters |
| integration | passed | INT-170: pooled keep-alive connections to a lab are reused, the request id reaches the lab, and a connection the lab closes is retried once |
| integration | passed | INT-165: two gateways sharing one database enforce one login limit |
| integration | passed | INT-188 (kill -9): the gateway is killed mid-load three times; after each restart nothing is lost or duplicated, the audit chain verifies, and delivery resumes without re-sending acknowledged events |
| integration | passed | INT-189 (chaos): during a scripted journey VBL and VTL are killed and restarted at random; the gateway never crashes or answers 500, degrades only for the lab that is down, and recovers fully |
| integration | passed | INT-210 (PRD-VER-04): MFA through the unified sign-in: a user with MFA needs the code; a role under an MFA policy gets a LIMITED session (no VTL, no platform data) until enrolled; after enrolment the sign-in is complete |
| integration | passed | signed event is accepted (202); same event again is a duplicate (200) and not stored twice |
| integration | passed | same event_id with different content is a conflict, never silently overwritten |
| integration | passed | notifications are not duplicated when the same logical notification arrives under different event ids |
| integration | passed | signature security: bad signature, wrong secret, stale timestamp, unknown source, tampered body, replay |
| integration | passed | contract validation: envelope and per-type data are validated; unknown fields refused |
| integration | passed | assessment exchange keeps practice/formative/summative/competency/official distinct |
| integration | passed | evidence references: immutable versions, hash integrity, no content copied, history preserved |
| integration | passed | timetable: only the portal is the authority; labs consume it read-only |
| integration | passed | authority matrix: sources may only emit what they are authoritative for; provisioning events come from the portal/gateway |
| integration | passed | subscriptions deliver signed events; failures retry with exponential backoff, then dead-letter, then can be requeued |
| integration | passed | backoff grows exponentially up to the cap |
| integration | passed | VBL webhook ingest verifies VBL's own X-VBL-Signature scheme and dedupes by event id |
| integration | passed | audit trail: every action above is recorded, chained, and tamper-evident |
| integration | passed | LIVE VBL webhook delivery: a real VBL subscription posts a real signed event to the gateway (secret registered once) |
| integration | passed | VTL goes down: VBL keeps working, sign-in still succeeds (without a VTL token), gateway answers 503 for VTL only |
| integration | passed | VTL comes back: service recovers without restarting VBL or the gateway |
| integration | passed | VBL goes down: VTL keeps working for already signed-in users, gateway answers 503 for VBL only |
| integration | passed | both subsystems down: gateway stays up and reports down; recovery restores everything |
| integration | passed | graceful shutdown: SIGTERM to the launcher stops gateway, VTL and VBL cleanly (exit 0) and frees the ports |
| integration | passed | independent startup: gateway-only and VTL-only targets start without the others |
| integration | passed | VTL roster provisioning goes through VTL's own signed portal route (and the VTL event feed is readable) |
| integration | passed | REAL VTL work flows into the integration contract: student submits, trainer decides, poller relays a competency decision (and keeps the raw event) |
| integration | passed | PRT-02: a portal assertion signs a learner into BOTH labs through their native connectors; gateway login still works in "both" mode |
| integration | passed | PRT-02: replayed, expired, forged and unmapped-trainer assertions are refused with the right status |
| integration | passed | PRT-07: a portal suspension ends the learner's session in both labs and on the platform at once; reactivation allows a new sign-in |
| integration | passed | PRT-07: closing an identity is final: later events and sign-in are refused |
| integration | passed | PRT-01: the portal simulator runs a full rehearsal against the real contracts and the gateway accepts every step |
| integration | passed | PRT-06: official grades from the portal and lab results are returned apart and labelled |
| integration | passed | UXA-03: one-time hand-off code opens a second tab signed in; single use, expires, never accepts a dead session |
| integration | passed | UXA-04: /auth/session reports when each token expires so the shell can warn before expiry |
| integration | passed | SEC-05: gateway pages and API answers carry the extra security headers; lab CSPs are untouched |
| integration | passed | OPS-12: status feed (JSON and RSS) reflects real health, and lists an outage as an incident |
| integration | passed | OPS-07: browsers get a friendly outage page while API clients keep the JSON 503; the other lab is unaffected |
| integration | passed | PRT-02: MAU_LOGIN_MODE=portal retires the gateway password login but portal sign-in keeps working |
| integration | passed | PRT-05: with MAU_REQUIRE_UNIT_REF=1, portal results must name a unit from the loaded official list |
| integration | passed | OPS-01: in production /metrics is off without a token; no VBL/VTL needed for this check |
| integration | passed | FLW-01/02: a real VBL decision and its evidence reference reach the gateway; evidence CONTENT is never copied |
| integration | passed | FLW-01: a Not-Yet-Competent decision publishes as not_yet_competent / resubmit |
| integration | passed | FLW-10: re-running or backfilling changes nothing (idempotent); event count is stable |
| integration | passed | FLW-09: reconciliation finds a decision VBL has that the gateway does not, and reports consistent once it is published |
| integration | passed | FLW-07: competency codes are published; the portal mapping overrides the provisional lab code |
| integration | passed | publisher controls need a platform administrator; status is readable; no service accounts configured is a clear 409 |
| integration | passed | a wrong service-account password fails cleanly without leaking it; a down VBL does not crash the gateway and is counted |
| integration | passed | FLW-08: poller status, manual run and cursor repair are admin-only and audited |
| integration | passed | OPS-01: /metrics needs its token, shows publisher and event gauges, and carries no personal data |
| integration | passed | VBL, VTL and the gateway all start and report healthy |
| integration | passed | routing: platform home, VBL original paths, VBL alias, VTL under /vtl, API aliases |
| integration | passed | original frontend assets of both subsystems load through the gateway (no broken static assets) |
| integration | passed | VBL keeps its own sign-in untouched: direct /api/v1/auth/login still works through the gateway |
| integration | passed | unified login: one sign-in yields a VBL token and a VTL token that VTL itself accepts |
| integration | passed | role mapping contract: no escalation by role equivalence; only platform_admin gets VTL admin |
| integration | passed | default-deny: VBL roles without a VTL mapping sign in to VBL but receive no VTL token |
| integration | passed | identity mapping: stable immutable ids, never keyed by name or email |
| integration | passed | identity provisioning: admin attaches registration/cohort/programme; student cannot |
| integration | passed | VTL admin override requires a platform administrator and is audited |
| integration | passed | VTL verifies SSO assertions with its own code: bad issuer/audience/signature/expiry/alg are all refused |
| integration | passed | logout coordination: ends the VBL session and revokes the VTL token at the gateway |
| integration | passed | environments are data-driven: unit references decide which labs apply; none registered -> role-based |
| integration | passed | VTL real-time collaboration websocket works THROUGH the gateway, and a revoked session cannot open one |
| security | passed | INT-186: the contract validator never throws on 3000 random values per schema, and every valid example still passes |
| security | passed | INT-186: HS256 tokens: a valid token verifies; EVERY single-character change is rejected; 3000 garbage strings never throw anything uncontrolled |
| security | passed | INT-186: HMAC request signatures: valid verifies; any change to body, timestamp or signature fails; 3000 random header sets never throw |
| security | passed | INT-186: ID-token validation: 3000 mutated and random tokens are never accepted and never throw an uncontrolled error |
| security | passed | INT-186: small parsers and projections are total: CIDR matching, scrubbing, role maps, deep links and the calendar writer, 3000 random inputs each |
| security | passed | INT-186: the router answers 1500 random requests with a client error or success, never a 5xx, and is still alive afterwards |
| security | passed | RULE: an unsigned, mis-signed or stale request is refused |
| security | passed | RULE: the same signed request cannot be replayed |
| security | passed | RULE: only the portal may issue official results, and portal results must be official |
| security | passed | RULE: a source may only publish the event types it is the authority for |
| security | passed | RULE: unknown identities and identities of another institution are refused |
| security | passed | RULE: only an active assessor decides competence, never on themselves, and a practice result cannot carry a competency outcome |
| security | passed | RULE: evidence versions are gapless and a version cannot change its hash |
| security | passed | RULE: an event id cannot be reused with different content |
| security | passed | RULE: the audit chain still verifies after all of the above |
| security | passed | unauthorized access: no token, malformed token, forged VBL token and forged VTL token are all refused |
| security | passed | expired token rejection (VTL side and gateway side) |
| security | passed | cross-student data access is blocked: a student only ever reads their own records |
| security | passed | cross-institution access is blocked for events, identities and reads |
| security | passed | role escalation attempts fail: no VTL admin from institution_admin, no self-service overrides, closed accounts are locked out |
| security | passed | rate limiting: login brute force and API floods get 429 with Retry-After |
| security | passed | request hygiene: oversized body, invalid JSON and schema violations are refused without leaking internals |
| security | passed | security headers: gateway pages are CSP-locked; subsystem CSPs are preserved, not weakened |
| end-to-end | passed | E2E: one sign-in -> real VBL business work AND real VTL lab runs, through the single gateway origin |
| end-to-end | passed | E2E: a student cannot reach trainer/admin surfaces of either lab with the unified session |
| end-to-end | passed | E2E: a trainer session spans both labs with trainer rights only |

## Not executed / requires external infrastructure

* Docker build/compose (no Docker daemon in the build environment; compose YAML parse only)
* nginx -t, TLS, HSTS and WebSocket through nginx (no nginx)
* Real main-portal integration (portal does not exist yet; contracts are exercised with a signed stand-in)
* A real OIDC identity provider (the in-repo test provider was used)
* CI pipelines on a CI service (references checked only)
* Prometheus/Grafana/Alertmanager loading the generated rules and dashboard
* 24-hour soak (a 3-minute soak ran) and load on the target host
* systemd install and reboot survival on a real host (systemd-analyze verify only)
* Screen-reader review, Kiswahili translation review, external penetration test
* Real SMTP / portal-sync / roster-drop delivery by the VBL workers

Skipped tests: none were skipped by the new suites. Failed tests: none in the final run. (Defects found and fixed *during* development are listed in `documentation/KNOWN_LIMITATIONS.md` and the delivery report; the table above is the final state.)
