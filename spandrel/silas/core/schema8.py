"""Migration 17: the OPS module - request and resource metrics, centralized logs, alerts, cluster nodes, load-test results, readiness assessments and recovery drills.

Two OPS tables are deliberately NOT created here: ``ops_leases`` (the lock that serialises migrations) and ``ops_migration_runs`` (the history of migrations).  Both must exist while a migration
runs and must survive a rollback, so the code creates them itself (``CREATE TABLE IF NOT EXISTS``) instead of leaving them to the migrations they supervise."""
from .db import Migration

OPS_CODES = [f"OPS{n:03d}" for n in (2, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 17, 18, 19, 20, 21, 24, 25, 26, 30)]

M17_OPS = Migration(17, "ops_operations", OPS_CODES, [
    "CREATE TABLE ops_metric_minutes(ts INTEGER NOT NULL, method TEXT NOT NULL, route TEXT NOT NULL, node TEXT NOT NULL DEFAULT '', count INTEGER NOT NULL DEFAULT 0, e4xx INTEGER NOT NULL DEFAULT 0, e5xx INTEGER NOT NULL DEFAULT 0, sum_ms REAL NOT NULL DEFAULT 0, max_ms REAL NOT NULL DEFAULT 0, buckets TEXT NOT NULL DEFAULT '[]', PRIMARY KEY(ts, method, route, node))",
    "CREATE INDEX ix_ops_mm_route ON ops_metric_minutes(route, ts)",
    "CREATE TABLE ops_resource_samples(ts REAL NOT NULL, node TEXT NOT NULL DEFAULT '', rss_mb REAL, cpu_pct REAL, threads INTEGER, fds INTEGER, load1 REAL, disk_free_gb REAL, db_mb REAL, inflight INTEGER, PRIMARY KEY(ts, node))",
    "CREATE TABLE ops_logs(id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, level TEXT NOT NULL, logger TEXT NOT NULL, message TEXT NOT NULL, request_id TEXT, node TEXT, fields TEXT)",
    "CREATE INDEX ix_ops_logs_ts ON ops_logs(ts)",
    "CREATE INDEX ix_ops_logs_lvl ON ops_logs(level, ts)",
    "CREATE INDEX ix_ops_logs_req ON ops_logs(request_id)",
    "CREATE TABLE ops_alerts(id TEXT PRIMARY KEY, rule TEXT NOT NULL, severity TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'open', first_seen REAL NOT NULL, last_seen REAL NOT NULL, resolved_at REAL, occurrences INTEGER NOT NULL DEFAULT 1, detail TEXT, acknowledged_by TEXT, acknowledged_at REAL, notified_at REAL)",
    "CREATE INDEX ix_ops_alerts ON ops_alerts(state, rule, subject)",
    "CREATE TABLE ops_nodes(node_id TEXT PRIMARY KEY, host TEXT NOT NULL, pid INTEGER NOT NULL, version TEXT, started_at REAL NOT NULL, heartbeat_at REAL NOT NULL, roles TEXT NOT NULL DEFAULT '[]', info TEXT)",
    "CREATE TABLE ops_loadtests(id TEXT PRIMARY KEY, scenario TEXT NOT NULL, target TEXT NOT NULL, config TEXT NOT NULL, results TEXT NOT NULL, passed INTEGER NOT NULL DEFAULT 0, started_at REAL NOT NULL, finished_at REAL, created_by TEXT)",
    "CREATE TABLE ops_assessments(id TEXT PRIMARY KEY, score REAL NOT NULL, verdict TEXT NOT NULL, results TEXT NOT NULL, created_by TEXT, created_at REAL NOT NULL)",
    "CREATE TABLE ops_dr_drills(id TEXT PRIMARY KEY, scenario TEXT NOT NULL, started_at REAL NOT NULL, finished_at REAL, rto_s REAL, rpo_s REAL, outcome TEXT NOT NULL DEFAULT 'running', steps TEXT NOT NULL DEFAULT '[]', notes TEXT, created_by TEXT)",
], ["DROP TABLE ops_dr_drills", "DROP TABLE ops_assessments", "DROP TABLE ops_loadtests", "DROP TABLE ops_nodes", "DROP TABLE ops_alerts", "DROP TABLE ops_logs",
    "DROP TABLE ops_resource_samples", "DROP TABLE ops_metric_minutes"])
