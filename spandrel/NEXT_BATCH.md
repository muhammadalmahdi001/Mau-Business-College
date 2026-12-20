# Next batch
1. Screens still missing: INS cases, decisions, processes, tasks and imports; INTG role map, reports and signing.
2. Write actions still not clicked through: retention run, erasure carry-out, provider save, connector save/test, sync apply, outbox retry/discard, policy publish by a second person, agent runs and approvals (need a configured model), "report this answer" (needs a saved conversation).
3. Staff role coverage in the browser for Security, Connections and the Help desk queue.
4. Run the full backend suite (`scripts/run_tests.sh`); only INS tests were run this batch.
5. Backend gap carried over from batch 8 (about 3,350 real lines) and the BLACK items (PostgreSQL, Docker, two nodes).

- Batch 12 finished all missing screens. Next: write-action tests, role coverage, backend gap, BLACK items. Re-run full suite module by module.

- Write-action tests: 8 of 11 done (browser_smoke12g/h). Left: agent runs, approvals, report this answer (need ai_stub wired into in-process app).
