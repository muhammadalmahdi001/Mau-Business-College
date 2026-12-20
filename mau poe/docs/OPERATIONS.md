# Running it day to day

## Is it healthy?
- `/healthz` — the process is up. `/readyz` — it can do work (store writable, queue healthy, key material present, supervisor status).
- Platform screen (administrators): jobs waiting/running/failed, last background pass, uptime.
- `/metrics` (Prometheus text, token or localhost only). Useful alerts:
  - `poe_jobs{state="dead"} > 0` for 15 minutes — a background job gave up; open Platform and read the job.
  - `poe_job_oldest_queued_age_seconds > 600` — work is not being picked up.
  - `poe_event_subscriber_lag > 1000` — a subscriber (automation, webhooks) is falling behind.
  - `rate(poe_http_requests_total{status="5xx"}[5m]) > 0` — server errors.
  - `poe_login_throttled_total` rising fast — someone is guessing passwords.
  - `poe_loop_failures_total` increasing — the background loop is erroring.
- Logs are one JSON object per line on stdout. Every response carries `X-Request-Id`; the same id is in the log line.

## Backups
The data directory is the whole system: `db/` (journal and snapshots) and `blobs/` (evidence files, written once, never changed).
- VM: `POE_DATA_DIR=/var/lib/poe BACKUP_DIR=/var/backups/poe KEEP=14 bin/backup.sh` from cron, then copy off the machine.
- Container: snapshot the volume with your platform's tooling. Copy the `blobs/` folder last; state files first.
- **Test a restore.** `node dist-server/main.mjs restore <file>` loads a backup produced by the service's own backup job (in `<data>/backups`) into an empty data directory with the same `POE_SECRET`.
- Keep `POE_SECRET` in a vault separate from the backups.

## Housekeeping (automatic, hourly)
Finished jobs older than 3 days, dead jobs older than 60 days, delivered events older than 30 days (never ahead of a slow subscriber),
webhook deliveries older than 30 days and the integration call log beyond 2,000 rows are removed. Change the windows with `POE_RETAIN_*`.
Without this the job list grew by about two thousand rows a day and every job claim scanned all of them.

## Common situations
| Situation | What to do |
|---|---|
| A learner cannot sign in | Platform ▸ nothing; use Users in the admin area. After 5 wrong passwords the account locks for 15 minutes. |
| Webhook receiver was down | Platform ▸ Event subscriptions ▸ Deliveries ▸ "Send again" on the failed rows. A subscription pauses itself after 20 failures in a row; Resume it after fixing the receiver. |
| An access key leaked | Platform ▸ Access keys ▸ Revoke (immediate). Issue a new one. |
| Rotating a key or a webhook secret | "Replace" keeps the old one working for 24 hours so the other system can switch without downtime. |
| A setting change was wrong | Settings ▸ the setting ▸ Restore on an older version. It still needs a second person to approve. |
| Disk is filling | `du -sh <data>/blobs <data>/db`. Blobs grow with evidence; `db/` should stay small after housekeeping. |
| The service will not start | `node dist-server/main.mjs check-config`. A stale lock from a killed process is detected and cleared automatically. |

## Limits worth knowing
- One instance per data directory. Capacity is one Node process; it handles hundreds of concurrent learners comfortably, but plan a read-only standby and tested backups rather than horizontal scaling.
- Export format "PDF" is not available; zip and JSON templates are.
- Webhook delivery is at-least-once: receivers must tolerate a repeat (use `deliveryId` to de-duplicate).
