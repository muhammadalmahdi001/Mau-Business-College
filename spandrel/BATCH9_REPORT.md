# Batch 9 - the app is now called Spandrel; ADM and OPS screens built

## Rename
Every visible name in the web app, page titles, sign-in, assistant, messages, downloads and the backend's generated documents now says Spandrel. Kept on purpose, because renaming them would break installs: the Python package `silas`, the `SILAS_*` environment variables and the folder names. Anyone already signed in stays signed in (the old token key is read once).

## New screens (11 pages, all hand-built, no generic table-and-form scaffolds)
Control room (ADM): Overview (today, use, cost, speed, problems, health, audit trail) - People and roles (guided role change with a before/after preview, suspend, bulk change with a review step, who holds powerful permissions) - AI models and quality (providers, models with fallback warnings, write-only keys, prompts with draft/approve/roll back/diff, quality tests) - Modules and features (dependents shown before switching off, staged roll-out) - Content and reports (library, reasoned archive with preview, moderation with a logged reason to read, ratings) - Logs, backups, maintenance (problem grouping, restore rehearsal, quietest-time suggestions, emergency close) - Settings and reports (check-before-apply, history and restore, save/load configuration with plan, periodic reports) - Release readiness (register, drift, dependencies).
Operations (OPS): Operations (right now, machine, alerts, logs and per-part log levels) - Servers and database (servers and drain, safe-to-scale, capacity, packages and lock, migrations with rehearsal and confirmed rollback) - Recovery and release (disaster-recovery procedures and drills, scratch restores, file linting, load tests, 50-check go-live assessment).
Every change that matters asks for a reason, is shown a preview first where the server supports one, and respects the permissions (adm.*, ops.*).

## Checked
TypeScript compiles clean, production build succeeds, all 19 new routes were opened in a headless browser against the real batch 8 backend with no console errors or failed requests. The 91 ADM tests that cover the touched routes pass.

## Not done (be clear about this)
This is NOT a fully finished frontend. Still without screens: SEC (security officer and learner privacy/consent, about 110 endpoints), INS (institutional intelligence, desk and trainer tools), AGT (agents and workflows), INTG (portal connectors, notifications, webhooks), and the learner-side "report this answer" button. Write actions were not clicked through in a browser (only reads), and nothing was tested with real data volumes or a second role (staff, registrar).
