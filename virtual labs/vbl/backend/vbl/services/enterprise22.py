"""Batch 22: turns register-only workflows into real ones. Statuses that move money or stock are reachable only through
the operations below, which post through the subledger / inventory services in the same transaction as the status change.
Also enforces business rules, the approval matrix and procurement budgets where batch 20/21 only exposed queries."""

import datetime as dt
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from .accounting import _date
from .enterprise import _weekdays
from .enterprise21 import Enterprise21
from .inventory import COGS


class Enterprise22(Enterprise21):
    def _on_dispatch_items(self, actor, cid, rid, d, date):
        pass  # traceability hooks, overridden in Enterprise23

    def _after_return(self, actor, cid, r, condition):
        pass

    # ---- helpers ---------------------------------------------------------------------------------------------
    def _human_writer(self, actor, cid):
        self.acct._co(actor, cid, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger or move stock")

    def _in_status(self, cid, rid, kind, status):
        r = self._load(cid, rid, kind)
        if r["status"] != status:
            raise Conflict(f"{kind} must be {status} (currently {r['status']})")
        return r

    def _finish(self, actor, cid, rid, to, date, extra, note):
        """Status change through the guarded path, then merge posting references into the record."""
        self.transition(actor, cid, rid, to, effective_date=date, _internal=True)
        rec = self._load(cid, rid)
        self._save(
            actor,
            rec,
            {**rec["data"], **extra},
            rec["status"],
            note,
            f"{rec['kind']}.posted",
        )

    # ---- rule / matrix / budget enforcement (EO010, EO013, PR010) --------------------------------------------
    def _enforce(self, actor, cid, subject, values):
        res = self.evaluate_rules(actor, cid, subject, values)
        blocked = [h for h in res["triggered"] if h["action"] == "BLOCK"]
        if blocked:
            raise Conflict(
                "blocked by business rule: "
                + "; ".join(h["message"] or h["name"] for h in blocked)
            )
        return res

    def _v_discount_request(self, actor, cid, d, cur):
        self._enforce(actor, cid, "DISCOUNT", {"discount_pct": d["discount_pct"]})

    def _v_expense_claim(self, actor, cid, d, cur):
        super()._v_expense_claim(actor, cid, d, cur)
        self._enforce(actor, cid, "EXPENSE", {"amount_minor": d["amount_minor"]})

    def _v_leave_request(self, actor, cid, d, cur):
        super()._v_leave_request(actor, cid, d, cur)
        a, b = (
            dt.date.fromisoformat(d["start_date"]),
            dt.date.fromisoformat(d["end_date"]),
        )
        self._enforce(actor, cid, "LEAVE", {"days": _weekdays(a, b)})

    def _matrix_gate(self, actor, cid, document_type, amount):
        req = (
            self.approver_for(actor, cid, document_type, amount)
            if isinstance(amount, int)
            else None
        )
        if req and req["approver_role"] != actor.role:
            raise Forbidden(
                f"approval matrix requires the {req['approver_role']} role for this amount"
            )

    def _t_expense_claim(self, actor, cid, r, to, reason):
        if to == "APPROVED":
            self._matrix_gate(actor, cid, "EXPENSE_CLAIM", r["data"]["amount_minor"])

    def _t_discount_request(self, actor, cid, r, to, reason):
        if to == "APPROVED":
            self._matrix_gate(actor, cid, "DISCOUNT", r["data"].get("amount_minor"))

    def _v_procurement_plan(self, actor, cid, d, cur):
        if not d.get("department"):
            return
        b = self.list(
            actor,
            cid,
            "dept_budget_owner",
            None,
            {"department": d["department"], "fiscal_year": d["fiscal_year"]},
        )
        if not b:
            return
        others = sum(
            r["data"]["est_cost_minor"]
            for r in self.list(
                actor,
                cid,
                "procurement_plan",
                None,
                {"department": d["department"], "fiscal_year": d["fiscal_year"]},
            )
            if r["status"] != "CANCELLED" and not (cur and r["id"] == cur["id"])
        )
        if others + d["est_cost_minor"] > b[0]["data"]["budget_minor"]:
            raise Conflict(
                f"plan exceeds the department budget ({b[0]['data']['budget_minor'] - others} left for the year)"
            )

    # ---- payroll approval chain (HR019) ------------------------------------------------------------------------------
    payroll = None  # set by the container

    def _d_payroll_approval(self, cid, d):
        run = self.db.one(
            "SELECT id,period_start,period_end,status FROM payroll_runs WHERE id=? AND company_id=?",
            (d["run"], cid),
        )
        if not run:
            raise NotFound("payroll run")
        if run["status"] != "DRAFT":
            raise Conflict("only DRAFT payroll runs go through approval")
        t = self.db.one(
            "SELECT COUNT(*) n,COALESCE(SUM(gross_minor),0) g,COALESCE(SUM(net_minor),0) nt FROM payroll_lines WHERE run_id=?",
            (run["id"],),
        )
        if t["g"] == 0:
            raise ValidationFailed("payroll run has no pay to approve")
        return {
            "period": f"{run['period_start']}..{run['period_end']}",
            "gross_minor": t["g"],
            "net_minor": t["nt"],
            "headcount": t["n"],
        }

    def _unchanged(self, cid, r):
        cur = self._d_payroll_approval(
            cid, r["data"]
        )  # payroll changed since preparation -> must be re-prepared
        if (
            cur["gross_minor"] != r["data"]["gross_minor"]
            or cur["net_minor"] != r["data"]["net_minor"]
        ):
            raise Conflict(
                "the payroll run changed after this approval was prepared; reject it and prepare a new one"
            )

    def _t_payroll_approval(self, actor, cid, r, to, reason):
        if to == "REVIEWED":
            self._unchanged(cid, r)

    def approve_payroll_run(self, actor, cid, rid, date):
        """Final approval by a third person (not preparer, not reviewer) posts the payroll journal through the payroll service."""
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "payroll_approval", "REVIEWED")
        reviewer = next(
            (
                h["changed_by"]
                for h in reversed(self.history(actor, cid, rid)["revisions"])
                if h["status"] == "REVIEWED"
            ),
            None,
        )
        if actor.user_id == reviewer:
            raise Forbidden(
                "segregation of duties: the reviewer cannot give final approval"
            )
        self._unchanged(cid, r)
        with self.db.tx():
            self.payroll.approve_payroll(actor, cid, r["data"]["run"], date)
            self._finish(actor, cid, rid, "APPROVED", date, {}, "payroll posted")

    # ---- sales returns / refunds (SL019, SL020) ------------------------------------------------------------------
    def receive_return(self, actor, cid, rid, date, condition):
        """Goods come back: RESALEABLE stock is restocked at current cost; the customer gets a credit note at list price."""
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "sales_return", "APPROVED")
        if condition not in ("RESALEABLE", "DAMAGED"):
            raise ValidationFailed("condition must be RESALEABLE or DAMAGED")
        d, date = r["data"], _date(date, "date")
        p = self.db.one(
            "SELECT sku,price_minor,cost_minor FROM products WHERE id=? AND company_id=?",
            (d["product"], cid),
        )
        with self.db.tx():
            if condition == "RESALEABLE":
                self.inv._move(
                    actor,
                    cid,
                    date,
                    "IN",
                    [
                        {
                            "product_id": d["product"],
                            "qty": d["qty"],
                            "kind": "ADJUSTMENT",
                            "value_minor": p["cost_minor"] * d["qty"],
                        }
                    ],
                    COGS,
                    f"Sales return restock {p['sku']}",
                    source_doc_id=rid,
                )
            self._after_return(actor, cid, r, condition)
            cn = self.sub.customer_credit_note(
                actor,
                cid,
                d["customer"],
                date,
                p["price_minor"] * d["qty"],
                reference=f"RET-{rid[:8]}",
            )
            self._finish(
                actor,
                cid,
                rid,
                "RECEIVED",
                date,
                {
                    "condition": condition,
                    "credit_note": cn,
                    "restocked": condition == "RESALEABLE",
                },
                "goods received",
            )
        return cn

    def pay_refund(self, actor, cid, rid, date, bank_account="1000"):
        """Pays an APPROVED refund out of the bank; posts Dr receivable / Cr bank and settles the linked return's credit note."""
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "refund", "APPROVED")
        d, cn = r["data"], None
        if d.get("return_ref"):
            ret = self._load(cid, d["return_ref"])
            if ret["status"] != "RECEIVED":
                raise Conflict("the linked sales return has not been received yet")
            cn = ret["data"].get("credit_note")
        with self.db.tx():
            doc = self.sub.customer_refund(
                actor,
                cid,
                d["customer"],
                date,
                d["amount_minor"],
                bank_account,
                cn,
                reference=f"REF-{rid[:8]}",
            )
            self._finish(
                actor, cid, rid, "PAID", date, {"refund_document": doc}, "refund paid"
            )
        return doc

    # ---- purchase returns (PR016) --------------------------------------------------------------------------------
    def ship_back(self, actor, cid, rid, date):
        """Goods leave for the supplier at average cost; the supplier's payable is debited by the same value."""
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "purchase_return", "APPROVED")
        d, date = r["data"], _date(date, "date")
        with self.db.tx():
            _, mv = self.inv._move(
                actor,
                cid,
                date,
                "OUT",
                [{"product_id": d["product"], "qty": d["qty"], "kind": "ADJUSTMENT"}],
                COGS,
                "Purchase return to supplier",
                source_doc_id=rid,
            )
            value = -mv[0][2]
            dn = (
                self.sub.supplier_debit_note(
                    actor,
                    cid,
                    d["supplier"],
                    date,
                    value,
                    "5000",
                    reference=f"PRET-{rid[:8]}",
                )
                if value > 0
                else None
            )
            self._finish(
                actor,
                cid,
                rid,
                "SHIPPED_BACK",
                date,
                {"debit_note": dn, "value_minor": value},
                "shipped back",
            )
        return dn

    # ---- bad debts (AC034) -----------------------------------------------------------------------------------------
    def approve_write_off(self, actor, cid, rid, date, expense_account="6700"):
        """Approval (different person) posts Dr bad-debt expense / Cr receivable through a credit note on the customer."""
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "bad_debt_writeoff", "PENDING")
        d = r["data"]
        if actor.user_id == r["created_by"]:
            raise Forbidden("segregation of duties: a different person must approve")
        if not self.db.one(
            "SELECT 1 FROM accounts WHERE company_id=? AND code=?",
            (cid, expense_account),
        ):
            if expense_account != "6700":
                raise NotFound("expense account")
            self.acct.create_account(actor, cid, "6700", "Bad Debts", "EXPENSE")
        with self.db.tx():
            cn = self.sub.customer_credit_note(
                actor,
                cid,
                d["customer"],
                date,
                d["amount_minor"],
                expense_account,
                reference=f"WO-{rid[:8]}",
            )
            self._finish(
                actor, cid, rid, "APPROVED", date, {"credit_note": cn}, "written off"
            )
        return cn

    # ---- warehouse stock, transfers, dispatch (WH008, WH009, WH014) ----------------------------------------------
    def _wh(self, cid, wid):
        return self._load(cid, wid, "warehouse")

    def _wh_qty(self, wid, pid):
        r = self.db.one(
            "SELECT qty FROM wh_stock WHERE warehouse_id=? AND product_id=?", (wid, pid)
        )
        return r["qty"] if r else 0

    def _wh_add(self, cid, wid, pid, delta):
        if self._wh_qty(wid, pid) + delta < 0:
            raise Conflict("warehouse does not hold that quantity")
        self.db.run(
            "INSERT INTO wh_stock(company_id,warehouse_id,product_id,qty) VALUES(?,?,?,?) ON CONFLICT(warehouse_id,product_id) DO UPDATE SET qty=qty+?",
            (cid, wid, pid, max(delta, 0), delta),
        )

    def _unplaced(self, actor, cid, pid):
        placed = self.db.one(
            "SELECT COALESCE(SUM(qty),0) q FROM wh_stock WHERE company_id=? AND product_id=?",
            (cid, pid),
        )["q"]
        moving = sum(
            r["data"]["qty"]
            for r in self.list(
                actor, cid, "stock_transfer", "IN_TRANSIT", {"product": pid}
            )
        )
        return self._stocked(pid) - placed - moving

    def place_stock(self, actor, cid, warehouse_id, product_id, qty):
        """Assigns company stock that has no warehouse yet to a warehouse."""
        self._human_writer(actor, cid)
        self._pos(qty)
        self._wh(cid, warehouse_id)
        if qty > self._unplaced(actor, cid, product_id):
            raise Conflict(
                f"only {self._unplaced(actor, cid, product_id)} units are not yet placed in a warehouse"
            )
        with self.db.tx():
            self._wh_add(cid, warehouse_id, product_id, qty)

    def warehouse_stock(self, actor, cid, warehouse_id=None):
        self._read(actor, cid)
        q = (
            "SELECT warehouse_id,product_id,qty FROM wh_stock WHERE company_id=? AND qty>0"
            + (" AND warehouse_id=?" if warehouse_id else "")
        )
        return self.db.all(q, (cid,) + ((warehouse_id,) if warehouse_id else ()))

    def send_transfer(self, actor, cid, rid):
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "stock_transfer", "REQUESTED")
        d = r["data"]
        with self.db.tx():
            self._wh_add(cid, d["from_warehouse"], d["product"], -d["qty"])
            self.transition(actor, cid, rid, "IN_TRANSIT", _internal=True)

    def receive_transfer(self, actor, cid, rid):
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "stock_transfer", "IN_TRANSIT")
        d = r["data"]
        with self.db.tx():
            self._wh_add(cid, d["to_warehouse"], d["product"], d["qty"])
            self.transition(actor, cid, rid, "RECEIVED", _internal=True)

    def _v_stock_transfer(self, actor, cid, d, cur):
        super()._v_stock_transfer(actor, cid, d, cur)
        if not cur and d["qty"] > self._wh_qty(d["from_warehouse"], d["product"]):
            raise Conflict(
                "source warehouse does not hold that quantity; place stock there first"
            )

    def dispatch_goods(self, actor, cid, rid, date):
        """Ships a PLANNED dispatch that is picked and packed: issues stock at cost (unless a delivery note already did) and consumes its allocations."""
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "dispatch", "PLANNED")
        d, date = r["data"], _date(date, "date")
        if d.get("trade_doc") and not self.db.one(
            "SELECT 1 FROM trade_documents WHERE id=? AND company_id=? AND kind='DELIVERY_NOTE'",
            (d["trade_doc"], cid),
        ):
            raise NotFound("delivery note")
        with self.db.tx():
            self.transition(
                actor, cid, rid, "DISPATCHED", effective_date=date, _internal=True
            )  # pick/pack gate runs in the hook
            if d.get("warehouse"):
                for i in d["items"]:
                    self._wh_add(cid, d["warehouse"], i["product"], -i["qty"])
            if not d.get("trade_doc"):
                self.inv._move(
                    actor,
                    cid,
                    date,
                    "OUT",
                    [
                        {
                            "product_id": i["product"],
                            "qty": i["qty"],
                            "kind": "DISPATCH",
                        }
                        for i in d["items"]
                    ],
                    COGS,
                    f"Dispatch {d['reference']}",
                    source_doc_id=rid,
                )
            self._on_dispatch_items(actor, cid, rid, d, date)
            for a in self.list(
                actor, cid, "stock_allocation", "ACTIVE", {"dispatch": rid}
            ):
                self.transition(actor, cid, a["id"], "CONSUMED", _internal=True)
