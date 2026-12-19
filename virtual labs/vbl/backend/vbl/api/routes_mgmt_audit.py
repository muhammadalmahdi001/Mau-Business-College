"""Batch 37 - HTTP routes for management accounting (MA001-MA015) and audit & assurance (AU001-AU015).

Both services existed and were tested at the domain layer but had no routes, so checklist rows FE-BUD-03 and FE-AUD-01 were blocked.
Handlers hold no rules: each calls one service method as the signed-in person, and the service enforces permission, tenant isolation,
engagement status (fieldwork only) and audit. Amounts are integer minor units; percentages are basis points (hundredths of a percent).
"""

from ..errors import ValidationFailed
from .routes import API, Resp, need, page, route

C = f"{API}/companies/{{company_id}}"
M = f"{C}/management"
E = f"{C}/audit/engagements"
TM, TA = "Management accounting", "Audit and assurance"


def _co(c):
    return c.params["company_id"]


def _int_q(c, name):
    v = c.query.get(name)
    if v in (None, ""):
        return None
    if not v.lstrip("-").isdigit():
        raise ValidationFailed(f"{name} must be a whole number")
    return int(v)


def _span(c):
    return need(c, "from_date"), need(c, "to_date")


# ================================================================================================== management accounting
@route(
    "GET",
    f"{M}/classifications",
    "Cost classification of expense accounts (fixed, variable, mixed)",
    TM,
)
def ma_classifications(c):
    return {"items": c.v.management.list_classifications(c.actor, _co(c))}


@route(
    "PUT",
    f"{M}/classifications",
    "Classify an expense account as FIXED, VARIABLE or MIXED",
    TM,
    body={"account_code": (str, True), "classification": (str, True)},
)
def ma_classify(c):
    b = c.body
    return Resp(
        {
            "id": c.v.management.classify_account(
                c.actor, _co(c), b["account_code"], b["classification"]
            )
        },
        200,
    )


@route(
    "GET",
    f"{M}/fixed-costs",
    "Fixed cost analysis from the ledger",
    TM,
    query=("from_date", "to_date"),
)
def ma_fixed(c):
    return c.v.management.fixed_cost_analysis(c.actor, _co(c), *_span(c))


@route(
    "GET",
    f"{M}/variable-costs",
    "Variable cost analysis from the ledger (per unit when units is given)",
    TM,
    query=("from_date", "to_date", "units"),
)
def ma_variable(c):
    return c.v.management.variable_cost_analysis(
        c.actor, _co(c), *_span(c), units=_int_q(c, "units")
    )


@route(
    "GET",
    f"{M}/contribution",
    "Contribution analysis from the ledger",
    TM,
    query=("from_date", "to_date", "units"),
)
def ma_contribution(c):
    return c.v.management.contribution_analysis(
        c.actor, _co(c), *_span(c), units=_int_q(c, "units")
    )


@route(
    "GET",
    f"{M}/break-even",
    "Break-even: fixed costs from the ledger; unit mode needs a price and unit variable cost",
    TM,
    query=(
        "from_date",
        "to_date",
        "selling_price_minor",
        "variable_cost_per_unit_minor",
    ),
)
def ma_break_even(c):
    return c.v.management.break_even_analysis(
        c.actor,
        _co(c),
        *_span(c),
        selling_price_minor=_int_q(c, "selling_price_minor"),
        variable_cost_per_unit_minor=_int_q(c, "variable_cost_per_unit_minor"),
    )


@route(
    "GET",
    f"{M}/margins",
    "Gross, net and contribution margins from the ledger",
    TM,
    query=("from_date", "to_date", "cogs_accounts"),
)
def ma_margins(c):
    raw = c.query.get("cogs_accounts")
    codes = [x.strip() for x in raw.split(",") if x.strip()] if raw else None
    return c.v.management.margin_analysis(
        c.actor, _co(c), *_span(c), cogs_accounts=codes
    )


@route(
    "GET",
    f"{M}/product-profitability",
    "Revenue, cost and margin by product from delivery notes",
    TM,
    query=("from_date", "to_date"),
)
def ma_products(c):
    return c.v.management.product_profitability(c.actor, _co(c), *_span(c))


@route(
    "POST",
    f"{M}/department-profitability",
    "Department profitability: revenue you supply, cost from payroll",
    TM,
    body={"revenues": (dict, True)},
)
def ma_departments(c):
    return c.v.management.department_profitability(c.actor, _co(c), c.body["revenues"])


@route(
    "POST",
    f"{M}/allocate-cost",
    "Allocate a cost across bases in proportion to their weights (exact to the minor unit)",
    TM,
    body={"total_cost_minor": (int, True), "bases": (list, True)},
)
def ma_allocate(c):
    return c.v.management.allocate_cost(
        c.actor, _co(c), c.body["total_cost_minor"], c.body["bases"]
    )


