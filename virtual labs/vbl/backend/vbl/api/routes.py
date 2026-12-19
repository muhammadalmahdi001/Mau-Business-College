"""Batch 26: the HTTP API as data. One table of routes (method, path, auth, body shape, handler) shared by

  * vbl/api/wsgi.py     - a stdlib WSGI adapter that actually runs (and is tested over real sockets in tests/test_batch26_http.py)
  * vbl/api/openapi.py  - the OpenAPI 3 document served at /api/v1/openapi.json (API020), generated from this table so it cannot drift
  * tests               - a contract test checks every FastAPI route in vbl/api/app.py exists here (FastAPI is still not runnable here)

Handlers hold no business rules: each calls one domain service as the authenticated actor, and the service enforces permissions.
`auth`:  user = signed-in person (bearer token)   apikey = X-API-Key with `scope`   any = either of those (a key needs `scope`)   public = no credentials   portal = portal-signed webhook
`allow_limited`: the route may be used by an enrolment-only session (SXSEC001); every other user route refuses it.
"""

import json
import os
import re
from ..errors import NotFound, ValidationFailed
from ..security import api_key_actor, read_token

ROUTES = []
API = "/api/v1"


class Resp:
    """A JSON response with a non-default status or extra headers."""

    def __init__(self, body, status=200, headers=None):
        self.body, self.status, self.headers = body, status, headers or {}


class Raw:
    """A non-JSON response (PDF, HTML)."""

    def __init__(self, data, content_type, headers=None):
        self.data, self.content_type, self.headers = data, content_type, headers or {}


def route(
    method,
    path,
    summary,
    tag,
    auth="user",
    body=None,
    query=(),
    scope=None,
    allow_limited=False,
    response="json",
    raw_body=False,
):
    """body: {field: (type, required)} | "object" (free-form JSON object) | None. query: names of accepted query parameters."""

    def deco(fn):
        ROUTES.append(
            dict(
                method=method,
                path=path,
                summary=summary,
                tag=tag,
                auth=auth,
                body=body,
                query=tuple(query),
                scope=scope,
                allow_limited=allow_limited,
                response=response,
                raw_body=raw_body,
                handler=fn,
                doc=(fn.__doc__ or "").strip(),
            )
        )
        return fn

    return deco


def page(c, rows, default=100, maximum=500):
    """Uniform list envelope for every list route: {items, total, limit, offset}."""

    def num(name, d):
        v = c.query.get(name)
        if v is None:
            return d
        if not v.isdigit():
            raise ValidationFailed(f"{name} must be a non-negative integer")
        return int(v)

    limit, offset = min(max(num("limit", default), 1), maximum), num("offset", 0)
    return {
        "items": rows[offset : offset + limit],
        "total": len(rows),
        "limit": limit,
        "offset": offset,
    }


def need(c, name):
    v = c.query.get(name)
    if not v:
        raise ValidationFailed(f"query parameter {name} is required")
    return v


class Ctx:
    def __init__(
        self, v, gateway, principal, params, query, body, raw, headers, ip, token
    ):
        self.v, self.gateway, self.principal, self.params, self.query = (
            v,
            gateway,
            principal,
            params,
            query,
        )
        self.body, self.raw, self.headers, self.ip, self.token = (
            body,
            raw,
            headers,
            ip,
            token,
        )

    @property
    def actor(self):
        """A signed-in person acts as themselves; an API key acts as a read-only actor for its institution (see security.api_key_actor)."""
        if self.principal.kind == "api_key":
            return api_key_actor(self.principal.key_id, self.principal.institution_id)
        return self.principal.actor


def _q(c, name, default=None):
    return c.query.get(name, default)


# ===================================================================================== meta (public)
@route("GET", f"{API}/health", "Liveness and database check", "Meta", auth="public")
def health(c):
    from ..api_version import CURRENT_API_VERSION

    try:
        c.v.db.one("SELECT 1 x")
        return {"status": "ok", "api_version": CURRENT_API_VERSION, "database": "ok"}
    except Exception:
        return Resp(
            {
                "status": "degraded",
                "api_version": CURRENT_API_VERSION,
                "database": "unavailable",
            },
            503,
        )


