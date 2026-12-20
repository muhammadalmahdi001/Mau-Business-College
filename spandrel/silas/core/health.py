"""SIL006 AI Service Health Monitoring and SIL021 AI System Diagnostics."""
from __future__ import annotations
import json, os, platform, sys, threading, time, urllib.request
from typing import Callable
from .db import Database, now
from .util import jdumps, jloads

STATUS_RANK = {"healthy": 0, "degraded": 1, "unhealthy": 2}


class HealthMonitor:
    def __init__(self, db: Database, registry=None):
        self.db, self.registry = db, registry
        self.checks: dict[str, Callable[[], dict]] = {}
        self.last: dict[str, dict] = {}
        self._thread = None
        self._stop = threading.Event()

    def register(self, name: str, fn: Callable[[], dict]) -> None:
        """fn returns {'status': healthy|degraded|unhealthy, ...detail}. Exceptions count as unhealthy."""
        self.checks[name] = fn

    def register_http(self, name: str, url: str, timeout: float = 3.0) -> None:
        def probe():
            with urllib.request.urlopen(url, timeout=timeout) as r:
                body = json.loads(r.read() or b"{}")
                return {"status": body.get("status", "healthy" if r.status == 200 else "unhealthy"), "http": r.status}
        self.register(name, probe)

    def run_one(self, name: str) -> dict:
        t0 = time.perf_counter()
        try:
            res = dict(self.checks[name]())
            res.setdefault("status", "healthy")
        except Exception as exc:
            res = {"status": "unhealthy", "error": f"{type(exc).__name__}: {exc}"}
        res["latency_ms"] = round((time.perf_counter() - t0) * 1000, 2)
        res["checked_at"] = now()
        self.last[name] = res
        self.db.insert("health_checks", {"service": name, "status": res["status"], "latency_ms": res["latency_ms"],
                                         "detail": jdumps({k: v for k, v in res.items() if k not in ("status", "latency_ms")}), "checked_at": res["checked_at"]})
        if self.registry:
            try:
                self.registry.set_status(name, res["status"])
            except Exception:
                pass
        return res

    def run_all(self) -> dict:
        results = {n: self.run_one(n) for n in sorted(self.checks)}
        worst = max((STATUS_RANK.get(r["status"], 2) for r in results.values()), default=0)
        return {"status": [k for k, v in STATUS_RANK.items() if v == worst][0], "checks": results, "checked_at": now()}

    def history(self, service: str, limit: int = 50) -> list[dict]:
        rows = self.db.query("SELECT * FROM health_checks WHERE service=? ORDER BY id DESC LIMIT ?", [service, limit])
        for r in rows:
            r["detail"] = jloads(r["detail"], {})
        return rows

    def uptime_ratio(self, service: str, window_s: float = 86400) -> float | None:
        rows = self.db.query("SELECT status FROM health_checks WHERE service=? AND checked_at>=?", [service, now() - window_s])
        return None if not rows else sum(r["status"] == "healthy" for r in rows) / len(rows)

    def start(self, every: float = 30.0):
        self._stop.clear()
        def loop():
            while not self._stop.wait(every):
                self.run_all()
        self._thread = threading.Thread(target=loop, daemon=True, name="silas-health")
        self._thread.start()

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(2)


class Diagnostics:
    """SIL021: structured self-diagnosis for operators (no secrets included)."""

    def __init__(self, app):
        self.app = app

    def system(self) -> dict:
        info = {"python": sys.version.split()[0], "platform": platform.platform(), "pid": os.getpid(), "cpu_count": os.cpu_count(),
                "threads": threading.active_count(), "uptime_s": round(now() - self.app.started_at, 1) if self.app.started_at else 0}
        try:
            import resource
            info["max_rss_mb"] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1)
        except Exception:
            pass
        try:
            info["load_avg"] = os.getloadavg()
        except (OSError, AttributeError):
            pass
        return info

    def database(self) -> dict:
        db = self.app.db
        t0 = time.perf_counter()
        ok = db.scalar("SELECT 1") == 1
        return {"dialect": db.dialect, "ok": ok, "ping_ms": round((time.perf_counter() - t0) * 1000, 2), "tables": len(db.tables()),
                "migrations_pending": len(self.app.migrations.pending())}

    def optional_dependencies(self) -> dict:
        return {"missing": self.app.dependencies.missing_packages()}

    def disk(self) -> dict:
        import shutil
        out = {}
        for label, p in (("documents", self.app.settings.document_dir), ("backups", self.app.settings.backup_dir)):
            os.makedirs(p, exist_ok=True)
            u = shutil.disk_usage(p)
            out[label] = {"path": p, "free_gb": round(u.free / 1e9, 2), "used_pct": round(100 * u.used / u.total, 1)}
        return out

    def run(self) -> dict:
        problems = []
        db = self.database()
        if not db["ok"]:
            problems.append("database ping failed")
        if db["migrations_pending"]:
            problems.append(f"{db['migrations_pending']} migrations pending")
        disk = self.disk()
        for k, v in disk.items():
            if v["free_gb"] < 1:
                problems.append(f"low disk on {k}")
        health = self.app.health.run_all()
        if health["status"] != "healthy":
            problems.append("health: " + health["status"])
        if not self.app.models.list_available_models():
            problems.append("no model currently available - AI features will report no_model_available")
        return {"system": self.system(), "database": db, "disk": disk, "dependencies": self.optional_dependencies(), "health": health,
                "exceptions": self.app.exceptions.stats(), "jobs": self.app.jobs.monitor(), "problems": problems,
                "verdict": "ok" if not problems else "attention"}
