"""INTG023 Webhook Processing.

The portal and LMS tell SILAS about changes the moment they happen.  Each delivery is: authenticated (signature over timestamp, nonce and body - INTG021), recorded exactly once (the sender's event id
is the idempotency key, so a retry is acknowledged without being applied twice), routed by event type to the same code the scheduled syncs use, and retried if processing fails (up to five times,
then dead-lettered).  Unknown event types are stored as ``ignored`` so a new portal feature never breaks SILAS.  Events older than what SILAS already holds are ignored as stale.
"""
from __future__ import annotations

import json

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import AuthError, Conflict, NotFound, SilasError, ValidationError
from .common import insert_once, pick, to_ts
from .sync import SYSTEM

ROUTES = {"user.created": "users", "user.updated": "users", "user.deactivated": "users", "student.updated": "student_profiles", "enrolment.changed": "student_profiles", "trainer.updated": "trainer_profiles",
          "staff.updated": "staff_profiles", "role.changed": "roles", "course.updated": "courses", "programme.updated": "programmes", "calendar.updated": "calendar", "timetable.updated": "timetable",
          "ticket.updated": "ticket", "session.ended": "logout", "user.logout": "logout", "notification.receipt": "receipt"}
MAX_ATTEMPTS = 5


class Webhooks:
    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub

    def receive(self, tenant_id: str, connector: str, headers: dict, body: bytes, path: str = "") -> dict:
        self.hub.signing.verify(tenant_id, connector, "POST", path or f"/intg/webhooks/{connector}", body, headers)
        try:
            evt = json.loads(body or b"{}")
        except ValueError:
            raise ValidationError("body is not JSON") from None
        if not isinstance(evt, dict):
            raise ValidationError("body must be a JSON object")
        etype, eid = str(evt.get("type") or evt.get("event") or ""), str(evt.get("id") or evt.get("event_id") or "")
        if not etype or not eid:
            raise ValidationError("event needs 'type' and 'id'")
        data = evt.get("data") if isinstance(evt.get("data"), dict) else {}
        version = self.hub.versions.negotiate(headers)
        self.hub.versions.track(tenant_id, version, connector, f"webhook:{etype}")
        wid = new_id("whk")
        status = "received" if etype in ROUTES else "ignored"
        if not insert_once(self.db, "intg_webhooks", {"id": wid, "tenant_id": tenant_id, "source": connector, "event_type": etype, "event_id": eid, "signature_ok": 1, "status": status, "payload": jdumps({"data": data, "occurred_at": evt.get("occurred_at"), "version": version}),
                                                "received_at": now()}):
            self.hub.audit.record(tenant_id, system=connector, direction="inbound", operation=f"webhook.{etype}", ok=True, note="duplicate delivery acknowledged")
            return {"received": True, "duplicate": True, "event_id": eid}
        self.hub.audit.record(tenant_id, system=connector, direction="inbound", operation=f"webhook.{etype}", ok=True, request=data)
        if status == "ignored":
            return {"received": True, "ignored": True, "event_id": eid, "reason": "event type is not handled"}
        return {"received": True, "event_id": eid, **self.process(tenant_id, wid)}

    def process(self, tenant_id: str, wid: str) -> dict:
        row = self.db.one("SELECT * FROM intg_webhooks WHERE id=? AND tenant_id=?", [wid, tenant_id])
        if not row:
            raise NotFound("webhook not found")
        payload = jloads(row["payload"], {})
        data = self.hub.versions.adapt(payload.get("version", "v2"), ROUTES[row["event_type"]].rstrip("s"), payload["data"])
        try:
            result = self._apply(tenant_id, row["source"], row["event_type"], data, payload.get("occurred_at"))
        except SilasError as exc:
            attempts = row["attempts"] + 1
            self.db.update("intg_webhooks", {"status": "dead" if attempts >= MAX_ATTEMPTS else "failed", "attempts": attempts, "error": exc.message[:300]}, "id=?", [wid])
            self.hub.audit.record(tenant_id, system=row["source"], direction="inbound", operation=f"webhook.{row['event_type']}.apply", ok=False, note=exc.message[:150])
            return {"status": "failed", "error": exc.message[:200], "will_retry": attempts < MAX_ATTEMPTS}
        self.db.update("intg_webhooks", {"status": "processed" if not result.get("stale") else "ignored", "attempts": row["attempts"] + 1, "error": None, "processed_at": now()}, "id=?", [wid])
        return {"status": "processed", **result}

    def _apply(self, tenant_id: str, source: str, etype: str, data: dict, occurred_at) -> dict:
        h, sysp = self.hub, SYSTEM(tenant_id)
        route = ROUTES[etype]
        if route == "logout":
            return h.sso.logout(tenant_id, portal_sub=str(pick(data, "sub", "user_id", "id", default="")) or None, actor="webhook")
        if route == "receipt":
            return h.notify.receipt(tenant_id, str(pick(data, "silas_id", "id")), str(data.get("status", "")), str(data.get("detail", "")))
        if route == "ticket":
            return h.support.apply_status(tenant_id, external_ref=str(pick(data, "id", "ticket_id", default="")) or None, request_id=data.get("silas_ref"), status=str(data.get("status", "")), note=str(data.get("resolution") or data.get("note") or ""))
        engine = h.engines[route]
        ident = engine.ident(data)
        if etype == "user.deactivated":
            data = {**data, "status": "inactive"}
        ts = to_ts(occurred_at) if occurred_at else None
        link = engine.link(tenant_id, source, ident)
        if ts and link and link["last_synced_at"] and ts < link["last_synced_at"] - 1:
            return {"stale": True, "note": "SILAS already holds newer data for this record"}
        conn = h.registry.client(tenant_id, source)
        action, detail = engine.process(sysp, conn, data, False)
        return {"action": action, **{k: v for k, v in detail.items() if k in ("changes", "code", "title")}}

    def retry_failed(self, tenant_id: str | None = None, limit: int = 50) -> dict:
        rows = self.db.query("SELECT id, tenant_id FROM intg_webhooks WHERE status='failed'" + (" AND tenant_id=?" if tenant_id else "") + " ORDER BY received_at LIMIT ?", ([tenant_id] if tenant_id else []) + [limit])
        done = sum(1 for r in rows if self.process(r["tenant_id"], r["id"]).get("status") == "processed")
        return {"retried": len(rows), "succeeded": done}

    def replay(self, p: Principal, wid: str) -> dict:
        row = self.db.one("SELECT status FROM intg_webhooks WHERE id=? AND tenant_id=?", [wid, p.tenant_id])
        if not row:
            raise NotFound("webhook not found")
        if row["status"] == "ignored":
            raise Conflict("ignored events have no handler")
        self.db.update("intg_webhooks", {"status": "failed", "attempts": 0}, "id=?", [wid])
        self.app.audit.record("intg.webhook.replay", actor=p.user_id, tenant_id=p.tenant_id, target=wid)
        return self.process(p.tenant_id, wid)

    def list(self, tenant_id: str, *, status: str | None = None, source: str | None = None, limit: int = 100) -> list[dict]:
        sql, params = "SELECT id, source, event_type, event_id, status, attempts, error, received_at, processed_at FROM intg_webhooks WHERE tenant_id=?", [tenant_id]
        for col, v in (("status", status), ("source", source)):
            if v:
                sql, params = sql + f" AND {col}=?", params + [v]
        return self.db.query(sql + " ORDER BY received_at DESC LIMIT ?", params + [min(limit, 500)])

    def stats(self, tenant_id: str, hours: int = 24) -> dict:
        rows = self.db.query("SELECT event_type, status, COUNT(*) n FROM intg_webhooks WHERE tenant_id=? AND received_at>=? GROUP BY event_type, status", [tenant_id, now() - hours * 3600])
        return {"hours": hours, "by_type_status": rows, "unhandled_types": sorted({r["event_type"] for r in rows if r["status"] == "ignored"}), "supported_events": sorted(ROUTES)}
