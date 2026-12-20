"""REST surface of the AGT microservice (AGT001-AGT025).  Mounted under /api/v1/agt/...

Roles: everyone with ``agt.use`` can run agents available to them; ``agt.build`` (trainer, staff, registrar, admin) creates agents, workflows, teams, schedules and evaluation suites;
``agt.approve`` (staff and above) decides approval checkpoints; ``agt.admin`` configures tools and sees the whole college.
"""
from __future__ import annotations

from ..errors import ValidationError
from ..agt import planner as planner_mod
from ..agt.common import CEILINGS, DEFAULT_LIMITS
from ..agt.memory import KINDS as MEM_KINDS, SCOPES as MEM_SCOPES
from ..agt.teams import STRATEGIES
from ..agt.workflow import TEMPLATES
from .framework import Response, Router

R = Router()
A = lambda req: req.environ["silas.app"].agt


def _int(req, name, default, lo=0, hi=10**6):
    return max(lo, min(hi, req.q(name, default, int)))


# ------------------------------------------------------------------ agents (AGT001-004)
@R.add("POST", "/agt/agents", permission="agt.build", feature="agt.register", codes=["AGT001", "AGT002", "AGT003"],
       schema={"name": (str, True, {"min": 3, "max": 80}), "description": (str, False, {"default": "", "max": 600}), "config": (dict, True), "slug": (str, False, {"max": 60}), "activate": (bool, False, {"default": False})})
def agent_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": A(req).agents.register(req.principal, b["name"], b["description"], b["config"], slug=b.get("slug"), activate=b["activate"])})


@R.add("POST", "/agt/agents/validate", permission="agt.build", feature="agt.configure", codes=["AGT003"], schema={"config": (dict, True)})
def agent_validate(req, ctx):
    cfg = A(req).agents.validate_config(req.principal, ctx.body["config"])
    return {"valid": True, "normalised": cfg, "effective_limits": A(req).agents.effective_limits(cfg, req.principal.tenant_id)}


