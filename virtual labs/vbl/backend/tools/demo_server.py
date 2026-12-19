"""Run the Lab with demo data and open the web app:  cd backend && VBL_SECRET=anything python3 tools/demo_server.py [--port 8000]
Then browse to http://127.0.0.1:8000/app and sign in with one of the accounts printed below (password Str0ngPassw0rd).
In-memory only: everything resets when you stop it. For a real deployment run vbl.api.wsgi with VBL_DB and TLS (see README)."""

import argparse, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
os.environ.setdefault("VBL_SECRET", "demo-secret-not-for-production")
os.environ.setdefault(
    "VBL_ALLOW_PLAINTEXT_SECRETS", "1"
)  # demo only: no VBL_DATA_KEY needed
from socketserver import ThreadingMixIn
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server
from tools import demo_world
from vbl.api.wsgi import WsgiApp


class Threaded(ThreadingMixIn, WSGIServer):
    request_queue_size = 256  # the default is 5: a burst of 25 connections overflowed it and each overflow waited a 1 s TCP retry (p99 was ~1 s, p50 7 ms)
    daemon_threads = True


class Quiet(WSGIRequestHandler):
    def log_message(self, *a):
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--host", default="127.0.0.1")
    a = ap.parse_args()
    w = demo_world.build()
    v, admin = w["v"], w["admin"]
    prog = v.platform.create_programme(
        admin, "BMA", "Business Management & Accountancy"
    )
    unit = v.platform.create_unit(admin, prog, "U1", "Bank reconciliation")
    comp = v.competency.create_competency(
        admin, unit, "C-AC052", "Prepare bank reconciliation"
    )
    v.assessment.create_rubric(
        admin,
        comp,
        "Bank rec rubric",
        [
            {"id": "diff", "description": "Identifies differences"},
            {"id": "adj", "description": "Records adjustments"},
        ],
        max_attempts=3,
    )
    v.competency.capture_evidence(
        w["student"],
        comp,
        "Bank reconciliation, April",
        "Matched the cashbook to the statement; two timing differences remain.",
        "SCENARIO_ACTIVITY",
        "scenario:demo/act-1",
    )
    srv = make_server(
        a.host, a.port, WsgiApp(v), server_class=Threaded, handler_class=Quiet
    )
    print(
        f"Virtual Business Lab demo on http://{a.host}:{a.port}/app   (Ctrl-C to stop)"
    )
    print(
        "Accounts (password Str0ngPassw0rd): student@demo.test  trainer@demo.test  assessor@demo.test  admin@demo.test  root@demo.test"
    )
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
