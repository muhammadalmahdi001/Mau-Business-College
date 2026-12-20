"""INTG020 Integration Health Monitoring.

Probes every enabled connector, keeps the history, and turns it into the figures an operator needs: current state, uptime and latency percentiles over 24 hours and 7 days, circuit state, outbox
backlog, age of the last successful sync, and whether the service-level objectives (config ``intg.slo_uptime_pct``, ``intg.slo_p95_ms``) are met.  Three consecutive failed probes raise a
security-monitor alert (de-duplicated); the alert is resolved automatically when the connector recovers.
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound


def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    s = sorted(values)
    return round(s[min(len(s) - 1, int(round(pct / 100 * (len(s) - 1))))], 1)


class HealthMonitor:
    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub

    def check(self, tenant_id: str, name: str) -> dict:
        conn = self.hub.registry.client(tenant_id, name) if self.db.one("SELECT enabled FROM intg_connectors WHERE tenant_id=? AND name=?", [tenant_id, name]) else None
        if conn is None:
            raise NotFound(f"connector '{name}' is not configured")
        res = conn.ping()
        self.db.insert("intg_health", {"tenant_id": tenant_id, "connector": name, "ok": int(res["ok"]), "latency_ms": res.get("latency_ms"), "detail": (res.get("error") or "")[:200], "checked_at": now()})
        self.hub.registry.mark(tenant_id, name, res["ok"], res.get("error", ""))
        recent = [r["ok"] for r in self.db.query("SELECT ok FROM intg_health WHERE tenant_id=? AND connector=? ORDER BY id DESC LIMIT 3", [tenant_id, name])]
        if len(recent) == 3 and not any(recent) and getattr(self.app, "sec", None):
            self.app.sec.monitor.raise_alert(tenant_id, "integration_down", "high", name, {"consecutive_failures": 3, "last_error": res.get("error", "")}, fingerprint=f"intg_down:{name}")
        elif res["ok"] and getattr(self.app, "sec", None):
            self.db.execute("UPDATE sec_alerts SET status='resolved', handled_by='system:intg', handled_at=?, note='connector recovered' WHERE tenant_id=? AND fingerprint=? AND status IN ('open','acknowledged')", [now(), tenant_id, f"intg_down:{name}"])
        return {"connector": name, **res}

    def check_all(self, tenant_id: str) -> dict:
        out = []
        for c in self.hub.registry.list(tenant_id):
            if c["enabled"]:
                out.append(self.check(tenant_id, c["name"]))
        return {"checked": len(out), "results": out, "purged": self.db.execute("DELETE FROM intg_health WHERE checked_at<?", [now() - 30 * 86400])}

    def _window(self, tenant_id: str, name: str, seconds: int) -> dict:
        rows = self.db.query("SELECT ok, latency_ms FROM intg_health WHERE tenant_id=? AND connector=? AND checked_at>=?", [tenant_id, name, now() - seconds])
        ok = [r for r in rows if r["ok"]]
        lat = [r["latency_ms"] for r in ok if r["latency_ms"] is not None]
        return {"probes": len(rows), "uptime_pct": round(100 * len(ok) / len(rows), 2) if rows else None, "p50_ms": percentile(lat, 50), "p95_ms": percentile(lat, 95)}

    def summary(self, tenant_id: str) -> dict:
        slo_up = float(self.app.config.get("intg.slo_uptime_pct", tenant_id, 99.0))
        slo_ms = float(self.app.config.get("intg.slo_p95_ms", tenant_id, 2000))
        conns = []
        for c in self.hub.registry.list(tenant_id):
            d24, d7 = self._window(tenant_id, c["name"], 86400), self._window(tenant_id, c["name"], 7 * 86400)
            backlog = self.db.scalar("SELECT COUNT(*) FROM intg_outbox WHERE tenant_id=? AND connector=? AND status IN ('pending','failed')", [tenant_id, c["name"]], default=0)
            last_sync = self.db.scalar("SELECT MAX(started_at) FROM intg_runs WHERE tenant_id=? AND connector=? AND mode='apply' AND status LIKE 'completed%'", [tenant_id, c["name"]])
            slo_ok = (d24["uptime_pct"] is None or d24["uptime_pct"] >= slo_up) and (d24["p95_ms"] is None or d24["p95_ms"] <= slo_ms)
            conns.append({"name": c["name"], "kind": c["kind"], "enabled": c["enabled"], "state": c["status"], "circuit": c["circuit"], "last_ok_at": c["last_ok_at"], "last_error": c["last_error"], "last24h": d24, "last7d": d7,
                          "outbox_backlog": backlog, "last_sync_age_h": round((now() - last_sync) / 3600, 1) if last_sync else None, "slo_met": slo_ok})
        worst = "down" if any(c["state"] == "down" and c["enabled"] for c in conns) else "degraded" if any(not c["slo_met"] or c["circuit"] != "closed" for c in conns) else "healthy" if conns else "not_configured"
        return {"overall": worst, "slo": {"uptime_pct": slo_up, "p95_ms": slo_ms}, "connectors": conns, "degraded": self.hub.outbox.degraded(tenant_id)}

    def history(self, tenant_id: str, name: str, hours: int = 24, limit: int = 300) -> list[dict]:
        return self.db.query("SELECT ok, latency_ms, detail, checked_at FROM intg_health WHERE tenant_id=? AND connector=? AND checked_at>=? ORDER BY checked_at DESC LIMIT ?", [tenant_id, name, now() - hours * 3600, limit])
