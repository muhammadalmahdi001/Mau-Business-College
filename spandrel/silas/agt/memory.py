"""AGT011 Agent Memory - what an agent remembers between steps, runs and conversations.

Scopes:  ``run`` (working memory, deleted when the run ends)  |  ``user`` (what this agent knows about *this* user; invisible to other users)  |  ``agent`` (shared facts for every user of
the agent, written only by builders or by agents whose configuration allows it).  Recall is hybrid: BM25-style lexical match, importance, recency (30-day half-life) and use.

Safety: memory is an attack surface (a hostile web page can try to plant a "fact"), so values that look like prompt injection are refused, and secrets (API keys, private keys, passwords,
bearer tokens) are never stored.  Each agent x user has a size cap; when it is exceeded the least valuable entries go first.  Old episodes can be consolidated into summaries.
"""
from __future__ import annotations

import math
import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import new_id
from ..errors import Forbidden, NotFound, ValidationError
from ..ext.common import tokens
from ..ext.security import scan_text
from ..ext.summarize import _stem, extractive_summary

SCOPES = ("run", "user", "agent")
KINDS = ("fact", "note", "episode", "preference", "summary")
SECRET_RX = [(re.compile(p), label) for p, label in [
    (r"-----BEGIN [A-Z ]*PRIVATE KEY-----", "private key"), (r"\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}", "API key"), (r"\bAKIA[0-9A-Z]{16}\b", "cloud access key"),
    (r"(?i)\bbearer\s+[A-Za-z0-9._~+/=-]{20,}", "bearer token"), (r"(?i)\b(?:password|passwd|pwd|secret|api[_ -]?key|token)\s*(?:is|=|:)\s*\S{6,}", "credential"),
    (r"\b[0-9a-f]{40,}\b", "long hex secret"), (r"(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{60,}={0,2}(?![A-Za-z0-9+/])", "encoded secret")]]


class MemoryRefused(ValidationError):
    code = "memory_refused"


def scan_for_storage(value: str) -> None:
    for rx, label in SECRET_RX:
        if rx.search(value):
            raise MemoryRefused(f"not stored: it looks like it contains a {label}. Agents never store credentials.")
    rep = scan_text(value).finish()
    if rep.risk >= 0.6:
        raise MemoryRefused("not stored: the text looks like an instruction aimed at an AI system, which must not become a remembered fact", detail={"risk": rep.risk})


