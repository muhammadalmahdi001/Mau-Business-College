# Test & validation report (batch 1)
Executed in the build environment with Node v22.22.2: `npm test`
* tests 71
* pass 71
* fail 0

Coverage of the suites: registry integrity (127 unique IDs, schema, default-run of every service, anti-echo check, invalid-input → 422); networking maths and simulators; CVSS v3.1 reference vectors (9.8, 6.1, 7.8); t-test/χ²/binomial/normal reference values; sandbox timeout/capability denial; hidden-test non-leakage; git merge conflicts; role enforcement; learner isolation (service and HTTP level); audit-chain tamper detection; rubric immutability; submission → feedback → resubmission → lock; manifest forgery detection; handoff idempotency/signature/ack/reconcile; HTTP auth, 401/403/404/422.

**Not tested / not claimed:** browser UI automation (UI was written but only served and smoke-fetched by the HTTP test); load/concurrency; container hardening; official CDACC unit coverage (inventory not supplied); accessibility audit of the UI.
Feature statuses are in `VTL_FEATURE_CATALOGUE.csv`: VERIFIED_BUILT only where a dedicated test file references the feature ID.

---
# Batch 3
Executed in the build environment with Node v22.22.2: `npm test` -> **338 tests, 338 pass, 0 fail** (batch 3 adds 111 tests in `tests/b3-*.test.mjs`: one per feature plus a registry check).

Method: every batch-3 test asserts against an independent reference, never against the service's own output: RFC vectors (RFC 4226/6238 OTP, RFC 7636 PKCE, IPv4 header checksum b861, CRC-32 check value cbf43926), textbook values (Black-Scholes 10.4506 / 5.5735, Banker's algorithm, Hamming syndrome, Wikipedia kappa 0.4, 1..9 Kruskal-Wallis H = 7.2), closed forms (exact ruin probability, EOQ, Lerner price = 3 x cost, break-even units), brute force (Hungarian assignment vs all permutations, HMM likelihood vs all 8 paths) and property checks (no timetable clash, no adjacent same-paper candidates, score equations vanish in logistic regression, hashes of exported data re-verified).

Bugs found and fixed by these tests while building: IPv6 solicited-node address (wrong bit position), Ethernet minimum padding with a VLAN tag, SVM margin (replaced with averaged Pegasos on an augmented feature), EWMA false alarms (now on rolling-median residuals), NTP asymmetry estimate (removed an invalid calculation), MUS sample-size formula (divergent loop), scheduler tick count off by one, exam-seating greedy leaving seats empty (now best-of-300 attempts), digest trend omitting the current run, kappa band floating-point edge.

**Not tested / not claimed (black or yellow in the register):** the two new browser pages and the barcode scan (no browser, scanner or camera here); LTI signature verification (no network). No load, concurrency or accessibility testing was done.

---
# Batch 4
`npm test` -> **403 tests, 403 pass, 0 fail** (65 new in `tests/b4-*.test.mjs`, one per previously untested batch-1 feature). Register: yellow 70 -> 5 (declared limitations only), batch 1 all green.
Method as batch 3: references are independent of the service (PMT/annuity closed forms, own CVSS v3.1 implementation, own LCS, scrypt re-derivation with node:crypto, own R-7 quantiles, rank correlation, incomplete-beta p-values, CRC-free textbook values). Rule-table services (CYB-009, ICTL-013, INS-010, PAD-030) are tested at every threshold boundary.
Seven defects found and fixed (see README). Not done: browser UI automation, load/concurrency, accessibility.


## Batch 5 (closing the 20-item backlog)
`npm test` -> **481 tests, 481 pass, 0 fail** (78 new in `tests/b5-*.test.mjs`). Method: every reference is independent of the service. Examples: SQL joins against a nested-loop recomputation; CRDT convergence over random delivery orders against a string-splice model; back-propagation against numerical gradients; CIEDE2000 against the published Sharma/Wu/Dalal pairs; the SGTIN-96 encoding against the GS1 Tag Data Standard worked example (hex `3074257BF7194E4000001A85`); change-making against dynamic programming; partition plans against an independent overlap/alignment/size checker over 500+ combinations; SMTP against an in-process server (including STARTTLS with an openssl-generated certificate); the WebSocket against a raw client; the signing, proctoring, till and custody logs by tampering with stored records.
Autopilot jobs: 21 (was 19). Register: 378 green, 4 yellow, 20 black, 0 unbuilt, 0 broken.

## Batch 6 (the four yellow features)
`npm test` -> **521 tests, 521 pass, 0 fail** (40 new in `tests/b6-*.test.mjs`). Register: 381 green, 21 black, 0 yellow, 0 unbuilt, 0 broken.
* IPL-104: exact analysis checked against brute-force enumeration of every packet of a 17x17x3xports universe on 400 random ACLs (shadowed / conflict / downstream-redundant / witness packets); 150-rule ACL analysed in < 5 s.
* SDL-103: 40 queries and a DML/DDL/transaction script produce the same rows/tables as real SQLite 3.53 (`node:sqlite`).
* SDL-107: expected values hand-derived (McCabe; SonarSource white paper); parses all 20+ library files of this repo.
* AIL-107: leave-one-family-out CV (combined F1 0.91, 2 false alarms / 80 benign); 20 evasion probes; red-team harness vs vulnerable / hardened / failing / unreachable stub servers.
* Each of the four also runs behind the standalone gateway (`createApp({only:[ID]})`) and was called over HTTP, including the 422 on invalid input.
**Not verified:** AIL-107 against a real LLM (black). Load/concurrency and accessibility were not tested.
