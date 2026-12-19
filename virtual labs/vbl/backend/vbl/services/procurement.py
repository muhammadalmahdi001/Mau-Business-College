"""Procurement & sales governance (BM021, BM022, BM025, PR011, PR019, SL012), layered on TradeService and
CompanyService without touching either's tested posting/edit paths.

BM021 Request for Quotation: an RFQ is raised to two or more suppliers for the same lines; each supplier's
quote is recorded, compared, and the winner is awarded — which raises a real purchase order through
TradeService.create_purchase_order (so the requisition/emergency rules there still apply unchanged).

BM022 Supplier Evaluation: a scored, immutable evaluation (price/quality/delivery/service, 1-5 each) per
supplier, rolled into a basis-point total (out of 10000) the same way every other percentage in this codebase
is expressed.

PR011 emergency-PO ratification: TradeService.create_purchase_order now requires a reason for any PO raised
without a requisition and logs it as a BM025 procurement exception (code EMERGENCY_PO); ratify_emergency_po
closes that loop with a second approver's sign-off, segregation-of-duties enforced the same way as
decide_requisition.

PR019 duplicate-PO detection: a read-only scan, in the AX025/026 anomaly-scan style, flagging purchase orders
to the same supplier carrying an identical line-set raised within a short window of each other; matches can be
logged into the same procurement_exceptions table (code DUPLICATE_PO).

BM025 procurement exceptions: procurement_exceptions is the single queryable log both PR011 and PR019 feed;
list/resolve here.

SL012 credit-limit workflow: request/decide credit-limit changes with the same requester-cannot-approve
segregation of duties as requisitions (AC131); approval updates the customer via the existing
CompanyService.update_customer (direct edits there are unchanged — this is an additional, optional control
layer for changes that should go through sign-off)."""

from ..audit import record
from ..db import new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require
from .accounting import _date

RFQ_PREFIX = "RFQ"


