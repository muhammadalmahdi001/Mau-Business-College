"""Management accounting (MA001-MA015).

Two kinds of method live here, and the split matters. MA001-MA004, MA006-MA008 pull real numbers from the
ledger, subledger documents and payroll -- cost classification, fixed/variable/contribution/margin analysis and
product/department profitability are all derived from what actually happened, never from a client-supplied
figure. MA005 (break-even) blends the two: fixed costs and the contribution margin ratio come from the ledger,
but a per-unit break-even additionally needs a selling price and unit variable cost that no transaction records
on its own, so those are optional scenario inputs. MA009-MA014 are pure decision-support calculators (cost
allocation, ABC costing, relevant-cost, make-or-buy, pricing, capacity) -- these are, by nature, "what-if" tools
that take the numbers a trainee is working through as input; nothing here is a company-scoped historical fact to
store, so nothing is persisted for them beyond the audit log. MA015 is a convenience report that reruns the
real-data methods together for one period.
"""

from ..audit import record
from ..db import now
from ..errors import Conflict, NotFound, ValidationFailed
from .accounting import _amount, _date

BP_SCALE = 10000  # basis points: 10000 = 100.00%, matching tax.py's convention


def _bp(v, label):
    if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= BP_SCALE:
        raise ValidationFailed(
            f"{label} must be an integer between 0 and {BP_SCALE} (hundredths of a percent)"
        )
    return v


def _ratio(numerator, denominator):
    return numerator / denominator if denominator else 0.0


def _largest_remainder(total, weights_by_key):
    """Splits an integer total across keys proportionally to weights_by_key, exactly (no rounding drift): floor
    each share, then hand the leftover minor units one at a time to the largest fractional remainders."""
    wsum = sum(weights_by_key.values())
    shares, remainders = {}, []
    for k, w in weights_by_key.items():
        exact = total * w / wsum
        shares[k] = int(exact)
        remainders.append((exact - shares[k], k))
    leftover = total - sum(shares.values())
    for _, k in sorted(remainders, reverse=True)[:leftover]:
        shares[k] += 1
    return shares