@route(
    "GET",
    f"{API}/versions",
    "Supported, current and deprecated API versions",
    "Meta",
    auth="public",
)
def versions(c):
    from ..api_version import (
        CURRENT_API_VERSION,
        DEPRECATED_VERSIONS,
        SUPPORTED_API_VERSIONS,
    )

    return {
        "current": CURRENT_API_VERSION,
        "supported": list(SUPPORTED_API_VERSIONS),
        "deprecated": dict(DEPRECATED_VERSIONS),
        "selection": "path prefix /api/<version>/ ; an Accept-Version header, if sent, must agree with it",
    }


@route(
    "GET",
    f"{API}/openapi.json",
    "OpenAPI 3 description of this API",
    "Meta",
    auth="public",
)
def openapi_json(c):
    from .openapi import build_openapi

    return build_openapi(ROUTES)


@route(
    "GET",
    f"{API}/docs",
    "Human-readable API reference",
    "Meta",
    auth="public",
    response="html",
)
def docs(c):
    from .openapi import build_openapi, render_html

    return Raw(render_html(build_openapi(ROUTES)).encode(), "text/html; charset=utf-8")


# ===================================================================================== authentication (API002)
@route(
    "POST",
    f"{API}/auth/login",
    "Sign in. Send `code` when MFA is enabled",
    "Authentication",
    auth="public",
    body={
        "email": (str, True),
        "password": (str, True),
        "code": (str, False),
        "device": (str, False),
    },
)
def login(c):
    """Returns a bearer token. `limited: true` means the institution requires MFA and the account has none yet: the token can only be used
    on /auth/me, /auth/mfa/enroll, /auth/mfa/confirm and /auth/logout. Sign in again with a code once enrolled."""
    c.gateway.throttle_login(c.ip, c.body["email"])
    tok = c.v.secctl.login(
        c.body["email"],
        c.body["password"],
        code=c.body.get("code"),
        device=c.body.get("device"),
    )
    limited = bool(read_token(tok).get("scp"))
    return {"token": tok, "limited": limited, "next": "mfa_enroll" if limited else None}


@route(
    "POST",
    f"{API}/auth/refresh",
    "Exchange the current token for a fresh one (old session is revoked)",
    "Authentication",
    allow_limited=True,
)
def refresh(c):
    return {"token": c.v.platform.refresh_token(c.token)}


@route(
    "POST",
    f"{API}/auth/logout",
    "Revoke the current session",
    "Authentication",
    allow_limited=True,
)
def logout(c):
    c.v.platform.revoke_token(c.actor, read_token(c.token)["jti"])
    return {"status": "signed out"}


@route(
    "GET",
    f"{API}/auth/me",
    "Who am I: role, effective permissions, MFA status",
    "Authentication",
    allow_limited=True,
)
def me(c):
    a = c.actor
    row = (
        c.v.db.one("SELECT code FROM institutions WHERE id=?", (a.institution_id,))
        if a.institution_id
        else None
    )  # batch 52: the screens that show the Lab's own addresses need it
    return {
        "user_id": a.user_id,
        "institution_id": a.institution_id,
        "institution_code": row["code"] if row else None,
        "role": a.role,
        "limited": bool(a.limited),
        "permissions": c.v.platform.my_permissions(a),
        "mfa": c.v.secctl.mfa_status(a),
    }


@route(
    "POST",
    f"{API}/auth/mfa/enroll",
    "Start TOTP enrolment: returns the secret and otpauth URI",
    "Authentication",
    allow_limited=True,
)
def mfa_enroll(c):
    return c.v.secctl.mfa_enroll(c.actor)


@route(
    "POST",
    f"{API}/auth/mfa/confirm",
    "Confirm enrolment with the first code",
    "Authentication",
    allow_limited=True,
    body={"code": (str, True)},
)
def mfa_confirm(c):
    c.v.secctl.mfa_confirm(c.actor, c.body["code"])
    return {"enabled": True}


@route(
    "POST",
    f"{API}/auth/mfa/disable",
    "Turn MFA off (needs a current code)",
    "Authentication",
    body={"code": (str, True)},
)
def mfa_disable(c):
    c.v.secctl.mfa_disable(c.actor, c.body["code"])
    return {"enabled": False}


# ===================================================================================== security administration
@route(
    "GET",
    f"{API}/security/mfa-policy",
    "Roles that must use MFA at this institution",
    "Security",
)
def mfa_policy_get(c):
    return c.v.secctl.get_mfa_policy(c.actor)


