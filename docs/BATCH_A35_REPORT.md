# Batch A35 report
72 register rows finished: **69 blue, 3 black**. Register: Built 1186, blue 1177, black 9.

| Cluster | Rows | Black |
|---|---|---|
| FDB feedback and surveys | 20 (FDB002–025 listed in the register) | — |
| COM communications | 23 | COM002 email (no SMTP), COM003 SMS (no gateway), COM004 push (`web-push` not installable, no browser) |
| EXT external examiners | 17 | — |
| DATA exports | 6 (DATA024, 026, 028, 030, 032, 033) | — |
| SEC security operations | 6 (SEC026, 028, 029, 030, 036, 037) | — |

What "blue" means here: traced UI → route → service → rules, rules unit-tested (`lms-a35-{fdb,com,ext,dex,sec}.test.ts`, 28 tests), `run-checks.sh` green (migrations 0 missing, 0 ops-config mismatches, 0 prisma-field mismatches). **No live database, browser or network run was possible**, so services are verified by review, syntax check and the field audit, not execution.

Fixes made on the way: `run-checks.sh` had never run the A35 tests (glob only reached A34) — now includes them; learners were seen as survey "owners" of standing forms; deactivated accounts could not receive their notice; the 60-minute live-class reminder re-sent after the 10-minute one; `dispatchNotification` callers bypassed consent/quiet-hours/retry — now routed through the delivery pipeline via hooks; examiner reads had no expiry/conflict/terms gate — now enforced in `requireGrant`.

Honest limits: no fake-transport pipeline test for COM (needs a DB stub — first item for an environment with Postgres); anonymous-survey reminders work from in-memory one-way keys (trade-off documented in `survey-reminder-service.ts`); the examiner sample shows anonymised scripts, which widens the A18 rule "examiners never see scripts" deliberately for EXT006 (codes, never names or files).
Next: `docs/NEXT_BATCH.md`.
