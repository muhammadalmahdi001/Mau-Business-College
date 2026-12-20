"""REST surface of the INTG microservice (INTG001-INTG025).  Mounted under /api/v1/intg/...

Roles: everyone signed in (``intg.use``) reads their own profile, timetable, notifications and portal record; ``intg.read`` (staff and above) searches profiles and sees integration state; ``intg.sync``
(registrar, admin) runs syncs, forwards support requests and sends notifications; ``intg.admin`` (admin) configures connectors, role mapping and recovery.  Two routes are open to the outside world and
protect themselves: portal sign-in (a signed assertion) and webhook delivery (a signed request).
"""
from __future__ import annotations

from ..errors import ValidationError
from .framework import Response, Router

R = Router()
H = lambda req: req.environ["silas.app"].intg
APP = lambda req: req.environ["silas.app"]
_STR = lambda mx=300, mn=0: (str, False, {"max": mx, "min": mn})
SYNC_NAMES = ("users", "student_profiles", "trainer_profiles", "staff_profiles", "roles", "courses", "programmes", "calendar", "content", "resources", "timetable")
SYNC_CODES = {"users": "INTG004", "student_profiles": "INTG005", "trainer_profiles": "INTG006", "staff_profiles": "INTG007", "roles": "INTG008", "courses": "INTG009", "programmes": "INTG010", "content": "INTG011",
              "resources": "INTG012", "calendar": "INTG013", "timetable": "INTG014"}


def _int(req, name, default, lo=0, hi=10**6):
    return max(lo, min(hi, req.q(name, default, int)))


# ------------------------------------------------------------------ INTG001/002 connectors
@R.add("GET", "/intg/connectors", permission="intg.read", feature="intg.connectors", codes=["INTG001", "INTG002"])
def connectors(req, ctx):
    return {"connectors": H(req).registry.list(req.principal.tenant_id, req.q("kind"))}


@R.add("PUT", "/intg/connectors/<name>", permission="intg.admin", feature="intg.connectors", codes=["INTG001", "INTG002"],
       schema={"kind": (str, True), "base_url": (str, True, {"max": 300}), "auth_type": (str, False, {"default": "bearer"}), "secret": (str, False, {"max": 2000}), "auth_header": _STR(60), "endpoints": (dict, False, {"default": {}}),
               "options": (dict, False, {"default": {}}), "enabled": (bool, False, {"default": True})})
def connector_save(req, ctx):
    b = ctx.body
    return H(req).registry.save(req.principal, req.params["name"], b["kind"], b["base_url"], auth_type=b["auth_type"], secret=b.get("secret"), auth_header=b.get("auth_header"), endpoints=b["endpoints"], options=b["options"], enabled=b["enabled"])


@R.add("GET", "/intg/connectors/<name>", permission="intg.read", feature="intg.connectors", codes=["INTG001", "INTG002"])
def connector_get(req, ctx):
    return H(req).registry.describe(req.principal.tenant_id, req.params["name"])


@R.add("DELETE", "/intg/connectors/<name>", permission="intg.admin", feature="intg.connectors", codes=["INTG001", "INTG002"])
def connector_delete(req, ctx):
    return H(req).registry.delete(req.principal, req.params["name"])


@R.add("POST", "/intg/connectors/<name>/test", permission="intg.admin", feature="intg.connectors", codes=["INTG001", "INTG002", "INTG020"])
def connector_test(req, ctx):
    return H(req).health.check(req.principal.tenant_id, req.params["name"])


@R.add("POST", "/intg/signing/sign", permission="intg.admin", feature="intg.connectors", codes=["INTG021"], schema={"connector": (str, True), "method": (str, False, {"default": "POST"}), "path": (str, True, {"max": 300}), "body": (str, False, {"default": ""})})
def sign_test(req, ctx):
    b = ctx.body
    return {"headers": H(req).signing.sign_for_connector(req.principal.tenant_id, b["connector"], b["method"], b["path"], b["body"].encode())}


