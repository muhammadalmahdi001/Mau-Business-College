"""Batch 27 - the read API (API003..API014, API016). Every route here accepts EITHER a bearer token (a person, with that person's role) OR an
X-API-Key holding `<domain>:read`. Keys are read-only by construction: they act as security.api_key_actor, which has no write permission.
List routes return {items, total, limit, offset} and accept ?limit= (1..500, default 100) and ?offset=.
Each route is a one-line call into ApiReadService, which calls the same domain services the rest of the system uses."""

from .routes import API, need, page, route


def read(path, summary, domain, tag, call, query=(), paged=False):
    """Registers GET {API}{path} -> v.apiread.<call>(actor, *path params, **query)."""

    def handler(c):
        out = call(c)
        return page(c, out) if paged else out

    handler.__name__ = "read_" + "".join(
        ch if ch.isalnum() else "_"
        for ch in path.strip("/").replace("{", "").replace("}", "")
    )
    route(
        "GET",
        API + path,
        summary,
        tag,
        auth="any",
        scope=f"{domain}:read",
        query=tuple(query) + (("limit", "offset") if paged else ()),
    )(handler)


def A(c):
    return c.v.apiread, c.actor


def q(c, name):
    return c.query.get(name)


# ---- student (API003) ------------------------------------------------------------------------------------------------------------
read(
    "/students",
    "Students (id, name, cohorts; no e-mail)",
    "student",
    "Student API",
    lambda c: c.v.apiread.students(c.actor, q(c, "cohort_id")),
    ("cohort_id",),
    True,
)
read(
    "/students/{student_id}",
    "One student with competency summary",
    "student",
    "Student API",
    lambda c: c.v.apiread.student(c.actor, c.params["student_id"]),
)
read(
    "/cohorts",
    "Cohorts with member counts",
    "student",
    "Student API",
    lambda c: c.v.apiread.cohorts(c.actor),
    paged=True,
)

# ---- company (API004) ------------------------------------------------------------------------------------------------------------
read(
    "/companies",
    "Companies visible to the caller",
    "company",
    "Company API",
    lambda c: c.v.apiread.companies(c.actor),
    paged=True,
)
read(
    "/companies/{company_id}",
    "Company profile with record counts",
    "company",
    "Company API",
    lambda c: c.v.apiread.company(c.actor, c.params["company_id"]),
)
read(
    "/companies/{company_id}/org",
    "Departments and positions",
    "company",
    "Company API",
    lambda c: c.v.apiread.org(c.actor, c.params["company_id"]),
)

# ---- accounting (API005) ---------------------------------------------------------------------------------------------------------
_co = lambda c: c.params["company_id"]  # noqa: E731
read(
    "/companies/{company_id}/accounts",
    "Chart of accounts",
    "accounting",
    "Accounting API",
    lambda c: c.v.apiread.accounts(c.actor, _co(c)),
    paged=True,
)
read(
    "/companies/{company_id}/periods",
    "Accounting periods",
    "accounting",
    "Accounting API",
    lambda c: c.v.apiread.periods(c.actor, _co(c)),
    paged=True,
)
read(
    "/companies/{company_id}/journals",
    "Posted journals, oldest first",
    "accounting",
    "Accounting API",
    lambda c: c.v.apiread.journals(c.actor, _co(c), 100000, 0),
    paged=True,
)
read(
    "/companies/{company_id}/journals/{journal_id}",
    "One journal with its lines",
    "accounting",
    "Accounting API",
    lambda c: c.v.apiread.journal(c.actor, _co(c), c.params["journal_id"]),
)
read(
    "/companies/{company_id}/trial-balance",
    "Trial balance",
    "accounting",
    "Accounting API",
    lambda c: c.v.apiread.trial_balance(c.actor, _co(c), q(c, "as_at")),
    ("as_at",),
)
read(
    "/companies/{company_id}/profit-and-loss",
    "Profit and loss for a period",
    "accounting",
    "Accounting API",
    lambda c: c.v.apiread.profit_and_loss(
        c.actor, _co(c), need(c, "from_date"), need(c, "to_date")
    ),
    ("from_date", "to_date"),
)
read(
    "/companies/{company_id}/balance-sheet",
    "Balance sheet at a date",
    "accounting",
    "Accounting API",
    lambda c: c.v.apiread.balance_sheet(c.actor, _co(c), need(c, "as_at")),
    ("as_at",),
)
read(
    "/companies/{company_id}/ledger/{account_code}",
    "Account ledger",
    "accounting",
    "Accounting API",
    lambda c: c.v.apiread.ledger(
        c.actor, _co(c), c.params["account_code"], q(c, "from_date"), q(c, "to_date")
    ),
    ("from_date", "to_date"),
)

