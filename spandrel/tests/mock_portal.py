"""A small real HTTP server standing in for the college portal, LMS, library, help desk and notification service in tests."""
from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse


class MockPortal:
    def __init__(self):
        self.data: dict[str, object] = {}
        self.calls: list[dict] = []
        self.fail: dict[str, list] = {}            # path prefix -> list of statuses to return next (consumed one per call)
        self.posts: list[dict] = []
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _send(self, status, obj, headers=None):
                raw = json.dumps(obj).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(raw)

            def _handle(self, method):
                u = urlparse(self.path)
                q = {k: v[0] for k, v in parse_qs(u.query).items()}
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n)) if n else None
                outer.calls.append({"method": method, "path": u.path, "query": q, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
                for prefix, codes in outer.fail.items():
                    if u.path.startswith(prefix) and codes:
                        code = codes.pop(0)
                        if code:
                            return self._send(code, {"error": "injected"}, {"Retry-After": "0"} if code == 429 else None)
                if u.path == "/redirect":
                    return self._send(302, {}, {"Location": "http://169.254.169.254/latest"})
                if method == "POST":
                    outer.posts.append({"path": u.path, "body": body, "headers": {k.lower(): v for k, v in self.headers.items()}})
                    handler = outer.data.get(("POST", u.path))
                    return self._send(*(handler(body) if callable(handler) else (201, {"id": "EXT-" + str(len(outer.posts))})))
                val = outer.data.get(u.path)
                if val is None:
                    return self._send(404, {"error": "not found"})
                if callable(val):
                    val = val(q)
                if isinstance(val, list) and "page" in q:
                    size, page = int(q.get("page_size", 100)), int(q["page"])
                    chunk = val[(page - 1) * size: page * size]
                    return self._send(200, {"items": chunk, "page": page, "pages": max(1, -(-len(val) // size))})
                self._send(200, val)

            def do_GET(self):
                self._handle("GET")

            def do_POST(self):
                self._handle("POST")

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()

    def set(self, path: str, value) -> None:
        self.data[path] = value