@route(
    "PUT",
    f"{API}/security/mfa-policy",
    "Set the roles that must use MFA",
    "Security",
    body={"roles": (list, True)},
)
def mfa_policy_set(c):
    return {"required_roles": c.v.secctl.set_mfa_policy(c.actor, c.body["roles"])}


@route(
    "POST",
    f"{API}/security/mfa/{{user_id}}/reset",
    "Administrator removes a user's MFA enrolment",
    "Security",
)
def mfa_reset(c):
    c.v.secctl.mfa_admin_reset(c.actor, c.params["user_id"])
    return {"status": "reset"}


@route(
    "GET",
    f"{API}/security/devices",
    "Devices seen for the caller (or a user, for administrators)",
    "Security",
    query=("user_id",),
)
def devices(c):
    return c.v.secctl.list_devices(c.actor, _q(c, "user_id"))


@route(
    "GET",
    f"{API}/security/events",
    "Security events (new device, suspicious login ...)",
    "Security",
    query=("kind",),
)
def sec_events(c):
    return c.v.secctl.list_security_events(c.actor, _q(c, "kind"))


# ===================================================================================== roles & permissions (PA002 / PA003)
@route(
    "GET",
    f"{API}/roles",
    "Effective permissions per role for this institution",
    "Roles & permissions",
)
def roles(c):
    return c.v.platform.list_roles(c.actor)


@route(
    "GET", f"{API}/permissions", "Every permission that exists", "Roles & permissions"
)
def permissions(c):
    return c.v.platform.permission_catalogue(c.actor)


@route(
    "GET",
    f"{API}/roles/overrides",
    "This institution's changes to the standard role matrix",
    "Roles & permissions",
)
def role_overrides(c):
    return c.v.platform.list_role_overrides(c.actor)


@route(
    "GET",
    f"{API}/roles/history",
    "Append-only history of role/permission changes",
    "Roles & permissions",
    query=("role",),
)
def role_history(c):
    return c.v.platform.role_override_history(c.actor, _q(c, "role"))


@route(
    "PUT",
    f"{API}/roles/{{role}}/permissions/{{permission}}",
    "Grant or withhold one permission for a role",
    "Roles & permissions",
    body={"effect": (str, True), "reason": (str, True)},
)
def role_set(c):
    """Takes effect on the next request of every user in that role. Refused when it would break separation of duties or lock the institution's admins out."""
    c.v.platform.set_role_permission(
        c.actor,
        c.params["role"],
        c.params["permission"],
        c.body["effect"],
        c.body["reason"],
    )
    return {
        "role": c.params["role"],
        "permission": c.params["permission"],
        "effect": c.body["effect"].upper(),
    }


@route(
    "DELETE",
    f"{API}/roles/{{role}}/permissions/{{permission}}",
    "Restore the standard setting for one permission",
    "Roles & permissions",
    query=("reason",),
)
def role_clear(c):
    c.v.platform.clear_role_permission(
        c.actor,
        c.params["role"],
        c.params["permission"],
        _q(c, "reason") or "restored to standard",
    )
    return {"status": "restored"}


# ===================================================================================== core domain (existing routes)
@route(
    "POST",
    f"{API}/companies/generate",
    "Generate a seeded company",
    "Companies",
    body={"seed": (int, True), "industry": (str, False), "currency": (str, False)},
)
def generate(c):
    return {
        "id": c.v.company.generate_company(
            c.actor,
            c.body["seed"],
            c.body.get("industry", "Office supplies trading"),
            c.body.get("currency", "KES"),
        )
    }


@route(
    "POST",
    f"{API}/evidence",
    "Capture evidence for a competency",
    "Evidence",
    body={
        "competency_id": (str, True),
        "title": (str, True),
        "content": (str, True),
        "source_type": (str, True),
        "source_ref": (str, True),
        "company_id": (str, False),
    },
)
def capture(c):
    return {"id": c.v.competency.capture_evidence(c.actor, **c.body)}


@route(
    "POST",
    f"{API}/assessments/submit/{{evidence_id}}",
    "Submit evidence for assessment",
    "Assessment",
)
def submit(c):
    return {"attempt_id": c.v.assessment.submit(c.actor, c.params["evidence_id"])}


@route(
    "GET",
    f"{API}/assessments/pending",
    "Attempts waiting for a human decision",
    "Assessment",
)
def pending(c):
    return c.v.assessment.pending(c.actor)


