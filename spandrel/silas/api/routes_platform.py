"""REST surface of the PLATFORM microservice (SIL001-SIL025)."""
from __future__ import annotations
import time
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .framework import Request, Response, Router

R = Router()


def _p(req: Request) -> Principal:
    return req.principal


@R.add("GET", "/health/live", auth=False)
def live(req, ctx):
    return Response(200, {"status": "alive", "time": time.time()})


@R.add("GET", "/health/ready", auth=False)
def ready(req, ctx):
    app = req.environ["silas.app"]
    h = app.health.run_all()
    ok = app.db.scalar("SELECT 1") == 1 and app.lifecycle.state in ("running", "degraded")
    return Response(200 if ok else 503, {"status": "ready" if ok else "not_ready", "state": app.lifecycle.state, "health": h["status"]})


@R.add("POST", "/auth/portal", auth=False)
def portal_login(req, ctx):
    app = req.environ["silas.app"]
    data = req.json()
    if not isinstance(data.get("assertion"), str):
        raise ValidationError("assertion (portal SSO token) required")
    p, token = app.login_with_portal(data["assertion"])
    return Response(200, {"data": {"token": token, "user": {"id": p.user_id, "role": p.role, "name": p.display_name, "tenant": p.tenant_id}}})


@R.add("GET", "/me", summary="Current user, role, permissions and feature flags")
def me(req, ctx):
    app = req.environ["silas.app"]
    from ..core.security import PERMISSIONS
    p = _p(req)
    return {"user_id": p.user_id, "tenant_id": p.tenant_id, "role": p.role, "name": p.display_name, "permissions": sorted(k for k in PERMISSIONS if p.can(k)),
            "features": app.features.snapshot(p.tenant_id, p.user_id), "preferences": app.users.get(p.user_id)["preferences"], "maintenance": app.maintenance.status()}


@R.add("GET", "/me/data", summary="What SILAS holds about you, by area, with retention")
def my_data_summary(req, ctx):
    return req.environ["silas.app"].privacy.summary(req.principal)


@R.add("GET", "/me/data/export", summary="Download everything SILAS holds about you as one ZIP (JSON files, manifest with checksums, README)")
def my_data_export(req, ctx):
    areas = [a for a in (req.q("areas") or "").split(",") if a] or None
    data = req.environ["silas.app"].privacy.export(req.principal, areas)
    return Response(200, raw=data, content_type="application/zip", headers={"Content-Disposition": 'attachment; filename="silas-my-data.zip"'})


@R.add("POST", "/me/data/erase/plan", summary="Show exactly what erasing your data would delete, anonymise or keep (changes nothing)", schema={"areas": (list, False, {"max_items": 10})})
def my_data_erase_plan(req, ctx):
    return req.environ["silas.app"].privacy.plan(req.principal, ctx.body.get("areas"))


@R.add("POST", "/me/data/erase", summary="Erase your data after typing the confirmation phrase", schema={"confirm": (str, True, {"max": 40}), "areas": (list, False, {"max_items": 10})})
def my_data_erase(req, ctx):
    return req.environ["silas.app"].privacy.erase(req.principal, ctx.body["confirm"], ctx.body.get("areas"))


@R.add("PUT", "/me/preferences", schema={"preferences": (dict, True)})
def set_prefs(req, ctx):
    allowed = {"tone", "detail_level", "preferred_language", "memory_enabled"}
    prefs = {k: v for k, v in ctx.body["preferences"].items() if k in allowed}
    if "detail_level" in prefs and prefs["detail_level"] not in ("brief", "detailed", "simple"):
        raise ValidationError("detail_level must be brief|detailed|simple")
    if "tone" in prefs and prefs["tone"] not in ("formal", "friendly"):
        raise ValidationError("tone must be formal|friendly")
    return req.environ["silas.app"].users.set_preferences(_p(req).user_id, prefs)


@R.add("GET", "/features")
def features(req, ctx):
    return req.environ["silas.app"].features.snapshot(_p(req).tenant_id, _p(req).user_id)


@R.add("PUT", "/admin/features/<name>", permission="platform.admin", schema={"enabled": (bool, True), "rollout": (float, False, {"min": 0, "max": 1, "default": 1.0}), "tenant": (str, False)}, codes=["SIL019"])
def set_feature(req, ctx):
    app = req.environ["silas.app"]
    app.features.set(req.params["name"], ctx.body["enabled"], tenant_id=ctx.body.get("tenant", _p(req).tenant_id), rollout=ctx.body["rollout"], actor=_p(req).user_id)
    app.audit.record("feature.set", actor=_p(req).user_id, tenant_id=_p(req).tenant_id, target=req.params["name"], detail=ctx.body)
    return {"feature": req.params["name"], **ctx.body}


