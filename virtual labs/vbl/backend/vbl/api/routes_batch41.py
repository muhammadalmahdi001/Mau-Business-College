"""Batch 41 - the routes the web app was still blocked on.

Checklist rows: FE-AUTH-13 (forgot password), FE-ADM-05 (system configuration, flags, API keys, error log), FE-ADM-07 (audit explorer),
FE-ASM-05 (sampling for moderation), FE-CO-06/09/10 (branches, business calendar, cost and profit centres, business units), FE-DASH-02
(deadlines and tasks), FE-ANL-04 (saved reports and schedules), FE-ACC-13 (supporting schedules, statement review) and the dedicated actions
behind the register-driven rows (CRM, collaboration, projects, documents, warehouse, HR, learning).

Handlers hold no rules: each calls one existing service as the signed-in person; the service enforces permission, tenant isolation, status
guards and audit. The two password routes are public (a person who cannot sign in has no token) and are throttled before the service runs.
"""

from ..errors import ValidationFailed
from .routes import API, Resp, route
from .routes_ops import INT, STR, b, q, _p
from .routes_ops import W as _W


def _done(x):
    """Several services return nothing on success; the API says so instead of sending an empty body."""
    return {"status": "done"} if x is None else x


def W(method, path, summary, tag, call, body=None, query=(), status=200, paged=False):
    _W(
        method,
        path,
        summary,
        tag,
        lambda c, co: _done(call(c, co)),
        body,
        query,
        status,
        paged,
    )


OPT = (str, False)


def _need(c, name):
    v = q(c, name)
    if not v:
        raise ValidationFailed(f"query parameter {name} is required")
    return v


def _flag(c, name):
    v = q(c, name)
    if v in (None, "", "false", "0"):
        return False
    if v in ("true", "1"):
        return True
    raise ValidationFailed(f"{name} must be true or false")


# ============================================================================================ forgot password (public)
AU = "Authentication"


@route(
    "POST",
    f"{API}/auth/forgot-password",
    "Ask for a password reset link (the answer never says whether the address has an account)",
    AU,
    auth="public",
    body={"email": (str, True)},
)
def forgot_password(c):
    c.gateway.throttle_reset(c.ip, c.body["email"])
    return c.v.pwreset.request(c.body["email"])


@route(
    "POST",
    f"{API}/auth/reset-password",
    "Choose a new password with a reset link's token (single use, 30 minutes; ends every session)",
    AU,
    auth="public",
    body={"token": (str, True), "new_password": (str, True)},
)
def reset_password(c):
    c.gateway.throttle_reset(c.ip, None)
    return c.v.pwreset.complete(c.body["token"], c.body["new_password"])


# ============================================================================================ system configuration (institution administrator)
SY = "System configuration"


@route(
    "GET",
    f"{API}/admin/config",
    "Configuration values of the institution (secrets are masked)",
    SY,
    query=("namespace",),
)
def config_list(c):
    return {"items": c.v.settings.list_config(c.actor, c.query.get("namespace"))}


@route(
    "PUT",
    f"{API}/admin/config/{{namespace}}/{{key}}",
    "Set one configuration value",
    SY,
    body={"value": (object, True)},
)
def config_set(c):
    c.v.settings.set_config(
        c.actor, c.params["namespace"], c.params["key"], c.body["value"]
    )
    return {"status": "saved"}


@route("GET", f"{API}/admin/flags", "Feature flags with their rollout percentages", SY)
def flags_list(c):
    return {
        "items": [
            {**f, "enabled": bool(f["enabled"])}
            for f in c.v.settings.list_flags(c.actor)
        ]
    }


@route(
    "PUT",
    f"{API}/admin/flags/{{name}}",
    "Switch a feature flag or change its rollout percentage",
    SY,
    body={"enabled": (bool, True), "rollout_pct": (int, False)},
)
def flag_set(c):
    c.v.settings.set_flag(
        c.actor, c.params["name"], c.body["enabled"], c.body.get("rollout_pct", 100)
    )
    return {"status": "saved"}


@route(
    "GET", f"{API}/flags/{{name}}", "Is a feature on for me? (any signed-in person)", SY
)
def flag_check(c):
    return {
        "name": c.params["name"],
        "enabled": c.v.settings.is_enabled(c.actor, c.params["name"]),
    }


@route("GET", f"{API}/admin/api-keys", "API keys (the secret is never shown again)", SY)
def keys_list(c):
    return {"items": c.v.settings.list_api_keys(c.actor)}


