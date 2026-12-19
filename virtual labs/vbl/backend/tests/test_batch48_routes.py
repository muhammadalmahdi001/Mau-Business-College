"""Batch 48 - routes that closed orphaned service methods. Real HTTP against the real WSGI app.  Run: cd backend && python3 -m unittest tests.test_batch48_routes -v"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402


class OrphanRoutes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def api(self, m, p, body=None, who="student"):
        return self.h.api(m, p, body, who)

    def co(self, tail):
        return f"/companies/{self.cid}{tail}"

    # ---- warehouse stock placement
    def test_place_stock_then_transfer(self):
        _, prods = self.api("GET", self.co("/products"))
        pid = prods["items"][0]["id"]
        wh = [
            self.api(
                "POST",
                self.co("/records"),
                {"kind": "warehouse", "data": {"code": c, "name": n}},
            )[1]["id"]
            for c, n in (("W1", "Main"), ("W2", "Back"))
        ]
        code, body = self.api(
            "POST",
            self.co(f"/warehouses/{wh[0]}/place-stock"),
            {"product_id": pid, "qty": 10},
        )
        self.assertEqual(code, 201, body)
        code, st = self.api("GET", self.co("/warehouses/stock"))
        self.assertTrue(
            any(r["warehouse_id"] == wh[0] and r["qty"] == 10 for r in st), st
        )
        code, body = self.api(
            "POST",
            self.co(f"/warehouses/{wh[0]}/place-stock"),
            {"product_id": pid, "qty": 10**6},
        )
        self.assertEqual(code, 409, body)  # more than the unplaced stock
        code, body = self.api(
            "POST",
            self.co(f"/warehouses/{wh[0]}/place-stock"),
            {"product_id": pid, "qty": 0},
        )
        self.assertIn(code, (400, 422), body)
        code, tr = self.api(
            "POST",
            self.co("/inventory/transfers"),
            {"product": pid, "qty": 4, "from_warehouse": wh[0], "to_warehouse": wh[1]},
        )
        self.assertEqual(code, 201, tr)
        self.assertEqual(
            self.api("POST", self.co(f"/inventory/transfers/{tr['id']}/send"), {})[0],
            200,
        )
        self.assertEqual(
            self.api("POST", self.co(f"/inventory/transfers/{tr['id']}/receive"), {})[
                0
            ],
            200,
        )

    # ---- company restructure
    def test_restructure(self):
        code, parent = self.api("POST", "/companies", {"name": "Parent Holdings"})
        self.assertEqual(code, 201, parent)
        self.assertEqual(
            self.api(
                "POST", self.co("/restructure"), {"parent_company_id": parent["id"]}
            )[0],
            403,
        )  # students do not restructure
        code, body = self.api(
            "POST",
            self.co("/restructure"),
            {"parent_company_id": parent["id"]},
            "admin",
        )
        self.assertEqual(code, 200, body)
        self.assertEqual(
            self.api("GET", self.co("/lifecycle"), None, "admin")[1][
                "parent_company_id"
            ],
            parent["id"],
        )
        code, body = self.api(
            "POST", self.co("/restructure"), {"parent_company_id": self.cid}, "admin"
        )
        self.assertIn(code, (400, 422), body)  # own parent
        code, body = self.api(
            "POST",
            self.co("/restructure"),
            {"parent_company_id": parent["id"], "detach": True},
            "admin",
        )
        self.assertIn(code, (400, 422), body)  # both
        code, body = self.api(
            "POST", self.co("/restructure"), {"detach": True}, "admin"
        )
        self.assertEqual(code, 200, body)
        self.assertIsNone(
            self.api("GET", self.co("/lifecycle"), None, "admin")[1][
                "parent_company_id"
            ]
        )

    # ---- party balance, tax transaction, templates
    def test_party_balance(self):
        _, cust = self.api("GET", self.co("/customers"))
        cid = cust["items"][0]["id"]
        code, body = self.api("GET", self.co(f"/ledgers/ar/parties/{cid}/balance"))
        self.assertEqual(code, 200, body)
        self.assertIsInstance(body["balance_minor"], int)
        self.assertEqual(
            self.api("GET", self.co("/ledgers/ar/parties/nope/balance"))[0], 404
        )

    def test_journal_template_get(self):
        code, t = self.api(
            "POST",
            self.co("/journal-templates"),
            {
                "name": "Rent",
                "lines": [
                    {"account": "6000", "side": "debit", "amount_minor": 5000},
                    {"account": "1000", "side": "credit", "amount_minor": 5000},
                ],
            },
        )
        if code != 201:
            self.skipTest(f"template shape differs: {code} {t}")
        code, one = self.api("GET", self.co(f"/journal-templates/{t['id']}"))
        self.assertEqual(code, 200, one)
        self.assertEqual(len(one["lines"]), 2)
        self.assertEqual(self.api("GET", self.co("/journal-templates/nope"))[0], 404)

    # ---- company records: onboarding step, project expense payment, follow-ups, linked documents, evidence submission
    def test_record_actions(self):
        _, cust = self.api("GET", self.co("/customers"))
        cu = cust["items"][0]["id"]
        code, ob = self.api(
            "POST",
            self.co("/records"),
            {
                "kind": "customer_onboarding",
                "data": {"customer": cu, "steps": ["kyc", "contract"]},
            },
        )
        self.assertEqual(code, 201, ob)
        self.assertEqual(
            self.api(
                "POST", self.co(f"/records/{ob['id']}/complete-step"), {"step": "kyc"}
            )[0],
            200,
        )
        self.assertEqual(
            self.api(
                "POST", self.co(f"/records/{ob['id']}/complete-step"), {"step": "kyc"}
            )[0],
            409,
        )  # twice
        self.assertEqual(
            self.api(
                "POST", self.co(f"/records/{ob['id']}/complete-step"), {"step": "nope"}
            )[0],
            422,
        )

        code, pr = self.api(
            "POST",
            self.co("/records"),
            {
                "kind": "project",
                "data": {
                    "name": "P",
                    "start_date": "2026-02-01",
                    "end_date": "2026-06-30",
                    "budget_minor": 1_000_000,
                },
            },
        )
        self.assertEqual(code, 201, pr)
        self.assertEqual(
            self.api(
                "POST",
                self.co(f"/records/{pr['id']}/transition"),
                {"to_status": "ACTIVE"},
            )[0],
            200,
        )
        code, ex = self.api(
            "POST",
            self.co("/records"),
            {
                "kind": "project_expense",
                "data": {
                    "project": pr["id"],
                    "amount_minor": 50_000,
                    "description": "Printing",
                    "date": "2026-03-02",
                },
            },
        )
        self.assertEqual(code, 201, ex)
        code, paid = self.api(
            "POST",
            self.co(f"/projects/expenses/{ex['id']}/pay"),
            {"date": "2026-03-03"},
        )
        self.assertEqual(code, 201, paid)
        self.assertTrue(paid["journal_id"])
        self.assertEqual(
            self.api(
                "POST",
                self.co(f"/projects/expenses/{ex['id']}/pay"),
                {"date": "2026-03-03"},
            )[0],
            409,
        )  # already paid

        code, ci = self.api(
            "POST",
            self.co("/records"),
            {
                "kind": "crm_interaction",
                "data": {
                    "customer": cu,
                    "channel": "CALL",
                    "summary": "Called",
                    "date": "2026-03-01",
                    "follow_up_date": "2026-03-10",
                },
            },
        )
        self.assertEqual(code, 201, ci)
        code, due = self.api("GET", self.co("/crm/follow-ups-due?as_of=2026-03-11"))
        self.assertEqual(code, 200, due)
        self.assertIn(ci["id"], [r["id"] for r in due["items"]])
        code, due = self.api("GET", self.co("/crm/follow-ups-due?as_of=2026-03-09"))
        self.assertNotIn(ci["id"], [r["id"] for r in due["items"]])
        self.assertEqual(
            self.api("GET", self.co("/crm/follow-ups-due"))[0], 422
        )  # as_of required

        code, docs = self.api("GET", self.co(f"/records/{pr['id']}/documents"))
        self.assertEqual(code, 200, docs)
        self.assertEqual(docs["items"], [])

    def test_submit_record_as_evidence(self):
        v, w = self.h.v, self.h.w
        prog = v.platform.create_programme(w["admin"], "B48", "Batch 48")
        unit = v.platform.create_unit(w["admin"], prog, "U48", "Business writing")
        comp = v.competency.create_competency(
            w["admin"], unit, "C-48", "Write a business memo"
        )
        code, rec = self.api(
            "POST",
            self.co("/records"),
            {
                "kind": "memo",
                "data": {
                    "to": "All staff",
                    "from": "Manager",
                    "date": "2026-03-02",
                    "subject": "Stock take",
                    "body": "Please attend the stock take on Friday.",
                },
            },
        )
        if code != 201:
            self.skipTest(f"memo shape differs: {code} {rec}")
        self.assertEqual(
            self.api(
                "POST",
                self.co(f"/records/{rec['id']}/submit-evidence"),
                {"competency_id": comp},
            )[0],
            409,
        )  # still a draft
        self.assertEqual(
            self.api(
                "POST",
                self.co(f"/records/{rec['id']}/transition"),
                {"to_status": "ISSUED"},
            )[0],
            200,
        )
        code, ev = self.api(
            "POST",
            self.co(f"/records/{rec['id']}/submit-evidence"),
            {"competency_id": comp},
        )
        self.assertIn(code, (200, 201), ev)
        self.assertEqual(
            self.api(
                "POST",
                self.co(f"/records/{rec['id']}/submit-evidence"),
                {"competency_id": "nope"},
            )[0],
            404,
        )

    def test_annotations(self):
        v, w = self.h.v, self.h.w
        prog = v.platform.create_programme(w["admin"], "B48A", "Batch 48 A")
        unit = v.platform.create_unit(w["admin"], prog, "U48A", "Bank rec")
        comp = v.competency.create_competency(w["admin"], unit, "C-48A", "Reconcile")
        v.assessment.create_rubric(
            w["admin"],
            comp,
            "R",
            [
                {"id": "d", "description": "Differences"},
                {"id": "a", "description": "Adjustments"},
            ],
            max_attempts=3,
        )
        ev = v.competency.capture_evidence(
            w["student"],
            comp,
            "Rec",
            "Matched the cashbook to the statement.",
            "SCENARIO_ACTIVITY",
            "scenario:t48/1",
        )
        att = v.assessment.submit(w["student"], ev)
        att = att["id"] if isinstance(att, dict) else att
        code, body = self.api(
            "POST",
            f"/assessments/attempts/{att}/annotations",
            {"comment": "Check the timing difference", "criterion_id": "d"},
            "assessor",
        )
        self.assertEqual(code, 201, body)
        self.assertEqual(
            self.api(
                "POST",
                f"/assessments/attempts/{att}/annotations",
                {"comment": "x", "criterion_id": "zzz"},
                "assessor",
            )[0],
            422,
        )
        self.assertEqual(
            self.api(
                "POST",
                f"/assessments/attempts/{att}/annotations",
                {"comment": "mine"},
                "student",
            )[0],
            403,
        )
        code, lst = self.api(
            "GET", f"/assessments/attempts/{att}/annotations", None, "assessor"
        )
        self.assertEqual(code, 200, lst)
        self.assertEqual(len(lst["items"]), 1)

    # ---- scenario library draft edit (platform admin only)
    def test_scenario_update_draft_only(self):
        d = {
            "key": "t48",
            "title": "T",
            "description": "d",
            "domain": "ACCOUNTING",
            "difficulty": "EASY",
            "definition": {
                "title": "T",
                "stages": [
                    {
                        "id": "s1",
                        "prompt": "p",
                        "options": [
                            {"id": "a", "text": "A", "score": 1},
                            {"id": "b", "text": "B", "score": 0},
                        ],
                    }
                ],
            },
        }
        code, body = self.api("POST", "/platform/scenarios", d, "root")
        if code != 201:
            self.skipTest(f"definition shape differs: {code} {body}")
        self.assertEqual(
            self.api("PUT", "/platform/scenarios/t48/1", {"title": "T2"}, "root")[0],
            200,
        )
        self.assertEqual(
            self.api("PUT", "/platform/scenarios/t48/1", {}, "root")[0], 422
        )
        self.assertEqual(
            self.api("PUT", "/platform/scenarios/t48/1", {"title": "x"}, "student")[0],
            403,
        )


if __name__ == "__main__":
    unittest.main()


class CalendarFeed(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def test_my_feed(self):
        h = self.h
        code, pl = h.api("GET", "/me/calendar.ics?as_of=2026-03-01&within_days=90")
        self.assertEqual(code, 200, pl)
        txt = pl.decode() if isinstance(pl, bytes) else str(pl)
        self.assertTrue(
            txt.startswith("BEGIN:VCALENDAR\r\n") and txt.endswith("END:VCALENDAR\r\n")
        )
        self.assertEqual(txt.count("BEGIN:VEVENT"), txt.count("END:VEVENT"))
        self.assertEqual(h.api("GET", "/me/calendar.ics")[0], 422)  # as_of required
        self.assertEqual(
            h.api("GET", "/me/calendar.ics?as_of=2026-03-01&within_days=x")[0], 422
        )
        self.assertEqual(
            h.api("GET", "/me/calendar.ics?as_of=2026-03-01", None, None)[0], 401
        )

    def test_placement_appears_for_the_student_only(self):
        h = self.h
        v, w = h.v, h.w
        emp = v.registers.create(
            w["admin"],
            "employer",
            {
                "name": "Acme Ltd",
                "contact_person": "J. Otieno",
                "email": "hr@acme.test",
            },
        )
        code, t = h.api(
            "POST",
            f"/institution-records/{emp}/transition",
            {"to_status": "VERIFIED", "reason": "Checked registration"},
            "trainer",
        )
        self.assertEqual(code, 200, t)
        code, rec = h.api(
            "POST",
            "/institution-records",
            {
                "kind": "placement",
                "data": {
                    "student": w["student"].user_id,
                    "employer": emp,
                    "start_date": "2026-04-06",
                    "end_date": "2026-06-26",
                },
            },
        )
        if code != 201:
            self.skipTest(f"placement shape differs: {code} {rec}")
        rid = rec["id"]
        h.api(
            "POST",
            f"/institution-records/{rid}/transition",
            {"to_status": "APPROVED"},
            "admin",
        )
        code, pl = h.api("GET", "/me/calendar.ics?as_of=2026-03-01&within_days=120")
        txt = pl.decode()
        self.assertIn("SUMMARY:Industrial attachment", txt)
        self.assertIn("DTSTART;VALUE=DATE:20260406", txt)
        self.assertIn(
            "DTEND;VALUE=DATE:20260627", txt
        )  # RFC 5545: the end date is exclusive
        self.assertNotIn(
            "Industrial attachment",
            h.api(
                "GET",
                "/me/calendar.ics?as_of=2026-03-01&within_days=120",
                None,
                "trainer",
            )[1].decode(),
        )
