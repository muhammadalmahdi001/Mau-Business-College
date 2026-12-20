"""REST surface of the SEC microservice (SEC001-SEC030).  Mounted under /api/v1/sec/...

Roles: everyone with ``sec.use`` manages their own consents, policy acceptances, prompt history and erasure requests, may report an incident and may run the detectors on their own text;
``sec.officer`` (registrar, admin) runs the security programme: roles, classification, retention, incidents, governance, oversight, compliance; ``sec.audit`` reads the audit log and alerts;
``sec.admin`` (admin) holds keys, secrets, service accounts, backups and the isolation test.  Secret values are never returned by any route.
"""
from __future__ import annotations

import base64
import time

from ..errors import ValidationError
from .framework import Response, Router

R = Router()
S = lambda req: req.environ["silas.app"].sec
APP = lambda req: req.environ["silas.app"]
_STR = lambda mx=300, mn=0: (str, False, {"max": mx, "min": mn})


def _int(req, name, default, lo=0, hi=10**6):
    return max(lo, min(hi, req.q(name, default, int)))


def _since(req, days_default=None):
    d = req.q("days", days_default, int) if days_default or req.q("days") else None
    return time.time() - d * 86400 if d else None


# ------------------------------------------------------------------ overview
@R.add("GET", "/sec/overview", permission="sec.officer", feature="sec.audit", codes=["SEC016", "SEC017", "SEC029"])
def overview(req, ctx):
    s, t = S(req), req.principal.tenant_id
    return {"alerts": s.monitor.dashboard(t), "authentication": s.authn.posture(t), "incidents": s.incidents.stats(t), "governance": s.governance.summary(t), "oversight": s.oversight.stats(t),
            "secrets_due": s.vault.due(t), "retention": s.retention.plan(t)["total_rows"], "backups": s.backups.list(limit=3), "audit_chain": s.audit.verify()}


# ------------------------------------------------------------------ SEC001 authentication
@R.add("POST", "/sec/token", auth=False, codes=["SEC001"])
def service_token(req, ctx):
    b = req.json()
    if not isinstance(b, dict) or not b.get("client_id") or not b.get("client_secret"):
        raise ValidationError("client_id and client_secret are required")
    return APP(req).sec.authn.service_token(str(b["client_id"]), str(b["client_secret"]), ip=req.environ.get("REMOTE_ADDR", ""), ttl_s=int(b.get("ttl_s", 900)))


@R.add("POST", "/sec/tokens/revoke", permission="sec.use", feature="sec.authn", codes=["SEC001"], schema={"token": (str, True, {"max": 4000}), "reason": _STR(200)})
def token_revoke(req, ctx):
    return S(req).authn.revoke_token(req.principal, ctx.body["token"], ctx.body.get("reason", ""))


@R.add("POST", "/sec/users/<uid>/end-sessions", permission="sec.officer", feature="sec.authn", codes=["SEC001"], schema={"reason": _STR(200)})
def end_sessions(req, ctx):
    return S(req).authn.revoke_user(req.principal.tenant_id, req.params["uid"], actor=req.principal.user_id, reason=ctx.body.get("reason", ""))


@R.add("POST", "/sec/users/<uid>/unlock", permission="sec.officer", feature="sec.authn", codes=["SEC001"])
def unlock(req, ctx):
    return S(req).authn.unlock(req.principal.tenant_id, req.params["uid"], req.principal.user_id)


@R.add("GET", "/sec/auth/attempts", permission="sec.audit", feature="sec.authn", codes=["SEC001"])
def attempts(req, ctx):
    return S(req).authn.attempts(req.principal.tenant_id, subject=req.q("subject"), hours=_int(req, "hours", 24, 1, 720))


@R.add("GET", "/sec/auth/posture", permission="sec.officer", feature="sec.authn", codes=["SEC001"])
def posture(req, ctx):
    return S(req).authn.posture(req.principal.tenant_id)


@R.add("GET", "/sec/service-accounts", permission="sec.admin", feature="sec.authn", codes=["SEC001"])
def sa_list(req, ctx):
    return {"accounts": S(req).authn.service_accounts(req.principal.tenant_id)}


@R.add("POST", "/sec/service-accounts", permission="sec.admin", feature="sec.authn", codes=["SEC001"],
       schema={"name": (str, True, {"min": 2, "max": 80}), "role": (str, False, {"default": "staff"}), "scopes": (list, False, {"default": []}), "ip_allow": (list, False, {"default": []}), "expires_days": (int, False, {"default": 365, "min": 1, "max": 3650})})
def sa_create(req, ctx):
    b = ctx.body
    return S(req).authn.create_service_account(req.principal, b["name"], role=b["role"], scopes=b["scopes"], ip_allow=b["ip_allow"], expires_days=b["expires_days"])


@R.add("POST", "/sec/service-accounts/<sid>/rotate", permission="sec.admin", feature="sec.authn", codes=["SEC001"])
def sa_rotate(req, ctx):
    return S(req).authn.rotate_service_secret(req.principal, req.params["sid"])


@R.add("DELETE", "/sec/service-accounts/<sid>", permission="sec.admin", feature="sec.authn", codes=["SEC001"])
def sa_revoke(req, ctx):
    return S(req).authn.revoke_service_account(req.principal, req.params["sid"])


# ------------------------------------------------------------------ SEC002/003 roles and permissions
@R.add("GET", "/sec/permissions", permission="sec.officer", feature="sec.rbac", codes=["SEC002", "SEC003"])
def permissions(req, ctx):
    return S(req).rbac.catalogue()


@R.add("GET", "/sec/roles", permission="sec.officer", feature="sec.rbac", codes=["SEC002"])
def roles(req, ctx):
    return {"roles": S(req).rbac.roles(req.principal.tenant_id)}


@R.add("POST", "/sec/roles", permission="sec.officer", feature="sec.rbac", codes=["SEC002"],
       schema={"name": (str, True, {"min": 2, "max": 40}), "base_role": (str, True), "description": _STR(300), "grants": (list, False, {"default": []}), "denies": (list, False, {"default": []})})
def role_create(req, ctx):
    b = ctx.body
    return S(req).rbac.create_role(req.principal, b["name"], b["base_role"], description=b.get("description", ""), grants=b["grants"], denies=b["denies"])


@R.add("PUT", "/sec/roles/<name>", permission="sec.officer", feature="sec.rbac", codes=["SEC002"], schema={"grants": (list, False), "denies": (list, False), "description": _STR(300)})
def role_update(req, ctx):
    return S(req).rbac.update_role(req.principal, req.params["name"], grants=ctx.body.get("grants"), denies=ctx.body.get("denies"), description=ctx.body.get("description"))


