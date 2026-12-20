"""INTG017 Institutional Notification Integration.

SILAS can notify people in the app (``in_app``) or through the college's notification service (``portal``, ``email``, ``sms``) via the outbox.  Rules: people's opt-outs are honoured; SMS respects
quiet hours (21:00-06:00 East Africa Time) unless urgent; the same ``dedupe_key`` is only sent once a day; bulk sends above 100 people need human clearance (SEC030); templates only substitute the
variables they declare; delivery receipts from the portal update each notification.
"""
from __future__ import annotations

import datetime as dt
import re
import string

from ..core.db import now
from ..core.security import Principal
from ..core.util import jloads, new_id
from ..errors import Conflict, NotFound, ValidationError

CHANNELS = ("in_app", "portal", "email", "sms")
EAT = dt.timezone(dt.timedelta(hours=3))
TEMPLATES = {
    "request_update": ("Update on your request", "Your request '{subject}' is now {status}."),
    "announcement": ("{title}", "{summary}"),
    "fee_reminder": ("Fee reminder", "A reminder that your fee balance is due on {due_date}. Check your balance in SILAS or at the finance office."),
    "consent_needed": ("Your permission is needed", "To answer questions about your own record, SILAS needs your permission. You can give it under Privacy > Consents."),
    "timetable_change": ("Timetable change", "{course} on {day} has moved to {time} in {venue}."),
}