@route(
    "POST",
    f"{API}/assessments/{{attempt_id}}/decision",
    "Decide an attempt (human assessors only)",
    "Assessment",
    body={"criteria_results": (dict, True), "feedback": (str, False)},
)
def decide(c):
    return {
        "outcome": c.v.assessment.decide(
            c.actor,
            c.params["attempt_id"],
            c.body["criteria_results"],
            c.body.get("feedback", ""),
        )
    }


@route(
    "GET", f"{API}/portfolio/{{student_id}}", "Competency portfolio export", "Evidence"
)
def portfolio(c):
    return c.v.competency.export_portfolio(c.actor, c.params["student_id"])


# ===================================================================================== accounting: purchase orders (AC014) and errors (AC024)
@route(
    "GET",
    f"{API}/accounting-errors/catalogue",
    "Kinds of accounting error and how each is corrected",
    "Accounting errors",
)
def err_catalogue(c):
    return c.v.errors.error_catalogue()


@route(
    "POST",
    f"{API}/accounting-errors/diagnose",
    "Why might a trial balance be out by this amount?",
    "Accounting errors",
    body={"difference_minor": (int, True), "amounts": (list, False)},
)
def err_diagnose(c):
    return c.v.errors.diagnose_difference(
        c.body["difference_minor"], c.body.get("amounts") or []
    )


@route(
    "POST",
    f"{API}/companies/{{company_id}}/errors",
    "Log an accounting error found in the books",
    "Accounting errors",
    body={
        "kind": (str, True),
        "description": (str, True),
        "amount_minor": (int, True),
        "discovered_on": (str, True),
        "journal_id": (str, False),
    },
)
def err_log(c):
    b = c.body
    return {
        "id": c.v.errors.log_error(
            c.actor,
            c.params["company_id"],
            b["kind"],
            b["description"],
            b["amount_minor"],
            b["discovered_on"],
            b.get("journal_id"),
        )
    }


@route(
    "GET",
    f"{API}/companies/{{company_id}}/errors",
    "Errors register",
    "Accounting errors",
    query=("status",),
)
def err_list(c):
    return c.v.errors.list_errors(c.actor, c.params["company_id"], _q(c, "status"))


@route(
    "GET",
    f"{API}/companies/{{company_id}}/errors/summary",
    "Open / corrected / written-off by kind",
    "Accounting errors",
)
def err_summary(c):
    return c.v.errors.error_summary(c.actor, c.params["company_id"])


@route(
    "POST",
    f"{API}/companies/{{company_id}}/errors/{{error_id}}/suggestion",
    "Proposed correcting entry (nothing is posted)",
    "Accounting errors",
    body="object",
)
def err_suggest(c):
    return c.v.errors.suggest_correction(
        c.actor, c.params["company_id"], c.params["error_id"], **(c.body or {})
    )


@route(
    "POST",
    f"{API}/companies/{{company_id}}/errors/{{error_id}}/correct",
    "Post the correcting entry and close the error",
    "Accounting errors",
    body={"date": (str, True), "lines": (list, True), "reason": (str, True)},
)
def err_correct(c):
    return {
        "journal_id": c.v.errors.correct_error(
            c.actor,
            c.params["company_id"],
            c.params["error_id"],
            c.body["date"],
            c.body["lines"],
            c.body["reason"],
        )
    }


@route(
    "POST",
    f"{API}/companies/{{company_id}}/errors/{{error_id}}/write-off",
    "Write off an immaterial error (approver)",
    "Accounting errors",
    body={"reason": (str, True)},
)
def err_writeoff(c):
    c.v.errors.write_off_error(
        c.actor, c.params["company_id"], c.params["error_id"], c.body["reason"]
    )
    return {"status": "WRITTEN_OFF"}


@route(
    "POST",
    f"{API}/companies/{{company_id}}/trial-balance/check",
    "Compare a hand-prepared trial balance with the ledger",
    "Accounting errors",
    body={"prepared_rows": (list, True), "as_at": (str, False)},
)
def tb_check(c):
    return c.v.errors.compare_prepared_trial_balance(
        c.actor, c.params["company_id"], c.body["prepared_rows"], c.body.get("as_at")
    )


# ===================================================================================== printable documents
@route("GET", f"{API}/print/catalogue", "Every printable document type", "Printing")
def print_catalogue(c):
    return c.v.printing.catalogue()


