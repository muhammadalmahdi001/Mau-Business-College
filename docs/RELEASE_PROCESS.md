# Release process (REL001 development, REL004 production)

One path for every environment: **dev → staging → production**. Same images, different `.env`.

| Environment | How | Database |
|---|---|---|
| Development | `docker compose up -d --build` with a local `.env` (`scripts/setup-env.sh`) | local `pgdata` volume |
| Staging | `docker compose -p staging up -d --build` with its own `.env` and `HTTP_PORT` | separate database, never production data |
| Production | same compose file, production `.env` (`NODE_ENV=production`, real secrets) | production database, backed up first |

## Before any release
1. `node scripts/release-preflight.mjs` (runs the static checks CI runs: migrations vs schema, OpenAPI freshness, route guard audit). It exits non-zero if one fails.
2. CI green on the commit being released (`prisma validate`, `tsc`, `migrate deploy` on a scratch database, drift diff, tests, frontend build, `npm audit`).
3. Release notes written (template below) and approved by the system owner. Approval is a person signing the notes; the repository does not enforce it.

## Order of a production release
1. Take a database backup and an uploads backup (`docs/operations-runbook.md` §3).
2. Deploy the **backend** first. Its entrypoint runs `prisma migrate deploy`, then the idempotent seed, then starts the API. The container does not become healthy until it is up, so the frontend is not switched over a failed migration.
3. Check `/api/ready` and `/api/health` through the public proxy.
4. Deploy the **frontend**.
5. Run `scripts/smoke.sh` against the public URL.

Migrations must be **additive** (new tables, nullable or defaulted columns, new indexes) so the previous build keeps working against the new schema. A release that needs a destructive change is split in two: ship the code that stops using the column, then drop it in a later release.

## Rollback
- Code only (no new migration in the release): redeploy the previous image/commit. Nothing else to do.
- Release with additive migrations: redeploy the previous build; the extra columns and tables stay and are ignored.
- Release that went wrong at the database level: stop the backend, restore the pre-release dump into a scratch database, check it, then restore over production. This loses everything written since the backup, so the decision is the system owner's.
- Migrations are never rolled back automatically.

## Release notes template
```
Release: <date> <short name>      Commit: <sha>      Released by: <name>      Approved by: <name>
What changed (user-visible):
Migrations in this release (folder names):
Settings / env vars added or changed:
Rollback: code only | additive migrations only | needs restore
Smoke test result:
```
