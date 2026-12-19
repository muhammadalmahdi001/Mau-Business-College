"""Batch 48 - cash budgets may plan a fall (with a migration for older files) and curriculum mappings can be edited and removed."""

import os
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402
from vbl.db import Database  # noqa: E402


class CashBudget(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def co(self, t):
        return f"/companies/{self.cid}{t}"

    def test_cash_budget_can_plan_a_fall_other_kinds_cannot(self):
        api = self.h.api
        code, b = api(
            "POST",
            self.co("/budgets"),
            {
                "type": "CASH",
                "name": "Cash Q1",
                "period_start": "2027-01-01",
                "period_end": "2027-03-31",
                "lines": [{"account": "1000", "amount_minor": -250_000}],
            },
        )
        self.assertEqual(code, 201, b)
        code, got = api("GET", self.co(f"/budgets/{b['id']}"))
        self.assertEqual(got["lines"][0]["amount_minor"], -250_000)
        self.assertEqual(
            api(
                "PUT",
                self.co(f"/budgets/{b['id']}/lines"),
                {"account": "1000", "amount_minor": -1},
            )[0],
            200,
        )
        code, v = api("GET", self.co(f"/budgets/{b['id']}/variance"))
        self.assertEqual(code, 200, v)
        code, e = api(
            "POST",
            self.co("/budgets"),
            {
                "type": "EXPENSE",
                "name": "Exp",
                "period_start": "2027-01-01",
                "period_end": "2027-03-31",
                "lines": [{"account": "6000", "amount_minor": -5}],
            },
        )
        self.assertEqual(code, 422, e)
        code, ok = api(
            "POST",
            self.co("/budgets"),
            {
                "type": "EXPENSE",
                "name": "Exp ok",
                "period_start": "2027-01-01",
                "period_end": "2027-03-31",
                "lines": [{"account": "6000", "amount_minor": 5}],
            },
        )
        self.assertEqual(code, 201, ok)
        self.assertEqual(
            api(
                "PUT",
                self.co(f"/budgets/{ok['id']}/lines"),
                {"account": "6000", "amount_minor": -5},
            )[0],
            422,
        )

    def test_database_refuses_negative_outside_cash(self):
        db = self.h.v.db
        b = db.one("SELECT id FROM budgets WHERE type<>'CASH' LIMIT 1")
        a = db.one(
            "SELECT id FROM accounts WHERE company_id=? LIMIT 1 OFFSET 3", (self.cid,)
        )
        if not b:
            self.skipTest("no non-cash budget yet")
        with self.assertRaises(sqlite3.DatabaseError):
            db.run(
                "INSERT INTO budget_lines(id,budget_id,account_id,amount_minor) VALUES('x',?,?,-1)",
                (b["id"], a["id"]),
            )


class MigrationFromOlderFile(unittest.TestCase):
    def test_old_check_is_rebuilt_and_rows_survive(self):
        d = tempfile.mkdtemp()
        path = os.path.join(d, "old.db")
        db = Database(path)  # a current file
        # make it look like a pre-batch-48 file: rebuild budget_lines WITH the old CHECK and without the new triggers
        db.conn.executescript("""
            DROP TRIGGER IF EXISTS bl_neg_ins; DROP TRIGGER IF EXISTS bl_neg_upd;
            ALTER TABLE budget_lines RENAME TO bl_tmp;
            CREATE TABLE budget_lines(id TEXT PRIMARY KEY, budget_id TEXT NOT NULL REFERENCES budgets(id),
              account_id TEXT NOT NULL REFERENCES accounts(id), amount_minor INTEGER NOT NULL CHECK(amount_minor>=0), UNIQUE(budget_id,account_id));
            DROP TABLE bl_tmp;
            CREATE TRIGGER bl_locked_ins BEFORE INSERT ON budget_lines WHEN (SELECT status FROM budgets WHERE id=NEW.budget_id)<>'DRAFT'
              BEGIN SELECT RAISE(ABORT,'budget is no longer a draft'); END;
        """)
        sql = db.conn.execute(
            "SELECT sql FROM sqlite_master WHERE name='budget_lines'"
        ).fetchone()[0]
        self.assertIn("amount_minor>=0", sql.replace(" ", ""))
        db.conn.close()
        db2 = Database(path)  # opening it runs the migration
        sql = db2.conn.execute(
            "SELECT sql FROM sqlite_master WHERE name='budget_lines'"
        ).fetchone()[0]
        self.assertNotIn("amount_minor>=0", sql.replace(" ", ""))
        names = {
            r[0]
            for r in db2.conn.execute(
                "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='budget_lines'"
            )
        }
        self.assertTrue({"bl_locked_ins", "bl_neg_ins", "bl_neg_upd"} <= names, names)
        db2.conn.close()
        Database(path).conn.close()  # idempotent: a second open changes nothing


class Mappings(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        v, w = cls.h.v, cls.h.w
        prog = v.platform.create_programme(w["admin"], "M48", "Mappings")
        unit = v.platform.create_unit(w["admin"], prog, "UM", "Unit")
        cls.comp = v.competency.create_competency(
            w["admin"], unit, "C-M48", "Prepare a budget"
        )

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def test_edit_and_delete(self):
        api, comp = self.h.api, self.comp
        code, m = api(
            "POST",
            f"/competencies/{comp}/mappings",
            {"occupational_task": "Draft budget", "evidence_type": "DOCUMENT"},
            "admin",
        )
        self.assertEqual(code, 201, m)
        mid = m["id"]
        code, one = api(
            "PUT",
            f"/competencies/{comp}/mappings/{mid}",
            {
                "occupational_task": "Draft the annual budget",
                "assessment_requirement": "Signed by a supervisor",
            },
            "admin",
        )
        self.assertEqual(code, 200, one)
        self.assertEqual(one["occupational_task"], "Draft the annual budget")
        self.assertEqual(
            api(
                "PUT",
                f"/competencies/{comp}/mappings/{mid}",
                {"occupational_task": "Draft the annual budget"},
                "admin",
            )[0],
            422,
        )  # no change
        self.assertEqual(
            api(
                "PUT",
                f"/competencies/{comp}/mappings/{mid}",
                {"evidence_type": "NOPE"},
                "admin",
            )[0],
            422,
        )
        self.assertEqual(
            api(
                "PUT",
                f"/competencies/{comp}/mappings/{mid}",
                {"occupational_task": "x"},
                "student",
            )[0],
            403,
        )
        self.assertEqual(
            api(
                "PUT",
                f"/competencies/{comp}/mappings/nope",
                {"occupational_task": "x"},
                "admin",
            )[0],
            404,
        )
        self.assertEqual(
            api("DELETE", f"/competencies/{comp}/mappings/{mid}", None, "admin")[0], 422
        )  # reason required
        self.assertEqual(
            api(
                "DELETE",
                f"/competencies/{comp}/mappings/{mid}?reason=Duplicate",
                None,
                "student",
            )[0],
            403,
        )
        self.assertEqual(
            api(
                "DELETE",
                f"/competencies/{comp}/mappings/{mid}?reason=Duplicate",
                None,
                "admin",
            )[0],
            200,
        )
        code, lst = api("GET", f"/competencies/{comp}/mappings", None, "admin")
        self.assertEqual([x["id"] for x in lst["items"]], [])
        trail = self.h.v.db.all(
            "SELECT action FROM audit_events WHERE action LIKE 'competency.map%'"
        )
        self.assertTrue(
            {"competency.map", "competency.map_update", "competency.map_delete"}
            <= {t["action"] for t in trail},
            trail,
        )


if __name__ == "__main__":
    unittest.main()
