"""Batch 50 - live attendance (IN007), library lending (IN008), scheduled roster sync (IN002), LMS grade read-back (IN001),
encrypted stored files (IN006) and encrypted backups (SXSEC008). Kept short: one happy path and the main refusals per feature."""

import datetime as dt
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("VBL_SECRET", "test-secret-not-for-production")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")
from tools import demo_world  # noqa: E402
from vbl.errors import Conflict, Forbidden, NotFound, ValidationFailed  # noqa: E402
from vbl.security import Actor  # noqa: E402
from http_harness import Harness  # noqa: E402

PW = "Str0ngPassw0rd"
T0 = dt.datetime(2026, 11, 2, 9, 0, tzinfo=dt.timezone.utc)


def world():
    w = demo_world.build()
    v, inst = w["v"], w["inst"]
    w["students"] = [
        Actor(
            v.platform.create_user(
                w["admin"], f"s{i}@demo.test", f"s{i}", PW, "student"
            ),
            inst,
            "student",
        )
        for i in (1, 2, 3)
    ]
    return w


def at(svc, minutes):
    svc.clock = lambda: T0 + dt.timedelta(minutes=minutes)


class Attendance(unittest.TestCase):
    def test_live_session(self):
        w = world()
        v, tr, (s1, s2, s3) = w["v"], w["trainer"], w["students"]
        live = v.links.add_video(
            tr,
            "Revision call",
            "https://zoom.us/j/123456789",
            starts_at="2026-11-02T09:00",
        )
        rec = v.links.add_video(
            tr, "Lesson", "https://vimeo.com/123456789", duration_s=600
        )
        at(v.attendance, -30)
        with self.assertRaises(Conflict):
            v.attendance.check_in(s1, live["id"])  # not open yet
        at(v.attendance, -5)
        self.assertTrue(v.attendance.check_in(s1, live["id"])["present"])
        at(v.attendance, 25)
        r = v.attendance.check_in(s1, live["id"])  # heartbeat
        self.assertEqual(r["minutes"], 30)
        late = v.attendance.check_in(s2, live["id"])
        self.assertTrue(late["late"] and not r["late"])
        v.attendance.mark(tr, live["id"], s3.user_id, False, "no show")
        with self.assertRaises(Conflict):
            v.attendance.check_in(
                s3, live["id"]
            )  # staff absence is not overridden by the student
        v.attendance.mark(tr, live["id"], s3.user_id, True)  # staff can correct it
        rep = v.attendance.report(tr, live["id"])
        self.assertEqual((rep["present"], rep["absent"], rep["late"]), (3, 0, 1))
        self.assertIn("s2@demo.test", v.attendance.report_csv(tr, live["id"]))
        with self.assertRaises(Forbidden):
            v.attendance.mark(s1, live["id"], s2.user_id, False)
        with self.assertRaises(Forbidden):
            v.attendance.report(s1, live["id"])
        with self.assertRaises(Conflict):
            v.attendance.check_in(
                s1, rec["id"]
            )  # recorded video: progress, not attendance
        at(v.attendance, 60 * 13)
        with self.assertRaises(Conflict):
            v.attendance.check_in(s2, live["id"])  # closed
        self.assertEqual(len(v.attendance.mine(s1)), 1)