@route(
    "POST",
    f"{API}/print/{{doc_type}}",
    "Render a document as PDF (JSON body = document parameters)",
    "Printing",
    body="object",
    query=("company_id",),
    response="pdf",
)
def print_document(c):
    body = dict(c.body or {})
    if (
        "company_id" in body
    ):  # the company comes from the query string; a body that repeats it used to crash the call (HTTP 500)
        if _q(c, "company_id") not in (None, body["company_id"]):
            raise ValidationFailed("company_id in the body does not match the query")
        body.pop("company_id")
    out = c.v.printing.render(
        c.actor, c.params["doc_type"], _q(c, "company_id") or None, **body
    )
    return Raw(
        out["pdf"],
        "application/pdf",
        {
            "Content-Disposition": f'inline; filename="{out["filename"]}"',
            "X-Verification": out["verification"],
        },
    )


@route("GET", f"{API}/print/log/list", "Print log", "Printing", query=("doc_type",))
def print_log(c):
    return c.v.printing.list_prints(c.actor, _q(c, "doc_type"))


@route(
    "GET",
    f"{API}/print/verify/{{code}}",
    "Check a paper copy: CURRENT or SUPERSEDED",
    "Printing",
)
def print_verify(c):
    return c.v.printing.reverify(c.actor, c.params["code"])


# ===================================================================================== API-key route
@route(
    "GET",
    f"{API}/public/health",
    "API-key probe: proves key auth, scope and rate limit",
    "Public API",
    auth="apikey",
    scope="analytics:read",
)
def public_health(c):
    p = c.principal
    return {
        "status": "ok",
        "institution_id": p.institution_id,
        "remaining": p.remaining,
    }


# ===================================================================================== MAU portal integration (VBI)
@route(
    "GET",
    "/integration/v1/health",
    "Integration liveness",
    "Integration",
    auth="public",
)
def integration_health(c):
    return {"status": "ok", "service": "virtual-business-lab"}


@route(
    "POST",
    "/integration/v1/sso",
    "Exchange a portal SSO assertion for a session token",
    "Integration",
    auth="public",
    body={"assertion": (str, True)},
)
def sso_exchange(c):
    return {"token": c.v.integration.sso_exchange(c.body["assertion"])}


@route(
    "POST",
    "/integration/v1/webhooks/portal",
    "Inbound portal event (HMAC signed, idempotent)",
    "Integration",
    auth="portal",
    raw_body=True,
)
def portal_webhook(c):
    try:
        event = json.loads(c.raw) if c.raw else {}
    except ValueError:
        raise ValidationFailed("webhook body is not valid JSON")
    h = c.headers
    return c.v.integration.handle_portal_event(
        h.get("x-portal-timestamp", ""),
        c.raw,
        h.get("x-portal-signature"),
        event,
        key_id_hint=h.get("x-portal-key-id"),
    )


@route(
    "GET", "/integration/v1/outbox", "Pending / failed outbound events", "Integration"
)
def outbox(c):
    from ..security import require

    require(c.actor, "user.manage")
    return c.v.integration.pending_outbound(limit=100)


@route(
    "GET",
    "/integration/v1/dashboard",
    "Sync health, counts, mappings, credentials",
    "Integration",
)
def integration_dashboard(c):
    return c.v.integration.dashboard(c.actor)


@route(
    "POST",
    "/integration/v1/resync/decisions",
    "Send events for decisions made before mapping existed",
    "Integration",
    query=("portal_student_id",),
)
def resync(c):
    return {
        "sent": c.v.assessment.resync_unsent_decisions(
            c.actor, _q(c, "portal_student_id")
        )
    }


@route(
    "GET",
    "/integration/v1/outbox/dead-letter",
    "Events that exhausted their retries",
    "Integration",
)
def dead_letter(c):
    return c.v.integration.dead_letter_events(c.actor)


@route(
    "POST",
    "/integration/v1/outbox/{event_id}/requeue",
    "Pull one dead-letter event back to PENDING",
    "Integration",
)
def requeue(c):
    c.v.integration.requeue_dead_letter_event(c.actor, c.params["event_id"])
    return {"status": "requeued"}


