"""Alerting for OPS009 (application), OPS013 (background workers), OPS014 (queues), OPS016 (AI models), OPS017 (resources) and OPS011 (logs).

A rule looks at current measurements and returns the conditions that hold right now.  The engine turns those into alerts: one open alert per rule and subject (a repeat only counts an occurrence),
automatic resolution when the condition clears for a while, acknowledgement by a person, and a single notification when an alert opens.  Rules are plain functions with documented thresholds taken
from configuration, so what raises an alert can be read, tested and changed without touching the engine.
"""
from __future__ import annotations

import json
import time
from typing import Callable

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError

SEVERITIES = ("info", "warning", "high", "critical")
RANK = {s: i for i, s in enumerate(SEVERITIES)}
RESOLVE_AFTER_S = 300


class Condition(dict):
    """{'subject', 'severity', 'detail'} - one thing that is wrong right now."""


def cond(subject: str, severity: str, **detail) -> Condition:
    return Condition(subject=subject, severity=severity, detail=detail)


class AlertEngine:
    def __init__(self, app, ops):
        self.app, self.db, self.ops = app, app.db, ops
        self.rules: dict[str, tuple[str, Callable[[], list[Condition]]]] = {}
        self._register_builtin()

    def cfg(self, key: str, default):
        return self.app.config.get(f"ops.alert.{key}", self.app.settings.default_tenant, default)

    # ------------------------------------------------------------------ rules
    def register(self, name: str, description: str, fn: Callable[[], list[Condition]]) -> None:
        self.rules[name] = (description, fn)

    def _register_builtin(self) -> None:
        self.register("http_errors", "Server errors (5xx) are a large share of recent requests", self._http_errors)
        self.register("http_latency", "The slowest 5% of requests exceed the target for a sustained period", self._http_latency)
        self.register("error_budget_burn", "The availability error budget is being spent far faster than planned", self._burn)
        self.register("worker_stale", "A background worker has not reported for too long, or none are running", self._workers)
        self.register("queue_backlog", "Jobs are waiting too long or too many are waiting", self._queues)
        self.register("job_failures", "Background jobs are failing or have died", self._job_failures)
        self.register("model_failures", "AI model calls are failing", self._models)
        self.register("model_slow", "AI models are answering slowly", self._models_slow)
        self.register("resources", "Disk, memory, load or file handles are near their limits", self._resources)
        self.register("log_errors", "A burst of error-level log lines", self._log_errors)
        self.register("scheduler_late", "Scheduled tasks are overdue", self._scheduler)

    def _http_errors(self) -> list[Condition]:
        o = self.ops.metrics.overview(5)
        if o["requests"] < int(self.cfg("min_requests", 20)):
            return []
        high, warn = float(self.cfg("http_error_high", 0.05)), float(self.cfg("http_error_warn", 0.02))
        if o["error_rate"] >= high:
            return [cond("all routes", "high", error_rate=o["error_rate"], requests=o["requests"], top=[r["route"] for r in self.ops.metrics.routes(5, sort="errors")[:3]])]
        if o["error_rate"] >= warn:
            return [cond("all routes", "warning", error_rate=o["error_rate"], requests=o["requests"])]
        return []

    def _http_latency(self) -> list[Condition]:
        slo = float(self.cfg("p95_ms", self.app.config.get("adm.latency_slo_p95_ms", self.app.settings.default_tenant, 8000)))
        o = self.ops.metrics.overview(15)
        if o["requests"] >= 30 and o["p95_ms"] and o["p95_ms"] > slo:
            return [cond("all routes", "warning", p95_ms=o["p95_ms"], target_ms=slo, requests=o["requests"])]
        return []

    def _burn(self) -> list[Condition]:
        a = self.ops.metrics.application(float(self.cfg("slo_availability", 0.995)))
        if a["status"] == "burning_fast":
            return [cond("availability", "critical", burn=a["error_budget_burn"])]
        if a["status"] == "burning":
            return [cond("availability", "high", burn=a["error_budget_burn"])]
        return []

    def _workers(self) -> list[Condition]:
        m = self.app.jobs.monitor()
        out = []
        stale_after = float(self.cfg("worker_stale_s", 120))
        started = getattr(self.app.jobs, "_threads", [])
        if started and m["workers_alive"] == 0:
            out.append(cond("workers", "critical", message="no worker thread is alive", expected=len(started)))
        for w, age in m["seconds_since_beat"].items():
            if age > stale_after and m["workers_alive"]:
                out.append(cond(f"worker {w}", "high", seconds_since_heartbeat=age, limit_s=stale_after))
        return out

    def _queues(self) -> list[Condition]:
        depth_limit, age_limit = int(self.cfg("queue_depth", 200)), float(self.cfg("queue_age_s", 900))
        pending = self.db.scalar("SELECT COUNT(*) FROM jobs WHERE status='pending' AND run_at<=?", [now()], default=0)
        oldest = self.db.scalar("SELECT MIN(run_at) FROM jobs WHERE status='pending' AND run_at<=?", [now()])
        age = round(now() - oldest) if oldest else 0
        out = []
        if pending > depth_limit:
            out.append(cond("queue depth", "high" if pending > depth_limit * 3 else "warning", pending=pending, limit=depth_limit))
        if age > age_limit and pending:
            out.append(cond("queue age", "high" if age > age_limit * 4 else "warning", oldest_waiting_s=age, limit_s=age_limit, pending=pending))
        return out

    def _job_failures(self) -> list[Condition]:
        since = now() - 3600
        dead = self.db.scalar("SELECT COUNT(*) FROM jobs WHERE status='dead' AND COALESCE(finished_at, run_at)>=?", [since], default=0)
        failed = self.db.scalar("SELECT COUNT(*) FROM jobs WHERE status='failed' AND COALESCE(finished_at, run_at)>=?", [since], default=0)
        out = []
        if dead:
            kinds = [r["kind"] for r in self.db.query("SELECT kind, COUNT(*) n FROM jobs WHERE status='dead' AND COALESCE(finished_at, run_at)>=? GROUP BY kind ORDER BY n DESC LIMIT 3", [since])]
            out.append(cond("dead jobs", "high", count=dead, kinds=kinds))
        if failed >= int(self.cfg("failed_jobs_hour", 10)):
            out.append(cond("failed jobs", "warning", count=failed))
        return out

    def _models(self) -> list[Condition]:
        since = now() - 900
        rows = self.db.query("SELECT model_id, COUNT(*) n, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) bad FROM model_calls WHERE created_at>=? GROUP BY model_id", [since])
        out = []
        for r in rows:
            if r["n"] >= int(self.cfg("model_min_calls", 10)) and r["bad"] / r["n"] >= float(self.cfg("model_error_rate", 0.25)):
                out.append(cond(f"model {r['model_id']}", "high", failed=r["bad"], calls=r["n"], rate=round(r["bad"] / r["n"], 3)))
        reg = getattr(self.app, "model_registry", None)
        if reg is not None:
            for prov in reg.list_providers(self.app.settings.default_tenant):
                try:
                    state = self.app.models.breaker(prov["id"]).state if hasattr(self.app, "models") else "closed"
                except Exception:  # noqa: BLE001
                    state = "closed"
                if state == "open":
                    out.append(cond(f"provider {prov['name']}", "high", circuit="open"))
        return out

    def _models_slow(self) -> list[Condition]:
        since = now() - 900
        out = []
        for r in self.db.query("SELECT model_id, COUNT(*) n, AVG(latency_ms) avg_ms FROM model_calls WHERE created_at>=? AND ok=1 GROUP BY model_id", [since]):
            if r["n"] >= 10 and r["avg_ms"] > float(self.cfg("model_avg_ms", 15000)):
                out.append(cond(f"model {r['model_id']}", "warning", average_ms=round(r["avg_ms"]), calls=r["n"]))
        return out

    def _resources(self) -> list[Condition]:
        rep = self.ops.resources.report(6)
        sev = {"high": "high", "medium": "warning", "low": "info"}
        return [cond(f["finding"][:60], sev.get(f["severity"], "warning"), finding=f["finding"]) for f in rep["findings"]]

    def _log_errors(self) -> list[Condition]:
        self.ops.logs.flush()
        n = self.db.scalar("SELECT COUNT(*) FROM ops_logs WHERE ts>=? AND level IN ('ERROR','CRITICAL')", [now() - 300], default=0)
        return [cond("error log lines", "warning", count=n, minutes=5)] if n >= int(self.cfg("log_errors_5min", 25)) else []

    def _scheduler(self) -> list[Condition]:
        late = self.db.query("SELECT name, ? - next_run AS late_s FROM scheduled_tasks WHERE enabled=1 AND next_run < ? ORDER BY next_run LIMIT 5", [now(), now() - float(self.cfg("task_late_s", 900))])
        return [cond(f"task {r['name']}", "warning", late_seconds=round(r["late_s"])) for r in late]

    # ------------------------------------------------------------------ evaluation
    def evaluate(self) -> dict:
        disabled = set(self.app.config.get("ops.alert_rules_disabled", self.app.settings.default_tenant, []) or [])
        opened, refreshed, resolved, errors = [], [], [], {}
        for name, (_, fn) in self.rules.items():
            if name in disabled:
                continue
            try:
                firing = fn()
            except Exception as exc:  # noqa: BLE001 - one broken rule must not blind the rest
                errors[name] = f"{type(exc).__name__}: {str(exc)[:120]}"
                continue
            seen = set()
            for c in firing:
                seen.add(c["subject"])
                res = self._upsert(name, c)
                (opened if res == "opened" else refreshed).append(f"{name}/{c['subject']}")
            for row in self.db.query("SELECT id, subject, last_seen FROM ops_alerts WHERE rule=? AND state='open'", [name]):
                if row["subject"] not in seen and now() - row["last_seen"] >= RESOLVE_AFTER_S:
                    self.db.update("ops_alerts", {"state": "resolved", "resolved_at": now()}, "id=?", [row["id"]])
                    resolved.append(f"{name}/{row['subject']}")
        return {"opened": opened, "still_firing": refreshed, "resolved": resolved, "rule_errors": errors, "rules_evaluated": len(self.rules) - len(disabled)}

    def _upsert(self, rule: str, c: Condition) -> str:
        row = self.db.one("SELECT id, severity, occurrences FROM ops_alerts WHERE rule=? AND subject=? AND state='open'", [rule, c["subject"]])
        if row:
            sev = c["severity"] if RANK[c["severity"]] > RANK[row["severity"]] else row["severity"]
            self.db.update("ops_alerts", {"last_seen": now(), "occurrences": row["occurrences"] + 1, "severity": sev, "detail": jdumps(c["detail"])}, "id=?", [row["id"]])
            return "refreshed"
        aid = new_id("alt")
        self.db.insert("ops_alerts", {"id": aid, "rule": rule, "severity": c["severity"], "subject": c["subject"], "state": "open", "first_seen": now(), "last_seen": now(), "detail": jdumps(c["detail"])})
        self._notify(aid, rule, c)
        return "opened"

    def _notify(self, aid: str, rule: str, c: Condition) -> None:
        if RANK[c["severity"]] < RANK["high"]:
            return
        t = self.app.settings.default_tenant
        sec = getattr(self.app, "sec", None)
        if sec is not None:
            try:
                sec.monitor.raise_alert(t, f"ops_{rule}", "critical" if c["severity"] == "critical" else "high", None, {"subject": c["subject"], **c["detail"]}, fingerprint=f"ops-{rule}-{c['subject']}")
            except Exception:  # noqa: BLE001
                pass
        hub = getattr(self.app, "intg", None)
        if hub is not None:
            for u in self.db.query("SELECT id FROM users WHERE tenant_id=? AND role='admin' AND status='active' LIMIT 20", [t]):
                try:
                    hub.notify.send(t, u["id"], "in_app", subject=f"Operations alert: {rule}", body=f"{c['subject']}: {json.dumps(c['detail'], default=str)[:300]}", dedupe_key=f"ops-alert:{aid}")
                except Exception:  # noqa: BLE001
                    continue
        self.db.update("ops_alerts", {"notified_at": now()}, "id=?", [aid])

    # ------------------------------------------------------------------ people
    def list(self, state: str | None = "open", severity: str | None = None, limit: int = 100) -> list[dict]:
        if state and state not in ("open", "resolved", "acknowledged"):
            raise ValidationError("state must be open, acknowledged or resolved")
        sql, args = "SELECT * FROM ops_alerts WHERE 1=1", []
        if state == "acknowledged":
            sql += " AND state='open' AND acknowledged_at IS NOT NULL"
        elif state:
            sql += " AND state=?"
            args.append(state)
        if severity:
            sql += " AND severity=?"
            args.append(severity)
        rows = self.db.query(sql + " ORDER BY last_seen DESC LIMIT ?", args + [max(1, min(limit, 500))])
        for r in rows:
            r["detail"] = jloads(r["detail"], {})
            r["age_min"] = round((now() - r["first_seen"]) / 60)
        rows.sort(key=lambda r: (-RANK.get(r["severity"], 0), -r["last_seen"]))
        return rows

    def acknowledge(self, p: Principal, alert_id: str, note: str = "") -> dict:
        r = self.db.one("SELECT id, state FROM ops_alerts WHERE id=?", [alert_id])
        if not r:
            raise NotFound("alert not found")
        if r["state"] != "open":
            raise Conflict("this alert is already resolved")
        self.db.update("ops_alerts", {"acknowledged_by": p.user_id, "acknowledged_at": now()}, "id=?", [alert_id])
        self.app.audit.record("ops.alert.ack", actor=p.user_id, tenant_id=p.tenant_id, target=alert_id, detail={"note": note[:100]})
        return {"id": alert_id, "acknowledged_by": p.user_id}

    def summary(self) -> dict:
        open_ = self.list("open", limit=500)
        return {"open": len(open_), "by_severity": {s: sum(1 for a in open_ if a["severity"] == s) for s in SEVERITIES}, "unacknowledged": sum(1 for a in open_ if not a["acknowledged_at"]),
                "oldest_open_min": max((a["age_min"] for a in open_), default=0), "rules": [{"name": n, "description": d} for n, (d, _) in sorted(self.rules.items())]}
