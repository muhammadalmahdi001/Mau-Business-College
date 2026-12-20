"""WEB001 External Search Provider Interface, WEB017 Search Provider Configuration, WEB018 Search Provider Failover.

``SearchProvider`` is the one contract every search backend implements; adapters are provided for SearXNG (self-hosted meta-search), Brave Search, a configurable JSON API adapter
(for any other service, including institutional search endpoints) and a local index over saved pages and the institutional knowledge base.  Providers are configured per tenant,
API keys are encrypted at rest and never returned.  Each call updates a health record; repeated failures open a circuit so that a dead provider is skipped for a cool-down period
and probed again afterwards, and a search falls over to the next provider by priority.
"""
from __future__ import annotations

import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from abc import ABC, abstractmethod
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

from ..core.db import now
from ..core.security import Principal
from ..core.util import jloads, new_id
from ..errors import Conflict, NotFound, ProviderError, ServiceUnavailable, ValidationError
from .common import canonicalize_url, clean_text, tokens

KINDS = ("searxng", "brave", "json_api", "local")
USER_AGENT = "SILAS-WebResearch/1.0"
MAX_RESPONSE = 2_000_000


class ProviderFailure(ProviderError):
    code = "search_provider_failed"


@dataclass
class SearchHit:
    title: str
    url: str
    snippet: str = ""
    provider: str = ""
    rank: int = 0
    published_at: str | None = None
    provider_score: float | None = None
    extra: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return dict(self.__dict__)


class SearchProvider(ABC):
    kind = "abstract"

    def __init__(self, name: str, base_url: str = "", api_key: str = "", options: dict | None = None):
        self.name, self.base_url, self.api_key, self.options = name, (base_url or "").rstrip("/"), api_key, options or {}

    @abstractmethod
    def search(self, query: str, *, limit: int = 10, filters: dict | None = None, timeout: float = 8.0) -> list[SearchHit]: ...

    def describe(self) -> dict:
        return {"kind": self.kind, "name": self.name, "base_url": self.base_url, "supports": self.supports()}

    def supports(self) -> list[str]:
        return ["query", "limit"]


def http_get_json(url: str, headers: dict | None = None, timeout: float = 8.0) -> dict | list:
    """Admin-configured provider endpoints may be internal (a SearXNG container, an institutional search API), so provider calls are not subject to the SSRF address guard that
    protects *user-supplied* URLs; the scheme is still restricted and the response size is capped."""
    if not url.startswith(("http://", "https://")):
        raise ProviderFailure("provider URL must be http(s)", retryable=False)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:        # noqa: S310 - scheme checked above, host is administrator configuration
            raw = r.read(MAX_RESPONSE + 1)
            enc = r.headers.get("Content-Encoding", "")
    except urllib.error.HTTPError as exc:
        retry = exc.code >= 500 or exc.code == 429
        raise ProviderFailure(f"provider answered HTTP {exc.code}", provider=url, retryable=retry, detail={"status": exc.code}) from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise ProviderFailure(f"provider unreachable: {getattr(exc, 'reason', exc)}"[:200], retryable=True) from exc
    if len(raw) > MAX_RESPONSE:
        raise ProviderFailure("provider response too large", retryable=False)
    if enc == "gzip":
        import gzip
        raw = gzip.decompress(raw)
    try:
        return json.loads(raw)
    except ValueError as exc:
        raise ProviderFailure("provider returned invalid JSON", retryable=False) from exc


def _dig(obj, path: str):
    for part in (path or "").split("."):
        if part == "":
            continue
        if isinstance(obj, list):
            try:
                obj = obj[int(part)]
            except (ValueError, IndexError):
                return None
        elif isinstance(obj, dict):
            obj = obj.get(part)
        else:
            return None
    return obj


class SearxngProvider(SearchProvider):
    kind = "searxng"
    TIME_RANGE = {"d": "day", "w": "week", "m": "month", "y": "year"}

    def search(self, query, *, limit=10, filters=None, timeout=8.0):
        f = filters or {}
        q = {"q": query, "format": "json", "pageno": 1, "safesearch": 1}
        if f.get("language"):
            q["language"] = f["language"]
        if f.get("freshness") in self.TIME_RANGE:
            q["time_range"] = self.TIME_RANGE[f["freshness"]]
        if self.options.get("engines"):
            q["engines"] = ",".join(self.options["engines"])
        data = http_get_json(f"{self.base_url}/search?{urllib.parse.urlencode(q)}", timeout=timeout)
        out = []
        for i, r in enumerate((data or {}).get("results", [])[:limit], 1):
            if r.get("url") and r.get("title"):
                out.append(SearchHit(clean_text(r["title"]), r["url"], clean_text(r.get("content") or "", 500), self.name, i, r.get("publishedDate"), r.get("score"), {"engine": r.get("engine")}))
        return out

    def supports(self):
        return ["query", "limit", "language", "freshness", "site", "filetype"]


