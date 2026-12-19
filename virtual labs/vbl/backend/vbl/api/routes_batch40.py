"""Batch 40 - the accounting-control, comparison, year-end and treasury routes the web app was blocked on.

Checklist rows FE-ACC-12 (period and multi-year comparison), FE-ACW-09 (suspense, backdated and unauthorised-posting detection, corrections),
FE-ACW-10 (closing entries, checklist, fiscal-year rollover), FE-TRY-05 (treasury accounts, cash position, schedules, forecasts).
Handlers hold no rules: each calls one existing service as the signed-in person, which enforces permission, tenant isolation, period
state, segregation of duties and audit. Amounts are integer minor units; ids are strings.
"""

from ..errors import ValidationFailed
from .routes_ops import INT, STR, W, b, q, _p

OPT = (str, False)


def _ids(v):
    ids = [x for x in (v or "").split(",") if x]
    if len(ids) < 2 or len(ids) > 10:
        raise ValidationFailed(
            "ids must name between two and ten fiscal years, separated by commas"
        )
    return ids


def _need(c, name):
    v = q(c, name)
    if not v:
        raise ValidationFailed(f"query parameter {name} is required")
    return v


def _days(c):
    v = q(c, "threshold_days")
    if v is None:
        return 7
    if not v.isdigit() or int(v) > 3650:
        raise ValidationFailed(
            "threshold_days must be a whole number of days, 0 to 3650"
        )
    return int(v)


# ============================================================================================ suspense, detection, corrections
K = "Ledger controls"
W(
    "GET",
    "/controls/suspense",
    "The designated suspense account, its balance and its items",
    K,
    lambda c, co: _suspense(c, co),
    ("status",),
)
W(
    "POST",
    "/controls/suspense/designate",
    "Designate the suspense account (once)",
    K,
    lambda c, co: {
        "id": c.v.ledger_controls.designate_suspense_account(
            c.actor, co, c.body["account_code"]
        )
    },
    {"account_code": STR},
    status=201,
)
W(
    "POST",
    "/controls/suspense/items",
    "Park an amount in suspense until the right account is known",
    K,
    lambda c, co: c.v.ledger_controls.open_suspense_item(
        c.actor,
        co,
        c.body["date"],
        c.body["amount_minor"],
        c.body["suspense_side"],
        c.body["contra_account"],
        c.body["description"],
    ),
    {
        "date": STR,
        "amount_minor": INT,
        "suspense_side": STR,
        "contra_account": STR,
        "description": STR,
    },
    status=201,
)
W(
    "POST",
    "/controls/suspense/items/{item_id}/clear",
    "Clear a suspense item into the account it belongs in (once)",
    K,
    lambda c, co: {
        "journal_id": c.v.ledger_controls.clear_suspense_item(
            c.actor,
            co,
            _p(c, "item_id"),
            c.body["date"],
            c.body["resolution_account"],
            b(c, "description"),
        )
    },
    {"date": STR, "resolution_account": STR, "description": OPT},
)
W(
    "GET",
    "/controls/backdated",
    "Journals dated well before the day they were recorded",
    K,
    lambda c, co: c.v.ledger_controls.detect_backdated_transactions(
        c.actor, co, _days(c)
    ),
    ("threshold_days",),
)
W(
    "GET",
    "/controls/unauthorized",
    "Manual journals whose poster has since lost the right to post",
    K,
    lambda c, co: c.v.ledger_controls.detect_unauthorized_postings(c.actor, co),
)
W(
    "GET",
    "/controls/corrections",
    "Journal corrections (reversal plus corrected entry)",
    K,
    lambda c, co: c.v.ledger_controls.list_corrections(c.actor, co),
    paged=True,
)
W(
    "POST",
    "/controls/corrections",
    "Correct a journal: reverse it and post the corrected lines as one traceable unit",
    K,
    lambda c, co: c.v.ledger_controls.correct_journal(
        c.actor,
        co,
        c.body["journal_id"],
        c.body["date"],
        c.body["lines"],
        c.body["reason"],
    ),
    {"journal_id": STR, "date": STR, "lines": (list, True), "reason": STR},
    status=201,
)


