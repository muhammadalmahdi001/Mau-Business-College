"""INTG024 Integration Failure Recovery.

Everything SILAS sends to another system goes through the **outbox**: the message is stored first, then delivered, so a portal outage loses nothing.  Delivery retries with exponential back-off and
jitter; an open circuit defers an item without using up an attempt; an item that fails its last attempt becomes a *dead letter* an operator can retry or discard; items stuck in ``sending`` after a
crash are recovered; identical items (same ``dedupe_key``) are only queued once.  ``degraded`` tells the rest of the platform which connectors are impaired so features can fall back to local data.
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ProviderError, ServiceUnavailable, SilasError, ValidationError
from .common import backoff_s, correlation_id


class Outbox:
    STUCK_S = 600

    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub
        self.handlers: dict[str, object] = {}

    def on(self, kind: str, fn) -> None:
        """fn(tenant_id, item, response_data) runs after a successful delivery of an item of ``kind``."""
        self.handlers[kind] = fn

    def enqueue(self, tenant_id: str, connector: str, kind: str, endpoint: str, payload: dict, *, dedupe_key: str | None = None, method: str = "POST", max_attempts: int = 6, delay_s: float = 0) -> dict:
        if method.upper() not in ("POST", "PUT", "PATCH", "DELETE"):
            raise ValidationError("outbox methods are POST, PUT, PATCH or DELETE")
        self.hub.registry._row(tenant_id, connector)
        if dedupe_key:
            ex = self.db.one("SELECT id, status FROM intg_outbox WHERE tenant_id=? AND dedupe_key=?", [tenant_id, dedupe_key])
            if ex:
                return {"id": ex["id"], "status": ex["status"], "duplicate": True}
        oid = new_id("obx")
        self.db.insert("intg_outbox", {"id": oid, "tenant_id": tenant_id, "connector": connector, "kind": kind, "endpoint": endpoint, "method": method.upper(), "payload": jdumps(payload), "dedupe_key": dedupe_key,
                                       "max_attempts": max_attempts, "next_attempt_at": now() + delay_s, "correlation_id": correlation_id(), "created_at": now()})
        return {"id": oid, "status": "pending", "duplicate": False}

    def process(self, tenant_id: str | None = None, *, limit: int = 50) -> dict:
        self.db.execute("UPDATE intg_outbox SET status='pending' WHERE status='sending' AND next_attempt_at<?", [now() - self.STUCK_S])
        sql, params = "SELECT * FROM intg_outbox WHERE status='pending' AND next_attempt_at<=?", [now()]
        if tenant_id:
            sql, params = sql + " AND tenant_id=?", params + [tenant_id]
        sent = failed = deferred = dead = 0
        for item in self.db.query(sql + " ORDER BY next_attempt_at LIMIT ?", params + [limit]):
            if not self.db.execute("UPDATE intg_outbox SET status='sending', next_attempt_at=? WHERE id=? AND status='pending'", [now(), item["id"]]):
                continue
            outcome = self._deliver(item)
            sent, failed, deferred, dead = sent + (outcome == "sent"), failed + (outcome == "failed"), deferred + (outcome == "deferred"), dead + (outcome == "dead")
        return {"sent": sent, "failed": failed, "deferred": deferred, "dead": dead}

    def _deliver(self, item: dict) -> str:
        t = item["tenant_id"]
        try:
            conn = self.hub.registry.client(t, item["connector"])
            resp = conn.request(item["method"], item["endpoint"], json_body=jloads(item["payload"], {}), operation=f"outbox.{item['kind']}", retries=0, correlation=item["correlation_id"], headers={"Idempotency-Key": item["id"]})
        except ServiceUnavailable as exc:
            if exc.detail.get("circuit") in ("open", "half_open"):
                self.db.update("intg_outbox", {"status": "pending", "next_attempt_at": now() + 60}, "id=?", [item["id"]])
                return "deferred"
            return self._fail(item, str(exc.message))
        except (ProviderError, NotFound) as exc:
            status = exc.detail.get("status") if isinstance(getattr(exc, "detail", None), dict) else None
            if status in (400, 401, 403, 404, 409, 410, 422):      # the receiver will not accept this however often it is retried
                return self._fail(item, str(exc.message), permanent=True)
            return self._fail(item, str(exc.message))
        self.db.update("intg_outbox", {"status": "sent", "sent_at": now(), "attempts": item["attempts"] + 1, "last_error": None}, "id=?", [item["id"]])
        fn = self.handlers.get(item["kind"])
        if fn:
            try:
                fn(t, item, resp.data)
            except Exception as exc:  # noqa: BLE001 - the item was delivered; a handler problem is recorded, not retried
                self.hub.audit.record(t, system=item["connector"], direction="internal", operation=f"outbox.handler.{item['kind']}", ok=False, note=str(exc)[:150])
        return "sent"

    def _fail(self, item: dict, error: str, permanent: bool = False) -> str:
        attempts = item["attempts"] + 1
        if permanent or attempts >= item["max_attempts"]:
            self.db.update("intg_outbox", {"status": "dead", "attempts": attempts, "last_error": error[:300]}, "id=?", [item["id"]])
            self.app.audit.record("intg.outbox.dead", tenant_id=item["tenant_id"], target=item["id"], outcome="failed", detail={"kind": item["kind"], "error": error[:120]})
            if getattr(self.app, "sec", None) and item["kind"] != "report":
                self.app.sec.monitor.raise_alert(item["tenant_id"], "integration_dead_letter", "medium", item["connector"], {"kind": item["kind"], "error": error[:120]}, fingerprint=f"dead:{item['connector']}:{item['kind']}")
            return "dead"
        self.db.update("intg_outbox", {"status": "pending", "attempts": attempts, "last_error": error[:300], "next_attempt_at": now() + backoff_s(attempts, base=30, cap=3600)}, "id=?", [item["id"]])
        return "failed"

    # ---------------------------------------------------------------- operator tools
    def list(self, tenant_id: str, *, status: str | None = None, connector: str | None = None, limit: int = 100) -> list[dict]:
        sql, params = "SELECT id, connector, kind, endpoint, method, status, attempts, max_attempts, next_attempt_at, last_error, created_at, sent_at FROM intg_outbox WHERE tenant_id=?", [tenant_id]
        for col, v in (("status", status), ("connector", connector)):
            if v:
                sql, params = sql + f" AND {col}=?", params + [v]
        return self.db.query(sql + " ORDER BY created_at DESC LIMIT ?", params + [min(limit, 500)])

    def get(self, tenant_id: str, oid: str) -> dict:
        r = self.db.one("SELECT * FROM intg_outbox WHERE id=? AND tenant_id=?", [oid, tenant_id])
        if not r:
            raise NotFound("outbox item not found")
        return {**r, "payload": jloads(r["payload"], {})}

    def retry(self, p: Principal, oid: str) -> dict:
        r = self.get(p.tenant_id, oid)
        if r["status"] not in ("dead", "failed", "pending"):
            raise Conflict(f"item is {r['status']}")
        self.db.update("intg_outbox", {"status": "pending", "attempts": 0, "next_attempt_at": now(), "last_error": None}, "id=?", [oid])
        self.app.audit.record("intg.outbox.retry", actor=p.user_id, tenant_id=p.tenant_id, target=oid)
        return {"id": oid, "status": "pending"}

    def retry_dead(self, p: Principal, connector: str | None = None) -> dict:
        n = self.db.execute("UPDATE intg_outbox SET status='pending', attempts=0, next_attempt_at=?, last_error=NULL WHERE tenant_id=? AND status='dead'" + (" AND connector=?" if connector else ""), [now(), p.tenant_id] + ([connector] if connector else []))
        self.app.audit.record("intg.outbox.retry_dead", actor=p.user_id, tenant_id=p.tenant_id, detail={"count": n})
        return {"requeued": n}

    def discard(self, p: Principal, oid: str, reason: str) -> dict:
        if len(reason.strip()) < 5:
            raise ValidationError("say why the item is discarded")
        r = self.get(p.tenant_id, oid)
        if r["status"] == "sent":
            raise Conflict("the item was already delivered")
        self.db.update("intg_outbox", {"status": "discarded", "last_error": f"discarded: {reason[:200]}"}, "id=?", [oid])
        self.app.audit.record("intg.outbox.discard", actor=p.user_id, tenant_id=p.tenant_id, target=oid, detail={"reason": reason[:100]})
        return {"id": oid, "status": "discarded"}

    def stats(self, tenant_id: str) -> dict:
        rows = self.db.query("SELECT connector, status, COUNT(*) n FROM intg_outbox WHERE tenant_id=? GROUP BY connector, status", [tenant_id])
        oldest = self.db.scalar("SELECT MIN(created_at) FROM intg_outbox WHERE tenant_id=? AND status='pending'", [tenant_id])
        by: dict = {}
        for r in rows:
            by.setdefault(r["connector"], {})[r["status"]] = r["n"]
        return {"by_connector": by, "oldest_pending_age_s": round(now() - oldest) if oldest else 0, "dead": sum(c.get("dead", 0) for c in by.values())}

    def degraded(self, tenant_id: str) -> dict:
        """Which connectors are impaired right now: open circuit, recent failures or a growing backlog.  Features use this to fall back to local data."""
        out = []
        for c in self.hub.registry.list(tenant_id):
            backlog = self.db.scalar("SELECT COUNT(*) FROM intg_outbox WHERE tenant_id=? AND connector=? AND status='pending'", [tenant_id, c["name"]], default=0)
            dead = self.db.scalar("SELECT COUNT(*) FROM intg_outbox WHERE tenant_id=? AND connector=? AND status='dead'", [tenant_id, c["name"]], default=0)
            reasons = [r for r, bad in (("circuit open", c["circuit"] != "closed"), ("last call failed", c["status"] == "down"), ("backlog over 100", backlog > 100), ("dead letters waiting", dead > 0)) if bad]
            if reasons:
                out.append({"connector": c["name"], "reasons": reasons, "backlog": backlog, "dead_letters": dead, "fallback": "SILAS keeps working from its own approved records and the last synced data."})
        return {"degraded": bool(out), "connectors": out}

    def recover(self, tenant_id: str) -> dict:
        """Run after an outage: probe each impaired connector; for those that answer, close their circuit and flush the backlog."""
        res = {}
        for d in self.degraded(tenant_id)["connectors"]:
            conn = self.hub.registry.client(tenant_id, d["connector"])
            conn.breaker.success()
            ping = conn.ping()
            res[d["connector"]] = {"ping": ping, "flushed": self.process(tenant_id, limit=200) if ping["ok"] else None}
        return {"recovered": res}
