"""Batch 52 - payments (IN009), OneRoster (IN002), provider attendance (IN007), fines + ISBN (IN008), verified references (AD012), rubric map (VBI027)."""

import base64
import datetime as dt
import json
import os
import sys
import unittest
import urllib.parse

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("VBL_SECRET", "test-secret-not-for-production")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")
os.environ["VBL_WEBHOOK_ALLOW_HTTP"] = "1"
os.environ["VBL_WEBHOOK_ALLOW_PRIVATE"] = "1"
from tools import demo_world  # noqa: E402
from fakes52 import Fake  # noqa: E402
from helpers49 import seed_attempt  # noqa: E402
from vbl.errors import Conflict, Forbidden, NotFound, ValidationFailed  # noqa: E402
from vbl.security import Actor  # noqa: E402
from vbl.services.batch52 import parse_provider_report, normalise_phone  # noqa: E402

PW = "Str0ngPassw0rd"
T0 = dt.datetime(2026, 11, 2, 9, 0, tzinfo=dt.timezone.utc)


def world(n=3):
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
        for i in range(1, n + 1)
    ]
    w["code"] = v.db.one("SELECT code FROM institutions WHERE id=?", (inst,))["code"]
    return w


def invoice(w, amount=50000):
    v, s, cid = w["v"], w["student"], w["cid"]
    cust = v.company.add_customer(s, cid, "Pay Me Ltd", 100_000_000)
    cust = cust["id"] if isinstance(cust, dict) else cust
    inv = v.subledger.customer_invoice(s, cid, cust, "2026-10-01", amount)
    return inv["id"] if isinstance(inv, dict) else inv


def outstanding(v, inv_id):
    d = v.db.one("SELECT amount_minor FROM sl_documents WHERE id=?", (inv_id,))[
        "amount_minor"
    ]
    return (
        d
        - v.db.one(
            "SELECT COALESCE(SUM(amount_minor),0) s FROM sl_allocations WHERE invoice_id=?",
            (inv_id,),
        )["s"]
    )


