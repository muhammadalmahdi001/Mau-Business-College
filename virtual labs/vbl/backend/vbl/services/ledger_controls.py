"""Batch 16 -- advanced accounting controls, layered on the existing accounting engine and journal workflow
(no change to AccountingService.post_journal / _post or JournalWorkflowService).

AX011 suspense account management: a company designates exactly one existing non-control account as its
suspense account; open_suspense_item posts a real two-line journal (suspense leg + a known contra account) via
the same private AccountingService._post used everywhere else, and records the suspense leg so it can be
tracked as OPEN until clear_suspense_item posts a second real journal reclassifying the balance out of suspense
into the correct account and marks it CLEARED -- the same open/clear traceability pattern as AX007/AX008's
accrual and prepayment schedules, just for "we don't yet know where this belongs" rather than a known future
event.

AX018 period comparison and AX019 multi-year accounting are read-only reporting layered on the existing
AccountingService.profit_and_loss/balance_sheet -- nothing new is posted. AX018 compares any two of the
company's monthly periods (AX001-AX003); AX019 introduces a coarser fiscal_years container (a company can group
its periods into named year-long spans for reporting) and compares any two/more of those the same way. Variance
is expressed both as an amount and as integer basis points of the earlier figure (10000 = 100%), following the
codebase's percentage convention; a zero base is reported as a null percentage rather than dividing by zero.

AX025 backdated transaction detection and AX026 unauthorized posting detection are read-only anomaly scans over
the real journals/users tables, in the same style as AccountingService.integrity_check (AX022-024) but looking
at authorship and timing rather than arithmetic: AX025 flags a journal whose stated date is materially earlier
than when it was actually recorded (created_at); AX026 flags a journal whose creator has since been deactivated
or whose current role no longer carries accounting.post -- something that could not happen at posting time
(RBAC is enforced then) but is a legitimate red flag on historical data if the actor's standing has changed
since, e.g. after an investigation.

AX028 accounting error correction packages the standard fix-a-mistake sequence -- reverse the wrong journal
(AX027), then post the correct one as a traceable adjustment (AX010, category ERROR_CORRECTION) -- as one call,
and records the three journals' relationship so the correction can be traced as a unit, distinct from either
half done alone.

AX029 audit adjustment simulation is a pure what-if calculator, the same judgement-input style as MA011-014,
AU003/012/013 and TR010: given hypothetical balanced lines, it reports their impact on real current account
balances and on net profit without posting anything -- letting an auditor preview a proposed adjusting entry
(e.g. from an AU014 substantive test) before anyone commits to it via AX010.

AX030 financial data export bundles chart of accounts, trial balance, P&L, balance sheet and the journals in a
date range into one structured snapshot (json dict, or a flattened csv string using only the stdlib csv module)
for downstream use once a frontend/API exists; every export is itself logged for traceability, since pulling a
full financial data set is a security-relevant action."""

import csv
import io
from ..audit import record
from ..db import now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import ROLE_PERMISSIONS
from .accounting import NORMAL, _amount, _date


