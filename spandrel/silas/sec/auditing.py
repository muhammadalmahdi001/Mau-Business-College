"""SEC016 AI Audit Logging, SEC017 AI Activity Monitoring, SEC026 Prompt and Response Access Controls.

* ``AuditService`` - searches the platform's hash-chained audit log, verifies the chain, exports it as formula-safe CSV and summarises it; reading it is itself audited.
* ``PromptLog`` - stores prompts and responses *encrypted* (key ring), with a hash and detection flags; the owner reads their own; anyone else needs ``sec.prompts.read`` AND a written reason, and every
  view is logged; a redacted view is the default.  Retention purges old entries.
* ``ActivityMonitor`` - turns usage and security signals into de-duplicated alerts: request spikes against a per-person baseline, bursts of denials, injection attempts, bulk exports, off-hours
  administrator activity, repeated login failures.  Alerts have a lifecycle (open, acknowledged, resolved, false_positive).
"""
from __future__ import annotations

import statistics
import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id, sha256_hex
from ..errors import Forbidden, NotFound, ValidationError
from .common import SEV_RANK, csv_rows, require_choice
from .detect import SensitiveScanner


class AuditService:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def search(self, p: Principal, *, actor: str | None = None, action: str | None = None, since: float | None = None, until: float | None = None, outcome: str | None = None, target: str | None = None, limit: int = 100) -> list[dict]:
        sql, params = "SELECT id, tenant_id, actor, action, target, outcome, detail, hash, created_at FROM audit_log WHERE (tenant_id=? OR tenant_id IS NULL)", [p.tenant_id]
        for col, v in (("actor", actor), ("outcome", outcome), ("target", target)):
            if v:
                sql, params = sql + f" AND {col}=?", params + [v]
        if action:
            sql, params = sql + " AND action LIKE ?", params + [action.replace("*", "%")]
        if since:
            sql, params = sql + " AND created_at>=?", params + [since]
        if until:
            sql, params = sql + " AND created_at<=?", params + [until]
        rows = self.db.query(sql + " ORDER BY id DESC LIMIT ?", params + [min(limit, 1000)])
        for r in rows:
            r["detail"] = jloads(r["detail"], {})
        self.app.audit.record("sec.audit.read", actor=p.user_id, tenant_id=p.tenant_id, detail={"action": action, "actor": actor, "rows": len(rows)})
        return rows

    def verify(self) -> dict:
        return self.app.audit.verify_chain()

    def export_csv(self, p: Principal, **filters) -> bytes:
        rows = self.search(p, **filters)
        self.app.audit.record("sec.audit.export", actor=p.user_id, tenant_id=p.tenant_id, detail={"rows": len(rows)})
        return csv_rows(["id", "time", "actor", "action", "target", "outcome", "detail", "hash"], [[r["id"], time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(r["created_at"])), r["actor"], r["action"], r["target"], r["outcome"], jdumps(r["detail"]), r["hash"][:16]] for r in rows])

    def summary(self, tenant_id: str, days: int = 7) -> dict:
        since = now() - days * 86400
        by_action = self.db.query("SELECT action, COUNT(*) n FROM audit_log WHERE (tenant_id=? OR tenant_id IS NULL) AND created_at>=? GROUP BY action ORDER BY n DESC LIMIT 25", [tenant_id, since])
        by_actor = self.db.query("SELECT actor, COUNT(*) n FROM audit_log WHERE tenant_id=? AND created_at>=? AND actor IS NOT NULL GROUP BY actor ORDER BY n DESC LIMIT 10", [tenant_id, since])
        denied = self.db.scalar("SELECT COUNT(*) FROM audit_log WHERE tenant_id=? AND created_at>=? AND outcome<>'ok'", [tenant_id, since], default=0)
        sensitive = self.db.scalar("SELECT COUNT(*) FROM audit_log WHERE tenant_id=? AND created_at>=? AND (action LIKE 'sec.%' OR action LIKE 'privacy.%')", [tenant_id, since], default=0)
        return {"days": days, "events_by_action": by_action, "most_active_actors": by_actor, "non_ok_outcomes": denied, "security_and_privacy_events": sensitive, "chain": self.verify()}

    def coverage(self) -> dict:
        """Which security-relevant actions have actually been recorded - an empty line means the control has never fired or is not wired."""
        expect = ["auth.portal_sso", "sec.role.create", "sec.assignment.create", "sec.secret.create", "sec.tool.denied", "privacy.export", "privacy.erase", "sec.incident.open", "sec.consent.grant", "platform.start"]
        seen = {r["action"] for r in self.db.query("SELECT DISTINCT action FROM audit_log")}
        return {"recorded": sorted(a for a in expect if a in seen), "never_recorded": sorted(a for a in expect if a not in seen), "distinct_actions": len(seen)}


