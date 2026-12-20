"""OPS018 Horizontal Scaling Support.

Running more than one SILAS process only works if the things that must be single (who fires the scheduled tasks) are decided in one place, and the things that are per-process are known.  This module
provides:

* a *node registry* - every process records a heartbeat, so the operator can see how many are alive and which have vanished;
* *leases with fencing tokens* - a named lock in the database that one node holds for a short time and renews.  The scheduler lease makes only one node fire scheduled tasks; the token increases on every
  change of holder, so a node that was paused and wakes up late can be recognised as stale and refused;
* a *shared-state audit* - what in this installation is process-local (so multiplies or diverges with N nodes) and what is shared, with a verdict on whether scaling out is safe today;
* a *capacity plan* - from a measured per-node throughput, how many nodes a target load needs, with headroom, and whether the database connection budget survives that many.
"""
from __future__ import annotations

import json
import os
import socket
import time
import uuid

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads
from ..errors import Conflict, NotFound, ValidationError

HEARTBEAT_S = 15.0
SCHEDULER = "scheduler"


class Scaling:
    def __init__(self, app, node_id: str | None = None, version: str = "dev"):
        self.app, self.db = app, app.db
        self.node_id = node_id or f"{socket.gethostname()[:20]}-{os.getpid()}-{uuid.uuid4().hex[:4]}"
        self.version = version
        self.started = time.time()
        self.draining = False
        self._token: int | None = None
        self.ensure_schema()

    def ensure_schema(self) -> None:
        """The lease table is created here, not by a migration: it must exist while migrations run and survive their rollback."""
        self.db.execute("CREATE TABLE IF NOT EXISTS ops_leases(name TEXT PRIMARY KEY, holder TEXT NOT NULL, token INTEGER NOT NULL DEFAULT 1, expires_at REAL NOT NULL, renewed_at REAL NOT NULL)")

    # ------------------------------------------------------------------ nodes
    def heartbeat(self, roles: list[str] | None = None) -> dict:
        info = {"draining": self.draining, "cpus": os.cpu_count(), "python": os.sys.version.split()[0]}
        row = {"node_id": self.node_id, "host": socket.gethostname(), "pid": os.getpid(), "version": self.version, "started_at": self.started, "heartbeat_at": now(), "roles": jdumps(roles or ["all"]), "info": jdumps(info)}
        if self.db.one("SELECT 1 FROM ops_nodes WHERE node_id=?", [self.node_id]):
            self.db.update("ops_nodes", {k: v for k, v in row.items() if k != "node_id"}, "node_id=?", [self.node_id])
        else:
            self.db.insert("ops_nodes", row)
        return row

    def nodes(self, *, include_dead: bool = True) -> dict:
        t = now()
        leader = self.current(SCHEDULER)
        out = []
        for r in self.db.query("SELECT * FROM ops_nodes ORDER BY started_at"):
            age = t - r["heartbeat_at"]
            alive = age <= HEARTBEAT_S * 3
            info = jloads(r["info"], {})
            r.update({"alive": alive, "heartbeat_age_s": round(age, 1), "roles": jloads(r["roles"], []), "info": info, "draining": bool(info.get("draining")), "is_leader": bool(leader and leader["holder"] == r["node_id"] and leader["live"]),
                      "uptime_s": round(r["heartbeat_at"] - r["started_at"]), "this_node": r["node_id"] == self.node_id})
            if alive or include_dead:
                out.append(r)
        versions = sorted({n["version"] for n in out if n["alive"]})
        return {"nodes": out, "alive": sum(1 for n in out if n["alive"]), "dead": sum(1 for n in out if not n["alive"]), "versions_running": versions, "mixed_versions": len(versions) > 1, "leader": leader}

    def forget(self, node_id: str) -> dict:
        r = self.db.one("SELECT heartbeat_at FROM ops_nodes WHERE node_id=?", [node_id])
        if not r:
            raise NotFound("node not found")
        if now() - r["heartbeat_at"] <= HEARTBEAT_S * 3:
            raise Conflict("this node is still sending heartbeats; drain it and wait for it to stop")
        self.db.execute("DELETE FROM ops_nodes WHERE node_id=?", [node_id])
        return {"removed": node_id}

    def prune_dead(self, older_than_s: float = 86400) -> int:
        return self.db.execute("DELETE FROM ops_nodes WHERE heartbeat_at<?", [now() - older_than_s])

    def drain(self, on: bool = True) -> dict:
        """Marks this node as leaving: it stops taking the scheduler lease and reports not-ready so a load balancer stops sending it work."""
        self.draining = on
        if on and self.is_leader():
            self.release(SCHEDULER)
        self.heartbeat()
        return {"node": self.node_id, "draining": on}

    # ------------------------------------------------------------------ leases
    def acquire(self, name: str, ttl_s: float = 30.0, holder: str | None = None) -> dict | None:
        """Takes the lease if it is free, expired or already ours.  Returns {'token', 'expires_at'} or None.  The token grows each time the holder changes."""
        holder = holder or self.node_id
        t = now()
        self.ensure_schema()
        row = self.db.one("SELECT holder, token, expires_at FROM ops_leases WHERE name=?", [name])
        if row is None:
            try:
                self.db.insert("ops_leases", {"name": name, "holder": holder, "token": 1, "expires_at": t + ttl_s, "renewed_at": t})
                return {"token": 1, "expires_at": t + ttl_s, "new": True}
            except Exception:  # noqa: BLE001 - another node created it between our read and write
                return None
        same = row["holder"] == holder
        if not same and row["expires_at"] > t:
            return None
        token = row["token"] if same else row["token"] + 1
        n = self.db.execute("UPDATE ops_leases SET holder=?, token=?, expires_at=?, renewed_at=? WHERE name=? AND holder=? AND expires_at=?", [holder, token, t + ttl_s, t, name, row["holder"], row["expires_at"]])
        return {"token": token, "expires_at": t + ttl_s, "new": not same} if n else None

    def release(self, name: str, holder: str | None = None) -> bool:
        self.ensure_schema()
        return bool(self.db.execute("UPDATE ops_leases SET expires_at=? WHERE name=? AND holder=?", [now() - 1, name, holder or self.node_id]))

    def current(self, name: str) -> dict | None:
        self.ensure_schema()
        r = self.db.one("SELECT holder, token, expires_at, renewed_at FROM ops_leases WHERE name=?", [name])
        if not r:
            return None
        return {**r, "live": r["expires_at"] > now(), "remaining_s": round(max(0.0, r["expires_at"] - now()), 1)}

    def valid_token(self, name: str, token: int) -> bool:
        """For protected resources: reject a write that carries an older token than the current lease's."""
        cur = self.current(name)
        return bool(cur and cur["live"] and cur["token"] == token)

    def elect(self, ttl_s: float = 30.0) -> dict:
        """Run every few seconds on every node: the one that holds the scheduler lease is the leader."""
        if self.draining:
            self._token = None
            return {"leader": False, "reason": "draining"}
        got = self.acquire(SCHEDULER, ttl_s)
        self._token = got["token"] if got else None
        return {"leader": got is not None, "token": self._token, "became_leader": bool(got and got.get("new"))}

    def is_leader(self) -> bool:
        cur = self.current(SCHEDULER)
        return bool(cur and cur["live"] and cur["holder"] == self.node_id)

    def enable_leader_only_scheduling(self) -> None:
        self.app.scheduler.gate = self.is_leader

    # ------------------------------------------------------------------ audit of what stops scaling out
    def shared_state(self) -> dict:
        s = self.app.settings
        rows: list[dict] = []

        def add(component, scope, consequence, remedy, blocking=False):
            rows.append({"component": component, "scope": scope, "consequence": consequence, "remedy": remedy, "blocks_scaling": blocking})
        sqlite = s.database_url.startswith("sqlite")
        add("database", "single file" if sqlite else "shared server", "SQLite allows one writing process; a second node corrupts nothing but will see 'database is locked' errors under load" if sqlite else "all nodes share one database",
            "use PostgreSQL (SILAS_DATABASE_URL) before running more than one node" if sqlite else "size the connection pool (see capacity plan)", sqlite)
        queue = getattr(self.app.jobs.queue, "name", "database")
        add("job queue", "shared" if queue in ("database", "redis") else "process-local", "jobs are claimed atomically from the " + queue + " queue, so each runs once" if queue in ("database", "redis") else "each node only sees its own jobs",
            "none" if queue in ("database", "redis") else "use the database or Redis queue", queue not in ("database", "redis"))
        add("scheduled tasks", "shared table, fired by every node unless gated", "with N nodes each task is submitted N times" if self.app.scheduler.gate is None else "only the lease holder fires tasks",
            "call enable_leader_only_scheduling (config ops.leader_only_scheduler=true)" if self.app.scheduler.gate is None else "none", self.app.scheduler.gate is None and self.nodes()["alive"] > 1)
        add("rate limits", "process-local", "each node counts separately, so the effective limit is the configured limit times the number of nodes", "set limits knowing they multiply, or front the service with a gateway limiter")
        add("circuit breakers", "process-local", "each node learns a failing provider on its own; one node may keep trying while another has stopped", "acceptable; each node protects itself")
        add("configuration cache", "process-local, refreshed on write", "a change made through one node is seen by others only after their cache entry expires or the node restarts", "restart nodes after bulk configuration changes, or keep the cache time short")
        add("metrics and logs", "per node, merged in the database", "dashboards sum all nodes; each node's in-memory counters are flushed every minute", "none")
        add("document storage", "directory " + s.document_dir, "uploads written by one node must be readable by all", "mount the same volume on every node (shared storage assertion: ops.shared_storage)", not self.app.config.get("ops.shared_storage", s.default_tenant, False) and self.nodes()["alive"] > 1)
        add("backups", "directory " + s.backup_dir, "backup files are written by whichever node runs the job", "run the backup job on the leader or write to shared storage")
        add("sessions and tokens", "shared (database)", "any node can validate any token", "none")
        add("secrets", "environment of each node", "SILAS_SECRET_KEY and SILAS_FERNET_KEY must be identical on every node or tokens and stored keys will not decrypt", "distribute from one secret store", False)
        blockers = [r["component"] for r in rows if r["blocks_scaling"]]
        return {"components": rows, "safe_to_scale_out": not blockers, "blockers": blockers, "nodes_alive": self.nodes()["alive"]}

    # ------------------------------------------------------------------ capacity
    def capacity(self, *, target_rps: float, per_node_rps: float | None = None, headroom: float = 0.3, workers_per_node: int | None = None, db_connections_per_worker: int = 2, db_max_connections: int = 100) -> dict:
        if target_rps <= 0:
            raise ValidationError("target_rps must be positive")
        if not 0 <= headroom < 0.9:
            raise ValidationError("headroom must be between 0 and 0.9")
        basis = "given"
        if per_node_rps is None:
            row = self.db.one("SELECT results FROM ops_loadtests WHERE passed=1 ORDER BY started_at DESC LIMIT 1")
            res = jloads(row["results"], {}) if row else {}
            per_node_rps = res.get("sustained_rps")
            basis = "latest passing load test" if per_node_rps else "none"
        if not per_node_rps:
            raise Conflict("no measured per-node throughput: run a load test that passes, or pass per_node_rps", detail={"hint": "POST /api/v1/ops/loadtests"})
        usable = per_node_rps * (1 - headroom)
        nodes = max(1, -(-target_rps // usable))
        workers = workers_per_node or int(self.app.settings.worker_count)
        conns = int(nodes * workers * db_connections_per_worker)
        out = {"target_rps": target_rps, "per_node_rps": per_node_rps, "per_node_basis": basis, "headroom": headroom, "nodes_needed": int(nodes), "db_connections_needed": conns, "db_connections_available": db_max_connections,
               "database_ok": conns <= db_max_connections * 0.8, "warnings": []}
        if not out["database_ok"]:
            out["warnings"].append(f"{conns} connections would use more than 80% of the database's {db_max_connections}; add a connection pooler (PgBouncer) or fewer workers per node")
        if nodes > 1 and self.shared_state()["blockers"]:
            out["warnings"].append("scaling blockers exist: " + ", ".join(self.shared_state()["blockers"]))
        if basis == "latest passing load test":
            out["warnings"].append("the load test measured one node against the test data set; real traffic mixes heavier requests, so confirm with a test that matches production")
        return out