@route(
    "POST",
    f"{API}/admin/api-keys",
    "Create an API key; the secret is returned once",
    SY,
    body={"name": (str, True), "scopes": (list, True), "expires_in_days": (int, False)},
)
def key_create(c):
    return Resp(
        c.v.settings.create_api_key(
            c.actor, c.body["name"], c.body["scopes"], c.body.get("expires_in_days")
        ),
        201,
    )


@route("POST", f"{API}/admin/api-keys/{{key_id}}/revoke", "Revoke an API key", SY)
def key_revoke(c):
    c.v.settings.revoke_api_key(c.actor, c.params["key_id"])
    return {"status": "revoked"}


@route(
    "GET",
    f"{API}/admin/errors",
    "Logged errors (open ones by default) and a summary",
    SY,
    query=("all",),
)
def errors_list(c):
    return {
        "items": c.v.settings.list_errors(c.actor, unresolved_only=not _flag(c, "all")),
        "summary": c.v.settings.error_summary(c.actor),
    }


@route(
    "POST",
    f"{API}/admin/errors/{{error_id}}/resolve",
    "Mark a logged error resolved",
    SY,
)
def error_resolve(c):
    c.v.settings.resolve_error(c.actor, c.params["error_id"])
    return {"status": "resolved"}


@route(
    "GET",
    f"{API}/admin/rate-limits",
    "The request limits this deployment applies (set by the host, not editable here)",
    SY,
)
def rate_limits(c):
    from .. import gateway as g

    c.v.settings._admin(c.actor)
    return {
        "editable": False,
        "window_seconds": g.WINDOW,
        "per_user": g.USER_LIMIT,
        "per_api_key": g.KEY_LIMIT,
        "login_per_ip": g.LOGIN_IP_LIMIT,
        "login_per_account": g.LOGIN_ACCOUNT_LIMIT,
        "reset_per_ip": g.RESET_IP_LIMIT,
        "reset_per_account": g.RESET_ACCOUNT_LIMIT,
        "note": "Limits are environment settings of the deployment (VBL_USER_RATE, VBL_KEY_RATE, VBL_LOGIN_*, VBL_RESET_*, VBL_RATE_WINDOW).",
    }


# ============================================================================================ audit explorer
AX = "Audit explorer"


@route(
    "GET",
    f"{API}/audit/events",
    "Audit events of the institution, newest first, filtered by action, entity or record",
    AX,
    query=("action", "entity", "entity_id", "limit", "offset"),
)
def audit_events(c):
    from ..audit import list_events

    lim, off = q_int(c, "limit", 50), q_int(c, "offset", 0)
    rows = list_events(
        c.v.db,
        c.actor,
        c.query.get("action"),
        c.query.get("entity"),
        c.query.get("entity_id"),
        lim + 1,
        off,
    )
    more = len(rows) > lim
    return {"items": rows[:lim], "limit": lim, "offset": off, "has_more": more}


@route(
    "GET",
    f"{API}/audit/verify",
    "Re-check the whole audit chain; says whether it is intact (not where, so other institutions' volumes stay private)",
    AX,
)
def audit_verify(c):
    from ..audit import verify_chain
    from ..security import require

    require(c.actor, "audit.read")
    ok, bad = verify_chain(c.v.db)
    out = {
        "intact": ok,
        "checked_events": c.v.db.one("SELECT COUNT(*) n FROM audit_events")["n"]
        if c.actor.institution_id is None
        else None,
    }
    if (
        not ok and c.actor.institution_id is None
    ):  # only the platform operator sees where the chain breaks
        out["first_bad_seq"] = bad
    return out


def q_int(c, name, default):
    v = c.query.get(name)
    if v is None:
        return default
    if not v.isdigit():
        raise ValidationFailed(f"{name} must be a non-negative whole number")
    return min(int(v), 200) if name == "limit" else int(v)


# ============================================================================================ quality: sampling (moderation, appeals and reviews use the institution registers)
QA = "Assessment quality"


@route(
    "POST",
    f"{API}/quality/samples",
    "Draw a reproducible sample of decided attempts or evidence not sampled before (staff)",
    QA,
    body={
        "sample_kind": (str, True),
        "pct": (int, True),
        "seed": (int, True),
        "batch": (str, True),
    },
)
def draw_sample(c):
    b_ = c.body
    return Resp(
        {
            "items": c.v.registers.draw_sample(
                c.actor, b_["sample_kind"], b_["pct"], b_["seed"], b_["batch"]
            )
        },
        201,
    )


