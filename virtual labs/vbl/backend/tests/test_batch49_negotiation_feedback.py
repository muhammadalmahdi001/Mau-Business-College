"""Batch 49 - negotiation terms (AI016/AI017) and feedback release (AI030) over real HTTP."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402


class Terms(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def start(self, side, seed=11, qty=100, lst=100_000):
        code, n = self.h.api(
            "POST",
            f"/companies/{self.cid}/negotiations",
            {
                "side": side,
                "item": "Chairs",
                "quantity": qty,
                "list_minor": lst,
                "seed": seed,
            },
            "student",
        )
        self.assertEqual(code, 201, n)
        return n

    def offer(self, nid, **kw):
        return self.h.api("POST", f"/negotiations/{nid}/offer", kw, "student")

    def test_terms_are_published_and_validated(self):
        n = self.start("SUPPLIER")
        t = n["terms"]
        self.assertIn(t["counterpart_standard_days"], (30, 45, 60))
        self.assertEqual(len(t["volume_tiers"]), 2)
        self.assertLess(
            t["volume_tiers"][0]["min_qty"], t["volume_tiers"][1]["min_qty"]
        )
        self.assertEqual(
            self.offer(n["id"], price_minor=90_000, payment_days=500)[0], 422
        )
        self.assertEqual(self.offer(n["id"], price_minor=90_000, quantity=0)[0], 422)
        self.assertEqual(
            self.offer(n["id"], price_minor=90_000, quantity=100 * 10 + 1)[0], 422
        )

    def test_credit_days_and_volume_move_the_effective_price(self):
        # same seed, same price: asking the supplier for much longer credit makes the same price worth less to them than a bigger order does
        a, b, c = (
            self.start("SUPPLIER", 5),
            self.start("SUPPLIER", 5),
            self.start("SUPPLIER", 5),
        )
        price = a["counterpart_position_minor"] - 1_500  # just under their opening
        std = a["terms"]["counterpart_standard_days"]
        ra = self.offer(a["id"], price_minor=price)[1]
        rb = self.offer(b["id"], price_minor=price, payment_days=std + 60)[1]
        rc = self.offer(c["id"], price_minor=price, quantity=250)[1]
        hist = lambda n: self.h.api("GET", f"/negotiations/{n}", None, "student")[1][
            "history"
        ][0]  # noqa: E731
        ea, eb, ec = (
            hist(a["id"])["effective_minor"],
            hist(b["id"])["effective_minor"],
            hist(c["id"])["effective_minor"],
        )
        self.assertEqual(ea, price)  # standard terms and quantity: unchanged behaviour
        self.assertLess(eb, ea)  # more credit costs the payer
        self.assertGreater(ec, ea)  # a bigger order earns a discount
        self.assertEqual(ra["outcome"], "COUNTER")
        self.assertEqual(rb["outcome"], "COUNTER")

    def test_deal_stores_agreed_terms_and_total(self):
        n = self.start("SUPPLIER", 21)
        std = n["terms"]["counterpart_standard_days"]
        big = n["terms"]["volume_tiers"][1]["min_qty"]
        r = self.offer(
            n["id"], price_minor=n["list_minor"], payment_days=std - 10, quantity=big
        )[1]  # paying faster and buying more, at list price
        self.assertEqual(r["outcome"], "DEAL", r)
        self.assertEqual(r["terms"]["agreed_days"], std - 10)
        self.assertEqual(r["terms"]["agreed_quantity"], big)
        self.assertEqual(r["total_minor"], r["deal_minor"] * big)
        self.assertGreaterEqual(r["score"], 0)
        self.assertEqual(self.offer(n["id"], price_minor=1)[0], 409)  # closed

    def test_customer_side_and_default_behaviour(self):
        n = self.start("CUSTOMER", 3)
        r = self.offer(n["id"], price_minor=n["list_minor"])[
            1
        ]  # no terms sent: standard days and quantity
        self.assertIn(
            r["outcome"], ("COUNTER", "STALLED", "INSULTING", "WALKED_AWAY", "DEAL")
        )
        self.assertIsNotNone(
            self.h.api("GET", f"/negotiations/{n['id']}", None, "student")[1][
                "history"
            ][0]["payment_days"]
        )

    def test_consent_withdrawal_blocks_practice(self):
        self.h.api(
            "POST",
            "/privacy/consents",
            {"purpose": "ai_practice", "granted": False},
            "student",
        )
        code, body = self.h.api(
            "POST",
            f"/companies/{self.cid}/negotiations",
            {"side": "SUPPLIER", "item": "x", "quantity": 1, "list_minor": 1000},
            "student",
        )
        self.assertEqual(code, 403, body)
        self.h.api(
            "POST",
            "/privacy/consents",
            {"purpose": "ai_practice", "granted": True},
            "student",
        )
        self.assertEqual(
            self.h.api(
                "POST",
                f"/companies/{self.cid}/negotiations",
                {"side": "SUPPLIER", "item": "x", "quantity": 1, "list_minor": 1000},
                "student",
            )[0],
            201,
        )


if __name__ == "__main__":
    unittest.main()
