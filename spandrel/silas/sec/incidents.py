"""SEC023 AI Incident Management.

An incident has a reference (``INC-2026-0007``), category, severity, an owner, a timeline of events and a lifecycle: open -> investigating -> contained -> resolved -> closed.  Incidents that involve
personal data get a notification deadline (default 72 hours from detection, config ``sec.breach_notify_hours``) and ``notify_overdue`` lists the ones about to miss it.  Closing needs a root cause and
lessons.  Alerts from the activity monitor can be promoted to incidents, which links them.
"""
from __future__ import annotations

import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from .common import SEVERITIES, SEV_RANK, require_choice

CATEGORIES = ("data_breach", "prompt_injection", "model_misbehaviour", "unauthorised_access", "credential_exposure", "malicious_upload", "availability", "policy_violation", "provider_incident", "other")
FLOW = {"open": ("investigating", "contained", "resolved"), "investigating": ("contained", "resolved"), "contained": ("resolved", "investigating"), "resolved": ("closed", "investigating"), "closed": ()}
PLAYBOOK = {
    "data_breach": ["Contain: disable the affected account or token (POST /sec/users/<id>/end-sessions)", "Identify what personal data and whose (affected_count)", "Preserve evidence: audit export and a legal hold", "Decide whether the Data Protection Commissioner and the people affected must be told", "Record the notification time"],
    "prompt_injection": ["Quarantine the source document", "Review tool decisions for the conversation", "Check whether any write tool ran", "Add the pattern to the security test corpus"],
    "credential_exposure": ["Rotate the exposed secret in the vault", "Revoke tokens issued with it", "Search the audit log for use after exposure"],
    "malicious_upload": ["Keep the file quarantined", "Identify who uploaded it and whether it was opened", "Scan other uploads from the same person"],
    "unauthorised_access": ["End the person's sessions", "Review role assignments and recent audit entries", "Check separation-of-duties conflicts"],
}


