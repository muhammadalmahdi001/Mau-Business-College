"""Tax simulation (TX001-TX012, TX014-TX015; TX013 Tax Audit Scenario is scenario-authoring content and belongs
to the still-unbuilt Scenario Engine, not this service).

A tax code (TX001 configuration / TX003 categories) has a direction -- OUTPUT (sales tax collected, owed to the
authority, posts to a liability account) or INPUT (purchase tax paid, reclaimable from the authority, posts to
an asset account) -- and a category: STANDARD codes carry a real rate, ZERO_RATED and EXEMPT codes are pinned to
a permanent 0% rate (TX012 exemption handling). Rates are effective-dated (TX002/TX015 versioning): compute_tax
always resolves the rate in force on the transaction date, never just the latest one, and a rate row, once set,
is never edited -- corrections are a new effective-dated rate, consistent with every other historical table here.
post_taxed_transaction posts one real, ledger-balanced journal per taxed cash transaction (TX006 sales / TX007
purchase), and its returned net/tax/gross breakdown is the tax invoice (TX008)."""

from ..audit import record
from ..db import now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from .accounting import _amount, _date

EXEMPT_CATEGORIES = ("ZERO_RATED", "EXEMPT")


class TaxService:
    def __init__(self, db, accounting):
        self.db = db
        self.acct = accounting

    def _code(self, company_id, tax_code):
        c = self.db.one(
            "SELECT * FROM tax_codes WHERE company_id=? AND code=?",
            (company_id, tax_code),
        )
        if not c:
            raise NotFound("tax code")
        return c

    def _tax_account_code(self, c):
        return self.db.one(
            "SELECT code FROM accounts WHERE id=?", (c["control_account_id"],)
        )["code"]

    # ---- TX001 configuration / TX003 categories --------------------------------------------------------------
    def create_tax_code(
        self, actor, company_id, code, name, category, direction, control_account
    ):
        self.acct._co(actor, company_id, write=True)
        if category not in ("STANDARD", "ZERO_RATED", "EXEMPT"):
            raise ValidationFailed("category must be STANDARD, ZERO_RATED or EXEMPT")
        if direction not in ("OUTPUT", "INPUT"):
            raise ValidationFailed("direction must be OUTPUT or INPUT")
        if (
            not isinstance(code, str)
            or not code.strip()
            or not isinstance(name, str)
            or not name.strip()
        ):
            raise ValidationFailed("code and name are required")
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM tax_codes WHERE company_id=? AND code=?",
                (company_id, code.strip()),
            ):
                raise Conflict("tax code exists")
            acct = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(control_account)),
            )
            if (
                not acct
                or acct["control"]
                or acct["type"] not in ("LIABILITY", "ASSET")
            ):
                raise ValidationFailed(
                    "control_account must be a non-control asset or liability account"
                )
            if direction == "OUTPUT" and acct["type"] != "LIABILITY":
                raise ValidationFailed(
                    "an OUTPUT tax code must post to a liability account (tax collected, owed to the authority)"
                )
            if direction == "INPUT" and acct["type"] != "ASSET":
                raise ValidationFailed(
                    "an INPUT tax code must post to an asset account (tax paid, reclaimable from the authority)"
                )
            tid = self.db.insert(
                "tax_codes",
                institution_id=actor.institution_id,
                company_id=company_id,
                code=code.strip(),
                name=name.strip(),
                category=category,
                direction=direction,
                control_account_id=acct["id"],
                active=1,
                created_by=actor.user_id,
                created_at=now(),
            )
            if category in EXEMPT_CATEGORIES:
                self.db.insert(
                    "tax_rates",
                    tax_code_id=tid,
                    rate_bp=0,
                    effective_from="0001-01-01",
                    created_by=actor.user_id,
                    created_at=now(),
                )
            record(
                self.db,
                actor,
                "tax_code.create",
                "tax_code",
                tid,
                {"code": code.strip(), "category": category, "direction": direction},
            )
            return tid

    def set_active(self, actor, company_id, tax_code, active):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            c = self._code(company_id, tax_code)
            self.db.run(
                "UPDATE tax_codes SET active=? WHERE id=?",
                (1 if active else 0, c["id"]),
            )
            record(
                self.db,
                actor,
                "tax_code.activate" if active else "tax_code.deactivate",
                "tax_code",
                c["id"],
            )

    def list_tax_codes(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM tax_codes WHERE company_id=? ORDER BY code", (company_id,)
        )

    # ---- TX002 rates / TX015 versioning -------------------------------------------------------------------------
    def set_rate(self, actor, company_id, tax_code, rate_bp, effective_from):
        self.acct._co(actor, company_id, write=True)
        if (
            isinstance(rate_bp, bool)
            or not isinstance(rate_bp, int)
            or not 0 <= rate_bp <= 10000
        ):
            raise ValidationFailed(
                "rate_bp must be an integer between 0 and 10000 (hundredths of a percent)"
            )
        d = _date(effective_from, "effective_from")
        with self.db.tx():
            c = self._code(company_id, tax_code)
            if c["category"] in EXEMPT_CATEGORIES and rate_bp != 0:
                raise ValidationFailed(
                    f"{c['category']} tax codes are always rated at 0"
                )
            if self.db.one(
                "SELECT id FROM tax_rates WHERE tax_code_id=? AND effective_from=?",
                (c["id"], d),
            ):
                raise Conflict("a rate already exists effective that date")
            rid = self.db.insert(
                "tax_rates",
                tax_code_id=c["id"],
                rate_bp=rate_bp,
                effective_from=d,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "tax_code.set_rate",
                "tax_code",
                c["id"],
                {"rate_bp": rate_bp, "effective_from": d},
            )
            return rid

    def list_rates(self, actor, company_id, tax_code):
        self.acct._co(actor, company_id)
        c = self._code(company_id, tax_code)
        return self.db.all(
            "SELECT rate_bp,effective_from FROM tax_rates WHERE tax_code_id=? ORDER BY effective_from",
            (c["id"],),
        )

    def _rate_at(self, tax_code_id, as_at):
        r = self.db.one(
            "SELECT rate_bp FROM tax_rates WHERE tax_code_id=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1",
            (tax_code_id, as_at),
        )
        if not r:
            raise ValidationFailed("no tax rate is effective on that date")
        return r["rate_bp"]

    # ---- TX004 inclusive / TX005 exclusive pricing ----------------------------------------------------------------
    def compute_tax(self, actor, company_id, tax_code, amount_minor, mode, as_at):
        self.acct._co(actor, company_id)
        amt = _amount(amount_minor, "amount_minor")
        if mode not in ("INCLUSIVE", "EXCLUSIVE"):
            raise ValidationFailed("mode must be INCLUSIVE or EXCLUSIVE")
        c = self._code(company_id, tax_code)
        rate = self._rate_at(c["id"], _date(as_at, "as_at"))
        if mode == "EXCLUSIVE":
            net = amt
            tax = net * rate // 10000
        else:
            net = amt * 10000 // (10000 + rate)
            tax = amt - net
        return {
            "tax_code": c["code"],
            "category": c["category"],
            "direction": c["direction"],
            "rate_bp": rate,
            "mode": mode,
            "net_minor": net,
            "tax_minor": tax,
            "gross_minor": net + tax,
        }

    def _record_tax_transaction(
        self,
        actor,
        company_id,
        c,
        d,
        mode,
        base_amount_minor,
        calc,
        jid,
        source_ref,
        reverse=False,
    ):
        tid = self.db.insert(
            "tax_transactions",
            institution_id=actor.institution_id,
            company_id=company_id,
            tax_code_id=c["id"],
            date=d,
            mode=mode,
            base_amount_minor=base_amount_minor,
            net_minor=calc["net_minor"],
            tax_minor=calc["tax_minor"],
            gross_minor=calc["gross_minor"],
            rate_bp=calc["rate_bp"],
            reverse=1 if reverse else 0,
            journal_id=jid,
            source_ref=source_ref,
            created_by=actor.user_id,
            created_at=now(),
        )
        record(
            self.db,
            actor,
            "tax.record",
            "tax_transaction",
            tid,
            {"tax_code": c["code"], **calc, "reverse": reverse, "journal_id": jid},
        )
        return tid

    # ---- TX006 sales tax / TX007 purchase tax / TX008 tax invoice simulation --------------------------------------
    def post_taxed_transaction(
        self,
        actor,
        company_id,
        tax_code,
        date,
        nominal_account,
        cash_account,
        amount_minor,
        mode,
        description,
        source_ref=None,
    ):
        """One balanced journal for a taxed cash transaction. OUTPUT (sale): Dr cash / Cr nominal (net) / Cr tax
        control (tax). INPUT (purchase): Dr nominal (net) / Dr tax control (tax, reclaimable) / Cr cash."""
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        d = _date(date, "date")
        c = self._code(company_id, tax_code)
        if not c["active"]:
            raise ValidationFailed("tax code is inactive")
        calc = self.compute_tax(actor, company_id, tax_code, amount_minor, mode, d)
        tax_acct = self._tax_account_code(c)
        with self.db.tx():
            if c["direction"] == "OUTPUT":
                lines = [
                    {"account": cash_account, "debit": calc["gross_minor"]},
                    {"account": nominal_account, "credit": calc["net_minor"]},
                ]
                if calc["tax_minor"]:
                    lines.append({"account": tax_acct, "credit": calc["tax_minor"]})
            else:
                lines = [
                    {"account": nominal_account, "debit": calc["net_minor"]},
                    {"account": cash_account, "credit": calc["gross_minor"]},
                ]
                if calc["tax_minor"]:
                    lines.append({"account": tax_acct, "debit": calc["tax_minor"]})
            jid = self.acct._post(
                actor,
                company_id,
                d,
                description,
                lines,
                "ADJUSTMENT",
                source_ref or f"tax:{c['code']}",
                None,
            )
            tid = self._record_tax_transaction(
                actor, company_id, c, d, mode, amount_minor, calc, jid, source_ref
            )
            return {**calc, "tax_transaction_id": tid, "journal_id": jid}

    # ---- TX006/TX007 continued: reclassification for documents that already post their own gross amount ------------
    def reclassify_from_document(
        self,
        actor,
        company_id,
        tax_code,
        date,
        nominal_account,
        base_amount_minor,
        mode,
        description,
        source_ref=None,
        reverse=False,
    ):
        """Used by services (e.g. trade.py, subledger.py) that already post their own document -- an AR/AP
        invoice, a credit/debit note, or a GRNI clearing -- at the tax-inclusive (gross) amount, with the whole
        gross booked against one nominal account. This reclassifies the tax portion out of that nominal account
        and into the tax control account, so the nominal account is left holding only the net amount, exactly as
        if the tax had been split out from the start: for OUTPUT (e.g. a sales invoice's revenue account) Dr
        nominal / Cr tax control (recognising more tax owed); for INPUT (e.g. a purchase invoice's GRNI clearing
        account) Dr tax control / Cr nominal (recognising more tax reclaimable). reverse=True does the opposite
        of whichever of those applies -- for a credit or debit note undoing a prior invoice's tax, not a second,
        independent direction -- so a customer credit note (OUTPUT, reverse=True) both credits revenue and
        reduces the output tax liability, and a supplier debit note (INPUT, reverse=True) both credits the cost
        account and reduces the input tax asset. Posts nothing (but still records the TX009-reconcilable
        tax_transaction row) when the code is EXEMPT/ZERO_RATED or the amount is zero."""
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        d = _date(date, "date")
        c = self._code(company_id, tax_code)
        if not c["active"]:
            raise ValidationFailed("tax code is inactive")
        calc = self.compute_tax(actor, company_id, tax_code, base_amount_minor, mode, d)
        tax_acct = self._tax_account_code(c)
        with self.db.tx():
            jid = None
            if calc["tax_minor"]:
                effective_output = (c["direction"] == "OUTPUT") != reverse
                if effective_output:
                    lines = [
                        {"account": nominal_account, "debit": calc["tax_minor"]},
                        {"account": tax_acct, "credit": calc["tax_minor"]},
                    ]
                else:
                    lines = [
                        {"account": tax_acct, "debit": calc["tax_minor"]},
                        {"account": nominal_account, "credit": calc["tax_minor"]},
                    ]
                jid = self.acct._post(
                    actor,
                    company_id,
                    d,
                    description,
                    lines,
                    "ADJUSTMENT",
                    source_ref or f"tax:{c['code']}",
                    None,
                )
            tid = self._record_tax_transaction(
                actor,
                company_id,
                c,
                d,
                mode,
                base_amount_minor,
                calc,
                jid,
                source_ref,
                reverse=reverse,
            )
            return {**calc, "tax_transaction_id": tid, "journal_id": jid}

    def get_transaction(self, actor, company_id, tax_transaction_id):
        self.acct._co(actor, company_id)
        t = self.db.one(
            "SELECT t.*, c.code tax_code, c.direction FROM tax_transactions t JOIN tax_codes c ON c.id=t.tax_code_id"
            " WHERE t.id=? AND t.company_id=?",
            (tax_transaction_id, company_id),
        )
        if not t:
            raise NotFound("tax transaction")
        return t

    def list_transactions(
        self, actor, company_id, tax_code=None, from_date=None, to_date=None
    ):
        self.acct._co(actor, company_id)
        q = (
            "SELECT t.*, c.code tax_code, c.direction FROM tax_transactions t JOIN tax_codes c ON c.id=t.tax_code_id"
            " WHERE t.company_id=?"
        )
        a = [company_id]
        if tax_code:
            q += " AND c.code=?"
            a.append(tax_code)
        if from_date:
            q += " AND t.date>=?"
            a.append(_date(from_date, "from_date"))
        if to_date:
            q += " AND t.date<=?"
            a.append(_date(to_date, "to_date"))
        return self.db.all(q + " ORDER BY t.date", a)

    # ---- TX011 tax adjustment --------------------------------------------------------------------------------------
    def adjust_tax(
        self, actor, company_id, tax_code, date, amount_minor, offset_account, reason
    ):
        """amount_minor is signed: positive increases the tax control account's own balance in its normal
        direction (more tax owed for OUTPUT, more tax reclaimable for INPUT); negative decreases it."""
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        if (
            isinstance(amount_minor, bool)
            or not isinstance(amount_minor, int)
            or amount_minor == 0
        ):
            raise ValidationFailed("amount_minor must be a non-zero integer")
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        d = _date(date, "date")
        with self.db.tx():
            c = self._code(company_id, tax_code)
            tax_acct = self._tax_account_code(c)
            amt = abs(amount_minor)
            want_increase = amount_minor > 0
            tax_is_debit = (c["direction"] == "INPUT") == want_increase
            if tax_is_debit:
                lines = [
                    {"account": tax_acct, "debit": amt},
                    {"account": offset_account, "credit": amt},
                ]
            else:
                lines = [
                    {"account": offset_account, "debit": amt},
                    {"account": tax_acct, "credit": amt},
                ]
            jid = self.acct._post(
                actor,
                company_id,
                d,
                f"Tax adjustment ({c['code']}): {reason.strip()}",
                lines,
                "ADJUSTMENT",
                f"tax_adjust:{c['code']}",
                None,
            )
            aid = self.db.insert(
                "tax_adjustments",
                institution_id=actor.institution_id,
                company_id=company_id,
                tax_code_id=c["id"],
                date=d,
                amount_minor=amount_minor,
                reason=reason.strip(),
                journal_id=jid,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "tax.adjust",
                "tax_adjustment",
                aid,
                {
                    "tax_code": c["code"],
                    "amount_minor": amount_minor,
                    "reason": reason.strip(),
                    "journal_id": jid,
                },
            )
            return {"tax_adjustment_id": aid, "journal_id": jid}

    # ---- TX009 reconciliation -----------------------------------------------------------------------------------
    def reconcile(self, actor, company_id, tax_code):
        """The tax control account's own ledger balance (in its normal direction) must equal the sum of every
        tax_transaction and tax_adjustment recorded against this code -- a drift means something posted straight
        to the control account bypassing this service, or a transaction/adjustment record was tampered with."""
        self.acct._co(actor, company_id)
        c = self._code(company_id, tax_code)
        tax_acct_code = self._tax_account_code(c)
        ledger_bal = self.acct.ledger(actor, company_id, tax_acct_code)["closing_minor"]
        computed = self.db.one(
            "SELECT COALESCE(SUM(CASE WHEN reverse THEN -tax_minor ELSE tax_minor END),0) t FROM tax_transactions"
            " WHERE tax_code_id=?",
            (c["id"],),
        )["t"]
        computed += self.db.one(
            "SELECT COALESCE(SUM(amount_minor),0) t FROM tax_adjustments WHERE tax_code_id=?",
            (c["id"],),
        )["t"]
        return {
            "tax_code": c["code"],
            "control_account": tax_acct_code,
            "ledger_minor": ledger_bal,
            "computed_minor": computed,
            "reconciled": ledger_bal == computed,
        }

    # ---- TX010 tax liability report -------------------------------------------------------------------------------
    def liability_report(self, actor, company_id, from_date, to_date):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        rows = self.db.all(
            "SELECT c.code,c.name,c.direction,COALESCE(SUM(CASE WHEN x.reverse THEN -x.tax_minor ELSE x.tax_minor END),0) tax_minor"
            " FROM tax_codes c LEFT JOIN tax_transactions x ON x.tax_code_id=c.id AND x.date>=? AND x.date<=? WHERE c.company_id=? GROUP BY c.id ORDER BY c.code",
            (f, t, company_id),
        )
        output = sum(r["tax_minor"] for r in rows if r["direction"] == "OUTPUT")
        input_ = sum(r["tax_minor"] for r in rows if r["direction"] == "INPUT")
        return {
            "from": f,
            "to": t,
            "codes": rows,
            "output_tax_minor": output,
            "input_tax_minor": input_,
            "net_payable_minor": output - input_,
        }

    # ---- TX014 statutory calendar ---------------------------------------------------------------------------------
    def statutory_calendar(
        self, actor, company_id, year, filing_day=20, months_after=1
    ):
        """Deterministic monthly filing due-date calendar: each month's tax is due on filing_day of the month
        months_after later (default the 20th of the following month, a common VAT/PAYE pattern)."""
        self.acct._co(actor, company_id)
        if (
            isinstance(year, bool)
            or not isinstance(year, int)
            or not 1990 <= year <= 2100
        ):
            raise ValidationFailed("invalid year")
        if (
            isinstance(filing_day, bool)
            or not isinstance(filing_day, int)
            or not 1 <= filing_day <= 28
        ):
            raise ValidationFailed("filing_day must be between 1 and 28")
        out = []
        for m in range(1, 13):
            total = (m - 1) + months_after
            y2, m2 = year + total // 12, total % 12 + 1
            out.append(
                {
                    "period": f"{year}-{m:02d}",
                    "due_date": f"{y2}-{m2:02d}-{filing_day:02d}",
                }
            )
        return out
