"""REST surface of the ADM microservice (ADM001-ADM030).  Mounted under /api/v1/adm/...

Roles: everyone signed in (``adm.report``) can report a conversation, see who read their reported conversations and read maintenance notices; ``adm.use`` (staff, registrar, admin) reads dashboards, logs,
registers and reports; ``adm.moderate`` (registrar, admin) decides moderation reports, reads reported conversations with a written reason, approves prompts and runs evaluations; ``adm.admin`` (admin) changes
people, roles, models, keys, features, backups, maintenance and configuration.  Key values and secrets are never returned by any route.
"""
from __future__ import annotations

from ..adm.common import require_operator
from ..errors import ValidationError
from .framework import Response, Router

R = Router()
H = lambda req: req.environ["silas.app"].adm
_STR = lambda mx=300, mn=0: (str, False, {"max": mx, "min": mn})
_REASON = (str, True, {"min": 5, "max": 300})
_ANY = (bool, int, float, str, list, dict)


def _op(req, what="this"):
    require_operator(req.environ["silas.app"], req.principal.tenant_id, what)


def _int(req, name, default, lo=0, hi=10**6):
    return max(lo, min(hi, req.q(name, default, int)))


def _t(req):
    return req.principal.tenant_id


def _file(data: bytes, ctype: str, name: str) -> Response:
    return Response(200, raw=data, content_type=ctype, headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ------------------------------------------------------------------ ADM001 overview and ADM012-017 dashboards
@R.add("GET", "/adm/overview", permission="adm.use", feature="adm.dashboards", codes=["ADM001"])
def overview(req, ctx):
    return H(req).dashboards.overview(_t(req))


@R.add("GET", "/adm/usage", permission="adm.use", feature="adm.dashboards", codes=["ADM012"])
def usage(req, ctx):
    return H(req).dashboards.usage(_t(req), _int(req, "days", 7, 1, 90))


@R.add("GET", "/adm/cost", permission="adm.use", feature="adm.dashboards", codes=["ADM013"])
def cost(req, ctx):
    return H(req).dashboards.cost(_t(req), _int(req, "days", 30, 1, 365))


@R.add("GET", "/adm/performance", permission="adm.use", feature="adm.dashboards", codes=["ADM014"])
def performance(req, ctx):
    return H(req).dashboards.performance(_t(req), _int(req, "hours", 24, 1, 336))


@R.add("GET", "/adm/errors", permission="adm.use", feature="adm.dashboards", codes=["ADM015"])
def errors(req, ctx):
    return H(req).dashboards.errors(_t(req), _int(req, "hours", 24, 1, 720))


@R.add("PATCH", "/adm/errors/exceptions/<eid>", permission="adm.admin", feature="adm.dashboards", codes=["ADM015"], schema={"status": (str, True, {"choices": ["open", "acknowledged", "resolved", "ignored"]}), "note": _STR(200)})
def exception_status(req, ctx):
    try:
        eid = int(req.params["eid"])
    except ValueError as exc:
        raise ValidationError("exception id must be a number") from exc
    return H(req).dashboards.set_exception_status(req.principal, eid, ctx.body["status"], ctx.body.get("note", ""))


@R.add("GET", "/adm/health", permission="adm.use", feature="adm.dashboards", codes=["ADM016"])
def health(req, ctx):
    return H(req).dashboards.service_health(_t(req))


@R.add("GET", "/adm/audit", permission="adm.use", feature="adm.dashboards", codes=["ADM017"])
def audit(req, ctx):
    return H(req).dashboards.audit(_t(req), _int(req, "days", 7, 1, 90))


# ------------------------------------------------------------------ ADM003 people
@R.add("GET", "/adm/users", permission="adm.use", feature="adm.users", codes=["ADM003"])
def users(req, ctx):
    return H(req).users.list(req.principal, q=req.q("q"), role=req.q("role"), status=req.q("status"), sort=req.q("sort", "name"), limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/adm/users/stats", permission="adm.use", feature="adm.users", codes=["ADM003"])
def users_stats(req, ctx):
    return H(req).users.stats(_t(req))


@R.add("GET", "/adm/users/dormant", permission="adm.use", feature="adm.users", codes=["ADM003"])
def users_dormant(req, ctx):
    return {"users": H(req).users.dormant(_t(req), _int(req, "days", 90, 7, 730), _int(req, "limit", 100, 1, 500))}


@R.add("POST", "/adm/users", permission="adm.admin", feature="adm.users", codes=["ADM003"],
       schema={"email": (str, True, {"max": 200}), "name": (str, True, {"min": 1, "max": 120}), "role": (str, False, {"default": "student"}), "external_id": _STR(80)})
def user_create(req, ctx):
    b = ctx.body
    return H(req).users.create(req.principal, email=b["email"], name=b["name"], role=b["role"], external_id=b.get("external_id"))


@R.add("GET", "/adm/users/<uid>", permission="adm.use", feature="adm.users", codes=["ADM003"])
def user_get(req, ctx):
    return H(req).users.get(req.principal, req.params["uid"])


@R.add("GET", "/adm/users/<uid>/role-preview", permission="adm.use", feature="adm.users", codes=["ADM004"])
def user_preview(req, ctx):
    return H(req).users.preview_role(req.principal, req.params["uid"], req.q("role", ""))


@R.add("PATCH", "/adm/users/<uid>", permission="adm.admin", feature="adm.users", codes=["ADM003", "ADM004"],
       schema={"name": _STR(120), "email": _STR(200), "role": _STR(30), "status": _STR(30), "reason": _STR(300)})
def user_update(req, ctx):
    b = ctx.body
    return H(req).users.update(req.principal, req.params["uid"], name=b.get("name"), email=b.get("email"), role=b.get("role"), status=b.get("status"), reason=b.get("reason", ""))


@R.add("POST", "/adm/users/bulk", permission="adm.admin", feature="adm.users", codes=["ADM003"],
       schema={"user_ids": (list, True), "action": (str, True, {"choices": ["role", "status"]}), "value": (str, True, {"max": 30}), "reason": _STR(300), "dry_run": (bool, False, {"default": True})})
def user_bulk(req, ctx):
    b = ctx.body
    return H(req).users.bulk(req.principal, b["user_ids"], action=b["action"], value=b["value"], reason=b.get("reason", ""), dry_run=b["dry_run"])


@R.add("POST", "/adm/users/<uid>/notes", permission="adm.admin", feature="adm.users", codes=["ADM003"], schema={"note": (str, True, {"min": 1, "max": 1000})})
def user_note(req, ctx):
    return H(req).users.add_note(req.principal, req.params["uid"], ctx.body["note"])


# ------------------------------------------------------------------ ADM004/005 roles and permissions
@R.add("GET", "/adm/roles", permission="adm.use", feature="adm.roles", codes=["ADM004"])
def roles(req, ctx):
    return H(req).roles.roles(_t(req))


@R.add("GET", "/adm/roles/matrix", permission="adm.use", feature="adm.roles", codes=["ADM004", "ADM005"])
def roles_matrix(req, ctx):
    return H(req).roles.matrix()


@R.add("GET", "/adm/roles/compare", permission="adm.use", feature="adm.roles", codes=["ADM004"])
def roles_compare(req, ctx):
    return H(req).roles.compare(req.q("a", ""), req.q("b", ""))


@R.add("GET", "/adm/permissions", permission="adm.use", feature="adm.roles", codes=["ADM005"])
def permissions(req, ctx):
    return H(req).permissions.catalogue()


@R.add("GET", "/adm/permissions/high-risk", permission="adm.use", feature="adm.roles", codes=["ADM005"])
def permissions_high(req, ctx):
    return H(req).permissions.high_risk_holders(_t(req))


@R.add("GET", "/adm/permissions/<perm>/holders", permission="adm.use", feature="adm.roles", codes=["ADM005"])
def permission_holders(req, ctx):
    return H(req).permissions.who_can(_t(req), req.params["perm"])


# ------------------------------------------------------------------ ADM006-008 models
@R.add("GET", "/adm/providers", permission="adm.use", feature="adm.models", codes=["ADM006"])
def providers(req, ctx):
    return H(req).providers.overview(_t(req), _int(req, "days", 7, 1, 90))


@R.add("PATCH", "/adm/providers/<pid>", permission="adm.admin", feature="adm.models", codes=["ADM006"],
       schema={"name": _STR(80), "base_url": _STR(300), "enabled": (bool, False), "data_policy": _STR(40), "priority": (int, False, {"min": 0, "max": 1000}), "options": (dict, False), "allow_none": (bool, False)})
def provider_update(req, ctx):
    return H(req).providers.update(req.principal, req.params["pid"], **ctx.body)


@R.add("POST", "/adm/providers/<pid>/discover", permission="adm.admin", feature="adm.models", codes=["ADM006"])
def provider_discover(req, ctx):
    return {"models": H(req).providers.discover(req.principal, req.params["pid"])}


@R.add("GET", "/adm/models", permission="adm.use", feature="adm.models", codes=["ADM007"])
def models(req, ctx):
    return H(req).model_config.dashboard(_t(req), _int(req, "days", 7, 1, 90))


@R.add("PATCH", "/adm/models/<mid>", permission="adm.admin", feature="adm.models", codes=["ADM007"],
       schema={"display_name": _STR(120), "context_window": (int, False, {"min": 1}), "max_output": (int, False, {"min": 1}), "cost_in_per_1k": (float, False, {"min": 0}), "cost_out_per_1k": (float, False, {"min": 0}),
               "capabilities": (list, False), "params": (dict, False)})
def model_update(req, ctx):
    return H(req).model_config.update_model(req.principal, req.params["mid"], **ctx.body)


@R.add("PUT", "/adm/models/<mid>/enabled", permission="adm.admin", feature="adm.models", codes=["ADM007"], schema={"enabled": (bool, True)})
def model_toggle(req, ctx):
    return H(req).model_config.set_enabled(req.principal, req.params["mid"], ctx.body["enabled"])


@R.add("GET", "/adm/models/by-name/<name>/versions", permission="adm.use", feature="adm.models", codes=["ADM007"])
def model_versions(req, ctx):
    return {"versions": H(req).model_config.versions(_t(req), req.params["name"])}


@R.add("GET", "/adm/keys", permission="adm.admin", feature="adm.models", codes=["ADM008"])
def keys(req, ctx):
    return H(req).keys.list(_t(req))


@R.add("GET", "/adm/keys/expiring", permission="adm.admin", feature="adm.models", codes=["ADM008"])
def keys_expiring(req, ctx):
    return {"keys": H(req).keys.expiring(_t(req), _int(req, "days", 14, 1, 365))}


@R.add("PUT", "/adm/keys/<pid>", permission="adm.admin", feature="adm.models", codes=["ADM008"], schema={"secret": (str, True, {"min": 8, "max": 4000}), "label": _STR(80), "expires_at": (float, False)})
def key_store(req, ctx):
    b = ctx.body
    return H(req).keys.store(req.principal, req.params["pid"], b["secret"], label=b.get("label", ""), expires_at=b.get("expires_at"))


@R.add("DELETE", "/adm/keys/<pid>", permission="adm.admin", feature="adm.models", codes=["ADM008"])
def key_revoke(req, ctx):
    return H(req).keys.revoke(req.principal, req.params["pid"])


# ------------------------------------------------------------------ ADM009-011 modules and features
@R.add("GET", "/adm/modules", permission="adm.use", feature="adm.modules", codes=["ADM009"])
def modules(req, ctx):
    return {"modules": H(req).modules.modules(_t(req)), "summary": H(req).modules.summary(_t(req))}


@R.add("GET", "/adm/modules/<name>", permission="adm.use", feature="adm.modules", codes=["ADM009", "ADM010"])
def module_get(req, ctx):
    return H(req).modules.module(_t(req), req.params["name"])


@R.add("PUT", "/adm/modules/<name>/enabled", permission="adm.admin", feature="adm.modules", codes=["ADM009", "ADM010", "ADM011"], schema={"enabled": (bool, True), "reason": _REASON})
def module_toggle(req, ctx):
    return H(req).modules.set_module(req.principal, req.params["name"], ctx.body["enabled"], reason=ctx.body["reason"])


@R.add("POST", "/adm/features/<feature>/activate", permission="adm.admin", feature="adm.modules", codes=["ADM010"], schema={"reason": _REASON, "rollout": (float, False, {"min": 0.01, "max": 1, "default": 1.0})})
def feature_activate(req, ctx):
    return H(req).modules.activate(req.principal, req.params["feature"], reason=ctx.body["reason"], rollout=ctx.body["rollout"])


@R.add("POST", "/adm/features/<feature>/deactivate", permission="adm.admin", feature="adm.modules", codes=["ADM011"], schema={"reason": _REASON, "cascade": (bool, False, {"default": False})})
def feature_deactivate(req, ctx):
    return H(req).modules.deactivate(req.principal, req.params["feature"], reason=ctx.body["reason"], cascade=ctx.body["cascade"])


@R.add("GET", "/adm/features/history", permission="adm.use", feature="adm.modules", codes=["ADM010", "ADM011"])
def feature_history(req, ctx):
    return {"history": H(req).modules.history(_t(req), req.q("feature"), _int(req, "limit", 100, 1, 500))}


@R.add("GET", "/adm/features/<feature>/dependents", permission="adm.use", feature="adm.modules", codes=["ADM011"])
def feature_dependents(req, ctx):
    return {"feature": req.params["feature"], "dependents": H(req).modules.dependents(_t(req), req.params["feature"])}


# ------------------------------------------------------------------ ADM018/019 knowledge and documents
@R.add("GET", "/adm/knowledge", permission="adm.use", feature="adm.knowledge", codes=["ADM018"])
def knowledge(req, ctx):
    return H(req).knowledge.dashboard(_t(req))


@R.add("GET", "/adm/documents", permission="adm.use", feature="adm.knowledge", codes=["ADM019"])
def documents(req, ctx):
    return H(req).knowledge.documents(req.principal, state=req.q("state"), doc_type=req.q("type"), classification=req.q("classification"), q=req.q("q"), limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("POST", "/adm/documents/archive", permission="adm.admin", feature="adm.knowledge", codes=["ADM019"], schema={"document_ids": (list, True), "reason": _REASON, "dry_run": (bool, False, {"default": True})})
def documents_archive(req, ctx):
    b = ctx.body
    return H(req).knowledge.bulk_archive(req.principal, b["document_ids"], b["reason"], b["dry_run"])


# ------------------------------------------------------------------ ADM020 moderation
@R.add("POST", "/adm/moderation/reports", permission="adm.report", feature="adm.moderation", codes=["ADM020"],
       schema={"conversation_id": (str, True, {"max": 80}), "message_id": _STR(80), "reason": (str, True, {"min": 5, "max": 500}), "category": (str, False, {"default": "other"})})
def mod_report(req, ctx):
    b = ctx.body
    return H(req).moderation.report(req.principal, b["conversation_id"], message_id=b.get("message_id"), reason=b["reason"], category=b["category"])


@R.add("GET", "/adm/moderation/mine/views", permission="adm.report", feature="adm.moderation", codes=["ADM020"])
def mod_my_views(req, ctx):
    return {"views": H(req).moderation.my_views(req.principal)}


@R.add("GET", "/adm/moderation/queue", permission="adm.moderate", feature="adm.moderation", codes=["ADM020"])
def mod_queue(req, ctx):
    return {"reports": H(req).moderation.queue(_t(req), req.q("status", "open"), req.q("category"), _int(req, "limit", 100, 1, 500))}


@R.add("GET", "/adm/moderation/stats", permission="adm.use", feature="adm.moderation", codes=["ADM020"])
def mod_stats(req, ctx):
    return H(req).moderation.stats(_t(req), _int(req, "days", 30, 1, 365))


@R.add("POST", "/adm/moderation/<mid>/view", permission="adm.moderate", feature="adm.moderation", codes=["ADM020"], schema={"reason": (str, True, {"min": 10, "max": 300})})
def mod_view(req, ctx):
    return H(req).moderation.view(req.principal, req.params["mid"], ctx.body["reason"])


@R.add("POST", "/adm/moderation/<mid>/decision", permission="adm.moderate", feature="adm.moderation", codes=["ADM020"],
       schema={"action": (str, True, {"choices": ["dismiss", "hide_message", "warn_user", "escalate"]}), "note": _STR(500)})
def mod_decide(req, ctx):
    return H(req).moderation.decide(req.principal, req.params["mid"], ctx.body["action"], ctx.body.get("note", ""))


# ------------------------------------------------------------------ ADM021 feedback
@R.add("GET", "/adm/feedback", permission="adm.use", feature="adm.feedback", codes=["ADM021"])
def feedback(req, ctx):
    return H(req).feedback.summary(_t(req), _int(req, "days", 30, 1, 365))


@R.add("GET", "/adm/feedback/queue", permission="adm.moderate", feature="adm.feedback", codes=["ADM021"])
def feedback_queue(req, ctx):
    return {"items": H(req).feedback.review_queue(req.principal, _int(req, "limit", 50, 1, 200))}


@R.add("POST", "/adm/feedback/<fid>/review", permission="adm.moderate", feature="adm.feedback", codes=["ADM021"], schema={"status": (str, False, {"default": "reviewed", "choices": ["reviewed", "actioned", "ignored"]}), "note": _STR(300)})
def feedback_review(req, ctx):
    return H(req).feedback.mark_reviewed(req.principal, req.params["fid"], ctx.body.get("note", ""), ctx.body["status"])


# ------------------------------------------------------------------ ADM022 evaluation
@R.add("GET", "/adm/evaluations", permission="adm.use", feature="adm.evaluation", codes=["ADM022"])
def eval_dashboard(req, ctx):
    return H(req).evaluations.dashboard(_t(req))


@R.add("GET", "/adm/evaluations/suites", permission="adm.use", feature="adm.evaluation", codes=["ADM022"])
def eval_suites(req, ctx):
    return {"suites": H(req).evaluations.suites(_t(req))}


@R.add("GET", "/adm/evaluations/suites/<name>", permission="adm.use", feature="adm.evaluation", codes=["ADM022"])
def eval_suite(req, ctx):
    return H(req).evaluations.suite(_t(req), req.params["name"])


@R.add("PUT", "/adm/evaluations/suites/<name>", permission="adm.moderate", feature="adm.evaluation", codes=["ADM022"], schema={"cases": (list, True), "task": (str, False, {"default": "chat"})})
def eval_suite_save(req, ctx):
    return H(req).evaluations.save_suite(req.principal, req.params["name"], ctx.body["cases"], ctx.body["task"])


@R.add("DELETE", "/adm/evaluations/suites/<name>", permission="adm.moderate", feature="adm.evaluation", codes=["ADM022"])
def eval_suite_delete(req, ctx):
    return H(req).evaluations.delete_suite(req.principal, req.params["name"])


@R.add("POST", "/adm/evaluations/run", permission="adm.moderate", feature="adm.evaluation", codes=["ADM022"], schema={"suite": (str, True), "model_id": (str, True)})
def eval_run(req, ctx):
    return H(req).evaluations.run(req.principal, ctx.body["suite"], ctx.body["model_id"])


@R.add("POST", "/adm/evaluations/compare", permission="adm.moderate", feature="adm.evaluation", codes=["ADM022"], schema={"suite": (str, True), "model_ids": (list, True)})
def eval_compare(req, ctx):
    return H(req).evaluations.compare(req.principal, ctx.body["suite"], ctx.body["model_ids"])


@R.add("GET", "/adm/evaluations/history", permission="adm.use", feature="adm.evaluation", codes=["ADM022"])
def eval_history(req, ctx):
    return {"runs": H(req).evaluations.history(_t(req), suite=req.q("suite"), model_id=req.q("model_id"), limit=_int(req, "limit", 50, 1, 300))}


@R.add("GET", "/adm/evaluations/regressions", permission="adm.use", feature="adm.evaluation", codes=["ADM022"])
def eval_regressions(req, ctx):
    return H(req).evaluations.regressions(_t(req), req.q("suite", ""), req.q("model_id", ""))


@R.add("GET", "/adm/evaluations/gate", permission="adm.use", feature="adm.evaluation", codes=["ADM022"])
def eval_gate(req, ctx):
    return H(req).evaluations.gate(_t(req), req.q("suite", ""), req.q("model_id", ""), req.q("min_score", 0.8, float))


# ------------------------------------------------------------------ ADM023 prompts
@R.add("GET", "/adm/prompts", permission="adm.use", feature="adm.prompts", codes=["ADM023"])
def prompts(req, ctx):
    return {"prompts": H(req).prompts.list(_t(req))}


@R.add("POST", "/adm/prompts", permission="adm.admin", feature="adm.prompts", codes=["ADM023"], schema={"key": (str, True, {"max": 61}), "body": (str, True, {"min": 10, "max": 20000}), "description": _STR(300)})
def prompt_create(req, ctx):
    b = ctx.body
    return H(req).prompts.create(req.principal, b["key"], b["body"], b.get("description", ""))


@R.add("GET", "/adm/prompts/<key>", permission="adm.use", feature="adm.prompts", codes=["ADM023"])
def prompt_get(req, ctx):
    return H(req).prompts.get(_t(req), req.params["key"])


@R.add("POST", "/adm/prompts/<key>/versions", permission="adm.admin", feature="adm.prompts", codes=["ADM023"], schema={"body": (str, True, {"min": 10, "max": 20000}), "note": (str, True, {"min": 5, "max": 300})})
def prompt_version(req, ctx):
    return H(req).prompts.add_version(req.principal, req.params["key"], ctx.body["body"], ctx.body["note"])


@R.add("POST", "/adm/prompts/<key>/approve", permission="adm.moderate", feature="adm.prompts", codes=["ADM023"], schema={"version": (int, False, {"min": 1})})
def prompt_approve(req, ctx):
    return H(req).prompts.approve(req.principal, req.params["key"], ctx.body.get("version"))


@R.add("POST", "/adm/prompts/<key>/rollback", permission="adm.admin", feature="adm.prompts", codes=["ADM023"], schema={"to_version": (int, True, {"min": 1}), "reason": _REASON})
def prompt_rollback(req, ctx):
    return H(req).prompts.rollback(req.principal, req.params["key"], ctx.body["to_version"], ctx.body["reason"])


@R.add("GET", "/adm/prompts/<key>/diff", permission="adm.use", feature="adm.prompts", codes=["ADM023"])
def prompt_diff(req, ctx):
    return H(req).prompts.diff(_t(req), req.params["key"], req.q("a", 1, int), req.q("b", 2, int))


@R.add("POST", "/adm/prompts/<key>/render", permission="adm.use", feature="adm.prompts", codes=["ADM023"], schema={"variables": (dict, False, {"default": {}}), "version": (int, False)})
def prompt_render(req, ctx):
    return {"text": H(req).prompts.render(_t(req), req.params["key"], ctx.body["variables"], version=ctx.body.get("version"))}


# ------------------------------------------------------------------ ADM024 logs
def _sources(req):
    raw = req.q("sources")
    return [s for s in raw.split(",") if s] if raw else None


@R.add("GET", "/adm/logs", permission="adm.use", feature="adm.logs", codes=["ADM024"])
def logs(req, ctx):
    return H(req).logs.search(_t(req), sources=_sources(req), min_level=req.q("level", "info"), q=req.q("q"), actor=req.q("actor"), start=req.q("start", None, float), end=req.q("end", None, float),
                              before=req.q("before", None, float), limit=_int(req, "limit", 100, 1, 500))


@R.add("GET", "/adm/logs/tail", permission="adm.use", feature="adm.logs", codes=["ADM024"])
def logs_tail(req, ctx):
    return H(req).logs.tail(_t(req), req.q("after", 0.0, float), min_level=req.q("level", "warning"), limit=_int(req, "limit", 100, 1, 500))


@R.add("GET", "/adm/logs/stats", permission="adm.use", feature="adm.logs", codes=["ADM024"])
def logs_stats(req, ctx):
    return H(req).logs.stats(_t(req), _int(req, "hours", 24, 1, 336))


@R.add("GET", "/adm/logs/signatures", permission="adm.use", feature="adm.logs", codes=["ADM024"])
def logs_signatures(req, ctx):
    return H(req).logs.signatures(_t(req), _int(req, "hours", 24, 1, 336), req.q("level", "warning"), _int(req, "limit", 20, 1, 100))


@R.add("PUT", "/adm/logs/signatures", permission="adm.admin", feature="adm.logs", codes=["ADM024"], schema={"signature": (str, True, {"max": 140}), "status": (str, True, {"choices": ["acknowledged", "resolved", "ignored"]}), "note": _STR(300)})
def logs_mark(req, ctx):
    return H(req).logs.mark(req.principal, ctx.body["signature"], ctx.body["status"], ctx.body.get("note", ""))


@R.add("GET", "/adm/logs/burst", permission="adm.use", feature="adm.logs", codes=["ADM024"])
def logs_burst(req, ctx):
    return H(req).logs.burst(_t(req), window_min=_int(req, "window_min", 15, 1, 240))


@R.add("GET", "/adm/logs/trace", permission="adm.use", feature="adm.logs", codes=["ADM024"])
def logs_trace(req, ctx):
    return H(req).logs.trace(_t(req), req.q("ref", ""), _int(req, "hours", 72, 1, 720))


@R.add("GET", "/adm/logs/export", permission="adm.admin", feature="adm.logs", codes=["ADM024"])
def logs_export(req, ctx):
    data = H(req).logs.export_csv(req.principal, sources=_sources(req), min_level=req.q("level", "info"), q=req.q("q"), limit=_int(req, "limit", 500, 1, 500))
    return _file(data, "text/csv; charset=utf-8", "spandrel-system-log.csv")


# ------------------------------------------------------------------ ADM025 backups
@R.add("GET", "/adm/backups", permission="adm.use", feature="adm.backups", codes=["ADM025"])
def backups(req, ctx):
    return H(req).backups.inventory(_t(req), req.q("kind"))


@R.add("GET", "/adm/backups/status", permission="adm.use", feature="adm.backups", codes=["ADM025"])
def backups_status(req, ctx):
    return H(req).backups.status(_t(req))


@R.add("GET", "/adm/backups/runs", permission="adm.use", feature="adm.backups", codes=["ADM025"])
def backups_runs(req, ctx):
    return {"runs": H(req).backups.runs(_t(req), _int(req, "limit", 30, 1, 200))}


@R.add("POST", "/adm/backups/run", permission="adm.admin", feature="adm.backups", codes=["ADM025"], schema={"kinds": (list, False), "verify": (bool, False, {"default": True})})
def backups_run(req, ctx):
    return H(req).backups.run(req.principal, ctx.body.get("kinds"), verify=ctx.body["verify"])


@R.add("POST", "/adm/backups/<bid>/verify", permission="adm.admin", feature="adm.backups", codes=["ADM025"])
def backup_verify(req, ctx):
    return H(req).backups.verify(req.principal, req.params["bid"])


@R.add("POST", "/adm/backups/<bid>/drill", permission="adm.admin", feature="adm.backups", codes=["ADM025"])
def backup_drill(req, ctx):
    return H(req).backups.drill(req.principal, req.params["bid"])


@R.add("GET", "/adm/backups/<bid>/runbook", permission="adm.admin", feature="adm.backups", codes=["ADM025"])
def backup_runbook(req, ctx):
    return H(req).backups.runbook(req.principal, req.params["bid"])


@R.add("POST", "/adm/backups/retention", permission="adm.admin", feature="adm.backups", codes=["ADM025"],
       schema={"kind": (str, False, {"default": "database"}), "daily": (int, False, {"min": 1, "max": 60}), "weekly": (int, False, {"min": 0, "max": 52}), "monthly": (int, False, {"min": 0, "max": 120}), "apply": (bool, False, {"default": False})})
def backups_retention(req, ctx):
    b = ctx.body
    return H(req).backups.retention(req.principal, kind=b["kind"], daily=b.get("daily"), weekly=b.get("weekly"), monthly=b.get("monthly"), apply=b["apply"])


# ------------------------------------------------------------------ ADM026 maintenance
@R.add("GET", "/adm/maintenance/notice", permission="adm.report", feature="adm.maintenance", codes=["ADM026"], allow_in_maintenance=True)
def maint_notice(req, ctx):
    return {"current": H(req).maintenance.current(_t(req)), "upcoming": H(req).maintenance.upcoming(_t(req), _int(req, "hours", 72, 1, 720))}


@R.add("GET", "/adm/maintenance", permission="adm.use", feature="adm.maintenance", codes=["ADM026"])
def maint_list(req, ctx):
    return {"windows": H(req).maintenance.list(_t(req), req.q("status"), _int(req, "limit", 50, 1, 200))}


@R.add("GET", "/adm/maintenance/stats", permission="adm.use", feature="adm.maintenance", codes=["ADM026"])
def maint_stats(req, ctx):
    return H(req).maintenance.stats(_t(req), _int(req, "days", 90, 7, 730))


@R.add("GET", "/adm/maintenance/preflight", permission="adm.use", feature="adm.maintenance", codes=["ADM026"])
def maint_preflight(req, ctx):
    return H(req).maintenance.preflight(_t(req))


@R.add("GET", "/adm/maintenance/slots", permission="adm.use", feature="adm.maintenance", codes=["ADM026"])
def maint_slots(req, ctx):
    return H(req).maintenance.suggest_slots(_t(req), duration_min=_int(req, "minutes", 60, 5, 720), within_days=_int(req, "days", 21, 1, 90), count=_int(req, "count", 5, 1, 10), mode=req.q("mode", "full"))


@R.add("POST", "/adm/maintenance", permission="adm.admin", feature="adm.maintenance", codes=["ADM026"],
       schema={"title": (str, True, {"min": 3, "max": 120}), "message": (str, True, {"min": 10, "max": 1000}), "starts_at": (float, True), "ends_at": (float, True), "mode": (str, False, {"default": "full"}), "override_reason": _STR(300)})
def maint_schedule(req, ctx):
    b = ctx.body
    return H(req).maintenance.schedule(req.principal, title=b["title"], message=b["message"], starts_at=b["starts_at"], ends_at=b["ends_at"], mode=b["mode"], override_reason=b.get("override_reason", ""))


@R.add("POST", "/adm/maintenance/emergency", permission="adm.admin", feature="adm.maintenance", codes=["ADM026"], allow_in_maintenance=True,
       schema={"message": (str, True, {"min": 10, "max": 1000}), "expected_minutes": (int, True, {"min": 5, "max": 720}), "reason": (str, True, {"min": 10, "max": 300})})
def maint_emergency(req, ctx):
    b = ctx.body
    return H(req).maintenance.emergency(req.principal, message=b["message"], expected_minutes=b["expected_minutes"], reason=b["reason"])


@R.add("GET", "/adm/maintenance/<mid>", permission="adm.use", feature="adm.maintenance", codes=["ADM026"])
def maint_get(req, ctx):
    return H(req).maintenance.get(_t(req), req.params["mid"])


@R.add("GET", "/adm/maintenance/<mid>/preflight", permission="adm.use", feature="adm.maintenance", codes=["ADM026"])
def maint_window_preflight(req, ctx):
    return H(req).maintenance.preflight(_t(req), req.params["mid"])


@R.add("POST", "/adm/maintenance/<mid>/start", permission="adm.admin", feature="adm.maintenance", codes=["ADM026"], allow_in_maintenance=True, schema={"force": (bool, False, {"default": False})})
def maint_start(req, ctx):
    return H(req).maintenance.start_now(req.principal, req.params["mid"], force=ctx.body["force"])


@R.add("POST", "/adm/maintenance/<mid>/complete", permission="adm.admin", feature="adm.maintenance", codes=["ADM026"], allow_in_maintenance=True)
def maint_complete(req, ctx):
    return H(req).maintenance.complete(req.principal, req.params["mid"])


@R.add("POST", "/adm/maintenance/<mid>/cancel", permission="adm.admin", feature="adm.maintenance", codes=["ADM026"], allow_in_maintenance=True, schema={"reason": _REASON})
def maint_cancel(req, ctx):
    return H(req).maintenance.cancel(req.principal, req.params["mid"], ctx.body["reason"])


@R.add("POST", "/adm/maintenance/<mid>/extend", permission="adm.admin", feature="adm.maintenance", codes=["ADM026"], allow_in_maintenance=True, schema={"minutes": (int, True, {"min": 5, "max": 240}), "reason": _REASON})
def maint_extend(req, ctx):
    return H(req).maintenance.extend(req.principal, req.params["mid"], ctx.body["minutes"], ctx.body["reason"])


# ------------------------------------------------------------------ ADM027/028 registers
def _routes(req):
    return req.environ.get("silas.routes") or []


@R.add("GET", "/adm/register/summary", permission="adm.use", feature="adm.registers", codes=["ADM027"])
def reg_summary(req, ctx):
    return H(req).status.summary(_t(req))


@R.add("GET", "/adm/register/modules", permission="adm.use", feature="adm.registers", codes=["ADM027"])
def reg_modules(req, ctx):
    return {"modules": H(req).status.modules(_t(req))}


@R.add("GET", "/adm/register/features", permission="adm.use", feature="adm.registers", codes=["ADM027"])
def reg_features(req, ctx):
    ui = req.q("ui_required")
    return H(req).status.search(_t(req), q=req.q("q"), status=req.q("status"), module=req.q("module"), service=req.q("service"), ui_required=None if ui is None else ui.lower() in ("1", "true", "yes"),
                                limit=_int(req, "limit", 100, 1, 500), offset=_int(req, "offset", 0))


@R.add("GET", "/adm/register/features/<code>", permission="adm.use", feature="adm.registers", codes=["ADM027"])
def reg_feature(req, ctx):
    return H(req).status.feature(_t(req), req.params["code"], _routes(req))


@R.add("GET", "/adm/register/blockers", permission="adm.use", feature="adm.registers", codes=["ADM027"])
def reg_blockers(req, ctx):
    return H(req).status.blockers(_t(req))


@R.add("GET", "/adm/register/gate", permission="adm.use", feature="adm.registers", codes=["ADM027"])
def reg_gate(req, ctx):
    mods = req.q("modules")
    return H(req).status.release_gate(_t(req), require_modules=[m for m in mods.split(",") if m] if mods else None)


@R.add("GET", "/adm/register/drift", permission="adm.use", feature="adm.registers", codes=["ADM027"])
def reg_drift(req, ctx):
    return H(req).status.drift(_t(req), _routes(req))


@R.add("GET", "/adm/register/export", permission="adm.use", feature="adm.registers", codes=["ADM027"])
def reg_export(req, ctx):
    return _file(H(req).status.export_csv(req.principal, status=req.q("status"), module=req.q("module")), "text/csv; charset=utf-8", "spandrel-feature-register.csv")


@R.add("GET", "/adm/dependencies", permission="adm.use", feature="adm.registers", codes=["ADM028"])
def deps_overview(req, ctx):
    _op(req, "the dependency register")
    return H(req).deps.overview(_t(req))


@R.add("GET", "/adm/dependencies/packages", permission="adm.use", feature="adm.registers", codes=["ADM028"])
def deps_packages(req, ctx):
    _op(req, "the dependency register")
    return H(req).deps.packages()


@R.add("GET", "/adm/dependencies/degradations", permission="adm.use", feature="adm.registers", codes=["ADM028"])
def deps_degradations(req, ctx):
    _op(req, "the dependency register")
    return H(req).deps.degradations()


@R.add("GET", "/adm/dependencies/external", permission="adm.use", feature="adm.registers", codes=["ADM028"])
def deps_external(req, ctx):
    _op(req, "the dependency register")
    return H(req).deps.external(_t(req))


@R.add("GET", "/adm/dependencies/black", permission="adm.use", feature="adm.registers", codes=["ADM028"])
def deps_black(req, ctx):
    _op(req, "the dependency register")
    return H(req).deps.black_status(_t(req), H(req).status)


@R.add("GET", "/adm/dependencies/offline", permission="adm.use", feature="adm.registers", codes=["ADM028"])
def deps_offline(req, ctx):
    _op(req, "the dependency register")
    return H(req).deps.offline(_t(req))


# ------------------------------------------------------------------ ADM002 system configuration
@R.add("GET", "/adm/config/settings", permission="adm.use", feature="adm.config", codes=["ADM002"])
def settings_list(req, ctx):
    sens = req.q("sensitive")
    return H(req).configuration.list(_t(req), area=req.q("area"), q=req.q("q"), changed_only=req.q("changed_only", "0") in ("1", "true"), sensitive=None if sens is None else sens in ("1", "true"),
                                      limit=_int(req, "limit", 200, 1, 500), offset=_int(req, "offset", 0))


@R.add("GET", "/adm/config/settings/problems", permission="adm.use", feature="adm.config", codes=["ADM002"])
def settings_problems(req, ctx):
    return H(req).configuration.problems(_t(req))


@R.add("GET", "/adm/config/settings/recent", permission="adm.use", feature="adm.config", codes=["ADM002"])
def settings_recent(req, ctx):
    return {"changes": H(req).configuration.recent_changes(_t(req), _int(req, "days", 14, 1, 365), _int(req, "limit", 100, 1, 500))}


@R.add("POST", "/adm/config/settings/preview", permission="adm.use", feature="adm.config", codes=["ADM002"], schema={"key": (str, True, {"max": 120}), "value": (_ANY, True)})
def settings_preview(req, ctx):
    return H(req).configuration.preview(_t(req), ctx.body["key"], ctx.body["value"])


@R.add("POST", "/adm/config/settings/batch", permission="adm.admin", feature="adm.config", codes=["ADM002"], schema={"changes": (dict, True), "reason": (str, True, {"min": 8, "max": 300}), "confirm": (bool, False, {"default": False})})
def settings_batch(req, ctx):
    b = ctx.body
    return H(req).configuration.apply_batch(req.principal, b["changes"], b["reason"], confirm=b["confirm"])


@R.add("GET", "/adm/config/settings/<key>", permission="adm.use", feature="adm.config", codes=["ADM002"])
def settings_get(req, ctx):
    return H(req).configuration.get(_t(req), req.params["key"])


@R.add("PUT", "/adm/config/settings/<key>", permission="adm.admin", feature="adm.config", codes=["ADM002"],
       schema={"value": (_ANY, True), "reason": (str, True, {"min": 8, "max": 300}), "confirm": (bool, False, {"default": False}), "force_inconsistent": (bool, False, {"default": False})})
def settings_set(req, ctx):
    b = ctx.body
    return H(req).configuration.set(req.principal, req.params["key"], b["value"], b["reason"], confirm=b["confirm"], force_inconsistent=b["force_inconsistent"])


@R.add("POST", "/adm/config/settings/<key>/reset", permission="adm.admin", feature="adm.config", codes=["ADM002"], schema={"reason": (str, True, {"min": 8, "max": 300}), "confirm": (bool, False, {"default": False})})
def settings_reset(req, ctx):
    return H(req).configuration.reset(req.principal, req.params["key"], ctx.body["reason"], confirm=ctx.body["confirm"])


@R.add("POST", "/adm/config/settings/<key>/rollback", permission="adm.admin", feature="adm.config", codes=["ADM002"],
       schema={"to_version": (int, True, {"min": 1}), "reason": (str, True, {"min": 8, "max": 300}), "confirm": (bool, False, {"default": False})})
def settings_rollback(req, ctx):
    b = ctx.body
    return H(req).configuration.rollback(req.principal, req.params["key"], b["to_version"], b["reason"], confirm=b["confirm"])


@R.add("GET", "/adm/config/settings/<key>/diff", permission="adm.use", feature="adm.config", codes=["ADM002"])
def settings_diff(req, ctx):
    return H(req).configuration.diff(_t(req), req.params["key"], req.q("from", 1, int), req.q("to", 2, int))


# ------------------------------------------------------------------ ADM029 configuration export
@R.add("POST", "/adm/config/export", permission="adm.admin", feature="adm.config", codes=["ADM029"], schema={"sections": (list, False)})
def config_export(req, ctx):
    return H(req).config.build(req.principal, ctx.body.get("sections"))


@R.add("GET", "/adm/config/exports", permission="adm.admin", feature="adm.config", codes=["ADM029"])
def config_exports(req, ctx):
    return {"exports": H(req).config.history(_t(req), _int(req, "limit", 30, 1, 200))}


@R.add("POST", "/adm/config/check", permission="adm.admin", feature="adm.config", codes=["ADM029"], schema={"bundle": (dict, True)})
def config_check(req, ctx):
    return H(req).config.check(ctx.body["bundle"])


@R.add("POST", "/adm/config/diff", permission="adm.admin", feature="adm.config", codes=["ADM029"], schema={"bundle": (dict, True)})
def config_diff(req, ctx):
    return H(req).config.diff(req.principal, ctx.body["bundle"])


@R.add("POST", "/adm/config/import/plan", permission="adm.admin", feature="adm.config", codes=["ADM029"], schema={"bundle": (dict, True), "sections": (list, False)})
def config_plan(req, ctx):
    return H(req).config.plan_import(req.principal, ctx.body["bundle"], ctx.body.get("sections"))


@R.add("POST", "/adm/config/import/apply", permission="adm.admin", feature="adm.config", codes=["ADM029"],
       schema={"bundle": (dict, True), "sections": (list, False), "expected_checksum": (str, True, {"min": 64, "max": 64}), "reason": (str, True, {"min": 10, "max": 300})})
def config_apply(req, ctx):
    b = ctx.body
    return H(req).config.apply_import(req.principal, b["bundle"], sections=b.get("sections"), expected_checksum=b["expected_checksum"], reason=b["reason"])


# ------------------------------------------------------------------ ADM030 reports
@R.add("GET", "/adm/reports", permission="adm.use", feature="adm.reports", codes=["ADM030"])
def reports(req, ctx):
    return {"reports": H(req).reports.list(_t(req), req.q("kind"), _int(req, "limit", 30, 1, 200))}


@R.add("POST", "/adm/reports", permission="adm.use", feature="adm.reports", codes=["ADM030"], schema={"kind": (str, False, {"default": "weekly", "choices": ["weekly", "monthly", "quarterly", "security", "cost"]})})
def report_build(req, ctx):
    return H(req).reports.build(req.principal, ctx.body["kind"])


@R.add("GET", "/adm/reports/compare", permission="adm.use", feature="adm.reports", codes=["ADM030"])
def report_compare(req, ctx):
    return H(req).reports.compare(_t(req), req.q("a", ""), req.q("b", ""))


@R.add("GET", "/adm/reports/trend", permission="adm.use", feature="adm.reports", codes=["ADM030"])
def report_trend(req, ctx):
    return H(req).reports.trend(_t(req), req.q("kind", "weekly"), req.q("metric", "requests"), _int(req, "limit", 12, 2, 60))


@R.add("GET", "/adm/reports/<rid>", permission="adm.use", feature="adm.reports", codes=["ADM030"])
def report_get(req, ctx):
    return H(req).reports.get(_t(req), req.params["rid"])


@R.add("GET", "/adm/reports/<rid>/download", permission="adm.use", feature="adm.reports", codes=["ADM030"])
def report_download(req, ctx):
    data, ctype, name = H(req).reports.render(req.principal, req.params["rid"], req.q("format", "md"))
    return _file(data, ctype, name)
