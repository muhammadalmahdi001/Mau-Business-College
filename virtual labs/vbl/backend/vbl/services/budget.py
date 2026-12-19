"""Budgets (AC110 Sales, AC111 Purchases, AC112 Expense, AC113 Cash, AC114 Variance).

A budget is a set of per-account targets for a date range, scoped to one of the four kinds. Lines are
editable while DRAFT (AX004-style draft/approve, DB-trigger locked once APPROVED, mirroring payroll's
draft/approve segregation: any accounting.post actor drafts it, only accounting.manage can approve).
Variance (AC114) re-derives the actual movement straight from the ledger for the same account and period
-- never from a client-supplied figure -- using the same normal-balance sign convention as the rest of the
accounting engine (see accounting.NORMAL / _net_by_type)."""

from ..audit import record
from ..db import now
from ..errors import Conflict, NotFound, ValidationFailed
from ..security import require
from .accounting import NORMAL, _date

# A CASH budget line is the planned movement in a cash/bank account for the period, so it may be negative (batch 48: a planned fall in cash).
# Each budget kind is pinned to the account type its lines must draw from, so a "Sales Budget" line can only
# be a revenue account, a "Cash Budget" line only an asset (cash/bank) account, and so on.
TYPE_ACCOUNT_TYPE = {
    "SALES": "REVENUE",
    "PURCHASES": "EXPENSE",
    "EXPENSE": "EXPENSE",
    "CASH": "ASSET",
}


