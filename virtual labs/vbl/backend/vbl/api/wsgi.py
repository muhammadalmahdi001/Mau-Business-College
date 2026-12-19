"""Batch 26: a runnable HTTP adapter (stdlib WSGI) for the route table in vbl/api/routes.py.

Why it exists: FastAPI (vbl/api/app.py) has never been executed in the build sandbox, so nothing was tested over HTTP. This adapter needs
no third-party packages, so every route, the status codes, auth, rate limiting, versioning and error handling are exercised over real
sockets in tests/test_batch26_http.py.

  Run:     VBL_SECRET=... VBL_DB=vbl.db python3 -m vbl.api.wsgi --port 8000
  Behind:  gunicorn 'vbl.api.wsgi:create_app()'     (any WSGI server; put TLS in front of it - see SXSEC009 note in audit.md)

Request path: version negotiation -> route match -> auth (Gateway: bearer / API key, rate limit, limited-session rule) -> body parse and
shape check -> handler -> JSON. Domain errors keep their own status (401/403/404/409/422/429); anything else is logged to the error log
and answered with a generic 500 plus a request id, never a stack trace. Client IP comes from REMOTE_ADDR; X-Forwarded-For is only
trusted when VBL_TRUST_PROXY=1 (so a client cannot dodge the login throttle by inventing a header).
"""

import json
import os
import re
import uuid
from urllib.parse import parse_qs
from .. import api_version
from ..errors import (
    AuthFailed,
    Forbidden,
    NotFound,
    RateLimited,
    VBLError,
    ValidationFailed,
)
from ..gateway import Gateway, Principal
from .routes import ROUTES, Ctx, Raw, Resp

MAX_BODY = int(os.environ.get("VBL_MAX_BODY", str(1024 * 1024)))
STATUS = {
    200: "OK",
    202: "Accepted",
    201: "Created",
    308: "Permanent Redirect",
    400: "Bad Request",
    401: "Unauthorized",
    403: "Forbidden",
    404: "Not Found",
    405: "Method Not Allowed",
    409: "Conflict",
    413: "Payload Too Large",
    415: "Unsupported Media Type",
    422: "Unprocessable Entity",
    429: "Too Many Requests",
    500: "Internal Server Error",
    503: "Service Unavailable",
}


class BadRequest(VBLError):
    status = 400


class PayloadTooLarge(VBLError):
    status = 413


class UnsupportedMediaType(VBLError):
    status = 415


class MethodNotAllowed(VBLError):
    status = 405


class UnsupportedVersion(VBLError):
    status = 400


class HTTPSRequired(VBLError):
    status = 400


HTTPS_EXEMPT = (
    "/api/v1/health",
    "/integration/v1/health",
)  # load-balancer probes may use plain http


def _compile(path):
    names = re.findall(r"\{([^}]+)\}", path)
    rx = re.compile("^" + re.sub(r"\\\{[^}]+\\\}", "([^/]+)", re.escape(path)) + "$")
    return rx, names