# ------------------------------------------------------------------ INTG003 SSO and role mapping
@R.add("POST", "/intg/sso/login", auth=False, codes=["INTG003"])
def sso_login(req, ctx):
    b = req.json()
    if not isinstance(b, dict) or not isinstance(b.get("assertion"), str) or len(b["assertion"]) > 8000:
        raise ValidationError("assertion is required")
    return H(req).sso.login(b["assertion"], ip=req.environ.get("REMOTE_ADDR", ""))


@R.add("POST", "/intg/sso/logout", permission="intg.sync", feature="intg.sso", codes=["INTG003"], schema={"portal_sub": _STR(120), "user_id": _STR(80)})
def sso_logout(req, ctx):
    return H(req).sso.logout(req.principal.tenant_id, portal_sub=ctx.body.get("portal_sub"), user_id=ctx.body.get("user_id"), actor=req.principal.user_id)


@R.add("GET", "/intg/sso/sessions", permission="intg.read", feature="intg.sso", codes=["INTG003"])
def sso_sessions(req, ctx):
    return {"sessions": H(req).sso.sessions(req.principal.tenant_id, user_id=req.q("user_id"), active_only=req.q("all") != "1", limit=_int(req, "limit", 100, 1, 500))}


@R.add("GET", "/intg/role-map", permission="intg.read", feature="intg.roles", codes=["INTG003", "INTG008"])
def role_map(req, ctx):
    return {"mappings": H(req).sso.role_map(req.principal.tenant_id)}


@R.add("PUT", "/intg/role-map/<portal_role>", permission="intg.admin", feature="intg.roles", codes=["INTG003", "INTG008"], schema={"silas_role": (str, True), "custom_role": _STR(40), "enabled": (bool, False, {"default": True})})
def role_map_set(req, ctx):
    return {"mappings": H(req).sso.role_map_set(req.principal, req.params["portal_role"], ctx.body["silas_role"], ctx.body.get("custom_role"), ctx.body["enabled"])}


# ------------------------------------------------------------------ INTG004-014 syncs
@R.add("POST", "/intg/sync/<name>/run", permission="intg.sync", feature="intg.sync", codes=list(SYNC_CODES.values()),
       schema={"connector": _STR(41), "dry_run": (bool, False, {"default": True}), "full": (bool, False, {"default": False}), "limit": (int, False, {"min": 1, "max": 100000}), "confirm_large": (bool, False, {"default": False})})
def sync_run(req, ctx):
    name = req.params["name"]
    if name not in SYNC_NAMES:
        raise ValidationError(f"sync must be one of {list(SYNC_NAMES)}")
    b = ctx.body
    return H(req).engines[name].run(req.principal, connector=b.get("connector"), dry_run=b["dry_run"], full=b["full"], limit=b.get("limit"), confirm_large=b["confirm_large"])


@R.add("POST", "/intg/sync/<name>/reset-cursor", permission="intg.admin", feature="intg.sync", codes=list(SYNC_CODES.values()))
def sync_reset(req, ctx):
    name = req.params["name"]
    if name not in SYNC_NAMES:
        raise ValidationError(f"sync must be one of {list(SYNC_NAMES)}")
    return H(req).engines[name].reset_cursor(req.principal.tenant_id)


@R.add("GET", "/intg/sync/runs", permission="intg.read", feature="intg.sync", codes=["INTG004"])
def sync_runs(req, ctx):
    return {"runs": H(req).control.runs(req.principal.tenant_id, req.q("sync"), _int(req, "limit", 30, 1, 200))}


@R.add("GET", "/intg/sync/status", permission="intg.read", feature="intg.sync", codes=["INTG004"])
def sync_status(req, ctx):
    return {"syncs": H(req).control.status(req.principal.tenant_id), "supported": list(SYNC_NAMES)}