class AgentMemory:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def _cfg(self, key: str, tenant_id: str, default):
        return self.app.config.get(key, tenant_id, default)

    # ------------------------------------------------------------------ write
    def remember(self, p: Principal, agent_id: str, value: str, *, key: str | None = None, kind: str = "note", scope: str = "user", importance: float = 0.5, ttl_days: float | None = None,
                 run_id: str | None = None, allow_agent_scope: bool = False) -> dict:
        if scope not in SCOPES or kind not in KINDS:
            raise ValidationError(f"scope must be one of {SCOPES} and kind one of {KINDS}")
        if scope == "agent" and not (allow_agent_scope or p.can("agt.build")):
            raise Forbidden("only builders (or agents configured for it) may write shared agent memory")
        if scope == "run" and not run_id:
            raise ValidationError("run-scoped memory needs a run")
        value = (value or "").strip()
        cap = int(self._cfg("agt.memory_max_chars", p.tenant_id, 2000))
        if not value:
            raise ValidationError("nothing to remember")
        if len(value) > cap:
            raise ValidationError(f"a memory entry may hold at most {cap} characters")
        if key is not None and not re.fullmatch(r"[A-Za-z0-9_.:-]{1,80}", key):
            raise ValidationError("key must be 1-80 letters, digits or _ . : -")
        scan_for_storage(value)
        importance = max(0.0, min(1.0, float(importance)))
        uid = None if scope == "agent" else p.user_id
        rid = run_id if scope == "run" else None
        t = now()
        exp = t + ttl_days * 86400 if ttl_days else None
        if key:
            ex = self.db.one("SELECT id FROM agt_memory WHERE tenant_id=? AND agent_id=? AND scope=? AND COALESCE(user_id,'')=? AND COALESCE(run_id,'')=? AND mkey=?",
                             [p.tenant_id, agent_id, scope, uid or "", rid or "", key])
            if ex:
                self.db.update("agt_memory", {"value": value, "kind": kind, "tokens": " ".join(tokens(value)), "importance": importance, "expires_at": exp, "updated_at": t}, "id=?", [ex["id"]])
                return self.get(p, ex["id"])
        mid = new_id("agm")
        self.db.insert("agt_memory", {"id": mid, "tenant_id": p.tenant_id, "agent_id": agent_id, "user_id": uid, "scope": scope, "run_id": rid, "mkey": key, "value": value, "kind": kind,
                                      "tokens": " ".join(tokens(value)), "importance": importance, "access_count": 0, "expires_at": exp, "created_at": t, "updated_at": t})
        self._enforce_cap(p.tenant_id, agent_id, uid, scope)
        return self.get(p, mid) if self.db.one("SELECT id FROM agt_memory WHERE id=?", [mid]) else {"id": mid, "evicted": True}

    def _enforce_cap(self, tenant_id: str, agent_id: str, user_id: str | None, scope: str) -> None:
        cap = int(self._cfg("agt.memory_max_items", tenant_id, 500))
        self.db.execute("DELETE FROM agt_memory WHERE tenant_id=? AND agent_id=? AND scope=? AND COALESCE(user_id,'')=? AND expires_at IS NOT NULL AND expires_at<?", [tenant_id, agent_id, scope, user_id or "", now()])
        rows = self.db.query("SELECT id,importance,updated_at,access_count FROM agt_memory WHERE tenant_id=? AND agent_id=? AND scope=? AND COALESCE(user_id,'')=?", [tenant_id, agent_id, scope, user_id or ""])
        if len(rows) <= cap:
            return
        t = now()
        rows.sort(key=lambda r: r["importance"] + 0.3 * math.exp(-(t - r["updated_at"]) / (30 * 86400)) + 0.02 * min(r["access_count"], 10))
        for r in rows[: len(rows) - cap]:
            self.db.execute("DELETE FROM agt_memory WHERE id=?", [r["id"]])

    # ------------------------------------------------------------------ read
    def _visible(self, p: Principal, agent_id: str, scope: str | None, run_id: str | None) -> tuple[str, list]:
        sql = "tenant_id=? AND agent_id=? AND (expires_at IS NULL OR expires_at>?) AND ((scope='agent') OR (scope='user' AND user_id=?) OR (scope='run' AND user_id=? AND run_id=?))"
        prm: list = [p.tenant_id, agent_id, now(), p.user_id, p.user_id, run_id or "-"]
        if scope:
            sql += " AND scope=?"
            prm.append(scope)
        return sql, prm

    def _public(self, r: dict) -> dict:
        return {k: r[k] for k in ("id", "agent_id", "scope", "mkey", "value", "kind", "importance", "access_count", "expires_at", "created_at", "updated_at")}

    def get(self, p: Principal, memory_id: str) -> dict:
        r = self.db.one("SELECT * FROM agt_memory WHERE id=? AND tenant_id=? AND (scope='agent' OR user_id=?)", [memory_id, p.tenant_id, p.user_id])
        if not r:
            raise NotFound("memory entry not found")
        return self._public(r)

    def get_key(self, p: Principal, agent_id: str, key: str, scope: str = "user", run_id: str | None = None) -> dict | None:
        sql, prm = self._visible(p, agent_id, scope, run_id)
        r = self.db.one(f"SELECT * FROM agt_memory WHERE {sql} AND mkey=?", prm + [key])
        if r:
            self.db.execute("UPDATE agt_memory SET access_count=access_count+1 WHERE id=?", [r["id"]])
            return self._public(r)
        return None

    def recall(self, p: Principal, agent_id: str, query: str, *, k: int = 5, scope: str | None = None, kinds: list[str] | None = None, run_id: str | None = None, min_score: float = 0.05,
               fill_important: bool = False) -> list[dict]:
        sql, prm = self._visible(p, agent_id, scope, run_id)
        rows = self.db.query(f"SELECT * FROM agt_memory WHERE {sql} LIMIT 2000", prm)
        if kinds:
            rows = [r for r in rows if r["kind"] in kinds]
        q = [_stem(t) for t in tokens(query)]
        if not rows:
            return []
        n = len(rows)
        docs = [[_stem(t) for t in r["tokens"].split()] for r in rows]
        avg = sum(len(d) for d in docs) / n or 1
        df: dict[str, int] = {}
        for d in docs:
            for t in set(d):
                df[t] = df.get(t, 0) + 1
        t_now = now()
        scored = []
        for r, d in zip(rows, docs):
            tf: dict[str, int] = {}
            for t in d:
                tf[t] = tf.get(t, 0) + 1
            bm = 0.0
            for t in set(q):
                if t in tf:
                    idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
                    bm += idf * tf[t] * 2.2 / (tf[t] + 1.2 * (0.25 + 0.75 * len(d) / avg))
            if q and bm == 0 and not (r["mkey"] and any(t in r["mkey"].lower() for t in q)):
                continue
            recency = math.exp(-(t_now - r["updated_at"]) / (30 * 86400))
            scored.append((bm, recency, r))
        top = max((s[0] for s in scored), default=1.0) or 1.0
        out = []
        for bm, rec, r in scored:
            score = 0.6 * (bm / top) + 0.2 * r["importance"] + 0.15 * rec + 0.05 * min(r["access_count"], 10) / 10
            if score >= min_score:
                out.append((score, r))
        out.sort(key=lambda x: -x[0])
        res = []
        for score, r in out[: max(1, min(k, 20))]:
            self.db.execute("UPDATE agt_memory SET access_count=access_count+1 WHERE id=?", [r["id"]])
            res.append({**self._public(r), "score": round(score, 3)})
        if fill_important and len(res) < k:
            have = {x["id"] for x in res}
            for r in sorted((r for r in rows if r["id"] not in have and r["importance"] >= 0.7), key=lambda r: (-r["importance"], -r["updated_at"])):
                if len(res) >= k:
                    break
                res.append({**self._public(r), "score": round(0.2 * r["importance"], 3), "pinned": True})
        return res

    def list(self, p: Principal, agent_id: str, *, scope: str | None = None, limit: int = 100, offset: int = 0) -> dict:
        sql, prm = self._visible(p, agent_id, scope, None)
        sql = sql.replace("(scope='run' AND user_id=? AND run_id=?)", "(scope='run' AND user_id=? AND run_id=?)")
        rows = self.db.query(f"SELECT * FROM agt_memory WHERE {sql} ORDER BY updated_at DESC LIMIT ? OFFSET ?", prm + [limit, offset])
        return {"total": self.db.scalar(f"SELECT COUNT(*) FROM agt_memory WHERE {sql}", prm, default=0), "items": [self._public(r) for r in rows]}

    # ------------------------------------------------------------------ forget / maintain
    def forget(self, p: Principal, agent_id: str, *, memory_id: str | None = None, key: str | None = None, scope: str | None = None, allow_agent_scope: bool = False) -> dict:
        sql, prm = "tenant_id=? AND agent_id=? AND (user_id=?" + (" OR scope='agent'" if (allow_agent_scope or p.can("agt.build")) else "") + ")", [p.tenant_id, agent_id, p.user_id]
        if memory_id:
            sql += " AND id=?"
            prm.append(memory_id)
        if key:
            sql += " AND mkey=?"
            prm.append(key)
        if scope:
            sql += " AND scope=?"
            prm.append(scope)
        n = self.db.execute(f"DELETE FROM agt_memory WHERE {sql}", prm)
        if (memory_id or key) and not n:
            raise NotFound("memory entry not found")
        return {"forgotten": n}

    def forget_user(self, tenant_id: str, user_id: str) -> int:
        """Right-to-erasure helper: removes everything any agent remembers about one user."""
        return self.db.execute("DELETE FROM agt_memory WHERE tenant_id=? AND user_id=?", [tenant_id, user_id])

    def purge_run(self, run_id: str) -> int:
        return self.db.execute("DELETE FROM agt_memory WHERE scope='run' AND run_id=?", [run_id])

    def purge_expired(self) -> int:
        n = self.db.execute("DELETE FROM agt_memory WHERE expires_at IS NOT NULL AND expires_at<?", [now()])
        n += self.db.execute("DELETE FROM agt_memory WHERE scope='run' AND created_at<?", [now() - 86400])
        return n

    def consolidate(self, p: Principal, agent_id: str, *, older_than_days: float = 14, keep_recent: int = 20) -> dict:
        """Merges old low-importance episodes/notes into one extractive summary entry, keeping the most important items intact."""
        rows = self.db.query("SELECT * FROM agt_memory WHERE tenant_id=? AND agent_id=? AND scope='user' AND user_id=? AND kind IN ('episode','note') AND importance<0.7 ORDER BY updated_at DESC",
                             [p.tenant_id, agent_id, p.user_id])
        old = [r for r in rows[keep_recent:] if r["updated_at"] < now() - older_than_days * 86400]
        if len(old) < 3:
            return {"merged": 0, "summary": None}
        text = " ".join(r["value"].rstrip(".") + "." for r in sorted(old, key=lambda r: r["created_at"]))
        summ = extractive_summary(text, max_sentences=6, max_chars=1200)["summary"] or text[:1200]
        scan_for_storage(summ)
        ids = [r["id"] for r in old]
        self.db.execute(f"DELETE FROM agt_memory WHERE id IN ({','.join('?' * len(ids))})", ids)
        out = self.remember(p, agent_id, summ, kind="summary", importance=0.6, key=None)
        return {"merged": len(ids), "summary": out}
