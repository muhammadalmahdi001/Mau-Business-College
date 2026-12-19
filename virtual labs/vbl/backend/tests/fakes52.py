"""Local HTTP fakes that speak the wire formats of the outside systems the batch 52 connectors talk to."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Fake:
    """handler(method, path, headers, body_bytes) -> (status, dict|bytes|str, extra_headers)"""

    def __init__(self, handler):
        self.calls = []
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _do(self):
                n = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(n) if n else b""
                hd = {k.lower(): v for k, v in self.headers.items()}
                outer.calls.append((self.command, self.path, hd, body))
                out = handler(self.command, self.path, hd, body)
                st, data = out[0], out[1]
                hdr = out[2] if len(out) > 2 else {}
                raw = (
                    data
                    if isinstance(data, bytes)
                    else data.encode()
                    if isinstance(data, str)
                    else json.dumps(data).encode()
                )
                self.send_response(st)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                for k, v in hdr.items():
                    self.send_header(k, v)
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(raw)

            do_GET = do_POST = do_PUT = do_DELETE = do_HEAD = _do

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.base = "http://127.0.0.1:%d" % self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def close(self):
        self.srv.shutdown()
        self.srv.server_close()