@R.add("DELETE", "/sec/roles/<name>", permission="sec.officer", feature="sec.rbac", codes=["SEC002"])
def role_retire(req, ctx):
    return S(req).rbac.retire_role(req.principal, req.params["name"])


@R.add("POST", "/sec/assignments", permission="sec.officer", feature="sec.rbac", codes=["SEC003"],
       schema={"user_id": (str, True), "role_name": _STR(40), "grants": (list, False, {"default": []}), "denies": (list, False, {"default": []}), "reason": (str, True, {"min": 5, "max": 300}), "expires_at": (float, False)})
def assign(req, ctx):
    b = ctx.body
    return S(req).rbac.assign(req.principal, b["user_id"], role_name=b.get("role_name"), grants=b["grants"], denies=b["denies"], reason=b["reason"], expires_at=b.get("expires_at"))


@R.add("GET", "/sec/assignments", permission="sec.officer", feature="sec.rbac", codes=["SEC003"])
def assignments(req, ctx):
    return {"assignments": S(req).rbac.assignments(req.principal.tenant_id, req.q("user_id"), include_inactive=req.q("all") == "1")}


@R.add("DELETE", "/sec/assignments/<aid>", permission="sec.officer", feature="sec.rbac", codes=["SEC003"])
def assignment_revoke(req, ctx):
    return S(req).rbac.revoke_assignment(req.principal, req.params["aid"])


@R.add("GET", "/sec/users/<uid>/access", permission="sec.officer", feature="sec.rbac", codes=["SEC003"])
def user_access(req, ctx):
    return S(req).rbac.effective(req.principal.tenant_id, req.params["uid"])


@R.add("GET", "/sec/users/<uid>/access/explain", permission="sec.officer", feature="sec.rbac", codes=["SEC003"])
def user_explain(req, ctx):
    return S(req).rbac.explain(req.principal.tenant_id, req.params["uid"], req.q("permission", ""))


@R.add("GET", "/sec/me/access", permission="sec.use", feature="sec.rbac", codes=["SEC003"])
def my_access(req, ctx):
    return S(req).rbac.effective(req.principal.tenant_id, req.principal.user_id)


@R.add("GET", "/sec/sod", permission="sec.officer", feature="sec.rbac", codes=["SEC003"])
def sod_list(req, ctx):
    return {"rules": S(req).rbac.sod_rules(req.principal.tenant_id)}


@R.add("POST", "/sec/sod", permission="sec.officer", feature="sec.rbac", codes=["SEC003"], schema={"name": (str, True, {"max": 80}), "perm_a": (str, True), "perm_b": (str, True), "description": _STR(300)})
def sod_add(req, ctx):
    b = ctx.body
    return S(req).rbac.add_sod(req.principal, b["name"], b["perm_a"], b["perm_b"], b.get("description", ""))


@R.add("DELETE", "/sec/sod/<sid>", permission="sec.officer", feature="sec.rbac", codes=["SEC003"])
def sod_delete(req, ctx):
    return S(req).rbac.delete_sod(req.principal, req.params["sid"])


@R.add("GET", "/sec/sod/conflicts", permission="sec.officer", feature="sec.rbac", codes=["SEC003"])
def sod_conflicts(req, ctx):
    return {"conflicts": S(req).rbac.sod_conflicts(req.principal.tenant_id)}


@R.add("GET", "/sec/access-review", permission="sec.officer", feature="sec.rbac", codes=["SEC003"])
def access_review(req, ctx):
    return S(req).rbac.review(req.principal.tenant_id)


# ------------------------------------------------------------------ SEC004/005/028 isolation
@R.add("GET", "/sec/isolation/visible", permission="sec.use", feature="sec.isolation", codes=["SEC004", "SEC005"])
def iso_visible(req, ctx):
    return S(req).access.visible_tables(req.principal)


@R.add("GET", "/sec/isolation/coverage", permission="sec.officer", feature="sec.isolation", codes=["SEC004"])
def iso_coverage(req, ctx):
    return S(req).access.coverage()


@R.add("GET", "/sec/isolation/staff-exposure", permission="sec.officer", feature="sec.isolation", codes=["SEC005"])
def iso_staff(req, ctx):
    return S(req).access.staff_exposure(req.principal.tenant_id)


@R.add("POST", "/sec/isolation/test", permission="sec.admin", feature="sec.isolation", codes=["SEC028"])
def iso_test(req, ctx):
    from ..core.db import now
    from ..core.util import jdumps, new_id
    res = S(req).tenant_tests.run()
    APP(req).db.insert("sec_test_runs", {"id": new_id("str"), "tenant_id": req.principal.tenant_id, "suite": "tenant-isolation", "passed": res["passed"], "failed": res["failed"], "total": res["total"], "results": jdumps(res["probes"]),
                                         "ran_by": req.principal.user_id, "ran_at": now(), "duration_ms": res["duration_ms"]})
    APP(req).audit.record("sec.isolation.test", actor=req.principal.user_id, tenant_id=req.principal.tenant_id, outcome="ok" if res["ok"] else "failed", detail={"passed": res["passed"], "total": res["total"]})
    return res


# ------------------------------------------------------------------ SEC006/007/008 classification, detection, protection
@R.add("GET", "/sec/classification", permission="sec.officer", feature="sec.classification", codes=["SEC006"])
def class_get(req, ctx):
    return S(req).classification.get(req.principal.tenant_id, req.q("subject_type", "table"), req.q("subject", ""))


@R.add("PUT", "/sec/classification", permission="sec.officer", feature="sec.classification", codes=["SEC006"],
       schema={"subject_type": (str, True), "subject": (str, True, {"max": 120}), "level": (str, True), "categories": (list, False, {"default": []}), "note": _STR(300)})
def class_set(req, ctx):
    b = ctx.body
    return S(req).classification.set(req.principal.tenant_id, b["subject_type"], b["subject"], b["level"], categories=b["categories"], note=b.get("note", ""), actor=req.principal.user_id)


@R.add("DELETE", "/sec/classification", permission="sec.officer", feature="sec.classification", codes=["SEC006"])
def class_remove(req, ctx):
    return S(req).classification.remove(req.principal.tenant_id, req.q("subject_type", ""), req.q("subject", ""), req.principal.user_id)


