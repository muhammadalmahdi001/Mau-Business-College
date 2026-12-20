# MEASUR LMS - Portfolio of Evidence subsystem, Batch 6 (cumulative: includes Batches 1-5)
Integration-ready subsystem ZIP (no copy of the LMS). **Read `docs/ASSUMPTIONS_AND_LIMITATIONS.md` first: the LMS repository was not supplied, so nothing is verified against it.**

* `registry/feature-register.xlsx` / `.html` / `.csv` - green = built, black = fully coded but only mock-verified, yellow = partial, blank = unbuilt (all 784 codes)
* `src/backend/services` - one dedicated service per feature, `src/frontend` - TSX components, `db/migrations` - SQL
* `npm test` -> `tsx --test tests/*.test.ts tests/b5/*.test.ts tests/b6/*.test.ts`; `python3 tools/build_register.py` regenerates the register from code + a real test run
* Batch 4: 142 new services; register 560 built / 119 partial / 80 unbuilt of 759; 549/549 tests passing. See `docs/BATCH4_NOTES.md`.

* Batch 5: 189 new services (autonomous operation, integration adapters, 115-panel console); register 738 built / 11 black / 10 partial / 25 unbuilt of 784; 773/773 tests passing. See `docs/BATCH5_NOTES.md`.
* Batch 6: 35 new services finish the catalogue; register 768 built / 16 black / 0 partial / 0 unbuilt of 784; 810/810 tests passing. See `docs/BATCH6_NOTES.md`.
* Batch 7: strict 'blue = done' register (`registry/feature-register-blue.*`), framework input hardening, 571 derived console panels, rule-enforcement tests. See `docs/BATCH7_NOTES.md`.

## Batch F8
Settings with approval, machine keys, webhooks, hardened server and deployment files. Start with `F8-NOTES.md`, then `docs/DEPLOYMENT.md`.
