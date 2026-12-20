"""SIL013 Background Job Processor, SIL015 Message Queue Integration, SIL016 Task Scheduling Engine.

DbQueue is the default durable backend; RedisQueue is the production alternative behind the same interface (BLACK until
a Redis server is available).  Workers retry with exponential back-off and dead-letter after max_attempts.
"""
from __future__ import annotations
import json, logging, threading, time, traceback
from abc import ABC, abstractmethod
from typing import Callable
from ..errors import DependencyMissing, NotFound
from .db import Database, now
from .util import jdumps, jloads, new_id

log = logging.getLogger("silas.jobs")


class QueueBackend(ABC):
    name = "abstract"

    @abstractmethod
    def enqueue(self, job: dict) -> str: ...
    @abstractmethod
    def claim(self, queue: str, worker_id: str) -> dict | None: ...
    @abstractmethod
    def complete(self, job_id: str, result) -> None: ...
    @abstractmethod
    def fail(self, job: dict, error: str, retry_delay: float | None) -> str: ...
    @abstractmethod
    def stats(self, queue: str | None = None) -> dict: ...
    @abstractmethod
    def get(self, job_id: str) -> dict | None: ...


class DbQueue(QueueBackend):
    name = "database"

    def __init__(self, db: Database, stale_lock_s: float = 300):
        self.db, self.stale = db, stale_lock_s

    def enqueue(self, job: dict) -> str:
        jid = job.get("id") or new_id("job")
        self.db.insert("jobs", {"id": jid, "tenant_id": job.get("tenant_id"), "queue": job.get("queue", "default"), "kind": job["kind"],
                                "payload": jdumps(job.get("payload", {})), "status": "queued", "priority": job.get("priority", 5),
                                "max_attempts": job.get("max_attempts", 3), "run_at": job.get("run_at", now()), "created_at": now()})
        return jid

    def claim(self, queue: str, worker_id: str) -> dict | None:
        t = now()
        self.db.execute("UPDATE jobs SET status='queued',locked_by=NULL WHERE status='running' AND locked_at<?", [t - self.stale])
        for _ in range(5):
            row = self.db.one("SELECT id FROM jobs WHERE queue=? AND status='queued' AND run_at<=? ORDER BY priority ASC, run_at ASC LIMIT 1", [queue, t])
            if not row:
                return None
            if self.db.execute("UPDATE jobs SET status='running',locked_by=?,locked_at=?,attempts=attempts+1 WHERE id=? AND status='queued'",
                               [worker_id, t, row["id"]]):
                return self.get(row["id"])
        return None

    def complete(self, job_id: str, result) -> None:
        self.db.execute("UPDATE jobs SET status='done',result=?,finished_at=?,locked_by=NULL WHERE id=?", [jdumps(result), now(), job_id])

    def fail(self, job: dict, error: str, retry_delay: float | None) -> str:
        if retry_delay is not None and job["attempts"] < job["max_attempts"]:
            self.db.execute("UPDATE jobs SET status='queued',run_at=?,error=?,locked_by=NULL WHERE id=?", [now() + retry_delay, error[-2000:], job["id"]])
            return "queued"
        self.db.execute("UPDATE jobs SET status='dead',error=?,finished_at=?,locked_by=NULL WHERE id=?", [error[-2000:], now(), job["id"]])
        return "dead"

    def stats(self, queue: str | None = None) -> dict:
        rows = self.db.query("SELECT queue,status,COUNT(*) c FROM jobs " + ("WHERE queue=? " if queue else "") + "GROUP BY queue,status", [queue] if queue else [])
        out: dict = {}
        for r in rows:
            out.setdefault(r["queue"], {})[r["status"]] = r["c"]
        return out

    def get(self, job_id: str) -> dict | None:
        r = self.db.one("SELECT * FROM jobs WHERE id=?", [job_id])
        if r:
            r["payload"] = jloads(r["payload"], {})
            r["result"] = jloads(r["result"])
        return r


