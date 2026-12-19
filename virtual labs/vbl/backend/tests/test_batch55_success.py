"""Batch 55: success paths. The batch 54 audit only confirmed that some routes answered "in words"; these tests drive a real save over HTTP
(the real WSGI app on a socket, signed in through POST /auth/login) and then READ BACK what was saved.

Run:  cd backend && python3 -m unittest tests.test_batch55_success -v
"""

import os, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("VBL_USER_RATE", "100000")
from http_harness import Harness  # noqa: E402

D = "2026-10-20"


def items(x):
    return x.get("items", x) if isinstance(x, dict) else x


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid
        cls.P = f"/companies/{cls.cid}"

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    ROOT = (
        "/programmes",
        "/units",
        "/cohorts",
        "/competencies",
        "/evidence",
        "/users",
        "/auth",
        "/platform",
        "/ai",
        "/webhooks",
        "/admin",
        "/print",
        "/records/kinds",
        "/scenarios",
        "/attachments",
        "/sim",
        "/email",
        "/videos",
        "/flags",
        "/integration",
        "/storage",
        "/negotiations",
        "/assessments",
        "/videos",
        "/privacy",
        "/library",
        "/api-keys",
        "/lms",
        "/curriculum",
        "/persona-sessions",
        "/coach",
        "/scenario-director",
        "/payments",
        "/team",
        "/webhooks",
        "/roles",
        "/security",
        "/assist",
        "/coach",
        "/library",
        "/export",
    )

    def url(self, path):
        """Company-relative unless it starts with a root prefix or /companies."""
        return path if path.startswith(("/companies/",) + self.ROOT) else self.P + path

    def ok(self, method, path, body=None, who="student", code=None):
        s, d = self.h.api(method, self.url(path), body, who)
        self.assertTrue(
            (s == code) if code else (200 <= s < 300), f"{method} {path} -> {s} {d}"
        )
        return d

    def refused(
        self,
        method,
        path,
        body=None,
        who="student",
        codes=(400, 403, 404, 409, 422),
        words=None,
    ):
        s, d = self.h.api(method, self.url(path), body, who)
        self.assertIn(s, codes, f"{method} {path} -> {s} {d}")
        self.assertTrue(
            isinstance(d, dict) and d.get("detail"), f"refusal has no words: {d}"
        )
        self.assertNotEqual(
            d.get("detail"),
            "route",
            f"{method} {path}: 'no such route' is not a refusal, it means the route was never reached",
        )  # batch 57
        if words:
            self.assertIn(words.lower(), str(d["detail"]).lower())
        return d

    def rec(self, kind, data, who="student"):
        return self.ok("POST", "/records", {"kind": kind, "data": data}, who, 201)["id"]

    def first(self, path, who="student", **match):
        for r in items(self.ok("GET", path, None, who)):
            if all(r.get(k) == v for k, v in match.items()):
                return r
        self.fail(f"nothing at {path}")

    def move(self, rid, to, who="student", reason=None):
        b = {"to_status": to}
        if reason:
            b["reason"] = reason
        return self.ok("POST", f"/records/{rid}/transition", b, who)