class WsgiApp:
    def __init__(self, vbl, gateway=None, routes=None, tls=False):
        self.tls = tls  # True when this process itself terminates TLS (wsgiref does not tell the app); gunicorn etc. set wsgi.url_scheme
        self.v = vbl
        self.gateway = gateway or Gateway(vbl)
        self.routes = []
        for r in routes if routes is not None else ROUTES:
            rx, names = _compile(r["path"])
            self.routes.append((r, rx, names))
        self.routes.sort(
            key=lambda t: len(t[2])
        )  # literal paths win over parameterised ones

    # ------------------------------------------------------------------------------------------------------------
    def _match(self, method, path):
        allowed = []
        for r, rx, names in self.routes:
            m = rx.match(path)
            if m:
                if r["method"] == method:
                    return r, dict(zip(names, m.groups()))
                allowed.append(r["method"])
        if allowed:
            raise MethodNotAllowed(", ".join(sorted(set(allowed))))
        raise NotFound("route")

    def _is_https(self, environ):
        """True for a TLS connection to this process, or - only when VBL_TRUST_PROXY=1 - for a request the trusted proxy says arrived over TLS."""
        if self.tls or environ.get("wsgi.url_scheme") == "https":
            return True
        return (
            os.environ.get("VBL_TRUST_PROXY") == "1"
            and environ.get("HTTP_X_FORWARDED_PROTO", "").split(",")[0].strip().lower()
            == "https"
        )

    def _ip(self, environ):
        if os.environ.get("VBL_TRUST_PROXY") == "1" and environ.get(
            "HTTP_X_FORWARDED_FOR"
        ):
            return environ["HTTP_X_FORWARDED_FOR"].split(",")[0].strip()
        return environ.get("REMOTE_ADDR")

    @staticmethod
    def _headers(environ):
        return {
            k[5:].replace("_", "-").lower(): v
            for k, v in environ.items()
            if k.startswith("HTTP_")
        } | (
            {"content-type": environ["CONTENT_TYPE"]}
            if environ.get("CONTENT_TYPE")
            else {}
        )

    def _read_body(self, environ):
        try:
            n = int(environ.get("CONTENT_LENGTH") or 0)
        except ValueError:
            raise BadRequest("invalid Content-Length")
        if n > MAX_BODY:
            # Drain (a bounded amount of) the body before answering: replying and closing with unread data makes the client's send fail with a
            # connection reset instead of showing it the 413. Beyond the bound we simply stop reading and let the connection close.
            left, stream = min(n, 16 * MAX_BODY), environ["wsgi.input"]
            while left > 0:
                chunk = stream.read(min(65536, left))
                if not chunk:
                    break
                left -= len(chunk)
            raise PayloadTooLarge(f"request body is larger than {MAX_BODY} bytes")
        return environ["wsgi.input"].read(n).decode("utf-8", "replace") if n > 0 else ""

    @staticmethod
    def _shape(spec, body):
        if spec == "object":
            if body is not None and not isinstance(body, dict):
                raise ValidationFailed("body must be a JSON object")
            return body or {}
        if body is None and not any(req for _, req in spec.values()):
            return {}  # batch 45: a body whose fields are all optional may be left out entirely
        if not isinstance(body, dict):
            raise ValidationFailed("body must be a JSON object")
        for name, (typ, required) in spec.items():
            if name not in body or body[name] is None:
                if required:
                    raise ValidationFailed(f"{name} is required")
                continue
            v = body[name]
            if typ is int and isinstance(v, bool) or not isinstance(v, typ):
                raise ValidationFailed(f"{name} must be {typ.__name__}")
        return body

    # ------------------------------------------------------------------------------------------------------------
    def __call__(self, environ, start_response):
        rid = uuid.uuid4().hex[:16]
        extra = {"X-Request-Id": rid, "X-Content-Type-Options": "nosniff"}
        https = self._is_https(environ)
        extra["X-Frame-Options"] = "DENY"
        extra["Referrer-Policy"] = "no-referrer"
        if https:
            extra["Strict-Transport-Security"] = (
                f"max-age={os.environ.get('VBL_HSTS_MAX_AGE', '31536000')}; includeSubDomains"
            )
        info = {}  # filled in as soon as the caller is known, so a later crash is logged against their institution
        try:
            if (
                os.environ.get("VBL_REQUIRE_HTTPS") == "1"
                and not https
                and (environ.get("PATH_INFO") or "/").rstrip("/") not in HTTPS_EXEMPT
            ):
                host = os.environ.get(
                    "VBL_PUBLIC_HOST"
                )  # never taken from the request: a Host header must not choose the redirect target
                if host and environ.get("REQUEST_METHOD") in ("GET", "HEAD"):
                    qs = environ.get("QUERY_STRING")
                    loc = f"https://{host}{environ.get('PATH_INFO') or '/'}" + (
                        f"?{qs}" if qs else ""
                    )
                    status, ctype, payload, hdrs = (
                        308,
                        "application/json",
                        json.dumps(
                            {"error": "HTTPSRequired", "detail": "use https"}
                        ).encode(),
                        {"Location": loc, "Cache-Control": "no-store"},
                    )
                else:
                    raise HTTPSRequired("this API is only available over https")
            else:
                status, ctype, payload, hdrs = self._handle(environ, extra, info)
        except Exception as exc:  # noqa: BLE001 - every failure becomes a JSON body
            if isinstance(exc, MethodNotAllowed):
                extra["Allow"] = str(exc)
            body, code = self.gateway.record_exception(
                info.get("institution"),
                f"{environ.get('REQUEST_METHOD')} {environ.get('PATH_INFO')}",
                exc,
            )
            body["request_id"] = rid
            if isinstance(exc, UnsupportedVersion):
                extra["X-API-Version"] = api_version.CURRENT_API_VERSION
            if isinstance(exc, RateLimited):
                extra["Retry-After"] = str(
                    getattr(exc, "retry_after", None) or 60
                )  # tells a well-behaved client how long to wait
            if isinstance(exc, AuthFailed):
                extra["WWW-Authenticate"] = 'Bearer realm="vbl"'
            status, ctype, payload, hdrs = (
                code,
                "application/json",
                json.dumps(body).encode(),
                {"Cache-Control": "no-store"},
            )
        hdrs = {
            **extra,
            **hdrs,
            "Content-Type": ctype,
            "Content-Length": str(len(payload)),
        }
        start_response(f"{status} {STATUS.get(status, 'Status')}", list(hdrs.items()))
        return [payload]

    def _handle(self, environ, extra, info):
        method = environ.get("REQUEST_METHOD", "GET").upper()
        path = environ.get("PATH_INFO") or "/"
        if len(path) > 1:
            path = path.rstrip("/")
        accept = environ.get("HTTP_ACCEPT_VERSION")
        resp_headers = {}
        if path.startswith("/api/"):
            try:
                ver, path = api_version.resolve(path, accept)
            except ValueError as e:
                raise UnsupportedVersion(str(e))
            resp_headers.update(api_version.deprecation_headers(ver))
            extra["X-API-Version"] = ver or api_version.CURRENT_API_VERSION
        elif path.startswith("/integration/"):
            ok, message = api_version.negotiate(accept)
            if not ok:
                raise UnsupportedVersion(message)
            extra[api_version.VERSION_HEADER] = api_version.CURRENT_API_VERSION
        route, params = self._match(method, path)
        headers = self._headers(environ)
        query = {
            k: v[0]
            for k, v in parse_qs(
                environ.get("QUERY_STRING", ""), keep_blank_values=False
            ).items()
        }
        principal, token = None, None
        if route["auth"] == "any" and headers.get("x-api-key"):
            principal = self.gateway.authenticate(headers, scope=route["scope"])
            info["institution"] = principal.institution_id
        elif route["auth"] in ("user", "any"):
            if headers.get("x-api-key"):
                raise AuthFailed("this route needs a signed-in user")
            principal = self.gateway.authenticate(headers)
            info["institution"] = principal.institution_id
            if principal.kind != "user":
                raise AuthFailed("this route needs a signed-in user")
            if principal.actor.limited and not route["allow_limited"]:
                raise Forbidden(
                    "this session is limited to MFA enrolment; enrol, then sign in again with your MFA code"
                )
            token = headers["authorization"][7:]
        if route["auth"] == "apikey":
            principal = self.gateway.authenticate(headers, scope=route["scope"])
            info["institution"] = principal.institution_id
            if principal.kind != "api_key":
                raise AuthFailed("this route needs an API key")
        if principal and principal.remaining is not None:
            resp_headers["X-RateLimit-Remaining"] = str(principal.remaining)
        raw = (
            self._read_body(environ)
            if method in ("POST", "PUT", "PATCH", "DELETE")
            else ""
        )
        body = None
        if route["body"] is not None or route["raw_body"]:
            if raw and not route["raw_body"]:
                if "json" not in (headers.get("content-type") or "").lower():
                    raise UnsupportedMediaType("send Content-Type: application/json")
                try:
                    body = json.loads(raw)
                except ValueError:
                    raise BadRequest("malformed JSON body")
            if route["body"] is not None:
                body = self._shape(route["body"], body)
        ctx = Ctx(
            self.v,
            self.gateway,
            principal,
            params,
            query,
            body,
            raw,
            headers,
            self._ip(environ),
            token,
        )
        out = route["handler"](ctx)
        if isinstance(out, Raw):
            return (
                200,
                out.content_type,
                out.data,
                {**resp_headers, **out.headers, "Cache-Control": "no-store"},
            )
        status, hdr = 200, {}
        if isinstance(out, Resp):
            out, status, hdr = out.body, out.status, out.headers
        cache = {"Cache-Control": "no-store"}
        return (
            status,
            "application/json",
            json.dumps(out, default=str).encode(),
            {**resp_headers, **hdr, **cache},
        )