@R.add("GET", "/sec/classification/catalogue", permission="sec.officer", feature="sec.classification", codes=["SEC006"])
def class_catalogue(req, ctx):
    return S(req).classification.catalogue(req.principal.tenant_id)


@R.add("GET", "/sec/classification/audit", permission="sec.officer", feature="sec.classification", codes=["SEC006", "SEC007"])
def class_audit(req, ctx):
    return S(req).classification.audit_tables(req.principal.tenant_id, sample=_int(req, "sample", 40, 5, 200))


@R.add("POST", "/sec/classify", permission="sec.use", feature="sec.classification", codes=["SEC006"], schema={"text": (str, True, {"max": 100000}), "floor": (str, False, {"default": "public"})})
def classify_text(req, ctx):
    return S(req).classification.classify_text(ctx.body["text"], floor=ctx.body["floor"])


@R.add("POST", "/sec/detect", permission="sec.use", feature="sec.detection", codes=["SEC007"], schema={"text": (str, True, {"max": 100000}), "special": (bool, False, {"default": True})})
def detect(req, ctx):
    s = S(req)
    ds = s.scanner.scan(ctx.body["text"], special=ctx.body["special"])
    s.classification.record_detections(req.principal.tenant_id, "api", req.principal.user_id, ctx.body["text"])
    return {"detections": [d.to_dict(ctx.body["text"]) for d in ds], **s.scanner.summarise(ctx.body["text"])}


@R.add("POST", "/sec/redact", permission="sec.use", feature="sec.protection", codes=["SEC008"], schema={"text": (str, True, {"max": 100000}), "mode": (str, False, {"default": "label", "choices": ["label", "mask", "hash"]})})
def redact(req, ctx):
    text, report = S(req).scanner.redact(ctx.body["text"], ctx.body["mode"])
    return {"text": text, "redacted": report}


@R.add("POST", "/sec/protect/prepare", permission="sec.use", feature="sec.protection", codes=["SEC008"], schema={"text": (str, True, {"max": 100000}), "ceiling": (str, True)})
def protect_prepare(req, ctx):
    r = S(req).protection.prepare_for_destination(ctx.body["text"], ceiling=ctx.body["ceiling"])
    return {**r, "mapping_keys": sorted(r["mapping"]), "mapping": {}}


@R.add("GET", "/sec/data-map", permission="sec.officer", feature="sec.protection", codes=["SEC008"])
def data_map(req, ctx):
    return S(req).protection.data_map(req.principal.tenant_id)


# ------------------------------------------------------------------ SEC009/010/011 injection, documents, isolation of content
@R.add("POST", "/sec/scan/injection", permission="sec.use", feature="sec.injection", codes=["SEC009"], schema={"text": (str, True, {"max": 200000}), "source": (str, False, {"default": "user"})})
def scan_injection(req, ctx):
    return S(req).injection.scan(ctx.body["text"], source=ctx.body["source"])


@R.add("POST", "/sec/scan/document", permission="sec.use", feature="sec.documents", codes=["SEC010"], schema={"filename": (str, True, {"max": 255}), "content_b64": (str, True, {"max": 7_000_000}), "quarantine": (bool, False, {"default": True})})
def scan_document(req, ctx):
    try:
        data = base64.b64decode(ctx.body["content_b64"], validate=True)
    except ValueError as exc:
        raise ValidationError("content_b64 is not valid base64") from exc
    return S(req).documents.scan(ctx.body["filename"], data, tenant_id=req.principal.tenant_id if ctx.body["quarantine"] else None, ref=ctx.body["filename"])


@R.add("POST", "/sec/isolate", permission="sec.use", feature="sec.injection", codes=["SEC011"], schema={"text": (str, True, {"max": 200000}), "source": (str, True, {"max": 20}), "label": _STR(40)})
def isolate(req, ctx):
    return S(req).isolation.isolate(ctx.body["text"], source=ctx.body["source"], label=ctx.body.get("label", ""), tenant_id=req.principal.tenant_id)


@R.add("GET", "/sec/quarantine", permission="sec.officer", feature="sec.injection", codes=["SEC010", "SEC011"])
def quarantine_list(req, ctx):
    return {"items": S(req).isolation.list(req.principal.tenant_id, req.q("status"), _int(req, "limit", 50, 1, 200))}


@R.add("POST", "/sec/quarantine/<qid>", permission="sec.officer", feature="sec.injection", codes=["SEC010", "SEC011"], schema={"action": (str, True, {"choices": ["release", "destroy"]})})
def quarantine_decide(req, ctx):
    return S(req).isolation.decide(req.principal.tenant_id, req.params["qid"], ctx.body["action"], req.principal.user_id)


# ------------------------------------------------------------------ SEC012/013 output and tools
@R.add("POST", "/sec/validate-output", permission="sec.use", feature="sec.output", codes=["SEC012"],
       schema={"text": (str, True, {"max": 100000}), "own_values": (list, False, {"default": []}), "source_text": (str, False, {"default": "", "max": 200000}), "system_prompt": (str, False, {"default": "", "max": 20000}), "allowed_domains": (list, False, {"default": []})})
def validate_output(req, ctx):
    b = ctx.body
    return S(req).output.validate(b["text"], tenant_id=req.principal.tenant_id, own_values=b["own_values"], source_text=b["source_text"], system_prompt=b["system_prompt"], allowed_domains=b["allowed_domains"])


@R.add("GET", "/sec/tool-policies", permission="sec.officer", feature="sec.tools", codes=["SEC013"])
def tool_policies(req, ctx):
    return {"policies": S(req).tools.policies(req.principal.tenant_id)}


@R.add("PUT", "/sec/tool-policies/<tool>", permission="sec.officer", feature="sec.tools", codes=["SEC013"],
       schema={"allowed_roles": (list, False), "require_approval": (bool, False, {"default": False}), "arg_rules": (dict, False, {"default": {}}), "max_per_hour": (int, False, {"min": 1, "max": 100000}), "block_when_tainted": (bool, False, {"default": False}), "enabled": (bool, False, {"default": True})})
def tool_policy_set(req, ctx):
    b = ctx.body
    return S(req).tools.set_policy(req.principal, req.params["tool"], allowed_roles=b.get("allowed_roles"), require_approval=b["require_approval"], arg_rules=b["arg_rules"], max_per_hour=b.get("max_per_hour"), block_when_tainted=b["block_when_tainted"], enabled=b["enabled"])


@R.add("DELETE", "/sec/tool-policies/<tool>", permission="sec.officer", feature="sec.tools", codes=["SEC013"])
def tool_policy_delete(req, ctx):
    return S(req).tools.delete_policy(req.principal, req.params["tool"])


