"""Batch 45 - the routes the web app was blocked on (see audit.md, batch 45).

Rows: FE-AUTH-11 (device trust/revoke), FE-ADM-06 (API keys), FE-INV-05 (damage write-off, obsolete stock, warehouse transfer), FE-LRN-02
(shelf note), FE-ATT-01/02 (placements, attendance, logbook, sign-off, employer feedback, supervisor inbox), FE-ACC-02 (rename account),
FE-ACC-04 (period lock), FE-ACC-13 (reviewer sign-off), FE-ADM-01 (role change), FE-CO-04 (departments and positions), FE-AI-02/04 (flag, kill switch).

Handlers hold no rules: each calls one existing service as the signed-in person; the service enforces permission, tenant isolation,
status guards and audit.
"""

from ..errors import ValidationFailed
from .routes import API, Resp, page, route
from .routes_ops import INT, STR, W, b, q, _p
from .routes_batch41 import _need

OPT = (str, False)


def _unset():
    from ..services.batch45 import UNSET

    return UNSET


def _opt(c, name):
    """Value of an optional body field, or the 'not sent' marker. A sent null is a real value (it clears the field)."""
    return c.body[name] if name in c.body else _unset()


# ================================================================================================ devices (FE-AUTH-11)
SE = "Security"


@route(
    "POST",
    f"{API}/security/devices/{{device}}/trust",
    "Trust one of your devices (skips the extra sign-in checks for it)",
    SE,
)
def b45_device_trust(c):
    c.v.secctl.trust_device(c.actor, c.params["device"])
    return {"device": c.params["device"], "trusted": True}


@route(
    "DELETE",
    f"{API}/security/devices/{{device}}",
    "Sign a device out everywhere and withdraw its trust (administrators may pass user_id)",
    SE,
    query=("user_id",),
)
def b45_device_revoke(c):
    n = c.v.secctl.revoke_device(c.actor, c.params["device"], c.query.get("user_id"))
    return {"device": c.params["device"], "sessions_revoked": n}


# ================================================================================================ API keys (FE-ADM-06): the /api-keys names
AK = "System configuration"


@route("GET", f"{API}/api-keys", "API keys (the secret is never shown again)", AK)
def b45_keys_list(c):
    return {"items": c.v.settings.list_api_keys(c.actor)}


@route(
    "POST",
    f"{API}/api-keys",
    "Create an API key; the secret is returned once",
    AK,
    body={"name": STR, "scopes": (list, True), "expires_in_days": (int, False)},
)
def b45_key_create(c):
    return Resp(
        c.v.settings.create_api_key(
            c.actor, c.body["name"], c.body["scopes"], c.body.get("expires_in_days")
        ),
        201,
    )


@route("DELETE", f"{API}/api-keys/{{key_id}}", "Revoke an API key", AK)
def b45_key_revoke(c):
    c.v.settings.revoke_api_key(c.actor, c.params["key_id"])
    return {"status": "revoked"}


@route(
    "POST",
    f"{API}/api-keys/{{key_id}}/rotate",
    "Replace a key: same name, scopes and remaining life; the old key is revoked; the new secret is shown once",
    AK,
)
def b45_key_rotate(c):
    return Resp(c.v.b45.rotate_api_key(c.actor, c.params["key_id"]), 201)


# ================================================================================================ shelf note (FE-LRN-02)
@route(
    "PATCH",
    f"{API}/me/shelf/{{item_id}}",
    "Change the note on a saved item (the item must already be on your shelf)",
    "Library",
    body={"note": (str, False)},
)
def b45_shelf_note(c):
    return c.v.b45.shelf_note(c.actor, c.params["item_id"], c.body.get("note"))


# ================================================================================================ inventory (FE-INV-05)
IV = "Inventory"
W(
    "POST",
    "/inventory/damaged/{record_id}/write-off",
    "Write assessed damaged stock off (posts to the ledger; a different person from the reporter)",
    IV,
    lambda c, co: (
        c.v.enterprise.write_off_damaged(
            c.actor, co, _p(c, "record_id"), c.body["date"]
        )
        or {"status": "WRITTEN_OFF"}
    ),
    {"date": STR},
)


def _idle(c):
    v = q(c, "idle_days")
    if v is None:
        return 180
    if not v.isdigit() or not 1 <= int(v) <= 3650:
        raise ValidationFailed(
            "idle_days must be a whole number of days between 1 and 3650"
        )
    return int(v)


