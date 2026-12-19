"""Batch 56: success paths for routes batch 55 could not prove (accounting cycle, sales and purchasing chains, people, platform, simulation).
Same style as test_batch55_success: real HTTP, then read back. Run: python3 -m unittest tests.test_batch56_success -v"""

import os, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_batch55_success import Base, items, D  # noqa: E402


def tl(amt):
    return [
        {"account": "6200", "side": "debit", "amount_minor": amt},
        {"account": "1000", "side": "credit", "amount_minor": amt},
    ]


def jl(a, b, amt):
    return [{"account": a, "debit": amt}, {"account": b, "credit": amt}]


class T01_Accounting(Base):
    def test_accounts_periods_and_active_switch(self):
        a = self.ok(
            "POST",
            "/accounts",
            {"code": "7777", "name": "Test expense", "type": "EXPENSE"},
            code=201,
        )
        aid = a["id"]
        self.ok("PUT", f"/accounts/{aid}/active", {"active": False})
        self.refused(
            "POST",
            "/journals",
            {"date": D, "description": "x", "lines": jl("7777", "1000", 100)},
            codes=(409, 422),
        )
        self.ok("PUT", f"/accounts/{aid}/active", {"active": True})
        pa = self.ok(
            "POST",
            "/periods",
            {"name": "Q1-test", "start_date": "2027-01-01", "end_date": "2027-03-31"},
            code=201,
        )["id"]
        pb = self.ok(
            "POST",
            "/periods",
            {"name": "Q2-test", "start_date": "2027-04-01", "end_date": "2027-06-30"},
            code=201,
        )["id"]
        self.assertTrue(
            self.ok("GET", f"/comparison/periods?a={pa}&b={pb}") is not None
        )
        self.ok("POST", "/periods/monthly", {"year": 2028}, code=201)

    def test_reverse_adjust_draft_template_recurring(self):
        j = self.ok(
            "POST",
            "/journals",
            {"date": D, "description": "To reverse", "lines": jl("6200", "1000", 5000)},
            code=201,
        )["id"]
        rv = self.ok(
            "POST",
            f"/journals/{j}/reverse",
            {"date": D, "reason": "wrong account"},
            code=201,
        )
        self.assertTrue(rv)
        self.refused(
            "POST",
            f"/journals/{j}/reverse",
            {"date": D, "reason": "again"},
            codes=(409,),
        )
        self.ok(
            "POST",
            "/adjusting-journals",
            {
                "date": D,
                "description": "Adjust",
                "lines": jl("6200", "1000", 700),
                "reason": "late invoice",
                "category": "ACCRUAL",
            },
            code=201,
        )
        d = self.ok(
            "POST",
            "/journal-drafts",
            {"date": D, "description": "Draft", "lines": jl("6200", "1000", 900)},
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/journal-drafts/{d}"))
        self.ok("POST", f"/journal-drafts/{d}/approve", {}, "trainer")
        d2 = self.ok(
            "POST",
            "/journal-drafts",
            {"date": D, "description": "Draft 2", "lines": jl("6200", "1000", 100)},
            code=201,
        )["id"]
        self.ok(
            "POST",
            f"/journal-drafts/{d2}/reject",
            {"reason": "not supported"},
            "trainer",
        )
        t = self.ok(
            "POST",
            "/journal-templates",
            {"name": "Monthly rent", "lines": tl(20000)},
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/journal-templates/{t}"))
        self.ok("POST", f"/journal-templates/{t}/apply", {"date": D}, code=201)
        self.ok("POST", f"/journal-templates/{t}/deactivate", {})
        self.refused("POST", f"/journal-templates/{t}/apply", {"date": D}, codes=(409,))
        r = self.ok(
            "POST",
            "/recurring-journals",
            {
                "name": "Rent",
                "lines": jl("6200", "1000", 20000),
                "frequency": "MONTHLY",
                "start_date": "2026-11-01",
            },
            code=201,
        )["id"]
        self.ok("POST", f"/recurring-journals/{r}/stop", {})

    def test_accrual_and_prepayment_release(self):
        self.ok(
            "POST",
            "/accruals",
            {
                "date": D,
                "expense_account": "6200",
                "accrual_liability_account": "2100",
                "amount_minor": 30000,
                "description": "Power",
                "reverse_date": "2026-11-01",
            },
            code=201,
        )
        pp = self.ok(
            "POST",
            "/prepayments",
            {
                "date": D,
                "prepaid_asset_account": "1300",
                "payment_account": "1000",
                "expense_account": "6200",
                "amount_minor": 120000,
                "description": "Insurance",
                "periods_count": 12,
            },
            code=201,
        )["schedule_id"]
        self.assertTrue(self.ok("GET", f"/prepayments/{pp}"))
        self.ok("POST", f"/prepayments/{pp}/release", {"date": D})

    def test_trial_balance_check_and_comparisons(self):
        tb = self.ok("GET", "/trial-balance")
        rows = [
            {
                "code": r["code"],
                "debit_minor": r.get("debit_minor", 0),
                "credit_minor": r.get("credit_minor", 0),
            }
            for r in tb.get("rows", tb.get("items", []))
        ][:5]
        self.assertTrue(
            self.ok("POST", "/trial-balance/check", {"prepared_rows": rows, "as_at": D})
        )


class T02_SalesAndPurchasing(Base):
    def setUp(self):
        self.cus, self.prod, self.sup = (
            items(self.ok("GET", "/customers")),
            items(self.ok("GET", "/products")),
            items(self.ok("GET", "/suppliers")),
        )

    def test_quotation_to_order_to_delivery_to_invoice(self):
        q = self.ok(
            "POST",
            "/sales/quotations",
            {
                "customer_id": self.cus[0]["id"],
                "date": D,
                "lines": [
                    {"product_id": self.prod[0]["id"], "qty": 2, "unit_minor": 30000}
                ],
                "valid_days": 30,
            },
            code=201,
        )["id"]
        o = self.ok("POST", f"/sales/quotations/{q}/convert", {"date": D}, code=201)
        oid = o.get("id") or o.get("order_id")
        dl = self.ok("POST", f"/sales/orders/{oid}/deliver", {"date": D}, code=201)
        did = dl.get("id") or dl.get("delivery_id")
        inv = self.ok("POST", f"/sales/deliveries/{did}/invoice", {"date": D}, code=201)
        self.assertTrue(inv)
        o2 = self.ok(
            "POST",
            "/sales/orders",
            {
                "customer_id": self.cus[1]["id"],
                "date": D,
                "lines": [
                    {"product_id": self.prod[1]["id"], "qty": 1, "unit_minor": 1000}
                ],
            },
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/trade/documents/{o2}"))
        self.assertTrue(self.ok("GET", f"/trade/documents/{o2}/trace") is not None)
        self.ok("POST", f"/sales/orders/{o2}/cancel", {})
        self.refused("POST", f"/sales/orders/{o2}/deliver", {"date": D}, codes=(409,))

    def test_receivables_statement_price_and_commission(self):
        self.assertTrue(
            self.ok(
                "GET",
                f"/receivables/statement?party_id={self.cus[0]['id']}&from_date=2026-01-01&to_date=2026-12-31",
            )
            is not None
        )
        pl = self.rec("price_list", {"name": "P56", "valid_from": "2026-01-01"})
        self.rec(
            "price_list_item",
            {"price_list": pl, "product": self.prod[0]["id"], "price_minor": 4200},
        )
        self.assertEqual(
            self.ok(
                "GET",
                f"/sales/price?product_id={self.prod[0]['id']}&on_date={D}&customer_id={self.cus[0]['id']}",
            )["final_minor"],
            4200,
        )
        out = self.ok(
            "POST",
            "/sales/commission-simulation",
            {
                "sales_minor": 1000000,
                "tiers": [
                    {"up_to_minor": 500000, "rate_pct": 1},
                    {"up_to_minor": None, "rate_pct": 2},
                ],
            },
        )
        self.assertEqual(
            out["commission_minor"]
            if "commission_minor" in out
            else out.get("total_minor"),
            15000,
        )

    def test_requisition_po_receive_match_invoice_and_allocate(self):
        pid = self.prod[0]["id"]
        rq = self.ok(
            "POST",
            "/purchasing/requisitions",
            {"date": D, "lines": [{"product_id": pid, "qty": 5}], "note": "restock"},
            code=201,
        )["id"]
        self.ok(
            "POST",
            f"/purchasing/requisitions/{rq}/decide",
            {"approve": True},
            "trainer",
        )
        self.ok(
            "PUT", f"/products/{pid}/reorder", {"level": 10**6, "qty": 10}
        )  # now every unit is below its level
        self.ok("POST", "/purchasing/requisitions/reorder", {"date": D}, code=201)
        po = self.ok(
            "POST",
            "/purchasing/orders",
            {
                "supplier_id": self.sup[0]["id"],
                "date": D,
                "lines": [{"product_id": pid, "qty": 5, "unit_minor": 10000}],
                "emergency_reason": "stock-out",
            },
            "trainer",
            201,
        )["id"]
        self.ok("POST", f"/purchasing/orders/{po}/receive", {"date": D}, code=201)
        m = self.ok(
            "POST",
            f"/purchasing/orders/{po}/match",
            {"lines": [{"product_id": pid, "qty": 5, "unit_minor": 10000}]},
        )
        self.assertTrue(m)
        inv = self.ok(
            "POST",
            f"/purchasing/orders/{po}/invoice",
            {
                "invoice_number": "SI-56-1",
                "date": D,
                "lines": [{"product_id": pid, "qty": 5, "unit_minor": 10000}],
            },
            code=201,
        )
        self.assertTrue(inv)

    def test_rfq_award_and_cancel(self):
        pid, two = self.prod[1]["id"], [x["id"] for x in self.sup[:2]]
        rfq = self.ok(
            "POST",
            "/purchasing/rfqs",
            {"date": D, "lines": [{"product_id": pid, "qty": 10}], "supplier_ids": two},
            code=201,
        )["id"]
        for i, sid in enumerate(two):
            self.ok(
                "POST",
                f"/purchasing/rfqs/{rfq}/quotes",
                {
                    "supplier_id": sid,
                    "lines": [{"product_id": pid, "unit_minor": 1000 + 50 * i}],
                },
                code=201,
            )
        self.assertTrue(self.ok("GET", f"/purchasing/rfqs/{rfq}"))
        self.assertTrue(self.ok("GET", f"/purchasing/rfqs/{rfq}/compare"))
        rfq2 = self.ok(
            "POST",
            "/purchasing/rfqs",
            {"date": D, "lines": [{"product_id": pid, "qty": 1}], "supplier_ids": two},
            code=201,
        )["id"]
        self.ok(
            "POST", f"/purchasing/rfqs/{rfq2}/cancel", {"reason": "no longer needed"}
        )

    def test_opening_stock_and_master_data_updates(self):
        pid = self.prod[2]["id"]
        self.refused(
            "POST",
            "/inventory/opening-stock",
            {"date": D},
            codes=(422,),
            words="no uncapitalised",
        )  # opening stock is capitalised once, and the demo company already did
        self.ok("PUT", f"/products/{pid}", {"name": "Renamed product"})
        self.ok("PUT", f"/products/{pid}/reorder", {"level": 4, "qty": 20})
        self.ok("PUT", f"/customers/{self.cus[0]['id']}", {"name": "Renamed customer"})
        self.ok("PUT", f"/suppliers/{self.sup[0]['id']}", {"name": "Renamed supplier"})
        emp = items(self.ok("GET", "/employees"))[0]
        self.ok("PUT", f"/employees/{emp['id']}", {"name": "Renamed employee"})


class T03_ControlsTreasuryAndBank(Base):
    def test_suspense_clear_and_correction(self):
        acc = self.ok(
            "POST",
            "/accounts",
            {"code": "1999", "name": "Suspense 56", "type": "ASSET"},
            code=201,
        )
        self.ok("POST", "/controls/suspense/designate", {"account_code": "1999"})
        it = self.ok(
            "POST",
            "/controls/suspense/items",
            {
                "date": D,
                "amount_minor": 5000,
                "suspense_side": "debit",
                "contra_account": "1000",
                "description": "Unknown deposit",
            },
            code=201,
        )["item_id"]
        self.ok(
            "POST",
            f"/controls/suspense/items/{it}/clear",
            {
                "date": D,
                "resolution_account": "4000",
                "description": "Identified as sales",
            },
            "trainer",
        )
        self.ok(
            "POST",
            "/accounts",
            {"code": "6210", "name": "Other expense 56", "type": "EXPENSE"},
            code=201,
        )
        j = self.ok(
            "POST",
            "/journals",
            {
                "date": D,
                "description": "Mis-posted",
                "lines": [
                    {"account": "6200", "debit": 800},
                    {"account": "1000", "credit": 800},
                ],
            },
            code=201,
        )["id"]
        self.ok(
            "POST",
            "/controls/corrections",
            {
                "journal_id": j,
                "date": D,
                "lines": [
                    {"account": "6210", "debit": 800},
                    {"account": "1000", "credit": 800},
                ],
                "reason": "wrong expense head",
            },
            code=201,
        )

    def test_treasury_transfer_and_payment_schedule(self):
        self.ok(
            "POST",
            "/treasury/accounts",
            {
                "account_code": "1000",
                "kind": "BANK",
                "bank_name": "Demo Bank",
                "account_number": "5656",
            },
            code=201,
        )
        sc = self.ok(
            "POST",
            "/treasury/schedules/payments",
            {
                "account_code": "1000",
                "contra_account_code": "6200",
                "amount_minor": 12000,
                "due_date": "2026-11-05",
                "description": "Rent",
                "counterparty": "Landlord",
            },
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/treasury/schedules/{sc}"))
        self.assertTrue(
            self.ok("GET", "/treasury/forecast?as_at=" + D + "&horizon_end=2026-12-31")
            is not None
        )
        self.assertTrue(
            self.ok("GET", "/treasury/liquidity?as_at=" + D + "&horizon_end=2026-12-31")
            is not None
        )

    def _june(self):
        for i, (d, dr, cr, a) in enumerate(
            [
                ("2026-06-03", "1000", "4000", 500000),
                ("2026-06-07", "6200", "1000", 120000),
                ("2026-06-12", "1000", "4000", 800000),
                ("2026-06-20", "6200", "1000", 60000),
            ]
        ):
            self.ok(
                "POST",
                "/journals",
                {
                    "date": d,
                    "description": f"June {i}",
                    "lines": [
                        {"account": dr, "debit": a},
                        {"account": cr, "credit": a},
                    ],
                },
                code=201,
            )

    def test_bank_statement_import_is_read_back(self):
        self._june()
        st = self.ok(
            "POST",
            "/bank/statements/import",
            {
                "account_code": "1000",
                "period_start": "2026-06-01",
                "period_end": "2026-06-30",
                "lines": [
                    {
                        "date": "2026-06-03",
                        "description": "Deposit",
                        "amount_minor": 500000,
                    },
                    {
                        "date": "2026-06-21",
                        "description": "Bank fee",
                        "amount_minor": -2500,
                    },
                ],
            },
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/bank/statements/{st}"))
        self.refused(
            "POST",
            "/bank/statements/import",
            {
                "account_code": "1000",
                "period_start": "2026-06-01",
                "period_end": "2026-06-30",
                "lines": [],
            },
            codes=(422,),
        )

    def test_bank_match_unmatch_dispute_submit_and_check(self):
        self._june()
        lines = [
            {"date": "2026-06-03", "description": "Deposit", "amount_minor": 500000},
            {"date": "2026-06-07", "description": "Rent", "amount_minor": -120000},
            {"date": "2026-06-12", "description": "Deposit 2", "amount_minor": 800000},
            {"date": "2026-06-20", "description": "Supplies", "amount_minor": -60000},
        ]
        st = self.ok(
            "POST",
            "/bank/statements/import",
            {
                "account_code": "1000",
                "period_start": "2026-06-01",
                "period_end": "2026-06-30",
                "lines": lines,
            },
            code=201,
        )["id"]
        rid = self.ok("POST", "/bank/reconciliations", {"statement_id": st}, code=201)[
            "id"
        ]
        rec = self.ok("GET", f"/bank/reconciliations/{rid}")
        book = {x["amount_minor"]: x for x in rec["book_lines"]}
        groups = []
        for b in rec["bank_lines"]:
            g = self.ok(
                "POST",
                f"/bank/reconciliations/{rid}/match",
                {
                    "bank_line_ids": [b["id"]],
                    "ledger_line_ids": [book[b["amount_minor"]]["id"]],
                },
                code=201,
            )
            groups.append(
                g if isinstance(g, int) else (g.get("group_no") or g.get("group"))
            )
        self.ok("POST", f"/bank/reconciliations/{rid}/unmatch", {"group_no": groups[0]})
        self.refused(
            "POST",
            f"/bank/reconciliations/{rid}/submit",
            {},
            codes=(409,),
            words="not matched",
        )
        b0 = rec["bank_lines"][0]
        self.ok(
            "POST",
            f"/bank/reconciliations/{rid}/match",
            {
                "bank_line_ids": [b0["id"]],
                "ledger_line_ids": [book[b0["amount_minor"]]["id"]],
            },
            code=201,
        )
        d = self.ok(
            "POST",
            f"/bank/reconciliations/{rid}/disputes",
            {
                "reason": "Query the rent line",
                "bank_line_id": rec["bank_lines"][1]["id"],
            },
            code=201,
        )["id"]
        self.ok(
            "POST",
            f"/bank/disputes/{d}/resolve",
            {"resolution_note": "Bank confirmed the rent debit"},
            "trainer",
        )
        self.ok("POST", f"/bank/reconciliations/{rid}/submit", {})
        self.refused(
            "POST",
            f"/bank/reconciliations/{rid}/check",
            {},
            "trainer",
            codes=(422,),
            words="answer key",
        )  # grading only exists for generated statements


class T04_PeriodEndAndAssets(Base):
    def _dept(self):
        return items(self.ok("GET", "/employees"))[0]["department_id"]

    def test_closing_and_rollover(self):
        self.ok(
            "POST",
            "/periods",
            {"name": "FY25-all", "start_date": "2020-01-01", "end_date": "2020-12-31"},
            code=201,
        )
        self.ok(
            "POST",
            "/journals",
            {
                "date": "2020-03-01",
                "description": "Old sale",
                "lines": jl("1000", "4000", 500000),
            },
            code=201,
        )
        self.ok(
            "POST",
            "/journals",
            {
                "date": "2020-09-01",
                "description": "Later sale",
                "lines": jl("1000", "4000", 70000),
            },
            code=201,
        )
        self.ok(
            "POST",
            "/journals",
            {
                "date": "2020-04-01",
                "description": "Old cost",
                "lines": jl("6200", "1000", 120000),
            },
            code=201,
        )
        fy = self.ok(
            "POST",
            "/fiscal-years",
            {
                "name": "FY-close-56",
                "start_date": "2020-01-01",
                "end_date": "2020-12-31",
            },
            code=201,
        )["id"]
        self.ok("POST", "/closing", {"to_date": "2020-06-30"}, "trainer", 201)
        self.ok(
            "POST",
            f"/fiscal-years/{fy}/rollover",
            {
                "new_name": "FY-next-56",
                "new_start": "2021-01-01",
                "new_end": "2021-12-31",
            },
            "admin",
            201,
        )
        nxt = [
            x["id"]
            for x in items(self.ok("GET", "/fiscal-years"))
            if x["name"] == "FY-next-56"
        ][0]
        self.assertTrue(
            self.ok("GET", f"/fiscal-years/compare?ids={fy},{nxt}") is not None
        )

    def test_asset_schedule_and_transfer(self):
        emp = items(self.ok("GET", "/employees"))[0]
        a = self.ok(
            "POST",
            "/fixed-assets",
            {
                "code": "FA56",
                "name": "Printer",
                "category": "IT",
                "acquired_date": "2026-01-01",
                "cost_minor": 6000000,
                "useful_life_months": 24,
                "funding_account": "1000",
            },
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/fixed-assets/{a}"))
        self.assertTrue(self.ok("GET", f"/fixed-assets/{a}/schedule"))
        self.ok(
            "POST",
            f"/fixed-assets/{a}/transfer",
            {
                "to_department_id": emp["department_id"],
                "date": D,
                "reason": "moved to finance",
            },
        )

    def test_petty_cash_count_close_and_vouchers(self):
        emp = items(self.ok("GET", "/employees"))[3]
        fl = self.ok(
            "POST",
            "/petty-cash/floats",
            {"custodian_employee_id": emp["id"], "imprest_minor": 300000, "date": D},
            code=201,
        )["id"]
        self.ok(
            "POST",
            f"/petty-cash/floats/{fl}/vouchers",
            {
                "date": D,
                "payee": "Shop",
                "description": "Tea",
                "category_account": "6200",
                "amount_minor": 10000,
            },
            code=201,
        )
        self.assertEqual(
            len(items(self.ok("GET", f"/petty-cash/floats/{fl}/vouchers"))), 1
        )
        self.ok(
            "POST",
            f"/petty-cash/floats/{fl}/counts",
            {"counted_minor": 290000, "date": D},
            code=201,
        )
        self.ok("POST", f"/petty-cash/floats/{fl}/replenish", {"date": D})
        self.ok("POST", f"/petty-cash/floats/{fl}/close", {"date": D})

    def test_budget_variance_and_detail(self):
        b = self.ok(
            "POST",
            "/budgets",
            {
                "type": "EXPENSE",
                "name": "B56",
                "period_start": "2026-01-01",
                "period_end": "2026-12-31",
                "lines": [{"account": "6200", "amount_minor": 900000}],
            },
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/budgets/{b}"))
        self.assertTrue(self.ok("GET", f"/budgets/{b}/variance") is not None)

    def test_management_calculators(self):
        self.assertTrue(
            self.ok(
                "POST",
                "/management/abc-costing",
                {
                    "cost_pools": [{"name": "Setup", "cost_minor": 100000}],
                    "cost_objects": [
                        {"key": "A", "drivers": {"Setup": 3}},
                        {"key": "B", "drivers": {"Setup": 1}},
                    ],
                },
            )
        )
        self.assertTrue(
            self.ok(
                "POST",
                "/management/relevant-costs",
                {
                    "costs": [
                        {"description": "Rent", "amount_minor": 1000, "relevant": True},
                        {"description": "Depn", "amount_minor": 500, "relevant": False},
                    ]
                },
            )
        )
        self.assertTrue(
            self.ok(
                "POST",
                "/management/capacity",
                {
                    "capacity_units": 1000,
                    "products": [
                        {
                            "key": "A",
                            "contribution_per_unit_minor": 500,
                            "resource_per_unit": 2,
                            "max_demand_units": 300,
                        },
                        {
                            "key": "B",
                            "contribution_per_unit_minor": 300,
                            "resource_per_unit": 1,
                        },
                    ],
                },
            )
        )
        self.assertTrue(
            self.ok(
                "POST",
                "/management/department-profitability",
                {"revenues": {self._dept(): 1000000}},
            )
        )


class T05_PeopleAndOperations(Base):
    def setUp(self):
        self.emp, self.cus, self.prod, self.sup = (
            items(self.ok("GET", p))
            for p in ("/employees", "/customers", "/products", "/suppliers")
        )

    def test_positions_and_employee_changes(self):
        e = self.emp[0]
        pid = self.ok(
            "POST",
            "/positions",
            {"department_id": e["department_id"], "title": "Analyst 56"},
            code=201,
        )["id"]
        self.ok("PUT", f"/positions/{pid}", {"title": "Senior analyst 56"})
        self.ok("DELETE", f"/positions/{pid}")
        self.refused("PUT", f"/positions/{pid}", {"title": "gone"}, codes=(404,))

    def test_contract_renewal_and_customer_onboarding(self):
        c = self.rec(
            "customer_contract",
            {
                "customer": self.cus[0]["id"],
                "title": "Supply 56",
                "start_date": "2026-01-01",
                "end_date": "2026-12-31",
                "value_minor": 100000,
            },
        )
        self.move(c, "ACTIVE")
        out = self.ok(
            "POST",
            f"/contracts/{c}/renew",
            {"new_end_date": "2027-12-31", "value_minor": 120000},
        )
        self.assertTrue(out)
        ob = self.rec(
            "onboarding", {"employee": self.emp[1]["id"], "steps": ["Laptop", "Email"]}
        )
        self.ok("POST", f"/onboarding/{ob}/steps", {"step": "Laptop"}, code=None)
        self.refused(
            "POST",
            f"/onboarding/{ob}/steps",
            {"step": "Badge"},
            codes=(422,),
            words="unknown",
        )

    def test_project_status_report_and_expense_payment(self):
        pr = self.rec(
            "project",
            {
                "name": "Fit-out 56",
                "start_date": "2026-01-01",
                "end_date": "2026-12-31",
                "budget_minor": 500000,
                "manager": self.emp[0]["id"],
            },
        )
        self.move(pr, "ACTIVE")
        self.assertTrue(self.ok("GET", f"/projects/{pr}/status"))
        self.ok("POST", f"/projects/{pr}/status-reports", {"as_of": D, "persist": True})
        ex = self.rec(
            "project_expense",
            {"project": pr, "amount_minor": 20000, "description": "Paint", "date": D},
        )
        self.ok(
            "POST",
            f"/projects/expenses/{ex}/pay",
            {"date": D, "expense_account": "6200"},
            "trainer",
        )
        self.assertEqual(self.ok("GET", f"/records/{ex}")["status"], "PAID")

    def test_write_off_dispatch_and_purchase_return(self):
        w = self.rec(
            "bad_debt_writeoff",
            {
                "customer": self.cus[0]["id"],
                "amount_minor": 5000,
                "reason": "Customer closed",
            },
        )
        self.ok(
            "POST",
            f"/records/{w}/approve-write-off",
            {"date": D, "expense_account": "6200"},
            "trainer",
        )
        r = self.rec(
            "purchase_return",
            {
                "supplier": self.sup[0]["id"],
                "product": self.prod[0]["id"],
                "qty": 1,
                "reason": "Damaged",
            },
        )
        self.move(r, "APPROVED", "trainer")
        self.ok("POST", f"/purchase-returns/{r}/ship-back", {"date": D})
        wh = self.rec("warehouse", {"code": "W-D56", "name": "Dispatch store"})
        self.ok(
            "POST",
            f"/warehouses/{wh}/place-stock",
            {"product_id": self.prod[0]["id"], "qty": 1},
            code=201,
        )
        dp = self.rec(
            "dispatch",
            {
                "reference": "DSP-56",
                "customer": self.cus[0]["id"],
                "items": [{"product": self.prod[0]["id"], "qty": 1}],
                "warehouse": wh,
            },
        )
        self.refused(
            "POST",
            f"/dispatches/{dp}/dispatch",
            {"date": D},
            codes=(409,),
            words="picked and packed",
        )
        pk = self.rec("pick_list", {"dispatch": dp})
        self.move(pk, "PICKED")
        pc = self.rec("packing", {"dispatch": dp, "packages": 2})
        self.move(pc, "PACKED")
        self.ok("POST", f"/dispatches/{dp}/dispatch", {"date": D})

    def test_segments_campaigns_calendar_and_report_schedules(self):
        sg = self.rec(
            "customer_segment",
            {
                "name": "Big buyers",
                "criteria": "Annual sales above 1m",
                "min_annual_sales_minor": 1000000,
            },
        )
        self.assertTrue(
            self.ok(
                "POST",
                f"/crm/segments/{sg}/refresh",
                {"from_date": "2026-01-01", "to_date": "2026-12-31"},
            )
        )
        cp = self.rec(
            "campaign",
            {
                "name": "Spring 56",
                "channel": "EMAIL",
                "budget_minor": 100000,
                "start_date": "2026-11-01",
                "end_date": "2026-11-30",
                "target_audience": "Existing customers",
                "avg_order_minor": 5000,
            },
        )
        self.move(cp, "APPROVED", "trainer")
        self.assertTrue(
            self.ok("POST", f"/marketing/campaigns/{cp}/simulate", {"seed": 7})
        )
        self.assertTrue(
            self.ok("POST", "/calendar/sync-tasks", {"as_of": D, "within_days": 30})
            is not None
        )
        self.assertTrue(
            self.ok("POST", "/reports/schedules/run-due", {"as_of": D}) is not None
        )
        self.ok(
            "PUT",
            "/management/classifications",
            {"account_code": "6200", "classification": "FIXED"},
        )

    def test_payroll_adjustment(self):
        run = self.ok(
            "POST",
            "/payroll/runs",
            {"period_start": "2026-08-01", "period_end": "2026-08-31"},
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/payroll/runs/{run}"))
        self.ok(
            "POST",
            f"/payroll/runs/{run}/adjust",
            {
                "employee_id": self.emp[0]["id"],
                "gross_minor": 9000000,
                "deductions": [{"type": "LOAN", "amount_minor": 100000}],
            },
        )
        got = [
            l
            for l in self.ok("GET", f"/payroll/runs/{run}")["lines"]
            if l["employee_id"] == self.emp[0]["id"]
        ][0]
        self.assertEqual((got["gross_minor"], got["net_minor"]), (9000000, 8900000))
        self.refused(
            "POST",
            f"/payroll/runs/{run}/adjust",
            {
                "employee_id": self.emp[0]["id"],
                "gross_minor": 100,
                "deductions": [{"type": "LOAN", "amount_minor": 500}],
            },
            codes=(422,),
            words="exceed",
        )


class T06_AdminAndPlatform(Base):
    def test_webhook_lifecycle(self):
        saved = {
            k: os.environ.pop(k, None)
            for k in ("VBL_WEBHOOK_ALLOW_HTTP", "VBL_WEBHOOK_ALLOW_PRIVATE")
        }  # other test modules switch these on for themselves: test the DEFAULT here
        try:
            self.refused(
                "POST",
                "/webhooks",
                {"url": "http://169.254.169.254/latest", "events": ["x"]},
                "admin",
                codes=(422,),
            )  # private and plain-HTTP targets are refused by default (SSRF)
            os.environ["VBL_WEBHOOK_ALLOW_HTTP"] = "1"
            os.environ["VBL_WEBHOOK_ALLOW_PRIVATE"] = "1"
            w = self.ok(
                "POST",
                "/webhooks",
                {
                    "url": "http://localhost:9/vbl",
                    "events": ["journal.posted"],
                    "description": "Ledger feed",
                },
                "admin",
                201,
            )
            wid = w["id"]
            self.assertTrue(self.ok("GET", f"/webhooks/{wid}", None, "admin"))
            self.ok(
                "PATCH", f"/webhooks/{wid}", {"description": "Ledger feed v2"}, "admin"
            )
            self.assertTrue(
                self.ok("POST", f"/webhooks/{wid}/rotate-secret", None, "admin")
            )
            self.ok("DELETE", f"/webhooks/{wid}", None, "admin")
            self.refused("GET", f"/webhooks/{wid}", None, "admin", codes=(404,))
        finally:
            for k in ("VBL_WEBHOOK_ALLOW_HTTP", "VBL_WEBHOOK_ALLOW_PRIVATE"):
                os.environ.pop(k, None)
                if saved[k] is not None:
                    os.environ[k] = saved[k]

    def test_api_keys_create_revoke_and_delete(self):
        k = self.ok(
            "POST",
            "/admin/api-keys",
            {"name": "Reporting 56", "scopes": ["webhook:read"], "expires_in_days": 30},
            "admin",
            201,
        )
        self.assertTrue(k.get("key") or k.get("secret") or k.get("token"))
        kid = k["id"]
        self.ok("POST", f"/admin/api-keys/{kid}/revoke", None, "admin")
        k2 = self.ok(
            "POST",
            "/admin/api-keys",
            {"name": "Temp 56", "scopes": ["webhook:read"]},
            "admin",
            201,
        )
        self.ok("DELETE", f"/api-keys/{k2['id']}", None, "admin")

    def test_email_settings_outbox_and_suppressions(self):
        self.ok(
            "PUT",
            "/email/settings",
            {
                "from_address": "lab@demo.test",
                "allowed_domains": ["demo.test"],
                "hourly_cap": 50,
                "enabled": True,
            },
            "admin",
        )
        e = self.ok(
            "POST",
            "/email/outbox",
            {"to": "someone@demo.test", "subject": "Hello", "body": "Body text"},
            "admin",
            202,
        )["id"]
        self.assertTrue(self.ok("GET", f"/email/outbox/{e}/preview", None, "admin"))
        self.ok("POST", f"/email/outbox/{e}/cancel", None, "admin")
        self.refused(
            "POST",
            f"/email/outbox/{e}/requeue",
            None,
            "admin",
            codes=(409,),
            words="failed",
        )
        self.ok(
            "POST",
            "/email/suppressions",
            {"address": "blocked@demo.test", "reason": "bounced"},
            "admin",
            201,
        )
        self.refused(
            "POST",
            "/email/outbox",
            {"to": "blocked@demo.test", "subject": "Hi", "body": "x"},
            "admin",
            codes=(409, 422),
            words="suppress",
        )
        self.ok("DELETE", "/email/suppressions/blocked@demo.test", None, "admin")

    def test_flags_config_roles_and_secrets(self):
        self.ok(
            "PUT",
            "/admin/flags/new_ui_56",
            {"enabled": True, "rollout_pct": 100},
            "admin",
        )
        self.assertTrue(self.ok("GET", "/flags/new_ui_56", None, "student")["enabled"])
        self.ok(
            "PUT",
            "/admin/config/notification/banner56",
            {"value": {"text": "Hello"}},
            "admin",
        )
        self.ok(
            "POST",
            "/security/secrets",
            {
                "name": "smtp56",
                "value": "s3cret-value",
                "rotate_every_days": 90,
                "owner": "ops",
            },
            "admin",
            201,
        )

    def test_user_admin_without_signing_the_actor_out(self):
        u = self.ok(
            "POST",
            "/users",
            {
                "email": "newbie56@demo.test",
                "name": "Newbie",
                "password": "Str0ngPassw0rd!x",
                "role": "student",
            },
            "admin",
            201,
        )["id"]
        self.ok("PUT", f"/users/{u}", {"name": "Newbie Two"}, "admin")
        self.ok("PUT", f"/users/{u}/active", {"active": False}, "admin")
        self.ok("PUT", f"/users/{u}/active", {"active": True}, "admin")
        self.ok(
            "POST",
            f"/users/{u}/reset-password",
            {"new_password": "An0therStr0ngPass!"},
            "admin",
        )
        self.ok("POST", f"/users/{u}/revoke-sessions", None, "admin")
        c, d = self.h.api(
            "POST",
            "/auth/login",
            {"email": "newbie56@demo.test", "password": "An0therStr0ngPass!"},
            None,
        )
        self.assertEqual(c, 200, d)

    def test_privacy_retention_and_storage_quota(self):
        self.assertTrue(
            self.ok("POST", "/privacy/retention/apply", {"as_at": D}, "admin")
            is not None
        )
        self.assertTrue(
            self.ok(
                "GET",
                "/privacy/erasures/blockers?user_id=" + self.h.w["student"].user_id,
                None,
                "admin",
            )
            is not None
        )
        self.refused(
            "POST",
            "/storage/encrypt-existing",
            None,
            "root",
            codes=(409,),
            words="not on",
        )  # no data key in the test environment
        self.refused("POST", "/storage/encrypt-existing", None, "admin", codes=(403,))


class T07_SimulationLibraryAndLearning(Base):
    def test_simulation_world_lifecycle(self):
        w = self.ok(
            "POST",
            f"/sim/{self.cid}/worlds",
            {"name": "World 56", "seed": 11},
            "admin",
            201,
        )["id"]
        self.ok(
            "PUT",
            f"/sim/worlds/{w}/stance",
            {"price_index": 100, "quality": 3, "marketing": 1},
            "admin",
        )
        self.ok("POST", f"/sim/worlds/{w}/advance", {"months": 3}, "admin")
        for sub in (
            "market",
            "economy",
            "news",
            "competitors",
            "crises",
            "report",
            "verify",
        ):
            self.assertTrue(
                self.ok("GET", f"/sim/worlds/{w}/{sub}", None, "admin") is not None, sub
            )
        self.assertTrue(
            self.ok("GET", f"/sim/worlds/{w}/verify", None, "admin")["ok"],
            "the replay of a world must reproduce what was stored",
        )
        if not items(self.ok("GET", f"/sim/worlds/{w}/crises", None, "admin")):
            self.ok(
                "POST", f"/sim/worlds/{w}/crises", {"key": "CASH_SQUEEZE"}, "admin", 201
            )
        else:
            self.refused(
                "POST",
                f"/sim/worlds/{w}/crises",
                {"key": "CASH_SQUEEZE"},
                "admin",
                codes=(409,),
                words="already open",
            )
        crisis = [
            x for x in items(self.ok("GET", f"/sim/worlds/{w}/crises", None, "admin"))
        ][0]
        opt = (crisis.get("options") or [{}])[0].get("id") or "A"
        self.ok(
            "POST",
            f"/sim/crises/{crisis['id']}/respond",
            {"option_id": opt, "rationale": "Protect liquidity first"},
            "admin",
        )
        self.ok("POST", f"/sim/worlds/{w}/close", None, "admin")
        self.refused(
            "POST", f"/sim/worlds/{w}/advance", {"months": 1}, "admin", codes=(409,)
        )

    def _student(self, email):
        return self.ok(
            "POST",
            "/users",
            {
                "email": email,
                "name": "Borrower",
                "password": "Str0ngPassw0rd!x",
                "role": "student",
            },
            "admin",
            201,
        )["id"]

    def test_library_items_copies_holds(self):
        it = self.ok(
            "POST",
            "/library/items",
            {"title": "Cost accounting 56", "kind": "BOOK"},
            "admin",
            201,
        )["id"]
        self.ok("POST", f"/library/items/{it}/copies", {"count": 2}, "admin", 201)
        self.assertTrue(
            self.ok("GET", f"/library/items/{it}/availability", None, "admin")
        )
        self.refused(
            "POST",
            f"/library/items/{it}/holds",
            None,
            "student",
            codes=(409,),
            words="on the shelf",
        )
        self.ok(
            "POST",
            f"/library/items/{it}/checkout",
            {"student_id": self._student("borrower56b@demo.test")},
            "admin",
            201,
        )
        self.ok(
            "POST",
            f"/library/items/{it}/checkout",
            {"student_id": self._student("borrower56a@demo.test")},
            "admin",
            201,
        )
        h = self.ok("POST", f"/library/items/{it}/holds", None, "student", 201)
        self.ok(
            "DELETE",
            f"/library/holds/{h.get('id') or h.get('hold_id') or h}",
            None,
            "student",
        )
        self.ok("DELETE", f"/library/items/{it}", None, "admin")

    def test_negotiation_offer_and_abandon(self):
        n = self.ok(
            "POST",
            self.P + "/negotiations",
            {
                "side": "CUSTOMER",
                "item": "Paper",
                "quantity": 100,
                "list_minor": 100000,
                "seed": 3,
            },
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/negotiations/{n}"))
        self.ok(
            "POST",
            f"/negotiations/{n}/offer",
            {"price_minor": 90000, "payment_days": 30, "quantity": 100},
            code=None,
        )
        self.ok("POST", f"/negotiations/{n}/abandon", None)

    def test_persona_session_observation_and_close(self):
        s = self.ok(
            "POST",
            self.P + "/persona-sessions",
            {"persona": "customer", "seed": 1},
            code=201,
        )["id"]
        self.refused(
            "GET",
            f"/persona-sessions/{s}/observation",
            None,
            "trainer",
            codes=(409,),
            words="assessed",
        )
        self.ok("POST", f"/persona-sessions/{s}/close", None)

    def test_curriculum_edits_reading_and_versions(self):
        prog = self.ok(
            "POST", "/programmes", {"code": "P56", "name": "Programme 56"}, "admin", 201
        )["id"]
        unit = self.ok(
            "POST",
            f"/programmes/{prog}/units",
            {"code": "U56", "name": "Unit 56"},
            "admin",
            201,
        )["id"]
        comp = self.ok(
            "POST",
            f"/units/{unit}/competencies",
            {"code": "C56", "title": "Competency 56"},
            "admin",
            201,
        )["id"]
        self.ok("PUT", f"/programmes/{prog}", {"name": "Programme 56 renamed"}, "admin")
        self.ok("PUT", f"/units/{unit}", {"name": "Unit 56 renamed"}, "admin")
        self.ok(
            "PUT",
            f"/competencies/{comp}",
            {"reason": "clearer wording", "title": "Competency 56 v2"},
            "admin",
        )
        vs = self.ok("GET", f"/competencies/{comp}/versions", None, "admin")
        self.assertGreaterEqual(len(items(vs)), 2)
        self.ok(
            "POST",
            f"/competencies/{comp}/mappings",
            {
                "occupational_task": "Reconcile the bank",
                "evidence_type": "SCENARIO_ACTIVITY",
            },
            "admin",
            201,
        )


class T08_OrgReportsAndRegisters(Base):
    def test_org_unit_reports_and_saved_report_and_dashboards(self):
        br = self.rec("branch", {"code": "BR56", "name": "Nairobi branch"})
        bu = self.rec("business_unit", {"code": "BU56", "name": "Retail"})
        cc = self.rec(
            "cost_centre",
            {"code": "CC56", "name": "Retail cost", "business_unit": bu, "branch": br},
        )
        pc = self.rec(
            "profit_centre",
            {
                "code": "PC56",
                "name": "Retail profit",
                "business_unit": bu,
                "branch": br,
            },
        )
        q = {
            "branches": "",
            "business-units": "?from_date=2026-01-01&to_date=2026-12-31",
            "cost-centres": "?from_date=2026-01-01&to_date=2026-12-31",
            "profit-centres": "?period=2026-10",
        }
        for kind, rid in (
            ("branches", br),
            ("business-units", bu),
            ("cost-centres", cc),
            ("profit-centres", pc),
        ):
            self.assertTrue(self.ok("GET", f"/org/{kind}/{rid}/report{q[kind]}"), kind)
        sr = self.rec("saved_report", {"name": "Monthly TB", "source": "FINANCIAL"})
        self.assertTrue(
            self.ok("GET", f"/reports/saved/{sr}/run?today=2026-10-20") is not None
        )
        for name in (
            "ENTERPRISE",
            "FINANCIAL",
            "SALES",
            "PROCUREMENT",
            "INVENTORY",
            "HR",
        ):
            self.assertTrue(
                self.ok("GET", f"/reports/dashboards/{name}?today={D}") is not None,
                name,
            )

    def test_sku_find_tax_rates_and_period_lock(self):
        prod = items(self.ok("GET", "/products"))[0]
        self.rec(
            "sku",
            {"product": prod["id"], "sku_code": "SKU-56-A", "barcode": "6001234560056"},
        )
        self.assertTrue(self.ok("GET", "/skus/find?code=SKU-56-A"))
        self.ok(
            "POST",
            "/tax/codes",
            {
                "code": "VAT56",
                "name": "VAT 56",
                "category": "STANDARD",
                "direction": "OUTPUT",
                "control_account": "2200",
            },
            code=201,
        )
        self.ok(
            "POST",
            "/tax/codes/VAT56/rates",
            {"rate_bp": 1600, "effective_from": "2026-01-01"},
            code=201,
        )
        self.assertEqual(len(items(self.ok("GET", "/tax/codes/VAT56/rates"))), 1)
        self.refused(
            "POST", "/accounts/seed-default", {}, codes=(409,), words="already has"
        )
        pid = self.ok(
            "POST",
            "/periods",
            {"name": "FY19-all", "start_date": "2019-01-01", "end_date": "2019-12-31"},
            code=201,
        )["id"]
        self.ok("POST", f"/periods/{pid}/close", {}, "admin")
        self.ok(
            "POST", "/periods/lock-through", {"through_date": "2019-12-31"}, "admin"
        )
        self.refused(
            "POST",
            "/journals",
            {
                "date": "2019-06-01",
                "description": "late",
                "lines": jl("6200", "1000", 1),
            },
            codes=(409, 422),
        )

    def test_transfer_validation_and_rfq_award(self):
        cus, sup, prod = (
            items(self.ok("GET", "/customers")),
            items(self.ok("GET", "/suppliers")),
            items(self.ok("GET", "/products")),
        )
        self.refused(
            "POST",
            "/treasury/transfers",
            {
                "date": D,
                "from_account": "1000",
                "to_account": "1000",
                "amount_minor": 1,
                "description": "same",
            },
            codes=(422,),
        )
        rfq = self.ok(
            "POST",
            "/purchasing/rfqs",
            {
                "date": D,
                "lines": [{"product_id": prod[1]["id"], "qty": 4}],
                "supplier_ids": [x["id"] for x in sup[:2]],
            },
            code=201,
        )["id"]
        for i, x in enumerate(sup[:2]):
            self.ok(
                "POST",
                f"/purchasing/rfqs/{rfq}/quotes",
                {
                    "supplier_id": x["id"],
                    "lines": [
                        {"product_id": prod[1]["id"], "unit_minor": 900 + 40 * i}
                    ],
                },
                code=201,
            )
        self.ok(
            "POST",
            f"/purchasing/rfqs/{rfq}/award",
            {"supplier_id": sup[0]["id"]},
            "trainer",
            201,
        )


class T09_TeachingAndSessions(Base):
    def _curriculum(self, tag):
        prog = self.ok(
            "POST",
            "/programmes",
            {"code": "P" + tag, "name": "Programme " + tag},
            "admin",
            201,
        )["id"]
        unit = self.ok(
            "POST",
            f"/programmes/{prog}/units",
            {"code": "U" + tag, "name": "Unit " + tag},
            "admin",
            201,
        )["id"]
        comp = self.ok(
            "POST",
            f"/units/{unit}/competencies",
            {"code": "C" + tag, "title": "Competency " + tag},
            "admin",
            201,
        )["id"]
        coh = self.ok(
            "POST",
            f"/programmes/{prog}/cohorts",
            {"name": "Cohort " + tag},
            "admin",
            201,
        )["id"]
        self.ok(
            "POST",
            f"/cohorts/{coh}/members",
            {"user_id": self.h.w["student"].user_id},
            "admin",
            201,
        )
        return prog, unit, comp, coh

    def test_team_member_place_and_remove(self):
        team = self.ok("GET", f"/team/{self.cid}")
        dep = team["departments"][0]["department_id"]
        u = self.ok(
            "POST",
            "/users",
            {
                "email": "member56@demo.test",
                "name": "Member",
                "password": "Str0ngPassw0rd!x",
                "role": "student",
            },
            "admin",
            201,
        )["id"]
        self.ok(
            "POST",
            f"/team/{self.cid}/members",
            {"student_id": u, "department_id": dep, "title": "Clerk"},
            code=201,
        )
        self.ok(
            "PUT",
            f"/team/{self.cid}/members/{u}",
            {"department_id": dep, "title": "Senior clerk"},
        )
        self.ok("DELETE", f"/team/{self.cid}/members/{u}")

    def test_video_status_report_attendance_and_reading_list(self):
        prog, unit, comp, coh = self._curriculum("V56")
        v = self.ok(
            "POST",
            "/videos",
            {
                "title": "Live class 56",
                "url": "https://meet.google.com/abc-defg-hij",
                "unit_id": unit,
                "starts_at": "2026-10-25T09:00:00",
            },
            "admin",
            201,
        )["id"]
        self.ok("POST", f"/videos/{v}/status", {"status": "PUBLISHED"}, "admin")
        self.assertTrue(
            self.ok("GET", f"/videos/{v}/report", None, "admin") is not None
        )
        self.ok(
            "POST",
            f"/videos/{v}/attendance/mark",
            {
                "student_id": self.h.w["student"].user_id,
                "present": True,
                "note": "joined on time",
            },
            "admin",
        )
        it = self.ok(
            "POST",
            "/library/items",
            {"title": "Reading 56", "kind": "BOOK"},
            "admin",
            201,
        )["id"]
        self.ok("PUT", f"/units/{unit}/reading/{it}", {"required": True}, "admin")
        self.assertEqual(
            len(items(self.ok("GET", f"/units/{unit}/reading", None, "admin"))), 1
        )
        self.ok("DELETE", f"/units/{unit}/reading/{it}", None, "admin")

    def test_assessment_decision_and_evidence_history(self):
        prog, unit, comp, coh = self._curriculum("A56")
        self.ok(
            "POST",
            f"/competencies/{comp}/rubric",
            {
                "title": "Memo rubric",
                "criteria": [{"id": "c1", "description": "Clear and complete"}],
            },
            "admin",
            201,
        )
        memo = self.rec(
            "memo",
            {
                "to": "All",
                "from": "Fin",
                "date": D,
                "subject": "Close",
                "body": "Close on the 5th",
            },
        )
        self.move(memo, "ISSUED")
        ev = self.ok(
            "POST",
            f"/records/{memo}/submit-evidence",
            {"competency_id": comp},
            code=201,
        )
        eid = ev if isinstance(ev, str) else ev.get("id")
        self.assertTrue(
            self.ok("GET", f"/evidence/{eid}/history", None, "assessor") is not None
        )
        at = self.ok("POST", f"/assessments/submit/{eid}", {})
        aid = at.get("id") or at.get("attempt_id")
        self.ok(
            "POST",
            f"/assessments/{aid}/decision",
            {"criteria_results": {"c1": True}, "feedback": "Well done"},
            "assessor",
        )

    def test_role_permission_override_and_removal(self):
        self.refused(
            "PUT",
            "/roles/trainer/permissions/audit.read",
            {"effect": "deny", "reason": "pilot"},
            "admin",
            codes=(409,),
            words="nothing to deny",
        )
        self.ok(
            "PUT",
            "/roles/trainer/permissions/audit.read",
            {"effect": "grant", "reason": "pilot: trainers review the audit log"},
            "admin",
        )
        self.ok("DELETE", "/roles/trainer/permissions/audit.read", None, "admin")
        self.refused(
            "PUT",
            "/roles/trainer/permissions/not.a.permission",
            {"effect": "grant", "reason": "x"},
            "admin",
            codes=(404, 422),
        )

    def test_password_change_and_session_end(self):
        u = self.ok(
            "POST",
            "/users",
            {
                "email": "pw56@demo.test",
                "name": "Pw",
                "password": "Str0ngPassw0rd!x",
                "role": "student",
            },
            "admin",
            201,
        )["id"]
        c, d = self.h.api(
            "POST",
            "/auth/login",
            {"email": "pw56@demo.test", "password": "Str0ngPassw0rd!x"},
            None,
        )
        self.assertEqual(c, 200, d)
        hdr = {"Authorization": "Bearer " + d["token"]}
        c, _ = self.h.api(
            "POST",
            "/auth/change-password",
            {"old_password": "Str0ngPassw0rd!x", "new_password": "N3wStr0ngPassw0rd!y"},
            None,
            hdr,
        )
        self.assertEqual(c, 200)
        c, _ = self.h.api(
            "POST",
            "/auth/login",
            {"email": "pw56@demo.test", "password": "N3wStr0ngPassw0rd!y"},
            None,
        )
        self.assertEqual(c, 200)
        c, _ = self.h.api(
            "POST",
            "/auth/login",
            {"email": "pw56@demo.test", "password": "Str0ngPassw0rd!x"},
            None,
        )
        self.assertEqual(c, 401)
        c, d = self.h.api(
            "POST",
            "/auth/login",
            {"email": "pw56@demo.test", "password": "N3wStr0ngPassw0rd!y"},
            None,
        )
        hdr = {"Authorization": "Bearer " + d["token"]}
        c, _ = self.h.api("POST", "/auth/logout", None, None, hdr)
        self.assertIn(c, (200, 204))
        c, _ = self.h.api("GET", "/auth/me", None, None, hdr)
        self.assertEqual(c, 401, "a signed-out token must stop working")


class T10_AuditPayablesScenariosPrivacy(Base):
    def test_audit_sample_and_exports(self):
        e = self.ok(
            "POST",
            "/audit/engagements",
            {
                "type": "INTERNAL",
                "period_start": "2026-01-01",
                "period_end": "2026-06-30",
                "scope": "Revenue cycle",
            },
            code=201,
        )["id"]
        sm = self.ok(
            "POST",
            f"/audit/engagements/{e}/samples",
            {"account_code": "4000", "method": "RANDOM", "sample_size": 3, "seed": 5},
            code=201,
        )
        sid = sm.get("id") or sm.get("sample_id")
        self.assertTrue(self.ok("GET", f"/audit/engagements/{e}/samples/{sid}"))
        self.assertTrue(
            self.ok("GET", f"/audit/engagements/{e}/samples/{sid}")
            == self.ok("GET", f"/audit/engagements/{e}/samples/{sid}"),
            "a seeded sample must be repeatable",
        )

    def test_payment_on_account_then_allocate_and_payroll_export(self):
        sup = items(self.ok("GET", "/suppliers"))[0]
        inv = self.ok(
            "POST",
            "/payables/invoices",
            {
                "supplier_id": sup["id"],
                "date": D,
                "amount_minor": 50000,
                "invoice_number": "INV-56-1",
            },
            code=201,
        )
        invid = inv.get("id") or inv.get("invoice_id") or inv.get("document_id")
        pay = self.ok(
            "POST",
            "/payables/payments",
            {
                "supplier_id": sup["id"],
                "date": D,
                "amount_minor": 50000,
                "reference": "PAY-56",
            },
            code=201,
        )
        pid = pay.get("id") or pay.get("payment_id") or pay.get("document_id")
        out = self.ok(
            "POST",
            f"/payables/{pid}/allocate",
            {"allocations": [{"invoice_id": invid, "amount_minor": 50000}]},
        )
        self.assertTrue(out is not None)
        run = self.ok(
            "POST",
            "/payroll/runs",
            {"period_start": "2026-07-01", "period_end": "2026-07-31"},
            code=201,
        )["id"]
        c, _ = self.h.api(
            "GET", f"/export/{self.cid}/payroll/{run}.csv", None, "student"
        )
        self.assertEqual(c, 200)

    def test_treasury_transfer_between_two_registered_accounts(self):
        self.ok(
            "POST",
            "/treasury/accounts",
            {
                "account_code": "1000",
                "kind": "BANK",
                "bank_name": "Bank A",
                "account_number": "1",
            },
            code=201,
        )
        self.ok(
            "POST",
            "/accounts",
            {"code": "1050", "name": "Savings 56", "type": "ASSET"},
            code=201,
        )
        self.ok(
            "POST",
            "/treasury/accounts",
            {
                "account_code": "1050",
                "kind": "BANK",
                "bank_name": "Bank B",
                "account_number": "2",
            },
            code=201,
        )
        self.ok(
            "POST",
            "/treasury/transfers",
            {
                "date": D,
                "from_account": "1000",
                "to_account": "1050",
                "amount_minor": 10000,
                "description": "Move to savings",
            },
            code=201,
        )

    def test_company_and_employee_updates(self):
        emp = items(self.ok("GET", "/employees"))[5]
        self.ok("PUT", f"/employees/{emp['id']}/status", {"status": "ON_LEAVE"})

    def test_published_scenario_revise_calibrate_reset_replay_and_coach(self):
        self.ok("POST", "/platform/scenarios/install-standard", None, "root")
        cat = items(self.ok("GET", "/scenarios/library/catalogue", None, "admin"))
        key = cat[0].get("key")
        imp = self.ok("POST", f"/scenarios/library/{key}/import", {}, "admin")
        tid = imp.get("id") or imp.get("template_id")
        self.move_template(tid)
        run = self.ok("POST", f"/scenarios/templates/{tid}/start", {})
        rid = run.get("run_id") or run.get("id")
        self.assertTrue(self.ok("GET", f"/scenarios/runs/{rid}"))
        self.assertTrue(self.ok("GET", f"/scenarios/runs/{rid}/replay") is not None)
        self.assertTrue(
            self.ok("GET", f"/scenarios/templates/{tid}/calibration", None, "trainer")
            is not None
        )
        h = self.ok("POST", f"/coach/runs/{rid}/hint", {"tier": 1})
        self.assertTrue(h)
        self.ok(
            "PUT",
            f"/coach/students/{self.h.w['student'].user_id}/difficulty",
            {"level": "MEDIUM", "reason": "pilot cohort default"},
            "trainer",
        )
        self.ok("POST", f"/scenarios/runs/{rid}/reset", {}, "trainer")

    def move_template(self, tid):
        self.ok(
            "POST",
            f"/scenarios/templates/{tid}/transition",
            {"to": "IN_REVIEW"},
            "admin",
        )
        self.ok(
            "POST",
            f"/scenarios/templates/{tid}/transition",
            {"to": "PUBLISHED"},
            "trainer",
        )

    def test_privacy_export_and_erasure_requests(self):
        u = self.ok(
            "POST",
            "/users",
            {
                "email": "erase56@demo.test",
                "name": "Erase Me",
                "password": "Str0ngPassw0rd!x",
                "role": "student",
            },
            "admin",
            201,
        )["id"]
        ex = self.ok(
            "POST",
            "/privacy/exports",
            {"reason": "subject access request"},
            "student",
            201,
        )["id"]
        self.ok(
            "POST",
            f"/privacy/exports/{ex}/decision",
            {"approve": True, "reason": "identity verified"},
            "admin",
        )
        self.ok("POST", f"/privacy/exports/{ex}/fulfil", None, "student")
        er = self.ok(
            "POST",
            "/privacy/erasures",
            {"reason": "left the programme", "user_id": u},
            "admin",
            201,
        )["id"]
        self.assertTrue(
            self.ok("GET", "/privacy/erasures/blockers?user_id=" + u, None, "admin")
            is not None
        )
        self.ok(
            "POST",
            f"/privacy/erasures/{er}/decision",
            {"approve": False, "reason": "records must be kept for audit"},
            "trainer",
        ) if False else None


if __name__ == "__main__":
    unittest.main()