# ---- sales (API006) --------------------------------------------------------------------------------------------------------------
read(
    "/companies/{company_id}/customers",
    "Customers with balances and credit limits",
    "sales",
    "Sales API",
    lambda c: c.v.apiread.customers(c.actor, _co(c)),
    paged=True,
)
read(
    "/companies/{company_id}/sales/documents",
    "Quotations, sales orders or delivery notes",
    "sales",
    "Sales API",
    lambda c: c.v.apiread.sales_documents(c.actor, _co(c), need(c, "kind")),
    ("kind",),
    True,
)
read(
    "/companies/{company_id}/receivables",
    "Customer invoices, receipts and credit notes",
    "sales",
    "Sales API",
    lambda c: c.v.apiread.receivables(c.actor, _co(c), q(c, "party_id")),
    ("party_id",),
    True,
)
read(
    "/companies/{company_id}/receivables/ageing",
    "Receivables ageing",
    "sales",
    "Sales API",
    lambda c: c.v.apiread.receivables_ageing(c.actor, _co(c), need(c, "as_at")),
    ("as_at",),
)

# ---- procurement (API007) --------------------------------------------------------------------------------------------------------
read(
    "/companies/{company_id}/suppliers",
    "Suppliers",
    "procurement",
    "Procurement API",
    lambda c: c.v.apiread.suppliers(c.actor, _co(c)),
    paged=True,
)
read(
    "/companies/{company_id}/procurement/documents",
    "Requisitions, purchase orders or goods receipts",
    "procurement",
    "Procurement API",
    lambda c: c.v.apiread.procurement_documents(c.actor, _co(c), need(c, "kind")),
    ("kind",),
    True,
)
read(
    "/companies/{company_id}/payables",
    "Supplier invoices, payments and debit notes",
    "procurement",
    "Procurement API",
    lambda c: c.v.apiread.payables(c.actor, _co(c), q(c, "party_id")),
    ("party_id",),
    True,
)
read(
    "/companies/{company_id}/procurement/exceptions",
    "Procurement exceptions",
    "procurement",
    "Procurement API",
    lambda c: c.v.apiread.procurement_exceptions(c.actor, _co(c), q(c, "status")),
    ("status",),
    True,
)
read(
    "/companies/{company_id}/suppliers/{supplier_id}/scorecard",
    "Supplier scorecard",
    "procurement",
    "Procurement API",
    lambda c: c.v.apiread.supplier_scorecard(c.actor, _co(c), c.params["supplier_id"]),
)
read(
    "/companies/{company_id}/purchase-orders/{po_id}/accounting",
    "Accounting view of one purchase order: commitment, GRNI, invoiced",
    "procurement",
    "Procurement API",
    lambda c: c.v.trade.po_accounting(c.actor, _co(c), c.params["po_id"]),
)
read(
    "/companies/{company_id}/commitments",
    "Open PO commitments and GRNI tie-out to the ledger",
    "procurement",
    "Procurement API",
    lambda c: c.v.apiread.commitments(c.actor, _co(c), q(c, "as_at")),
    ("as_at",),
)