class Notifications:
    BULK_LIMIT = 100

    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub

    @staticmethod
    def render(template: str, variables: dict) -> tuple[str, str]:
        if template not in TEMPLATES:
            raise ValidationError(f"unknown template '{template}'", detail={"templates": sorted(TEMPLATES)})
        subj, body = TEMPLATES[template]
        need = {f for _, f, _, _ in string.Formatter().parse(subj + body) if f}
        missing = sorted(need - set(variables))
        if missing:
            raise ValidationError(f"template '{template}' needs {missing}")
        safe = {k: re.sub(r"[\r\n]+", " ", str(v))[:300] for k, v in variables.items()}
        return subj.format(**safe), body.format(**safe)

    def _quiet_until(self, ts: float) -> float | None:
        d = dt.datetime.fromtimestamp(ts, EAT)
        if 6 <= d.hour < 21:
            return None
        nxt = d.replace(hour=6, minute=0, second=0, microsecond=0) + (dt.timedelta(days=1) if d.hour >= 21 else dt.timedelta())
        return nxt.timestamp()

    def _opted_out(self, user_id: str, channel: str) -> bool:
        u = self.db.one("SELECT preferences FROM users WHERE id=?", [user_id])
        prefs = (jloads(u["preferences"], {}) if u else {}).get("notifications", {})
        return prefs.get(channel) is False or prefs.get("all") is False

    def send(self, tenant_id: str, user_id: str, channel: str, *, subject: str = "", body: str = "", template: str | None = None, variables: dict | None = None, dedupe_key: str | None = None,
             urgent: bool = False, scheduled_at: float | None = None, actor: str | None = None) -> dict:
        if channel not in CHANNELS:
            raise ValidationError(f"channel must be one of {list(CHANNELS)}")
        if template:
            subject, body = self.render(template, variables or {})
        if not body.strip():
            raise ValidationError("a notification needs a body or a template")
        user = self.db.one("SELECT id, external_id FROM users WHERE id=? AND tenant_id=? AND status='active'", [user_id, tenant_id])
        if not user:
            raise NotFound("recipient not found")
        if self._opted_out(user_id, channel) and not urgent:
            return {"status": "suppressed", "reason": "the person has turned this channel off"}
        if dedupe_key and self.db.one("SELECT id FROM intg_notifications WHERE tenant_id=? AND user_id=? AND dedupe_key=? AND created_at>?", [tenant_id, user_id, dedupe_key, now() - 86400]):
            return {"status": "suppressed", "reason": "already sent in the last day"}
        when = scheduled_at or now()
        quiet = self._quiet_until(when) if channel == "sms" and not urgent else None
        when = quiet or when
        nid = new_id("ntf")
        self.db.insert("intg_notifications", {"id": nid, "tenant_id": tenant_id, "user_id": user_id, "channel": channel, "template": template, "subject": subject[:200], "body": body[:2000], "status": "queued", "dedupe_key": dedupe_key,
                                              "scheduled_at": when, "created_at": now()})
        if channel == "in_app":
            self.db.update("intg_notifications", {"status": "delivered", "sent_at": now()}, "id=?", [nid])
            return {"id": nid, "status": "delivered", "channel": channel}
        try:
            conn = self.hub.registry.by_kind(tenant_id, "notify")
        except Exception:  # noqa: BLE001 - no notification service configured: keep it in the app so the person still sees it
            self.db.update("intg_notifications", {"channel": "in_app", "status": "delivered", "sent_at": now(), "receipt": "no notification service configured; shown in the app"}, "id=?", [nid])
            return {"id": nid, "status": "delivered", "channel": "in_app", "fallback": True}
        item = self.hub.outbox.enqueue(tenant_id, conn.name, "notification", "send", {"silas_id": nid, "to_ref": user["external_id"], "channel": channel, "subject": subject[:200], "body": body[:2000], "urgent": urgent},
                                       dedupe_key=f"ntf:{nid}", delay_s=max(0, when - now()))
        return {"id": nid, "status": "queued", "channel": channel, "outbox_id": item["id"], "scheduled_at": when, "deferred_for_quiet_hours": bool(quiet)}

    def bulk(self, p: Principal, *, role: str | None = None, programme: str | None = None, user_ids: list[str] | None = None, channel: str = "in_app", template: str | None = None, variables: dict | None = None,
             subject: str = "", body: str = "", dedupe_key: str | None = None) -> dict:
        p.require("intg.sync")
        if user_ids:
            targets = list(dict.fromkeys(user_ids))
        else:
            sql, params = "SELECT id FROM users WHERE tenant_id=? AND status='active'", [p.tenant_id]
            if role:
                sql, params = sql + " AND role=?", params + [role]
            if programme:
                sql += " AND id IN (SELECT user_id FROM intg_profiles WHERE tenant_id=? AND kind='student' AND status='active' AND data LIKE ?)"
                params += [p.tenant_id, f'%"programme": "{programme.upper()}"%']
            targets = [r["id"] for r in self.db.query(sql, params)]
        if not targets:
            raise ValidationError("no recipients match")
        if len(targets) > self.BULK_LIMIT and getattr(self.app, "sec", None):
            gate = self.app.sec.oversight.require(p, "intg", "notify.bulk", "notification", dedupe_key or f"bulk:{channel}:{len(targets)}:{(template or subject)[:30]}", {"recipients": len(targets), "channel": channel})
            if gate["needed"] and not gate["cleared"]:
                raise Conflict(f"sending to {len(targets)} people needs human clearance first", detail={"oversight_item": gate["item_id"], "status": gate["status"]})
        res = {"sent": 0, "suppressed": 0, "failed": 0}
        for uid in targets:
            try:
                r = self.send(p.tenant_id, uid, channel, subject=subject, body=body, template=template, variables=variables, dedupe_key=dedupe_key, actor=p.user_id)
                res["suppressed" if r["status"] == "suppressed" else "sent"] += 1
            except (NotFound, ValidationError):
                res["failed"] += 1
        self.app.audit.record("intg.notify.bulk", actor=p.user_id, tenant_id=p.tenant_id, detail={"recipients": len(targets), **res, "channel": channel})
        return {"recipients": len(targets), **res}

    def inbox(self, p: Principal, *, unread_only: bool = False, limit: int = 50) -> dict:
        rows = self.db.query("SELECT id, channel, subject, body, status, created_at, receipt FROM intg_notifications WHERE tenant_id=? AND user_id=? AND channel='in_app'" + (" AND (receipt IS NULL OR receipt<>'read')" if unread_only else "") + " ORDER BY created_at DESC LIMIT ?",
                             [p.tenant_id, p.user_id, min(limit, 200)])
        return {"notifications": rows, "unread": sum(r["receipt"] != "read" for r in rows)}

    def mark_read(self, p: Principal, nid: str) -> dict:
        if not self.db.execute("UPDATE intg_notifications SET receipt='read' WHERE id=? AND tenant_id=? AND user_id=?", [nid, p.tenant_id, p.user_id]):
            raise NotFound("notification not found")
        return {"id": nid, "read": True}

    def receipt(self, tenant_id: str, silas_id: str, status: str, detail: str = "") -> dict:
        if status not in ("delivered", "failed", "read", "bounced"):
            raise ValidationError("receipt status must be delivered, failed, read or bounced")
        if not self.db.execute("UPDATE intg_notifications SET status=?, sent_at=COALESCE(sent_at, ?), receipt=? WHERE id=? AND tenant_id=?", ["failed" if status == "bounced" else status, now(), (detail or status)[:200], silas_id, tenant_id]):
            raise NotFound("notification not found")
        return {"id": silas_id, "status": status}

    def stats(self, tenant_id: str, days: int = 30) -> dict:
        rows = self.db.query("SELECT channel, status, COUNT(*) n FROM intg_notifications WHERE tenant_id=? AND created_at>=? GROUP BY channel, status", [tenant_id, now() - days * 86400])
        return {"days": days, "by_channel_status": rows, "templates": sorted(TEMPLATES)}
