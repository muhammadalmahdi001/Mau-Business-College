"""Minimal WSGI micro-framework (stdlib only): routing, JSON bodies, bearer/portal authentication, SSE streaming, multipart uploads,
uniform error envelopes.  Every route declares permission/feature/schema and is admitted through RequestGateway (SIL007)."""
from __future__ import annotations
import io
import json
import re
import time
import traceback
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable
from urllib.parse import parse_qs

from ..core.gateway import RequestContext, ResponseGateway
from ..core.security import Principal
from ..errors import AuthError, NotFound, SilasError, ValidationError
from ..ops.logs import request_id_var


@dataclass
class Request:
    method: str
    path: str
    query: dict
    headers: dict
    body_raw: bytes
    params: dict = field(default_factory=dict)
    environ: dict = field(default_factory=dict)
    principal: Principal | None = None
    _json: Any = None

    def json(self) -> dict:
        if self._json is None:
            if not self.body_raw:
                self._json = {}
            else:
                try:
                    self._json = json.loads(self.body_raw)
                except ValueError as exc:
                    raise ValidationError("request body is not valid JSON") from exc
        return self._json

    def q(self, name: str, default=None, cast=str):
        v = self.query.get(name, [None])[0]
        if v is None:
            return default
        try:
            return cast(v)
        except (TypeError, ValueError) as exc:
            raise ValidationError(f"query parameter '{name}' is invalid") from exc

    def multipart(self) -> tuple[dict, dict]:
        """Parses multipart/form-data with the stdlib email parser (the `cgi` module was removed in Python 3.13).
        Returns ({field: text}, {field: (filename, bytes, content_type)})."""
        from email.parser import BytesParser
        from email.policy import HTTP
        ctype = self.headers.get("content-type", "")
        if "boundary=" not in ctype:
            raise ValidationError("multipart request without a boundary")
        msg = BytesParser(policy=HTTP).parsebytes(b"Content-Type: " + ctype.encode("latin-1") + b"\r\nMIME-Version: 1.0\r\n\r\n" + self.body_raw)
        fields, files = {}, {}
        if not msg.is_multipart():
            raise ValidationError("malformed multipart body")
        for part in msg.iter_parts():
            name = part.get_param("name", header="content-disposition")
            if not name:
                continue
            filename = part.get_filename()
            payload = part.get_payload(decode=True) or b""
            if filename:
                files[name] = (filename, payload, part.get_content_type())
            else:
                charset = part.get_content_charset() or "utf-8"
                fields[name] = payload.decode(charset, "replace")
        return fields, files


@dataclass
class Response:
    status: int = 200
    body: Any = None
    headers: dict = field(default_factory=dict)
    stream: Iterable[bytes] | None = None
    raw: bytes | None = None
    content_type: str = "application/json"


class Route:
    def __init__(self, method: str, pattern: str, fn: Callable, auth: bool, **opts):
        self.method, self.fn, self.auth, self.opts = method, fn, auth, opts
        rx = re.sub(r"<(\w+)>", r"(?P<\1>[^/]+)", pattern)
        self.rx = re.compile("^" + rx + "/?$")
        self.pattern = pattern


class Router:
    def __init__(self):
        self.routes: list[Route] = []

    def add(self, method: str, pattern: str, *, auth: bool = True, **opts):
        def deco(fn):
            self.routes.append(Route(method.upper(), pattern, fn, auth, **opts))
            return fn
        return deco

    def match(self, method: str, path: str):
        allowed = []
        for r in self.routes:
            m = r.rx.match(path)
            if m:
                if r.method == method:
                    return r, m.groupdict(), None
                allowed.append(r.method)
        return None, {}, allowed

    def table(self) -> list[dict]:
        return [{"method": r.method, "path": r.pattern, "auth": r.auth, **{k: v for k, v in r.opts.items() if k in ("permission", "feature", "summary", "codes")}} for r in self.routes]