class Lending(unittest.TestCase):
    def test_loans_holds_renewals(self):
        w = world()
        v, tr, (s1, s2, s3) = w["v"], w["trainer"], w["students"]
        at(v.lending, 0)
        book = v.links.add_item(tr, title="Accounting Basics", kind="BOOK")
        link = v.links.add_item(
            tr, title="Online guide", kind="LINK", url="https://example.org/guide"
        )
        with self.assertRaises(Conflict):
            v.lending.add_copies(tr, link["id"])
        with self.assertRaises(Conflict):
            v.lending.checkout(tr, book["id"], s1.user_id)  # no copies yet
        v.lending.add_copies(tr, book["id"], 1)
        ln = v.lending.checkout(tr, book["id"], s1.user_id, 14)
        self.assertEqual(v.lending.availability(s1, book["id"])["can_borrow_now"], 0)
        with self.assertRaises(Conflict):
            v.lending.place_hold(s1, book["id"])  # already has it
        h = v.lending.place_hold(s2, book["id"])
        self.assertEqual(h["queue_position"], 1)
        with self.assertRaises(Conflict):
            v.lending.renew(s1, ln["loan_id"])  # someone is waiting
        with self.assertRaises(NotFound):
            v.lending.renew(s3, ln["loan_id"])  # not your loan
        at(v.lending, 60 * 24 * 16)
        self.assertTrue(v.lending.loans(tr, overdue=True)[0]["overdue"])
        back = v.lending.return_copy(tr, ln["loan_id"])
        self.assertEqual((back["days_late"], back["hold_ready_for"]), (2, [s2.user_id]))
        with self.assertRaises(Conflict):
            v.lending.checkout(
                tr, book["id"], s3.user_id
            )  # the copy is kept for the hold
        out = v.lending.checkout(tr, book["id"], s2.user_id)
        self.assertEqual(v.lending.my_holds(s2), [])
        # renewals and overdue block
        b2 = v.links.add_item(tr, title="Tax Guide", kind="STANDARD")
        v.lending.add_copies(tr, b2["id"], 2)
        at(v.lending, 60 * 24 * 16)
        x = v.lending.checkout(tr, b2["id"], s3.user_id, 7)
        v.lending.renew(s3, x["loan_id"])
        v.lending.renew(s3, x["loan_id"])
        with self.assertRaises(Conflict):
            v.lending.renew(s3, x["loan_id"])
        at(v.lending, 60 * 24 * 16 + 60 * 24 * 30)
        with self.assertRaises(Conflict):
            v.lending.checkout(tr, book["id"], s3.user_id)  # s3 has an overdue loan
        self.assertEqual(out["student_id"], s2.user_id)


ROSTER = "admission_no,name,email,status\n" + "".join(
    f"A{i:03d},Student {i},st{i}@school.test,ACTIVE\n" for i in range(12)
)


class RosterSchedule(unittest.TestCase):
    def test_drop_folder_policy(self):
        w = world()
        v, adm = w["v"], w["admin"]
        with tempfile.TemporaryDirectory() as d:
            os.environ["VBL_SIS_DROP_DIR"] = d
            try:
                os.makedirs(os.path.join(d, w["inst"]))
                path = os.path.join(d, w["inst"], "roster.csv")
                put = lambda txt: open(path, "w").write(txt)  # noqa: E731
                with self.assertRaises(Forbidden):
                    v.sis_schedule.configure(w["trainer"], True)
                v.sis_schedule.configure(adm, True, "WITHDRAW")
                put(ROSTER)
                r = v.sis_schedule.run_due()[0]
                self.assertEqual((r["status"], r["applied"]), ("APPLIED", 12))
                self.assertEqual(v.sis_schedule.run(adm)["status"], "UNCHANGED")
                put(
                    "admission_no,name,email,status\nA000,Student 0,st0@school.test,ACTIVE\n"
                )
                held = v.sis_schedule.run(adm)
                self.assertEqual((held["status"], held["would_withdraw"]), ("HELD", 11))
                done = v.sis_schedule.run(adm, confirm_bulk=True)
                self.assertEqual(len(done["withdrawn"]), 11)
                self.assertEqual(len(v.sis.list_records(adm, status="WITHDRAWN")), 11)
                put("admission_no,name,email,status\nA000,,bad,ACTIVE\n")
                self.assertEqual(v.sis_schedule.run(adm)["status"], "REJECTED")
                self.assertEqual(v.sis_schedule.status(adm)["last_status"], "REJECTED")
            finally:
                del os.environ["VBL_SIS_DROP_DIR"]

    def test_report_policy_keeps_absent_active(self):
        w = world()
        v, adm = w["v"], w["admin"]
        v.sis_schedule.configure(adm, True, "REPORT")
        v.sis_schedule.run(adm, ROSTER)
        r = v.sis_schedule.run(
            adm, "admission_no,name,email\nA000,Student 0,st0@school.test\n"
        )
        self.assertEqual((len(r["absent_admission_nos"]), r["withdrawn"]), (11, []))
        self.assertEqual(len(v.sis.list_records(adm, status="ACTIVE")), 12)


