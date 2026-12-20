"""Microservice host + API gateway proxy.

Every SILAS module is independently deployable:

    python -m silas.services.runner serve --service models    --port 8811
    python -m silas.services.runner serve --service chat      --port 8812
    python -m silas.services.runner serve --service knowledge --port 8813
    python -m silas.services.runner serve --service platform  --port 8810
    python -m silas.services.runner gateway --port 8800        # routes /api/v1/<prefix> to the services above

or all-in-one for development:  python -m silas.services.runner serve --service all --port 8800
Each service owns its routes, registers itself in the service registry (SIL004), heartbeats, and exposes /health/live|ready.
Services share the database and talk to each other through the registry-published APIs, never by importing each other's internals.
"""
from __future__ import annotations
import argparse
import http.client
import json
import logging
import os
import signal
import sys
import threading
import time
from socketserver import ThreadingMixIn
from urllib.parse import urlsplit
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server

from ..web.static import StaticFront
from ..api.app import SERVICE_PREFIXES, SERVICE_ROUTERS, create_wsgi
from ..api.framework import Response
from ..core.config import Settings
from ..core.lifecycle import SilasApp

log = logging.getLogger("silas.runner")


class ThreadingWSGIServer(ThreadingMixIn, WSGIServer):
    daemon_threads = True
    request_queue_size = 128


class QuietHandler(WSGIRequestHandler):
    def log_message(self, fmt, *args):
        log.info("%s %s", self.client_address[0], fmt % args)


def serve(wsgi_app, host: str, port: int):
    srv = make_server(host, port, wsgi_app, server_class=ThreadingWSGIServer, handler_class=QuietHandler)
    return srv


class ServiceHost:
    """Runs one microservice (or all of them) and keeps its registry entry fresh."""

    def __init__(self, service: str, settings: Settings | None = None, silas_app: SilasApp | None = None, host: str = "0.0.0.0", port: int = 8800):
        names = list(SERVICE_ROUTERS) if service == "all" else [service]
        if any(n not in SERVICE_ROUTERS for n in names):
            raise SystemExit(f"unknown service '{service}'. choose: all, {', '.join(SERVICE_ROUTERS)}")
        self.service, self.host, self.port = service, host, port
        self.app = silas_app or SilasApp.create(settings or Settings.from_env())
        from ..api.routes_platform import R as PR
        self.wsgi = create_wsgi(self.app, names)
        for r in PR.routes:
            if r.pattern.startswith("/health") and not any(x.pattern == r.pattern for x in self.wsgi.router.routes):
                self.wsgi.router.routes.append(r)
        self.server = None
        self._hb = None
        self._stop = threading.Event()

    def start(self, background: bool = False):
        self.app.start()
        front = StaticFront(self.wsgi) if self.service == "all" else self.wsgi
        self.server = serve(front, self.host, self.port)
        self.port = self.server.server_address[1]
        from ..core.registry import ServiceDescriptor
        from ..core.service_descriptor import ALL_SERVICES
        for d in ALL_SERVICES:
            if self.service in ("all", d.name):
                self.app.registry.register(ServiceDescriptor(d.name, d.kind, d.version, d.capabilities, d.depends_on, d.optional_packages, d.features, f"http://127.0.0.1:{self.port}"), "healthy")
        self._hb = threading.Thread(target=self._heartbeat, daemon=True)
        self._hb.start()
        if background:
            threading.Thread(target=self.server.serve_forever, daemon=True).start()
        else:
            self.server.serve_forever()

    def _heartbeat(self):
        while not self._stop.wait(15):
            for n in (SERVICE_ROUTERS if self.service == "all" else [self.service]):
                try:
                    self.app.registry.heartbeat(n, "healthy")
                except Exception:
                    pass

    def stop(self):
        self._stop.set()
        if self.server:
            self.server.shutdown()
            self.server.server_close()
        self.app.stop()


