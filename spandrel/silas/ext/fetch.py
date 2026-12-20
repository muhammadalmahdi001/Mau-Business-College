"""Safe retrieval of external pages for WEB006/WEB008/WEB015: domain policy, SSRF protection, redirect re-validation, size/time limits, robots.txt, caching.

Security properties (each has a test):
  * only http/https, no credentials in URLs;
  * the host must pass the tenant's domain policy (WEB021) and resolve only to public addresses; the connection is then made to the *validated address* (pinned), so DNS
    rebinding between check and connect is not possible;
  * every redirect hop is re-checked; https -> http downgrades are refused;
  * the response body is read incrementally up to ``max_bytes``; gzip/deflate bodies are inflated under the same cap (decompression-bomb guard);
  * only text-like content types are accepted, anything else is refused before the body is read;
  * robots.txt is honoured by default (``web.respect_robots``).
"""
from __future__ import annotations

import http.client
import re
import socket
import ssl
import threading
import time
import urllib.robotparser
import zlib
from dataclasses import dataclass, field
from urllib.parse import urljoin

from ..core.db import now
from ..core.security import Principal
from ..core.util import new_id
from ..errors import ProviderError, ValidationError
from .cache import ContentCache, ttl_for
from .common import UnsafeUrl, canonicalize_url, guard_address, parse_url, resolve_host
from .domains import DomainPolicy

USER_AGENT = "SILAS-WebResearch/1.0 (+MAU BUSINESS COLLEGE research assistant; respects robots.txt)"
TEXT_TYPES = ("text/html", "application/xhtml+xml", "text/plain", "text/markdown", "text/csv", "application/json", "application/ld+json", "application/xml", "text/xml",
              "application/rss+xml", "application/atom+xml", "application/pdf")
MAX_REDIRECTS = 5


class FetchError(ProviderError):
    code = "fetch_failed"

    def __init__(self, message: str, *, retryable: bool = True, detail: dict | None = None):
        super().__init__(message, provider="web", retryable=retryable, detail=detail)


@dataclass
class RawResponse:
    status: int
    headers: dict
    body: bytes
    truncated: bool = False


@dataclass
class Fetched:
    url: str
    final_url: str
    status: int
    content_type: str
    headers: dict
    body: bytes
    from_cache: bool = False
    stale: bool = False
    truncated: bool = False
    redirects: list[str] = field(default_factory=list)
    fetched_at: float = 0.0
    elapsed_ms: float = 0.0
    robots: str = "unchecked"

    def meta(self) -> dict:
        return {"url": self.url, "final_url": self.final_url, "status": self.status, "content_type": self.content_type, "bytes": len(self.body), "from_cache": self.from_cache,
                "stale": self.stale, "truncated": self.truncated, "redirects": self.redirects, "fetched_at": self.fetched_at, "robots": self.robots}


class _PinnedHTTP(http.client.HTTPConnection):
    def __init__(self, host, ip, **kw):
        super().__init__(host, **kw)
        self._ip = ip

    def connect(self):
        self.sock = socket.create_connection((self._ip, self.port), self.timeout)


class _PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self, host, ip, **kw):
        super().__init__(host, context=ssl.create_default_context(), **kw)
        self._ip = ip

    def connect(self):
        sock = socket.create_connection((self._ip, self.port), self.timeout)
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)


def default_transport(method: str, url: str, headers: dict, ip: str, timeout: float, max_bytes: int) -> RawResponse:
    scheme, host, port, path, query, _ = parse_url(url)
    cls = _PinnedHTTPS if scheme == "https" else _PinnedHTTP
    conn = cls(host, ip, port=port or (443 if scheme == "https" else 80), timeout=timeout)
    try:
        conn.request(method, path + (("?" + query) if query else ""), headers={**headers, "Host": host + (f":{port}" if port else "")})
        r = conn.getresponse()
        hdrs = {k.lower(): v for k, v in r.getheaders()}
        ctype = hdrs.get("content-type", "").split(";")[0].strip().lower()
        if r.status == 200 and ctype and not any(ctype.startswith(t) for t in TEXT_TYPES):
            raise FetchError(f"content type '{ctype}' is not supported for web research", retryable=False, detail={"content_type": ctype})
        body, truncated = b"", False
        if method != "HEAD" and r.status not in (204, 304):
            chunks, total = [], 0
            while True:
                chunk = r.read(min(65536, max_bytes + 1 - total))
                if not chunk:
                    break
                chunks.append(chunk)
                total += len(chunk)
                if total > max_bytes:
                    truncated = True
                    break
            body = b"".join(chunks)[:max_bytes]
        return RawResponse(r.status, hdrs, body, truncated)
    except (socket.timeout, TimeoutError) as exc:
        raise FetchError("the site did not respond in time") from exc
    except (OSError, http.client.HTTPException, ssl.SSLError) as exc:
        raise FetchError(f"connection failed: {exc.__class__.__name__}: {exc}"[:240]) from exc
    finally:
        conn.close()


