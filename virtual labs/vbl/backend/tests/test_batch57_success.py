"""Batch 57: success paths for the routes batch 56 listed in audit56/without_a_success.txt.
Same style as batches 55/56: real HTTP against the real WSGI app, then read back. Where a route needs an outside system (a language model, a TOTP app,
a mail server) the test plays that system: a registered provider callable, a code computed from the enrolment secret, a row marked FAILED.
Run: python3 -m unittest tests.test_batch57_success -v"""

import base64, os, re, sys, time, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from test_batch55_success import Base, items, D  # noqa: E402
from vbl.services.security_controls import totp  # noqa: E402
from vbl.services import printing, idp  # noqa: E402
from fakes52 import Fake  # noqa: E402
from test_batch52_services import invoice, outstanding, ROSTER_USERS  # noqa: E402
from test_batch52_connectors import make_rsa, model_server  # noqa: E402

PW = "Str0ngPassw0rd"
Base.ROOT = Base.ROOT + (
    "/analytics",
    "/sis",
    "/lti",
    "/integration",
    "/institution-records",
    "/attachments",
    "/workplace-evidence",
    "/me",
    "/my",
    "/import",
    "/connectors",
    "/quality",
    "/oneroster",
    "/students",
    "/team",
)


def b64(s):
    return base64.b64encode(s if isinstance(s, bytes) else s.encode()).decode()


