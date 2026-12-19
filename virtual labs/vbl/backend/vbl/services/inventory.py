"""Perpetual inventory with weighted-average cost (BM030-BM032, AC090-AC093).
Stock value is tracked exactly in minor units per product, so the inventory control account always equals the valuation
(except for opening stock that was never capitalised, which the integrity check reports)."""

from ..audit import record
from ..db import now
from ..errors import Forbidden, NotFound, ValidationFailed
from .accounting import _date

INV, COGS, GRNI, ADJ, CAPITAL = "1200", "5000", "2150", "5200", "3000"


def _pos_int(v, label):
    if isinstance(v, bool) or not isinstance(v, int) or v <= 0:
        raise ValidationFailed(f"{label} must be a positive integer")
    return v


class InventoryService:
    def __init__(self, db, accounting):
        self.db = db
        self.acct = accounting

    def _product(self, company_id, product_id):
        p = self.db.one(
            "SELECT * FROM products WHERE id=? AND company_id=?",
            (product_id, company_id),
        )
        if not p:
            raise NotFound("product")
        if p["kind"] != "PRODUCT":
            raise ValidationFailed(f"{p['sku']} is a service and holds no stock")
        return p

    def _move(
        self,
        actor,
        company_id,
        date,
        direction,
        moves,
        counter_account,
        description,
        source_doc_id=None,
    ):
        """moves: [{product_id, qty, kind, value_minor (inflow only)}]. Posts ONE journal and writes immutable movements.
        inflow:  Dr Inventory / Cr counter      outflow: Dr counter / Cr Inventory (at average cost)."""
        if actor.kind != "human":
            raise Forbidden("AI actors cannot move stock")
        d = _date(date, "date")
        with self.db.tx():
            plan, total = [], 0
            for m in moves:
                p = self._product(company_id, m["product_id"])
                q = _pos_int(m["qty"], "quantity")
                if direction == "OUT":
                    if q > p["stock_qty"]:
                        raise ValidationFailed(
                            f"insufficient stock for {p['sku']}: have {p['stock_qty']}, need {q}"
                        )
                    v = (
                        p["stock_value_minor"]
                        if q == p["stock_qty"]
                        else (p["stock_value_minor"] * q + p["stock_qty"] // 2)
                        // p["stock_qty"]
                    )
                    plan.append((p, -q, -v, m["kind"]))
                else:
                    v = m["value_minor"]
                    if isinstance(v, bool) or not isinstance(v, int) or v < 0:
                        raise ValidationFailed("value must be a non-negative integer")
                    plan.append((p, q, v, m["kind"]))
                total += v
            jid = None
            if total > 0:
                inv_side, ctr_side = (
                    ("debit", "credit") if direction == "IN" else ("credit", "debit")
                )
                jid = self.acct._post(
                    actor,
                    company_id,
                    d,
                    description,
                    [
                        {"account": INV, inv_side: total},
                        {"account": counter_account, ctr_side: total},
                    ],
                    "INVENTORY",
                    f"stock:{source_doc_id}" if source_doc_id else None,
                    None,
                )
            for p, dq, dv, kind in plan:
                nq, nv = p["stock_qty"] + dq, p["stock_value_minor"] + dv
                self.db.run(
                    "UPDATE products SET stock_qty=?, stock_value_minor=?, cost_minor=? WHERE id=?",
                    (nq, nv, (nv + nq // 2) // nq if nq else p["cost_minor"], p["id"]),
                )
                self.db.insert(
                    "stock_movements",
                    institution_id=actor.institution_id,
                    company_id=company_id,
                    product_id=p["id"],
                    date=d,
                    kind=kind,
                    qty_delta=dq,
                    value_delta_minor=dv,
                    qty_after=nq,
                    value_after_minor=nv,
                    source_doc_id=source_doc_id,
                    journal_id=jid,
                    created_by=actor.user_id,
                    created_at=now(),
                )
            record(
                self.db,
                actor,
                f"stock.{direction.lower()}",
                "company",
                company_id,
                {
                    "products": [(x[0]["sku"], x[1], x[2]) for x in plan],
                    "journal_id": jid,
                    "source": source_doc_id,
                },
            )
            return jid, [(x[0]["id"], x[1], x[2]) for x in plan]

    # ---- opening stock ------------------------------------------------------------------------------
    def capitalise_opening_stock(self, actor, company_id, date):
        """Books stock that exists without any movement (e.g. generated companies) against owner's capital."""
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            rows = self.db.all(
                "SELECT * FROM products WHERE company_id=? AND kind='PRODUCT' AND stock_qty>0 AND stock_value_minor>0 AND"
                " NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.product_id=products.id)",
                (company_id,),
            )
            if not rows:
                raise ValidationFailed("no uncapitalised opening stock")
            # movements record the value that is being brought into the books
            d = _date(date, "date")
            total = sum(r["stock_value_minor"] for r in rows)
            jid = self.acct._post(
                actor,
                company_id,
                d,
                "Opening stock capitalised",
                [
                    {"account": INV, "debit": total},
                    {"account": CAPITAL, "credit": total},
                ],
                "INVENTORY",
                None,
                None,
            )
            for r in rows:
                self.db.insert(
                    "stock_movements",
                    institution_id=actor.institution_id,
                    company_id=company_id,
                    product_id=r["id"],
                    date=d,
                    kind="OPENING",
                    qty_delta=r["stock_qty"],
                    value_delta_minor=r["stock_value_minor"],
                    qty_after=r["stock_qty"],
                    value_after_minor=r["stock_value_minor"],
                    journal_id=jid,
                    created_by=actor.user_id,
                    created_at=now(),
                )
            record(
                self.db,
                actor,
                "stock.opening",
                "company",
                company_id,
                {"products": len(rows), "value_minor": total, "journal_id": jid},
            )
            return jid

    # ---- reports ------------------------------------------------------------------------------------------------
    def stock_card(self, actor, company_id, product_id):
        self.acct._co(actor, company_id)
        self._product(company_id, product_id)
        return self.db.all(
            "SELECT date,kind,qty_delta,value_delta_minor,qty_after,value_after_minor,source_doc_id,journal_id FROM stock_movements"
            " WHERE product_id=? ORDER BY created_at, rowid",
            (product_id,),
        )

    def valuation(self, actor, company_id):
        self.acct._co(actor, company_id)
        rows = self.db.all(
            "SELECT sku,name,stock_qty,stock_value_minor,cost_minor FROM products WHERE company_id=? AND kind='PRODUCT' AND stock_qty>0 ORDER BY sku",
            (company_id,),
        )
        total = sum(r["stock_value_minor"] for r in rows)
        led = (
            self.acct.ledger(actor, company_id, INV)["closing_minor"]
            if self.db.one(
                "SELECT 1 FROM accounts WHERE company_id=? AND code=?",
                (company_id, INV),
            )
            else None
        )
        return {
            "rows": [
                {
                    "sku": r["sku"],
                    "name": r["name"],
                    "qty": r["stock_qty"],
                    "value_minor": r["stock_value_minor"],
                    "average_cost_minor": r["cost_minor"],
                }
                for r in rows
            ],
            "total_value_minor": total,
            "ledger_balance_minor": led,
            "reconciled": led == total,
        }

    def integrity(self, actor, company_id):
        """AC091: valuation vs ledger, cache vs movements. Errors = corrupt; warnings = uncapitalised opening stock."""
        self.acct._co(actor, company_id)
        issues = []
        uncapitalised = 0
        for p in self.db.all(
            "SELECT * FROM products WHERE company_id=? AND kind='PRODUCT'",
            (company_id,),
        ):
            first = self.db.one(
                "SELECT * FROM stock_movements WHERE product_id=? ORDER BY created_at, rowid LIMIT 1",
                (p["id"],),
            )
            last = self.db.one(
                "SELECT * FROM stock_movements WHERE product_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1",
                (p["id"],),
            )
            if not first:
                uncapitalised += p["stock_value_minor"]
                if p["stock_qty"]:
                    issues.append(
                        {
                            "severity": "warning",
                            "code": "OPENING_STOCK_NOT_CAPITALISED",
                            "detail": f"{p['sku']} has stock with no movement/journal",
                        }
                    )
                continue
            uncapitalised += first["value_after_minor"] - first["value_delta_minor"]
            if (last["qty_after"], last["value_after_minor"]) != (
                p["stock_qty"],
                p["stock_value_minor"],
            ):
                issues.append(
                    {
                        "severity": "error",
                        "code": "STOCK_CACHE_MISMATCH",
                        "detail": f"{p['sku']} differs from its last movement",
                    }
                )
        v = self.valuation(actor, company_id)
        if (
            v["ledger_balance_minor"] is not None
            and v["ledger_balance_minor"] + uncapitalised != v["total_value_minor"]
        ):
            issues.append(
                {
                    "severity": "error",
                    "code": "INVENTORY_LEDGER_MISMATCH",
                    "detail": f"ledger {v['ledger_balance_minor']} + uncapitalised {uncapitalised} != valuation {v['total_value_minor']}",
                }
            )
        return {
            "ok": not any(i["severity"] == "error" for i in issues),
            "issues": issues,
            "valuation": v["total_value_minor"],
        }

    # ---- BM032 / AC093 stock count and adjustment -------------------------------------------------------------------
    def count_stock(self, actor, company_id, product_id, counted_qty, date, reason):
        self.acct._co(actor, company_id, write=True)
        if (
            isinstance(counted_qty, bool)
            or not isinstance(counted_qty, int)
            or counted_qty < 0
        ):
            raise ValidationFailed("counted quantity must be a non-negative integer")
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        with self.db.tx():
            p = self._product(company_id, product_id)
            diff = counted_qty - p["stock_qty"]
            if diff == 0:
                record(
                    self.db,
                    actor,
                    "stock.count_ok",
                    "product",
                    product_id,
                    {"counted": counted_qty},
                )
                return {"variance_qty": 0, "variance_value_minor": 0}
            if diff < 0:
                _, mv = self._move(
                    actor,
                    company_id,
                    date,
                    "OUT",
                    [{"product_id": product_id, "qty": -diff, "kind": "ADJUSTMENT"}],
                    ADJ,
                    f"Stock count shortage {p['sku']}: {reason.strip()}",
                )
            else:
                unit = (
                    p["stock_value_minor"] // p["stock_qty"]
                    if p["stock_qty"]
                    else p["cost_minor"]
                )
                _, mv = self._move(
                    actor,
                    company_id,
                    date,
                    "IN",
                    [
                        {
                            "product_id": product_id,
                            "qty": diff,
                            "kind": "ADJUSTMENT",
                            "value_minor": diff * unit,
                        }
                    ],
                    ADJ,
                    f"Stock count surplus {p['sku']}: {reason.strip()}",
                )
            return {"variance_qty": diff, "variance_value_minor": mv[0][2]}

    # ---- BM031 reorder -------------------------------------------------------------------------------------------------
    def set_reorder(self, actor, company_id, product_id, level, qty):
        self.acct._co(actor, company_id, write=True)
        self._product(company_id, product_id)
        if (
            not isinstance(level, int)
            or not isinstance(qty, int)
            or level < 0
            or qty < 0
            or isinstance(level, bool)
            or isinstance(qty, bool)
        ):
            raise ValidationFailed(
                "reorder level and quantity must be non-negative integers"
            )
        with self.db.tx():
            self.db.run(
                "UPDATE products SET reorder_level=?, reorder_qty=? WHERE id=?",
                (level, qty, product_id),
            )
            record(
                self.db,
                actor,
                "product.reorder_set",
                "product",
                product_id,
                {"level": level, "qty": qty},
            )

    def reorder_report(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT id product_id,sku,name,stock_qty,reorder_level,reorder_qty FROM products WHERE company_id=? AND kind='PRODUCT'"
            " AND reorder_level>0 AND stock_qty<=reorder_level ORDER BY sku",
            (company_id,),
        )
