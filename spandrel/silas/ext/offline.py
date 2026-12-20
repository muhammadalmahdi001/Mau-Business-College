"""WEB025 Offline Research Fallback - research that keeps working when the internet (or every search provider) does not.

Offline mode is entered explicitly (config ``web.offline_mode`` = ``on``) or automatically when every external provider has an open circuit.  It then answers from what SILAS
already holds: pages users saved, pages in the content cache (even expired ones), the results of earlier searches, and the institutional knowledge base.  Every answer is labelled
offline, with the age of each item and a plain statement of what offline results cannot tell you (anything that changed since they were stored).
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jloads
from .common import canonicalize_url, clean_text, tokens
from .providers import LocalProvider, SearchHit

LIMITS = ("Offline results come from stored copies; anything that changed after the 'stored' date is not reflected.",
          "Search coverage is limited to pages that were saved or previously fetched, plus the institutional knowledge base.")


class OfflineResearch:
    def __init__(self, app, providers, cache):
        self.app, self.db, self.providers, self.cache = app, app.db, providers, cache

    def mode(self, tenant_id: str) -> str:
        m = str(self.app.config.get("web.offline_mode", tenant_id, "auto")).lower()
        return m if m in ("auto", "on", "off") else "auto"

    def is_offline(self, tenant_id: str) -> tuple[bool, str]:
        m = self.mode(tenant_id)
        if m == "on":
            return True, "offline mode is switched on by an administrator"
        if m == "off":
            return False, ""
        rows = [r for r in self.providers.list(tenant_id, enabled_only=True) if r["kind"] != "local"]
        if not rows:
            return True, "no internet search provider is configured"
        if all(r["health"]["state"] == "open" for r in rows):
            return True, "every search provider is currently unreachable (circuit open)"
        return False, ""

    def search(self, p: Principal, query: str, *, limit: int = 10) -> dict:
        t = now()
        hits: list[SearchHit] = LocalProvider("local", self.app, p).search(query, limit=limit, filters={"include_knowledge": True})
        seen = {canonicalize_url(h.url) for h in hits if h.url.startswith("http")}
        q = set(tokens(query))
        # earlier search results the user was shown
        if q:
            rows = self.db.query("SELECT r.canonical_url,r.url,r.title,r.snippet,r.published_at,s.created_at FROM web_search_results r JOIN web_searches s ON s.id=r.search_id "
                                 "WHERE r.tenant_id=? AND s.user_id=? AND s.offline=0 ORDER BY s.created_at DESC LIMIT 600", [p.tenant_id, p.user_id])
            scored = []
            for r in rows:
                if r["canonical_url"] in seen:
                    continue
                words = set(tokens(r["title"] + " " + r["snippet"]))
                cov = len(q & words) / len(q)
                if cov >= 0.5:
                    scored.append((cov, r))
            for cov, r in sorted(scored, key=lambda x: -x[0])[:limit]:
                if r["canonical_url"] in seen:
                    continue
                seen.add(r["canonical_url"])
                hits.append(SearchHit(r["title"], r["url"], r["snippet"], "history", len(hits) + 1, r["published_at"], cov, {"source": "earlier-search", "stored_at": r["created_at"]}))
        out = []
        for h in hits[:limit]:
            stored = h.extra.get("stored_at")
            if stored is None and h.url.startswith("http"):
                row = self.db.one("SELECT fetched_at FROM web_pages WHERE tenant_id=? AND user_id=? AND canonical_url=?", [p.tenant_id, p.user_id, canonicalize_url(h.url)])
                stored = row["fetched_at"] if row else None
            d = h.to_dict()
            d["offline"] = True
            d["stored_at"] = stored
            d["stored_age_days"] = round((t - stored) / 86400, 1) if stored else None
            out.append(d)
        return {"offline": True, "query": query, "results": out, "limitations": list(LIMITS) + ([] if out else ["Nothing stored matches this query: save relevant pages while online or ask an administrator to pre-load sources."])}

    def page(self, p: Principal, url: str) -> dict | None:
        canon = canonicalize_url(url)
        row = self.db.one("SELECT * FROM web_pages WHERE tenant_id=? AND user_id=? AND canonical_url=?", [p.tenant_id, p.user_id, canon])
        if row:
            return {"source": "saved-page", "url": canon, "title": row["title"], "text": row["text"], "published_at": row["published_at"], "stored_at": row["fetched_at"],
                    "stored_age_days": round((now() - row["fetched_at"]) / 86400, 1), "security": jloads(row["security"], {}), "offline": True}
        ent = self.cache.peek(p.tenant_id, "page", canon)
        if ent is not None:
            from .extract import extract_content
            page = extract_content(ent.content, ent.content_type or "text/html", canon)
            return {"source": "cache" + ("" if ent.fresh else " (expired)"), "url": canon, "title": page.title, "text": page.text, "published_at": None, "stored_at": ent.fetched_at,
                    "stored_age_days": round(ent.age_s / 86400, 1), "offline": True, "needs_security_scan": True}
        return None

    def status(self, p: Principal) -> dict:
        off, why = self.is_offline(p.tenant_id)
        saved = self.db.scalar("SELECT COUNT(*) FROM web_pages WHERE tenant_id=? AND user_id=?", [p.tenant_id, p.user_id], default=0)
        c = self.cache.stats(p.tenant_id)
        kn = self.db.scalar("SELECT COUNT(*) FROM documents WHERE tenant_id=? AND approval_state='approved'", [p.tenant_id], default=0) if "documents" in self.db.tables() else None
        return {"offline": off, "reason": why, "mode": self.mode(p.tenant_id), "available": {"saved_pages": saved, "cached_pages": c["by_kind"].get("page", {}).get("entries", 0),
                "cached_pages_fresh": c["by_kind"].get("page", {}).get("fresh", 0), "earlier_searches": self.db.scalar("SELECT COUNT(*) FROM web_searches WHERE tenant_id=? AND user_id=?", [p.tenant_id, p.user_id], default=0),
                "knowledge_documents": kn}, "limitations": list(LIMITS)}