@R.add("POST", "/sec/tools/evaluate", permission="sec.use", feature="sec.tools", codes=["SEC013"], schema={"tool": (str, True, {"max": 80}), "args": (dict, False, {"default": {}}), "side_effect": (str, False, {"default": "read"}), "tainted": (bool, False, {"default": False})})
def tool_evaluate(req, ctx):
    b = ctx.body
    return S(req).tools.evaluate(req.principal, b["tool"], b["args"], side_effect=b["side_effect"], tainted=b["tainted"], record=False)


@R.add("GET", "/sec/tool-decisions", permission="sec.audit", feature="sec.tools", codes=["SEC013"])
def tool_decisions(req, ctx):
    return S(req).tools.decisions(req.principal.tenant_id, tool=req.q("tool"), decision=req.q("decision"), days=_int(req, "days", 7, 1, 90))


# ------------------------------------------------------------------ SEC014/015 keys and secrets
@R.add("GET", "/sec/keys", permission="sec.admin", feature="sec.secrets", codes=["SEC014"])
def keys(req, ctx):
    return {"keys": S(req).keyring.keys()}


@R.add("POST", "/sec/keys/rotate", permission="sec.admin", feature="sec.secrets", codes=["SEC014"], schema={"reason": _STR(100)})
def keys_rotate(req, ctx):
    return S(req).keyring.rotate(actor=req.principal.user_id, reason=ctx.body.get("reason", ""))


@R.add("POST", "/sec/keys/reencrypt", permission="sec.admin", feature="sec.secrets", codes=["SEC014"])
def keys_reencrypt(req, ctx):
    return S(req).keyring.reencrypt(req.principal.user_id)


@R.add("GET", "/sec/keys/provider-audit", permission="sec.admin", feature="sec.secrets", codes=["SEC014"])
def keys_audit(req, ctx):
    return S(req).keyring.provider_key_audit()


@R.add("GET", "/sec/secrets", permission="sec.admin", feature="sec.secrets", codes=["SEC015"])
def secrets_list(req, ctx):
    return {"secrets": S(req).vault.list(req.principal.tenant_id)}


@R.add("PUT", "/sec/secrets/<name>", permission="sec.admin", feature="sec.secrets", codes=["SEC015"],
       schema={"value": (str, True, {"max": 8192}), "purpose": _STR(200), "rotation_days": (int, False, {"min": 1, "max": 3650}), "expires_at": (float, False)})
def secret_put(req, ctx):
    b = ctx.body
    return S(req).vault.put(req.principal, req.params["name"], b["value"], purpose=b.get("purpose", ""), rotation_days=b.get("rotation_days"), expires_at=b.get("expires_at"))


@R.add("DELETE", "/sec/secrets/<name>", permission="sec.admin", feature="sec.secrets", codes=["SEC015"])
def secret_revoke(req, ctx):
    return S(req).vault.revoke(req.principal, req.params["name"])


@R.add("GET", "/sec/secrets/due", permission="sec.admin", feature="sec.secrets", codes=["SEC015"])
def secrets_due(req, ctx):
    return S(req).vault.due(req.principal.tenant_id, _int(req, "within_days", 14, 1, 365))


@R.add("GET", "/sec/secrets/config-scan", permission="sec.admin", feature="sec.secrets", codes=["SEC015"])
def secrets_scan(req, ctx):
    return S(req).vault.scan_config_for_secrets(req.principal.tenant_id)


@R.add("GET", "/sec/secrets/access-log", permission="sec.admin", feature="sec.secrets", codes=["SEC015"])
def secrets_log(req, ctx):
    return {"log": S(req).vault.access_log(req.principal.tenant_id, req.q("name"), _int(req, "limit", 100, 1, 500))}


# ------------------------------------------------------------------ SEC016/017/026 audit, prompts, monitoring
@R.add("GET", "/sec/audit", permission="sec.audit", feature="sec.audit", codes=["SEC016"])
def audit_search(req, ctx):
    return {"entries": S(req).audit.search(req.principal, actor=req.q("actor"), action=req.q("action"), outcome=req.q("outcome"), target=req.q("target"), since=_since(req), limit=_int(req, "limit", 100, 1, 1000))}


@R.add("GET", "/sec/audit/export.csv", permission="sec.audit", feature="sec.audit", codes=["SEC016"])
def audit_export(req, ctx):
    data = S(req).audit.export_csv(req.principal, actor=req.q("actor"), action=req.q("action"), since=_since(req, 30), limit=_int(req, "limit", 1000, 1, 1000))
    return Response(200, raw=data, content_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="silas-audit.csv"'})


@R.add("GET", "/sec/audit/verify", permission="sec.audit", feature="sec.audit", codes=["SEC016"])
def audit_verify(req, ctx):
    return S(req).audit.verify()


@R.add("GET", "/sec/audit/summary", permission="sec.audit", feature="sec.audit", codes=["SEC016"])
def audit_summary(req, ctx):
    return S(req).audit.summary(req.principal.tenant_id, _int(req, "days", 7, 1, 90))


@R.add("GET", "/sec/audit/coverage", permission="sec.audit", feature="sec.audit", codes=["SEC016"])
def audit_coverage(req, ctx):
    return S(req).audit.coverage()


@R.add("POST", "/sec/prompts/log", permission="sec.use", feature="sec.prompts", codes=["SEC026"],
       schema={"prompt": (str, True, {"max": 100000}), "response": (str, False, {"max": 200000}), "module": (str, False, {"default": "chat", "max": 20}), "conversation_id": _STR(80), "model": _STR(80)})
def prompt_log(req, ctx):
    b = ctx.body
    return S(req).prompts.record(req.principal, b["prompt"], b.get("response"), module=b["module"], conversation_id=b.get("conversation_id"), model=b.get("model"))


@R.add("GET", "/sec/prompts", permission="sec.use", feature="sec.prompts", codes=["SEC026"])
def prompts_list(req, ctx):
    return {"prompts": S(req).prompts.list(req.principal, user_id=req.q("user_id"), module=req.q("module"), flagged_only=req.q("flagged") == "1", limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))}


@R.add("GET", "/sec/prompts/<pid>", permission="sec.use", feature="sec.prompts", codes=["SEC026"])
def prompt_read(req, ctx):
    return S(req).prompts.read(req.principal, req.params["pid"], reason=req.q("reason", ""), redacted=req.q("full") != "1")


