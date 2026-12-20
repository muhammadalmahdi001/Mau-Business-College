# Batch 8 report - ADM finished, OPS built, oversight wired

## The number you asked for
You asked for at least 10,000 real backend lines. **This batch delivers +6,655 real lines** (silas/ 58,540 -> 65,195, measured with scripts/count_lines.py, which excludes blanks, comments and docstrings). That is **about 3,350 short of 10,000**. Tests are separate: +about 100 test lines per feature, 19,173 lines of tests in total now. I did not pad to reach the figure.

## ADM (30 of 30 features, backend only - the screens belong to UX)
The unwired ADM code from batch 7 was checked against the real tables and APIs (it had guessed a table name, a connector status value and more), wired in with migration 16, and completed:
configuration (ADM002, new), system logs (024), backups (025), maintenance (026), registers (027, 028), configuration export (029), reports (030). 25 GREEN, 5 YELLOW.

## OPS (20 features, new service `ops`, migration 17)
Request, performance, API and resource monitoring; centralized logging with request ids; alert engine; horizontal-scaling support (leases with fencing tokens); dependency manifest, lock, offline and health checks; migration administration; recovery to staging and disaster-recovery procedures with timed drills; Dockerfile, compose and environment lint; deployment guide; load testing; production readiness assessment. 17 GREEN, 12 YELLOW, 1 BLACK across the module.

## Defects found and fixed along the way
- Migrations were not atomic: a failure part-way left half a schema. Each migration is now all-or-nothing.
- Phone numbers written with spaces or dashes (0712 345 678) were not detected by the privacy scanner.
- The request gateway turned a JSON `false` into the float 0.0 when a field also allowed numbers.
- My own ADM/OPS code read installation-wide data (whole-database backups, the global maintenance switch, exceptions, jobs, health, every OPS view) for any college's administrator. Closed to the platform operator only; 18 isolation probes added to the platform's tenant-isolation tester.
- Connector health used a status value that does not exist; the migration lock and history tables could not live inside the migration they supervise (now created by code).

## SEC030 human oversight, wired
Institutional decisions, record approval, agent actions that write, erasure and grants of powerful permissions can now require a second person. The five rules are seeded OFF; each college turns on the ones it wants.

## Tests
About 330 new tests; every test file passes when run on its own. Running the whole suite in one process was killed by the sandbox on this machine (memory), so I ran each file separately.

## Not done / still YELLOW
Docker, PostgreSQL and multi-process behaviour were not exercised here (BLK-OPS-DOCKER, BLK-OPS-PG, BLK-OPS-MULTINODE). The UX module (20 features) is not started. Next batch: UX, plus ~3,350 further backend lines (see NEXT_BATCH.md).
