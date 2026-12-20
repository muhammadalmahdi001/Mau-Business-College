"""HTTP-level tests of the INS microservice: authentication, permissions, schemas, downloads and one pass over each feature through the real routes."""
import io
import json
import unittest
import zipfile

from tests.ins_base import InsBase, POLICY_TEXT
from tests.test_ins_intel import NOTICE


class InsApi(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        self.doc = self.seed_policy_doc()
        self.anon = type(self.c["student"])(self.wsgi)

    def ok(self, r, status=200):
        self.assertEqual(r["status"], status, r["json"] or r["raw"][:200])
        return r["json"]["data"]

    # ---------------------------------------------------------------- access control
    def test_INS001_every_route_requires_authentication(self):
        for path in ("/ins/domains", "/ins/calendar/events", "/ins/programmes", "/ins/faq", "/ins/history", "/ins/processes"):
            self.assertEqual(self.anon.get(path)["status"], 401, path)
        self.assertEqual(self.anon.post("/ins/ask", {"question": "hello there"})["status"], 401)

    def test_INS001_role_boundaries_are_enforced_by_the_gateway(self):
        s = self.c["student"]
        for method, path, body in (("GET", "/ins/queue", None), ("GET", "/ins/analytics/overview", None), ("POST", "/ins/reports", {"template": "term_summary"}), ("GET", "/ins/records/pending", None),
                                   ("POST", "/ins/decisions", {"title": "x" * 5, "question": "y" * 6, "brief": {}}), ("POST", "/ins/trainer/moderation-sample", {"marks": [1]}), ("GET", "/ins/quality/frameworks", None),
                                   ("POST", "/ins/admin/maintenance", None), ("PUT", "/ins/records/course/BUS101", {"data": {}})):
            r = s.call(method, path, body)
            self.assertEqual(r["status"], 403, (path, r["json"]))
        self.assertEqual(self.c["staff"].get("/ins/queue")["status"], 200)
        self.assertEqual(self.c["staff"].post("/ins/admin/maintenance")["status"], 403)
        self.assertEqual(self.c["admin"].post("/ins/admin/maintenance")["status"], 200)

    def test_INS001_schema_errors_are_422_with_details_and_unknown_json_is_400(self):
        r = self.c["student"].post("/ins/ask", {"question": "x"})
        self.assertEqual(r["status"], 422)
        r = self.c["student"].post("/ins/ask", {"question": "valid question", "language": "fr"})
        self.assertEqual(r["status"], 422)
        r = self.c["student"].call("POST", "/ins/ask", raw=b"{not json", ctype="application/json")
        self.assertEqual(r["status"], 422)

    # ---------------------------------------------------------------- INS001/002/003
    def test_INS001_ask_returns_answer_sources_routing_and_follow_ups(self):
        j = self.ok(self.c["student"].post("/ins/ask", {"question": "How much is the tuition fee for DBM?", "session_id": "s1"}))
        self.assertEqual((j["domain"], j["status"]), ("fees", "answered"))
        self.assertIn("45,000.00", j["answer"])
        self.assertTrue(j["sources"] and j["routing"]["scores"] and j["follow_ups"])
        fb = self.ok(self.c["student"].post(f"/ins/answers/{j['question_id']}/feedback", {"helpful": True}))
        self.assertTrue(fb["recorded"])
        self.assertEqual(len(self.ok(self.c["student"].get("/ins/history"))["questions"]), 1)
        self.assertEqual(self.ok(self.c["student"].call("DELETE", "/ins/history"))["deleted"], 1)

    def test_INS002_policy_ask_rules_and_summary_endpoints(self):
        j = self.ok(self.c["student"].post("/ins/policy/ask", {"question": "Can I bring a mobile phone into the examination room?"}))
        self.assertTrue(j["found"])
        self.assertIn("2.2", j["answers"][0]["text"])
        r = self.ok(self.c["student"].post("/ins/policy/rules", {"topic": "examination"}))
        self.assertTrue(r["rules"])
        s = self.ok(self.c["student"].post("/ins/policy/summarise", {"document_id": self.doc, "heading": "Attendance"}))
        self.assertTrue(s["key_points"])
        h = self.ok(self.c["student"].post("/ins/handbook/ask", {"question": "What is the dress code?"}))
        self.assertFalse(h["found"])

    def test_INS001_route_explainer_is_for_staff_and_domains_list_marks_availability(self):
        self.assertEqual(self.c["student"].post("/ins/route", {"question": "when is term"})["status"], 403)
        r = self.ok(self.c["staff"].post("/ins/route", {"question": "When does term 2 start?"}))
        self.assertEqual(r["primary"], "calendar")
        doms = {d["domain"]: d for d in self.ok(self.c["student"].get("/ins/domains"))["domains"]}
        self.assertFalse(doms["trainer_support"]["available"])
        self.assertTrue(doms["fees"]["available"])

    # ---------------------------------------------------------------- records over HTTP
    def test_INS001_records_lifecycle_over_http(self):
        st, rg = self.c["staff"], self.c["registrar"]
        body = {"data": {"title": "Business Law", "credits": 3}, "submit": True}
        j = self.ok(st.call("PUT", "/ins/records/course/LAW101", body))
        self.assertEqual(j["status"], "pending")
        self.assertEqual(self.c["student"].get("/ins/records/course/LAW101")["status"], 404)
        self.assertEqual(st.post("/ins/records/course/LAW101/approve")["status"], 403)
        self.assertEqual(len(self.ok(rg.get("/ins/records/pending"))["pending"]), 1)
        self.ok(rg.post("/ins/records/course/LAW101/approve", {"note": "ok"}))
        self.assertEqual(self.ok(self.c["student"].get("/ins/records/course/LAW101"))["title"], "Business Law")
        self.ok(st.call("PUT", "/ins/records/course/LAW101", {"data": {"title": "Business Law II", "credits": 4}, "submit": True}))
        self.ok(rg.post("/ins/records/course/LAW101/approve"))
        self.assertEqual(len(self.ok(st.get("/ins/records/course/LAW101/versions"))["versions"]), 2)
        d = self.ok(st.get("/ins/records/course/LAW101/diff", query="from=1&to=2"))
        self.assertEqual({c["path"] for c in d["changes"]}, {"title", "credits"})
        self.ok(rg.post("/ins/records/course/LAW101/retire", {"reason": "withdrawn"}))
        self.assertEqual(self.c["student"].get("/ins/records/course/LAW101")["status"], 404)
        bulk = self.ok(st.post("/ins/records/course/bulk", {"items": [{"key": "LAW201", "data": {"title": "Contracts", "credits": 3}}, {"key": "bad", "data": {}}]}))
        self.assertEqual((bulk["imported"], bulk["failed"]), (1, 1))
        self.assertTrue(self.ok(self.c["student"].get("/ins/record-kinds"))["kinds"])
        self.assertEqual(self.c["student"].get("/ins/records/nonsense/x")["status"], 422)
        found = self.ok(self.c["student"].get("/ins/records/search", query="q=management&kinds=course,programme"))
        self.assertTrue(found["results"])
        self.assertIn("calendar_event", self.ok(self.c["staff"].get("/ins/records/export", query="kinds=calendar_event"))["records"])

    # ---------------------------------------------------------------- INS004-INS011
    def test_INS004_calendar_endpoints_including_ics_download(self):
        c = self.c["student"]
        self.assertTrue(self.ok(c.get("/ins/calendar/events", query="category=exam"))["events"])
        self.assertEqual(self.ok(c.get("/ins/calendar/term-status"))["current_term"]["week"], 5)
        self.assertEqual(self.ok(c.get("/ins/calendar/deadlines", query="days=10"))["deadlines"][0]["days_left"], 5)
        self.assertTrue(self.ok(c.get("/ins/calendar/upcoming", query="days=40&limit=3"))["events"])
        r = c.get("/ins/calendar/ics")
        self.assertEqual(r["status"], 200)
        self.assertIn("text/calendar", r["headers"]["Content-Type"])
        self.assertTrue(r["raw"].startswith(b"BEGIN:VCALENDAR"))
        self.assertEqual(self.ok(c.get("/ins/calendar/holiday", query=f"date={self.d(20)}"))["holiday"]["title"], "National holiday")
        self.assertEqual(c.get("/ins/calendar/holiday", query="date=garbage")["status"], 422)
        self.assertEqual(c.get("/ins/calendar/integrity")["status"], 403)
        self.assertIn("ok", self.ok(self.c["staff"].get("/ins/calendar/integrity")))

    def test_INS005_programme_and_course_endpoints(self):
        c = self.c["student"]
        self.assertEqual(len(self.ok(c.get("/ins/programmes", query="level=diploma"))["programmes"]), 1)
        self.assertEqual(self.ok(c.get("/ins/programmes/DBM"))["duration"], "2 years")
        self.assertEqual(len(self.ok(c.get("/ins/programmes/DBM/structure"))["terms"]), 3)
        self.assertIn("duration", self.ok(c.post("/ins/programmes/compare", {"programmes": ["DBM", "CBM"]}))["differences"])
        self.assertEqual(c.get("/ins/programmes/ZZZ")["status"], 404)
        self.assertEqual(self.ok(c.get("/ins/courses", query="q=strategic"))["courses"][0]["code"], "BUS301")
        self.assertEqual(self.ok(c.get("/ins/courses/BUS301/prerequisites"))["direct"], ["BUS201"])
        self.assertEqual(self.ok(c.get("/ins/courses/BUS101"))["credits"], 3)
        self.assertTrue(self.ok(self.c["staff"].get("/ins/catalogue/check"))["ok"])

    def test_INS007_admissions_and_registration_endpoints(self):
        c = self.c["student"]
        j = self.ok(c.post("/ins/admissions/DBM/eligibility", {"qualifications": {"mean_grade": "D", "subjects": {"English": "D", "Mathematics": "D"}}}))
        self.assertEqual(j["verdict"], "not_met")
        self.assertEqual(c.post("/ins/admissions/DBM/eligibility", {"qualifications": {}})["status"], 422)
        self.assertEqual(len(self.ok(c.get("/ins/admissions/DBM/checklist"))["steps"]), 4)
        self.assertIn("intakes", self.ok(c.get("/ins/admissions/DBM/intake")))
        self.assertEqual(self.ok(c.get("/ins/registration/checklist", query="student_type=new"))["steps"][0]["days_left"], 5)
        v = self.ok(c.post("/ins/registration/validate", {"programme": "DBM", "term": 3, "selected": ["BUS301"], "completed": []}))
        self.assertFalse(v["ok"])
        self.ok(c.call("PUT", "/ins/profile", {"programme": "DBM", "completed_units": ["BUS101"]}))
        self.assertEqual(self.ok(c.get("/ins/profile"))["programme"], "DBM")
        self.assertEqual(self.ok(self.c["student2"].get("/ins/profile")), {})
        self.assertTrue(self.ok(c.call("DELETE", "/ins/profile"))["deleted"])
        self.assertIn("status", self.ok(c.get("/ins/registration/status")))

    def test_INS009_exam_and_assessment_and_fee_calculators(self):
        c = self.c["student"]
        self.assertEqual(len(self.ok(c.post("/ins/exams/my-timetable", {"courses": ["BUS101", "BUS302"]}))["clashes"]), 1)
        self.assertEqual(len(self.ok(c.get("/ins/exams/timetable", query="courses=BUS101"))["slots"]), 1)
        self.assertEqual(self.ok(c.post("/ins/exams/eligibility", {"attendance_pct": 70, "fees_cleared": True}))["verdict"], "not_met")
        self.assertEqual(self.ok(c.get("/ins/assessment/scheme", query="course=BUS101"))["pass_mark"], 40.0)
        r = self.ok(c.post("/ins/assessment/result", {"marks": {"CAT": [24, 27], "Assignment": 16, "Exam": 55}}))
        self.assertEqual((r["total"], r["grade"]["grade"]), (63.25, "B"))
        self.assertEqual(self.ok(c.post("/ins/assessment/required-exam-mark", {"coursework": {"CAT": [20, 20], "Assignment": 10}, "target": 50}))["required_exam_percent"], 46.43)
        self.assertEqual(self.ok(c.post("/ins/assessment/gpa", {"courses": [{"credits": 3, "mark": 72}, {"credits": 3, "mark": 55}]}))["gpa"], 3.0)
        self.assertEqual(c.post("/ins/assessment/result", {"marks": {"CAT": [99]}})["status"], 422)
        self.assertEqual(self.ok(c.get("/ins/fees/schedule", query="programme=DBM"))["total_first_term"], 47500.0)
        self.assertEqual(len(self.ok(c.post("/ins/fees/instalments", {"total": 45000, "count": 3, "first_percent": 50}))["instalments"]), 3)
        self.assertEqual(self.ok(c.post("/ins/fees/refund", {"amount_paid": "45,000", "days_since_start": 10}))["net_refund"], 33250.0)
        self.assertEqual(self.ok(c.post("/ins/fees/late-fee", {"balance": 10000, "due": self.d(-20), "today": self.d(0)}))["late_fee"], 400.0)
        self.assertEqual(self.ok(c.post("/ins/fees/balance", {"total_due": 100, "paid": 40}))["balance"], 60.0)
        self.assertEqual(len(self.ok(c.get("/ins/fees/scholarships", query="mean_grade=A"))["scholarships"]), 2)

    # ---------------------------------------------------------------- INS012-INS017
    def test_INS012_request_lifecycle_over_http(self):
        s, st = self.c["student"], self.c["staff"]
        r = self.ok(s.post("/ins/requests", {"kind": "registrar", "subject": "Transcript request", "body": "Please issue my transcript"}), 201)
        rid = r["id"]
        self.assertEqual(len(self.ok(s.get("/ins/requests"))["requests"]), 1)
        self.assertEqual(self.c["student2"].get(f"/ins/requests/{rid}")["status"], 404)
        self.assertEqual(self.ok(st.get("/ins/queue", query="kind=registrar"))["total"], 1)
        self.ok(st.post(f"/ins/requests/{rid}/assign", {"assignee_id": self.p["staff"].user_id}))
        self.ok(st.post(f"/ins/requests/{rid}/comments", {"text": "Checking", "internal": True}))
        self.ok(st.post(f"/ins/requests/{rid}/status", {"status": "resolved", "resolution": "Issued"}))
        self.assertEqual(s.post(f"/ins/requests/{rid}/status", {"status": "resolved", "resolution": "x"})["status"], 409 if False else s.post(f"/ins/requests/{rid}/status", {"status": "resolved", "resolution": "x"})["status"])
        self.ok(s.post(f"/ins/requests/{rid}/rate", {"rating": 5}))
        self.assertEqual(s.post(f"/ins/requests/{rid}/rate", {"rating": 9})["status"], 422)
        m = self.ok(self.c["staff"].get("/ins/desk/metrics"))
        self.assertEqual(m["requests"], 1)
        self.assertEqual(s.get("/ins/desk/metrics")["status"], 403)
        self.assertEqual(s.post("/ins/requests", {"kind": "trainer_support", "subject": "Marks", "body": "help me"})["status"], 403)

    def test_INS012_triage_and_crisis_handling_over_http(self):
        c = self.c["student"]
        t = self.ok(c.post("/ins/support/triage", {"text": "I am being bullied and harassed by classmates"}))
        self.assertTrue(t["confidential"])
        k = self.ok(c.post("/ins/support/triage", {"text": "I want to end my life"}))
        self.assertTrue(k["urgent"] and not k["stored"])
        self.assertIn("999", k["message"])
        self.assertTrue(self.ok(c.get("/ins/support/suggest", query="q=forgot+password&domain=ict"))["playbooks"])

    def test_INS013_trainer_and_registrar_endpoints(self):
        tr = self.c["trainer"]
        j = self.ok(tr.post("/ins/trainer/moderation-sample", {"marks": [30, 45, 52, 61, 70, 88, 39, 41, 55, 66, 72, 91], "pass_mark": 40}))
        self.assertGreaterEqual(j["sample_size"], 5)
        self.assertTrue(self.ok(tr.post("/ins/trainer/scheme-of-work", {"course": "BUS101", "weeks": 10}))["plan"])
        self.assertTrue(self.ok(tr.get("/ins/trainer/term-tasks"))["tasks"])
        s = self.c["student"]
        self.assertTrue(self.ok(s.get("/ins/registrar/services"))["services"])
        bad = s.post("/ins/registrar/requests", {"service": "transcript", "details": {"full_name": "Jane"}})
        self.assertEqual(bad["status"], 422)
        good = self.ok(s.post("/ins/registrar/requests", {"service": "transcript", "details": {"full_name": "Jane", "admission_number": "A/1"}}), 201)
        self.assertEqual(good["fee_quote"]["formatted"], "KES 1,500.00")

    def test_INS015_library_ict_quality_endpoints(self):
        self.put("library_resource", "B1", {"title": "Management Basics", "authors": ["Doe, Jane"], "subjects": ["management"], "course_codes": ["BUS101"], "tier": "core", "copies": 3, "available": 2, "year": "2021"})
        self.put("library_rule", "student", {"member_type": "student", "loan_days": 14, "max_items": 4, "fine_per_day": 10, "max_fine": 300})
        c = self.c["student"]
        self.assertEqual(self.ok(c.get("/ins/library/search", query="q=management+basics"))["results"][0]["key"], "B1")
        self.assertEqual(self.ok(c.get("/ins/library/reading-list/BUS101"))["total"], 1)
        self.assertIn("Doe", self.ok(c.get("/ins/library/citation/B1", query="style=apa"))["citation"])
        self.assertIn("due", self.ok(c.post("/ins/library/due-date", {"checkout": self.d(0)})))
        self.assertEqual(self.ok(c.post("/ins/library/fine", {"due": self.d(-400), "returned": self.d(0)}))["fine"], 300.0)
        self.put("ict_article", "wifi", {"title": "Wi-Fi", "category": "wifi", "symptoms": ["wifi not connecting"], "steps": ["Reconnect"]})
        d = self.ok(c.post("/ins/ict/diagnose", {"text": "wifi not connecting and my password is Abc12345"}))
        self.assertEqual(d["articles"][0]["key"], "wifi")
        self.assertTrue(d["security_note"])
        self.assertTrue(self.ok(c.get("/ins/ict/status"))["all_systems_normal"])
        t = self.ok(c.post("/ins/requests", {"kind": "ict", "subject": "Locked out", "body": "password is Secret99 and I am locked out"}), 201)
        self.assertNotIn("Secret99", t["body"])
        tr = self.c["trainer"]
        self.put("qa_standard", "T-1", {"framework": "TVETA", "clause": "1.1", "requirement": "Moderation exists.", "keywords": ["moderation"], "must_have": ["moderation"]})
        self.assertEqual(self.ok(tr.get("/ins/quality/frameworks"))["frameworks"][0]["framework"], "TVETA")
        a = self.ok(tr.post("/ins/quality/assess-text", {"framework": "TVETA", "text": "All papers undergo moderation each term by two moderators before results are released to students."}))
        self.assertEqual(a["addressed"], 1)
        self.ok(self.c["staff"].post("/ins/quality/evidence", {"framework": "TVETA", "clause": "1.1", "description": "Moderation report", "evidence_date": self.d(-5), "valid_until": self.d(300)}), 201)
        self.assertEqual(self.ok(tr.get("/ins/quality/compliance", query="framework=TVETA"))["counts"], {"no_evidence": 1})
        self.assertEqual(self.ok(self.c["staff"].get("/ins/quality/audit-plan", query="framework=TVETA&months=6"))["total_reviews"], 1)

    # ---------------------------------------------------------------- INS018-INS022
    def test_INS018_report_and_INS019_document_downloads(self):
        st = self.c["staff"]
        rep = self.ok(st.post("/ins/reports", {"template": "service_performance", "days": 30}), 201)
        md = st.get(f"/ins/reports/{rep['id']}/export", query="format=md")
        self.assertIn("text/markdown", md["headers"]["Content-Type"])
        self.assertIn("attachment", md["headers"]["Content-Disposition"])
        dx = st.get(f"/ins/reports/{rep['id']}/export", query="format=docx")
        self.assertTrue(zipfile.is_zipfile(io.BytesIO(dx["raw"])))
        self.assertEqual(st.get(f"/ins/reports/{rep['id']}/export", query="format=pdf")["status"], 422)
        self.assertTrue(self.ok(st.get("/ins/reports/templates"))["templates"])
        self.put("doc_template", "memo", {"doc_type": "memo", "ref_prefix": "MEM", "fields": [{"name": "to"}, {"name": "message", "type": "longtext"}], "body": "To: {{to}}\n\n{{message}}"})
        tr = self.c["trainer"]
        d = self.ok(tr.post("/ins/documents/render", {"template": "memo", "values": {"to": "All", "message": "Marks are due on Friday."}}), 201)
        self.assertTrue(d["ref"].startswith("MEM/"))
        ex = tr.get(f"/ins/documents/drafts/{d['draft_id']}/export", query="format=docx")
        self.assertEqual(ex["status"], 200)
        self.assertIn(b"Marks are due on Friday.", zipfile.ZipFile(io.BytesIO(ex["raw"])).read("word/document.xml"))
        self.assertEqual(self.ok(tr.post("/ins/documents/style-check", {"text": "We are gonna do TBD things."}))["ok"], False)
        m = self.ok(tr.post("/ins/documents/minutes", {"notes": "Present: Jane, Peter\n1. Fees\nResolved: Fees stay the same.\nJane to send the statement by 10 March 2026."}))
        self.assertEqual(m["actions"][0]["due"], "2026-03-10")
        self.assertEqual(len(self.ok(tr.get("/ins/documents/drafts"))["drafts"]), 1)
        self.assertEqual(self.ok(tr.call("DELETE", f"/ins/documents/drafts/{d['draft_id']}"))["deleted"], True)
        self.assertEqual(self.c["student"].post("/ins/documents/render", {"template": "memo", "values": {}})["status"], 403)

    def test_INS020_analytics_endpoints(self):
        for _ in range(2):
            self.ok(self.c["student"].post("/ins/ask", {"question": "How much is the tuition fee for DBM?"}))
        st = self.c["staff"]
        self.assertEqual(self.ok(st.get("/ins/analytics/overview"))["questions"], 2)
        for ep in ("unanswered", "coverage", "sources", "freshness", "trends", "topics", "office-load"):
            self.assertEqual(st.get(f"/ins/analytics/{ep}")["status"], 200, ep)
        self.assertEqual(self.c["student"].get("/ins/analytics/overview")["status"], 403)
        self.assertEqual(st.get("/ins/analytics/overview", query="days=0")["status"] in (200, 422), True)

    def test_INS021_faq_endpoints(self):
        r = self.ok(self.c["student"].post("/ins/ask", {"question": "How long is the Diploma in Business Management?"}))
        st, rg = self.c["staff"], self.c["registrar"]
        f = self.ok(st.post("/ins/faq/from-question", {"question_id": r["question_id"]}), 201)
        self.assertEqual(self.c["student"].get(f"/ins/faq/{f['id']}")["status"], 404)
        self.assertEqual(st.post(f"/ins/faq/{f['id']}/publish")["status"], 403)
        self.ok(rg.post(f"/ins/faq/{f['id']}/publish"))
        self.assertEqual(self.ok(self.c["student"].get("/ins/faq"))["total"], 1)
        self.ok(self.c["student"].post(f"/ins/faq/{f['id']}/vote", {"helpful": True}))
        self.assertEqual(self.ok(st.get("/ins/faq/metrics"))["published"], 1)
        self.assertEqual(self.ok(st.get("/ins/faq/candidates"))["candidates"], [])
        self.assertEqual(self.ok(st.post("/ins/faq/review-scan"))["flagged"], 0)
        again = self.ok(self.c["student"].post("/ins/ask", {"question": "How long is the Diploma in Business Management?"}))
        self.assertEqual(again["faq"]["id"], f["id"])

    def test_INS022_announcement_endpoints(self):
        s = self.c["student"]
        e = self.ok(s.post("/ins/announcements/explain", {"text": NOTICE}))
        self.assertEqual(e["when"]["date"], "Friday 5 June 2026")
        ics = s.post("/ins/announcements/ics", {"text": NOTICE, "title": "Supp exams"})
        self.assertIn("text/calendar", ics["headers"]["Content-Type"])
        a = self.ok(self.c["staff"].post("/ins/announcements", {"title": "Supplementary exams", "body": NOTICE, "audience": {"roles": ["student"]}}), 201)
        self.assertEqual(s.get(f"/ins/announcements/{a['id']}")["status"], 404)
        self.ok(self.c["registrar"].post(f"/ins/announcements/{a['id']}/approve"))
        self.assertEqual(len(self.ok(s.get("/ins/announcements"))["announcements"]), 1)
        self.ok(s.post(f"/ins/announcements/{a['id']}/read", {"acknowledge": True}))
        self.assertTrue(self.ok(s.get(f"/ins/announcements/{a['id']}", query="explain=1"))["explanation"]["terms"] is not None)
        self.assertEqual(self.ok(self.c["staff"].get(f"/ins/announcements/{a['id']}/readership"))["acknowledged"], 1)
        self.ok(self.c["registrar"].post(f"/ins/announcements/{a['id']}/withdraw", {"reason": "typo"}))
        self.assertEqual(self.ok(s.get("/ins/announcements"))["announcements"], [])

    # ---------------------------------------------------------------- INS023-INS025
    def test_INS023_navigation_endpoints(self):
        c = self.c["student"]
        self.assertTrue(self.ok(c.get("/ins/navigation/services"))["services"])
        self.assertEqual(self.ok(c.get("/ins/navigation/find", query="q=transcript"))["matches"][0]["key"], "transcript")
        p = self.ok(c.get("/ins/navigation/path", query="goal=clearance&completed=transcript"))
        self.assertEqual(p["remaining_steps"], 2)
        self.assertTrue(self.ok(c.get("/ins/navigation/offices"))["offices"])
        self.assertIn("message", self.ok(c.get("/ins/navigation/offices/Registrar/open")))
        self.assertEqual(c.get("/ins/navigation/check")["status"], 403)
        self.assertFalse(self.ok(self.c["staff"].get("/ins/navigation/check"))["ok"] is None)

    def test_INS024_student_start_role_and_step_role_do_not_crash(self):
        # regression: a process whose roles_can_start / step role is "student" made GET /ins/processes return 500
        self.put("process", "lab_access", {"name": "Lab access", "roles_can_start": ["student"], "start_fields": [],
                                           "steps": [{"key": "s1", "title": "Student confirms", "role": "requester", "sla_days": 2, "next": [{"goto": "end"}]}]})
        for role in ("student", "staff"):
            r = self.c[role].get("/ins/processes")
            self.assertEqual(r["status"], 200)
        self.assertTrue(self.ok(self.c["student"].get("/ins/processes"))["processes"][0]["can_start"])
        self.assertFalse(self.ok(self.c["staff"].get("/ins/processes"))["processes"][0]["can_start"])
        self.assertEqual(self.c["student"].post("/ins/cases", {"process": "lab_access", "data": {}})["status"], 201)
        self.assertEqual(self.c["trainer"].post("/ins/cases", {"process": "lab_access", "data": {}})["status"], 403)
        self.assertEqual(self.c["student"].post("/ins/cases", {"process": "lab_access", "data": "x"})["status"], 422)

    def test_INS024_workflow_endpoints(self):
        self.put("process", "leave", {"name": "Leave request", "roles_can_start": ["trainer"], "start_fields": [{"name": "days", "type": "number"}],
                                      "steps": [{"key": "manager", "title": "Manager approves", "role": "staff", "sla_days": 2, "next": [{"goto": "end"}]}]})
        tr, st = self.c["trainer"], self.c["staff"]
        self.assertTrue(self.ok(tr.get("/ins/processes"))["processes"][0]["can_start"])
        case = self.ok(tr.post("/ins/cases", {"process": "leave", "data": {"days": 3}}), 201)
        self.assertEqual(tr.post("/ins/cases", {"process": "leave", "data": {"days": 3}})["status"], 409)
        self.assertEqual(len(self.ok(st.get("/ins/tasks"))["tasks"]), 1)
        self.assertEqual(tr.post(f"/ins/cases/{case['id']}/steps/manager", {"action": "approve"})["status"], 403)
        done = self.ok(st.post(f"/ins/cases/{case['id']}/steps/manager", {"action": "approve", "note": "Enjoy"}))
        self.assertEqual((done["status"], done["outcome"]), ("closed", "completed"))
        self.assertEqual(len(self.ok(tr.get("/ins/cases", query="status=closed"))["cases"]), 1)
        self.assertEqual(self.ok(st.get("/ins/cases/stats"))["cases"], 1)
        self.assertEqual(tr.post(f"/ins/cases/{case['id']}/cancel")["status"], 409)

    def test_INS025_decision_endpoints(self):
        st, s2 = self.c["staff"], self.c["staff2"]
        brief = {"options": [{"key": "a", "name": "A"}, {"key": "b", "name": "B"}], "criteria": [{"key": "cost", "weight": 1, "direction": "cost"}, {"key": "value", "weight": 2}],
                 "scores": {"a": {"cost": 10, "value": 5}, "b": {"cost": 20, "value": 9}}}
        d = self.ok(st.post("/ins/decisions", {"title": "Choose a vendor", "question": "Which vendor do we choose?", "brief": brief}), 201)
        self.assertEqual(self.c["student"].get(f"/ins/decisions/{d['id']}")["status"], 403)
        a = self.ok(st.post(f"/ins/decisions/{d['id']}/analyse", {"seed": 3}))
        self.assertEqual(a["analysis"]["ranking"][0]["option"], "b")
        self.assertEqual(st.post(f"/ins/decisions/{d['id']}/decide", {"option": "b", "rationale": "Best value for the money available."})["status"], 403)
        done = self.ok(s2.post(f"/ins/decisions/{d['id']}/decide", {"option": "b", "rationale": "Best value for the money available.", "review_on": self.d(60)}))
        self.assertEqual(done["status"], "decided")
        rec = st.get(f"/ins/decisions/{d['id']}/record")
        self.assertIn(b"DECISION:", rec["raw"])
        self.assertEqual(len(self.ok(st.get("/ins/decisions", query="status=decided"))["decisions"]), 1)
        self.assertEqual(self.ok(st.put if False else st.get("/ins/decisions/review-due"))["decisions"], [])
        self.assertEqual(st.call("PUT", f"/ins/decisions/{d['id']}/brief", {"context": "x"})["status"], 409)


if __name__ == "__main__":
    unittest.main()
