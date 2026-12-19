"""Advanced journal entries (AX004-AX010), layered on the existing accounting engine rather than changing its
tested posting path (post_journal / AccountingService._post are untouched -- bank-reconciliation students still
post ADJUSTMENT journals directly, as before).

AX004 journal approval workflow: any accounting.post actor drafts a manual journal (structurally validated --
balance, known active non-control accounts -- but not yet checked against a period, since that can only be
known for certain at posting time); only accounting.manage can approve (posting it for real, exactly once,
through the same private AccountingService._post used by pettycash/payroll/fixed assets/treasury) or reject it
with a reason. AX005 journal templates are a reusable, named line pattern (fixed or variable amounts per line)
that AX005's apply_template turns into a draft via the same AX004 pipeline. AX006 recurring journals hold a
fully-resolved fixed-amount pattern plus a frequency and next-due date; generate_due drafts (again via AX004)
every occurrence due by a given date and advances next_date, never posting directly. AX009 generalises AX027's
manual reversal into a *scheduled* one: schedule_reversal records the intent, execute_due_reversals calls the
existing AccountingService.reverse_journal for everything due by a given date. AX007 accrual and AX008
prepayment are the two standard adjusting-entry patterns built on top of that: an accrual posts now and
schedules its own reversal for the start of the next period (AX009); a prepayment posts now and is released
into expense over N periods via a largest-remainder schedule (last period absorbs the remainder), mirroring the
depreciation/tax allocation convention elsewhere in this codebase. AX010 adjusting journals is the traceability
spine underneath AX007/AX008 and any other manager-classified adjustment: post_adjusting_journal posts through
the ordinary ADJUSTMENT source type (permission unchanged from batch 2) but requires and immutably records a
reason and a category, queryable via list_adjustments -- distinct from a bare source_type='ADJUSTMENT' journal,
which stays available and untouched for existing exercises (e.g. bank reconciliation corrections)."""

import calendar
import datetime
import json
from ..audit import record
from ..db import dumps, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require
from .accounting import _amount, _date

ADJUSTMENT_CATEGORIES = (
    "ACCRUAL",
    "PREPAYMENT",
    "RECLASSIFICATION",
    "ERROR_CORRECTION",
    "OTHER",
)