class Payments(unittest.TestCase):
    def test_sandbox_flow(self):
        w = world()
        v, s, cid = w["v"], w["student"], w["cid"]
        inv = invoice(w)
        r = v.payments.request(s, cid, inv, "0712345678", "idem-key-0001")
        self.assertEqual(
            (r["status"], r["provider"], r["amount_minor"]),
            ("PENDING", "SANDBOX", 50000),
        )
        self.assertEqual(
            v.payments.request(s, cid, inv, "254712345678", "idem-key-0001")["id"],
            r["id"],
        )  # a repeat tap is the same request
        with self.assertRaises(Conflict):
            v.payments.request(
                s, cid, inv, "0712345678", "idem-key-0001", 100
            )  # same key, different payment
        with self.assertRaises(Conflict):
            v.payments.request(
                s, cid, inv, "0712345678", "idem-key-0002"
            )  # one waiting request per invoice
        with self.assertRaises(NotFound):
            v.payments.get(w["students"][0], r["id"])  # someone else's
        done = v.payments.complete_sandbox(s, r["id"])
        self.assertEqual(done["status"], "SUCCESS")
        self.assertTrue(done["receipt_id"])
        self.assertEqual(outstanding(v, inv), 0)
        self.assertEqual(
            v.payments.complete_sandbox(s, r["id"])["status"], "SUCCESS"
        )  # answering twice changes nothing
        with self.assertRaises(ValidationFailed):
            v.payments.request(
                s, cid, inv, "0712345678", "idem-key-0003"
            )  # nothing outstanding
        # failure paths by phone ending
        inv2 = invoice(w, 20000)
        bad = v.payments.request(s, cid, inv2, "0700000000", "idem-key-0004")
        self.assertEqual(v.payments.complete_sandbox(s, bad["id"])["status"], "FAILED")
        self.assertEqual(outstanding(v, inv2), 20000)
        with self.assertRaises(ValidationFailed):
            normalise_phone("12345")

    def test_daraja_against_a_fake_with_callback_security(self):
        import base64 as b

        seen = {}

        def handler(m, path, hdr, body):
            if path.startswith("/oauth/v1/generate"):
                seen["basic"] = hdr.get("authorization")
                return 200, {"access_token": "T"}
            d = json.loads(body)
            if path == "/mpesa/stkpush/v1/processrequest":
                assert hdr.get("authorization") == "Bearer T"
                assert (
                    d["Password"]
                    == b.b64encode(
                        (d["BusinessShortCode"] + "PASSKEY" + d["Timestamp"]).encode()
                    ).decode()
                )
                seen["push"] = d
                seen["n"] = seen.get("n", 0) + 1
                return 200, {
                    "ResponseCode": "0",
                    "CheckoutRequestID": f"ws_CO_{seen['n']}",
                }
            if path == "/mpesa/stkpushquery/v1/query":
                return 200, {"ResultCode": "0", "ResultDesc": "ok"}
            return 404, {}

        f = Fake(handler)
        try:
            w = world()
            v, s, cid = w["v"], w["student"], w["cid"]
            v.connectors.put(
                w["admin"],
                "PAYMENT",
                {
                    "provider": "DARAJA",
                    "base_url": f.base,
                    "shortcode": "174379",
                    "callback_url": "https://lab.example/api/v1/payments/callback",
                    "consumer_key": "CK",
                },
                {
                    "consumer_secret": "CS",
                    "passkey": "PASSKEY",
                    "callback_token": "tok-123456",
                },
            )
            inv = invoice(w, 50000)
            r = v.payments.request(s, cid, inv, "0712345678", "idem-key-1001")
            self.assertEqual((r["status"], r["checkout_id"]), ("PENDING", "ws_CO_1"))
            self.assertEqual(seen["push"]["Amount"], 500)
            self.assertTrue(
                seen["push"]["CallBackURL"].endswith(f"/{w['code']}/tok-123456")
            )
            cb = {
                "Body": {
                    "stkCallback": {
                        "MerchantRequestID": "m",
                        "CheckoutRequestID": "ws_CO_1",
                        "ResultCode": 0,
                        "ResultDesc": "ok",
                        "CallbackMetadata": {
                            "Item": [
                                {"Name": "Amount", "Value": 500.0},
                                {"Name": "MpesaReceiptNumber", "Value": "QKX1ABC23"},
                            ]
                        },
                    }
                }
            }
            with self.assertRaises(Forbidden):
                v.payments.callback(w["code"], "wrong-token", cb)
            v.payments.callback(w["code"], "tok-123456", cb)
            g = v.payments.get(s, r["id"])
            self.assertEqual(
                (g["status"], g["provider_receipt"]), ("SUCCESS", "QKX1ABC23")
            )
            self.assertTrue(g["receipt_id"])
            before = v.db.one(
                "SELECT COUNT(*) n FROM sl_documents WHERE doc_type='PAYMENT'"
            )["n"]
            v.payments.callback(
                w["code"], "tok-123456", cb
            )  # provider retries: nothing new
            self.assertEqual(
                v.db.one(
                    "SELECT COUNT(*) n FROM sl_documents WHERE doc_type='PAYMENT'"
                )["n"],
                before,
            )
            # amount mismatch is refused and nothing is posted
            inv2 = invoice(w, 30000)
            r2 = v.payments.request(s, cid, inv2, "0712345678", "idem-key-1002")
            cb2 = json.loads(json.dumps(cb))
            cb2["Body"]["stkCallback"]["CheckoutRequestID"] = r2["checkout_id"]
            cb2["Body"]["stkCallback"]["CallbackMetadata"]["Item"][0]["Value"] = 1.0
            v.payments.callback(w["code"], "tok-123456", cb2)
            self.assertEqual(v.payments.get(s, r2["id"])["status"], "FAILED")
            self.assertEqual(outstanding(v, inv2), 30000)
            # lost callback -> refresh asks the provider
            inv3 = invoice(w, 10000)
            r3 = v.payments.request(s, cid, inv3, "0712345678", "idem-key-1003")
            self.assertEqual(v.payments.refresh(s, r3["id"])["status"], "SUCCESS")
            # unknown checkout id is accepted quietly, user cancelled maps to CANCELLED
            self.assertTrue(
                v.payments.callback(
                    w["code"],
                    "tok-123456",
                    {
                        "Body": {
                            "stkCallback": {
                                "CheckoutRequestID": "nope",
                                "ResultCode": 1032,
                            }
                        }
                    },
                )["accepted"]
            )
        finally:
            f.close()

    def test_daraja_needs_whole_shillings(self):
        f = Fake(lambda m, p, h, b: (200, {"access_token": "T"}))
        try:
            w = world()
            v = w["v"]
            v.connectors.put(
                w["admin"],
                "PAYMENT",
                {
                    "provider": "DARAJA",
                    "base_url": f.base,
                    "shortcode": "1",
                    "callback_url": "https://x.example/cb",
                    "consumer_key": "k",
                },
                {
                    "consumer_secret": "s",
                    "passkey": "p",
                    "callback_token": "tok-123456",
                },
            )
            inv = invoice(w, 50050)
            with self.assertRaises(ValidationFailed):
                v.payments.request(
                    w["student"], w["cid"], inv, "0712345678", "idem-key-2001"
                )
        finally:
            f.close()