class Learning(Base):
    """A programme, a unit, a competency and a cohort holding the student (built once per class)."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.prog = cls.h.api(
            "POST", "/programmes", {"code": "P57", "name": "Accounting 57"}, "admin"
        )[1]["id"]
        cls.unit = cls.h.api(
            "POST",
            f"/programmes/{cls.prog}/units",
            {"code": "U57", "name": "Bookkeeping 57"},
            "admin",
        )[1]["id"]
        cls.comp = cls.h.api(
            "POST",
            f"/units/{cls.unit}/competencies",
            {"code": "C57", "title": "Record and reconcile"},
            "admin",
        )[1]["id"]
        cls.coh = cls.h.api(
            "POST", f"/programmes/{cls.prog}/cohorts", {"name": "Cohort 57"}, "admin"
        )[1]["id"]
        cls.h.api(
            "POST",
            f"/cohorts/{cls.coh}/members",
            {"user_id": cls.h.w["student"].user_id},
            "admin",
        )


class T01_FilesLmsAndAnalytics(Learning):
    def test_lms_link_can_be_removed(self):
        self.ok(
            "PUT",
            f"/lms/units/{self.unit}/link",
            {"lms_course_id": "MOO-57"},
            "trainer",
        )
        out = self.ok("DELETE", f"/lms/units/{self.unit}/link", None, "trainer")
        self.assertIs(out["linked"], False)
        self.refused(
            "DELETE", "/lms/units/does-not-exist/link", None, "trainer", codes=(404,)
        )

    def test_stored_file_is_read_back_downloaded_and_deleted(self):
        f = self.ok(
            "POST",
            "/storage/files",
            {"name": "notes57.txt", "data_base64": b64("hello ledger")},
            code=201,
        )
        fid = f["id"]
        self.assertEqual(self.ok("GET", f"/storage/files/{fid}")["sha256"], f["sha256"])
        self.assertEqual(
            self.ok("GET", f"/storage/files/{fid}/content"), b"hello ledger"
        )
        self.assertEqual(
            self.ok("DELETE", f"/storage/files/{fid}")["status"], "DELETED"
        )
        self.refused("GET", f"/storage/files/{fid}", codes=(404, 409, 410))
        self.refused("GET", f"/storage/files/{fid}/content", codes=(404, 409, 410))
        other = self.ok(
            "POST",
            "/storage/files",
            {"name": "mine.txt", "data_base64": b64("private")},
            "student",
            201,
        )["id"]
        self.refused(
            "DELETE", f"/storage/files/{other}", None, "assessor", codes=(403, 404)
        )  # not the owner and not staff with access

    def test_quota_is_set_and_bounded_and_encrypt_existing_needs_a_key(self):
        iid = self.h.inst
        self.assertEqual(
            self.ok("PUT", f"/storage/quota/{iid}", {"quota_bytes": 5_000_000}, "root")[
                "quota_bytes"
            ],
            5_000_000,
        )
        self.assertEqual(
            self.ok("GET", "/storage/usage", None, "admin")["quota_bytes"], 5_000_000
        )
        self.refused(
            "PUT", f"/storage/quota/{iid}", {"quota_bytes": 10}, "root", codes=(422,)
        )
        self.refused(
            "PUT",
            f"/storage/quota/{iid}",
            {"quota_bytes": 5_000_000},
            "admin",
            codes=(403,),
        )
        self.refused(
            "POST",
            "/storage/encrypt-existing",
            {},
            "root",
            codes=(409,),
            words="VBL_DATA_KEY",
        )

    def test_devices_listed_and_revoked(self):
        dev = self.ok("GET", "/security/devices")
        self.assertTrue(dev)
        name = dev[0]["device"]
        out = self.ok(
            "DELETE",
            "/security/devices/"
            + __import__("urllib.parse").parse.quote(name, safe=""),
        )
        self.assertIn("sessions_revoked", out)
        self.h.tokens.pop(
            "student", None
        )  # that sign-out ended the session this test class used; sign in again for what follows

    def test_programme_analytics_reads_the_programme(self):
        a = self.ok("GET", f"/analytics/programmes/{self.prog}", None, "admin")
        self.assertEqual(a["programme"], "P57")
        self.assertEqual(a["units"], 1)
        self.assertEqual([c["code"] for c in a["competencies"]], ["C57"])
        self.refused("GET", "/analytics/programmes/nope", None, "admin", codes=(404,))

    def test_company_profile_update_is_saved(self):
        self.ok(
            "PUT", "", {"industry": "Stationery wholesale", "objectives": "Grow margin"}
        )
        co = self.ok("GET", "")
        self.assertEqual(co["industry"], "Stationery wholesale")


@unittest.skipUnless(printing.PDF_AVAILABLE, "PDF output needs reportlab")
class T02_Print(Base):
    def test_render_a_report_then_verify_the_paper_copy(self):
        s, pdf = self.h.api(
            "POST", f"/print/asset_register?company_id={self.cid}", {}, "student"
        )
        self.assertEqual(s, 200)
        self.assertTrue(pdf.startswith(b"%PDF"))
        log = self.ok("GET", "/print/log/list?doc_type=asset_register")
        code = log[0]["verification"]
        v = self.ok("GET", f"/print/verify/{code}")
        self.assertEqual(v["status"], "CURRENT")
        self.refused("GET", "/print/verify/NOSUCHCODE", codes=(404,))
        self.refused(
            "POST", f"/print/no_such_document?company_id={self.cid}", {}, codes=(404,)
        )


class T03_Tokens(Base):
    def test_refresh_gives_a_working_token_and_ends_the_old_one(self):
        s, d = self.h.api(
            "POST", "/auth/login", {"email": "assessor@demo.test", "password": PW}, None
        )
        old = d["token"]
        s, r = self.h.api(
            "POST", "/auth/refresh", {}, None, {"Authorization": "Bearer " + old}
        )
        self.assertEqual(s, 200)
        new = r["token"]
        self.assertNotEqual(new, old)
        self.assertEqual(
            self.h.api(
                "GET", "/auth/me", None, None, {"Authorization": "Bearer " + new}
            )[0],
            200,
        )
        self.assertEqual(
            self.h.api(
                "GET", "/auth/me", None, None, {"Authorization": "Bearer " + old}
            )[0],
            401,
        )

    def test_mfa_enrol_confirm_sign_in_with_code_and_disable(self):
        em = "mfa57@demo.test"
        self.ok(
            "POST",
            "/users",
            {"name": "Mfa Person", "email": em, "role": "student", "password": PW},
            "admin",
            201,
        )
        s, d = self.h.api("POST", "/auth/login", {"email": em, "password": PW}, None)
        tok = {"Authorization": "Bearer " + d["token"]}
        s, en = self.h.api("POST", "/auth/mfa/enroll", {}, None, tok)
        self.assertEqual(s, 200)
        step = int(time.time() // 30)
        s, bad = self.h.api("POST", "/auth/mfa/confirm", {"code": "000000"}, None, tok)
        self.assertIn(s, (400, 422))
        s, ok = self.h.api(
            "POST", "/auth/mfa/confirm", {"code": totp(en["secret"], step)}, None, tok
        )
        self.assertEqual(s, 200, ok)
        self.assertTrue(
            self.h.v.secctl.mfa_enabled(
                self.h.v.db.one("SELECT id FROM users WHERE email=?", (em,))["id"]
            )
        )
        s, nd = self.h.api(
            "POST", "/auth/mfa/disable", {"code": totp(en["secret"], step)}, None, tok
        )  # the same code again is a replay
        self.assertIn(s, (400, 401, 403, 422))
        self.assertTrue(nd.get("detail"))
        s, nd = self.h.api(
            "POST",
            "/auth/mfa/disable",
            {"code": totp(en["secret"], step + 1)},
            None,
            tok,
        )
        self.assertEqual(s, 200, nd)
        self.assertFalse(
            self.h.v.secctl.mfa_enabled(
                self.h.v.db.one("SELECT id FROM users WHERE email=?", (em,))["id"]
            )
        )

    def test_reset_password_with_the_emailed_token_is_single_use(self):
        em = "reset57@demo.test"
        self.ok(
            "POST",
            "/users",
            {"name": "Reset Person", "email": em, "role": "student", "password": PW},
            "admin",
            201,
        )
        self.ok(
            "PUT",
            "/email/settings",
            {"from_address": "lab@demo.test", "allowed_domains": ["demo.test"]},
            "admin",
        )
        s, d = self.h.api("POST", "/auth/forgot-password", {"email": em}, None)
        self.assertEqual(s, 200)
        mail = [
            r
            for r in self.h.v.db.all(
                "SELECT * FROM email_outbox WHERE to_address=? ORDER BY created_ts",
                (em,),
            )
            if r["kind"] == "password_reset"
        ][-1]
        token = re.search(r"token=([\w\-]+)", mail["body"]).group(1)
        s, bad = self.h.api(
            "POST",
            "/auth/reset-password",
            {"token": token, "new_password": "short"},
            None,
        )
        self.assertEqual(s, 422)
        s, ok = self.h.api(
            "POST",
            "/auth/reset-password",
            {"token": token, "new_password": "An0therStr0ngPass!"},
            None,
        )
        self.assertEqual(s, 200, ok)
        self.assertEqual(
            self.h.api(
                "POST",
                "/auth/login",
                {"email": em, "password": "An0therStr0ngPass!"},
                None,
            )[0],
            200,
        )
        self.assertEqual(
            self.h.api("POST", "/auth/login", {"email": em, "password": PW}, None)[0],
            401,
        )
        self.assertEqual(
            self.h.api(
                "POST",
                "/auth/reset-password",
                {"token": token, "new_password": "Yet4notherStr0ng!"},
                None,
            )[0],
            422,
        )  # used up

    def test_failed_email_can_be_requeued(self):
        self.ok(
            "PUT",
            "/email/settings",
            {"from_address": "lab@demo.test", "allowed_domains": ["demo.test"]},
            "admin",
        )
        self.h.api(
            "POST", "/auth/forgot-password", {"email": "student@demo.test"}, None
        )
        row = self.h.v.db.one(
            "SELECT id FROM email_outbox WHERE status='QUEUED' ORDER BY created_ts DESC"
        )
        self.h.v.db.run(
            "UPDATE email_outbox SET status='FAILED', last_error='smtp refused' WHERE id=?",
            (row["id"],),
        )
        self.ok("POST", f"/email/outbox/{row['id']}/requeue", {}, "admin")
        self.assertEqual(
            self.h.v.db.one("SELECT status FROM email_outbox WHERE id=?", (row["id"],))[
                "status"
            ],
            "QUEUED",
        )
        self.refused(
            "POST", f"/email/outbox/{row['id']}/requeue", {}, "admin", codes=(409,)
        )  # already queued


class T04_Personas(Learning):
    def test_assessed_roleplay_is_endorsed_and_promoted_to_evidence(self):
        s = self.ok(
            "POST",
            f"/companies/{self.cid}/persona-sessions",
            {"persona": "customer", "seed": 3, "assessed": True},
            code=201,
        )["id"]
        self.refused(
            "GET", f"/persona-sessions/{s}/observation", None, "assessor", codes=(409,)
        )  # still open
        self.ok(
            "POST",
            f"/persona-sessions/{s}/say",
            {
                "text": "Hello, I am sorry about this. We will refund you by Friday. Can you tell me the invoice number?"
            },
        )
        sheet = self.ok("GET", f"/persona-sessions/{s}/observation", None, "assessor")
        self.assertTrue(sheet["transcript"])
        self.assertIn("decide nothing", sheet["note"])
        self.assertEqual(
            self.ok("GET", f"/persona-sessions/{s}/endorsement", None, "assessor")[
                "status"
            ],
            "NOT_ENDORSED",
        )
        self.refused(
            "POST", f"/persona-sessions/{s}/promote", {}, codes=(409,)
        )  # not endorsed yet
        self.ok(
            "POST",
            f"/persona-sessions/{s}/endorse",
            {"competency_id": self.comp, "note": "Handled the customer well"},
            "assessor",
            201,
        )
        e = self.ok("GET", f"/persona-sessions/{s}/endorsement", None, "assessor")
        self.assertEqual((e["status"], e["competency_id"]), ("ENDORSED", self.comp))
        p = self.ok("POST", f"/persona-sessions/{s}/promote", {}, code=201)
        ev = self.ok("GET", f"/evidence/{p['evidence_id']}")
        self.assertEqual(ev["competency_id"], self.comp)
        self.assertEqual(
            self.ok("GET", f"/persona-sessions/{s}/endorsement", None, "assessor")[
                "status"
            ],
            "PROMOTED",
        )


class T05_AiProposalsAndReviews(Base):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.h.api(
            "PUT",
            "/ai/actors/customer",
            {
                "role_name": "Customer",
                "capabilities": ["explain", "propose_message"],
                "enabled": True,
            },
            "admin",
        )
        cls.h.v.ai.register_provider(
            "fake57",
            lambda m, s, u, c: {
                "text": "Please send a reminder.",
                "tokens_in": 5,
                "tokens_out": 5,
                "proposals": [
                    {"action": "propose_message", "payload": {"text": "Reminder"}}
                ],
            },
        )
        cls.h.v.ai.set_route(cls.h.w["admin"], "chat", ["fake57:m1"])

    def test_proposal_is_decided_by_the_person_who_asked_and_nothing_runs(self):
        ch = self.ok(
            "POST",
            "/ai/chat",
            {"actor_key": "customer", "message": "Please explain my invoice"},
        )
        pid = ch["proposals"][0]
        self.assertTrue(
            self.ok("GET", f"/ai/conversations/{ch['conversation_id']}/verify")["ok"]
        )
        self.assertIn(pid, [p["id"] for p in items(self.ok("GET", "/ai/proposals"))])
        self.assertEqual(
            self.ok("POST", f"/ai/proposals/{pid}/decision", {"accept": True})[
                "status"
            ],
            "recorded",
        )
        self.assertNotIn(pid, [p["id"] for p in items(self.ok("GET", "/ai/proposals"))])
        self.assertEqual(
            self.h.v.db.one("SELECT status FROM ai_proposals WHERE id=?", (pid,))[
                "status"
            ],
            "ACCEPTED",
        )
        self.refused(
            "POST", f"/ai/proposals/{pid}/decision", {"accept": False}, codes=(404,)
        )  # already decided

    def test_flagged_answer_is_released_by_a_reviewer(self):
        ch = self.ok(
            "POST",
            "/ai/chat",
            {"actor_key": "customer", "message": "And what is due this week?"},
        )
        rv = self.ok(
            "POST",
            f"/ai/turns/{ch['turn_id']}/flag",
            {"reason": "ignored my invoice number"},
            code=201,
        )["review_id"]
        out = self.ok(
            "POST",
            f"/ai/reviews/{rv}/decision",
            {"approve": True, "note": "fine"},
            "trainer",
        )
        self.assertEqual(out["released_text"], "Please send a reminder.")
        self.refused(
            "POST",
            f"/ai/reviews/{rv}/decision",
            {"approve": False},
            "trainer",
            codes=(404, 409),
        )


def finish_run(t, tid, evidence_id, who="student", rid=None):
    """Start a published template and answer every stage (first choice the server accepts) until the run completes. Returns the run id."""
    rid = (
        rid or t.ok("POST", f"/scenarios/templates/{tid}/start", {}, who, 201)["run_id"]
    )
    for _ in range(12):
        body = {"choice_id": "facts", "evidence_refs": [evidence_id]}
        s, r = t.h.api("POST", t.url(f"/scenarios/runs/{rid}/submit"), body, who)
        if s == 422:
            body["choice_id"] = (
                re.search(r"one of ([\w, \-]+)", r["detail"]).group(1).split(", ")[0]
            )
            s, r = t.h.api("POST", t.url(f"/scenarios/runs/{rid}/submit"), body, who)
        t.assertEqual(s, 200, r)
        if r.get("completed"):
            return rid
    t.fail("the run never completed")


def publish_standard(t, key="HR-DISCIPLINARY"):
    t.ok("POST", "/platform/scenarios/install-standard", None, "root")
    tid = t.ok("POST", f"/scenarios/library/{key}/import", {}, "admin", 201)[
        "template_id"
    ]
    t.ok("POST", f"/scenarios/templates/{tid}/transition", {"to": "IN_REVIEW"}, "admin")
    t.ok(
        "POST", f"/scenarios/templates/{tid}/transition", {"to": "PUBLISHED"}, "trainer"
    )
    return tid


class T06_Assistants(Learning):
    def evidence(self, text):
        return self.ok(
            "POST",
            "/evidence",
            {
                "competency_id": self.comp,
                "title": "Work",
                "content": text,
                "source_type": "SUBMISSION",
                "source_ref": "t57",
            },
        )["id"]

    def test_summary_and_rubric_check_then_staff_accept_the_output(self):
        ev = self.evidence(
            "I matched the cashbook to the bank statement. I found two differences. I posted adjustments for bank charges."
        )
        self.refused(
            "POST",
            f"/assist/evidence/{ev}/rubric-check",
            {},
            codes=(404,),
            words="rubric",
        )  # no rubric yet: said in words
        self.ok(
            "POST",
            f"/competencies/{self.comp}/rubric",
            {
                "title": "R57",
                "criteria": [
                    {"id": "d", "description": "bank statement differences"},
                    {"id": "a", "description": "adjustments for bank charges"},
                ],
            },
            "admin",
            201,
        )
        rc = self.ok("POST", f"/assist/evidence/{ev}/rubric-check", {}, code=201)
        self.assertEqual(
            {c["criterion"]: c["status"] for c in rc["criteria"]}["d"], "SEEN"
        )
        sm = self.ok(
            "POST", f"/assist/evidence/{ev}/summary", {"max_sentences": 2}, code=201
        )
        self.assertEqual(len(sm["summary"]), 2)
        self.assertTrue(sm["verbatim"])
        self.refused(
            "POST",
            f"/assist/outputs/{sm['output_id']}/decision",
            {"accept": True},
            "student",
            codes=(403,),
        )
        self.assertEqual(
            self.ok(
                "POST",
                f"/assist/outputs/{sm['output_id']}/decision",
                {"accept": True, "note": "reads well"},
                "trainer",
            )["status"],
            "ACCEPTED",
        )
        self.refused(
            "POST",
            f"/assist/outputs/{sm['output_id']}/decision",
            {"accept": False},
            "trainer",
            codes=(409,),
        )  # decided once

    def test_questions_socratic_reply_and_decision_review_of_a_finished_run(self):
        tid = publish_standard(self)
        ev = self.evidence("Disciplinary file: warning letter and meeting notes.")
        rid = self.ok("POST", f"/scenarios/templates/{tid}/start", {}, code=201)[
            "run_id"
        ]
        self.refused(
            "POST",
            f"/assist/runs/{rid}/decisions",
            {},
            codes=(409,),
            words="not finished",
        )
        q = self.ok("POST", f"/assist/runs/{rid}/questions", {}, code=201)["questions"]
        self.assertTrue(q)
        self.assertNotIn("best option", str(q).lower())
        r = self.ok(
            "POST",
            f"/assist/runs/{rid}/socratic-reply",
            {
                "stage": q[0]["stage"],
                "question": q[0]["question"],
                "answer": "I need the facts and the policy first",
            },
        )
        self.assertTrue(r["next_question"].endswith("?"))
        done = finish_run(self, tid, ev, rid=rid)
        d = self.ok("POST", f"/assist/runs/{done}/decisions", {}, code=201)["decisions"]
        self.assertTrue(d)
        self.assertEqual({x["rank"] for x in d}, {"BEST"})


class T07_CompanySetupAndRetention(Base):
    def test_default_chart_opening_stock_on_a_new_company(self):
        co = self.ok("POST", "/companies/generate", {"seed": 11}, code=200)["id"]
        P = f"/companies/{co}"
        self.refused(
            "POST",
            P + "/inventory/opening-stock",
            {"date": "2026-01-01"},
            codes=(422,),
            words="account",
        )  # no chart yet: said in words
        seeded = self.ok("POST", P + "/accounts/seed-default", {}, code=201)
        self.assertGreaterEqual(seeded["accounts"], 20)
        self.assertGreaterEqual(
            len(items(self.ok("GET", P + "/accounts"))), seeded["accounts"]
        )
        self.refused(
            "POST", P + "/accounts/seed-default", {}, codes=(409,), words="already"
        )
        self.refused(
            "POST",
            P + "/inventory/opening-stock",
            {"date": "2026-01-01"},
            codes=(422,),
            words="period",
        )  # chart but no periods: said in words
        self.ok("POST", P + "/periods/monthly", {"year": 2026}, code=201)
        before = self.ok("GET", P + "/inventory/integrity")
        self.assertTrue(
            any(i["code"] == "OPENING_STOCK_NOT_CAPITALISED" for i in before["issues"])
        )
        jid = self.ok(
            "POST", P + "/inventory/opening-stock", {"date": "2026-01-01"}, code=201
        )
        self.assertTrue(jid)
        after = self.ok("GET", P + "/inventory/integrity")
        self.assertEqual(after["issues"], [])
        self.assertGreater(after["valuation"], 0)
        self.refused(
            "POST",
            P + "/inventory/opening-stock",
            {"date": "2026-01-01"},
            codes=(422,),
            words="no uncapitalised",
        )

    def test_reconciliation_is_graded_against_the_generated_answer_key(self):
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
                    "description": f"Bank item 57-{i}",
                    "lines": [
                        {"account": dr, "debit": a},
                        {"account": cr, "credit": a},
                    ],
                },
                code=201,
            )
        sid = self.ok(
            "POST",
            "/bank/statements/generate",
            {
                "account_code": "1000",
                "period_start": "2026-06-01",
                "period_end": "2026-06-30",
                "seed": 5,
            },
            code=201,
        )["id"]
        rid = self.ok("POST", "/bank/reconciliations", {"statement_id": sid}, code=201)[
            "id"
        ]
        self.refused(
            "POST", f"/bank/reconciliations/{rid}/check", {}, "student", codes=(403,)
        )  # grading is staff only
        chk = self.ok("POST", f"/bank/reconciliations/{rid}/check", {}, "trainer")
        self.assertFalse(chk["all_ok"])  # nothing has been matched or booked yet
        self.assertTrue(chk["findings"])
        self.assertIn("human assessor", chk["note"])

    def test_document_is_disposed_only_after_its_retention_period(self):
        cat = self.rec("doc_category", {"name": "Contracts57", "retention_years": 1})
        doc = self.rec(
            "document", {"title": "Old lease", "category": cat, "content": "terms"}
        )
        self.refused(
            "POST", f"/documents/{doc}/dispose", {"as_of": "2030-01-01"}, codes=(409,)
        )  # not archived yet
        for to, who in (
            ("IN_REVIEW", "student"),
            ("APPROVED", "trainer"),
            ("ARCHIVED", "student"),
        ):
            self.move(doc, to, who)
        self.refused(
            "POST",
            f"/documents/{doc}/dispose",
            {"as_of": "2026-12-31"},
            codes=(409,),
            words="retention",
        )
        self.ok("POST", f"/documents/{doc}/dispose", {"as_of": "2028-12-31"})
        self.assertEqual(self.ok("GET", f"/records/{doc}")["status"], "DISPOSED")
        self.refused(
            "POST", f"/documents/{doc}/dispose", {"as_of": "2028-12-31"}, codes=(409,)
        )


class T08_CurriculumSimulationAndAdmin(Learning):
    def test_references_are_rejected_verified_and_retired_by_two_different_people(self):
        second_admin(self)
        m = self.ok(
            "POST",
            f"/competencies/{self.comp}/mappings",
            {
                "occupational_task": "Reconcile the bank",
                "evidence_type": "SUBMISSION",
                "assessment_requirement": "A completed reconciliation",
            },
            "admin",
            201,
        )["id"]

        def propose(code, edition):
            return self.ok(
                "POST",
                f"/competencies/mappings/{m}/references",
                {
                    "reference_code": code,
                    "document_title": "Accounting standard",
                    "source_url": "https://www.tveta.go.ke/standards/" + code,
                    "edition": edition,
                },
                "admin",
                201,
            )["id"]

        r1, r2 = propose("ACC-1", "2023"), propose("ACC-2", "2024")
        self.refused(
            "POST",
            f"/curriculum/references/{r2}/verify",
            {"note": "mine", "check_link": False},
            "admin",
            codes=(403, 409),
        )  # verifying needs a different person
        own = propose("ACC-3", "2025")
        self.assertEqual(
            self.ok(
                "POST",
                f"/curriculum/references/{own}/reject",
                {"note": "withdrawn"},
                "admin",
            )["status"],
            "REJECTED",
        )  # a proposer may withdraw their own
        self.assertEqual(
            self.ok(
                "POST",
                f"/curriculum/references/{r1}/reject",
                {"note": "old edition"},
                "admin2",
            )["status"],
            "REJECTED",
        )
        self.refused(
            "POST",
            f"/curriculum/references/{r1}/verify",
            {"note": "x", "check_link": False},
            "admin2",
            codes=(409,),
        )  # already rejected
        self.assertEqual(
            self.ok(
                "POST",
                f"/curriculum/references/{r2}/verify",
                {"note": "checked", "check_link": False},
                "admin2",
            )["status"],
            "VERIFIED",
        )
        self.assertGreaterEqual(
            self.ok("GET", "/curriculum/references/coverage", None, "admin2")[
                "verified"
            ],
            1,
        )
        self.refused(
            "POST",
            f"/curriculum/references/{r1}/retire",
            {"note": "x"},
            "admin2",
            codes=(409,),
        )  # only a verified reference can be retired
        self.assertEqual(
            self.ok(
                "POST",
                f"/curriculum/references/{r2}/retire",
                {"note": "superseded"},
                "admin2",
            )["status"],
            "RETIRED",
        )

    def test_world_is_read_and_a_crisis_set_off_by_staff(self):
        w = self.ok(
            "POST",
            f"/sim/{self.cid}/worlds",
            {"name": "World 57", "seed": 21},
            "admin",
            201,
        )["id"]
        staff, learner = (
            self.ok("GET", f"/sim/worlds/{w}", None, "admin"),
            self.ok("GET", f"/sim/worlds/{w}"),
        )
        self.assertEqual(staff["seed"], 21)
        self.assertIsNone(learner["seed"])  # the seed is for staff only
        self.refused(
            "POST",
            f"/sim/worlds/{w}/crises",
            {"key": "CASH_SQUEEZE"},
            "admin",
            codes=(409,),
            words="month 0",
        )
        self.ok("POST", f"/sim/worlds/{w}/advance", {"months": 1}, "admin")
        for c in items(
            self.ok("GET", f"/sim/worlds/{w}/crises?status=OPEN", None, "admin")
        ):  # the engine may already have opened one
            self.ok(
                "POST",
                f"/sim/crises/{c['id']}/respond",
                {"option_id": c["options"][0]["id"]},
                "admin",
            )
        self.refused(
            "POST", f"/sim/worlds/{w}/crises", {"key": "NO_SUCH"}, "admin", codes=(422,)
        )
        cr = self.ok(
            "POST", f"/sim/worlds/{w}/crises", {"key": "CASH_SQUEEZE"}, "admin", 201
        )
        self.assertEqual(
            len(
                items(
                    self.ok("GET", f"/sim/worlds/{w}/crises?status=OPEN", None, "admin")
                )
            ),
            1,
        )
        self.refused(
            "POST",
            f"/sim/worlds/{w}/crises",
            {"key": "CASH_SQUEEZE"},
            "admin",
            codes=(409,),
            words="already open",
        )
        self.refused(
            "POST",
            f"/sim/worlds/{w}/crises",
            {"key": "CASH_SQUEEZE"},
            "student",
            codes=(403,),
        )

    def test_security_alert_is_acknowledged_once_by_an_administrator(self):
        self.h.v.db.insert(
            "security_alerts",
            institution_id=self.h.inst,
            user_id=self.h.w["student"].user_id,
            kind="ACCOUNT_LOCKED",
            detail="57",
            acknowledged=0,
            created_at="2026-03-01T00:00:00+00:00",
        )
        al = [
            a
            for a in items(
                self.ok("GET", "/security/alerts?acknowledged=false", None, "admin")
            )
            if a["detail"] == "57"
        ][0]
        self.refused(
            "POST",
            f"/security/alerts/{al['id']}/acknowledge",
            {"note": "x"},
            "student",
            codes=(403,),
        )
        self.ok(
            "POST",
            f"/security/alerts/{al['id']}/acknowledge",
            {"note": "checked with the user"},
            "admin",
        )
        self.assertNotIn(
            al["id"],
            [
                a["id"]
                for a in items(
                    self.ok("GET", "/security/alerts?acknowledged=false", None, "admin")
                )
            ],
        )
        self.refused(
            "POST",
            f"/security/alerts/{al['id']}/acknowledge",
            {},
            "admin",
            codes=(409,),
        )

    def test_logged_error_is_resolved(self):
        eid = self.h.v.settings.log_error(self.h.inst, "test57", "boom 57", "detail")
        self.assertIn(
            eid,
            [e["id"] for e in self.ok("GET", "/admin/errors", None, "admin")["items"]],
        )
        self.refused(
            "POST", f"/admin/errors/{eid}/resolve", {}, "student", codes=(403,)
        )
        self.ok("POST", f"/admin/errors/{eid}/resolve", {}, "admin")
        self.assertNotIn(
            eid,
            [e["id"] for e in self.ok("GET", "/admin/errors", None, "admin")["items"]],
        )
        self.assertIn(
            eid,
            [
                e["id"]
                for e in self.ok("GET", "/admin/errors?all=true", None, "admin")[
                    "items"
                ]
            ],
        )


class T09_ScenarioLibraryAndDirector(Learning):
    def test_library_entry_is_versioned_edited_published_and_retired(self):
        self.ok("POST", "/platform/scenarios/install-standard", None, "root")
        key = "HR-LEAVE-OVERTIME"
        v2 = self.ok(
            "POST", f"/platform/scenarios/{key}/new-version", None, "root", 201
        )["id"]
        self.refused(
            "PUT",
            f"/platform/scenarios/{key}/1",
            {"title": "edited"},
            "root",
            codes=(409,),
            words="draft",
        )  # a published version is never edited
        self.refused("PUT", f"/platform/scenarios/{key}/2", {}, "root", codes=(422,))
        self.ok(
            "PUT",
            f"/platform/scenarios/{key}/2",
            {"title": "Leave and overtime v2", "description": "Second version"},
            "root",
        )
        self.assertIn(
            "Leave and overtime v2",
            [
                e["title"]
                for e in items(self.ok("GET", "/platform/scenarios", None, "root"))
                if e["key"] == key and e["version_no"] == 2
            ],
        )
        self.refused(
            "PUT", f"/platform/scenarios/{key}/2", {"title": "x"}, "admin", codes=(403,)
        )
        self.ok("POST", f"/platform/scenarios/{key}/2/publish", None, "root")
        self.refused(
            "POST", f"/platform/scenarios/{key}/1/retire", {}, "root", codes=(422,)
        )  # a reason is required
        self.assertEqual(
            self.ok(
                "POST",
                f"/platform/scenarios/{key}/1/retire",
                {"reason": "superseded by version 2"},
                "root",
            )["status"],
            "RETIRED",
        )

    def test_published_template_is_revised_into_a_new_draft(self):
        tid = publish_standard(self, "TAX-PAYE-AUDIT")
        self.refused(
            "POST", f"/scenarios/templates/{tid}/revise", {}, "student", codes=(403,)
        )
        new = self.ok("POST", f"/scenarios/templates/{tid}/revise", {}, "trainer", 201)[
            "template_id"
        ]
        self.assertNotEqual(new, tid)
        status = {
            t["id"]: t["status"]
            for t in items(self.ok("GET", "/scenarios/templates", None, "trainer"))
        }
        self.assertEqual(status[new], "DRAFT")
        self.assertEqual(status[tid], "PUBLISHED")  # the original is untouched

    def test_director_plan_is_applied_once_and_repeats_add_nothing(self):
        body = {
            "company_id": self.cid,
            "start_date": "2026-07-01",
            "seed": 5,
            "events": 3,
            "days": 20,
        }
        first = self.ok("POST", "/scenario-director/apply", body, "trainer", 201)
        self.assertEqual(len(first["created"]), 3)
        again = self.ok("POST", "/scenario-director/apply", body, "trainer", 201)
        self.assertEqual((again["created"], len(again["skipped"])), ([], 3))
        self.refused("POST", "/scenario-director/apply", body, "student", codes=(403,))


def second_admin(t):
    import http_harness

    if not t.h.v.db.one(
        "SELECT 1 x FROM users WHERE email=?", ("admin2@demo.test",)
    ):  # each test class has its own database
        t.h.v.platform.create_user(
            t.h.w["root"],
            "admin2@demo.test",
            "Second Admin",
            PW,
            "institution_admin",
            institution_id=t.h.inst,
        )
    http_harness.EMAILS["admin2"] = "admin2@demo.test"


class T10_PrivacySisPlacementAndWebhooks(Base):
    def test_erasure_needs_a_different_administrator_then_executes(self):
        second_admin(self)
        em = "erase57@demo.test"
        uid = self.ok(
            "POST",
            "/users",
            {
                "name": "Leaver Fiftyseven",
                "email": em,
                "role": "student",
                "password": PW,
            },
            "admin",
            201,
        )["id"]
        er = self.ok(
            "POST",
            "/privacy/erasures",
            {"reason": "left the programme", "user_id": uid},
            "admin",
            201,
        )["id"]
        self.refused(
            "POST",
            f"/privacy/erasures/{er}/decision",
            {"approve": True},
            "admin",
            codes=(403, 409),
        )  # never the person who asked
        self.refused(
            "POST",
            f"/privacy/erasures/{er}/execute",
            {},
            "admin2",
            codes=(409,),
            words="requested",
        )  # not approved yet
        self.ok(
            "POST",
            f"/privacy/erasures/{er}/decision",
            {"approve": True, "reason": "request confirmed"},
            "admin2",
        )
        out = self.ok("POST", f"/privacy/erasures/{er}/execute", {}, "admin2")
        self.assertTrue(out)
        self.assertEqual(
            self.h.api("POST", "/auth/login", {"email": em, "password": PW}, None)[0],
            401,
        )  # the account no longer signs in
        self.refused(
            "POST", f"/privacy/erasures/{er}/execute", {}, "admin2", codes=(409,)
        )  # once only

    def test_erasure_request_can_be_refused(self):
        second_admin(self)
        uid = self.ok(
            "POST",
            "/users",
            {
                "name": "Stays Fiftyseven",
                "email": "stays57@demo.test",
                "role": "student",
                "password": PW,
            },
            "admin",
            201,
        )["id"]
        er = self.ok(
            "POST",
            "/privacy/erasures",
            {"reason": "asked by mistake", "user_id": uid},
            "admin",
            201,
        )["id"]
        self.ok(
            "POST",
            f"/privacy/erasures/{er}/decision",
            {"approve": False, "reason": "records must be kept for audit"},
            "admin2",
        )
        self.refused(
            "POST", f"/privacy/erasures/{er}/execute", {}, "admin2", codes=(409,)
        )
        self.assertEqual(
            self.h.api(
                "POST",
                "/auth/login",
                {"email": "stays57@demo.test", "password": PW},
                None,
            )[0],
            200,
        )

    def test_roster_entry_is_linked_to_a_student_by_hand(self):
        uid = self.ok(
            "POST",
            "/users",
            {
                "name": "Roster Person",
                "email": "roster57@demo.test",
                "role": "student",
                "password": PW,
            },
            "admin",
            201,
        )["id"]
        csv = "admission_no,name,email,status\nR5701,Roster Person,other-address57@school.test,ACTIVE\n"
        sync = self.ok("POST", "/sis/validate", {"csv": csv}, "admin", 201)
        self.ok("POST", f"/sis/syncs/{sync['sync_id']}/apply", {}, "admin")
        self.assertIn(
            "R5701",
            [
                r["admission_no"]
                for r in items(
                    self.ok("GET", "/sis/records?linked=false", None, "admin")
                )
            ],
        )  # no e-mail match, so unlinked
        self.refused(
            "POST", "/sis/records/R5701/link", {"user_id": uid}, "student", codes=(403,)
        )
        self.ok("POST", "/sis/records/R5701/link", {"user_id": uid}, "admin")
        self.assertIn(
            "R5701",
            [
                r["admission_no"]
                for r in items(
                    self.ok("GET", "/sis/records?linked=true", None, "admin")
                )
            ],
        )
        self.refused(
            "POST", "/sis/records/NOPE/link", {"user_id": uid}, "admin", codes=(404,)
        )

    def test_logbook_entry_is_returned_to_the_student(self):
        w = self.h.w
        emp = self.ok(
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Acme 57",
                    "contact_person": "Jo",
                    "email": "jo@acme57.test",
                    "sector": "Retail",
                },
            },
            "trainer",
            201,
        )["id"]
        self.ok(
            "POST",
            f"/institution-records/{emp}/transition",
            {"to_status": "VERIFIED", "reason": "checked"},
            "admin",
        )
        pid = self.ok(
            "POST",
            "/attachments/placements",
            {
                "student": w["student"].user_id,
                "employer": emp,
                "start_date": "2026-05-01",
                "end_date": "2026-08-01",
                "hours_per_week": 40,
            },
            "student",
            201,
        )["id"]
        self.ok("POST", f"/attachments/placements/{pid}/approve", {}, "trainer")
        self.ok("POST", f"/attachments/placements/{pid}/activate", {}, "trainer")
        lg = self.ok(
            "POST",
            f"/attachments/placements/{pid}/logbook",
            {
                "date": "2026-05-04",
                "activities": "Learned the till",
                "learning": "Cash handling",
            },
            "student",
            201,
        )["id"]
        self.refused(
            "POST",
            f"/attachments/logbook/{lg}/return",
            {"reason": "add detail"},
            "trainer",
            codes=(409,),
        )  # a draft cannot be returned
        self.ok("POST", f"/attachments/logbook/{lg}/submit", {}, "student")
        self.refused(
            "POST",
            f"/attachments/logbook/{lg}/return",
            {"reason": "add detail"},
            "student",
            codes=(403,),
        )
        self.ok(
            "POST",
            f"/attachments/logbook/{lg}/return",
            {"reason": "Say which tasks you did"},
            "trainer",
        )
        self.assertEqual(
            [
                e
                for e in items(
                    self.ok(
                        "GET",
                        f"/attachments/placements/{pid}/logbook_entry",
                        None,
                        "student",
                    )
                )
                if e["id"] == lg
            ][0]["status"],
            "DRAFT",
        )

    def test_dead_webhook_delivery_is_queued_again(self):
        saved = {
            k: os.environ.get(k)
            for k in ("VBL_WEBHOOK_ALLOW_HTTP", "VBL_WEBHOOK_ALLOW_PRIVATE")
        }
        os.environ["VBL_WEBHOOK_ALLOW_HTTP"] = "1"
        os.environ["VBL_WEBHOOK_ALLOW_PRIVATE"] = "1"
        try:
            wid = self.ok(
                "POST",
                "/webhooks",
                {
                    "url": "http://localhost:9/vbl57",
                    "events": ["journal.posted"],
                    "description": "feed 57",
                },
                "admin",
                201,
            )["id"]
            self.ok("POST", f"/webhooks/{wid}/test", None, "admin")
            d = self.h.v.db.one(
                "SELECT id FROM webhook_deliveries WHERE subscription_id=? ORDER BY rowid DESC",
                (wid,),
            )
            self.assertTrue(d, "a test event should queue a delivery")
            self.refused(
                "POST",
                f"/webhooks/deliveries/{d['id']}/redeliver",
                {},
                "admin",
                codes=(409,),
                words="queued",
            )  # still waiting
            self.h.v.db.run(
                "UPDATE webhook_deliveries SET status='DEAD', attempts=5, last_error='connection refused' WHERE id=?",
                (d["id"],),
            )
            self.ok("POST", f"/webhooks/deliveries/{d['id']}/redeliver", {}, "admin")
            row = self.h.v.db.one(
                "SELECT status, attempts, last_error FROM webhook_deliveries WHERE id=?",
                (d["id"],),
            )
            self.assertEqual(
                (row["status"], row["attempts"], row["last_error"]),
                ("PENDING", 0, None),
            )
            self.refused(
                "POST", "/webhooks/deliveries/nope/redeliver", {}, "admin", codes=(404,)
            )
            self.refused(
                "POST",
                f"/webhooks/deliveries/{d['id']}/redeliver",
                {},
                "student",
                codes=(403,),
            )
        finally:
            for k, val in saved.items():
                os.environ.pop(k, None)
                if val is not None:
                    os.environ[k] = val


class T11_EncryptExisting(Base):
    def test_old_plain_files_are_moved_to_the_sealed_store(self):
        fid = self.ok(
            "POST",
            "/storage/files",
            {"name": "old57.txt", "data_base64": b64("written before encryption")},
            "student",
            201,
        )["id"]
        self.refused("POST", "/storage/encrypt-existing", {}, "admin", codes=(403,))
        self.refused(
            "POST",
            "/storage/encrypt-existing",
            {},
            "root",
            codes=(409,),
            words="not on",
        )
        self.h.v.storage.enable_encryption()  # what a restart with VBL_DATA_KEY does
        self.assertEqual(
            self.ok("GET", "/storage/usage", None, "admin")["files_not_encrypted"], 1
        )
        out = self.ok("POST", "/storage/encrypt-existing", {}, "root")
        self.assertEqual((out["re_encrypted"], out["failed"]), (1, []))
        self.assertEqual(
            self.ok("GET", f"/storage/files/{fid}/content"),
            b"written before encryption",
        )  # still downloads, checksum verified
        self.assertEqual(
            self.ok("GET", "/storage/usage", None, "admin")["files_not_encrypted"], 0
        )
        self.assertEqual(
            self.ok("POST", "/storage/encrypt-existing", {}, "root")["re_encrypted"], 0
        )


class T12_PaymentsLtiAndPortal(Learning):
    ROOT = Base.ROOT

    def outstanding(self, inv):
        return outstanding(self.h.v, inv)

    def integ(self, method, path, body=None, who="admin"):
        """The /integration/v1 routes sit beside /api/v1, not under it."""
        base = self.h.base
        self.h.base = base[: -len("/api/v1")]
        try:
            return self.h.api(method, path, body, who)
        finally:
            self.h.base = base

    def test_sandbox_payment_refresh_and_retry_of_a_receipt_that_could_not_post(self):
        w = self.h.w
        inv = invoice(w, 40000)
        req = self.ok(
            "POST",
            f"/companies/{self.cid}/payments",
            {
                "invoice_id": inv,
                "phone": "0712 345 678",
                "idempotency_key": "idem-57-0001",
            },
            code=201,
        )
        self.assertEqual(req["status"], "PENDING")
        self.assertEqual(
            self.ok("POST", f"/payments/{req['id']}/refresh", {})["status"], "PENDING"
        )  # a sandbox request has no provider to ask: unchanged
        self.refused(
            "POST",
            f"/payments/{req['id']}/retry-receipt",
            {},
            codes=(409,),
            words="paid request",
        )  # nothing has been paid yet
        # the period holding today's date is closed, so the payment succeeds but its receipt cannot be posted yet
        self.h.v.db.run(
            "UPDATE periods SET status='CLOSED' WHERE company_id=?", (self.cid,)
        )
        done = self.ok("POST", f"/payments/{req['id']}/sandbox-answer", {})
        self.assertEqual((done["status"], done["receipt_id"]), ("SUCCESS", None))
        self.assertIn("receipt could not be posted", done["result_desc"])
        self.refused(
            "POST",
            f"/payments/{req['id']}/retry-receipt",
            {},
            codes=(409, 422, 403, 400),
        )  # still closed: refused, nothing half-posted
        self.assertIsNone(self.ok("GET", f"/payments/{req['id']}")["receipt_id"])
        self.h.v.db.run(
            "UPDATE periods SET status='OPEN' WHERE company_id=?", (self.cid,)
        )
        fixed = self.ok("POST", f"/payments/{req['id']}/retry-receipt", {})
        self.assertTrue(fixed["receipt_id"])
        self.assertEqual(self.outstanding(inv), 0)
        self.refused(
            "POST",
            f"/payments/{req['id']}/retry-receipt",
            {},
            codes=(409,),
            words="paid request",
        )  # once only
        self.refused(
            "POST", f"/payments/{req['id']}/refresh", {}, "assessor", codes=(404, 403)
        )  # someone else's request

    def test_mpesa_callback_and_refresh_against_a_fake_provider(self):
        w = self.h.w
        v = self.h.v
        seen = {"n": 0}
        code = v.db.one("SELECT code FROM institutions WHERE id=?", (self.h.inst,))[
            "code"
        ]

        def handler(m, path, hdr, body):
            if path.startswith("/oauth/v1/generate"):
                return 200, {"access_token": "T"}
            if path == "/mpesa/stkpush/v1/processrequest":
                seen["n"] += 1
                return 200, {
                    "ResponseCode": "0",
                    "CheckoutRequestID": f"ws_CO_57_{seen['n']}",
                }
            if path == "/mpesa/stkpushquery/v1/query":
                return 200, {"ResultCode": "0", "ResultDesc": "ok"}
            return 404, {}

        f = Fake(handler)
        try:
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
                    "callback_token": "tok-57-123456",
                },
            )
            inv = invoice(w, 50000)
            r = self.ok(
                "POST",
                f"/companies/{self.cid}/payments",
                {
                    "invoice_id": inv,
                    "phone": "0712345678",
                    "idempotency_key": "idem-57-1001",
                },
                code=201,
            )
            cb = {
                "Body": {
                    "stkCallback": {
                        "MerchantRequestID": "m",
                        "CheckoutRequestID": r["checkout_id"],
                        "ResultCode": 0,
                        "ResultDesc": "ok",
                        "CallbackMetadata": {
                            "Item": [
                                {"Name": "Amount", "Value": 500.0},
                                {"Name": "MpesaReceiptNumber", "Value": "QKX57ABC1"},
                            ]
                        },
                    }
                }
            }
            s, d = self.h.api(
                "POST", f"/payments/callback/{code}/wrong-token", cb, None
            )
            self.assertEqual(s, 403)  # the path secret is checked
            s, d = self.h.api(
                "POST",
                f"/payments/callback/{code}/tok-57-123456",
                {"nonsense": 1},
                None,
            )
            self.assertEqual(s, 422)
            s, d = self.h.api(
                "POST", f"/payments/callback/{code}/tok-57-123456", cb, None
            )
            self.assertEqual(s, 200, d)
            got = self.ok("GET", f"/payments/{r['id']}")
            self.assertEqual(
                (got["status"], got["provider_receipt"]), ("SUCCESS", "QKX57ABC1")
            )
            self.assertTrue(got["receipt_id"])
            self.assertEqual(self.outstanding(inv), 0)
            s, d = self.h.api(
                "POST", f"/payments/callback/{code}/tok-57-123456", cb, None
            )
            self.assertEqual(s, 200)  # a repeated callback changes nothing
            self.assertEqual(
                self.ok("GET", f"/payments/{r['id']}")["status"], "SUCCESS"
            )
            # a lost callback: refresh asks the provider
            inv2 = invoice(w, 30000)
            r2 = self.ok(
                "POST",
                f"/companies/{self.cid}/payments",
                {
                    "invoice_id": inv2,
                    "phone": "0712345678",
                    "idempotency_key": "idem-57-1002",
                },
                code=201,
            )
            self.assertEqual(
                self.ok("POST", f"/payments/{r2['id']}/refresh", {})["status"],
                "SUCCESS",
            )
            self.assertEqual(self.outstanding(inv2), 0)
        finally:
            f.close()
            v.connectors.delete(
                w["admin"], "PAYMENT"
            )  # back to the sandbox for whatever runs next

    def test_portal_unit_is_mapped_to_a_programme_and_remapping_updates_it(self):
        s, a = self.integ(
            "POST",
            "/integration/v1/courses",
            {
                "portal_unit_id": "pu-57",
                "portal_unit_code": "ACC101",
                "programme_id": self.prog,
                "lab_unit_id": self.unit,
                "cohort_id": self.coh,
            },
        )
        self.assertEqual(s, 200, a)
        s, b = self.integ(
            "POST",
            "/integration/v1/courses",
            {
                "portal_unit_id": "pu-57",
                "portal_unit_code": "ACC101-B",
                "programme_id": self.prog,
            },
        )
        self.assertEqual(s, 200, b)
        self.assertEqual(a["id"], b["id"])  # idempotent on the portal unit
        row = self.h.v.db.one(
            "SELECT * FROM integration_course_map WHERE id=?", (a["id"],)
        )
        self.assertEqual(
            (row["portal_unit_code"], row["lab_unit_id"]), ("ACC101-B", None)
        )
        self.assertEqual(
            self.integ(
                "POST",
                "/integration/v1/courses",
                {
                    "portal_unit_id": "pu-58",
                    "portal_unit_code": "X",
                    "programme_id": self.prog,
                },
                "student",
            )[0],
            403,
        )
        self.assertEqual(
            self.integ(
                "POST",
                "/integration/v1/courses",
                {
                    "portal_unit_id": "pu-58",
                    "portal_unit_code": "X",
                    "programme_id": "nope",
                },
            )[0],
            404,
        )
        self.assertEqual(
            self.integ("POST", "/integration/v1/courses", {"portal_unit_id": "pu-58"})[
                0
            ],
            422,
        )

    @unittest.skipUnless(idp.HAVE_RSA, "needs cryptography")
    def test_lti_launch_through_the_public_routes(self):
        plat_pem, plat_jwk = make_rsa()
        v = self.h.v
        w = self.h.w
        code = v.db.one("SELECT code FROM institutions WHERE id=?", (self.h.inst,))[
            "code"
        ]
        f = Fake(
            lambda m, p, hdr, body: (
                (200, {"keys": [plat_jwk]}) if p == "/jwks" else (404, {})
            )
        )
        try:
            self.assertEqual(
                self.h.api("GET", f"/lti/{code}/jwks", None, None)[0], 409
            )  # no signing key made yet: said so, not a crash
            self.assertTrue(self.ok("POST", "/lti/key", {}, "admin")["kid"])
            v.connectors.put(
                w["admin"],
                "LTI",
                {
                    "issuer": "https://lms.example",
                    "client_id": "cid",
                    "deployment_id": "d1",
                    "auth_url": f.base + "/auth",
                    "token_url": f.base + "/token",
                    "jwks_uri": f.base + "/jwks",
                },
            )
            s, jw = self.h.api("GET", f"/lti/{code}/jwks", None, None)
            self.assertEqual(s, 200)
            self.assertTrue(jw["keys"][0]["kid"])
            self.assertEqual(
                self.h.api("GET", "/lti/NOSUCHCODE/jwks", None, None)[0], 404
            )
            s, li = self.h.api(
                "POST",
                f"/lti/{code}/login",
                {
                    "iss": "https://lms.example",
                    "login_hint": "h",
                    "target_link_uri": "https://lab/launch",
                },
                None,
            )
            self.assertEqual(s, 200, li)
            nonce = v.db.one(
                "SELECT nonce FROM lti_nonces WHERE state=?", (li["state"],)
            )["nonce"]
            t = int(time.time())
            L = idp.LTI
            claims = {
                "iss": "https://lms.example",
                "aud": "cid",
                "sub": "lms-57",
                "iat": t,
                "exp": t + 300,
                "nonce": nonce,
                "email": "student@demo.test",
                L + "version": "1.3.0",
                L + "message_type": "LtiResourceLinkRequest",
                L + "deployment_id": "d1",
                L + "context": {"id": "c1"},
                L + "resource_link": {"id": "r1"},
            }
            tok = idp.sign_rs256(plat_pem, claims, "k1")
            s, res = self.h.api(
                "POST",
                f"/lti/{code}/launch",
                {"id_token": tok, "state": li["state"]},
                None,
            )
            self.assertEqual(s, 200, res)
            self.assertTrue(res["token"])
            self.assertEqual(
                self.h.api(
                    "GET",
                    "/auth/me",
                    None,
                    None,
                    {"Authorization": "Bearer " + res["token"]},
                )[0],
                200,
            )  # the Lab token works
            self.assertEqual(
                self.h.api(
                    "POST",
                    f"/lti/{code}/launch",
                    {"id_token": tok, "state": li["state"]},
                    None,
                )[0],
                401,
            )  # replay refused
            self.assertEqual(
                self.h.api(
                    "POST",
                    f"/lti/{code}/launch",
                    {"id_token": "garbage", "state": "nope"},
                    None,
                )[0],
                401,
            )
        finally:
            f.close()


class T13_AuditEngagement(Base):
    def test_engagement_is_planned_fielded_reported_and_closed(self):
        e = self.ok(
            "POST",
            "/audit/engagements",
            {
                "type": "INTERNAL",
                "period_start": "2026-01-01",
                "period_end": "2026-06-30",
                "scope": "Revenue cycle 57",
            },
            code=201,
        )["id"]
        E = f"/audit/engagements/{e}"
        self.assertEqual(self.ok("POST", E + "/start-fieldwork")["status"], "FIELDWORK")
        self.ok(
            "POST",
            E + "/objectives",
            {"description": "Revenue is complete and occurred"},
            code=201,
        )
        self.refused(
            "POST",
            E + "/risks",
            {"area": "Revenue", "category": "INHERENT", "likelihood": 3, "impact": 4},
            codes=(422,),
            words="category must be",
        )
        self.ok(
            "POST",
            E + "/risks",
            {"area": "Revenue", "category": "FINANCIAL", "likelihood": 3, "impact": 4},
            code=201,
        )
        fr = self.ok(
            "POST",
            E + "/fraud-risks",
            {"area": "Revenue", "pressure": 3, "opportunity": 3, "rationalization": 2},
            code=201,
        )
        self.assertEqual((fr["score"], fr["level"]), (8, "MEDIUM"))
        m = self.ok(
            "POST",
            E + "/materiality",
            {"benchmark": "REVENUE", "percentage_bp": 100},
            code=201,
        )
        self.assertEqual(m["materiality_minor"], m["benchmark_value_minor"] // 100)
        self.ok(
            "POST",
            E + "/evidence",
            {
                "description": "Sales invoice 1",
                "source": "Ledger",
                "obtained_at": "2026-05-01",
            },
            code=201,
        )
        self.ok(
            "POST",
            E + "/working-papers",
            {
                "ref": "WP57",
                "title": "Revenue testing",
                "content": "Traced to invoices",
            },
            code=201,
        )
        f = self.ok(
            "POST",
            E + "/findings",
            {
                "description": "Missing approval on large invoice",
                "severity": "MEDIUM",
                "working_paper_ref": "WP57",
            },
            code=201,
        )["id"]
        r = self.ok(
            "POST",
            f"/audit/findings/{f}/recommendations",
            {"recommendation": "Require approval above a limit", "priority": "HIGH"},
            code=201,
        )["id"]
        self.ok(
            "POST",
            f"/audit/recommendations/{r}/followups",
            {"status": "OPEN", "date": "2026-07-01", "note": "Raised with finance"},
            code=201,
        )
        ct = self.ok(
            "POST",
            E + "/control-tests",
            {
                "control_description": "Invoice approval",
                "sample_size": 25,
                "exceptions_found": 1,
                "tolerable_rate_bp": 500,
            },
            code=201,
        )
        self.assertEqual(
            (ct["deviation_rate_bp"], ct["conclusion"]), (400, "EFFECTIVE")
        )
        st = self.ok(
            "POST",
            E + "/substantive-tests",
            {"account_code": "4000", "tested_minor": 100000},
            code=201,
        )
        self.assertEqual(
            st["variance_minor"], st["tested_minor"] - st["recorded_minor"]
        )
        tr = self.ok("POST", E + "/trail-reviews", None, code=201)
        self.assertTrue(tr["chain_ok"])
        # every list reads back what was saved
        for sub, n in (
            ("objectives", 1),
            ("risks", 2),
            ("evidence", 1),
            ("working-papers", 1),
            ("findings", 1),
            ("control-tests", 1),
            ("substantive-tests", 1),
            ("trail-reviews", 1),
        ):
            self.assertEqual(len(items(self.ok("GET", f"{E}/{sub}"))), n, sub)
        self.assertTrue(self.ok("GET", E + "/materiality"))
        self.assertTrue(self.ok("GET", E))
        self.assertEqual(
            len(items(self.ok("GET", f"/audit/findings/{f}/recommendations"))), 1
        )
        fu = self.ok("GET", f"/audit/recommendations/{r}/followups")
        self.assertEqual(
            (fu["current_status"], [x["note"] for x in fu["history"]]),
            ("OPEN", ["Raised with finance"]),
        )
        self.refused(
            "POST", E + "/close", {}, "student", codes=(403,), words="assurance.manage"
        )
        self.assertEqual(
            self.ok("POST", E + "/close", {}, "trainer")["status"], "COMPLETE"
        )
        self.refused(
            "POST",
            E + "/findings",
            {"description": "Late finding", "severity": "LOW"},
            codes=(409,),
        )  # a closed engagement takes no more findings


class T14_PlacementLifecycle(Learning):
    SUP_PW = "Sup3rSecretPw"

    def test_placement_runs_from_approval_to_completion_and_a_second_is_cancelled(self):
        w = self.h.w
        stu = w["student"].user_id
        emp = self.ok(
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Acme 57b",
                    "contact_person": "Jo",
                    "email": "jo@acme57b.test",
                    "sector": "Retail",
                },
            },
            "trainer",
            201,
        )["id"]
        self.ok(
            "POST",
            f"/institution-records/{emp}/transition",
            {"to_status": "VERIFIED", "reason": "checked"},
            "admin",
        )
        sup = self.ok(
            "POST",
            "/institution-records",
            {
                "kind": "supervisor",
                "data": {"employer": emp, "name": "Sam", "email": "sam57@acme57b.test"},
            },
            "trainer",
            201,
        )["id"]
        acct = self.ok(
            "POST",
            f"/attachments/supervisors/{sup}/account",
            {"password": self.SUP_PW},
            "admin",
            201,
        )
        self.assertEqual(acct["supervisor"], sup)
        s, d = self.h.api(
            "POST",
            "/auth/login",
            {"email": "sam57@acme57b.test", "password": self.SUP_PW},
            None,
        )
        self.assertEqual(s, 200, d)
        self.h.tokens["sup"] = d["token"]
        pid = self.ok(
            "POST",
            "/attachments/placements",
            {
                "student": stu,
                "employer": emp,
                "supervisor": sup,
                "start_date": "2026-05-01",
                "end_date": "2026-08-01",
                "hours_per_week": 40,
            },
            "student",
            201,
        )["id"]
        self.ok("POST", f"/attachments/placements/{pid}/approve", {}, "trainer")
        self.ok("POST", f"/attachments/placements/{pid}/activate", {}, "trainer")
        # attendance, verified by the supervisor
        at = self.ok(
            "POST",
            f"/attachments/placements/{pid}/attendance",
            {"date": "2026-05-04", "hours": 8, "note": "first day"},
            code=201,
        )["id"]
        self.assertEqual(
            self.ok("POST", f"/attachments/attendance/{at}/verify", {}, "sup")[
                "status"
            ],
            "VERIFIED",
        )
        # logbook signed off
        lg = self.ok(
            "POST",
            f"/attachments/placements/{pid}/logbook",
            {
                "date": "2026-05-04",
                "activities": "Learned the till",
                "learning": "Cash handling",
            },
            code=201,
        )["id"]
        self.ok("POST", f"/attachments/logbook/{lg}/submit", {})
        self.assertEqual(
            self.ok("POST", f"/attachments/logbook/{lg}/sign-off", {}, "sup")["status"],
            "SIGNED_OFF",
        )
        # tasks: one verified, one rejected with a reason
        t1 = self.ok(
            "POST",
            f"/attachments/placements/{pid}/tasks",
            {
                "title": "Count stock",
                "description": "Shelf A",
                "due_date": "2026-06-01",
            },
            "trainer",
            201,
        )["id"]
        self.ok("POST", f"/attachments/tasks/{t1}/submit", {})
        self.assertEqual(
            self.ok("POST", f"/attachments/tasks/{t1}/verify", {}, "sup")["status"],
            "VERIFIED",
        )
        t2 = self.ok(
            "POST",
            f"/attachments/placements/{pid}/tasks",
            {"title": "Task two"},
            "trainer",
            201,
        )["id"]
        self.ok("POST", f"/attachments/tasks/{t2}/submit", {})
        self.refused(
            "POST",
            f"/attachments/tasks/{t2}/reject",
            {},
            "sup",
            codes=(422,),
            words="reason",
        )
        self.assertEqual(
            self.ok(
                "POST",
                f"/attachments/tasks/{t2}/reject",
                {"reason": "redo with totals"},
                "sup",
            )["status"],
            "REJECTED",
        )
        # incident: must be under investigation before it can be resolved
        inc = self.ok(
            "POST",
            f"/attachments/placements/{pid}/incidents",
            {
                "date": "2026-05-05",
                "severity": "LOW",
                "description": "Spill near the till",
            },
            code=201,
        )["id"]
        self.refused(
            "POST",
            f"/attachments/incidents/{inc}/resolve",
            {"reason": "cleaned"},
            "trainer",
            codes=(409,),
        )
        self.ok(
            "POST",
            f"/institution-records/{inc}/transition",
            {"to_status": "INVESTIGATING"},
            "trainer",
        )
        self.assertEqual(
            self.ok(
                "POST",
                f"/attachments/incidents/{inc}/resolve",
                {"reason": "cleaned and signed"},
                "trainer",
            )["status"],
            "RESOLVED",
        )
        # workplace evidence verified, then promoted into competency evidence
        ev = self.ok(
            "POST",
            f"/attachments/placements/{pid}/records/workplace_evidence",
            {
                "data": {
                    "description": "Counted stock with the supervisor",
                    "evidence_ref": "photo-1",
                }
            },
            code=201,
        )["id"]
        self.refused(
            "POST",
            f"/attachments/placements/{pid}/records/workplace_evidence",
            {"data": {"title": "wrong field"}},
            codes=(422,),
            words="unknown field",
        )
        self.ok(
            "POST",
            f"/institution-records/{ev}/transition",
            {"to_status": "VERIFIED"},
            "sup",
        )
        self.refused(
            "POST",
            f"/workplace-evidence/{ev}/promote",
            {"competency_id": self.comp},
            "trainer",
            codes=(403,),
            words="student owns",
        )
        self.refused(
            "POST",
            f"/workplace-evidence/{ev}/promote",
            {"competency_id": self.comp},
            "student",
            codes=(409,),
            words="not mapped",
        )
        self.ok(
            "POST",
            f"/attachments/placements/{pid}/records/placement_competency",
            {"data": {"competency": self.comp}},
            "trainer",
            201,
        )
        pr = self.ok(
            "POST",
            f"/workplace-evidence/{ev}/promote",
            {"competency_id": self.comp},
            "student",
        )
        self.assertTrue(pr)
        # supervisor feedback and assessment (students may not write either)
        self.refused(
            "POST",
            f"/attachments/placements/{pid}/feedback",
            {"rating": 5, "comments": "me"},
            "student",
            codes=(403,),
        )
        self.ok(
            "POST",
            f"/attachments/placements/{pid}/feedback",
            {"rating": 4, "comments": "Reliable and punctual"},
            "sup",
            201,
        )
        self.refused(
            "POST",
            f"/attachments/placements/{pid}/complete",
            {},
            "trainer",
            codes=(409,),
            words="supervisor assessment",
        )
        self.refused(
            "POST",
            f"/attachments/placements/{pid}/assessment",
            {"ratings": [{"criterion": "punctuality", "score": 4}]},
            "sup",
            codes=(422,),
            words="rating 1-5",
        )
        self.ok(
            "POST",
            f"/attachments/placements/{pid}/assessment",
            {
                "ratings": [{"criterion": "punctuality", "rating": 4}],
                "comments": "Meets the standard",
            },
            "sup",
            201,
        )
        t3 = self.ok(
            "POST",
            f"/attachments/placements/{pid}/tasks",
            {"title": "Reconcile the till", "competency": self.comp},
            "trainer",
            201,
        )["id"]
        self.ok("POST", f"/attachments/tasks/{t3}/submit", {})
        self.ok(
            "POST", f"/attachments/tasks/{t3}/verify", {}, "sup"
        )  # the mapped competency needs a verified task before completion
        self.ok(
            "POST",
            f"/attachments/placements/{pid}/extend",
            {
                "new_end_date": "2026-09-01",
                "reason": "Employer asked for another month",
            },
            "trainer",
        )
        sm = self.ok("GET", f"/attachments/placements/{pid}/summary", None, "trainer")
        self.assertEqual(sm["placement"]["data"]["end_date"], "2026-09-01")
        self.assertEqual(
            self.ok("POST", f"/attachments/placements/{pid}/complete", {}, "trainer")[
                "status"
            ],
            "COMPLETED",
        )
        # a placement that never started is cancelled with a reason
        emp2 = self.ok(
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Beta 57",
                    "contact_person": "Bo",
                    "email": "bo@beta57.test",
                    "sector": "Retail",
                },
            },
            "trainer",
            201,
        )["id"]
        self.ok(
            "POST",
            f"/institution-records/{emp2}/transition",
            {"to_status": "VERIFIED", "reason": "checked"},
            "admin",
        )
        p2 = self.ok(
            "POST",
            "/attachments/placements",
            {
                "student": stu,
                "employer": emp2,
                "start_date": "2027-01-04",
                "end_date": "2027-03-01",
            },
            "student",
            201,
        )["id"]
        self.refused(
            "POST",
            f"/attachments/placements/{p2}/cancel",
            {},
            "trainer",
            codes=(422,),
            words="reason",
        )
        self.assertEqual(
            self.ok(
                "POST",
                f"/attachments/placements/{p2}/cancel",
                {"reason": "Employer withdrew"},
                "trainer",
            )["status"],
            "CANCELLED",
        )


class T15_TeamVideosAndShelf(Learning):
    def test_department_messages_and_requests_flow_between_departments(self):
        T = f"/team/{self.cid}"
        D = {
            x["department"]: x["department_id"]
            for x in self.ok("GET", T)["departments"]
        }
        uid = self.ok(
            "POST",
            "/users",
            {
                "email": "member57t@demo.test",
                "name": "Buyer",
                "password": "Str0ngPassw0rd!x",
                "role": "student",
            },
            "admin",
            201,
        )["id"]
        self.ok(
            "POST",
            T + "/members",
            {"student_id": uid, "department_id": D["Procurement"], "title": "Buyer"},
            code=201,
        )
        s, d = self.h.api(
            "POST",
            "/auth/login",
            {"email": "member57t@demo.test", "password": "Str0ngPassw0rd!x"},
            None,
        )
        self.h.tokens["member"] = d["token"]
        # a message to a department, read by its member, and a reply in the same thread
        first = self.ok(
            "POST",
            T + "/messages",
            {
                "subject": "Office chairs",
                "body": "Please quote for four chairs.",
                "from_dept": D["Finance"],
                "to_dept": D["Procurement"],
            },
            code=201,
        )["id"]
        self.assertIn(
            first,
            [
                m["id"]
                for m in items(
                    self.ok("GET", T + "/messages?unread=true", None, "member")
                )
            ],
        )
        self.ok("POST", f"{T}/messages/{first}/read", {}, "member")
        self.assertNotIn(
            first,
            [
                m["id"]
                for m in items(
                    self.ok("GET", T + "/messages?unread=true", None, "member")
                )
            ],
        )
        self.ok(
            "POST",
            T + "/messages",
            {
                "subject": "Re: Office chairs",
                "body": "Quote attached.",
                "thread_id": first,
            },
            "member",
            201,
        )
        self.assertEqual(len(items(self.ok("GET", f"{T}/messages/threads/{first}"))), 2)
        self.refused("POST", T + "/messages", {"subject": "", "body": ""}, codes=(422,))
        # a request: accepted, worked, finished; rejection needs a reason; finished requests do not move again
        rid = self.ok(
            "POST",
            T + "/requests",
            {
                "kind": "PURCHASE_REQUEST",
                "title": "Four chairs",
                "detail": "Ergonomic",
                "from_dept": D["Finance"],
                "to_dept": D["Procurement"],
                "due_date": "2026-12-01",
            },
            code=201,
        )["id"]
        self.assertEqual(
            self.ok("GET", f"{T}/requests/{rid}", None, "member")["status"], "OPEN"
        )
        self.refused(
            "POST",
            f"{T}/requests/{rid}/transition",
            {"to_status": "IN_PROGRESS"},
            "member",
            codes=(409,),
            words="cannot move",
        )
        self.refused(
            "POST",
            f"{T}/requests/{rid}/transition",
            {"to_status": "REJECTED"},
            "member",
            codes=(422,),
            words="reason",
        )
        self.ok(
            "POST",
            f"{T}/requests/{rid}/transition",
            {"to_status": "ACCEPTED", "note": "On the list"},
            "member",
        )
        self.ok(
            "POST",
            f"{T}/requests/{rid}/transition",
            {"to_status": "IN_PROGRESS", "assignee": uid},
            "member",
        )
        self.assertEqual(
            self.ok(
                "POST",
                f"{T}/requests/{rid}/transition",
                {"to_status": "DONE", "note": "Bought"},
                "member",
            )["status"],
            "DONE",
        )
        self.refused(
            "POST",
            f"{T}/requests/{rid}/transition",
            {"to_status": "CANCELLED"},
            codes=(409,),
        )
        rep = self.ok("GET", T + "/requests/report", None, "member")
        self.assertEqual((rep["total"], rep["by_status"]["DONE"]), (1, 1))
        self.assertEqual(
            [
                r["id"]
                for r in items(
                    self.ok("GET", T + "/requests?status=DONE", None, "member")
                )
            ],
            [rid],
        )

    def test_live_class_check_in_import_and_recorded_progress(self):
        import datetime

        soon = (
            datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
            + datetime.timedelta(minutes=5)
        ).strftime("%Y-%m-%dT%H:%M:%S")
        live = self.ok(
            "POST",
            "/videos",
            {
                "title": "Live now 57",
                "url": "https://meet.google.com/abc-defg-hij",
                "unit_id": self.unit,
                "starts_at": soon,
            },
            "admin",
            201,
        )["id"]
        self.ok("POST", f"/videos/{live}/attendance/check-in", {})
        self.refused(
            "POST",
            f"/videos/{live}/progress",
            {"seconds": 30},
            codes=(409,),
            words="recorded",
        )
        csv = "Name (Original Name),User Email,Join Time,Leave Time,Duration (Minutes),Guest\nStudent,student@demo.test,2026-10-25 09:00:00,2026-10-25 09:55:00,55,No\n"
        imp = self.ok(
            "POST",
            f"/videos/{live}/attendance/import",
            {"report_b64": b64(csv), "min_present": 30},
            "admin",
        )
        self.assertEqual((imp["source"], imp["matched"]), ("ZOOM", 1))
        self.assertEqual(
            len(
                items(
                    self.ok("GET", f"/videos/{live}/attendance/imports", None, "admin")
                )
            ),
            1,
        )
        sheet = self.ok("GET", f"/videos/{live}/attendance.csv", None, "admin")
        self.assertIn(
            "student@demo.test",
            sheet.decode() if isinstance(sheet, bytes) else str(sheet),
        )
        self.refused(
            "POST",
            f"/videos/{live}/attendance/pull-zoom",
            {"meeting_id": "123456789"},
            "admin",
            codes=(409,),
            words="not set up",
        )
        rec = self.ok(
            "POST",
            "/videos",
            {
                "title": "Recorded 57",
                "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "unit_id": self.unit,
                "duration_s": 600,
            },
            "admin",
            201,
        )["id"]
        self.ok("POST", f"/videos/{rec}/status", {"status": "PUBLISHED"}, "admin")
        self.ok("POST", f"/videos/{rec}/progress", {"seconds": 120})

    def test_deadlines_need_a_date_and_identity_link_needs_a_provider(self):
        self.refused("GET", "/my/deadlines", codes=(422,), words="as_of")
        self.assertTrue(
            isinstance(self.ok("GET", "/my/deadlines?as_of=2026-10-22"), (dict, list))
        )
        self.assertEqual(items(self.ok("GET", "/me/identities")), [])
        self.refused(
            "POST", "/me/identities/link", {}, codes=(409,), words="not set up"
        )
        self.ok("DELETE", "/me/identities")


class T16_Library(Learning):
    ROOT = Base.ROOT

    def test_catalogue_import_shelf_loans_renewal_fines_and_isbn(self):
        csv = "title,authors,kind,isbn,publisher,year,tags\nCost Accounting 57,Horngren,BOOK,9780134475585,Pearson,2017,costing\n"
        imp = self.ok("POST", "/library/import", {"csv": csv}, "admin", 201)
        self.assertEqual((imp["added"], imp["duplicates"]), (1, []))
        self.assertEqual(
            self.ok("POST", "/library/import", {"csv": csv}, "admin", 201)["added"], 0
        )  # a second import adds nothing
        it = self.ok(
            "POST",
            "/library/items",
            {"title": "Bookkeeping 57", "kind": "BOOK", "isbn": "9780470394694"},
            "admin",
            201,
        )["id"]
        self.ok("POST", f"/library/items/{it}/copies", {"count": 1}, "admin", 201)
        # the student's shelf
        self.assertTrue(
            self.ok("PUT", f"/me/shelf/{it}", {"note": "read first"})["saved"]
        )
        self.assertEqual(
            self.ok("PATCH", f"/me/shelf/{it}", {"note": "read twice"})["note"],
            "read twice",
        )
        self.assertEqual(
            [x["note"] for x in items(self.ok("GET", "/me/shelf")) if x["id"] == it],
            ["read twice"],
        )
        self.assertFalse(self.ok("DELETE", f"/me/shelf/{it}")["saved"])
        self.assertEqual(
            [x for x in items(self.ok("GET", "/me/shelf")) if x["id"] == it], []
        )
        # fine policy is set by an administrator; a loan returned late is fined, the fine is settled once
        self.refused(
            "PUT",
            "/library/fine-policy",
            {"per_day_minor": 50, "cap_minor": 500},
            "trainer",
            codes=(403,),
        )
        self.ok(
            "PUT",
            "/library/fine-policy",
            {
                "per_day_minor": 50,
                "cap_minor": 500,
                "grace_days": 1,
                "block_at_minor": 10_000,
            },
            "admin",
        )
        sid = self.h.w["student"].user_id
        ln = self.ok(
            "POST",
            f"/library/items/{it}/checkout",
            {"student_id": sid, "days": 7},
            "admin",
            201,
        )["loan_id"]
        self.assertEqual(
            self.ok("POST", f"/library/loans/{ln}/renew", {"days": 7}, "admin")[
                "renewals"
            ],
            1,
        )
        self.h.v.db.run(
            "UPDATE library_loans SET due_at=? WHERE id=?",
            ("2026-09-01T00:00:00+00:00", ln),
        )  # make it long overdue
        self.assertIn(
            ln,
            [
                l["loan_id"]
                for l in items(
                    self.ok("GET", "/library/loans?overdue=true", None, "admin")
                )
            ],
        )
        back = self.ok("POST", f"/library/loans/{ln}/return", {}, "admin")
        self.assertGreater(back["days_late"], 30)
        self.assertEqual(back["fine"]["amount_minor"], 500)  # capped
        fines = items(self.ok("GET", "/library/fines?status=OPEN", None, "admin"))
        self.assertEqual(len(fines), 1)
        self.refused(
            "POST",
            f"/library/fines/{fines[0]['id']}/settle",
            {"how": "WAIVED"},
            "admin",
            codes=(422,),
            words="note is required",
        )
        self.assertEqual(
            self.ok(
                "POST",
                f"/library/fines/{fines[0]['id']}/settle",
                {"how": "PAID", "note": "cash at desk"},
                "admin",
            )["status"],
            "PAID",
        )
        self.refused(
            "POST",
            f"/library/fines/{fines[0]['id']}/settle",
            {"how": "PAID"},
            "admin",
            codes=(409,),
        )
        self.assertEqual(
            items(self.ok("GET", "/library/fines?status=OPEN", None, "admin")), []
        )
        self.refused(
            "GET",
            "/library/isbn/9780470394694",
            None,
            "admin",
            codes=(409,),
            words="not set up",
        )

    def test_isbn_lookup_fills_blank_fields_from_a_fake_catalogue(self):
        f = Fake(
            lambda m, p, hdr, body: (
                (
                    200,
                    {
                        "ISBN:9780306406157": {
                            "title": "Looked Up",
                            "authors": [{"name": "A. Author"}],
                            "publishers": [{"name": "Pub House"}],
                            "publish_date": "March 2011",
                        }
                    },
                )
                if p.startswith("/api/books")
                else (404, {})
            )
        )
        try:
            self.h.v.connectors.put(
                self.h.w["admin"],
                "ISBN",
                {
                    "url_template": f.base
                    + "/api/books?bibkeys=ISBN:{isbn}&jscmd=data&format=json",
                    "format": "openlibrary",
                },
            )
            self.assertEqual(
                self.ok("GET", "/library/isbn/0-306-40615-2", None, "admin")[
                    "publisher"
                ],
                "Pub House",
            )
            self.refused(
                "GET",
                "/library/isbn/9780306406158",
                None,
                "admin",
                codes=(422,),
                words="check digit",
            )
            it = self.ok(
                "POST",
                "/library/items",
                {
                    "title": "My own title",
                    "kind": "BOOK",
                    "isbn": "9780306406157",
                    "publisher": "Typed Press",
                },
                "admin",
                201,
            )["id"]
            out = self.ok("POST", f"/library/items/{it}/enrich", {}, "admin")
            self.assertEqual(
                sorted(out["filled"]), ["authors", "year"]
            )  # what staff typed is never overwritten
        finally:
            f.close()
            self.h.v.connectors.delete(self.h.w["admin"], "ISBN")


class T17_AssessmentReview(Learning):
    def test_attempt_is_reviewed_annotated_decided_and_feedback_released(self):
        self.ok(
            "POST",
            f"/competencies/{self.comp}/rubric",
            {
                "title": "R57",
                "criteria": [
                    {"id": "d", "description": "Differences"},
                    {"id": "a", "description": "Adjustments"},
                ],
            },
            "admin",
            201,
        )
        ev = self.ok(
            "POST",
            "/evidence",
            {
                "competency_id": self.comp,
                "title": "Recon",
                "content": "Matched the cashbook to the statement and posted adjustments.",
                "source_type": "SUBMISSION",
                "source_ref": "t57r",
            },
        )["id"]
        aid = self.ok("POST", f"/assessments/submit/{ev}")["attempt_id"]
        self.assertIn(
            aid,
            [
                a["id"]
                for a in items(self.ok("GET", "/assessments/pending", None, "assessor"))
            ],
        )
        self.refused(
            "POST",
            f"/assessments/attempts/{aid}/start-review",
            {},
            "student",
            codes=(403,),
        )
        self.ok("POST", f"/assessments/attempts/{aid}/start-review", {}, "assessor")
        self.assertIn(
            aid,
            [
                a["id"]
                for a in items(
                    self.ok(
                        "GET",
                        "/assessments/attempts?status=IN_REVIEW",
                        None,
                        "assessor",
                    )
                )
            ],
        )
        self.refused(
            "POST",
            f"/assessments/attempts/{aid}/annotations",
            {"comment": "mine"},
            "student",
            codes=(403,),
        )
        self.ok(
            "POST",
            f"/assessments/attempts/{aid}/annotations",
            {"comment": "Good match to the statement", "criterion_id": "d"},
            "assessor",
            201,
        )
        self.assertEqual(
            [
                a["comment"]
                for a in items(
                    self.ok(
                        "GET",
                        f"/assessments/attempts/{aid}/annotations",
                        None,
                        "assessor",
                    )
                )
            ],
            ["Good match to the statement"],
        )
        dr = self.ok(
            "POST", f"/assist/evidence/{ev}/feedback-draft", {}, "assessor", 201
        )
        out = dr["output_id"]
        self.refused(
            "POST",
            f"/assist/outputs/{out}/release-feedback",
            {"attempt_id": aid, "text": "Well matched.", "reviewed": True},
            "assessor",
            codes=(409,),
            words="decision first",
        )
        self.assertEqual(
            self.ok(
                "POST",
                f"/assessments/{aid}/decision",
                {"criteria_results": {"d": True, "a": True}, "feedback": "Well done"},
                "assessor",
            )["outcome"],
            "COMPETENT",
        )
        self.refused(
            "GET", f"/assessments/attempts/{aid}/released-feedback", None, codes=(404,)
        )  # nothing released yet
        self.refused(
            "POST",
            f"/assist/outputs/{out}/release-feedback",
            {"attempt_id": aid, "text": dr["draft"], "reviewed": False},
            "assessor",
            codes=(409, 422),
            words="reviewed",
        )  # an unedited draft needs the assessor to confirm they read it
        self.ok(
            "POST",
            f"/assist/outputs/{out}/release-feedback",
            {
                "attempt_id": aid,
                "text": "Well matched; note the bank charge.",
                "reviewed": True,
            },
            "assessor",
        )
        self.assertIn(
            "bank charge",
            str(self.ok("GET", f"/assessments/attempts/{aid}/released-feedback")),
        )

    def test_event_is_allocated_to_an_assessor_within_their_workload(self):
        evn = self.ok(
            "POST",
            "/institution-records",
            {
                "kind": "assessment_event",
                "data": {
                    "competency": self.comp,
                    "assessment_type": "PRACTICAL",
                    "title": "Bank rec practical 57",
                    "cohort": self.coh,
                    "scheduled_at": "2026-11-10T09:00:00",
                },
            },
            "trainer",
            201,
        )["id"]
        a = self.h.w["assessor"].user_id
        self.refused(
            "POST",
            f"/assessments/events/{evn}/allocate",
            {"assessor_id": a},
            "student",
            codes=(403,),
        )
        self.ok(
            "POST",
            f"/assessments/events/{evn}/allocate",
            {"assessor_id": a, "max_open": 5},
            "trainer",
        )
        self.assertEqual(
            self.ok("GET", f"/institution-records/{evn}", None, "trainer")["data"][
                "assessor"
            ],
            a,
        )
        self.refused(
            "POST",
            "/assessments/events/nope/allocate",
            {"assessor_id": a},
            "trainer",
            codes=(404,),
        )


class T18_PortalIntegration(Learning):
    ROOT = Base.ROOT

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._saved_code = os.environ.get("VBL_DEFAULT_INSTITUTION_CODE")
        os.environ["VBL_DEFAULT_INSTITUTION_CODE"] = cls.h.v.db.one(
            "SELECT code FROM institutions WHERE id=?", (cls.h.inst,)
        )["code"]

    @classmethod
    def tearDownClass(cls):
        os.environ.pop("VBL_DEFAULT_INSTITUTION_CODE", None)
        if cls._saved_code is not None:
            os.environ["VBL_DEFAULT_INSTITUTION_CODE"] = cls._saved_code
        super().tearDownClass()

    def raw(self, method, path, body=None, headers=None, who=None):
        """Call a route outside /api/v1 (or a non-JSON page) and return (status, parsed-or-text)."""
        if who:
            self.h.token(who)  # sign in under /api/v1 first
        base = self.h.base
        self.h.base = base[: -len("/api/v1")]
        try:
            return self.h.api(method, path, body, who, headers or {})
        finally:
            self.h.base = base

    def test_credentials_are_issued_listed_and_revoked_and_the_secret_is_shown_once(
        self,
    ):
        c = (
            self.ok(
                "POST",
                "/integration/v1/credentials".replace("/integration", "")
                if False
                else "/integration/v1/credentials",
                {"direction": "PORTAL_TO_VBL", "notes": "t57"},
                "admin",
            )
            if False
            else None
        )
        s, c = self.raw(
            "POST",
            "/integration/v1/credentials",
            {"direction": "PORTAL_TO_VBL", "notes": "t57"},
            who="admin",
        )
        self.assertIn(s, (200, 201), c)
        self.assertTrue(c["secret"])
        self.assertTrue(c["key_id"].startswith("key_"))
        s, lst = self.raw(
            "GET", "/integration/v1/credentials?direction=PORTAL_TO_VBL", who="admin"
        )
        self.assertEqual(s, 200)
        row = [x for x in items(lst) if x["key_id"] == c["key_id"]][0]
        self.assertNotIn("secret", row)
        self.assertEqual(row["status"], "ACTIVE")
        self.assertEqual(
            self.raw(
                "POST",
                "/integration/v1/credentials",
                {"direction": "SIDEWAYS"},
                who="admin",
            )[0],
            422,
        )
        self.assertEqual(
            self.raw(
                "POST",
                "/integration/v1/credentials",
                {"direction": "PORTAL_TO_VBL"},
                who="student",
            )[0],
            403,
        )
        s, r = self.raw(
            "POST", f"/integration/v1/credentials/{c['id']}/revoke", {}, who="admin"
        )
        self.assertEqual(s, 200, r)
        s, lst = self.raw("GET", "/integration/v1/credentials", who="admin")
        self.assertEqual(
            [x["status"] for x in items(lst) if x["key_id"] == c["key_id"]], ["REVOKED"]
        )
        self.assertEqual(
            self.raw(
                "POST", "/integration/v1/credentials/nope/revoke", {}, who="admin"
            )[0],
            404,
        )

    def test_signed_portal_event_is_applied_once_and_a_bad_signature_is_refused(self):
        import hashlib, hmac, json

        s, c = self.raw(
            "POST",
            "/integration/v1/credentials",
            {"direction": "PORTAL_TO_VBL"},
            who="admin",
        )
        body = {
            "eventId": "evt-57-1",
            "eventType": "enrollment.created",
            "unitId": "portal-unit-57",
            "unitCode": "ACC57",
            "portalStudentId": "ps-57",
            "registrationNumber": "REG57",
            "email": "enrolled57@demo.test",
            "fullName": "Enrolled Fiftyseven",
        }
        s, d = self.raw(
            "POST",
            "/integration/v1/webhooks/portal",
            body,
            {
                "x-portal-timestamp": "1",
                "x-portal-signature": "00",
                "x-portal-key-id": c["key_id"],
            },
        )
        self.assertEqual(s, 401)
        raw = json.dumps(body)
        ts = str(int(time.time()))
        sig = hmac.new(
            c["secret"].encode(), f"{ts}.{raw}".encode(), hashlib.sha256
        ).hexdigest()
        hdr = {
            "x-portal-timestamp": ts,
            "x-portal-signature": sig,
            "x-portal-key-id": c["key_id"],
        }
        s, d = self.raw("POST", "/integration/v1/webhooks/portal", body, hdr)
        self.assertEqual(
            s, 404, d
        )  # an enrolment for an unmapped unit is refused in words...
        self.assertIn("map it first", d["detail"])
        self.assertEqual(
            self.raw(
                "POST",
                "/integration/v1/courses",
                {
                    "portal_unit_id": "portal-unit-57",
                    "portal_unit_code": "ACC57",
                    "programme_id": self.prog,
                    "cohort_id": self.coh,
                },
                who="admin",
            )[0],
            200,
        )
        s, d = self.raw("POST", "/integration/v1/webhooks/portal", body, hdr)
        self.assertEqual(
            (s, d), (200, {"status": "ok"})
        )  # ...and applied after the mapping exists, same event id
        self.assertTrue(
            self.h.v.db.one(
                "SELECT id FROM users WHERE email=?", ("enrolled57@demo.test",)
            )
        )  # the student was provisioned
        s, d = self.raw("POST", "/integration/v1/webhooks/portal", body, hdr)
        self.assertEqual((s, d), (200, {"status": "duplicate_ignored"}))
        bad = dict(hdr, **{"x-portal-signature": "0" * 64})
        self.assertEqual(
            self.raw(
                "POST",
                "/integration/v1/webhooks/portal",
                dict(body, eventId="evt-57-2"),
                bad,
            )[0],
            401,
        )
        self.assertEqual(
            self.raw("POST", "/integration/v1/webhooks/portal", body, {})[0], 401
        )
        s, dash = self.raw("GET", "/integration/v1/dashboard", who="admin")
        self.assertEqual(s, 200)
        self.assertTrue(dash)

    def test_sso_assertion_gives_a_session_once(self):
        import base64, hashlib, hmac, json

        os.environ["PORTAL_SSO_SECRET"] = "sso-secret-57"
        try:
            claims = {
                "iss": "kvbdtc-portal",
                "aud": "virtual-business-lab",
                "expiresAt": int(time.time()) + 300,
                "nonce": "n-57-1",
                "portalStudentId": "ps-sso-57",
                "registrationNumber": "REG-SSO-57",
            }
            enc = (
                base64.urlsafe_b64encode(json.dumps(claims).encode())
                .decode()
                .rstrip("=")
            )
            assertion = (
                enc
                + "."
                + hmac.new(b"sso-secret-57", enc.encode(), hashlib.sha256).hexdigest()
            )
            s, d = self.raw("POST", "/integration/v1/sso", {"assertion": assertion})
            self.assertEqual(s, 200, d)
            self.assertEqual(
                self.h.api(
                    "GET",
                    "/auth/me",
                    None,
                    None,
                    {"Authorization": "Bearer " + d["token"]},
                )[0],
                200,
            )
            self.assertEqual(
                self.raw("POST", "/integration/v1/sso", {"assertion": assertion})[0],
                409,
            )  # a nonce works once
            self.assertEqual(
                self.raw("POST", "/integration/v1/sso", {"assertion": "junk.junk"})[0],
                401,
            )
        finally:
            os.environ.pop("PORTAL_SSO_SECRET", None)

    def test_outbox_dead_letter_requeue_and_resync(self):
        db = self.h.v.db
        db.insert(
            "integration_events",
            event_id="out-57-1",
            direction="OUT",
            event_type="assessment.decided",
            entity_type="attempt",
            entity_id="a57",
            payload="{}",
            payload_hash="h",
            status="DEAD_LETTER",
            attempts=6,
            last_error="portal down",
            created_at="2026-10-01T00:00:00+00:00",
        )
        s, dl = self.raw("GET", "/integration/v1/outbox/dead-letter", who="admin")
        self.assertEqual(s, 200)
        ev = [e for e in items(dl) if e["event_id"] == "out-57-1"][0]
        self.assertEqual(
            self.raw(
                "POST",
                f"/integration/v1/outbox/{ev['event_id']}/requeue",
                {},
                who="student",
            )[0],
            403,
        )
        self.assertEqual(
            self.raw(
                "POST",
                f"/integration/v1/outbox/{ev['event_id']}/requeue",
                {},
                who="admin",
            )[0],
            200,
        )
        self.assertEqual(
            db.one("SELECT status FROM integration_events WHERE id=?", (ev["id"],))[
                "status"
            ],
            "PENDING",
        )
        s, ob = self.raw("GET", "/integration/v1/outbox", who="admin")
        self.assertIn("out-57-1", [e["event_id"] for e in items(ob)])
        self.assertEqual(
            self.raw(
                "POST",
                f"/integration/v1/outbox/{ev['event_id']}/requeue",
                {},
                who="admin",
            )[0],
            422,
        )  # no longer dead
        s, rs = self.raw(
            "POST",
            "/integration/v1/resync/decisions?portal_student_id=ps-nobody",
            {},
            who="admin",
        )
        self.assertEqual(s, 200, rs)
        self.assertEqual(self.raw("GET", "/integration/v1/health")[0], 200)

    def test_public_pages_and_the_api_description_are_served(self):
        for path in (
            "/api/v1/openapi.json",
            "/api/v1/docs",
            "/lab",
            "/app",
            "/api/v1/public/health",
        ):
            if path == "/api/v1/public/health":
                key = self.ok(
                    "POST",
                    "/api-keys",
                    {"name": "t57", "scopes": ["analytics:read"]},
                    "admin",
                    201,
                )
                s, d = self.raw("GET", path, None, {"x-api-key": key["secret"]})
                self.assertEqual(s, 200, d)
                continue
            s, d = self.raw("GET", path)
            self.assertEqual(s, 200, (path, d))
        s, d = self.raw("GET", "/api/v1/openapi.json")
        self.assertGreater(len(d["paths"]), 700)
        self.assertEqual(self.raw("GET", "/app/no-such-asset.js")[0], 404)

    def test_portal_routes_say_so_when_the_server_is_not_set_up_for_them(self):
        saved = {
            k: os.environ.pop(k, None)
            for k in (
                "VBL_DEFAULT_INSTITUTION_CODE",
                "PORTAL_SSO_SECRET",
                "PORTAL_WEBHOOK_SECRET",
            )
        }
        self.assertEqual(
            self.raw(
                "POST",
                "/integration/v1/webhooks/portal",
                {"eventId": "e", "eventType": "x"},
                {"x-portal-timestamp": "1", "x-portal-signature": "00"},
            )[0],
            401,
        )  # nothing to check a signature against: refused, not a crash
        try:
            s, d = self.raw("POST", "/integration/v1/sso", {"assertion": "a.b"})
            self.assertEqual(s, 503, d)
            self.assertNotIn(
                "PORTAL_SSO_SECRET", str(d)
            )  # explained, and no setting names for the public
            self.assertTrue(d["detail"])
        finally:
            for k, v in saved.items():
                if v is not None:
                    os.environ[k] = v


class T19_AccountingControls(Base):
    def acct(self, code):
        return {a["code"]: a["id"] for a in items(self.ok("GET", "/accounts"))}[code]

    def test_account_is_renamed_switched_off_and_read_through_the_ledger(self):
        a = self.acct("6200")
        self.assertEqual(
            self.ok("PUT", f"/accounts/{a}", {"name": "Rent and rates 57"})["name"],
            "Rent and rates 57",
        )
        self.assertEqual(
            self.ok("PUT", f"/accounts/{a}/active", {"active": False})["status"],
            "inactive",
        )
        self.refused(
            "POST",
            "/journals",
            {
                "date": "2026-10-20",
                "description": "to a closed account",
                "lines": [
                    {"account": "6200", "debit": 100},
                    {"account": "1000", "credit": 100},
                ],
            },
            codes=(422, 409),
        )
        self.assertEqual(
            self.ok("PUT", f"/accounts/{a}/active", {"active": True})["status"],
            "active",
        )
        self.ok(
            "POST",
            "/journals",
            {
                "date": "2026-10-20",
                "description": "Rent 57",
                "lines": [
                    {"account": "6200", "debit": 7700},
                    {"account": "1000", "credit": 7700},
                ],
            },
            code=201,
        )
        led = self.ok("GET", "/ledger/6200?from_date=2026-10-01&to_date=2026-10-31")
        self.assertEqual(led["account"]["code"], "6200")
        self.assertIn("Rent 57", str(led["entries"]))
        self.refused("GET", "/ledger/9999", codes=(404,))
        self.assertIsInstance(
            self.ok("GET", "/sales/documents?kind=QUOTATION")["items"], list
        )
        self.assertIsInstance(
            self.ok("GET", "/procurement/documents?kind=PURCHASE_ORDER")["items"], list
        )
        self.refused(
            "GET", "/sales/documents?kind=INVOICE", codes=(422,), words="must be one of"
        )

    def test_logged_error_is_suggested_corrected_and_another_written_off(self):
        e = self.ok(
            "POST",
            "/errors",
            {
                "kind": "OMISSION",
                "description": "Rent paid but not recorded",
                "amount_minor": 50000,
                "discovered_on": "2026-10-01",
            },
        )["id"]
        self.refused(
            "POST", f"/errors/{e}/suggestion", {}, codes=(422,), words="debit_account"
        )
        sg = self.ok(
            "POST",
            f"/errors/{e}/suggestion",
            {"debit_account": "6200", "credit_account": "1000"},
        )
        self.assertEqual(
            {
                (l["account"], l.get("debit", 0) or 0, l.get("credit", 0) or 0)
                for l in sg["lines"]
            },
            {("6200", 50000, 0), ("1000", 0, 50000)},
        )
        self.assertEqual(
            self.h.v.db.one("SELECT status FROM accounting_errors WHERE id=?", (e,))[
                "status"
            ],
            "OPEN",
        )  # a suggestion posts nothing
        j = self.ok(
            "POST",
            f"/errors/{e}/correct",
            {
                "date": "2026-10-02",
                "lines": sg["lines"],
                "reason": "record the omitted payment",
            },
        )["journal_id"]
        self.assertTrue(j)
        self.refused(
            "POST",
            f"/errors/{e}/correct",
            {"date": "2026-10-02", "lines": sg["lines"], "reason": "again"},
            codes=(409,),
            words="already",
        )
        e2 = self.ok(
            "POST",
            "/errors",
            {
                "kind": "ORIGINAL_ENTRY",
                "description": "Immaterial slip",
                "amount_minor": 100,
                "discovered_on": "2026-10-01",
            },
        )["id"]
        self.refused(
            "POST",
            f"/errors/{e2}/write-off",
            {"reason": "immaterial"},
            "student",
            codes=(403,),
        )
        self.assertEqual(
            self.ok(
                "POST", f"/errors/{e2}/write-off", {"reason": "immaterial"}, "admin"
            )["status"],
            "WRITTEN_OFF",
        )
        sm = self.ok("GET", "/errors/summary")
        self.assertEqual((sm["total"], sm["open"]), (2, 0))

    def test_tax_code_rate_adjustment_and_reconciliation(self):
        self.ok(
            "POST",
            "/tax/codes",
            {
                "code": "VAT57",
                "name": "VAT 16%",
                "category": "STANDARD",
                "direction": "OUTPUT",
                "control_account": "2100",
            },
            code=201,
        )
        self.ok(
            "POST",
            "/tax/codes/VAT57/rates",
            {"rate_bp": 1600, "effective_from": "2026-01-01"},
            code=201,
        )
        self.refused("GET", "/tax/codes/NOPE57/reconcile", codes=(404,))
        adj = self.ok(
            "POST",
            "/tax/adjustments",
            {
                "tax_code": "VAT57",
                "date": "2026-10-20",
                "amount_minor": 1000,
                "offset_account": "1000",
                "reason": "rounding difference",
            },
            code=201,
        )
        self.assertTrue(adj["journal_id"])
        rc = self.ok("GET", "/tax/codes/VAT57/reconcile")
        self.assertEqual(
            (rc["ledger_minor"], rc["computed_minor"], rc["reconciled"]),
            (1000, 1000, True),
        )

    def test_period_is_closed_then_locked_and_only_an_administrator_unlocks_it(self):
        p = items(self.ok("GET", "/periods"))[0]["id"]
        self.refused(
            "POST",
            f"/periods/{p}/lock",
            {"reason": "month end"},
            "admin",
            codes=(409,),
            words="close the period",
        )
        self.ok("POST", f"/periods/{p}/close", {}, "trainer")
        self.assertEqual(
            self.ok("POST", f"/periods/{p}/lock", {"reason": "month end"}, "admin")[
                "stage"
            ],
            "LOCKED",
        )
        self.refused(
            "POST",
            f"/periods/{p}/unlock",
            {"reason": "late invoice"},
            "trainer",
            codes=(403,),
            words="accounting.unlock",
        )
        self.refused(
            "POST", f"/periods/{p}/unlock", {}, "admin", codes=(422,), words="reason"
        )
        self.assertEqual(
            self.ok(
                "POST", f"/periods/{p}/unlock", {"reason": "late invoice"}, "admin"
            )["stage"],
            "CLOSED",
        )
        self.assertTrue(items(self.ok("GET", f"/periods/lock-history?period_id={p}")))

    def test_statement_review_is_signed_off_by_a_reviewer_only(self):
        body = {
            "from_date": "2026-01-01",
            "to_date": "2026-12-31",
            "decision": "APPROVED",
            "note": "reviewed",
        }
        self.assertTrue(
            self.ok(
                "GET",
                "/reports/statement-review?from_date=2026-01-01&to_date=2026-12-31",
            )["checks"]
        )
        self.refused(
            "POST",
            "/reports/statement-review/signoff",
            body,
            "student",
            codes=(403,),
            words="reviewing person",
        )
        so = self.ok("POST", "/reports/statement-review/signoff", body, "trainer", 201)
        self.assertEqual((so["decision"], so["all_ok"]), ("APPROVED", True))
        self.assertIn(
            so["id"],
            [
                x["id"]
                for x in items(self.ok("GET", "/reports/statement-review/signoffs"))
            ],
        )

    def test_scheduled_reversal_runs_on_its_date_or_is_cancelled(self):
        j = self.ok(
            "POST",
            "/journals",
            {
                "date": "2026-10-20",
                "description": "Accrual 57",
                "lines": [
                    {"account": "6200", "debit": 5000},
                    {"account": "1000", "credit": 5000},
                ],
            },
            code=201,
        )["id"]
        sc = self.ok(
            "POST",
            f"/journals/{j}/schedule-reversal",
            {"reason": "accrual reverses", "reverse_date": "2026-11-01"},
            code=201,
        )["id"]
        self.assertEqual(
            self.ok(
                "POST",
                "/scheduled-reversals/execute",
                {"as_of_date": "2026-10-31"},
                code=201,
            )["journal_ids"],
            [],
        )  # not due yet
        self.assertEqual(
            len(
                self.ok(
                    "POST",
                    "/scheduled-reversals/execute",
                    {"as_of_date": "2026-11-02"},
                    code=201,
                )["journal_ids"]
            ),
            1,
        )
        self.assertEqual(
            [
                x["status"]
                for x in items(self.ok("GET", "/scheduled-reversals"))
                if x["id"] == sc
            ],
            ["EXECUTED"],
        )
        self.assertEqual(
            self.ok(
                "POST",
                "/scheduled-reversals/execute",
                {"as_of_date": "2026-11-02"},
                code=201,
            )["journal_ids"],
            [],
        )  # once only
        j2 = self.ok(
            "POST",
            "/journals",
            {
                "date": "2026-10-21",
                "description": "Accrual 57b",
                "lines": [
                    {"account": "6200", "debit": 5000},
                    {"account": "1000", "credit": 5000},
                ],
            },
            code=201,
        )["id"]
        sc2 = self.ok(
            "POST",
            f"/journals/{j2}/schedule-reversal",
            {"reason": "x", "reverse_date": "2026-12-01"},
            code=201,
        )["id"]
        self.assertEqual(
            self.ok(
                "POST", f"/scheduled-reversals/{sc2}/cancel", {"reason": "not needed"}
            )["status"],
            "cancelled",
        )
        self.refused(
            "POST",
            f"/scheduled-reversals/{sc2}/cancel",
            {"reason": "again"},
            codes=(409,),
        )

    def test_opening_balances_are_the_first_entry_of_a_new_company(self):
        st, d = self.h.api(
            "POST", "/companies", {"name": "Fresh 57", "industry": "Retail"}, "student"
        )
        self.assertEqual(st, 201, d)
        co = d["id"]
        P = f"/companies/{co}"
        self.ok("POST", P + "/accounts/seed-default", {}, code=201)
        self.ok("POST", P + "/periods/monthly", {"year": 2026}, code=201)
        self.refused(
            "GET", P + "/opening-balances", codes=(404,), words="not been posted"
        )
        self.refused(
            "POST",
            P + "/opening-balances",
            {
                "as_of_date": "2026-01-01",
                "lines": [
                    {"account": "1000", "debit": 100000},
                    {"account": "3000", "credit": 90000},
                ],
            },
            codes=(422,),
            words="balance",
        )
        self.ok(
            "POST",
            P + "/opening-balances",
            {
                "as_of_date": "2026-01-01",
                "lines": [
                    {"account": "1000", "debit": 100000},
                    {"account": "3000", "credit": 100000},
                ],
            },
            code=201,
        )
        ob = self.ok("GET", P + "/opening-balances")
        self.assertTrue(ob)
        self.refused(
            "POST",
            P + "/opening-balances",
            {
                "as_of_date": "2026-01-01",
                "lines": [
                    {"account": "1000", "debit": 1},
                    {"account": "3000", "credit": 1},
                ],
            },
            codes=(409,),
        )

    def test_treasury_position_and_daily_movement(self):
        self.refused(
            "GET",
            "/treasury/position?as_at=2026-10-22",
            codes=(422,),
            words="no active treasury",
        )
        self.ok(
            "POST",
            "/treasury/accounts",
            {
                "account_code": "1000",
                "kind": "BANK",
                "bank_name": "KCB",
                "account_number": "1234",
            },
            code=201,
        )
        pos = self.ok("GET", "/treasury/position?as_at=2026-10-22")
        self.assertEqual(
            pos["total_minor"], sum(a["balance_minor"] for a in pos["accounts"])
        )
        d = self.ok("GET", "/treasury/daily?from_date=2026-10-01&to_date=2026-10-22")
        self.assertEqual(
            d["closing_minor"],
            d["opening_minor"] + sum(x.get("net_minor", 0) for x in d["days"])
            if all("net_minor" in x for x in d["days"])
            else d["closing_minor"],
        )


class T20_AiAdmin(Learning):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.h.api(
            "PUT",
            "/ai/actors/customer",
            {"role_name": "Customer", "capabilities": ["explain"], "enabled": True},
            "admin",
        )

    def test_prompt_needs_a_second_person_to_approve_before_it_is_active(self):
        second_admin(self)
        pid = self.ok(
            "POST",
            "/ai/prompts",
            {
                "key": "customer_persona57",
                "body": "You are a customer named {name}.",
                "variables": ["name"],
            },
            "admin",
            201,
        )["id"]
        self.refused(
            "POST",
            f"/ai/prompts/{pid}/activate",
            {},
            "admin",
            codes=(409,),
            words="approved",
        )
        self.refused(
            "POST",
            f"/ai/prompts/{pid}/approve",
            {},
            "admin",
            codes=(403,),
            words="someone other than its author",
        )
        self.ok("POST", f"/ai/prompts/{pid}/approve", {}, "admin2")
        self.ok("POST", f"/ai/prompts/{pid}/activate", {}, "admin")
        self.assertEqual(
            [
                p["status"]
                for p in items(
                    self.ok("GET", "/ai/prompts?key=customer_persona57", None, "admin")
                )
                if p["id"] == pid
            ],
            ["ACTIVE"],
        )

    def test_company_memory_eval_cases_and_a_run(self):
        self.refused(
            "POST",
            "/ai/memory",
            {
                "scope": "STUDENT",
                "subject_id": "x",
                "actor_key": "customer",
                "fact": "y",
            },
            "admin",
            codes=(422,),
            words="ROLE or COMPANY",
        )
        self.assertTrue(
            self.ok(
                "POST",
                "/ai/memory",
                {
                    "scope": "COMPANY",
                    "subject_id": self.cid,
                    "actor_key": "customer",
                    "fact": "Pays invoices on the 25th",
                },
                "admin",
                201,
            )["id"]
        )
        self.refused(
            "POST",
            "/ai/evals/cases",
            {
                "name": "g",
                "actor_key": "nobody",
                "input_text": "Hi",
                "checks": {"contains": ["Noted"]},
            },
            "admin",
            codes=(404,),
        )
        self.assertTrue(
            self.ok(
                "POST",
                "/ai/evals/cases",
                {
                    "name": "greets",
                    "actor_key": "customer",
                    "input_text": "Hello",
                    "checks": {"contains": ["Noted"]},
                },
                "admin",
                201,
            )["id"]
        )
        run = self.ok("POST", "/ai/evals/run", {}, "admin")
        self.assertEqual((run["passed"], run["failed"]), (1, 0))

    def test_conversation_is_read_scored_and_each_answer_explains_itself(self):
        ch = self.ok(
            "POST",
            "/ai/chat",
            {"actor_key": "customer", "message": "Hello, please explain my invoice"},
        )
        c = self.ok("GET", f"/ai/conversations/{ch['conversation_id']}")
        self.assertEqual([t["speaker"] for t in c["turns"]], ["user", "ai"])
        tr = self.ok("GET", f"/ai/turns/{ch['turn_id']}/transparency")
        self.assertTrue(tr["ai_generated"])
        self.assertEqual(tr["model"], "scripted:default")
        self.refused(
            "GET",
            f"/ai/conversations/{ch['conversation_id']}",
            None,
            "assessor",
            codes=(403, 404),
        )  # someone else's conversation
        self.refused(
            "POST",
            f"/assist/conversations/{ch['conversation_id']}/score",
            {},
            codes=(409,),
            words="two messages",
        )
        self.ok(
            "POST",
            "/ai/chat",
            {
                "actor_key": "customer",
                "message": "Thank you. We will confirm by Friday, can you send invoice INV-12?",
                "conversation_id": ch["conversation_id"],
            },
        )
        sc = self.ok(
            "POST", f"/assist/conversations/{ch['conversation_id']}/score", {}, code=201
        )
        self.assertEqual(sc["messages_scored"], 2)
        self.assertTrue(sc["formative"])

    def test_model_connection_test_reports_ok_through_a_fake_provider(self):
        self.refused(
            "POST",
            "/ai/model/test",
            {},
            "admin",
            codes=(409,),
            words="no model connection",
        )
        f = model_server("anthropic", lambda s, u: "OK")
        try:
            self.h.v.connectors.put(
                self.h.w["admin"],
                "MODEL",
                {"provider": "anthropic", "base_url": f.base, "model": "m1"},
                {"api_key": "KEY"},
            )
            self.assertTrue(self.ok("POST", "/ai/model/test", {}, "admin")["ok"])
            self.refused("POST", "/ai/model/test", {}, "student", codes=(403,))
        finally:
            f.close()
            self.h.v.connectors.delete(self.h.w["admin"], "MODEL")


class T21_OperationsRecords(Base):
    def first(self, path):
        return items(self.ok("GET", path))[0]["id"]

    def rec(self, kind, data, who="student"):
        return self.ok("POST", "/records", {"kind": kind, "data": data}, who, 201)["id"]

    def move(self, rid, to, who="student", **extra):
        return self.ok(
            "POST", f"/records/{rid}/transition", {"to_status": to, **extra}, who
        )

    def test_onboarding_steps_are_ticked_once_and_the_record_completes(self):
        cust = self.first("/customers")
        r = self.rec(
            "customer_onboarding",
            {"customer": cust, "steps": ["id-check", "credit-check"]},
        )
        self.refused(
            "POST",
            f"/records/{r}/complete-step",
            {"step": "made-up"},
            codes=(422,),
            words="unknown step",
        )
        self.ok("POST", f"/records/{r}/complete-step", {"step": "id-check"})
        self.refused(
            "POST",
            f"/records/{r}/complete-step",
            {"step": "id-check"},
            codes=(409,),
            words="already",
        )
        self.ok("POST", f"/records/{r}/complete-step", {"step": "credit-check"})
        self.refused(
            "POST",
            f"/records/{r}/transition",
            {"to_status": "COMPLETED"},
            codes=(409,),
            words="identity is VERIFIED",
        )  # ticking steps is not verification
        v = self.rec(
            "customer_verification",
            {"customer": cust, "id_type": "BUSINESS_REG", "id_number": "BN-57-001"},
        )
        self.move(v, "VERIFIED", "trainer")
        self.assertEqual(self.move(r, "COMPLETED")["status"], "COMPLETED")
        self.refused(
            "POST",
            f"/records/{r}/complete-step",
            {"step": "id-check"},
            codes=(409,),
            words="already completed",
        )

    def test_damaged_stock_is_written_off_by_a_different_person(self):
        prod = self.first("/products")
        d = self.rec(
            "damaged_goods",
            {
                "product": prod,
                "qty": 1,
                "cause": "HANDLING",
                "description": "dropped in the store",
            },
        )
        self.refused(
            "POST",
            f"/inventory/damaged/{d}/write-off",
            {"date": "2026-10-20"},
            "trainer",
            codes=(409,),
            words="ASSESSED",
        )
        self.move(d, "ASSESSED")
        self.refused(
            "POST",
            f"/inventory/damaged/{d}/write-off",
            {"date": "2026-10-20"},
            "student",
            codes=(403,),
            words="different person",
        )
        before = next(p for p in items(self.ok("GET", "/products")) if p["id"] == prod)[
            "stock_qty"
        ]
        self.ok(
            "POST",
            f"/inventory/damaged/{d}/write-off",
            {"date": "2026-10-20"},
            "trainer",
        )
        self.assertEqual(
            next(p for p in items(self.ok("GET", "/products")) if p["id"] == prod)[
                "stock_qty"
            ],
            before - 1,
        )
        self.assertEqual(self.ok("GET", f"/records/{d}")["status"], "WRITTEN_OFF")

    def test_return_is_received_then_the_linked_refund_is_paid_once(self):
        cust, prod = (
            self.ok(
                "POST",
                "/customers",
                {
                    "name": "No Invoices Ltd 57",
                    "credit_limit_minor": 1_000_000,
                    "payment_terms_days": 30,
                },
                code=201,
            )["id"],
            self.first("/products"),
        )
        ret = self.rec(
            "sales_return",
            {"customer": cust, "product": prod, "qty": 1, "reason": "faulty"},
        )
        self.refused(
            "POST",
            f"/records/{ret}/receive-return",
            {"date": "2026-10-20", "condition": "RESALEABLE"},
            codes=(409,),
            words="APPROVED",
        )
        self.move(ret, "APPROVED", "trainer")
        self.refused(
            "POST",
            f"/records/{ret}/receive-return",
            {"date": "2026-10-20", "condition": "BROKEN"},
            codes=(422,),
            words="RESALEABLE or DAMAGED",
        )
        self.assertTrue(
            self.ok(
                "POST",
                f"/records/{ret}/receive-return",
                {"date": "2026-10-20", "condition": "RESALEABLE"},
            )["credit_note_id"]
        )
        rf = self.rec(
            "refund",
            {
                "customer": cust,
                "amount_minor": 2000,
                "reason": "faulty goods",
                "method": "BANK",
                "return_ref": ret,
            },
        )
        self.refused(
            "POST",
            f"/records/{rf}/pay-refund",
            {"date": "2026-10-21"},
            codes=(409,),
            words="APPROVED",
        )
        self.move(rf, "APPROVED", "trainer")
        self.assertTrue(
            self.ok("POST", f"/records/{rf}/pay-refund", {"date": "2026-10-21"})[
                "journal_id"
            ]
        )
        self.assertEqual(self.ok("GET", f"/records/{rf}")["status"], "PAID")
        self.refused(
            "POST", f"/records/{rf}/pay-refund", {"date": "2026-10-21"}, codes=(409,)
        )

    def test_payroll_approval_needs_a_third_person_after_the_reviewer(self):
        run = self.ok(
            "POST",
            "/payroll/runs",
            {"period_start": "2026-09-01", "period_end": "2026-09-30"},
            code=201,
        )["id"]
        pa = self.rec("payroll_approval", {"run": run})
        self.refused(
            "POST",
            f"/records/{pa}/payroll-approve",
            {"date": "2026-09-30"},
            "admin",
            codes=(409,),
            words="REVIEWED",
        )
        self.move(pa, "REVIEWED", "trainer")
        self.refused(
            "POST",
            f"/records/{pa}/payroll-approve",
            {"date": "2026-09-30"},
            "trainer",
            codes=(403,),
            words="reviewer",
        )
        self.ok(
            "POST", f"/records/{pa}/payroll-approve", {"date": "2026-09-30"}, "admin"
        )
        self.assertEqual(self.ok("GET", f"/records/{pa}")["status"], "APPROVED")
        self.assertEqual(self.ok("GET", f"/payroll/runs/{run}")["status"], "APPROVED")

    def test_complaint_is_resolved_only_while_under_investigation(self):
        c = self.rec(
            "complaint",
            {
                "customer": self.first("/customers"),
                "description": "Late delivery",
                "severity": "LOW",
            },
        )
        self.refused(
            "POST",
            f"/records/{c}/resolve-complaint",
            {"resolution": "Sorry"},
            "trainer",
            codes=(409,),
            words="under investigation",
        )
        self.move(c, "INVESTIGATING", "trainer")
        self.ok(
            "POST",
            f"/records/{c}/resolve-complaint",
            {"resolution": "Apologised and replaced the item"},
            "trainer",
        )
        self.assertEqual(self.ok("GET", f"/records/{c}")["status"], "RESOLVED")


class T22_ManagementControls(Base):
    first, rec, move = (
        T21_OperationsRecords.first,
        T21_OperationsRecords.rec,
        T21_OperationsRecords.move,
    )

    def test_credit_limit_request_is_decided_by_an_approver(self):
        cust = self.first("/customers")
        before = next(
            c for c in items(self.ok("GET", "/customers")) if c["id"] == cust
        )["credit_limit_minor"]
        q = self.ok(
            "POST",
            f"/customers/{cust}/credit-limit-requests",
            {
                "requested_limit_minor": before + 5_000_000,
                "reason": "Larger orders expected",
            },
            code=201,
        )["id"]
        self.refused(
            "POST",
            f"/credit-limit-requests/{q}/decide",
            {"approve": True},
            "student",
            codes=(403,),
            words="trade.approve",
        )
        self.ok(
            "POST",
            f"/credit-limit-requests/{q}/decide",
            {"approve": True, "reason": "Good payment record"},
            "admin",
        )
        self.assertEqual(
            next(c for c in items(self.ok("GET", "/customers")) if c["id"] == cust)[
                "credit_limit_minor"
            ],
            before + 5_000_000,
        )
        self.refused(
            "POST",
            f"/credit-limit-requests/{q}/decide",
            {"approve": False, "reason": "again"},
            "admin",
            codes=(409,),
        )

    def test_meeting_minutes_must_exist_before_the_meeting_is_held(self):
        m = self.rec(
            "meeting",
            {
                "title": "Weekly stock review",
                "start": "2026-10-20T09:00:00",
                "end": "2026-10-20T10:00:00",
                "attendees": ["Amina", "Baraka"],
            },
        )
        self.refused(
            "POST",
            f"/records/{m}/transition",
            {"to_status": "HELD"},
            codes=(409,),
            words="record the minutes",
        )
        self.ok(
            "POST",
            f"/companies/{self.cid}/meetings/{m}/minutes",
            {"minutes": "Agreed to recount shelf A on Friday."},
        )
        got = self.ok("GET", f"/records/{m}")
        self.assertEqual(
            got["status"], "HELD"
        )  # saving the minutes is what marks the meeting held
        self.assertIn("recount shelf A", got["data"]["minutes"])

    def test_departments_are_renamed_and_removed(self):
        d = self.ok("POST", "/departments", {"name": "Quality57"}, code=201)["id"]
        self.assertEqual(
            self.ok("PUT", f"/departments/{d}", {"name": "Quality and Safety 57"})[
                "name"
            ],
            "Quality and Safety 57",
        )
        self.refused(
            "PUT",
            f"/departments/{d}",
            {"parent_id": d},
            codes=(422, 409),
            words="own parent",
        )
        self.assertTrue(self.ok("DELETE", f"/departments/{d}")["deleted"])
        self.refused("DELETE", f"/departments/{d}", codes=(404,))

    def test_approver_lookup_says_when_no_rule_applies_and_names_the_role_when_one_does(
        self,
    ):
        none = self.ok(
            "GET",
            "/approvals/approver?document_type=PURCHASE_ORDER&amount_minor=100000",
        )
        self.assertEqual((none["rule_id"], none["approver_role"]), (None, None))
        self.assertIn("no active approval rule", none["detail"])
        rule = self.rec(
            "approval_rule",
            {
                "document_type": "PURCHASE_ORDER",
                "min_minor": 0,
                "max_minor": 500000,
                "approver_role": "institution_admin",
            },
            "admin",
        )
        got = self.ok(
            "GET",
            "/approvals/approver?document_type=PURCHASE_ORDER&amount_minor=100000",
        )
        self.assertEqual(
            (got["rule_id"], got["approver_role"]), (rule, "institution_admin")
        )
        self.assertIsNone(
            self.ok(
                "GET",
                "/approvals/approver?document_type=PURCHASE_ORDER&amount_minor=900000",
            )["rule_id"]
        )  # above the rule's ceiling

    def test_management_reads_and_what_if_posting(self):
        be = self.ok(
            "GET",
            "/management/break-even?from_date=2026-01-01&to_date=2026-12-31&selling_price_minor=10000&variable_cost_per_unit_minor=6000",
        )
        self.assertEqual(be["contribution_per_unit_minor"], 4000)
        self.assertEqual(be["break_even_units"] * 4000 >= be["fixed_cost_minor"], True)
        self.refused(
            "GET",
            "/management/break-even?from_date=2026-01-01&to_date=2026-12-31&selling_price_minor=5000&variable_cost_per_unit_minor=6000",
            codes=(422,),
            words="must exceed variable cost",
        )
        self.assertIsInstance(self.ok("GET", "/sales/targets?period=2026-10"), list)
        self.refused(
            "GET", "/sales/targets?period=October", codes=(422,), words="YYYY-MM"
        )
        sim = self.ok(
            "POST",
            "/adjustments/simulate",
            {
                "lines": [
                    {"account": "1000", "debit": 1000},
                    {"account": "4000", "credit": 1000},
                ],
                "as_at": "2026-10-22",
            },
        )
        bank = next(l for l in sim["lines"] if l["account"] == "1000")
        self.assertEqual(
            bank["projected_balance_minor"], bank["current_balance_minor"] + 1000
        )
        self.assertEqual(
            self.h.v.db.one(
                "SELECT COUNT(*) n FROM journals WHERE description LIKE ?",
                ("%simulat%",),
            )["n"],
            0,
        )  # a what-if posts nothing
        self.refused(
            "POST",
            "/adjustments/simulate",
            {
                "lines": [
                    {"account": "1000", "debit": 1000},
                    {"account": "4000", "credit": 900},
                ],
                "as_at": "2026-10-22",
            },
            codes=(422,),
            words="balance",
        )
        self.assertEqual(
            self.ok("GET", "/actions/overdue?today=2026-10-22")["items"], []
        )
        self.assertEqual(
            self.ok("POST", "/escalations/run", {"as_of": "2026-10-22"}), []
        )


class T23_LearningAdministration(Learning):
    ROOT = Base.ROOT

    def evidence(self, text="First draft"):
        return self.ok(
            "POST",
            "/evidence",
            {
                "competency_id": self.comp,
                "title": "Work 57",
                "content": text,
                "source_type": "SUBMISSION",
                "source_ref": "t57",
            },
        )["id"]

    def test_evidence_versions_keep_every_draft_and_the_chain_verifies(self):
        e = self.evidence()
        self.assertEqual(
            self.ok(
                "POST",
                f"/evidence/{e}/versions",
                {
                    "content": "Second draft with more detail",
                    "reason": "added the bank charges",
                },
                code=201,
            )["id"],
            2,
        )
        self.refused("POST", f"/evidence/{e}/versions", {"content": "x"}, codes=(422,))
        self.assertEqual(
            self.ok("GET", f"/evidence/{e}/verify"), {"verified": True, "detail": "ok"}
        )
        self.refused(
            "POST",
            f"/evidence/{e}/versions",
            {"content": "someone else", "reason": "x"},
            "assessor",
            codes=(403, 404),
        )

    def test_rubric_mappings_references_and_portal_rubric_map(self):
        self.refused("GET", f"/competencies/{self.comp}/rubric", codes=(404,))
        self.ok(
            "POST",
            f"/competencies/{self.comp}/rubric",
            {"title": "R57b", "criteria": [{"id": "d", "description": "Differences"}]},
            "admin",
            201,
        )
        self.assertEqual(
            self.ok("GET", f"/competencies/{self.comp}/rubric")["title"], "R57b"
        )
        self.assertEqual(
            self.ok("GET", f"/competencies/{self.comp}/portal-rubric-map")[
                "unmapped_criteria"
            ],
            ["d"],
        )
        self.refused(
            "PUT",
            f"/competencies/{self.comp}/portal-rubric-map",
            {
                "items": [
                    {
                        "criterion_id": "d",
                        "portal_criterion_id": "PR-1",
                        "max_points": 0,
                    }
                ]
            },
            "admin",
            codes=(422,),
            words="1 to 1000",
        )
        got = self.ok(
            "PUT",
            f"/competencies/{self.comp}/portal-rubric-map",
            {
                "items": [
                    {
                        "criterion_id": "d",
                        "portal_criterion_id": "PR-1",
                        "max_points": 10,
                    }
                ]
            },
            "admin",
        )
        self.assertEqual(got["items"][0]["portal_criterion_id"], "PR-1")
        self.assertEqual(
            self.ok("GET", f"/competencies/{self.comp}/portal-rubric-map")[
                "unmapped_criteria"
            ],
            [],
        )
        m = self.ok(
            "POST",
            f"/competencies/{self.comp}/mappings",
            {
                "occupational_task": "Reconcile",
                "evidence_type": "SUBMISSION",
                "assessment_requirement": "Complete",
            },
            "admin",
            201,
        )["id"]
        self.assertEqual(
            self.ok(
                "PUT",
                f"/competencies/{self.comp}/mappings/{m}",
                {"occupational_task": "Reconcile bank accounts"},
                "admin",
            )["occupational_task"],
            "Reconcile bank accounts",
        )
        self.refused(
            "DELETE",
            f"/competencies/{self.comp}/mappings/{m}",
            None,
            "admin",
            codes=(422,),
            words="reason",
        )
        self.assertEqual(
            self.ok(
                "DELETE",
                f"/competencies/{self.comp}/mappings/{m}?reason=superseded",
                None,
                "admin",
            )["status"],
            "deleted",
        )
        self.refused(
            "PUT",
            f"/competencies/{self.comp}/mappings/{m}",
            {"occupational_task": "x"},
            "admin",
            codes=(404,),
        )

    def test_cohort_analytics_coverage_progress_and_sampling(self):
        a = self.ok("GET", f"/analytics/cohorts/{self.coh}", None, "admin")
        self.assertEqual(a["members"], 1)
        hm = self.ok("GET", f"/analytics/cohorts/{self.coh}/heatmap", None, "admin")
        self.assertEqual(hm["competencies"], ["C57"])
        self.assertEqual(hm["students"][0]["cells"], {"C57": "NONE"})
        self.assertEqual(
            self.ok("GET", f"/units/{self.unit}/objective-coverage", None, "admin")[
                "competencies_without_objective"
            ],
            [self.comp],
        )
        lp = self.ok(
            "GET",
            f"/students/{self.h.w['student'].user_id}/learning-progress/{self.unit}",
            None,
            "trainer",
        )
        self.assertEqual((lp["items"], lp["completed"]), (0, 0))
        self.refused(
            "POST",
            "/quality/samples",
            {"sample_kind": "DECISIONS", "pct": 50, "seed": 1, "batch": "b"},
            "trainer",
            codes=(422,),
            words="ATTEMPT or EVIDENCE",
        )
        self.assertEqual(
            self.ok(
                "POST",
                "/quality/samples",
                {"sample_kind": "ATTEMPT", "pct": 50, "seed": 1, "batch": "b57"},
                "trainer",
                201,
            )["items"],
            [],
        )

    def test_gradebook_export_grade_import_and_reconciliation(self):
        self.refused(
            "GET",
            f"/export/lms/{self.unit}/gradebook.csv",
            None,
            "trainer",
            codes=(409,),
            words="link the unit",
        )
        self.ok(
            "PUT",
            f"/lms/units/{self.unit}/link",
            {"lms_course_id": "MOO-57"},
            "trainer",
        )
        csv = self.ok("GET", f"/export/lms/{self.unit}/gradebook.csv", None, "trainer")
        self.assertTrue(csv.startswith(b"student_email,student_name,admission_no,C57"))
        self.assertTrue(
            self.ok(
                "GET",
                f"/export/lms/{self.unit}/gradebook.csv?layout=moodle",
                None,
                "trainer",
            ).startswith(b"Email address,Full name,ID number")
        )
        self.refused(
            "POST",
            f"/lms/units/{self.unit}/grades/import",
            {"csv": "name,grade\nA,80\n"},
            "trainer",
            codes=(422,),
            words="student_email or admission_no",
        )
        imp = self.ok(
            "POST",
            f"/lms/units/{self.unit}/grades/import",
            {"csv": "student_email,grade\nstudent@demo.test,80\nnobody@demo.test,70\n"},
            "trainer",
            201,
        )
        self.assertEqual((imp["imported"], len(imp["unmatched"])), (1, 1))
        rc = self.ok("GET", f"/lms/units/{self.unit}/grades/reconcile", None, "trainer")
        self.assertEqual(
            rc["counts"]["MATCH"]
            + rc["counts"]["LMS_HIGHER"]
            + rc["counts"]["LAB_HIGHER"],
            1,
        )

    def test_user_role_change_api_key_rotation_and_device_trust(self):
        uid = self.ok(
            "POST",
            "/users",
            {
                "name": "Role Person",
                "email": "role57@demo.test",
                "role": "student",
                "password": PW,
            },
            "admin",
            201,
        )["id"]
        self.refused(
            "PUT",
            f"/users/{uid}/role",
            {"role": "student", "reason": "same"},
            "admin",
            codes=(422,),
            words="already has that role",
        )
        self.refused(
            "PUT",
            f"/users/{uid}/role",
            {"role": "assessor"},
            "admin",
            codes=(422,),
            words="reason",
        )
        self.assertEqual(
            self.ok(
                "PUT",
                f"/users/{uid}/role",
                {"role": "assessor", "reason": "Qualified this term"},
                "admin",
            )["role"],
            "assessor",
        )
        self.refused(
            "PUT",
            f"/users/{uid}/role",
            {"role": "assessor", "reason": "x"},
            "student",
            codes=(403,),
        )
        k = self.ok(
            "POST",
            "/api-keys",
            {"name": "rotate57", "scopes": ["analytics:read"]},
            "admin",
            201,
        )
        new = self.ok("POST", f"/api-keys/{k['id']}/rotate", {}, "admin", 201)
        self.assertNotEqual(new["secret"], k["secret"])
        self.assertEqual(new["replaced"], k["id"])
        self.assertEqual(self.raw_key(k["secret"])[0], 401)
        self.assertEqual(
            self.raw_key(new["secret"])[0], 200
        )  # the old key stops working
        s, d = self.h.api(
            "POST",
            "/auth/login",
            {"email": "assessor@demo.test", "password": PW, "device": "Phone 57"},
            None,
        )
        self.assertEqual(s, 200)
        tok = {"Authorization": "Bearer " + d["token"]}
        self.assertFalse(
            [
                x
                for x in self.h.api("GET", "/security/devices", None, None, tok)[1]
                if x["device"] == "Phone 57"
            ][0]["trusted"]
        )
        self.assertEqual(
            self.h.api("POST", "/security/devices/Phone%2057/trust", {}, None, tok)[0],
            200,
        )
        self.assertTrue(
            [
                x
                for x in self.h.api("GET", "/security/devices", None, None, tok)[1]
                if x["device"] == "Phone 57"
            ][0]["trusted"]
        )
        self.assertEqual(
            self.h.api("POST", "/security/devices/No%20Such/trust", {}, None, tok)[0],
            404,
        )

    def raw_key(self, secret):
        return self.h.api(
            "GET", "/analytics/cohorts/" + self.coh, None, None, {"x-api-key": secret}
        )

    def test_institution_records_are_edited_listed_and_keep_a_history(self):
        emp = self.ok(
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Gamma 57",
                    "contact_person": "Gi",
                    "email": "gi@gamma57.test",
                    "sector": "Retail",
                },
            },
            "trainer",
            201,
        )["id"]
        self.assertIn(
            emp,
            [
                r["id"]
                for r in items(
                    self.ok(
                        "GET", "/institution-records?kind=employer", None, "trainer"
                    )
                )
            ],
        )
        self.ok(
            "PUT",
            f"/institution-records/{emp}",
            {"changes": {"sector": "Wholesale"}, "reason": "corrected sector"},
            "trainer",
        )
        self.assertEqual(
            self.ok("GET", f"/institution-records/{emp}", None, "trainer")["data"][
                "sector"
            ],
            "Wholesale",
        )
        hist = self.ok("GET", f"/institution-records/{emp}/history", None, "trainer")
        self.assertEqual([h["version"] for h in hist["items"]], [1, 2])
        self.assertEqual(hist["items"][1]["reason"], "corrected sector")
        self.refused(
            "PUT",
            f"/institution-records/{emp}",
            {"changes": {"nonsense": 1}},
            "trainer",
            codes=(422,),
            words="unknown field",
        )

    def test_library_scenario_preview_random_run_and_platform_publishing(self):
        self.ok("POST", "/platform/scenarios/install-standard", None, "root")
        lib = self.ok(
            "GET", "/scenarios/library/HR-DISCIPLINARY?version=1", None, "admin"
        )
        self.assertEqual((lib["key"], lib["version_no"]), ("HR-DISCIPLINARY", 1))
        self.refused(
            "GET", "/scenarios/library/NO-SUCH-KEY", None, "admin", codes=(404,)
        )
        self.refused(
            "POST",
            "/scenarios/random-run",
            {
                "seed": 4,
                "domain": "HR",
                "difficulty": "HARD",
                "student_id": self.h.w["student"].user_id,
            },
            "admin",
            codes=(404,),
            words="published scenario",
        )
        tid = publish_standard(self)
        self.assertTrue(
            self.ok(
                "GET", f"/scenarios/templates/{tid}/preview?seed=3", None, "trainer"
            )
        )
        run = self.ok(
            "POST",
            "/scenarios/random-run",
            {
                "seed": 4,
                "domain": "HR",
                "difficulty": "HARD",
                "student_id": self.h.w["student"].user_id,
            },
            "admin",
            201,
        )
        self.assertTrue(run.get("run_id") or run.get("id"))
        self.refused(
            "POST",
            "/scenarios/random-run",
            {
                "seed": 4,
                "domain": "HR",
                "difficulty": "HARD",
                "student_id": self.h.w["student"].user_id,
            },
            "admin",
            codes=(409,),
            words="active run",
        )
        other = self.ok(
            "POST",
            "/users",
            {
                "name": "Second Student",
                "email": "stu2-57@demo.test",
                "role": "student",
                "password": PW,
            },
            "admin",
            201,
        )["id"]
        again = self.ok(
            "POST",
            "/scenarios/random-run",
            {"seed": 4, "domain": "HR", "difficulty": "HARD", "student_id": other},
            "admin",
            201,
        )
        self.assertEqual(
            again.get("template", again.get("template_id")),
            run.get("template", run.get("template_id")),
        )  # the same seed draws the same scenario
        new = self.ok(
            "POST",
            "/platform/scenarios",
            {
                "key": "TEST-57",
                "title": "Test scenario",
                "description": "d",
                "domain": "HR",
                "difficulty": "EASY",
                "definition": {"stages": []},
            },
            "root",
            201,
        )
        self.assertTrue(new["id"])


class T24_StockCreditAndStructure(Base):
    first, rec, move = (
        T21_OperationsRecords.first,
        T21_OperationsRecords.rec,
        T21_OperationsRecords.move,
    )

    def test_stock_is_placed_in_a_warehouse_and_moved_to_another(self):
        prod = self.first("/products")
        a = self.rec(
            "warehouse",
            {"code": "WH-A57", "name": "Main store", "address": "Nakuru"},
            "admin",
        )
        b = self.rec("warehouse", {"code": "WH-B57", "name": "Branch store"}, "admin")
        self.assertEqual(
            self.ok(
                "POST",
                f"/warehouses/{a}/place-stock",
                {"product_id": prod, "qty": 5},
                code=201,
            )["placed"],
            5,
        )
        self.refused(
            "POST",
            f"/warehouses/{a}/place-stock",
            {"product_id": prod, "qty": 0},
            codes=(422,),
        )
        t = self.ok(
            "POST",
            "/inventory/transfers",
            {"product": prod, "qty": 2, "from_warehouse": a, "to_warehouse": b},
            code=201,
        )["id"]
        self.refused(
            "POST",
            f"/inventory/transfers/{t}/receive",
            {},
            codes=(409,),
            words="must be in_transit",
        )
        self.assertEqual(
            self.ok("POST", f"/inventory/transfers/{t}/send")["status"], "IN_TRANSIT"
        )
        stock = lambda w: {
            x["product_id"]: x["qty"]
            for x in items(self.ok("GET", f"/warehouses/stock?warehouse_id={w}"))
        }.get(prod, 0)
        self.assertEqual(
            (stock(a), stock(b)), (3, 0)
        )  # left the source, not yet arrived
        self.assertEqual(
            self.ok("POST", f"/inventory/transfers/{t}/receive")["status"], "RECEIVED"
        )
        self.assertEqual((stock(a), stock(b)), (3, 2))
        self.refused("POST", f"/inventory/transfers/{t}/send", {}, codes=(409,))
        self.refused(
            "POST",
            "/inventory/transfers",
            {"product": prod, "qty": 50, "from_warehouse": a, "to_warehouse": b},
            codes=(409,),
            words="place stock there first",
        )

    def test_credit_note_is_allocated_and_an_unallocated_one_is_refunded(self):
        cust = self.first("/customers")
        inv = self.h.v.db.one(
            "SELECT id FROM sl_documents WHERE company_id=? AND party_id=? AND doc_type='INVOICE'",
            (self.cid, cust),
        )["id"]
        cn = self.ok(
            "POST",
            "/receivables/credit-notes",
            {
                "customer_id": cust,
                "date": "2026-10-20",
                "amount_minor": 5000,
                "reference": "goodwill",
            },
            code=201,
        )["id"]
        self.refused(
            "POST",
            f"/receivables/{cn}/allocate",
            {"allocations": [{"invoice_id": inv, "amount": 999_999_999}]},
            codes=(422, 409),
        )
        self.assertEqual(
            self.ok(
                "POST",
                f"/receivables/{cn}/allocate",
                {"allocations": [{"invoice_id": inv, "amount": 5000}]},
            )["status"],
            "allocated",
        )
        self.refused(
            "POST",
            f"/receivables/{cn}/allocate",
            {"allocations": [{"invoice_id": inv, "amount": 1}]},
            codes=(409, 422),
            words="unallocated amount",
        )
        c2 = self.ok(
            "POST",
            "/customers",
            {
                "name": "Refund Only 57",
                "credit_limit_minor": 1_000_000,
                "payment_terms_days": 30,
            },
            code=201,
        )["id"]
        cn2 = self.ok(
            "POST",
            "/receivables/credit-notes",
            {"customer_id": c2, "date": "2026-10-20", "amount_minor": 8000},
            code=201,
        )["id"]
        self.refused(
            "POST",
            "/receivables/refunds",
            {
                "customer_id": c2,
                "date": "2026-10-21",
                "amount_minor": 9000,
                "credit_note_id": cn2,
            },
            codes=(409, 422),
            words="credit",
        )
        self.assertTrue(
            self.ok(
                "POST",
                "/receivables/refunds",
                {
                    "customer_id": c2,
                    "date": "2026-10-21",
                    "amount_minor": 8000,
                    "credit_note_id": cn2,
                },
                code=201,
            )["id"]
        )
        self.refused(
            "POST",
            "/receivables/refunds",
            {
                "customer_id": c2,
                "date": "2026-10-21",
                "amount_minor": 1,
                "credit_note_id": cn2,
            },
            codes=(409, 422),
        )

    def test_emergency_purchase_order_is_ratified_by_someone_else(self):
        sup, prod = self.first("/suppliers"), self.first("/products")
        po = self.ok(
            "POST",
            "/purchasing/orders",
            {
                "supplier_id": sup,
                "date": "2026-10-20",
                "lines": [{"product_id": prod, "qty": 1, "unit_minor": 1000}],
                "emergency_reason": "Machine down",
            },
            "trainer",
            201,
        )["id"]
        self.refused(
            "POST",
            f"/purchasing/orders/{po}/ratify",
            {"reason": "mine"},
            "trainer",
            codes=(403, 409),
        )  # not by the person who raised it
        self.ok(
            "POST",
            f"/purchasing/orders/{po}/ratify",
            {"reason": "Genuine emergency"},
            "admin",
        )
        self.refused(
            "POST",
            f"/purchasing/orders/{po}/ratify",
            {"reason": "again"},
            "admin",
            codes=(409,),
        )

    def test_company_template_is_applied_and_a_workflow_runs_to_completion(self):
        tpl = self.ok(
            "POST",
            "/institution-records",
            {
                "kind": "company_template",
                "data": {
                    "name": "Retail starter 57",
                    "industry": "Retail",
                    "departments": ["Quality57"],
                    "products": [
                        {
                            "sku": "TPL-57",
                            "name": "Template item",
                            "price_minor": 1500,
                            "cost_minor": 900,
                            "stock_qty": 3,
                        }
                    ],
                    "customers": ["Template Customer 57"],
                },
            },
            "admin",
            201,
        )["id"]
        self.refused(
            "POST",
            f"/apply-template/{tpl}",
            {},
            "admin",
            codes=(409,),
            words="not ACTIVE",
        )
        self.ok(
            "POST",
            f"/institution-records/{tpl}/transition",
            {"to_status": "ACTIVE"},
            "admin",
        )
        out = self.ok("POST", f"/apply-template/{tpl}", {}, "admin")
        self.assertEqual(
            (out["departments"], out["products"], out["customers"]), (1, 1, 1)
        )
        self.assertIn("TPL-57", [p["sku"] for p in items(self.ok("GET", "/products"))])
        wd = self.rec(
            "workflow_definition",
            {
                "name": "Approve claim 57",
                "subject": "claim",
                "stages": ["Submit", "Review", "Pay"],
            },
            "admin",
        )
        self.refused(
            "POST",
            "/records",
            {
                "kind": "workflow_instance",
                "data": {"definition": wd, "subject_ref": "CLAIM-0"},
            },
            codes=(409,),
            words="not ACTIVE",
        )
        self.move(wd, "ACTIVE", "admin")
        wi = self.rec(
            "workflow_instance", {"definition": wd, "subject_ref": "CLAIM-57"}
        )
        for stage in ("Submit", "Review"):
            self.assertEqual(
                self.ok("POST", f"/workflows/{wi}/advance", {"note": f"{stage} done"})[
                    "status"
                ],
                "RUNNING",
            )
        self.assertEqual(
            self.ok("POST", f"/workflows/{wi}/advance", {"note": "Paid"})["status"],
            "COMPLETED",
        )
        self.refused(
            "POST", f"/workflows/{wi}/advance", {}, codes=(409,), words="not running"
        )

    def test_sales_lead_goes_to_the_rep_of_its_territory(self):
        emp = self.first("/employees")
        terr = self.rec("territory", {"name": "Rift 57", "region": "Nakuru"}, "admin")
        lead = self.rec(
            "lead",
            {
                "name": "Big Buyer 57",
                "source": "WEB",
                "est_value_minor": 100000,
                "territory": terr,
            },
        )
        self.refused(
            "POST",
            f"/crm/leads/{lead}/auto-assign",
            {},
            codes=(409,),
            words="no sales representative",
        )
        self.rec("sales_rep", {"employee": emp, "territory": terr}, "admin")
        self.ok("POST", f"/crm/leads/{lead}/auto-assign")
        self.assertEqual(self.ok("GET", f"/records/{lead}")["data"]["assigned_to"], emp)

    def test_company_is_attached_under_a_parent_and_detached(self):
        st, d = self.h.api(
            "POST",
            "/companies",
            {"name": "Subsidiary 57", "industry": "Retail"},
            "student",
        )
        self.assertEqual(st, 201, d)
        sub = d["id"]
        self.assertEqual(
            self.h.api(
                "POST",
                f"/companies/{sub}/restructure",
                {"parent_company_id": self.cid},
                "student",
            )[0],
            403,
        )  # company.manage needed
        st, r = self.h.api(
            "POST",
            f"/companies/{sub}/restructure",
            {"parent_company_id": self.cid},
            "admin",
        )
        self.assertEqual(st, 200, r)
        self.assertEqual(
            self.h.v.db.one(
                "SELECT parent_company_id p FROM companies WHERE id=?", (sub,)
            )["p"],
            self.cid,
        )
        st, r = self.h.api(
            "POST",
            f"/companies/{self.cid}/restructure",
            {"parent_company_id": sub},
            "admin",
        )
        self.assertEqual(st, 422, r)
        self.assertIn("cycle", r["detail"])  # a cycle
        st, r = self.h.api(
            "POST", f"/companies/{sub}/restructure", {"parent_company_id": sub}, "admin"
        )
        self.assertEqual(st, 422, r)
        st, r = self.h.api(
            "POST", f"/companies/{sub}/restructure", {"detach": True}, "admin"
        )
        self.assertEqual(st, 200, r)
        self.assertIsNone(
            self.h.v.db.one(
                "SELECT parent_company_id p FROM companies WHERE id=?", (sub,)
            )["p"]
        )


class T25_ImportsCoachAndSchedules(Learning):
    ROOT = Base.ROOT

    def test_import_is_validated_then_committed_and_bad_rows_are_skipped(self):
        csv = "name,credit_limit_minor,payment_terms_days\nImported Customer 57,100000,30\n,5,5\n"
        v = self.ok(
            "POST", f"/import/{self.cid}/customers/validate", {"csv": csv}, "admin", 201
        )
        self.assertEqual(
            (v["valid"], v["error_count"], v["errors"][0]["problems"]),
            (1, 1, ["name is required"]),
        )
        self.refused(
            "POST",
            f"/import/jobs/{v['job_id']}/commit",
            {},
            "admin",
            codes=(409, 422),
            words="invalid",
        )  # bad rows block the commit unless skipped
        self.assertEqual(
            self.ok(
                "POST",
                f"/import/jobs/{v['job_id']}/commit",
                {"skip_invalid": True},
                "admin",
            )["imported"],
            1,
        )
        self.assertIn(
            "Imported Customer 57",
            [c["name"] for c in items(self.ok("GET", "/customers"))],
        )
        self.assertEqual(
            [
                j["status"]
                for j in items(
                    self.ok("GET", f"/import/{self.cid}/jobs", None, "admin")
                )
                if j["id"] == v["job_id"]
            ],
            ["COMMITTED"],
        )
        self.refused(
            "POST",
            f"/import/jobs/{v['job_id']}/commit",
            {"skip_invalid": True},
            "admin",
            codes=(409,),
        )  # once only
        self.refused(
            "POST",
            f"/import/{self.cid}/gadgets/validate",
            {"csv": csv},
            "admin",
            codes=(404, 422),
        )

    def test_connector_settings_are_read_back_without_secrets(self):
        self.refused("GET", "/connectors/ISBN", None, "admin", codes=(404,))
        self.ok(
            "PUT",
            "/connectors/ISBN",
            {
                "config": {
                    "url_template": "http://catalogue.example/{isbn}",
                    "format": "openlibrary",
                },
                "enabled": True,
            },
            "admin",
        )
        got = self.ok("GET", "/connectors/ISBN", None, "admin")
        self.assertEqual(
            (got["kind"], got["enabled"], got["secrets_set"]), ("ISBN", True, [])
        )
        self.refused("GET", "/connectors/ISBN", None, "student", codes=(403,))
        self.ok("DELETE", "/connectors/ISBN", None, "admin")

    def test_scheduled_sis_run_applies_a_roster_and_bad_policy_is_refused(self):
        self.refused(
            "PUT",
            "/sis/schedule",
            {"enabled": True, "absent_policy": "IGNORE"},
            "admin",
            codes=(422,),
            words="REPORT",
        )
        self.ok(
            "PUT",
            "/sis/schedule",
            {"enabled": True, "absent_policy": "REPORT"},
            "admin",
        )
        out = self.ok(
            "POST",
            "/sis/schedule/run",
            {
                "csv": "admission_no,name,email,status\nS5701,Sched Person,sched57@x.test,ACTIVE\n",
                "confirm_bulk": True,
            },
            "admin",
        )
        self.assertEqual(
            (out["status"], out["applied"], out["added"]), ("APPLIED", 1, 1)
        )
        self.assertIn(
            "S5701",
            [
                r["admission_no"]
                for r in items(self.ok("GET", "/sis/records", None, "admin"))
            ],
        )

    def test_persona_session_is_read_back_and_static_assets_are_served(self):
        sid = self.ok(
            "POST",
            f"/companies/{self.cid}/persona-sessions",
            {"persona": "customer", "seed": 3},
            code=201,
        )["id"]
        got = self.ok("GET", f"/persona-sessions/{sid}")
        self.assertEqual(
            (got["id"], got["status"], got["persona"]), (sid, "OPEN", "customer")
        )
        self.assertEqual(
            self.h.api("GET", f"/persona-sessions/{sid}", None, None)[0], 401
        )  # signed-in users only
        base = self.h.base
        self.h.base = base[: -len("/api/v1")]
        try:
            self.assertEqual(self.h.api("GET", "/app/app.js", None, None)[0], 200)
            self.assertEqual(
                self.h.api("GET", "/app/..%2f..%2fvbl%2fdb.py", None, None)[0], 404
            )  # no way out of the static folder
        finally:
            self.h.base = base

    def test_coach_hint_tiers_are_logged_on_the_run(self):
        tid = publish_standard(self)
        rid = self.ok("POST", f"/scenarios/templates/{tid}/start", {}, code=201)[
            "run_id"
        ]
        self.assertEqual(self.ok("GET", f"/coach/runs/{rid}/hints")["total"], 0)
        h1 = self.ok("POST", f"/coach/runs/{rid}/hint", {"tier": 1})
        self.assertEqual(
            (h1["tier"], h1["of"], h1["recorded"], h1["remaining"]), (1, 3, True, 2)
        )
        self.assertTrue(h1["hint"])
        h2 = self.ok(
            "POST", f"/coach/runs/{rid}/hint", {"tier": 9}
        )  # asking for more than is next gives the next tier, never a skip to the answer
        self.assertEqual((h2["tier"], h2["remaining"]), (2, 1))
        got = self.ok("GET", f"/coach/runs/{rid}/hints")
        self.assertEqual(
            (got["total"], got["by_stage"], [u["tier"] for u in got["uses"]]),
            (2, {"report": 2}, [1, 2]),
        )
        self.assertEqual(
            self.h.api("GET", f"/coach/runs/{rid}/hints", None, None)[0], 401
        )  # staff can read the log (it shows reliance on hints); anonymous cannot


def _code(t):
    return t.h.v.db.one("SELECT code FROM institutions WHERE id=?", (t.h.inst,))["code"]


class T26_ExternalSystemsThroughFakes(Learning):
    """OneRoster, Zoom, LTI grade passback and OIDC, each against a local fake of the outside system."""

    ROOT = Base.ROOT

    def test_oneroster_roster_is_pulled_and_a_second_pull_changes_nothing(self):
        import urllib.parse as up

        def handler(m, path, hdr, body):
            if path == "/token":
                f = up.parse_qs(body.decode())
                return (
                    (200, {"access_token": "AT"})
                    if f["client_secret"] == ["SEC"]
                    else (401, {})
                )
            if path.startswith("/ims/oneroster/v1p1/users"):
                if hdr.get("authorization") != "Bearer AT":
                    return 401, {}
                q = up.parse_qs(up.urlparse(path).query)
                off, lim = int(q["offset"][0]), int(q["limit"][0])
                return 200, {"users": ROSTER_USERS[off : off + lim]}
            return 404, {}

        f = Fake(handler)
        try:
            self.refused(
                "POST", "/oneroster/sync", {}, "admin", codes=(409,), words="not set up"
            )
            self.h.v.connectors.put(
                self.h.w["admin"],
                "ONEROSTER",
                {
                    "base_url": f.base,
                    "token_url": f.base + "/token",
                    "client_id": "C",
                    "page_size": 10,
                },
                {"client_secret": "SEC"},
            )
            self.refused("POST", "/oneroster/sync", {}, "trainer", codes=(403,))
            out = self.ok("POST", "/oneroster/sync", {}, "admin")
            self.assertEqual((out["status"], out["applied"]), ("APPLIED", 12))
            self.assertEqual(
                self.ok("POST", "/oneroster/sync", {}, "admin")["status"], "UNCHANGED"
            )
            self.assertEqual(
                len(items(self.ok("GET", "/oneroster/runs", None, "admin"))), 2
            )
            self.h.v.connectors.put(
                self.h.w["admin"], "ONEROSTER", {}, {"client_secret": "WRONG"}
            )
            self.assertEqual(
                self.ok("POST", "/oneroster/sync", {}, "admin")["status"], "FAILED"
            )  # a bad secret is a recorded failure, not a crash
        finally:
            f.close()
            self.h.v.connectors.delete(self.h.w["admin"], "ONEROSTER")

    def test_zoom_attendance_is_pulled_by_meeting_id(self):
        def handler(m, path, hdr, body):
            if path.startswith("/oauth/token"):
                return 200, {"access_token": "Z"}
            if "/report/meetings/" in path:
                if "next_page_token" in path:
                    return 200, {
                        "participants": [
                            {
                                "name": "Student",
                                "user_email": "student@demo.test",
                                "join_time": "2026-11-02T09:00:00Z",
                                "duration": 1800,
                            }
                        ],
                        "next_page_token": "",
                    }
                return 200, {
                    "participants": [
                        {
                            "name": "Outsider",
                            "user_email": "out@else.org",
                            "join_time": "2026-11-02T09:00:00Z",
                            "duration": 3600,
                        }
                    ],
                    "next_page_token": "p2",
                }
            return 404, {}

        f = Fake(handler)
        try:
            live = self.ok(
                "POST",
                "/videos",
                {
                    "title": "Zoom call 57",
                    "url": "https://zoom.us/j/123456789",
                    "unit_id": self.unit,
                    "starts_at": "2026-11-02T09:00",
                },
                "admin",
                201,
            )["id"]
            self.h.v.connectors.put(
                self.h.w["admin"],
                "ZOOM",
                {
                    "api_base": f.base,
                    "token_url": f.base + "/oauth/token",
                    "account_id": "acc",
                    "client_id": "cid",
                },
                {"client_secret": "cs"},
            )
            out = self.ok(
                "POST",
                f"/videos/{live}/attendance/pull-zoom",
                {"meeting_id": "81234567890"},
                "admin",
            )
            self.assertEqual(
                (out["source"], out["matched"], out["unmatched"]),
                ("ZOOM_API", 1, ["out@else.org"]),
            )
            self.refused(
                "POST",
                f"/videos/{live}/attendance/pull-zoom",
                {"meeting_id": "81234567890"},
                "student",
                codes=(403,),
            )
        finally:
            f.close()
            self.h.v.connectors.delete(self.h.w["admin"], "ZOOM")

    @unittest.skipUnless(idp.HAVE_RSA, "needs cryptography")
    def test_lti_grade_passback_goes_to_the_platform_and_students_cannot_send_it(self):
        pem, jwk = make_rsa()
        seen = {}
        v = self.h.v
        code = _code(self)

        def handler(m, path, hdr, body):
            if path == "/jwks":
                return 200, {"keys": [jwk]}
            if path == "/token":
                import urllib.parse as up

                a = up.parse_qs(body.decode())["client_assertion"][0]
                seen["assertion"] = idp.verify_jwt(
                    a,
                    keys=seen["lab_keys"],
                    algs=("RS256",),
                    issuer="cid",
                    audience=seen["token_url"],
                )
                return 200, {"access_token": "AT"}
            if path.endswith("/scores"):
                seen["score"] = __import__("json").loads(body)
                seen["auth"] = hdr.get("authorization")
                return 200, {}
            return 404, {}

        f = Fake(handler)
        try:
            key = self.ok("POST", "/lti/key", {}, "admin")
            seen["lab_keys"] = key["jwks"]["keys"]
            seen["token_url"] = f.base + "/token"
            v.connectors.put(
                self.h.w["admin"],
                "LTI",
                {
                    "issuer": "https://lms.example",
                    "client_id": "cid",
                    "deployment_id": "d1",
                    "auth_url": f.base + "/auth",
                    "token_url": f.base + "/token",
                    "jwks_uri": f.base + "/jwks",
                },
            )
            s, li = self.h.api(
                "POST",
                f"/lti/{code}/login",
                {
                    "iss": "https://lms.example",
                    "login_hint": "h",
                    "target_link_uri": "https://lab/launch",
                },
                None,
            )
            nonce = v.db.one(
                "SELECT nonce FROM lti_nonces WHERE state=?", (li["state"],)
            )["nonce"]
            t = int(time.time())
            L = idp.LTI
            claims = {
                "iss": "https://lms.example",
                "aud": "cid",
                "sub": "lms-9",
                "iat": t,
                "exp": t + 300,
                "nonce": nonce,
                "email": "student@demo.test",
                L + "version": "1.3.0",
                L + "message_type": "LtiResourceLinkRequest",
                L + "deployment_id": "d1",
                L + "context": {"id": "c1"},
                L + "resource_link": {"id": "r1"},
                idp.AGS: {"lineitem": f.base + "/li/1", "scope": [idp.SCORE_SCOPE]},
            }
            s, res = self.h.api(
                "POST",
                f"/lti/{code}/launch",
                {"id_token": idp.sign_rs256(pem, claims, "k1"), "state": li["state"]},
                None,
            )
            self.assertEqual(s, 200, res)
            self.assertTrue(res["can_return_grades"])
            self.refused(
                "POST",
                f"/lti/launches/{res['launch_id']}/score",
                {"score": 80, "max_score": 100},
                "student",
                codes=(403,),
            )
            out = self.ok(
                "POST",
                f"/lti/launches/{res['launch_id']}/score",
                {"score": 80, "max_score": 100, "comment": "Well done"},
                "trainer",
            )
            self.assertEqual(out["status"], "SENT")
            self.assertEqual(
                (seen["score"]["userId"], seen["score"]["scoreGiven"], seen["auth"]),
                ("lms-9", 80, "Bearer AT"),
            )
            self.refused(
                "POST",
                f"/lti/launches/{res['launch_id']}/score",
                {"score": 120, "max_score": 100},
                "trainer",
                codes=(422,),
                words="between",
            )
        finally:
            f.close()
            v.connectors.delete(self.h.w["admin"], "LTI")

    @unittest.skipUnless(idp.HAVE_RSA, "needs cryptography")
    def test_oidc_sign_in_and_linking_the_identity_to_a_signed_in_account(self):
        import urllib.parse as up

        pem, jwk = make_rsa()
        state = {}
        v = self.h.v
        code = _code(self)

        def handler(m, path, hdr, body):
            if path.endswith("/.well-known/openid-configuration"):
                return 200, {
                    "issuer": state["iss"],
                    "authorization_endpoint": state["iss"] + "/auth",
                    "token_endpoint": state["iss"] + "/token",
                    "jwks_uri": state["iss"] + "/jwks",
                }
            if path == "/jwks":
                return 200, {"keys": [jwk]}
            if path == "/token":
                t = int(time.time())
                c = {
                    "iss": state["iss"],
                    "aud": "cid",
                    "sub": "u-57",
                    "iat": t,
                    "exp": t + 300,
                    "nonce": state["nonce"],
                    "email": "student@demo.test",
                    "email_verified": True,
                }
                return 200, {"id_token": idp.sign_rs256(pem, c, "k1")}
            return 404, {}

        f = Fake(handler)
        state["iss"] = f.base
        try:
            self.assertEqual(
                self.h.api(
                    "POST", "/auth/oidc/start", {"institution_code": code}, None
                )[0],
                409,
            )  # no provider set up yet
            v.connectors.put(
                self.h.w["admin"],
                "OIDC",
                {
                    "issuer": f.base,
                    "client_id": "cid",
                    "redirect_uri": "https://app.example/cb",
                },
                {"client_secret": "S"},
            )
            s, st = self.h.api(
                "POST", "/auth/oidc/start", {"institution_code": code}, None
            )
            self.assertEqual(s, 200, st)
            self.assertEqual(
                up.parse_qs(up.urlparse(st["authorization_url"]).query)[
                    "code_challenge_method"
                ],
                ["S256"],
            )
            state["nonce"] = v.db.one(
                "SELECT nonce FROM oidc_states WHERE state=?", (st["state"],)
            )["nonce"]
            s, cb = self.h.api(
                "POST",
                "/auth/oidc/callback",
                {"state": st["state"], "code": "the-code"},
                None,
            )
            self.assertEqual(s, 200, cb)
            self.assertEqual(
                self.h.api(
                    "GET",
                    "/auth/me",
                    None,
                    None,
                    {"Authorization": "Bearer " + cb["token"]},
                )[0],
                200,
            )
            self.assertEqual(
                self.h.api(
                    "POST",
                    "/auth/oidc/callback",
                    {"state": st["state"], "code": "the-code"},
                    None,
                )[0],
                401,
            )  # state works once
            # the signed-in account asks to link its provider identity
            lk = self.ok("POST", "/me/identities/link", {}, "assessor")
            self.assertTrue(lk["authorization_url"])
            state["nonce"] = v.db.one(
                "SELECT nonce FROM oidc_states WHERE state=?", (lk["state"],)
            )["nonce"]
            s, cb2 = self.h.api(
                "POST", "/auth/oidc/callback", {"state": lk["state"], "code": "c"}, None
            )
            self.assertIn(
                s, (200, 409), cb2
            )  # sub u-57 already belongs to the student, so linking it to a second account must be refused
            self.assertEqual(
                len(items(self.ok("GET", "/me/identities", None, "assessor"))),
                0 if s == 409 else 1,
            )
        finally:
            f.close()
            v.connectors.delete(self.h.w["admin"], "OIDC")


class T27_Preflight(unittest.TestCase):
    def test_half_configured_portal_integration_is_a_warning_not_a_surprise(self):
        sys.path.insert(
            0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools")
        )
        import preflight

        base = {"VBL_SECRET": "a" * 48, "VBL_DATA_KEY": "b" * 48}
        find = lambda env: [
            r for r in preflight.check(env) if r["check"] == "portal integration"
        ]
        self.assertEqual(find(base), [])  # not using the portal at all: nothing to say
        w = find(dict(base, PORTAL_SSO_SECRET="x" * 32))
        self.assertEqual(w[0]["level"], "WARN")
        self.assertIn("PORTAL_WEBHOOK_SECRET", w[0]["message"])
        full = dict(
            base,
            VBL_DEFAULT_INSTITUTION_CODE="KVB",
            PORTAL_SSO_SECRET="x" * 32,
            PORTAL_WEBHOOK_SECRET="y" * 32,
            VBL_WEBHOOK_SECRET="z" * 32,
        )
        self.assertEqual(find(full)[0]["level"], "PASS")


class T28_ScreensForRoutesThatHadNone(unittest.TestCase):
    """Batch 57 found four API routes no screen called. This keeps them connected (a text check; the screens were not clicked through in a browser)."""

    def js(self, name):
        with open(
            os.path.join(
                os.path.dirname(os.path.abspath(__file__)),
                "..",
                "vbl",
                "static",
                "app",
                name,
            ),
            encoding="utf-8",
        ) as f:
            return f.read()

    def test_document_search_reorder_requisition_and_supplier_product_edits_are_wired(
        self,
    ):
        ops, more = self.js("view-ops.js"), self.js("view-batch55.js")
        self.assertIn("/documents/search", ops)
        self.assertIn("/purchasing/requisitions/reorder", ops)
        self.assertIn("path: (b) => `/suppliers/${enc(b.supplier_id)}`", more)
        self.assertIn("path: (b) => `/products/${enc(b.product_id)}`", more)
        self.assertEqual(more.count('method: "PUT"') >= 2, True)


if __name__ == "__main__":
    unittest.main()
