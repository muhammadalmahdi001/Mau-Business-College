"""WEB019 External Content Cache - tenant-scoped, size-bounded cache of search responses and fetched pages with freshness-aware lifetimes.

Fresh entries are served directly.  Expired entries are kept (up to the size cap) so that a failed refresh, an air-gapped deployment or offline mode (WEB025) can still serve them,
clearly marked stale.  Content is stored zlib-compressed; eviction removes the least-recently-used entries first.
"""
from __future__ import annotations

import re
import zlib
from dataclasses import dataclass

from ..core.db import now
from .common import sha

DEFAULT_TTL = {"search": 3600, "page": 6 * 3600, "robots": 86400}
NEWS_HINTS = ("news", "nation.africa", "standardmedia", "the-star", "citizen.digital", "bbc.", "reuters", "kenyans.co.ke", "businessdailyafrica")
MIN_TTL, MAX_TTL = 60, 14 * 86400


@dataclass
class CacheEntry:
    key: str
    kind: str
    url: str | None
    content: bytes
    content_type: str | None
    status: int | None
    etag: str | None
    last_modified: str | None
    fetched_at: float
    expires_at: float
    hits: int

    @property
    def fresh(self) -> bool:
        return self.expires_at > now()

    @property
    def age_s(self) -> float:
        return max(0.0, now() - self.fetched_at)


def ttl_for(url: str | None, kind: str, headers: dict | None = None, default: float | None = None) -> float:
    """Lifetime for an entry: Cache-Control max-age when the origin gave one, shorter for news, longer for stable documents (PDF, legislation, handbooks)."""
    h = {k.lower(): v for k, v in (headers or {}).items()}
    cc = h.get("cache-control", "")
    if re.search(r"no-store|no-cache|private", cc):
        return MIN_TTL
    m = re.search(r"max-age=(\d+)", cc)
    base = float(m.group(1)) if m else float(default if default is not None else DEFAULT_TTL.get(kind, 3600))
    u = (url or "").lower()
    ctype = h.get("content-type", "")
    if not m and kind == "page":
        if any(n in u for n in NEWS_HINTS):
            base = min(base, 1800)
        elif "pdf" in ctype or u.endswith(".pdf"):
            base = max(base, 3 * 86400)
        elif re.search(r"/(?:act|acts|handbook|policy|policies|regulations?|calendar)\b", u):
            base = max(base, 86400)
    return max(MIN_TTL, min(MAX_TTL, base))