@R.add("GET", "/admin/config", permission="platform.admin", codes=["SIL003"])
def cfg_export(req, ctx):
    return req.environ["silas.app"].config.export(req.q("scope", "*"))


@R.add("PUT", "/admin/config/<key>", permission="platform.admin", schema={"value": ((str, int, float, bool, dict, list), True), "reason": (str, False, {"max": 500}), "scope": (str, False)}, codes=["SIL003", "SIL018"])
def cfg_set(req, ctx):
    app = req.environ["silas.app"]
    secretish = any(w in req.params["key"].lower() for w in ("secret", "password", "api_key", "token"))
    if secretish:
        raise ValidationError("secrets must be set through the key vault / environment, not configuration")
    v = app.config.set(req.params["key"], ctx.body["value"], tenant_id=ctx.body.get("scope", "*"), actor=_p(req).user_id, reason=ctx.body.get("reason", ""))
    app.audit.record("config.set", actor=_p(req).user_id, tenant_id=_p(req).tenant_id, target=req.params["key"], detail={"version": v})
    return {"key": req.params["key"], "version": v}


@R.add("GET", "/admin/config/<key>/history", permission="platform.admin", codes=["SIL018"])
def cfg_history(req, ctx):
    return req.environ["silas.app"].config.history(req.params["key"], req.q("scope", "*"))


@R.add("POST", "/admin/config/<key>/rollback", permission="platform.admin", schema={"version": (int, True, {"min": 1})}, codes=["SIL018"])
def cfg_rollback(req, ctx):
    app = req.environ["silas.app"]
    v = app.config.rollback(req.params["key"], ctx.body["version"], actor=_p(req).user_id)
    app.audit.record("config.rollback", actor=_p(req).user_id, tenant_id=_p(req).tenant_id, target=req.params["key"], detail={"to": ctx.body["version"], "new_version": v})
    return {"key": req.params["key"], "version": v}


@R.add("GET", "/admin/audit", permission="audit.read", codes=["SIL025"])
def audit(req, ctx):
    return req.environ["silas.app"].audit.search(tenant_id=_p(req).tenant_id, actor=req.q("actor"), action=req.q("action"), since=req.q("since", None, float), limit=req.q("limit", 100, int))


@R.add("GET", "/admin/audit/verify", permission="audit.read", codes=["SIL025"])
def audit_verify(req, ctx):
    return req.environ["silas.app"].audit.verify_chain()


@R.add("GET", "/admin/events", permission="platform.read", codes=["SIL014"])
def events(req, ctx):
    return req.environ["silas.app"].events.recent(req.q("topic"), req.q("limit", 50, int))


@R.add("GET", "/admin/jobs", permission="platform.read", codes=["SIL013", "SIL015"])
def jobs(req, ctx):
    return req.environ["silas.app"].jobs.monitor()


@R.add("GET", "/admin/jobs/<job_id>", permission="platform.read", codes=["SIL013"])
def job_get(req, ctx):
    j = req.environ["silas.app"].jobs.queue.get(req.params["job_id"])
    if not j:
        raise NotFound("job not found")
    return j


@R.add("GET", "/admin/scheduler", permission="platform.read", codes=["SIL016"])
def scheduler(req, ctx):
    return req.environ["silas.app"].scheduler.list()


@R.add("PUT", "/admin/scheduler/<name>", permission="platform.admin", schema={"enabled": (bool, True)}, codes=["SIL016"])
def scheduler_toggle(req, ctx):
    if not req.environ["silas.app"].scheduler.set_enabled(req.params["name"], ctx.body["enabled"]):
        raise NotFound("task not found")
    return {"name": req.params["name"], "enabled": ctx.body["enabled"]}


@R.add("GET", "/admin/services", permission="platform.read", codes=["SIL004", "SIL005"])
def services(req, ctx):
    return req.environ["silas.app"].registry.list()


@R.add("GET", "/admin/dependencies", permission="platform.read", codes=["SIL012"])
def deps(req, ctx):
    app = req.environ["silas.app"]
    return {"start_order": app.dependencies.start_order(), "missing_packages": app.dependencies.missing_packages(), "missing_services": app.dependencies.missing_services()}


