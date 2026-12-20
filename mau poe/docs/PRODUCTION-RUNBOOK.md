# Production runbook (F10)

Work through this top to bottom the first time. Every command is `node dist-server/main.mjs <command>` with the production environment set.

## 1. Configuration (must pass before the server will start)
| Variable | What to do |
|---|---|
| `NODE_ENV=production` | set |
| `POE_SECRET` | `openssl rand -base64 48`. **Keep a copy in a password manager or safe.** If it changes, everyone is signed out and old backups and evidence files cannot be read. |
| `POE_PUBLIC_URL` | the https address people use |
| `POE_CORS_ORIGINS` | exact https origins of the main portal (or `none`) |
| `POE_TRUSTED_PROXIES` | your reverse proxy address(es) (or `none`) |
| `POE_METRICS_TOKEN` | `openssl rand -hex 24`, different from the secret |
| `POE_SEED_DEMO` | must be unset (the server refuses to start in production with it) |

Run `check-config` to see every problem by name. Run only ONE server per data volume: a second server on the same volume is refused (the lock records the host name and a heartbeat, so two containers cannot both start).

## 2. Remove demo accounts and data
`purge-demo` shows what it would remove. `purge-demo --confirm` removes the demo accounts and demo records after taking a verified backup, releases demo files, and blocks any demo session that is still signed in. It refuses if a real account is attached to a person the demo created.

## 3. Evidence storage in Backblaze B2
1. In Backblaze: create a **private** bucket. Turn on default encryption if you like (files are already encrypted by the app before upload). Add a lifecycle rule "delete unfinished large files after 1 day".
2. Create an **application key restricted to that bucket** with read, write and delete. Note the key id and key.
3. Note the bucket's S3 endpoint, e.g. `s3.us-west-004.backblazeb2.com`; the region is `us-west-004`.
4. Set `POE_STORAGE=b2`, `POE_B2_KEY_ID`, `POE_B2_APPLICATION_KEY`, `POE_B2_BUCKET`, `POE_B2_REGION`.
5. Run `check-storage`, then `check-storage --deep` once (the deep run also uploads an 11 MiB object so the large-file path used for video is proven). It uploads, downloads, lists and deletes test objects and reports each step.
6. If the installation already holds evidence on disk, run `migrate-storage` once. The server also does this slowly in the background.
Files stay on local disk as a cache up to `POE_STORAGE_CACHE_MB`; older files are fetched back from B2 when opened. A file is only accepted as evidence once B2 has confirmed it.

## 4. Email and SMS
Set `POE_SMTP_*` (any SMTP provider) and `POE_AT_*` (Africa's Talking), or connect your notification service. Run `check-notifications --email you@example.com --sms +2547XXXXXXXX` and confirm both arrive.

## 5. Database, backup and restore rehearsal
- PostgreSQL migration, rollback and data-recovery test (TST-020) ran against a real PostgreSQL 16: 6 of 6 checks pass. Re-run it on your own PostgreSQL before go-live: `npx tsx --test --test-name-pattern=TST-020 tests/b6/probes.test.ts`.
- Backup: the service takes backups into `<data>/backups`; copy them off the server daily.
- Restore rehearsal (`tests/f9/dr.test.ts` does this against a stand-in bucket; do it once for real): new empty data directory, **same** `POE_SECRET`, same B2 settings, then `restore <backup file>`. Evidence files come back from B2 on demand; no blobs folder needs copying.

## 6. Before real users
- `node tools/a11y-audit.mjs` (needs a running server and demo accounts on a staging copy) checks every menu page for every role.
- `node tools/load-test.mjs` measures the server. In our run (one process, one machine, read traffic only): 100 simultaneous users, about 820 requests/second, no errors, p95 about 170-200 ms. Raise `POE_RATE_LIMIT_PER_MINUTE` for the test only.
- Real-user testing: see `docs/UAT-BY-ROLE.md`.