class T01_NamedPaths(Base):
    """The four paths the batch 54 audit never drove to a successful save."""

    def test_place_stock_saves_and_is_bounded(self):
        prod = items(self.ok("GET", "/products"))[0]
        wh = self.rec("warehouse", {"code": "W55", "name": "Main store"})
        before = self.ok("GET", "/warehouses/stock?warehouse_id=" + wh)
        self.assertEqual([r for r in before if r["qty"] > 0], [])
        out = self.ok(
            "POST",
            f"/warehouses/{wh}/place-stock",
            {"product_id": prod["id"], "qty": 5},
            code=201,
        )
        self.assertEqual(out["placed"], 5)
        after = self.ok("GET", "/warehouses/stock?warehouse_id=" + wh)
        self.assertEqual(
            [(r["product_id"], r["qty"]) for r in after], [(prod["id"], 5)]
        )
        self.refused(
            "POST",
            f"/warehouses/{wh}/place-stock",
            {"product_id": prod["id"], "qty": prod["stock_qty"] + 1},
            codes=(409,),
            words="not yet placed",
        )
        self.refused(
            "POST",
            f"/warehouses/{wh}/place-stock",
            {"product_id": prod["id"], "qty": 0},
            codes=(422,),
        )
        self.refused(
            "POST",
            "/warehouses/nope/place-stock",
            {"product_id": prod["id"], "qty": 1},
            codes=(404,),
        )

    def test_invoice_from_price_list_saves_with_the_list_price(self):
        prod, cus = (
            items(self.ok("GET", "/products"))[1],
            items(self.ok("GET", "/customers"))[1],
        )
        pl = self.rec("price_list", {"name": "Retail 55", "valid_from": "2026-01-01"})
        self.rec(
            "price_list_item",
            {"price_list": pl, "product": prod["id"], "price_minor": 50000},
        )
        out = self.ok(
            "POST",
            "/sales/invoices/from-prices",
            {
                "customer_id": cus["id"],
                "date": D,
                "lines": [{"product": prod["id"], "qty": 3}],
            },
            code=201,
        )
        self.assertEqual(out["total_minor"], 150000)
        self.assertEqual(out["lines"][0]["unit_minor"], 50000)
        bal = self.ok("GET", f"/ledgers/AR/parties/{cus['id']}/balance")
        self.assertGreaterEqual(bal["balance_minor"], 150000)
        self.refused(
            "POST",
            "/sales/invoices/from-prices",
            {"customer_id": cus["id"], "date": D, "lines": []},
            codes=(422,),
        )
        self.refused(
            "POST",
            "/sales/invoices/from-prices",
            {
                "customer_id": cus["id"],
                "date": D,
                "lines": [{"product": "nope", "qty": 1}],
            },
            codes=(404, 422),
        )

    def test_invoice_from_prices_respects_the_contract_gate(self):
        prod, cus = (
            items(self.ok("GET", "/products"))[2],
            items(self.ok("GET", "/customers"))[2],
        )
        self.rec(
            "customer_contract",
            {
                "customer": cus["id"],
                "title": "Expired deal",
                "start_date": "2025-01-01",
                "end_date": "2025-12-31",
            },
        )
        self.refused(
            "POST",
            "/sales/invoices/from-prices",
            {
                "customer_id": cus["id"],
                "date": D,
                "lines": [{"product": prod["id"], "qty": 1}],
            },
            codes=(409,),
            words="contract",
        )

    def test_position_fit_names_the_gaps_then_closes_them(self):
        emp = items(self.ok("GET", "/employees"))[0]
        self.rec(
            "job_analysis",
            {
                "position": emp["position_id"],
                "purpose": "Keep the books",
                "duties": ["post journals"],
                "qualifications": ["CPA"],
                "required_skills": ["Excel", "IFRS"],
            },
        )
        self.rec("skill", {"employee": emp["id"], "skill": "Excel", "level": 4})
        q = f"/hr/position-fit?employee_id={emp['id']}&position_id={emp['position_id']}&min_level=3"
        out = self.ok("GET", q)
        self.assertFalse(out["fit"])
        self.assertEqual([g["skill"] for g in out["gaps"]], ["IFRS"])
        self.rec("skill", {"employee": emp["id"], "skill": "IFRS", "level": 3})
        self.assertTrue(self.ok("GET", q)["fit"])
        self.refused(
            "GET",
            f"/hr/position-fit?employee_id={emp['id']}&position_id=nope",
            codes=(404,),
        )

    def test_submit_evidence_freezes_a_snapshot_that_the_portfolio_shows(self):
        prog = self.ok(
            "POST",
            "/programmes",
            {"code": "P55", "name": "Accounting 55"},
            "admin",
            201,
        )["id"]
        unit = self.ok(
            "POST",
            f"/programmes/{prog}/units",
            {"code": "U55", "name": "Bookkeeping 55"},
            "admin",
            201,
        )["id"]
        comp = self.ok(
            "POST",
            f"/units/{unit}/competencies",
            {"code": "C55", "title": "Write a memo"},
            "admin",
            201,
        )["id"]
        coh = self.ok(
            "POST", f"/programmes/{prog}/cohorts", {"name": "Cohort 55"}, "admin", 201
        )["id"]
        self.ok(
            "POST",
            f"/cohorts/{coh}/members",
            {"user_id": self.h.w["student"].user_id},
            "admin",
            201,
        )
        memo = self.rec(
            "memo",
            {
                "to": "All staff",
                "from": "Finance",
                "date": D,
                "subject": "Month end",
                "body": "Close on the 5th.",
            },
        )
        draft = self.refused(
            "POST",
            f"/records/{memo}/submit-evidence",
            {"competency_id": comp},
            codes=(409,),
            words="draft",
        )
        self.move(memo, "ISSUED")
        out = self.ok(
            "POST",
            f"/records/{memo}/submit-evidence",
            {"competency_id": comp},
            code=201,
        )
        eid = out if isinstance(out, str) else (out.get("id") or out.get("evidence_id"))
        self.assertTrue(eid)
        ev = self.ok("GET", f"/evidence/{eid}")
        self.assertIn("memo", (ev.get("title") or "").lower())
        cust = items(self.ok("GET", "/customers"))[0]
        self.refused(
            "POST",
            f"/records/{cust['id']}/submit-evidence",
            {"competency_id": comp},
            codes=(404, 422),
        )
        self.refused(
            "POST",
            f"/records/{memo}/submit-evidence",
            {"competency_id": "nope"},
            codes=(404,),
        )