class WsgiApp:
    def __init__(self, silas_app, router: Router, *, cors_origins: list[str] | None = None, prefix: str = "/api/v1"):
        self.app, self.router, self.cors, self.prefix = silas_app, router, cors_origins or [], prefix
        silas_app.wsgi = self                              # lets the load tester call the application in-process
        silas_app._router_table = router.table()           # lets the API monitor report routes that were never used

    # ---- authentication
    def authenticate(self, req: Request) -> Principal:
        h = req.headers.get("authorization", "")
        if h.lower().startswith("bearer "):
            tok = h[7:].strip()
            p = self.app.tokens.verify(tok)
            sec = getattr(self.app, "sec", None)
            if sec is not None:
                sec.rbac.decorate(p)
            return p
        portal = req.headers.get("x-mau-portal-assertion")
        if portal and self.app.sso:
            p, _ = self.app.login_with_portal(portal)
            return p
        raise AuthError("missing credentials: send 'Authorization: Bearer <token>' or X-MAU-Portal-Assertion")

    def __call__(self, environ, start_response):
        ops = getattr(self.app, "ops", None)
        rid = (environ.get("HTTP_X_REQUEST_ID") or "")[:64]
        if not rid or not all(c.isalnum() or c in "-_." for c in rid):
            rid = uuid.uuid4().hex[:16]
        environ["silas.request_id"] = rid
        token = request_id_var.set(rid)
        t0 = time.perf_counter()
        if ops is not None:
            ops.metrics.begin()
        status_code = 500
        try:
            resp = self.handle(environ)
            status_code = resp.status
        finally:
            request_id_var.reset(token)
            if ops is not None:
                ops.metrics.observe(environ["REQUEST_METHOD"].upper(), environ.get("silas.route_pattern", "(unmatched)"), status_code, time.perf_counter() - t0)
        resp.headers.setdefault("X-Request-ID", rid)
        status_line = f"{resp.status} {_REASONS.get(resp.status, 'OK')}"
        headers = [("Content-Type", resp.content_type), ("X-Content-Type-Options", "nosniff"), ("Cache-Control", "no-store"), ("Referrer-Policy", "no-referrer")]
        origin = environ.get("HTTP_ORIGIN")
        if origin and (origin in self.cors or "*" in self.cors):
            headers += [("Access-Control-Allow-Origin", origin), ("Vary", "Origin"), ("Access-Control-Allow-Headers", "Authorization, Content-Type, X-MAU-Portal-Assertion, Idempotency-Key"),
                        ("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")]
        headers += list(resp.headers.items())
        if resp.stream is not None:
            headers += [("X-Accel-Buffering", "no")]
            start_response(status_line, headers)
            return resp.stream
        data = resp.raw if resp.raw is not None else json.dumps(resp.body, default=str, ensure_ascii=False).encode()
        headers.append(("Content-Length", str(len(data))))
        start_response(status_line, headers)
        return [data]

    def handle(self, environ) -> Response:
        method = environ["REQUEST_METHOD"].upper()
        path = environ.get("PATH_INFO", "/")
        if method == "OPTIONS":
            return Response(204, raw=b"")
        if path.startswith(self.prefix):
            path = path[len(self.prefix):] or "/"
        try:
            size = int(environ.get("CONTENT_LENGTH") or 0)
        except ValueError:
            size = 0
        if size > self.app.gateway.max_body:
            return self._err(ValidationError("request body too large"))
        raw = environ["wsgi.input"].read(size) if size else b""
        headers = {k[5:].replace("_", "-").lower(): v for k, v in environ.items() if k.startswith("HTTP_")}
        if environ.get("CONTENT_TYPE"):
            headers["content-type"] = environ["CONTENT_TYPE"]
        req = Request(method, path, parse_qs(environ.get("QUERY_STRING", "")), headers, raw, environ=environ)
        route, params, allowed = self.router.match(method, path)
        environ["silas.route_pattern"] = route.pattern if route else "(unmatched)"
        ctx = None
        try:
            if route is None:
                if allowed:
                    r = Response(405, ResponseGateway.error(SilasError("method not allowed"))[1])
                    r.headers["Allow"] = ", ".join(sorted(set(allowed)))
                    return r
                raise NotFound(f"no route for {method} {path}")
            req.params = params
            if route.auth:
                req.principal = self.authenticate(req)
            opts = route.opts
            if req.principal is not None:
                body = None
                if method in ("POST", "PUT", "PATCH") and not opts.get("raw_body"):
                    body = req.json() if "multipart" not in headers.get("content-type", "") else {}
                ctx = self.app.gateway.admit(req.principal, f"{method} {route.pattern}", body, permission=opts.get("permission"), feature=opts.get("feature"),
                                             schema=opts.get("schema"), client_ip=environ.get("REMOTE_ADDR", ""), idempotency_key=headers.get("idempotency-key"),
                                             raw_size=size, allow_in_maintenance=opts.get("allow_in_maintenance", False))
            result = route.fn(req, ctx)
            if isinstance(result, Response):
                return result
            status, body = ResponseGateway.ok(ctx, result)
            return Response(status, body)
        except Exception as exc:
            if not isinstance(exc, SilasError):
                try:
                    self.app.exceptions.capture(exc, {"path": path, "method": method})
                except Exception:
                    pass
            return self._err(exc, ctx)

    @staticmethod
    def _err(exc: Exception, ctx: RequestContext | None = None) -> Response:
        status, body = ResponseGateway.error(exc, ctx)
        if not body["error"].get("request_id"):
            import uuid
            body["error"]["request_id"] = "req_" + uuid.uuid4().hex[:16]
        r = Response(status, body)
        if status == 401:
            r.headers["WWW-Authenticate"] = 'Bearer realm="silas"'
        if status == 429 and isinstance(exc, SilasError) and "retry_after" in exc.detail:
            r.headers["Retry-After"] = str(int(exc.detail["retry_after"]) + 1)
        return r


_REASONS = {200: "OK", 201: "Created", 204: "No Content", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed",
            409: "Conflict", 413: "Payload Too Large", 422: "Unprocessable Entity", 429: "Too Many Requests", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable"}