class JournalWorkflowService:
    def __init__(self, db, accounting):
        self.db = db
        self.acct = accounting

    # ---- shared line validation (structural only; period/date are re-checked at real posting time) -----------
    def _validate_lines(self, company_id, lines):
        if not isinstance(lines, list) or len(lines) < 2:
            raise ValidationFailed("a journal needs at least two lines")
        out, dr, cr = [], 0, 0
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
            if acct["control"]:
                raise ValidationFailed(
                    f"line {i}: {acct['code']} is the {acct['control']} control account; post through the subledger"
                )
            out.append(
                {
                    "account": acct["code"],
                    "debit": debit,
                    "credit": credit,
                    "memo": ln.get("memo", ""),
                }
            )
            dr += debit
            cr += credit
        if dr != cr:
            raise ValidationFailed(
                f"journal does not balance: debits {dr} != credits {cr}"
            )
        return out

    def _non_control_account(self, company_id, code, expected_type):
        acct = self.db.one(
            "SELECT * FROM accounts WHERE company_id=? AND code=?",
            (company_id, str(code)),
        )
        if not acct:
            raise ValidationFailed(f"unknown account {code!r}")
        if acct["type"] != expected_type:
            raise ValidationFailed(f"{code} must be a {expected_type} account")
        if acct["control"]:
            raise ValidationFailed(
                f"{code} is a control account; post through the subledger"
            )
        if not acct["active"]:
            raise ValidationFailed(f"{code} is inactive")
        return acct

    # ================================================================================================
    # AX004 journal approval workflow
    # ================================================================================================
    def draft_journal(
        self,
        actor,
        company_id,
        date,
        description,
        lines,
        origin="MANUAL",
        origin_ref=None,
    ):
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        if not isinstance(description, str) or not description.strip():
            raise ValidationFailed("description is required")
        resolved = self._validate_lines(company_id, lines)
        with self.db.tx():
            did = self.db.insert(
                "journal_drafts",
                institution_id=actor.institution_id,
                company_id=company_id,
                date=d,
                description=description.strip(),
                lines_json=dumps(resolved),
                origin=origin,
                origin_ref=origin_ref,
                status="DRAFT",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "journal.draft.create",
                "journal_draft",
                did,
                {"date": d, "origin": origin},
            )
            return did

    def _draft(self, company_id, draft_id):
        d = self.db.one(
            "SELECT * FROM journal_drafts WHERE id=? AND company_id=?",
            (draft_id, company_id),
        )
        if not d:
            raise NotFound("journal draft")
        return d

    def approve_draft(self, actor, company_id, draft_id):
        """Deliberately separate from drafting (accounting.manage only), same segregation of duties as
        budget/payroll/treasury schedule approval. Posts exactly once, through the real ledger."""
        require(actor, "accounting.manage")
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        with self.db.tx():
            d = self._draft(company_id, draft_id)
            if d["status"] != "DRAFT":
                raise Conflict("draft has already been decided")
            lines = json.loads(d["lines_json"])
            jid = self.acct._post(
                actor,
                company_id,
                d["date"],
                d["description"],
                lines,
                "MANUAL",
                f"draft:{draft_id}",
                None,
            )
            self.db.run(
                "UPDATE journal_drafts SET status='APPROVED', journal_id=?, approved_by=?, approved_at=? WHERE id=?",
                (jid, actor.user_id, now(), draft_id),
            )
            record(
                self.db,
                actor,
                "journal.draft.approve",
                "journal_draft",
                draft_id,
                {"journal_id": jid},
            )
            return jid

    def reject_draft(self, actor, company_id, draft_id, reason):
        require(actor, "accounting.manage")
        self.acct._co(actor, company_id, write=True)
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            d = self._draft(company_id, draft_id)
            if d["status"] != "DRAFT":
                raise Conflict("draft has already been decided")
            self.db.run(
                "UPDATE journal_drafts SET status='REJECTED', reject_reason=? WHERE id=?",
                (reason.strip(), draft_id),
            )
            record(
                self.db,
                actor,
                "journal.draft.reject",
                "journal_draft",
                draft_id,
                {"reason": reason.strip()},
            )

    def get_draft(self, actor, company_id, draft_id):
        self.acct._co(actor, company_id)
        d = dict(self._draft(company_id, draft_id))
        d["lines"] = json.loads(d["lines_json"])
        return d

    def list_drafts(self, actor, company_id, status=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM journal_drafts WHERE company_id=?", [company_id]
        if status:
            q += " AND status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY created_at DESC", a)

    # ================================================================================================
    # AX005 journal templates
    # ================================================================================================
    def _validate_template_lines(self, company_id, lines):
        if not isinstance(lines, list) or len(lines) < 2:
            raise ValidationFailed("a template needs at least two lines")
        out = []
        for i, ln in enumerate(lines, 1):
            if not isinstance(ln, dict):
                raise ValidationFailed(f"line {i} is malformed")
            side = ln.get("side")
            if side not in ("debit", "credit"):
                raise ValidationFailed(f"line {i}: side must be 'debit' or 'credit'")
            amt = ln.get("amount_minor")
            if amt is not None:
                amt = _amount(amt, f"line {i} amount_minor")
            acct = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(ln.get("account", ""))),
            )
            if not acct:
                raise ValidationFailed(
                    f"line {i}: unknown account {ln.get('account')!r}"
                )
            if acct["control"]:
                raise ValidationFailed(
                    f"line {i}: {acct['code']} is a control account; post through the subledger"
                )
            out.append(
                {
                    "account": acct["code"],
                    "side": side,
                    "amount_minor": amt,
                    "memo": ln.get("memo", ""),
                }
            )
        return out

    def create_template(self, actor, company_id, name, description, lines):
        self.acct._co(actor, company_id, write=True)
        if not isinstance(name, str) or not name.strip():
            raise ValidationFailed("name is required")
        resolved = self._validate_template_lines(company_id, lines)
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM journal_templates WHERE company_id=? AND name=?",
                (company_id, name.strip()),
            ):
                raise Conflict("template name exists")
            tid = self.db.insert(
                "journal_templates",
                institution_id=actor.institution_id,
                company_id=company_id,
                name=name.strip(),
                description=description,
                lines_json=dumps(resolved),
                active=1,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "journal.template.create",
                "journal_template",
                tid,
                {"name": name.strip()},
            )
            return tid

    def _template(self, company_id, template_id):
        t = self.db.one(
            "SELECT * FROM journal_templates WHERE id=? AND company_id=?",
            (template_id, company_id),
        )
        if not t:
            raise NotFound("journal template")
        return t

    def deactivate_template(self, actor, company_id, template_id):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            self._template(company_id, template_id)
            self.db.run(
                "UPDATE journal_templates SET active=0 WHERE id=?", (template_id,)
            )
            record(
                self.db,
                actor,
                "journal.template.deactivate",
                "journal_template",
                template_id,
            )

    def get_template(self, actor, company_id, template_id):
        self.acct._co(actor, company_id)
        t = dict(self._template(company_id, template_id))
        t["lines"] = json.loads(t["lines_json"])
        return t

    def list_templates(self, actor, company_id, active=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM journal_templates WHERE company_id=?", [company_id]
        if active is not None:
            q += " AND active=?"
            a.append(1 if active else 0)
        return self.db.all(q + " ORDER BY name", a)

    def apply_template(
        self, actor, company_id, template_id, date, overrides=None, description=None
    ):
        """Builds a draft (AX004) from a template: fixed-amount lines are used as-is, variable (amount_minor=None)
        lines require an override keyed by 1-based line number."""
        self.acct._co(actor, company_id, write=True)
        t = self._template(company_id, template_id)
        if not t["active"]:
            raise Conflict("template is inactive")
        overrides = overrides or {}
        spec, lines = json.loads(t["lines_json"]), []
        for i, ln in enumerate(spec, 1):
            amt = ln["amount_minor"]
            if amt is None:
                if i not in overrides and str(i) not in overrides:
                    raise ValidationFailed(f"line {i} needs an amount override")
                amt = _amount(
                    overrides.get(i, overrides.get(str(i))), f"line {i} amount_minor"
                )
            lines.append(
                {
                    "account": ln["account"],
                    "debit": amt if ln["side"] == "debit" else 0,
                    "credit": amt if ln["side"] == "credit" else 0,
                    "memo": ln["memo"],
                }
            )
        desc = (description or t["description"] or t["name"]).strip()
        return self.draft_journal(
            actor,
            company_id,
            date,
            desc,
            lines,
            origin="TEMPLATE",
            origin_ref=template_id,
        )

    # ================================================================================================
    # AX006 recurring journals
    # ================================================================================================
    def _advance(self, date_str, frequency):
        d = datetime.date.fromisoformat(date_str)
        months = {"WEEKLY": 0, "MONTHLY": 1, "QUARTERLY": 3}[frequency]
        if months == 0:
            return (d + datetime.timedelta(days=7)).isoformat()
        total = d.year * 12 + (d.month - 1) + months
        y, m = divmod(total, 12)
        return datetime.date(
            y, m + 1, min(d.day, calendar.monthrange(y, m + 1)[1])
        ).isoformat()

    def create_recurring(
        self,
        actor,
        company_id,
        name,
        description,
        lines,
        frequency,
        start_date,
        end_date=None,
    ):
        self.acct._co(actor, company_id, write=True)
        if frequency not in ("WEEKLY", "MONTHLY", "QUARTERLY"):
            raise ValidationFailed("frequency must be WEEKLY, MONTHLY or QUARTERLY")
        if not isinstance(name, str) or not name.strip():
            raise ValidationFailed("name is required")
        s = _date(start_date, "start_date")
        e = _date(end_date, "end_date") if end_date else None
        if e and e < s:
            raise ValidationFailed("end_date must not be before start_date")
        resolved = self._validate_lines(company_id, lines)
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM recurring_journals WHERE company_id=? AND name=?",
                (company_id, name.strip()),
            ):
                raise Conflict("recurring journal name exists")
            rid = self.db.insert(
                "recurring_journals",
                institution_id=actor.institution_id,
                company_id=company_id,
                name=name.strip(),
                description=(description or name).strip(),
                lines_json=dumps(resolved),
                frequency=frequency,
                next_date=s,
                end_date=e,
                active=1,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "journal.recurring.create",
                "recurring_journal",
                rid,
                {"frequency": frequency, "next_date": s},
            )
            return rid

    def stop_recurring(self, actor, company_id, recurring_id):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM recurring_journals WHERE id=? AND company_id=?",
                (recurring_id, company_id),
            ):
                raise NotFound("recurring journal")
            self.db.run(
                "UPDATE recurring_journals SET active=0 WHERE id=?", (recurring_id,)
            )
            record(
                self.db,
                actor,
                "journal.recurring.stop",
                "recurring_journal",
                recurring_id,
            )

    def list_recurring(self, actor, company_id, active=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM recurring_journals WHERE company_id=?", [company_id]
        if active is not None:
            q += " AND active=?"
            a.append(1 if active else 0)
        return self.db.all(q + " ORDER BY next_date", a)

    def generate_due(self, actor, company_id, as_of_date):
        """Drafts (AX004) every occurrence of every active recurring journal due by as_of_date -- catching up
        on more than one missed occurrence in a single call if needed -- and advances next_date past all of
        them; never posts directly. Deactivates a schedule once its next occurrence would fall after end_date."""
        self.acct._co(actor, company_id, write=True)
        a = _date(as_of_date, "as_of_date")
        created = []
        with self.db.tx():
            for r in self.db.all(
                "SELECT * FROM recurring_journals WHERE company_id=? AND active=1 ORDER BY next_date",
                (company_id,),
            ):
                lines = json.loads(r["lines_json"])
                nxt, active = r["next_date"], True
                while active and nxt <= a:
                    created.append(
                        self.draft_journal(
                            actor,
                            company_id,
                            nxt,
                            r["description"],
                            lines,
                            origin="RECURRING",
                            origin_ref=r["id"],
                        )
                    )
                    nxt = self._advance(nxt, r["frequency"])
                    active = not (r["end_date"] and nxt > r["end_date"])
                self.db.run(
                    "UPDATE recurring_journals SET next_date=?, active=? WHERE id=?",
                    (nxt, 1 if active else 0, r["id"]),
                )
        return created

    # ================================================================================================
    # AX009 scheduled (reversing) journals -- generalises AX027's manual reversal
    # ================================================================================================
    def schedule_reversal(
        self, actor, company_id, journal_id, reverse_date, reason, kind="GENERAL"
    ):
        self.acct._co(actor, company_id, write=True)
        if kind not in ("ACCRUAL", "PREPAYMENT", "GENERAL"):
            raise ValidationFailed("kind must be ACCRUAL, PREPAYMENT or GENERAL")
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        d = _date(reverse_date, "reverse_date")
        with self.db.tx():
            j = self.db.one(
                "SELECT * FROM journals WHERE id=? AND company_id=?",
                (journal_id, company_id),
            )
            if not j:
                raise NotFound("journal")
            if j["reverses_journal_id"]:
                raise Conflict("a reversal cannot itself be reversed")
            if self.db.one(
                "SELECT id FROM journals WHERE reverses_journal_id=?", (journal_id,)
            ):
                raise Conflict("journal has already been reversed")
            if self.db.one(
                "SELECT id FROM scheduled_reversals WHERE journal_id=? AND status='PENDING'",
                (journal_id,),
            ):
                raise Conflict("journal already has a pending scheduled reversal")
            old = self.db.one(
                "SELECT status FROM scheduled_reversals WHERE journal_id=?",
                (journal_id,),
            )
            if old:  # one schedule per journal, ever: a cancelled or finished one is kept for the audit trail and cannot be reused
                raise Conflict(
                    "this journal already had a scheduled reversal ("
                    + old["status"].lower()
                    + "); it cannot be scheduled again. Reverse the journal directly instead"
                )
            sid = self.db.insert(
                "scheduled_reversals",
                institution_id=actor.institution_id,
                company_id=company_id,
                journal_id=journal_id,
                kind=kind,
                reverse_date=d,
                reason=reason.strip(),
                status="PENDING",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "journal.scheduled_reversal.create",
                "scheduled_reversal",
                sid,
                {"journal_id": journal_id, "reverse_date": d},
            )
            return sid

    def _scheduled_reversal(self, company_id, schedule_id):
        s = self.db.one(
            "SELECT * FROM scheduled_reversals WHERE id=? AND company_id=?",
            (schedule_id, company_id),
        )
        if not s:
            raise NotFound("scheduled reversal")
        return s

    def cancel_scheduled_reversal(self, actor, company_id, schedule_id, reason):
        self.acct._co(actor, company_id, write=True)
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            s = self._scheduled_reversal(company_id, schedule_id)
            if s["status"] != "PENDING":
                raise Conflict("only a pending scheduled reversal can be cancelled")
            self.db.run(
                "UPDATE scheduled_reversals SET status='CANCELLED' WHERE id=?",
                (schedule_id,),
            )
            record(
                self.db,
                actor,
                "journal.scheduled_reversal.cancel",
                "scheduled_reversal",
                schedule_id,
                {"reason": reason.strip()},
            )

    def execute_due_reversals(self, actor, company_id, as_of_date):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        a = _date(as_of_date, "as_of_date")
        executed = []
        with self.db.tx():
            for s in self.db.all(
                "SELECT * FROM scheduled_reversals WHERE company_id=? AND status='PENDING' AND reverse_date<=? ORDER BY reverse_date",
                (company_id, a),
            ):
                jid = self.acct.reverse_journal(
                    actor, company_id, s["journal_id"], s["reverse_date"], s["reason"]
                )
                self.db.run(
                    "UPDATE scheduled_reversals SET status='EXECUTED', reversal_journal_id=?, executed_at=? WHERE id=?",
                    (jid, now(), s["id"]),
                )
                record(
                    self.db,
                    actor,
                    "journal.scheduled_reversal.execute",
                    "scheduled_reversal",
                    s["id"],
                    {"reversal_journal_id": jid},
                )
                executed.append(jid)
        return executed

    def list_scheduled_reversals(self, actor, company_id, status=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM scheduled_reversals WHERE company_id=?", [company_id]
        if status:
            q += " AND status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY reverse_date", a)

    # ================================================================================================
    # AX010 adjusting journals -- traceability spine (reason + category) under the existing ADJUSTMENT type
    # ================================================================================================
    def post_adjusting_journal(
        self, actor, company_id, date, description, lines, reason, category="OTHER"
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        if category not in ADJUSTMENT_CATEGORIES:
            raise ValidationFailed(
                f"category must be one of {', '.join(ADJUSTMENT_CATEGORIES)}"
            )
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            jid = self.acct._post(
                actor,
                company_id,
                date,
                description,
                lines,
                "ADJUSTMENT",
                f"adjustment:{category}",
                None,
            )
            self.db.insert(
                "adjustments",
                institution_id=actor.institution_id,
                company_id=company_id,
                journal_id=jid,
                category=category,
                reason=reason.strip(),
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "journal.adjusting.post",
                "journal",
                jid,
                {"category": category, "reason": reason.strip()},
            )
            return jid

    def list_adjustments(self, actor, company_id, category=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM adjustments WHERE company_id=?", [company_id]
        if category:
            q += " AND category=?"
            a.append(category)
        return self.db.all(q + " ORDER BY created_at DESC", a)

    # ================================================================================================
    # AX007 accrual journals (post now, auto-schedule the AX009 reversal)
    # ================================================================================================
    def create_accrual(
        self,
        actor,
        company_id,
        date,
        expense_account,
        accrual_liability_account,
        amount_minor,
        description,
        reverse_date,
    ):
        amt = _amount(amount_minor, "amount_minor")
        if amt == 0:
            raise ValidationFailed("amount_minor must be greater than zero")
        exp = self._non_control_account(company_id, expense_account, "EXPENSE")
        liab = self._non_control_account(
            company_id, accrual_liability_account, "LIABILITY"
        )
        with self.db.tx():
            jid = self.post_adjusting_journal(
                actor,
                company_id,
                date,
                description,
                [
                    {"account": exp["code"], "debit": amt},
                    {"account": liab["code"], "credit": amt},
                ],
                f"Accrual: {description}",
                category="ACCRUAL",
            )
            sid = self.schedule_reversal(
                actor,
                company_id,
                jid,
                reverse_date,
                f"Auto-reversal of accrual dated {date}",
                kind="ACCRUAL",
            )
        return {"journal_id": jid, "scheduled_reversal_id": sid}

    # ================================================================================================
    # AX008 prepayment journals (post now, release into expense over N periods)
    # ================================================================================================
    def create_prepayment(
        self,
        actor,
        company_id,
        date,
        prepaid_asset_account,
        payment_account,
        expense_account,
        amount_minor,
        description,
        periods_count,
    ):
        amt = _amount(amount_minor, "amount_minor")
        if amt == 0:
            raise ValidationFailed("amount_minor must be greater than zero")
        if (
            isinstance(periods_count, bool)
            or not isinstance(periods_count, int)
            or periods_count < 1
        ):
            raise ValidationFailed("periods_count must be a positive integer")
        prepaid = self._non_control_account(company_id, prepaid_asset_account, "ASSET")
        pay = self._non_control_account(company_id, payment_account, "ASSET")
        expense = self._non_control_account(company_id, expense_account, "EXPENSE")
        with self.db.tx():
            jid = self.post_adjusting_journal(
                actor,
                company_id,
                date,
                description,
                [
                    {"account": prepaid["code"], "debit": amt},
                    {"account": pay["code"], "credit": amt},
                ],
                f"Prepayment: {description}",
                category="PREPAYMENT",
            )
            pid = self.db.insert(
                "prepayment_schedules",
                institution_id=actor.institution_id,
                company_id=company_id,
                journal_id=jid,
                prepaid_account_id=prepaid["id"],
                expense_account_id=expense["id"],
                total_minor=amt,
                periods_count=periods_count,
                released_periods=0,
                status="ACTIVE",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "journal.prepayment.create",
                "prepayment_schedule",
                pid,
                {"journal_id": jid, "periods_count": periods_count},
            )
        return {"journal_id": jid, "schedule_id": pid}

    def _prepayment_schedule(self, company_id, schedule_id):
        s = self.db.one(
            "SELECT * FROM prepayment_schedules WHERE id=? AND company_id=?",
            (schedule_id, company_id),
        )
        if not s:
            raise NotFound("prepayment schedule")
        return s

    def release_prepayment(self, actor, company_id, schedule_id, date):
        """Largest-remainder release: each of the first (periods_count-1) periods releases total//periods_count;
        the last period absorbs whatever remainder is left, so releases always sum exactly to the total."""
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        with self.db.tx():
            sch = self._prepayment_schedule(company_id, schedule_id)
            if sch["status"] != "ACTIVE":
                raise Conflict("prepayment schedule is already fully released")
            per = sch["total_minor"] // sch["periods_count"]
            seq = sch["released_periods"] + 1
            amt = (
                per
                if seq < sch["periods_count"]
                else sch["total_minor"] - per * (sch["periods_count"] - 1)
            )
            prepaid_code = self.db.one(
                "SELECT code FROM accounts WHERE id=?", (sch["prepaid_account_id"],)
            )["code"]
            expense_code = self.db.one(
                "SELECT code FROM accounts WHERE id=?", (sch["expense_account_id"],)
            )["code"]
            jid = self.acct._post(
                actor,
                company_id,
                date,
                f"Prepayment release {seq}/{sch['periods_count']}",
                [
                    {"account": expense_code, "debit": amt},
                    {"account": prepaid_code, "credit": amt},
                ],
                "ADJUSTMENT",
                f"prepayment:{schedule_id}",
                None,
            )
            self.db.insert(
                "prepayment_releases",
                schedule_id=schedule_id,
                seq=seq,
                amount_minor=amt,
                journal_id=jid,
                date=_date(date, "date"),
            )
            status = "COMPLETE" if seq >= sch["periods_count"] else "ACTIVE"
            self.db.run(
                "UPDATE prepayment_schedules SET released_periods=?, status=? WHERE id=?",
                (seq, status, schedule_id),
            )
            record(
                self.db,
                actor,
                "journal.prepayment.release",
                "prepayment_schedule",
                schedule_id,
                {"journal_id": jid, "seq": seq, "amount_minor": amt},
            )
            return jid

    def get_prepayment_schedule(self, actor, company_id, schedule_id):
        self.acct._co(actor, company_id)
        s = dict(self._prepayment_schedule(company_id, schedule_id))
        s["releases"] = self.db.all(
            "SELECT * FROM prepayment_releases WHERE schedule_id=? ORDER BY seq",
            (schedule_id,),
        )
        return s