class BraveProvider(SearchProvider):
    kind = "brave"

    def __init__(self, name, base_url="", api_key="", options=None):
        super().__init__(name, base_url or "https://api.search.brave.com", api_key, options)

    def search(self, query, *, limit=10, filters=None, timeout=8.0):
        if not self.api_key:
            raise ProviderFailure("Brave Search needs an API key", retryable=False)
        f = filters or {}
        q = {"q": query, "count": min(limit, 20), "safesearch": "moderate"}
        if f.get("freshness") in ("d", "w", "m", "y"):
            q["freshness"] = {"d": "pd", "w": "pw", "m": "pm", "y": "py"}[f["freshness"]]
        if f.get("country"):
            q["country"] = f["country"]
        data = http_get_json(f"{self.base_url}/res/v1/web/search?{urllib.parse.urlencode(q)}", {"X-Subscription-Token": self.api_key}, timeout)
        out = []
        for i, r in enumerate(((data or {}).get("web") or {}).get("results", [])[:limit], 1):
            if r.get("url") and r.get("title"):
                out.append(SearchHit(clean_text(re.sub(r"<[^>]+>", "", r["title"])), r["url"], clean_text(re.sub(r"<[^>]+>", "", r.get("description") or ""), 500), self.name, i,
                                     r.get("page_age") or r.get("age"), None, {"language": r.get("language")}))
        return out

    def supports(self):
        return ["query", "limit", "country", "freshness", "site", "filetype"]


class JsonApiProvider(SearchProvider):
    """Any HTTP+JSON search service.  ``options``: query_param (q), limit_param (limit), results_path ('results' or 'data.items'), fields {title,url,snippet,published_at,score}
    (dotted paths into each result), headers (static), api_key_header + api_key_prefix (how the key is sent), extra_params (static query parameters)."""
    kind = "json_api"

    def search(self, query, *, limit=10, filters=None, timeout=8.0):
        o = self.options
        params = {o.get("query_param", "q"): query, o.get("limit_param", "limit"): limit, **(o.get("extra_params") or {})}
        headers = dict(o.get("headers") or {})
        if self.api_key:
            headers[o.get("api_key_header", "Authorization")] = o.get("api_key_prefix", "Bearer ") + self.api_key
        sep = "&" if "?" in self.base_url else "?"
        data = http_get_json(f"{self.base_url}{sep}{urllib.parse.urlencode(params)}", headers, timeout)
        items = _dig(data, o.get("results_path", "results")) or []
        if not isinstance(items, list):
            raise ProviderFailure("results_path does not point at a list", retryable=False)
        fields = {"title": "title", "url": "url", "snippet": "snippet", "published_at": "published_at", "score": "score", **(o.get("fields") or {})}
        out = []
        for i, it in enumerate(items[:limit], 1):
            title, url = _dig(it, fields["title"]), _dig(it, fields["url"])
            if title and url:
                out.append(SearchHit(clean_text(str(title)), str(url), clean_text(str(_dig(it, fields["snippet"]) or ""), 500), self.name, i, _dig(it, fields["published_at"]), _dig(it, fields["score"])))
        return out