class ContentCache:
    def __init__(self, app):
        self.app, self.db = app, app.db

    @staticmethod
    def key(tenant_id: str, kind: str, ident: str) -> str:
        return sha(f"{tenant_id}|{kind}|{ident}")

    def get(self, tenant_id: str, kind: str, ident: str, *, allow_stale: bool = False) -> CacheEntry | None:
        k = self.key(tenant_id, kind, ident)
        r = self.db.one("SELECT * FROM web_cache WHERE cache_key=? AND tenant_id=?", [k, tenant_id])
        if not r:
            return None
        e = CacheEntry(k, r["kind"], r["url"], zlib.decompress(r["content"]), r["content_type"], r["status"], r["etag"], r["last_modified"], r["fetched_at"], r["expires_at"], r["hits"])
        if not e.fresh and not allow_stale:
            return None
        self.db.execute("UPDATE web_cache SET hits=hits+1,last_hit_at=? WHERE cache_key=?", [now(), k])
        return e

    def peek(self, tenant_id: str, kind: str, ident: str) -> CacheEntry | None:
        """Like get(allow_stale=True) but does not count as a hit (used for revalidation)."""
        k = self.key(tenant_id, kind, ident)
        r = self.db.one("SELECT * FROM web_cache WHERE cache_key=? AND tenant_id=?", [k, tenant_id])
        if not r:
            return None
        return CacheEntry(k, r["kind"], r["url"], zlib.decompress(r["content"]), r["content_type"], r["status"], r["etag"], r["last_modified"], r["fetched_at"], r["expires_at"], r["hits"])

    def put(self, tenant_id: str, kind: str, ident: str, content: bytes, *, url: str | None = None, content_type: str | None = None, status: int | None = 200,
            etag: str | None = None, last_modified: str | None = None, ttl_s: float | None = None) -> str:
        k = self.key(tenant_id, kind, ident)
        ts = now()
        blob = zlib.compress(content, 6)
        row = {"cache_key": k, "tenant_id": tenant_id, "kind": kind, "url": url, "content": blob, "content_type": content_type, "status": status, "etag": etag, "last_modified": last_modified,
               "fetched_at": ts, "expires_at": ts + (ttl_s if ttl_s is not None else DEFAULT_TTL.get(kind, 3600)), "size_bytes": len(blob), "hits": 0, "last_hit_at": ts}
        self.db.execute("DELETE FROM web_cache WHERE cache_key=?", [k])
        self.db.insert("web_cache", row)
        self._evict(tenant_id)
        return k

    def touch(self, tenant_id: str, kind: str, ident: str, ttl_s: float) -> None:
        """A 304 Not Modified response: keep the body, extend its life."""
        self.db.execute("UPDATE web_cache SET fetched_at=?,expires_at=? WHERE cache_key=?", [now(), now() + ttl_s, self.key(tenant_id, kind, ident)])

    def _evict(self, tenant_id: str) -> int:
        cap = int(float(self.app.config.get("web.cache_max_mb", tenant_id, 64)) * 1024 * 1024)
        total = self.db.scalar("SELECT COALESCE(SUM(size_bytes),0) FROM web_cache WHERE tenant_id=?", [tenant_id], default=0)
        removed = 0
        if total <= cap:
            return 0
        for r in self.db.query("SELECT cache_key,size_bytes,expires_at FROM web_cache WHERE tenant_id=? ORDER BY (expires_at<?) DESC, COALESCE(last_hit_at,fetched_at) ASC", [tenant_id, now()]):
            if total <= cap * 0.9:
                break
            self.db.execute("DELETE FROM web_cache WHERE cache_key=?", [r["cache_key"]])
            total -= r["size_bytes"]
            removed += 1
        return removed

    def invalidate(self, tenant_id: str, *, url_prefix: str | None = None, kind: str | None = None) -> int:
        sql, prm = "DELETE FROM web_cache WHERE tenant_id=?", [tenant_id]
        if kind:
            sql += " AND kind=?"
            prm.append(kind)
        if url_prefix:
            sql += " AND url LIKE ?"
            prm.append(url_prefix.replace("%", "") + "%")
        return self.db.execute(sql, prm)

    def purge_expired(self, grace_s: float | None = None) -> int:
        """Removes entries that expired more than ``grace_s`` ago (default 14 days: stale copies stay usable for offline research for that long)."""
        grace = float(self.app.config.get("web.cache_stale_grace_s", "*", 14 * 86400)) if grace_s is None else grace_s
        return self.db.execute("DELETE FROM web_cache WHERE expires_at<?", [now() - grace])

    def stats(self, tenant_id: str) -> dict:
        rows = self.db.query("SELECT kind, COUNT(*) n, COALESCE(SUM(size_bytes),0) bytes, COALESCE(SUM(hits),0) hits, SUM(CASE WHEN expires_at>? THEN 1 ELSE 0 END) fresh "
                             "FROM web_cache WHERE tenant_id=? GROUP BY kind", [now(), tenant_id])
        by = {r["kind"]: {"entries": r["n"], "bytes": r["bytes"], "hits": r["hits"], "fresh": r["fresh"], "stale": r["n"] - r["fresh"]} for r in rows}
        return {"by_kind": by, "entries": sum(v["entries"] for v in by.values()), "bytes": sum(v["bytes"] for v in by.values()),
                "cap_bytes": int(float(self.app.config.get("web.cache_max_mb", tenant_id, 64)) * 1024 * 1024)}