@R.add("GET", "/agt/agents", permission="agt.use", feature="agt.register", codes=["AGT002"])
def agent_list(req, ctx):
    return A(req).agents.list(req.principal, status=req.q("status"), q=req.q("q"), mine=req.q("mine", "0") == "1", limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/agt/agents/<aid>", permission="agt.use", feature="agt.register", codes=["AGT002"])
def agent_get(req, ctx):
    return A(req).agents.get(req.principal, req.params["aid"])


@R.add("PATCH", "/agt/agents/<aid>", permission="agt.build", feature="agt.configure", codes=["AGT003"],
       schema={"name": (str, False, {"max": 80}), "description": (str, False, {"max": 600}), "config": (dict, False), "note": (str, False, {"default": "", "max": 300})})
def agent_update(req, ctx):
    b = ctx.body
    return A(req).agents.update(req.principal, req.params["aid"], name=b.get("name"), description=b.get("description"), config=b.get("config"), note=b["note"])


@R.add("POST", "/agt/agents/<aid>/status", permission="agt.build", feature="agt.register", codes=["AGT002"], schema={"status": (str, True, {"choices": ("draft", "active", "disabled", "archived")})})
def agent_status(req, ctx):
    return A(req).agents.set_status(req.principal, req.params["aid"], ctx.body["status"])


@R.add("GET", "/agt/agents/<aid>/versions", permission="agt.build", feature="agt.configure", codes=["AGT003"])
def agent_versions(req, ctx):
    return {"versions": A(req).agents.versions(req.principal, req.params["aid"])}


@R.add("GET", "/agt/agents/<aid>/versions/<v>", permission="agt.build", feature="agt.configure", codes=["AGT003"])
def agent_version(req, ctx):
    return A(req).agents.version_config(req.principal, req.params["aid"], int(req.params["v"]))


@R.add("POST", "/agt/agents/<aid>/rollback", permission="agt.build", feature="agt.configure", codes=["AGT003"], schema={"version": (int, True, {"min": 1})})
def agent_rollback(req, ctx):
    return A(req).agents.rollback(req.principal, req.params["aid"], ctx.body["version"])


@R.add("GET", "/agt/agents/<aid>/diff", permission="agt.build", feature="agt.configure", codes=["AGT003"])
def agent_diff(req, ctx):
    return A(req).agents.diff(req.principal, req.params["aid"], _int(req, "from", 1, 1), _int(req, "to", 2, 1))


@R.add("GET", "/agt/agents/<aid>/permissions", permission="agt.use", feature="agt.permissions", codes=["AGT004"])
def agent_permissions(req, ctx):
    return A(req).agents.explain_permissions(req.principal, req.params["aid"])


@R.add("POST", "/agt/agents/<aid>/run", permission="agt.use", feature="agt.execute", codes=["AGT005", "AGT020", "AGT025"],
       schema={"goal": (str, True, {"min": 3, "max": 4000}), "inputs": (dict, False), "limits": (dict, False), "wait": (bool, False, {"default": True})})
def agent_run(req, ctx):
    b = ctx.body
    return A(req).engine.run(req.principal, req.params["aid"], b["goal"], inputs=b.get("inputs"), limits=b.get("limits"), wait=b["wait"])


# ------------------------------------------------------------------ tools (AGT012-014)
@R.add("GET", "/agt/tools", permission="agt.use", feature="agt.tools", codes=["AGT012"])
def tools_list(req, ctx):
    tools = A(req).tools.list(req.principal.tenant_id)
    for t in tools:
        t["usable_by_you"] = req.principal.can(t["permission"])
    return {"tools": tools}


@R.add("PUT", "/agt/tools/<name>/settings", permission="agt.admin", feature="agt.tools", codes=["AGT012", "AGT014"],
       schema={"enabled": (bool, False), "requires_approval": (bool, False), "max_calls_per_run": (int, False, {"min": 1, "max": 100})})
def tool_settings(req, ctx):
    return A(req).tools.configure(req.principal, req.params["name"], **ctx.body)


@R.add("POST", "/agt/tools/custom", permission="agt.admin", feature="agt.tools", codes=["AGT012"],
       schema={"name": (str, True, {"max": 60}), "description": (str, True, {"max": 600}), "kind": (str, True, {"choices": ("table", "workflow")}), "spec": (dict, True), "input_schema": (dict, False),
               "permission": (str, False, {"default": "agt.use"}), "side_effect": (str, False, {"default": "read", "choices": ("none", "read", "write", "external")}), "requires_approval": (bool, False, {"default": False})})
def tool_custom(req, ctx):
    b = ctx.body
    return Response(201, {"data": A(req).tools.register_custom(req.principal, b["name"], b["description"], b["kind"], spec=b["spec"], input_schema=b.get("input_schema"), permission=b["permission"],
                                                                side_effect=b["side_effect"], requires_approval=b["requires_approval"])})


@R.add("DELETE", "/agt/tools/custom/<name>", permission="agt.admin", feature="agt.tools", codes=["AGT012"])
def tool_custom_delete(req, ctx):
    return A(req).tools.delete_custom(req.principal, req.params["name"])


@R.add("POST", "/agt/tools/<name>/invoke", permission="agt.build", feature="agt.invoke", codes=["AGT013", "AGT014"], schema={"input": (dict, False)})
def tool_invoke(req, ctx):
    """Direct tool test for builders - the same gate as an agent call (permission, schema, budgets, output screening); tools that need approval are refused here."""
    from ..agt.tools import ToolContext
    ctx_ = ToolContext(req.environ["silas.app"], req.principal, A(req), None, None)
    res = A(req).invoker.invoke(ctx_, req.params["name"], ctx.body.get("input") or {})
    return res.to_dict()


# ------------------------------------------------------------------ runs (AGT015, AGT016, AGT024)
@R.add("GET", "/agt/runs", permission="agt.use", feature="agt.history", codes=["AGT024", "AGT015"])
def runs_list(req, ctx):
    return A(req).runs.list(req.principal, agent=req.q("agent"), workflow=req.q("workflow"), status=req.q("status"), trigger=req.q("trigger"), user_id=req.q("user_id"), since=req.q("since", None, float),
                            until=req.q("until", None, float), roots_only=req.q("all", "0") != "1", mine=req.q("mine", "0") == "1", limit=_int(req, "limit", 25, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/agt/runs/compare", permission="agt.use", feature="agt.history", codes=["AGT024"])
def runs_compare(req, ctx):
    return A(req).runs.compare(req.principal, req.q("a", ""), req.q("b", ""))


@R.add("GET", "/agt/runs/<rid>", permission="agt.use", feature="agt.history", codes=["AGT024"])
def run_get(req, ctx):
    return A(req).runs.get(req.principal, req.params["rid"])


@R.add("GET", "/agt/runs/<rid>/steps", permission="agt.use", feature="agt.logging", codes=["AGT015"])
def run_steps(req, ctx):
    return {"steps": A(req).runs.steps(req.principal, req.params["rid"], include_children=req.q("children", "0") == "1")}


@R.add("GET", "/agt/runs/<rid>/timeline", permission="agt.use", feature="agt.logging", codes=["AGT015", "AGT024"])
def run_timeline(req, ctx):
    return A(req).runs.timeline(req.principal, req.params["rid"])


@R.add("GET", "/agt/runs/<rid>/tree", permission="agt.use", feature="agt.history", codes=["AGT009", "AGT024"])
def run_tree(req, ctx):
    return A(req).runs.tree(req.principal, req.params["rid"])


@R.add("GET", "/agt/runs/<rid>/export", permission="agt.use", feature="agt.history", codes=["AGT024"])
def run_export(req, ctx):
    data, mime, name = A(req).runs.export(req.principal, req.params["rid"], req.q("format", "json"))
    return Response(200, raw=data, content_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'})


@R.add("POST", "/agt/runs/<rid>/cancel", permission="agt.use", feature="agt.recovery", codes=["AGT016", "AGT020"])
def run_cancel(req, ctx):
    return A(req).engine.cancel(req.principal, req.params["rid"])


@R.add("POST", "/agt/runs/<rid>/resume", permission="agt.use", feature="agt.recovery", codes=["AGT016"], schema={"extend": (dict, False)})
def run_resume(req, ctx):
    return A(req).engine.resume(req.principal, req.params["rid"], extend=ctx.body.get("extend"))


@R.add("POST", "/agt/runs/<rid>/retry", permission="agt.use", feature="agt.recovery", codes=["AGT016"])
def run_retry(req, ctx):
    return A(req).engine.retry(req.principal, req.params["rid"])


# ------------------------------------------------------------------ approvals (AGT019)
@R.add("GET", "/agt/approvals", permission="agt.use", feature="agt.approvals", codes=["AGT019"])
def approvals_list(req, ctx):
    return A(req).approvals.list(req.principal, status=req.q("status", "pending"), mine=req.q("mine", "0") == "1", limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/agt/approvals/stats", permission="agt.admin", feature="agt.approvals", codes=["AGT019", "AGT018"])
def approvals_stats(req, ctx):
    return A(req).approvals.stats(req.principal.tenant_id, _int(req, "days", 30, 1, 365))


@R.add("GET", "/agt/approvals/<aid>", permission="agt.use", feature="agt.approvals", codes=["AGT019"])
def approval_get(req, ctx):
    return A(req).approvals.get(req.principal, req.params["aid"])


@R.add("POST", "/agt/approvals/<aid>/approve", permission="agt.approve", feature="agt.approvals", codes=["AGT019"], schema={"reason": (str, False, {"default": "", "max": 500}), "resume": (bool, False, {"default": True})})
def approval_approve(req, ctx):
    return A(req).decide_approval(req.principal, req.params["aid"], True, ctx.body["reason"], resume=ctx.body["resume"])


@R.add("POST", "/agt/approvals/<aid>/reject", permission="agt.approve", feature="agt.approvals", codes=["AGT019"], schema={"reason": (str, True, {"min": 2, "max": 500}), "resume": (bool, False, {"default": True})})
def approval_reject(req, ctx):
    return A(req).decide_approval(req.principal, req.params["aid"], False, ctx.body["reason"], resume=ctx.body["resume"])


# ------------------------------------------------------------------ memory (AGT011)
@R.add("GET", "/agt/agents/<aid>/memory", permission="agt.use", feature="agt.memory", codes=["AGT011"])
def memory_list(req, ctx):
    row = A(req).agents._row(req.principal, req.params["aid"])
    return A(req).memory.list(req.principal, row["id"], scope=req.q("scope"), limit=_int(req, "limit", 100, 1, 500), offset=_int(req, "offset", 0))


@R.add("POST", "/agt/agents/<aid>/memory", permission="agt.use", feature="agt.memory", codes=["AGT011"],
       schema={"value": (str, True, {"min": 1, "max": 4000}), "key": (str, False, {"max": 80}), "kind": (str, False, {"default": "note", "choices": MEM_KINDS}), "scope": (str, False, {"default": "user", "choices": ("user", "agent")}),
               "importance": (float, False, {"default": 0.5, "min": 0, "max": 1}), "ttl_days": (float, False, {"min": 0.01, "max": 3650})})
def memory_add(req, ctx):
    b = ctx.body
    row = A(req).agents._row(req.principal, req.params["aid"])
    return Response(201, {"data": A(req).memory.remember(req.principal, row["id"], b["value"], key=b.get("key"), kind=b["kind"], scope=b["scope"], importance=b["importance"], ttl_days=b.get("ttl_days"))})


@R.add("GET", "/agt/agents/<aid>/memory/recall", permission="agt.use", feature="agt.memory", codes=["AGT011"])
def memory_recall(req, ctx):
    row = A(req).agents._row(req.principal, req.params["aid"])
    return {"memories": A(req).memory.recall(req.principal, row["id"], req.q("q", ""), k=_int(req, "k", 5, 1, 20), scope=req.q("scope"))}


@R.add("DELETE", "/agt/agents/<aid>/memory", permission="agt.use", feature="agt.memory", codes=["AGT011"])
def memory_forget(req, ctx):
    row = A(req).agents._row(req.principal, req.params["aid"])
    return A(req).memory.forget(req.principal, row["id"], memory_id=req.q("id"), key=req.q("key"), scope=req.q("scope"))


@R.add("POST", "/agt/agents/<aid>/memory/consolidate", permission="agt.use", feature="agt.memory", codes=["AGT011"], schema={"older_than_days": (float, False, {"default": 14, "min": 0}), "keep_recent": (int, False, {"default": 20, "min": 0})})
def memory_consolidate(req, ctx):
    row = A(req).agents._row(req.principal, req.params["aid"])
    return A(req).memory.consolidate(req.principal, row["id"], older_than_days=ctx.body["older_than_days"], keep_recent=ctx.body["keep_recent"])


@R.add("DELETE", "/agt/memory/me", permission="agt.use", feature="agt.memory", codes=["AGT011"])
def memory_erase_me(req, ctx):
    return {"forgotten": A(req).memory.forget_user(req.principal.tenant_id, req.principal.user_id)}


# ------------------------------------------------------------------ messages (AGT010)
@R.add("POST", "/agt/messages", permission="agt.use", feature="agt.messages", codes=["AGT010"],
       schema={"to": (str, True, {"max": 120}), "text": (str, True, {"min": 1, "max": 6000}), "data": (dict, False), "thread_id": (str, False, {"max": 80}), "kind": (str, False, {"default": "message", "choices": ("message", "request", "task")}),
               "reply_to": (str, False, {"max": 80})})
def message_send(req, ctx):
    b = ctx.body
    return Response(201, {"data": A(req).bus.send(req.principal, f"user:{req.principal.user_id}", b["to"], b["text"], data=b.get("data"), thread_id=b.get("thread_id"), kind=b["kind"], reply_to=b.get("reply_to"))})


@R.add("GET", "/agt/messages/inbox", permission="agt.use", feature="agt.messages", codes=["AGT010"])
def message_inbox(req, ctx):
    return {"messages": A(req).bus.inbox(req.principal, req.q("mailbox"), status=req.q("status", "queued"), limit=_int(req, "limit", 20, 1, 100))}


@R.add("POST", "/agt/messages/ack", permission="agt.use", feature="agt.messages", codes=["AGT010"], schema={"ids": (list, True, {"max_items": 100})})
def message_ack(req, ctx):
    return A(req).bus.ack(req.principal, [str(i) for i in ctx.body["ids"]])


@R.add("GET", "/agt/messages/threads/<tid>", permission="agt.use", feature="agt.messages", codes=["AGT010", "AGT009"])
def message_thread(req, ctx):
    return {"messages": A(req).bus.thread(req.principal, req.params["tid"])}


# ------------------------------------------------------------------ plans (AGT006, AGT007)
@R.add("POST", "/agt/plans/decompose", permission="agt.use", feature="agt.decompose", codes=["AGT007"],
       schema={"goal": (str, True, {"min": 5, "max": 4000}), "agent": (str, False, {"max": 80}), "max_steps": (int, False, {"default": 10, "min": 2, "max": 12})})
def plan_decompose(req, ctx):
    b = ctx.body
    return A(req).planner.decompose(req.principal, b["goal"], agent=b.get("agent"), max_steps=b["max_steps"])


@R.add("POST", "/agt/plans", permission="agt.use", feature="agt.plan", codes=["AGT006", "AGT007"],
       schema={"goal": (str, True, {"min": 5, "max": 4000}), "agent": (str, False, {"max": 80}), "use_model": (bool, False, {"default": False}), "max_steps": (int, False, {"default": 10, "min": 2, "max": 12})})
def plan_create(req, ctx):
    b = ctx.body
    return A(req).planner.plan(req.principal, b["goal"], agent=b.get("agent"), use_model=b["use_model"], max_steps=b["max_steps"])


@R.add("POST", "/agt/plans/workflow", permission="agt.build", feature="agt.plan", codes=["AGT006", "AGT008"],
       schema={"plan": (dict, True), "agent": (str, False, {"max": 80}), "params": (dict, False)})
def plan_to_workflow(req, ctx):
    b = ctx.body
    plan = b["plan"]
    if not isinstance(plan.get("steps"), list) or not plan.get("goal"):
        raise ValidationError("send a plan as returned by POST /agt/plans")
    probs, _ = planner_mod.validate_plan(plan["steps"], allowed_tools=None)
    if probs:
        raise ValidationError("the plan is not valid: " + "; ".join(probs[:3]))
    return {"definition": A(req).planner.to_workflow(req.principal, plan, agent=b.get("agent"), params=b.get("params"))}


# ------------------------------------------------------------------ workflows (AGT008, AGT022, AGT023)
@R.add("POST", "/agt/workflows/validate", permission="agt.build", feature="agt.workflows", codes=["AGT008"], schema={"definition": (dict, True)})
def wf_validate(req, ctx):
    d = A(req).workflows.normalise(req.principal, ctx.body["definition"])
    from ..agt.workflow import WorkflowService
    waves = WorkflowService._topo({s["id"]: s["needs"] for s in d["steps"]})
    return {"valid": True, "waves": waves, "steps": len(d["steps"]), "normalised": d}


@R.add("POST", "/agt/workflows", permission="agt.build", feature="agt.workflows", codes=["AGT008", "AGT023"],
       schema={"name": (str, True, {"min": 3, "max": 80}), "definition": (dict, True), "description": (str, False, {"default": "", "max": 600}), "category": (str, False, {"max": 40}),
               "slug": (str, False, {"max": 60}), "is_template": (bool, False, {"default": False})})
def wf_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": A(req).workflows.create(req.principal, b["name"], b["definition"], description=b["description"], category=b.get("category"), slug=b.get("slug"), is_template=b["is_template"])})


@R.add("POST", "/agt/workflows/dry-run", permission="agt.build", feature="agt.workflows", codes=["AGT008"],
       schema={"workflow": (str, False, {"max": 80}), "definition": (dict, False), "inputs": (dict, False, {"default": {}}), "mocks": (dict, False, {"default": {}}), "approvals": (str, False, {"default": "approve", "choices": ["approve", "reject"]}),
               "fail_steps": (list, False, {"max_items": 20}), "auto_mock": (bool, False, {"default": True})})
def workflow_dry_run(req, ctx):
    b = ctx.body
    return A(req).dryrun.run(req.principal, workflow=b.get("workflow"), definition=b.get("definition"), inputs=b["inputs"], mocks=b["mocks"], approvals=b["approvals"], fail_steps=b.get("fail_steps"), auto_mock=b["auto_mock"])


@R.add("POST", "/agt/workflows/failure-matrix", permission="agt.build", feature="agt.workflows", codes=["AGT008"],
       schema={"workflow": (str, False, {"max": 80}), "definition": (dict, False), "inputs": (dict, False, {"default": {}}), "mocks": (dict, False, {"default": {}})})
def workflow_failure_matrix(req, ctx):
    b = ctx.body
    return A(req).dryrun.failure_matrix(req.principal, workflow=b.get("workflow"), definition=b.get("definition"), inputs=b["inputs"], mocks=b["mocks"])


@R.add("GET", "/agt/workflows", permission="agt.use", feature="agt.workflows", codes=["AGT008"])
def wf_list(req, ctx):
    t = req.q("templates")
    return A(req).workflows.list(req.principal, templates=None if t is None else t == "1", category=req.q("category"), q=req.q("q"), limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/agt/workflows/<wid>", permission="agt.use", feature="agt.workflows", codes=["AGT008"])
def wf_get(req, ctx):
    return A(req).workflows.get(req.principal, req.params["wid"])


@R.add("PATCH", "/agt/workflows/<wid>", permission="agt.build", feature="agt.versions", codes=["AGT023"],
       schema={"definition": (dict, False), "name": (str, False, {"max": 80}), "description": (str, False, {"max": 600}), "note": (str, False, {"default": "", "max": 300})})
def wf_update(req, ctx):
    b = ctx.body
    return A(req).workflows.update(req.principal, req.params["wid"], b.get("definition"), name=b.get("name"), description=b.get("description"), note=b["note"])


@R.add("DELETE", "/agt/workflows/<wid>", permission="agt.build", feature="agt.workflows", codes=["AGT008"])
def wf_archive(req, ctx):
    return A(req).workflows.archive(req.principal, req.params["wid"])


@R.add("POST", "/agt/workflows/<wid>/publish", permission="agt.build", feature="agt.versions", codes=["AGT023"], schema={"version": (int, False, {"min": 1})})
def wf_publish(req, ctx):
    return A(req).workflows.publish(req.principal, req.params["wid"], ctx.body.get("version"))


@R.add("POST", "/agt/workflows/<wid>/unpublish", permission="agt.build", feature="agt.versions", codes=["AGT023"])
def wf_unpublish(req, ctx):
    return A(req).workflows.unpublish(req.principal, req.params["wid"])


@R.add("GET", "/agt/workflows/<wid>/versions", permission="agt.build", feature="agt.versions", codes=["AGT023"])
def wf_versions(req, ctx):
    return {"versions": A(req).workflows.versions(req.principal, req.params["wid"])}


@R.add("GET", "/agt/workflows/<wid>/versions/<v>", permission="agt.build", feature="agt.versions", codes=["AGT023"])
def wf_version(req, ctx):
    return A(req).workflows.version_definition(req.principal, req.params["wid"], int(req.params["v"]))


@R.add("POST", "/agt/workflows/<wid>/rollback", permission="agt.build", feature="agt.versions", codes=["AGT023"], schema={"version": (int, True, {"min": 1}), "publish": (bool, False, {"default": False})})
def wf_rollback(req, ctx):
    return A(req).workflows.rollback(req.principal, req.params["wid"], ctx.body["version"], publish=ctx.body["publish"])


@R.add("GET", "/agt/workflows/<wid>/diff", permission="agt.build", feature="agt.versions", codes=["AGT023"])
def wf_diff(req, ctx):
    return A(req).workflows.diff(req.principal, req.params["wid"], _int(req, "from", 1, 1), _int(req, "to", 2, 1))


@R.add("POST", "/agt/workflows/<wid>/template", permission="agt.build", feature="agt.templates", codes=["AGT022"], schema={"is_template": (bool, True)})
def wf_mark_template(req, ctx):
    return A(req).workflows.mark_template(req.principal, req.params["wid"], ctx.body["is_template"])


@R.add("POST", "/agt/workflows/<wid>/run", permission="agt.use", feature="agt.workflows", codes=["AGT008", "AGT020"],
       schema={"inputs": (dict, False), "version": (int, False, {"min": 1}), "limits": (dict, False), "wait": (bool, False, {"default": True})})
def wf_run(req, ctx):
    b = ctx.body
    return A(req).workflows.run(req.principal, req.params["wid"], b.get("inputs"), version=b.get("version"), limits=b.get("limits"), wait=b["wait"])


@R.add("GET", "/agt/templates", permission="agt.use", feature="agt.templates", codes=["AGT022"])
def templates_list(req, ctx):
    return {"templates": A(req).workflows.template_catalogue(req.principal)}


@R.add("POST", "/agt/templates/<slug>/instantiate", permission="agt.build", feature="agt.templates", codes=["AGT022"],
       schema={"name": (str, True, {"min": 3, "max": 80}), "params": (dict, False), "slug": (str, False, {"max": 60})})
def template_instantiate(req, ctx):
    b = ctx.body
    return Response(201, {"data": A(req).workflows.instantiate(req.principal, req.params["slug"], b["name"], b.get("params"), slug=b.get("slug"))})


# ------------------------------------------------------------------ teams (AGT009)
@R.add("POST", "/agt/teams", permission="agt.build", feature="agt.teams", codes=["AGT009"],
       schema={"name": (str, True, {"min": 3, "max": 80}), "strategy": (str, True, {"choices": STRATEGIES}), "members": (list, True, {"max_items": 8}), "config": (dict, False)})
def team_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": A(req).teams.create(req.principal, b["name"], b["strategy"], [str(m) for m in b["members"]], b.get("config"))})


@R.add("GET", "/agt/teams", permission="agt.use", feature="agt.teams", codes=["AGT009"])
def team_list(req, ctx):
    return {"teams": A(req).teams.list(req.principal)}


@R.add("GET", "/agt/teams/<tid>", permission="agt.use", feature="agt.teams", codes=["AGT009"])
def team_get(req, ctx):
    return A(req).teams.get(req.principal, req.params["tid"])


@R.add("DELETE", "/agt/teams/<tid>", permission="agt.build", feature="agt.teams", codes=["AGT009"])
def team_delete(req, ctx):
    return A(req).teams.delete(req.principal, req.params["tid"])


@R.add("POST", "/agt/teams/<tid>/run", permission="agt.use", feature="agt.teams", codes=["AGT009", "AGT020"],
       schema={"goal": (str, True, {"min": 3, "max": 4000}), "inputs": (dict, False), "limits": (dict, False)})
def team_run(req, ctx):
    b = ctx.body
    return A(req).teams.run(req.principal, req.params["tid"], b["goal"], inputs=b.get("inputs"), limits=b.get("limits"))


# ------------------------------------------------------------------ schedules (AGT021)
@R.add("POST", "/agt/schedules", permission="agt.build", feature="agt.schedule", codes=["AGT021"],
       schema={"target_kind": (str, True, {"choices": ("agent", "workflow")}), "target": (str, True, {"max": 80}), "spec": (dict, True), "name": (str, False, {"default": "", "max": 120}),
               "input": (dict, False), "max_failures": (int, False, {"default": 5, "min": 1, "max": 20})})
def schedule_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": A(req).schedules.create(req.principal, b["target_kind"], b["target"], b["spec"], name=b["name"], input=b.get("input"), max_failures=b["max_failures"])})


@R.add("GET", "/agt/schedules", permission="agt.build", feature="agt.schedule", codes=["AGT021"])
def schedule_list(req, ctx):
    return {"schedules": A(req).schedules.list(req.principal, all_users=req.q("all", "0") == "1")}


@R.add("POST", "/agt/schedules/tick", permission="agt.admin", feature="agt.schedule", codes=["AGT021"])
def schedule_tick(req, ctx):
    return A(req).schedules.tick()


@R.add("GET", "/agt/schedules/<sid>", permission="agt.build", feature="agt.schedule", codes=["AGT021"])
def schedule_get(req, ctx):
    return A(req).schedules.get(req.principal, req.params["sid"])


@R.add("POST", "/agt/schedules/<sid>/enable", permission="agt.build", feature="agt.schedule", codes=["AGT021"])
def schedule_enable(req, ctx):
    return A(req).schedules.set_enabled(req.principal, req.params["sid"], True)


@R.add("POST", "/agt/schedules/<sid>/disable", permission="agt.build", feature="agt.schedule", codes=["AGT021"])
def schedule_disable(req, ctx):
    return A(req).schedules.set_enabled(req.principal, req.params["sid"], False)


@R.add("POST", "/agt/schedules/<sid>/run", permission="agt.build", feature="agt.schedule", codes=["AGT021"])
def schedule_run_now(req, ctx):
    return A(req).schedules.run_now(req.principal, req.params["sid"])


@R.add("GET", "/agt/schedules/<sid>/history", permission="agt.build", feature="agt.schedule", codes=["AGT021", "AGT024"])
def schedule_history(req, ctx):
    return {"runs": A(req).schedules.history(req.principal, req.params["sid"], _int(req, "limit", 20, 1, 100))}


@R.add("DELETE", "/agt/schedules/<sid>", permission="agt.build", feature="agt.schedule", codes=["AGT021"])
def schedule_delete(req, ctx):
    return A(req).schedules.delete(req.principal, req.params["sid"])


# ------------------------------------------------------------------ evaluation (AGT017) + analytics (AGT018)
@R.add("POST", "/agt/agents/<aid>/evals", permission="agt.build", feature="agt.evaluate", codes=["AGT017"], schema={"name": (str, True, {"min": 2, "max": 80}), "cases": (list, True, {"max_items": 50})})
def eval_create(req, ctx):
    return Response(201, {"data": A(req).evals.create_suite(req.principal, req.params["aid"], ctx.body["name"], ctx.body["cases"])})


@R.add("GET", "/agt/agents/<aid>/evals", permission="agt.build", feature="agt.evaluate", codes=["AGT017"])
def eval_list(req, ctx):
    return {"suites": A(req).evals.list_suites(req.principal, req.params["aid"])}


@R.add("GET", "/agt/evals/<eid>", permission="agt.build", feature="agt.evaluate", codes=["AGT017"])
def eval_get(req, ctx):
    return A(req).evals.get_suite(req.principal, req.params["eid"])


@R.add("DELETE", "/agt/evals/<eid>", permission="agt.build", feature="agt.evaluate", codes=["AGT017"])
def eval_delete(req, ctx):
    return A(req).evals.delete_suite(req.principal, req.params["eid"])


@R.add("POST", "/agt/evals/<eid>/run", permission="agt.build", feature="agt.evaluate", codes=["AGT017"], schema={"limits": (dict, False)})
def eval_run(req, ctx):
    return A(req).evals.run(req.principal, req.params["eid"], limits=ctx.body.get("limits"))


@R.add("GET", "/agt/evals/<eid>/history", permission="agt.build", feature="agt.evaluate", codes=["AGT017"])
def eval_history(req, ctx):
    return {"runs": A(req).evals.history(req.principal, req.params["eid"])}


@R.add("GET", "/agt/eval-runs/<rid>", permission="agt.build", feature="agt.evaluate", codes=["AGT017"])
def eval_run_get(req, ctx):
    return A(req).evals.get_run(req.principal, req.params["rid"])


@R.add("GET", "/agt/analytics", permission="agt.use", feature="agt.analytics", codes=["AGT018"])
def analytics(req, ctx):
    return A(req).analytics.metrics(req.principal, agent=req.q("agent"), scope=req.q("scope", "mine"), days=_int(req, "days", 30, 1, 365))


@R.add("GET", "/agt/analytics/agents", permission="agt.admin", feature="agt.analytics", codes=["AGT018"])
def analytics_agents(req, ctx):
    return {"agents": A(req).analytics.agents_overview(req.principal, _int(req, "days", 30, 1, 365))}


@R.add("GET", "/agt/limits", permission="agt.use", feature="agt.limits", codes=["AGT020"])
def limits_info(req, ctx):
    ceil = {**CEILINGS, **(A(req).agents._ceilings(req.principal.tenant_id))}
    return {"defaults": DEFAULT_LIMITS, "ceilings": ceil, "concurrency": {k: req.environ["silas.app"].config.get(k, req.principal.tenant_id, d) for k, d in
                                                                         (("agt.max_concurrent_runs_per_user", 3), ("agt.max_concurrent_runs_per_tenant", 20), ("agt.max_runs_per_hour", 60))}}