class RedisQueue(QueueBackend):  # BLACK: needs `redis` package + server
    name = "redis"

    def __init__(self, url: str, prefix: str = "silas"):
        try:
            import redis
        except ImportError as exc:
            raise DependencyMissing("redis>=5", "Redis queue backend") from exc
        self.r = redis.Redis.from_url(url, decode_responses=True)
        self.p = prefix

    def _z(self, q): return f"{self.p}:q:{q}"
    def _h(self, jid): return f"{self.p}:job:{jid}"

    def enqueue(self, job: dict) -> str:
        jid = job.get("id") or new_id("job")
        data = {"id": jid, "tenant_id": job.get("tenant_id") or "", "queue": job.get("queue", "default"), "kind": job["kind"],
                "payload": jdumps(job.get("payload", {})), "status": "queued", "priority": job.get("priority", 5),
                "attempts": 0, "max_attempts": job.get("max_attempts", 3), "run_at": job.get("run_at", now()), "created_at": now()}
        self.r.hset(self._h(jid), mapping=data)
        self.r.zadd(self._z(data["queue"]), {jid: float(data["run_at"]) + int(data["priority"]) * 1e-3})
        return jid

    def claim(self, queue: str, worker_id: str) -> dict | None:
        for jid in self.r.zrangebyscore(self._z(queue), "-inf", now(), start=0, num=10):
            if self.r.zrem(self._z(queue), jid) == 1:
                self.r.hset(self._h(jid), mapping={"status": "running", "locked_by": worker_id})
                self.r.hincrby(self._h(jid), "attempts", 1)
                return self.get(jid)
        return None

    def complete(self, job_id: str, result) -> None:
        self.r.hset(self._h(job_id), mapping={"status": "done", "result": jdumps(result), "finished_at": now()})

    def fail(self, job: dict, error: str, retry_delay: float | None) -> str:
        if retry_delay is not None and int(job["attempts"]) < int(job["max_attempts"]):
            self.r.hset(self._h(job["id"]), mapping={"status": "queued", "error": error[-2000:]})
            self.r.zadd(self._z(job["queue"]), {job["id"]: now() + retry_delay})
            return "queued"
        self.r.hset(self._h(job["id"]), mapping={"status": "dead", "error": error[-2000:], "finished_at": now()})
        return "dead"

    def stats(self, queue: str | None = None) -> dict:
        qs = [queue] if queue else sorted({k.split(":")[2] for k in self.r.scan_iter(f"{self.p}:q:*")})
        return {q: {"queued": self.r.zcard(self._z(q))} for q in qs}

    def get(self, job_id: str) -> dict | None:
        h = self.r.hgetall(self._h(job_id))
        if not h:
            return None
        h["payload"] = jloads(h.get("payload"), {})
        h["result"] = jloads(h.get("result"))
        h["attempts"], h["max_attempts"] = int(h["attempts"]), int(h["max_attempts"])
        return h


class JobProcessor:
    def __init__(self, queue: QueueBackend, *, base_delay: float = 2.0, max_delay: float = 600.0):
        self.queue = queue
        self.handlers: dict[str, Callable[[dict], object]] = {}
        self.base_delay, self.max_delay = base_delay, max_delay
        self._threads: list[threading.Thread] = []
        self._stop = threading.Event()
        self.processed = 0
        self.failed = 0
        self.last_beat: dict[str, float] = {}

    def register(self, kind: str, handler: Callable[[dict], object]) -> None:
        self.handlers[kind] = handler

    def submit(self, kind: str, payload: dict | None = None, *, queue: str = "default", tenant_id: str | None = None,
               delay: float = 0, priority: int = 5, max_attempts: int = 3) -> str:
        if kind not in self.handlers:
            raise NotFound(f"no handler registered for job kind '{kind}'")
        return self.queue.enqueue({"kind": kind, "payload": payload or {}, "queue": queue, "tenant_id": tenant_id,
                                   "run_at": now() + delay, "priority": priority, "max_attempts": max_attempts})

    def run_once(self, queue: str = "default", worker_id: str = "inline") -> dict | None:
        job = self.queue.claim(queue, worker_id)
        self.last_beat[worker_id] = now()
        if not job:
            return None
        handler = self.handlers.get(job["kind"])
        try:
            if handler is None:
                raise NotFound(f"no handler for {job['kind']}")
            result = handler(job)
            self.queue.complete(job["id"], result if result is not None else {})
            self.processed += 1
        except Exception:
            err = traceback.format_exc()
            delay = min(self.base_delay * (2 ** (job["attempts"] - 1)), self.max_delay)
            self.queue.fail(job, err, delay)
            self.failed += 1
            log.warning("job %s failed (attempt %s)", job["id"], job["attempts"])
        return self.queue.get(job["id"])

    def drain(self, queue: str = "default", limit: int = 1000) -> int:
        n = 0
        while n < limit and self.run_once(queue):
            n += 1
        return n

    def start(self, workers: int = 2, queues: tuple[str, ...] = ("default",), poll: float = 0.5) -> None:
        self._stop.clear()
        for i in range(workers):
            t = threading.Thread(target=self._loop, args=(f"w{i}", queues, poll), daemon=True, name=f"silas-worker-{i}")
            t.start()
            self._threads.append(t)

    def _loop(self, wid: str, queues, poll):
        while not self._stop.is_set():
            worked = False
            for q in queues:
                try:
                    worked = bool(self.run_once(q, wid)) or worked
                except Exception:
                    log.exception("worker loop error")
            if not worked:
                self._stop.wait(poll)

    def stop(self, timeout: float = 5.0) -> None:
        self._stop.set()
        for t in self._threads:
            t.join(timeout)
        self._threads.clear()

    def monitor(self) -> dict:
        beats = {w: round(now() - t, 2) for w, t in self.last_beat.items()}
        return {"backend": self.queue.name, "workers_alive": sum(t.is_alive() for t in self._threads), "processed": self.processed,
                "failed": self.failed, "queues": self.queue.stats(), "seconds_since_beat": beats}


