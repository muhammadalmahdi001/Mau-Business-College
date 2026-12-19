"""Batch 35 - the accounting write routes the web app was blocked on (checklist rows FE-ACW-*, FE-ACC-02/04, FE-CO-05/07).

Chart of accounts and opening balances, periods, journal posting and reversal, the approval workflow (drafts), templates,
recurring journals, scheduled reversals, adjusting journals, accruals and prepayments.
Handlers hold no rules: each calls one existing service as the signed-in person, and the service enforces permission,
tenant isolation, period state and audit. Amounts are integer minor units everywhere.
"""

from .routes import API, Resp, page, route

T = "Accounting writes"
C = f"{API}/companies/{{company_id}}"
LINES = (list, True)


def _co(c):
    return c.params["company_id"]


# ------------------------------------------------------------------------------------------ chart of accounts
@route(
    "POST",
    f"{C}/accounts",
    "Add an account to the chart",
    T,
    body={
        "code": (str, True),
        "name": (str, True),
        "type": (str, True),
        "control": (str, False),
    },
)
def acct_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.accounting.create_account(
                c.actor, _co(c), b["code"], b["name"], b["type"], b.get("control")
            )
        },
        201,
    )


@route(
    "POST",
    f"{C}/accounts/seed-default",
    "Load the default chart of accounts (only into an empty chart)",
    T,
)
def acct_seed(c):
    c.v.accounting.seed_default_chart(c.actor, _co(c))
    return Resp(
        {
            "status": "seeded",
            "accounts": len(c.v.accounting.list_accounts(c.actor, _co(c))),
        },
        201,
    )


@route(
    "PUT",
    f"{C}/accounts/{{account_id}}/active",
    "Activate or deactivate an account",
    T,
    body={"active": (bool, True)},
)
def acct_active(c):
    c.v.accounting.set_account_active(
        c.actor, _co(c), c.params["account_id"], c.body["active"]
    )
    return {"status": "active" if c.body["active"] else "inactive"}


@route("GET", f"{C}/opening-balances", "The opening balances journal, if posted", T)
def opening_get(c):
    return c.v.accounting.get_opening_balances(c.actor, _co(c))


@route(
    "POST",
    f"{C}/opening-balances",
    "Post opening balances (must be the first entry)",
    T,
    body={"as_of_date": (str, True), "lines": LINES},
)
def opening_post(c):
    return Resp(
        {
            "journal_id": c.v.accounting.post_opening_balances(
                c.actor, _co(c), c.body["as_of_date"], c.body["lines"]
            )
        },
        201,
    )


# ------------------------------------------------------------------------------------------------- periods
@route(
    "POST",
    f"{C}/periods",
    "Create an accounting period",
    T,
    body={"name": (str, True), "start_date": (str, True), "end_date": (str, True)},
)
def period_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.accounting.create_period(
                c.actor, _co(c), b["name"], b["start_date"], b["end_date"]
            )
        },
        201,
    )


@route(
    "POST",
    f"{C}/periods/monthly",
    "Create twelve monthly periods for a year",
    T,
    body={"year": (int, True)},
)
def period_monthly(c):
    r = c.v.accounting.create_monthly_periods(c.actor, _co(c), c.body["year"])
    return Resp({"created": r if isinstance(r, int) else len(r or [])}, 201)


@route(
    "POST",
    f"{C}/periods/{{period_id}}/close",
    "Close a period (journals can no longer be posted into it)",
    T,
)
def period_close(c):
    c.v.accounting.close_period(c.actor, _co(c), c.params["period_id"])
    return {"status": "CLOSED"}


@route("POST", f"{C}/periods/{{period_id}}/reopen", "Reopen a closed period", T)
def period_reopen(c):
    c.v.accounting.reopen_period(c.actor, _co(c), c.params["period_id"])
    return {"status": "OPEN"}


# ------------------------------------------------------------------------------------------------ journals
@route(
    "POST",
    f"{C}/journals",
    "Post a manual journal straight to the ledger",
    T,
    body={"date": (str, True), "description": (str, True), "lines": LINES},
)
def journal_post(c):
    b = c.body
    jid = c.v.accounting.post_journal(
        c.actor, _co(c), b["date"], b["description"], b["lines"]
    )
    return Resp({"id": jid}, 201)


@route(
    "POST",
    f"{C}/journals/{{journal_id}}/reverse",
    "Reverse a posted journal",
    T,
    body={"date": (str, True), "reason": (str, True)},
)
def journal_reverse(c):
    return Resp(
        {
            "id": c.v.accounting.reverse_journal(
                c.actor,
                _co(c),
                c.params["journal_id"],
                c.body["date"],
                c.body["reason"],
            )
        },
        201,
    )


