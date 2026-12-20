"""OPS009 Application Monitoring, OPS010 Performance Monitoring, OPS015 API Monitoring, OPS017 Resource Usage Monitoring.

Every request through the WSGI gateway is timed and counted per method and route pattern (never per concrete URL, so ids do not explode the series).  Counts are aggregated in memory per minute into
fixed latency buckets and flushed to ``ops_metric_minutes``; percentiles are estimated from the buckets, so the cost of a request is a few dictionary updates.  A sampler records process and host
resources.  On top sit the views an operator needs: an application overview with availability and error-budget burn, per-route API tables, latency distributions and trends, and resource trends with a
simple forecast of when the disk fills or whether memory is leaking.  ``prometheus()`` renders the same numbers in the text format scrapers understand.
"""
from __future__ import annotations

import json
import os
import shutil
import threading
import time
from collections import defaultdict

from ..core.db import now

BUCKETS_MS = (5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000)
APDEX_T_MS = 500.0


def bucket_index(ms: float) -> int:
    for i, edge in enumerate(BUCKETS_MS):
        if ms <= edge:
            return i
    return len(BUCKETS_MS)


def percentile_from_buckets(counts: list[int], q: float, max_ms: float | None = None) -> float | None:
    """Linear interpolation inside the bucket holding the q-quantile; the open top bucket is capped by the largest value seen."""
    total = sum(counts)
    if total == 0:
        return None
    target = q * total
    seen = 0
    for i, c in enumerate(counts):
        if c and seen + c >= target:
            lo = BUCKETS_MS[i - 1] if i > 0 else 0.0
            hi = BUCKETS_MS[i] if i < len(BUCKETS_MS) else max(max_ms or lo * 2, lo)
            return round(lo + (hi - lo) * ((target - seen) / c), 1)
        seen += c
    return float(max_ms or BUCKETS_MS[-1])


def linear_fit(points: list[tuple[float, float]]) -> tuple[float, float] | None:
    """Least-squares slope and intercept of (x, y) points, or None when there is no trend to speak of."""
    n = len(points)
    if n < 3:
        return None
    sx, sy = sum(p[0] for p in points), sum(p[1] for p in points)
    sxx, sxy = sum(p[0] * p[0] for p in points), sum(p[0] * p[1] for p in points)
    den = n * sxx - sx * sx
    if den == 0:
        return None
    slope = (n * sxy - sx * sy) / den
    return slope, (sy - slope * sx) / n


