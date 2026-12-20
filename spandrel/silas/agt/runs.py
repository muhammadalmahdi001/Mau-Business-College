"""AGT015 Agent Execution Logging and AGT024 Workflow Execution History - the record of everything an agent or workflow did.

``RunState`` is the live, in-memory side of a run (budgets, counters, deadline).  ``RunStore`` is the durable side: runs, their steps (every model call, tool call, approval, workflow node),
usage totals and checkpoints.  Logged inputs and outputs are secret-redacted and size-capped; nothing the model was never shown (system prompts) is stored.  Users see their own runs,
agent owners see the runs of their agents, administrators see the tenant.
"""
from __future__ import annotations

import csv
import io
import json
import threading
import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError
from .common import RUN_STATUSES, TERMINAL, LimitExceeded, RunCancelled, to_text
from .tools import redact_secrets

LOG_CHARS = 4000


def _clip(v, n=LOG_CHARS):
    if v is None:
        return None
    s = redact_secrets(v if isinstance(v, str) else jdumps(v))
    return s if len(s) <= n else s[:n] + "…[truncated]"


class RunState:
    """Budgets and counters for one run.  ``root`` is the top-level run of a delegation tree: children consume the root's tokens, cost, time and tool calls."""

    def __init__(self, run_id: str, tenant_id: str, user_id: str, limits: dict, *, store, agent: dict | None = None, depth: int = 0, root: "RunState | None" = None, parent_id: str | None = None):
        self.id, self.tenant_id, self.user_id, self.limits, self.store, self.agent = run_id, tenant_id, user_id, dict(limits), store, agent
        self.depth, self.root, self.parent_id = depth, root or self, parent_id
        self.started = time.monotonic()
        self.deadline = self.started + float(limits["max_seconds"]) if root is None else min(root.deadline, self.started + float(limits["max_seconds"]))
        self.steps = self.tool_calls = self.tokens_in = self.tokens_out = self.model_calls = 0
        self.cost = 0.0
        self.children = 0
        self.tool_counts: dict[str, int] = {}
        self.seq = 0
        self.denials = 0
        self.lock = threading.Lock()
        self.approval_mode = "pause"

    # -- aggregate view (the root carries the totals that limits are checked against)
    @property
    def total_tokens(self) -> int:
        return self.root.tokens_in + self.root.tokens_out

    def remaining(self) -> dict:
        r = self.root
        return {"max_steps": max(1, self.limits["max_steps"] - self.steps), "max_tool_calls": max(0, r.limits["max_tool_calls"] - r.tool_calls), "max_tokens": max(0, r.limits["max_tokens"] - self.total_tokens),
                "max_seconds": max(1.0, self.deadline - time.monotonic()), "max_cost": (max(0.0, r.limits["max_cost"] - r.cost) if r.limits["max_cost"] else 0.0)}

    def check_deadline(self) -> None:
        if time.monotonic() > self.deadline:
            raise LimitExceeded("max_seconds", round(time.monotonic() - self.started, 1), self.limits["max_seconds"])

    def check_before_model(self) -> None:
        self.check_deadline()
        self.store.raise_if_cancelled(self.id)
        if self.steps >= self.limits["max_steps"]:
            raise LimitExceeded("max_steps", self.steps, self.limits["max_steps"])
        if self.total_tokens >= self.root.limits["max_tokens"]:
            raise LimitExceeded("max_tokens", self.total_tokens, self.root.limits["max_tokens"])
        if self.root.limits["max_cost"] and self.root.cost >= self.root.limits["max_cost"]:
            raise LimitExceeded("max_cost", round(self.root.cost, 6), self.root.limits["max_cost"])

    def check_tool_budget(self, name: str, per_tool_cap: int | None) -> None:
        self.check_deadline()
        self.store.raise_if_cancelled(self.id)
        if self.root.tool_calls >= self.root.limits["max_tool_calls"]:
            raise LimitExceeded("max_tool_calls", self.root.tool_calls, self.root.limits["max_tool_calls"])
        if per_tool_cap and self.root.tool_counts.get(name, 0) >= per_tool_cap:
            raise LimitExceeded(f"max_calls:{name}", self.root.tool_counts.get(name, 0), per_tool_cap)

    def count_tool(self, name: str) -> None:
        with self.root.lock:
            self.root.tool_calls += 1
            self.root.tool_counts[name] = self.root.tool_counts.get(name, 0) + 1
        if self.root is not self:
            self.tool_calls += 1

    def add_model_usage(self, tin: int, tout: int, cost: float) -> None:
        with self.root.lock:
            self.root.tokens_in += tin
            self.root.tokens_out += tout
            self.root.cost += cost
            self.root.model_calls += 1
        if self.root is not self:
            self.tokens_in += tin
            self.tokens_out += tout
            self.cost += cost
            self.model_calls += 1

    def usage(self) -> dict:
        return {"steps": self.steps, "tool_calls": self.tool_calls, "model_calls": self.model_calls, "tokens_in": self.tokens_in, "tokens_out": self.tokens_out, "tokens": self.tokens_in + self.tokens_out,
                "cost": round(self.cost, 6), "children": self.children, "elapsed_s": round(time.monotonic() - self.started, 2), "tool_counts": dict(self.tool_counts)}

    def load_usage(self, u: dict) -> None:
        self.steps, self.tool_calls, self.model_calls = u.get("steps", 0), u.get("tool_calls", 0), u.get("model_calls", 0)
        self.tokens_in, self.tokens_out, self.cost, self.children = u.get("tokens_in", 0), u.get("tokens_out", 0), u.get("cost", 0.0), u.get("children", 0)
        self.tool_counts = dict(u.get("tool_counts", {}))


