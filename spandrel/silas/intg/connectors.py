"""INTG001 MAU Portal API Integration, INTG002 LMS API Integration (and the transport every other INTG feature uses).

A *connector* is a named, tenant-scoped description of one external system: base URL, how to authenticate, which endpoints it exposes under logical names, and options (timeout, retries, page size).
Secrets live encrypted (platform secret box), are never returned, and are only decrypted to build a request.

``HttpConnector`` is the client: JSON in and out, bounded timeouts and response size, retries with back-off on network errors, 429 and 5xx (honouring Retry-After), a circuit breaker so a dead portal
is not hammered, request signing for portals that want it, pagination helpers, an SSRF guard, and a cross-system audit entry for every call.  SILAS never *depends* on a connector being up: callers
catch ``ServiceUnavailable`` and fall back to what SILAS already holds.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import re
import socket
import threading
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ProviderError, ServiceUnavailable, ValidationError
from .common import Clock, backoff_s, correlation_id

KINDS = ("portal", "lms", "library", "support", "notify", "other")
AUTH_TYPES = ("none", "bearer", "api_key", "basic", "hmac")
MAX_RESPONSE = 5 * 1024 * 1024
DEFAULT_ENDPOINTS = {
    "portal": {"users": "/api/users", "students": "/api/students", "trainers": "/api/trainers", "staff": "/api/staff", "roles": "/api/roles", "programmes": "/api/programmes", "courses": "/api/courses",
               "calendar": "/api/calendar", "timetable": "/api/timetable", "student_record": "/api/students/{ref}/record", "ping": "/api/health"},
    "lms": {"content": "/api/courses/{course}/content", "courses": "/api/courses", "resources": "/api/resources", "ping": "/api/ping"},
    "library": {"loans": "/api/members/{ref}/loans", "fines": "/api/members/{ref}/fines", "ping": "/api/ping"},
    "support": {"tickets": "/api/tickets", "ticket": "/api/tickets/{ref}", "ping": "/api/ping"},
    "notify": {"send": "/api/notifications", "ping": "/api/ping"},
}


@dataclass
class Response:
    status: int
    data: object
    headers: dict
    ms: float


class CircuitBreaker:
    """closed -> open after ``threshold`` consecutive failures -> half-open after ``cooldown`` seconds (one probe) -> closed on success."""

    def __init__(self, threshold: int = 5, cooldown: float = 60.0):
        self.threshold, self.cooldown = threshold, cooldown
        self.failures, self.opened_at, self.probing = 0, None, False
        self._lock = threading.Lock()

    @property
    def state(self) -> str:
        if self.opened_at is None:
            return "closed"
        return "half_open" if Clock.now() - self.opened_at >= self.cooldown else "open"

    def allow(self) -> bool:
        with self._lock:
            s = self.state
            if s == "closed":
                return True
            if s == "half_open" and not self.probing:
                self.probing = True
                return True
            return False

    def success(self) -> None:
        with self._lock:
            self.failures, self.opened_at, self.probing = 0, None, False

    def failure(self) -> None:
        with self._lock:
            self.failures += 1
            self.probing = False
            if self.failures >= self.threshold or self.opened_at is not None:
                self.opened_at = Clock.now()


def check_url(url: str, *, allow_loopback: bool, allow_private: bool) -> str:
    """SSRF guard: only http(s), never cloud metadata or link-local, loopback and private ranges only when the institution allows them."""
    p = urllib.parse.urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValidationError("connector URLs must be http or https")
    if p.username or p.password:
        raise ValidationError("do not put credentials in the URL")
    try:
        infos = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except socket.gaierror as exc:
        raise ValidationError(f"host '{p.hostname}' cannot be resolved") from exc
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_link_local or ip.is_multicast or ip.is_unspecified or str(ip).startswith("169.254."):
            raise ValidationError("that address is not allowed (link-local or metadata range)")
        if ip.is_loopback and not allow_loopback:
            raise ValidationError("loopback addresses are not allowed")
        if ip.is_private and not ip.is_loopback and not allow_private:
            raise ValidationError("private network addresses are not allowed for this institution")
    return url


class ConnectorRegistry:
    def __init__(self, app, audit):
        self.app, self.db, self.audit = app, app.db, audit
        self._breakers: dict[str, CircuitBreaker] = {}

    def _flags(self, tenant_id: str) -> dict:
        return {"allow_loopback": bool(self.app.config.get("intg.allow_loopback", tenant_id, False)), "allow_private": bool(self.app.config.get("intg.allow_private_hosts", tenant_id, True))}

    def save(self, p: Principal, name: str, kind: str, base_url: str, *, auth_type: str = "bearer", secret: str | None = None, auth_header: str | None = None, endpoints: dict | None = None,
             options: dict | None = None, enabled: bool = True) -> dict:
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{1,40}", name or ""):
            raise ValidationError("name: lowercase letters, digits, - and _ (2-41 characters)")
        for v, allowed, label in ((kind, KINDS, "kind"), (auth_type, AUTH_TYPES, "auth_type")):
            if v not in allowed:
                raise ValidationError(f"{label} must be one of {list(allowed)}")
        check_url(base_url, **self._flags(p.tenant_id))
        if auth_type in ("bearer", "api_key", "basic", "hmac") and not secret and not self.db.one("SELECT 1 FROM intg_connectors WHERE tenant_id=? AND name=? AND secret_ct IS NOT NULL", [p.tenant_id, name]):
            raise ValidationError(f"auth_type '{auth_type}' needs a secret")
        if auth_type == "api_key" and not (auth_header or "").strip():
            raise ValidationError("api_key authentication needs auth_header (the header name)")
        eps = {**DEFAULT_ENDPOINTS.get(kind, {}), **(endpoints or {})}
        for k, v in eps.items():
            if not isinstance(v, str) or not v.startswith("/") or ".." in v:
                raise ValidationError(f"endpoint '{k}' must be a path starting with /")
        opts = {"timeout_s": 10, "retries": 2, "page_size": 100, "breaker_threshold": 5, "breaker_cooldown_s": 60, **(options or {})}
        if not 1 <= opts["timeout_s"] <= 60 or not 0 <= opts["retries"] <= 5:
            raise ValidationError("timeout_s must be 1-60 and retries 0-5")
        row = self.db.one("SELECT id FROM intg_connectors WHERE tenant_id=? AND name=?", [p.tenant_id, name])
        data = {"kind": kind, "base_url": base_url.rstrip("/"), "auth_type": auth_type, "auth_header": auth_header, "endpoints": jdumps(eps), "options": jdumps(opts), "enabled": int(enabled), "updated_at": now()}
        if secret:
            data["secret_ct"] = self.app.secret_box.encrypt(secret)
        if row:
            self.db.update("intg_connectors", data, "id=?", [row["id"]])
        else:
            self.db.insert("intg_connectors", {"id": new_id("cnx"), "tenant_id": p.tenant_id, "name": name, "created_by": p.user_id, "created_at": now(), **data})
        self._breakers.pop(f"{p.tenant_id}:{name}", None)
        self.app.audit.record("intg.connector.save", actor=p.user_id, tenant_id=p.tenant_id, target=name, detail={"kind": kind, "auth": auth_type})
        return self.describe(p.tenant_id, name)

    def _row(self, tenant_id: str, name: str) -> dict:
        r = self.db.one("SELECT * FROM intg_connectors WHERE tenant_id=? AND name=?", [tenant_id, name])
        if not r:
            raise NotFound(f"connector '{name}' is not configured")
        return r

    def describe(self, tenant_id: str, name: str) -> dict:
        r = self._row(tenant_id, name)
        br = self._breaker(tenant_id, name, r)
        return {"name": r["name"], "kind": r["kind"], "base_url": r["base_url"], "auth_type": r["auth_type"], "auth_header": r["auth_header"], "has_secret": bool(r["secret_ct"]), "endpoints": jloads(r["endpoints"], {}),
                "options": jloads(r["options"], {}), "enabled": bool(r["enabled"]), "status": r["status"], "last_ok_at": r["last_ok_at"], "last_error": r["last_error"], "circuit": br.state}

    def list(self, tenant_id: str, kind: str | None = None) -> list[dict]:
        return [self.describe(tenant_id, r["name"]) for r in self.db.query("SELECT name FROM intg_connectors WHERE tenant_id=?" + (" AND kind=?" if kind else "") + " ORDER BY name", [tenant_id] + ([kind] if kind else []))]

    def delete(self, p: Principal, name: str) -> dict:
        self._row(p.tenant_id, name)
        if self.db.one("SELECT 1 FROM intg_outbox WHERE tenant_id=? AND connector=? AND status IN ('pending','sending')", [p.tenant_id, name]):
            raise Conflict("the outbox still holds undelivered items for this connector")
        self.db.execute("DELETE FROM intg_connectors WHERE tenant_id=? AND name=?", [p.tenant_id, name])
        self.app.audit.record("intg.connector.delete", actor=p.user_id, tenant_id=p.tenant_id, target=name)
        return {"deleted": name}

    def _breaker(self, tenant_id: str, name: str, row: dict | None = None) -> CircuitBreaker:
        key = f"{tenant_id}:{name}"
        if key not in self._breakers:
            o = jloads((row or self._row(tenant_id, name))["options"], {})
            self._breakers[key] = CircuitBreaker(o.get("breaker_threshold", 5), o.get("breaker_cooldown_s", 60))
        return self._breakers[key]

    def client(self, tenant_id: str, name: str) -> "HttpConnector":
        r = self._row(tenant_id, name)
        if not r["enabled"]:
            raise ServiceUnavailable(f"connector '{name}' is switched off")
        return HttpConnector(self, tenant_id, r)

    def by_kind(self, tenant_id: str, kind: str) -> "HttpConnector":
        r = self.db.one("SELECT name FROM intg_connectors WHERE tenant_id=? AND kind=? AND enabled=1 ORDER BY created_at LIMIT 1", [tenant_id, kind])
        if not r:
            raise ServiceUnavailable(f"no {kind} connector is configured")
        return self.client(tenant_id, r["name"])

    def mark(self, tenant_id: str, name: str, ok: bool, error: str = "") -> None:
        self.db.execute("UPDATE intg_connectors SET status=?, last_ok_at=CASE WHEN ? THEN ? ELSE last_ok_at END, last_error=? WHERE tenant_id=? AND name=?", ["up" if ok else "down", int(ok), now(), None if ok else error[:200], tenant_id, name])


class HttpConnector:
    def __init__(self, reg: ConnectorRegistry, tenant_id: str, row: dict):
        self.reg, self.tenant_id, self.row = reg, tenant_id, row
        self.name, self.kind = row["name"], row["kind"]
        self.endpoints = jloads(row["endpoints"], {})
        self.opts = jloads(row["options"], {})
        self.breaker = reg._breaker(tenant_id, self.name, row)

    # ---------------------------------------------------------------- building a request
    def url(self, endpoint: str, **path_args) -> str:
        path = self.endpoints.get(endpoint, endpoint)
        if not path.startswith("/"):
            raise ValidationError(f"unknown endpoint '{endpoint}'")
        for k, v in path_args.items():
            path = path.replace("{" + k + "}", urllib.parse.quote(str(v), safe=""))
        if "{" in path:
            raise ValidationError(f"endpoint '{endpoint}' needs more path arguments")
        return self.row["base_url"] + path

    def _secret(self) -> str:
        return self.reg.app.secret_box.decrypt(self.row["secret_ct"]) if self.row["secret_ct"] else ""

    def _headers(self, method: str, url: str, body: bytes | None, cid: str, extra: dict | None) -> dict:
        h = {"Accept": "application/json", "User-Agent": "SILAS/1.0", "X-Correlation-Id": cid, **(extra or {})}
        if body is not None:
            h["Content-Type"] = "application/json"
        auth, secret = self.row["auth_type"], self._secret()
        if auth == "bearer":
            h["Authorization"] = f"Bearer {secret}"
        elif auth == "api_key":
            h[self.row["auth_header"]] = secret
        elif auth == "basic":
            h["Authorization"] = "Basic " + base64.b64encode(secret.encode()).decode()
        elif auth == "hmac":
            ts = str(int(Clock.now()))
            nonce = hashlib.sha256(f"{cid}{ts}".encode()).hexdigest()[:16]
            to_sign = "\n".join([method.upper(), urllib.parse.urlparse(url).path, ts, nonce, hashlib.sha256(body or b"").hexdigest()])
            h.update({"X-Silas-Timestamp": ts, "X-Silas-Nonce": nonce, "X-Silas-Signature": hmac.new(secret.encode(), to_sign.encode(), hashlib.sha256).hexdigest()})
        return h

    # ---------------------------------------------------------------- calling
    def request(self, method: str, endpoint: str, *, params: dict | None = None, json_body=None, path_args: dict | None = None, headers: dict | None = None, operation: str | None = None,
                actor: str | None = None, retries: int | None = None, correlation: str | None = None) -> Response:
        url = self.url(endpoint, **(path_args or {}))
        if params:
            url += ("&" if "?" in url else "?") + urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
        check_url(url, **self.reg._flags(self.tenant_id))
        body = json.dumps(json_body).encode() if json_body is not None else None
        cid = correlation or correlation_id()
        op = operation or f"{method.upper()} {endpoint}"
        if not self.breaker.allow():
            self.reg.audit.record(self.tenant_id, system=self.name, direction="outbound", operation=op, endpoint=endpoint, ok=False, correlation_id=cid, actor=actor, note="circuit open: call not attempted")
            raise ServiceUnavailable(f"'{self.name}' is unavailable (circuit open); SILAS is using what it already holds", detail={"connector": self.name, "circuit": self.breaker.state})
        attempts = (self.opts.get("retries", 2) if retries is None else retries) + 1
        last: Exception | None = None
        for i in range(1, attempts + 1):
            t0 = Clock.now()
            try:
                resp = self._once(method, url, body, cid, headers)
                ms = (Clock.now() - t0) * 1000
                if resp.status >= 500 or resp.status == 429:
                    raise _Retry(resp)
                self.breaker.success()
                ok = 200 <= resp.status < 300
                self.reg.mark(self.tenant_id, self.name, True)
                self.reg.audit.record(self.tenant_id, system=self.name, direction="outbound", operation=op, endpoint=endpoint, status_code=resp.status, ok=ok, latency_ms=resp.ms, request=json_body, response=resp.data, correlation_id=cid, actor=actor)
                if not ok:
                    raise ProviderError(f"{self.name} answered {resp.status} for {endpoint}", detail={"status": resp.status, "correlation_id": cid})
                return resp
            except _Retry as r:
                last = ProviderError(f"{self.name} answered {r.resp.status}", detail={"status": r.resp.status})
                wait = float(r.resp.headers.get("retry-after", 0) or 0) if r.resp.status == 429 else 0
                status = r.resp.status
            except (urllib.error.URLError, TimeoutError, ConnectionError, socket.timeout, OSError) as exc:
                last, wait, status = ServiceUnavailable(f"{self.name} is not reachable: {getattr(exc, 'reason', exc)}"), 0, None
            self.reg.audit.record(self.tenant_id, system=self.name, direction="outbound", operation=op, endpoint=endpoint, status_code=status, ok=False, latency_ms=(Clock.now() - t0) * 1000, request=json_body, correlation_id=cid, actor=actor, note=f"attempt {i}/{attempts} failed")
            if i < attempts:
                Clock.sleep(min(30.0, max(wait, backoff_s(i, base=0.5, cap=10))))
        self.breaker.failure()
        self.reg.mark(self.tenant_id, self.name, False, str(last))
        raise last if isinstance(last, ServiceUnavailable) else ServiceUnavailable(f"{self.name} did not answer successfully: {last}", detail={"connector": self.name})

    def _once(self, method: str, url: str, body: bytes | None, cid: str, extra: dict | None) -> Response:
        req = urllib.request.Request(url, data=body, method=method.upper(), headers=self._headers(method, url, body, cid, extra))
        t0 = Clock.now()
        opener = urllib.request.build_opener(_NoRedirect)
        try:
            with opener.open(req, timeout=self.opts.get("timeout_s", 10)) as r:
                status, raw, hdrs = r.status, r.read(MAX_RESPONSE + 1), {k.lower(): v for k, v in r.headers.items()}
        except urllib.error.HTTPError as e:
            status, raw, hdrs = e.code, e.read(MAX_RESPONSE + 1), {k.lower(): v for k, v in e.headers.items()}
        if len(raw) > MAX_RESPONSE:
            raise ProviderError(f"{self.name} sent a response larger than {MAX_RESPONSE // 1024 // 1024} MB")
        data = None
        if raw:
            try:
                data = json.loads(raw)
            except ValueError:
                data = {"_raw": raw[:500].decode("utf-8", "replace")} if status >= 400 else None
                if status < 400:
                    raise ProviderError(f"{self.name} did not return JSON") from None
        return Response(status, data, hdrs, (Clock.now() - t0) * 1000)

    def get(self, endpoint: str, **kw):
        return self.request("GET", endpoint, **kw)

    def post(self, endpoint: str, body=None, **kw):
        return self.request("POST", endpoint, json_body=body, **kw)

    def paginate(self, endpoint: str, *, params: dict | None = None, max_pages: int = 50, **kw):
        """Yields records from list endpoints shaped {items|data|results: [...], next: url|null, page, pages}.  Page numbers and next-links are both followed."""
        size = self.opts.get("page_size", 100)
        page = 1
        for _ in range(max_pages):
            resp = self.get(endpoint, params={**(params or {}), "page": page, "page_size": size}, **kw)
            data = resp.data
            items = data if isinstance(data, list) else next((data[k] for k in ("items", "data", "results", "records") if isinstance(data.get(k), list)), []) if isinstance(data, dict) else []
            yield from items
            more = isinstance(data, dict) and (data.get("next") or (data.get("pages") and page < int(data["pages"])) or data.get("has_more"))
            if not more or not items:
                return
            page += 1

    def ping(self) -> dict:
        t0 = Clock.now()
        try:
            r = self.get("ping", operation="ping", retries=0)
            return {"ok": True, "status": r.status, "latency_ms": round(r.ms, 1)}
        except Exception as exc:  # noqa: BLE001 - a failed ping is a result, with its reason
            return {"ok": False, "error": str(exc)[:200], "latency_ms": round((Clock.now() - t0) * 1000, 1)}


class _Retry(Exception):
    def __init__(self, resp: Response):
        self.resp = resp


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect could send the secret to another host or into a private range; the portal must answer directly."""

    def redirect_request(self, *a, **kw):
        return None