ROSTER_USERS = [
    {
        "sourcedId": f"u{i}",
        "identifier": f"A{i:03d}",
        "givenName": "Stu",
        "familyName": str(i),
        "email": f"or{i}@school.test",
        "status": "active",
        "enabledUser": True,
        "role": "student",
    }
    for i in range(12)
]


class OneRoster(unittest.TestCase):
    def test_pull_pages_and_apply(self):
        def handler(m, path, hdr, body):
            if path == "/token":
                f = urllib.parse.parse_qs(body.decode())
                return (
                    (200, {"access_token": "AT"})
                    if f["client_secret"] == ["SEC"]
                    and "roster-core.readonly" in f["scope"][0]
                    else (401, {})
                )
            if path.startswith("/ims/oneroster/v1p1/users"):
                if hdr.get("authorization") != "Bearer AT":
                    return 401, {}
                q = urllib.parse.parse_qs(urllib.parse.urlparse(path).query)
                off, lim = int(q["offset"][0]), int(q["limit"][0])
                return 200, {"users": ROSTER_USERS[off : off + lim]}
            return 404, {}

        f = Fake(handler)
        try:
            w = world()
            v, adm = w["v"], w["admin"]
            v.connectors.put(
                adm,
                "ONEROSTER",
                {
                    "base_url": f.base,
                    "token_url": f.base + "/token",
                    "client_id": "C",
                    "page_size": 10,
                },
                {"client_secret": "SEC"},
            )
            self.assertEqual(len(v.oneroster.fetch(adm)), 12)  # two pages
            out = v.oneroster.sync(adm)
            self.assertEqual((out["status"], out["applied"]), ("APPLIED", 12))
            self.assertEqual(len(v.sis.list_records(adm)), 12)
            self.assertEqual(v.oneroster.sync(adm)["status"], "UNCHANGED")
            with self.assertRaises(Forbidden):
                v.oneroster.sync(w["trainer"])
            self.assertEqual(len(v.oneroster.runs(adm)), 2)
            v.connectors.put(adm, "ONEROSTER", {}, {"client_secret": "WRONG"})
            self.assertEqual(v.oneroster.sync(adm)["status"], "FAILED")
        finally:
            f.close()