@R.add("GET", "/sec/prompts/<pid>/access", permission="sec.prompts.read", feature="sec.prompts", codes=["SEC026"])
def prompt_access(req, ctx):
    return {"access": S(req).prompts.access_log(req.principal, prompt_id=req.params["pid"])}


@R.add("GET", "/sec/me/prompt-access", permission="sec.use", feature="sec.prompts", codes=["SEC026"])
def my_prompt_access(req, ctx):
    return {"access": S(req).prompts.my_access_history(req.principal)}


@R.add("DELETE", "/sec/prompts", permission="sec.use", feature="sec.prompts", codes=["SEC026"])
def prompts_delete(req, ctx):
    return S(req).prompts.delete_mine(req.principal)


@R.add("GET", "/sec/alerts", permission="sec.audit", feature="sec.monitoring", codes=["SEC017"])
def alerts(req, ctx):
    return {"alerts": S(req).monitor.alerts(req.principal.tenant_id, status=req.q("status"), min_severity=req.q("min_severity", "info"), limit=_int(req, "limit", 100, 1, 500))}


@R.add("POST", "/sec/alerts/<aid>", permission="sec.officer", feature="sec.monitoring", codes=["SEC017"], schema={"status": (str, True), "note": _STR(300)})
def alert_handle(req, ctx):
    return S(req).monitor.handle(req.principal, req.params["aid"], ctx.body["status"], ctx.body.get("note", ""))


@R.add("POST", "/sec/monitor/scan", permission="sec.officer", feature="sec.monitoring", codes=["SEC017"])
def monitor_scan(req, ctx):
    return S(req).monitor.scan(req.principal.tenant_id)


@R.add("GET", "/sec/monitor/dashboard", permission="sec.audit", feature="sec.monitoring", codes=["SEC017"])
def monitor_dashboard(req, ctx):
    return S(req).monitor.dashboard(req.principal.tenant_id)


# ------------------------------------------------------------------ SEC018/019/020 retention, deletion, consent
@R.add("GET", "/sec/retention/policies", permission="sec.officer", feature="sec.retention", codes=["SEC018"])
def ret_list(req, ctx):
    return {"policies": S(req).retention.policies(req.principal.tenant_id)}


@R.add("POST", "/sec/retention/policies", permission="sec.officer", feature="sec.retention", codes=["SEC018"],
       schema={"name": (str, True, {"max": 60}), "table_name": (str, True, {"max": 80}), "time_col": (str, True, {"max": 60}), "days": (int, True, {"min": 0, "max": 3650}), "action": (str, False, {"default": "delete"}), "filter_sql": _STR(300), "anonymise": (dict, False, {"default": {}}), "enabled": (bool, False, {"default": True})})
def ret_create(req, ctx):
    b = ctx.body
    return S(req).retention.create(req.principal, b["name"], b["table_name"], b["time_col"], b["days"], action=b["action"], filter_sql=b.get("filter_sql", ""), anonymise=b["anonymise"], enabled=b["enabled"])


@R.add("POST", "/sec/retention/policies/<name>/enabled", permission="sec.officer", feature="sec.retention", codes=["SEC018"], schema={"enabled": (bool, True)})
def ret_toggle(req, ctx):
    return S(req).retention.set_enabled(req.principal, req.params["name"], ctx.body["enabled"])


@R.add("DELETE", "/sec/retention/policies/<name>", permission="sec.officer", feature="sec.retention", codes=["SEC018"])
def ret_delete(req, ctx):
    return S(req).retention.delete(req.principal, req.params["name"])


@R.add("POST", "/sec/retention/seed", permission="sec.officer", feature="sec.retention", codes=["SEC018"])
def ret_seed(req, ctx):
    return S(req).retention.seed_defaults(req.principal)


@R.add("GET", "/sec/retention/plan", permission="sec.officer", feature="sec.retention", codes=["SEC018"])
def ret_plan(req, ctx):
    return S(req).retention.plan(req.principal.tenant_id)


@R.add("POST", "/sec/retention/run", permission="sec.admin", feature="sec.retention", codes=["SEC018"], schema={"policy": _STR(60)})
def ret_run(req, ctx):
    return S(req).retention.run(req.principal.tenant_id, actor=req.principal.user_id, only=ctx.body.get("policy"))


@R.add("GET", "/sec/holds", permission="sec.officer", feature="sec.retention", codes=["SEC018", "SEC019"])
def holds(req, ctx):
    return {"holds": S(req).retention.holds(req.principal.tenant_id, req.q("all") != "1")}


@R.add("POST", "/sec/holds", permission="sec.officer", feature="sec.retention", codes=["SEC018", "SEC019"], schema={"name": (str, True, {"max": 80}), "reason": (str, True, {"min": 10, "max": 300}), "user_ids": (list, False, {"default": []}), "tables": (list, False, {"default": []})})
def hold_create(req, ctx):
    b = ctx.body
    return S(req).retention.create_hold(req.principal, b["name"], b["reason"], user_ids=b["user_ids"], tables=b["tables"])


@R.add("DELETE", "/sec/holds/<hid>", permission="sec.officer", feature="sec.retention", codes=["SEC018", "SEC019"])
def hold_release(req, ctx):
    return S(req).retention.release_hold(req.principal, req.params["hid"])


@R.add("POST", "/sec/deletions", permission="sec.use", feature="sec.deletion", codes=["SEC019"], schema={"subject_user_id": _STR(80), "reason": _STR(300), "areas": (list, False)})
def deletion_request(req, ctx):
    return S(req).deletions.request(req.principal, ctx.body.get("subject_user_id"), reason=ctx.body.get("reason", ""), areas=ctx.body.get("areas"))


@R.add("GET", "/sec/deletions", permission="sec.use", feature="sec.deletion", codes=["SEC019"])
def deletion_list(req, ctx):
    return {"requests": S(req).deletions.list(req.principal, req.q("status"))}


@R.add("GET", "/sec/deletions/<rid>", permission="sec.use", feature="sec.deletion", codes=["SEC019"])
def deletion_get(req, ctx):
    return S(req).deletions.get(req.principal, req.params["rid"])


@R.add("POST", "/sec/deletions/<rid>/decision", permission="sec.officer", feature="sec.deletion", codes=["SEC019"], schema={"approve": (bool, True), "note": _STR(300)})
def deletion_decide(req, ctx):
    return S(req).deletions.decide(req.principal, req.params["rid"], ctx.body["approve"], ctx.body.get("note", ""))