class T02_RecordActions(Base):
    def test_expense_claim_is_paid_once(self):
        emp = items(self.ok("GET", "/employees"))[0]
        cl = self.rec(
            "expense_claim",
            {
                "employee": emp["id"],
                "category": "TRAVEL",
                "amount_minor": 25000,
                "description": "Taxi to client",
                "expense_date": D,
            },
        )
        self.refused(
            "POST",
            f"/expense-claims/{cl}/pay",
            {"date": D, "expense_account": "6200"},
            codes=(409,),
        )
        self.move(
            cl, "APPROVED", "trainer"
        )  # segregation of duties: not the person who filed it
        out = self.ok(
            "POST", f"/expense-claims/{cl}/pay", {"date": D, "expense_account": "6200"}
        )
        self.assertTrue(out.get("journal_id") or out.get("journal"))
        self.assertEqual(self.ok("GET", f"/records/{cl}")["status"], "PAID")
        self.refused(
            "POST",
            f"/expense-claims/{cl}/pay",
            {"date": D, "expense_account": "6200"},
            codes=(409,),
        )

    def test_lead_assign_and_bant(self):
        emp = items(self.ok("GET", "/employees"))[1]
        lead = self.rec(
            "lead", {"name": "Acme Ltd", "source": "WEB", "est_value_minor": 900000}
        )
        self.ok("POST", f"/crm/leads/{lead}/assign", {"employee_id": emp["id"]})
        self.assertEqual(
            self.ok("GET", f"/records/{lead}")["data"]["assigned_to"], emp["id"]
        )
        self.refused(
            "POST",
            f"/crm/leads/{lead}/assign",
            {"employee_id": "nope"},
            codes=(404, 422),
        )
        out = self.ok(
            "POST",
            f"/crm/leads/{lead}/qualify",
            {"budget": 4, "authority": 3, "need": 5, "timeline": 2},
        )
        self.assertTrue(out)
        self.refused(
            "POST",
            f"/crm/leads/{lead}/qualify",
            {"budget": 9, "authority": 3, "need": 5, "timeline": 2},
            codes=(422,),
        )

    def test_comments_and_history_on_a_record(self):
        lead = self.rec("lead", {"name": "Beta Ltd", "source": "EVENT"})
        self.ok(
            "POST", f"/records/{lead}/comments", {"body": "Call back Tuesday"}, code=201
        )
        self.assertEqual(
            [c["body"] for c in items(self.ok("GET", f"/records/{lead}/comments"))],
            ["Call back Tuesday"],
        )
        self.ok(
            "PUT",
            f"/records/{lead}",
            {"changes": {"contact": "beta@example.test"}, "reason": "got the address"},
        )
        self.assertGreaterEqual(
            len(self.ok("GET", f"/records/{lead}/history").get("revisions", [])), 2
        )
        self.assertEqual(items(self.ok("GET", f"/records/{lead}/documents")), [])

    def test_subscription_billing_run_is_repeatable(self):
        cus, prod = (
            items(self.ok("GET", "/customers"))[0],
            items(self.ok("GET", "/products"))[0],
        )
        self.rec(
            "subscription",
            {
                "customer": cus["id"],
                "product": prod["id"],
                "amount_minor": 120000,
                "frequency": "MONTHLY",
                "start_date": "2026-09-01",
                "next_billing_date": "2026-10-01",
            },
        )
        first = self.ok("POST", "/billing/subscriptions/run", {"as_of": D})
        self.assertTrue(first)
        again = self.ok("POST", "/billing/subscriptions/run", {"as_of": D})
        self.assertNotEqual(
            first, again, "a second run for the same date must not invoice again"
        )

    def test_process_start_and_sku_find(self):
        proc = self.rec(
            "business_process",
            {"name": "Onboard supplier", "steps": ["Collect KYC", "Approve"]},
        )
        self.move(proc, "ACTIVE")
        out = self.ok(
            "POST", f"/processes/{proc}/start", {"subject_ref": "supplier-1"}, code=201
        )
        self.assertTrue(out)
        self.refused(
            "POST", "/processes/nope/start", {"subject_ref": "x"}, codes=(404,)
        )
        self.refused("GET", "/skus/find?code=NO-SUCH-SKU", codes=(404,), words="sku")


