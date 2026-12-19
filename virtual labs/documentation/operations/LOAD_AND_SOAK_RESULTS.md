# Load and soak results (measured on the build machine)

Produced by `node tools/load/run-local.mjs --signins 300` and `node tools/load/soak.mjs --minutes 3`, against real VBL, real VTL and the gateway, on one shared Linux machine (v22.23.4). They show that the budgets in `tools/load/budgets.json` hold **here**. They say nothing about another host: re-run the tools on the target and replace this file.

## Load: 300 simultaneous sign-ins and traffic (2026-11-06)

| Scenario | Concurrency | Requests | Throughput | p50 ms | p95 ms | p99 ms | Errors |
|---|---|---|---|---|---|---|---|
| login_storm | 300 | 300 | 18.8/s | 8715 | 15631.6 | 15904.7 | 0  |
| event_ingest | 20 | 2773 | 690.1/s | 26.7 | 48.2 | 66.5 | 0  |
| mixed_traffic | 30 | 4986 | 1242.2/s | 21.1 | 44.9 | 65.4 | 0  |
| websocket_collab | 60 | 120 | 566/s | 89.3 | 115.2 | 116.8 | 0  |
| login_storm_vbl_default_limit | 300 | 300 | 158.1/s | 1105.9 | 1279 | 1279 | 0.9367 {'429': 281} |

What this shows:

* **All 300 simultaneous sign-ins succeed.** Before the sign-in admission queue (INT-209) the same test failed 84% of sign-ins with 503, because the back of the pile outlived the 10-second upstream timeout, and each timeout also marked VBL as unhealthy for everyone.
* **Speed is limited by VBL, not the gateway.** VBL hashes passwords on one process: about 19 sign-ins per second here, so the last of 300 waits about 15 seconds. The gateway adds no measurable cost. For a lecture hall: stagger sign-ins, use a faster host, or run more than one VBL process behind it.
* **VBL also has its own limit of 20 sign-ins per minute per address** (`VBL_LOGIN_IP_RATE`, an environment variable of VBL, not edited). A campus behind one NAT address needs it raised: with the default, 93% of the same 300 sign-ins were refused (HTTP 429). The load test raises it to 10 x the number of users.
* Event ingest, mixed traffic and WebSocket collaboration are far inside their budgets.

## Soak (3 minutes, 10 concurrent clients)

| Measure | Value |
|---|---|
| Requests | 294443 (0 errors) |
| Resident memory at end | 138.3 MB, slope 0 MB/min over the second half |
| Heap slope | -2.05 MB/min |
| Open file descriptors | 68 to 77 (slope 0.73/min) |
| Event-loop delay p99, worst sample | 23.7 ms |

The descriptor count rose a little during the run (pooled keep-alive sockets to the labs fill up to their limit). It is flat in the memory columns, which is what a leak would show first. **A 3-minute run is not the 24-hour soak the production-readiness list asks for. That run has not been executed** and is listed as such in the register.