def _suspense(c, co):
    lc = c.v.ledger_controls
    acct = None
    try:
        acct = lc.get_suspense_account(c.actor, co)
    except ValidationFailed:
        return {"designated": False, "account": None, "balance_minor": 0, "items": []}
    return {
        "designated": True,
        "account": {"code": acct["code"], "name": acct["name"]},
        "balance_minor": lc.suspense_balance(c.actor, co),
        "items": lc.list_suspense_items(c.actor, co, q(c, "status")),
    }


# ============================================================================================ comparison, fiscal years
F = "Period and year comparison"
W(
    "GET",
    "/comparison/periods",
    "Compare two periods: revenue and expense variance and net profit",
    F,
    lambda c, co: c.v.ledger_controls.compare_periods(
        c.actor, co, _need(c, "a"), _need(c, "b")
    ),
    ("a", "b"),
)
W(
    "GET",
    "/fiscal-years",
    "Fiscal years",
    F,
    lambda c, co: c.v.ledger_controls.list_fiscal_years(c.actor, co),
    paged=True,
)
W(
    "POST",
    "/fiscal-years",
    "Create a fiscal year (no overlap, unique name)",
    F,
    lambda c, co: {
        "id": c.v.ledger_controls.create_fiscal_year(
            c.actor, co, c.body["name"], c.body["start_date"], c.body["end_date"]
        )
    },
    {"name": STR, "start_date": STR, "end_date": STR},
    status=201,
)
W(
    "GET",
    "/fiscal-years/compare",
    "Compare fiscal years in the order given",
    F,
    lambda c, co: c.v.ledger_controls.compare_fiscal_years(
        c.actor, co, _ids(q(c, "ids"))
    ),
    ("ids",),
)
W(
    "GET",
    "/fiscal-years/current",
    "The fiscal year marked current",
    F,
    lambda c, co: c.v.ledger_controls.get_current_fiscal_year(c.actor, co),
)
W(
    "GET",
    "/fiscal-years/{fiscal_year_id}/summary",
    "Profit, assets, liabilities and equity for one fiscal year",
    F,
    lambda c, co: c.v.ledger_controls.fiscal_year_summary(
        c.actor, co, _p(c, "fiscal_year_id")
    ),
)
W(
    "PUT",
    "/fiscal-years/{fiscal_year_id}/current",
    "Mark a fiscal year as the current one",
    F,
    lambda c, co: (
        c.v.ledger_controls.set_current_fiscal_year(
            c.actor, co, _p(c, "fiscal_year_id")
        ),
        {"status": "current"},
    )[1],
)

# ============================================================================================ closing and carry-forward
Z = "Year-end closing"
W(
    "GET",
    "/closing/checklist",
    "Pre-flight checks before a year-end close",
    Z,
    lambda c, co: c.v.accounting.close_checklist(c.actor, co, _need(c, "to_date")),
    ("to_date",),
)
W(
    "GET",
    "/closing",
    "Closing entries already posted",
    Z,
    lambda c, co: c.v.accounting.list_closings(c.actor, co),
    paged=True,
)
W(
    "POST",
    "/closing",
    "Post the closing entries (refused while the checklist has failures)",
    Z,
    lambda c, co: c.v.accounting.close_year_with_checklist(
        c.actor, co, c.body["to_date"], b(c, "retained_earnings_account", "3100")
    ),
    {"to_date": STR, "retained_earnings_account": OPT},
    status=201,
)
W(
    "POST",
    "/fiscal-years/{fiscal_year_id}/rollover",
    "Close the year, lock its periods, open the next year with its periods",
    Z,
    lambda c, co: c.v.ledger_controls.rollover_fiscal_year(
        c.actor,
        co,
        _p(c, "fiscal_year_id"),
        c.body["new_name"],
        c.body["new_start"],
        c.body["new_end"],
        b(c, "retained_earnings_account", "3100"),
    ),
    {
        "new_name": STR,
        "new_start": STR,
        "new_end": STR,
        "retained_earnings_account": OPT,
    },
    status=201,
)