# ============================================================================================ company structure, calendar, deadlines
K = "Company structure"
W(
    "GET",
    "/calendar",
    "Business calendar: events and period ends in a window",
    K,
    lambda c, co: {
        "items": c.v.enterprise.calendar(
            c.actor, co, _need(c, "from_date"), _need(c, "to_date")
        )
    },
    ("from_date", "to_date"),
)
W(
    "POST",
    "/calendar/sync-tasks",
    "Turn events happening soon into tasks (once each)",
    K,
    lambda c, co: {
        "created": c.v.enterprise.sync_calendar_tasks(
            c.actor, co, c.body["as_of"], b(c, "within_days", 7)
        )
    },
    {"as_of": STR, "within_days": (int, False)},
)
W(
    "GET",
    "/org/cost-centres/{cc_id}/report",
    "Spend against budget for a cost centre",
    K,
    lambda c, co: c.v.enterprise.cost_centre_report(
        c.actor, co, _p(c, "cc_id"), _need(c, "from_date"), _need(c, "to_date")
    ),
    ("from_date", "to_date"),
)
W(
    "GET",
    "/org/profit-centres/{pc_id}/report",
    "Won business against target for a profit centre in a month",
    K,
    lambda c, co: c.v.enterprise.profit_centre_report(
        c.actor, co, _p(c, "pc_id"), _need(c, "period")
    ),
    ("period",),
)
W(
    "GET",
    "/org/business-units/{unit_id}/report",
    "A business unit's cost and profit centres rolled up",
    K,
    lambda c, co: c.v.enterprise.business_unit_report(
        c.actor, co, _p(c, "unit_id"), _need(c, "from_date"), _need(c, "to_date")
    ),
    ("from_date", "to_date"),
)
W(
    "GET",
    "/org/branches/{branch_id}/report",
    "A branch and what is attached to it",
    K,
    lambda c, co: c.v.enterprise.branch_report(c.actor, co, _p(c, "branch_id")),
)
W(
    "GET",
    "/deadlines",
    "Open tasks, actions, project tasks and calendar dates coming up, with what is overdue",
    K,
    lambda c, co: c.v.deadlines.upcoming(c.actor, co, _need(c, "as_of"), q_days(c)),
    ("as_of", "within_days"),
)


def q_days(c):
    v = c.query.get("within_days")
    if v is None:
        return 14
    if not v.isdigit() or not 1 <= int(v) <= 365:
        raise ValidationFailed("within_days must be a whole number of days, 1 to 365")
    return int(v)


@route(
    "GET",
    f"{API}/my/deadlines",
    "My deadlines across every company I can open, plus scenario runs that are due",
    "Student",
)
def my_deadlines(c):
    return c.v.deadlines.mine(c.actor, _need(c, "as_of"), q_days(c))


# ============================================================================================ reports: dashboards, saved reports, schedules, statement review
R = "Reports"
W(
    "GET",
    "/reports/dashboards/{name}",
    "One of the six operational dashboards (ENTERPRISE, FINANCIAL, SALES, PROCUREMENT, INVENTORY, HR)",
    R,
    lambda c, co: c.v.enterprise.dashboard(
        c.actor, co, _p(c, "name").upper(), _need(c, "today")
    ),
    ("today",),
)
W(
    "GET",
    "/reports/saved/{report_id}/run",
    "Run a saved report definition",
    R,
    lambda c, co: c.v.enterprise.run_saved_report(
        c.actor, co, _p(c, "report_id"), _need(c, "today")
    ),
    ("today",),
)
W(
    "POST",
    "/reports/schedules/run-due",
    "Run every active schedule that is due and roll each one forward",
    R,
    lambda c, co: {
        "items": c.v.enterprise.run_due_reports(c.actor, co, c.body["as_of"])
    },
    {"as_of": STR},
)
W(
    "GET",
    "/reports/supporting-schedules",
    "The schedules behind the balance sheet: ageing, inventory, trial balance",
    R,
    lambda c, co: c.v.enterprise.supporting_schedules(c.actor, co, _need(c, "as_at")),
    ("as_at",),
)
W(
    "GET",
    "/reports/statement-review",
    "Automatic checks a reviewer starts from",
    R,
    lambda c, co: c.v.enterprise.run_fs_review_checks(
        c.actor, co, _need(c, "from_date"), _need(c, "to_date")
    ),
    ("from_date", "to_date"),
)