@route(
    "POST",
    f"{C}/adjusting-journals",
    "Post an adjusting journal with a reason and category",
    T,
    body={
        "date": (str, True),
        "description": (str, True),
        "lines": LINES,
        "reason": (str, True),
        "category": (str, False),
    },
)
def adjusting_post(c):
    b = c.body
    return Resp(
        {
            "id": c.v.journal_workflow.post_adjusting_journal(
                c.actor,
                _co(c),
                b["date"],
                b["description"],
                b["lines"],
                b["reason"],
                b.get("category", "OTHER"),
            )
        },
        201,
    )


@route(
    "GET",
    f"{C}/adjusting-journals",
    "Adjusting journals posted",
    T,
    query=("category", "limit", "offset"),
)
def adjusting_list(c):
    return page(
        c,
        c.v.journal_workflow.list_adjustments(c.actor, _co(c), c.query.get("category")),
    )


# ------------------------------------------------------------------------------------------ approval workflow
@route(
    "POST",
    f"{C}/journal-drafts",
    "Prepare a journal for approval (not yet in the ledger)",
    T,
    body={"date": (str, True), "description": (str, True), "lines": LINES},
)
def draft_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.journal_workflow.draft_journal(
                c.actor, _co(c), b["date"], b["description"], b["lines"]
            )
        },
        201,
    )


@route(
    "GET",
    f"{C}/journal-drafts",
    "Journal drafts",
    T,
    query=("status", "limit", "offset"),
)
def draft_list(c):
    return page(
        c, c.v.journal_workflow.list_drafts(c.actor, _co(c), c.query.get("status"))
    )


@route("GET", f"{C}/journal-drafts/{{draft_id}}", "One draft with its lines", T)
def draft_get(c):
    return c.v.journal_workflow.get_draft(c.actor, _co(c), c.params["draft_id"])


@route(
    "POST",
    f"{C}/journal-drafts/{{draft_id}}/approve",
    "Approve a draft: posts it to the ledger once",
    T,
)
def draft_approve(c):
    return Resp(
        {
            "journal_id": c.v.journal_workflow.approve_draft(
                c.actor, _co(c), c.params["draft_id"]
            )
        },
        201,
    )


@route(
    "POST",
    f"{C}/journal-drafts/{{draft_id}}/reject",
    "Reject a draft with a reason",
    T,
    body={"reason": (str, True)},
)
def draft_reject(c):
    c.v.journal_workflow.reject_draft(
        c.actor, _co(c), c.params["draft_id"], c.body["reason"]
    )
    return {"status": "REJECTED"}


# ----------------------------------------------------------------------------------------------- templates
@route(
    "GET",
    f"{C}/journal-templates",
    "Journal templates",
    T,
    query=("active", "limit", "offset"),
)
def tpl_list(c):
    a = c.query.get("active")
    return page(
        c,
        c.v.journal_workflow.list_templates(
            c.actor, _co(c), None if a is None else a == "true"
        ),
    )


@route(
    "POST",
    f"{C}/journal-templates",
    "Save a journal template (a line with no amount_minor is filled in when applied)",
    T,
    body={"name": (str, True), "description": (str, False), "lines": LINES},
)
def tpl_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.journal_workflow.create_template(
                c.actor, _co(c), b["name"], b.get("description", ""), b["lines"]
            )
        },
        201,
    )


@route(
    "POST",
    f"{C}/journal-templates/{{template_id}}/apply",
    "Turn a template into a draft",
    T,
    body={"date": (str, True), "overrides": (dict, False), "description": (str, False)},
)
def tpl_apply(c):
    b = c.body
    return Resp(
        {
            "draft_id": c.v.journal_workflow.apply_template(
                c.actor,
                _co(c),
                c.params["template_id"],
                b["date"],
                b.get("overrides"),
                b.get("description"),
            )
        },
        201,
    )


@route(
    "POST", f"{C}/journal-templates/{{template_id}}/deactivate", "Retire a template", T
)
def tpl_off(c):
    c.v.journal_workflow.deactivate_template(c.actor, _co(c), c.params["template_id"])
    return {"status": "inactive"}


# ------------------------------------------------------------------------------------------- recurring journals
@route(
    "GET",
    f"{C}/recurring-journals",
    "Recurring journal definitions",
    T,
    query=("active", "limit", "offset"),
)
def rec_list(c):
    a = c.query.get("active")
    return page(
        c,
        c.v.journal_workflow.list_recurring(
            c.actor, _co(c), None if a is None else a == "true"
        ),
    )


@route(
    "POST",
    f"{C}/recurring-journals",
    "Define a recurring journal",
    T,
    body={
        "name": (str, True),
        "description": (str, False),
        "lines": LINES,
        "frequency": (str, True),
        "start_date": (str, True),
        "end_date": (str, False),
    },
)
def rec_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.journal_workflow.create_recurring(
                c.actor,
                _co(c),
                b["name"],
                b.get("description", ""),
                b["lines"],
                b["frequency"],
                b["start_date"],
                b.get("end_date"),
            )
        },
        201,
    )