class BudgetService:
    def __init__(self, db, accounting):
        self.db = db
        self.acct = accounting

    def _budget(self, company_id, budget_id):
        b = self.db.one(
            "SELECT * FROM budgets WHERE id=? AND company_id=?", (budget_id, company_id)
        )
        if not b:
            raise NotFound("budget")
        return b

    def _lines(self, budget_id):
        return self.db.all(
            "SELECT l.id,a.code account,a.name account_name,l.amount_minor FROM budget_lines l"
            " JOIN accounts a ON a.id=l.account_id WHERE l.budget_id=? ORDER BY a.code",
            (budget_id,),
        )

    def _resolve_lines(self, company_id, type_, lines):
        if not isinstance(lines, list) or not lines:
            raise ValidationFailed("a budget needs at least one line")
        want, seen, resolved = TYPE_ACCOUNT_TYPE[type_], set(), []
        for i, ln in enumerate(lines, 1):
            if not isinstance(ln, dict):
                raise ValidationFailed(f"line {i} is malformed")
            amt = ln.get("amount_minor")
            if isinstance(amt, bool) or not isinstance(amt, int) or abs(amt) > 10**13:
                raise ValidationFailed(
                    f"line {i}: amount_minor must be a whole number of minor units"
                )
            if amt < 0 and type_ != "CASH":
                raise ValidationFailed(
                    f"line {i}: amount_minor must be a non-negative integer (only a cash budget may plan a fall in cash)"
                )
            code = str(ln.get("account", ""))
            acct = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, code),
            )
            if not acct:
                raise ValidationFailed(f"line {i}: unknown account {code!r}")
            if acct["type"] != want or acct["control"]:
                raise ValidationFailed(
                    f"line {i}: {code} must be a non-control {want} account for a {type_} budget"
                )
            if acct["id"] in seen:
                raise ValidationFailed(f"line {i}: account {code} repeated")
            seen.add(acct["id"])
            resolved.append((acct["id"], amt))
        return resolved

    # ---- AC110 sales / AC111 purchases / AC112 expense / AC113 cash: one create path, kind-checked -------------
    def create_budget(
        self, actor, company_id, type_, name, period_start, period_end, lines
    ):
        self.acct._co(actor, company_id, write=True)
        if type_ not in TYPE_ACCOUNT_TYPE:
            raise ValidationFailed(
                "type must be one of SALES, PURCHASES, EXPENSE, CASH"
            )
        if not isinstance(name, str) or not name.strip():
            raise ValidationFailed("name is required")
        s, e = _date(period_start, "period_start"), _date(period_end, "period_end")
        if s > e:
            raise ValidationFailed("period_start must not be after period_end")
        resolved = self._resolve_lines(company_id, type_, lines)
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM budgets WHERE company_id=? AND type=? AND period_start=? AND period_end=?",
                (company_id, type_, s, e),
            ):
                raise Conflict(f"a {type_} budget already exists for that period")
            bid = self.db.insert(
                "budgets",
                institution_id=actor.institution_id,
                company_id=company_id,
                type=type_,
                name=name.strip(),
                period_start=s,
                period_end=e,
                status="DRAFT",
                created_by=actor.user_id,
                created_at=now(),
            )
            for aid, amt in resolved:
                self.db.insert(
                    "budget_lines", budget_id=bid, account_id=aid, amount_minor=amt
                )
            record(
                self.db,
                actor,
                "budget.create",
                "budget",
                bid,
                {"type": type_, "period": [s, e], "lines": len(resolved)},
            )
            return bid

    def update_line(self, actor, company_id, budget_id, account, amount_minor):
        self.acct._co(actor, company_id, write=True)
        if (
            isinstance(amount_minor, bool)
            or not isinstance(amount_minor, int)
            or abs(amount_minor) > 10**13
        ):
            raise ValidationFailed("amount_minor must be a whole number of minor units")
        with self.db.tx():
            b = self._budget(company_id, budget_id)
            if amount_minor < 0 and b["type"] != "CASH":
                raise ValidationFailed(
                    "amount_minor must be a non-negative integer (only a cash budget may plan a fall in cash)"
                )
            if b["status"] != "DRAFT":
                raise Conflict("budget is no longer a draft")
            acct = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(account)),
            )
            if not acct:
                raise NotFound("account")
            line = self.db.one(
                "SELECT * FROM budget_lines WHERE budget_id=? AND account_id=?",
                (budget_id, acct["id"]),
            )
            if not line:
                raise NotFound("budget line")
            self.db.run(
                "UPDATE budget_lines SET amount_minor=? WHERE id=?",
                (amount_minor, line["id"]),
            )
            record(
                self.db,
                actor,
                "budget.adjust",
                "budget",
                budget_id,
                {"account": acct["code"], "amount_minor": amount_minor},
            )

    def approve_budget(self, actor, company_id, budget_id):
        """Approval is deliberately separate from drafting (accounting.manage only, like payroll approval) --
        a student can prepare a budget as an exercise but cannot sign it off themselves."""
        require(actor, "accounting.manage")
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            b = self._budget(company_id, budget_id)
            if b["status"] != "DRAFT":
                raise Conflict("budget already approved")
            self.db.run(
                "UPDATE budgets SET status='APPROVED', approved_by=?, approved_at=? WHERE id=?",
                (actor.user_id, now(), budget_id),
            )
            record(self.db, actor, "budget.approve", "budget", budget_id)

    def get_budget(self, actor, company_id, budget_id):
        self.acct._co(actor, company_id)
        b = self._budget(company_id, budget_id)
        b["lines"] = self._lines(budget_id)
        b["total_minor"] = sum(l["amount_minor"] for l in b["lines"])
        return b

    def list_budgets(self, actor, company_id, type_=None, status=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM budgets WHERE company_id=?", [company_id]
        if type_:
            q += " AND type=?"
            a.append(type_)
        if status:
            q += " AND status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY period_start", a)

    # ---- AC114 budget variance --------------------------------------------------------------------------------
    def variance(self, actor, company_id, budget_id):
        """Actual per line is re-derived from journal_lines/journals for the budget's own period -- never stored
        or client-supplied. favorable follows the account's normal balance: for an EXPENSE line, spending less
        than budgeted is favorable; for revenue/cash lines, more than budgeted is favorable."""
        self.acct._co(actor, company_id)
        b = self._budget(company_id, budget_id)
        rows, tb, ta = [], 0, 0
        for l in self.db.all(
            "SELECT l.amount_minor,a.id account_id,a.code,a.name,a.type FROM budget_lines l"
            " JOIN accounts a ON a.id=l.account_id WHERE l.budget_id=? ORDER BY a.code",
            (budget_id,),
        ):
            r = self.db.one(
                "SELECT COALESCE(SUM(jl.debit_minor),0) d, COALESCE(SUM(jl.credit_minor),0) c FROM journal_lines jl"
                " JOIN journals j ON j.id=jl.journal_id WHERE jl.account_id=? AND j.date>=? AND j.date<=?",
                (l["account_id"], b["period_start"], b["period_end"]),
            )
            sign = 1 if NORMAL[l["type"]] == "D" else -1
            actual = sign * (r["d"] - r["c"])
            var = actual - l["amount_minor"]
            favorable = var <= 0 if l["type"] == "EXPENSE" else var >= 0
            rows.append(
                {
                    "account": l["code"],
                    "name": l["name"],
                    "budget_minor": l["amount_minor"],
                    "actual_minor": actual,
                    "variance_minor": var,
                    "favorable": favorable,
                }
            )
            tb += l["amount_minor"]
            ta += actual
        return {
            "budget_id": budget_id,
            "type": b["type"],
            "period_start": b["period_start"],
            "period_end": b["period_end"],
            "rows": rows,
            "total_budget_minor": tb,
            "total_actual_minor": ta,
            "total_variance_minor": ta - tb,
        }