@route(
    "POST",
    f"{M}/abc-costing",
    "Activity-based costing simulation",
    TM,
    body={"cost_pools": (list, True), "cost_objects": (list, True)},
)
def ma_abc(c):
    return c.v.management.abc_costing(
        c.actor, _co(c), c.body["cost_pools"], c.body["cost_objects"]
    )


@route(
    "POST",
    f"{M}/relevant-costs",
    "Split a list of costs into relevant and irrelevant for a decision",
    TM,
    body={"costs": (list, True)},
)
def ma_relevant(c):
    return c.v.management.relevant_cost_analysis(c.actor, _co(c), c.body["costs"])


@route(
    "POST",
    f"{M}/make-or-buy",
    "Make-or-buy scenario",
    TM,
    body={
        "qty": (int, True),
        "make_variable_cost_per_unit_minor": (int, True),
        "buy_price_per_unit_minor": (int, True),
        "avoidable_fixed_cost_minor": (int, False),
    },
)
def ma_make_or_buy(c):
    b = c.body
    return c.v.management.make_or_buy(
        c.actor,
        _co(c),
        b["qty"],
        b["make_variable_cost_per_unit_minor"],
        b["buy_price_per_unit_minor"],
        b.get("avoidable_fixed_cost_minor", 0),
    )


@route(
    "POST",
    f"{M}/pricing",
    "Pricing scenario: COST_PLUS (markup_bp) or TARGET_MARGIN (target_margin_bp)",
    TM,
    body={
        "cost_per_unit_minor": (int, True),
        "method": (str, True),
        "markup_bp": (int, False),
        "target_margin_bp": (int, False),
    },
)
def ma_pricing(c):
    b = c.body
    return c.v.management.pricing_decision(
        c.actor,
        _co(c),
        b["cost_per_unit_minor"],
        b["method"],
        b.get("markup_bp"),
        b.get("target_margin_bp"),
    )


@route(
    "POST",
    f"{M}/capacity",
    "Constrained-resource product mix (body: capacity_units, a positive number, and products)",
    TM,
    body="object",
)
def ma_capacity(c):
    # free-form body: capacity_units may be a whole or a decimal number, and the service validates both fields
    return c.v.management.capacity_decision(
        c.actor, _co(c), c.body.get("capacity_units"), c.body.get("products")
    )


@route(
    "GET",
    f"{M}/report",
    "Management accounting report for one period",
    TM,
    query=("from_date", "to_date"),
)
def ma_report(c):
    return c.v.management.management_report(c.actor, _co(c), *_span(c))


# ================================================================================================= audit and assurance
@route(
    "GET", E, "Audit engagements of a company", TA, query=("status", "limit", "offset")
)
def au_list(c):
    return page(
        c, c.v.assurance.list_engagements(c.actor, _co(c), c.query.get("status"))
    )


@route(
    "POST",
    E,
    "Plan an audit engagement (EXTERNAL or INTERNAL)",
    TA,
    body={
        "type": (str, True),
        "period_start": (str, True),
        "period_end": (str, True),
        "scope": (str, True),
    },
)
def au_create(c):
    b = c.body
    return Resp(
        {
            "id": c.v.assurance.create_engagement(
                c.actor,
                _co(c),
                b["type"],
                b["period_start"],
                b["period_end"],
                b["scope"],
            )
        },
        201,
    )


@route("GET", f"{E}/{{engagement_id}}", "One engagement", TA)
def au_get(c):
    return c.v.assurance.get_engagement(c.actor, _co(c), c.params["engagement_id"])


@route(
    "POST",
    f"{E}/{{engagement_id}}/start-fieldwork",
    "Move an engagement from PLANNING to FIELDWORK",
    TA,
)
def au_start(c):
    return c.v.assurance.start_fieldwork(
        c.actor, _co(c), c.params["engagement_id"]
    ) or {"status": "FIELDWORK"}


@route(
    "POST",
    f"{E}/{{engagement_id}}/close",
    "Complete an engagement (no more work can be filed)",
    TA,
)
def au_close(c):
    return c.v.assurance.close_engagement(
        c.actor, _co(c), c.params["engagement_id"]
    ) or {"status": "COMPLETE"}


@route("GET", f"{E}/{{engagement_id}}/objectives", "Objectives of an engagement", TA)
def au_objectives(c):
    return {
        "items": c.v.assurance.list_objectives(
            c.actor, _co(c), c.params["engagement_id"]
        )
    }


@route(
    "POST",
    f"{E}/{{engagement_id}}/objectives",
    "Add an objective",
    TA,
    body={"description": (str, True)},
)
def au_objective_add(c):
    return Resp(
        {
            "id": c.v.assurance.add_objective(
                c.actor, _co(c), c.params["engagement_id"], c.body["description"]
            )
        },
        201,
    )