ZOOM_CSV = (
    "Name (Original Name),User Email,Join Time,Leave Time,Duration (Minutes),Guest\n"
    "S One,s1@demo.test,11/02/2026 09:01:00 AM,11/02/2026 09:40:00 AM,39,No\n"
    "S One,s1@demo.test,11/02/2026 09:50:00 AM,11/02/2026 10:00:00 AM,10,No\n"
    "S Two,s2@demo.test,11/02/2026 09:30:00 AM,11/02/2026 09:34:00 AM,4,No\n"
    "Visitor,visitor@else.org,11/02/2026 09:00:00 AM,11/02/2026 10:00:00 AM,60,Yes\n"
)
MEET_CSV = "First name,Last name,Email,Duration,Time joined,Time exited\nS,One,s1@demo.test,1 hr 5 min 10 sec,2026-11-02 09:00:00,2026-11-02 10:05:10\n"
TEAMS = "Name\tFirst Join\tLast Leave\tIn-meeting Duration\tEmail\tParticipant ID (UPN)\tRole\nS Two\t11/2/2026, 9:02:00 AM\t11/2/2026, 9:55:00 AM\t53m 0s\ts2@demo.test\ts2@demo.test\tAttendee\n"


class Attendance(unittest.TestCase):
    def test_parsers(self):
        self.assertEqual(parse_provider_report(ZOOM_CSV.encode())[0], "ZOOM")
        self.assertEqual(parse_provider_report(MEET_CSV.encode())[0], "MEET")
        src, rows = parse_provider_report(
            ("1. Summary\nTitle\tClass\n\n2. Participants\n" + TEAMS).encode("utf-16")
        )
        self.assertEqual(
            (src, rows[0]["minutes"], rows[0]["email"]), ("TEAMS", 53, "s2@demo.test")
        )
        with self.assertRaises(ValidationFailed):
            parse_provider_report(b"a,b\n1,2\n")

    def test_import_matches_sums_and_keeps_staff_marks(self):
        w = world()
        v, tr, (s1, s2, s3) = w["v"], w["trainer"], w["students"]
        live = v.links.add_video(
            tr,
            "Revision call",
            "https://zoom.us/j/123456789",
            starts_at="2026-11-02T09:00",
        )
        v.attendance.mark(tr, live["id"], s3.user_id, False, "left early, told me")
        out = v.attendance_import.import_report(tr, live["id"], ZOOM_CSV.encode())
        self.assertEqual(
            (out["source"], out["matched"], out["unmatched"]),
            ("ZOOM", 2, ["visitor@else.org"]),
        )
        rep = (
            {r["email"]: r for r in v.attendance.report(tr, live["id"])["students"]}
            if "students" in v.attendance.report(tr, live["id"])
            else None
        )
        r1 = v.db.one(
            "SELECT * FROM live_attendance WHERE video_id=? AND student_id=?",
            (live["id"], s1.user_id),
        )
        r2 = v.db.one(
            "SELECT * FROM live_attendance WHERE video_id=? AND student_id=?",
            (live["id"], s2.user_id),
        )
        self.assertEqual((r1["minutes"], r1["present"]), (49, 1))  # two joins added up
        self.assertEqual(
            (r2["minutes"], r2["present"]), (4, 0)
        )  # four minutes is not present
        out2 = v.attendance_import.import_report(
            tr, live["id"], (TEAMS.replace("s2@", "s3@")).encode("utf-16")
        )
        self.assertEqual(
            out2["kept_staff_marks"], ["s3@demo.test"]
        )  # a person's manual mark stands
        with self.assertRaises(Forbidden):
            v.attendance_import.import_report(s1, live["id"], ZOOM_CSV.encode())
        rec = v.links.add_video(
            tr, "Lesson", "https://vimeo.com/123456789", duration_s=600
        )
        with self.assertRaises(NotFound):
            v.attendance_import.import_report(tr, rec["id"], ZOOM_CSV.encode())

    def test_zoom_api(self):
        def handler(m, path, hdr, body):
            if path.startswith("/oauth/token"):
                return 200, {
                    "access_token": "Z"
                } if "account_credentials" in body.decode() else (400, {})
            if "/report/meetings/" in path:
                if "next_page_token" in path:
                    return 200, {
                        "participants": [
                            {
                                "name": "S Two",
                                "user_email": "s2@demo.test",
                                "join_time": "2026-11-02T09:00:00Z",
                                "duration": 1800,
                            }
                        ],
                        "next_page_token": "",
                    }
                return 200, {
                    "participants": [
                        {
                            "name": "S One",
                            "user_email": "s1@demo.test",
                            "join_time": "2026-11-02T09:00:00Z",
                            "duration": 3600,
                        }
                    ],
                    "next_page_token": "p2",
                }
            return 404, {}

        f = Fake(handler)
        try:
            w = world()
            v, tr = w["v"], w["trainer"]
            v.connectors.put(
                w["admin"],
                "ZOOM",
                {
                    "api_base": f.base,
                    "token_url": f.base + "/oauth/token",
                    "account_id": "acc",
                    "client_id": "cid",
                },
                {"client_secret": "cs"},
            )
            live = v.links.add_video(
                tr, "Call", "https://zoom.us/j/123456789", starts_at="2026-11-02T09:00"
            )
            out = v.attendance_import.pull_zoom(tr, live["id"], "81234567890")
            self.assertEqual((out["source"], out["matched"]), ("ZOOM_API", 2))
        finally:
            f.close()


