"""INTG025 Cross-System Audit Logging.

Every exchange with another system - an outbound call, an inbound webhook, a sync run, a token issued to a portal service - is written to a hash-chained log with a correlation id that follows the
request across both systems.  The log stores *what* happened (system, direction, operation, endpoint, status, timing, payload fingerprint and a field-name summary), never payload values.
"""
from __future__ import annotations

import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import sha256_hex
from ..errors import ValidationError
from ..sec.common import csv_rows
from .common import canonical, summarise_payload


class CrossSystemAudit:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def record(self, tenant_id: str, *, system: str, direction: str, operation: str, endpoint: str = "", status_code: int | None = None, ok: bool = True, latency_ms: float | None = None,
               request=None, response=None, correlation_id: str | None = None, actor: str | None = None, note: str = "") -> int:
        if direction not in ("outbound", "inbound", "internal"):
            raise ValidationError("direction must be outbound, inbound or internal")
        prev = self.db.scalar("SELECT hash FROM intg_audit WHERE tenant_id=? ORDER BY id DESC LIMIT 1", [tenant_id], default="")
        t = now()
        req_sha = sha256_hex(canonical(request))[:24] if request is not None else None
        resp_sha = sha256_hex(canonical(response))[:24] if response is not None else None
        summary = (note or "")[:200] or summarise_payload(response if response is not None else request) if (request is not None or response is not None or note) else ""
        h = sha256_hex(canonical([prev, tenant_id, system, direction, operation, endpoint, status_code, int(ok), req_sha, resp_sha, correlation_id, actor, round(t, 6)]))
        return self.db.insert("intg_audit", {"tenant_id": tenant_id, "correlation_id": correlation_id, "system": system, "direction": direction, "operation": operation, "endpoint": endpoint[:200], "status_code": status_code,
                                             "ok": int(ok), "latency_ms": round(latency_ms, 2) if latency_ms is not None else None, "req_sha": req_sha, "resp_sha": resp_sha, "summary": summary, "actor": actor, "prev_hash": prev, "hash": h, "created_at": t})

    def search(self, tenant_id: str, *, system: str | None = None, direction: str | None = None, ok: bool | None = None, correlation_id: str | None = None, since: float | None = None, limit: int = 100) -> list[dict]:
        sql, params = "SELECT id, correlation_id, system, direction, operation, endpoint, status_code, ok, latency_ms, req_sha, resp_sha, summary, actor, created_at FROM intg_audit WHERE tenant_id=?", [tenant_id]
        for col, v in (("system", system), ("direction", direction), ("correlation_id", correlation_id)):
            if v:
                sql, params = sql + f" AND {col}=?", params + [v]
        if ok is not None:
            sql, params = sql + " AND ok=?", params + [int(ok)]
        if since:
            sql, params = sql + " AND created_at>=?", params + [since]
        return self.db.query(sql + " ORDER BY id DESC LIMIT ?", params + [min(limit, 1000)])

    def trace(self, tenant_id: str, correlation_id: str) -> dict:
        rows = list(reversed(self.search(tenant_id, correlation_id=correlation_id, limit=200)))
        return {"correlation_id": correlation_id, "steps": rows, "ok": all(r["ok"] for r in rows) if rows else None, "span_ms": round(sum(r["latency_ms"] or 0 for r in rows), 1)}

    def verify(self, tenant_id: str) -> dict:
        prev, n = "", 0
        for r in self.db.query("SELECT * FROM intg_audit WHERE tenant_id=? ORDER BY id", [tenant_id]):
            h = sha256_hex(canonical([r["prev_hash"], tenant_id, r["system"], r["direction"], r["operation"], r["endpoint"] if len(r["endpoint"] or "") < 200 else r["endpoint"], r["status_code"], r["ok"], r["req_sha"], r["resp_sha"],
                                      r["correlation_id"], r["actor"], round(r["created_at"], 6)]))
            if r["prev_hash"] != prev or r["hash"] != h:
                return {"ok": False, "broken_at": r["id"], "checked": n}
            prev, n = r["hash"], n + 1
        return {"ok": True, "checked": n}

    def stats(self, tenant_id: str, hours: int = 24) -> dict:
        rows = self.db.query("SELECT system, direction, COUNT(*) n, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) failed, AVG(latency_ms) avg_ms, MAX(latency_ms) max_ms FROM intg_audit WHERE tenant_id=? AND created_at>=? GROUP BY system, direction",
                             [tenant_id, now() - hours * 3600])
        return {"hours": hours, "by_system": [{**r, "avg_ms": round(r["avg_ms"] or 0, 1), "failed": r["failed"] or 0, "error_rate": round((r["failed"] or 0) / r["n"], 3)} for r in rows]}

    def export_csv(self, tenant_id: str, **filters) -> bytes:
        rows = self.search(tenant_id, **filters)
        return csv_rows(["id", "time", "correlation", "system", "direction", "operation", "endpoint", "status", "ok", "ms", "summary"],
                        [[r["id"], time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(r["created_at"])), r["correlation_id"], r["system"], r["direction"], r["operation"], r["endpoint"], r["status_code"], r["ok"], r["latency_ms"], r["summary"]] for r in rows])
