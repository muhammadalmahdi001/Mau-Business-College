"""AGT019 Human Approval Checkpoints - an agent or workflow pauses before a consequential step and a person decides.

A checkpoint records *exactly what will happen* (tool, inputs, who asked, in which run) so the approver decides on facts, not on the model's description.  Rules:
  * approvers need ``agt.approve`` and a role at least as senior as the checkpoint requires (default: staff);
  * nobody approves their own request (separation of duties) unless an administrator and the tenant allows it;
  * a decision is final; pending requests expire (default 24 h) and count as rejected;
  * the run continues as the *requesting* user, never with the approver's permissions - approving does not widen what the agent can do.
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError

RANK = {"student": 0, "trainer": 1, "staff": 2, "registrar": 3, "admin": 4}


class ApprovalService:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def request(self, requester: Principal, run_id: str, *, step_key: str | None, tool: str | None, summary: str, payload: dict, required_role: str = "staff", ttl_s: float | None = None) -> dict:
        if required_role not in RANK:
            raise ValidationError("unknown required_role")
        ttl = float(ttl_s if ttl_s is not None else self.app.config.get("agt.approval_ttl_s", requester.tenant_id, 86400))
        aid, t = new_id("apr"), now()
        self.db.insert("agt_approvals", {"id": aid, "tenant_id": requester.tenant_id, "run_id": run_id, "step_key": step_key, "requested_by": requester.user_id, "tool": tool, "summary": summary[:500],
                                         "payload": jdumps(payload), "required_role": required_role, "status": "pending", "expires_at": t + ttl, "created_at": t})
        self.app.audit.record("agt.approval_requested", actor=requester.user_id, tenant_id=requester.tenant_id, target=aid, detail={"run": run_id, "tool": tool, "required_role": required_role})
        return self.get_raw(aid)

    def get_raw(self, aid: str) -> dict:
        r = self.db.one("SELECT * FROM agt_approvals WHERE id=?", [aid])
        if not r:
            raise NotFound("approval not found")
        r["payload"] = jloads(r["payload"], {})
        return r

    def _can_see(self, p: Principal, r: dict) -> bool:
        return r["tenant_id"] == p.tenant_id and (r["requested_by"] == p.user_id or p.can("agt.admin") or (p.can("agt.approve") and RANK[p.role] >= RANK[r["required_role"]]))

    def _out(self, r: dict, p: Principal) -> dict:
        t = now()
        d = {k: r[k] for k in ("id", "run_id", "step_key", "requested_by", "tool", "summary", "payload", "required_role", "status", "decided_by", "decided_at", "reason", "expires_at", "created_at")}
        d["expired"] = r["status"] == "pending" and bool(r["expires_at"]) and r["expires_at"] < t
        d["can_decide"] = (r["status"] == "pending" and not d["expired"] and self._may_decide(p, r)[0])
        return d

    def _may_decide(self, p: Principal, r: dict) -> tuple[bool, str]:
        if r["tenant_id"] != p.tenant_id:
            return False, "not found"
        if not p.can("agt.approve"):
            return False, "your role may not approve agent actions"
        if RANK[p.role] < RANK[r["required_role"]]:
            return False, f"this action needs approval from at least the '{r['required_role']}' role"
        if r["requested_by"] == p.user_id and not (p.can("agt.admin") and bool(self.app.config.get("agt.allow_self_approval", p.tenant_id, False))):
            return False, "you cannot approve your own request; ask a colleague"
        return True, ""

    def list(self, p: Principal, *, status: str = "pending", mine: bool = False, limit: int = 50, offset: int = 0) -> dict:
        self.expire_due()
        rows = self.db.query("SELECT * FROM agt_approvals WHERE tenant_id=?" + ("" if status == "any" else " AND status=?") + " ORDER BY created_at DESC LIMIT 500", [p.tenant_id] + ([] if status == "any" else [status]))
        for r in rows:
            r["payload"] = jloads(r["payload"], {})
        vis = [r for r in rows if (r["requested_by"] == p.user_id if mine else self._can_see(p, r))]
        return {"total": len(vis), "items": [self._out(r, p) for r in vis[offset: offset + limit]]}

    def get(self, p: Principal, aid: str) -> dict:
        r = self.get_raw(aid)
        if not self._can_see(p, r):
            raise NotFound("approval not found")
        return self._out(r, p)

    def decide(self, p: Principal, aid: str, approve: bool, reason: str = "") -> dict:
        r = self.get_raw(aid)
        if not self._can_see(p, r):
            raise NotFound("approval not found")
        if r["status"] != "pending":
            raise Conflict(f"this request was already {r['status']}")
        if r["expires_at"] and r["expires_at"] < now():
            self.db.update("agt_approvals", {"status": "expired", "decided_at": now(), "reason": "expired before a decision"}, "id=?", [aid])
            raise Conflict("this request has expired")
        ok, why = self._may_decide(p, r)
        if not ok:
            raise Forbidden(why)
        if not approve and not reason.strip():
            raise ValidationError("a reason is required when rejecting")
        self.db.update("agt_approvals", {"status": "approved" if approve else "rejected", "decided_by": p.user_id, "decided_at": now(), "reason": reason[:500]}, "id=?", [aid])
        self.app.audit.record("agt.approval_decided", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"approved": approve, "run": r["run_id"], "tool": r["tool"], "requested_by": r["requested_by"]})
        return self._out(self.get_raw(aid), p)

    def expire_due(self) -> int:
        return self.db.execute("UPDATE agt_approvals SET status='expired', decided_at=?, reason='expired before a decision' WHERE status='pending' AND expires_at IS NOT NULL AND expires_at<?", [now(), now()])

    def stats(self, tenant_id: str, days: int = 30) -> dict:
        rows = self.db.query("SELECT status, COUNT(*) n, AVG(CASE WHEN decided_at IS NOT NULL THEN decided_at-created_at END) avg_s FROM agt_approvals WHERE tenant_id=? AND created_at>=? GROUP BY status", [tenant_id, now() - days * 86400])
        return {r["status"]: {"count": r["n"], "avg_decision_s": round(r["avg_s"], 1) if r["avg_s"] else None} for r in rows}