class LmsGrades(unittest.TestCase):
    def test_import_and_reconcile(self):
        w = world()
        v, adm, tr, s1 = w["v"], w["admin"], w["trainer"], w["students"][0]
        prog = v.platform.create_programme(adm, "PG", "Programme")
        unit = v.platform.create_unit(adm, prog, "UN1", "Unit")
        v.competency.create_competency(adm, unit, "C1", "Competency one")
        with self.assertRaises(Conflict):
            v.lms_grades.import_grades(
                tr, unit, "student_email,grade\n", "generic"
            )  # not linked yet
        v.lms.link_course(tr, unit, "COURSE-1", "Course")
        res = v.lms_grades.import_grades(
            tr,
            unit,
            "student_email,Grade\ns1@demo.test,80%\nnobody@x.test,50\n,\n",
            "generic",
        )
        self.assertEqual((res["imported"], res["unmatched_count"]), (1, 1))
        with self.assertRaises(ValidationFailed):
            v.lms_grades.import_grades(
                tr, unit, "student_email,grade\ns1@demo.test,eighty\n"
            )
        self.assertEqual(
            v.lms_grades.reconcile(tr, unit)["items"][0]["lms_percent"], 80.0
        )  # the failed file changed nothing
        rec = v.lms_grades.reconcile(tr, unit)
        self.assertEqual(
            (rec["items"][0]["lab_percent"], rec["items"][0]["flag"]), (0, "LMS_HIGHER")
        )
        v.lms_grades.import_grades(
            tr,
            unit,
            "Email address,Course total (Percentage)\ns1@demo.test,2\n",
            "moodle",
        )
        self.assertEqual(v.lms_grades.reconcile(tr, unit)["items"][0]["flag"], "MATCH")
        with self.assertRaises(Forbidden):
            v.lms_grades.reconcile(s1, unit)


class EncryptedAtRest(unittest.TestCase):
    def test_files_encrypted_and_old_ones_moved(self):
        w = world()
        v, s1, root = w["v"], w["students"][0], w["root"]
        old = v.storage.put(s1, "old.txt", b"plain old file")
        self.assertFalse(v.storage.encrypted)
        os.environ["VBL_STORAGE_ENCRYPT"] = "1"
        try:
            v.storage.enable_encryption()
        finally:
            del os.environ["VBL_STORAGE_ENCRYPT"]
        new = v.storage.put(s1, "new.txt", b"secret new file")
        raw = v.storage.backends["memory"].d
        self.assertTrue(all(b"secret new file" not in x for x in raw.values()))
        self.assertTrue(any(b"plain old file" in x for x in raw.values()))
        self.assertEqual(v.storage.get(s1, new["id"])[1], b"secret new file")
        self.assertEqual(v.storage.usage(w["admin"])["files_not_encrypted"], 1)
        with self.assertRaises(Forbidden):
            v.storage.encrypt_existing(w["admin"])
        self.assertEqual(
            v.storage.encrypt_existing(root), {"re_encrypted": 1, "failed": []}
        )
        self.assertTrue(all(b"plain old file" not in x for x in raw.values()))
        self.assertEqual(v.storage.get(s1, old["id"])[1], b"plain old file")
        self.assertEqual(v.storage.usage(w["admin"])["files_not_encrypted"], 0)

    def test_encrypted_backup_verify_restore(self):
        w = world()
        v, root = w["v"], w["root"]
        with tempfile.TemporaryDirectory() as d:
            b = v.secctl.create_backup(root, d, encrypt=True)
            self.assertTrue(
                b["encrypted"]
                and b["path"].endswith(".enc")
                and b["status"] == "VERIFIED"
            )
            self.assertFalse(
                open(b["path"], "rb").read(16).startswith(b"SQLite format 3")
            )
            self.assertEqual(len(os.listdir(d)), 1)  # the plain copy is gone
            self.assertEqual(
                v.secctl.verify_backup(root, b["id"])["status"], "VERIFIED"
            )
            out = v.secctl.restore_copy(root, b["id"], d)
            self.assertTrue(
                open(out["path"], "rb").read(16).startswith(b"SQLite format 3")
            )
            plain = v.secctl.create_backup(root, d, encrypt=False)
            self.assertFalse(plain["encrypted"])
            blob = bytearray(open(b["path"], "rb").read())
            blob[40] ^= 1
            open(b["path"], "wb").write(bytes(blob))
            self.assertEqual(v.secctl.verify_backup(root, b["id"])["status"], "FAILED")
            with self.assertRaises(Forbidden):
                v.secctl.restore_copy(w["admin"], b["id"], d)