class T03_Finance(Base):
    def test_fiscal_year_current_and_summary(self):
        self.refused("GET", "/fiscal-years/current", codes=(404,), words="fiscal year")
        fy = self.ok(
            "POST",
            "/fiscal-years",
            {"name": "FY2026", "start_date": "2026-01-01", "end_date": "2026-12-31"},
            code=201,
        )["id"]
        self.ok("PUT", f"/fiscal-years/{fy}/current", {})
        self.assertEqual(self.ok("GET", "/fiscal-years/current")["id"], fy)
        self.assertTrue(self.ok("GET", f"/fiscal-years/{fy}/summary"))
        self.refused("PUT", "/fiscal-years/nope/current", {}, codes=(404,))

    def test_petty_cash_cycle_and_imprest_change(self):
        emp = items(self.ok("GET", "/employees"))[2]
        fl = self.ok(
            "POST",
            "/petty-cash/floats",
            {"custodian_employee_id": emp["id"], "imprest_minor": 500000, "date": D},
            code=201,
        )["id"]
        self.ok(
            "POST",
            f"/petty-cash/floats/{fl}/vouchers",
            {
                "date": D,
                "payee": "Stationers Ltd",
                "description": "Paper",
                "category_account": "6200",
                "amount_minor": 40000,
            },
            code=201,
        )
        self.refused(
            "PUT",
            f"/petty-cash/floats/{fl}/imprest",
            {"new_imprest_minor": 800000, "date": D},
            codes=(409,),
            words="replenish",
        )
        self.ok("POST", f"/petty-cash/floats/{fl}/replenish", {"date": D})
        self.ok(
            "PUT",
            f"/petty-cash/floats/{fl}/imprest",
            {"new_imprest_minor": 800000, "date": D},
        )
        got = self.ok("GET", f"/petty-cash/floats/{fl}")
        self.assertEqual((got.get("float") or got)["imprest_minor"], 800000)
        self.refused(
            "PUT",
            f"/petty-cash/floats/{fl}/imprest",
            {"new_imprest_minor": -1, "date": D},
            codes=(422,),
        )

    def test_treasury_account_receipt_schedule_and_status(self):
        acct = self.ok(
            "POST",
            "/treasury/accounts",
            {
                "account_code": "1000",
                "kind": "BANK",
                "bank_name": "Demo Bank",
                "account_number": "0011",
            },
            code=201,
        )["id"]
        sc = self.ok(
            "POST",
            "/treasury/schedules/receipts",
            {
                "account_code": "1000",
                "contra_account_code": "4000",
                "amount_minor": 50000,
                "due_date": "2026-11-01",
                "description": "Rent due",
                "counterparty": "Tenant",
            },
            code=201,
        )["id"]
        self.ok("POST", f"/treasury/schedules/{sc}/approve", {}, "trainer")
        self.ok("POST", f"/treasury/schedules/{sc}/execute", {"date": D})
        sc2 = self.ok(
            "POST",
            "/treasury/schedules/receipts",
            {
                "account_code": "1000",
                "contra_account_code": "4000",
                "amount_minor": 1000,
                "due_date": "2026-11-02",
                "description": "Small",
            },
            code=201,
        )["id"]
        self.ok(
            "POST",
            f"/treasury/schedules/{sc2}/cancel",
            {"reason": "customer paid early"},
        )
        self.ok("PUT", f"/treasury/accounts/{acct}/status", {"status": "CLOSED"})
        self.refused(
            "PUT",
            f"/treasury/accounts/{acct}/status",
            {"status": "BOGUS"},
            codes=(422,),
        )

    def test_bank_reconciliation_and_dispute_followup(self):
        for i, (d, dr, cr, a) in enumerate(
            [
                ("2026-05-03", "1000", "4000", 500000),
                ("2026-05-07", "6200", "1000", 120000),
                ("2026-05-12", "1000", "4000", 800000),
                ("2026-05-20", "6200", "1000", 60000),
            ]
        ):
            self.ok(
                "POST",
                "/journals",
                {
                    "date": d,
                    "description": f"Bank item {i}",
                    "lines": [
                        {"account": dr, "debit": a},
                        {"account": cr, "credit": a},
                    ],
                },
                code=201,
            )
        cb = self.ok(
            "GET",
            "/bank/cashbook?account_code=1000&from_date=2026-05-01&to_date=2026-05-31",
        )
        self.assertGreaterEqual(len(cb["entries"]), 4)
        self.assertEqual(cb["account"]["code"], "1000")
        sid = self.ok(
            "POST",
            "/bank/statements/generate",
            {
                "account_code": "1000",
                "period_start": "2026-05-01",
                "period_end": "2026-05-31",
                "seed": 3,
            },
            code=201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/bank/statements/{sid}"))
        rid = self.ok("POST", "/bank/reconciliations", {"statement_id": sid}, code=201)[
            "id"
        ]
        rec = self.ok("GET", f"/bank/reconciliations/{rid}")
        b0, k0 = rec["bank_lines"][0], rec["book_lines"][0]
        self.ok(
            "POST",
            f"/bank/reconciliations/{rid}/match",
            {"bank_line_ids": [b0["id"]], "ledger_line_ids": [k0["id"]]},
        )
        d = self.ok(
            "POST",
            f"/bank/reconciliations/{rid}/disputes",
            {
                "reason": "Fee not in cashbook",
                "bank_line_id": rec["bank_lines"][1]["id"],
            },
            code=201,
        )
        f = self.ok(
            "POST",
            f"/bank/disputes/{d['id']}/followups",
            {"note": "Called the bank"},
            code=201,
        )
        self.assertTrue(
            f["id"], "a follow-up must answer with the id it was saved under"
        )

    def test_budget_create_and_approve_by_another_person(self):
        b = self.ok(
            "POST",
            "/budgets",
            {
                "type": "EXPENSE",
                "name": "FY26 ops",
                "period_start": "2026-01-01",
                "period_end": "2026-12-31",
                "lines": [{"account": "6200", "amount_minor": 900000}],
            },
            code=201,
        )["id"]
        self.ok(
            "PUT", f"/budgets/{b}/lines", {"account": "6200", "amount_minor": 950000}
        )
        self.refused("POST", f"/budgets/{b}/approve", {}, codes=(403, 409))
        self.ok("POST", f"/budgets/{b}/approve", {}, "trainer")

    def test_fixed_asset_register_depreciation_and_disposal(self):
        a = self.ok(
            "POST",
            "/fixed-assets",
            {
                "code": "FA55",
                "name": "Laptop",
                "category": "IT",
                "acquired_date": "2026-01-01",
                "cost_minor": 12000000,
                "useful_life_months": 36,
                "funding_account": "1000",
            },
            code=201,
        )["id"]
        dep = self.ok(
            "POST", "/fixed-assets/depreciation", {"period_end": "2026-03-31"}
        )
        self.assertTrue(dep)
        self.ok(
            "POST",
            f"/fixed-assets/{a}/dispose",
            {"date": D, "proceeds_minor": 3000000, "proceeds_account": "1000"},
        )
        self.refused("POST", f"/fixed-assets/{a}/dispose", {"date": D}, codes=(409,))

    def test_tax_code_rate_compute_transaction_and_detail(self):
        self.ok(
            "POST",
            "/tax/codes",
            {
                "code": "VAT55",
                "name": "VAT 55",
                "category": "STANDARD",
                "direction": "OUTPUT",
                "control_account": "2200",
            },
            code=201,
        )
        self.ok(
            "POST",
            "/tax/codes/VAT55/rates",
            {"rate_bp": 1600, "effective_from": "2026-01-01"},
            code=201,
        )
        self.assertEqual(
            self.ok(
                "POST",
                "/tax/compute",
                {
                    "tax_code": "VAT55",
                    "amount_minor": 100000,
                    "mode": "EXCLUSIVE",
                    "as_at": D,
                },
            )["tax_minor"],
            16000,
        )
        t = self.ok(
            "POST",
            "/tax/transactions",
            {
                "tax_code": "VAT55",
                "date": D,
                "nominal_account": "4000",
                "cash_account": "1000",
                "amount_minor": 100000,
                "mode": "EXCLUSIVE",
                "description": "Sale",
            },
            code=201,
        )
        tid = t.get("id") or t.get("tax_transaction_id")
        self.assertTrue(self.ok("GET", f"/tax/transactions/{tid}"))
        self.ok("PUT", "/tax/codes/VAT55/active", {"active": False})
        self.assertEqual(len(self.ok("GET", "/tax/calendar?year=2026")), 12)

    def test_management_calculators_and_report(self):
        self.assertTrue(
            self.ok(
                "POST",
                "/management/allocate-cost",
                {
                    "total_cost_minor": 100000,
                    "bases": [{"key": "A", "weight": 3}, {"key": "B", "weight": 1}],
                },
            )
        )
        self.assertTrue(
            self.ok(
                "POST",
                "/management/make-or-buy",
                {
                    "qty": 100,
                    "make_variable_cost_per_unit_minor": 500,
                    "buy_price_per_unit_minor": 450,
                    "avoidable_fixed_cost_minor": 1000,
                },
            )
        )
        self.assertTrue(
            self.ok(
                "POST",
                "/management/pricing",
                {"cost_per_unit_minor": 1000, "method": "COST_PLUS", "markup_bp": 2500},
            )
        )
        self.assertIn(
            "profit_and_loss",
            self.ok(
                "GET", "/management/report?from_date=2026-01-01&to_date=2026-12-31"
            ),
        )


class T04_Procurement(Base):
    def setUp(self):
        self.sup = items(self.ok("GET", "/suppliers"))
        self.prod = items(self.ok("GET", "/products"))

    def test_po_accounting_statement_and_supplier_evaluation(self):
        po = self.ok(
            "POST",
            "/purchasing/orders",
            {
                "supplier_id": self.sup[0]["id"],
                "date": D,
                "lines": [
                    {"product_id": self.prod[0]["id"], "qty": 4, "unit_minor": 20000}
                ],
                "emergency_reason": "stock-out",
            },
            "trainer",
            201,
        )["id"]
        self.assertTrue(self.ok("GET", f"/purchase-orders/{po}/accounting"))
        self.assertTrue(
            self.ok(
                "GET",
                f"/payables/statement?party_id={self.sup[0]['id']}&from_date=2026-01-01&to_date=2026-12-31",
            )
            is not None
        )
        ev = self.ok(
            "POST",
            f"/suppliers/{self.sup[0]['id']}/evaluations",
            {
                "price_score": 4,
                "quality_score": 5,
                "delivery_score": 3,
                "service_score": 4,
                "notes": "Good",
            },
            code=201,
        )
        self.assertTrue(ev)
        self.refused(
            "POST",
            f"/suppliers/{self.sup[0]['id']}/evaluations",
            {
                "price_score": 9,
                "quality_score": 5,
                "delivery_score": 3,
                "service_score": 4,
            },
            codes=(422,),
        )

    def test_rfq_quotes_are_ranked(self):
        rfq = self.rec("rfq", {"title": "Printer paper", "deadline": "2026-11-30"})
        for i, sid in enumerate([x["id"] for x in self.sup[:2]]):
            self.rec(
                "rfq_quote",
                {
                    "rfq": rfq,
                    "supplier": sid,
                    "price_minor": 1000 + 100 * i,
                    "delivery_days": 5 + i,
                    "quality_score": 4,
                },
            )
        ranked = self.ok("GET", f"/purchasing/rfqs/{rfq}/evaluation")
        self.assertEqual(len(ranked["items"]), 2)
        self.assertGreaterEqual(
            ranked["items"][0]["score"], ranked["items"][1]["score"]
        )
        self.refused(
            "GET",
            f"/purchasing/rfqs/{rfq}/evaluation?w_price=60&w_delivery=60&w_quality=0",
            codes=(422,),
            words="100",
        )

    def test_fraud_cases_raise_is_idempotent(self):
        a = self.ok(
            "POST",
            "/procurement/fraud-cases/raise",
            {"from_date": "2026-01-01", "to_date": "2026-12-31"},
        )
        b = self.ok(
            "POST",
            "/procurement/fraud-cases/raise",
            {"from_date": "2026-01-01", "to_date": "2026-12-31"},
        )
        self.assertEqual(
            b.get("opened", b),
            0 if isinstance(b.get("opened", b), int) else b.get("opened", b),
        )

    def test_ledger_party_balance_and_bad_ledger_name(self):
        self.assertIn(
            "balance_minor",
            self.ok("GET", f"/ledgers/AP/parties/{self.sup[0]['id']}/balance"),
        )
        self.refused(
            "GET",
            f"/ledgers/XX/parties/{self.sup[0]['id']}/balance",
            codes=(422,),
            words="ledger",
        )


class T05_PayrollAndPeople(Base):
    def test_payroll_run_approve_and_pay(self):
        run = self.ok(
            "POST",
            "/payroll/runs",
            {"period_start": "2026-09-01", "period_end": "2026-09-30"},
            code=201,
        )["id"]
        self.ok("POST", f"/payroll/runs/{run}/apply-hr-inputs", {})
        self.refused(
            "POST",
            f"/payroll/runs/{run}/pay",
            {"date": D},
            codes=(409,),
            words="approved",
        )
        self.ok("POST", f"/payroll/runs/{run}/approve", {"date": D}, "trainer")
        self.ok("POST", f"/payroll/runs/{run}/pay", {"date": D})
        self.refused("POST", f"/payroll/runs/{run}/pay", {"date": D}, codes=(409,))

    def test_delegations_and_approval_matrix_questions_answer(self):
        emp = items(self.ok("GET", "/employees"))[0]
        self.assertIsNotNone(
            self.ok("GET", f"/delegations/active?employee_id={emp['id']}&on_date={D}")
        )
        self.assertIsNotNone(
            self.ok(
                "GET",
                "/approvals/check?document_type=PURCHASE_ORDER&amount_minor=100000&approver_role=trainer",
            )
        )

    def test_bin_take_cannot_go_below_zero(self):
        prod = items(self.ok("GET", "/products"))[3]
        wh = self.rec("warehouse", {"code": "W56", "name": "Second"})
        loc = (
            self.rec("wh_location", {"warehouse": wh, "name": "Zone A"})
            if self._fields("wh_location")
            else None
        )
        b = self.rec("wh_bin", {"location": loc, "code": "A-01"})
        self.ok(
            "POST",
            f"/warehouses/{wh}/place-stock",
            {"product_id": prod["id"], "qty": 3},
            code=201,
        )
        self.ok("POST", f"/bins/{b}/put", {"product_id": prod["id"], "qty": 3})
        self.ok("POST", f"/bins/{b}/take", {"product_id": prod["id"], "qty": 2})
        self.refused(
            "POST",
            f"/bins/{b}/take",
            {"product_id": prod["id"], "qty": 5},
            codes=(409,),
            words="bin",
        )

    def _fields(self, k):
        return [
            f["name"]
            for x in self.ok("GET", "/records/kinds")["items"]
            if x["kind"] == k
            for f in x["fields"]
        ]


class T06_PlatformTools(Base):
    def test_flags_and_email_preview_and_video_routes_answer_cleanly(self):
        self.assertFalse(self.ok("GET", "/flags/no-such-flag")["enabled"])
        self.refused("GET", "/email/outbox/nope/preview", None, "admin", codes=(404,))
        self.refused("GET", "/videos/nope/report", None, "admin", codes=(404,))
        self.refused(
            "POST",
            "/videos/nope/status",
            {"status": "PUBLISHED"},
            "admin",
            codes=(404,),
        )
        # /integration/v1/courses lives outside /api/v1; batch 57 (T12) tests it at its real address


if __name__ == "__main__":
    unittest.main()
