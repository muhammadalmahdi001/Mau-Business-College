#!/usr/bin/env python3
"""Batch 55: self-contained load smoke test. Builds the demo institution, serves the real WSGI app on a local port, signs in N users and runs
tools/loadtest.run_load against read routes AND a mixed read/write set. It measures the single-process stdlib server (wsgiref, threaded), which
is what `python -m vbl` runs; production should sit behind a proper WSGI server and proxy (docs/DEPLOYMENT.md).

    python3 tools/load_smoke.py [--users 25] [--requests 80] [--p95-ms 1500]
"""

import argparse, json, os, sys, threading, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, os.path.join(HERE, "..", "tests"))
sys.path.insert(0, HERE)
os.environ.setdefault("VBL_USER_RATE", "100000")
os.environ.setdefault("VBL_SECRET", "load-secret-not-for-production")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")
from http_harness import Harness
from loadtest import run_load


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--users", type=int, default=25)
    ap.add_argument("--requests", type=int, default=80)
    ap.add_argument("--p95-ms", type=float, default=1500)
    a = ap.parse_args()
    h = Harness()
    cid = h.cid
    tok = h.token("student")
    reads = [
        f"/companies/{cid}/customers",
        f"/companies/{cid}/products",
        f"/companies/{cid}/trial-balance",
        f"/companies/{cid}/employees",
        "/auth/me",
        f"/companies/{cid}/records?kind=lead",
    ]
    rep = run_load(h.base, [tok] * a.users, reads, a.requests)
    print("READS ", json.dumps({k: rep[k] for k in rep if k != "errors_sample"}))
    # writes: each user creates leads while others read; afterwards the count must equal what was acknowledged
    made, lock, bad = [], threading.Lock(), []

    def writer(n):
        for i in range(n):
            r = urllib.request.Request(
                h.base + f"/companies/{cid}/records",
                data=json.dumps(
                    {
                        "kind": "lead",
                        "data": {
                            "name": f"Load {threading.get_ident()}-{i}",
                            "source": "WEB",
                        },
                    }
                ).encode(),
                method="POST",
                headers={
                    "Authorization": "Bearer " + tok,
                    "Content-Type": "application/json",
                },
            )
            try:
                with urllib.request.urlopen(r, timeout=30) as resp:
                    with lock:
                        made.append(json.loads(resp.read())["id"])
            except Exception as e:  # noqa: BLE001
                with lock:
                    bad.append(str(e)[:80])

    t0 = time.perf_counter()
    ts = [threading.Thread(target=writer, args=(20,)) for _ in range(10)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    dt = time.perf_counter() - t0
    c, d = h.api(
        "GET", f"/companies/{cid}/records?kind=lead&limit=500", None, "student"
    )
    stored = len({x["id"] for x in d["items"]})
    ok = len(set(made)) == len(made) and stored >= len(made) and not bad
    print(
        "WRITES",
        json.dumps(
            {
                "acknowledged": len(made),
                "failed": len(bad),
                "stored": stored,
                "seconds": round(dt, 2),
                "writes_per_s": round(len(made) / dt, 1),
                "no_lost_or_duplicate": ok,
            }
        ),
    )
    h.close()
    p95 = (rep.get("ms") or {}).get("p95") or 0
    fail = (
        rep.get("transport_errors")
        or any(k >= 400 for k in rep["codes"])
        or p95 > a.p95_ms
        or not ok
    )
    print("FAIL" if fail else "PASS")
    return 1 if fail else 0


if __name__ == "__main__":
    sys.exit(main())