W(
    "GET",
    "/inventory/obsolete",
    "Stock with no dispatch for idle_days (default 180) and a suggested provision",
    IV,
    lambda c, co: c.v.enterprise.obsolete_stock_report(
        c.actor, co, _need(c, "as_of"), _idle(c)
    ),
    ("as_of", "idle_days"),
)
W(
    "GET",
    "/inventory/transfers",
    "Warehouse transfers (optionally one status)",
    IV,
    lambda c, co: c.v.enterprise.list(c.actor, co, "stock_transfer", q(c, "status")),
    ("status",),
    paged=True,
)
W(
    "POST",
    "/inventory/transfers",
    "Request a transfer between two warehouses",
    IV,
    lambda c, co: {
        "id": c.v.enterprise.create(
            c.actor,
            co,
            "stock_transfer",
            {
                k: c.body[k]
                for k in ("product", "qty", "from_warehouse", "to_warehouse")
            },
        )
    },
    {"product": STR, "qty": INT, "from_warehouse": STR, "to_warehouse": STR},
    status=201,
)
W(
    "POST",
    "/inventory/transfers/{record_id}/send",
    "Send a requested transfer: stock leaves the source warehouse",
    IV,
    lambda c, co: (
        c.v.enterprise.send_transfer(c.actor, co, _p(c, "record_id"))
        or {"status": "IN_TRANSIT"}
    ),
)
W(
    "POST",
    "/inventory/transfers/{record_id}/receive",
    "Receive a transfer in transit: stock arrives in the destination warehouse",
    IV,
    lambda c, co: (
        c.v.enterprise.receive_transfer(c.actor, co, _p(c, "record_id"))
        or {"status": "RECEIVED"}
    ),
)

# ================================================================================================ accounts and periods (FE-ACC-02, FE-ACC-04, FE-ACC-13)
AC = "Accounting"
W(
    "PUT",
    "/accounts/{account_id}",
    "Rename an account (name only; the code never changes; control accounts are refused)",
    AC,
    lambda c, co: c.v.b45.update_account(
        c.actor, co, _p(c, "account_id"), c.body["name"]
    ),
    {"name": STR},
)
W(
    "POST",
    "/periods/{period_id}/lock",
    "Lock a closed period: reopen can no longer undo it",
    AC,
    lambda c, co: c.v.b45.lock_period(
        c.actor, co, _p(c, "period_id"), c.body.get("reason")
    ),
    {"reason": OPT},
)
W(
    "POST",
    "/periods/{period_id}/unlock",
    "Unlock a locked period (needs the unlock permission and a reason); it stays closed",
    AC,
    lambda c, co: c.v.b45.unlock_period(
        c.actor, co, _p(c, "period_id"), c.body["reason"]
    ),
    {"reason": STR},
)
W(
    "POST",
    "/periods/lock-through",
    "Lock every closed period that ends on or before a date",
    AC,
    lambda c, co: c.v.b45.lock_periods_through(c.actor, co, c.body["through_date"]),
    {"through_date": STR},
)
W(
    "GET",
    "/periods/lock-history",
    "Every lock and unlock, with who and why (optionally one period)",
    AC,
    lambda c, co: c.v.b45.period_lock_history(c.actor, co, q(c, "period_id")),
    ("period_id",),
    paged=True,
)
W(
    "POST",
    "/reports/statement-review/signoff",
    "Reviewer sign-off on the automatic statement checks (approve, or request changes with a note)",
    AC,
    lambda c, co: c.v.b45.signoff_statements(
        c.actor,
        co,
        c.body["from_date"],
        c.body["to_date"],
        c.body["decision"],
        c.body.get("note"),
    ),
    {"from_date": STR, "to_date": STR, "decision": STR, "note": OPT},
    status=201,
)
W(
    "GET",
    "/reports/statement-review/signoffs",
    "Sign-offs recorded for the company (optionally for one to_date)",
    AC,
    lambda c, co: c.v.b45.list_signoffs(c.actor, co, q(c, "to_date")),
    ("to_date",),
    paged=True,
)

