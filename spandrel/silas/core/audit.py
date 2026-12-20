"""SIL025 AI Platform Audit Engine - append-only, hash-chained audit log with verification."""
from __future__ import annotations
import threading
from .db import Database, now
from .util import jdumps, jloads, sha256_hex


class AuditEngine:
    def __init__(self, db: Database):
        self.db = db
        self._lock = threading.Lock()

    def record(self, action: str, *, actor: str | None = None, tenant_id: str | None = None, target: str | None = None,
               outcome: str = "ok", detail: dict | None = None) -> int:
        detail = detail or {}
        with self._lock:
            prev = self.db.scalar("SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1", default="")
            ts = now()
            body = jdumps([prev, tenant_id, actor, action, target, outcome, detail, round(ts, 6)])
            h = sha256_hex(body)
            return self.db.insert("audit_log", {"tenant_id": tenant_id, "actor": actor, "action": action, "target": target,
                                                "outcome": outcome, "detail": jdumps(detail), "prev_hash": prev, "hash": h, "created_at": ts})

    def search(self, *, tenant_id=None, actor=None, action=None, since=None, limit=100) -> list[dict]:
        clauses, params = [], []
        for col, val in (("tenant_id", tenant_id), ("actor", actor)):
            if val:
                clauses.append(f"{col}=?"); params.append(val)
        if action:
            clauses.append("action LIKE ?"); params.append(action.replace("*", "%"))
        if since:
            clauses.append("created_at>=?"); params.append(since)
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        rows = self.db.query(f"SELECT * FROM audit_log {where} ORDER BY id DESC LIMIT ?", params + [min(int(limit), 1000)])
        for r in rows:
            r["detail"] = jloads(r["detail"], {})
        return rows

    def verify_chain(self) -> dict:
        """Recompute the hash chain; returns first broken id if tampering is detected."""
        prev = ""
        count = 0
        for r in self.db.query("SELECT * FROM audit_log ORDER BY id ASC"):
            body = jdumps([prev, r["tenant_id"], r["actor"], r["action"], r["target"], r["outcome"], jloads(r["detail"], {}), round(r["created_at"], 6)])
            if r["prev_hash"] != prev or sha256_hex(body) != r["hash"]:
                return {"ok": False, "broken_at": r["id"], "checked": count}
            prev = r["hash"]
            count += 1
        return {"ok": True, "checked": count}