@R.add("GET", "/admin/health", permission="platform.read", codes=["SIL006"])
def health(req, ctx):
    return req.environ["silas.app"].health.run_all()


@R.add("GET", "/admin/diagnostics", permission="platform.admin", codes=["SIL021"])
def diag(req, ctx):
    return req.environ["silas.app"].diagnostics.run()


@R.add("GET", "/admin/lifecycle", permission="platform.read", codes=["SIL002", "SIL023"])
def lifecycle(req, ctx):
    return req.environ["silas.app"].lifecycle.status()


@R.add("POST", "/admin/lifecycle/recover", permission="platform.admin", codes=["SIL023"])
def recover(req, ctx):
    app = req.environ["silas.app"]
    acts = app.lifecycle.recover_cycle()
    app.audit.record("recovery.manual", actor=_p(req).user_id, tenant_id=_p(req).tenant_id, detail={"actions": acts})
    return acts


@R.add("GET", "/admin/usage", permission="platform.read", codes=["SIL020"])
def usage(req, ctx):
    app = req.environ["silas.app"]
    since = req.q("since", time.time() - 86400 * 7, float)
    return {"summary": app.metering.summary(tenant_id=_p(req).tenant_id, since=since, group_by=req.q("group_by", "metric")),
            "tokens": app.model_monitor.token_usage(tenant_id=_p(req).tenant_id, since=since)}


@R.add("GET", "/admin/maintenance", allow_in_maintenance=True, codes=["SIL024"])
def maint_get(req, ctx):
    return req.environ["silas.app"].maintenance.status()


@R.add("PUT", "/admin/maintenance", permission="platform.admin", allow_in_maintenance=True,
       schema={"message": (str, False, {"max": 300}), "starts_at": (float, False), "ends_at": (float, False)}, codes=["SIL024"])
def maint_on(req, ctx):
    return req.environ["silas.app"].maintenance.enable(actor=_p(req).user_id, message=ctx.body.get("message", ""), starts_at=ctx.body.get("starts_at"), ends_at=ctx.body.get("ends_at"))


@R.add("DELETE", "/admin/maintenance", permission="platform.admin", allow_in_maintenance=True, codes=["SIL024"])
def maint_off(req, ctx):
    return req.environ["silas.app"].maintenance.disable(actor=_p(req).user_id)


@R.add("GET", "/admin/exceptions", permission="platform.read", codes=["SIL022"])
def excs(req, ctx):
    return req.environ["silas.app"].exceptions.list(req.q("status"), req.q("limit", 100, int))


@R.add("PATCH", "/admin/exceptions/<fingerprint>", permission="platform.admin", schema={"status": (str, True, {"choices": ["open", "acknowledged", "resolved", "ignored"]})}, codes=["SIL022"])
def exc_status(req, ctx):
    if not req.environ["silas.app"].exceptions.set_status(req.params["fingerprint"], ctx.body["status"]):
        raise NotFound("exception not found")
    return {"fingerprint": req.params["fingerprint"], "status": ctx.body["status"]}


@R.add("GET", "/admin/tenants", permission="platform.admin", codes=["SIL011"])
def tenants(req, ctx):
    return req.environ["silas.app"].tenants.list()


@R.add("GET", "/admin/users", permission="platform.read", codes=["SIL011"])
def users(req, ctx):
    return req.environ["silas.app"].users.list(_p(req).tenant_id, req.q("role"))


@R.add("POST", "/sessions", schema={"channel": (str, False, {"choices": ["web", "mobile", "portal", "api"], "default": "web"}), "context": (dict, False)}, codes=["SIL009"])
def sess_create(req, ctx):
    return req.environ["silas.app"].sessions.create(_p(req), channel=ctx.body["channel"], context=ctx.body.get("context"))


@R.add("GET", "/sessions", codes=["SIL009"])
def sess_list(req, ctx):
    return req.environ["silas.app"].sessions.list(_p(req))


@R.add("DELETE", "/sessions/<sid>", codes=["SIL009"])
def sess_close(req, ctx):
    req.environ["silas.app"].sessions.close(req.params["sid"], _p(req))
    return {"closed": req.params["sid"]}


@R.add("GET", "/admin/routes", permission="platform.read")
def routes(req, ctx):
    return req.environ["silas.routes"]
