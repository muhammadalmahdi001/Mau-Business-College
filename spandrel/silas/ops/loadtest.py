"""OPS024 Load Testing Framework.

A load test here is a *read-only* script of requests replayed by a pool of virtual users against either this process (called in-process through the WSGI interface, so no network is involved) or an
HTTP address that is on a short allow-list.  Users are added gradually over a ramp, each loops through the scenario with a think time, and every request's latency and status are kept.  The result
is judged against thresholds (95th percentile latency, error rate), compared with the previous run of the same scenario to catch regressions, and stored so the readiness assessment and the capacity
planner can use measured numbers instead of guesses.

For the in-process target the per-user and per-address rate limits are lifted for the test's own principal and synthetic address while it runs (and restored afterwards), because the aim is to measure the
application; a test over HTTP is subject to the limiter, and requests it refuses are reported as rate limited.  Safety is part of the design: only GET steps exist in built-in scenarios and custom scenarios must be GET; the number of users and the duration are capped; a test is refused while maintenance is on or
the host is already overloaded; and a non-local target needs an explicit allow-list entry and a confirmation.  Load tests never create, change or delete data.
"""
from __future__ import annotations

import io
import json
import os
import random
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .metrics import linear_fit

SCENARIOS = {
    "smoke": {"description": "Health and identity only: proves the stack answers under light load", "steps": [{"path": "/health/live", "weight": 3, "auth": False}, {"path": "/health/ready", "weight": 2, "auth": False}, {"path": "/me", "weight": 3}]},
    "read_mix": {"description": "A typical read-heavy session: identity, health and administration dashboards", "steps": [{"path": "/me", "weight": 5}, {"path": "/health/ready", "weight": 2, "auth": False}, {"path": "/adm/overview", "weight": 1},
                                                                                              {"path": "/adm/usage?days=7", "weight": 1}, {"path": "/ops/overview", "weight": 1}]},
    "dashboards": {"description": "Heavy aggregate queries: every administration dashboard", "steps": [{"path": p, "weight": 1} for p in ("/adm/overview", "/adm/usage?days=30", "/adm/cost", "/adm/performance", "/adm/errors", "/adm/audit", "/adm/health", "/adm/logs/stats")]},
}
LOCAL = {"localhost", "127.0.0.1", "::1"}
MAX_SAMPLES = 200_000


def pct(sorted_vals: list[float], q: float) -> float | None:
    if not sorted_vals:
        return None
    i = min(len(sorted_vals) - 1, max(0, int(round(q * (len(sorted_vals) - 1)))))
    return round(sorted_vals[i], 2)


