"""REST surface of the OPS microservice.  Mounted under /api/v1/ops/...

Reading (``ops.read``: staff, registrar, admin): metrics, logs, alerts, dependency and migration status, deployment lint, readiness.  Changing or running anything (``ops.admin``: admin): migrations,
restores to staging, drills, load tests, log levels, node draining, lock files.  Nothing here returns a secret; environment values are masked and log lines are scrubbed before storage.
"""
from __future__ import annotations

from ..adm.common import require_operator
from ..errors import ValidationError
from .framework import Response, Router

R = Router()
def O(req):
    app = req.environ["silas.app"]
    require_operator(app, req.principal.tenant_id, "operations")
    return app.ops

_ANYV = (str, int, float, bool)


def _int(req, name, default, lo=0, hi=10**6):
    return max(lo, min(hi, req.q(name, default, int)))


def _file(data: bytes, ctype: str, name: str) -> Response:
    return Response(200, raw=data, content_type=ctype, headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ------------------------------------------------------------------ OPS009/010/015/017 monitoring
@R.add("GET", "/ops/overview", permission="ops.read", feature="ops.monitoring", codes=["OPS009"])
def overview(req, ctx):
    return O(req).metrics.application(req.q("slo", 0.995, float))


@R.add("GET", "/ops/metrics", permission="ops.read", feature="ops.monitoring", codes=["OPS009", "OPS015"], allow_in_maintenance=True)
def prometheus(req, ctx):
    return Response(200, raw=O(req).metrics.prometheus().encode(), content_type="text/plain; version=0.0.4; charset=utf-8")


@R.add("GET", "/ops/performance", permission="ops.read", feature="ops.monitoring", codes=["OPS010"])
def performance(req, ctx):
    return O(req).metrics.performance(_int(req, "hours", 6, 1, 168))


@R.add("GET", "/ops/api", permission="ops.read", feature="ops.monitoring", codes=["OPS015"])
def api_view(req, ctx):
    return O(req).metrics.api(_int(req, "minutes", 60, 5, 1440), req.q("slo_p95_ms", 2000.0, float), req.q("slo_error_rate", 0.01, float))


@R.add("GET", "/ops/api/routes", permission="ops.read", feature="ops.monitoring", codes=["OPS015"])
def api_routes(req, ctx):
    return {"routes": O(req).metrics.routes(_int(req, "minutes", 60, 1, 1440), min_requests=_int(req, "min_requests", 1, 1, 10000), sort=req.q("sort", "requests"))}


@R.add("GET", "/ops/resources", permission="ops.read", feature="ops.monitoring", codes=["OPS017"])
def resources(req, ctx):
    return O(req).resources.report(_int(req, "hours", 24, 1, 336))


@R.add("GET", "/ops/resources/history", permission="ops.read", feature="ops.monitoring", codes=["OPS017"])
def resources_history(req, ctx):
    return {"samples": O(req).resources.history(_int(req, "hours", 6, 1, 336), _int(req, "limit", 300, 10, 2000))}


@R.add("POST", "/ops/resources/sample", permission="ops.admin", feature="ops.monitoring", codes=["OPS017"])
def resources_sample(req, ctx):
    return O(req).resources.sample()


# ------------------------------------------------------------------ OPS011 logs
@R.add("GET", "/ops/logs", permission="ops.read", feature="ops.logs", codes=["OPS011"])
def logs(req, ctx):
    return O(req).logs.search(q=req.q("q"), min_level=req.q("level", "INFO"), logger=req.q("logger"), request_id=req.q("request_id"), since=req.q("since", None, float), until=req.q("until", None, float),
                              before_id=req.q("before_id", None, int), limit=_int(req, "limit", 100, 1, 500))


@R.add("GET", "/ops/logs/tail", permission="ops.read", feature="ops.logs", codes=["OPS011"])
def logs_tail(req, ctx):
    return O(req).logs.tail(_int(req, "after_id", 0), req.q("level", "INFO"), _int(req, "limit", 200, 1, 500))


@R.add("GET", "/ops/logs/stats", permission="ops.read", feature="ops.logs", codes=["OPS011"])
def logs_stats(req, ctx):
    return O(req).logs.stats(_int(req, "hours", 24, 1, 336))


@R.add("GET", "/ops/logs/levels", permission="ops.read", feature="ops.logs", codes=["OPS011"])
def logs_levels(req, ctx):
    return O(req).logs.levels()


@R.add("PUT", "/ops/logs/levels", permission="ops.admin", feature="ops.logs", codes=["OPS011"], schema={"logger": (str, True, {"max": 80}), "level": (str, True, {"max": 10})})
def logs_set_level(req, ctx):
    res = O(req).logs.set_level(ctx.body["logger"], ctx.body["level"])
    req.environ["silas.app"].audit.record("ops.logs.level", actor=req.principal.user_id, tenant_id=req.principal.tenant_id, target=ctx.body["logger"], detail=res)
    return res


@R.add("GET", "/ops/logs/request/<rid>", permission="ops.read", feature="ops.logs", codes=["OPS011"])
def logs_request(req, ctx):
    return O(req).logs.request(req.params["rid"])


@R.add("GET", "/ops/logs/export", permission="ops.admin", feature="ops.logs", codes=["OPS011"])
def logs_export(req, ctx):
    return _file(O(req).logs.export_jsonl(req.q("since", None, float)), "application/x-ndjson", "spandrel-logs.jsonl")


@R.add("POST", "/ops/logs/prune", permission="ops.admin", feature="ops.logs", codes=["OPS011"], schema={"days": (int, False, {"min": 1, "max": 3650, "default": 30})})
def logs_prune(req, ctx):
    return {"removed": O(req).logs.prune(ctx.body["days"])}


# ------------------------------------------------------------------ alerts
@R.add("GET", "/ops/alerts", permission="ops.read", feature="ops.alerts", codes=["OPS009", "OPS013", "OPS014", "OPS016"])
def alerts(req, ctx):
    return {"alerts": O(req).alerts.list(req.q("state", "open"), req.q("severity"), _int(req, "limit", 100, 1, 500))}


@R.add("GET", "/ops/alerts/summary", permission="ops.read", feature="ops.alerts", codes=["OPS009", "OPS013", "OPS014", "OPS016"])
def alerts_summary(req, ctx):
    return O(req).alerts.summary()


@R.add("POST", "/ops/alerts/evaluate", permission="ops.admin", feature="ops.alerts", codes=["OPS009", "OPS013", "OPS014", "OPS016"])
def alerts_evaluate(req, ctx):
    return O(req).alerts.evaluate()


@R.add("POST", "/ops/alerts/<aid>/acknowledge", permission="ops.admin", feature="ops.alerts", codes=["OPS013", "OPS014"], schema={"note": (str, False, {"max": 200})})
def alert_ack(req, ctx):
    return O(req).alerts.acknowledge(req.principal, req.params["aid"], ctx.body.get("note", ""))


# ------------------------------------------------------------------ OPS018 scaling
@R.add("GET", "/ops/scaling/nodes", permission="ops.read", feature="ops.scaling", codes=["OPS018"])
def scaling_nodes(req, ctx):
    return O(req).scaling.nodes(include_dead=req.q("include_dead", "1") in ("1", "true"))


@R.add("GET", "/ops/scaling/state", permission="ops.read", feature="ops.scaling", codes=["OPS018"])
def scaling_state(req, ctx):
    return O(req).scaling.shared_state()


@R.add("POST", "/ops/scaling/capacity", permission="ops.read", feature="ops.scaling", codes=["OPS018"],
       schema={"target_rps": (float, True, {"min": 0.01}), "per_node_rps": (float, False, {"min": 0.01}), "headroom": (float, False, {"default": 0.3, "min": 0, "max": 0.89}), "workers_per_node": (int, False, {"min": 1, "max": 64}),
               "db_max_connections": (int, False, {"default": 100, "min": 5})})
def scaling_capacity(req, ctx):
    b = ctx.body
    return O(req).scaling.capacity(target_rps=b["target_rps"], per_node_rps=b.get("per_node_rps"), headroom=b["headroom"], workers_per_node=b.get("workers_per_node"), db_max_connections=b["db_max_connections"])


@R.add("POST", "/ops/scaling/drain", permission="ops.admin", feature="ops.scaling", codes=["OPS018"], allow_in_maintenance=True, schema={"on": (bool, False, {"default": True})})
def scaling_drain(req, ctx):
    return O(req).scaling.drain(ctx.body["on"])


@R.add("DELETE", "/ops/scaling/nodes/<node>", permission="ops.admin", feature="ops.scaling", codes=["OPS018"])
def scaling_forget(req, ctx):
    return O(req).scaling.forget(req.params["node"])


@R.add("GET", "/ops/scaling/leases/<name>", permission="ops.read", feature="ops.scaling", codes=["OPS018"])
def scaling_lease(req, ctx):
    return {"lease": O(req).scaling.current(req.params["name"])}


# ------------------------------------------------------------------ OPS002/004/005 dependencies
@R.add("GET", "/ops/dependencies/manifests", permission="ops.read", feature="ops.dependencies", codes=["OPS002"])
def dep_manifests(req, ctx):
    return O(req).deps.analyse_manifests()


@R.add("GET", "/ops/dependencies/lock", permission="ops.read", feature="ops.dependencies", codes=["OPS002"])
def dep_lock_preview(req, ctx):
    lock = O(req).deps.build_lock()
    return Response(200, raw=O(req).deps.lock_text(lock).encode(), content_type="text/plain; charset=utf-8") if req.q("format") == "text" else lock


@R.add("POST", "/ops/dependencies/lock", permission="ops.admin", feature="ops.dependencies", codes=["OPS002"])
def dep_lock_save(req, ctx):
    res = O(req).deps.save_lock()
    req.environ["silas.app"].audit.record("ops.deps.lock", actor=req.principal.user_id, tenant_id=req.principal.tenant_id, detail={"packages": res["packages"], "fingerprint": res["fingerprint"]})
    return res


@R.add("GET", "/ops/dependencies/lock/verify", permission="ops.read", feature="ops.dependencies", codes=["OPS002"])
def dep_lock_verify(req, ctx):
    return O(req).deps.verify_lock()


@R.add("GET", "/ops/dependencies/tree/<package>", permission="ops.read", feature="ops.dependencies", codes=["OPS002"])
def dep_tree(req, ctx):
    return O(req).deps.tree(req.params["package"], _int(req, "depth", 3, 1, 5))


@R.add("GET", "/ops/dependencies/connectivity", permission="ops.read", feature="ops.dependencies", codes=["OPS004"])
def dep_connectivity(req, ctx):
    return O(req).deps.connectivity(req.q("timeout", 1.5, float))


@R.add("GET", "/ops/dependencies/wheelhouse", permission="ops.read", feature="ops.dependencies", codes=["OPS004"])
def dep_wheelhouse(req, ctx):
    return O(req).deps.wheelhouse(req.q("path"))


@R.add("GET", "/ops/dependencies/offline", permission="ops.read", feature="ops.dependencies", codes=["OPS004"])
def dep_offline(req, ctx):
    return O(req).deps.offline_readiness(req.q("timeout", 1.0, float))


@R.add("GET", "/ops/dependencies/health", permission="ops.read", feature="ops.dependencies", codes=["OPS005"])
def dep_health(req, ctx):
    return O(req).deps.health(import_check=req.q("import_check", "1") in ("1", "true"))


# ------------------------------------------------------------------ OPS006 migrations
@R.add("GET", "/ops/migrations", permission="ops.read", feature="ops.migrations", codes=["OPS006"])
def mig_status(req, ctx):
    return O(req).migrate.status()


@R.add("GET", "/ops/migrations/plan", permission="ops.read", feature="ops.migrations", codes=["OPS006"])
def mig_plan(req, ctx):
    return O(req).migrate.plan(req.q("direction", "up"), req.q("target", None, int))


@R.add("GET", "/ops/migrations/history", permission="ops.read", feature="ops.migrations", codes=["OPS006"])
def mig_history(req, ctx):
    return {"runs": O(req).migrate.history(_int(req, "limit", 30, 1, 200))}


@R.add("GET", "/ops/migrations/portability", permission="ops.read", feature="ops.migrations", codes=["OPS006"])
def mig_portability(req, ctx):
    return O(req).migrate.portability()


@R.add("POST", "/ops/migrations/rehearse", permission="ops.admin", feature="ops.migrations", codes=["OPS006"], schema={"direction": (str, False, {"default": "up", "choices": ["up", "down"]}), "target": (int, False, {"min": 0})})
def mig_rehearse(req, ctx):
    return O(req).migrate.rehearse(ctx.body["direction"], ctx.body.get("target"))


@R.add("POST", "/ops/migrations/apply", permission="ops.admin", feature="ops.migrations", codes=["OPS006"], allow_in_maintenance=True,
       schema={"target": (int, False, {"min": 1}), "skip_backup": (bool, False, {"default": False}), "require_rehearsal": (bool, False, {"default": True})})
def mig_apply(req, ctx):
    b = ctx.body
    return O(req).migrate.apply(req.principal, b.get("target"), skip_backup=b["skip_backup"], require_rehearsal=b["require_rehearsal"])


@R.add("POST", "/ops/migrations/rollback", permission="ops.admin", feature="ops.migrations", codes=["OPS006"], allow_in_maintenance=True,
       schema={"target": (int, True, {"min": 0}), "confirm": (str, True, {"max": 30}), "skip_backup": (bool, False, {"default": False})})
def mig_rollback(req, ctx):
    b = ctx.body
    return O(req).migrate.rollback(req.principal, b["target"], b["confirm"], skip_backup=b["skip_backup"])


# ------------------------------------------------------------------ OPS008 recovery and OPS026 DR
@R.add("POST", "/ops/recovery/stage", permission="ops.admin", feature="ops.recovery", codes=["OPS008"], schema={"backup_id": (str, True, {"max": 80})})
def rec_stage(req, ctx):
    return O(req).recovery.restore_to_staging(req.principal, ctx.body["backup_id"])


@R.add("GET", "/ops/recovery/staging", permission="ops.read", feature="ops.recovery", codes=["OPS008"])
def rec_staging(req, ctx):
    return O(req).recovery.staging_files()


@R.add("POST", "/ops/recovery/staging/clear", permission="ops.admin", feature="ops.recovery", codes=["OPS008"], schema={"older_than_hours": (float, False, {"default": 24, "min": 0})})
def rec_clear(req, ctx):
    return O(req).recovery.clear_staging(req.principal, ctx.body["older_than_hours"])


@R.add("GET", "/ops/dr/scenarios", permission="ops.read", feature="ops.recovery", codes=["OPS026"])
def dr_scenarios(req, ctx):
    return {"scenarios": O(req).recovery.scenarios()}


@R.add("GET", "/ops/dr/scenarios/<key>", permission="ops.read", feature="ops.recovery", codes=["OPS026"])
def dr_procedure(req, ctx):
    return O(req).recovery.procedure(req.params["key"])


@R.add("GET", "/ops/dr/plan", permission="ops.read", feature="ops.recovery", codes=["OPS026"])
def dr_plan(req, ctx):
    return _file(O(req).recovery.document().encode(), "text/markdown; charset=utf-8", "spandrel-disaster-recovery-plan.md")


@R.add("GET", "/ops/dr/readiness", permission="ops.read", feature="ops.recovery", codes=["OPS026"])
def dr_readiness(req, ctx):
    return O(req).recovery.readiness()


@R.add("GET", "/ops/dr/drills", permission="ops.read", feature="ops.recovery", codes=["OPS026"])
def dr_drills(req, ctx):
    return {"drills": O(req).recovery.drills(req.q("scenario"), _int(req, "limit", 30, 1, 200))}


@R.add("POST", "/ops/dr/drills", permission="ops.admin", feature="ops.recovery", codes=["OPS026"], schema={"scenario": (str, True, {"max": 40})})
def dr_start(req, ctx):
    return O(req).recovery.start_drill(req.principal, ctx.body["scenario"])


@R.add("POST", "/ops/dr/drills/<did>/steps/<n>", permission="ops.admin", feature="ops.recovery", codes=["OPS026"], schema={"note": (str, False, {"max": 300})})
def dr_step(req, ctx):
    return O(req).recovery.complete_step(req.principal, req.params["did"], int(req.params["n"]), ctx.body.get("note", ""))


@R.add("POST", "/ops/dr/drills/<did>/finish", permission="ops.admin", feature="ops.recovery", codes=["OPS026"],
       schema={"outcome": (str, True, {"choices": ["passed", "failed", "abandoned"]}), "data_loss_hours": (float, False, {"min": 0}), "notes": (str, False, {"max": 500})})
def dr_finish(req, ctx):
    b = ctx.body
    return O(req).recovery.finish_drill(req.principal, req.params["did"], outcome=b["outcome"], data_loss_hours=b.get("data_loss_hours"), notes=b.get("notes", ""))


# ------------------------------------------------------------------ OPS019/020/021/025 deployment
@R.add("POST", "/ops/deployment/dockerfile", permission="ops.read", feature="ops.deployment", codes=["OPS019"], schema={"text": (str, False, {"max": 60000})})
def dep_dockerfile(req, ctx):
    return O(req).deploy.lint_dockerfile(ctx.body.get("text"))


@R.add("POST", "/ops/deployment/compose", permission="ops.read", feature="ops.deployment", codes=["OPS019"], schema={"text": (str, False, {"max": 100000})})
def dep_compose(req, ctx):
    return O(req).deploy.lint_compose(ctx.body.get("text"))


@R.add("POST", "/ops/deployment/environment", permission="ops.read", feature="ops.deployment", codes=["OPS020", "OPS021"],
       schema={"env": (dict, False), "profile": (str, False, {"default": "production", "choices": ["production", "development"]})})
def dep_environment(req, ctx):
    env = ctx.body.get("env")
    if env is not None and not all(isinstance(k, str) and isinstance(v, _ANYV) for k, v in env.items()):
        raise ValidationError("env must map names to text or numbers")
    return O(req).deploy.lint_environment({k: str(v) for k, v in env.items()} if env is not None else None, profile=ctx.body["profile"])


@R.add("POST", "/ops/deployment/env-template", permission="ops.read", feature="ops.deployment", codes=["OPS021"], schema={"text": (str, False, {"max": 20000}), "profile": (str, False, {"default": "production", "choices": ["production", "development"]})})
def dep_template(req, ctx):
    return O(req).deploy.lint_env_template(ctx.body.get("text"), ctx.body["profile"])


@R.add("GET", "/ops/deployment/live", permission="ops.read", feature="ops.deployment", codes=["OPS020", "OPS021"])
def dep_live(req, ctx):
    return O(req).deploy.live_environment()


@R.add("GET", "/ops/deployment/profiles", permission="ops.read", feature="ops.deployment", codes=["OPS020", "OPS021"])
def dep_profiles(req, ctx):
    return O(req).deploy.profile_checklist()


@R.add("POST", "/ops/deployment/compare", permission="ops.read", feature="ops.deployment", codes=["OPS020", "OPS021"], schema={"a": (dict, True), "b": (dict, True)})
def dep_compare(req, ctx):
    return O(req).deploy.compare_env({k: str(v) for k, v in ctx.body["a"].items()}, {k: str(v) for k, v in ctx.body["b"].items()})


@R.add("GET", "/ops/deployment/guide", permission="ops.read", feature="ops.deployment", codes=["OPS025"])
def dep_guide(req, ctx):
    return _file(O(req).deploy.guide().encode(), "text/markdown; charset=utf-8", "silas-deployment-guide.md")


# ------------------------------------------------------------------ OPS024 load tests
@R.add("GET", "/ops/loadtests/scenarios", permission="ops.read", feature="ops.loadtest", codes=["OPS024"])
def lt_scenarios(req, ctx):
    return {"scenarios": O(req).loadtest.scenarios()}


@R.add("POST", "/ops/loadtests", permission="ops.admin", feature="ops.loadtest", codes=["OPS024"],
       schema={"scenario": (str, False, {"default": "smoke", "max": 40}), "steps": (list, False), "users": (int, False, {"default": 10, "min": 1}), "duration_s": (float, False, {"default": 15.0, "min": 1}),
               "ramp_s": (float, False, {"min": 0}), "think_ms": (float, False, {"default": 50.0, "min": 0}), "target": (str, False, {"default": "inprocess", "max": 300}), "token": (str, False, {"max": 4000}),
               "p95_ms": (float, False, {"default": 1500.0, "min": 1}), "max_error_rate": (float, False, {"default": 0.01, "min": 0, "max": 1}), "confirm": (bool, False, {"default": False})})
def lt_run(req, ctx):
    b = ctx.body
    return O(req).loadtest.run(req.principal, scenario=b["scenario"], steps=b.get("steps"), users=b["users"], duration_s=b["duration_s"], ramp_s=b.get("ramp_s"), think_ms=b["think_ms"], target=b["target"], token=b.get("token"),
                               p95_ms=b["p95_ms"], max_error_rate=b["max_error_rate"], confirm=b["confirm"])


@R.add("GET", "/ops/loadtests", permission="ops.read", feature="ops.loadtest", codes=["OPS024"])
def lt_history(req, ctx):
    return {"tests": O(req).loadtest.history(req.q("scenario"), _int(req, "limit", 30, 1, 200))}


@R.add("GET", "/ops/loadtests/<lid>", permission="ops.read", feature="ops.loadtest", codes=["OPS024"])
def lt_get(req, ctx):
    return O(req).loadtest.get(req.params["lid"])


# ------------------------------------------------------------------ OPS030 readiness
@R.add("POST", "/ops/readiness", permission="ops.read", feature="ops.readiness", codes=["OPS030"], schema={"areas": (list, False)})
def ready_assess(req, ctx):
    return O(req).readiness.assess(req.principal, areas=ctx.body.get("areas"))


@R.add("GET", "/ops/readiness/history", permission="ops.read", feature="ops.readiness", codes=["OPS030"])
def ready_history(req, ctx):
    return {"assessments": O(req).readiness.history(_int(req, "limit", 20, 1, 100))}


@R.add("GET", "/ops/readiness/compare", permission="ops.read", feature="ops.readiness", codes=["OPS030"])
def ready_compare(req, ctx):
    return O(req).readiness.compare(req.q("a", ""), req.q("b", ""))


@R.add("GET", "/ops/readiness/<aid>", permission="ops.read", feature="ops.readiness", codes=["OPS030"])
def ready_get(req, ctx):
    return O(req).readiness.get(req.params["aid"])


@R.add("GET", "/ops/readiness/<aid>/download", permission="ops.read", feature="ops.readiness", codes=["OPS030"])
def ready_download(req, ctx):
    rd = O(req).readiness
    stored = rd.get(req.params["aid"])
    full = {**stored, "checks": [{**c, "name": c["id"]} for c in stored["checks"]]}
    return _file(rd.markdown(full).encode(), "text/markdown; charset=utf-8", "spandrel-readiness.md")
