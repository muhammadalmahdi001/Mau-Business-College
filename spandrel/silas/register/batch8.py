"""Batch-8 implementation status: the ADM module (ADM001-ADM030, ``adm`` microservice), the administration backend.

Status vocabulary as in batch1.py.  Every ADM feature is backend-complete and tested; each is ``ui_required`` because the administrator's screens belong to the UX module, so none is
release_complete yet.  YELLOW marks the places where the code is honest about a boundary: rule-based checks (moderation redaction, evaluation checks), a restore path that was only exercised on
SQLite, and dependency checks that read manifests rather than ask a vulnerability database.
"""
import os

A, AR = "silas/adm/", "silas/api/routes_adm.py"
O, OR = "silas/ops/", "silas/api/routes_ops.py"


def adm(status, files, limitation, missing=()):
    return ("adm", status, [A + f for f in files] + [AR], limitation, list(missing), True)


def ops(status, files, limitation, missing=()):
    return ("ops", status, [os.path.normpath(O + f) for f in files] + [OR], limitation, list(missing), True)


B8 = {
    "ADM001": adm("GREEN", ["dashboards.py"], "one overview: people by role, AI in the last 24 hours, module switches, work awaiting decision, active maintenance and a ranked 'needs attention' list; every figure comes from the tables the services write"),
    "ADM002": adm("GREEN", ["configuration.py"], "typed schema for every runtime setting, effective value with source and author, dry-run preview, reason on every change, confirmation for security-sensitive keys, all-or-nothing batches, rollback, cross-setting consistency checks; secrets are refused"),
    "ADM003": adm("GREEN", ["users.py"], "search, detail with effective access and activity, create, update with reason, dry-run bulk changes, dormant accounts, notes; last administrator and self-lockout guarded; sessions and tokens end on demotion or suspension"),
    "ADM004": adm("GREEN", ["users.py"], "role change preview (permissions gained and lost, privilege rise), role list including custom roles with head-count, role comparison; custom roles themselves are created in the security module"),
    "ADM005": adm("GREEN", ["users.py"], "permission catalogue with risk rating, who-can for any permission including grants beyond role, high-risk holder report"),
    "ADM006": adm("YELLOW", ["aimodels.py"], "provider overview joins models, keys, calls, circuit state and data-handling record; update with last-provider guard; model discovery is tested against the stub server only", ()),
    "ADM007": adm("GREEN", ["aimodels.py"], "models by task with price, limits and capability matrix, single-point-of-failure and missing-task warnings, guarded enable/disable, range-checked updates, version listing"),
    "ADM008": adm("GREEN", ["aimodels.py"], "key inventory with fingerprint, age, expiry and rotation flags; store (replaces the active key), revoke; key values are never returned or audited"),
    "ADM009": adm("GREEN", ["modules.py"], "every microservice with its switches, state (on, partial, off) and dependencies; switch a whole module with protected switches left on and reported"),
    "ADM010": adm("GREEN", ["modules.py"], "activation with reason, gradual roll-out percentage, prerequisite enforcement and history"),
    "ADM011": adm("GREEN", ["modules.py"], "deactivation with reason, dependents listed, optional cascade, protected switches refused; history of who switched what and why"),
    "ADM012": adm("GREEN", ["dashboards.py"], "requests, active people, conversations, by module and role, busiest hours and a gap-free daily series"),
    "ADM013": adm("GREEN", ["dashboards.py"], "spend by model and task, heaviest users share, budget use, month projection and days until the budget is exhausted"),
    "ADM014": adm("GREEN", ["dashboards.py"], "nearest-rank p50/p95/p99 per model, slowest calls, target check against the configured SLO"),
    "ADM015": adm("GREEN", ["dashboards.py"], "model error rate, errors grouped by message, failed jobs, exceptions with acknowledge/resolve/ignore"),
    "ADM016": adm("GREEN", ["dashboards.py"], "health of every registered service, late scheduled tasks, circuit states, overall verdict"),
    "ADM017": adm("GREEN", ["dashboards.py"], "audit volume by area and outcome, privileged and sensitive actions, denied share, hash-chain integrity check"),
    "ADM018": adm("GREEN", ["content.py"], "documents by state, type and classification, waiting approvals, stale material, active chunks, sources, topics people asked about that nothing answered"),
    "ADM019": adm("GREEN", ["content.py"], "filter and search, bulk archive with dry run and reason; chunks are deactivated with the document"),
    "ADM020": adm("YELLOW", ["content.py"], "any person can report their own conversation; a moderator reads it only with a written reason, identifiers are masked by rule-based detectors (they miss what the rules do not describe), every reading is visible to the person; decisions are one-shot and separated from the reporter"),
    "ADM021": adm("GREEN", ["content.py"], "satisfaction by model, tag and day; negative-feedback review queue with redaction; mark reviewed or actioned"),
    "ADM022": adm("YELLOW", ["evaluation.py"], "versioned suites of deterministic checks (contains, regex, JSON, length, language), runs recorded per model, comparison, regression detection and a release gate; no model-graded checks, so quality beyond what the checks describe is not measured"),
    "ADM023": adm("GREEN", ["content.py"], "prompts with versions, variable extraction, safe rendering, second-person approval, rollback as a new draft, diff"),
    "ADM024": adm("GREEN", ["operations.py"], "one stream over audit, exceptions, failed jobs and model calls, health, integration failures and security alerts; redaction, error signatures with triage marks, burst detection and alert, trace by reference, tail, formula-safe CSV"),
    "ADM025": adm("YELLOW", ["operations.py"], "inventory including unregistered files, freshness against an objective, verified runs, restore drills, grandfather-father-son retention with protection of the newest good copy, specific restore runbook; restore and retention were exercised on SQLite only and copies are not sent off the machine", ["PostgreSQL server for restore drills (BLK-ADM-PG-RESTORE)"]),
    "ADM026": adm("GREEN", ["operations.py"], "planned windows with notice, overlap, length and blackout rules (configured and academic calendar), preflight checklist, automatic start and end through the platform switch without taking over someone else's, extension, cancellation, emergency window, quietest-slot finder from real usage; notices are in-app"),
    "ADM027": adm("GREEN", ["registers.py"], "the project's feature register queryable: totals, per-module progress, feature detail with live routes, blockers, release gate, drift checks (missing files, unknown codes, delivered features without a route)"),
    "ADM028": adm("YELLOW", ["registers.py"], "manifest versus installed packages with version-rule checks, effect of missing optional packages, external systems and tools, BLACK items matched to this machine, offline readiness; reads manifests, does not query a vulnerability or release database; the Redis ping is not exercised here"),
    "ADM029": adm("GREEN", ["operations.py"], "checksummed secret-free export of ten sections, tamper detection, diff against live, import plan, guarded apply of settings, switches, prompt drafts and test suites only"),
    "ADM030": adm("GREEN", ["reports.py"], "weekly, monthly, quarterly, security and cost reports from the same code as the dashboards; rule-based findings ranked by severity, comparison with the previous report, trends, Markdown, Word, HTML and CSV, built on a schedule"),
    "OPS002": ops("GREEN", ["deps.py"], "the three manifests analysed (contradictions, unbounded constraints, duplicates, violated constraints); a lock of installed versions with a RECORD fingerprint per package; drift verification that tells upgrade, downgrade, removal and modification apart; dependency tree"),
    "OPS004": ops("YELLOW", ["deps.py"], "DNS and TCP probes of the package index and model hub with online/partial/offline verdict, wheel-directory coverage against the manifests, offline readiness; direct dependencies only (transitive wheels are not checked) and probed against local servers in tests, not the real internet"),
    "OPS005": ops("YELLOW", ["deps.py"], "every manifest package checked for version rule, its own declared requirements, import success, duplicate installs and licence family with copyleft listed for review; no vulnerability or end-of-life database is consulted"),
    "OPS006": ops("YELLOW", ["migrate.py", "../core/db.py"], "migrations are now atomic per version; status with checksum drift and 'database ahead of code' detection, statement-level plan with destructive changes and rows lost, rehearsal on a copy, apply under a lease after a verified backup, typed-confirmation rollback, history that survives rollback; rehearsal and the PostgreSQL path were exercised on SQLite only", ["PostgreSQL server (BLK-OPS-PG)"]),
    "OPS008": ops("YELLOW", ["recovery.py"], "verified backup decrypted into a staging file, checksum re-checked, integrity and foreign keys checked, row counts and newest records reported, migrations still to apply listed, exact promotion steps; never overwrites the live database; SQLite only", ["PostgreSQL server (BLK-OPS-PG)"]),
    "OPS009": ops("GREEN", ["metrics.py", "alerts.py"], "every request counted and timed per route pattern at the gateway, request ids, availability error-budget burn over two windows, Prometheus exposition, alert rules with one open alert per condition, auto-resolve, acknowledgement and notification"),
    "OPS010": ops("GREEN", ["metrics.py"], "latency histograms and p50/p95/p99 from fixed buckets, apdex, hourly trend with drift verdict, slowest routes, database round-trip probe"),
    "OPS011": ops("GREEN", ["logs.py"], "logging captured into a bounded buffer (never blocks, never logs about itself), request-id correlation, secrets removed before storage, search/tail/stats/export, runtime level changes for silas.* loggers, pruning by age and count; no shipping to an external log service"),
    "OPS013": ops("GREEN", ["alerts.py"], "worker pool dead or stale heartbeat, dead and failing jobs with job kinds named, scheduled tasks overdue"),
    "OPS014": ops("GREEN", ["alerts.py"], "queue depth and oldest-waiting age judged separately with severity by multiple of the limit"),
    "OPS015": ops("GREEN", ["metrics.py"], "per-route table with error and slowness issues against configurable targets, comparison with the previous period (error rate up sharply, latency doubled), new routes, unused routes"),
    "OPS016": ops("GREEN", ["alerts.py"], "per-model failure rate and slowness from model calls, provider circuit breaker open"),
    "OPS017": ops("GREEN", ["metrics.py"], "process and host resource samples, disk-full forecast by least-squares fit, memory-growth detection, load and file-handle findings"),
    "OPS018": ops("YELLOW", ["scaling.py", "../core/jobs.py"], "node registry with heartbeats, scheduler lease with fencing tokens and leader-only scheduling, drain, shared-state audit that blocks scaling on SQLite, capacity plan with headroom and database connection budget; behaviour of several real processes against PostgreSQL was simulated with several node objects, not observed", ["PostgreSQL server and several processes (BLK-OPS-MULTINODE)"]),
    "OPS019": ops("YELLOW", ["deploy.py"], "Dockerfile and compose files linted as data (pinning, root user, health checks, inline secrets, published ports, database volumes, services the release defines but no container runs); images were not built and containers not started here", ["Docker daemon (BLK-OPS-DOCKER)"]),
    "OPS020": ops("GREEN", ["deploy.py"], "development profile checked against the real Settings, comparison of two environments with secrets hidden"),
    "OPS021": ops("GREEN", ["deploy.py"], "production environment validated against the real start-up rules, all problems reported together, unknown variables with did-you-mean, placeholders and weak secrets, template lint, live settings with secrets masked"),
    "OPS024": ops("GREEN", ["loadtest.py"], "read-only scenarios replayed by virtual users with ramp and think time, in-process or over HTTP to an allow-listed address; latency percentiles, error and rate-limit accounting, thresholds, regression against the previous run, stored results feed the capacity plan"),
    "OPS025": ops("GREEN", ["deploy.py"], "deployment guide generated from the live installation: settings table from the real Settings class, services and ports, first install, upgrade, scaling, recovery and troubleshooting"),
    "OPS026": ops("YELLOW", ["recovery.py"], "eight scenario procedures with detection, ordered role-assigned steps and targets, named contacts, a generated plan document, timed drills judged against the recovery-time and recovery-point targets, readiness score from facts; no procedure has been exercised in a real disaster"),
    "OPS030": ops("GREEN", ["readiness.py"], "about forty automated checks in twelve areas with evidence and remediation, blockers that override the score, unknown never counted as pass, stored assessments with comparison and Markdown export"),
}

