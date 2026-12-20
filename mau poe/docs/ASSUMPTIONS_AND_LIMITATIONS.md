# Assumptions, limitations and unresolved questions

## Critical: the repository was NOT supplied
The brief required auditing the existing MEASUR LMS first. Only the brief was available, so:
* **No integration has been verified.** Nothing here has run against the real LMS, its database, its auth or its file store.
* The existing-vs-required gap matrix could not be produced from evidence (see `GAP_MATRIX.md`: assumptions only).
* Host stack assumed from the user's statement ("ts, tsx, jsx"): TypeScript services + React; PostgreSQL per the brief. Express adapter is a guess at the host HTTP layer.
* Ports in `core/ports.ts` are proposals, not the LMS's real interfaces.

## What "BUILT" means in the register
Dedicated service exists AND at least one passing unit test names its feature code. Not: integrated, UI-wired to real data, load-tested, accessibility-audited or regulator-reviewed.
Where a feature needs persistence/storage/notification transport, the **rule** is built and the **adapter** is not; those items are PARTIAL or UNBUILT.

## Not built in Batch 1 (examples; full list = UNBUILT rows in the register)
Malware scanning (POE-SEC-015 - host service), encryption at rest/in transit (infrastructure), MFA (host), SMS/email transport, async export/media workers, PDF/DOCX generators, data-entry CRUD screens for registries (MAP-001..012), assessment-plan authoring (ASMT-001..018), moderation meeting records, NITA registries/templates, load tests (OPS-019..024) - no concurrency/performance claim is made.

## Regulatory content
No CDACC/TVETA/NITA form, endpoint, registration identifier, outcome vocabulary or evidence rule is hard-coded or invented. The standards registry (`POE-ADM-015`) accepts entries from humans, stores them `unverified`, and only a different named reviewer can mark them `verified` (`POE-TST-029`). **All regulatory mappings require human review against official publications before use.**
Unresolved questions for the college: which official CDACC/NITA editions apply per qualification; whether outcome vocabularies differ; official retention periods; appeal windows; whether RPL is permitted per qualification; whether MEASUR holds any NITA approval (the system assumes it does NOT - `POE-NITA-040`).

## Defaults that are placeholders (configurable, must be confirmed)
Registration-number pattern (POE-CORE-004), file-type allow-list and 200 MB cap (EVID-037), retention years (caller supplies), appeal window (caller supplies), sampling rates (caller supplies), timezone default Africa/Nairobi (AUD-020), reopen limit 2 (CORE-018), extension limits (SUB-018).

## Third-party dependencies
Runtime: none (Node built-ins only: `node:crypto`). Frontend: React >= 18 (peer). Dev: TypeScript, tsx, @types/node, @types/react. `types/shims.d.ts` stands in for missing @types in this build environment - delete in the host repo.
Environment notes: network was disabled, so `npm install` was not run; tests ran with globally installed `tsx` on Node 22.

## Known technical limitations
* Frontend components type-check against shims only; they were **not rendered or browser-tested**.
* `POE-EVID-038` tracks chunks; actual byte transport/storage is the host's.
* `POE-SEC-013` token format is a self-contained HMAC design; the secret must come from the host secret store.
* Partial unique index in SQL may need relaxing (multiple portfolios per learner).