# ============================================================================================ sales and procurement actions
S = "Sales and procurement"
W(
    "GET",
    "/sales/pipeline",
    "Weighted pipeline forecast from open opportunities",
    S,
    lambda c, co: c.v.enterprise.pipeline_forecast(c.actor, co),
)
W(
    "GET",
    "/sales/targets",
    "Target attainment for a month",
    S,
    lambda c, co: c.v.enterprise.target_attainment(c.actor, co, _need(c, "period")),
    ("period",),
)
W(
    "POST",
    "/sales/commission-simulation",
    "Simulate a commission on sales using tiers (nothing is posted)",
    S,
    lambda c, co: c.v.enterprise.simulate_commission(
        c.actor, c.body["sales_minor"], c.body["tiers"]
    ),
    {"sales_minor": INT, "tiers": (list, True)},
)
W(
    "GET",
    "/sales/price",
    "The price that applies to a product on a date (and for a customer, if given)",
    S,
    lambda c, co: c.v.enterprise.price_for(
        c.actor, co, _need(c, "product_id"), _need(c, "on_date"), q(c, "customer_id")
    ),
    ("product_id", "on_date", "customer_id"),
)
W(
    "POST",
    "/contracts/{contract_id}/renew",
    "Renew a contract to a new end date",
    S,
    lambda c, co: c.v.enterprise.renew_contract(
        c.actor,
        co,
        _p(c, "contract_id"),
        c.body["new_end_date"],
        b(c, "value_minor"),
        b(c, "kind", "customer_contract"),
    ),
    {"new_end_date": STR, "value_minor": (int, False), "kind": OPT},
)
W(
    "POST",
    "/purchase-returns/{rid}/ship-back",
    "Ship a purchase return back (the only way it reaches SHIPPED_BACK)",
    S,
    lambda c, co: c.v.enterprise.ship_back(c.actor, co, _p(c, "rid"), c.body["date"]),
    {"date": STR},
)
W(
    "POST",
    "/dispatches/{rid}/dispatch",
    "Dispatch goods (the only way a dispatch reaches DISPATCHED)",
    S,
    lambda c, co: c.v.enterprise.dispatch_goods(
        c.actor, co, _p(c, "rid"), c.body["date"]
    ),
    {"date": STR},
)

# ============================================================================================ warehouse
WH = "Warehouse"
W(
    "GET",
    "/warehouses/stock",
    "Stock by warehouse (all, or one with warehouse_id)",
    WH,
    lambda c, co: c.v.enterprise.warehouse_stock(c.actor, co, q(c, "warehouse_id")),
    ("warehouse_id",),
)
W(
    "GET",
    "/bins/{bin_id}/contents",
    "What is in a bin",
    WH,
    lambda c, co: c.v.enterprise.bin_contents(c.actor, co, _p(c, "bin_id")),
)
W(
    "POST",
    "/bins/{bin_id}/put",
    "Put stock into a bin",
    WH,
    lambda c, co: c.v.enterprise.bin_put(
        c.actor, co, _p(c, "bin_id"), c.body["product_id"], c.body["qty"]
    ),
    {"product_id": STR, "qty": INT},
)
W(
    "POST",
    "/bins/{bin_id}/take",
    "Take stock out of a bin",
    WH,
    lambda c, co: c.v.enterprise.bin_take(
        c.actor, co, _p(c, "bin_id"), c.body["product_id"], c.body["qty"]
    ),
    {"product_id": STR, "qty": INT},
)

# ============================================================================================ collaboration, approvals, workflow
T = "Collaboration"
W(
    "GET",
    "/notifications/mine",
    "My notifications in this company",
    T,
    lambda c, co: {
        "items": c.v.enterprise.my_notifications(c.actor, co, _flag(c, "unread_only"))
    },
    ("unread_only",),
)
W(
    "POST",
    "/meetings/{meeting_id}/minutes",
    "Record the minutes and the actions agreed",
    T,
    lambda c, co: c.v.enterprise.record_minutes(
        c.actor, co, _p(c, "meeting_id"), c.body["minutes"]
    ),
    {"minutes": STR},
)
W(
    "GET",
    "/actions/open",
    "Open action items at a date",
    T,
    lambda c, co: c.v.enterprise.open_actions(c.actor, co, _need(c, "as_of")),
    ("as_of",),
)
W(
    "GET",
    "/actions/overdue",
    "Action items past their due date",
    T,
    lambda c, co: {
        "items": c.v.enterprise.overdue_actions(c.actor, co, _need(c, "today"))
    },
    ("today",),
)
W(
    "GET",
    "/approvals/approver",
    "Who must approve a document of this type and amount",
    T,
    lambda c, co: (
        c.v.enterprise.approver_for(
            c.actor, co, _need(c, "document_type"), int(_need(c, "amount_minor"))
        )
        or {
            "rule_id": None,
            "approver_role": None,
            "detail": "no active approval rule covers this document type and amount",
        }
    ),
    ("document_type", "amount_minor"),
)


