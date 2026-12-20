# Deployment

**Single host (dev/staging):** `bash scripts/install.sh --prod --hf`, edit `.env`, `python -m silas.cli migrate`, `python -m silas.services.runner serve --service all`, front with nginx (TLS, `proxy_buffering off` for `/api/v1/chat/stream`).

**Production topology:** `docker compose -f deploy/docker-compose.yml up -d --build` (build with `WITH_HF=1` on the model node). Copy `deploy/env.production.template` to `deploy/env.production`; production mode refuses to start without strong secrets, a Fernet key and PostgreSQL.

**Air-gapped install:** `bash scripts/offline_bundle.sh` on a connected machine, copy `wheelhouse/` and the HF cache, then `bash scripts/install.sh --offline wheelhouse --hf --prod`.

**Operations:** `/api/v1/health/live|ready`; `python -m silas.cli diagnose|check-deps|verify-audit|backup-db`; `scripts/backup_postgres.sh` (cron); knowledge backups run daily as a scheduled job; graceful shutdown on SIGTERM. Rollback of schema: `python -m silas.cli migrate --target -N`.

**Git workflow:** `.gitignore` excludes `data/`, `.env`, caches. CI: `bash scripts/run_tests.sh`.

**Disaster recovery:** PostgreSQL dump + `data/documents` + HF cache (re-downloadable) + `knowledge` backups (`POST /knowledge/backups`, restore with `/knowledge/backups/<id>/restore`).

## Batch 3 services

`doc` (port 8815) and `res` (port 8816) are added to `deploy/docker-compose.yml` and to the gateway upstream map. Run `python -m silas.cli migrate` (migrations 7 and 8) **before** starting the services on a new database
(starting several services against an empty database at the same time races on first-time migration). `reportlab`, `python-docx`, `python-pptx` and `openpyxl` are listed in `requirements-prod.txt`; LibreOffice/Pandoc are optional
(DOC016 external engines).