class Library(unittest.TestCase):
    def test_fines_block_and_waive(self):
        w = world()
        v, tr, adm, (s1, s2, s3) = w["v"], w["trainer"], w["admin"], w["students"]
        v.lending.clock = lambda: T0
        with self.assertRaises(Forbidden):
            v.fines.set_policy(tr, 50, 500)  # administrators set policy
        v.fines.set_policy(
            adm, per_day_minor=50, cap_minor=500, grace_days=1, block_at_minor=200
        )
        book = v.links.add_item(tr, title="Accounting Basics", kind="BOOK")
        v.lending.add_copies(tr, book["id"], 3)
        ln = v.lending.checkout(tr, book["id"], s1.user_id, 14)
        v.lending.clock = lambda: T0 + dt.timedelta(days=14, hours=1)
        self.assertIsNone(v.lending.return_copy(tr, ln["loan_id"])["fine"])  # on time
        ln2 = v.lending.checkout(tr, book["id"], s1.user_id, 7)
        v.lending.clock = lambda: (
            T0 + dt.timedelta(days=14 + 7 + 5, hours=1)
        )  # 5 days late, 1 grace -> 4 x 50
        back = v.lending.return_copy(tr, ln2["loan_id"])
        self.assertEqual(
            (back["fine"]["amount_minor"], back["fine"]["days_late"]), (200, 5)
        )
        self.assertTrue(v.fines.blocked(w["inst"], s1.user_id))
        with self.assertRaises(Conflict):
            v.lending.checkout(tr, book["id"], s1.user_id)  # blocked until settled
        mine = v.fines.list(s1)
        self.assertEqual(len(mine), 1)
        self.assertEqual(v.fines.list(s2), [])
        with self.assertRaises(ValidationFailed):
            v.fines.settle(tr, mine[0]["id"], "WAIVED")  # a waiver needs a reason
        v.fines.settle(tr, mine[0]["id"], "WAIVED", "library error")
        self.assertFalse(v.fines.blocked(w["inst"], s1.user_id))
        self.assertTrue(v.lending.checkout(tr, book["id"], s1.user_id))
        with self.assertRaises(Conflict):
            v.fines.settle(tr, mine[0]["id"], "PAID")

    def test_isbn_lookup_fills_blanks_only(self):
        def handler(m, path, hdr, body):
            return 200, {
                "ISBN:9780306406157": {
                    "title": "Looked Up",
                    "authors": [{"name": "A. Author"}],
                    "publishers": [{"name": "Pub House"}],
                    "publish_date": "March 2011",
                }
            }

        f = Fake(handler)
        try:
            w = world()
            v, tr = w["v"], w["trainer"]
            v.connectors.put(
                w["admin"],
                "ISBN",
                {
                    "url_template": f.base
                    + "/api/books?bibkeys=ISBN:{isbn}&jscmd=data&format=json",
                    "format": "openlibrary",
                },
            )
            self.assertEqual(
                v.fines.lookup_isbn(tr, "0-306-40615-2")["publisher"], "Pub House"
            )
            with self.assertRaises(ValidationFailed):
                v.fines.lookup_isbn(tr, "9780306406158")  # check digit
            it = v.links.add_item(
                tr,
                title="My own title",
                kind="BOOK",
                isbn="9780306406157",
                publisher="Typed Press",
            )
            out = v.fines.enrich_item(tr, it["id"])
            self.assertEqual(
                sorted(out["filled"]), ["authors", "year"]
            )  # publisher was typed by staff: untouched
            row = v.db.one(
                "SELECT title,publisher,authors,year FROM library_items WHERE id=?",
                (it["id"],),
            )
            self.assertEqual(
                (row["title"], row["publisher"], row["authors"], row["year"]),
                ("My own title", "Typed Press", "A. Author", 2011),
            )
        finally:
            f.close()


