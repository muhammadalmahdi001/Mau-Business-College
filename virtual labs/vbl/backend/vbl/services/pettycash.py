"""Imprest petty cash system (AC060-AC063). The float's cash account always carries the imprest amount: a
voucher records a disbursement without touching the ledger; replenishment posts one journal that debits each
expense category and credits the bank for the total spent, restoring the float. Overage/shortage found at a
physical count is posted to 'Cash Over/Short' with a mandatory reason."""

from ..audit import record
from ..db import dumps, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require
from .accounting import _date

OVER_SHORT = "6950"


class PettyCashService:
    def __init__(self, db, accounting):
        self.db = db
        self.acct = accounting

    def _float(self, company_id, float_id):
        f = self.db.one(
            "SELECT * FROM petty_cash_floats WHERE id=? AND company_id=?",
            (float_id, company_id),
        )
        if not f:
            raise NotFound("petty cash float")
        return f

    def _outstanding(self, float_id):
        return self.db.one(
            "SELECT COALESCE(SUM(amount_minor),0) t FROM petty_cash_vouchers WHERE float_id=? AND replenishment_id IS NULL",
            (float_id,),
        )["t"]

    # ---- AC061 imprest management -------------------------------------------------------------------------
    def open_float(
        self,
        actor,
        company_id,
        custodian_employee_id,
        imprest_minor,
        cash_account="1010",
        bank_account="1000",
        date=None,
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        if (
            isinstance(imprest_minor, bool)
            or not isinstance(imprest_minor, int)
            or imprest_minor <= 0
        ):
            raise ValidationFailed("imprest amount must be a positive integer")
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM employees WHERE id=? AND company_id=? AND status='ACTIVE'",
                (custodian_employee_id, company_id),
            ):
                raise NotFound("custodian (active employee)")
            cash = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, cash_account),
            )
            if not cash or cash["type"] != "ASSET" or cash["control"]:
                raise ValidationFailed(
                    "cash account must be a non-control ASSET account"
                )
            jid = self.acct._post(
                actor,
                company_id,
                date or now()[:10],
                "Petty cash float opened",
                [
                    {"account": cash_account, "debit": imprest_minor},
                    {"account": bank_account, "credit": imprest_minor},
                ],
                "MANUAL",
                None,
                None,
            )
            fid = self.db.insert(
                "petty_cash_floats",
                institution_id=actor.institution_id,
                company_id=company_id,
                custodian_id=custodian_employee_id,
                cash_account_id=cash["id"],
                imprest_minor=imprest_minor,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "pettycash.open",
                "petty_cash_float",
                fid,
                {"imprest_minor": imprest_minor, "journal_id": jid},
            )
            return fid

    def change_imprest(self, actor, company_id, float_id, new_imprest_minor, date):
        """Increase or decrease the imprest level; posts the difference against the bank."""
        self.acct._co(actor, company_id, write=True)
        if (
            isinstance(new_imprest_minor, bool)
            or not isinstance(new_imprest_minor, int)
            or new_imprest_minor <= 0
        ):
            raise ValidationFailed("imprest amount must be a positive integer")
        with self.db.tx():
            f = self._float(company_id, float_id)
            if f["status"] != "ACTIVE":
                raise Conflict("float is closed")
            if self._outstanding(float_id) > 0:
                raise Conflict(
                    "replenish outstanding vouchers before changing the imprest level"
                )
            diff = new_imprest_minor - f["imprest_minor"]
            if diff == 0:
                raise ValidationFailed("new imprest equals the current level")
            cash = self.db.one(
                "SELECT code FROM accounts WHERE id=?", (f["cash_account_id"],)
            )["code"]
            lines = (
                [{"account": cash, "debit": diff}, {"account": "1000", "credit": diff}]
                if diff > 0
                else [
                    {"account": "1000", "debit": -diff},
                    {"account": cash, "credit": -diff},
                ]
            )
            self.acct._post(
                actor,
                company_id,
                _date(date, "date"),
                f"Petty cash imprest {'increased' if diff > 0 else 'reduced'}",
                lines,
                "MANUAL",
                None,
                None,
            )
            self.db.run(
                "UPDATE petty_cash_floats SET imprest_minor=? WHERE id=?",
                (new_imprest_minor, float_id),
            )
            record(
                self.db,
                actor,
                "pettycash.change_imprest",
                "petty_cash_float",
                float_id,
                {"from": f["imprest_minor"], "to": new_imprest_minor},
            )

    def close_float(self, actor, company_id, float_id, date):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            f = self._float(company_id, float_id)
            if f["status"] != "ACTIVE":
                raise Conflict("float already closed")
            if self._outstanding(float_id) > 0:
                raise Conflict(
                    "replenish outstanding vouchers before closing the float"
                )
            cash = self.db.one(
                "SELECT code FROM accounts WHERE id=?", (f["cash_account_id"],)
            )["code"]
            self.acct._post(
                actor,
                company_id,
                _date(date, "date"),
                "Petty cash float closed",
                [
                    {"account": "1000", "debit": f["imprest_minor"]},
                    {"account": cash, "credit": f["imprest_minor"]},
                ],
                "MANUAL",
                None,
                None,
            )
            self.db.run(
                "UPDATE petty_cash_floats SET status='CLOSED' WHERE id=?", (float_id,)
            )
            record(self.db, actor, "pettycash.close", "petty_cash_float", float_id)

    # ---- AC060 transactions (vouchers) -------------------------------------------------------------------------------
    def record_voucher(
        self,
        actor,
        company_id,
        float_id,
        date,
        payee,
        description,
        category_account,
        amount_minor,
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot record petty cash transactions")
        if (
            isinstance(amount_minor, bool)
            or not isinstance(amount_minor, int)
            or amount_minor <= 0
        ):
            raise ValidationFailed("amount must be a positive integer")
        for v, label in ((payee, "payee"), (description, "description")):
            if not isinstance(v, str) or not v.strip():
                raise ValidationFailed(f"{label} is required")
        d = _date(date, "date")
        with self.db.tx():
            f = self._float(company_id, float_id)
            if f["status"] != "ACTIVE":
                raise ValidationFailed("float is closed")
            cat = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(category_account)),
            )
            if not cat or cat["type"] != "EXPENSE" or not cat["active"]:
                raise ValidationFailed("category must be an active EXPENSE account")
            avail = f["imprest_minor"] - self._outstanding(float_id)
            if amount_minor > avail:
                raise ValidationFailed(
                    f"insufficient petty cash on hand: available {avail}, requested {amount_minor}"
                )
            n = self.db.one(
                "SELECT COUNT(*)+1 n FROM petty_cash_vouchers WHERE float_id=?",
                (float_id,),
            )["n"]
            number = f"PCV-{n:05d}"
            vid = self.db.insert(
                "petty_cash_vouchers",
                institution_id=actor.institution_id,
                company_id=company_id,
                float_id=float_id,
                number=number,
                date=d,
                payee=payee.strip(),
                description=description.strip(),
                category_account_id=cat["id"],
                amount_minor=amount_minor,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "pettycash.voucher",
                "petty_cash_voucher",
                vid,
                {
                    "number": number,
                    "amount_minor": amount_minor,
                    "category": category_account,
                },
            )
            return vid

    def list_floats(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT f.id, f.custodian_id, e.name custodian_name, f.imprest_minor, f.status, f.created_at FROM petty_cash_floats f "
            "JOIN employees e ON e.id=f.custodian_id WHERE f.company_id=? ORDER BY f.created_at",
            (company_id,),
        )

    def float_status(self, actor, company_id, float_id):
        self.acct._co(actor, company_id)
        f = self._float(company_id, float_id)
        out = self._outstanding(float_id)
        return {
            "float": f,
            "outstanding_minor": out,
            "cash_on_hand_minor": f["imprest_minor"] - out,
        }

    def list_vouchers(self, actor, company_id, float_id, unreplenished_only=False):
        self.acct._co(actor, company_id)
        self._float(company_id, float_id)
        q = "SELECT v.*, a.code category_code, a.name category_name FROM petty_cash_vouchers v JOIN accounts a ON a.id=v.category_account_id WHERE v.float_id=?"
        if unreplenished_only:
            q += " AND v.replenishment_id IS NULL"
        return self.db.all(q + " ORDER BY v.date, v.number", (float_id,))

    # ---- AC061/AC073-style replenishment posting ---------------------------------------------------------------------------
    def replenish(self, actor, company_id, float_id, date, bank_account="1000"):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        d = _date(date, "date")
        with self.db.tx():
            f = self._float(company_id, float_id)
            vouchers = self.list_vouchers(
                actor, company_id, float_id, unreplenished_only=True
            )
            if not vouchers:
                raise ValidationFailed("no outstanding vouchers to replenish")
            totals = {}
            for v in vouchers:
                totals[v["category_code"]] = (
                    totals.get(v["category_code"], 0) + v["amount_minor"]
                )
            total = sum(totals.values())
            lines = [
                {"account": code, "debit": amt} for code, amt in totals.items()
            ] + [{"account": bank_account, "credit": total}]
            jid = self.acct._post(
                actor,
                company_id,
                d,
                f"Petty cash replenishment ({len(vouchers)} vouchers)",
                lines,
                "ADJUSTMENT",
                f"pettycash:{float_id}",
                None,
            )
            rid = self.db.insert(
                "petty_cash_replenishments",
                institution_id=actor.institution_id,
                company_id=company_id,
                float_id=float_id,
                date=d,
                journal_id=jid,
                total_minor=total,
                created_by=actor.user_id,
                created_at=now(),
            )
            for v in vouchers:
                self.db.run(
                    "UPDATE petty_cash_vouchers SET replenishment_id=? WHERE id=?",
                    (rid, v["id"]),
                )
            record(
                self.db,
                actor,
                "pettycash.replenish",
                "petty_cash_replenishment",
                rid,
                {"total_minor": total, "vouchers": len(vouchers), "journal_id": jid},
            )
            return rid

    # ---- AC062 reconciliation / AC063 exception ---------------------------------------------------------------------------
    def count_cash(self, actor, company_id, float_id, counted_minor, date, reason=""):
        self.acct._co(actor, company_id, write=True)
        if (
            isinstance(counted_minor, bool)
            or not isinstance(counted_minor, int)
            or counted_minor < 0
        ):
            raise ValidationFailed("counted amount must be a non-negative integer")
        d = _date(date, "date")
        with self.db.tx():
            f = self._float(company_id, float_id)
            expected = f["imprest_minor"] - self._outstanding(float_id)
            variance = counted_minor - expected
            jid = None
            if variance != 0:
                if not (reason or "").strip():
                    raise ValidationFailed(
                        "a reason is required when the count does not match the expected cash on hand"
                    )
                cash = self.db.one(
                    "SELECT code FROM accounts WHERE id=?", (f["cash_account_id"],)
                )["code"]
                lines = (
                    [
                        {"account": cash, "debit": variance},
                        {"account": OVER_SHORT, "credit": variance},
                    ]
                    if variance > 0
                    else [
                        {"account": OVER_SHORT, "debit": -variance},
                        {"account": cash, "credit": -variance},
                    ]
                )
                jid = self.acct._post(
                    actor,
                    company_id,
                    d,
                    f"Petty cash count variance: {reason.strip()}",
                    lines,
                    "ADJUSTMENT",
                    f"pettycash:{float_id}",
                    None,
                )
            cid = self.db.insert(
                "petty_cash_counts",
                institution_id=actor.institution_id,
                company_id=company_id,
                float_id=float_id,
                date=d,
                counted_minor=counted_minor,
                expected_minor=expected,
                variance_minor=variance,
                journal_id=jid,
                reason=reason.strip() if reason else None,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "pettycash.count",
                "petty_cash_count",
                cid,
                {"expected": expected, "counted": counted_minor, "variance": variance},
            )
            return {
                "id": cid,
                "expected_minor": expected,
                "counted_minor": counted_minor,
                "variance_minor": variance,
                "journal_id": jid,
            }