BLACK_B8 = [
    {"id": "BLK-ADM-PG-RESTORE", "features": ["ADM025"], "missing": "a PostgreSQL server (and pg_dump/pg_restore) to rehearse restores on the production database type",
     "implemented": "backup freshness, verification, retention and a restore runbook that branches on the database type; restore drills decrypt and open the backup in scratch space",
     "activate": ["install PostgreSQL client tools on the server", "set SILAS_DATABASE_URL to the PostgreSQL database", "schedule scripts/backup_postgres.sh and register its output"],
     "verify": ["POST /api/v1/adm/backups/<id>/drill returns ok for a PostgreSQL backup", "restore the backup into a scratch database following GET /api/v1/adm/backups/<id>/runbook and compare row counts"]},
    {"id": "BLK-OPS-PG", "features": ["OPS006", "OPS008"], "missing": "a PostgreSQL server to run the migrations, a restore and the portability findings against the production database type",
     "implemented": "migration plan, rehearsal (SQLite copy), apply, rollback, portability report; restore to a staging SQLite file; the PostgreSQL promotion steps are written",
     "activate": ["set SILAS_DATABASE_URL to a PostgreSQL database", "run POST /api/v1/ops/migrations/apply on an empty database"],
     "verify": ["GET /api/v1/ops/migrations returns state 'current' with no missing tables", "work through GET /api/v1/ops/migrations/portability and fix any construct that fails"]},
    {"id": "BLK-OPS-DOCKER", "features": ["OPS019"], "missing": "a Docker daemon to build the image and start the compose stack",
     "implemented": "static checks of the Dockerfile and compose file, including services the release defines that no container runs",
     "activate": ["docker compose -f deploy/docker-compose.yml build", "docker compose up -d"],
     "verify": ["every container becomes healthy", "GET /api/v1/ops/readiness through the gateway"]},
    {"id": "BLK-OPS-MULTINODE", "features": ["OPS018"], "missing": "two or more SILAS processes sharing a PostgreSQL database",
     "implemented": "node registry, scheduler lease with fencing tokens, leader-only scheduling, drain, shared-state audit",
     "activate": ["run two containers with the same SILAS_DATABASE_URL and ops.leader_only_scheduler=true"],
     "verify": ["GET /api/v1/ops/scaling/nodes shows two alive nodes and exactly one leader", "stop the leader and see the other take the lease within 30 seconds"]},
]