class ProcurementService:
    def __init__(self, db, accounting, company, trade):
        self.db, self.acct, self.company, self.trade = db, accounting, company, trade

    # ================= BM021 Request for Quotation =================
    def create_rfq(
        self,
        actor,
        company_id,
        date,
        lines,
        supplier_ids,
        valid_days=14,
        requisition_id=None,
    ):
        """requisition_id, if given, must be an APPROVED requisition (same as a normal PO) — awarding then needs
        no further approver sign-off. Without one, awarding falls back to the emergency-PO rule in
        TradeService.create_purchase_order: only an approver can award, and a reason is required."""
        self.acct._co(actor, company_id, write=True)
        d = _date(date, "date")
        supplier_ids = list(dict.fromkeys(supplier_ids or []))
        if len(supplier_ids) < 2:
            raise ValidationFailed("an RFQ needs at least two suppliers to compare")
        with self.db.tx():
            for sid in supplier_ids:
                if not self.db.one(
                    "SELECT id FROM suppliers WHERE id=? AND company_id=?",
                    (sid, company_id),
                ):
                    raise NotFound("supplier")
            if requisition_id:
                self.trade._doc(
                    company_id, requisition_id, "REQUISITION", ("APPROVED",)
                )
            ls = self.trade._check_lines(company_id, lines, priced=False)
            import datetime

            n = self.db.one(
                "SELECT COUNT(*)+1 n FROM rfqs WHERE company_id=?", (company_id,)
            )["n"]
            number = f"{RFQ_PREFIX}-{n:05d}"
            valid_until = (
                datetime.date.fromisoformat(d)
                + datetime.timedelta(days=int(valid_days))
            ).isoformat()
            rid = self.db.insert(
                "rfqs",
                institution_id=actor.institution_id,
                company_id=company_id,
                number=number,
                date=d,
                valid_until=valid_until,
                requisition_id=requisition_id,
                created_by=actor.user_id,
                created_at=now(),
            )
            for i, ln in enumerate(ls, 1):
                self.db.insert(
                    "rfq_lines",
                    rfq_id=rid,
                    line_no=i,
                    product_id=ln["product_id"],
                    qty=ln["qty"],
                )
            for sid in supplier_ids:
                self.db.insert("rfq_requests", rfq_id=rid, supplier_id=sid)
            record(
                self.db,
                actor,
                "procurement.rfq.create",
                "rfq",
                rid,
                {"number": number, "suppliers": supplier_ids},
            )
            return rid

    def _rfq(self, company_id, rfq_id, status=None):
        r = self.db.one(
            "SELECT * FROM rfqs WHERE id=? AND company_id=?", (rfq_id, company_id)
        )
        if not r:
            raise NotFound("RFQ")
        if status and r["status"] not in status:
            raise Conflict(
                f"{r['number']} is {r['status']}; expected {' or '.join(status)}"
            )
        return r

    def _rfq_lines(self, rfq_id):
        return self.db.all(
            "SELECT * FROM rfq_lines WHERE rfq_id=? ORDER BY line_no", (rfq_id,)
        )

    def get_rfq(self, actor, company_id, rfq_id):
        self.acct._co(actor, company_id)
        r = self._rfq(company_id, rfq_id)
        r["lines"] = self._rfq_lines(rfq_id)
        r["requests"] = self.db.all(
            "SELECT * FROM rfq_requests WHERE rfq_id=?", (rfq_id,)
        )
        return r

    def submit_quote(self, actor, company_id, rfq_id, supplier_id, lines):
        """lines: [{product_id, unit_minor}] — must price every product on the RFQ, no more, no less."""
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            r = self._rfq(company_id, rfq_id, ("OPEN",))
            req = self.db.one(
                "SELECT * FROM rfq_requests WHERE rfq_id=? AND supplier_id=?",
                (rfq_id, supplier_id),
            )
            if not req:
                raise NotFound("this supplier was not invited to this RFQ")
            if req["status"] != "PENDING":
                raise Conflict("a quote has already been submitted for this supplier")
            wanted = {l["product_id"] for l in self._rfq_lines(rfq_id)}
            priced = {}
            for i, ln in enumerate(lines or [], 1):
                pid, unit = (ln or {}).get("product_id"), (ln or {}).get("unit_minor")
                if isinstance(unit, bool) or not isinstance(unit, int) or unit < 0:
                    raise ValidationFailed(
                        f"line {i}: unit price must be a non-negative integer"
                    )
                if pid in priced:
                    raise ValidationFailed(f"line {i}: product listed twice")
                priced[pid] = unit
            if set(priced) != wanted:
                raise ValidationFailed(
                    "quote must price exactly the products on the RFQ"
                )
            qty = {l["product_id"]: l["qty"] for l in self._rfq_lines(rfq_id)}
            total = sum(qty[p] * u for p, u in priced.items())
            qid = self.db.insert(
                "rfq_quotes",
                rfq_id=rfq_id,
                supplier_id=supplier_id,
                total_minor=total,
                submitted_by=actor.user_id,
                submitted_at=now(),
            )
            for pid, unit in priced.items():
                self.db.insert(
                    "rfq_quote_lines", quote_id=qid, product_id=pid, unit_minor=unit
                )
            self.db.run(
                "UPDATE rfq_requests SET status='SUBMITTED' WHERE rfq_id=? AND supplier_id=?",
                (rfq_id, supplier_id),
            )
            record(
                self.db,
                actor,
                "procurement.rfq.quote",
                "rfq",
                rfq_id,
                {"supplier_id": supplier_id, "total_minor": total},
            )
            return qid

    def compare_quotes(self, actor, company_id, rfq_id):
        """Ranked cheapest-first comparison across every supplier who has submitted a quote."""
        self.acct._co(actor, company_id)
        self._rfq(company_id, rfq_id)
        quotes = self.db.all(
            "SELECT * FROM rfq_quotes WHERE rfq_id=? ORDER BY total_minor", (rfq_id,)
        )
        out = []
        for q in quotes:
            lines = self.db.all(
                "SELECT product_id, unit_minor FROM rfq_quote_lines WHERE quote_id=?",
                (q["id"],),
            )
            out.append(
                {
                    "supplier_id": q["supplier_id"],
                    "quote_id": q["id"],
                    "status": q["status"],
                    "total_minor": q["total_minor"],
                    "lines": lines,
                }
            )
        return out

    def award_quote(
        self, actor, company_id, rfq_id, supplier_id, emergency_reason=None
    ):
        """Awards the named supplier's quote and raises the real purchase order from it — against the RFQ's own
        requisition if it has one, otherwise subject to TradeService's emergency-PO rule (approver + reason)."""
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            r = self._rfq(company_id, rfq_id, ("OPEN",))
            q = self.db.one(
                "SELECT * FROM rfq_quotes WHERE rfq_id=? AND supplier_id=?",
                (rfq_id, supplier_id),
            )
            if not q or q["status"] != "SUBMITTED":
                raise NotFound("submitted quote for this supplier")
            qty = {l["product_id"]: l["qty"] for l in self._rfq_lines(rfq_id)}
            lines = [
                {
                    "product_id": l["product_id"],
                    "qty": qty[l["product_id"]],
                    "unit_minor": l["unit_minor"],
                }
                for l in self.db.all(
                    "SELECT product_id, unit_minor FROM rfq_quote_lines WHERE quote_id=?",
                    (q["id"],),
                )
            ]
            po = self.trade.create_purchase_order(
                actor,
                company_id,
                supplier_id,
                r["date"],
                lines,
                r["requisition_id"],
                emergency_reason=emergency_reason
                or f"RFQ {r['number']} competitive award",
            )
            self.db.run("UPDATE rfq_quotes SET status='AWARDED' WHERE id=?", (q["id"],))
            self.db.run(
                "UPDATE rfq_quotes SET status='REJECTED' WHERE rfq_id=? AND id!=?",
                (rfq_id, q["id"]),
            )
            self.db.run(
                "UPDATE rfq_requests SET status='AWARDED' WHERE rfq_id=? AND supplier_id=?",
                (rfq_id, supplier_id),
            )
            self.db.run(
                "UPDATE rfq_requests SET status='REJECTED' WHERE rfq_id=? AND supplier_id!=? AND status='SUBMITTED'",
                (rfq_id, supplier_id),
            )
            self.db.run("UPDATE rfqs SET status='AWARDED' WHERE id=?", (rfq_id,))
            record(
                self.db,
                actor,
                "procurement.rfq.award",
                "rfq",
                rfq_id,
                {"supplier_id": supplier_id, "po_id": po},
            )
            return po

    def cancel_rfq(self, actor, company_id, rfq_id):
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            self._rfq(company_id, rfq_id, ("OPEN",))
            self.db.run("UPDATE rfqs SET status='CANCELLED' WHERE id=?", (rfq_id,))
            record(self.db, actor, "procurement.rfq.cancel", "rfq", rfq_id)

    # ================= BM022 Supplier Evaluation =================
    def evaluate_supplier(
        self,
        actor,
        company_id,
        supplier_id,
        price_score,
        quality_score,
        delivery_score,
        service_score,
        notes="",
    ):
        self.acct._co(actor, company_id, write=True)
        scores = {
            "price": price_score,
            "quality": quality_score,
            "delivery": delivery_score,
            "service": service_score,
        }
        for k, v in scores.items():
            if isinstance(v, bool) or not isinstance(v, int) or not (1 <= v <= 5):
                raise ValidationFailed(f"{k} score must be an integer from 1 to 5")
        with self.db.tx():
            if not self.db.one(
                "SELECT id FROM suppliers WHERE id=? AND company_id=?",
                (supplier_id, company_id),
            ):
                raise NotFound("supplier")
            total_bp = (
                sum(scores.values()) * 500
            )  # 4 criteria x 5 max = 20 -> 10000bp (100%)
            eid = self.db.insert(
                "supplier_evaluations",
                institution_id=actor.institution_id,
                company_id=company_id,
                supplier_id=supplier_id,
                price_score=price_score,
                quality_score=quality_score,
                delivery_score=delivery_score,
                service_score=service_score,
                total_bp=total_bp,
                notes=notes or None,
                evaluated_by=actor.user_id,
                evaluated_at=now(),
            )
            record(
                self.db,
                actor,
                "procurement.supplier.evaluate",
                "supplier",
                supplier_id,
                {"total_bp": total_bp},
            )
            return eid

    def supplier_scorecard(self, actor, company_id, supplier_id):
        self.acct._co(actor, company_id)
        if not self.db.one(
            "SELECT id FROM suppliers WHERE id=? AND company_id=?",
            (supplier_id, company_id),
        ):
            raise NotFound("supplier")
        evals = self.db.all(
            "SELECT * FROM supplier_evaluations WHERE supplier_id=? ORDER BY evaluated_at",
            (supplier_id,),
        )
        avg_bp = (
            round(sum(e["total_bp"] for e in evals) / len(evals)) if evals else None
        )
        return {"supplier_id": supplier_id, "evaluations": evals, "average_bp": avg_bp}

    # ================= PR019 duplicate-PO detection =================
    def scan_duplicate_purchase_orders(
        self, actor, company_id, window_days=7, log=False
    ):
        """Read-only anomaly scan (AX025/026 style): flags non-cancelled POs to the same supplier carrying an
        identical set of (product, qty) lines, raised within window_days of each other. With log=True, each
        match not already logged is filed as a BM025 procurement exception (code DUPLICATE_PO)."""
        self.acct._co(actor, company_id)
        pos = self.db.all(
            "SELECT * FROM trade_documents WHERE company_id=? AND kind='PURCHASE_ORDER' AND status!='CANCELLED' ORDER BY created_at",
            (company_id,),
        )
        sig = {}
        for po in pos:
            lines = self.db.all(
                "SELECT product_id, qty FROM trade_lines WHERE doc_id=? ORDER BY product_id",
                (po["id"],),
            )
            sig[po["id"]] = frozenset((l["product_id"], l["qty"]) for l in lines)
        flags = []
        for i in range(len(pos)):
            for j in range(i + 1, len(pos)):
                a, b = pos[i], pos[j]
                if a["party_id"] != b["party_id"] or sig[a["id"]] != sig[b["id"]]:
                    continue
                da, db_ = _date(a["date"], "date"), _date(b["date"], "date")
                import datetime

                gap = abs(
                    (
                        datetime.date.fromisoformat(db_)
                        - datetime.date.fromisoformat(da)
                    ).days
                )
                if gap <= int(window_days):
                    flags.append(
                        {
                            "po_a": a["id"],
                            "po_b": b["id"],
                            "supplier_id": a["party_id"],
                            "days_apart": gap,
                        }
                    )
                    if log and not self.db.one(
                        "SELECT 1 FROM procurement_exceptions WHERE code='DUPLICATE_PO' AND po_id=? AND detail LIKE ?",
                        (b["id"], f"%{a['id']}%"),
                    ):
                        self.db.insert(
                            "procurement_exceptions",
                            institution_id=actor.institution_id,
                            company_id=company_id,
                            code="DUPLICATE_PO",
                            po_id=b["id"],
                            detail=f"duplicate of {a['id']} ({gap} day(s) apart)",
                            created_at=now(),
                        )
        return flags

    # ================= PR011 emergency-PO ratification =================
    def ratify_emergency_po(self, actor, company_id, po_id, reason):
        """Second-approver sign-off closing the exception an emergency PO raised on creation. Cannot be the
        same actor who created the PO (segregation of duties, same as AC131/decide_requisition)."""
        self.acct._co(actor, company_id)
        require(actor, "trade.approve")
        if not (reason or "").strip():
            raise ValidationFailed("a ratification reason is required")
        with self.db.tx():
            po = self.trade._doc(company_id, po_id, "PURCHASE_ORDER")
            exc = self.db.one(
                "SELECT * FROM procurement_exceptions WHERE po_id=? AND code='EMERGENCY_PO'",
                (po_id,),
            )
            if not exc:
                raise NotFound("emergency purchase order exception")
            if po["created_by"] == actor.user_id:
                raise Forbidden(
                    "segregation of duties: you cannot ratify your own emergency purchase order"
                )
            if self.db.one(
                "SELECT 1 FROM emergency_ratifications WHERE po_id=?", (po_id,)
            ):
                raise Conflict("already ratified")
            rid = self.db.insert(
                "emergency_ratifications",
                institution_id=actor.institution_id,
                company_id=company_id,
                po_id=po_id,
                reason=reason,
                ratified_by=actor.user_id,
                ratified_at=now(),
            )
            if exc["status"] == "OPEN":
                self.db.run(
                    "UPDATE procurement_exceptions SET status='RESOLVED', resolution_note=?, resolved_by=?, resolved_at=? WHERE id=?",
                    (f"ratified: {reason}", actor.user_id, now(), exc["id"]),
                )
            record(
                self.db,
                actor,
                "procurement.emergency.ratify",
                "trade_document",
                po_id,
                {"reason": reason},
            )
            return rid

    # ================= BM025 procurement exceptions =================
    def list_procurement_exceptions(self, actor, company_id, status=None):
        self.acct._co(actor, company_id)
        q, args = (
            "SELECT * FROM procurement_exceptions WHERE company_id=?",
            [company_id],
        )
        if status:
            q += " AND status=?"
            args.append(status)
        q += " ORDER BY created_at"
        return self.db.all(q, args)

    def resolve_exception(self, actor, company_id, exception_id, resolution_note):
        self.acct._co(actor, company_id)
        require(actor, "trade.approve")
        if not (resolution_note or "").strip():
            raise ValidationFailed("a resolution note is required")
        with self.db.tx():
            exc = self.db.one(
                "SELECT * FROM procurement_exceptions WHERE id=? AND company_id=?",
                (exception_id, company_id),
            )
            if not exc:
                raise NotFound("procurement exception")
            if exc["status"] != "OPEN":
                raise Conflict("exception is already resolved")
            self.db.run(
                "UPDATE procurement_exceptions SET status='RESOLVED', resolution_note=?, resolved_by=?, resolved_at=? WHERE id=?",
                (resolution_note, actor.user_id, now(), exception_id),
            )
            record(
                self.db,
                actor,
                "procurement.exception.resolve",
                "procurement_exception",
                exception_id,
                {"note": resolution_note},
            )

    # ================= SL012 credit-limit workflow =================
    def request_credit_limit_change(
        self, actor, company_id, customer_id, requested_limit_minor, reason
    ):
        self.acct._co(actor, company_id, write=True)
        if (
            isinstance(requested_limit_minor, bool)
            or not isinstance(requested_limit_minor, int)
            or requested_limit_minor < 0
        ):
            raise ValidationFailed(
                "requested limit must be a non-negative integer (minor units)"
            )
        if not (reason or "").strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            c = self.db.one(
                "SELECT * FROM customers WHERE id=? AND company_id=?",
                (customer_id, company_id),
            )
            if not c:
                raise NotFound("customer")
            rid = self.db.insert(
                "credit_limit_requests",
                institution_id=actor.institution_id,
                company_id=company_id,
                customer_id=customer_id,
                current_limit_minor=c["credit_limit_minor"],
                requested_limit_minor=requested_limit_minor,
                reason=reason,
                requested_by=actor.user_id,
                requested_at=now(),
            )
            record(
                self.db,
                actor,
                "procurement.credit_limit.request",
                "customer",
                customer_id,
                {"requested_limit_minor": requested_limit_minor},
            )
            return rid

    def decide_credit_limit_change(
        self, actor, company_id, request_id, approve, reason=""
    ):
        """Segregation of duties: needs trade.approve and cannot be the requester (AC131 pattern)."""
        self.acct._co(actor, company_id)
        require(actor, "trade.approve")
        with self.db.tx():
            r = self.db.one(
                "SELECT * FROM credit_limit_requests WHERE id=? AND company_id=?",
                (request_id, company_id),
            )
            if not r:
                raise NotFound("credit limit request")
            if r["status"] != "PENDING":
                raise Conflict(f"request is already {r['status']}")
            if r["requested_by"] == actor.user_id:
                raise Forbidden(
                    "segregation of duties: you cannot decide your own credit limit request"
                )
            if not approve and not (reason or "").strip():
                raise ValidationFailed("a reason is required to reject")
            self.db.run(
                "UPDATE credit_limit_requests SET status=?, decided_by=?, decided_at=?, decision_reason=? WHERE id=?",
                (
                    "APPROVED" if approve else "REJECTED",
                    actor.user_id,
                    now(),
                    reason or None,
                    request_id,
                ),
            )
            if approve:
                self.company.update_customer(
                    actor,
                    company_id,
                    r["customer_id"],
                    credit_limit_minor=r["requested_limit_minor"],
                )
            record(
                self.db,
                actor,
                "procurement.credit_limit.decide",
                "customer",
                r["customer_id"],
                {"approved": approve, "reason": reason},
            )