@route(
    "POST",
    f"{C}/recurring-journals/{{recurring_id}}/stop",
    "Stop a recurring journal",
    T,
)
def rec_stop(c):
    c.v.journal_workflow.stop_recurring(c.actor, _co(c), c.params["recurring_id"])
    return {"status": "stopped"}


@route(
    "POST",
    f"{C}/recurring-journals/generate",
    "Create drafts for everything due on or before a date",
    T,
    body={"as_of_date": (str, True)},
)
def rec_generate(c):
    r = c.v.journal_workflow.generate_due(c.actor, _co(c), c.body["as_of_date"])
    return Resp({"draft_ids": list(r or [])}, 201)


# --------------------------------------------------------------------------------------------- scheduled reversals
@route(
    "GET",
    f"{C}/scheduled-reversals",
    "Scheduled reversals",
    T,
    query=("status", "limit", "offset"),
)
def sched_list(c):
    return page(
        c,
        c.v.journal_workflow.list_scheduled_reversals(
            c.actor, _co(c), c.query.get("status")
        ),
    )


@route(
    "POST",
    f"{C}/journals/{{journal_id}}/schedule-reversal",
    "Schedule a later reversal of a journal",
    T,
    body={"reverse_date": (str, True), "reason": (str, True), "kind": (str, False)},
)
def sched_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.journal_workflow.schedule_reversal(
                c.actor,
                _co(c),
                c.params["journal_id"],
                b["reverse_date"],
                b["reason"],
                b.get("kind", "GENERAL"),
            )
        },
        201,
    )


@route(
    "POST",
    f"{C}/scheduled-reversals/{{schedule_id}}/cancel",
    "Cancel a scheduled reversal",
    T,
    body={"reason": (str, True)},
)
def sched_cancel(c):
    c.v.journal_workflow.cancel_scheduled_reversal(
        c.actor, _co(c), c.params["schedule_id"], c.body["reason"]
    )
    return {"status": "cancelled"}


@route(
    "POST",
    f"{C}/scheduled-reversals/execute",
    "Run every scheduled reversal that is due",
    T,
    body={"as_of_date": (str, True)},
)
def sched_run(c):
    r = c.v.journal_workflow.execute_due_reversals(
        c.actor, _co(c), c.body["as_of_date"]
    )
    return Resp({"journal_ids": list(r or [])}, 201)


# ------------------------------------------------------------------------------------- accruals and prepayments
@route(
    "POST",
    f"{C}/accruals",
    "Record an accrual with its automatic reversal",
    T,
    body={
        "date": (str, True),
        "expense_account": (str, True),
        "accrual_liability_account": (str, True),
        "amount_minor": (int, True),
        "description": (str, True),
        "reverse_date": (str, True),
    },
)
def accrual_create(c):
    b = c.body
    r = c.v.journal_workflow.create_accrual(
        c.actor,
        _co(c),
        b["date"],
        b["expense_account"],
        b["accrual_liability_account"],
        b["amount_minor"],
        b["description"],
        b["reverse_date"],
    )
    return Resp(r if isinstance(r, dict) else {"id": r}, 201)


@route(
    "POST",
    f"{C}/prepayments",
    "Record a prepayment and its release schedule",
    T,
    body={
        "date": (str, True),
        "prepaid_asset_account": (str, True),
        "payment_account": (str, True),
        "expense_account": (str, True),
        "amount_minor": (int, True),
        "description": (str, True),
        "periods_count": (int, True),
    },
)
def prepay_create(c):
    b = c.body
    r = c.v.journal_workflow.create_prepayment(
        c.actor,
        _co(c),
        b["date"],
        b["prepaid_asset_account"],
        b["payment_account"],
        b["expense_account"],
        b["amount_minor"],
        b["description"],
        b["periods_count"],
    )
    return Resp(r if isinstance(r, dict) else {"id": r}, 201)


@route("GET", f"{C}/prepayments/{{schedule_id}}", "A prepayment schedule", T)
def prepay_get(c):
    return c.v.journal_workflow.get_prepayment_schedule(
        c.actor, _co(c), c.params["schedule_id"]
    )


@route(
    "POST",
    f"{C}/prepayments/{{schedule_id}}/release",
    "Release one period of a prepayment",
    T,
    body={"date": (str, True)},
)
def prepay_release(c):
    r = c.v.journal_workflow.release_prepayment(
        c.actor, _co(c), c.params["schedule_id"], c.body["date"]
    )
    return Resp(r if isinstance(r, dict) else {"journal_id": r}, 201)
