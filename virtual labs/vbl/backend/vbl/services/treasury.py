"""Cash & Treasury (TR001-TR010).

TR003 registers existing chart-of-accounts ASSET accounts (bank or cash-in-hand, never a control account) as
treasury accounts; TR001 cash position and TR002 the daily cash report are read straight off the real ledger
for those accounts, never a stored total. TR004 cash transfer posts a real two-line journal between two
registered accounts. TR007/TR008 payment/receipt scheduling and TR009 cash approval reuse the same
draft -> approve -> execute segregation of duties as budget and payroll (any accounting.post actor drafts,
only accounting.manage approves); execution posts the real journal, exactly once, through the same private
AccountingService._post used by pettycash/payroll/fixed assets, with its own audit event rather than the
public post_journal's. A schedule's contra account may be any non-control account: a specific AR/AP invoice
still belongs to the subledger. TR005 cash forecast projects the real cash position forward using only
APPROVED-but-not-yet-executed schedules; TR006 liquidity forecast adds real open AR/AP invoices (via the
subledger's own ageing helpers) due in the same window -- both are derived, never client-supplied. TR010
treasury scenario is a pure what-if calculator over caller-supplied flows against a minimum buffer, the same
judgement-input style as MA011-014 and AU003/012/013 -- it does not read the ledger at all."""

import datetime
from ..audit import record
from ..db import now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require
from .accounting import _amount, _date


