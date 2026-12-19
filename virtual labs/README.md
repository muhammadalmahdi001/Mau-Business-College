# MAU Virtual Practical Platform

**MAU Business College · Skills for a Better Future.** Every screen uses the main MAU portal's look and the college logo; see `documentation/MAU_LOOK_AND_FEEL.md`.

Two independently developed products in one source tree, behind one gateway, on one origin, with one sign-in:

* **VBL - Virtual Business Lab** (`vbl/`, Python): accounting, business operations, simulations, assessments, portfolio of evidence. 674 registered features.
* **VTL - Virtual Technology Lab** (`vtl/`, Node.js ES modules): ICT, networking, cybersecurity, programming and technical assessment labs. 402 registered features.
* **Integration layer** (`integration/`, `shared/`, `launcher/`, 27 new `INT-1xx` features): gateway, unified sign-in, identity map, event bus, controlled data exchange, health, audit.

Both products keep their own runtimes, databases, security, tests and registries (preservation manifests re-baselined for the approved MAU rebrand) and keep their own runtimes, databases, security, tests and registries. This is an integration, not a rewrite. Preparing for the MAU main portal mono-repo is the next step; see `documentation/integration/MAIN_PORTAL_INTEGRATION_READINESS.md`.

## Quick start
```
node launcher/platform.mjs start            # Node >= 22.5, Python >= 3.10; demo mode, throw-away data
# open http://127.0.0.1:8080/  -> sign in as student@demo.test / Str0ngPassw0rd (also trainer@, assessor@, admin@, root@)
node launcher/platform.mjs status | stop
```
Production, Docker and nginx: `documentation/deployment/DEPLOYMENT_GUIDE.md`.

## URLs on the single origin
`/` platform home - `/app` VBL - `/vtl/` VTL - `/api/v1/vbl/*` and `/api/v1/vtl/*` API aliases - `/api/v1/integration/*` integration services - `/health/*` status. VBL's original paths (`/app`, `/api/v1/*`, `/integration/v1/*`) are unchanged.

## Tests
`npm test` runs both original suites plus the new unit, integration, security and end-to-end suites against real VBL and VTL processes (about 6-8 minutes). Results: `documentation/TEST_RESULTS.md`. `npm run preservation` re-verifies that no original file changed.

## Production-readiness additions (INT-128 to INT-148)
Publishers for VBL decisions/evidence, portal-issued sign-in, account-lifecycle sync, encrypted secrets, `/metrics`, status feed, admin console (`/platform/admin.html`), portal simulator (`npm run portal-sim`) and contract kit (`npm run contract-kit`). All optional and off by default; see `documentation/integration/PRODUCTION_READINESS_STATUS.md` and `.env.example`. Browser tests: `npm run test:browser`.

## Read first
`documentation/KNOWN_LIMITATIONS.md` (what was and was not verified) - `documentation/architecture/INTEGRATION_ARCHITECTURE.md` - `documentation/feature-inventory/` (master catalogue, preservation, collisions, overlaps) - `documentation/api/API_CONTRACTS.md` - `documentation/integration/DATA_OWNERSHIP_MATRIX.md` - `documentation/security/SECURITY_INTEGRATION_REPORT.md`.

Subsystem documentation is untouched: `vbl/README.md`, `vtl/README.md`.


## Integration batch 2 (INT-149 to INT-211)

Batch 2 makes the two labs feel like one application (dashboard, timeline, search, calendar, deep links, English and Kiswahili, help), hardens and operates the gateway (step-up, abuse protection, live secret rotation, signed audit export, backup/restore, alerts, systemd units, supply-chain, fuzz and mutation testing) and prepares the portal hand-over (OpenID Connect, per-lab host names, role table, mono-repo merge kit, release process). Start with [documentation/integration/BATCH2_OVERVIEW.md](documentation/integration/BATCH2_OVERVIEW.md); the colour-coded register is `documentation/integration/BATCH2_REGISTER.xlsx` (green = built and tested, yellow = partly proven, black = built but cannot be tested here).

```sh
npm run quality        # every fast gate: preservation, static scan, contracts, docs, supply chain, CI files, types, inventory, attack surface
npm run test:batch2    # the batch-2 test suites (real VBL, real VTL, real Chromium)
```
