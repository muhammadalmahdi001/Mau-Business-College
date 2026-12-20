"""Service-desk engine shared by the support assistants (INS012 student, INS013 trainer, INS014 registrar, INS015 library, INS016 ICT, INS017 quality).

A *playbook* (approved record) maps typical problems to a self-service answer, steps, the responsible office and when to escalate.  When self-service is not enough the person
opens a *request*: it gets a reference number, a priority, an office, a service-level deadline, and a history of events.  Staff with the ``ins.desk`` permission work the queue.

Rules that matter
* a requester sees only their own requests and only the events meant for them (internal notes stay internal);
* confidential requests (welfare, harassment, discipline) are invisible to general desk staff - only the assignee, registrars and administrators can open them;
* status moves along fixed transitions; every move is an event; the first staff response time and the resolution time are measured, so the service levels are real numbers;
* nothing a requester types is trusted as an instruction: it is stored and shown, never executed.
"""
from __future__ import annotations

import re
import statistics
from typing import Iterable

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import Finding, as_list, choice_field, clip, fmt_date, need, norm, record_source, ref_no, text_field, toks
from .records import KindSpec, RecordStore

KINDS = {"student_support": "SUP", "trainer_support": "TRN", "registrar": "REG", "ict": "ICT", "library": "LIB", "quality": "QAR"}
PRIORITIES = ("low", "normal", "high", "urgent")
STATUSES = ("open", "in_progress", "waiting_requester", "resolved", "closed", "cancelled")
TRANSITIONS = {"open": {"in_progress", "waiting_requester", "resolved", "cancelled"}, "in_progress": {"waiting_requester", "resolved", "open", "cancelled"}, "waiting_requester": {"in_progress", "resolved", "cancelled", "open"},
               "resolved": {"closed", "open"}, "closed": {"open"}, "cancelled": set()}
DEFAULT_SLA_HOURS = {"urgent": 4, "high": 24, "normal": 72, "low": 120}
URGENT_RX = r"(?i)\b(urgent|emergency|asap|immediately|cannot (?:sit|take) (?:the )?exam|exam (?:today|tomorrow)|locked out of (?:the )?exam|fees? deadline today)\b"
STAFF_ROLES = ("staff", "registrar", "admin")
REOPEN_DAYS = 14


def validate_playbook(d: dict) -> dict:
    out = {"domain": choice_field(d, "domain", KINDS), "title": text_field(d, "title", max_len=200), "answer": text_field(d, "answer", max_len=3000, required=False), "office": text_field(d, "office", max_len=120, required=False),
           "category": text_field(d, "category", max_len=60, required=False), "priority": choice_field(d, "priority", PRIORITIES, default="normal", required=False) or "normal",
           "triggers": [clip(x, 120) for x in as_list(d.get("triggers"), "triggers")], "steps": [clip(x, 400) for x in as_list(d.get("steps"), "steps")], "escalate_when": [clip(x, 300) for x in as_list(d.get("escalate_when"), "escalate_when")],
           "self_service_only": bool(d.get("self_service_only", False)), "confidential": bool(d.get("confidential", False))}
    need(out["triggers"], "a playbook needs at least one trigger phrase")
    need(out["answer"] or out["steps"], "a playbook needs an answer or steps")
    return out


