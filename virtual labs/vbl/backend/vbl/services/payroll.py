"""Payroll (AC070-AC073). AC070 employee payroll data reuses the existing employees table (salary_minor).
A run is DRAFT (lines editable = AC072 adjustments) -> APPROVED (posts one journal: Dr Salaries Expense,
Cr Deductions Payable per type, Cr Payroll Liabilities for net = AC073) -> PAID (Dr Payroll Liabilities, Cr Bank)."""

from ..audit import record
from ..db import dumps, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require
from .accounting import _date

SALARY, LIABILITY, DEDUCTIONS = "6000", "2200", "2210"


def _net(gross, deductions):
    return gross - sum(d["amount_minor"] for d in deductions)


class PayrollService:
    def __init__(self, db, accounting):
        self.db = db
        self.acct = accounting

    def _run(self, company_id, run_id, status=None):
        r = self.db.one(
            "SELECT * FROM payroll_runs WHERE id=? AND company_id=?",
            (run_id, company_id),
        )
        if not r:
            raise NotFound("payroll run")
        if status and r["status"] not in status:
            raise Conflict(
                f"payroll run is {r['status']}; expected {' or '.join(status)}"
            )
        return r

    def _lines(self, run_id):
        import json

        rows = self.db.all(
            "SELECT l.*, e.name employee_name FROM payroll_lines l JOIN employees e ON e.id=l.employee_id WHERE l.run_id=? ORDER BY e.name",
            (run_id,),
        )
        for r in rows:
            r["deductions"] = json.loads(r["deductions"])
        return rows

    # ---- AC071 process ------------------------------------------------------------------------------------
    def process_payroll(
        self, actor, company_id, period_start, period_end, employee_ids=None
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot run payroll")
        s, e = _date(period_start, "period_start"), _date(period_end, "period_end")
        if s > e:
            raise ValidationFailed("period_start must not be after period_end")
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM payroll_runs WHERE company_id=? AND period_start=? AND period_end=?",
                (company_id, s, e),
            ):
                raise Conflict("a payroll run already exists for this period")
            emps = self.db.all(
                "SELECT * FROM employees WHERE company_id=? AND status='ACTIVE'"
                + (
                    " AND id IN (%s)" % ",".join("?" * len(employee_ids))
                    if employee_ids
                    else ""
                ),
                (company_id, *(employee_ids or [])),
            )
            if not emps:
                raise ValidationFailed("no active employees to pay")
            rid = self.db.insert(
                "payroll_runs",
                institution_id=actor.institution_id,
                company_id=company_id,
                period_start=s,
                period_end=e,
                status="DRAFT",
                created_by=actor.user_id,
                created_at=now(),
            )
            for emp in emps:
                self.db.insert(
                    "payroll_lines",
                    run_id=rid,
                    employee_id=emp["id"],
                    gross_minor=emp["salary_minor"],
                    deductions="[]",
                    net_minor=emp["salary_minor"],
                )
            record(
                self.db,
                actor,
                "payroll.process",
                "payroll_run",
                rid,
                {"period": [s, e], "employees": len(emps)},
            )
            return rid

    # ---- AC072 adjustments (draft only) -------------------------------------------------------------------------
    def adjust_line(
        self, actor, company_id, run_id, employee_id, gross_minor=None, deductions=None
    ):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            self._run(company_id, run_id, ("DRAFT",))
            line = self.db.one(
                "SELECT * FROM payroll_lines WHERE run_id=? AND employee_id=?",
                (run_id, employee_id),
            )
            if not line:
                raise NotFound("payroll line")
            g = gross_minor if gross_minor is not None else line["gross_minor"]
            if isinstance(g, bool) or not isinstance(g, int) or g < 0:
                raise ValidationFailed("gross must be a non-negative integer")
            d = (
                deductions
                if deductions is not None
                else __import__("json").loads(line["deductions"])
            )
            if not isinstance(d, list):
                raise ValidationFailed("deductions must be a list")
            total = 0
            for item in d:
                if (
                    not isinstance(item, dict)
                    or not item.get("type")
                    or isinstance(item.get("amount_minor"), bool)
                    or not isinstance(item.get("amount_minor"), int)
                    or item["amount_minor"] < 0
                ):
                    raise ValidationFailed(
                        "each deduction needs a type and a non-negative amount_minor"
                    )
                total += item["amount_minor"]
            if total > g:
                raise ValidationFailed("deductions cannot exceed gross pay")
            self.db.run(
                "UPDATE payroll_lines SET gross_minor=?, deductions=?, net_minor=? WHERE run_id=? AND employee_id=?",
                (g, dumps(d), g - total, run_id, employee_id),
            )
            record(
                self.db,
                actor,
                "payroll.adjust",
                "payroll_run",
                run_id,
                {"employee_id": employee_id, "gross_minor": g, "deductions": d},
            )

    def get_run(self, actor, company_id, run_id):
        self.acct._co(actor, company_id)
        r = self._run(company_id, run_id)
        r["lines"] = self._lines(run_id)
        r["total_gross_minor"] = sum(l["gross_minor"] for l in r["lines"])
        r["total_net_minor"] = sum(l["net_minor"] for l in r["lines"])
        return r

    def list_runs(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT id,period_start,period_end,status FROM payroll_runs WHERE company_id=? ORDER BY period_start",
            (company_id,),
        )

    # ---- AC073 payroll accounting -----------------------------------------------------------------------------------
    def approve_payroll(self, actor, company_id, run_id, date):
        require(actor, "accounting.manage")
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        d = _date(date, "date")
        with self.db.tx():
            r = self._run(company_id, run_id, ("DRAFT",))
            lines = self._lines(run_id)
            gross = sum(l["gross_minor"] for l in lines)
            net = sum(l["net_minor"] for l in lines)
            ded = gross - net
            if gross == 0:
                raise ValidationFailed("payroll run has no pay to post")
            j_lines = [
                {"account": SALARY, "debit": gross},
                {"account": LIABILITY, "credit": net},
            ]
            if ded:
                j_lines.append({"account": DEDUCTIONS, "credit": ded})
            jid = self.acct._post(
                actor,
                company_id,
                d,
                f"Payroll {r['period_start']} to {r['period_end']}",
                j_lines,
                "ADJUSTMENT",
                f"payroll:{run_id}",
                None,
            )
            self.db.run(
                "UPDATE payroll_runs SET status='APPROVED', journal_id=?, approved_by=?, approved_at=? WHERE id=?",
                (jid, actor.user_id, now(), run_id),
            )
            record(
                self.db,
                actor,
                "payroll.approve",
                "payroll_run",
                run_id,
                {
                    "gross_minor": gross,
                    "net_minor": net,
                    "deductions_minor": ded,
                    "journal_id": jid,
                },
            )
            return jid

    def pay_payroll(self, actor, company_id, run_id, date, bank_account="1000"):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        d = _date(date, "date")
        with self.db.tx():
            r = self._run(company_id, run_id, ("APPROVED",))
            net = sum(l["net_minor"] for l in self._lines(run_id))
            jid = self.acct._post(
                actor,
                company_id,
                d,
                f"Payroll payment {r['period_start']} to {r['period_end']}",
                [
                    {"account": LIABILITY, "debit": net},
                    {"account": bank_account, "credit": net},
                ],
                "ADJUSTMENT",
                f"payroll:{run_id}",
                None,
            )
            self.db.run(
                "UPDATE payroll_runs SET status='PAID', payment_journal_id=?, paid_at=? WHERE id=?",
                (jid, now(), run_id),
            )
            record(
                self.db,
                actor,
                "payroll.pay",
                "payroll_run",
                run_id,
                {"net_minor": net, "journal_id": jid},
            )
            return jid