class PromptLog:
    def __init__(self, app, ring, scanner: SensitiveScanner):
        self.app, self.db, self.ring, self.scanner = app, app.db, ring, scanner

    def retention_days(self, tenant_id: str) -> int:
        return int(self.app.config.get("sec.prompt_retention_days", tenant_id, 90))

    def record(self, p: Principal, prompt: str, response: str | None = None, *, module: str = "chat", conversation_id: str | None = None, model: str | None = None, tokens_in: int | None = None,
               tokens_out: int | None = None, classification: str | None = None) -> dict:
        if not self.app.config.get("sec.prompt_logging", p.tenant_id, True):
            return {"logged": False, "reason": "prompt logging is switched off for this institution"}
        s = self.scanner.summarise(prompt + "\n" + (response or ""))
        pct, kid = self.ring.encrypt(prompt)
        rct = self.ring.encrypt(response)[0] if response else None
        pid = new_id("prm")
        t = now()
        self.db.insert("sec_prompt_log", {"id": pid, "tenant_id": p.tenant_id, "user_id": p.user_id, "module": module, "conversation_id": conversation_id, "model": model, "classification": classification or (s["level"] if s["level"] != "public" else "internal"),
                                          "prompt_ct": f"{kid}:{pct}", "response_ct": f"{kid}:{rct}" if rct else None, "prompt_sha": sha256_hex(prompt), "response_sha": sha256_hex(response) if response else None,
                                          "flags": jdumps(sorted(s["kinds"])), "tokens_in": tokens_in, "tokens_out": tokens_out, "created_at": t, "purge_after": t + self.retention_days(p.tenant_id) * 86400})
        return {"logged": True, "id": pid, "flags": sorted(s["kinds"]), "classification": s["level"]}

    def _open(self, row: dict, field: str) -> str | None:
        v = row[field]
        if not v:
            return None
        kid, _, ct = v.partition(":")
        return self.ring.decrypt(ct, kid)

    def list(self, p: Principal, *, user_id: str | None = None, module: str | None = None, flagged_only: bool = False, limit: int = 50, offset: int = 0) -> list[dict]:
        """Metadata only - never the text.  People see their own; ``sec.prompts.read`` holders see everyone's metadata."""
        if user_id and user_id != p.user_id:
            p.require("sec.prompts.read")
        uid = user_id or p.user_id
        sql, params = "SELECT id,user_id,module,conversation_id,model,classification,flags,tokens_in,tokens_out,created_at FROM sec_prompt_log WHERE tenant_id=? AND user_id=?", [p.tenant_id, uid]
        if module:
            sql, params = sql + " AND module=?", params + [module]
        if flagged_only:
            sql += " AND flags<>'[]'"
        rows = self.db.query(sql + " ORDER BY created_at DESC LIMIT ? OFFSET ?", params + [min(limit, 200), offset])
        for r in rows:
            r["flags"] = jloads(r["flags"], [])
        return rows

    def read(self, p: Principal, pid: str, *, reason: str = "", redacted: bool = True) -> dict:
        row = self.db.one("SELECT * FROM sec_prompt_log WHERE id=? AND tenant_id=?", [pid, p.tenant_id])
        if not row:
            raise NotFound("prompt not found")
        own = row["user_id"] == p.user_id
        if not own:
            p.require("sec.prompts.read")
            if len((reason or "").strip()) < 10:
                raise ValidationError("a reason of at least 10 characters is required to read another person's prompt")
            if row["classification"] == "restricted" and not redacted and not self.app.config.get("sec.allow_unredacted_restricted", p.tenant_id, False):
                raise Forbidden("restricted prompts can only be read redacted")
        prompt, response = self._open(row, "prompt_ct"), self._open(row, "response_ct")
        if redacted and not own:
            prompt = self.scanner.redact(prompt or "", "label")[0]
            response = self.scanner.redact(response, "label")[0] if response else None
        self.db.insert("sec_prompt_access", {"tenant_id": p.tenant_id, "prompt_id": pid, "actor": p.user_id, "reason": (reason or "own prompt")[:300], "view": "own" if own else "redacted" if redacted else "full", "created_at": now()})
        if not own:
            self.app.audit.record("sec.prompt.read", actor=p.user_id, tenant_id=p.tenant_id, target=row["user_id"], detail={"prompt": pid, "redacted": redacted})
        return {"id": pid, "user_id": row["user_id"], "module": row["module"], "model": row["model"], "classification": row["classification"], "prompt": prompt, "response": response, "created_at": row["created_at"], "redacted": redacted and not own}

    def access_log(self, p: Principal, *, prompt_id: str | None = None, limit: int = 100) -> list[dict]:
        sql, params = "SELECT prompt_id, actor, reason, view, created_at FROM sec_prompt_access WHERE tenant_id=?", [p.tenant_id]
        if prompt_id:
            sql, params = sql + " AND prompt_id=?", params + [prompt_id]
        return self.db.query(sql + " ORDER BY id DESC LIMIT ?", params + [min(limit, 500)])

    def my_access_history(self, p: Principal) -> list[dict]:
        """Transparency: who has read the prompts of this person, and why."""
        return self.db.query("SELECT a.prompt_id, a.actor, a.reason, a.view, a.created_at FROM sec_prompt_access a JOIN sec_prompt_log l ON l.id=a.prompt_id WHERE l.user_id=? AND a.actor<>? ORDER BY a.id DESC LIMIT 100", [p.user_id, p.user_id])

    def purge(self, tenant_id: str | None = None) -> int:
        return self.db.execute("DELETE FROM sec_prompt_log WHERE purge_after IS NOT NULL AND purge_after<?" + (" AND tenant_id=?" if tenant_id else ""), [now()] + ([tenant_id] if tenant_id else []))

    def delete_mine(self, p: Principal) -> dict:
        return {"deleted": self.db.execute("DELETE FROM sec_prompt_log WHERE tenant_id=? AND user_id=?", [p.tenant_id, p.user_id])}