@route(
    "GET", f"{E}/{{engagement_id}}/risks", "Risk assessments, highest score first", TA
)
def au_risks(c):
    return {
        "items": c.v.assurance.list_risks(c.actor, _co(c), c.params["engagement_id"])
    }


@route(
    "POST",
    f"{E}/{{engagement_id}}/risks",
    "Assess a risk (likelihood and impact 1-5)",
    TA,
    body={
        "area": (str, True),
        "category": (str, True),
        "likelihood": (int, True),
        "impact": (int, True),
    },
)
def au_risk_add(c):
    b = c.body
    return Resp(
        c.v.assurance.assess_risk(
            c.actor,
            _co(c),
            c.params["engagement_id"],
            b["area"],
            b["category"],
            b["likelihood"],
            b["impact"],
        ),
        201,
    )


@route(
    "POST",
    f"{E}/{{engagement_id}}/fraud-risks",
    "Assess a fraud risk with the fraud triangle (each factor 1-5)",
    TA,
    body={
        "area": (str, True),
        "pressure": (int, True),
        "opportunity": (int, True),
        "rationalization": (int, True),
    },
)
def au_fraud_add(c):
    b = c.body
    return Resp(
        c.v.assurance.assess_fraud_risk(
            c.actor,
            _co(c),
            c.params["engagement_id"],
            b["area"],
            b["pressure"],
            b["opportunity"],
            b["rationalization"],
        ),
        201,
    )


@route(
    "GET",
    f"{E}/{{engagement_id}}/materiality",
    "The latest materiality computed for an engagement",
    TA,
)
def au_materiality(c):
    return c.v.assurance.get_materiality(c.actor, _co(c), c.params["engagement_id"])


@route(
    "POST",
    f"{E}/{{engagement_id}}/materiality",
    "Compute materiality from a real benchmark (REVENUE, TOTAL_ASSETS, NET_PROFIT)",
    TA,
    body={
        "benchmark": (str, True),
        "percentage_bp": (int, True),
        "performance_pct_bp": (int, False),
        "trivial_pct_bp": (int, False),
    },
)
def au_materiality_set(c):
    b = c.body
    return Resp(
        c.v.assurance.compute_materiality(
            c.actor,
            _co(c),
            c.params["engagement_id"],
            b["benchmark"],
            b["percentage_bp"],
            b.get("performance_pct_bp", 7500),
            b.get("trivial_pct_bp", 500),
        ),
        201,
    )


@route("GET", f"{E}/{{engagement_id}}/evidence", "Audit evidence obtained", TA)
def au_evidence(c):
    return {
        "items": c.v.assurance.list_evidence(c.actor, _co(c), c.params["engagement_id"])
    }


@route(
    "POST",
    f"{E}/{{engagement_id}}/evidence",
    "Record audit evidence",
    TA,
    body={
        "description": (str, True),
        "source": (str, True),
        "obtained_at": (str, True),
    },
)
def au_evidence_add(c):
    b = c.body
    return Resp(
        {
            "id": c.v.assurance.add_evidence(
                c.actor,
                _co(c),
                c.params["engagement_id"],
                b["description"],
                b["source"],
                b["obtained_at"],
            )
        },
        201,
    )


@route(
    "POST",
    f"{E}/{{engagement_id}}/samples",
    "Draw a sample from the real journal lines of an account (RANDOM or SYSTEMATIC)",
    TA,
    body={
        "account_code": (str, True),
        "method": (str, True),
        "sample_size": (int, True),
        "seed": (int, False),
    },
)
def au_sample(c):
    b = c.body
    return Resp(
        c.v.assurance.sample_transactions(
            c.actor,
            _co(c),
            c.params["engagement_id"],
            b["account_code"],
            b["method"],
            b["sample_size"],
            b.get("seed"),
        ),
        201,
    )


@route("GET", f"{E}/{{engagement_id}}/samples/{{sample_id}}", "One drawn sample", TA)
def au_sample_get(c):
    return c.v.assurance.get_sample(
        c.actor, _co(c), c.params["engagement_id"], c.params["sample_id"]
    )


@route("GET", f"{E}/{{engagement_id}}/working-papers", "Working papers", TA)
def au_papers(c):
    return {
        "items": c.v.assurance.list_working_papers(
            c.actor, _co(c), c.params["engagement_id"]
        )
    }


@route(
    "POST",
    f"{E}/{{engagement_id}}/working-papers",
    "File a working paper",
    TA,
    body={"ref": (str, True), "title": (str, True), "content": (str, True)},
)
def au_paper_add(c):
    b = c.body
    return Resp(
        {
            "id": c.v.assurance.add_working_paper(
                c.actor,
                _co(c),
                c.params["engagement_id"],
                b["ref"],
                b["title"],
                b["content"],
            )
        },
        201,
    )