# ================================================================================================ departments and positions (FE-CO-04)
OR = "Company"
W(
    "PUT",
    "/departments/{department_id}",
    "Rename a department or move it under another (parent_id null makes it a top-level department)",
    OR,
    lambda c, co: c.v.b45.update_department(
        c.actor, co, _p(c, "department_id"), _opt(c, "name"), _opt(c, "parent_id")
    ),
    {"name": OPT, "parent_id": OPT},
)
W(
    "DELETE",
    "/departments/{department_id}",
    "Delete a department that nothing refers to",
    OR,
    lambda c, co: c.v.b45.delete_department(c.actor, co, _p(c, "department_id")),
)
W(
    "PUT",
    "/positions/{position_id}",
    "Retitle a position, move it to another department, or change who it reports to (null clears)",
    OR,
    lambda c, co: c.v.b45.update_position(
        c.actor,
        co,
        _p(c, "position_id"),
        _opt(c, "title"),
        _opt(c, "department_id"),
        _opt(c, "reports_to"),
    ),
    {"title": OPT, "department_id": OPT, "reports_to": OPT},
)
W(
    "DELETE",
    "/positions/{position_id}",
    "Delete a position that nothing refers to",
    OR,
    lambda c, co: c.v.b45.delete_position(c.actor, co, _p(c, "position_id")),
)

# ================================================================================================ users (FE-ADM-01)
AD = "Administration"


@route(
    "PUT",
    f"{API}/users/{{user_id}}/role",
    "Change a user's role (reason required; never the last administrator; their sessions end)",
    AD,
    body={"role": STR, "reason": STR},
)
def b45_user_role(c):
    return c.v.b45.change_user_role(
        c.actor, c.params["user_id"], c.body["role"], c.body["reason"]
    )


# ================================================================================================ AI (FE-AI-02, FE-AI-04)
AI = "AI"


@route(
    "POST",
    f"{API}/ai/turns/{{turn_id}}/flag",
    "Flag an AI answer you were shown; it joins the human review queue",
    AI,
    body={"reason": STR},
)
def b45_ai_flag(c):
    return Resp(
        c.v.b45.flag_ai_turn(c.actor, c.params["turn_id"], c.body["reason"]), 201
    )


@route(
    "GET",
    f"{API}/ai/enabled",
    "Is the assistant switched on for the institution? (any signed-in person)",
    AI,
)
def b45_ai_enabled(c):
    return c.v.b45.ai_status(c.actor)


@route(
    "PUT",
    f"{API}/ai/enabled",
    "Switch the assistant on or off for the institution (administrators; a reason is required to switch off)",
    AI,
    body={"enabled": (bool, True), "reason": OPT},
)
def b45_ai_enable(c):
    return c.v.b45.set_ai_enabled(c.actor, c.body["enabled"], c.body.get("reason"))


# ================================================================================================ industrial attachment (FE-ATT-01, FE-ATT-02)
AT = "Attachment"
P = f"{API}/attachments/placements"


@route(
    "POST",
    P,
    "Propose a placement (students propose their own; staff for anyone)",
    AT,
    body={
        "student": STR,
        "employer": STR,
        "start_date": STR,
        "end_date": STR,
        "supervisor": OPT,
        "opportunity": OPT,
        "hours_per_week": (object, False),
    },
)
def b45_placement_create(c):
    return Resp(c.v.attach.create_placement(c.actor, dict(c.body)), 201)


def _placement_action(action, summary, with_reason):
    def handler(c):
        return c.v.attach.placement_action(
            c.actor, c.params["placement_id"], action, c.body.get("reason")
        )

    handler.__name__ = "b45_placement_" + action
    route(
        "POST",
        f"{P}/{{placement_id}}/{action}",
        summary,
        AT,
        body={"reason": (str, with_reason)} if with_reason else {"reason": OPT},
    )(handler)


_placement_action(
    "approve",
    "Approve a proposed placement (a different person from the proposer)",
    False,
)
_placement_action("activate", "Start an approved placement", False)
_placement_action(
    "cancel", "Cancel a placement that has not finished (reason required)", True
)
_placement_action(
    "complete",
    "Complete a placement: needs the supervisor assessment, no open incidents, verified tasks and a signed-off logbook",
    False,
)


@route(
    "GET",
    f"{P}/{{placement_id}}/summary",
    "Hours, logbook, tasks, incidents and what is still missing for one placement",
    AT,
)
def b45_placement_summary(c):
    return c.v.attach.summary(c.actor, c.params["placement_id"])