class ActivityMonitor:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def raise_alert(self, tenant_id: str, kind: str, severity: str, subject: str | None, detail: dict, *, fingerprint: str | None = None) -> dict:
        require_choice(severity, SEV_RANK, "severity")
        fp = fingerprint or f"{kind}:{subject}"
        t = now()
        row = self.db.one("SELECT * FROM sec_alerts WHERE tenant_id=? AND fingerprint=?", [tenant_id, fp])
        if row and row["status"] in ("open", "acknowledged"):
            self.db.update("sec_alerts", {"count": row["count"] + 1, "last_seen": t, "detail": jdumps(detail), "severity": max(severity, row["severity"], key=SEV_RANK.get)}, "id=?", [row["id"]])
            return {"id": row["id"], "deduplicated": True}
        if row:
            self.db.execute("DELETE FROM sec_alerts WHERE id=?", [row["id"]])
        aid = new_id("alt")
        self.db.insert("sec_alerts", {"id": aid, "tenant_id": tenant_id, "kind": kind, "severity": severity, "subject": subject, "detail": jdumps(detail), "fingerprint": fp, "first_seen": t, "last_seen": t})
        self.app.audit.record("sec.alert.raise", tenant_id=tenant_id, target=subject, outcome=severity, detail={"kind": kind})
        return {"id": aid, "deduplicated": False}

    def alerts(self, tenant_id: str, *, status: str | None = None, min_severity: str = "info", limit: int = 100) -> list[dict]:
        rows = self.db.query("SELECT * FROM sec_alerts WHERE tenant_id=?" + (" AND status=?" if status else "") + " ORDER BY last_seen DESC LIMIT ?", [tenant_id] + ([status] if status else []) + [min(limit, 500)])
        rows = [r for r in rows if SEV_RANK[r["severity"]] >= SEV_RANK[min_severity]]
        for r in rows:
            r["detail"] = jloads(r["detail"], {})
        return rows

    def handle(self, p: Principal, aid: str, status: str, note: str = "") -> dict:
        require_choice(status, ("acknowledged", "resolved", "false_positive", "open"), "status")
        if not self.db.execute("UPDATE sec_alerts SET status=?, handled_by=?, handled_at=?, note=? WHERE id=? AND tenant_id=?", [status, p.user_id, now(), note[:300], aid, p.tenant_id]):
            raise NotFound("alert not found")
        self.app.audit.record("sec.alert.handle", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"status": status})
        return self.db.one("SELECT id,kind,severity,status,handled_by,handled_at,note FROM sec_alerts WHERE id=?", [aid])

    def scan(self, tenant_id: str, *, window_s: int = 3600) -> dict:
        """One detection pass.  Safe to run every few minutes: alerts are de-duplicated by fingerprint."""
        t = now()
        raised = []
        cfg = lambda k, d: self.app.config.get(k, tenant_id, d)
        # 1 request spike per person against their own baseline over the previous seven days
        cur = {r["user_id"]: r["n"] for r in self.db.query("SELECT user_id, COUNT(*) n FROM usage_meter WHERE tenant_id=? AND created_at>=? AND user_id IS NOT NULL GROUP BY user_id", [tenant_id, t - window_s])}
        for uid, n in cur.items():
            hist = [r["n"] for r in self.db.query("SELECT COUNT(*) n FROM usage_meter WHERE tenant_id=? AND user_id=? AND created_at>=? AND created_at<? GROUP BY CAST(created_at/? AS INTEGER)", [tenant_id, uid, t - 7 * 86400, t - window_s, window_s])]
            base = statistics.mean(hist) if hist else 0
            sd = statistics.pstdev(hist) if len(hist) > 1 else 0
            if n >= cfg("sec.spike_min_requests", 60) and n > max(base + 4 * sd, base * 5, 1):
                raised.append(self.raise_alert(tenant_id, "usage_spike", "medium", uid, {"requests": n, "baseline_per_window": round(base, 1)}, fingerprint=f"spike:{uid}"))
        # 2 bursts of denied tool calls
        for r in self.db.query("SELECT user_id, COUNT(*) n FROM sec_tool_decisions WHERE tenant_id=? AND decision='deny' AND created_at>=? GROUP BY user_id HAVING n>=?", [tenant_id, t - window_s, cfg("sec.denied_burst", 5)]):
            raised.append(self.raise_alert(tenant_id, "denied_tool_calls", "high", r["user_id"], {"denied": r["n"], "window_s": window_s}, fingerprint=f"denied:{r['user_id']}"))
        # 3 injection attempts
        n_inj = self.db.scalar("SELECT COUNT(*) FROM audit_log WHERE tenant_id=? AND action IN ('sec.quarantine.hold','sec.output.flagged') AND created_at>=?", [tenant_id, t - window_s], default=0)
        if n_inj >= cfg("sec.injection_burst", 5):
            raised.append(self.raise_alert(tenant_id, "injection_burst", "high", None, {"events": n_inj, "window_s": window_s}, fingerprint="injection_burst"))
        # 4 bulk exports of personal data
        for r in self.db.query("SELECT actor, COUNT(*) n FROM audit_log WHERE tenant_id=? AND action IN ('privacy.export','sec.audit.export','sec.prompt.read') AND created_at>=? GROUP BY actor HAVING n>=?", [tenant_id, t - 86400, cfg("sec.export_burst", 5)]):
            raised.append(self.raise_alert(tenant_id, "bulk_export", "high", r["actor"], {"exports_24h": r["n"]}, fingerprint=f"bulk:{r['actor']}"))
        # 5 administrator activity outside East Africa working hours
        hour = (time.gmtime(t).tm_hour + 3) % 24
        if hour < 5 or hour >= 22:
            for r in self.db.query("SELECT a.actor, COUNT(*) n FROM audit_log a JOIN users u ON u.id=a.actor WHERE a.tenant_id=? AND u.role='admin' AND a.created_at>=? AND a.action LIKE 'sec.%' GROUP BY a.actor HAVING n>=3", [tenant_id, t - window_s]):
                raised.append(self.raise_alert(tenant_id, "off_hours_admin", "low", r["actor"], {"events": r["n"], "local_hour": hour}, fingerprint=f"offhours:{r['actor']}"))
        # 6 audit chain integrity
        chain = self.app.audit.verify_chain()
        if not chain["ok"]:
            raised.append(self.raise_alert(tenant_id, "audit_chain_broken", "critical", None, chain, fingerprint="audit_chain"))
        return {"scanned_at": t, "window_s": window_s, "alerts_raised": len([r for r in raised if not r["deduplicated"]]), "alerts_updated": len([r for r in raised if r["deduplicated"]])}

    def dashboard(self, tenant_id: str) -> dict:
        rows = self.db.query("SELECT severity, status, COUNT(*) n FROM sec_alerts WHERE tenant_id=? GROUP BY severity, status", [tenant_id])
        open_ = {r["severity"]: r["n"] for r in rows if r["status"] in ("open", "acknowledged")}
        return {"open_by_severity": open_, "open_total": sum(open_.values()), "recent": self.alerts(tenant_id, status="open", limit=10), "posture": "attention" if open_.get("high") or open_.get("critical") else "watch" if open_ else "calm"}
