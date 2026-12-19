"""Fixed assets (AC080-AC085): register, acquisition, straight-line depreciation, transfer, disposal, reconciliation.
1510 Accumulated Depreciation is a contra-asset held at the type-ASSET normal (debit) side of the chart, but only ever
credited, so its ledger balance is negative and nets naturally against 1500 in the balance sheet."""

import calendar
import datetime
from ..audit import record
from ..db import now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from .accounting import _date

PPE, ACCUM, DEP_EXP, GAIN, LOSS = "1500", "1510", "6800", "4900", "6850"


def _month_end(d):
    dt = datetime.date.fromisoformat(d)
    return dt.replace(day=calendar.monthrange(dt.year, dt.month)[1]).isoformat()


def _add_month(d):
    dt = datetime.date.fromisoformat(d)
    y, m = dt.year + (dt.month // 12), dt.month % 12 + 1
    return _month_end(datetime.date(y, m, 1).isoformat())


class FixedAssetService:
    def __init__(self, db, accounting):
        self.db = db
        self.acct = accounting

    def _asset(self, company_id, asset_id):
        a = self.db.one(
            "SELECT * FROM assets WHERE id=? AND company_id=?", (asset_id, company_id)
        )
        if not a:
            raise NotFound("asset")
        return a

    # ---- AC080 register / AC081 acquisition -----------------------------------------------------------------------
    def acquire_asset(
        self,
        actor,
        company_id,
        code,
        name,
        category,
        acquired_date,
        cost_minor,
        useful_life_months,
        residual_minor=0,
        department_id=None,
        funding_account="1000",
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        for v, label in ((code, "code"), (name, "name"), (category, "category")):
            if not isinstance(v, str) or not v.strip():
                raise ValidationFailed(f"{label} is required")
        if (
            isinstance(cost_minor, bool)
            or not isinstance(cost_minor, int)
            or cost_minor <= 0
        ):
            raise ValidationFailed("cost must be a positive integer")
        if (
            isinstance(residual_minor, bool)
            or not isinstance(residual_minor, int)
            or residual_minor < 0
            or residual_minor > cost_minor
        ):
            raise ValidationFailed(
                "residual value must be a non-negative integer not exceeding cost"
            )
        if (
            isinstance(useful_life_months, bool)
            or not isinstance(useful_life_months, int)
            or useful_life_months <= 0
        ):
            raise ValidationFailed("useful life must be a positive number of months")
        d = _date(acquired_date, "acquired_date")
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM assets WHERE company_id=? AND code=?",
                (company_id, code.strip()),
            ):
                raise Conflict("asset code exists")
            if department_id and not self.db.one(
                "SELECT id FROM departments WHERE id=? AND company_id=?",
                (department_id, company_id),
            ):
                raise NotFound("department")
            fund = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(funding_account)),
            )
            if (
                not fund
                or fund["type"] not in ("ASSET", "LIABILITY", "EQUITY")
                or fund["control"]
                or fund["code"] == PPE
            ):
                raise ValidationFailed(
                    "funding_account must be a non-control asset, liability or equity account"
                )
            side = "credit" if fund["type"] in ("LIABILITY", "EQUITY") else "credit"
            jid = self.acct._post(
                actor,
                company_id,
                d,
                f"Acquisition of {name.strip()} ({code.strip()})",
                [
                    {"account": PPE, "debit": cost_minor},
                    {"account": funding_account, "credit": cost_minor},
                ],
                "MANUAL",
                None,
                None,
            )
            aid = self.db.insert(
                "assets",
                institution_id=actor.institution_id,
                company_id=company_id,
                code=code.strip(),
                name=name.strip(),
                category=category.strip(),
                department_id=department_id,
                acquired_date=d,
                cost_minor=cost_minor,
                residual_minor=residual_minor,
                useful_life_months=useful_life_months,
                acquisition_journal_id=jid,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "asset.acquire",
                "asset",
                aid,
                {"code": code, "cost_minor": cost_minor, "journal_id": jid},
            )
            return aid

    def get_asset(self, actor, company_id, asset_id):
        self.acct._co(actor, company_id)
        a = self._asset(company_id, asset_id)
        a["net_book_value_minor"] = (
            a["cost_minor"] - a["accumulated_depreciation_minor"]
        )
        a["depreciation_history"] = self.db.all(
            "SELECT period_end,amount_minor,journal_id FROM asset_depreciation_entries WHERE asset_id=? ORDER BY period_end",
            (asset_id,),
        )
        a["transfers"] = self.db.all(
            "SELECT date,from_department_id,to_department_id,reason FROM asset_transfers WHERE asset_id=? ORDER BY date",
            (asset_id,),
        )
        return a

    def list_assets(self, actor, company_id, status=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM assets WHERE company_id=?", [company_id]
        if status:
            q += " AND status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY code", a)

    # ---- AC082 depreciation ---------------------------------------------------------------------------------------
    def _monthly_charge(self, asset):
        return (asset["cost_minor"] - asset["residual_minor"]) // asset[
            "useful_life_months"
        ]

    def run_depreciation(self, actor, company_id, period_end):
        """Posts ONE journal covering every active asset that is due depreciation for the month ending on period_end
        (i.e. period_end is the month-end of the asset's next undepreciated month, at or after acquisition)."""
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        pe = _date(period_end, "period_end")
        if pe != _month_end(pe):
            raise ValidationFailed(
                "period_end must be the last day of a calendar month"
            )
        with self.db.tx():
            due, total = [], 0
            for a in self.db.all(
                "SELECT * FROM assets WHERE company_id=? AND status='ACTIVE' ORDER BY code",
                (company_id,),
            ):
                last = self.db.one(
                    "SELECT MAX(period_end) m FROM asset_depreciation_entries WHERE asset_id=?",
                    (a["id"],),
                )["m"]
                nxt = (
                    _month_end(a["acquired_date"]) if last is None else _add_month(last)
                )
                if nxt > pe or a["acquired_date"] >= pe:
                    continue
                remaining = (
                    a["cost_minor"]
                    - a["residual_minor"]
                    - a["accumulated_depreciation_minor"]
                )
                if remaining <= 0:
                    continue
                amt = min(self._monthly_charge(a), remaining)
                due.append((a, amt))
                total += amt
            if not total:
                raise ValidationFailed("no assets are due depreciation for that period")
            jid = self.acct._post(
                actor,
                company_id,
                pe,
                f"Depreciation for period ending {pe}",
                [
                    {"account": DEP_EXP, "debit": total},
                    {"account": ACCUM, "credit": total},
                ],
                "ADJUSTMENT",
                f"depreciation:{pe}",
                None,
            )
            for a, amt in due:
                self.db.insert(
                    "asset_depreciation_entries",
                    institution_id=actor.institution_id,
                    company_id=company_id,
                    asset_id=a["id"],
                    period_end=pe,
                    amount_minor=amt,
                    journal_id=jid,
                    created_by=actor.user_id,
                    created_at=now(),
                )
                self.db.run(
                    "UPDATE assets SET accumulated_depreciation_minor=accumulated_depreciation_minor+? WHERE id=?",
                    (amt, a["id"]),
                )
            record(
                self.db,
                actor,
                "asset.depreciate",
                "company",
                company_id,
                {
                    "period_end": pe,
                    "assets": len(due),
                    "total_minor": total,
                    "journal_id": jid,
                },
            )
            return {
                "journal_id": jid,
                "assets": [(a["code"], amt) for a, amt in due],
                "total_minor": total,
            }

    def depreciation_schedule(self, actor, company_id, asset_id):
        """AC082 projection: full remaining schedule at the current monthly charge, for planning/assessment reference."""
        self.acct._co(actor, company_id)
        a = self._asset(company_id, asset_id)
        charge = self._monthly_charge(a)
        remaining = (
            a["cost_minor"] - a["residual_minor"] - a["accumulated_depreciation_minor"]
        )
        last = self.db.one(
            "SELECT MAX(period_end) m FROM asset_depreciation_entries WHERE asset_id=?",
            (asset_id,),
        )["m"]
        cursor = (
            _add_month(last) if last else _add_month(_month_end(a["acquired_date"]))
        )
        rows, nbv = [], a["cost_minor"] - a["accumulated_depreciation_minor"]
        while remaining > 0 and a["status"] == "ACTIVE":
            amt = min(charge, remaining)
            remaining -= amt
            nbv -= amt
            rows.append(
                {"period_end": cursor, "amount_minor": amt, "net_book_value_minor": nbv}
            )
            cursor = _add_month(cursor)
        return rows

    # ---- AC083 transfer ------------------------------------------------------------------------------------------
    def transfer_asset(
        self, actor, company_id, asset_id, to_department_id, date, reason=""
    ):
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        with self.db.tx():
            a = self._asset(company_id, asset_id)
            if a["status"] != "ACTIVE":
                raise Conflict("asset is not active")
            if not self.db.one(
                "SELECT id FROM departments WHERE id=? AND company_id=?",
                (to_department_id, company_id),
            ):
                raise NotFound("department")
            if to_department_id == a["department_id"]:
                raise ValidationFailed("asset is already in that department")
            tid = self.db.insert(
                "asset_transfers",
                institution_id=actor.institution_id,
                company_id=company_id,
                asset_id=asset_id,
                date=d,
                from_department_id=a["department_id"],
                to_department_id=to_department_id,
                reason=reason.strip() if reason else None,
                created_by=actor.user_id,
                created_at=now(),
            )
            self.db.run(
                "UPDATE assets SET department_id=? WHERE id=?",
                (to_department_id, asset_id),
            )
            record(
                self.db,
                actor,
                "asset.transfer",
                "asset",
                asset_id,
                {"to": to_department_id, "reason": reason},
            )
            return tid

    # ---- AC084 disposal --------------------------------------------------------------------------------------------
    def dispose_asset(
        self,
        actor,
        company_id,
        asset_id,
        date,
        proceeds_minor=0,
        proceeds_account="1000",
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        if (
            isinstance(proceeds_minor, bool)
            or not isinstance(proceeds_minor, int)
            or proceeds_minor < 0
        ):
            raise ValidationFailed("proceeds must be a non-negative integer")
        d = _date(date, "date")
        with self.db.tx():
            a = self._asset(company_id, asset_id)
            if a["status"] != "ACTIVE":
                raise Conflict("asset already disposed")
            nbv = a["cost_minor"] - a["accumulated_depreciation_minor"]
            gain_loss = proceeds_minor - nbv
            lines = (
                [{"account": ACCUM, "debit": a["accumulated_depreciation_minor"]}]
                if a["accumulated_depreciation_minor"]
                else []
            )
            if proceeds_minor:
                lines.append({"account": proceeds_account, "debit": proceeds_minor})
            lines.append({"account": PPE, "credit": a["cost_minor"]})
            if gain_loss > 0:
                lines.append({"account": GAIN, "credit": gain_loss})
            elif gain_loss < 0:
                lines.append({"account": LOSS, "debit": -gain_loss})
            jid = self.acct._post(
                actor,
                company_id,
                d,
                f"Disposal of {a['name']} ({a['code']})",
                lines,
                "ADJUSTMENT",
                f"asset:{asset_id}",
                None,
            )
            self.db.insert(
                "asset_disposals",
                institution_id=actor.institution_id,
                company_id=company_id,
                asset_id=asset_id,
                date=d,
                proceeds_minor=proceeds_minor,
                net_book_value_minor=nbv,
                gain_loss_minor=gain_loss,
                journal_id=jid,
                created_by=actor.user_id,
                created_at=now(),
            )
            self.db.run("UPDATE assets SET status='DISPOSED' WHERE id=?", (asset_id,))
            record(
                self.db,
                actor,
                "asset.dispose",
                "asset",
                asset_id,
                {
                    "proceeds_minor": proceeds_minor,
                    "nbv_minor": nbv,
                    "gain_loss_minor": gain_loss,
                    "journal_id": jid,
                },
            )
            return {
                "journal_id": jid,
                "net_book_value_minor": nbv,
                "gain_loss_minor": gain_loss,
            }

    # ---- AC085 reconciliation --------------------------------------------------------------------------------------
    def reconcile(self, actor, company_id):
        self.acct._co(actor, company_id)
        assets = self.db.all(
            "SELECT cost_minor, accumulated_depreciation_minor, status FROM assets WHERE company_id=?",
            (company_id,),
        )
        reg_cost = sum(a["cost_minor"] for a in assets if a["status"] == "ACTIVE")
        reg_accum = sum(
            a["accumulated_depreciation_minor"]
            for a in assets
            if a["status"] == "ACTIVE"
        )
        ledger_cost = self.acct.ledger(actor, company_id, PPE)["closing_minor"]
        ledger_accum = -self.acct.ledger(actor, company_id, ACCUM)[
            "closing_minor"
        ]  # ledger balance is negative (credit-only account)
        return {
            "register_cost_minor": reg_cost,
            "ledger_cost_minor": ledger_cost,
            "cost_reconciled": reg_cost == ledger_cost,
            "register_accumulated_depreciation_minor": reg_accum,
            "ledger_accumulated_depreciation_minor": ledger_accum,
            "depreciation_reconciled": reg_accum == ledger_accum,
            "register_net_book_value_minor": reg_cost - reg_accum,
            "ledger_net_book_value_minor": ledger_cost - ledger_accum,
        }