def inflate(body: bytes, encoding: str, max_bytes: int) -> bytes:
    enc = (encoding or "").lower().strip()
    if enc in ("", "identity"):
        return body
    if enc not in ("gzip", "x-gzip", "deflate"):
        raise FetchError(f"unsupported content-encoding '{enc}'", retryable=False)
    wbits = 31 if enc.endswith("gzip") else zlib.MAX_WBITS
    d = zlib.decompressobj(wbits)
    try:
        out = d.decompress(body, max_bytes + 1)
    except zlib.error:
        try:
            out = zlib.decompressobj(-zlib.MAX_WBITS).decompress(body, max_bytes + 1)
        except zlib.error as exc:
            raise FetchError("response body could not be decompressed", retryable=False) from exc
    if len(out) > max_bytes:
        raise FetchError("decompressed response exceeds the size limit", retryable=False, detail={"limit": max_bytes})
    return out


def decode_body(body: bytes, content_type: str = "") -> str:
    m = re.search(r"charset=([\w\-]+)", content_type or "", re.I)
    enc = m.group(1) if m else None
    if not enc:
        mm = re.search(rb"<meta[^>]+charset=[\"']?([\w\-]+)", body[:4096], re.I)
        enc = mm.group(1).decode("ascii", "ignore") if mm else "utf-8"
    for e in (enc, "utf-8", "latin-1"):
        try:
            return body.decode(e)
        except (LookupError, UnicodeDecodeError):
            continue
    return body.decode("utf-8", "replace")