@route("GET", f"{E}/{{engagement_id}}/findings", "Findings", TA)
def au_findings(c):
    return {
        "items": c.v.assurance.list_findings(c.actor, _co(c), c.params["engagement_id"])
    }


@route(
    "POST",
    f"{E}/{{engagement_id}}/findings",
    "Record a finding (LOW, MEDIUM, HIGH, CRITICAL), optionally tied to a working paper",
    TA,
    body={
        "description": (str, True),
        "severity": (str, True),
        "working_paper_ref": (str, False),
    },
)
def au_finding_add(c):
    b = c.body
    return Resp(
        {
            "id": c.v.assurance.record_finding(
                c.actor,
                _co(c),
                c.params["engagement_id"],
                b["description"],
                b["severity"],
                b.get("working_paper_ref"),
            )
        },
        201,
    )


@route(
    "GET",
    f"{C}/audit/findings/{{finding_id}}/recommendations",
    "Recommendations on a finding",
    TA,
)
def au_recs(c):
    return {
        "items": c.v.assurance.list_recommendations(
            c.actor, _co(c), c.params["finding_id"]
        )
    }


@route(
    "POST",
    f"{C}/audit/findings/{{finding_id}}/recommendations",
    "Add a recommendation (priority LOW, MEDIUM, HIGH)",
    TA,
    body={"recommendation": (str, True), "priority": (str, True)},
)
def au_rec_add(c):
    b = c.body
    return Resp(
        {
            "id": c.v.assurance.add_recommendation(
                c.actor,
                _co(c),
                c.params["finding_id"],
                b["recommendation"],
                b["priority"],
            )
        },
        201,
    )


@route(
    "GET",
    f"{C}/audit/recommendations/{{recommendation_id}}/followups",
    "Follow-up history of a recommendation and its current status",
    TA,
)
def au_followups(c):
    return c.v.assurance.followup_history(
        c.actor, _co(c), c.params["recommendation_id"]
    )


@route(
    "POST",
    f"{C}/audit/recommendations/{{recommendation_id}}/followups",
    "Record a follow-up (OPEN, IN_PROGRESS, RESOLVED)",
    TA,
    body={"status": (str, True), "date": (str, True), "note": (str, False)},
)
def au_followup_add(c):
    b = c.body
    return Resp(
        {
            "id": c.v.assurance.record_followup(
                c.actor,
                _co(c),
                c.params["recommendation_id"],
                b["status"],
                b["date"],
                b.get("note", ""),
            )
        },
        201,
    )


@route("GET", f"{E}/{{engagement_id}}/control-tests", "Control tests", TA)
def au_ctests(c):
    return {
        "items": c.v.assurance.list_control_tests(
            c.actor, _co(c), c.params["engagement_id"]
        )
    }


@route(
    "POST",
    f"{E}/{{engagement_id}}/control-tests",
    "Record a control test; the conclusion is worked out, not typed",
    TA,
    body={
        "control_description": (str, True),
        "sample_size": (int, True),
        "exceptions_found": (int, True),
        "tolerable_rate_bp": (int, True),
    },
)
def au_ctest_add(c):
    b = c.body
    return Resp(
        c.v.assurance.test_control(
            c.actor,
            _co(c),
            c.params["engagement_id"],
            b["control_description"],
            b["sample_size"],
            b["exceptions_found"],
            b["tolerable_rate_bp"],
        ),
        201,
    )


@route("GET", f"{E}/{{engagement_id}}/substantive-tests", "Substantive tests", TA)
def au_stests(c):
    return {
        "items": c.v.assurance.list_substantive_tests(
            c.actor, _co(c), c.params["engagement_id"]
        )
    }


@route(
    "POST",
    f"{E}/{{engagement_id}}/substantive-tests",
    "Compare a tested figure with the real ledger balance at period end",
    TA,
    body={
        "account_code": (str, True),
        "tested_minor": (int, True),
        "tolerance_minor": (int, False),
    },
)
def au_stest_add(c):
    b = c.body
    return Resp(
        c.v.assurance.substantive_test(
            c.actor,
            _co(c),
            c.params["engagement_id"],
            b["account_code"],
            b["tested_minor"],
            b.get("tolerance_minor"),
        ),
        201,
    )


@route("GET", f"{E}/{{engagement_id}}/trail-reviews", "Audit trail reviews", TA)
def au_trail(c):
    return {
        "items": c.v.assurance.list_trail_reviews(
            c.actor, _co(c), c.params["engagement_id"]
        )
    }


@route(
    "POST",
    f"{E}/{{engagement_id}}/trail-reviews",
    "Re-verify the audit chain and ledger integrity and file the result",
    TA,
)
def au_trail_run(c):
    return Resp(
        c.v.assurance.review_audit_trail(c.actor, _co(c), c.params["engagement_id"]),
        201,
    )