@R.add("POST", "/sec/deletions/<rid>/execute", permission="sec.officer", feature="sec.deletion", codes=["SEC019"])
def deletion_execute(req, ctx):
    return S(req).deletions.execute(req.principal, req.params["rid"])


@R.add("GET", "/sec/consent/purposes", permission="sec.use", feature="sec.consent", codes=["SEC020"])
def consent_purposes(req, ctx):
    return {"purposes": S(req).consent.purposes(req.principal.tenant_id)}


@R.add("PUT", "/sec/consent/purposes/<key>", permission="sec.officer", feature="sec.consent", codes=["SEC020"],
       schema={"title": (str, True, {"max": 150}), "description": (str, True, {"max": 600}), "required": (bool, False, {"default": False}), "lawful_basis": (str, False, {"default": "consent"})})
def consent_define(req, ctx):
    b = ctx.body
    return S(req).consent.define(req.principal, req.params["key"], b["title"], b["description"], required=b["required"], lawful_basis=b["lawful_basis"])


@R.add("GET", "/sec/me/consents", permission="sec.use", feature="sec.consent", codes=["SEC020"])
def my_consents(req, ctx):
    return {"consents": S(req).consent.mine(req.principal)}


@R.add("POST", "/sec/consent/<key>/grant", permission="sec.use", feature="sec.consent", codes=["SEC020"])
def consent_grant(req, ctx):
    return S(req).consent.grant(req.principal, req.params["key"], source="api")


@R.add("POST", "/sec/consent/<key>/withdraw", permission="sec.use", feature="sec.consent", codes=["SEC020"])
def consent_withdraw(req, ctx):
    return S(req).consent.withdraw(req.principal, req.params["key"])


@R.add("GET", "/sec/consent/history", permission="sec.use", feature="sec.consent", codes=["SEC020"])
def consent_history(req, ctx):
    return {"history": S(req).consent.history(req.principal, req.q("user_id"))}


@R.add("GET", "/sec/consent/coverage", permission="sec.officer", feature="sec.consent", codes=["SEC020"])
def consent_coverage(req, ctx):
    return S(req).consent.coverage(req.principal.tenant_id)


# ------------------------------------------------------------------ SEC021/022 policies and providers
@R.add("GET", "/sec/policies", permission="sec.use", feature="sec.policies", codes=["SEC021"])
def policies(req, ctx):
    return {"policies": S(req).policies.list(req.principal.tenant_id)}


@R.add("POST", "/sec/policies", permission="sec.officer", feature="sec.policies", codes=["SEC021"],
       schema={"key": (str, True, {"max": 60}), "title": (str, True, {"max": 150}), "body": (str, True, {"min": 40, "max": 100000}), "audience": (list, False, {"default": []}), "enforce": (bool, False, {"default": False})})
def policy_create(req, ctx):
    b = ctx.body
    return S(req).policies.create(req.principal, b["key"], b["title"], b["body"], audience=b["audience"], enforce=b["enforce"])


@R.add("GET", "/sec/policies/<key>", permission="sec.use", feature="sec.policies", codes=["SEC021"])
def policy_get(req, ctx):
    return S(req).policies.get(req.principal.tenant_id, req.params["key"])


@R.add("POST", "/sec/policies/<key>/versions", permission="sec.officer", feature="sec.policies", codes=["SEC021"], schema={"body": (str, True, {"min": 40, "max": 100000})})
def policy_version(req, ctx):
    return S(req).policies.add_version(req.principal, req.params["key"], ctx.body["body"])


@R.add("POST", "/sec/policies/<key>/publish", permission="sec.officer", feature="sec.policies", codes=["SEC021"], schema={"version": (int, False)})
def policy_publish(req, ctx):
    return S(req).policies.publish(req.principal, req.params["key"], ctx.body.get("version"))


@R.add("POST", "/sec/policies/<key>/accept", permission="sec.use", feature="sec.policies", codes=["SEC021"], schema={"version": (int, False)})
def policy_accept(req, ctx):
    return S(req).policies.accept(req.principal, req.params["key"], ctx.body.get("version"))


@R.add("GET", "/sec/me/policies/pending", permission="sec.use", feature="sec.policies", codes=["SEC021"])
def policy_pending(req, ctx):
    return {"pending": S(req).policies.pending_for(req.principal)}


@R.add("GET", "/sec/policies/<key>/acceptance", permission="sec.officer", feature="sec.policies", codes=["SEC021"])
def policy_report(req, ctx):
    return S(req).policies.acceptance_report(req.principal.tenant_id, req.params["key"])


@R.add("GET", "/sec/providers", permission="sec.officer", feature="sec.providers", codes=["SEC022"])
def providers(req, ctx):
    return {"providers": S(req).providers.list(req.principal.tenant_id)}


@R.add("PUT", "/sec/providers/<name>", permission="sec.admin", feature="sec.providers", codes=["SEC022"],
       schema={"region": (str, True, {"max": 60}), "retains_data": (bool, True), "retention_days": (int, False, {"min": 0, "max": 3650}), "trains_on_data": (bool, False, {"default": False}), "dpa_signed": (bool, False, {"default": False}),
               "subprocessors": (list, False, {"default": []}), "max_classification": (str, False, {"default": "public"}), "approved": (bool, False, {"default": False}), "notes": _STR(400)})
def provider_set(req, ctx):
    b = ctx.body
    return S(req).providers.set(req.principal, req.params["name"], region=b["region"], retains_data=b["retains_data"], retention_days=b.get("retention_days"), trains_on_data=b["trains_on_data"], dpa_signed=b["dpa_signed"],
                                subprocessors=b["subprocessors"], max_classification=b["max_classification"], approved=b["approved"], notes=b.get("notes", ""))


@R.add("GET", "/sec/providers/audit", permission="sec.officer", feature="sec.providers", codes=["SEC022"])
def providers_audit(req, ctx):
    return S(req).providers.audit(req.principal.tenant_id)


@R.add("POST", "/sec/providers/gate", permission="sec.use", feature="sec.providers", codes=["SEC022"], schema={"provider": (str, True, {"max": 80}), "text": (str, True, {"max": 100000})})
def provider_gate(req, ctx):
    return S(req).providers.gate(req.principal.tenant_id, ctx.body["provider"], ctx.body["text"])


# ------------------------------------------------------------------ SEC023 incidents
@R.add("POST", "/sec/incidents", permission="sec.use", feature="sec.incidents", codes=["SEC023"],
       schema={"title": (str, True, {"max": 200}), "category": (str, True), "severity": (str, True), "description": (str, True, {"min": 10, "max": 4000}), "personal_data": (bool, False, {"default": False}), "affected_count": (int, False, {"min": 0}),
               "detected_at": (float, False), "alert_id": _STR(80)})