class SupportDesk:
    def __init__(self, app, store: RecordStore):
        self.app, self.store, self.db = app, store, app.db
        store.register_kind(KindSpec("playbook", "Support playbook", validate_playbook, search_fields=("triggers", "answer", "steps", "category"), write_permission="ins.manage",
                                     description="Typical problem -> self-service answer, steps, responsible office and escalation rule.",
                                     example={"domain": "ict", "title": "Reset student portal password", "triggers": ["forgot password", "cannot log in to the portal"], "steps": ["Open the portal and choose 'Forgot password'", "Use your student e-mail"],
                                              "office": "ICT Helpdesk", "escalate_when": ["the reset e-mail does not arrive within 15 minutes"]}))

    # ------------------------------------------------------------------ playbooks
    def suggest(self, p: Principal, text: str, domain: str | None = None, limit: int = 3) -> list[dict]:
        qt = set(toks(text))
        if not qt:
            return []
        scored = []
        for r in self.store.live(p.tenant_id, "playbook"):
            d = r.data
            if domain and d["domain"] != domain:
                continue
            trig = max((len(qt & set(toks(t))) / max(1, len(set(toks(t)))) for t in d["triggers"]), default=0.0)
            title = len(qt & set(toks(r.title))) / len(qt)
            body = len(qt & set(toks(r.search_text))) / len(qt)
            s = 0.55 * trig + 0.25 * title + 0.2 * body
            if s >= 0.3:
                scored.append((s, r))
        scored.sort(key=lambda x: -x[0])
        return [{"score": round(s, 3), "key": r.key, "title": r.title, "domain": r.data["domain"], "answer": r.data["answer"] or None, "steps": r.data["steps"], "office": r.data["office"] or None,
                 "escalate_when": r.data["escalate_when"], "self_service_only": r.data["self_service_only"], "version": r.version} for s, r in scored[:limit]]

    def findings_for(self, p: Principal, question: str, domain: str) -> list[Finding]:
        out = []
        for pb in self.suggest(p, question, domain, limit=2):
            src = {"type": "record", "kind": "playbook", "key": pb["key"], "version": pb["version"], "title": pb["title"]}
            body = pb["answer"] or ""
            if pb["steps"]:
                body = (body + " " if body else "") + "Steps: " + " ".join(f"{i}. {s}" for i, s in enumerate(pb["steps"], 1))
            if pb["escalate_when"]:
                body += " If " + " or ".join(pb["escalate_when"][:2]) + ", open a request"
                body += f" with the {pb['office']}." if pb["office"] else "."
            out.append(Finding(domain, "playbook", f"{pb['title']}: {body}".strip(), {"playbook": pb["key"], "office": pb["office"]}, src, confidence=min(0.95, 0.45 + pb["score"])))
        return out

    # ------------------------------------------------------------------ requests
    def _sla_hours(self, tenant_id: str) -> dict:
        return {**DEFAULT_SLA_HOURS, **(self.app.config.get("ins.sla_hours", tenant_id, {}) or {})}

    def _event(self, req_id: str, tenant_id: str, actor: str | None, event: str, detail: dict | None = None, visible: bool = True):
        self.db.insert("ins_request_events", {"id": new_id("insev"), "request_id": req_id, "tenant_id": tenant_id, "actor_id": actor, "event": event, "detail": jdumps(detail or {}), "visible_to_requester": int(visible), "created_at": now()})

    def create(self, p: Principal, kind: str, subject: str, body: str, *, category: str | None = None, priority: str | None = None, confidential: bool = False, data: dict | None = None, office: str | None = None) -> dict:
        if kind not in KINDS:
            raise ValidationError(f"kind must be one of {sorted(KINDS)}")
        if kind == "trainer_support" and not p.can("ins.trainer"):
            raise Forbidden("trainer support requests are for trainers and staff")
        subject, body = text_field({"s": subject}, "s", max_len=200), text_field({"b": body}, "b", max_len=6000)
        if priority and priority not in PRIORITIES:
            raise ValidationError(f"priority must be one of {PRIORITIES}")
        urgent_text = bool(re.search(URGENT_RX, subject + " " + body))
        if priority is None:
            priority = "urgent" if urgent_text else "normal"
        elif priority == "urgent" and not p.can("ins.desk") and not urgent_text:
            priority = "high"
        match = self.suggest(p, subject + " " + body, kind, limit=1)
        pb = self.store.live_one(p.tenant_id, "playbook", match[0]["key"]) if match else None
        if pb is not None and pb.data["confidential"]:
            confidential = True
        office = office or (pb.data["office"] if pb and pb.data["office"] else None)
        if not office:
            from .common import DOMAINS
            office = DOMAINS[kind]["office"]
        open_n = self.db.scalar("SELECT COUNT(*) FROM ins_requests WHERE tenant_id=? AND requester_id=? AND status IN ('open','in_progress','waiting_requester')", [p.tenant_id, p.user_id], default=0)
        limit = int(self.app.config.get("ins.max_open_requests_per_user", p.tenant_id, 10))
        if open_n >= limit:
            raise Conflict(f"you already have {open_n} open requests; wait for some to be resolved", detail={"open": open_n, "limit": limit})
        ts = now()
        due = ts + self._sla_hours(p.tenant_id)[priority] * 3600
        rid, ref = new_id("insrq"), ref_no(self.db, p.tenant_id, KINDS[kind], f"req-{kind}")
        self.db.insert("ins_requests", {"id": rid, "tenant_id": p.tenant_id, "ref": ref, "kind": kind, "category": category or (pb.data["category"] if pb else None), "requester_id": p.user_id, "subject": subject, "body": body,
                                        "priority": priority, "status": "open", "office": office, "confidential": int(confidential), "data": jdumps(data or {}), "sla_due_at": due, "created_at": ts, "updated_at": ts})
        self._event(rid, p.tenant_id, p.user_id, "created", {"priority": priority, "office": office, "playbook": pb.key if pb else None})
        self.app.audit.record("ins.request_create", actor=p.user_id, tenant_id=p.tenant_id, target=ref, detail={"kind": kind, "priority": priority, "confidential": confidential})
        self.app.events.publish("ins.request.created", {"id": rid, "ref": ref, "kind": kind, "priority": priority, "confidential": confidential, "office": office}, tenant_id=p.tenant_id)
        return self.get(p, rid)

    def _row(self, p: Principal, rid: str) -> dict:
        row = self.db.one("SELECT * FROM ins_requests WHERE tenant_id=? AND (id=? OR ref=?)", [p.tenant_id, rid, rid])
        if not row or not self._can_see(p, row):
            raise NotFound("request not found")
        return row

    @staticmethod
    def _can_see(p: Principal, row: dict) -> bool:
        if row["requester_id"] == p.user_id:
            return True
        if not p.can("ins.desk"):
            return False
        if row["confidential"]:
            return row["assignee_id"] == p.user_id or p.role in ("registrar", "admin")
        return True

    def _public(self, p: Principal, row: dict, events: bool = False) -> dict:
        mine = row["requester_id"] == p.user_id
        out = {k: row[k] for k in ("id", "ref", "kind", "category", "subject", "body", "priority", "status", "office", "assignee_id", "confidential", "sla_due_at", "first_response_at", "resolved_at", "closed_at", "resolution", "rating", "created_at", "updated_at")}
        out["confidential"] = bool(out["confidential"])
        out["overdue"] = row["status"] in ("open", "in_progress") and row["sla_due_at"] is not None and row["sla_due_at"] < now()
        if not mine:
            out["requester_id"] = row["requester_id"]
        if events:
            rows = self.db.query("SELECT actor_id,event,detail,visible_to_requester,created_at FROM ins_request_events WHERE request_id=? ORDER BY created_at, rowid", [row["id"]])
            out["events"] = [{"actor_id": e["actor_id"], "event": e["event"], "detail": jloads(e["detail"], {}), "internal": not e["visible_to_requester"], "at": e["created_at"]} for e in rows if p.can("ins.desk") or e["visible_to_requester"]]
        return out

    def get(self, p: Principal, rid: str) -> dict:
        return self._public(p, self._row(p, rid), events=True)

    def mine(self, p: Principal, *, status: str | None = None, limit: int = 30) -> list[dict]:
        sql, prm = "SELECT * FROM ins_requests WHERE tenant_id=? AND requester_id=?", [p.tenant_id, p.user_id]
        if status:
            sql += " AND status=?"
            prm.append(status)
        return [self._public(p, r) for r in self.db.query(sql + " ORDER BY created_at DESC LIMIT ?", prm + [limit])]

    def queue(self, p: Principal, *, kind: str | None = None, status: str | None = None, office: str | None = None, assignee: str | None = None, overdue: bool = False, limit: int = 50, offset: int = 0) -> dict:
        p.require("ins.desk")
        clauses, prm = ["tenant_id=?"], [p.tenant_id]
        if not (p.role in ("registrar", "admin")):
            clauses.append("(confidential=0 OR assignee_id=?)")
            prm.append(p.user_id)
        for col, v in (("kind", kind), ("status", status), ("office", office)):
            if v:
                clauses.append(f"{col}=?")
                prm.append(v)
        if assignee == "none":
            clauses.append("assignee_id IS NULL")
        elif assignee:
            clauses.append("assignee_id=?")
            prm.append(assignee)
        if not status:
            clauses.append("status IN ('open','in_progress','waiting_requester')")
        if overdue:
            clauses.append("sla_due_at<?")
            prm.append(now())
        where = " AND ".join(clauses)
        total = self.db.scalar(f"SELECT COUNT(*) FROM ins_requests WHERE {where}", prm, default=0)
        rows = self.db.query(f"SELECT * FROM ins_requests WHERE {where} ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, sla_due_at LIMIT ? OFFSET ?", prm + [limit, offset])
        return {"total": total, "requests": [self._public(p, r) for r in rows]}

    def assign(self, p: Principal, rid: str, assignee_id: str | None) -> dict:
        p.require("ins.desk")
        row = self._row(p, rid)
        if assignee_id:
            try:
                target = self.app.users.principal(assignee_id)
            except Exception as exc:  # noqa: BLE001
                raise NotFound("assignee not found") from exc
            if target.tenant_id != p.tenant_id or not target.can("ins.desk"):
                raise ValidationError("the assignee must be a staff member who works the service desk")
        self.db.update("ins_requests", {"assignee_id": assignee_id, "updated_at": now(), "status": "in_progress" if assignee_id and row["status"] == "open" else row["status"]}, "id=?", [row["id"]])
        self._event(row["id"], p.tenant_id, p.user_id, "assigned", {"assignee": assignee_id})
        return self.get(p, rid)

    def comment(self, p: Principal, rid: str, text: str, *, internal: bool = False) -> dict:
        row = self._row(p, rid)
        text = text_field({"t": text}, "t", max_len=4000)
        staff = p.can("ins.desk") and row["requester_id"] != p.user_id
        if internal and not staff:
            raise Forbidden("only desk staff can add internal notes")
        if row["status"] in ("closed", "cancelled"):
            raise Conflict("this request is closed; reopen it to add a comment")
        upd = {"updated_at": now()}
        if staff and not internal and row["first_response_at"] is None:
            upd["first_response_at"] = now()
        if not staff and row["status"] == "waiting_requester":
            upd["status"] = "in_progress"
        self.db.update("ins_requests", upd, "id=?", [row["id"]])
        self._event(row["id"], p.tenant_id, p.user_id, "internal_note" if internal else "comment", {"text": text}, visible=not internal)
        return self.get(p, rid)

    def set_status(self, p: Principal, rid: str, status: str, resolution: str | None = None) -> dict:
        row = self._row(p, rid)
        if status not in STATUSES:
            raise ValidationError(f"status must be one of {STATUSES}")
        mine = row["requester_id"] == p.user_id
        if mine and not p.can("ins.desk") and status not in ("cancelled", "closed", "open"):
            raise Forbidden("you can cancel, close or reopen your own request; the desk resolves it")
        if status not in TRANSITIONS[row["status"]]:
            raise Conflict(f"a request that is {row['status']} cannot become {status}", detail={"allowed": sorted(TRANSITIONS[row["status"]])})
        if status == "open" and row["status"] in ("resolved", "closed"):
            last = row["resolved_at"] or row["closed_at"] or 0
            if now() - last > REOPEN_DAYS * 86400:
                raise Conflict(f"requests can be reopened within {REOPEN_DAYS} days; open a new one")
        if status == "resolved":
            if not (resolution and resolution.strip()):
                raise ValidationError("say how the request was resolved")
        ts = now()
        upd: dict = {"status": status, "updated_at": ts}
        if status == "resolved":
            upd.update({"resolved_at": ts, "resolution": clip(resolution, 3000)})
        if status == "closed":
            upd["closed_at"] = ts
        if status == "open":
            upd.update({"resolved_at": None, "closed_at": None, "sla_due_at": ts + self._sla_hours(p.tenant_id)[row["priority"]] * 3600})
        if p.can("ins.desk") and not mine and row["first_response_at"] is None and status in ("in_progress", "resolved", "waiting_requester"):
            upd["first_response_at"] = ts
        self.db.update("ins_requests", upd, "id=?", [row["id"]])
        self._event(row["id"], p.tenant_id, p.user_id, f"status:{status}", {"from": row["status"], "resolution": clip(resolution or "", 300)})
        self.app.events.publish("ins.request.status", {"id": row["id"], "ref": row["ref"], "status": status}, tenant_id=p.tenant_id)
        return self.get(p, rid)

    def rate(self, p: Principal, rid: str, rating: int, comment: str = "") -> dict:
        row = self._row(p, rid)
        if row["requester_id"] != p.user_id:
            raise Forbidden("only the requester can rate the service")
        if row["status"] not in ("resolved", "closed"):
            raise Conflict("rate the service after the request is resolved")
        if not isinstance(rating, int) or isinstance(rating, bool) or not 1 <= rating <= 5:
            raise ValidationError("rating is a whole number from 1 to 5")
        self.db.update("ins_requests", {"rating": rating, "updated_at": now()}, "id=?", [row["id"]])
        self._event(row["id"], p.tenant_id, p.user_id, "rated", {"rating": rating, "comment": clip(comment, 400)}, visible=False)
        return {"id": row["id"], "rating": rating}

    # ------------------------------------------------------------------ service levels
    def sla_scan(self, tenant_id: str | None = None) -> dict:
        ts = now()
        rows = self.db.query("SELECT * FROM ins_requests WHERE status IN ('open','in_progress') AND sla_due_at<? " + ("AND tenant_id=?" if tenant_id else ""), [ts] + ([tenant_id] if tenant_id else []))
        flagged = 0
        for r in rows:
            already = self.db.scalar("SELECT COUNT(*) FROM ins_request_events WHERE request_id=? AND event='sla_breached'", [r["id"]], default=0)
            if already:
                continue
            self._event(r["id"], r["tenant_id"], None, "sla_breached", {"due": r["sla_due_at"], "late_hours": round((ts - r["sla_due_at"]) / 3600, 1)}, visible=False)
            self.app.events.publish("ins.request.sla_breached", {"id": r["id"], "ref": r["ref"], "kind": r["kind"], "office": r["office"]}, tenant_id=r["tenant_id"])
            flagged += 1
        auto_closed = 0
        days = int(self.app.config.get("ins.auto_close_resolved_days", self.app.settings.default_tenant, 7))
        for r in self.db.query("SELECT id,tenant_id FROM ins_requests WHERE status='resolved' AND resolved_at<?", [ts - days * 86400]):
            self.db.update("ins_requests", {"status": "closed", "closed_at": ts, "updated_at": ts}, "id=?", [r["id"]])
            self._event(r["id"], r["tenant_id"], None, "status:closed", {"from": "resolved", "automatic": True})
            auto_closed += 1
        return {"breached_newly_flagged": flagged, "auto_closed": auto_closed}

    def metrics(self, p: Principal, *, kind: str | None = None, days: int = 30) -> dict:
        p.require("ins.analytics")
        since = now() - days * 86400
        sql, prm = "SELECT * FROM ins_requests WHERE tenant_id=? AND created_at>=?" + (" AND kind=?" if kind else ""), [p.tenant_id, since] + ([kind] if kind else [])
        rows = self.db.query(sql, prm)
        by_status, by_kind = {}, {}
        for r in rows:
            by_status[r["status"]] = by_status.get(r["status"], 0) + 1
            by_kind[r["kind"]] = by_kind.get(r["kind"], 0) + 1
        first = [(r["first_response_at"] - r["created_at"]) / 3600 for r in rows if r["first_response_at"]]
        resolve = [(r["resolved_at"] - r["created_at"]) / 3600 for r in rows if r["resolved_at"]]
        done = [r for r in rows if r["resolved_at"]]
        within = sum(1 for r in done if r["resolved_at"] <= (r["sla_due_at"] or 0) or r["sla_due_at"] is None)
        ratings = [r["rating"] for r in rows if r["rating"]]
        backlog = [r for r in rows if r["status"] in ("open", "in_progress", "waiting_requester")]

        def med(x: Iterable[float]):
            x = list(x)
            return round(statistics.median(x), 2) if x else None
        return {"window_days": days, "requests": len(rows), "by_status": by_status, "by_kind": by_kind, "median_first_response_hours": med(first), "median_resolution_hours": med(resolve),
                "resolved_within_sla_percent": round(100 * within / len(done), 1) if done else None, "average_rating": round(sum(ratings) / len(ratings), 2) if ratings else None, "rated": len(ratings),
                "backlog": len(backlog), "oldest_open_days": round((now() - min((r["created_at"] for r in backlog), default=now())) / 86400, 1), "overdue_now": sum(1 for r in backlog if r["sla_due_at"] and r["sla_due_at"] < now())}
