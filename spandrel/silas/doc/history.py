"""DOC025 Document Processing History: an append-only, hash-chained log per document of everything done to it (ingest, summarise, translate, share, ...).

Each entry commits to its predecessor (`prev_hash`), the actor, parameters, a digest of the result, the model used and token counts, so tampering with or deleting an
entry is detectable by ``verify``.  Large results are stored as digests + small previews, never in full.
"""
from __future__ import annotations
import hashlib
import threading

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import ValidationError

GENESIS = "0" * 64


def _preview(v, n: int = 240):
    if isinstance(v, str):
        return v if len(v) <= n else v[:n] + f"... [{len(v)} chars]"
    if isinstance(v, dict):
        return {k: _preview(x, n) for k, x in list(v.items())[:30]}
    if isinstance(v, list):
        return [_preview(x, n) for x in v[:20]] + ([f"... +{len(v) - 20} more"] if len(v) > 20 else [])
    return v


class HistoryLog:
    def __init__(self, app):
        self.app, self.db = app, app.db
        self._lock = threading.Lock()

    def record(self, tenant_id: str, file_id: str, action: str, *, actor: str | None = None, params: dict | None = None, result: dict | None = None,
               model: str | None = None, tokens_in: int = 0, tokens_out: int = 0) -> dict:
        params, result = _preview(params or {}), _preview(result or {})
        with self._lock:
            last = self.db.one("SELECT seq, hash FROM doc_history WHERE file_id=? ORDER BY seq DESC LIMIT 1", [file_id])
            seq, prev = (last["seq"] + 1, last["hash"]) if last else (1, GENESIS)
            ts = now()
            digest = hashlib.sha256(jdumps([prev, file_id, seq, action, actor, params, result, model, tokens_in, tokens_out, round(ts, 6)]).encode()).hexdigest()
            row = {"id": new_id("dh"), "tenant_id": tenant_id, "file_id": file_id, "seq": seq, "action": action, "actor": actor, "params": jdumps(params), "result": jdumps(result),
                   "model": model, "tokens_in": tokens_in, "tokens_out": tokens_out, "prev_hash": prev, "hash": digest, "created_at": ts}
            self.db.insert("doc_history", row)
        return {k: row[k] for k in ("seq", "action", "hash")}

    def list(self, p: Principal, file_id: str, *, action: str | None = None, since_seq: int = 0, limit: int = 100) -> list[dict]:
        q, args = "SELECT seq, action, actor, params, result, model, tokens_in, tokens_out, hash, created_at FROM doc_history WHERE file_id=? AND tenant_id=? AND seq>?", [file_id, p.tenant_id, since_seq]
        if action:
            q += " AND action=?"; args.append(action)
        rows = self.db.query(q + " ORDER BY seq LIMIT ?", args + [min(limit, 500)])
        return [{**r, "params": jloads(r["params"], {}), "result": jloads(r["result"], {})} for r in rows]

    def verify(self, p: Principal, file_id: str) -> dict:
        rows = self.db.query("SELECT * FROM doc_history WHERE file_id=? AND tenant_id=? ORDER BY seq", [file_id, p.tenant_id])
        prev, problems = GENESIS, []
        for i, r in enumerate(rows, 1):
            if r["seq"] != i:
                problems.append({"seq": r["seq"], "problem": f"sequence gap (expected {i})"})
            if r["prev_hash"] != prev:
                problems.append({"seq": r["seq"], "problem": "prev_hash does not match previous entry"})
            digest = hashlib.sha256(jdumps([r["prev_hash"], file_id, r["seq"], r["action"], r["actor"], jloads(r["params"], {}), jloads(r["result"], {}), r["model"],
                                            r["tokens_in"], r["tokens_out"], round(r["created_at"], 6)]).encode()).hexdigest()
            if digest != r["hash"]:
                problems.append({"seq": r["seq"], "problem": "entry content does not match its hash"})
            prev = r["hash"]
        return {"ok": not problems, "entries": len(rows), "head": prev, "problems": problems}

    def summary(self, p: Principal, file_id: str) -> dict:
        rows = self.db.query("SELECT action, COUNT(*) n, SUM(tokens_in) ti, SUM(tokens_out) to_, MAX(created_at) last FROM doc_history WHERE file_id=? AND tenant_id=? GROUP BY action ORDER BY n DESC", [file_id, p.tenant_id])
        models = self.db.query("SELECT model, COUNT(*) n FROM doc_history WHERE file_id=? AND tenant_id=? AND model IS NOT NULL GROUP BY model", [file_id, p.tenant_id])
        return {"actions": [{"action": r["action"], "count": r["n"], "tokens_in": r["ti"] or 0, "tokens_out": r["to_"] or 0, "last_at": r["last"]} for r in rows],
                "models": {m["model"]: m["n"] for m in models}, "total_tokens": sum((r["ti"] or 0) + (r["to_"] or 0) for r in rows)}

    def user_activity(self, p: Principal, *, since: float | None = None, limit: int = 100) -> list[dict]:
        """The caller's own processing activity across documents (admins see the tenant)."""
        q, args = "SELECT file_id, seq, action, model, created_at FROM doc_history WHERE tenant_id=?", [p.tenant_id]
        if not p.can("platform.admin"):
            q += " AND actor=?"; args.append(p.user_id)
        if since:
            q += " AND created_at>?"; args.append(since)
        return self.db.query(q + " ORDER BY created_at DESC LIMIT ?", args + [min(limit, 500)])

    def require_valid(self, p: Principal, file_id: str):
        rep = self.verify(p, file_id)
        if not rep["ok"]:
            raise ValidationError("processing history failed verification", detail=rep)
        return rep