def incident_open(req, ctx):
    b = ctx.body
    return S(req).incidents.open(req.principal, b["title"], b["category"], b["severity"], b["description"], personal_data=b["personal_data"], affected_count=b.get("affected_count"), detected_at=b.get("detected_at"), alert_id=b.get("alert_id"))


@R.add("GET", "/sec/incidents", permission="sec.use", feature="sec.incidents", codes=["SEC023"])
def incident_list(req, ctx):
    return {"incidents": S(req).incidents.list(req.principal, status=req.q("status"), min_severity=req.q("min_severity", "info"))}


@R.add("GET", "/sec/incidents/stats", permission="sec.officer", feature="sec.incidents", codes=["SEC023"])
def incident_stats(req, ctx):
    return S(req).incidents.stats(req.principal.tenant_id, _int(req, "days", 365, 1, 3650))


@R.add("GET", "/sec/incidents/<iid>", permission="sec.use", feature="sec.incidents", codes=["SEC023"])
def incident_get(req, ctx):
    return S(req).incidents.get(req.principal, req.params["iid"])


@R.add("PATCH", "/sec/incidents/<iid>", permission="sec.officer", feature="sec.incidents", codes=["SEC023"],
       schema={"severity": _STR(10), "owner_id": _STR(80), "affected_count": (int, False, {"min": 0}), "personal_data": (bool, False), "note": _STR(300)})
def incident_update(req, ctx):
    b = ctx.body
    return S(req).incidents.update(req.principal, req.params["iid"], severity=b.get("severity"), owner_id=b.get("owner_id"), affected_count=b.get("affected_count"), personal_data=b.get("personal_data"), note=b.get("note", ""))


@R.add("POST", "/sec/incidents/<iid>/transition", permission="sec.officer", feature="sec.incidents", codes=["SEC023"], schema={"status": (str, True), "note": _STR(300), "root_cause": _STR(2000), "lessons": _STR(2000)})
def incident_transition(req, ctx):
    b = ctx.body
    return S(req).incidents.transition(req.principal, req.params["iid"], b["status"], note=b.get("note", ""), root_cause=b.get("root_cause", ""), lessons=b.get("lessons", ""))


@R.add("POST", "/sec/incidents/<iid>/notification", permission="sec.officer", feature="sec.incidents", codes=["SEC023"], schema={"notified": (bool, True), "who": _STR(200), "note": _STR(300)})
def incident_notify(req, ctx):
    b = ctx.body
    return S(req).incidents.record_notification(req.principal, req.params["iid"], notified=b["notified"], who=b.get("who", ""), note=b.get("note", ""))


@R.add("POST", "/sec/incidents/<iid>/comments", permission="sec.use", feature="sec.incidents", codes=["SEC023"], schema={"text": (str, True, {"min": 1, "max": 1000})})
def incident_comment(req, ctx):
    return S(req).incidents.comment(req.principal, req.params["iid"], ctx.body["text"])


# ------------------------------------------------------------------ SEC024 tests
@R.add("GET", "/sec/tests/suites", permission="sec.officer", feature="sec.testing", codes=["SEC024"])
def test_suites(req, ctx):
    return {"suites": S(req).tests.suites(req.principal.tenant_id)}


@R.add("POST", "/sec/tests/run", permission="sec.officer", feature="sec.testing", codes=["SEC024"], schema={"suite": (str, False)})
def test_run(req, ctx):
    t = S(req).tests
    return t.run(req.principal, ctx.body["suite"]) if ctx.body.get("suite") else t.run_all(req.principal)


@R.add("POST", "/sec/tests/cases", permission="sec.officer", feature="sec.testing", codes=["SEC024"], schema={"suite": (str, True, {"max": 60}), "kind": (str, True), "case": (dict, True)})
def test_case(req, ctx):
    return S(req).tests.add_case(req.principal, ctx.body["suite"], ctx.body["kind"], ctx.body["case"])


@R.add("GET", "/sec/tests/history", permission="sec.officer", feature="sec.testing", codes=["SEC024"])
def test_history(req, ctx):
    return {"runs": S(req).tests.history(req.principal.tenant_id, req.q("suite"), _int(req, "limit", 30, 1, 200))}


@R.add("GET", "/sec/tests/regressions", permission="sec.officer", feature="sec.testing", codes=["SEC024"])
def test_regressions(req, ctx):
    return S(req).tests.regressions(req.principal.tenant_id, req.q("suite", "injection-core"))


# ------------------------------------------------------------------ SEC025 compliance, SEC027 backups
@R.add("POST", "/sec/compliance/report", permission="sec.officer", feature="sec.compliance", codes=["SEC025"], schema={"framework": (str, False, {"default": "kenya_dpa_2019"}), "persist": (bool, False, {"default": True})})
def compliance_report(req, ctx):
    return S(req).compliance.report(req.principal, ctx.body["framework"], persist=ctx.body["persist"])


@R.add("GET", "/sec/compliance/reports", permission="sec.officer", feature="sec.compliance", codes=["SEC025"])
def compliance_history(req, ctx):
    return {"reports": S(req).compliance.history(req.principal.tenant_id), "trend": S(req).compliance.trend(req.principal.tenant_id)}


@R.add("GET", "/sec/compliance/reports/<rid>", permission="sec.officer", feature="sec.compliance", codes=["SEC025"])
def compliance_get(req, ctx):
    rep = S(req).compliance.get(req.principal.tenant_id, req.params["rid"])
    if req.q("format") == "markdown":
        return Response(200, raw=S(req).compliance.markdown(rep).encode(), content_type="text/markdown; charset=utf-8")
    return rep


@R.add("POST", "/sec/backups", permission="sec.admin", feature="sec.backups", codes=["SEC027"], schema={"note": _STR(100)})
def backup_create(req, ctx):
    return S(req).backups.create(req.principal, note=ctx.body.get("note", ""))


@R.add("GET", "/sec/backups", permission="sec.admin", feature="sec.backups", codes=["SEC027"])
def backup_list(req, ctx):
    return {"backups": S(req).backups.list(_int(req, "limit", 50, 1, 200))}


@R.add("POST", "/sec/backups/<bid>/verify", permission="sec.admin", feature="sec.backups", codes=["SEC027"])
def backup_verify(req, ctx):
    return S(req).backups.verify(req.principal, req.params["bid"])