class References(unittest.TestCase):
    def mapping(self, w):
        v = w["v"]
        comp, _att, _ev = seed_attempt(type("H", (), {"v": v, "w": w})(), "R1")
        m = v.competency.add_mapping(
            w["admin"], comp, "Reconcile the bank account", "SCENARIO_ACTIVITY"
        )
        return comp, m

    def test_reference_reaches_the_mapping_only_when_verified(self):
        f = Fake(lambda m, p, h, b: (200, b"<html>ok</html>"))
        try:
            w = world()
            v, adm = w["v"], w["admin"]
            comp, m = self.mapping(w)
            mid = m["id"] if isinstance(m, dict) else m
            url = "https://tveta.go.ke/standards/acc-101.pdf"
            with self.assertRaises(ValidationFailed):
                v.curriculum_refs.propose(
                    adm,
                    mid,
                    "ACC/OS/1",
                    "Occupational standard",
                    "https://random.example/x.pdf",
                    "2023",
                )
            ref = v.curriculum_refs.propose(
                adm, mid, "ACC/OS/1", "Occupational standard", url, "2023"
            )
            self.assertEqual(
                v.db.one(
                    "SELECT official_reference r FROM competency_mappings WHERE id=?",
                    (mid,),
                )["r"]
                or "",
                "",
            )
            self.assertEqual(v.curriculum_refs.coverage(adm)["none"], 1)
            with self.assertRaises(Forbidden):
                v.curriculum_refs.verify(
                    adm, ref["id"], "checked", check_link=False
                )  # not the proposer
            v.platform.create_user(
                w["root"],
                "reg@demo.test",
                "Registrar",
                PW,
                "institution_admin",
                w["inst"],
            )
            reg = Actor(
                v.db.one("SELECT id FROM users WHERE email='reg@demo.test'")["id"],
                w["inst"],
                "institution_admin",
            )
            os.environ["VBL_OFFICIAL_HOSTS"] = "127.0.0.1"
            ok = v.curriculum_refs.verify(
                reg, ref["id"], "matches the published standard", check_link=False
            )
            self.assertEqual(ok["status"], "VERIFIED")
            self.assertIn(
                "ACC/OS/1",
                v.db.one(
                    "SELECT official_reference r FROM competency_mappings WHERE id=?",
                    (mid,),
                )["r"],
            )
            self.assertEqual(v.curriculum_refs.coverage(adm)["verified"], 1)
            # a newer edition replaces it
            ref2 = v.curriculum_refs.propose(
                adm, mid, "ACC/OS/1", "Occupational standard", url, "2025"
            )
            v.curriculum_refs.verify(reg, ref2["id"], "2025 edition", check_link=False)
            self.assertEqual(v.curriculum_refs.get(adm, ref["id"])["status"], "RETIRED")
            self.assertIn(
                "2025",
                v.db.one(
                    "SELECT official_reference r FROM competency_mappings WHERE id=?",
                    (mid,),
                )["r"],
            )
            # unreachable link blocks verification
            dead = v.curriculum_refs.propose(
                adm, mid, "X", "Y", "https://tveta.go.ke/dead", "2025"
            )
            with self.assertRaises(Conflict):
                v.curriculum_refs.verify(reg, dead["id"], "n", check_link=True)
        finally:
            os.environ.pop("VBL_OFFICIAL_HOSTS", None)
            f.close()


