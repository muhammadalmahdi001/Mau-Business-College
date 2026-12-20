"""ADM001 SILAS Administration Dashboard, ADM012 AI Usage Dashboard, ADM013 AI Cost Dashboard, ADM014 AI Performance Dashboard, ADM015 AI Error Dashboard,
ADM016 AI Service Health Dashboard, ADM017 AI Audit Dashboard.

Every figure is computed from tables the platform already keeps (usage meter, model calls, exceptions, health checks, audit log).  Nothing here stores new data except the status of an
exception someone has looked at.  Names, questions and message text never appear: dashboards show counts, rates, durations and costs.
"""
from __future__ import annotations

from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import bounded, day_key, fill_days, hour_key, percentile, ratio, since, is_operator, require_operator


class Dashboards:
    def __init__(self, app):
        self.app = app
        self.db = app.db

    # ------------------------------------------------------------------ ADM001
    def overview(self, tenant_id: str) -> dict:
        t = now()
        users = self.db.query("SELECT role, status, COUNT(*) n FROM users WHERE tenant_id=? GROUP BY role, status", [tenant_id])
        active_today = self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND last_seen>=?", [tenant_id, since(hours=24)], default=0)
        calls = self.db.one("SELECT COUNT(*) n, SUM(ok) ok, SUM(cost) cost FROM model_calls WHERE tenant_id=? AND created_at>=?", [tenant_id, since(hours=24)]) or {}
        modules = self.app.adm.modules.summary(tenant_id) if getattr(self.app, "adm", None) else {}
        pending = {
            "records": self.db.scalar("SELECT COUNT(*) FROM ins_record_versions v JOIN ins_records r ON r.id=v.record_id WHERE r.tenant_id=? AND v.status='pending'", [tenant_id], default=0),
            "documents": self.db.scalar("SELECT COUNT(*) FROM documents WHERE tenant_id=? AND approval_state='pending'", [tenant_id], default=0),
            "oversight": self.db.scalar("SELECT COUNT(*) FROM sec_oversight_items WHERE tenant_id=? AND status='pending'", [tenant_id], default=0),
            "erasure_requests": self.db.scalar("SELECT COUNT(*) FROM sec_deletions WHERE tenant_id=? AND status='requested'", [tenant_id], default=0),
            "moderation": self.db.scalar("SELECT COUNT(*) FROM adm_moderation WHERE tenant_id=? AND status='open'", [tenant_id], default=0),
        }
        health = self.service_health(tenant_id)
        security = self.app.sec.monitor.dashboard(tenant_id) if getattr(self.app, "sec", None) else {}
        return {
            "generated_at": t,
            "people": {"total": sum(r["n"] for r in users), "active_last_24h": active_today, "by_role": self._by(users, "role"), "inactive": sum(r["n"] for r in users if r["status"] != "active")},
            "ai_last_24h": {"calls": calls.get("n") or 0, "success_rate": ratio(calls.get("ok") or 0, calls.get("n") or 0), "cost": round(calls.get("cost") or 0, 4)},
            "modules": modules,
            "awaiting_decision": pending,
            "awaiting_total": sum(pending.values()),
            "health": {"overall": health["overall"], "unhealthy": [s["service"] for s in health["services"] if s["status"] != "healthy"]},
            "security": {"posture": security.get("posture"), "open_alerts": security.get("open_total", 0)},
            "maintenance": self.app.adm.maintenance.current(tenant_id) if getattr(self.app, "adm", None) else None,
            "attention": self._attention(pending, health, security),
        }

    @staticmethod
    def _by(rows: list[dict], key: str) -> dict:
        out: Counter = Counter()
        for row in rows:
            out[row[key]] += row["n"]
        return dict(out)

    @staticmethod
    def _attention(pending: dict, health: dict, security: dict) -> list[str]:
        items = []
        if health["overall"] != "healthy":
            items.append(f"Service health is {health['overall']}")
        if security.get("posture") == "attention":
            items.append("Security alerts need attention")
        if pending.get("erasure_requests"):
            items.append(f"{pending['erasure_requests']} erasure request(s) are waiting for a decision")
        if pending.get("records", 0) > 10:
            items.append(f"{pending['records']} record changes are waiting for approval")
        if pending.get("moderation"):
            items.append(f"{pending['moderation']} reported conversation(s) to review")
        return items

    # ------------------------------------------------------------------ ADM012
    def usage(self, tenant_id: str, days: int = 7) -> dict:
        days = bounded(days, 1, 90)
        start = since(days=days)
        rows = self.db.query("SELECT metric, user_id, created_at, quantity FROM usage_meter WHERE tenant_id=? AND created_at>=?", [tenant_id, start])
        by_module: Counter = Counter()
        by_day: Counter = Counter()
        by_hour: Counter = Counter()
        per_user: Counter = Counter()
        for r in rows:
            by_module[r["metric"].split(".")[0]] += 1
            by_day[day_key(r["created_at"])] += 1
            by_hour[hour_key(r["created_at"])[-5:]] += 1
            if r["user_id"]:
                per_user[r["user_id"]] += 1
        roles = {r["id"]: r["role"] for r in self.db.query("SELECT id, role FROM users WHERE tenant_id=?", [tenant_id])}
        by_role: Counter = Counter()
        for uid, n in per_user.items():
            by_role[roles.get(uid, "unknown")] += n
        tokens = self.db.one("SELECT SUM(tokens_in) tin, SUM(tokens_out) tout, COUNT(*) calls FROM model_calls WHERE tenant_id=? AND created_at>=?", [tenant_id, start]) or {}
        conversations = self.db.scalar("SELECT COUNT(*) FROM conversations WHERE tenant_id=? AND created_at>=?", [tenant_id, start], default=0)
        return {
            "days": days, "requests": len(rows), "active_people": len(per_user), "conversations_started": conversations,
            "by_module": dict(by_module.most_common()), "by_role": dict(by_role.most_common()),
            "daily": fill_days(dict(by_day), days), "busiest_hours": dict(Counter(dict(by_hour)).most_common(5)),
            "tokens": {"in": int(tokens.get("tin") or 0), "out": int(tokens.get("tout") or 0), "model_calls": tokens.get("calls") or 0},
            "average_requests_per_active_person": round(len(rows) / len(per_user), 1) if per_user else 0,
            "heaviest_users_share": ratio(sum(n for _, n in per_user.most_common(max(1, len(per_user) // 10))), len(rows)),
        }

    # ------------------------------------------------------------------ ADM013
    def cost(self, tenant_id: str, days: int = 30) -> dict:
        days = bounded(days, 1, 365)
        start = since(days=days)
        rows = self.db.query("SELECT model_id, provider_id, task, user_id, cost, tokens_in, tokens_out, created_at FROM model_calls WHERE tenant_id=? AND created_at>=?", [tenant_id, start])
        names = {m["id"]: m["model_name"] for m in self.db.query("SELECT id, model_name FROM models WHERE tenant_id=?", [tenant_id])}
        providers = {p["id"]: p["name"] for p in self.db.query("SELECT id, name FROM model_providers WHERE tenant_id=?", [tenant_id])}
        total = sum(r["cost"] or 0 for r in rows)
        groups: dict[str, dict[str, float]] = {"model": defaultdict(float), "provider": defaultdict(float), "task": defaultdict(float)}
        daily: dict[str, float] = defaultdict(float)
        per_user: dict[str, float] = defaultdict(float)
        for r in rows:
            c = r["cost"] or 0
            groups["model"][names.get(r["model_id"], r["model_id"] or "unknown")] += c
            groups["provider"][providers.get(r["provider_id"], r["provider_id"] or "unknown")] += c
            groups["task"][r["task"] or "unknown"] += c
            daily[day_key(r["created_at"])] += c
            if r["user_id"]:
                per_user[r["user_id"]] += c
        budget = self.app.config.get("models.monthly_budget", tenant_id, None)
        month_start = since(days=30)
        spent_30 = sum(r["cost"] or 0 for r in rows if r["created_at"] >= month_start)
        burn = spent_30 / 30
        projection = {"budget": budget, "spent_30d": round(spent_30, 4), "daily_burn": round(burn, 4), "projected_month": round(burn * 30, 4)}
        if budget:
            projection["percent_used"] = round(100 * spent_30 / budget, 1)
            projection["days_until_exhausted"] = round((budget - spent_30) / burn, 1) if burn > 0 and spent_30 < budget else (0 if spent_30 >= budget else None)
        tokens = sum((r["tokens_in"] or 0) + (r["tokens_out"] or 0) for r in rows)
        return {
            "days": days, "total_cost": round(total, 4), "calls": len(rows), "cost_per_call": round(total / len(rows), 6) if rows else 0,
            "cost_per_1k_tokens": round(1000 * total / tokens, 6) if tokens else None,
            "by_model": {k: round(v, 4) for k, v in sorted(groups["model"].items(), key=lambda x: -x[1])},
            "by_provider": {k: round(v, 4) for k, v in sorted(groups["provider"].items(), key=lambda x: -x[1])},
            "by_task": {k: round(v, 4) for k, v in sorted(groups["task"].items(), key=lambda x: -x[1])},
            "daily": fill_days({k: round(v, 4) for k, v in daily.items()}, min(days, 90)), "budget": projection,
            "top_spenders_share": ratio(sum(sorted(per_user.values(), reverse=True)[:max(1, len(per_user) // 10)]), total) if per_user else None,
            "free_calls": sum(1 for r in rows if not r["cost"]),
        }

    # ------------------------------------------------------------------ ADM014
    def performance(self, tenant_id: str, hours: int = 24) -> dict:
        hours = bounded(hours, 1, 24 * 14)
        start = since(hours=hours)
        rows = self.db.query("SELECT model_id, task, latency_ms, ttft_ms, tokens_out, ok, created_at FROM model_calls WHERE tenant_id=? AND created_at>=?", [tenant_id, start])
        names = {m["id"]: m["model_name"] for m in self.db.query("SELECT id, model_name FROM models WHERE tenant_id=?", [tenant_id])}
        by_model: dict[str, list[dict]] = defaultdict(list)
        for r in rows:
            by_model[names.get(r["model_id"], r["model_id"] or "unknown")].append(r)
        models = []
        for name, calls in by_model.items():
            good = [c for c in calls if c["ok"]]
            lat = [c["latency_ms"] for c in good if c["latency_ms"] is not None]
            ttft = [c["ttft_ms"] for c in good if c["ttft_ms"] is not None]
            speeds = [c["tokens_out"] / (c["latency_ms"] / 1000) for c in good if c["latency_ms"] and c["tokens_out"]]
            models.append({"model": name, "calls": len(calls), "success_rate": ratio(len(good), len(calls)), "p50_ms": percentile(lat, 50), "p95_ms": percentile(lat, 95), "p99_ms": percentile(lat, 99),
                           "ttft_p50_ms": percentile(ttft, 50), "tokens_per_second": round(sum(speeds) / len(speeds), 1) if speeds else None})
        by_hour: dict[str, list[float]] = defaultdict(list)
        for r in rows:
            if r["ok"] and r["latency_ms"] is not None:
                by_hour[hour_key(r["created_at"])].append(r["latency_ms"])
        slo = float(self.app.config.get("adm.latency_slo_p95_ms", tenant_id, 8000))
        all_lat = [r["latency_ms"] for r in rows if r["ok"] and r["latency_ms"] is not None]
        return {
            "hours": hours, "calls": len(rows), "models": sorted(models, key=lambda m: -m["calls"]),
            "overall": {"p50_ms": percentile(all_lat, 50), "p95_ms": percentile(all_lat, 95), "p99_ms": percentile(all_lat, 99), "slo_p95_ms": slo, "slo_met": (percentile(all_lat, 95) or 0) <= slo},
            "hourly_p95": [{"hour": h, "p95_ms": percentile(v, 95), "calls": len(v)} for h, v in sorted(by_hour.items())],
            "slowest": sorted(({"model": names.get(r["model_id"], r["model_id"]), "task": r["task"], "latency_ms": round(r["latency_ms"], 1)} for r in rows if r["ok"] and r["latency_ms"]), key=lambda x: -x["latency_ms"])[:5],
        }

    # ------------------------------------------------------------------ ADM015
    def errors(self, tenant_id: str, hours: int = 24) -> dict:
        hours = bounded(hours, 1, 24 * 30)
        start = since(hours=hours)
        failed = self.db.query("SELECT model_id, task, error, created_at FROM model_calls WHERE tenant_id=? AND ok=0 AND created_at>=?", [tenant_id, start])
        total = self.db.scalar("SELECT COUNT(*) FROM model_calls WHERE tenant_id=? AND created_at>=?", [tenant_id, start], default=0)
        names = {m["id"]: m["model_name"] for m in self.db.query("SELECT id, model_name FROM models WHERE tenant_id=?", [tenant_id])}
        by_error: Counter = Counter()
        by_model: Counter = Counter()
        for r in failed:
            by_error[(r["error"] or "unknown")[:100]] += 1
            by_model[names.get(r["model_id"], r["model_id"] or "unknown")] += 1
        op = is_operator(self.app, tenant_id)             # exceptions and jobs belong to the whole installation, not to one college
        exceptions = self.db.query("SELECT id, fingerprint, type, message, count, first_seen, last_seen, status FROM exceptions WHERE last_seen>=? ORDER BY count DESC LIMIT 25", [start]) if op else []
        denied = self.db.scalar("SELECT COUNT(*) FROM audit_log WHERE tenant_id=? AND outcome='denied' AND created_at>=?", [tenant_id, start], default=0)
        failed_jobs = self.db.query("SELECT kind, COUNT(*) n FROM jobs WHERE status='failed' AND run_at>=? GROUP BY kind ORDER BY n DESC", [start]) if op else []
        return {
            "hours": hours, "model_calls": total, "model_errors": len(failed), "model_error_rate": ratio(len(failed), total),
            "top_model_errors": dict(by_error.most_common(8)), "errors_by_model": dict(by_model.most_common()),
            "exceptions": exceptions, "open_exceptions": sum(1 for e in exceptions if e["status"] == "open"), "denied_requests": denied, "failed_jobs": failed_jobs,
        }

    def set_exception_status(self, p: Principal, exception_id: int, status: str, note: str = "") -> dict:
        if status not in ("open", "acknowledged", "resolved", "ignored"):
            raise ValidationError("status must be open, acknowledged, resolved or ignored")
        require_operator(self.app, p.tenant_id, "exception handling")
        row = self.db.one("SELECT id, fingerprint FROM exceptions WHERE id=?", [exception_id])
        if not row:
            raise NotFound("exception not found")
        self.db.update("exceptions", {"status": status}, "id=?", [exception_id])
        self.app.audit.record("adm.exception.status", actor=p.user_id, tenant_id=p.tenant_id, target=str(exception_id), detail={"status": status, "note": note[:200]})
        return {"id": exception_id, "status": status}

    # ------------------------------------------------------------------ ADM016
    def service_health(self, tenant_id: str) -> dict:
        if not is_operator(self.app, tenant_id):
            return {"overall": "n/a", "services": [], "queue": {}, "scheduled_tasks": 0, "late_tasks": [], "failed_last_run": [], "note": "service health describes the whole installation and is shown to the platform operator only"}
        latest = self.db.query(
            "SELECT h.service, h.status, h.latency_ms, h.detail, h.checked_at FROM health_checks h "
            "JOIN (SELECT service, MAX(id) mid FROM health_checks GROUP BY service) m ON m.mid=h.id ORDER BY h.service"
        )
        services = []
        for row in latest:
            uptime = self.app.health.uptime_ratio(row["service"], 86400) if getattr(self.app, "health", None) else None
            services.append({"service": row["service"], "status": row["status"], "latency_ms": row["latency_ms"], "checked_ago_s": round(now() - row["checked_at"]), "uptime_24h": uptime})
        queue = self.db.query("SELECT status, COUNT(*) n FROM jobs GROUP BY status")
        tasks = self.db.query("SELECT name, enabled, last_run, last_status, next_run FROM scheduled_tasks ORDER BY name")
        late = [t["name"] for t in tasks if t["enabled"] and t["next_run"] and t["next_run"] < now() - 600]
        bad = [s for s in services if s["status"] not in ("healthy", "ok")]
        overall = "down" if any(s["status"] in ("down", "unhealthy") for s in services) else "degraded" if bad or late else "healthy" if services else "unknown"
        return {"overall": overall, "services": services, "queue": {r["status"]: r["n"] for r in queue}, "scheduled_tasks": len(tasks), "late_tasks": late,
                "failed_last_run": [t["name"] for t in tasks if t["last_status"] and str(t["last_status"]).startswith(("error", "failed"))]}

    # ------------------------------------------------------------------ ADM017
    def audit(self, tenant_id: str, days: int = 7) -> dict:
        days = bounded(days, 1, 90)
        start = since(days=days)
        rows = self.db.query("SELECT actor, action, outcome, created_at FROM audit_log WHERE (tenant_id=? OR tenant_id IS NULL) AND created_at>=?", [tenant_id, start])
        by_area: Counter = Counter()
        by_outcome: Counter = Counter()
        by_day: Counter = Counter()
        actors: Counter = Counter()
        privileged = 0
        for r in rows:
            by_area[r["action"].split(".")[0]] += 1
            by_outcome[r["outcome"]] += 1
            by_day[day_key(r["created_at"])] += 1
            if r["actor"]:
                actors[r["actor"]] += 1
            if r["action"].startswith(("sec.", "adm.", "platform.", "intg.connector", "models.")) and r["outcome"] == "ok":
                privileged += 1
        chain = self.app.audit.verify_chain()
        sensitive = self.db.query(
            "SELECT action, COUNT(*) n FROM audit_log WHERE tenant_id=? AND created_at>=? AND (action LIKE 'privacy.%' OR action LIKE 'sec.prompt.%' OR action LIKE 'sec.secret.%' OR action LIKE 'intg.record.read_other') GROUP BY action ORDER BY n DESC",
            [tenant_id, start])
        return {"days": days, "events": len(rows), "by_area": dict(by_area.most_common()), "by_outcome": dict(by_outcome), "daily": fill_days(dict(by_day), days),
                "privileged_actions": privileged, "most_active_actors": [{"actor": a, "events": n} for a, n in actors.most_common(5)], "sensitive_access": sensitive,
                "chain": chain, "denied_share": ratio(by_outcome.get("denied", 0), len(rows))}
