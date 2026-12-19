"""Batch 27 - API003..API014 and API016: the read side of the public API, one method per resource.

The same methods serve two kinds of caller and add no rules of their own:
  * a signed-in person - the underlying service applies that person's role (a student only ever sees their own company, evidence and results);
  * an API key - the gateway builds a read-only actor for the key's institution (security.api_key_actor: the `qa` role's permissions, which
    contain no write permission at all, and none of the institution's role overrides). The route's scope (`<domain>:read`) decides which of
    these methods the key may reach; the service layer still enforces tenancy exactly as for people.
Everything is institution-scoped by the services; nothing here takes an institution id from the client.

Data minimisation: student lists carry id, name, cohorts - no e-mail unless the caller may manage users; no password or MFA data ever.
List methods return plain lists; the HTTP layer paginates them (limit/offset) in one place.
"""

from ..errors import NotFound, ValidationFailed
from ..security import require, require_institution

TRADE_SALES = ("QUOTATION", "SALES_ORDER", "DELIVERY_NOTE")
TRADE_PROCUREMENT = ("REQUISITION", "PURCHASE_ORDER", "GOODS_RECEIPT")


class ApiReadService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    # ---- student (API003) -------------------------------------------------------------------------------------------
    def students(self, actor, cohort_id=None):
        require(actor, "assessment.read_all")
        inst = require_institution(actor)
        q, a = (
            "SELECT u.id,u.name,u.active FROM users u WHERE u.institution_id=? AND u.role='student'",
            [inst],
        )
        if cohort_id:
            q += " AND u.id IN (SELECT user_id FROM cohort_members WHERE cohort_id=?)"
            a.append(cohort_id)
        rows = self.db.all(q + " ORDER BY u.name", tuple(a))
        for r in rows:
            r["cohort_ids"] = [
                c["cohort_id"]
                for c in self.db.all(
                    "SELECT cohort_id FROM cohort_members WHERE user_id=? ORDER BY cohort_id",
                    (r["id"],),
                )
            ]
        return rows

    def student(self, actor, student_id):
        inst = require_institution(actor)
        if student_id != actor.user_id:
            require(actor, "assessment.read_all")
        u = self.db.one(
            "SELECT id,name,email,active FROM users WHERE id=? AND institution_id=? AND role='student'",
            (student_id, inst),
        )
        if not u:
            raise NotFound("student")
        if not actor.can("user.manage") and student_id != actor.user_id:
            u.pop("email")
        u["cohort_ids"] = [
            c["cohort_id"]
            for c in self.db.all(
                "SELECT cohort_id FROM cohort_members WHERE user_id=?", (student_id,)
            )
        ]
        u["companies"] = self.db.one(
            "SELECT COUNT(*) n FROM companies WHERE institution_id=? AND owner_id=?",
            (inst, student_id),
        )["n"]
        port = self.v.competency.portfolio(actor, student_id)
        u["competencies"] = [
            {
                "code": p["competency"]["code"],
                "title": p["competency"]["title"],
                "status": p["status"],
                "evidence": len(p["evidence"]),
            }
            for p in port
        ]
        return u

    def cohorts(self, actor):
        require(actor, "programme.read")
        inst = require_institution(actor)
        return self.db.all(
            "SELECT c.id,c.name,c.programme_id,(SELECT COUNT(*) FROM cohort_members m WHERE m.cohort_id=c.id) members FROM cohorts c WHERE c.institution_id=? ORDER BY c.name",
            (inst,),
        )

    # ---- company (API004) -------------------------------------------------------------------------------------------
    def companies(self, actor):
        return self.v.company.list_companies(actor)

    def company(self, actor, company_id):
        c = self.v.company._company(actor, company_id)
        n = lambda t: self.db.one(
            f"SELECT COUNT(*) n FROM {t} WHERE company_id=?", (company_id,)
        )["n"]  # noqa: E731 - fixed table names
        return {
            **{
                k: c[k]
                for k in (
                    "id",
                    "name",
                    "industry",
                    "currency",
                    "status",
                    "owner_id",
                    "created_at",
                    "parent_company_id",
                )
            },
            "counts": {
                "employees": n("employees"),
                "customers": n("customers"),
                "suppliers": n("suppliers"),
                "products": n("products"),
                "journals": n("journals"),
            },
        }

    def org(self, actor, company_id):
        return self.v.company.org_structure(actor, company_id)

    # ---- accounting (API005) ----------------------------------------------------------------------------------------
    def accounts(self, actor, company_id):
        return self.v.accounting.list_accounts(actor, company_id)

    def periods(self, actor, company_id):
        return self.v.accounting.list_periods(actor, company_id)

    def journals(self, actor, company_id, limit=500, offset=0):
        return self.v.accounting.list_journals(actor, company_id, limit, offset)

    def journal(self, actor, company_id, journal_id):
        return self.v.accounting.get_journal(actor, company_id, journal_id)

    def trial_balance(self, actor, company_id, as_at=None):
        return self.v.accounting.trial_balance(actor, company_id, as_at)

    def profit_and_loss(self, actor, company_id, from_date, to_date):
        return self.v.accounting.profit_and_loss(actor, company_id, from_date, to_date)

    def balance_sheet(self, actor, company_id, as_at):
        return self.v.accounting.balance_sheet(actor, company_id, as_at)

    def ledger(self, actor, company_id, account_code, from_date=None, to_date=None):
        return self.v.accounting.ledger(
            actor, company_id, account_code, from_date, to_date
        )

    # ---- sales (API006) ---------------------------------------------------------------------------------------------
    def customers(self, actor, company_id):
        self.v.accounting._co(actor, company_id)
        return self.db.all(
            "SELECT id,name,credit_limit_minor,balance_minor,payment_terms_days,status FROM customers WHERE company_id=? ORDER BY name",
            (company_id,),
        )

    def sales_documents(self, actor, company_id, kind):
        if kind not in TRADE_SALES:
            raise ValidationFailed("kind must be one of " + ", ".join(TRADE_SALES))
        return self.v.trade.list_documents(actor, company_id, kind)

    def receivables(self, actor, company_id, party_id=None):
        return self.v.subledger.list_documents(actor, company_id, "AR", party_id)

    def receivables_ageing(self, actor, company_id, as_at):
        return self.v.subledger.ageing(actor, company_id, "AR", as_at)

    # ---- procurement (API007) ---------------------------------------------------------------------------------------
    def suppliers(self, actor, company_id):
        self.v.accounting._co(actor, company_id)
        return self.db.all(
            "SELECT id,name,payment_terms_days,lead_time_days,status FROM suppliers WHERE company_id=? ORDER BY name",
            (company_id,),
        )

    def procurement_documents(self, actor, company_id, kind):
        if kind not in TRADE_PROCUREMENT:
            raise ValidationFailed(
                "kind must be one of " + ", ".join(TRADE_PROCUREMENT)
            )
        return self.v.trade.list_documents(actor, company_id, kind)

    def payables(self, actor, company_id, party_id=None):
        return self.v.subledger.list_documents(actor, company_id, "AP", party_id)

    def procurement_exceptions(self, actor, company_id, status=None):
        return self.v.procurement.list_procurement_exceptions(actor, company_id, status)

    def supplier_scorecard(self, actor, company_id, supplier_id):
        return self.v.procurement.supplier_scorecard(actor, company_id, supplier_id)

    def commitments(self, actor, company_id, as_at=None):
        return self.v.trade.commitments_report(actor, company_id, as_at)

    # ---- inventory (API008) -----------------------------------------------------------------------------------------
    def products(self, actor, company_id):
        self.v.accounting._co(actor, company_id)
        return self.db.all(
            "SELECT id,sku,name,kind,price_minor,cost_minor,stock_qty,stock_value_minor,reorder_level,reorder_qty FROM products WHERE company_id=? ORDER BY sku",
            (company_id,),
        )

    def stock_valuation(self, actor, company_id):
        return self.v.inventory.valuation(actor, company_id)

    def stock_card(self, actor, company_id, product_id):
        return self.v.inventory.stock_card(actor, company_id, product_id)

    def reorder_report(self, actor, company_id):
        return self.v.inventory.reorder_report(actor, company_id)

    # ---- hr (API009) ------------------------------------------------------------------------------------------------
    def employees(self, actor, company_id):
        self.v.accounting._co(actor, company_id)
        return self.db.all(
            "SELECT e.id,e.name,e.department_id,e.position_id,e.salary_minor,e.status FROM employees e WHERE e.company_id=? ORDER BY e.name",
            (company_id,),
        )

    def payroll_runs(self, actor, company_id):
        return self.v.payroll.list_runs(actor, company_id)

    def payroll_run(self, actor, company_id, run_id):
        return self.v.payroll.get_run(actor, company_id, run_id)

    # ---- competency (API010) ----------------------------------------------------------------------------------------
    def programmes(self, actor):
        return self.v.platform.list_programmes(actor)

    def units(self, actor, programme_id):
        return self.v.platform.list_units(actor, programme_id)

    def competencies(self, actor, unit_id=None):
        return self.v.competency.list_competencies(actor, unit_id)

    def competency_mappings(self, actor, competency_id):
        return self.v.competency.list_mappings(actor, competency_id)

    def competency_status(self, actor, student_id, competency_id):
        return self.v.competency.status(actor, student_id, competency_id)

    # ---- evidence (API011) ------------------------------------------------------------------------------------------
    def portfolio(self, actor, student_id):
        return self.v.competency.portfolio(actor, student_id)

    def evidence(self, actor, evidence_id):
        return self.v.competency.get_evidence(actor, evidence_id)

    def evidence_verify(self, actor, evidence_id):
        ok, detail = self.v.competency.verify_evidence(actor, evidence_id)
        return {"verified": ok, "detail": detail}

    # ---- assessment (API012) ----------------------------------------------------------------------------------------
    def rubric(self, actor, competency_id):
        return self.v.assessment.get_rubric(actor, competency_id)

    def decisions(self, actor, student_id=None, outcome=None):
        inst = require_institution(actor)
        if student_id != actor.user_id:
            require(actor, "assessment.read_all")
        if outcome and outcome not in ("COMPETENT", "NOT_YET_COMPETENT"):
            raise ValidationFailed("outcome must be COMPETENT or NOT_YET_COMPETENT")
        q, a = (
            (
                "SELECT a.id attempt_id,a.student_id,a.competency_id,a.attempt_no,a.submitted_at,d.outcome,d.decided_at FROM assessment_attempts a "
                "JOIN assessment_decisions d ON d.attempt_id=a.id WHERE a.institution_id=?"
            ),
            [inst],
        )
        if student_id:
            q, a = q + " AND a.student_id=?", a + [student_id]
        if outcome:
            q, a = q + " AND d.outcome=?", a + [outcome]
        return self.db.all(q + " ORDER BY d.decided_at, a.id", tuple(a))

    def attempts(self, actor, status=None):
        require(actor, "assessment.read_all")
        inst = require_institution(actor)
        if status and status not in ("SUBMITTED", "IN_REVIEW", "DECIDED"):
            raise ValidationFailed("status must be SUBMITTED, IN_REVIEW or DECIDED")
        q, a = (
            "SELECT id,evidence_id,student_id,competency_id,attempt_no,status,submitted_at FROM assessment_attempts WHERE institution_id=?",
            [inst],
        )
        if status:
            q, a = q + " AND status=?", a + [status]
        return self.db.all(q + " ORDER BY submitted_at, id", tuple(a))

    # ---- attachment (API013) ----------------------------------------------------------------------------------------
    def placements(self, actor, status=None):
        return self.v.registers.list(actor, "placement", status)

    def placement_records(self, actor, kind, placement_id):
        if (
            kind
            not in (
                "attendance_log",
                "logbook_entry",
                "placement_task",
                "supervisor_assessment",
                "placement_incident",
                "employer_feedback",
                "workplace_evidence",
                "placement_competency",
            )
        ):  # batch 51: the competencies a placement is mapped to, so a student can pick one to promote evidence under
            raise ValidationFailed("kind is not a placement record kind")
        return self.v.registers.list(actor, kind, None, {"placement": placement_id})

    def employers(self, actor):
        rows = self.v.registers.list(actor, "employer")
        if not actor.can(
            "user.manage"
        ):  # contact details are personal data: administrators only
            for r in rows:
                r["data"] = {
                    k: x
                    for k, x in r["data"].items()
                    if k not in ("email", "contact_person")
                }
        return rows

    # ---- scenario (API014) ------------------------------------------------------------------------------------------
    def scenario_templates(self, actor, status=None):
        return self.v.registers.list(actor, "scenario_template", status)

    def scenario_runs(self, actor, status=None, student_id=None):
        return self.v.registers.list(
            actor,
            "scenario_run",
            status,
            {"student": student_id} if student_id else None,
        )

    def scenario_library(self, actor, domain=None, difficulty=None, q=None):
        return self.v.registers.scenario_library(actor, domain, difficulty, q)

    # ---- analytics (API016) -----------------------------------------------------------------------------------------
    def analytics_evidence(self, actor):
        return self.v.analytics.evidence_analytics(actor)

    def analytics_assessment(self, actor):
        return self.v.analytics.assessment_analytics(actor)

    def analytics_coverage(self, actor, programme_id=None):
        return self.v.analytics.coverage_analysis(actor, programme_id)

    def analytics_kpis(self, actor, company_id, from_date, to_date):
        return self.v.analytics.business_kpis(actor, company_id, from_date, to_date)

    def analytics_cohort(self, actor, cohort_id):
        return self.v.analytics.cohort_analytics(actor, cohort_id)

    def analytics_attachment(self, actor):
        return self.v.analytics.attachment_analytics(actor)

    def analytics_scenarios(self, actor):
        return self.v.analytics.scenario_analytics(actor)

    def analytics_simulation(self, actor, programme_id=None):
        return self.v.analytics.simulation_performance(actor, programme_id)