class RunStore:
    def __init__(self, app):
        self.app, self.db = app, app.db

    # ------------------------------------------------------------------ writes
    def create(self, p: Principal, *, agent_id=None, agent_version=None, workflow_id=None, workflow_version=None, goal=None, inputs=None, limits: dict, trigger="api", schedule_id=None,
               parent_run_id=None, root_run_id=None, depth=0, recovery_of=None) -> str:
        rid = new_id("run")
        self.db.insert("agt_runs", {"id": rid, "tenant_id": p.tenant_id, "user_id": p.user_id, "agent_id": agent_id, "agent_version": agent_version, "workflow_id": workflow_id, "workflow_version": workflow_version,
                                    "parent_run_id": parent_run_id, "root_run_id": root_run_id or rid, "depth": depth, "trigger": trigger, "schedule_id": schedule_id, "goal": (goal or "")[:4000],
                                    "input": jdumps(inputs or {}), "status": "queued", "usage": "{}", "limits": jdumps(limits), "state": "{}", "recovery_of": recovery_of, "created_at": now()})
        return rid

    def set_status(self, run_id: str, status: str, **fields) -> None:
        assert status in RUN_STATUSES
        upd = {"status": status, **fields}
        if status == "running":
            upd.setdefault("started_at", now())
        if status in TERMINAL:
            upd["finished_at"] = now()
        for k in ("output", "state", "usage"):
            if k in upd and not isinstance(upd[k], str):
                upd[k] = jdumps(upd[k])
        self.db.update("agt_runs", upd, "id=?", [run_id])

    def save_checkpoint(self, rs: RunState, state: dict) -> None:
        self.db.update("agt_runs", {"state": jdumps(state), "usage": jdumps(rs.usage())}, "id=?", [rs.id])

    def log_step(self, rs: RunState, kind: str, name: str | None, inp, out, *, status="ok", error=None, attempt=1, latency_ms=0.0, tokens_in=0, tokens_out=0, flags=None) -> str:
        with rs.lock:
            rs.seq += 1
            seq = rs.seq
        sid = new_id("stp")
        self.db.insert("agt_steps", {"id": sid, "run_id": rs.id, "tenant_id": rs.tenant_id, "seq": seq, "kind": kind, "name": name, "input": _clip(inp) or "{}", "output": _clip(out), "status": status,
                                     "error": (error or "")[:500] or None, "attempt": attempt, "latency_ms": round(latency_ms, 1), "tokens_in": tokens_in, "tokens_out": tokens_out, "flags": jdumps(flags or []),
                                     "created_at": now()})
        return sid

    def raise_if_cancelled(self, run_id: str) -> None:
        r = self.db.one("SELECT status FROM agt_runs WHERE id=?", [run_id])
        if r and r["status"] == "cancelled":
            raise RunCancelled("the run was cancelled")

    # ------------------------------------------------------------------ reads
    def _visible(self, p: Principal, r: dict) -> bool:
        if r["tenant_id"] != p.tenant_id:
            return False
        if r["user_id"] == p.user_id or p.can("agt.admin"):
            return True
        if r["agent_id"]:
            a = self.db.one("SELECT owner_id FROM agt_agents WHERE id=?", [r["agent_id"]])
            if a and a["owner_id"] == p.user_id:
                return True
        if r["workflow_id"]:
            w = self.db.one("SELECT owner_id FROM agt_workflows WHERE id=?", [r["workflow_id"]])
            if w and w["owner_id"] == p.user_id:
                return True
        return False

    def _out(self, r: dict, *, detail: bool = False) -> dict:
        d = {"id": r["id"], "status": r["status"], "agent_id": r["agent_id"], "agent_version": r["agent_version"], "workflow_id": r["workflow_id"], "workflow_version": r["workflow_version"],
             "parent_run_id": r["parent_run_id"], "root_run_id": r["root_run_id"], "depth": r["depth"], "trigger": r["trigger"], "schedule_id": r["schedule_id"], "user_id": r["user_id"],
             "goal": r["goal"], "usage": jloads(r["usage"], {}), "created_at": r["created_at"], "started_at": r["started_at"], "finished_at": r["finished_at"], "recovery_of": r["recovery_of"],
             "duration_s": round(r["finished_at"] - r["started_at"], 2) if r["finished_at"] and r["started_at"] else None}
        d["output"] = jloads(r["output"], r["output"]) if r["output"] else None
        d["error"] = jloads(r["error"], r["error"]) if r["error"] else None
        if detail:
            d["input"] = jloads(r["input"], {})
            d["limits"] = jloads(r["limits"], {})
            st = jloads(r["state"], {})
            d["resumable"] = r["status"] in ("failed", "timed_out", "limit_exceeded", "awaiting_approval") and bool(st)
            d["pending_approval"] = st.get("pending", {}).get("approval_id") if r["status"] == "awaiting_approval" else None
        return d

    def get(self, p: Principal, run_id: str, *, detail: bool = True) -> dict:
        r = self.db.one("SELECT * FROM agt_runs WHERE id=?", [run_id])
        if not r or not self._visible(p, r):
            raise NotFound("run not found")
        return self._out(r, detail=detail)

    def row(self, run_id: str) -> dict | None:
        return self.db.one("SELECT * FROM agt_runs WHERE id=?", [run_id])

    def steps(self, p: Principal, run_id: str, *, include_children: bool = False) -> list[dict]:
        r = self.db.one("SELECT * FROM agt_runs WHERE id=?", [run_id])
        if not r or not self._visible(p, r):
            raise NotFound("run not found")
        ids = [run_id] + ([x["id"] for x in self.db.query("SELECT id FROM agt_runs WHERE root_run_id=? AND id!=?", [run_id, run_id])] if include_children else [])
        out = []
        for rid in ids:
            for s in self.db.query("SELECT * FROM agt_steps WHERE run_id=? ORDER BY seq", [rid]):
                s["flags"] = jloads(s["flags"], [])
                s["input"], s["output"] = jloads(s["input"], s["input"]), (jloads(s["output"], s["output"]) if s["output"] else None)
                out.append(s)
        return out

    def list(self, p: Principal, *, agent: str | None = None, workflow: str | None = None, status: str | None = None, trigger: str | None = None, user_id: str | None = None,
             since: float | None = None, until: float | None = None, roots_only: bool = True, mine: bool = False, limit: int = 25, offset: int = 0) -> dict:
        sql, prm = "FROM agt_runs r WHERE r.tenant_id=?", [p.tenant_id]
        if not p.can("agt.admin") or mine:
            sql += (" AND (r.user_id=? OR r.agent_id IN (SELECT id FROM agt_agents WHERE owner_id=?) OR r.workflow_id IN (SELECT id FROM agt_workflows WHERE owner_id=?))" if not mine else " AND r.user_id=?")
            prm += [p.user_id, p.user_id, p.user_id] if not mine else [p.user_id]
        for col, val in (("r.status", status), ("r.trigger", trigger), ("r.user_id", user_id)):
            if val:
                sql += f" AND {col}=?"
                prm.append(val)
        if agent:
            sql += " AND r.agent_id IN (SELECT id FROM agt_agents WHERE tenant_id=? AND (id=? OR slug=?))"
            prm += [p.tenant_id, agent, agent]
        if workflow:
            sql += " AND r.workflow_id IN (SELECT id FROM agt_workflows WHERE tenant_id=? AND (id=? OR slug=?))"
            prm += [p.tenant_id, workflow, workflow]
        if since:
            sql += " AND r.created_at>=?"
            prm.append(since)
        if until:
            sql += " AND r.created_at<=?"
            prm.append(until)
        if roots_only:
            sql += " AND r.parent_run_id IS NULL"
        total = self.db.scalar("SELECT COUNT(*) " + sql, prm, default=0)
        rows = self.db.query("SELECT r.* " + sql + " ORDER BY r.created_at DESC LIMIT ? OFFSET ?", prm + [max(1, min(limit, 200)), max(0, offset)])
        return {"total": total, "items": [self._out(r) for r in rows], "limit": limit, "offset": offset}

    def tree(self, p: Principal, run_id: str) -> dict:
        root = self.get(p, run_id, detail=False)
        rows = self.db.query("SELECT * FROM agt_runs WHERE root_run_id=? ORDER BY created_at", [root["root_run_id"]])
        by_parent: dict = {}
        for r in rows:
            by_parent.setdefault(r["parent_run_id"], []).append(self._out(r))

        def build(rid):
            node = next(x for x in (self._out(r) for r in rows) if x["id"] == rid)
            node["children"] = [build(c["id"]) for c in by_parent.get(rid, [])]
            return node
        return build(root["root_run_id"])

    def timeline(self, p: Principal, run_id: str) -> dict:
        run = self.get(p, run_id)
        steps = self.steps(p, run_id, include_children=True)
        return {"run": {k: run[k] for k in ("id", "status", "created_at", "started_at", "finished_at", "duration_s", "usage")}, "events": [{"seq": s["seq"], "run_id": s["run_id"], "kind": s["kind"], "name": s["name"],
                "status": s["status"], "latency_ms": s["latency_ms"], "attempt": s["attempt"], "error": s["error"], "flags": s["flags"]} for s in steps]}

    def compare(self, p: Principal, a: str, b: str) -> dict:
        ra, rb = self.get(p, a), self.get(p, b)
        sa, sb = self.steps(p, a), self.steps(p, b)
        seq = lambda ss: [f"{s['kind']}:{s['name']}" for s in ss]
        sqa, sqb = seq(sa), seq(sb)
        common = 0
        for x, y in zip(sqa, sqb):
            if x != y:
                break
            common += 1
        return {"runs": [a, b], "status": [ra["status"], rb["status"]], "same_input": ra["input"] == rb["input"], "same_output": ra["output"] == rb["output"], "output_a": ra["output"], "output_b": rb["output"],
                "steps": [len(sa), len(sb)], "common_prefix_steps": common, "diverged_at": (common + 1) if common < max(len(sqa), len(sqb)) else None,
                "usage_delta": {k: round(rb["usage"].get(k, 0) - ra["usage"].get(k, 0), 6) for k in ("steps", "tool_calls", "tokens", "cost")},
                "duration_delta_s": (round(rb["duration_s"] - ra["duration_s"], 2) if ra["duration_s"] is not None and rb["duration_s"] is not None else None)}

    def export(self, p: Principal, run_id: str, fmt: str = "json") -> tuple[bytes, str, str]:
        run = self.get(p, run_id)
        steps = self.steps(p, run_id, include_children=True)
        if fmt == "json":
            return json.dumps({"run": run, "steps": steps}, default=str, indent=1).encode(), "application/json", f"{run_id}.json"
        if fmt == "csv":
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["seq", "run_id", "kind", "name", "status", "attempt", "latency_ms", "tokens_in", "tokens_out", "error"])
            for s in steps:
                w.writerow([s["seq"], s["run_id"], s["kind"], s["name"], s["status"], s["attempt"], s["latency_ms"], s["tokens_in"], s["tokens_out"], s["error"] or ""])
            return buf.getvalue().encode("utf-8"), "text/csv", f"{run_id}.csv"
        raise ValidationError("format must be json or csv")

    def purge(self, days: float | None = None) -> int:
        d = float(self.app.config.get("agt.run_retention_days", "*", 180)) if days is None else days
        old = [r["id"] for r in self.db.query("SELECT id FROM agt_runs WHERE finished_at IS NOT NULL AND finished_at<?", [now() - d * 86400])]
        for rid in old:
            self.db.execute("DELETE FROM agt_steps WHERE run_id=?", [rid])
            self.db.execute("DELETE FROM agt_runs WHERE id=?", [rid])
        return len(old)
