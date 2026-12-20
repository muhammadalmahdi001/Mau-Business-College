"""SIL022 AI Exception Management - fingerprinted, de-duplicated exception capture with triage state."""
from __future__ import annotations
import re, traceback
from .db import Database, now
from .util import jdumps, jloads, sha256_hex


class ExceptionManager:
    def __init__(self, db: Database):
        self.db = db

    @staticmethod
    def fingerprint(exc: BaseException) -> str:
        tb = traceback.extract_tb(exc.__traceback__)
        frames = [f"{f.filename.split('/')[-1]}:{f.name}" for f in tb[-3:]]
        msg = re.sub(r"\d+", "N", str(exc))[:120]
        return sha256_hex("|".join([type(exc).__name__, msg] + frames))[:24]

    def capture(self, exc: BaseException, context: dict | None = None) -> str:
        fp = self.fingerprint(exc)
        stack = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))[-6000:]
        ts = now()
        updated = self.db.execute("UPDATE exceptions SET count=count+1,last_seen=?,context=?,status=CASE WHEN status='resolved' THEN 'open' ELSE status END WHERE fingerprint=?",
                                  [ts, jdumps(context or {}), fp])
        if not updated:
            self.db.insert("exceptions", {"fingerprint": fp, "type": type(exc).__name__, "message": str(exc)[:1000], "stack": stack,
                                          "context": jdumps(context or {}), "count": 1, "first_seen": ts, "last_seen": ts})
        return fp

    def list(self, status: str | None = None, limit: int = 100) -> list[dict]:
        rows = self.db.query("SELECT * FROM exceptions " + ("WHERE status=? " if status else "") + "ORDER BY last_seen DESC LIMIT ?",
                             ([status] if status else []) + [limit])
        for r in rows:
            r["context"] = jloads(r["context"], {})
        return rows

    def set_status(self, fingerprint: str, status: str) -> bool:
        if status not in ("open", "acknowledged", "resolved", "ignored"):
            raise ValueError("bad status")
        return bool(self.db.execute("UPDATE exceptions SET status=? WHERE fingerprint=?", [status, fingerprint]))

    def stats(self) -> dict:
        rows = self.db.query("SELECT status, COUNT(*) c, COALESCE(SUM(count),0) occ FROM exceptions GROUP BY status")
        return {r["status"]: {"distinct": r["c"], "occurrences": r["occ"]} for r in rows}
