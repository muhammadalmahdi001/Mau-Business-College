"""Batch 21: EnterpriseService extended with the enterprise_kinds21 kinds, their hooks and small calculations."""

import datetime as dt
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from . import enterprise_kinds21  # noqa: F401  (registers the kinds)
from .accounting import _date
from .enterprise import EnterpriseService

OPS = {
    "GT": lambda a, b: a > b,
    "GTE": lambda a, b: a >= b,
    "LT": lambda a, b: a < b,
    "LTE": lambda a, b: a <= b,
    "EQ": lambda a, b: a == b,
}
STEP = {"MONTHLY": 1, "QUARTERLY": 3, "ANNUAL": 12}
ECL = {
    "current": 1,
    "d1_30": 3,
    "d31_60": 10,
    "d61_90": 25,
    "d90_plus": 50,
}  # default allowance %, per ageing bucket
CLOSED = {"DONE", "CANCELLED", "RESOLVED", "CLOSED"}


def _add_months(d, n):
    y, m = divmod(d.month - 1 + n, 12)
    y, m = d.year + y, m + 1
    for day in (d.day, 30, 29, 28):
        try:
            return d.replace(year=y, month=m, day=day)
        except ValueError:
            continue


class Enterprise21(EnterpriseService):
    def __init__(self, db, company_service, accounting, subledger=None, inventory=None):
        super().__init__(db, company_service, accounting)
        self.sub, self.inv = subledger, inventory

    def _pos(self, v, name="qty"):
        if v <= 0:
            raise ValidationFailed(f"{name} must be positive")

    def _stocked(self, pid):
        p = self.db.one("SELECT stock_qty,kind FROM products WHERE id=?", (pid,))
        if p["kind"] != "PRODUCT":
            raise ValidationFailed("only stocked products can be used here")
        return p["stock_qty"]

    def _dispatch_state(self, cid, did, kind):
        rows = self.db.all(
            "SELECT status FROM ent_records WHERE company_id=? AND kind=? AND ref=?",
            (cid, kind, did),
        )
        return rows[0]["status"] if rows else None

    # ---- validation / derivation / transition hooks ---------------------------------------------------------
    def _v_employment_contract(self, actor, cid, d, cur):
        if d.get("end_date") and d["end_date"] < d["start_date"]:
            raise ValidationFailed("end_date cannot precede start_date")
        if d["contract_type"] in ("FIXED_TERM", "PROBATION") and not d.get("end_date"):
            raise ValidationFailed(f"{d['contract_type']} contracts need an end_date")

    def _t_employment_contract(self, actor, cid, r, to, reason):
        if to == "ACTIVE" and any(
            x["data"]["employee"] == r["data"]["employee"]
            for x in self.list(actor, cid, "employment_contract", "ACTIVE")
        ):
            raise Conflict(
                "employee already has an ACTIVE contract; terminate or expire it first"
            )

    def _v_succession_plan(self, actor, cid, d, cur):
        if d.get("incumbent") == d["successor"]:
            raise ValidationFailed("successor cannot be the incumbent")

    def _v_workforce_plan(self, actor, cid, d, cur):
        if d["planned_headcount"] < 0:
            raise ValidationFailed("planned_headcount cannot be negative")

    def _d_credit_assessment(self, cid, d):
        pts = {"GOOD": 50, "FAIR": 30, "POOR": 10}[d["payment_history"]] + min(
            20, d["years_trading"] * 4
        )
        pts += (
            30
            if d["avg_days_to_pay"] <= 30
            else 15
            if d["avg_days_to_pay"] <= 60
            else 0
        )
        rec = "APPROVE" if pts >= 70 else "REDUCE" if pts >= 50 else "DECLINE"
        lim = (
            d["requested_limit_minor"]
            if rec == "APPROVE"
            else d["requested_limit_minor"] // 2
            if rec == "REDUCE"
            else 0
        )
        return {"score": pts, "recommendation": rec, "recommended_limit_minor": lim}

    def _t_credit_assessment(self, actor, cid, r, to, reason):
        if to == "APPROVED":
            if r["data"]["recommendation"] == "DECLINE":
                raise Conflict(
                    "assessment recommends DECLINE; reject it or re-assess with better information"
                )
            self.db.run(
                "UPDATE customers SET credit_limit_minor=? WHERE id=? AND company_id=?",
                (r["data"]["recommended_limit_minor"], r["data"]["customer"], cid),
            )

    def _t_customer_onboarding(self, actor, cid, r, to, reason):
        if to == "COMPLETED" and set(r["data"]["steps"]) - set(
            r["data"].get("completed", [])
        ):
            raise Conflict("all onboarding steps must be completed first")

    def _v_subscription(self, actor, cid, d, cur):
        self._pos(d["amount_minor"], "amount_minor")
        if d.get("end_date") and d["end_date"] < d["start_date"]:
            raise ValidationFailed("end_date cannot precede start_date")
        d.setdefault("next_billing_date", d["start_date"])

    def _v_sales_return(self, actor, cid, d, cur):
        self._pos(d["qty"])
        self._stocked(d["product"])

    def _v_refund(self, actor, cid, d, cur):
        self._pos(d["amount_minor"], "amount_minor")
        if (
            d.get("return_ref")
            and self._load(cid, d["return_ref"], "sales_return")["data"]["customer"]
            != d["customer"]
        ):
            raise ValidationFailed("return_ref belongs to a different customer")

    def _v_rfq_quote(self, actor, cid, d, cur):
        if not cur and self._load(cid, d["rfq"], "rfq")["status"] != "OPEN":
            raise Conflict("quotes are only accepted while the RFQ is OPEN")

    def _v_negotiation(self, actor, cid, d, cur):
        if d["target_minor"] > d["walkaway_minor"]:
            raise ValidationFailed("target cannot exceed the walk-away price")
        d.setdefault("offer_minor", d["opening_offer_minor"])

    def _t_negotiation(self, actor, cid, r, to, reason):
        if to == "AGREED":
            o = r["data"]["offer_minor"]
            if o > r["data"]["walkaway_minor"]:
                raise Conflict(
                    "current offer exceeds the walk-away price; keep negotiating or mark FAILED"
                )
            return {
                "agreed_minor": o,
                "saving_minor": r["data"]["opening_offer_minor"] - o,
            }

    def _v_purchase_return(self, actor, cid, d, cur):
        self._pos(d["qty"])
        self._stocked(d["product"])

    def _v_stock_transfer(self, actor, cid, d, cur):
        self._pos(d["qty"])
        if d["from_warehouse"] == d["to_warehouse"]:
            raise ValidationFailed("from_warehouse and to_warehouse must differ")
        if d["qty"] > self._stocked(d["product"]):
            raise Conflict("transfer quantity exceeds stock on hand")

    def _v_dispatch(self, actor, cid, d, cur):
        if not isinstance(d["items"], list) or not d["items"]:
            raise ValidationFailed("items must be a non-empty list of {product, qty}")
        for it in d["items"]:
            if (
                not isinstance(it, dict)
                or not isinstance(it.get("qty"), int)
                or isinstance(it.get("qty"), bool)
                or it["qty"] <= 0
            ):
                raise ValidationFailed("each item needs a positive integer qty")
            if not self.db.one(
                "SELECT 1 FROM products WHERE id=? AND company_id=?",
                (it.get("product"), cid),
            ):
                raise NotFound("item product")

    def _t_dispatch(self, actor, cid, r, to, reason):
        if to == "DISPATCHED" and (
            self._dispatch_state(cid, r["id"], "pick_list") != "PICKED"
            or self._dispatch_state(cid, r["id"], "packing") != "PACKED"
        ):
            raise Conflict("goods must be picked and packed before dispatch")

    def _v_pick_list(self, actor, cid, d, cur):
        if (
            not cur
            and self._load(cid, d["dispatch"], "dispatch")["status"] != "PLANNED"
        ):
            raise Conflict("dispatch is no longer PLANNED")

    _v_packing = _v_pick_list

    def _t_packing(self, actor, cid, r, to, reason):
        if (
            to == "PACKED"
            and self._dispatch_state(cid, r["data"]["dispatch"], "pick_list")
            != "PICKED"
        ):
            raise Conflict("pick the goods before packing them")

    def _v_delivery(self, actor, cid, d, cur):
        if (
            not cur
            and self._load(cid, d["dispatch"], "dispatch")["status"] != "DISPATCHED"
        ):
            raise Conflict("only DISPATCHED goods can be scheduled for delivery")

    def available_qty(self, cid, product_id):
        held = 0
        for kind, st in (
            ("stock_reservation", "ACTIVE"),
            ("stock_allocation", "ACTIVE"),
        ):
            held += sum(
                loads_qty for loads_qty in self._held(cid, kind, st, product_id)
            )
        return self._stocked(product_id) - held

    def _held(self, cid, kind, st, product_id):
        from ..db import loads

        for r in self.db.all(
            "SELECT data FROM ent_records WHERE company_id=? AND kind=? AND status=?",
            (cid, kind, st),
        ):
            d = loads(r["data"])
            if d["product"] == product_id:
                yield d["qty"]

    def _v_stock_allocation(self, actor, cid, d, cur):
        self._pos(d["qty"])
        if not cur and d["qty"] > self.available_qty(cid, d["product"]):
            raise Conflict(
                f"only {self.available_qty(cid, d['product'])} units are unallocated"
            )

    def _v_damaged_goods(self, actor, cid, d, cur):
        self._pos(d["qty"])
        if d["qty"] > self._stocked(d["product"]):
            raise Conflict("damaged quantity exceeds stock on hand")

    def _v_workflow_instance(self, actor, cid, d, cur):
        if not cur:
            df = self._load(cid, d["definition"], "workflow_definition")
            if df["status"] != "ACTIVE":
                raise Conflict("workflow definition is not ACTIVE")
            d.update(stage_index=0, stage=df["data"]["stages"][0], stage_log=[])

    def _d_continuity_drill(self, cid, d):
        rto = self._load(cid, d["plan"], "continuity_plan")["data"]["rto_hours"]
        return {"rto_hours": rto, "met_rto": d["actual_recovery_hours"] <= rto}

    def _v_control_scenario_response(self, actor, cid, d, cur):
        if self._load(cid, d["scenario"], "control_scenario")["status"] != "ACTIVE":
            raise Conflict("scenario is not ACTIVE")

    def _d_control_scenario_response(self, cid, d):
        exp = self._load(cid, d["scenario"], "control_scenario")["data"][
            "expected_findings"
        ]
        got = {f.strip().lower() for f in d["findings"]}
        hit = [e for e in exp if e.strip().lower() in got]
        return {
            "score_pct": round(100 * len(hit) / len(exp), 1),
            "missed": [e for e in exp if e not in hit],
            "extra": sorted(got - {e.strip().lower() for e in exp}),
        }

    def _d_supplier_recon(self, cid, d):
        led = self.sub._balance(cid, "AP", d["supplier"], d["as_at"])
        return {
            "ledger_balance_minor": led,
            "difference_minor": d["statement_balance_minor"] - led,
        }

    def _t_supplier_recon(self, actor, cid, r, to, reason):
        if (
            to == "RECONCILED"
            and r["data"]["difference_minor"] != 0
            and not r["data"].get("explanation")
        ):
            raise Conflict(
                "an explanation is required to reconcile a non-zero difference"
            )

    def _v_bad_debt_writeoff(self, actor, cid, d, cur):
        self._pos(d["amount_minor"], "amount_minor")
        if d["amount_minor"] > self.sub._balance(cid, "AR", d["customer"]):
            raise Conflict("write-off exceeds the customer's receivable balance")

    # ---- generic step completion (customer onboarding; BM051 handled by the parent for employees) ---------------
    def complete_step(self, actor, cid, rid, step):
        self._write(actor, cid)
        r = self._load(cid, rid)
        if r["kind"] not in ("customer_onboarding", "onboarding"):
            raise ValidationFailed("record has no steps")
        if r["status"] != "IN_PROGRESS":
            raise Conflict("already completed")
        if step not in r["data"]["steps"]:
            raise ValidationFailed("unknown step")
        done = r["data"].get("completed", [])
        if step in done:
            raise Conflict("step already completed")
        with self.db.tx():
            self._save(
                actor,
                r,
                {**r["data"], "completed": done + [step]},
                r["status"],
                f"step: {step}",
                r["kind"] + ".step",
            )

    # ---- CRM / HR ----------------------------------------------------------------------------------------------
    def customer_360(self, actor, cid, customer_id):
        """BM010: everything known about one customer."""
        self._read(actor, cid)
        if not self.db.one(
            "SELECT 1 FROM customers WHERE id=? AND company_id=?", (customer_id, cid)
        ):
            raise NotFound("customer")
        f = lambda kind: [
            r
            for r in self.list(actor, cid, kind)
            if r["data"].get("customer") == customer_id
        ]
        inter = f("crm_interaction")
        return {
            "interactions": inter,
            "open_follow_ups": [
                r["id"]
                for r in inter
                if r["status"] == "OPEN" and r["data"].get("follow_up_date")
            ],
            "opportunities": f("opportunity"),
            "contracts": f("customer_contract"),
            "complaints": f("complaint"),
            "subscriptions": f("subscription"),
            "balance_minor": self.sub._balance(cid, "AR", customer_id)
            if self.sub
            else None,
        }

    def workforce_gap(self, actor, cid, fiscal_year):
        """HR001: approved plan vs current active headcount, per department."""
        self._read(actor, cid)
        out = {}
        for r in self.list(
            actor, cid, "workforce_plan", "APPROVED", {"fiscal_year": fiscal_year}
        ):
            if not r["data"].get("position"):
                out[r["data"]["department"]] = (
                    out.get(r["data"]["department"], 0) + r["data"]["planned_headcount"]
                )
        rows = []
        for dept, planned in out.items():
            cur = self.db.one(
                "SELECT COUNT(*) n FROM employees WHERE company_id=? AND department_id=? AND status='ACTIVE'",
                (cid, dept),
            )["n"]
            rows.append(
                {
                    "department": dept,
                    "planned": planned,
                    "current": cur,
                    "gap": planned - cur,
                }
            )
        return {"fiscal_year": fiscal_year, "rows": rows}

    def workforce_analytics(self, actor, cid):
        """HR018 / BI006."""
        self._read(actor, cid)
        emps = self.db.all(
            "SELECT department_id,salary_minor,status FROM employees WHERE company_id=?",
            (cid,),
        )
        act = [e for e in emps if e["status"] == "ACTIVE"]
        by = {}
        for e in act:
            b = by.setdefault(e["department_id"], {"headcount": 0, "payroll_minor": 0})
            b["headcount"] += 1
            b["payroll_minor"] += e["salary_minor"]
        exits = len(self.list(actor, cid, "employee_exit"))
        total = len(emps)
        return {
            "headcount": len(act),
            "monthly_payroll_minor": sum(e["salary_minor"] for e in act),
            "average_salary_minor": sum(e["salary_minor"] for e in act) // len(act)
            if act
            else 0,
            "by_department": by,
            "exits": exits,
            "turnover_pct": round(100 * exits / total, 1) if total else 0,
            "open_vacancies": len(self.list(actor, cid, "vacancy", "OPEN")),
            "training_hours": sum(
                r["data"]["hours"]
                for r in self.list(actor, cid, "training", "COMPLETED")
            ),
            "pending_leave": len(self.list(actor, cid, "leave_request", "PENDING")),
        }

    # ---- sales -----------------------------------------------------------------------------------------------------
    def segment_customers(
        self, actor, cid, from_date, to_date, gold_min_minor, silver_min_minor
    ):
        """SL010: value-based tiers from invoiced sales in the window."""
        self._read(actor, cid)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        if silver_min_minor > gold_min_minor:
            raise ValidationFailed("silver threshold cannot exceed gold")
        rows = self.db.all(
            "SELECT c.id,c.name,COALESCE(SUM(d.amount_minor),0) s FROM customers c LEFT JOIN sl_documents d ON d.party_id=c.id AND d.ledger='AR'"
            " AND d.doc_type='INVOICE' AND d.date>=? AND d.date<=? WHERE c.company_id=? GROUP BY c.id ORDER BY s DESC,c.name",
            (f, t, cid),
        )
        return [
            {
                "customer": r["id"],
                "name": r["name"],
                "sales_minor": r["s"],
                "tier": "GOLD"
                if r["s"] >= gold_min_minor
                else "SILVER"
                if r["s"] >= silver_min_minor
                else "STANDARD",
            }
            for r in rows
        ]

    def run_recurring_billing(self, actor, cid, as_of, revenue_account="4000"):
        """SL018: invoice every ACTIVE subscription that is due and advance its next billing date (idempotent per date)."""
        self._write(actor, cid)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        t = dt.date.fromisoformat(_date(as_of, "as_of"))
        made = []
        for r in self.list(actor, cid, "subscription", "ACTIVE"):
            d = r["data"]
            nxt = dt.date.fromisoformat(d["next_billing_date"])
            while nxt <= t and (
                not d.get("end_date") or nxt.isoformat() <= d["end_date"]
            ):
                inv = self.sub.customer_invoice(
                    actor,
                    cid,
                    d["customer"],
                    nxt.isoformat(),
                    d["amount_minor"],
                    revenue_account,
                    reference=f"SUB-{r['id'][:8]}-{nxt.isoformat()}",
                )
                made.append(
                    {"subscription": r["id"], "date": nxt.isoformat(), "invoice": inv}
                )
                nxt = _add_months(nxt, STEP[d["frequency"]])
                rec = self._load(cid, r["id"])
                with self.db.tx():
                    self._save(
                        actor,
                        rec,
                        {**rec["data"], "next_billing_date": nxt.isoformat()},
                        rec["status"],
                        "billed",
                        "subscription.billed",
                    )
                d = rec["data"]
        return made

    def sales_dashboard(self, actor, cid, from_date, to_date):
        """SL025 / BI003."""
        self._read(actor, cid)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        inv = self.db.one(
            "SELECT COUNT(*) n,COALESCE(SUM(amount_minor),0) s FROM sl_documents WHERE company_id=? AND ledger='AR' AND doc_type='INVOICE' AND date>=? AND date<=?",
            (cid, f, t),
        )
        top = self.segment_customers(actor, cid, f, t, 1, 1)[:5]
        return {
            "invoices": inv["n"],
            "invoiced_minor": inv["s"],
            "top_customers": [x for x in top if x["sales_minor"]],
            "receivables": self.sub.ageing(actor, cid, "AR", t)["totals"],
            "pipeline": self.pipeline_forecast(actor, cid),
            "open_leads": len(self.list(actor, cid, "lead", "NEW"))
            + len(self.list(actor, cid, "lead", "CONTACTED"))
            + len(self.list(actor, cid, "lead", "QUALIFIED")),
            "pending_refunds": len(self.list(actor, cid, "refund", "PENDING")),
            "pending_returns": len(self.list(actor, cid, "sales_return", "PENDING")),
        }

    # ---- procurement -----------------------------------------------------------------------------------------------
    def procurement_budget_check(
        self, actor, cid, department, fiscal_year, amount_minor
    ):
        """PR010: is there budget left (owner budget less planned/procured spend) for a new requirement?"""
        self._read(actor, cid)
        self._pos(amount_minor, "amount_minor")
        b = self.list(
            actor,
            cid,
            "dept_budget_owner",
            None,
            {"department": department, "fiscal_year": fiscal_year},
        )
        if not b:
            raise NotFound("department budget")
        committed = sum(
            r["data"]["est_cost_minor"]
            for r in self.list(
                actor,
                cid,
                "procurement_plan",
                None,
                {"department": department, "fiscal_year": fiscal_year},
            )
            if r["status"] != "CANCELLED"
        )
        left = b[0]["data"]["budget_minor"] - committed
        return {
            "budget_minor": b[0]["data"]["budget_minor"],
            "committed_minor": committed,
            "available_minor": left,
            "requested_minor": amount_minor,
            "within_budget": amount_minor <= left,
        }

    def evaluate_rfq(self, actor, cid, rfq_id, w_price=50, w_delivery=25, w_quality=25):
        """PR012: rank submitted quotes (lowest price / fastest delivery / best quality score, weighted)."""
        self._read(actor, cid)
        self._load(cid, rfq_id, "rfq")
        if (
            w_price + w_delivery + w_quality != 100
            or min(w_price, w_delivery, w_quality) < 0
        ):
            raise ValidationFailed("weights must be non-negative and sum to 100")
        qs = [
            q["data"]
            for q in self.list(actor, cid, "rfq_quote", "SUBMITTED", {"rfq": rfq_id})
        ]
        if not qs:
            return []
        lo_p, lo_d = (
            min(q["price_minor"] for q in qs),
            min(q["delivery_days"] for q in qs),
        )
        rows = []
        for q in qs:
            s = (
                w_price * (lo_p / q["price_minor"] if q["price_minor"] else 1)
                + w_delivery * (lo_d / q["delivery_days"] if q["delivery_days"] else 1)
                + w_quality * q["quality_score"] / 5
            )
            rows.append(
                {
                    "supplier": q["supplier"],
                    "price_minor": q["price_minor"],
                    "delivery_days": q["delivery_days"],
                    "quality_score": q["quality_score"],
                    "score": round(s, 1),
                }
            )
        return sorted(rows, key=lambda x: (-x["score"], x["price_minor"]))

    def award_rfq(self, actor, cid, rfq_id, supplier_id):
        r = self._load(cid, rfq_id, "rfq")
        if r["status"] != "EVALUATING":
            raise Conflict("move the RFQ to EVALUATING before awarding")
        if not self.list(
            actor,
            cid,
            "rfq_quote",
            "SUBMITTED",
            {"rfq": rfq_id, "supplier": supplier_id},
        ):
            raise NotFound("quote from that supplier")
        self.transition(actor, cid, rfq_id, "AWARDED", _internal=True)
        rec = self._load(cid, rfq_id)
        with self.db.tx():
            self._save(
                actor,
                rec,
                {**rec["data"], "awarded_to": supplier_id},
                rec["status"],
                "awarded",
                "rfq.award",
            )

    def procurement_red_flags(self, actor, cid, from_date, to_date):
        """PR018: duplicate amounts per supplier, round-figure invoices and invoices just under an approval threshold."""
        self._read(actor, cid)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        docs = self.db.all(
            "SELECT id,party_id,amount_minor,number,date FROM sl_documents WHERE company_id=? AND ledger='AP' AND doc_type='INVOICE' AND date>=? AND date<=?",
            (cid, f, t),
        )
        seen, flags = {}, []
        limits = [
            r["data"]["min_minor"]
            for r in self.list(
                actor,
                cid,
                "approval_rule",
                "ACTIVE",
                {"document_type": "PURCHASE_ORDER"},
            )
            if r["data"]["min_minor"] > 0
        ]
        for d in docs:
            k = (d["party_id"], d["amount_minor"])
            if k in seen:
                flags.append(
                    {
                        "pattern": "DUPLICATE_INVOICE",
                        "document": d["id"],
                        "other": seen[k],
                    }
                )
            seen.setdefault(k, d["id"])
            if d["amount_minor"] >= 100_000 and d["amount_minor"] % 100_000 == 0:
                flags.append({"pattern": "ROUND_AMOUNT", "document": d["id"]})
            if any(0.9 * lim <= d["amount_minor"] < lim for lim in limits):
                flags.append(
                    {
                        "pattern": "SPLIT_ORDER",
                        "document": d["id"],
                        "detail": "just below an approval threshold",
                    }
                )
        return flags

    def procurement_analytics(self, actor, cid, from_date, to_date):
        """PR017 / BI004."""
        self._read(actor, cid)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        spend = self.db.all(
            "SELECT s.name supplier,COUNT(*) invoices,SUM(d.amount_minor) spend_minor FROM sl_documents d JOIN suppliers s ON s.id=d.party_id"
            " WHERE d.company_id=? AND d.ledger='AP' AND d.doc_type='INVOICE' AND d.date>=? AND d.date<=? GROUP BY s.id ORDER BY spend_minor DESC",
            (cid, f, t),
        )
        total = sum(x["spend_minor"] for x in spend)
        pos = {
            r["status"]: r["n"]
            for r in self.db.all(
                "SELECT status,COUNT(*) n FROM trade_documents WHERE company_id=? AND kind='PURCHASE_ORDER' GROUP BY status",
                (cid,),
            )
        }
        for x in spend:
            x["share_pct"] = round(100 * x["spend_minor"] / total, 1)
        return {
            "total_spend_minor": total,
            "by_supplier": spend,
            "purchase_orders_by_status": pos,
            "payables": self.sub.ageing(actor, cid, "AP", t)["totals"],
            "open_rfqs": len(self.list(actor, cid, "rfq", "OPEN")),
            "returns_pending": len(self.list(actor, cid, "purchase_return", "PENDING")),
            "red_flags": len(self.procurement_red_flags(actor, cid, f, t)),
        }

    # ---- warehouse -------------------------------------------------------------------------------------------------
    def write_off_damaged(self, actor, cid, record_id, date):
        """WH018: write damaged stock off through an inventory adjustment (posts to the ledger)."""
        r = self._load(cid, record_id, "damaged_goods")
        self._write(actor, cid)
        if actor.kind != "human" or actor.user_id == r["created_by"]:
            raise Forbidden(
                "segregation of duties: a different person must write stock off"
            )
        if r["status"] != "ASSESSED":
            raise Conflict("damage must be ASSESSED before write-off")
        d = r["data"]
        now_qty = self._stocked(d["product"])
        self.inv.count_stock(
            actor,
            cid,
            d["product"],
            max(0, now_qty - d["qty"]),
            _date(date, "date"),
            f"Damaged goods write-off: {d['cause']}",
        )
        self.transition(actor, cid, record_id, "WRITTEN_OFF", _internal=True)

    def stock_forecast(self, actor, cid, as_of, lookback_days=90):
        """WH015: average daily dispatch over the look-back window -> days of cover and projected stock-out date."""
        self._read(actor, cid)
        t = dt.date.fromisoformat(_date(as_of, "as_of"))
        if (
            isinstance(lookback_days, bool)
            or not isinstance(lookback_days, int)
            or lookback_days <= 0
        ):
            raise ValidationFailed("lookback_days must be positive")
        start = (t - dt.timedelta(days=lookback_days)).isoformat()
        out = []
        for p in self.db.all(
            "SELECT id,sku,name,stock_qty,reorder_level FROM products WHERE company_id=? AND kind='PRODUCT' ORDER BY sku",
            (cid,),
        ):
            used = -self.db.one(
                "SELECT COALESCE(SUM(qty_delta),0) q FROM stock_movements WHERE product_id=? AND kind='DISPATCH' AND date>? AND date<=?",
                (p["id"], start, t.isoformat()),
            )["q"]
            daily = used / lookback_days
            cover = round(p["stock_qty"] / daily, 1) if daily else None
            out.append(
                {
                    "product": p["id"],
                    "sku": p["sku"],
                    "stock_qty": p["stock_qty"],
                    "avg_daily_out": round(daily, 3),
                    "days_of_cover": cover,
                    "stock_out_date": (t + dt.timedelta(days=int(cover))).isoformat()
                    if cover is not None
                    else None,
                    "reorder_now": bool(daily) and cover is not None and cover <= 14,
                }
            )
        return out

    def obsolete_stock_report(self, actor, cid, as_of, idle_days=180):
        """WH019: stock with no dispatch for `idle_days`, with a suggested provision (25% >= idle_days, 50% >= 2x)."""
        self._read(actor, cid)
        t = dt.date.fromisoformat(_date(as_of, "as_of"))
        rows = []
        for p in self.db.all(
            "SELECT id,sku,name,stock_qty,stock_value_minor FROM products WHERE company_id=? AND kind='PRODUCT' AND stock_qty>0 ORDER BY sku",
            (cid,),
        ):
            last = self.db.one(
                "SELECT MAX(date) d FROM stock_movements WHERE product_id=? AND kind='DISPATCH' AND date<=?",
                (p["id"], t.isoformat()),
            )["d"]
            first = self.db.one(
                "SELECT MIN(date) d FROM stock_movements WHERE product_id=?", (p["id"],)
            )["d"]
            ref = last or first
            idle = (t - dt.date.fromisoformat(ref)).days if ref else None
            if idle is not None and idle >= idle_days:
                pct = 50 if idle >= 2 * idle_days else 25
                rows.append(
                    {
                        "product": p["id"],
                        "sku": p["sku"],
                        "qty": p["stock_qty"],
                        "value_minor": p["stock_value_minor"],
                        "idle_days": idle,
                        "suggested_provision_pct": pct,
                        "suggested_provision_minor": p["stock_value_minor"]
                        * pct
                        // 100,
                    }
                )
        return {
            "as_of": t.isoformat(),
            "items": rows,
            "total_provision_minor": sum(r["suggested_provision_minor"] for r in rows),
        }

    def warehouse_analytics(self, actor, cid, as_of):
        """WH020 / BI005."""
        self._read(actor, cid)
        val = self.inv.valuation(actor, cid)
        c = lambda kind, st: len(self.list(actor, cid, kind, st))
        dv = [
            r
            for r in self.list(actor, cid, "delivery")
            if r["status"] in ("DELIVERED", "FAILED")
        ]
        ok = sum(
            1
            for r in dv
            if r["status"] == "DELIVERED"
            and r["data"]["delivered_on"] <= r["data"]["scheduled_date"]
        )
        return {
            "stock_value_minor": val["total_value_minor"],
            "below_reorder": len(self.inv.reorder_report(actor, cid)),
            "transfers_in_transit": c("stock_transfer", "IN_TRANSIT"),
            "open_picks": c("pick_list", "OPEN"),
            "dispatches_planned": c("dispatch", "PLANNED"),
            "deliveries_out": c("delivery", "OUT_FOR_DELIVERY"),
            "delivery_success_pct": round(
                100 * sum(1 for r in dv if r["status"] == "DELIVERED") / len(dv), 1
            )
            if dv
            else None,
            "on_time_delivery_pct": round(100 * ok / len(dv), 1) if dv else None,
            "damaged_units": sum(
                r["data"]["qty"] for r in self.list(actor, cid, "damaged_goods")
            ),
            "obsolete_provision_minor": self.obsolete_stock_report(actor, cid, as_of)[
                "total_provision_minor"
            ],
        }

    # ---- enterprise operations -------------------------------------------------------------------------------------
    def evaluate_rules(self, actor, cid, subject, values):
        """EO013: run every ACTIVE business rule for a subject against a dict of values."""
        self._read(actor, cid)
        if not isinstance(values, dict):
            raise ValidationFailed("values must be an object")
        hits = []
        for r in self.list(actor, cid, "business_rule", "ACTIVE", {"subject": subject}):
            d, v = r["data"], values.get(r["data"]["field"])
            if (
                isinstance(v, (int, float))
                and not isinstance(v, bool)
                and OPS[d["operator"]](v, d["threshold"])
            ):
                hits.append(
                    {
                        "rule": r["id"],
                        "name": d["name"],
                        "action": d["action"],
                        "message": d.get("message"),
                    }
                )
        return {
            "allowed": not any(h["action"] == "BLOCK" for h in hits),
            "needs_approval": any(h["action"] == "REQUIRE_APPROVAL" for h in hits),
            "triggered": hits,
        }

    def advance_workflow(self, actor, cid, instance_id, note=None):
        """EO014: move a running workflow instance to its next stage; completes after the last one."""
        self._write(actor, cid)
        r = self._load(cid, instance_id, "workflow_instance")
        if r["status"] != "RUNNING":
            raise Conflict("workflow is not running")
        stages = self._load(cid, r["data"]["definition"])["data"]["stages"]
        i = r["data"]["stage_index"]
        log = r["data"]["stage_log"] + [
            {"stage": stages[i], "by": actor.user_id, "note": note}
        ]
        with self.db.tx():
            if i + 1 >= len(stages):
                self._save(
                    actor,
                    r,
                    {**r["data"], "stage_log": log},
                    "RUNNING",
                    "final stage done",
                    "workflow_instance.advance",
                )
                self.transition(actor, cid, instance_id, "COMPLETED", _internal=True)
            else:
                self._save(
                    actor,
                    r,
                    {
                        **r["data"],
                        "stage_index": i + 1,
                        "stage": stages[i + 1],
                        "stage_log": log,
                    },
                    "RUNNING",
                    f"-> {stages[i + 1]}",
                    "workflow_instance.advance",
                )

    def run_escalations(self, actor, cid, as_of):
        """EO015: raise an escalation for every open task / service request / complaint older than a rule's threshold (once per rule+record)."""
        self._write(actor, cid)
        now = dt.datetime.fromisoformat(as_of)
        src = {
            "TASK": ("task", ("OPEN", "IN_PROGRESS")),
            "SERVICE_REQUEST": ("service_request", ("OPEN", "IN_PROGRESS")),
            "COMPLAINT": ("complaint", ("RECEIVED", "INVESTIGATING")),
            "ACTION_ITEM": ("action_item", ("OPEN",)),
        }
        made = []
        for rule in self.list(actor, cid, "escalation_rule", "ACTIVE"):
            kind, sts = src[rule["data"]["subject"]]
            for rec in self.list(actor, cid, kind):
                age = (
                    now
                    - dt.datetime.fromisoformat(rec["created_at"]).replace(tzinfo=None)
                ).total_seconds() / 3600
                if (
                    rec["status"] in sts
                    and age >= rule["data"]["after_hours"]
                    and not self.db.one(
                        "SELECT 1 FROM ent_records WHERE company_id=? AND kind='escalation' AND ref=?",
                        (cid, f"{rule['id']}|{rec['id']}"),
                    )
                ):
                    made.append(
                        self._insert(
                            actor,
                            cid,
                            "escalation",
                            {
                                "rule": rule["id"],
                                "record": rec["id"],
                                "escalated_to": rule["data"]["escalate_to"],
                                "detail": f"{kind} open {int(age)}h",
                            },
                        )
                    )
        return made

    # ---- accounting controls / schedules ---------------------------------------------------------------------------
    def control_summary(self, actor, cid):
        """AC130: controls with their latest test result, and coverage by category."""
        self._read(actor, cid)
        latest = {}
        for t in self.list(actor, cid, "control_test"):
            latest[t["data"]["control"]] = t["data"]
        rows, cats = [], {}
        for c in self.list(actor, cid, "internal_control", "ACTIVE"):
            res = latest.get(c["id"], {}).get("result", "NOT_TESTED")
            rows.append(
                {
                    "control": c["id"],
                    "code": c["data"]["code"],
                    "category": c["data"]["category"],
                    "latest_result": res,
                }
            )
            b = cats.setdefault(
                c["data"]["category"], {"controls": 0, "deficient": 0, "untested": 0}
            )
            b["controls"] += 1
            b["deficient"] += res == "DEFICIENT"
            b["untested"] += res == "NOT_TESTED"
        return {"controls": rows, "by_category": cats}

    def check_authorization(
        self, actor, cid, document_type, amount_minor, approver_role
    ):
        """AC132: does this role satisfy the approval matrix for the document and amount?"""
        req = self.approver_for(actor, cid, document_type, amount_minor)
        return {
            "required_role": req["approver_role"] if req else None,
            "authorised": req is None or req["approver_role"] == approver_role,
            "rule": req["rule_id"] if req else None,
        }

    def documentation_check(self, actor, cid, from_date, to_date, min_description=8):
        """AC133: journals with a thin description, or manual journals with no source reference."""
        self.acct._co(actor, cid)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        out = []
        for j in self.db.all(
            "SELECT id,number,description,source_type,source_ref FROM journals WHERE company_id=? AND date>=? AND date<=? ORDER BY number",
            (cid, f, t),
        ):
            issues = []
            if len(j["description"].strip()) < min_description:
                issues.append("description too short")
            if j["source_type"] == "MANUAL" and not j["source_ref"]:
                issues.append("manual journal without a source reference")
            if issues:
                out.append(
                    {"journal": j["id"], "number": j["number"], "issues": issues}
                )
        return out

    def run_fs_review_checks(self, actor, cid, from_date, to_date):
        """AC103: automatic checks a reviewer starts from."""
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        tb = self.acct.trial_balance(actor, cid, t)
        bs = self.acct.balance_sheet(actor, cid, t)
        pl = self.acct.profit_and_loss(actor, cid, f, t)
        chk = [
            {"item": "Trial balance balances", "ok": tb["balanced"]},
            {"item": "Balance sheet balances", "ok": bs["balanced"]},
            {
                "item": "Profit and loss has activity",
                "ok": pl["total_revenue_minor"] + pl["total_expenses_minor"] > 0,
            },
            {
                "item": "Receivables subledger agrees to control",
                "ok": self._safe_recon("AR", actor, cid),
            },
            {
                "item": "Payables subledger agrees to control",
                "ok": self._safe_recon("AP", actor, cid),
            },
        ]
        return {"checks": chk, "all_ok": all(c["ok"] for c in chk)}

    def _safe_recon(self, ledger, actor, cid):
        try:
            return self.sub.reconcile_to_control(actor, cid, ledger)["reconciled"]
        except NotFound:
            return True

    def gl_reconciliation(self, actor, cid):
        """AX014: subledgers and stock against their control accounts, plus trial-balance equality."""
        self.acct._co(actor, cid)
        out = {}
        for k, ledger in (("receivables", "AR"), ("payables", "AP")):
            try:
                out[k] = self.sub.reconcile_to_control(actor, cid, ledger)
            except NotFound:
                out[k] = None
        v = self.inv.valuation(actor, cid)
        out["inventory"] = {
            "total_value_minor": v["total_value_minor"],
            "ledger_balance_minor": v["ledger_balance_minor"],
            "reconciled": v["reconciled"],
        }
        out["trial_balance_balanced"] = self.acct.trial_balance(actor, cid)["balanced"]
        out["all_reconciled"] = out["trial_balance_balanced"] and all(
            x is None or x["reconciled"]
            for x in (out["receivables"], out["payables"], out["inventory"])
        )
        return out

    def supporting_schedules(self, actor, cid, as_at):
        """AC102: the schedules that support the balance sheet."""
        t = _date(as_at, "as_at")
        return {
            "as_at": t,
            "receivables_ageing": self.sub.ageing(actor, cid, "AR", t),
            "payables_ageing": self.sub.ageing(actor, cid, "AP", t),
            "inventory": self.inv.valuation(actor, cid),
            "trial_balance": self.acct.trial_balance(actor, cid, t),
        }

    def expected_credit_loss(self, actor, cid, as_at, rates=None):
        """AC034: allowance for doubtful debts from the receivables ageing, plus write-off candidates (90+ days)."""
        rates = {**ECL, **(rates or {})}
        if any(
            not isinstance(v, (int, float)) or isinstance(v, bool) or not 0 <= v <= 100
            for v in rates.values()
        ):
            raise ValidationFailed("rates must be percentages 0-100")
        ag = self.sub.ageing(actor, cid, "AR", as_at)
        rows, total = [], 0
        for r in ag["rows"]:
            a = sum(int(r[b] * rates[b] / 100) for b in rates)
            total += a
            rows.append(
                {
                    "customer": r["party_id"],
                    "name": r["party"],
                    "allowance_minor": a,
                    "write_off_candidate": r["d90_plus"] > 0,
                    "d90_plus_minor": r["d90_plus"],
                }
            )
        return {
            "as_at": ag["as_at"],
            "rates_pct": rates,
            "rows": rows,
            "total_allowance_minor": total,
        }

    # ---- BI ----------------------------------------------------------------------------------------------------------
    def dashboard(self, actor, cid, name, today):
        """BI001-BI006: one entry point for the six operational dashboards."""
        t = _date(today, "today")
        ys = t[:4] + "-01-01"
        if name == "ENTERPRISE":
            return self.management_dashboard(actor, cid, t)
        if name == "FINANCIAL":
            pl = self.acct.profit_and_loss(actor, cid, ys, t)
            return {
                "revenue_minor": pl["total_revenue_minor"],
                "expenses_minor": pl["total_expenses_minor"],
                "net_profit_minor": pl["net_profit_minor"],
                "receivables": self.sub.ageing(actor, cid, "AR", t)["totals"],
                "payables": self.sub.ageing(actor, cid, "AP", t)["totals"],
                "trial_balance_balanced": self.acct.trial_balance(actor, cid, t)[
                    "balanced"
                ],
            }
        if name == "SALES":
            return self.sales_dashboard(actor, cid, ys, t)
        if name == "PROCUREMENT":
            return self.procurement_analytics(actor, cid, ys, t)
        if name == "INVENTORY":
            return self.warehouse_analytics(actor, cid, t)
        if name == "HR":
            return self.workforce_analytics(actor, cid)
        raise ValidationFailed("unknown dashboard")

    def run_saved_report(self, actor, cid, report_id, today):
        """BI019: run a saved report definition (optionally trimmed to chosen sections)."""
        r = self.get(actor, cid, report_id)
        if r["kind"] != "saved_report":
            raise NotFound("saved report")
        out = self.dashboard(actor, cid, r["data"]["source"], today)
        keep = r["data"].get("sections")
        return {k: v for k, v in out.items() if not keep or k in keep}

    def run_due_reports(self, actor, cid, as_of):
        """BI020: run every ACTIVE schedule that is due and roll it forward."""
        self._write(actor, cid)
        t = dt.date.fromisoformat(_date(as_of, "as_of"))
        out = []
        for s in self.list(actor, cid, "report_schedule", "ACTIVE"):
            d = s["data"]
            if d["next_run"] <= t.isoformat():
                out.append(
                    {
                        "schedule": s["id"],
                        "recipients": d.get("recipients", []),
                        "result": self.run_saved_report(
                            actor, cid, d["report"], t.isoformat()
                        ),
                    }
                )
                nxt = dt.date.fromisoformat(d["next_run"])
                nxt = (
                    nxt + dt.timedelta(days=1 if d["frequency"] == "DAILY" else 7)
                    if d["frequency"] != "MONTHLY"
                    else _add_months(nxt, 1)
                )
                rec = self._load(cid, s["id"])
                with self.db.tx():
                    self._save(
                        actor,
                        rec,
                        {**rec["data"], "next_run": nxt.isoformat()},
                        rec["status"],
                        "ran",
                        "report_schedule.ran",
                    )
        return out
