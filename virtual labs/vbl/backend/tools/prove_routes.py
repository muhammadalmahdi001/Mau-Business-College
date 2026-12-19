#!/usr/bin/env python3
"""Batch 56: which routes have a recorded success (HTTP 2xx) from the test suites and the sweep?  Prints a count and writes the routes that have none.

    cd backend && python3 tools/prove_routes.py [--out ../audit56/without_a_success.txt] [--baseline ../audit54/wiring_diff_final.json]

It wraps the real HTTP harness, runs the success/deploy test modules and the route sweep, and records every (method, route) that answered 2xx.
The baseline file lists the routes batch 54 called unproven (unreferenced + not_exercised + literal_only), so the result is comparable across batches.
"""

import argparse, json, os, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, os.path.join(HERE, "..", "tests"))
sys.path.insert(0, HERE)
os.environ.setdefault("VBL_USER_RATE", "100000")
os.environ.setdefault("VBL_SECRET", "prove-secret-not-for-production")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")
import http_harness, wiring_diff as wd


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out")
    ap.add_argument(
        "--all",
        help="also write EVERY route with no recorded success, not only the batch 54 baseline",
    )
    ap.add_argument(
        "--baseline",
        default=os.path.join(HERE, "..", "..", "audit54", "wiring_diff_final.json"),
    )
    a = ap.parse_args()
    routes = wd.load_routes()
    ok = set()
    orig = http_harness.Harness.api

    def api(self, method, path, body=None, who="student", headers=None):
        r = orig(self, method, path, body, who, headers)
        if r[0] < 300:
            full = (
                path.split("?")[0]
                if path.startswith(("/integration", "/api/v1", "/lab", "/app"))
                else "/api/v1" + path.split("?")[0]
            )
            rt, _ = wd.route_for(routes, method, full)
            if rt:
                ok.add((rt["method"], rt["path"]))
        return r

    http_harness.Harness.api = api
    mods = [
        m
        for m in sorted(os.listdir(os.path.join(HERE, "..", "tests")))
        if m.startswith("test_batch5") and m.endswith(".py")
    ]
    for m in mods:
        __import__(m[:-3])
        unittest.TextTestRunner(verbosity=0, stream=open(os.devnull, "w")).run(
            unittest.TestLoader().loadTestsFromModule(sys.modules[m[:-3]])
        )
    import route_sweep as rs

    for k, c, who, *_ in rs.run()["seen"]:
        if c < 300:
            ok.add(tuple(k.split(" ", 1)))
    base = json.load(open(a.baseline))
    unp = {
        (r["method"], r["path"])
        for k in ("unreferenced", "not_exercised", "literal_only")
        for r in base[k]
    }
    left = sorted(unp - ok)
    if a.all:
        open(a.all, "w").write(
            "\n".join(
                "%s %s" % (r["method"], r["path"])
                for r in sorted(routes, key=lambda r: (r["path"], r["method"]))
                if (r["method"], r["path"]) not in ok
            )
            + "\n"
        )
    print(
        "baseline unproven %d: proven now %d, still without a success %d; routes with a recorded success overall %d of %d"
        % (len(unp), len(unp & ok), len(left), len(ok), len(routes))
    )
    if a.out:
        os.makedirs(os.path.dirname(a.out), exist_ok=True)
        open(a.out, "w").write(
            "\n".join(
                "%s %s" % (m, p.replace("/api/v1/companies/{company_id}", "C:"))
                for m, p in left
            )
            + "\n"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
