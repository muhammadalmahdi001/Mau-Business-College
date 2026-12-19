"""Order-to-cash and procure-to-pay (BM011-BM013, BM020-BM024, PR008, AC015) with full traceability.
Sales:    quotation -> sales order -> delivery note (stock out, COGS) -> invoice (AR subledger) -> receipt
Purchase: requisition -> approval -> purchase order -> goods receipt (stock in, GRNI) -> three-way-matched supplier invoice -> payment"""

import datetime
import random
from ..audit import record
from ..db import new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require
from .accounting import _date
from .inventory import COGS, GRNI

PREFIX = {
    "QUOTATION": "QT",
    "SALES_ORDER": "SO",
    "DELIVERY_NOTE": "DEL",
    "REQUISITION": "REQ",
    "PURCHASE_ORDER": "PO",
    "GOODS_RECEIPT": "GRN",
}


class TradeService:
    def __init__(self, db, accounting, subledger, inventory, tax=None):
        self.db, self.acct, self.sl, self.inv, self.tax = (
            db,
            accounting,
            subledger,
            inventory,
            tax,
        )
        self.po_guards = []  # callables(actor, company_id, supplier_id, date); raise to refuse a purchase order

    # ---- helpers ---------------------------------------------------------------------------------------------
    def _check_lines(self, company_id, lines, priced=True, sales=False):
        if not isinstance(lines, list) or not lines:
            raise ValidationFailed("at least one line is required")
        out, seen = [], set()
        for i, ln in enumerate(lines, 1):
            pid, q = (ln or {}).get("product_id"), (ln or {}).get("qty")
            if isinstance(q, bool) or not isinstance(q, int) or q <= 0:
                raise ValidationFailed(f"line {i}: quantity must be a positive integer")
            p = self.db.one(
                "SELECT * FROM products WHERE id=? AND company_id=?", (pid, company_id)
            )
            if not p:
                raise NotFound(f"line {i}: product")
            if pid in seen:
                raise ValidationFailed(f"line {i}: product listed twice")
            seen.add(pid)
            unit = ln.get("unit_minor")
            if unit is None and sales:
                unit = p["price_minor"]
            if priced and (
                isinstance(unit, bool) or not isinstance(unit, int) or unit < 0
            ):
                raise ValidationFailed(
                    f"line {i}: unit price must be a non-negative integer"
                )
            out.append(
                {
                    "product_id": pid,
                    "qty": q,
                    "unit_minor": unit if priced else 0,
                    "kind": p["kind"],
                }
            )
        return out

    def _new_doc(
        self,
        actor,
        company_id,
        kind,
        date,
        lines,
        party_id=None,
        status="OPEN",
        parent_id=None,
        valid_until=None,
        note=None,
        requested_by=None,
    ):
        n = self.db.one(
            "SELECT COUNT(*)+1 n FROM trade_documents WHERE company_id=? AND kind=?",
            (company_id, kind),
        )["n"]
        number = f"{PREFIX[kind]}-{n:05d}"
        did = self.db.insert(
            "trade_documents",
            institution_id=actor.institution_id,
            company_id=company_id,
            kind=kind,
            number=number,
            party_id=party_id,
            date=date,
            status=status,
            parent_id=parent_id,
            valid_until=valid_until,
            note=note,
            requested_by=requested_by,
            created_by=actor.user_id,
            created_at=now(),
        )
        for i, ln in enumerate(lines, 1):
            self.db.insert(
                "trade_lines",
                doc_id=did,
                line_no=i,
                product_id=ln["product_id"],
                qty=ln["qty"],
                unit_minor=ln["unit_minor"],
            )
        record(
            self.db,
            actor,
            f"trade.{kind.lower()}.create",
            "trade_document",
            did,
            {"number": number, "party": party_id, "parent": parent_id},
        )
        return did

    def _doc(self, company_id, doc_id, kind=None, status=None):
        d = self.db.one(
            "SELECT * FROM trade_documents WHERE id=? AND company_id=?",
            (doc_id, company_id),
        )
        if not d or (kind and d["kind"] != kind):
            raise NotFound(kind.lower().replace("_", " ") if kind else "document")
        if status and d["status"] not in status:
            raise Conflict(
                f"{d['number']} is {d['status']}; expected {' or '.join(status)}"
            )
        return d

    def _lines(self, doc_id):
        return self.db.all(
            "SELECT l.*, p.sku, p.name FROM trade_lines l JOIN products p ON p.id=l.product_id WHERE l.doc_id=? ORDER BY line_no",
            (doc_id,),
        )

    def _qty_by_product(self, sql, args):
        return {r["product_id"]: r["q"] for r in self.db.all(sql, args)}

    def _remaining(self, parent_id, child_kind):
        """Ordered qty minus qty on non-cancelled child documents, per product."""
        ordered = self._qty_by_product(
            "SELECT product_id, SUM(qty) q FROM trade_lines WHERE doc_id=? GROUP BY product_id",
            (parent_id,),
        )
        done = self._qty_by_product(
            "SELECT l.product_id, SUM(l.qty) q FROM trade_lines l JOIN trade_documents d ON d.id=l.doc_id WHERE d.parent_id=? AND d.kind=? GROUP BY l.product_id",
            (parent_id, child_kind),
        )
        return {p: q - done.get(p, 0) for p, q in ordered.items()}

    def get(self, actor, company_id, doc_id):
        self.acct._co(actor, company_id)
        d = self._doc(company_id, doc_id)
        d["lines"] = self._lines(doc_id)
        d["total_minor"] = sum(l["qty"] * l["unit_minor"] for l in d["lines"])
        return d

    def list_documents(self, actor, company_id, kind):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT * FROM trade_documents WHERE company_id=? AND kind=? ORDER BY number",
            (company_id, kind),
        )

    # ================= SALES =================
    def create_quotation(
        self, actor, company_id, customer_id, date, lines, valid_days=30
    ):
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM customers WHERE id=? AND company_id=?",
                (customer_id, company_id),
            ):
                raise NotFound("customer")
            ls = self._check_lines(company_id, lines, sales=True)
            return self._new_doc(
                actor,
                company_id,
                "QUOTATION",
                d,
                ls,
                customer_id,
                valid_until=(
                    datetime.date.fromisoformat(d)
                    + datetime.timedelta(days=int(valid_days))
                ).isoformat(),
            )

    def convert_quotation(self, actor, company_id, quotation_id, date):
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        with self.db.tx():
            q = self._doc(company_id, quotation_id, "QUOTATION", ("OPEN",))
            if d > q["valid_until"]:
                raise ValidationFailed(
                    f"quotation {q['number']} expired on {q['valid_until']}"
                )
            ls = [
                {
                    "product_id": l["product_id"],
                    "qty": l["qty"],
                    "unit_minor": l["unit_minor"],
                }
                for l in self._lines(quotation_id)
            ]
            so = self._new_doc(
                actor,
                company_id,
                "SALES_ORDER",
                d,
                ls,
                q["party_id"],
                parent_id=quotation_id,
            )
            self.db.run(
                "UPDATE trade_documents SET status='ACCEPTED' WHERE id=?",
                (quotation_id,),
            )
            return so

    def create_sales_order(self, actor, company_id, customer_id, date, lines):
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM customers WHERE id=? AND company_id=?",
                (customer_id, company_id),
            ):
                raise NotFound("customer")
            return self._new_doc(
                actor,
                company_id,
                "SALES_ORDER",
                d,
                self._check_lines(company_id, lines, sales=True),
                customer_id,
            )

    def cancel_order(self, actor, company_id, order_id):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            o = self._doc(company_id, order_id)
            if o["kind"] not in ("SALES_ORDER", "PURCHASE_ORDER"):
                raise ValidationFailed("only orders can be cancelled")
            child = "DELIVERY_NOTE" if o["kind"] == "SALES_ORDER" else "GOODS_RECEIPT"
            if o["status"] == "CANCELLED" or self.db.one(
                "SELECT id FROM trade_documents WHERE parent_id=? AND kind=?",
                (order_id, child),
            ):
                raise Conflict("order is already cancelled or has deliveries/receipts")
            self.db.run(
                "UPDATE trade_documents SET status='CANCELLED' WHERE id=?", (order_id,)
            )
            record(self.db, actor, "trade.cancel", "trade_document", order_id)

    def deliver(self, actor, company_id, order_id, date, lines=None):
        """Delivery note: stock out at average cost, Dr Cost of Sales / Cr Inventory."""
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        with self.db.tx():
            o = self._doc(
                company_id, order_id, "SALES_ORDER", ("OPEN", "PARTLY_DELIVERED")
            )
            rem = self._remaining(order_id, "DELIVERY_NOTE")
            price = {l["product_id"]: l["unit_minor"] for l in self._lines(order_id)}
            want = (
                lines
                if lines is not None
                else [{"product_id": p, "qty": q} for p, q in rem.items() if q > 0]
            )
            ls = self._check_lines(
                company_id,
                [
                    {"product_id": w["product_id"], "qty": w["qty"], "unit_minor": 0}
                    for w in want
                ],
                priced=False,
            )
            for l in ls:
                if l["product_id"] not in rem or l["qty"] > rem[l["product_id"]]:
                    raise ValidationFailed(
                        "cannot deliver more than the outstanding order quantity"
                    )
                l["unit_minor"] = price[l["product_id"]]
            goods = [l for l in ls if l["kind"] == "PRODUCT"]
            did = self._new_doc(
                actor,
                company_id,
                "DELIVERY_NOTE",
                d,
                ls,
                o["party_id"],
                status="DELIVERED",
                parent_id=order_id,
            )
            if goods:
                self.inv._move(
                    actor,
                    company_id,
                    d,
                    "OUT",
                    [
                        {
                            "product_id": l["product_id"],
                            "qty": l["qty"],
                            "kind": "DISPATCH",
                        }
                        for l in goods
                    ],
                    COGS,
                    f"Cost of sales {self._doc(company_id, did)['number']}",
                    source_doc_id=did,
                )
            left = self._remaining(order_id, "DELIVERY_NOTE")
            self.db.run(
                "UPDATE trade_documents SET status=? WHERE id=?",
                (
                    "DELIVERED"
                    if all(v == 0 for v in left.values())
                    else "PARTLY_DELIVERED",
                    order_id,
                ),
            )
            return did

    def invoice_delivery(
        self,
        actor,
        company_id,
        delivery_id,
        date,
        revenue_account="4000",
        due_date=None,
        tax_code=None,
    ):
        """tax_code (TX006/TX008): product prices are tax-exclusive; when given, the customer is invoiced the
        tax-inclusive (gross) amount and the tax portion is reclassified out of revenue into the tax code's
        output control account (see TaxService.reclassify_from_document), leaving revenue holding only the net."""
        self.acct._co(actor, company_id, write=True)
        if tax_code and not self.tax:
            raise ValidationFailed("tax service not available")
        with self.db.tx():
            dn = self._doc(company_id, delivery_id, "DELIVERY_NOTE", ("DELIVERED",))
            if self.db.one(
                "SELECT 1 FROM trade_invoices WHERE trade_doc_id=?", (delivery_id,)
            ):
                raise Conflict("delivery already invoiced")
            total = sum(l["qty"] * l["unit_minor"] for l in self._lines(delivery_id))
            gross = total
            if tax_code:
                gross = self.tax.compute_tax(
                    actor, company_id, tax_code, total, "EXCLUSIVE", date
                )["gross_minor"]
            inv = self.sl.customer_invoice(
                actor,
                company_id,
                dn["party_id"],
                date,
                gross,
                revenue_account,
                due_date,
                reference=dn["number"],
            )
            if tax_code:
                self.tax.reclassify_from_document(
                    actor,
                    company_id,
                    tax_code,
                    date,
                    revenue_account,
                    total,
                    "EXCLUSIVE",
                    f"Tax on invoice {dn['number']}",
                    source_ref=f"trade_invoice:{inv}",
                )
            self.db.run(
                "INSERT INTO trade_invoices(trade_doc_id, sl_document_id) VALUES (?,?)",
                (delivery_id, inv),
            )
            self.db.run(
                "UPDATE trade_documents SET status='INVOICED' WHERE id=?",
                (delivery_id,),
            )
            return inv

    # ================= PURCHASING =================
    def create_requisition(self, actor, company_id, date, lines, note=""):
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        with self.db.tx():
            return self._new_doc(
                actor,
                company_id,
                "REQUISITION",
                d,
                self._check_lines(company_id, lines, priced=False),
                status="PENDING",
                note=note,
                requested_by=actor.user_id,
            )

    def raise_reorder_requisition(self, actor, company_id, date):
        """BM031: one requisition for every product at or below its reorder level."""
        low = self.inv.reorder_report(actor, company_id)
        if not low:
            raise ValidationFailed("no products are at or below their reorder level")
        lines = [
            {"product_id": r["product_id"], "qty": max(r["reorder_qty"], 1)}
            for r in low
        ]
        return self.create_requisition(
            actor, company_id, date, lines, note="Automatic reorder"
        )

    def decide_requisition(self, actor, company_id, requisition_id, approve, reason=""):
        """Segregation of duties: needs trade.approve and cannot be the requester (AC131)."""
        self.acct._co(actor, company_id)
        require(actor, "trade.approve")
        with self.db.tx():
            r = self._doc(company_id, requisition_id, "REQUISITION", ("PENDING",))
            if r["requested_by"] == actor.user_id:
                raise Forbidden(
                    "segregation of duties: you cannot approve your own requisition"
                )
            if not approve and not (reason or "").strip():
                raise ValidationFailed("a reason is required to reject")
            self.db.run(
                "UPDATE trade_documents SET status=?, approved_by=?, note=? WHERE id=?",
                (
                    "APPROVED" if approve else "REJECTED",
                    actor.user_id,
                    (r["note"] or "") + (f" | {reason}" if reason else ""),
                    requisition_id,
                ),
            )
            record(
                self.db,
                actor,
                "trade.requisition.approve" if approve else "trade.requisition.reject",
                "trade_document",
                requisition_id,
                {"reason": reason},
            )

    def create_purchase_order(
        self,
        actor,
        company_id,
        supplier_id,
        date,
        lines,
        requisition_id=None,
        emergency_reason=None,
    ):
        """PR011: a PO without an approved requisition is an emergency purchase order — restricted to an approver
        (trade.approve) and requires an explicit reason; every one raised is automatically logged as a BM025
        procurement exception (code EMERGENCY_PO) for later ratification (see ProcurementService.ratify_emergency_po)."""
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM suppliers WHERE id=? AND company_id=?",
                (supplier_id, company_id),
            ):
                raise NotFound("supplier")
            for g in self.po_guards:
                g(actor, company_id, supplier_id, d)
            ls = self._check_lines(company_id, lines)
            if requisition_id:
                self._doc(company_id, requisition_id, "REQUISITION", ("APPROVED",))
                allowed = self._remaining(requisition_id, "PURCHASE_ORDER")
                for l in ls:
                    if l["qty"] > allowed.get(l["product_id"], 0):
                        raise ValidationFailed(
                            "purchase order exceeds the approved requisition quantity"
                        )
            else:
                if not actor.can("trade.approve"):
                    raise Forbidden(
                        "unauthorised procurement: a purchase order needs an approved requisition"
                    )
                if not (emergency_reason or "").strip():
                    raise ValidationFailed(
                        "a reason is required for an emergency purchase order"
                    )
            po = self._new_doc(
                actor,
                company_id,
                "PURCHASE_ORDER",
                d,
                ls,
                supplier_id,
                parent_id=requisition_id,
                note=None
                if requisition_id
                else f"EMERGENCY: no requisition (approver-issued) — {emergency_reason}",
            )
            if not requisition_id:
                self.db.insert(
                    "procurement_exceptions",
                    institution_id=actor.institution_id,
                    company_id=company_id,
                    code="EMERGENCY_PO",
                    po_id=po,
                    detail=emergency_reason,
                    created_at=now(),
                )
            return po

    def receive_goods(self, actor, company_id, po_id, date, lines=None):
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        with self.db.tx():
            po = self._doc(
                company_id, po_id, "PURCHASE_ORDER", ("OPEN", "PARTLY_RECEIVED")
            )
            rem = self._remaining(po_id, "GOODS_RECEIPT")
            price = {l["product_id"]: l["unit_minor"] for l in self._lines(po_id)}
            want = (
                lines
                if lines is not None
                else [{"product_id": p, "qty": q} for p, q in rem.items() if q > 0]
            )
            ls = self._check_lines(
                company_id,
                [
                    {"product_id": w["product_id"], "qty": w["qty"], "unit_minor": 0}
                    for w in want
                ],
                priced=False,
            )
            for l in ls:
                if l["product_id"] not in rem or l["qty"] > rem[l["product_id"]]:
                    raise ValidationFailed(
                        "cannot receive more than the outstanding order quantity"
                    )
                l["unit_minor"] = price[l["product_id"]]
            gid = self._new_doc(
                actor,
                company_id,
                "GOODS_RECEIPT",
                d,
                ls,
                po["party_id"],
                status="RECEIVED",
                parent_id=po_id,
            )
            goods = [l for l in ls if l["kind"] == "PRODUCT"]
            if goods:
                self.inv._move(
                    actor,
                    company_id,
                    d,
                    "IN",
                    [
                        {
                            "product_id": l["product_id"],
                            "qty": l["qty"],
                            "kind": "RECEIPT",
                            "value_minor": l["qty"] * l["unit_minor"],
                        }
                        for l in goods
                    ],
                    GRNI,
                    f"Goods received {self._doc(company_id, gid)['number']}",
                    source_doc_id=gid,
                )
            left = self._remaining(po_id, "GOODS_RECEIPT")
            self.db.run(
                "UPDATE trade_documents SET status=? WHERE id=?",
                (
                    "RECEIVED"
                    if all(v == 0 for v in left.values())
                    else "PARTLY_RECEIVED",
                    po_id,
                ),
            )
            return gid

    # ---- PR008 three-way match --------------------------------------------------------------------------------------------------
    def three_way_match(self, actor, company_id, po_id, invoice_lines):
        self.acct._co(actor, company_id)
        self._doc(company_id, po_id, "PURCHASE_ORDER")
        ls = self._check_lines(company_id, invoice_lines)
        po_price = {l["product_id"]: l["unit_minor"] for l in self._lines(po_id)}
        received = self._qty_by_product(
            "SELECT l.product_id, SUM(l.qty) q FROM trade_lines l JOIN trade_documents d ON d.id=l.doc_id WHERE d.parent_id=? AND d.kind='GOODS_RECEIPT' GROUP BY l.product_id",
            (po_id,),
        )
        invoiced = self._qty_by_product(
            "SELECT product_id, SUM(qty) q FROM po_invoice_lines WHERE po_id=? GROUP BY product_id",
            (po_id,),
        )
        ex = []
        for l in ls:
            pid = l["product_id"]
            sku = self.db.one("SELECT sku FROM products WHERE id=?", (pid,))["sku"]
            if pid not in po_price:
                ex.append(
                    {
                        "code": "NOT_ON_ORDER",
                        "sku": sku,
                        "detail": "product is not on the purchase order",
                    }
                )
                continue
            avail = received.get(pid, 0) - invoiced.get(pid, 0)
            if l["qty"] > avail:
                ex.append(
                    {
                        "code": "QTY_EXCEEDS_RECEIVED",
                        "sku": sku,
                        "detail": f"invoiced {l['qty']} but only {max(avail, 0)} received and not yet invoiced",
                    }
                )
            if l["unit_minor"] != po_price[pid]:
                ex.append(
                    {
                        "code": "PRICE_MISMATCH",
                        "sku": sku,
                        "detail": f"invoice price {l['unit_minor']} vs order price {po_price[pid]}",
                    }
                )
        return {
            "matched": not ex,
            "exceptions": ex,
            "total_minor": sum(l["qty"] * l["unit_minor"] for l in ls),
        }

    def post_supplier_invoice(
        self,
        actor,
        company_id,
        po_id,
        invoice_number,
        date,
        invoice_lines,
        due_date=None,
        tax_code=None,
    ):
        """Posts to AP only if PO, goods receipts and invoice agree; clears GRNI. tax_code (TX007/TX008):
        invoice_lines are tax-exclusive; when given, AP is booked at the tax-inclusive (gross) amount and the tax
        portion is reclassified out of the GRNI clearing account into the tax code's input (reclaimable) control
        account, leaving GRNI clearing to exactly net-zero against the (tax-exclusive) goods receipt."""
        self.acct._co(actor, company_id, write=True)
        if tax_code and not self.tax:
            raise ValidationFailed("tax service not available")
        with self.db.tx():
            po = self._doc(company_id, po_id, "PURCHASE_ORDER")
            m = self.three_way_match(actor, company_id, po_id, invoice_lines)
            if not m["matched"]:
                raise ValidationFailed(
                    "three-way match failed: "
                    + "; ".join(
                        f"{e['code']} {e['sku']} ({e['detail']})"
                        for e in m["exceptions"]
                    )
                )
            gross = m["total_minor"]
            if tax_code:
                gross = self.tax.compute_tax(
                    actor, company_id, tax_code, m["total_minor"], "EXCLUSIVE", date
                )["gross_minor"]
            sl = self.sl.supplier_invoice(
                actor,
                company_id,
                po["party_id"],
                date,
                gross,
                invoice_number,
                GRNI,
                due_date,
            )
            if tax_code:
                self.tax.reclassify_from_document(
                    actor,
                    company_id,
                    tax_code,
                    date,
                    GRNI,
                    m["total_minor"],
                    "EXCLUSIVE",
                    f"Tax on supplier invoice {invoice_number}",
                    source_ref=f"trade_supplier_invoice:{sl}",
                )
            for l in self._check_lines(company_id, invoice_lines):
                self.db.insert(
                    "po_invoice_lines",
                    sl_document_id=sl,
                    po_id=po_id,
                    product_id=l["product_id"],
                    qty=l["qty"],
                    unit_minor=l["unit_minor"],
                )
            return sl

    # ---- AC014 (batch 26): the accounting view of a purchase order -----------------------------------------------------------
    def _po_position(self, po_id):
        """Per-product ordered / received / invoiced quantities and values for one PO, from the documents and the invoice links."""
        lines = self._lines(po_id)
        rec = self._qty_by_product(
            "SELECT l.product_id, SUM(l.qty) q FROM trade_lines l JOIN trade_documents d ON d.id=l.doc_id WHERE d.parent_id=? AND d.kind='GOODS_RECEIPT' GROUP BY l.product_id",
            (po_id,),
        )
        inv = self._qty_by_product(
            "SELECT product_id, SUM(qty) q FROM po_invoice_lines WHERE po_id=? GROUP BY product_id",
            (po_id,),
        )
        rows = []
        for l in lines:
            pid, price = l["product_id"], l["unit_minor"]
            o, r, i = l["qty"], rec.get(pid, 0), inv.get(pid, 0)
            rows.append(
                {
                    "product_id": pid,
                    "sku": l["sku"],
                    "name": l["name"],
                    "unit_minor": price,
                    "ordered_qty": o,
                    "received_qty": r,
                    "invoiced_qty": i,
                    "ordered_minor": o * price,
                    "received_minor": r * price,
                    "invoiced_minor": i * price,
                    "to_receive_minor": (o - r) * price,
                    "grni_minor": (r - i) * price,
                }
            )
        return rows

    def po_accounting(self, actor, company_id, po_id):
        """What a purchase order means in the books. The order itself posts nothing (it is a commitment, not a liability); goods receipt
        credits GRNI; the three-way-matched invoice clears GRNI into accounts payable. So for one PO:
          commitment  = value ordered but not yet received (memo, off-ledger)
          grni        = value received but not yet invoiced (a liability in the ledger, in the GRNI clearing account)
          invoiced    = value moved to payables (tax-exclusive; tax is reclassified separately)
        and  ordered = commitment-if-open + received  ;  received = grni + invoiced."""
        self.acct._co(actor, company_id)
        po = self._doc(company_id, po_id, "PURCHASE_ORDER")
        rows = self._po_position(po_id)
        live = po["status"] in ("OPEN", "PARTLY_RECEIVED")
        t = {
            k: sum(r[k] for r in rows)
            for k in (
                "ordered_minor",
                "received_minor",
                "invoiced_minor",
                "to_receive_minor",
                "grni_minor",
            )
        }
        sup = self.db.one("SELECT name FROM suppliers WHERE id=?", (po["party_id"],))
        return {
            "po_id": po_id,
            "number": po["number"],
            "date": po["date"],
            "status": po["status"],
            "supplier": sup["name"] if sup else None,
            "requisition_id": po["parent_id"],
            "emergency": bool(po["note"] and str(po["note"]).startswith("EMERGENCY")),
            "lines": rows,
            "ordered_minor": t["ordered_minor"],
            "received_minor": t["received_minor"],
            "invoiced_minor": t["invoiced_minor"],
            "commitment_minor": t["to_receive_minor"] if live else 0,
            "grni_minor": t["grni_minor"],
            "fully_invoiced": bool(rows)
            and all(r["invoiced_qty"] == r["ordered_qty"] for r in rows),
        }

    def commitments_report(self, actor, company_id, as_at=None):
        """All purchase orders to a date with open commitments and uninvoiced receipts, and a tie-out of the PO-level GRNI total to the GRNI
        clearing account in the trial balance. A non-zero difference means something other than PO receipts and matched invoices has
        touched GRNI (a manual journal, a stock adjustment) and is worth investigating."""
        self.acct._co(actor, company_id)
        d = _date(as_at, "as_at") if as_at else "9999-12-31"
        pos = [
            p
            for p in self.db.all(
                "SELECT id FROM trade_documents WHERE company_id=? AND kind='PURCHASE_ORDER' AND date<=? AND status<>'CANCELLED' ORDER BY number",
                (company_id, d),
            )
        ]
        out = [self.po_accounting(actor, company_id, p["id"]) for p in pos]
        # receipts and invoices after as_at must not count: re-derive GRNI at the date from the documents themselves
        grni_docs = 0
        for p in out:
            rec = self.db.one(
                "SELECT COALESCE(SUM(l.qty*l.unit_minor),0) v FROM trade_lines l JOIN trade_documents g ON g.id=l.doc_id WHERE g.parent_id=? AND g.kind='GOODS_RECEIPT' AND g.date<=?",
                (p["po_id"], d),
            )["v"]
            inv = self.db.one(
                "SELECT COALESCE(SUM(pl.qty*pl.unit_minor),0) v FROM po_invoice_lines pl JOIN sl_documents s ON s.id=pl.sl_document_id WHERE pl.po_id=? AND s.date<=?",
                (p["po_id"], d),
            )["v"]
            p["grni_at_date_minor"] = rec - inv
            grni_docs += rec - inv
        tb = self.acct.trial_balance(actor, company_id, as_at)
        row = next((r for r in tb["rows"] if r["code"] == GRNI), None)
        ledger = (row["credit_minor"] - row["debit_minor"]) if row else 0
        return {
            "as_at": as_at,
            "orders": out,
            "open_commitment_minor": sum(p["commitment_minor"] for p in out),
            "grni_from_orders_minor": grni_docs,
            "grni_ledger_minor": ledger,
            "difference_minor": ledger - grni_docs,
            "reconciled": ledger == grni_docs,
        }

    # ---- VB001 (batch 19): deterministic transaction history so a company isn't a blank ledger the moment
    # it's created -- alternates fully-posted sales and purchase cycles across the given date range. --------
    def generate_transaction_history(
        self, actor, company_id, seed, from_date, to_date, count=12
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot generate scenarios into the books")
        require(
            actor, "trade.approve"
        )  # purchase legs are issued as emergency POs (no requisition step)
        s, e = _date(from_date, "from_date"), _date(to_date, "to_date")
        if s > e:
            raise ValidationFailed("from_date must not be after to_date")
        if (
            not isinstance(count, int)
            or isinstance(count, bool)
            or not (1 <= count <= 200)
        ):
            raise ValidationFailed("count must be an integer between 1 and 200")
        customers = self.db.all(
            "SELECT id FROM customers WHERE company_id=?", (company_id,)
        )
        suppliers = self.db.all(
            "SELECT id FROM suppliers WHERE company_id=?", (company_id,)
        )
        products = self.db.all(
            "SELECT id,kind FROM products WHERE company_id=?", (company_id,)
        )
        goods = [p for p in products if p["kind"] == "PRODUCT"] or products
        if not customers or not suppliers or not goods:
            raise ValidationFailed(
                "company needs at least one customer, one supplier and one product before generating history"
            )
        span = (datetime.date.fromisoformat(e) - datetime.date.fromisoformat(s)).days
        rnd = random.Random(seed)
        created = {"sales_invoices": [], "purchase_invoices": []}
        with self.db.tx():
            for i in range(count):
                d = (
                    datetime.date.fromisoformat(s)
                    + datetime.timedelta(days=rnd.randint(0, span) if span > 0 else 0)
                ).isoformat()
                if i % 2 == 0:
                    cust = rnd.choice(customers)["id"]
                    picks = rnd.sample(goods, min(len(goods), rnd.randint(1, 3)))
                    lines = [
                        {"product_id": p["id"], "qty": rnd.randint(1, 5)} for p in picks
                    ]
                    so = self.create_sales_order(actor, company_id, cust, d, lines)
                    dn = self.deliver(actor, company_id, so, d)
                    created["sales_invoices"].append(
                        self.invoice_delivery(actor, company_id, dn, d)
                    )
                else:
                    sup = rnd.choice(suppliers)["id"]
                    picks = rnd.sample(goods, min(len(goods), rnd.randint(1, 3)))
                    lines = [
                        {
                            "product_id": p["id"],
                            "qty": rnd.randint(1, 5),
                            "unit_minor": rnd.randint(500, 5000),
                        }
                        for p in picks
                    ]
                    po = self.create_purchase_order(
                        actor,
                        company_id,
                        sup,
                        d,
                        lines,
                        emergency_reason="Historical seed purchase",
                    )
                    self.receive_goods(actor, company_id, po, d)
                    created["purchase_invoices"].append(
                        self.post_supplier_invoice(
                            actor, company_id, po, f"HIST-{seed}-{i + 1}", d, lines
                        )
                    )
            record(
                self.db,
                actor,
                "trade.history.generate",
                "company",
                company_id,
                {
                    "seed": seed,
                    "count": count,
                    "sales": len(created["sales_invoices"]),
                    "purchases": len(created["purchase_invoices"]),
                },
            )
            return created

    # ---- traceability (spec s.15 / s.26) ---------------------------------------------------------------------------------------------
    def trace(self, actor, company_id, doc_id):
        """Whole chain from the root document down: children, stock movements, invoices, journals and settling payments."""
        self.acct._co(actor, company_id)
        d = self._doc(company_id, doc_id)
        while d["parent_id"]:
            d = self._doc(company_id, d["parent_id"])
        return self._node(company_id, d)

    def _sl_node(self, sl_id):
        s = self.db.one("SELECT * FROM sl_documents WHERE id=?", (sl_id,))
        j = self.db.one("SELECT number FROM journals WHERE id=?", (s["journal_id"],))
        pay = self.db.all(
            "SELECT p.number,p.date,p.doc_type,a.amount_minor FROM sl_allocations a JOIN sl_documents p ON p.id=a.settling_doc_id WHERE a.invoice_id=? ORDER BY p.date",
            (sl_id,),
        )
        return {
            "number": s["number"],
            "type": s["doc_type"],
            "ledger": s["ledger"],
            "amount_minor": s["amount_minor"],
            "journal_number": j["number"],
            "settled_by": pay,
        }

    def _node(self, company_id, d):
        node = {
            "id": d["id"],
            "kind": d["kind"],
            "number": d["number"],
            "status": d["status"],
            "date": d["date"],
            "children": [],
            "invoices": [],
            "stock": [],
        }
        for m in self.db.all(
            "SELECT m.kind,m.qty_delta,m.value_delta_minor,j.number journal_number FROM stock_movements m LEFT JOIN journals j ON j.id=m.journal_id WHERE m.source_doc_id=?",
            (d["id"],),
        ):
            node["stock"].append(m)
        inv = self.db.one(
            "SELECT sl_document_id FROM trade_invoices WHERE trade_doc_id=?", (d["id"],)
        )
        if inv:
            node["invoices"].append(self._sl_node(inv["sl_document_id"]))
        for r in self.db.all(
            "SELECT DISTINCT sl_document_id FROM po_invoice_lines WHERE po_id=?",
            (d["id"],),
        ):
            node["invoices"].append(self._sl_node(r["sl_document_id"]))
        for c in self.db.all(
            "SELECT * FROM trade_documents WHERE parent_id=? ORDER BY created_at, number",
            (d["id"],),
        ):
            node["children"].append(self._node(company_id, c))
        return node