@route(
    "POST",
    f"{P}/{{placement_id}}/records/{{kind}}",
    "Add a record to a placement (attendance_log, logbook_entry, placement_task, workplace_evidence, "
    "supervisor_assessment, placement_incident, employer_feedback, placement_competency)",
    AT,
    body={"data": (dict, True)},
)
def b45_placement_record(c):
    return Resp(
        c.v.attach.add_record(
            c.actor, c.params["placement_id"], c.params["kind"], c.body["data"]
        ),
        201,
    )


def _named_record(path, kind, summary, body):
    def handler(c):
        return Resp(
            c.v.attach.add_record(
                c.actor, c.params["placement_id"], kind, dict(c.body)
            ),
            201,
        )

    handler.__name__ = "b45_add_" + path
    route("POST", f"{P}/{{placement_id}}/{path}", summary, AT, body=body)(handler)


_named_record(
    "attendance",
    "attendance_log",
    "Log a day's hours (the student; the supervisor verifies)",
    {"date": STR, "hours": (object, True), "note": OPT},
)
_named_record(
    "logbook",
    "logbook_entry",
    "Write a logbook entry (draft until submitted)",
    {"date": STR, "activities": STR, "learning": OPT},
)
_named_record(
    "feedback",
    "employer_feedback",
    "Employer feedback on the placement (the supervisor; rating 1-5)",
    {"rating": INT, "comments": STR},
)
_named_record(
    "assessment",
    "supervisor_assessment",
    "Supervisor assessment: ratings [{criterion, rating 1-5}] and comments",
    {"ratings": (list, True), "comments": OPT},
)
_named_record(
    "incidents",
    "placement_incident",
    "Report an incident (student or supervisor)",
    {"date": STR, "severity": STR, "description": STR},
)
_named_record(
    "tasks",
    "placement_task",
    "Assign a task on the placement (staff or the supervisor)",
    {"title": STR, "description": OPT, "due_date": OPT, "competency": OPT},
)


def _record_move(path, kind, to, summary, reason_required=False):
    def handler(c):
        return c.v.attach.record_action(
            c.actor, c.params["record_id"], to, c.body.get("reason"), kind
        )

    handler.__name__ = "b45_move_" + path.replace("/", "_").replace("{", "").replace(
        "}", ""
    )
    route(
        "POST",
        f"{API}/attachments/{path}",
        summary,
        AT,
        body={"reason": (str, reason_required)},
    )(handler)


_record_move(
    "attendance/{record_id}/verify",
    "attendance_log",
    "VERIFIED",
    "Verify a logged day (the placement's supervisor or staff)",
)
_record_move(
    "logbook/{record_id}/submit",
    "logbook_entry",
    "SUBMITTED",
    "Submit a logbook entry for sign-off",
)
_record_move(
    "logbook/{record_id}/sign-off",
    "logbook_entry",
    "SIGNED_OFF",
    "Sign a submitted logbook entry off (the placement's supervisor or staff)",
)
_record_move(
    "logbook/{record_id}/return",
    "logbook_entry",
    "DRAFT",
    "Return a logbook entry to the student for changes",
)
_record_move(
    "tasks/{record_id}/submit", "placement_task", "SUBMITTED", "Submit a task as done"
)
_record_move(
    "tasks/{record_id}/verify", "placement_task", "VERIFIED", "Verify a submitted task"
)
_record_move(
    "tasks/{record_id}/reject",
    "placement_task",
    "REJECTED",
    "Reject a submitted task (reason required)",
    True,
)
_record_move(
    "incidents/{record_id}/resolve",
    "placement_incident",
    "RESOLVED",
    "Resolve an incident (reason required)",
    True,
)


@route(
    "GET",
    f"{API}/employer/inbox",
    "The supervisor's inbox: their placements and every record waiting for them (staff see all)",
    AT,
)
def b45_employer_inbox(c):
    return c.v.attach.inbox(c.actor)


@route(
    "POST",
    f"{API}/attachments/supervisors/{{record_id}}/account",
    "Create the sign-in for a registered supervisor and link it to the record",
    AT,
    body={"password": STR},
)
def b45_supervisor_account(c):
    return Resp(
        c.v.attach.provision_supervisor_account(
            c.actor, c.params["record_id"], c.body["password"]
        ),
        201,
    )