class TaskScheduler:
    """SIL016: interval scheduler persisted in DB; due tasks are turned into jobs (so they inherit retry semantics)."""

    def __init__(self, db: Database, jobs: JobProcessor):
        self.db, self.jobs = db, jobs
        self._thread = None
        self._stop = threading.Event()
        self.gate = None             # optional callable: when it returns False this node does not fire tasks (leader-only scheduling, OPS018)

    def schedule(self, name: str, kind: str, interval_s: float, payload: dict | None = None, *, start_in: float | None = None) -> str:
        if interval_s <= 0:
            raise ValueError("interval must be positive")
        existing = self.db.one("SELECT id FROM scheduled_tasks WHERE name=?", [name])
        row = {"name": name, "kind": kind, "payload": jdumps(payload or {}), "interval_s": interval_s, "enabled": 1,
               "next_run": now() + (interval_s if start_in is None else start_in)}
        if existing:
            self.db.update("scheduled_tasks", row, "id=?", [existing["id"]])
            return existing["id"]
        tid = new_id("sch")
        self.db.insert("scheduled_tasks", {"id": tid, **row})
        return tid

    def set_enabled(self, name: str, enabled: bool) -> bool:
        return bool(self.db.execute("UPDATE scheduled_tasks SET enabled=? WHERE name=?", [int(enabled), name]))

    def remove(self, name: str) -> bool:
        return bool(self.db.execute("DELETE FROM scheduled_tasks WHERE name=?", [name]))

    def tick(self) -> list[str]:
        fired = []
        if self.gate is not None and not self.gate():
            return fired
        t = now()
        for s in self.db.query("SELECT * FROM scheduled_tasks WHERE enabled=1 AND next_run<=?", [t]):
            try:
                self.jobs.submit(s["kind"], jloads(s["payload"], {}), queue="scheduled")
                status = "submitted"
                fired.append(s["name"])
            except Exception as exc:
                status = f"error: {exc}"
            self.db.execute("UPDATE scheduled_tasks SET last_run=?,last_status=?,next_run=? WHERE id=?",
                            [t, status, t + s["interval_s"], s["id"]])
        return fired

    def list(self) -> list[dict]:
        rows = self.db.query("SELECT * FROM scheduled_tasks ORDER BY name")
        for r in rows:
            r["payload"] = jloads(r["payload"], {})
        return rows

    def start(self, every: float = 1.0):
        self._stop.clear()
        def loop():
            while not self._stop.wait(every):
                try:
                    self.tick()
                except Exception:
                    log.exception("scheduler tick failed")
        self._thread = threading.Thread(target=loop, daemon=True, name="silas-scheduler")
        self._thread.start()

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(2)