class MetricsCollector:
    """OPS009 / OPS010 / OPS015."""

    def __init__(self, app, node_id: str):
        self.app, self.db, self.node = app, app.db, node_id
        self._lock = threading.Lock()
        self._cells: dict[tuple[int, str, str], dict] = {}
        self.inflight = 0
        self.peak_inflight = 0
        self.started = time.time()

    # ------------------------------------------------------------------ recording
    def begin(self) -> None:
        with self._lock:
            self.inflight += 1
            self.peak_inflight = max(self.peak_inflight, self.inflight)

    def observe(self, method: str, route: str, status: int, seconds: float) -> None:
        ms = seconds * 1000.0
        minute = int(time.time() // 60)
        key = (minute, method, route)
        with self._lock:
            self.inflight = max(0, self.inflight - 1)
            c = self._cells.get(key)
            if c is None:
                c = self._cells[key] = {"count": 0, "e4xx": 0, "e5xx": 0, "sum_ms": 0.0, "max_ms": 0.0, "buckets": [0] * (len(BUCKETS_MS) + 1)}
            c["count"] += 1
            c["sum_ms"] += ms
            c["max_ms"] = max(c["max_ms"], ms)
            c["buckets"][bucket_index(ms)] += 1
            if status >= 500:
                c["e5xx"] += 1
            elif status >= 400:
                c["e4xx"] += 1

    def flush(self, *, include_current: bool = False) -> int:
        """Writes finished minutes (and optionally the running one) to the database, merging with rows already there from an earlier flush."""
        cutoff = int(time.time() // 60) + (1 if include_current else 0)
        with self._lock:
            ready = {k: v for k, v in self._cells.items() if k[0] < cutoff}
            for k in ready:
                del self._cells[k]
        for (minute, method, route), c in ready.items():
            row = self.db.one("SELECT count, e4xx, e5xx, sum_ms, max_ms, buckets FROM ops_metric_minutes WHERE ts=? AND method=? AND route=? AND node=?", [minute, method, route, self.node])
            if row:
                old = json.loads(row["buckets"])
                merged = [a + b for a, b in zip(old, c["buckets"])]
                self.db.execute("UPDATE ops_metric_minutes SET count=?, e4xx=?, e5xx=?, sum_ms=?, max_ms=?, buckets=? WHERE ts=? AND method=? AND route=? AND node=?",
                                [row["count"] + c["count"], row["e4xx"] + c["e4xx"], row["e5xx"] + c["e5xx"], row["sum_ms"] + c["sum_ms"], max(row["max_ms"], c["max_ms"]), json.dumps(merged), minute, method, route, self.node])
            else:
                self.db.insert("ops_metric_minutes", {"ts": minute, "method": method, "route": route, "node": self.node, "count": c["count"], "e4xx": c["e4xx"], "e5xx": c["e5xx"], "sum_ms": c["sum_ms"],
                                                      "max_ms": c["max_ms"], "buckets": json.dumps(c["buckets"])})
        return len(ready)

    def prune(self, days: int = 14) -> int:
        return self.db.execute("DELETE FROM ops_metric_minutes WHERE ts<?", [int((time.time() - days * 86400) // 60)])

    # ------------------------------------------------------------------ reading
    def _rows(self, minutes: int, route: str | None = None, offset_min: int = 0) -> list[dict]:
        """Stored minutes plus the unflushed ones, so the newest requests are visible at once."""
        self.flush()
        hi = int(time.time() // 60) + 1 - offset_min
        lo = hi - minutes
        sql = "SELECT ts, method, route, count, e4xx, e5xx, sum_ms, max_ms, buckets FROM ops_metric_minutes WHERE ts>=? AND ts<?" + (" AND route=?" if route else "")
        rows = self.db.query(sql, [lo, hi] + ([route] if route else []))
        for r in rows:
            r["buckets"] = json.loads(r["buckets"])
        with self._lock:
            for (ts, method, rt), c in self._cells.items():
                if lo <= ts < hi and (not route or rt == route):
                    rows.append({"ts": ts, "method": method, "route": rt, **{k: (list(v) if k == "buckets" else v) for k, v in c.items()}})
        return rows

    @staticmethod
    def _fold(rows: list[dict]) -> dict:
        n = sum(r["count"] for r in rows)
        buckets = [0] * (len(BUCKETS_MS) + 1)
        for r in rows:
            for i, v in enumerate(r["buckets"]):
                buckets[i] += v
        mx = max((r["max_ms"] for r in rows), default=0.0)
        sat = sum(buckets[:bucket_index(APDEX_T_MS) + 1])
        tol = sum(buckets[bucket_index(APDEX_T_MS) + 1:bucket_index(APDEX_T_MS * 4) + 1])
        return {"requests": n, "errors_4xx": sum(r["e4xx"] for r in rows), "errors_5xx": sum(r["e5xx"] for r in rows), "avg_ms": round(sum(r["sum_ms"] for r in rows) / n, 1) if n else None,
                "p50_ms": percentile_from_buckets(buckets, 0.5, mx), "p95_ms": percentile_from_buckets(buckets, 0.95, mx), "p99_ms": percentile_from_buckets(buckets, 0.99, mx), "max_ms": round(mx, 1),
                "apdex": round((sat + tol / 2) / n, 3) if n else None, "buckets": buckets}

    def routes(self, minutes: int = 60, *, min_requests: int = 1, sort: str = "requests") -> list[dict]:
        grouped: dict[tuple[str, str], list[dict]] = defaultdict(list)
        for r in self._rows(minutes):
            grouped[(r["method"], r["route"])].append(r)
        out = []
        for (method, route), rows in grouped.items():
            f = self._fold(rows)
            if f["requests"] < min_requests:
                continue
            f.pop("buckets")
            out.append({"method": method, "route": route, **f, "error_rate": round(f["errors_5xx"] / f["requests"], 4), "client_error_rate": round(f["errors_4xx"] / f["requests"], 4), "rps": round(f["requests"] / (minutes * 60), 3)})
        keys = {"requests": lambda r: -r["requests"], "slowest": lambda r: -(r["p95_ms"] or 0), "errors": lambda r: (-r["error_rate"], -r["requests"])}
        return sorted(out, key=keys.get(sort, keys["requests"]))

    def overview(self, minutes: int = 15) -> dict:
        rows = self._rows(minutes)
        f = self._fold(rows)
        f.pop("buckets")
        classes = {"2xx_3xx": f["requests"] - f["errors_4xx"] - f["errors_5xx"], "4xx": f["errors_4xx"], "5xx": f["errors_5xx"]}
        return {"window_minutes": minutes, **f, "rps": round(f["requests"] / (minutes * 60), 3), "error_rate": round(f["errors_5xx"] / f["requests"], 4) if f["requests"] else 0.0, "status_classes": classes,
                "inflight": self.inflight, "peak_inflight": self.peak_inflight}

    # ------------------------------------------------------------------ OPS009 application view
    def application(self, slo_availability: float = 0.995) -> dict:
        short, long_ = self.overview(5), self.overview(60)
        budget = 1.0 - slo_availability

        def burn(o):
            return round(o["error_rate"] / budget, 2) if o["requests"] >= 20 else None
        b5, b60 = burn(short), burn(long_)
        status = "burning_fast" if b5 is not None and b60 is not None and b5 >= 14 and b60 >= 14 else "burning" if b60 is not None and b60 >= 3 else "ok" if long_["requests"] else "idle"
        health = self.app.health.run_all()
        return {"node": self.node, "version": getattr(self.app, "version", None) or "dev", "uptime_s": round(time.time() - self.started), "status": status, "slo_availability": slo_availability,
                "error_budget_burn": {"last_5_min": b5, "last_hour": b60, "meaning": "1.0 spends the error budget exactly on schedule; sustained values above 3 spend it three times too fast"},
                "last_5_min": short, "last_hour": long_, "platform_health": health["status"], "unhealthy_services": [k for k, v in health["checks"].items() if v.get("status") not in ("healthy", "ok")]}

    # ------------------------------------------------------------------ OPS010 performance view
    def performance(self, hours: int = 6) -> dict:
        minutes = max(1, int(hours)) * 60
        rows = self._rows(minutes)
        total = self._fold(rows)
        hist = [{"up_to_ms": BUCKETS_MS[i] if i < len(BUCKETS_MS) else None, "requests": c} for i, c in enumerate(total["buckets"])]
        by_hour: dict[int, list[dict]] = defaultdict(list)
        for r in rows:
            by_hour[r["ts"] // 60].append(r)
        trend = []
        for h, rs in sorted(by_hour.items()):
            f = self._fold(rs)
            trend.append({"hour_start": h * 3600, "requests": f["requests"], "p50_ms": f["p50_ms"], "p95_ms": f["p95_ms"], "error_rate": round(f["errors_5xx"] / f["requests"], 4) if f["requests"] else 0})
        p95s = [t["p95_ms"] for t in trend if t["p95_ms"] is not None]
        drift = None
        if len(p95s) >= 4:
            half = len(p95s) // 2
            first, last = sum(p95s[:half]) / half, sum(p95s[half:]) / (len(p95s) - half)
            drift = {"change_pct": round(100 * (last - first) / first, 1) if first else None, "verdict": "slower" if last > first * 1.25 else "faster" if last < first * 0.8 else "steady"}
        slow = self.routes(minutes, min_requests=5, sort="slowest")[:8]
        dbt = self.db_probe()
        return {"hours": hours, "summary": {k: v for k, v in total.items() if k != "buckets"}, "histogram": hist, "hourly": trend, "p95_drift": drift, "slowest_routes": slow, "database": dbt}

    def db_probe(self, samples: int = 5) -> dict:
        times = []
        for _ in range(samples):
            t0 = time.perf_counter()
            self.db.scalar("SELECT 1")
            times.append((time.perf_counter() - t0) * 1000)
        times.sort()
        return {"dialect": self.db.dialect, "probe_ms_median": round(times[len(times) // 2], 3), "probe_ms_max": round(times[-1], 3), "samples": samples}

    # ------------------------------------------------------------------ OPS015 API view
    def api(self, minutes: int = 60, slo_p95_ms: float = 2000.0, slo_error_rate: float = 0.01) -> dict:
        now_rows = self.routes(minutes, min_requests=1)
        before = {(r["method"], r["route"]): r for r in self._previous_routes(minutes)}
        table = []
        for r in now_rows:
            prev = before.get((r["method"], r["route"]))
            issues = []
            if r["p95_ms"] is not None and r["requests"] >= 5 and r["p95_ms"] > slo_p95_ms:
                issues.append(f"slow: p95 {r['p95_ms']} ms against {slo_p95_ms:g}")
            if r["requests"] >= 5 and r["error_rate"] > slo_error_rate:
                issues.append(f"failing: {round(r['error_rate'] * 100, 1)}% server errors")
            if prev and prev["requests"] >= 10 and r["requests"] >= 10 and r["error_rate"] > max(0.02, prev["error_rate"] * 3):
                issues.append("error rate has risen sharply since the previous period")
            if prev and prev["p95_ms"] and r["p95_ms"] and r["requests"] >= 10 and r["p95_ms"] > prev["p95_ms"] * 2 and r["p95_ms"] > 200:
                issues.append("latency has more than doubled since the previous period")
            table.append({**r, "issues": issues, "new_route": prev is None})
        return {"window_minutes": minutes, "routes": table, "routes_seen": len(table), "with_issues": [t["method"] + " " + t["route"] for t in table if t["issues"]],
                "unused_routes": self._unused(minutes), "slo": {"p95_ms": slo_p95_ms, "error_rate": slo_error_rate}}

    def _previous_routes(self, minutes: int) -> list[dict]:
        grouped: dict[tuple[str, str], list[dict]] = defaultdict(list)
        for r in self._rows(minutes, offset_min=minutes):
            grouped[(r["method"], r["route"])].append(r)
        out = []
        for (method, route), rows in grouped.items():
            f = self._fold(rows)
            out.append({"method": method, "route": route, "requests": f["requests"], "p95_ms": f["p95_ms"], "error_rate": f["errors_5xx"] / f["requests"] if f["requests"] else 0})
        return out

    def _unused(self, minutes: int) -> int:
        router = getattr(self.app, "_router_table", None)
        if not router:
            return 0
        seen = {(r["method"], r["route"]) for r in self._rows(max(minutes, 24 * 60))}
        return sum(1 for r in router if (r["method"], r["path"]) not in seen)

    # ------------------------------------------------------------------ exposition
    def prometheus(self) -> str:
        lines = ["# HELP silas_http_requests_total Requests handled, by method, route and status class.", "# TYPE silas_http_requests_total counter"]
        agg: dict[tuple[str, str], dict] = {}
        for r in self._rows(24 * 60):
            a = agg.setdefault((r["method"], r["route"]), {"count": 0, "e4xx": 0, "e5xx": 0, "sum_ms": 0.0, "buckets": [0] * (len(BUCKETS_MS) + 1)})
            a["count"] += r["count"]
            a["e4xx"] += r["e4xx"]
            a["e5xx"] += r["e5xx"]
            a["sum_ms"] += r["sum_ms"]
            a["buckets"] = [x + y for x, y in zip(a["buckets"], r["buckets"])]
        for (m, rt), a in sorted(agg.items()):
            ok = a["count"] - a["e4xx"] - a["e5xx"]
            for cls, v in (("2xx", ok), ("4xx", a["e4xx"]), ("5xx", a["e5xx"])):
                lines.append(f'silas_http_requests_total{{method="{m}",route="{rt}",class="{cls}"}} {v}')
        lines += ["# HELP silas_http_request_duration_ms Request latency histogram.", "# TYPE silas_http_request_duration_ms histogram"]
        for (m, rt), a in sorted(agg.items()):
            cum = 0
            for i, edge in enumerate(BUCKETS_MS):
                cum += a["buckets"][i]
                lines.append(f'silas_http_request_duration_ms_bucket{{method="{m}",route="{rt}",le="{edge}"}} {cum}')
            lines.append(f'silas_http_request_duration_ms_bucket{{method="{m}",route="{rt}",le="+Inf"}} {a["count"]}')
            lines.append(f'silas_http_request_duration_ms_sum{{method="{m}",route="{rt}"}} {round(a["sum_ms"], 2)}')
            lines.append(f'silas_http_request_duration_ms_count{{method="{m}",route="{rt}"}} {a["count"]}')
        lines += ["# TYPE silas_http_inflight gauge", f"silas_http_inflight {self.inflight}", "# TYPE silas_uptime_seconds gauge", f"silas_uptime_seconds {round(time.time() - self.started)}"]
        sample = self.app.ops.resources.latest() if getattr(self.app, "ops", None) else None
        if sample:
            for name in ("rss_mb", "cpu_pct", "threads", "fds", "load1", "disk_free_gb", "db_mb"):
                if sample.get(name) is not None:
                    lines += [f"# TYPE silas_{name} gauge", f"silas_{name} {sample[name]}"]
        return "\n".join(lines) + "\n"


class ResourceSampler:
    """OPS017."""

    def __init__(self, app, node_id: str, metrics: MetricsCollector):
        self.app, self.db, self.node, self.metrics = app, app.db, node_id, metrics
        self._last_cpu = (time.time(), time.process_time())

    @staticmethod
    def _rss_mb() -> float | None:
        try:
            with open("/proc/self/status") as f:
                for line in f:
                    if line.startswith("VmRSS:"):
                        return round(int(line.split()[1]) / 1024, 1)
        except OSError:
            pass
        try:
            import resource
            return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1)
        except (ImportError, ValueError):
            return None

    def _db_mb(self) -> float | None:
        url = self.app.settings.database_url
        if url.startswith("sqlite:///") and not url.endswith(":memory:"):
            try:
                return round(os.path.getsize(url[len("sqlite:///"):]) / 1e6, 2)
            except OSError:
                return None
        if self.db.dialect == "postgresql":
            v = self.db.scalar("SELECT pg_database_size(current_database())")
            return round(v / 1e6, 2) if v else None
        return None

    def sample(self, *, store: bool = True) -> dict:
        t, cpu = time.time(), time.process_time()
        dt, dc = max(t - self._last_cpu[0], 1e-6), cpu - self._last_cpu[1]
        self._last_cpu = (t, cpu)
        try:
            fds = len(os.listdir("/proc/self/fd"))
        except OSError:
            fds = None
        try:
            load1 = round(os.getloadavg()[0], 2)
        except (OSError, AttributeError):
            load1 = None
        try:
            base = self.app.settings.document_dir if os.path.isdir(self.app.settings.document_dir) else "."
            disk = round(shutil.disk_usage(base).free / 1e9, 2)
        except OSError:
            disk = None
        s = {"ts": t, "node": self.node, "rss_mb": self._rss_mb(), "cpu_pct": round(100 * dc / dt, 1), "threads": threading.active_count(), "fds": fds, "load1": load1, "disk_free_gb": disk, "db_mb": self._db_mb(),
             "inflight": self.metrics.inflight}
        if store:
            self.db.insert("ops_resource_samples", s)
        return s

    def latest(self) -> dict | None:
        return self.db.one("SELECT * FROM ops_resource_samples WHERE node=? ORDER BY ts DESC LIMIT 1", [self.node])

    def history(self, hours: int = 6, limit: int = 500) -> list[dict]:
        rows = self.db.query("SELECT * FROM ops_resource_samples WHERE ts>=? AND node=? ORDER BY ts", [time.time() - hours * 3600, self.node])
        if len(rows) > limit:
            step = len(rows) / limit
            rows = [rows[int(i * step)] for i in range(limit)]
        return rows

    def prune(self, days: int = 14) -> int:
        return self.db.execute("DELETE FROM ops_resource_samples WHERE ts<?", [time.time() - days * 86400])

    def report(self, hours: int = 24) -> dict:
        rows = self.history(hours, 2000)
        cur = self.sample(store=False)
        out: dict = {"now": cur, "samples": len(rows), "hours": hours, "findings": []}

        def stat(name):
            vals = [r[name] for r in rows if r.get(name) is not None]
            return {"min": min(vals), "max": max(vals), "avg": round(sum(vals) / len(vals), 2)} if vals else None
        out["stats"] = {n: stat(n) for n in ("rss_mb", "cpu_pct", "threads", "fds", "load1", "disk_free_gb", "db_mb")}
        disk = [(r["ts"], r["disk_free_gb"]) for r in rows if r["disk_free_gb"] is not None]
        fit = linear_fit([((t - disk[0][0]) / 86400, v) for t, v in disk]) if len(disk) >= 3 and disk[-1][0] - disk[0][0] >= 1800 else None
        if fit and fit[0] < -1e-4:
            days_left = max(0.0, (cur["disk_free_gb"] or 0) / -fit[0])
            out["disk_forecast"] = {"shrinking_gb_per_day": round(-fit[0], 3), "days_until_full": round(days_left, 1)}
            if days_left < 14:
                out["findings"].append({"severity": "high" if days_left < 3 else "medium", "finding": f"free disk space is falling by {round(-fit[0], 2)} GB a day and would run out in about {round(days_left, 1)} days"})
        rss = [(r["ts"], r["rss_mb"]) for r in rows if r["rss_mb"] is not None]
        if len(rss) >= 12 and rss[-1][0] - rss[0][0] >= 3 * 3600:
            f = linear_fit([((t - rss[0][0]) / 3600, v) for t, v in rss])
            if f and f[0] > 5 and rss[-1][1] > rss[0][1] * 1.2:
                out["memory_trend"] = {"growing_mb_per_hour": round(f[0], 1)}
                out["findings"].append({"severity": "medium", "finding": f"memory use has grown steadily by about {round(f[0], 1)} MB an hour; a leak or an unbounded cache is possible"})
        if cur["disk_free_gb"] is not None and cur["disk_free_gb"] < 1:
            out["findings"].append({"severity": "high", "finding": f"only {cur['disk_free_gb']} GB of disk is free"})
        if cur["load1"] is not None and (os.cpu_count() or 1) and cur["load1"] > 2 * (os.cpu_count() or 1):
            out["findings"].append({"severity": "medium", "finding": f"load average {cur['load1']} is more than twice the {os.cpu_count()} CPU cores"})
        if cur["fds"] is not None and cur["fds"] > 800:
            out["findings"].append({"severity": "medium", "finding": f"{cur['fds']} open file handles; check for leaked connections"})
        return out