class LedgerControlsService:
    def __init__(self, db, accounting, journal_workflow):
        self.db = db
        self.acct = accounting
        self.jw = journal_workflow

    def _account(self, company_id, code):
        acct = self.db.one(
            "SELECT * FROM accounts WHERE company_id=? AND code=?",
            (company_id, str(code)),
        )
        if not acct:
            raise ValidationFailed(f"unknown account {code!r}")
        return acct

    # ================================================================================================
    # AX011 suspense account management
    # ================================================================================================
    def designate_suspense_account(self, actor, company_id, account_code):
        self.acct._co(actor, company_id, write=True)
        acct = self._account(company_id, account_code)
        if acct["control"]:
            raise ValidationFailed(
                f"{acct['code']} is a control account and cannot be the suspense account"
            )
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM suspense_accounts WHERE company_id=?", (company_id,)
            ):
                raise Conflict("company already has a designated suspense account")
            sid = self.db.insert(
                "suspense_accounts",
                institution_id=actor.institution_id,
                company_id=company_id,
                account_id=acct["id"],
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "suspense.designate",
                "account",
                acct["id"],
                {"code": acct["code"]},
            )
            return sid

    def _suspense_account(self, company_id):
        r = self.db.one(
            "SELECT a.* FROM suspense_accounts s JOIN accounts a ON a.id=s.account_id WHERE s.company_id=?",
            (company_id,),
        )
        if not r:
            raise ValidationFailed(
                "company has no designated suspense account; call designate_suspense_account first"
            )
        return r

    def get_suspense_account(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self._suspense_account(company_id)

    def open_suspense_item(
        self,
        actor,
        company_id,
        date,
        amount_minor,
        suspense_side,
        contra_account,
        description,
    ):
        """Posts a real 2-line journal: the suspense account on suspense_side, the contra_account on the other
        side. Used when money has moved but the correct account isn't yet known."""
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        amt = _amount(amount_minor, "amount_minor")
        if amt == 0:
            raise ValidationFailed("amount_minor must be greater than zero")
        if suspense_side not in ("debit", "credit"):
            raise ValidationFailed("suspense_side must be 'debit' or 'credit'")
        if not isinstance(description, str) or not description.strip():
            raise ValidationFailed("description is required")
        with self.db.tx():
            susp = self._suspense_account(company_id)
            contra = self._account(company_id, contra_account)
            if contra["control"]:
                raise ValidationFailed(
                    f"{contra['code']} is a control account; post through the subledger"
                )
            other_side = "credit" if suspense_side == "debit" else "debit"
            lines = [
                {"account": susp["code"], suspense_side: amt},
                {"account": contra["code"], other_side: amt},
            ]
            jid = self.acct._post(
                actor,
                company_id,
                date,
                f"Suspense: {description.strip()}",
                lines,
                "ADJUSTMENT",
                "suspense:open",
                None,
            )
            iid = self.db.insert(
                "suspense_items",
                institution_id=actor.institution_id,
                company_id=company_id,
                journal_id=jid,
                suspense_side=suspense_side,
                amount_minor=amt,
                description=description.strip(),
                status="OPEN",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "suspense.item.open",
                "suspense_item",
                iid,
                {"journal_id": jid, "amount_minor": amt},
            )
            return {"item_id": iid, "journal_id": jid}

    def _suspense_item(self, company_id, item_id):
        i = self.db.one(
            "SELECT * FROM suspense_items WHERE id=? AND company_id=?",
            (item_id, company_id),
        )
        if not i:
            raise NotFound("suspense item")
        return i

    def clear_suspense_item(
        self, actor, company_id, item_id, date, resolution_account, description=None
    ):
        """Reclassifies the item's balance out of suspense into resolution_account with a mirror-image journal,
        then marks the item CLEARED -- the DB trigger blocks a second clear of the same item."""
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        with self.db.tx():
            item = self._suspense_item(company_id, item_id)
            if item["status"] != "OPEN":
                raise Conflict("suspense item is already cleared")
            susp = self._suspense_account(company_id)
            resolution = self._account(company_id, resolution_account)
            if resolution["control"]:
                raise ValidationFailed(
                    f"{resolution['code']} is a control account; post through the subledger"
                )
            clear_side = "credit" if item["suspense_side"] == "debit" else "debit"
            lines = [
                {
                    "account": resolution["code"],
                    item["suspense_side"]: item["amount_minor"],
                },
                {"account": susp["code"], clear_side: item["amount_minor"]},
            ]
            desc = (
                description or f"Clear suspense item to {resolution['code']}"
            ).strip()
            jid = self.acct._post(
                actor,
                company_id,
                date,
                desc,
                lines,
                "ADJUSTMENT",
                f"suspense:clear:{item_id}",
                None,
            )
            self.db.run(
                "UPDATE suspense_items SET status='CLEARED', cleared_journal_id=?, cleared_at=? WHERE id=?",
                (jid, now(), item_id),
            )
            record(
                self.db,
                actor,
                "suspense.item.clear",
                "suspense_item",
                item_id,
                {"journal_id": jid, "resolution": resolution["code"]},
            )
            return jid

    def list_suspense_items(self, actor, company_id, status=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM suspense_items WHERE company_id=?", [company_id]
        if status:
            q += " AND status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY created_at", a)

    def suspense_balance(self, actor, company_id):
        self.acct._co(actor, company_id)
        susp = self._suspense_account(company_id)
        return self.acct.ledger(actor, company_id, susp["code"])["closing_minor"]

    # ================================================================================================
    # AX018 period comparison / AX019 multi-year accounting -- read-only, built on P&L / balance sheet
    # ================================================================================================
    def _variance_rows(self, rows_a, rows_b):
        """rows_a/rows_b: [{code,name,amount_minor}]. Returns the union of accounts with both figures and
        variance (b - a), plus variance in basis points of a (None when a is zero, to avoid division by zero)."""
        by_a = {r["code"]: r for r in rows_a}
        by_b = {r["code"]: r for r in rows_b}
        out = []
        for code in sorted(set(by_a) | set(by_b)):
            a = by_a.get(code, {}).get("amount_minor", 0)
            b = by_b.get(code, {}).get("amount_minor", 0)
            name = (by_a.get(code) or by_b.get(code))["name"]
            variance = b - a
            bp = (variance * 10000) // a if a else None
            out.append(
                {
                    "code": code,
                    "name": name,
                    "amount_a_minor": a,
                    "amount_b_minor": b,
                    "variance_minor": variance,
                    "variance_bp": bp,
                }
            )
        return out

    def _period(self, company_id, period_id):
        p = self.db.one(
            "SELECT * FROM periods WHERE id=? AND company_id=?", (period_id, company_id)
        )
        if not p:
            raise NotFound("period")
        return p

    def compare_periods(self, actor, company_id, period_id_a, period_id_b):
        self.acct._co(actor, company_id)
        pa, pb = (
            self._period(company_id, period_id_a),
            self._period(company_id, period_id_b),
        )
        pl_a = self.acct.profit_and_loss(
            actor, company_id, pa["start_date"], pa["end_date"]
        )
        pl_b = self.acct.profit_and_loss(
            actor, company_id, pb["start_date"], pb["end_date"]
        )
        return {
            "period_a": {"id": pa["id"], "name": pa["name"]},
            "period_b": {"id": pb["id"], "name": pb["name"]},
            "revenue_variance": self._variance_rows(pl_a["revenue"], pl_b["revenue"]),
            "expense_variance": self._variance_rows(pl_a["expenses"], pl_b["expenses"]),
            "net_profit_a_minor": pl_a["net_profit_minor"],
            "net_profit_b_minor": pl_b["net_profit_minor"],
            "net_profit_variance_minor": pl_b["net_profit_minor"]
            - pl_a["net_profit_minor"],
        }

    def create_fiscal_year(self, actor, company_id, name, start_date, end_date):
        self.acct._co(actor, company_id, write=True)
        s, e = _date(start_date, "start_date"), _date(end_date, "end_date")
        if s > e:
            raise ValidationFailed("start_date must not be after end_date")
        if not isinstance(name, str) or not name.strip():
            raise ValidationFailed("name is required")
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM fiscal_years WHERE company_id=? AND name=?",
                (company_id, name.strip()),
            ):
                raise Conflict("fiscal year name exists")
            if self.db.one(
                "SELECT id FROM fiscal_years WHERE company_id=? AND start_date<=? AND end_date>=?",
                (company_id, e, s),
            ):
                raise Conflict("fiscal year overlaps an existing fiscal year")
            fid = self.db.insert(
                "fiscal_years",
                institution_id=actor.institution_id,
                company_id=company_id,
                name=name.strip(),
                start_date=s,
                end_date=e,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "fiscal_year.create",
                "fiscal_year",
                fid,
                {"name": name.strip(), "start": s, "end": e},
            )
            return fid

    def list_fiscal_years(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM fiscal_years WHERE company_id=? ORDER BY start_date",
            (company_id,),
        )

    def _fiscal_year(self, company_id, fiscal_year_id):
        f = self.db.one(
            "SELECT * FROM fiscal_years WHERE id=? AND company_id=?",
            (fiscal_year_id, company_id),
        )
        if not f:
            raise NotFound("fiscal year")
        return f

    def fiscal_year_summary(self, actor, company_id, fiscal_year_id):
        self.acct._co(actor, company_id)
        fy = self._fiscal_year(company_id, fiscal_year_id)
        pl = self.acct.profit_and_loss(
            actor, company_id, fy["start_date"], fy["end_date"]
        )
        bs = self.acct.balance_sheet(actor, company_id, fy["end_date"])
        return {
            "fiscal_year": {
                "id": fy["id"],
                "name": fy["name"],
                "start": fy["start_date"],
                "end": fy["end_date"],
            },
            "net_profit_minor": pl["net_profit_minor"],
            "total_revenue_minor": pl["total_revenue_minor"],
            "total_expenses_minor": pl["total_expenses_minor"],
            "total_assets_minor": bs["total_assets_minor"],
            "total_liabilities_minor": bs["total_liabilities_minor"],
            "total_equity_minor": bs["total_equity_minor"],
        }

    def compare_fiscal_years(self, actor, company_id, fiscal_year_ids):
        if not isinstance(fiscal_year_ids, list) or len(fiscal_year_ids) < 2:
            raise ValidationFailed("at least two fiscal_year_ids are required")
        summaries = [
            self.fiscal_year_summary(actor, company_id, fid) for fid in fiscal_year_ids
        ]
        years = []
        for i, s in enumerate(summaries):
            prev = summaries[i - 1]["net_profit_minor"] if i else None
            variance = s["net_profit_minor"] - prev if prev is not None else None
            bp = (variance * 10000) // prev if prev else None
            years.append(
                {
                    **s,
                    "net_profit_variance_minor": variance,
                    "net_profit_variance_bp": bp,
                }
            )
        return {"years": years}

    # ================================================================================================
    # AX025 backdated transaction detection / AX026 unauthorized posting detection -- read-only scans
    # ================================================================================================
    def detect_backdated_transactions(self, actor, company_id, threshold_days=7):
        """Flags a journal whose stated date is more than threshold_days before the calendar day it was
        actually recorded (created_at) -- a common indicator of after-the-fact manipulation of the record."""
        self.acct._co(actor, company_id)
        if (
            isinstance(threshold_days, bool)
            or not isinstance(threshold_days, int)
            or threshold_days < 0
        ):
            raise ValidationFailed("threshold_days must be a non-negative integer")
        import datetime as _dt

        flagged = []
        for j in self.db.all(
            "SELECT number,date,created_at,description,source_type FROM journals WHERE company_id=?",
            (company_id,),
        ):
            gap = (
                _dt.date.fromisoformat(j["created_at"][:10])
                - _dt.date.fromisoformat(j["date"])
            ).days
            if gap > threshold_days:
                flagged.append(
                    {
                        "journal_number": j["number"],
                        "date": j["date"],
                        "created_at": j["created_at"],
                        "days_gap": gap,
                        "source_type": j["source_type"],
                    }
                )
        return {
            "threshold_days": threshold_days,
            "flagged": sorted(flagged, key=lambda r: -r["days_gap"]),
        }

    def detect_unauthorized_postings(self, actor, company_id):
        """Flags a MANUAL/ADJUSTMENT journal whose creator's standing has since changed such that they no
        longer hold accounting.post -- deactivated, or moved to a role without it. RBAC blocks this at posting
        time, so a flag here always means the actor's status changed afterwards, not that a rule was bypassed."""
        self.acct._co(actor, company_id)
        flagged = []
        for j in self.db.all(
            "SELECT j.number,j.date,j.created_by,j.source_type,u.role,u.active FROM journals j"
            " JOIN users u ON u.id=j.created_by WHERE j.company_id=? AND j.source_type IN ('MANUAL','ADJUSTMENT')"
            " ORDER BY j.number",
            (company_id,),
        ):
            reasons = []
            if not j["active"]:
                reasons.append("posting actor's account has since been deactivated")
            if "accounting.post" not in ROLE_PERMISSIONS.get(
                j["role"], set()
            ) and "*" not in ROLE_PERMISSIONS.get(j["role"], set()):
                reasons.append(
                    f"posting actor's current role ({j['role']}) no longer carries accounting.post"
                )
            if reasons:
                flagged.append(
                    {
                        "journal_number": j["number"],
                        "date": j["date"],
                        "created_by": j["created_by"],
                        "reasons": reasons,
                    }
                )
        return {"flagged": flagged}

    # ================================================================================================
    # AX028 accounting error correction -- reverse (AX027) + correct (AX010) as one traceable unit
    # ================================================================================================
    def correct_journal(
        self, actor, company_id, journal_id, date, corrected_lines, reason
    ):
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            rev_jid = self.acct.reverse_journal(
                actor, company_id, journal_id, date, f"Correction: {reason.strip()}"
            )
            corr_jid = self.jw.post_adjusting_journal(
                actor,
                company_id,
                date,
                f"Correction of J{journal_id}: {reason.strip()}",
                corrected_lines,
                reason.strip(),
                category="ERROR_CORRECTION",
            )
            cid = self.db.insert(
                "journal_corrections",
                institution_id=actor.institution_id,
                company_id=company_id,
                original_journal_id=journal_id,
                reversal_journal_id=rev_jid,
                correction_journal_id=corr_jid,
                reason=reason.strip(),
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "journal.correct",
                "journal_correction",
                cid,
                {"original": journal_id, "reversal": rev_jid, "correction": corr_jid},
            )
            return {
                "correction_id": cid,
                "reversal_journal_id": rev_jid,
                "correction_journal_id": corr_jid,
            }

    def list_corrections(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM journal_corrections WHERE company_id=? ORDER BY created_at",
            (company_id,),
        )

    # ================================================================================================
    # AX029 audit adjustment simulation -- pure what-if, nothing posted
    # ================================================================================================
    def simulate_adjustment(self, actor, company_id, lines, as_at):
        self.acct._co(actor, company_id)
        t = _date(as_at, "as_at")
        resolved = self.jw._validate_lines(company_id, lines)
        impact, profit_delta = [], 0
        for ln in resolved:
            acct = self._account(company_id, ln["account"])
            sign = 1 if NORMAL[acct["type"]] == "D" else -1
            delta = sign * (ln["debit"] - ln["credit"])
            current = self.acct.ledger(actor, company_id, acct["code"], to_date=t)[
                "closing_minor"
            ]
            impact.append(
                {
                    "account": acct["code"],
                    "name": acct["name"],
                    "type": acct["type"],
                    "current_balance_minor": current,
                    "delta_minor": delta,
                    "projected_balance_minor": current + delta,
                }
            )
            if acct["type"] == "REVENUE":
                profit_delta += ln["credit"] - ln["debit"]
            elif acct["type"] == "EXPENSE":
                profit_delta -= ln["debit"] - ln["credit"]
        return {"as_at": t, "lines": impact, "net_profit_impact_minor": profit_delta}

    # ================================================================================================
    # AX030 financial data export -- structured snapshot for a date range, logged for traceability
    # ================================================================================================
    def export_financial_data(self, actor, company_id, from_date, to_date, fmt="json"):
        self.acct._co(actor, company_id)
        if fmt not in ("json", "csv"):
            raise ValidationFailed("fmt must be 'json' or 'csv'")
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        if f > t:
            raise ValidationFailed("from_date must not be after to_date")
        chart = self.acct.list_accounts(actor, company_id)
        tb = self.acct.trial_balance(actor, company_id, as_at=t)
        pl = self.acct.profit_and_loss(actor, company_id, f, t)
        bs = self.acct.balance_sheet(actor, company_id, t)
        journals = []
        for j in self.db.all(
            "SELECT id FROM journals WHERE company_id=? AND date>=? AND date<=? ORDER BY number",
            (company_id, f, t),
        ):
            journals.append(self.acct.get_journal(actor, company_id, j["id"]))
        with self.db.tx():
            eid = self.db.insert(
                "financial_data_exports",
                institution_id=actor.institution_id,
                company_id=company_id,
                from_date=f,
                to_date=t,
                format=fmt,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "financial_data.export",
                "financial_data_export",
                eid,
                {"from": f, "to": t, "format": fmt},
            )
        bundle = {
            "from": f,
            "to": t,
            "chart_of_accounts": chart,
            "trial_balance": tb,
            "profit_and_loss": pl,
            "balance_sheet": bs,
            "journals": journals,
        }
        if fmt == "json":
            return bundle
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["section", "code", "name", "debit_minor", "credit_minor"])
        for r in tb["rows"]:
            w.writerow(
                [
                    "trial_balance",
                    r["code"],
                    r["name"],
                    r["debit_minor"],
                    r["credit_minor"],
                ]
            )
        for r in pl["revenue"]:
            w.writerow(["revenue", r["code"], r["name"], "", r["amount_minor"]])
        for r in pl["expenses"]:
            w.writerow(["expense", r["code"], r["name"], r["amount_minor"], ""])
        for r in bs["assets"]:
            w.writerow(["asset", r["code"], r["name"], r["amount_minor"], ""])
        for r in bs["liabilities"]:
            w.writerow(["liability", r["code"], r["name"], "", r["amount_minor"]])
        for r in bs["equity"]:
            w.writerow(["equity", r["code"], r["name"], "", r["amount_minor"]])
        return buf.getvalue()

    def list_exports(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM financial_data_exports WHERE company_id=? ORDER BY created_at DESC",
            (company_id,),
        )

    # ================================================================================================
    # AX016 / AX017 (batch 19) -- resolve a journal's source_type/source_ref into the actual underlying
    # record, instead of leaving it as an opaque string. Read-only; nothing new is stored per journal.
    # ================================================================================================
    def journal_source_document(self, actor, company_id, journal_id):
        j = self.acct.get_journal(actor, company_id, journal_id)
        ref = j["source_ref"] or ""
        doc = {"kind": None, "detail": None}
        sl = self.db.one("SELECT * FROM sl_documents WHERE journal_id=?", (journal_id,))
        if sl:
            doc = {
                "kind": "SUBLEDGER_DOCUMENT",
                "detail": {
                    "ledger": sl["ledger"],
                    "doc_type": sl["doc_type"],
                    "number": sl["number"],
                    "party_id": sl["party_id"],
                    "amount_minor": sl["amount_minor"],
                },
            }
        elif ref == "opening_balance":
            doc = {"kind": "OPENING_BALANCES", "detail": {"as_of": j["date"]}}
        elif ref.startswith("journal:"):
            orig = self.db.one(
                "SELECT number,description,date FROM journals WHERE id=?",
                (ref.split(":", 1)[1],),
            )
            doc = {"kind": "REVERSAL_OF_JOURNAL", "detail": orig}
        elif ref.startswith("suspense:clear:"):
            item = self.db.one(
                "SELECT id,description,amount_minor,suspense_side FROM suspense_items WHERE id=?",
                (ref.rsplit(":", 1)[1],),
            )
            doc = {"kind": "SUSPENSE_CLEARANCE", "detail": item}
        elif ref == "suspense:open":
            item = self.db.one(
                "SELECT id,description,amount_minor,suspense_side FROM suspense_items WHERE journal_id=?",
                (journal_id,),
            )
            doc = {"kind": "SUSPENSE_OPENING", "detail": item}
        elif ref.startswith("closing:"):
            cl = self.db.one(
                "SELECT id,from_date,to_date,net_profit_minor FROM closings WHERE journal_id=?",
                (journal_id,),
            )
            doc = {"kind": "YEAR_END_CLOSING", "detail": cl}
        elif ref.startswith("trade_invoice:") or ref.startswith(
            "trade_supplier_invoice:"
        ):
            doc = {
                "kind": "TAX_RECLASSIFICATION",
                "detail": {"of": ref.split(":", 1)[1]},
            }
        elif j["source_type"] == "ADJUSTMENT":
            adj = self.db.one(
                "SELECT category,reason,created_by,created_at FROM adjustments WHERE journal_id=?",
                (journal_id,),
            )
            doc = (
                {"kind": "ADJUSTMENT", "detail": adj}
                if adj
                else {"kind": "ADJUSTMENT", "detail": {"note": j["description"]}}
            )
        return {
            "journal_number": j["number"],
            "source_type": j["source_type"],
            "source_ref": j["source_ref"],
            "resolved": doc["kind"] is not None,
            "kind": doc["kind"],
            "detail": doc["detail"],
        }

    # ================================================================================================
    # AC001 (batch 19) -- designate one of the company's fiscal_years (AX019) as its current one, so
    # other features (e.g. rollover below) have a single answer to "what year is it".
    # ================================================================================================
    def set_current_fiscal_year(self, actor, company_id, fiscal_year_id):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            self._fiscal_year(company_id, fiscal_year_id)
            self.db.run(
                "UPDATE fiscal_years SET is_current=0 WHERE company_id=?", (company_id,)
            )
            self.db.run(
                "UPDATE fiscal_years SET is_current=1 WHERE id=?", (fiscal_year_id,)
            )
            record(
                self.db, actor, "fiscal_year.set_current", "fiscal_year", fiscal_year_id
            )

    def get_current_fiscal_year(self, actor, company_id):
        self.acct._co(actor, company_id)
        fy = self.db.one(
            "SELECT * FROM fiscal_years WHERE company_id=? AND is_current=1",
            (company_id,),
        )
        if not fy:
            raise NotFound("no current fiscal year designated")
        return fy

    # ================================================================================================
    # EO003 (batch 19) -- fiscal year-end rollover: close the outgoing year (AX020/AX021, unchanged),
    # open the next fiscal_years record, and create its periods so posting can continue without a gap.
    # ================================================================================================
    def rollover_fiscal_year(
        self,
        actor,
        company_id,
        fiscal_year_id,
        new_name,
        new_start,
        new_end,
        retained_earnings_account="3100",
    ):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            fy = self._fiscal_year(company_id, fiscal_year_id)
            closing = self.acct.close_year(
                actor, company_id, fy["end_date"], retained_earnings_account
            )
            # only now, after the closing journal is safely posted, lock down the year's periods
            still_open = self.db.all(
                "SELECT id FROM periods WHERE company_id=? AND start_date>=? AND end_date<=? AND status='OPEN'",
                (company_id, fy["start_date"], fy["end_date"]),
            )
            for p in still_open:
                self.acct.close_period(actor, company_id, p["id"])
            new_fy = self.create_fiscal_year(
                actor, company_id, new_name, new_start, new_end
            )
            year_a, year_b = new_start[:4], new_end[:4]
            if year_a == year_b and new_start[5:] == "01-01" and new_end[5:] == "12-31":
                period_ids = self.acct.create_monthly_periods(
                    actor, company_id, int(year_a)
                )
            else:
                period_ids = [
                    self.acct.create_period(
                        actor, company_id, new_name, new_start, new_end
                    )
                ]
            self.set_current_fiscal_year(actor, company_id, new_fy)
            record(
                self.db,
                actor,
                "fiscal_year.rollover",
                "fiscal_year",
                new_fy,
                {
                    "from": fiscal_year_id,
                    "closing": closing,
                    "periods_created": len(period_ids),
                },
            )
            return {
                "closing": closing,
                "new_fiscal_year_id": new_fy,
                "period_ids": period_ids,
            }