@R.add("GET", "/sec/backups/<bid>/download", permission="sec.admin", feature="sec.backups", codes=["SEC027"])
def backup_download(req, ctx):
    data, name = S(req).backups.download(req.principal, req.params["bid"])
    return Response(200, raw=data, content_type="application/octet-stream", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@R.add("POST", "/sec/backups/prune", permission="sec.admin", feature="sec.backups", codes=["SEC027"], schema={"keep_last": (int, False, {"default": 7, "min": 1, "max": 365}), "keep_days": (int, False, {"default": 30, "min": 1, "max": 3650})})
def backup_prune(req, ctx):
    return S(req).backups.prune(req.principal, ctx.body["keep_last"], ctx.body["keep_days"])


@R.add("GET", "/sec/backups/audit-folder", permission="sec.admin", feature="sec.backups", codes=["SEC027"])
def backup_folder(req, ctx):
    return S(req).backups.audit_directory(fix_permissions=req.q("fix") == "1")


# ------------------------------------------------------------------ SEC029/030 governance and oversight
@R.add("GET", "/sec/governance", permission="sec.officer", feature="sec.governance", codes=["SEC029"])
def gov_list(req, ctx):
    return {"systems": S(req).governance.list(req.principal.tenant_id, req.q("status")), "summary": S(req).governance.summary(req.principal.tenant_id)}


@R.add("POST", "/sec/governance/assess", permission="sec.use", feature="sec.governance", codes=["SEC029"],
       schema={"affects_rights": (bool, False, {"default": False}), "automated_decision": (bool, False, {"default": False}), "special_category": (bool, False, {"default": False}), "minors": (bool, False, {"default": False}),
               "external_provider": (bool, False, {"default": False}), "takes_actions": (bool, False, {"default": False}), "human_review": (bool, False, {"default": True}), "prohibited_practice": (bool, False, {"default": False})})
def gov_assess(req, ctx):
    return S(req).governance.assess(**ctx.body)


@R.add("POST", "/sec/governance", permission="sec.officer", feature="sec.governance", codes=["SEC029"],
       schema={"key": (str, True, {"max": 50}), "name": (str, True, {"max": 150}), "purpose": (str, True, {"min": 10, "max": 600}), "risk_level": _STR(15), "assessment": (dict, False), "data_classes": (list, False, {"default": []}),
               "providers": (list, False, {"default": []}), "human_oversight": _STR(600), "owner_id": _STR(80)})
def gov_register(req, ctx):
    b = ctx.body
    return S(req).governance.register(req.principal, b["key"], b["name"], b["purpose"], risk_level=b.get("risk_level"), assessment=b.get("assessment"), data_classes=b["data_classes"], providers=b["providers"],
                                      human_oversight=b.get("human_oversight", ""), owner_id=b.get("owner_id"))


@R.add("POST", "/sec/governance/seed", permission="sec.officer", feature="sec.governance", codes=["SEC029"])
def gov_seed(req, ctx):
    return S(req).governance.seed_platform(req.principal)


@R.add("GET", "/sec/governance/<key>", permission="sec.officer", feature="sec.governance", codes=["SEC029"])
def gov_get(req, ctx):
    return S(req).governance.get(req.principal.tenant_id, req.params["key"])


@R.add("POST", "/sec/governance/<key>/dpia", permission="sec.officer", feature="sec.governance", codes=["SEC029"], schema={"summary": (str, True, {"min": 30, "max": 2000})})
def gov_dpia(req, ctx):
    return S(req).governance.record_dpia(req.principal, req.params["key"], ctx.body["summary"])


@R.add("POST", "/sec/governance/<key>/decision", permission="sec.officer", feature="sec.governance", codes=["SEC029"], schema={"approve": (bool, True), "note": _STR(300)})
def gov_decide(req, ctx):
    return S(req).governance.decide(req.principal, req.params["key"], ctx.body["approve"], ctx.body.get("note", ""))


@R.add("POST", "/sec/governance/<key>/retire", permission="sec.officer", feature="sec.governance", codes=["SEC029"], schema={"reason": (str, True, {"min": 5, "max": 300})})
def gov_retire(req, ctx):
    return S(req).governance.retire(req.principal, req.params["key"], ctx.body["reason"])


@R.add("GET", "/sec/oversight/rules", permission="sec.officer", feature="sec.oversight", codes=["SEC030"])
def ov_rules(req, ctx):
    return {"rules": S(req).oversight.rules(req.principal.tenant_id)}


@R.add("PUT", "/sec/oversight/rules/<key>", permission="sec.admin", feature="sec.oversight", codes=["SEC030"],
       schema={"description": (str, True, {"max": 300}), "match": (dict, True), "reviewer_role": (str, False, {"default": "registrar"}), "sla_hours": (int, False, {"default": 48, "min": 1, "max": 720}), "enabled": (bool, False, {"default": True})})
def ov_rule_set(req, ctx):
    b = ctx.body
    return S(req).oversight.set_rule(req.principal, req.params["key"], b["description"], b["match"], reviewer_role=b["reviewer_role"], sla_hours=b["sla_hours"], enabled=b["enabled"])


@R.add("POST", "/sec/oversight/require", permission="sec.use", feature="sec.oversight", codes=["SEC030"],
       schema={"module": (str, True, {"max": 20}), "action": (str, True, {"max": 60}), "subject_type": (str, True, {"max": 40}), "subject_id": (str, True, {"max": 80}), "payload": (dict, False, {"default": {}}), "risk": _STR(15)})
def ov_require(req, ctx):
    b = ctx.body
    return S(req).oversight.require(req.principal, b["module"], b["action"], b["subject_type"], b["subject_id"], b["payload"], risk=b.get("risk"))


@R.add("GET", "/sec/oversight/queue", permission="sec.use", feature="sec.oversight", codes=["SEC030"])
def ov_queue(req, ctx):
    return {"items": S(req).oversight.queue(req.principal, status=req.q("status", "pending"))}


@R.add("POST", "/sec/oversight/items/<iid>/decision", permission="sec.use", feature="sec.oversight", codes=["SEC030"], schema={"approve": (bool, True), "note": _STR(500)})
def ov_decide(req, ctx):
    return S(req).oversight.decide(req.principal, req.params["iid"], ctx.body["approve"], ctx.body.get("note", ""))


@R.add("GET", "/sec/oversight/stats", permission="sec.officer", feature="sec.oversight", codes=["SEC030"])
def ov_stats(req, ctx):
    return S(req).oversight.stats(req.principal.tenant_id)
