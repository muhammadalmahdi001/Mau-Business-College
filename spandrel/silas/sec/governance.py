"""SEC029 AI Governance Register, SEC030 Human Oversight Controls.

The register lists every AI system and every use of AI in the institution: purpose, owner, data classes, providers, risk level and the human oversight that applies.  ``assess`` turns a short
questionnaire into a risk level and the controls that level requires (a DPIA, second-person approval, a review date).  Systems are approved by an officer who is not their owner.

Oversight rules say which actions need a person to look before they take effect.  ``require`` opens a review item when a rule matches; reviewers outrank the requester, cannot review their own
request, and items past their service level are reported.  Other modules call ``is_cleared`` before they act.
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import ROLES, Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import LEVELS, SEVERITIES, rank, require_choice

RISK = ("minimal", "limited", "high", "unacceptable")
REVIEW_MONTHS = {"minimal": 24, "limited": 12, "high": 6}
SYSTEMS = [("chat", "General AI chat", "Answer questions and help people write and study", "limited", ["internal", "confidential"]),
           ("ins", "Institutional assistant", "Answer questions about the college from approved records", "limited", ["internal"]),
           ("edu", "Tutoring and learner analytics", "Tutor students and estimate who needs support", "high", ["confidential"]),
           ("doc", "Document intelligence", "Summarise, extract and compare documents", "limited", ["internal", "confidential"]),
           ("res", "Research assistant", "Support literature review and reports", "minimal", ["internal"]),
           ("ana", "Data analysis", "Analyse datasets including academic performance", "limited", ["confidential"]),
           ("web", "Web research", "Search the web and read pages for sourced answers", "minimal", ["public"]),
           ("agt", "Agents and workflows", "Run multi-step tasks using tools", "high", ["internal", "confidential"])]


class GovernanceRegister:
    def __init__(self, app):
        self.app, self.db = app, app.db

    @staticmethod
    def assess(*, affects_rights: bool = False, automated_decision: bool = False, special_category: bool = False, minors: bool = False, external_provider: bool = False,
               takes_actions: bool = False, human_review: bool = True, prohibited_practice: bool = False) -> dict:
        score = 2 * affects_rights + 3 * automated_decision + 2 * special_category + 2 * minors + external_provider + 2 * takes_actions - (1 if human_review else 0)
        level = "unacceptable" if prohibited_practice else "high" if score >= 5 or (automated_decision and affects_rights) else "limited" if score >= 2 else "minimal"
        controls = {"minimal": ["Record purpose and owner", "Review every 24 months"], "limited": ["Record purpose, owner, data classes", "Disclose AI use to people", "Review every 12 months", "Log prompts with retention"],
                    "high": ["Data protection impact assessment before approval", "Documented human review of every consequential output", "Second-person approval", "Bias and accuracy testing", "Review every 6 months", "Incident playbook"],
                    "unacceptable": ["Do not deploy"]}[level]
        return {"risk_level": level, "score": score, "dpia_required": level == "high" or special_category or minors, "required_controls": controls}

    def register(self, p: Principal, key: str, name: str, purpose: str, *, risk_level: str | None = None, assessment: dict | None = None, data_classes: list[str] | None = None, providers: list[str] | None = None,
                 human_oversight: str = "", owner_id: str | None = None, details: dict | None = None) -> dict:
        import re
        if not re.fullmatch(r"[a-z0-9_-]{2,50}", key or ""):
            raise ValidationError("key: lowercase letters, digits, - and _ (2-50)")
        if len((purpose or "").strip()) < 10:
            raise ValidationError("describe the purpose (10+ characters)")
        bad = [c for c in (data_classes or []) if c not in LEVELS]
        if bad:
            raise ValidationError(f"data_classes must be from {list(LEVELS)}")
        a = self.assess(**(assessment or {}))
        level = risk_level or a["risk_level"]
        require_choice(level, RISK, "risk_level")
        if assessment and RISK.index(level) < RISK.index(a["risk_level"]):
            raise ValidationError(f"the assessment indicates '{a['risk_level']}' risk; a lower level cannot be declared")
        if level == "unacceptable":
            raise ValidationError("a prohibited practice cannot be registered for deployment")
        if self.db.one("SELECT 1 FROM sec_governance WHERE tenant_id=? AND key=?", [p.tenant_id, key]):
            raise Conflict(f"'{key}' is already registered")
        t = now()
        self.db.insert("sec_governance", {"id": new_id("gov"), "tenant_id": p.tenant_id, "key": key, "name": name[:150], "purpose": purpose[:600], "owner_id": owner_id or p.user_id, "risk_level": level,
                                          "data_classes": jdumps(data_classes or []), "providers": jdumps(providers or []), "human_oversight": human_oversight[:600], "dpia_required": int(a["dpia_required"] or level == "high"),
                                          "next_review_at": t + REVIEW_MONTHS.get(level, 12) * 30 * 86400, "details": jdumps({"assessment": a, **(details or {})}), "created_at": t, "updated_at": t})
        self._event(key, p, "registered", {"risk": level})
        self.app.audit.record("sec.governance.register", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"risk": level})
        return self.get(p.tenant_id, key)

    def _event(self, key: str, p: Principal, event: str, detail: dict | None = None) -> None:
        self.db.insert("sec_governance_events", {"system_key": key, "tenant_id": p.tenant_id, "actor": p.user_id, "event": event, "detail": jdumps(detail or {}), "created_at": now()})

    def get(self, tenant_id: str, key: str) -> dict:
        r = self.db.one("SELECT * FROM sec_governance WHERE tenant_id=? AND key=?", [tenant_id, key])
        if not r:
            raise NotFound(f"AI system '{key}' is not registered")
        ev = self.db.query("SELECT actor, event, detail, created_at FROM sec_governance_events WHERE tenant_id=? AND system_key=? ORDER BY id DESC LIMIT 30", [tenant_id, key])
        for e in ev:
            e["detail"] = jloads(e["detail"], {})
        return {**r, "data_classes": jloads(r["data_classes"], []), "providers": jloads(r["providers"], []), "details": jloads(r["details"], {}), "dpia_required": bool(r["dpia_required"]), "history": ev,
                "review_overdue": bool(r["next_review_at"] and r["next_review_at"] < now() and r["status"] == "approved"), "ready_for_approval": self._blockers(r) == []}

    def _blockers(self, r: dict) -> list[str]:
        out = []
        if r["dpia_required"] and not r["dpia_done_at"]:
            out.append("a data protection impact assessment is required and not recorded")
        if r["risk_level"] == "high" and len((r["human_oversight"] or "").strip()) < 20:
            out.append("high-risk systems must describe the human oversight that applies")
        if not r["owner_id"]:
            out.append("no owner")
        return out

    def list(self, tenant_id: str, status: str | None = None) -> list[dict]:
        rows = self.db.query("SELECT key FROM sec_governance WHERE tenant_id=?" + (" AND status=?" if status else "") + " ORDER BY key", [tenant_id] + ([status] if status else []))
        return [{k: v for k, v in self.get(tenant_id, r["key"]).items() if k != "history"} for r in rows]

    def record_dpia(self, p: Principal, key: str, summary: str) -> dict:
        p.require("sec.officer")
        if len(summary.strip()) < 30:
            raise ValidationError("summarise the impact assessment (30+ characters)")
        r = self.get(p.tenant_id, key)
        self.db.update("sec_governance", {"dpia_done_at": now(), "details": jdumps({**r["details"], "dpia_summary": summary[:2000]}), "updated_at": now()}, "tenant_id=? AND key=?", [p.tenant_id, key])
        self._event(key, p, "dpia_recorded")
        return self.get(p.tenant_id, key)

    def decide(self, p: Principal, key: str, approve: bool, note: str = "") -> dict:
        p.require("sec.officer")
        r = self.get(p.tenant_id, key)
        if approve:
            if r["owner_id"] == p.user_id and not self.app.config.get("sec.allow_self_approval", p.tenant_id, False):
                raise Forbidden("a system must be approved by someone other than its owner")
            b = self._blockers(r)
            if b:
                raise Conflict("not ready for approval", detail={"blockers": b})
        status = "approved" if approve else "rejected"
        self.db.update("sec_governance", {"status": status, "approved_by": p.user_id if approve else None, "updated_at": now(), "next_review_at": now() + REVIEW_MONTHS.get(r["risk_level"], 12) * 30 * 86400}, "tenant_id=? AND key=?", [p.tenant_id, key])
        self._event(key, p, status, {"note": note[:300]})
        self.app.audit.record("sec.governance.decide", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"approved": approve})
        return self.get(p.tenant_id, key)

    def retire(self, p: Principal, key: str, reason: str) -> dict:
        p.require("sec.officer")
        self.get(p.tenant_id, key)
        self.db.update("sec_governance", {"status": "retired", "updated_at": now()}, "tenant_id=? AND key=?", [p.tenant_id, key])
        self._event(key, p, "retired", {"reason": reason[:300]})
        return self.get(p.tenant_id, key)

    def seed_platform(self, p: Principal) -> dict:
        made = []
        for key, name, purpose, risk, classes in SYSTEMS:
            if not self.db.one("SELECT 1 FROM sec_governance WHERE tenant_id=? AND key=?", [p.tenant_id, key]):
                self.register(p, key, name, purpose, risk_level=risk, data_classes=classes, human_oversight="Outputs are advice; staff decide consequential matters." if risk != "minimal" else "")
                made.append(key)
        return {"registered_as_proposed": made}

    def review_due(self, tenant_id: str, within_days: int = 30) -> list[dict]:
        return self.db.query("SELECT key, name, risk_level, next_review_at FROM sec_governance WHERE tenant_id=? AND status='approved' AND next_review_at<?", [tenant_id, now() + within_days * 86400])

    def summary(self, tenant_id: str) -> dict:
        rows = self.list(tenant_id)
        return {"systems": len(rows), "by_status": {s: sum(r["status"] == s for r in rows) for s in ("proposed", "approved", "rejected", "retired")}, "by_risk": {k: sum(r["risk_level"] == k for r in rows) for k in RISK},
                "dpia_missing": [r["key"] for r in rows if r["dpia_required"] and not r["dpia_done_at"] and r["status"] != "retired"], "reviews_due": self.review_due(tenant_id), "unapproved_in_use": [r["key"] for r in rows if r["status"] == "proposed"]}


class OversightControls:
    DEFAULT_RULES = [("decision_record", "Recording an institutional decision", {"module": "ins", "action": "decision.decide"}, "registrar", 48), ("record_approval", "Approving a change to a policy-bearing record", {"module": "ins", "action": "record.approve", "risk": "high"}, "registrar", 72),
                     ("bulk_notification", "Sending a notification to more than 100 people", {"module": "intg", "action": "notify.bulk"}, "staff", 24), ("agent_write", "An agent action that changes data", {"module": "agt", "action": "tool.write"}, "staff", 24),
                     ("erasure_execute", "Executing an erasure request", {"module": "sec", "action": "deletion.execute"}, "admin", 72), ("role_escalation", "Granting a permission that reaches the security or administration areas", {"module": "sec", "action": "role.grant", "risk": "high"}, "admin", 24)]

    # Rules whose gate was added after the first release are seeded *switched off*: a college turns each on when it wants a second pair of eyes there (POST /sec/oversight/rules).
    OPT_IN = frozenset({"decision_record", "record_approval", "agent_write", "erasure_execute", "role_escalation"})
    HIGH_RISK_PERMISSIONS = ("sec.", "adm.admin", "adm.moderate", "ops.admin", "intg.admin", "agt.approve", "ins.approve", "ins.manage")

    def __init__(self, app):
        self.app, self.db = app, app.db

    def seed(self, tenant_id: str) -> int:
        n = 0
        for key, desc, match, role, sla in self.DEFAULT_RULES:
            if not self.db.one("SELECT 1 FROM sec_oversight_rules WHERE tenant_id=? AND key=?", [tenant_id, key]):
                self.db.insert("sec_oversight_rules", {"id": new_id("ovr"), "tenant_id": tenant_id, "key": key, "description": desc, "match": jdumps(match), "reviewer_role": role, "sla_hours": sla,
                                                       "enabled": 0 if key in self.OPT_IN else 1, "created_at": now()})
                n += 1
        return n

    def gate(self, p: Principal, module: str, action: str, subject_type: str, subject_id: str, payload: dict | None = None, *, risk: str | None = None, what: str = "this action") -> dict:
        """The call modules make before doing something that policy says needs a second person: returns quietly when no rule applies or the request is cleared, otherwise raises Conflict naming the review item."""
        res = self.require(p, module, action, subject_type, subject_id, payload, risk=risk)
        if res["needed"] and not res["cleared"]:
            raise Conflict(f"{what} needs clearance by a {res.get('reviewer_role', 'reviewer')} before it can proceed" if res["status"] == "pending" and "reviewer_role" in res else f"{what} needs human clearance first",
                           detail={"oversight_item": res["item_id"], "status": res["status"], "hint": "a reviewer approves it under /sec/oversight; then repeat the request"})
        return res

    @classmethod
    def risky_permissions(cls, perms) -> list[str]:
        return sorted(x for x in (perms or []) if x.startswith(cls.HIGH_RISK_PERMISSIONS))

    def set_rule(self, p: Principal, key: str, description: str, match: dict, *, reviewer_role: str = "registrar", sla_hours: int = 48, enabled: bool = True) -> dict:
        require_choice(reviewer_role, ROLES, "reviewer_role")
        if not match.get("module") or not match.get("action"):
            raise ValidationError("match needs 'module' and 'action'")
        if not 1 <= sla_hours <= 720:
            raise ValidationError("sla_hours must be 1-720")
        row = self.db.one("SELECT id FROM sec_oversight_rules WHERE tenant_id=? AND key=?", [p.tenant_id, key])
        data = {"description": description[:300], "match": jdumps(match), "reviewer_role": reviewer_role, "sla_hours": sla_hours, "enabled": int(enabled)}
        if row:
            self.db.update("sec_oversight_rules", data, "id=?", [row["id"]])
        else:
            self.db.insert("sec_oversight_rules", {"id": new_id("ovr"), "tenant_id": p.tenant_id, "key": key, "created_at": now(), **data})
        self.app.audit.record("sec.oversight.rule", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"enabled": enabled})
        return self.rules(p.tenant_id, key)[0]

    def rules(self, tenant_id: str, key: str | None = None) -> list[dict]:
        rows = self.db.query("SELECT * FROM sec_oversight_rules WHERE tenant_id=?" + (" AND key=?" if key else "") + " ORDER BY key", [tenant_id] + ([key] if key else []))
        for r in rows:
            r["match"], r["enabled"] = jloads(r["match"], {}), bool(r["enabled"])
        if key and not rows:
            raise NotFound("rule not found")
        return rows

    def _match(self, tenant_id: str, module: str, action: str, risk: str | None) -> dict | None:
        for r in self.rules(tenant_id):
            m = r["match"]
            if r["enabled"] and m.get("module") == module and m.get("action") == action and (not m.get("risk") or risk == m["risk"]):
                return r
        return None

    def require(self, p: Principal, module: str, action: str, subject_type: str, subject_id: str, payload: dict | None = None, *, risk: str | None = None) -> dict:
        """Returns ``{"needed": False}`` when no rule applies, otherwise opens (or returns the existing) review item."""
        rule = self._match(p.tenant_id, module, action, risk)
        if not rule:
            return {"needed": False}
        ex = self.db.one("SELECT * FROM sec_oversight_items WHERE tenant_id=? AND rule_key=? AND subject_type=? AND subject_id=? AND status IN ('pending','approved') ORDER BY created_at DESC", [p.tenant_id, rule["key"], subject_type, subject_id])
        if ex:
            return {"needed": True, "item_id": ex["id"], "status": ex["status"], "cleared": ex["status"] == "approved"}
        iid = new_id("ovi")
        self.db.insert("sec_oversight_items", {"id": iid, "tenant_id": p.tenant_id, "rule_key": rule["key"], "subject_type": subject_type, "subject_id": subject_id, "requested_by": p.user_id, "payload": jdumps(payload or {}),
                                               "due_at": now() + rule["sla_hours"] * 3600, "created_at": now()})
        self.app.audit.record("sec.oversight.require", actor=p.user_id, tenant_id=p.tenant_id, target=f"{subject_type}:{subject_id}", detail={"rule": rule["key"]})
        return {"needed": True, "item_id": iid, "status": "pending", "cleared": False, "reviewer_role": rule["reviewer_role"], "due_at": now() + rule["sla_hours"] * 3600}

    def is_cleared(self, tenant_id: str, rule_key: str, subject_type: str, subject_id: str) -> bool:
        return bool(self.db.one("SELECT 1 FROM sec_oversight_items WHERE tenant_id=? AND rule_key=? AND subject_type=? AND subject_id=? AND status='approved'", [tenant_id, rule_key, subject_type, subject_id]))

    def queue(self, p: Principal, *, status: str = "pending") -> list[dict]:
        rows = self.db.query("SELECT i.*, r.reviewer_role FROM sec_oversight_items i JOIN sec_oversight_rules r ON r.tenant_id=i.tenant_id AND r.key=i.rule_key WHERE i.tenant_id=? AND i.status=? ORDER BY i.due_at LIMIT 200", [p.tenant_id, status])
        rows = [r for r in rows if ROLES.index(p.role) >= ROLES.index(r["reviewer_role"]) or r["requested_by"] == p.user_id]
        for r in rows:
            r["payload"], r["overdue"] = jloads(r["payload"], {}), bool(r["status"] == "pending" and r["due_at"] < now())
        return rows

    def decide(self, p: Principal, item_id: str, approve: bool, note: str = "") -> dict:
        row = self.db.one("SELECT i.*, r.reviewer_role FROM sec_oversight_items i JOIN sec_oversight_rules r ON r.tenant_id=i.tenant_id AND r.key=i.rule_key WHERE i.id=? AND i.tenant_id=?", [item_id, p.tenant_id])
        if not row:
            raise NotFound("review item not found")
        if row["status"] != "pending":
            raise Conflict(f"item is already {row['status']}")
        if ROLES.index(p.role) < ROLES.index(row["reviewer_role"]):
            raise Forbidden(f"this review needs a {row['reviewer_role']} or higher")
        if row["requested_by"] == p.user_id:
            raise Forbidden("you cannot review your own request")
        if not approve and len(note.strip()) < 5:
            raise ValidationError("say why the request is rejected")
        self.db.update("sec_oversight_items", {"status": "approved" if approve else "rejected", "reviewer_id": p.user_id, "decided_at": now(), "note": note[:500]}, "id=?", [item_id])
        self.app.audit.record("sec.oversight.decide", actor=p.user_id, tenant_id=p.tenant_id, target=item_id, detail={"approved": approve, "rule": row["rule_key"]})
        return self.db.one("SELECT id, rule_key, subject_type, subject_id, status, reviewer_id, decided_at, note FROM sec_oversight_items WHERE id=?", [item_id])

    def expire_overdue(self, tenant_id: str, grace_hours: int = 168) -> int:
        """Items nobody reviewed within the grace period lapse (they are never approved by default)."""
        return self.db.execute("UPDATE sec_oversight_items SET status='expired' WHERE tenant_id=? AND status='pending' AND due_at<?", [tenant_id, now() - grace_hours * 3600])

    def stats(self, tenant_id: str) -> dict:
        rows = self.db.query("SELECT status, COUNT(*) n FROM sec_oversight_items WHERE tenant_id=? GROUP BY status", [tenant_id])
        t = now()
        return {"by_status": {r["status"]: r["n"] for r in rows}, "overdue": self.db.scalar("SELECT COUNT(*) FROM sec_oversight_items WHERE tenant_id=? AND status='pending' AND due_at<?", [tenant_id, t], default=0),
                "median_hours_to_decision": self._median_hours(tenant_id)}

    def _median_hours(self, tenant_id: str):
        v = sorted((r["decided_at"] - r["created_at"]) / 3600 for r in self.db.query("SELECT created_at, decided_at FROM sec_oversight_items WHERE tenant_id=? AND decided_at IS NOT NULL", [tenant_id]))
        return round(v[len(v) // 2], 1) if v else None
