"""SIL009 AI Session Manager - TTL sessions with sliding expiry, per-user caps and context bag."""
from __future__ import annotations
from ..errors import AuthError, Forbidden, NotFound, ValidationError
from .db import Database, now
from .security import Principal
from .util import jdumps, jloads, new_id


class SessionManager:
    def __init__(self, db: Database, ttl_s: float = 3600, max_active_per_user: int = 20):
        self.db, self.ttl, self.max_active = db, ttl_s, max_active_per_user

    def create(self, p: Principal, *, channel: str = "web", context: dict | None = None) -> dict:
        self.expire_stale()
        active = self.db.scalar("SELECT COUNT(*) FROM ai_sessions WHERE tenant_id=? AND user_id=? AND state='active'", [p.tenant_id, p.user_id], default=0)
        if active >= self.max_active:  # evict least recently used rather than refusing
            old = self.db.one("SELECT id FROM ai_sessions WHERE tenant_id=? AND user_id=? AND state='active' ORDER BY last_active ASC LIMIT 1", [p.tenant_id, p.user_id])
            if old:
                self.close(old["id"], p)
        sid, t = new_id("ses"), now()
        self.db.insert("ai_sessions", {"id": sid, "tenant_id": p.tenant_id, "user_id": p.user_id, "channel": channel, "state": "active",
                                       "context": jdumps(context or {}), "created_at": t, "last_active": t, "expires_at": t + self.ttl})
        return self.get(sid, p)

    def get(self, sid: str, p: Principal, *, touch: bool = False) -> dict:
        r = self.db.one("SELECT * FROM ai_sessions WHERE id=?", [sid])
        if not r or r["tenant_id"] != p.tenant_id:
            raise NotFound("session not found")
        if r["user_id"] != p.user_id and p.role != "admin":
            raise NotFound("session not found")
        if r["state"] != "active" or r["expires_at"] < now():
            raise AuthError("session expired or closed")
        if touch:
            t = now()
            self.db.execute("UPDATE ai_sessions SET last_active=?,expires_at=? WHERE id=?", [t, t + self.ttl, sid])
            r["last_active"], r["expires_at"] = t, t + self.ttl
        r["context"] = jloads(r["context"], {})
        return r

    def update_context(self, sid: str, p: Principal, patch: dict) -> dict:
        s = self.get(sid, p, touch=True)
        ctx = {**s["context"], **patch}
        if len(jdumps(ctx)) > 32_000:
            raise ValidationError("session context too large")
        self.db.execute("UPDATE ai_sessions SET context=? WHERE id=?", [jdumps(ctx), sid])
        s["context"] = ctx
        return s

    def close(self, sid: str, p: Principal) -> None:
        r = self.db.one("SELECT user_id,tenant_id FROM ai_sessions WHERE id=?", [sid])
        if not r or r["tenant_id"] != p.tenant_id:
            raise NotFound("session not found")
        if r["user_id"] != p.user_id and p.role != "admin":
            raise NotFound("session not found")
        self.db.execute("UPDATE ai_sessions SET state='closed' WHERE id=?", [sid])

    def expire_stale(self) -> int:
        return self.db.execute("UPDATE ai_sessions SET state='expired' WHERE state='active' AND expires_at<?", [now()])

    def list(self, p: Principal) -> list[dict]:
        rows = self.db.query("SELECT id,channel,state,created_at,last_active,expires_at FROM ai_sessions WHERE tenant_id=? AND user_id=? ORDER BY last_active DESC LIMIT 100",
                             [p.tenant_id, p.user_id])
        return rows
