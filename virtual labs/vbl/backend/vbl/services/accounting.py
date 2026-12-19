"""Accounting engine (batch 2): chart of accounts, periods, double-entry journals, ledger, trial balance,
reversals, basic financial statements, integrity checker. Amounts are integer minor units.
Every rule lives here, server-side; journals and lines are immutable (DB triggers) — corrections are reversals."""

import calendar
import datetime
from ..audit import record
from ..db import now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require

NORMAL = {"ASSET": "D", "EXPENSE": "D", "LIABILITY": "C", "EQUITY": "C", "REVENUE": "C"}
SOURCE_TYPES = ("MANUAL", "ADJUSTMENT", "SUBLEDGER", "REVERSAL")
DEFAULT_CHART = [
    ("1000", "Bank", "ASSET"),
    ("1010", "Cash in Hand", "ASSET"),
    ("1100", "Accounts Receivable", "ASSET", "AR"),
    ("1200", "Inventory", "ASSET"),
    ("1300", "Other Receivables", "ASSET"),
    ("1500", "Property, Plant & Equipment", "ASSET"),
    ("1510", "Accumulated Depreciation", "ASSET"),
    ("2000", "Accounts Payable", "LIABILITY", "AP"),
    ("2100", "Accruals", "LIABILITY"),
    ("2150", "Goods Received Not Invoiced", "LIABILITY"),
    ("2200", "Payroll Liabilities", "LIABILITY"),
    ("2210", "Statutory Deductions Payable", "LIABILITY"),
    ("3000", "Owner's Capital", "EQUITY"),
    ("3100", "Retained Earnings", "EQUITY"),
    ("4000", "Sales Revenue", "REVENUE"),
    ("5000", "Cost of Sales", "EXPENSE"),
    ("6000", "Salaries & Wages", "EXPENSE"),
    ("6100", "Rent", "EXPENSE"),
    ("6200", "Utilities", "EXPENSE"),
    ("5200", "Inventory Adjustments", "EXPENSE"),
    ("6800", "Depreciation Expense", "EXPENSE"),
    ("6850", "Loss on Disposal of Assets", "EXPENSE"),
    ("4900", "Gain on Disposal of Assets", "REVENUE"),
    ("6900", "Bank Charges", "EXPENSE"),
    ("6950", "Cash Over/Short", "EXPENSE"),
]


def _date(v, label):
    try:
        if not isinstance(v, str):
            raise ValueError
        return datetime.date.fromisoformat(v).isoformat()
    except ValueError:
        raise ValidationFailed(f"{label} must be an ISO date (YYYY-MM-DD)")


def _amount(v, label):
    if isinstance(v, bool) or not isinstance(v, int) or v < 0:
        raise ValidationFailed(f"{label} must be a non-negative integer (minor units)")
    return v