class IncidentService:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def _ref(self, tenant_id: str) -> str:
        year = time.gmtime().tm_year
        n = self.db.scalar("SELECT COUNT(*) FROM sec_incidents WHERE tenant_id=? AND ref LIKE ?", [tenant_id, f"INC-{year}-%"], default=0) + 1
        return f"INC-{year}-{n:04d}"

    def _event(self, iid: str, tenant_id: str, actor: str | None, event: str, detail: dict | None = None) -> None:
        self.db.insert("sec_incident_events", {"incident_id": iid, "tenant_id": tenant_id, "actor": actor, "event": event, "detail": jdumps(detail or {}), "created_at": now()})

    def open(self, p: Principal, title: str, category: str, severity: str, description: str, *, personal_data: bool = False, affected_count: int | None = None, detected_at: float | None = None,
             alert_id: str | None = None, data: dict | None = None) -> dict:
        require_choice(category, CATEGORIES, "category")
        require_choice(severity, SEVERITIES, "severity")
        if not title or len(description or "") < 10:
            raise ValidationError("title and a description of at least 10 characters are required")
        t = now()
        det = min(detected_at or t, t)
        notify_h = int(self.app.config.get("sec.breach_notify_hours", p.tenant_id, 72))
        iid = new_id("inc")
        for _ in range(3):
            try:
                self.db.insert("sec_incidents", {"id": iid, "tenant_id": p.tenant_id, "ref": self._ref(p.tenant_id), "title": title[:200], "category": category, "severity": severity, "description": description[:4000], "reporter_id": p.user_id,
                                                 "owner_id": p.user_id if p.can("sec.officer") else None, "detected_at": det, "personal_data": int(personal_data), "affected_count": affected_count,
                                                 "notify_by": det + notify_h * 3600 if personal_data else None, "data": jdumps(data or {}), "created_at": t, "updated_at": t})
                break
            except Exception:  # noqa: BLE001 - reference collision under concurrency: take the next number
                iid = new_id("inc")
        self._event(iid, p.tenant_id, p.user_id, "opened", {"severity": severity, "category": category})
        if alert_id:
            self.db.execute("UPDATE sec_alerts SET status='acknowledged', handled_by=?, handled_at=?, note=? WHERE id=? AND tenant_id=?", [p.user_id, t, f"promoted to incident {iid}", alert_id, p.tenant_id])
            self._event(iid, p.tenant_id, p.user_id, "linked_alert", {"alert": alert_id})
        self.app.audit.record("sec.incident.open", actor=p.user_id, tenant_id=p.tenant_id, target=iid, outcome=severity, detail={"category": category, "personal_data": personal_data})
        if SEV_RANK[severity] >= SEV_RANK["high"]:
            self.app.events.publish("sec.incident.high", {"incident": iid, "severity": severity}, tenant_id=p.tenant_id)
        return self.get(p, iid)

    def _row(self, p: Principal, iid: str) -> dict:
        r = self.db.one("SELECT * FROM sec_incidents WHERE tenant_id=? AND (id=? OR ref=?)", [p.tenant_id, iid, iid])
        if not r or (not p.can("sec.officer") and r["reporter_id"] != p.user_id):
            raise NotFound("incident not found")
        return r

    def get(self, p: Principal, iid: str) -> dict:
        r = self._row(p, iid)
        ev = self.db.query("SELECT actor, event, detail, created_at FROM sec_incident_events WHERE incident_id=? ORDER BY id", [r["id"]])
        for e in ev:
            e["detail"] = jloads(e["detail"], {})
        t = now()
        return {**r, "data": jloads(r["data"], {}), "timeline": ev, "playbook": PLAYBOOK.get(r["category"], []), "personal_data": bool(r["personal_data"]),
                "hours_to_notify": round((r["notify_by"] - t) / 3600, 1) if r["notify_by"] and not r["notified_at"] else None, "notification_overdue": bool(r["notify_by"] and not r["notified_at"] and r["notify_by"] < t)}

    def list(self, p: Principal, *, status: str | None = None, min_severity: str = "info", limit: int = 100) -> list[dict]:
        sql, params = "SELECT id FROM sec_incidents WHERE tenant_id=?", [p.tenant_id]
        if not p.can("sec.officer"):
            sql, params = sql + " AND reporter_id=?", params + [p.user_id]
        if status == "active":
            sql += " AND status<>'closed'"
        elif status:
            sql, params = sql + " AND status=?", params + [status]
        out = [self.get(p, r["id"]) for r in self.db.query(sql + " ORDER BY detected_at DESC LIMIT ?", params + [limit])]
        return [{k: v for k, v in i.items() if k not in ("timeline", "playbook")} for i in out if SEV_RANK[i["severity"]] >= SEV_RANK[min_severity]]

    def update(self, p: Principal, iid: str, *, severity: str | None = None, owner_id: str | None = None, affected_count: int | None = None, personal_data: bool | None = None, note: str = "") -> dict:
        r = self._row(p, iid)
        p.require("sec.officer")
        data: dict = {"updated_at": now()}
        if severity:
            data["severity"] = require_choice(severity, SEVERITIES, "severity")
        if owner_id:
            if not self.db.one("SELECT 1 FROM users WHERE id=? AND tenant_id=?", [owner_id, p.tenant_id]):
                raise NotFound("owner not found")
            data["owner_id"] = owner_id
        if affected_count is not None:
            data["affected_count"] = affected_count
        if personal_data is not None:
            data["personal_data"] = int(personal_data)
            if personal_data and not r["notify_by"]:
                data["notify_by"] = r["detected_at"] + int(self.app.config.get("sec.breach_notify_hours", p.tenant_id, 72)) * 3600
        self.db.update("sec_incidents", data, "id=?", [r["id"]])
        self._event(r["id"], p.tenant_id, p.user_id, "updated", {k: v for k, v in data.items() if k != "updated_at"} | ({"note": note[:300]} if note else {}))
        return self.get(p, iid)

    def transition(self, p: Principal, iid: str, status: str, *, note: str = "", root_cause: str = "", lessons: str = "") -> dict:
        p.require("sec.officer")
        r = self._row(p, iid)
        if status not in FLOW[r["status"]]:
            raise Conflict(f"cannot go from {r['status']} to {status}", detail={"allowed": list(FLOW[r["status"]])})
        data: dict = {"status": status, "updated_at": now()}
        if status == "contained":
            data["contained_at"] = now()
        if status == "resolved":
            data["resolved_at"] = now()
        if status == "closed":
            rc, ls = root_cause or r["root_cause"], lessons or r["lessons"]
            if not rc or not ls:
                raise ValidationError("closing needs a root cause and lessons learned")
            if r["personal_data"] and not r["notified_at"] and not self._notification_decided(r["id"]):
                raise Conflict("record the notification decision first (notify endpoint), even if the decision is not to notify")
            data.update({"root_cause": rc[:2000], "lessons": ls[:2000]})
        self.db.update("sec_incidents", data, "id=?", [r["id"]])
        self._event(r["id"], p.tenant_id, p.user_id, f"status:{status}", {"note": note[:300]})
        self.app.audit.record("sec.incident.transition", actor=p.user_id, tenant_id=p.tenant_id, target=r["ref"], detail={"to": status})
        return self.get(p, iid)

    def _notification_decided(self, iid: str) -> bool:
        return bool(self.db.one("SELECT 1 FROM sec_incident_events WHERE incident_id=? AND event IN ('notified','notification_not_required')", [iid]))

    def record_notification(self, p: Principal, iid: str, *, notified: bool, who: str = "", note: str = "") -> dict:
        p.require("sec.officer")
        r = self._row(p, iid)
        if notified:
            self.db.update("sec_incidents", {"notified_at": now(), "updated_at": now()}, "id=?", [r["id"]])
        elif len(note.strip()) < 10:
            raise ValidationError("explain why notification is not required (10+ characters)")
        self._event(r["id"], p.tenant_id, p.user_id, "notified" if notified else "notification_not_required", {"who": who[:200], "note": note[:300]})
        return self.get(p, iid)

    def comment(self, p: Principal, iid: str, text: str) -> dict:
        r = self._row(p, iid)
        self._event(r["id"], p.tenant_id, p.user_id, "comment", {"text": text[:1000]})
        return {"ok": True}

    def notify_overdue(self, tenant_id: str, within_hours: int = 12) -> list[dict]:
        t = now()
        return self.db.query("SELECT ref, title, severity, notify_by FROM sec_incidents WHERE tenant_id=? AND personal_data=1 AND notified_at IS NULL AND status<>'closed' AND notify_by<?", [tenant_id, t + within_hours * 3600])

    def stats(self, tenant_id: str, days: int = 365) -> dict:
        rows = self.db.query("SELECT category, severity, status, detected_at, contained_at, resolved_at FROM sec_incidents WHERE tenant_id=? AND detected_at>=?", [tenant_id, now() - days * 86400])
        contain = [(r["contained_at"] - r["detected_at"]) / 3600 for r in rows if r["contained_at"]]
        resolve = [(r["resolved_at"] - r["detected_at"]) / 3600 for r in rows if r["resolved_at"]]
        med = lambda x: sorted(x)[len(x) // 2] if x else None
        return {"total": len(rows), "open": sum(r["status"] != "closed" for r in rows), "by_category": {c: sum(r["category"] == c for r in rows) for c in CATEGORIES if any(r["category"] == c for r in rows)},
                "by_severity": {s: sum(r["severity"] == s for r in rows) for s in SEVERITIES if any(r["severity"] == s for r in rows)}, "median_hours_to_contain": med(contain) and round(med(contain), 1),
                "median_hours_to_resolve": med(resolve) and round(med(resolve), 1), "notifications_overdue": len(self.notify_overdue(tenant_id, 0))}