class RubricMap(unittest.TestCase):
    def test_scores_ride_on_the_decision_event(self):
        w = world()
        v, adm = w["v"], w["admin"]
        comp, att, ev = seed_attempt(type("H", (), {"v": v, "w": w})(), "M1")
        with self.assertRaises(ValidationFailed):
            v.rubric_map.set_map(
                adm,
                comp,
                [{"criterion_id": "zzz", "portal_criterion_id": "p1", "max_points": 5}],
            )
        m = v.rubric_map.set_map(
            adm,
            comp,
            [{"criterion_id": "d", "portal_criterion_id": "crit-A", "max_points": 6}],
        )
        self.assertEqual(m["unmapped_criteria"], ["a"])
        sc = v.rubric_map.scores(w["inst"], comp, {"d": True, "a": False})
        self.assertEqual(
            (sc["rubricTotal"], sc["rubricMax"], sc["rubricUnmapped"]), (6, 6, ["a"])
        )
        self.assertIsNone(
            v.rubric_map.scores(w["inst"], "no-such-competency", {"d": True})
        )
        v.rubric_map.set_map(
            adm,
            comp,
            [
                {"criterion_id": "d", "portal_criterion_id": "crit-A", "max_points": 6},
                {"criterion_id": "a", "portal_criterion_id": "crit-B", "max_points": 4},
            ],
        )
        unit = v.db.one("SELECT unit_id, id FROM competencies WHERE id=?", (comp,))[
            "unit_id"
        ]
        prog = v.db.one("SELECT programme_id FROM units WHERE id=?", (unit,))[
            "programme_id"
        ]
        sid = v.db.one("SELECT student_id FROM assessment_attempts WHERE id=?", (att,))[
            "student_id"
        ]
        v.db.insert(
            "integration_course_map",
            institution_id=w["inst"],
            portal_unit_id="pu-1",
            portal_unit_code="PU1",
            programme_id=prog,
            lab_unit_id=unit,
            created_at="2026-01-01",
            updated_at="2026-01-01",
        )
        v.db.insert(
            "integration_student_map",
            institution_id=w["inst"],
            portal_student_id="ps-1",
            registration_number="REG1",
            lab_user_id=sid,
            created_at="2026-01-01",
            updated_at="2026-01-01",
        )
        v.assessment.decide(w["assessor"], att, {"d": True, "a": False}, "ok")
        evs = [
            r
            for r in v.db.all("SELECT * FROM integration_events")
            if "assessment.decided" in json.dumps(dict(r))
        ]
        txt = json.dumps([dict(r) for r in evs])
        self.assertIn("rubricScores", txt)
        self.assertIn("crit-B", txt)
        self.assertIn("rubricTotal", txt)


def _has(v, table):
    return bool(
        v.db.one(
            "SELECT 1 x FROM sqlite_master WHERE type='table' AND name=?", (table,)
        )
    )


if __name__ == "__main__":
    unittest.main()