class TreasuryService:
    def __init__(self, db, accounting, subledger=None):
        self.db = db
        self.acct = accounting
        self.sub = subledger

    # ---- TR003 bank/cash account registration --------------------------------------------------------------
    def register_account(
        self, actor, company_id, account_code, kind, bank_name=None, account_number=None
    ):
        self.acct._co(actor, company_id, write=True)
        if kind not in ("BANK", "CASH"):
            raise ValidationFailed("kind must be BANK or CASH")
        acct = self.db.one(
            "SELECT * FROM accounts WHERE company_id=? AND code=?",
            (company_id, account_code),
        )
        if not acct or acct["type"] != "ASSET" or acct["control"]:
            raise ValidationFailed(
                "a treasury account must be a non-control ASSET account"
            )
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM treasury_accounts WHERE account_id=?", (acct["id"],)
            ):
                raise Conflict("account is already registered for treasury")
            tid = self.db.insert(
                "treasury_accounts",
                institution_id=actor.institution_id,
                company_id=company_id,
                account_id=acct["id"],
                bank_name=bank_name,
                account_number=account_number,
                kind=kind,
                status="ACTIVE",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "treasury.account.register",
                "treasury_account",
                tid,
                {"account": account_code, "kind": kind},
            )
            return tid

    def set_account_status(self, actor, company_id, treasury_account_id, status):
        self.acct._co(actor, company_id, write=True)
        if status not in ("ACTIVE", "CLOSED"):
            raise ValidationFailed("status must be ACTIVE or CLOSED")
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM treasury_accounts WHERE id=? AND company_id=?",
                (treasury_account_id, company_id),
            ):
                raise NotFound("treasury account")
            self.db.run(
                "UPDATE treasury_accounts SET status=? WHERE id=?",
                (status, treasury_account_id),
            )
            record(
                self.db,
                actor,
                "treasury.account.status",
                "treasury_account",
                treasury_account_id,
                {"status": status},
            )

    def list_accounts(self, actor, company_id, status=None):
        self.acct._co(actor, company_id)
        q, a = (
            (
                "SELECT t.*, ac.code account_code, ac.name account_name FROM treasury_accounts t"
                " JOIN accounts ac ON ac.id=t.account_id WHERE t.company_id=?"
            ),
            [company_id],
        )
        if status:
            q += " AND t.status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY ac.code", a)

    def _accounts(self, company_id, status="ACTIVE"):
        return self.db.all(
            "SELECT t.*, ac.code account_code, ac.name account_name FROM treasury_accounts t"
            " JOIN accounts ac ON ac.id=t.account_id WHERE t.company_id=? AND t.status=?",
            (company_id, status),
        )

    def _registered(self, company_id, account_code, status="ACTIVE"):
        row = self.db.one(
            "SELECT t.*, a.id account_id FROM treasury_accounts t JOIN accounts a ON a.id=t.account_id"
            " WHERE a.company_id=? AND a.code=? AND t.status=?",
            (company_id, account_code, status),
        )
        if not row:
            raise ValidationFailed(
                f"{account_code} is not a registered, active treasury account"
            )
        return row

    # ---- TR001 cash position ---------------------------------------------------------------------------------
    def cash_position(self, actor, company_id, as_at=None):
        self.acct._co(actor, company_id)
        accounts = self._accounts(company_id)
        if not accounts:
            raise ValidationFailed(
                "no active treasury accounts registered; use register_account first"
            )
        rows = [
            {
                "account": a["account_code"],
                "name": a["account_name"],
                "kind": a["kind"],
                "balance_minor": self.acct.ledger(
                    actor, company_id, a["account_code"], to_date=as_at
                )["closing_minor"],
            }
            for a in accounts
        ]
        return {
            "as_at": as_at or now()[:10],
            "accounts": rows,
            "total_minor": sum(r["balance_minor"] for r in rows),
        }

    # ---- TR002 daily cash report ------------------------------------------------------------------------------
    def daily_cash_report(self, actor, company_id, from_date, to_date):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        if f > t:
            raise ValidationFailed("from_date must not be after to_date")
        accounts = self._accounts(company_id)
        if not accounts:
            raise ValidationFailed("no active treasury accounts registered")
        opening_total, movement = 0, {}
        for a in accounts:
            led = self.acct.ledger(
                actor, company_id, a["account_code"], from_date=f, to_date=t
            )
            opening_total += led["opening_minor"]
            for e in led["entries"]:
                movement[e["date"]] = movement.get(e["date"], 0) + (
                    e["debit_minor"] - e["credit_minor"]
                )
        days, bal, d, end = (
            [],
            opening_total,
            datetime.date.fromisoformat(f),
            datetime.date.fromisoformat(t),
        )
        while d <= end:
            ds = d.isoformat()
            net = movement.get(ds, 0)
            days.append(
                {
                    "date": ds,
                    "opening_minor": bal,
                    "net_movement_minor": net,
                    "closing_minor": bal + net,
                }
            )
            bal += net
            d += datetime.timedelta(days=1)
        return {
            "from_date": f,
            "to_date": t,
            "opening_minor": opening_total,
            "closing_minor": bal,
            "days": days,
        }

    # ---- TR004 cash transfer --------------------------------------------------------------------------------
    def cash_transfer(
        self,
        actor,
        company_id,
        date,
        from_account,
        to_account,
        amount_minor,
        description=None,
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        if from_account == to_account:
            raise ValidationFailed("from_account and to_account must differ")
        amt = _amount(amount_minor, "amount_minor")
        if amt <= 0:
            raise ValidationFailed("amount_minor must be positive")
        with self.db.tx():
            self._registered(company_id, from_account)
            self._registered(company_id, to_account)
            desc = (
                description or f"Cash transfer {from_account} -> {to_account}"
            ).strip()
            jid = self.acct._post(
                actor,
                company_id,
                date,
                desc,
                [
                    {"account": to_account, "debit": amt},
                    {"account": from_account, "credit": amt},
                ],
                "MANUAL",
                "treasury.transfer",
                None,
            )
            record(
                self.db,
                actor,
                "treasury.transfer",
                "journal",
                jid,
                {"from": from_account, "to": to_account, "amount_minor": amt},
            )
            return jid

    # ---- TR007/TR008 payment & receipt scheduling, TR009 cash approval --------------------------------------
    def _schedule(self, company_id, schedule_id):
        s = self.db.one(
            "SELECT * FROM cash_schedules WHERE id=? AND company_id=?",
            (schedule_id, company_id),
        )
        if not s:
            raise NotFound("cash schedule")
        return s

    def _create_schedule(
        self,
        actor,
        company_id,
        kind,
        account_code,
        contra_account_code,
        amount_minor,
        due_date,
        description,
        counterparty=None,
    ):
        self.acct._co(actor, company_id, write=True)
        amt = _amount(amount_minor, "amount_minor")
        if amt <= 0:
            raise ValidationFailed("amount_minor must be positive")
        d = _date(due_date, "due_date")
        if not isinstance(description, str) or not description.strip():
            raise ValidationFailed("description is required")
        with self.db.tx():
            ta = self._registered(company_id, account_code)
            contra = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(contra_account_code)),
            )
            if not contra:
                raise ValidationFailed(
                    f"unknown contra account {contra_account_code!r}"
                )
            if contra["control"]:
                raise ValidationFailed(
                    "contra_account must not be a control account; a specific AR/AP item belongs on the subledger"
                )
            sid = self.db.insert(
                "cash_schedules",
                institution_id=actor.institution_id,
                company_id=company_id,
                kind=kind,
                account_id=ta["account_id"],
                contra_account_id=contra["id"],
                counterparty=counterparty,
                description=description.strip(),
                amount_minor=amt,
                due_date=d,
                status="DRAFT",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                f"treasury.schedule.{kind.lower()}.create",
                "cash_schedule",
                sid,
                {"amount_minor": amt, "due_date": d},
            )
            return sid

    def schedule_payment(
        self,
        actor,
        company_id,
        account_code,
        contra_account_code,
        amount_minor,
        due_date,
        description,
        counterparty=None,
    ):
        return self._create_schedule(
            actor,
            company_id,
            "PAYMENT",
            account_code,
            contra_account_code,
            amount_minor,
            due_date,
            description,
            counterparty,
        )

    def schedule_receipt(
        self,
        actor,
        company_id,
        account_code,
        contra_account_code,
        amount_minor,
        due_date,
        description,
        counterparty=None,
    ):
        return self._create_schedule(
            actor,
            company_id,
            "RECEIPT",
            account_code,
            contra_account_code,
            amount_minor,
            due_date,
            description,
            counterparty,
        )

    def cancel_schedule(self, actor, company_id, schedule_id, reason):
        self.acct._co(actor, company_id, write=True)
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            s = self._schedule(company_id, schedule_id)
            if s["status"] not in ("DRAFT", "APPROVED"):
                raise Conflict("only a draft or approved schedule can be cancelled")
            self.db.run(
                "UPDATE cash_schedules SET status='CANCELLED' WHERE id=?",
                (schedule_id,),
            )
            record(
                self.db,
                actor,
                "treasury.schedule.cancel",
                "cash_schedule",
                schedule_id,
                {"reason": reason.strip()},
            )

    def approve_schedule(self, actor, company_id, schedule_id):
        """TR009: deliberately separate from drafting (accounting.manage only) -- a student can prepare a
        payment or receipt schedule as an exercise but cannot sign it off themselves, same as budget/payroll."""
        require(actor, "accounting.manage")
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            s = self._schedule(company_id, schedule_id)
            if s["status"] != "DRAFT":
                raise Conflict("only a draft schedule can be approved")
            self.db.run(
                "UPDATE cash_schedules SET status='APPROVED', approved_by=?, approved_at=? WHERE id=?",
                (actor.user_id, now(), schedule_id),
            )
            record(
                self.db,
                actor,
                "treasury.schedule.approve",
                "cash_schedule",
                schedule_id,
            )

    def execute_schedule(self, actor, company_id, schedule_id, date=None):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        with self.db.tx():
            s = self._schedule(company_id, schedule_id)
            if s["status"] != "APPROVED":
                raise Conflict("only an approved schedule can be executed")
            acct = self.db.one(
                "SELECT code FROM accounts WHERE id=?", (s["account_id"],)
            )["code"]
            contra = self.db.one(
                "SELECT code FROM accounts WHERE id=?", (s["contra_account_id"],)
            )["code"]
            lines = (
                [
                    {"account": contra, "debit": s["amount_minor"]},
                    {"account": acct, "credit": s["amount_minor"]},
                ]
                if s["kind"] == "PAYMENT"
                else [
                    {"account": acct, "debit": s["amount_minor"]},
                    {"account": contra, "credit": s["amount_minor"]},
                ]
            )
            jid = self.acct._post(
                actor,
                company_id,
                date or s["due_date"],
                s["description"],
                lines,
                "MANUAL",
                f"cash_schedule:{schedule_id}",
                None,
            )
            self.db.run(
                "UPDATE cash_schedules SET status='EXECUTED', journal_id=?, executed_at=? WHERE id=?",
                (jid, now(), schedule_id),
            )
            record(
                self.db,
                actor,
                "treasury.schedule.execute",
                "cash_schedule",
                schedule_id,
                {"journal_id": jid},
            )
            return jid

    def get_schedule(self, actor, company_id, schedule_id):
        self.acct._co(actor, company_id)
        s = self._schedule(company_id, schedule_id)
        s = dict(s)
        s["account_code"] = self.db.one(
            "SELECT code FROM accounts WHERE id=?", (s["account_id"],)
        )["code"]
        s["contra_account_code"] = self.db.one(
            "SELECT code FROM accounts WHERE id=?", (s["contra_account_id"],)
        )["code"]
        return s

    def list_schedules(self, actor, company_id, kind=None, status=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM cash_schedules WHERE company_id=?", [company_id]
        if kind:
            q += " AND kind=?"
            a.append(kind)
        if status:
            q += " AND status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY due_date", a)

    # ---- TR005 cash forecast (scheduled items only) -----------------------------------------------------------
    def cash_forecast(self, actor, company_id, as_at, horizon_end):
        pos = self.cash_position(actor, company_id, as_at)
        a, h = _date(as_at, "as_at"), _date(horizon_end, "horizon_end")
        if h < a:
            raise ValidationFailed("horizon_end must not be before as_at")
        by_date = {}
        for s in self.db.all(
            "SELECT * FROM cash_schedules WHERE company_id=? AND status='APPROVED' AND due_date>? AND due_date<=?",
            (company_id, a, h),
        ):
            sign = 1 if s["kind"] == "RECEIPT" else -1
            by_date[s["due_date"]] = (
                by_date.get(s["due_date"], 0) + sign * s["amount_minor"]
            )
        days, bal, d, end = (
            [],
            pos["total_minor"],
            datetime.date.fromisoformat(a),
            datetime.date.fromisoformat(h),
        )
        while d < end:
            d += datetime.timedelta(days=1)
            ds = d.isoformat()
            net = by_date.get(ds, 0)
            bal += net
            days.append(
                {
                    "date": ds,
                    "net_scheduled_minor": net,
                    "projected_balance_minor": bal,
                    "shortfall": bal < 0,
                }
            )
        return {
            "as_at": a,
            "horizon_end": h,
            "opening_minor": pos["total_minor"],
            "days": days,
            "lowest_projected_minor": min(
                (dd["projected_balance_minor"] for dd in days),
                default=pos["total_minor"],
            ),
            "any_shortfall": any(dd["shortfall"] for dd in days),
        }

    # ---- TR006 liquidity forecast (scheduled items + real open AR/AP invoices) ---------------------------------
    def liquidity_forecast(self, actor, company_id, as_at, horizon_end):
        pos = self.cash_position(actor, company_id, as_at)
        a, h = _date(as_at, "as_at"), _date(horizon_end, "horizon_end")
        if h < a:
            raise ValidationFailed("horizon_end must not be before as_at")
        by_date = {}
        for s in self.db.all(
            "SELECT * FROM cash_schedules WHERE company_id=? AND status='APPROVED' AND due_date>? AND due_date<=?",
            (company_id, a, h),
        ):
            sign = 1 if s["kind"] == "RECEIPT" else -1
            by_date.setdefault(s["due_date"], [0, 0])[0] += sign * s["amount_minor"]
        if self.sub:
            for ledger, sign in (("AR", 1), ("AP", -1)):
                for inv in self.db.all(
                    "SELECT * FROM sl_documents WHERE company_id=? AND ledger=? AND doc_type='INVOICE' AND due_date>? AND due_date<=?",
                    (company_id, ledger, a, h),
                ):
                    out = self.sub._outstanding(inv["id"], h)
                    if out > 0:
                        by_date.setdefault(inv["due_date"], [0, 0])[1] += sign * out
        days, bal, d, end = (
            [],
            pos["total_minor"],
            datetime.date.fromisoformat(a),
            datetime.date.fromisoformat(h),
        )
        while d < end:
            d += datetime.timedelta(days=1)
            ds = d.isoformat()
            sched_net, ar_ap_net = by_date.get(ds, [0, 0])
            bal += sched_net + ar_ap_net
            days.append(
                {
                    "date": ds,
                    "scheduled_net_minor": sched_net,
                    "ar_ap_net_minor": ar_ap_net,
                    "projected_balance_minor": bal,
                    "shortfall": bal < 0,
                }
            )
        return {
            "as_at": a,
            "horizon_end": h,
            "opening_minor": pos["total_minor"],
            "days": days,
            "lowest_projected_minor": min(
                (dd["projected_balance_minor"] for dd in days),
                default=pos["total_minor"],
            ),
            "any_shortfall": any(dd["shortfall"] for dd in days),
            "includes_ar_ap": self.sub is not None,
        }

    # ---- TR010 treasury scenario (pure calculator, no ledger access) -------------------------------------------
    def treasury_scenario(
        self, actor, company_id, opening_minor, flows, minimum_buffer_minor=0
    ):
        self.acct._co(actor, company_id)
        if isinstance(opening_minor, bool) or not isinstance(opening_minor, int):
            raise ValidationFailed("opening_minor must be an integer")
        if (
            isinstance(minimum_buffer_minor, bool)
            or not isinstance(minimum_buffer_minor, int)
            or minimum_buffer_minor < 0
        ):
            raise ValidationFailed(
                "minimum_buffer_minor must be a non-negative integer"
            )
        if not isinstance(flows, list) or not flows:
            raise ValidationFailed(
                "flows must be a non-empty list of {label, amount_minor}"
            )
        bal, steps, breached_at = opening_minor, [], None
        for i, f in enumerate(flows, 1):
            if (
                not isinstance(f, dict)
                or not isinstance(f.get("label"), str)
                or not f["label"].strip()
            ):
                raise ValidationFailed(f"flow {i} needs a label")
            amt = f.get("amount_minor")
            if isinstance(amt, bool) or not isinstance(amt, int):
                raise ValidationFailed(f"flow {i}: amount_minor must be an integer")
            bal += amt
            breach = bal < minimum_buffer_minor
            if breach and breached_at is None:
                breached_at = f["label"]
            steps.append(
                {
                    "label": f["label"],
                    "amount_minor": amt,
                    "balance_minor": bal,
                    "below_buffer": breach,
                }
            )
        return {
            "opening_minor": opening_minor,
            "minimum_buffer_minor": minimum_buffer_minor,
            "steps": steps,
            "closing_minor": bal,
            "breached": breached_at is not None,
            "first_breach_at": breached_at,
            "note": "Scenario inputs are caller-supplied judgement, same as MA011-014 and AU003/012/013; not derived from real ledger data.",
        }