# ============================================================================================ treasury
T = "Treasury"
W(
    "GET",
    "/treasury/accounts",
    "Registered bank and cash accounts",
    T,
    lambda c, co: c.v.treasury.list_accounts(c.actor, co, q(c, "status")),
    ("status",),
    paged=True,
)
W(
    "POST",
    "/treasury/accounts",
    "Register a bank or cash account",
    T,
    lambda c, co: {
        "id": c.v.treasury.register_account(
            c.actor,
            co,
            c.body["account_code"],
            c.body["kind"],
            b(c, "bank_name"),
            b(c, "account_number"),
        )
    },
    {"account_code": STR, "kind": STR, "bank_name": OPT, "account_number": OPT},
    status=201,
)
W(
    "PUT",
    "/treasury/accounts/{account_id}/status",
    "Close or reopen a treasury account",
    T,
    lambda c, co: (
        c.v.treasury.set_account_status(
            c.actor, co, _p(c, "account_id"), c.body["status"]
        ),
        {"status": c.body["status"]},
    )[1],
    {"status": STR},
)
W(
    "GET",
    "/treasury/position",
    "Cash position across registered accounts",
    T,
    lambda c, co: c.v.treasury.cash_position(c.actor, co, q(c, "as_at")),
    ("as_at",),
)
W(
    "GET",
    "/treasury/daily",
    "Daily cash report",
    T,
    lambda c, co: c.v.treasury.daily_cash_report(
        c.actor, co, _need(c, "from_date"), _need(c, "to_date")
    ),
    ("from_date", "to_date"),
)
W(
    "POST",
    "/treasury/transfers",
    "Move cash between two treasury accounts",
    T,
    lambda c, co: {
        "journal_id": c.v.treasury.cash_transfer(
            c.actor,
            co,
            c.body["date"],
            c.body["from_account"],
            c.body["to_account"],
            c.body["amount_minor"],
            b(c, "description"),
        )
    },
    {
        "date": STR,
        "from_account": STR,
        "to_account": STR,
        "amount_minor": INT,
        "description": OPT,
    },
    status=201,
)
W(
    "GET",
    "/treasury/schedules",
    "Scheduled payments and receipts",
    T,
    lambda c, co: c.v.treasury.list_schedules(
        c.actor, co, q(c, "kind"), q(c, "status")
    ),
    ("kind", "status"),
    paged=True,
)
W(
    "GET",
    "/treasury/schedules/{schedule_id}",
    "One scheduled item",
    T,
    lambda c, co: c.v.treasury.get_schedule(c.actor, co, _p(c, "schedule_id")),
)
_SCHED = {
    "account_code": STR,
    "contra_account_code": STR,
    "amount_minor": INT,
    "due_date": STR,
    "description": STR,
    "counterparty": OPT,
}
W(
    "POST",
    "/treasury/schedules/payments",
    "Schedule a payment (needs approval before it runs)",
    T,
    lambda c, co: {
        "id": c.v.treasury.schedule_payment(
            c.actor,
            co,
            c.body["account_code"],
            c.body["contra_account_code"],
            c.body["amount_minor"],
            c.body["due_date"],
            c.body["description"],
            b(c, "counterparty"),
        )
    },
    _SCHED,
    status=201,
)
W(
    "POST",
    "/treasury/schedules/receipts",
    "Schedule an expected receipt",
    T,
    lambda c, co: {
        "id": c.v.treasury.schedule_receipt(
            c.actor,
            co,
            c.body["account_code"],
            c.body["contra_account_code"],
            c.body["amount_minor"],
            c.body["due_date"],
            c.body["description"],
            b(c, "counterparty"),
        )
    },
    _SCHED,
    status=201,
)
W(
    "POST",
    "/treasury/schedules/{schedule_id}/approve",
    "Approve a scheduled item",
    T,
    lambda c, co: (
        c.v.treasury.approve_schedule(c.actor, co, _p(c, "schedule_id")),
        {"status": "APPROVED"},
    )[1],
)
W(
    "POST",
    "/treasury/schedules/{schedule_id}/cancel",
    "Cancel a scheduled item",
    T,
    lambda c, co: (
        c.v.treasury.cancel_schedule(
            c.actor, co, _p(c, "schedule_id"), c.body["reason"]
        ),
        {"status": "CANCELLED"},
    )[1],
    {"reason": STR},
)
W(
    "POST",
    "/treasury/schedules/{schedule_id}/execute",
    "Run an approved item: posts the journal",
    T,
    lambda c, co: {
        "journal_id": c.v.treasury.execute_schedule(
            c.actor, co, _p(c, "schedule_id"), b(c, "date")
        )
    },
    {"date": OPT},
    status=201,
)
W(
    "GET",
    "/treasury/forecast",
    "Cash forecast from scheduled flows",
    T,
    lambda c, co: c.v.treasury.cash_forecast(
        c.actor, co, _need(c, "as_at"), _need(c, "horizon_end")
    ),
    ("as_at", "horizon_end"),
)
W(
    "GET",
    "/treasury/liquidity",
    "Liquidity forecast: forecast plus receivables and payables falling due",
    T,
    lambda c, co: c.v.treasury.liquidity_forecast(
        c.actor, co, _need(c, "as_at"), _need(c, "horizon_end")
    ),
    ("as_at", "horizon_end"),
)


