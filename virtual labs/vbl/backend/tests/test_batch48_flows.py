"""Batch 48 - routes for company business flows that had none. Real HTTP; the methods carry the rules, these tests check they are reachable and refuse what they should."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402


class Flows(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def co(self, t):
        return f"/companies/{self.cid}{t}"

    def api(self, m, p, b=None, who="student"):
        return self.h.api(m, self.co(p), b, who)

    def lead(self):
        code, r = self.api(
            "POST",
            "/records",
            {"kind": "lead", "data": {"name": "Wekesa Traders", "source": "REFERRAL"}},
        )
        self.assertEqual(code, 201, r)
        return r["id"]

    def test_lead_qualify_and_assign(self):
        lid = self.lead()
        self.assertEqual(
            self.api(
                "POST",
                f"/crm/leads/{lid}/qualify",
                {"budget": 6, "authority": 3, "need": 3, "timeline": 3},
            )[0],
            422,
        )  # 0-5 only
        code, q = self.api(
            "POST",
            f"/crm/leads/{lid}/qualify",
            {"budget": 4, "authority": 4, "need": 4, "timeline": 3},
        )
        self.assertEqual(code, 200, q)
        self.assertEqual((q["status"], q["score"]), ("QUALIFIED", 15))
        self.assertEqual(
            self.api(
                "POST",
                f"/crm/leads/{lid}/qualify",
                {"budget": 4, "authority": 4, "need": 4, "timeline": 4},
            )[0],
            409,
        )  # already decided
        lid2 = self.lead()
        code, q = self.api(
            "POST",
            f"/crm/leads/{lid2}/qualify",
            {"budget": 1, "authority": 1, "need": 2, "timeline": 1},
        )
        self.assertEqual(q["status"], "DISQUALIFIED")
        self.assertEqual(
            self.api("POST", f"/crm/leads/{lid2}/assign", {"employee_id": "x"})[0], 409
        )  # closed lead
        self.assertEqual(
            self.api("POST", f"/crm/leads/{lid}/assign", {"employee_id": "nope"})[0],
            404,
        )

    def test_reports(self):
        code, ecl = self.api(
            "GET", "/receivables/expected-credit-loss?as_at=2026-12-31"
        )
        self.assertEqual(code, 200, ecl)
        self.assertIn("rows", ecl)
        self.assertEqual(self.api("GET", "/receivables/expected-credit-loss")[0], 422)
        code, dc = self.api(
            "GET", "/audit/documentation-check?from_date=2026-01-01&to_date=2026-12-31"
        )
        self.assertEqual(code, 200, dc)
        self.assertEqual(
            self.api("GET", "/audit/documentation-check?from_date=2026-01-01")[0], 422
        )
        self.assertEqual(
            self.api(
                "GET",
                "/audit/documentation-check?from_date=2026-01-01&to_date=2026-12-31&min_description=x",
            )[0],
            422,
        )
        self.assertEqual(
            self.api(
                "GET",
                "/approvals/check?document_type=PO&amount_minor=abc&approver_role=manager",
            )[0],
            422,
        )
        self.assertEqual(
            self.api(
                "GET",
                "/approvals/check?document_type=PO&amount_minor=100000&approver_role=manager",
            )[0],
            200,
        )
        self.assertEqual(
            self.api("GET", "/delegations/active?employee_id=x&on_date=2026-03-01")[1],
            {"delegate": None},
        )
        self.assertEqual(self.api("GET", "/skus/find?code=zzz")[0], 404)

    def test_runs_are_idempotent_and_safe_when_empty(self):
        for p, b in (
            (
                "/procurement/fraud-cases/raise",
                {"from_date": "2026-01-01", "to_date": "2026-12-31"},
            ),
            ("/billing/subscriptions/run", {"as_of": "2026-03-01"}),
        ):
            c1, r1 = self.api("POST", p, b)
            c2, r2 = self.api("POST", p, b)
            self.assertEqual((c1, c2), (200, 200), (p, r1, r2))
            self.assertEqual(r1, r2)
        self.assertEqual(self.api("POST", "/billing/subscriptions/run", {})[0], 422)
        self.assertEqual(
            self.api("POST", "/billing/subscriptions/run", {"as_of": "31/03/2026"})[0],
            422,
        )

    def test_unknown_ids_404_and_signed_out_is_refused(self):
        for p, b in (
            ("/records/nope/payroll-approve", {"date": "2026-03-01"}),
            ("/records/nope/approve-write-off", {"date": "2026-03-01"}),
            ("/records/nope/pay-refund", {"date": "2026-03-01"}),
            (
                "/records/nope/receive-return",
                {"date": "2026-03-01", "condition": "RESALEABLE"},
            ),
            ("/records/nope/resolve-complaint", {"resolution": "ok"}),
            (
                "/crm/segments/nope/refresh",
                {"from_date": "2026-01-01", "to_date": "2026-02-01"},
            ),
            ("/marketing/campaigns/nope/simulate", {"seed": 1}),
            (
                "/expense-claims/nope/pay",
                {"date": "2026-03-01", "expense_account": "6200"},
            ),
            ("/processes/nope/start", {"subject_ref": "x"}),
            ("/payroll/runs/nope/apply-hr-inputs", {}),
        ):
            code, body = self.api("POST", p, b)
            self.assertEqual(code, 404, (p, code, body))
        for p, b in (
            ("/records/x/payroll-approve", {"date": "2026-03-01"}),
            ("/crm/leads/x/auto-assign", {}),
        ):
            self.assertNotEqual(
                self.h.api("POST", self.co(p), b, None)[0], 200
            )  # signed out is refused
        code, body = self.api(
            "POST",
            "/sales/invoices/from-prices",
            {
                "customer_id": "nope",
                "date": "2026-03-01",
                "lines": [{"product": "p", "qty": 1}],
            },
        )
        self.assertEqual(code, 404, body)
        self.assertEqual(
            self.api(
                "POST",
                "/sales/invoices/from-prices",
                {"customer_id": "x", "date": "2026-03-01"},
            )[0],
            422,
        )  # lines required
        self.assertEqual(
            self.api("POST", "/documents/nope/dispose", {"as_of": "2026-03-01"})[0], 409
        )


if __name__ == "__main__":
    unittest.main()