class ManagementAccountingService:
    def __init__(self, db, accounting):
        self.db = db
        self.acct = accounting

    # ---- MA001 cost classification --------------------------------------------------------------------------
    def classify_account(self, actor, company_id, account_code, classification):
        self.acct._co(actor, company_id, write=True)
        if classification not in ("FIXED", "VARIABLE", "MIXED"):
            raise ValidationFailed("classification must be FIXED, VARIABLE or MIXED")
        with self.db.tx():
            acct = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(account_code)),
            )
            if not acct or acct["type"] != "EXPENSE":
                raise ValidationFailed(
                    f"{account_code!r} must be an existing expense account"
                )
            existing = self.db.one(
                "SELECT id FROM cost_classifications WHERE company_id=? AND account_id=?",
                (company_id, acct["id"]),
            )
            if existing:
                self.db.run(
                    "UPDATE cost_classifications SET classification=?, created_by=?, created_at=? WHERE id=?",
                    (classification, actor.user_id, now(), existing["id"]),
                )
                cid = existing["id"]
            else:
                cid = self.db.insert(
                    "cost_classifications",
                    institution_id=actor.institution_id,
                    company_id=company_id,
                    account_id=acct["id"],
                    classification=classification,
                    created_by=actor.user_id,
                    created_at=now(),
                )
            record(
                self.db,
                actor,
                "cost_classification.set",
                "cost_classification",
                cid,
                {"account": acct["code"], "classification": classification},
            )
            return cid

    def list_classifications(self, actor, company_id):
        self.acct._co(actor, company_id)
        return self.db.all(
            "SELECT a.code,a.name,c.classification FROM cost_classifications c JOIN accounts a ON a.id=c.account_id"
            " WHERE c.company_id=? ORDER BY a.code",
            (company_id,),
        )

    def _classified_expenses(self, company_id, classification, f, t):
        rows = self.db.all(
            "SELECT a.code,a.name,COALESCE(SUM(l.debit_minor),0) d,COALESCE(SUM(l.credit_minor),0) c FROM cost_classifications cc"
            " JOIN accounts a ON a.id=cc.account_id LEFT JOIN journal_lines l ON l.account_id=a.id"
            " LEFT JOIN journals j ON j.id=l.journal_id AND j.date>=? AND j.date<=? WHERE cc.company_id=? AND cc.classification=?"
            " GROUP BY a.id ORDER BY a.code",
            (f, t, company_id, classification),
        )
        return [
            {"code": r["code"], "name": r["name"], "amount_minor": r["d"] - r["c"]}
            for r in rows
        ]

    # ---- MA002 fixed cost analysis ----------------------------------------------------------------------------
    def fixed_cost_analysis(self, actor, company_id, from_date, to_date):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        lines = self._classified_expenses(company_id, "FIXED", f, t)
        total_expense = sum(
            r["d"] - r["c"]
            for r in self.acct._net_by_type(company_id, ("EXPENSE",), f, t)
        )
        fixed = sum(l["amount_minor"] for l in lines)
        return {
            "from": f,
            "to": t,
            "accounts": lines,
            "fixed_cost_minor": fixed,
            "unclassified_or_other_minor": total_expense - fixed,
        }

    # ---- MA003 variable cost analysis -------------------------------------------------------------------------
    def variable_cost_analysis(self, actor, company_id, from_date, to_date, units=None):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        lines = self._classified_expenses(company_id, "VARIABLE", f, t)
        total_expense = sum(
            r["d"] - r["c"]
            for r in self.acct._net_by_type(company_id, ("EXPENSE",), f, t)
        )
        variable = sum(l["amount_minor"] for l in lines)
        out = {
            "from": f,
            "to": t,
            "accounts": lines,
            "variable_cost_minor": variable,
            "unclassified_or_other_minor": total_expense - variable,
        }
        if units is not None:
            if isinstance(units, bool) or not isinstance(units, int) or units <= 0:
                raise ValidationFailed("units must be a positive integer")
            out["variable_cost_per_unit_minor"] = variable // units
        return out

    # ---- MA004 contribution analysis --------------------------------------------------------------------------
    def contribution_analysis(self, actor, company_id, from_date, to_date, units=None):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        revenue = sum(
            r["c"] - r["d"]
            for r in self.acct._net_by_type(company_id, ("REVENUE",), f, t)
        )
        variable = self.variable_cost_analysis(actor, company_id, f, t)[
            "variable_cost_minor"
        ]
        contribution = revenue - variable
        out = {
            "from": f,
            "to": t,
            "revenue_minor": revenue,
            "variable_cost_minor": variable,
            "contribution_minor": contribution,
            "contribution_margin_ratio": _ratio(contribution, revenue),
        }
        if units is not None:
            if isinstance(units, bool) or not isinstance(units, int) or units <= 0:
                raise ValidationFailed("units must be a positive integer")
            out["contribution_per_unit_minor"] = contribution // units
        return out

    # ---- MA005 break-even analysis ----------------------------------------------------------------------------
    def break_even_analysis(
        self,
        actor,
        company_id,
        from_date,
        to_date,
        selling_price_minor=None,
        variable_cost_per_unit_minor=None,
    ):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        fixed = self.fixed_cost_analysis(actor, company_id, f, t)["fixed_cost_minor"]
        out = {"from": f, "to": t, "fixed_cost_minor": fixed}
        if selling_price_minor is not None or variable_cost_per_unit_minor is not None:
            price, vc = (
                _amount(selling_price_minor, "selling_price_minor"),
                _amount(variable_cost_per_unit_minor, "variable_cost_per_unit_minor"),
            )
            cm = price - vc
            if cm <= 0:
                raise ValidationFailed(
                    "selling price must exceed variable cost per unit for a break-even point to exist"
                )
            units = -(
                -fixed // cm
            )  # ceiling division: partial units still need to be covered
            out.update(
                mode="UNIT",
                contribution_per_unit_minor=cm,
                break_even_units=units,
                break_even_revenue_minor=units * price,
            )
        else:
            ratio = self.contribution_analysis(actor, company_id, f, t)[
                "contribution_margin_ratio"
            ]
            if ratio <= 0:
                raise ValidationFailed(
                    "no positive contribution margin in the period to derive a break-even point; supply selling_price_minor and variable_cost_per_unit_minor instead"
                )
            out.update(
                mode="REVENUE",
                contribution_margin_ratio=ratio,
                break_even_revenue_minor=round(fixed / ratio),
            )
        return out

    # ---- MA006 margin analysis --------------------------------------------------------------------------------
    def margin_analysis(
        self, actor, company_id, from_date, to_date, cogs_accounts=None
    ):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        pl = self.acct.profit_and_loss(actor, company_id, f, t)
        revenue, net_profit = pl["total_revenue_minor"], pl["net_profit_minor"]
        codes = list(cogs_accounts) if cogs_accounts is not None else ["5000"]
        cogs = 0
        for code in codes:
            acct = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(code)),
            )
            if cogs_accounts is not None:
                if not acct or acct["type"] != "EXPENSE":
                    raise ValidationFailed(
                        f"{code!r} must be an existing expense account"
                    )
            elif not acct:
                continue
            row = self.db.one(
                "SELECT COALESCE(SUM(l.debit_minor),0) d,COALESCE(SUM(l.credit_minor),0) c FROM journal_lines l"
                " JOIN journals j ON j.id=l.journal_id WHERE l.account_id=? AND j.date>=? AND j.date<=?",
                (acct["id"], f, t),
            )
            cogs += row["d"] - row["c"]
        gross_profit = revenue - cogs
        out = {
            "from": f,
            "to": t,
            "revenue_minor": revenue,
            "cogs_minor": cogs,
            "gross_profit_minor": gross_profit,
            "gross_margin_ratio": _ratio(gross_profit, revenue),
            "net_profit_minor": net_profit,
            "net_margin_ratio": _ratio(net_profit, revenue),
        }
        if self.db.one(
            "SELECT 1 FROM cost_classifications WHERE company_id=?", (company_id,)
        ):
            ca = self.contribution_analysis(actor, company_id, f, t)
            out["contribution_minor"] = ca["contribution_minor"]
            out["contribution_margin_ratio"] = ca["contribution_margin_ratio"]
        return out

    # ---- MA007 product profitability --------------------------------------------------------------------------
    def product_profitability(self, actor, company_id, from_date, to_date):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        rows = self.db.all(
            "SELECT p.id,p.sku,p.name,SUM(tl.qty) qty,SUM(tl.qty*tl.unit_minor) revenue_minor,SUM(tl.qty*p.cost_minor) cost_minor"
            " FROM trade_lines tl JOIN trade_documents td ON td.id=tl.doc_id JOIN products p ON p.id=tl.product_id"
            " WHERE td.company_id=? AND td.kind='DELIVERY_NOTE' AND td.date>=? AND td.date<=? GROUP BY p.id ORDER BY p.sku",
            (company_id, f, t),
        )
        out = []
        for r in rows:
            profit = r["revenue_minor"] - r["cost_minor"]
            out.append(
                {
                    "product_id": r["id"],
                    "sku": r["sku"],
                    "name": r["name"],
                    "qty": r["qty"],
                    "revenue_minor": r["revenue_minor"],
                    "cost_minor": r["cost_minor"],
                    "profit_minor": profit,
                    "margin_ratio": _ratio(profit, r["revenue_minor"]),
                }
            )
        return {"from": f, "to": t, "products": out}

    # ---- MA008 department profitability -----------------------------------------------------------------------
    def department_profitability(self, actor, company_id, revenues):
        """revenues: {department_id: revenue_minor}, supplied by the caller (revenue isn't tracked per
        department anywhere in this system). Cost is real: the sum of each department's employees' salaries."""
        self.acct._co(actor, company_id)
        if not isinstance(revenues, dict) or not revenues:
            raise ValidationFailed(
                "revenues must be a non-empty mapping of department_id to revenue_minor"
            )
        out = []
        for did, rev in revenues.items():
            rev = _amount(rev, f"revenue for department {did!r}")
            dept = self.db.one(
                "SELECT * FROM departments WHERE id=? AND company_id=?",
                (did, company_id),
            )
            if not dept:
                raise NotFound(f"department {did!r}")
            cost = self.db.one(
                "SELECT COALESCE(SUM(salary_minor),0) c FROM employees WHERE department_id=? AND company_id=?",
                (did, company_id),
            )["c"]
            profit = rev - cost
            out.append(
                {
                    "department_id": did,
                    "name": dept["name"],
                    "revenue_minor": rev,
                    "cost_minor": cost,
                    "profit_minor": profit,
                    "margin_ratio": _ratio(profit, rev),
                }
            )
        return {"departments": sorted(out, key=lambda r: r["name"])}

    # ---- MA009 cost allocation --------------------------------------------------------------------------------
    def allocate_cost(self, actor, company_id, total_cost_minor, bases):
        self.acct._co(actor, company_id)
        total = _amount(total_cost_minor, "total_cost_minor")
        if not isinstance(bases, list) or not bases:
            raise ValidationFailed("bases must be a non-empty list")
        weights, seen = {}, set()
        for i, b in enumerate(bases, 1):
            if not isinstance(b, dict) or "key" not in b or "weight" not in b:
                raise ValidationFailed(f"basis {i} must have a key and a weight")
            k, w = b["key"], b["weight"]
            if k in seen:
                raise ValidationFailed(f"duplicate basis key {k!r}")
            seen.add(k)
            if isinstance(w, bool) or not isinstance(w, (int, float)) or w <= 0:
                raise ValidationFailed(f"basis {k!r}: weight must be a positive number")
            weights[k] = w
        shares = _largest_remainder(total, weights)
        return {
            "total_cost_minor": total,
            "allocations": [
                {"key": k, "weight": weights[k], "allocated_minor": shares[k]}
                for k in weights
            ],
        }

    # ---- MA010 activity-based costing simulation ----------------------------------------------------------------
    def abc_costing(self, actor, company_id, cost_pools, cost_objects):
        self.acct._co(actor, company_id)
        if not isinstance(cost_pools, list) or not cost_pools:
            raise ValidationFailed("cost_pools must be a non-empty list")
        if not isinstance(cost_objects, list) or not cost_objects:
            raise ValidationFailed("cost_objects must be a non-empty list")
        pool_cost, pool_names = {}, set()
        for p in cost_pools:
            if not isinstance(p, dict) or "name" not in p or "cost_minor" not in p:
                raise ValidationFailed("each cost pool needs a name and cost_minor")
            name = p["name"]
            if name in pool_names:
                raise ValidationFailed(f"duplicate cost pool {name!r}")
            pool_names.add(name)
            pool_cost[name] = _amount(p["cost_minor"], f"cost pool {name!r}")
        object_keys = set()
        consumption = {
            name: {} for name in pool_names
        }  # pool -> object_key -> driver quantity
        for o in cost_objects:
            if not isinstance(o, dict) or "key" not in o or "drivers" not in o:
                raise ValidationFailed("each cost object needs a key and drivers")
            key = o["key"]
            if key in object_keys:
                raise ValidationFailed(f"duplicate cost object {key!r}")
            object_keys.add(key)
            drivers = o["drivers"]
            if not isinstance(drivers, dict):
                raise ValidationFailed(
                    f"cost object {key!r}: drivers must be a mapping of pool name to driver quantity"
                )
            for pool, qty in drivers.items():
                if pool not in pool_names:
                    raise ValidationFailed(
                        f"cost object {key!r} references unknown cost pool {pool!r}"
                    )
                if (
                    isinstance(qty, bool)
                    or not isinstance(qty, (int, float))
                    or qty < 0
                ):
                    raise ValidationFailed(
                        f"cost object {key!r}: driver quantity for {pool!r} must be a non-negative number"
                    )
                if qty > 0:
                    consumption[pool][key] = qty
        object_cost = {key: 0 for key in object_keys}
        pool_rates = {}
        for pool, weights in consumption.items():
            if not weights:
                pool_rates[pool] = None
                continue
            shares = _largest_remainder(pool_cost[pool], weights)
            pool_rates[pool] = pool_cost[pool] / sum(weights.values())
            for key, amt in shares.items():
                object_cost[key] += amt
        return {
            "pools": [
                {
                    "name": p,
                    "cost_minor": pool_cost[p],
                    "rate_per_driver_unit": pool_rates.get(p),
                }
                for p in pool_names
            ],
            "objects": [
                {"key": k, "allocated_cost_minor": object_cost[k]}
                for k in sorted(object_keys)
            ],
        }

    # ---- MA011 relevant cost analysis -------------------------------------------------------------------------
    def relevant_cost_analysis(self, actor, company_id, costs):
        self.acct._co(actor, company_id)
        if not isinstance(costs, list) or not costs:
            raise ValidationFailed("costs must be a non-empty list")
        relevant, irrelevant = [], []
        for i, c in enumerate(costs, 1):
            if (
                not isinstance(c, dict)
                or "description" not in c
                or "amount_minor" not in c
                or "relevant" not in c
            ):
                raise ValidationFailed(
                    f"cost {i} needs a description, amount_minor and relevant flag"
                )
            amt = _amount(c["amount_minor"], f"cost {i} amount_minor")
            if not isinstance(c["relevant"], bool):
                raise ValidationFailed(f"cost {i}: relevant must be true or false")
            (relevant if c["relevant"] else irrelevant).append(
                {
                    "description": c["description"],
                    "amount_minor": amt,
                    "category": c.get("category"),
                }
            )
        return {
            "relevant": relevant,
            "irrelevant": irrelevant,
            "total_relevant_minor": sum(c["amount_minor"] for c in relevant),
            "total_irrelevant_minor": sum(c["amount_minor"] for c in irrelevant),
        }

    # ---- MA012 make-or-buy scenario ---------------------------------------------------------------------------
    def make_or_buy(
        self,
        actor,
        company_id,
        qty,
        make_variable_cost_per_unit_minor,
        buy_price_per_unit_minor,
        avoidable_fixed_cost_minor=0,
    ):
        self.acct._co(actor, company_id)
        if isinstance(qty, bool) or not isinstance(qty, int) or qty <= 0:
            raise ValidationFailed("qty must be a positive integer")
        mvc, bp, aFixed = (
            _amount(
                make_variable_cost_per_unit_minor, "make_variable_cost_per_unit_minor"
            ),
            _amount(buy_price_per_unit_minor, "buy_price_per_unit_minor"),
            _amount(avoidable_fixed_cost_minor, "avoidable_fixed_cost_minor"),
        )
        cost_to_make = qty * mvc + aFixed
        cost_to_buy = qty * bp
        decision = (
            "MAKE"
            if cost_to_make < cost_to_buy
            else "BUY"
            if cost_to_buy < cost_to_make
            else "INDIFFERENT"
        )
        return {
            "qty": qty,
            "cost_to_make_minor": cost_to_make,
            "cost_to_buy_minor": cost_to_buy,
            "decision": decision,
            "savings_minor": abs(cost_to_make - cost_to_buy),
        }

    # ---- MA013 pricing decision scenario ----------------------------------------------------------------------
    def pricing_decision(
        self,
        actor,
        company_id,
        cost_per_unit_minor,
        method,
        markup_bp=None,
        target_margin_bp=None,
    ):
        self.acct._co(actor, company_id)
        cost = _amount(cost_per_unit_minor, "cost_per_unit_minor")
        if method == "COST_PLUS":
            if markup_bp is None:
                raise ValidationFailed("markup_bp is required for COST_PLUS pricing")
            markup = _bp(markup_bp, "markup_bp")
            price = cost * (BP_SCALE + markup) // BP_SCALE
        elif method == "TARGET_MARGIN":
            if target_margin_bp is None:
                raise ValidationFailed(
                    "target_margin_bp is required for TARGET_MARGIN pricing"
                )
            margin = _bp(target_margin_bp, "target_margin_bp")
            if margin >= BP_SCALE:
                raise ValidationFailed(
                    "target_margin_bp must be less than 10000 (100%)"
                )
            price = round(cost * BP_SCALE / (BP_SCALE - margin))
        else:
            raise ValidationFailed("method must be COST_PLUS or TARGET_MARGIN")
        return {
            "cost_per_unit_minor": cost,
            "method": method,
            "price_minor": price,
            "profit_per_unit_minor": price - cost,
            "implied_margin_ratio": _ratio(price - cost, price),
        }

    # ---- MA014 capacity decision scenario ---------------------------------------------------------------------
    def capacity_decision(self, actor, company_id, capacity_units, products):
        """Classic constrained-resource product mix: rank by contribution per unit of the scarce resource, then
        greedily fill capacity from the top, respecting each product's own demand ceiling if given."""
        self.acct._co(actor, company_id)
        if (
            isinstance(capacity_units, bool)
            or not isinstance(capacity_units, (int, float))
            or capacity_units <= 0
        ):
            raise ValidationFailed("capacity_units must be a positive number")
        if not isinstance(products, list) or not products:
            raise ValidationFailed("products must be a non-empty list")
        parsed, seen = [], set()
        for p in products:
            if (
                not isinstance(p, dict)
                or "key" not in p
                or "contribution_per_unit_minor" not in p
                or "resource_per_unit" not in p
            ):
                raise ValidationFailed(
                    "each product needs a key, contribution_per_unit_minor and resource_per_unit"
                )
            key = p["key"]
            if key in seen:
                raise ValidationFailed(f"duplicate product key {key!r}")
            seen.add(key)
            cpu = _amount(
                p["contribution_per_unit_minor"],
                f"product {key!r} contribution_per_unit_minor",
            )
            rpu = p["resource_per_unit"]
            if isinstance(rpu, bool) or not isinstance(rpu, (int, float)) or rpu <= 0:
                raise ValidationFailed(
                    f"product {key!r}: resource_per_unit must be a positive number"
                )
            demand = p.get("max_demand_units")
            if demand is not None and (
                isinstance(demand, bool) or not isinstance(demand, int) or demand < 0
            ):
                raise ValidationFailed(
                    f"product {key!r}: max_demand_units must be a non-negative integer"
                )
            parsed.append(
                {
                    "key": key,
                    "cpu": cpu,
                    "rpu": rpu,
                    "demand": demand,
                    "rank": cpu / rpu,
                }
            )
        remaining = float(capacity_units)
        plan, total_contribution = [], 0
        for p in sorted(parsed, key=lambda x: -x["rank"]):
            affordable = remaining / p["rpu"]
            units = int(
                min(affordable, p["demand"]) if p["demand"] is not None else affordable
            )
            units = max(units, 0)
            used = units * p["rpu"]
            remaining -= used
            contribution = units * p["cpu"]
            total_contribution += contribution
            plan.append(
                {
                    "key": p["key"],
                    "contribution_per_resource_unit": p["rank"],
                    "units_produced": units,
                    "resource_used": used,
                    "contribution_minor": contribution,
                }
            )
        return {
            "capacity_units": capacity_units,
            "plan": plan,
            "remaining_capacity": remaining,
            "total_contribution_minor": total_contribution,
        }

    # ---- MA015 management accounting report -------------------------------------------------------------------
    def management_report(self, actor, company_id, from_date, to_date):
        self.acct._co(actor, company_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        return {
            "from": f,
            "to": t,
            "profit_and_loss": self.acct.profit_and_loss(actor, company_id, f, t),
            "margin_analysis": self.margin_analysis(actor, company_id, f, t),
            "contribution_analysis": self.contribution_analysis(
                actor, company_id, f, t
            ),
            "fixed_costs": self.fixed_cost_analysis(actor, company_id, f, t),
            "variable_costs": self.variable_cost_analysis(actor, company_id, f, t),
            "break_even": self.break_even_analysis(actor, company_id, f, t)
            if self.db.one(
                "SELECT 1 FROM cost_classifications WHERE company_id=?", (company_id,)
            )
            else None,
            "product_profitability": self.product_profitability(
                actor, company_id, f, t
            ),
        }