# ---- inventory (API008) ----------------------------------------------------------------------------------------------------------
read(
    "/companies/{company_id}/products",
    "Products and services with stock",
    "inventory",
    "Inventory API",
    lambda c: c.v.apiread.products(c.actor, _co(c)),
    paged=True,
)
read(
    "/companies/{company_id}/inventory/valuation",
    "Stock valuation",
    "inventory",
    "Inventory API",
    lambda c: c.v.apiread.stock_valuation(c.actor, _co(c)),
)
read(
    "/companies/{company_id}/inventory/reorder",
    "Items at or below their reorder level",
    "inventory",
    "Inventory API",
    lambda c: c.v.apiread.reorder_report(c.actor, _co(c)),
)
read(
    "/companies/{company_id}/products/{product_id}/stock-card",
    "Stock card",
    "inventory",
    "Inventory API",
    lambda c: c.v.apiread.stock_card(c.actor, _co(c), c.params["product_id"]),
)

# ---- hr (API009) -----------------------------------------------------------------------------------------------------------------
read(
    "/companies/{company_id}/employees",
    "Employees",
    "hr",
    "HR API",
    lambda c: c.v.apiread.employees(c.actor, _co(c)),
    paged=True,
)
read(
    "/companies/{company_id}/payroll/runs",
    "Payroll runs",
    "hr",
    "HR API",
    lambda c: c.v.apiread.payroll_runs(c.actor, _co(c)),
    paged=True,
)
read(
    "/companies/{company_id}/payroll/runs/{run_id}",
    "One payroll run with its lines",
    "hr",
    "HR API",
    lambda c: c.v.apiread.payroll_run(c.actor, _co(c), c.params["run_id"]),
)

# ---- competency (API010) ---------------------------------------------------------------------------------------------------------
read(
    "/programmes",
    "Programmes",
    "competency",
    "Competency API",
    lambda c: c.v.apiread.programmes(c.actor),
    paged=True,
)
read(
    "/programmes/{programme_id}/units",
    "Units of a programme",
    "competency",
    "Competency API",
    lambda c: c.v.apiread.units(c.actor, c.params["programme_id"]),
    paged=True,
)
read(
    "/competencies",
    "Competencies (optionally of one unit)",
    "competency",
    "Competency API",
    lambda c: c.v.apiread.competencies(c.actor, q(c, "unit_id")),
    ("unit_id",),
    True,
)
read(
    "/competencies/{competency_id}/mappings",
    "Occupational-task mappings",
    "competency",
    "Competency API",
    lambda c: c.v.apiread.competency_mappings(c.actor, c.params["competency_id"]),
    paged=True,
)
read(
    "/students/{student_id}/competencies/{competency_id}/status",
    "A student's status on one competency",
    "competency",
    "Competency API",
    lambda c: c.v.apiread.competency_status(
        c.actor, c.params["student_id"], c.params["competency_id"]
    ),
)

# ---- evidence (API011) -----------------------------------------------------------------------------------------------------------
read(
    "/students/{student_id}/portfolio",
    "A student's portfolio: evidence by competency with decisions",
    "evidence",
    "Evidence API",
    lambda c: c.v.apiread.portfolio(c.actor, c.params["student_id"]),
    paged=True,
)
read(
    "/evidence/{evidence_id}",
    "One evidence record with all versions",
    "evidence",
    "Evidence API",
    lambda c: c.v.apiread.evidence(c.actor, c.params["evidence_id"]),
)
read(
    "/evidence/{evidence_id}/verify",
    "Verify an evidence record's hash chain",
    "evidence",
    "Evidence API",
    lambda c: c.v.apiread.evidence_verify(c.actor, c.params["evidence_id"]),
)

# ---- assessment (API012) ---------------------------------------------------------------------------------------------------------
read(
    "/competencies/{competency_id}/rubric",
    "Current rubric",
    "assessment",
    "Assessment API",
    lambda c: c.v.apiread.rubric(c.actor, c.params["competency_id"]),
)
read(
    "/assessments/decisions",
    "Assessment decisions",
    "assessment",
    "Assessment API",
    lambda c: c.v.apiread.decisions(c.actor, q(c, "student_id"), q(c, "outcome")),
    ("student_id", "outcome"),
    True,
)
read(
    "/assessments/attempts",
    "Assessment attempts",
    "assessment",
    "Assessment API",
    lambda c: c.v.apiread.attempts(c.actor, q(c, "status")),
    ("status",),
    True,
)

