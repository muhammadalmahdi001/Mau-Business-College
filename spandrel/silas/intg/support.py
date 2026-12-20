"""INTG015 Student Support Integration.

Support requests raised in SILAS can be passed to the college's own help-desk system, and the ticket's progress flows back.  Delivery goes through the outbox (INTG024), so a help-desk outage never
loses a request.  Privacy rules: a request marked *confidential* is never forwarded unless an officer overrides with a reason; the forwarded text has identifiers masked; only the portal reference
of the requester travels, never their SILAS id.
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import Principal
from ..errors import Conflict, Forbidden, NotFound, ValidationError

STATUS_IN = {"open": "open", "new": "open", "pending": "waiting_requester", "on_hold": "waiting_requester", "in_progress": "in_progress", "working": "in_progress", "solved": "resolved", "resolved": "resolved", "closed": "closed", "cancelled": "cancelled"}


class SupportBridge:
    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub

    def forward(self, p: Principal, request_id: str, *, connector: str | None = None, override_reason: str = "") -> dict:
        p.require("intg.sync")
        req = self.db.one("SELECT * FROM ins_requests WHERE id=? AND tenant_id=?", [request_id, p.tenant_id])
        if not req:
            raise NotFound("request not found")
        if self.db.one("SELECT 1 FROM intg_support_links WHERE request_id=?", [request_id]):
            raise Conflict("this request was already forwarded")
        if req["confidential"] and len(override_reason.strip()) < 10:
            raise Forbidden("this request is confidential and is not forwarded to another system; an officer may override with a written reason")
        name = connector or self.hub.registry.by_kind(p.tenant_id, "support").name
        body = req["body"] or ""
        if getattr(self.app, "sec", None):
            body = self.app.sec.scanner.redact(body, "label")[0]
        ref = self.db.one("SELECT external_id FROM users WHERE id=?", [req["requester_id"]])
        payload = {"silas_ref": request_id, "subject": (req["subject"] or "")[:200], "category": req["category"], "priority": req["priority"], "description": body[:4000], "requester_ref": ref["external_id"] if ref else None, "confidential": bool(req["confidential"])}
        item = self.hub.outbox.enqueue(p.tenant_id, name, "support.ticket.create", "tickets", payload, dedupe_key=f"support:{request_id}")
        self.db.insert("intg_support_links", {"request_id": request_id, "tenant_id": p.tenant_id, "connector": name, "external_ref": None, "status": "queued", "last_synced_at": None})
        self.app.audit.record("intg.support.forward", actor=p.user_id, tenant_id=p.tenant_id, target=request_id, detail={"connector": name, "override": bool(override_reason)})
        return {"request_id": request_id, "outbox_id": item["id"], "status": "queued"}

    def on_created(self, tenant_id: str, request_id: str, external_ref: str) -> None:
        """Called by the outbox when the help desk acknowledges the new ticket."""
        self.db.execute("UPDATE intg_support_links SET external_ref=?, status='forwarded', last_synced_at=? WHERE request_id=?", [external_ref, now(), request_id])

    def apply_status(self, tenant_id: str, *, external_ref: str | None = None, request_id: str | None = None, status: str, note: str = "") -> dict:
        """A ticket changed in the help desk: reflect it on the SILAS request (and the requester's timeline)."""
        link = self.db.one("SELECT * FROM intg_support_links WHERE tenant_id=? AND " + ("external_ref=?" if external_ref else "request_id=?"), [tenant_id, external_ref or request_id])
        if not link:
            raise NotFound("no forwarded request matches that reference")
        mapped = STATUS_IN.get(str(status).lower())
        if not mapped:
            raise ValidationError(f"unknown ticket status '{status}'")
        req = self.db.one("SELECT status FROM ins_requests WHERE id=?", [link["request_id"]])
        if req["status"] != mapped:
            sysp = Principal(user_id="system:intg", tenant_id=tenant_id, role="admin")
            if note:
                try:
                    self.app.ins.desk.comment(sysp, link["request_id"], f"Help desk: {note[:500]}")
                except Exception:  # noqa: BLE001 - a failed comment must not block the status change
                    pass
            self.app.ins.desk.set_status(sysp, link["request_id"], mapped, resolution=note[:500] if mapped in ("resolved", "closed") else None)
        self.db.update("intg_support_links", {"status": mapped, "last_synced_at": now()}, "request_id=?", [link["request_id"]])
        return {"request_id": link["request_id"], "status": mapped}

    def pull_status(self, p: Principal) -> dict:
        """Polling fallback for help desks without webhooks."""
        links = self.db.query("SELECT * FROM intg_support_links WHERE tenant_id=? AND external_ref IS NOT NULL AND status NOT IN ('resolved','closed','cancelled')", [p.tenant_id])
        updated, errors = 0, []
        for l in links:
            try:
                conn = self.hub.registry.client(p.tenant_id, l["connector"])
                data = conn.get("ticket", path_args={"ref": l["external_ref"]}, operation="support.status").data or {}
                if data.get("status"):
                    before = l["status"]
                    r = self.apply_status(p.tenant_id, external_ref=l["external_ref"], status=data["status"], note=str(data.get("resolution") or ""))
                    updated += r["status"] != before
            except Exception as exc:  # noqa: BLE001 - one bad ticket must not stop the rest
                errors.append({"request_id": l["request_id"], "error": str(exc)[:120]})
        return {"checked": len(links), "updated": updated, "errors": errors}

    def links(self, tenant_id: str, limit: int = 100) -> list[dict]:
        return self.db.query("SELECT request_id, connector, external_ref, status, last_synced_at FROM intg_support_links WHERE tenant_id=? ORDER BY rowid DESC LIMIT ?", [tenant_id, limit])