def make_tls_context(certfile, keyfile=None):
    """Server-side TLS: 1.2 minimum, no compression, the platform's default (modern) cipher list."""
    import ssl

    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.options |= ssl.OP_NO_COMPRESSION
    ctx.load_cert_chain(certfile, keyfile)
    return ctx


def create_app(db_path=None):
    from ..container import VBL

    v = VBL(db_path or os.environ.get("VBL_DB", "vbl.db"))
    return WsgiApp(v)


def main():  # pragma: no cover - thin CLI over wsgiref
    import argparse
    from socketserver import ThreadingMixIn
    from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server

    class Threaded(ThreadingMixIn, WSGIServer):
        request_queue_size = 256  # the default is 5: a burst of 25 connections overflowed it and each overflow waited a 1 s TCP retry (p99 was ~1 s, p50 7 ms)
        daemon_threads = True

    class Quiet(WSGIRequestHandler):
        def log_message(self, *a):
            pass

    ap = argparse.ArgumentParser(description="Run the Virtual Business Lab HTTP API")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument(
        "--certfile",
        help="PEM certificate (chain): serve TLS directly (SXSEC009); otherwise terminate TLS in a proxy and set VBL_TRUST_PROXY=1",
    )
    ap.add_argument("--keyfile", help="PEM private key for --certfile")
    a = ap.parse_args()
    app = create_app()
    srv = make_server(a.host, a.port, app, server_class=Threaded, handler_class=Quiet)
    scheme = "http"
    if a.certfile:
        app.tls = True
        srv.socket = make_tls_context(a.certfile, a.keyfile).wrap_socket(
            srv.socket, server_side=True
        )
        scheme = "https"
    print(
        f"Virtual Business Lab API on {scheme}://{a.host}:{a.port}/api/v1/docs  (Ctrl-C to stop)"
    )
    srv.serve_forever()


if __name__ == "__main__":
    main()
