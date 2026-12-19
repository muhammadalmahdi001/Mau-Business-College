# Capacity plan (measured)

Measured by `node tools/load/capacity.mjs --learners 1000` on the build machine (Linux, Node v22.23.4, shared CPU). **These numbers are what that machine did. They are not a promise for another host: re-run the tool on the target and replace the table.**

## Storage and ingest (gateway database)

| Measure | Value |
|---|---|
| Learners seeded | 1000 (22 events each: 4 lab results, 4 evidence versions, 10 attendance, 3 notifications, 1 official result) |
| Events ingested | 22000 in 6 s = **3642 events/s** through the real bus (validation, rules, audit chain) |
| Database size | 33.3 MB total = **33.3 MB per 1,000 learners per term** (34935 bytes per learner) |
| Rows | events 22000, records 22000, audit 22001 |
| Process memory | 93 MB resident (grew 27 MB during the seed) |
| Audit chain after the run | verifies |

## Read views at that size (in-process, per call)

| View | p50 | p95 |
|---|---|---|
| dashboard | 0.18 ms | 0.39 ms |
| timeline | 0.24 ms | 0.55 ms |
| search | 0.13 ms | 0.27 ms |
| staff_worklist | 2.97 ms | 4.99 ms |

## Sign-in and traffic (tools/load/run-local.mjs, real VBL and VTL)

See `tests/results/load-report-300-signins.json` and `documentation/operations/LOAD_AND_SOAK_RESULTS.md`. The limit that matters is **VBL password hashing: about 19 sign-ins per second on the build machine**, so a hall of N people signing in at once waits about N/19 seconds for the last one (the gateway queues them; none fail). Plan lecture-start sign-ins accordingly, or stagger them.

## Sizing guidance (derived from the measurements above, to be re-derived on the target)

- Database growth: about 33.3 MB per 1,000 learners per term; ten terms of 5,000 learners is about 1.6 GB. Keep backups on separate storage.
- Memory: the gateway is small; leave the rest for VBL and VTL (see their own guidance).
- One gateway comfortably handles event ingest far above any realistic campus rate; scale-out is only needed for availability (`MAU_RATE_STORE=sqlite` shares limits between replicas that share the database).
