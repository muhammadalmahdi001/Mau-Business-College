"""Assembles the AGT subsystem (agents, tools, workflows, teams, scheduling, evaluation) and installs it into a SilasApp as ``app.agt``."""
from __future__ import annotations

from types import SimpleNamespace

from .agents import AgentService
from .approvals import ApprovalService
from .bus import MessageBus
from .engine import AgentEngine
from .evaluation import AnalyticsService, EvalService
from .memory import AgentMemory
from .planner import TaskPlanner
from .runs import RunStore
from .scheduler import ScheduleService
from .teams import TeamService
from .tools import ToolInvoker, ToolRegistry
from .workflow import WorkflowService

AGT_FEATURES = tuple(f"agt.{n}" for n in ("framework", "register", "configure", "permissions", "execute", "plan", "decompose", "workflows", "teams", "messages", "memory", "tools", "invoke", "enforce",
                                          "logging", "recovery", "evaluate", "analytics", "approvals", "limits", "schedule", "templates", "versions", "history", "isolation"))
CONFIG_DEFAULTS = {"agt.max_concurrent_runs_per_user": 3, "agt.max_concurrent_runs_per_tenant": 20, "agt.max_runs_per_hour": 60, "agt.model_retries": 2, "agt.tool_retries": 1, "agt.retry_backoff_s": 0.5,
                   "agt.approval_ttl_s": 86400, "agt.approval_role": "staff", "agt.allow_self_approval": False, "agt.on_reject": "continue", "agt.memory_max_items": 500, "agt.memory_max_chars": 2000,
                   "agt.limit_ceilings": {}, "agt.require_eval_for_activation": False, "agt.min_eval_score": 0.8, "agt.run_retention_days": 180, "agt.max_schedules_per_user": 20,
                   "agt.schedule_max_per_tick": 10}


class AgentSystem:
    """Holds every AGT service and lets them reach each other (tools need the engine, the engine needs the tools, workflows need both)."""

    def __init__(self, app):
        self.app = app
        self.tools = ToolRegistry(app)
        self.invoker = ToolInvoker(app, self.tools)
        self.memory = AgentMemory(app)
        self.bus = MessageBus(app)
        self.approvals = ApprovalService(app)
        self.runs = RunStore(app)
        self.agents = AgentService(app, self.tools)
        self.engine = AgentEngine(app, self)
        self.workflows = WorkflowService(app, self)
        self.planner = TaskPlanner(app, self)
        self.teams = TeamService(app, self)
        self.schedules = ScheduleService(app, self)
        self.evals = EvalService(app, self)
        self.analytics = AnalyticsService(app, self)
        from .dryrun import WorkflowDryRun
        self.dryrun = WorkflowDryRun(app, self)

    # -- approval decisions resume the paused run (as the person who asked)
    def decide_approval(self, p, approval_id: str, approve: bool, reason: str = "", *, resume: bool = True) -> dict:
        apr = self.approvals.decide(p, approval_id, approve, reason)
        out = {"approval": apr, "run": None}
        if resume:
            raw = self.approvals.get_raw(approval_id)
            run = self.runs.row(raw["run_id"])
            if run and run["status"] == "awaiting_approval":
                full = {**raw, "status": raw["status"]}
                svc = self.engine if run["agent_id"] else self.workflows
                svc.resume_after_decision(run["id"], full)
                out["run"] = self.runs.get(self._requester(run), run["id"], detail=True)
        return out

    def _requester(self, run: dict):
        return self.app.users.principal(run["user_id"])


def install_agt(app) -> None:
    for f in AGT_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    system = AgentSystem(app)
    app.agt = system
    app.jobs.register("agt.run", lambda job: (system.engine.execute_queued(job["payload"]["run_id"]) if system.runs.row(job["payload"]["run_id"])["agent_id"]
                                              else system.workflows.execute_queued(job["payload"]["run_id"])))
    app.jobs.register("agt.schedule_tick", lambda job: system.schedules.tick())
    app.jobs.register("agt.maintenance", lambda job: {"approvals_expired": system.approvals.expire_due(), "memory_purged": system.memory.purge_expired(), "messages_purged": system.bus.purge(),
                                                      "runs_purged": system.runs.purge()})
    app.scheduler.schedule("agt.schedule_tick", "agt.schedule_tick", 60, start_in=60)
    app.scheduler.schedule("agt.maintenance", "agt.maintenance", 3600, start_in=900)

    def health():
        stuck = app.db.scalar("SELECT COUNT(*) FROM agt_runs WHERE status='running' AND started_at<?", [__import__("time").time() - 3600], default=0)
        pending = app.db.scalar("SELECT COUNT(*) FROM agt_approvals WHERE status='pending'", default=0)
        return {"status": "healthy" if not stuck else "degraded", "stuck_runs": stuck, "pending_approvals": pending, "agents_active": app.db.scalar("SELECT COUNT(*) FROM agt_agents WHERE status='active'", default=0)}
    app.health.register("agt", health)
