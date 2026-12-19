#!/usr/bin/env python3
"""TE014 load test: N concurrent users hammer a running API and report throughput, latency percentiles and errors.
    python3 tools/loadtest.py --base http://127.0.0.1:8000 --email u@x --password ... --users 20 --requests 50 [--path /api/v1/companies --path /api/v1/auth/me]
Reads only. Prints a JSON report; exit 1 if any request failed (non-2xx other than an expected 429, or a transport error) or --p95-ms is exceeded.
Note the per-user rate limit (VBL_USER_RATE, default 300/min) applies: a run longer than that per user will see 429s, which are counted separately."""

import argparse, json, statistics, sys, threading, time, urllib.error, urllib.request


def run_load(base, tokens, paths, requests_per_user, ctx=None, headers_for=None):
    """tokens: one bearer token per simulated user. Returns a report dict. Pure stdlib, thread per user."""
    lat, codes, errors = [], {}, []
    lock = threading.Lock()

    def user(tok):
        for i in range(requests_per_user):
            path = paths[i % len(paths)]
            req = urllib.request.Request(
                base + path, headers={"Authorization": "Bearer " + tok}
            )
            t0 = time.perf_counter()
            try:
                with urllib.request.urlopen(req, timeout=30, context=ctx) as r:
                    r.read()
                    code = r.status
            except urllib.error.HTTPError as e:
                e.read()
                code = e.code
            except Exception as e:  # noqa: BLE001
                with lock:
                    errors.append(f"{type(e).__name__}: {e}")
                continue
            dt = (time.perf_counter() - t0) * 1000
            with lock:
                lat.append(dt)
                codes[code] = codes.get(code, 0) + 1

    t0 = time.perf_counter()
    ts = [threading.Thread(target=user, args=(t,)) for t in tokens]
    [t.start() for t in ts]
    [t.join() for t in ts]
    wall = time.perf_counter() - t0
    lat.sort()
    pct = lambda p: round(lat[min(len(lat) - 1, int(len(lat) * p))], 1) if lat else None  # noqa: E731
    return {
        "users": len(tokens),
        "requests": len(lat) + len(errors),
        "ok": sum(v for k, v in codes.items() if 200 <= k < 300),
        "codes": codes,
        "transport_errors": len(errors),
        "error_samples": errors[:3],
        "seconds": round(wall, 2),
        "rps": round(len(lat) / wall, 1) if wall else None,
        "ms": {
            "p50": pct(0.5),
            "p95": pct(0.95),
            "p99": pct(0.99),
            "max": round(lat[-1], 1) if lat else None,
            "mean": round(statistics.mean(lat), 1) if lat else None,
        },
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--base", required=True)
    ap.add_argument("--email", required=True)
    ap.add_argument("--password", required=True)
    ap.add_argument("--users", type=int, default=10)
    ap.add_argument("--requests", type=int, default=30)
    ap.add_argument("--path", action="append")
    ap.add_argument("--p95-ms", type=float)
    a = ap.parse_args()
    toks = []
    for _ in range(a.users):  # one session per simulated user
        req = urllib.request.Request(
            a.base + "/api/v1/auth/login",
            data=json.dumps({"email": a.email, "password": a.password}).encode(),
            headers={"Content-Type": "application/json"},
        )
        toks.append(json.loads(urllib.request.urlopen(req, timeout=30).read())["token"])
    rep = run_load(
        a.base, toks, a.path or ["/api/v1/auth/me", "/api/v1/companies"], a.requests
    )
    print(json.dumps(rep, indent=1))
    bad = (
        rep["transport_errors"]
        or any(k >= 500 or (k >= 400 and k != 429) for k in rep["codes"])
        or (a.p95_ms and rep["ms"]["p95"] and rep["ms"]["p95"] > a.p95_ms)
    )
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