class Fetcher:
    def __init__(self, app, policy: DomainPolicy, cache: ContentCache, *, transport=default_transport, resolver=resolve_host):
        self.app, self.policy, self.cache = app, policy, cache
        self.transport, self.resolver = transport, resolver
        self._last: dict[str, float] = {}
        self._lock = threading.Lock()

    # ---------------------------------------------------------------- settings
    def _cfg(self, key: str, tenant_id: str, default):
        return self.app.config.get(key, tenant_id, default)

    def _private_ok(self, tenant_id: str) -> tuple[str, ...]:
        v = self._cfg("web.allow_private_hosts", tenant_id, [])
        return tuple(str(x).lower() for x in (v if isinstance(v, (list, tuple)) else []))

    def _pace(self, host: str, tenant_id: str) -> None:
        gap = float(self._cfg("web.host_min_interval_s", tenant_id, 0.25))
        if gap <= 0:
            return
        with self._lock:
            wait = self._last.get(host, 0) + gap - time.monotonic()
            self._last[host] = time.monotonic() + max(0.0, wait)
        if wait > 0:
            time.sleep(min(wait, 5.0))

    # ---------------------------------------------------------------- validation
    def validate(self, tenant_id: str, url: str) -> list[str]:
        parse_url(url)
        self.policy.check(tenant_id, url)
        return guard_address(url, self.resolver, self._private_ok(tenant_id))

    # ---------------------------------------------------------------- robots.txt
    def robots_allowed(self, p: Principal, url: str) -> tuple[bool, str]:
        if not bool(self._cfg("web.respect_robots", p.tenant_id, True)):
            return True, "robots.txt not enforced by configuration"
        scheme, host, port, path, query, _ = parse_url(url)
        origin = f"{scheme}://{host}" + (f":{port}" if port else "")
        ent = self.cache.get(p.tenant_id, "robots", origin)
        if ent is None:
            stale = self.cache.peek(p.tenant_id, "robots", origin)
            try:
                raw = self._request(p.tenant_id, origin + "/robots.txt", {"Accept": "text/plain"}, max_bytes=300_000, timeout=6.0)
                status, text = raw[0].status, decode_body(raw[0].body, raw[0].headers.get("content-type", ""))
            except FetchError as exc:
                if stale is not None:                     # the site is unreachable right now: the last known rules still apply
                    status, text = 200, stale.content.decode("utf-8", "replace")
                else:
                    raise FetchError("robots.txt could not be checked because the site is unreachable: " + exc.message, retryable=True) from exc
            if 400 <= status < 500:
                text = ""
            elif status >= 500:
                text = "User-agent: *\nDisallow: /"       # RFC 9309: a server error on robots.txt means 'do not crawl'
            self.cache.put(p.tenant_id, "robots", origin, text.encode("utf-8"), url=origin, ttl_s=3600 if status >= 500 else 86400)
            ent_text = text
        else:
            ent_text = ent.content.decode("utf-8", "replace")
        rp = urllib.robotparser.RobotFileParser()
        rp.parse(ent_text.splitlines())
        ok = rp.can_fetch("SILAS-WebResearch", url) and rp.can_fetch("*", url)
        return ok, "allowed by robots.txt" if ok else "disallowed by the site's robots.txt"

    # ---------------------------------------------------------------- core request with redirects
    def _request(self, tenant_id: str, url: str, headers: dict, *, max_bytes: int, timeout: float) -> tuple[RawResponse, str, list[str]]:
        hops: list[str] = []
        cur = url
        for _ in range(MAX_REDIRECTS + 1):
            addrs = self.validate(tenant_id, cur)
            _, host, _, _, _, _ = parse_url(cur)
            self._pace(host, tenant_id)
            h = {"User-Agent": USER_AGENT, "Accept-Encoding": "gzip, deflate", "Connection": "close", **headers}
            last_exc: Exception | None = None
            raw = None
            for ip in addrs[:3]:
                try:
                    raw = self.transport("GET", cur, h, ip, timeout, max_bytes)
                    break
                except FetchError as exc:
                    last_exc = exc
                    if not exc.retryable:
                        raise
            if raw is None:
                raise last_exc or FetchError("no address could be reached")
            if raw.status in (301, 302, 303, 307, 308) and raw.headers.get("location"):
                nxt = urljoin(cur, raw.headers["location"])
                if cur.startswith("https://") and nxt.startswith("http://"):
                    raise UnsafeUrl("redirect from https to http refused", detail={"from": cur, "to": nxt})
                hops.append(nxt)
                cur = nxt
                continue
            return raw, cur, hops
        raise FetchError(f"too many redirects (more than {MAX_REDIRECTS})", retryable=False, detail={"redirects": hops})

    # ---------------------------------------------------------------- public API
    def fetch(self, p: Principal, url: str, *, use_cache: bool = True, allow_stale: bool = False, max_bytes: int | None = None, timeout: float | None = None,
              check_robots: bool = True) -> Fetched:
        t0 = time.perf_counter()
        canon = canonicalize_url(url)
        self.policy.check(p.tenant_id, canon)
        cap = int(max_bytes or self._cfg("web.max_fetch_bytes", p.tenant_id, 3_000_000))
        old = self.cache.peek(p.tenant_id, "page", canon) if use_cache else None
        if old is not None and old.fresh:
            self.cache.get(p.tenant_id, "page", canon)
            return self._from_entry(url, old, stale=False, ms=(time.perf_counter() - t0) * 1000)
        robots = "unchecked"
        if check_robots:
            self.validate(p.tenant_id, canon)
            ok, why = self.robots_allowed(p, canon)
            robots = why
            if not ok:
                raise FetchError("this page may not be fetched: " + why, retryable=False, detail={"url": canon, "robots": why})
        cond = {}
        if old is not None:
            if old.etag:
                cond["If-None-Match"] = old.etag
            if old.last_modified:
                cond["If-Modified-Since"] = old.last_modified
        try:
            raw, final, hops = self._request(p.tenant_id, canon, {"Accept": "text/html,application/xhtml+xml,text/plain,application/json,application/pdf;q=0.8,*/*;q=0.1", **cond},
                                             max_bytes=cap, timeout=float(timeout or self._cfg("web.fetch_timeout_s", p.tenant_id, 12)))
        except (FetchError, UnsafeUrl) as exc:
            if old is not None and (allow_stale or bool(self._cfg("web.serve_stale_on_error", p.tenant_id, True))) and isinstance(exc, FetchError) and exc.retryable:
                return self._from_entry(url, old, stale=True, ms=(time.perf_counter() - t0) * 1000)
            raise
        self.app.db.insert("web_usage", {"id": new_id("wu"), "tenant_id": p.tenant_id, "user_id": p.user_id, "provider": "fetch", "kind": "fetch", "units": 1, "cost": 0.0, "created_at": now()})
        hdrs = raw.headers
        if raw.status == 304 and old is not None:
            self.cache.touch(p.tenant_id, "page", canon, ttl_for(canon, "page", hdrs))
            return self._from_entry(url, old, stale=False, ms=(time.perf_counter() - t0) * 1000, redirects=hops, final=final)
        if raw.status >= 500 or raw.status == 429:
            if old is not None and bool(self._cfg("web.serve_stale_on_error", p.tenant_id, True)):
                return self._from_entry(url, old, stale=True, ms=(time.perf_counter() - t0) * 1000)
            raise FetchError(f"the site answered HTTP {raw.status}", retryable=True, detail={"status": raw.status})
        if raw.status >= 400:
            raise FetchError(f"the site answered HTTP {raw.status}", retryable=False, detail={"status": raw.status})
        body = inflate(raw.body, hdrs.get("content-encoding", ""), cap)
        ctype = hdrs.get("content-type", "text/plain")
        res = Fetched(canon, canonicalize_url(final), raw.status, ctype.split(";")[0].strip().lower(), hdrs, body, False, False, raw.truncated, hops, now(), (time.perf_counter() - t0) * 1000, robots)
        if use_cache and raw.status == 200 and not raw.truncated:
            self.cache.put(p.tenant_id, "page", canon, body, url=canon, content_type=ctype, status=raw.status, etag=hdrs.get("etag"), last_modified=hdrs.get("last-modified"),
                           ttl_s=ttl_for(canon, "page", hdrs, self._cfg("web.page_ttl_s", p.tenant_id, None)))
        return res

    @staticmethod
    def _from_entry(url, e, *, stale: bool, ms: float, redirects=None, final=None) -> Fetched:
        return Fetched(canonicalize_url(url), final or e.url or url, e.status or 200, (e.content_type or "text/html").split(";")[0].strip().lower(), {"content-type": e.content_type or "",
                       "etag": e.etag or "", "last-modified": e.last_modified or ""}, e.content, True, stale, False, redirects or [], e.fetched_at, ms, "cached")
