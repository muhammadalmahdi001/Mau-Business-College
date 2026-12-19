# Disaster-recovery runbook and drill

## Targets (proposed; the institution decides)

| | Proposal | Why |
|---|---|---|
| RPO (data you may lose) | 1 hour for the gateway database; the labs' own backup schedule for VBL and VTL | hourly `backup.mjs` is cheap (a few seconds); the event log can be re-published by the sources |
| RTO (time to be back) | 1 hour on prepared infrastructure | restore is minutes; the rest is provisioning the host |

## Procedure

1. Provision a host with Node 22+, Python 3.11+ and the same environment file (secrets come from the secrets store, never from the backup).
2. Unpack the last verified release: `node tools/release/build-release.mjs verify ZIP --manifest M --pubkey P`.
3. Restore: `node tools/ops/backup.mjs restore --from BACKUP --to /var/lib/mau` (it refuses a backup that does not verify).
4. Start the three services (`systemctl start mau.target`, or the launcher).
5. Check `/health/services`, sign in, open both labs, run `GET /audit/verify`.
6. Record the time taken and any step that needed a person.

## The scripted drill (executed on the build machine)

Command: `node tools/ops/dr-drill.mjs --learners 200`

| Step | Seconds |
|---|---|
| 1. build and sign a release archive | 0.58 |
| 2. unpack it elsewhere and verify every file, the signature and the originals | 0.23 |
| 3. back up all three stores (200 learners, 2000 events) | 0.06 |
| 4. verify the backup (hashes, SQLite integrity, audit chain) | 0.03 |
| 5. restore into an empty directory | 0.07 |
| 6. start a gateway on the restored database | 0 |
| 7. check: it answers, the audit chain verifies, no event was lost | 0.02 |

Result: **passed**: 2000 of 2000 events present after restore, audit chain verified, gateway answered. Total 0.99 s.

## What this drill does not cover (needs real infrastructure)

Rebuilding a host from nothing (OS, Docker, TLS certificates, DNS), restoring the VBL sealed database with its data key on another machine, and a drill performed by the people who will do it in an emergency. Until those are done, the register lists disaster recovery as not fully exercised.