@route(
    "POST",
    "/integration/v1/courses",
    "Map a portal unit to a Lab programme/unit",
    "Integration",
    body={
        "portal_unit_id": (str, True),
        "portal_unit_code": (str, True),
        "programme_id": (str, True),
        "lab_unit_id": (str, False),
        "cohort_id": (str, False),
    },
)
def map_course(c):
    b = c.body
    return {
        "id": c.v.integration.create_course_mapping(
            c.actor,
            b["portal_unit_id"],
            b["portal_unit_code"],
            b["programme_id"],
            b.get("lab_unit_id"),
            b.get("cohort_id"),
        )
    }


@route(
    "POST",
    "/integration/v1/credentials",
    "Issue a rotating webhook credential (secret shown once)",
    "Integration",
    body={"direction": (str, True), "notes": (str, False)},
)
def issue_credential(c):
    return c.v.integration.issue_credential(
        c.actor, c.body["direction"], c.body.get("notes")
    )


@route(
    "GET",
    "/integration/v1/credentials",
    "List webhook credentials (never their secrets)",
    "Integration",
    query=("direction",),
)
def list_credentials(c):
    return c.v.integration.list_credentials(c.actor, _q(c, "direction"))


@route(
    "POST",
    "/integration/v1/credentials/{credential_id}/revoke",
    "Revoke a webhook credential",
    "Integration",
)
def revoke_credential(c):
    c.v.integration.revoke_credential(c.actor, c.params["credential_id"])
    return {"status": "revoked"}


@route(
    "GET",
    "/lab",
    "SSO landing page for the portal's Launch button",
    "Integration",
    auth="public",
    response="html",
)
def lab_bridge(c):
    path = os.path.join(os.path.dirname(__file__), "..", "static", "lab.html")
    with open(path, "rb") as fh:
        return Raw(fh.read(), "text/html; charset=utf-8")


# ===================================================================================== the web app (batch 32)
# The frontend is plain ES modules with no build step and no third-party code, so it runs wherever the backend runs (Termux included).
# One page at /app and a flat folder of assets at /app/{asset}. Only file names matching ASSET_NAME that exist in static/app are served,
# so a path value can never walk out of the folder. The CSP lets the page load only its own scripts and styles and talk only to this host.
APP_DIR = os.path.realpath(
    os.path.join(os.path.dirname(__file__), "..", "static", "app")
)
ASSET_NAME = re.compile(
    r"^[a-z][a-z0-9-]{0,40}\.(js|css|svg|webmanifest|png|jpg|woff2)$"
)
ASSET_TYPES = {
    "js": "text/javascript; charset=utf-8",
    "css": "text/css; charset=utf-8",
    "svg": "image/svg+xml",
    "webmanifest": "application/manifest+json",
    "png": "image/png",
    "jpg": "image/jpeg",
    "woff2": "font/woff2",
}
APP_CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; "
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'self'"
)


def _app_file(name):
    path = os.path.realpath(os.path.join(APP_DIR, name))
    if os.path.dirname(path) != APP_DIR or not os.path.isfile(path):
        raise NotFound("page")
    with open(path, "rb") as fh:
        return fh.read()


@route(
    "GET",
    "/app",
    "The Virtual Business Lab web app",
    "Web app",
    auth="public",
    response="html",
)
def web_app(c):
    return Raw(
        _app_file("index.html"),
        "text/html; charset=utf-8",
        {"Content-Security-Policy": APP_CSP},
    )


@route(
    "GET",
    "/app/{asset}",
    "Script and style files of the web app",
    "Web app",
    auth="public",
    response="file",
)
def web_app_asset(c):
    name = c.params["asset"]
    if not ASSET_NAME.match(name):
        raise NotFound("page")
    headers = {"Content-Security-Policy": APP_CSP}
    if (
        name == "sw.js"
    ):  # batch 44 (FE-FND-26): the page is /app and the worker is /app/sw.js, so it needs leave to control /app itself
        headers["Service-Worker-Allowed"] = "/app"
    return Raw(_app_file(name), ASSET_TYPES[name.rsplit(".", 1)[1]], headers)


from . import (
    routes_read,
    routes_webhooks,
    routes_team,
    routes_ai,
    routes_exchange,
    routes_email,
    routes_sim,
    routes_integrations,
    routes_assist,
    routes_accounting,
    routes_ops,
    routes_registers,
    routes_mgmt_audit,
    routes_batch40,
    routes_batch41,
    routes_batch45,
    routes_batch48,
    routes_batch49,
    routes_batch50,
    routes_batch52,
)  # noqa: E402,F401 - register the remaining routes on import