class AccountingService:
    def __init__(self, db, company_service):
        self.db = db
        self.companies = company_service

    def _co(self, actor, company_id, write=False):
        require(actor, "accounting.post" if write else "accounting.read")
        return self.companies._company(actor, company_id, write=write)

    # ---- AC020 chart of accounts / AC001 setup ---------------------------------------------
    def create_account(self, actor, company_id, code, name, type_, control=None):
        """control='AR'/'AP' marks a subledger control account: manual journals may not post to it (AX012)."""
        self._co(actor, company_id, write=True)
        if type_ not in NORMAL:
            raise ValidationFailed("invalid account type")
        if (
            control not in (None, "AR", "AP")
            or (control == "AR" and type_ != "ASSET")
            or (control == "AP" and type_ != "LIABILITY")
        ):
            raise ValidationFailed("invalid control account designation")
        if (
            not isinstance(code, str)
            or not code.strip()
            or not isinstance(name, str)
            or not name.strip()
        ):
            raise ValidationFailed("code and name are required")
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM accounts WHERE company_id=? AND code=?",
                (company_id, code.strip()),
            ):
                raise Conflict("account code exists")
            if control and self.db.one(
                "SELECT id FROM accounts WHERE company_id=? AND control=?",
                (company_id, control),
            ):
                raise Conflict(f"company already has a {control} control account")
            aid = self.db.insert(
                "accounts",
                institution_id=actor.institution_id,
                company_id=company_id,
                code=code.strip(),
                name=name.strip(),
                type=type_,
                control=control,
            )
            record(
                self.db,
                actor,
                "account.create",
                "account",
                aid,
                {"code": code, "type": type_},
            )
            return aid

    # ---- AC001 opening balances -------------------------------------------------------------
    def post_opening_balances(self, actor, company_id, as_of_date, lines):
        """The very first journal for a company: seeds starting balances (e.g. from a prior system) rather
        than recording a transaction. Allowed exactly once, and only before any other journal exists."""
        self._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        with self.db.tx():
            if self.db.one("SELECT 1 FROM journals WHERE company_id=?", (company_id,)):
                raise Conflict(
                    "company already has journal activity; opening balances must be the first entry"
                )
            return self._post(
                actor,
                company_id,
                as_of_date,
                "Opening balances",
                lines,
                "ADJUSTMENT",
                "opening_balance",
                None,
            )

    def get_opening_balances(self, actor, company_id):
        self._co(actor, company_id)
        j = self.db.one(
            "SELECT id FROM journals WHERE company_id=? AND source_ref='opening_balance'",
            (company_id,),
        )
        if not j:
            raise NotFound("opening balances have not been posted for this company")
        return self.get_journal(actor, company_id, j["id"])

    def seed_default_chart(self, actor, company_id):
        self._co(actor, company_id, write=True)
        with self.db.tx():
            if self.db.one("SELECT id FROM accounts WHERE company_id=?", (company_id,)):
                raise Conflict("company already has a chart of accounts")
            for code, name, t, *ctl in DEFAULT_CHART:
                self.create_account(
                    actor, company_id, code, name, t, ctl[0] if ctl else None
                )

    def list_accounts(self, actor, company_id):
        self._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM accounts WHERE company_id=? ORDER BY code", (company_id,)
        )

    def set_account_active(self, actor, company_id, account_id, active):
        self._co(actor, company_id, write=True)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM accounts WHERE id=? AND company_id=?",
                (account_id, company_id),
            ):
                raise NotFound("account")
            self.db.run(
                "UPDATE accounts SET active=? WHERE id=?",
                (1 if active else 0, account_id),
            )
            record(
                self.db,
                actor,
                "account.activate" if active else "account.deactivate",
                "account",
                account_id,
            )

    # ---- periods (AX001-AX003, EO003) ---------------------------------------------------------
    def create_period(self, actor, company_id, name, start_date, end_date):
        self._co(actor, company_id, write=True)
        s, e = _date(start_date, "start_date"), _date(end_date, "end_date")
        if s > e:
            raise ValidationFailed("start_date must not be after end_date")
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM periods WHERE company_id=? AND start_date<=? AND end_date>=?",
                (company_id, e, s),
            ):
                raise Conflict("period overlaps an existing period")
            if self.db.one(
                "SELECT id FROM periods WHERE company_id=? AND name=?",
                (company_id, name),
            ):
                raise Conflict("period name exists")
            pid = self.db.insert(
                "periods",
                institution_id=actor.institution_id,
                company_id=company_id,
                name=name,
                start_date=s,
                end_date=e,
            )
            record(
                self.db,
                actor,
                "period.create",
                "period",
                pid,
                {"name": name, "start": s, "end": e},
            )
            return pid

    def create_monthly_periods(self, actor, company_id, year):
        if not isinstance(year, int) or not 1990 <= year <= 2100:
            raise ValidationFailed("invalid year")
        with self.db.tx():
            return [
                self.create_period(
                    actor,
                    company_id,
                    f"{year}-{m:02d}",
                    f"{year}-{m:02d}-01",
                    f"{year}-{m:02d}-{calendar.monthrange(year, m)[1]:02d}",
                )
                for m in range(1, 13)
            ]

    def list_periods(self, actor, company_id):
        self._co(actor, company_id)
        return self.db.all(
            "SELECT p.*, CASE WHEN l.period_id IS NOT NULL THEN 'LOCKED' ELSE p.status END stage, l.locked_at, l.locked_by "
            "FROM periods p LEFT JOIN period_locks l ON l.period_id=p.id WHERE p.company_id=? ORDER BY p.start_date",
            (company_id,),
        )

    def _set_period(self, actor, company_id, period_id, status):
        self._co(actor, company_id, write=True)
        require(actor, "accounting.manage")
        with self.db.tx():
            p = self.db.one(
                "SELECT * FROM periods WHERE id=? AND company_id=?",
                (period_id, company_id),
            )
            if not p:
                raise NotFound("period")
            if p["status"] == status:
                raise Conflict(f"period already {status.lower()}")
            if status == "OPEN" and self.db.one(
                "SELECT 1 x FROM period_locks WHERE period_id=?", (period_id,)
            ):
                raise Conflict(
                    "period is LOCKED; an administrator with the unlock permission must unlock it first"
                )
            self.db.run("UPDATE periods SET status=? WHERE id=?", (status, period_id))
            record(
                self.db,
                actor,
                "period.close" if status == "CLOSED" else "period.reopen",
                "period",
                period_id,
            )

    def close_period(self, actor, company_id, period_id):
        self._set_period(actor, company_id, period_id, "CLOSED")

    def reopen_period(self, actor, company_id, period_id):
        self._set_period(actor, company_id, period_id, "OPEN")

    # ---- AC021 journals / AC022 posting -------------------------------------------------------------
    def post_journal(
        self,
        actor,
        company_id,
        date,
        description,
        lines,
        source_type="MANUAL",
        source_ref=None,
    ):
        self._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        if source_type not in ("MANUAL", "ADJUSTMENT"):
            raise ValidationFailed("source_type must be MANUAL or ADJUSTMENT")
        with self.db.tx():
            return self._post(
                actor,
                company_id,
                date,
                description,
                lines,
                source_type,
                source_ref,
                None,
            )

    def _post(
        self,
        actor,
        company_id,
        date,
        description,
        lines,
        source_type,
        source_ref,
        reverses_id,
        allow_control=False,
    ):
        d = _date(date, "date")
        if not isinstance(description, str) or not description.strip():
            raise ValidationFailed("description is required")
        if not isinstance(lines, list) or len(lines) < 2:
            raise ValidationFailed("a journal needs at least two lines")
        resolved, dr, cr = [], 0, 0
        for i, ln in enumerate(lines, 1):
            if not isinstance(ln, dict):
                raise ValidationFailed(f"line {i} is malformed")
            debit, credit = (
                _amount(ln.get("debit", 0), f"line {i} debit"),
                _amount(ln.get("credit", 0), f"line {i} credit"),
            )
            if (debit > 0) == (credit > 0):
                raise ValidationFailed(
                    f"line {i} must have exactly one of debit or credit greater than zero"
                )
            acct = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(ln.get("account", ""))),
            )
            if not acct:
                raise ValidationFailed(
                    f"line {i}: unknown account {ln.get('account')!r}"
                )
            if not acct["active"]:
                raise ValidationFailed(f"line {i}: account {acct['code']} is inactive")
            if acct["control"] and not allow_control:
                raise ValidationFailed(
                    f"line {i}: {acct['code']} is the {acct['control']} control account; post through the subledger"
                )
            resolved.append((acct["id"], debit, credit, ln.get("memo", "")))
            dr += debit
            cr += credit
        if dr != cr:
            raise ValidationFailed(
                f"journal does not balance: debits {dr} != credits {cr}"
            )
        p = self.db.one(
            "SELECT * FROM periods WHERE company_id=? AND start_date<=? AND end_date>=?",
            (company_id, d, d),
        )
        if not p:
            raise ValidationFailed("no accounting period covers that date")
        if p["status"] != "OPEN":
            raise ValidationFailed(f"period {p['name']} is closed")
        n = self.db.one(
            "SELECT COALESCE(MAX(number),0)+1 n FROM journals WHERE company_id=?",
            (company_id,),
        )["n"]
        jid = self.db.insert(
            "journals",
            institution_id=actor.institution_id,
            company_id=company_id,
            number=n,
            date=d,
            period_id=p["id"],
            description=description.strip(),
            source_type=source_type,
            source_ref=source_ref,
            reverses_journal_id=reverses_id,
            created_by=actor.user_id,
            created_at=now(),
        )
        for i, (aid, debit, credit, memo) in enumerate(resolved, 1):
            self.db.insert(
                "journal_lines",
                journal_id=jid,
                line_no=i,
                account_id=aid,
                debit_minor=debit,
                credit_minor=credit,
                memo=memo,
            )
        record(
            self.db,
            actor,
            "journal.post" if not reverses_id else "journal.reverse",
            "journal",
            jid,
            {
                "number": n,
                "date": d,
                "total_minor": dr,
                "source": source_type,
                "reverses": reverses_id,
            },
        )
        return jid

    def get_journal(self, actor, company_id, journal_id):
        self._co(actor, company_id)
        j = self.db.one(
            "SELECT * FROM journals WHERE id=? AND company_id=?",
            (journal_id, company_id),
        )
        if not j:
            raise NotFound("journal")
        j["lines"] = self.db.all(
            "SELECT l.line_no,a.code account,a.name account_name,l.debit_minor,l.credit_minor,l.memo FROM journal_lines l"
            " JOIN accounts a ON a.id=l.account_id WHERE l.journal_id=? ORDER BY l.line_no",
            (journal_id,),
        )
        rev = self.db.one(
            "SELECT id FROM journals WHERE reverses_journal_id=?", (journal_id,)
        )
        j["reversed_by"] = rev["id"] if rev else None
        return j

    def list_journals(self, actor, company_id, limit=100, offset=0):
        self._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM journals WHERE company_id=? ORDER BY number DESC LIMIT ? OFFSET ?",
            (company_id, min(int(limit), 500), int(offset)),
        )

    # ---- AX027 reversal ---------------------------------------------------------------------------------
    def reverse_journal(self, actor, company_id, journal_id, date, reason):
        self._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            j = self.db.one(
                "SELECT * FROM journals WHERE id=? AND company_id=?",
                (journal_id, company_id),
            )
            if not j:
                raise NotFound("journal")
            if j["reverses_journal_id"]:
                raise Conflict("a reversal cannot itself be reversed")
            if j["source_type"] in ("SUBLEDGER", "INVENTORY"):
                raise Conflict(
                    "subledger and inventory journals are corrected through their own documents (credit note / stock adjustment), not a reversal"
                )
            if self.db.one(
                "SELECT id FROM journals WHERE reverses_journal_id=?", (journal_id,)
            ):
                raise Conflict("journal already reversed")
            src = self.db.all(
                "SELECT a.code, l.debit_minor, l.credit_minor, l.memo FROM journal_lines l JOIN accounts a ON a.id=l.account_id"
                " WHERE l.journal_id=? ORDER BY l.line_no",
                (journal_id,),
            )
            swapped = [
                {
                    "account": r["code"],
                    "debit": r["credit_minor"],
                    "credit": r["debit_minor"],
                    "memo": r["memo"],
                }
                for r in src
            ]
            # reversal bypasses inactive-account rejection only if the original used it: reactivate first if needed
            return self._post(
                actor,
                company_id,
                date,
                f"Reversal of J{j['number']}: {reason.strip()}",
                swapped,
                "REVERSAL",
                f"journal:{journal_id}",
                journal_id,
            )

    # ---- AC022 ledger / AC023 trial balance -----------------------------------------------------------------
    def ledger(self, actor, company_id, account_code, from_date=None, to_date=None):
        self._co(actor, company_id)
        acct = self.db.one(
            "SELECT * FROM accounts WHERE company_id=? AND code=?",
            (company_id, account_code),
        )
        if not acct:
            raise NotFound("account")
        f = _date(from_date, "from_date") if from_date else "0001-01-01"
        t = _date(to_date, "to_date") if to_date else "9999-12-31"
        sign = 1 if NORMAL[acct["type"]] == "D" else -1
        op = self.db.one(
            "SELECT COALESCE(SUM(l.debit_minor),0) d, COALESCE(SUM(l.credit_minor),0) c FROM journal_lines l JOIN journals j"
            " ON j.id=l.journal_id WHERE l.account_id=? AND j.date<?",
            (acct["id"], f),
        )
        bal = sign * (op["d"] - op["c"])
        opening, entries = bal, []
        for r in self.db.all(
            "SELECT j.id journal_id,j.number,j.date,j.description,j.source_type,l.debit_minor,l.credit_minor,l.memo"
            " FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE l.account_id=? AND j.date>=? AND j.date<=?"
            " ORDER BY j.date,j.number,l.line_no",
            (acct["id"], f, t),
        ):
            bal += sign * (r["debit_minor"] - r["credit_minor"])
            entries.append({**r, "balance_minor": bal})
        return {
            "account": {
                "code": acct["code"],
                "name": acct["name"],
                "type": acct["type"],
            },
            "opening_minor": opening,
            "entries": entries,
            "closing_minor": bal,
        }

    def trial_balance(self, actor, company_id, as_at=None):
        self._co(actor, company_id)
        t = _date(as_at, "as_at") if as_at else "9999-12-31"
        rows = self.db.all(
            "SELECT a.code,a.name,a.type,COALESCE(SUM(l.debit_minor),0) d,COALESCE(SUM(l.credit_minor),0) c FROM accounts a"
            " LEFT JOIN (SELECT l.* FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE j.date<=?) l ON l.account_id=a.id"
            " WHERE a.company_id=? GROUP BY a.id ORDER BY a.code",
            (t, company_id),
        )
        out, td, tc = [], 0, 0
        for r in rows:
            net = r["d"] - r["c"]
            if net == 0:  # accounts that net to zero are omitted
                continue
            out.append(
                {
                    "code": r["code"],
                    "name": r["name"],
                    "type": r["type"],
                    "debit_minor": net if net > 0 else 0,
                    "credit_minor": -net if net < 0 else 0,
                }
            )
            td += out[-1]["debit_minor"]
            tc += out[-1]["credit_minor"]
        return {
            "as_at": as_at,
            "rows": out,
            "total_debit_minor": td,
            "total_credit_minor": tc,
            "balanced": td == tc,
        }

    # ---- AC100 / AC101 statements (from the ledger, never from the client) ----------------------------------------
    def _net_by_type(self, company_id, types, f, t):
        q = (
            "SELECT a.code,a.name,a.type,COALESCE(SUM(l.debit_minor),0) d,COALESCE(SUM(l.credit_minor),0) c FROM accounts a"
            " JOIN journal_lines l ON l.account_id=a.id JOIN journals j ON j.id=l.journal_id"
            f" WHERE a.company_id=? AND a.type IN ({','.join('?' * len(types))}) AND j.date>=? AND j.date<=? GROUP BY a.id ORDER BY a.code"
        )
        return self.db.all(q, (company_id, *types, f, t))

    def profit_and_loss(self, actor, company_id, from_date, to_date):
        self._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        rev = [
            {"code": r["code"], "name": r["name"], "amount_minor": r["c"] - r["d"]}
            for r in self._net_by_type(company_id, ("REVENUE",), f, t)
        ]
        exp = [
            {"code": r["code"], "name": r["name"], "amount_minor": r["d"] - r["c"]}
            for r in self._net_by_type(company_id, ("EXPENSE",), f, t)
        ]
        tr, te = (
            sum(x["amount_minor"] for x in rev),
            sum(x["amount_minor"] for x in exp),
        )
        return {
            "from": f,
            "to": t,
            "revenue": rev,
            "expenses": exp,
            "total_revenue_minor": tr,
            "total_expenses_minor": te,
            "net_profit_minor": tr - te,
        }

    def balance_sheet(self, actor, company_id, as_at):
        self._co(actor, company_id)
        t = _date(as_at, "as_at")
        f = "0001-01-01"
        sect = lambda ty, sign: [
            {
                "code": r["code"],
                "name": r["name"],
                "amount_minor": sign * (r["d"] - r["c"]),
            }
            for r in self._net_by_type(company_id, (ty,), f, t)
        ]
        assets, liab, eq = sect("ASSET", 1), sect("LIABILITY", -1), sect("EQUITY", -1)
        pl = self.profit_and_loss(actor, company_id, f, t)[
            "net_profit_minor"
        ]  # unclosed earnings to date (no closing entries yet)
        ta, tl, te = (sum(x["amount_minor"] for x in s) for s in (assets, liab, eq))
        return {
            "as_at": t,
            "assets": assets,
            "liabilities": liab,
            "equity": eq,
            "current_earnings_minor": pl,
            "total_assets_minor": ta,
            "total_liabilities_minor": tl,
            "total_equity_minor": te + pl,
            "balanced": ta == tl + te + pl,
        }

    # ---- AX020 closing entries / AX021 opening balance carry forward -----------------------------------------------------
    def close_year(self, actor, company_id, to_date, retained_earnings_account="3100"):
        """Posts one journal that zeroes every revenue and expense account's all-time balance into retained
        earnings as at to_date. AX021 needs no separate code: asset/liability/equity account balances are never
        reset (this journal never touches them except retained earnings), so they carry forward into the next
        year automatically -- and because revenue/expense are computed from account inception every time (see
        profit_and_loss/balance_sheet), zeroing them here is exactly what makes next year's P&L start from zero."""
        self._co(actor, company_id, write=True)
        require(actor, "accounting.manage")
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        t = _date(to_date, "to_date")
        with self.db.tx():
            last = self.db.one(
                "SELECT MAX(to_date) m FROM closings WHERE company_id=?", (company_id,)
            )["m"]
            if last and t <= last:
                raise ValidationFailed(
                    f"to_date must be after the last closing ({last})"
                )
            since = (
                (
                    datetime.date.fromisoformat(last) + datetime.timedelta(days=1)
                ).isoformat()
                if last
                else "0001-01-01"
            )
            rev_rows = self._net_by_type(company_id, ("REVENUE",), "0001-01-01", t)
            exp_rows = self._net_by_type(company_id, ("EXPENSE",), "0001-01-01", t)
            lines, total_rev, total_exp = [], 0, 0
            for r in rev_rows:
                net = r["c"] - r["d"]
                total_rev += net
                if net > 0:
                    lines.append({"account": r["code"], "debit": net})
                elif net < 0:
                    lines.append({"account": r["code"], "credit": -net})
            for r in exp_rows:
                net = r["d"] - r["c"]
                total_exp += net
                if net > 0:
                    lines.append({"account": r["code"], "credit": net})
                elif net < 0:
                    lines.append({"account": r["code"], "debit": -net})
            if not lines:
                raise ValidationFailed(
                    "nothing to close: no revenue or expense activity to date"
                )
            net_profit = total_rev - total_exp
            if net_profit > 0:
                lines.append(
                    {"account": retained_earnings_account, "credit": net_profit}
                )
            elif net_profit < 0:
                lines.append(
                    {"account": retained_earnings_account, "debit": -net_profit}
                )
            jid = self._post(
                actor,
                company_id,
                t,
                f"Closing entries for the period ending {t}",
                lines,
                "ADJUSTMENT",
                f"closing:{t}",
                None,
            )
            cid = self.db.insert(
                "closings",
                institution_id=actor.institution_id,
                company_id=company_id,
                from_date=since,
                to_date=t,
                journal_id=jid,
                net_profit_minor=net_profit,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "period.close_year",
                "company",
                company_id,
                {"to_date": t, "net_profit_minor": net_profit, "journal_id": jid},
            )
            return {
                "closing_id": cid,
                "journal_id": jid,
                "from": since,
                "to": t,
                "net_profit_minor": net_profit,
            }

    # ---- AX002 close checklist --------------------------------------------------------------------------------
    def close_checklist(self, actor, company_id, to_date):
        """Read-only pre-flight for close_year: every item must be ok before a year-end close is safe.
        Deliberately does not require periods to already be closed -- close_year itself needs to_date's own
        period OPEN to post into, so period lockdown happens after closing, not before (see rollover_fiscal_year)."""
        self._co(actor, company_id)
        t = _date(to_date, "to_date")
        items = []
        tb = self.trial_balance(actor, company_id, as_at=t)
        items.append(
            {
                "code": "TRIAL_BALANCE_BALANCED",
                "ok": tb["balanced"],
                "detail": f"debits {tb['total_debit_minor']} vs credits {tb['total_credit_minor']}",
            }
        )
        integ = self.integrity_check(actor, company_id)
        items.append(
            {
                "code": "LEDGER_INTEGRITY",
                "ok": integ["ok"],
                "detail": f"{len(integ['issues'])} issue(s) found",
            }
        )
        susp = self.db.one(
            "SELECT a.id FROM suspense_accounts s JOIN accounts a ON a.id=s.account_id WHERE s.company_id=?",
            (company_id,),
        )
        if susp:
            open_items = self.db.one(
                "SELECT COUNT(*) n FROM suspense_items WHERE company_id=? AND status='OPEN'",
                (company_id,),
            )["n"]
            items.append(
                {
                    "code": "SUSPENSE_CLEARED",
                    "ok": open_items == 0,
                    "detail": f"{open_items} open suspense item(s)",
                }
            )
        pending = self.db.one(
            "SELECT COUNT(*) n FROM journal_drafts WHERE company_id=? AND status='DRAFT' AND date<=?",
            (company_id, t),
        )["n"]
        items.append(
            {
                "code": "NO_PENDING_DRAFTS",
                "ok": pending == 0,
                "detail": f"{pending} draft(s) awaiting approval",
            }
        )
        return {
            "to_date": t,
            "items": items,
            "ready_to_close": all(i["ok"] for i in items),
        }

    def close_year_with_checklist(
        self, actor, company_id, to_date, retained_earnings_account="3100"
    ):
        """Runs close_checklist first and refuses to close if anything is outstanding -- close_year itself is
        left untouched so existing direct callers (and their tests) keep today's immediate-close behaviour."""
        chk = self.close_checklist(actor, company_id, to_date)
        if not chk["ready_to_close"]:
            failing = ", ".join(i["code"] for i in chk["items"] if not i["ok"])
            raise Conflict(f"close checklist not satisfied: {failing}")
        return {
            **self.close_year(actor, company_id, to_date, retained_earnings_account),
            "checklist": chk,
        }

    def list_closings(self, actor, company_id):
        self._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM closings WHERE company_id=? ORDER BY to_date", (company_id,)
        )

    # ---- AX022-AX024 integrity checker -----------------------------------------------------------------------------------
    def integrity_check(self, actor, company_id):
        """Independent re-verification of the ledger from raw rows. Errors mean the books are corrupt; warnings are suspicious."""
        self._co(actor, company_id)
        db, issues = self.db, []
        add = lambda sev, code, jn, detail: issues.append(
            {"severity": sev, "code": code, "journal_number": jn, "detail": detail}
        )
        for r in db.all(
            "SELECT j.number,SUM(l.debit_minor) d,SUM(l.credit_minor) c,COUNT(*) n FROM journals j JOIN journal_lines l ON l.journal_id=j.id"
            " WHERE j.company_id=? GROUP BY j.id HAVING d<>c OR n<2",
            (company_id,),
        ):
            add(
                "error",
                "UNBALANCED_JOURNAL",
                r["number"],
                f"debits {r['d']} vs credits {r['c']} ({r['n']} lines)",
            )
        for r in db.all(
            "SELECT j.number FROM journals j WHERE j.company_id=? AND NOT EXISTS (SELECT 1 FROM journal_lines l WHERE l.journal_id=j.id)",
            (company_id,),
        ):
            add("error", "JOURNAL_WITHOUT_LINES", r["number"], "no lines")
        for r in db.all(
            "SELECT j.number FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE j.company_id=? AND"
            " (l.debit_minor<0 OR l.credit_minor<0 OR (l.debit_minor>0)=(l.credit_minor>0))",
            (company_id,),
        ):
            add(
                "error",
                "INVALID_LINE",
                r["number"],
                "line is not strictly one-sided and positive",
            )
        for r in db.all(
            "SELECT j.number,a.code FROM journal_lines l JOIN journals j ON j.id=l.journal_id JOIN accounts a ON a.id=l.account_id"
            " WHERE j.company_id=? AND a.company_id<>j.company_id",
            (company_id,),
        ):
            add(
                "error",
                "FOREIGN_ACCOUNT",
                r["number"],
                f"account {r['code']} belongs to another company",
            )
        for r in db.all(
            "SELECT j.number,j.date,p.name FROM journals j JOIN periods p ON p.id=j.period_id WHERE j.company_id=? AND"
            " (j.date<p.start_date OR j.date>p.end_date OR p.company_id<>j.company_id)",
            (company_id,),
        ):
            add(
                "error",
                "PERIOD_MISMATCH",
                r["number"],
                f"date {r['date']} outside period {r['name']}",
            )
        nums = [
            r["number"]
            for r in db.all(
                "SELECT number FROM journals WHERE company_id=? ORDER BY number",
                (company_id,),
            )
        ]
        for missing in sorted(set(range(1, (nums[-1] if nums else 0) + 1)) - set(nums)):
            add("error", "SEQUENCE_GAP", missing, "journal number missing")
        sig = lambda jid, swap: sorted(
            (r["a"], r["d"] if not swap else r["c"], r["c"] if not swap else r["d"])
            for r in db.all(
                "SELECT account_id a,debit_minor d,credit_minor c FROM journal_lines WHERE journal_id=?",
                (jid,),
            )
        )
        for r in db.all(
            "SELECT id,number,reverses_journal_id FROM journals WHERE company_id=? AND reverses_journal_id IS NOT NULL",
            (company_id,),
        ):
            if sig(r["id"], False) != sig(r["reverses_journal_id"], True):
                add(
                    "error",
                    "REVERSAL_MISMATCH",
                    r["number"],
                    "reversal does not mirror the original journal",
                )
        seen = {}
        for j in db.all(
            "SELECT id,number,date,description FROM journals WHERE company_id=? AND source_type IN ('MANUAL','ADJUSTMENT') ORDER BY number",
            (company_id,),
        ):
            key = (j["date"], j["description"].lower(), tuple(sig(j["id"], False)))
            if key in seen:
                add(
                    "warning",
                    "POSSIBLE_DUPLICATE",
                    j["number"],
                    f"same date, description and lines as journal {seen[key]}",
                )
            else:
                seen[key] = j["number"]
        for r in db.all(
            "SELECT DISTINCT j.number FROM journals j JOIN journal_lines l ON l.journal_id=j.id JOIN accounts a ON a.id=l.account_id"
            " WHERE j.company_id=? AND a.control IS NOT NULL AND j.source_type<>'SUBLEDGER'",
            (company_id,),
        ):
            add(
                "error",
                "CONTROL_ACCOUNT_MANUAL",
                r["number"],
                "non-subledger journal touches a control account",
            )
        for ctl, side in (("AR", 1), ("AP", -1)):
            acct = db.one(
                "SELECT id,code FROM accounts WHERE company_id=? AND control=?",
                (company_id, ctl),
            )
            if not acct:
                continue
            g = db.one(
                "SELECT COALESCE(SUM(debit_minor),0) d, COALESCE(SUM(credit_minor),0) c FROM journal_lines WHERE account_id=?",
                (acct["id"],),
            )
            sl = db.one(
                "SELECT COALESCE(SUM(CASE doc_type WHEN 'INVOICE' THEN amount_minor ELSE -amount_minor END),0) t FROM sl_documents"
                " WHERE company_id=? AND ledger=?",
                (company_id, ctl),
            )["t"]
            if side * (g["d"] - g["c"]) != sl:
                add(
                    "error",
                    "SUBLEDGER_OUT_OF_BALANCE",
                    None,
                    f"{ctl} control {acct['code']} = {side * (g['d'] - g['c'])} but subledger = {sl}",
                )
        tb = self.trial_balance(actor, company_id)
        if not tb["balanced"]:
            add(
                "error",
                "TRIAL_BALANCE_OUT",
                None,
                f"debits {tb['total_debit_minor']} vs credits {tb['total_credit_minor']}",
            )
        return {
            "ok": not any(i["severity"] == "error" for i in issues),
            "issues": issues,
            "journals_checked": len(nums),
        }