class GatewayProxy:
    """Edge gateway: path-prefix routing to upstream service URLs, with SSE passthrough and upstream health awareness."""

    def __init__(self, upstreams: dict[str, str], prefix: str = "/api/v1", timeout: float = 300.0):
        self.upstreams, self.prefix, self.timeout = upstreams, prefix, timeout
        self.rules = [(p, svc) for svc, ps in SERVICE_PREFIXES.items() for p in ps]
        self.rules.sort(key=lambda r: -len(r[0]))

    def target(self, path: str) -> str | None:
        rest = path[len(self.prefix):] if path.startswith(self.prefix) else path
        for p, svc in self.rules:
            if rest == p or rest.startswith(p + "/") or rest.startswith(p + "?"):
                return svc
        return None

    def __call__(self, environ, start_response):
        path = environ.get("PATH_INFO", "/")
        if path in ("/health/live", self.prefix + "/health/live"):
            return self._json(start_response, 200, {"status": "alive", "role": "gateway"})
        svc = self.target(path)
        base = self.upstreams.get(svc or "")
        if not base:
            return self._json(start_response, 404 if svc is None else 503, {"error": {"code": "no_upstream" if svc else "not_found", "message": f"no upstream configured for '{svc}'" if svc else "unknown route"}})
        u = urlsplit(base)
        size = int(environ.get("CONTENT_LENGTH") or 0)
        body = environ["wsgi.input"].read(size) if size else None
        headers = {k[5:].replace("_", "-").title(): v for k, v in environ.items() if k.startswith("HTTP_") and k not in ("HTTP_HOST", "HTTP_CONNECTION")}
        if environ.get("CONTENT_TYPE"):
            headers["Content-Type"] = environ["CONTENT_TYPE"]
        headers["X-Forwarded-For"] = environ.get("REMOTE_ADDR", "")
        url = path + (("?" + environ["QUERY_STRING"]) if environ.get("QUERY_STRING") else "")
        try:
            conn = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=self.timeout)
            conn.request(environ["REQUEST_METHOD"], url, body=body, headers=headers)
            resp = conn.getresponse()
        except (OSError, http.client.HTTPException) as exc:
            return self._json(start_response, 502, {"error": {"code": "upstream_unreachable", "message": f"{svc} service unreachable", "detail": {"service": svc}}})
        hop = {"transfer-encoding", "connection", "keep-alive", "content-length"}
        out_headers = [(k, v) for k, v in resp.getheaders() if k.lower() not in hop]
        streaming = "text/event-stream" in (resp.getheader("Content-Type") or "")
        if streaming:
            start_response(f"{resp.status} {resp.reason}", out_headers + [("X-Accel-Buffering", "no")])
            def gen():
                try:
                    while True:
                        chunk = resp.read1(4096)
                        if not chunk:
                            break
                        yield chunk
                finally:
                    conn.close()
            return gen()
        data = resp.read()
        conn.close()
        start_response(f"{resp.status} {resp.reason}", out_headers + [("Content-Length", str(len(data)))])
        return [data]

    @staticmethod
    def _json(start_response, status, obj):
        data = json.dumps(obj).encode()
        start_response(f"{status} X", [("Content-Type", "application/json"), ("Content-Length", str(len(data)))])
        return [data]


def main(argv=None):
    ap = argparse.ArgumentParser(prog="silas.services.runner")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve"); s.add_argument("--service", default="all"); s.add_argument("--host", default=None); s.add_argument("--port", type=int, default=None)
    g = sub.add_parser("gateway"); g.add_argument("--host", default="0.0.0.0"); g.add_argument("--port", type=int, default=8800)
    g.add_argument("--upstream", action="append", default=[], help="service=http://host:port (repeatable); or env SILAS_UPSTREAMS JSON")
    w = sub.add_parser("worker"); w.add_argument("--queues", default="default,scheduled,knowledge"); w.add_argument("--workers", type=int, default=2)
    a = ap.parse_args(argv)
    logging.basicConfig(level=os.environ.get("SILAS_LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s %(message)s")
    if a.cmd == "serve":
        st = Settings.from_env()
        host = a.host or st.bind_host
        port = a.port or st.bind_port
        h = ServiceHost(a.service, st, host=host, port=port)
        signal.signal(signal.SIGTERM, lambda *_: (h.stop(), sys.exit(0)))
        log.info("SILAS service '%s' listening on %s:%s", a.service, host, port)
        try:
            h.start()
        except KeyboardInterrupt:
            h.stop()
    elif a.cmd == "gateway":
        ups = json.loads(os.environ.get("SILAS_UPSTREAMS", "{}"))
        for u in a.upstream:
            k, v = u.split("=", 1)
            ups[k] = v
        srv = serve(GatewayProxy(ups), a.host, a.port)
        log.info("SILAS gateway on %s:%s -> %s", a.host, a.port, ups)
        signal.signal(signal.SIGTERM, lambda *_: (srv.shutdown(), sys.exit(0)))
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass
    elif a.cmd == "worker":
        app = SilasApp.create(Settings.from_env())
        app.jobs.start(a.workers, tuple(a.queues.split(",")))
        app.scheduler.start()
        stop = threading.Event()
        signal.signal(signal.SIGTERM, lambda *_: stop.set())
        try:
            while not stop.wait(1):
                pass
        except KeyboardInterrupt:
            pass
        app.jobs.stop(); app.scheduler.stop()


if __name__ == "__main__":
    main()