class LocalProvider(SearchProvider):
    """Searches what SILAS already holds: pages saved by users and fresh/stale cached pages (BM25-style term scoring), plus the institutional knowledge base when available."""
    kind = "local"

    def __init__(self, name, app=None, principal: Principal | None = None, **kw):
        super().__init__(name, "", "", kw.get("options"))
        self.app, self.principal = app, principal

    def bind(self, app, principal: Principal) -> "LocalProvider":
        self.app, self.principal = app, principal
        return self

    def search(self, query, *, limit=10, filters=None, timeout=8.0):
        if not self.app or not self.principal:
            return []
        p, db = self.principal, self.app.db
        q = tokens(query)
        if not q:
            return []
        rows = db.query("SELECT url,canonical_url,title,text,published_at,fetched_at FROM web_pages WHERE tenant_id=? AND (user_id=? OR saved=2) ORDER BY fetched_at DESC LIMIT 400", [p.tenant_id, p.user_id])
        df: dict[str, int] = {}
        docs = []
        for r in rows:
            toks = tokens((r["title"] or "") + " " + r["text"][:20000])
            tf: dict[str, int] = {}
            for t in toks:
                tf[t] = tf.get(t, 0) + 1
            docs.append((r, tf, len(toks) or 1))
            for t in set(toks):
                df[t] = df.get(t, 0) + 1
        n, avg = max(1, len(docs)), (sum(d[2] for d in docs) / max(1, len(docs)))
        scored = []
        for r, tf, ln in docs:
            s = 0.0
            for t in q:
                if t in tf:
                    import math
                    idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
                    s += idf * (tf[t] * 2.2) / (tf[t] + 1.2 * (0.25 + 0.75 * ln / avg))
            if r["title"] and any(t in tokens(r["title"]) for t in q):
                s *= 1.25
            if s > 0:
                scored.append((s, r))
        scored.sort(key=lambda x: -x[0])
        out = []
        for i, (s, r) in enumerate(scored[:limit], 1):
            out.append(SearchHit(r["title"] or r["url"], r["url"], self._snippet(r["text"], q), self.name, i, r["published_at"], round(s, 3), {"source": "saved-page"}))
        kn = getattr(self.app, "knowledge", None)
        if kn is not None and filters is None or (filters or {}).get("include_knowledge", True):
            try:
                hits = kn.search.keyword(p, query, top_k=max(3, limit // 2), expand=False)
            except Exception:  # noqa: BLE001 - the knowledge base is an optional extra source here
                hits = []
            for h in hits:
                out.append(SearchHit(h.title, f"silas://knowledge/{h.document_id}", clean_text(h.text, 400), self.name, len(out) + 1, None, float(h.score), {"source": "institutional-knowledge", "document_id": h.document_id}))
        return out[: limit + 5]

    @staticmethod
    def _snippet(text: str, q: list[str], width: int = 260) -> str:
        low = text.lower()
        pos = min((low.find(t) for t in q if low.find(t) >= 0), default=0)
        start = max(0, pos - 60)
        return clean_text(text[start:start + width])


PROVIDER_CLASSES = {"searxng": SearxngProvider, "brave": BraveProvider, "json_api": JsonApiProvider}


class ProviderRegistry:
    CIRCUIT_THRESHOLD = 3

    def __init__(self, app):
        self.app, self.db = app, app.db
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ configuration (WEB017)
    @staticmethod
    def _validate(kind: str, name: str, base_url: str | None, options: dict | None) -> None:
        if kind not in KINDS:
            raise ValidationError(f"kind must be one of {', '.join(KINDS)}")
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{1,39}", name or ""):
            raise ValidationError("provider name must be 2-40 lowercase letters, digits, '-' or '_'")
        if kind in ("searxng", "json_api") and not base_url:
            raise ValidationError(f"{kind} providers need a base_url")
        if base_url:
            sp = urllib.parse.urlsplit(base_url)
            if sp.scheme not in ("http", "https") or not sp.hostname or sp.username or sp.password:
                raise ValidationError("base_url must be an http(s) URL without embedded credentials")
        if kind == "json_api":
            o = options or {}
            if "fields" in o and not isinstance(o["fields"], dict):
                raise ValidationError("options.fields must be an object")
            for k in ("headers", "extra_params"):
                if k in o and not isinstance(o[k], dict):
                    raise ValidationError(f"options.{k} must be an object")

    def _public(self, r: dict, with_health: bool = True) -> dict:
        out = {k: r[k] for k in ("id", "name", "kind", "base_url", "priority", "enabled", "cost_per_search", "daily_quota", "monthly_quota", "data_policy", "key_fingerprint", "created_at", "updated_at")}
        out["enabled"] = bool(out["enabled"])
        out["has_api_key"] = bool(r.get("api_key_ct"))
        out["options"] = jloads(r["options"], {})
        if with_health:
            out["health"] = self.health(r["id"])
        return out

    def create(self, p: Principal, name: str, kind: str, *, base_url: str | None = None, api_key: str | None = None, options: dict | None = None, priority: int = 50,
               cost_per_search: float = 0.0, daily_quota: int | None = None, monthly_quota: int | None = None, data_policy: str = "public", enabled: bool = True) -> dict:
        p.require("web.admin")
        name = (name or "").strip().lower()
        self._validate(kind, name, base_url, options)
        if data_policy not in ("public", "institutional"):
            raise ValidationError("data_policy must be 'public' or 'institutional'")
        if not 0 <= priority <= 1000 or cost_per_search < 0:
            raise ValidationError("priority must be 0-1000 and cost_per_search must not be negative")
        if self.db.one("SELECT id FROM web_providers WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
            raise Conflict(f"a provider called '{name}' already exists")
        pid, ts = new_id("wpv"), now()
        ct = self.app.secret_box.encrypt(api_key) if api_key else None
        self.db.insert("web_providers", {"id": pid, "tenant_id": p.tenant_id, "name": name, "kind": kind, "base_url": base_url, "api_key_ct": ct,
                                         "key_fingerprint": self.app.secret_box.fingerprint(api_key) if api_key else None, "options": json.dumps(options or {}), "priority": priority,
                                         "enabled": int(enabled), "cost_per_search": cost_per_search, "daily_quota": daily_quota, "monthly_quota": monthly_quota, "data_policy": data_policy,
                                         "created_by": p.user_id, "created_at": ts, "updated_at": ts})
        self.db.insert("web_provider_health", {"provider_id": pid, "tenant_id": p.tenant_id, "updated_at": ts})
        self.app.audit.record("web.provider_create", actor=p.user_id, tenant_id=p.tenant_id, target=pid, detail={"name": name, "kind": kind, "key": bool(api_key)})
        return self.get(p, pid)

    def get(self, p: Principal, provider_id: str) -> dict:
        r = self.db.one("SELECT * FROM web_providers WHERE id=? AND tenant_id=?", [provider_id, p.tenant_id])
        if not r:
            raise NotFound("provider not found")
        return self._public(r)

    def list(self, tenant_id: str, *, enabled_only: bool = False) -> list[dict]:
        rows = self.db.query("SELECT * FROM web_providers WHERE tenant_id=?" + (" AND enabled=1" if enabled_only else "") + " ORDER BY priority, name", [tenant_id])
        return [self._public(r) for r in rows]

    def update(self, p: Principal, provider_id: str, **changes) -> dict:
        p.require("web.admin")
        r = self.db.one("SELECT * FROM web_providers WHERE id=? AND tenant_id=?", [provider_id, p.tenant_id])
        if not r:
            raise NotFound("provider not found")
        upd: dict = {}
        for k in ("base_url", "priority", "cost_per_search", "daily_quota", "monthly_quota", "data_policy"):
            if k in changes:
                upd[k] = changes[k]
        if "enabled" in changes:
            upd["enabled"] = int(bool(changes["enabled"]))
        if "options" in changes:
            upd["options"] = json.dumps(changes["options"] or {})
        if changes.get("api_key"):
            upd["api_key_ct"] = self.app.secret_box.encrypt(changes["api_key"])
            upd["key_fingerprint"] = self.app.secret_box.fingerprint(changes["api_key"])
        if changes.get("clear_api_key"):
            upd["api_key_ct"], upd["key_fingerprint"] = None, None
        self._validate(r["kind"], r["name"], upd.get("base_url", r["base_url"]), changes.get("options", jloads(r["options"], {})))
        if upd:
            upd["updated_at"] = now()
            self.db.update("web_providers", upd, "id=?", [provider_id])
            if "enabled" in upd or "base_url" in upd or "api_key_ct" in upd:
                self.reset_health(provider_id)
        self.app.audit.record("web.provider_update", actor=p.user_id, tenant_id=p.tenant_id, target=provider_id, detail={"fields": sorted(k for k in changes if k not in ("api_key",)), "key_rotated": bool(changes.get("api_key"))})
        return self.get(p, provider_id)

    def delete(self, p: Principal, provider_id: str) -> dict:
        p.require("web.admin")
        if not self.db.execute("DELETE FROM web_providers WHERE id=? AND tenant_id=?", [provider_id, p.tenant_id]):
            raise NotFound("provider not found")
        self.db.execute("DELETE FROM web_provider_health WHERE provider_id=?", [provider_id])
        self.app.audit.record("web.provider_delete", actor=p.user_id, tenant_id=p.tenant_id, target=provider_id)
        return {"deleted": provider_id}

    def instantiate(self, row: dict, principal: Principal | None = None) -> SearchProvider:
        if row["kind"] == "local":
            return LocalProvider(row["name"], self.app, principal, options=jloads(row["options"], {}))
        key = self.app.secret_box.decrypt(row["api_key_ct"]) if row.get("api_key_ct") else ""
        return PROVIDER_CLASSES[row["kind"]](row["name"], row.get("base_url") or "", key, jloads(row["options"], {}))

    def ensure_local(self, tenant_id: str) -> None:
        """Every tenant has a 'local' provider (saved pages + knowledge base) so searching still works with no internet provider configured."""
        if not self.db.one("SELECT id FROM web_providers WHERE tenant_id=? AND kind='local'", [tenant_id]):
            ts = now()
            pid = new_id("wpv")
            self.db.insert("web_providers", {"id": pid, "tenant_id": tenant_id, "name": "local", "kind": "local", "base_url": None, "api_key_ct": None, "key_fingerprint": None, "options": "{}",
                                             "priority": 900, "enabled": 1, "cost_per_search": 0.0, "daily_quota": None, "monthly_quota": None, "data_policy": "institutional",
                                             "created_by": "system", "created_at": ts, "updated_at": ts})
            self.db.insert("web_provider_health", {"provider_id": pid, "tenant_id": tenant_id, "updated_at": ts})

    # ------------------------------------------------------------------ health + circuit breaker (WEB018)
    def health(self, provider_id: str) -> dict:
        h = self.db.one("SELECT * FROM web_provider_health WHERE provider_id=?", [provider_id]) or {}
        t = now()
        open_ = bool(h.get("circuit_until") and h["circuit_until"] > t)
        total = (h.get("ok_count") or 0) + (h.get("fail_count") or 0)
        return {"state": "open" if open_ else ("half_open" if h.get("circuit_until") else "closed"), "ok": h.get("ok_count", 0), "failures": h.get("fail_count", 0),
                "consecutive_failures": h.get("consecutive_failures", 0), "success_rate": round((h.get("ok_count") or 0) / total, 3) if total else None, "avg_latency_ms": round(h.get("avg_latency_ms") or 0, 1),
                "last_error": h.get("last_error"), "last_ok_at": h.get("last_ok_at"), "last_fail_at": h.get("last_fail_at"), "retry_at": h.get("circuit_until") if open_ else None}

    def reset_health(self, provider_id: str) -> None:
        self.db.execute("UPDATE web_provider_health SET consecutive_failures=0, circuit_until=NULL, updated_at=? WHERE provider_id=?", [now(), provider_id])

    def record(self, provider_id: str, ok: bool, latency_ms: float, error: str = "") -> None:
        with self._lock:
            h = self.db.one("SELECT * FROM web_provider_health WHERE provider_id=?", [provider_id])
            if not h:
                return
            t = now()
            if ok:
                avg = latency_ms if not h["avg_latency_ms"] else 0.7 * h["avg_latency_ms"] + 0.3 * latency_ms
                self.db.update("web_provider_health", {"ok_count": h["ok_count"] + 1, "consecutive_failures": 0, "last_ok_at": t, "circuit_until": None, "avg_latency_ms": avg, "updated_at": t}, "provider_id=?", [provider_id])
                return
            cf = h["consecutive_failures"] + 1
            upd = {"fail_count": h["fail_count"] + 1, "consecutive_failures": cf, "last_error": error[:300], "last_fail_at": t, "updated_at": t}
            if cf >= self.CIRCUIT_THRESHOLD:
                base = float(self.app.config.get("web.circuit_cooldown_s", "*", 60))
                upd["circuit_until"] = t + min(900.0, base * (2 ** (cf - self.CIRCUIT_THRESHOLD)))
            self.db.update("web_provider_health", upd, "provider_id=?", [provider_id])

    def usable(self, rows: list[dict]) -> list[dict]:
        """Providers whose circuit is closed or whose cool-down has passed (half-open: one probe is allowed)."""
        t, out = now(), []
        for r in rows:
            h = self.db.one("SELECT circuit_until FROM web_provider_health WHERE provider_id=?", [r["id"]]) or {}
            if h.get("circuit_until") and h["circuit_until"] > t:
                continue
            out.append(r)
        return out

    def probe(self, p: Principal, provider_id: str, query: str = "test") -> dict:
        p.require("web.admin")
        row = self.db.one("SELECT * FROM web_providers WHERE id=? AND tenant_id=?", [provider_id, p.tenant_id])
        if not row:
            raise NotFound("provider not found")
        t0 = time.perf_counter()
        try:
            hits = self.instantiate(row, p).search(query, limit=3, timeout=6.0)
            ms = (time.perf_counter() - t0) * 1000
            self.record(provider_id, True, ms)
            return {"ok": True, "results": len(hits), "latency_ms": round(ms, 1), "sample": [h.title for h in hits[:2]]}
        except ProviderError as exc:
            ms = (time.perf_counter() - t0) * 1000
            self.record(provider_id, False, ms, exc.message)
            return {"ok": False, "error": exc.message, "latency_ms": round(ms, 1)}

    # ------------------------------------------------------------------ search with failover (WEB018)
    def search(self, p: Principal, query: str, *, limit: int = 10, filters: dict | None = None, mode: str = "failover", max_providers: int = 3, only: list[str] | None = None,
               skip: set[str] | None = None, timeout: float = 8.0) -> tuple[list[SearchHit], list[dict]]:
        """``mode='failover'`` tries providers in priority order and stops at the first that returns results; ``mode='merge'`` queries up to ``max_providers`` in parallel and
        concatenates.  Returns (hits, attempts); attempts record every provider tried, its outcome and its latency."""
        self.ensure_local(p.tenant_id)
        rows = [r for r in self.db.query("SELECT * FROM web_providers WHERE tenant_id=? AND enabled=1 ORDER BY priority, name", [p.tenant_id])
                if (not only or r["name"] in only) and r["name"] not in (skip or set())]
        attempts: list[dict] = []
        if mode == "merge" and any(r["kind"] != "local" for r in rows):
            rows = [r for r in rows if r["kind"] != "local"]            # a merge compares internet sources; stored pages join only when nothing else is configured
        usable = self.usable(rows)
        for r in rows:
            if r not in usable:
                h = self.health(r["id"])
                attempts.append({"provider": r["name"], "kind": r["kind"], "status": "skipped", "reason": f"circuit open until {int(h['retry_at'] or 0)}"})
        if not usable:
            return [], attempts
        if mode == "merge":
            chosen = usable[:max_providers]
            with ThreadPoolExecutor(max_workers=len(chosen)) as ex:
                futs = [(r, ex.submit(self._call, p, r, query, limit, filters, timeout)) for r in chosen]
                results = [(r, f.result()) for r, f in futs]
            hits: list[SearchHit] = []
            for r, (h, att) in results:
                attempts.append(att)
                hits.extend(h)
            return hits, attempts
        for r in usable[: max(max_providers, 1) + (1 if len(usable) > max_providers else 0)]:
            hits, att = self._call(p, r, query, limit, filters, timeout)
            attempts.append(att)
            if hits:
                return hits, attempts
            if att["status"] == "ok":              # reachable but nothing found: ask the next provider as well, but this is not a failure
                continue
        return [], attempts

    def _call(self, p: Principal, row: dict, query: str, limit: int, filters: dict | None, timeout: float) -> tuple[list[SearchHit], dict]:
        t0 = time.perf_counter()
        att = {"provider": row["name"], "kind": row["kind"], "cost": row["cost_per_search"]}
        try:
            hits = self.instantiate(row, p).search(query, limit=limit, filters=filters, timeout=timeout)
            ms = (time.perf_counter() - t0) * 1000
            self.record(row["id"], True, ms)
            return hits, {**att, "status": "ok", "results": len(hits), "latency_ms": round(ms, 1)}
        except ProviderError as exc:
            ms = (time.perf_counter() - t0) * 1000
            self.record(row["id"], False, ms, exc.message)
            return [], {**att, "status": "failed", "error": exc.message, "retryable": exc.retryable, "latency_ms": round(ms, 1)}
        except Exception as exc:  # noqa: BLE001 - a provider bug must not break the search; it is recorded as a failure
            ms = (time.perf_counter() - t0) * 1000
            self.record(row["id"], False, ms, f"{exc.__class__.__name__}: {exc}")
            return [], {**att, "status": "failed", "error": f"{exc.__class__.__name__}: {exc}"[:200], "retryable": True, "latency_ms": round(ms, 1)}