class Director(unittest.TestCase):
    def test_apply_to_calendar(self):
        w = world()
        v, tr, st, cid = w["v"], w["trainer"], w["students"][0], w["cid"]
        r = v.director.apply(tr, cid, "2026-11-01", seed=11, events=3, days=20)
        self.assertEqual(len(r["created"]), 3)
        cal = v.enterprise.calendar(tr, cid, "2026-11-01", "2026-12-31")
        self.assertEqual(
            len([x for x in cal if x["title"].startswith("[Scenario]")]), 3
        )
        again = v.director.apply(tr, cid, "2026-11-01", seed=11, events=3, days=20)
        self.assertEqual((len(again["created"]), len(again["skipped"])), (0, 3))
        with self.assertRaises(Forbidden):
            v.director.apply(st, cid, "2026-11-01", seed=11)
        with self.assertRaises(ValidationFailed):
            v.director.apply(tr, cid, "01/11/2026", seed=11)


class Http(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def test_routes(self):
        a = self.h.api
        code, vid = a(
            "POST",
            "/videos",
            {
                "title": "Live",
                "url": "https://meet.jit.si/vbl-demo-room",
                "starts_at": "2030-01-01T10:00",
            },
            "trainer",
        )
        self.assertEqual(code, 201, vid)
        self.assertEqual(
            a("POST", f"/videos/{vid['id']}/attendance/check-in", {}, "student")[0], 409
        )  # far outside the window
        self.assertEqual(
            a("GET", f"/videos/{vid['id']}/attendance", None, "student")[0], 403
        )
        self.assertEqual(
            a("GET", f"/videos/{vid['id']}/attendance", None, "trainer")[0], 200
        )
        code, it = a(
            "POST",
            "/library/items",
            {"title": "Ledger Book", "kind": "BOOK"},
            "trainer",
        )
        self.assertEqual(code, 201, it)
        self.assertEqual(
            a("POST", f"/library/items/{it['id']}/copies", {"count": 2}, "trainer")[0],
            201,
        )
        code, av = a("GET", f"/library/items/{it['id']}/availability", None, "student")
        self.assertEqual((code, av["can_borrow_now"]), (200, 2))
        uid = self.h.w["student"].user_id
        code, ln = a(
            "POST",
            f"/library/items/{it['id']}/checkout",
            {"student_id": uid, "days": 7},
            "trainer",
        )
        self.assertEqual(code, 201, ln)
        self.assertEqual(
            a("GET", "/me/library", None, "student")[1]["loans"][0]["loan_id"],
            ln["loan_id"],
        )
        self.assertEqual(
            a("POST", f"/library/loans/{ln['loan_id']}/return", {}, "student")[0], 403
        )
        self.assertEqual(
            a("POST", f"/library/loans/{ln['loan_id']}/return", {}, "trainer")[0], 200
        )
        self.assertEqual(
            a(
                "PUT",
                "/sis/schedule",
                {"enabled": True, "absent_policy": "BOGUS"},
                "admin",
            )[0],
            422,
        )
        code, st = a(
            "PUT",
            "/sis/schedule",
            {"enabled": False, "absent_policy": "REPORT"},
            "admin",
        )
        self.assertEqual((code, st["enabled"]), (200, False))
        self.assertEqual(a("POST", "/storage/encrypt-existing", {}, "admin")[0], 403)
        self.assertEqual(
            a("POST", "/lms/units/none/grades/import", {"csv": "a,b"}, "trainer")[0],
            409,
        )


if __name__ == "__main__":
    unittest.main()