# ============================================================================================ analytics dashboards (staff, read-only)
from .routes import API, route  # noqa: E402

A = "Analytics dashboards"


def _spread(c):
    v = c.query.get("spread_pct")
    if v is None:
        return 30
    if not v.isdigit() or not 1 <= int(v) <= 100:
        raise ValidationFailed("spread_pct must be a whole number from 1 to 100")
    return int(v)


@route(
    "GET",
    f"{API}/analytics/trainer-dashboard",
    "Trainer dashboard: review queue, competent rate, students at risk",
    A,
)
def an_trainer(c):
    return c.v.analytics.trainer_dashboard(c.actor)


@route(
    "GET",
    f"{API}/analytics/trainers",
    "Workload and quality per cohort for the people running it",
    A,
)
def an_trainers(c):
    return c.v.analytics.trainer_analytics(c.actor)


@route(
    "GET",
    f"{API}/analytics/programmes/{{programme_id}}",
    "Programme dashboard: coverage and competent rate by competency",
    A,
)
def an_programme(c):
    return c.v.analytics.programme_dashboard(c.actor, c.params["programme_id"])


@route(
    "GET",
    f"{API}/analytics/cohorts/{{cohort_id}}/heatmap",
    "Student by competency status matrix for a cohort",
    A,
)
def an_heatmap(c):
    return c.v.analytics.competency_heatmap(c.actor, c.params["cohort_id"])


@route(
    "GET",
    f"{API}/analytics/consistency",
    "Competencies where assessors' competent rates differ widely",
    A,
    query=("spread_pct",),
)
def an_consistency(c):
    return {
        "items": c.v.analytics.consistency_analysis(c.actor, _spread(c)),
        "spread_pct": _spread(c),
    }


@route(
    "GET",
    f"{API}/analytics/assessors",
    "Decisions, competent rate and turnaround per assessor",
    A,
)
def an_assessors(c):
    return {"items": c.v.analytics.assessor_performance(c.actor)}


W(
    "GET",
    "/analytics/trend",
    "Month-by-month revenue, expenses and profit",
    A,
    lambda c, co: c.v.analytics.trend_analysis(
        c.actor, co, _need(c, "from_date"), _need(c, "to_date")
    ),
    ("from_date", "to_date"),
)
