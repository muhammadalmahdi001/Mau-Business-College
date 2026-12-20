"""WEB016 Search History - each person's searches and the results they were shown: list, filter, search within, re-run, export, delete, retention.

History is personal: a user sees only their own.  Administrators see aggregate statistics (top domains, volumes) but not other people's queries.  Entries older than the retention
period (config ``web.history_retention_days``, default 90) are purged by a scheduled job; a person can delete one entry or everything at any time.
"""
from __future__ import annotations

import csv
import io
import json

from ..core.db import now
from ..core.security import Principal
from ..core.util import jloads, jdumps, new_id
from ..errors import NotFound, ValidationError


class SearchHistory:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def record(self, p: Principal, *, query: str, sent_query: str, mode: str, providers: list[str], attempts: list[dict], n_raw: int, results: list[dict], from_cache: bool, offline: bool,
               cost: float, latency_ms: float, status: str = "ok", context_ref: str | None = None) -> str:
        sid = new_id("wsr")
        self.db.insert("web_searches", {"id": sid, "tenant_id": p.tenant_id, "user_id": p.user_id, "query": query[:500], "sent_query": sent_query[:500], "mode": mode, "providers": jdumps(providers),
                                        "attempts": jdumps(attempts), "n_raw": n_raw, "n_results": len(results), "from_cache": int(from_cache), "offline": int(offline), "cost": cost,
                                        "latency_ms": round(latency_ms, 1), "status": status, "context_ref": context_ref, "created_at": now()})
        for i, r in enumerate(results, 1):
            self.db.insert("web_search_results", {"id": new_id("wsx"), "search_id": sid, "tenant_id": p.tenant_id, "rank": i, "url": r["url"][:1000], "canonical_url": r["canonical_url"][:1000],
                                                  "domain": r["domain"], "title": (r.get("title") or "")[:300], "snippet": (r.get("snippet") or "")[:600], "provider": ",".join(r.get("providers", [])),
                                                  "score": float(r.get("score", 0)), "published_at": r.get("published_at"), "meta": jdumps({"flags": r.get("flags", []), "kind": r.get("kind")})})
        return sid

    def list(self, p: Principal, *, q: str | None = None, since: float | None = None, until: float | None = None, mode: str | None = None, domain: str | None = None,
             limit: int = 25, offset: int = 0) -> dict:
        sql = "FROM web_searches s WHERE s.tenant_id=? AND s.user_id=?"
        prm: list = [p.tenant_id, p.user_id]
        if q:
            sql += " AND (LOWER(s.query) LIKE ? OR LOWER(s.sent_query) LIKE ?)"
            prm += [f"%{q.lower()}%"] * 2
        if since:
            sql += " AND s.created_at>=?"
            prm.append(since)
        if until:
            sql += " AND s.created_at<=?"
            prm.append(until)
        if mode:
            sql += " AND s.mode=?"
            prm.append(mode)
        if domain:
            sql += " AND EXISTS (SELECT 1 FROM web_search_results r WHERE r.search_id=s.id AND r.domain LIKE ?)"
            prm.append(f"%{domain.lower()}%")
        total = self.db.scalar("SELECT COUNT(*) " + sql, prm, default=0)
        rows = self.db.query("SELECT s.id,s.query,s.sent_query,s.mode,s.providers,s.n_results,s.from_cache,s.offline,s.cost,s.latency_ms,s.status,s.created_at " + sql +
                             " ORDER BY s.created_at DESC LIMIT ? OFFSET ?", prm + [max(1, min(limit, 200)), max(0, offset)])
        for r in rows:
            r["providers"] = jloads(r["providers"], [])
            r["from_cache"], r["offline"] = bool(r["from_cache"]), bool(r["offline"])
        return {"total": total, "items": rows, "limit": limit, "offset": offset}

    def get(self, p: Principal, search_id: str) -> dict:
        s = self.db.one("SELECT * FROM web_searches WHERE id=? AND tenant_id=? AND user_id=?", [search_id, p.tenant_id, p.user_id])
        if not s:
            raise NotFound("search not found")
        res = self.db.query("SELECT rank,url,canonical_url,domain,title,snippet,provider,score,published_at,meta FROM web_search_results WHERE search_id=? ORDER BY rank", [search_id])
        for r in res:
            r["meta"] = jloads(r["meta"], {})
        s["providers"], s["attempts"] = jloads(s["providers"], []), jloads(s["attempts"], [])
        s["results"] = res
        return s

    def delete(self, p: Principal, search_id: str) -> dict:
        if not self.db.one("SELECT id FROM web_searches WHERE id=? AND tenant_id=? AND user_id=?", [search_id, p.tenant_id, p.user_id]):
            raise NotFound("search not found")
        self.db.execute("DELETE FROM web_search_results WHERE search_id=?", [search_id])
        self.db.execute("DELETE FROM web_searches WHERE id=?", [search_id])
        return {"deleted": search_id}

    def clear(self, p: Principal, *, before: float | None = None) -> dict:
        ids = [r["id"] for r in self.db.query("SELECT id FROM web_searches WHERE tenant_id=? AND user_id=?" + (" AND created_at<?" if before else ""), [p.tenant_id, p.user_id] + ([before] if before else []))]
        for i in ids:
            self.db.execute("DELETE FROM web_search_results WHERE search_id=?", [i])
            self.db.execute("DELETE FROM web_searches WHERE id=?", [i])
        self.app.audit.record("web.history_clear", actor=p.user_id, tenant_id=p.tenant_id, detail={"deleted": len(ids)})
        return {"deleted": len(ids)}

    def export(self, p: Principal, fmt: str = "json") -> tuple[bytes, str, str]:
        rows = []
        for h in self.list(p, limit=200)["items"]:
            full = self.get(p, h["id"])
            rows.append(full)
        if fmt == "json":
            return json.dumps({"exported_at": now(), "user_id": p.user_id, "searches": rows}, default=str, indent=1).encode(), "application/json", "search-history.json"
        if fmt == "csv":
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["searched_at", "query", "rank", "title", "url", "provider", "score"])
            for s in rows:
                for r in s["results"] or [{"rank": "", "title": "", "url": "", "provider": "", "score": ""}]:
                    w.writerow([s["created_at"], s["query"], r["rank"], r["title"], r["url"], r["provider"], r["score"]])
            return buf.getvalue().encode("utf-8"), "text/csv", "search-history.csv"
        raise ValidationError("format must be json or csv")

    def purge(self, tenant_id: str | None = None) -> int:
        days = float(self.app.config.get("web.history_retention_days", tenant_id or "*", 90))
        cutoff = now() - days * 86400
        old = [r["id"] for r in self.db.query("SELECT id FROM web_searches WHERE created_at<?", [cutoff])]
        for i in old:
            self.db.execute("DELETE FROM web_search_results WHERE search_id=?", [i])
            self.db.execute("DELETE FROM web_searches WHERE id=?", [i])
        self.db.execute("DELETE FROM web_pages WHERE saved=0 AND fetched_at<?", [cutoff])
        return len(old)

    def stats(self, p: Principal, *, own: bool = True, days: int = 30) -> dict:
        since = now() - days * 86400
        scope, prm = ("tenant_id=? AND user_id=?", [p.tenant_id, p.user_id]) if own else ("tenant_id=?", [p.tenant_id])
        if not own:
            p.require("web.admin")
        t = self.db.one(f"SELECT COUNT(*) n, COALESCE(SUM(cost),0) cost, COALESCE(AVG(latency_ms),0) lat, SUM(offline) off, SUM(from_cache) cached FROM web_searches WHERE {scope} AND created_at>=?", prm + [since]) or {}
        doms = self.db.query(f"SELECT domain, COUNT(*) n FROM web_search_results WHERE {scope} AND search_id IN (SELECT id FROM web_searches WHERE {scope} AND created_at>=?) GROUP BY domain ORDER BY n DESC LIMIT 10",
                             prm + prm + [since])
        return {"days": days, "searches": t.get("n", 0), "cost": round(t.get("cost") or 0, 5), "avg_latency_ms": round(t.get("lat") or 0, 1), "offline_searches": t.get("off") or 0, "cached_searches": t.get("cached") or 0,
                "top_domains": doms, "scope": "own" if own else "tenant-aggregate"}
