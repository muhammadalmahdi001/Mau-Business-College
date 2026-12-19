"""Small HTTP harness: builds the demo institution, serves the real WSGI app on a free port, and signs people in over HTTP.

    h = Harness()                      # demo world + server (started in a thread)
    code, body = h.api("POST", "/companies/%s/restructure" % h.cid, {...}, "student")
    h.close()

Roles available: root, admin, trainer, assessor, student. Sign-in is done once per person through POST /auth/login (the real route).
"""

import json
import os
import sys
import threading
import urllib.error
import urllib.request
from socketserver import ThreadingMixIn
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
os.environ.setdefault("VBL_SECRET", "test-secret-not-for-production")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")

from tools import demo_world  # noqa: E402
from vbl.api.wsgi import WsgiApp  # noqa: E402

PW = "Str0ngPassw0rd"
EMAILS = {
    "root": "root@demo.test",
    "admin": "admin@demo.test",
    "trainer": "trainer@demo.test",
    "assessor": "assessor@demo.test",
    "student": "student@demo.test",
}


class _Threaded(ThreadingMixIn, WSGIServer):
    request_queue_size = 256  # the default is 5: a burst of 25 connections overflowed it and each overflow waited a 1 s TCP retry (p99 was ~1 s, p50 7 ms)
    daemon_threads = True


class _Quiet(WSGIRequestHandler):
    def log_message(self, *a):
        pass


class Harness:
    def __init__(self, world=None):
        self.w = world or demo_world.build()
        self.v, self.cid, self.inst = self.w["v"], self.w["cid"], self.w["inst"]
        self.srv = make_server(
            "127.0.0.1",
            0,
            WsgiApp(self.v),
            server_class=_Threaded,
            handler_class=_Quiet,
        )
        self.base = "http://127.0.0.1:%d/api/v1" % self.srv.server_address[1]
        self.t = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.t.start()
        self.tokens = {}

    def close(self):
        self.srv.shutdown()
        self.srv.server_close()

    def token(self, who):
        if who not in self.tokens:
            code, body = self.api(
                "POST", "/auth/login", {"email": EMAILS[who], "password": PW}, None
            )
            assert code == 200, (who, code, body)
            self.tokens[who] = body["token"]
        return self.tokens[who]

    def api(self, method, path, body=None, who="student", headers=None):
        h = {"Accept": "application/json"}
        data = None
        if body is not None:
            data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
        if who:
            h["Authorization"] = "Bearer " + self.token(who)
        h.update(headers or {})
        try:
            r = urllib.request.urlopen(
                urllib.request.Request(
                    self.base + path, data=data, method=method, headers=h
                ),
                timeout=30,
            )
            code, raw, ct = r.status, r.read(), r.headers.get("Content-Type", "")
        except urllib.error.HTTPError as e:
            code, raw, ct = e.code, e.read(), e.headers.get("Content-Type", "")
        if "json" in ct and raw:
            return code, json.loads(raw)
        return code, raw