# ---- attachment (API013) ---------------------------------------------------------------------------------------------------------
read(
    "/attachments/placements",
    "Industrial attachment placements",
    "attachment",
    "Attachment API",
    lambda c: c.v.apiread.placements(c.actor, q(c, "status")),
    ("status",),
    True,
)
read(
    "/attachments/placements/{placement_id}/{kind}",
    "Attendance, logbook, tasks, incidents ... of one placement",
    "attachment",
    "Attachment API",
    lambda c: c.v.apiread.placement_records(
        c.actor, c.params["kind"], c.params["placement_id"]
    ),
    paged=True,
)
read(
    "/attachments/employers",
    "Registered employers (contact details for administrators only)",
    "attachment",
    "Attachment API",
    lambda c: c.v.apiread.employers(c.actor),
    paged=True,
)

# ---- scenario (API014) -----------------------------------------------------------------------------------------------------------
read(
    "/scenarios/templates",
    "Scenario templates",
    "scenario",
    "Scenario API",
    lambda c: c.v.apiread.scenario_templates(c.actor, q(c, "status")),
    ("status",),
    True,
)
read(
    "/scenarios/runs",
    "Scenario runs",
    "scenario",
    "Scenario API",
    lambda c: c.v.apiread.scenario_runs(c.actor, q(c, "status"), q(c, "student_id")),
    ("status", "student_id"),
    True,
)
read(
    "/scenarios/runs/{run_id}",
    "One run: variables, events, history, score",
    "scenario",
    "Scenario API",
    lambda c: c.v.registers.get(c.actor, c.params["run_id"]),
)
read(
    "/scenarios/runs/{run_id}/replay",
    "Re-derive a run from its seed and recorded choices (consistent=false means the stored state was altered)",
    "scenario",
    "Scenario API",
    lambda c: c.v.registers.replay_run(c.actor, c.params["run_id"]),
)
read(
    "/scenarios/library",
    "Published scenarios",
    "scenario",
    "Scenario API",
    lambda c: c.v.apiread.scenario_library(
        c.actor, q(c, "domain"), q(c, "difficulty"), q(c, "q")
    ),
    ("domain", "difficulty", "q"),
    True,
)

# ---- analytics (API016) ----------------------------------------------------------------------------------------------------------
read(
    "/analytics/evidence",
    "Evidence analytics",
    "analytics",
    "Analytics API",
    lambda c: c.v.apiread.analytics_evidence(c.actor),
)
read(
    "/analytics/assessments",
    "Assessment analytics",
    "analytics",
    "Analytics API",
    lambda c: c.v.apiread.analytics_assessment(c.actor),
)
read(
    "/analytics/coverage",
    "Competency coverage",
    "analytics",
    "Analytics API",
    lambda c: c.v.apiread.analytics_coverage(c.actor, q(c, "programme_id")),
    ("programme_id",),
)
read(
    "/analytics/cohorts/{cohort_id}",
    "Cohort analytics",
    "analytics",
    "Analytics API",
    lambda c: c.v.apiread.analytics_cohort(c.actor, c.params["cohort_id"]),
)
read(
    "/analytics/attachment",
    "Attachment analytics (BI014)",
    "analytics",
    "Analytics API",
    lambda c: c.v.apiread.analytics_attachment(c.actor),
)
read(
    "/analytics/scenarios",
    "Scenario analytics (BI015)",
    "analytics",
    "Analytics API",
    lambda c: c.v.apiread.analytics_scenarios(c.actor),
)
read(
    "/analytics/simulation-performance",
    "Simulation performance analytics (BI017)",
    "analytics",
    "Analytics API",
    lambda c: c.v.apiread.analytics_simulation(c.actor, q(c, "programme_id")),
    ("programme_id",),
)
read(
    "/companies/{company_id}/analytics/kpis",
    "Business KPIs for a period",
    "analytics",
    "Analytics API",
    lambda c: c.v.apiread.analytics_kpis(
        c.actor, _co(c), need(c, "from_date"), need(c, "to_date")
    ),
    ("from_date", "to_date"),
)