@R.add("GET", "/intg/role-changes", permission="intg.read", feature="intg.roles", codes=["INTG008"])
def role_changes(req, ctx):
    b = req.q("blocked")
    return {"changes": H(req).role_sync.changes(req.principal.tenant_id, blocked=None if b is None else b == "1")}


# ------------------------------------------------------------------ INTG005-007 profiles
@R.add("GET", "/intg/me/profile", permission="intg.use", feature="intg.profiles", codes=["INTG005", "INTG006", "INTG007"])
def my_profile(req, ctx):
    return H(req).profiles.mine(req.principal)


@R.add("GET", "/intg/profiles", permission="intg.read", feature="intg.profiles", codes=["INTG005", "INTG006", "INTG007"])
def profiles(req, ctx):
    return H(req).profiles.search(req.principal, kind=req.q("kind"), q=req.q("q"), status=req.q("status"), limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/intg/profiles/stats", permission="intg.read", feature="intg.profiles", codes=["INTG005", "INTG006", "INTG007"])
def profile_stats(req, ctx):
    return H(req).profiles.stats(req.principal.tenant_id)


@R.add("GET", "/intg/users/<uid>/profile", permission="intg.use", feature="intg.profiles", codes=["INTG005", "INTG006", "INTG007"])
def user_profile(req, ctx):
    return H(req).profiles.get(req.principal, req.params["uid"])


# ------------------------------------------------------------------ INTG012 resources, INTG014 timetable
@R.add("GET", "/intg/resources", permission="intg.use", feature="intg.resources", codes=["INTG012"])
def resources(req, ctx):
    return H(req).resources.search(req.principal, q=req.q("q"), course=req.q("course"), kind=req.q("kind"), limit=_int(req, "limit", 30, 1, 100))


@R.add("GET", "/intg/me/timetable", permission="intg.use", feature="intg.timetable", codes=["INTG014"])
def my_timetable(req, ctx):
    return H(req).timetable.mine(req.principal)


@R.add("GET", "/intg/me/next-class", permission="intg.use", feature="intg.timetable", codes=["INTG014"])
def my_next(req, ctx):
    return H(req).timetable.next_class(req.principal)


@R.add("GET", "/intg/timetable", permission="intg.use", feature="intg.timetable", codes=["INTG014"])
def timetable(req, ctx):
    d = req.q("day")
    return {"entries": H(req).timetable.entries(req.principal.tenant_id, group=req.q("group"), programme=req.q("programme"), course=req.q("course"), venue=req.q("venue"), trainer=req.q("trainer"), day=int(d) if d is not None else None)}


@R.add("GET", "/intg/timetable/conflicts", permission="intg.read", feature="intg.timetable", codes=["INTG014"])
def timetable_conflicts(req, ctx):
    return H(req).timetable.conflicts(req.principal.tenant_id)


@R.add("GET", "/intg/timetable/free-venues", permission="intg.read", feature="intg.timetable", codes=["INTG014"])
def free_venues(req, ctx):
    return H(req).timetable.free_venues(req.principal.tenant_id, _int(req, "day", 0, 0, 6), req.q("start", "08:00"), req.q("end", "10:00"))


@R.add("GET", "/intg/timetable.ics", permission="intg.use", feature="intg.timetable", codes=["INTG014"])
def timetable_ics(req, ctx):
    return Response(200, raw=H(req).timetable.ical(req.principal.tenant_id, group=req.q("group"), trainer=req.q("trainer")).encode(), content_type="text/calendar; charset=utf-8")


# ------------------------------------------------------------------ INTG015 support, INTG016 records
@R.add("POST", "/intg/support/forward", permission="intg.sync", feature="intg.support", codes=["INTG015"], schema={"request_id": (str, True, {"max": 80}), "connector": _STR(41), "override_reason": _STR(300)})
def support_forward(req, ctx):
    b = ctx.body
    return H(req).support.forward(req.principal, b["request_id"], connector=b.get("connector"), override_reason=b.get("override_reason", ""))


@R.add("POST", "/intg/support/pull", permission="intg.sync", feature="intg.support", codes=["INTG015"])
def support_pull(req, ctx):
    return H(req).support.pull_status(req.principal)


@R.add("GET", "/intg/support/links", permission="intg.read", feature="intg.support", codes=["INTG015"])
def support_links(req, ctx):
    return {"links": H(req).support.links(req.principal.tenant_id)}


@R.add("GET", "/intg/me/records/<kind>", permission="intg.use", feature="intg.records", codes=["INTG016"])
def my_record(req, ctx):
    return H(req).student_records.my(req.principal, req.params["kind"])


@R.add("GET", "/intg/users/<uid>/records/<kind>", permission="intg.sync", feature="intg.records", codes=["INTG016"])
def user_record(req, ctx):
    return H(req).student_records.for_user(req.principal, req.params["uid"], req.params["kind"], req.q("reason", ""))


@R.add("DELETE", "/intg/me/records/cache", permission="intg.use", feature="intg.records", codes=["INTG016"])
def record_cache_clear(req, ctx):
    return H(req).student_records.clear_cache(req.principal, req.q("user_id"))


@R.add("POST", "/intg/me/records/ask", permission="intg.use", feature="intg.records", codes=["INTG016"], schema={"question": (str, True, {"min": 3, "max": 500})})
def record_ask(req, ctx):
    ans = H(req).student_records.answer_for(req.principal, ctx.body["question"])
    return ans or {"answered": False, "reason": "not_a_record_question"}


# ------------------------------------------------------------------ INTG017 notifications
@R.add("GET", "/intg/me/notifications", permission="intg.use", feature="intg.notifications", codes=["INTG017"])
def my_notifications(req, ctx):
    return H(req).notify.inbox(req.principal, unread_only=req.q("unread") == "1", limit=_int(req, "limit", 50, 1, 200))


@R.add("POST", "/intg/me/notifications/<nid>/read", permission="intg.use", feature="intg.notifications", codes=["INTG017"])
def notification_read(req, ctx):
    return H(req).notify.mark_read(req.principal, req.params["nid"])


@R.add("POST", "/intg/notifications/send", permission="intg.sync", feature="intg.notifications", codes=["INTG017"],
       schema={"user_id": (str, True), "channel": (str, False, {"default": "in_app"}), "subject": _STR(200), "body": _STR(2000), "template": _STR(40), "variables": (dict, False, {"default": {}}), "dedupe_key": _STR(120), "urgent": (bool, False, {"default": False})})
def notify_send(req, ctx):
    b = ctx.body
    return H(req).notify.send(req.principal.tenant_id, b["user_id"], b["channel"], subject=b.get("subject", ""), body=b.get("body", ""), template=b.get("template"), variables=b["variables"], dedupe_key=b.get("dedupe_key"), urgent=b["urgent"], actor=req.principal.user_id)


@R.add("POST", "/intg/notifications/bulk", permission="intg.sync", feature="intg.notifications", codes=["INTG017"],
       schema={"role": _STR(20), "programme": _STR(40), "user_ids": (list, False), "channel": (str, False, {"default": "in_app"}), "subject": _STR(200), "body": _STR(2000), "template": _STR(40), "variables": (dict, False, {"default": {}}), "dedupe_key": _STR(120)})
def notify_bulk(req, ctx):
    b = ctx.body
    return H(req).notify.bulk(req.principal, role=b.get("role"), programme=b.get("programme"), user_ids=b.get("user_ids"), channel=b["channel"], template=b.get("template"), variables=b["variables"], subject=b.get("subject", ""), body=b.get("body", ""), dedupe_key=b.get("dedupe_key"))


@R.add("GET", "/intg/notifications/stats", permission="intg.read", feature="intg.notifications", codes=["INTG017"])
def notify_stats(req, ctx):
    return H(req).notify.stats(req.principal.tenant_id, _int(req, "days", 30, 1, 365))


# ------------------------------------------------------------------ INTG018/019 reports
@R.add("POST", "/intg/reports/build", permission="intg.read", feature="intg.reporting", codes=["INTG018", "INTG019"], schema={"kind": (str, True), "period": (str, False, {"default": "week"}), "persist": (bool, False, {"default": True})})
def report_build(req, ctx):
    b = ctx.body
    return H(req).reporting.build(req.principal, req.principal.tenant_id, b["kind"], b["period"], persist=b["persist"])


@R.add("GET", "/intg/reports", permission="intg.read", feature="intg.reporting", codes=["INTG018", "INTG019"])
def reports(req, ctx):
    return {"reports": H(req).reporting.list(req.principal.tenant_id, req.q("kind"))}


@R.add("GET", "/intg/reports/<rid>", permission="intg.read", feature="intg.reporting", codes=["INTG018", "INTG019"])
def report_get(req, ctx):
    return H(req).reporting.get(req.principal.tenant_id, req.params["rid"])


@R.add("POST", "/intg/reports/<rid>/push", permission="intg.sync", feature="intg.reporting", codes=["INTG018", "INTG019"], schema={"connector": _STR(41)})
def report_push(req, ctx):
    return H(req).reporting.push(req.principal, req.params["rid"], ctx.body.get("connector"))


# ------------------------------------------------------------------ INTG020 health, INTG022 versions
@R.add("GET", "/intg/health", permission="intg.read", feature="intg.health", codes=["INTG020"])
def health_summary(req, ctx):
    return H(req).health.summary(req.principal.tenant_id)


@R.add("POST", "/intg/health/check", permission="intg.sync", feature="intg.health", codes=["INTG020"])
def health_check(req, ctx):
    return H(req).health.check_all(req.principal.tenant_id)


@R.add("GET", "/intg/health/<name>/history", permission="intg.read", feature="intg.health", codes=["INTG020"])
def health_history(req, ctx):
    return {"history": H(req).health.history(req.principal.tenant_id, req.params["name"], _int(req, "hours", 24, 1, 720))}


@R.add("GET", "/intg/versions", permission="intg.use", feature="intg.versions", codes=["INTG022"])
def versions(req, ctx):
    return H(req).versions.registry()


@R.add("GET", "/intg/versions/usage", permission="intg.read", feature="intg.versions", codes=["INTG022"])
def versions_usage(req, ctx):
    return H(req).versions.usage(req.principal.tenant_id, _int(req, "days", 30, 1, 365))


# ------------------------------------------------------------------ INTG023 webhooks
@R.add("POST", "/intg/webhooks/<connector>", auth=False, codes=["INTG023", "INTG021"])
def webhook_receive(req, ctx):
    app = APP(req)
    return app.intg.webhooks.receive(app.settings.default_tenant, req.params["connector"], dict(req.headers), req.body_raw, path=req.environ.get("PATH_INFO", req.path))


@R.add("GET", "/intg/webhooks", permission="intg.read", feature="intg.webhooks", codes=["INTG023"])
def webhook_list(req, ctx):
    return {"webhooks": H(req).webhooks.list(req.principal.tenant_id, status=req.q("status"), source=req.q("source"), limit=_int(req, "limit", 100, 1, 500))}


@R.add("GET", "/intg/webhooks/stats", permission="intg.read", feature="intg.webhooks", codes=["INTG023"])
def webhook_stats(req, ctx):
    return H(req).webhooks.stats(req.principal.tenant_id, _int(req, "hours", 24, 1, 720))


@R.add("POST", "/intg/webhooks/<wid>/replay", permission="intg.admin", feature="intg.webhooks", codes=["INTG023"])
def webhook_replay(req, ctx):
    return H(req).webhooks.replay(req.principal, req.params["wid"])


# ------------------------------------------------------------------ INTG024 outbox and recovery
@R.add("GET", "/intg/outbox", permission="intg.read", feature="intg.outbox", codes=["INTG024"])
def outbox_list(req, ctx):
    return {"items": H(req).outbox.list(req.principal.tenant_id, status=req.q("status"), connector=req.q("connector"), limit=_int(req, "limit", 100, 1, 500))}


@R.add("GET", "/intg/outbox/stats", permission="intg.read", feature="intg.outbox", codes=["INTG024"])
def outbox_stats(req, ctx):
    return H(req).outbox.stats(req.principal.tenant_id)


@R.add("GET", "/intg/degraded", permission="intg.use", feature="intg.outbox", codes=["INTG024"])
def degraded(req, ctx):
    return H(req).outbox.degraded(req.principal.tenant_id)


@R.add("POST", "/intg/outbox/process", permission="intg.sync", feature="intg.outbox", codes=["INTG024"])
def outbox_process(req, ctx):
    return H(req).outbox.process(req.principal.tenant_id, limit=_int(req, "limit", 50, 1, 500))


@R.add("POST", "/intg/outbox/retry-dead", permission="intg.admin", feature="intg.outbox", codes=["INTG024"], schema={"connector": _STR(41)})
def outbox_retry_dead(req, ctx):
    return H(req).outbox.retry_dead(req.principal, ctx.body.get("connector"))


@R.add("POST", "/intg/outbox/recover", permission="intg.admin", feature="intg.outbox", codes=["INTG024"])
def outbox_recover(req, ctx):
    return H(req).outbox.recover(req.principal.tenant_id)


@R.add("GET", "/intg/outbox/<oid>", permission="intg.read", feature="intg.outbox", codes=["INTG024"])
def outbox_get(req, ctx):
    return H(req).outbox.get(req.principal.tenant_id, req.params["oid"])


@R.add("POST", "/intg/outbox/<oid>/retry", permission="intg.admin", feature="intg.outbox", codes=["INTG024"])
def outbox_retry(req, ctx):
    return H(req).outbox.retry(req.principal, req.params["oid"])


@R.add("POST", "/intg/outbox/<oid>/discard", permission="intg.admin", feature="intg.outbox", codes=["INTG024"], schema={"reason": (str, True, {"min": 5, "max": 200})})
def outbox_discard(req, ctx):
    return H(req).outbox.discard(req.principal, req.params["oid"], ctx.body["reason"])


# ------------------------------------------------------------------ INTG025 cross-system audit
@R.add("GET", "/intg/audit", permission="intg.read", feature="intg.audit", codes=["INTG025"])
def audit_search(req, ctx):
    ok = req.q("ok")
    return {"entries": H(req).audit.search(req.principal.tenant_id, system=req.q("system"), direction=req.q("direction"), ok=None if ok is None else ok == "1", correlation_id=req.q("correlation_id"), limit=_int(req, "limit", 100, 1, 1000))}


@R.add("GET", "/intg/audit/trace/<cid>", permission="intg.read", feature="intg.audit", codes=["INTG025"])
def audit_trace(req, ctx):
    return H(req).audit.trace(req.principal.tenant_id, req.params["cid"])


@R.add("GET", "/intg/audit/verify", permission="intg.read", feature="intg.audit", codes=["INTG025"])
def audit_verify(req, ctx):
    return H(req).audit.verify(req.principal.tenant_id)


@R.add("GET", "/intg/audit/stats", permission="intg.read", feature="intg.audit", codes=["INTG025"])
def audit_stats(req, ctx):
    return H(req).audit.stats(req.principal.tenant_id, _int(req, "hours", 24, 1, 720))


@R.add("GET", "/intg/audit/export.csv", permission="intg.admin", feature="intg.audit", codes=["INTG025"])
def audit_export(req, ctx):
    return Response(200, raw=H(req).audit.export_csv(req.principal.tenant_id, system=req.q("system"), limit=_int(req, "limit", 1000, 1, 1000)), content_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="silas-integration-audit.csv"'})