def _advanced(c, co):
    """Advance, then say where the instance now stands (it used to answer {"status": "done"} and nothing else)."""
    c.v.enterprise.advance_workflow(c.actor, co, _p(c, "instance_id"), b(c, "note"))
    r = c.v.enterprise._load(co, _p(c, "instance_id"))
    return {
        "status": r["status"],
        "stage": r["data"].get("stage"),
        "stage_index": r["data"].get("stage_index"),
    }


W(
    "POST",
    "/workflows/{instance_id}/advance",
    "Advance a workflow instance one step",
    T,
    lambda c, co: _advanced(c, co),
    {"note": OPT},
)
W(
    "POST",
    "/escalations/run",
    "Run the escalation rules for a date",
    T,
    lambda c, co: c.v.enterprise.run_escalations(c.actor, co, c.body["as_of"]),
    {"as_of": STR},
)

# ============================================================================================ projects, documents, HR
P = "Projects, documents and people"
W(
    "GET",
    "/projects/{project_id}/status",
    "Progress, milestones and budget position of a project",
    P,
    lambda c, co: c.v.enterprise.project_status(c.actor, co, _p(c, "project_id")),
)
W(
    "POST",
    "/projects/{project_id}/status-reports",
    "Produce (and optionally file) a project status report",
    P,
    lambda c, co: c.v.enterprise.project_status_report(
        c.actor, co, _p(c, "project_id"), c.body["as_of"], bool(b(c, "persist", False))
    ),
    {"as_of": STR, "persist": (bool, False)},
)
W(
    "GET",
    "/search",
    "Search everything the company holds (documents, records, people, items)",
    P,
    lambda c, co: c.v.enterprise.search_company(c.actor, co, _need(c, "q")),
    ("q",),
)
W(
    "GET",
    "/documents/search",
    "Search documents by title, content and tags",
    P,
    lambda c, co: c.v.enterprise.search_documents(c.actor, co, _need(c, "q")),
    ("q",),
)
W(
    "GET",
    "/vacancies/{vacancy_id}/pipeline",
    "Applicants by stage for a vacancy",
    P,
    lambda c, co: c.v.enterprise.vacancy_pipeline(c.actor, co, _p(c, "vacancy_id")),
)
W(
    "GET",
    "/employees/{employee_id}/file",
    "An employee's file: records held about them",
    P,
    lambda c, co: c.v.enterprise.employee_file(c.actor, co, _p(c, "employee_id")),
)
W(
    "POST",
    "/onboarding/{onboarding_id}/steps",
    "Complete an onboarding step (the only way the checklist moves)",
    P,
    lambda c, co: c.v.enterprise.complete_onboarding_step(
        c.actor, co, _p(c, "onboarding_id"), c.body["step"]
    ),
    {"step": STR},
)

# ============================================================================================ learning (institution level)
L = "Learning"


@route(
    "GET",
    f"{API}/units/{{unit_id}}/objective-coverage",
    "Which objectives of a unit have materials and evidence behind them",
    L,
)
def objective_coverage(c):
    return c.v.registers.objective_coverage(c.actor, c.params["unit_id"])


@route(
    "GET",
    f"{API}/students/{{student_id}}/learning-progress/{{unit_id}}",
    "A student's progress through a unit",
    L,
)
def learning_progress(c):
    return c.v.registers.learning_progress(
        c.actor, c.params["student_id"], c.params["unit_id"]
    )


@route(
    "GET",
    f"{API}/learning/search",
    "Search materials, notes and bookmarks",
    L,
    query=("q",),
)
def learning_search(c):
    return c.v.registers.search_learning(c.actor, _need(c, "q"))


@route(
    "GET",
    f"{API}/students/{{student_id}}/workload",
    "A student's open runs and what is due",
    L,
)
def student_workload(c):
    return c.v.registers.student_workload(c.actor, c.params["student_id"])