class LoadTester:
    def __init__(self, app, wsgi_getter=None):
        self.app, self.db = app, app.db
        self._wsgi = wsgi_getter or (lambda: getattr(app, "wsgi", None))
        self._running = threading.Event()

    def _cfg(self, key, default):
        return self.app.config.get(f"ops.loadtest.{key}", self.app.settings.default_tenant, default)

    # ------------------------------------------------------------------ definitions
    def scenarios(self) -> list[dict]:
        return [{"name": n, "description": s["description"], "steps": len(s["steps"]), "paths": [x["path"] for x in s["steps"]]} for n, s in SCENARIOS.items()]

    def validate_scenario(self, steps: list[dict]) -> list[dict]:
        if not isinstance(steps, list) or not steps or len(steps) > 50:
            raise ValidationError("a scenario has 1 to 50 steps")
        out = []
        for i, st in enumerate(steps):
            path = (st or {}).get("path", "")
            if not isinstance(path, str) or not path.startswith("/") or ".." in path or len(path) > 300:
                raise ValidationError(f"step {i + 1}: path must start with '/' and be a plain path")
            if (st.get("method") or "GET").upper() != "GET":
                raise ValidationError(f"step {i + 1}: load tests are read-only; only GET steps are allowed")
            w = st.get("weight", 1)
            if not isinstance(w, (int, float)) or isinstance(w, bool) or not 0 < w <= 100:
                raise ValidationError(f"step {i + 1}: weight must be between 0 and 100")
            out.append({"path": path, "weight": float(w), "auth": bool(st.get("auth", True))})
        return out

    # ------------------------------------------------------------------ guards
    def _check_target(self, target: str, confirm: bool) -> tuple[str, str | None]:
        if target in ("inprocess", "", None):
            if self._wsgi() is None:
                raise Conflict("the in-process target is not available in this deployment; give an http target")
            return "inprocess", None
        u = urllib.parse.urlparse(target)
        if u.scheme not in ("http", "https") or not u.hostname:
            raise ValidationError("target must be 'inprocess' or an http(s) URL")
        allowed = LOCAL | set(self._cfg("allowed_hosts", []) or [])
        if u.hostname not in allowed:
            raise Forbidden(f"'{u.hostname}' is not an allowed load-test target; add it to ops.loadtest.allowed_hosts first", detail={"allowed": sorted(allowed)})
        if u.hostname not in LOCAL and not confirm:
            raise Conflict("this target is not local; repeat with confirm=true to send load to it")
        return "http", target.rstrip("/")

    def _check_system(self) -> None:
        if self.app.maintenance.active():
            raise Conflict("maintenance mode is on; a load test would measure the maintenance page")
        if self._running.is_set():
            raise Conflict("a load test is already running")
        try:
            load = os.getloadavg()[0]
            if load > 2 * (os.cpu_count() or 1):
                raise Conflict(f"the host is already overloaded (load {round(load, 1)}); try again when it is quiet")
        except (OSError, AttributeError):
            pass

    # ------------------------------------------------------------------ requests
    def _inproc(self, wsgi, path: str, token: str | None) -> tuple[int, float]:
        q = ""
        if "?" in path:
            path, q = path.split("?", 1)
        env = {"REQUEST_METHOD": "GET", "PATH_INFO": "/api/v1" + path, "QUERY_STRING": q, "wsgi.input": io.BytesIO(b""), "CONTENT_LENGTH": "0", "CONTENT_TYPE": "", "REMOTE_ADDR": "10.255.0.1", "HTTP_X_LOADTEST": "1"}
        if token:
            env["HTTP_AUTHORIZATION"] = "Bearer " + token
        box = {}

        def sr(status, headers):
            box["s"] = int(status.split()[0])
        t0 = time.perf_counter()
        body = wsgi(env, sr)
        b"".join(body)
        return box.get("s", 0), (time.perf_counter() - t0) * 1000

    def _http(self, base: str, path: str, token: str | None, timeout: float) -> tuple[int, float]:
        req = urllib.request.Request(base + "/api/v1" + path, headers={"X-Loadtest": "1", **({"Authorization": "Bearer " + token} if token else {})})
        t0 = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                r.read()
                return r.status, (time.perf_counter() - t0) * 1000
        except urllib.error.HTTPError as exc:
            return exc.code, (time.perf_counter() - t0) * 1000
        except Exception:  # noqa: BLE001 - a refused connection or timeout counts as a failed request
            return 0, (time.perf_counter() - t0) * 1000

    # ------------------------------------------------------------------ run
    def run(self, p: Principal, *, scenario: str = "smoke", steps: list[dict] | None = None, users: int = 10, duration_s: float = 15.0, ramp_s: float | None = None, think_ms: float = 50.0,
            target: str = "inprocess", token: str | None = None, p95_ms: float = 1500.0, max_error_rate: float = 0.01, confirm: bool = False) -> dict:
        if p.role != "admin":
            raise Forbidden("only an administrator can run a load test")
        max_users, max_dur = int(self._cfg("max_users", 100)), float(self._cfg("max_duration_s", 300))
        if not 1 <= users <= max_users:
            raise ValidationError(f"users must be between 1 and {max_users}")
        if not 1 <= duration_s <= max_dur:
            raise ValidationError(f"duration must be between 1 and {max_dur:g} seconds")
        if ramp_s is None:
            ramp_s = min(3.0, duration_s / 3)
        if not 0 <= ramp_s <= duration_s:
            raise ValidationError("ramp cannot be longer than the test")
        if not 0 <= think_ms <= 10000:
            raise ValidationError("think time must be between 0 and 10000 ms")
        if steps is not None:
            plan, name = self.validate_scenario(steps), "custom"
        elif scenario in SCENARIOS:
            plan, name = SCENARIOS[scenario]["steps"], scenario
        else:
            raise NotFound(f"unknown scenario '{scenario}'", detail={"scenarios": sorted(SCENARIOS)})
        mode, base = self._check_target(target, confirm)
        self._check_system()
        if mode == "inprocess":
            token = self.app.tokens.issue(Principal(user_id=p.user_id, tenant_id=p.tenant_id, role=p.role))
        elif not token:
            raise ValidationError("an http target needs a bearer token for the authenticated steps")
        wsgi = self._wsgi() if mode == "inprocess" else None
        weights = [s["weight"] for s in plan]
        samples: list[tuple[float, str, int, float]] = []
        lock = threading.Lock()
        stop_at = time.time() + duration_s
        start = time.time()
        peak = {"n": 0}
        active = {"n": 0}
        self._running.set()
        gw = getattr(self.app, "gateway", None)
        exempt = (f"{p.tenant_id}:{p.user_id}", "10.255.0.1")
        if mode == "inprocess" and gw is not None:       # measure the application, not the rate limiter: lifted for this principal and this synthetic address only, for the run only
            gw.exempt_users.add(exempt[0])
            gw.exempt_ips.add(exempt[1])

        def worker(delay: float):
            time.sleep(delay)
            with lock:
                active["n"] += 1
                peak["n"] = max(peak["n"], active["n"])
            rnd = random.Random(id(threading.current_thread()))
            try:
                while time.time() < stop_at:
                    step = rnd.choices(plan, weights)[0]
                    tok = token if step.get("auth", True) else None
                    try:
                        status, ms = self._inproc(wsgi, step["path"], tok) if mode == "inprocess" else self._http(base, step["path"], tok, 15.0)
                    except Exception:  # noqa: BLE001 - a request that blows up is a failed request, not a dead virtual user
                        status, ms = 0, 0.0
                    with lock:
                        if len(samples) < MAX_SAMPLES:
                            samples.append((time.time() - start, step["path"].split("?")[0], status, ms))
                    if think_ms:
                        time.sleep(think_ms / 1000 * (0.5 + rnd.random()))
            finally:
                with lock:
                    active["n"] -= 1
        threads = [threading.Thread(target=worker, args=(ramp_s * i / max(1, users), ), daemon=True) for i in range(users)]
        try:
            for t in threads:
                t.start()
            for t in threads:
                t.join(duration_s + 30)
        finally:
            self._running.clear()
            if gw is not None:
                gw.exempt_users.discard(exempt[0])
                gw.exempt_ips.discard(exempt[1])
        wall = time.time() - start
        results = self.summarise(samples, wall, users, peak["n"], p95_ms, max_error_rate)
        prev = self.db.one("SELECT results FROM ops_loadtests WHERE scenario=? AND target=? ORDER BY started_at DESC LIMIT 1", [name, mode if mode == "inprocess" else base])
        results["vs_previous"] = self.compare(results, jloads(prev["results"], {})) if prev else None
        lid = new_id("lt")
        self.db.insert("ops_loadtests", {"id": lid, "scenario": name, "target": mode if mode == "inprocess" else base, "config": jdumps({"users": users, "duration_s": duration_s, "ramp_s": ramp_s, "think_ms": think_ms,
                                         "thresholds": {"p95_ms": p95_ms, "max_error_rate": max_error_rate}, "steps": [s["path"] for s in plan]}), "results": jdumps(results), "passed": 1 if results["passed"] else 0,
                                         "started_at": start, "finished_at": time.time(), "created_by": p.user_id})
        self.app.audit.record("ops.loadtest.run", actor=p.user_id, tenant_id=p.tenant_id, target=lid, outcome="ok" if results["passed"] else "failed", detail={"scenario": name, "users": users, "rps": results["sustained_rps"]})
        return {"id": lid, "scenario": name, "target": mode if mode == "inprocess" else base, **results}

    # ------------------------------------------------------------------ analysis
    @staticmethod
    def summarise(samples: list[tuple[float, str, int, float]], wall: float, users: int, peak_users: int, p95_limit: float, err_limit: float) -> dict:
        n = len(samples)
        if n == 0:
            return {"requests": 0, "passed": False, "failures": ["no requests completed"], "users": users, "wall_seconds": round(wall, 1)}
        lat = sorted(s[3] for s in samples)
        errors = sum(1 for s in samples if s[2] == 0 or s[2] >= 500)
        client = sum(1 for s in samples if 400 <= s[2] < 500)
        limited = sum(1 for s in samples if s[2] == 429)
        by_route: dict[str, list[tuple[int, float]]] = defaultdict(list)
        for _, r, st, ms in samples:
            by_route[r].append((st, ms))
        routes = []
        for r, rows in by_route.items():
            l = sorted(m for _, m in rows)
            routes.append({"route": r, "requests": len(rows), "p50_ms": pct(l, 0.5), "p95_ms": pct(l, 0.95), "max_ms": round(l[-1], 1), "errors": sum(1 for st, _ in rows if st == 0 or st >= 500), "client_errors": sum(1 for st, _ in rows if 400 <= st < 500)})
        routes.sort(key=lambda x: -(x["p95_ms"] or 0))
        buckets: Counter = Counter(int(s[0]) for s in samples)
        seconds = max(buckets) + 1 if buckets else 1
        timeline = [{"second": i, "requests": buckets.get(i, 0)} for i in range(min(seconds, 600))]
        steady = [buckets.get(i, 0) for i in range(max(1, seconds // 4), seconds)] or [n]
        slope = linear_fit([(float(s[0]), s[3]) for s in samples[::max(1, n // 400)]])
        rate = errors / n
        failures = []
        p95 = pct(lat, 0.95)
        if p95 is not None and p95 > p95_limit:
            failures.append(f"95th percentile {p95} ms is above the {p95_limit:g} ms limit")
        if rate > err_limit:
            failures.append(f"error rate {round(rate * 100, 2)}% is above the {round(err_limit * 100, 2)}% limit")
        if limited / n > 0.05:
            failures.append(f"{round(100 * limited / n, 1)}% of requests were rate limited (HTTP 429): the limiter, not the application, set the throughput; use fewer users, longer think time or a higher limit for the test")
        elif client / n > 0.2:
            failures.append(f"{round(100 * client / n)}% of requests were refused with 4xx errors (permissions or rate limits); the numbers do not describe real work")
        return {"requests": n, "users": users, "peak_users": peak_users, "wall_seconds": round(wall, 1), "sustained_rps": round(sum(steady) / len(steady), 2), "average_rps": round(n / wall, 2), "errors": errors,
                "error_rate": round(rate, 4), "client_errors": client, "rate_limited": limited, "latency_ms": {"min": round(lat[0], 1), "p50": pct(lat, 0.5), "p90": pct(lat, 0.9), "p95": p95, "p99": pct(lat, 0.99), "max": round(lat[-1], 1),
                                                                                    "mean": round(sum(lat) / n, 1)}, "routes": routes[:20], "timeline": timeline,
                "latency_trend_ms_per_s": round(slope[0], 3) if slope else None, "degrading_under_load": bool(slope and slope[0] > 5 and lat[-1] > 3 * (pct(lat, 0.5) or 1)),
                "passed": not failures, "failures": failures, "thresholds": {"p95_ms": p95_limit, "max_error_rate": err_limit}}

    @staticmethod
    def compare(now_res: dict, before: dict) -> dict | None:
        if not before or not before.get("requests") or not now_res.get("requests"):
            return None
        out = {}
        p_now, p_then = now_res["latency_ms"]["p95"], before["latency_ms"]["p95"]
        r_now, r_then = now_res["sustained_rps"], before["sustained_rps"]
        out["p95_change_pct"] = round(100 * (p_now - p_then) / p_then, 1) if p_then else None
        out["rps_change_pct"] = round(100 * (r_now - r_then) / r_then, 1) if r_then else None
        out["regression"] = bool((out["p95_change_pct"] or 0) > 25 or (out["rps_change_pct"] or 0) < -20)
        out["note"] = "slower or lower throughput than the previous run of this scenario" if out["regression"] else "within normal variation of the previous run"
        return out

    # ------------------------------------------------------------------ history
    def history(self, scenario: str | None = None, limit: int = 30) -> list[dict]:
        rows = self.db.query("SELECT id, scenario, target, config, results, passed, started_at, created_by FROM ops_loadtests" + (" WHERE scenario=?" if scenario else "") + " ORDER BY started_at DESC LIMIT ?",
                             ([scenario] if scenario else []) + [max(1, min(limit, 200))])
        out = []
        for r in rows:
            res, cfg = jloads(r.pop("results"), {}), jloads(r.pop("config"), {})
            out.append({**r, "users": cfg.get("users"), "duration_s": cfg.get("duration_s"), "requests": res.get("requests"), "rps": res.get("sustained_rps"), "p95_ms": (res.get("latency_ms") or {}).get("p95"), "error_rate": res.get("error_rate")})
        return out

    def get(self, lid: str) -> dict:
        r = self.db.one("SELECT * FROM ops_loadtests WHERE id=?", [lid])
        if not r:
            raise NotFound("load test not found")
        return {"id": r["id"], "scenario": r["scenario"], "target": r["target"], "config": jloads(r["config"], {}), "results": jloads(r["results"], {}), "passed": bool(r["passed"]), "started_at": r["started_at"], "created_by": r["created_by"]}

    def latest_passing(self, max_age_days: float = 30) -> dict | None:
        r = self.db.one("SELECT id, scenario, results, started_at FROM ops_loadtests WHERE passed=1 AND started_at>? ORDER BY started_at DESC LIMIT 1", [now() - max_age_days * 86400])
        return {"id": r["id"], "scenario": r["scenario"], "at": r["started_at"], "results": jloads(r["results"], {})} if r else None
