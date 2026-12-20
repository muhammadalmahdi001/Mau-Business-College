# Batch F8: settings that take effect, a hardened server, and everything needed to deploy

Built from `measur-poe-f7`. Typecheck is clean. The F8 suite adds 114 tests in `tests/f8/` (settings 20, consumers 22, webhooks 14, API keys 8, platform and server 24, durability and end-to-end over real HTTP 3, client library 7, interface 16). Every earlier suite was re-run: all pass except the three that need resources this sandbox lacks (see the end).

## What was missing (from the F7 audit) and is now done
The five "Configure ..." services (portfolio templates, sampling rules, export templates, evidence checklists, accommodations) only *checked* a settings object and forgot it. Nothing stored it, nobody reviewed it, and nothing read it. Now:

| Setting | Stored and reviewed | Read by |
|---|---|---|
| Sampling rule | draft ▸ check ▸ send ▸ second person approves ▸ effective date | Verification sampling: the rule is the floor and ceiling for the rates; the plan records the rule version |
| Export template | same | Export request (version pinned onto the job) and the packager: included parts, redaction (pseudonymised assessors), notice, size limit |
| Evidence checklist | same | New quality-check screens: weighted scoring, mandatory questions, a reason for every "no", append-only history, "checklist changed" detection |
| Accommodations | same | Learner requests, coordinator decisions, grants bounded by the version that allowed them; extended due date also used by deadline reminders |
| Portfolio template | same | Submission readiness (required sections become blockers) for portfolios created after the template went live |

Settings lifecycle: four-eyes (the author, any editor and the submitter can never approve), effective dates, one open version at a time, compare versions, restore an older version (goes through approval again), retire, signed export/import bundle (arrives as drafts), audit entry and event for every step. Machine keys can never approve.

## Server hardening and fixes found in the audit
1. **Rate limit and sign-in throttle could be bypassed** by sending a different `X-Forwarded-For` on each request. The header is now believed only from configured proxies (`POE_TRUSTED_PROXIES`), read from the right.
2. Sign-in had only the global limit; now per address and per user, with metrics.
3. **An oversized body destroyed the connection** (the browser saw "offline"); now a proper 413 JSON answer.
4. **The background pass could overlap itself** (`setInterval` of an async function); now a non-overlapping loop that records failures and is awaited at shutdown.
5. **The event bus scanned and parsed the whole history on every call** (every second, plus every open event stream) and never shrank; `since`/`lastSeq` are now key reads and old delivered events are pruned, never ahead of a slow subscriber.
6. **Finished jobs, job keys, logs and webhook rows grew without limit** and the queue scans all jobs per claim; hourly retention added.
7. Shutdown waited on open event streams and then exited with code 1; now idle connections close, the rest after a grace period, the loop finishes first.
8. Open event streams were unlimited; capped in total and per person.
9. Static files were read from disk per request with no validators; now ETag, gzip once, immutable caching for hashed assets, SPA fallback, traversal-safe.
10. No request ids, structured logs, security headers, CORS, metrics or timeouts; all added. `/metrics` is token- or localhost-only.
11. `npm run typecheck` failed outside this sandbox (hard-coded type path), so CI could not have passed; fixed. CI also ran only part of the suites; it now runs all of them, builds, boots the real bundle and smoke-tests it, and builds the image.
12. Environment handling was scattered; one validated loader reports every bad value by name and refuses dangerous production switches.
13. No way to run without a TypeScript runtime; the server now bundles to one file (`npm run build`, `npm start`).

Defects in the new code found by tests and fixed before delivery:
- **Same-origin browser requests were refused (403)** by the new CORS check, which would have broken sign-in for the whole app; found by the existing browser tests, fixed, and covered by a unit test, a server test, the end-to-end test and the smoke script.
- Accommodation notices had no message template (they would have failed to render); added, and covered by a delivery test.
- Deadline reminders ignored approved extra time; they now use the extended due date.
- Metric labels did not collapse percent-encoded setting ids; fixed.
- An IPv4-mapped address case bug; a rotated key's name that the key validator itself rejected; learner-facing words that broke the existing language rules; a CI workflow that failed the repository's own CI check (TST-027).

## Integration with the main portal
Machine access keys (hashed at rest, roles limited, expiry, IP allow-list, rotation with grace period, revoke), CORS for the portal origin, signed webhooks with retry, circuit breaker, replay and secret rotation. See `docs/PORTAL_INTEGRATION.md`.

## Not done / know before you rely on it
- **PDF export** is refused at approval time (the packager cannot make it). Zip and JSON templates work.
- Portfolio-template sections of kind *statement* and *checklist* have no stored content to count and are shown as "not checked", never guessed.
- A portfolio template applies to portfolios created *after* it goes live; there is no "move existing learners to the new template" action yet.
- Webhooks are at-least-once; receivers must de-duplicate on `deliveryId`.
- One instance per data directory (single-writer journal). Plan backups and a standby, not horizontal scaling.
- I could not run Docker in my environment: the Dockerfile, compose file and Kubernetes manifests were written carefully but **not executed**. The Node bundle, health check, smoke test, graceful shutdown, user creation, sign-in, settings approval and machine-key flow *were* executed against the built `dist-server`. CI will exercise the image on its first run.
- The Kiswahili in `f8/strings.ts` is a first draft and should be read by a native speaker before release, as for earlier batches.
- Three existing tests fail in this sandbox for environmental reasons and are unrelated to F8: POE-AUTO-018 (reads real free disk space and this volume reports under 4% free), POE-TST-020 (needs a real PostgreSQL) and the earlier-noted dependence on Playwright browsers; the browser UI tests pass here once `npm run build:console` has produced `dist/`.
- Size: the new code is about 4,100 lines (about 425 KB) plus about 440 lines of deployment files, CI and guides, and edits across existing files. It is **not** 10,000 lines. The existing code style is very dense, so lines understate the work, but I did not pad it. The remaining time went into finding and fixing defects rather than adding volume.

## Files
`src/backend/platform/` (settings, accommodations, quality, apikeys, webhooks) · `src/backend/runtime/` (config, loop, metrics, retention, http-utils, server, main) · `src/backend/bff/f8-*.ts` · `src/frontend/app/f8/` · `tests/f8/` · `Dockerfile`, `docker-compose.yml`, `.env.example`, `deploy/`, `bin/` · `docs/DEPLOYMENT.md`, `docs/OPERATIONS.md`, `docs/PORTAL_INTEGRATION.md`

## Navigation and access pass
- One route resolver (`src/frontend/app/routing.tsx`): a role only gets its own screens; a screen of another role shows "not part of your workspace" (with a switch button when the person holds that role); old or mistyped links redirect to the nearest real screen; unknown paths show a not-found page with the person's own menu.
- Every task has its own page, `/work/<screen>/<task>`; every tool has one, `/tools/<tool>`. Addresses are built from titles. Internal feature identifiers are no longer shown anywhere in the app. They remain only as API keys.
- "Console" is now "Tools": a card grid with search and a group filter. `/console/...` links redirect.
