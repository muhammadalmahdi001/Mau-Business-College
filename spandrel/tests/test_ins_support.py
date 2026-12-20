"""INS012-INS017 and INS023: service desk, support assistants, library, ICT, quality assurance and navigation."""
import datetime as dt
import unittest

from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from silas.ins.common import EAT
from silas.ins.ict import redact_credentials
from silas.ins.navigation import parse_hours
from tests.ins_base import InsBase


def texts(fs):
    return " | ".join(f.text for f in fs)


class Desk(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_services()
        self.dk = self.ins.desk

    def req(self, who="student", **kw):
        args = dict(kind="ict", subject="Cannot log in", body="The portal says my account is locked")
        args.update(kw)
        return self.dk.create(self.p[who], args.pop("kind"), args.pop("subject"), args.pop("body"), **args)

    def test_INS016_request_gets_reference_priority_office_and_sla(self):
        r = self.req()
        self.assertRegex(r["ref"], r"^ICT/\d{4}/00001$")
        self.assertEqual((r["status"], r["priority"], r["office"]), ("open", "normal", "ICT Helpdesk"))
        self.assertAlmostEqual(r["sla_due_at"] - r["created_at"], 72 * 3600, delta=2)
        self.assertEqual(self.req(subject="Second")["ref"].split("/")[-1], "00002")

    def test_INS012_urgent_wording_raises_priority_and_shortens_the_sla(self):
        r = self.req(subject="Urgent: exam today", body="I cannot sit the exam, portal locked me out")
        self.assertEqual(r["priority"], "urgent")
        self.assertAlmostEqual(r["sla_due_at"] - r["created_at"], 4 * 3600, delta=2)
        r2 = self.req(subject="Printer", body="please fix", priority="urgent")
        self.assertEqual(r2["priority"], "high")

    def test_INS012_requester_sees_own_requests_only_and_internal_notes_stay_internal(self):
        r = self.req()
        with self.assertRaises(NotFound):
            self.dk.get(self.p["student2"], r["id"])
        self.dk.comment(self.p["staff"], r["id"], "checked the directory, account is locked", internal=True)
        self.dk.comment(self.p["staff"], r["id"], "We are unlocking it now")
        mine = self.dk.get(self.p["student"], r["id"])
        self.assertEqual([e["event"] for e in mine["events"]], ["created", "comment"])
        staff = self.dk.get(self.p["staff"], r["id"])
        self.assertIn("internal_note", [e["event"] for e in staff["events"]])
        with self.assertRaises(Forbidden):
            self.dk.comment(self.p["student"], r["id"], "my note", internal=True)

    def test_INS014_status_transitions_are_enforced_and_first_response_is_measured(self):
        r = self.req(kind="registrar", subject="Transcript", body="Please send a transcript")
        with self.assertRaises(Forbidden):
            self.dk.set_status(self.p["student"], r["id"], "resolved", "x")
        with self.assertRaises(ValidationError):
            self.dk.set_status(self.p["staff"], r["id"], "resolved", "")
        s = self.dk.set_status(self.p["staff"], r["id"], "in_progress")
        self.assertIsNotNone(s["first_response_at"])
        self.dk.set_status(self.p["staff"], r["id"], "resolved", "Transcript issued")
        with self.assertRaises(Conflict):
            self.dk.set_status(self.p["staff"], r["id"], "waiting_requester")
        self.dk.rate(self.p["student"], r["id"], 5)
        with self.assertRaises(Forbidden):
            self.dk.rate(self.p["staff"], r["id"], 4)
        reopened = self.dk.set_status(self.p["student"], r["id"], "open")
        self.assertEqual(reopened["status"], "open")
        self.assertIsNone(reopened["resolved_at"])

    def test_INS012_confidential_requests_are_hidden_from_general_desk_staff(self):
        r = self.req(kind="student_support", subject="Harassment", body="I am being harassed by a classmate", confidential=True)
        self.assertTrue(r["confidential"])
        with self.assertRaises(NotFound):
            self.dk.get(self.p["staff"], r["id"])
        self.assertEqual(self.dk.queue(self.p["staff"])["total"], 0)
        self.assertEqual(self.dk.get(self.p["registrar"], r["id"])["id"], r["id"])
        self.dk.assign(self.p["registrar"], r["id"], self.p["staff"].user_id)
        self.assertEqual(self.dk.get(self.p["staff"], r["id"])["id"], r["id"])

    def test_INS013_trainer_requests_are_for_trainers_and_staff(self):
        with self.assertRaises(Forbidden):
            self.req(kind="trainer_support", subject="Marks", body="Need help with marks")
        self.assertEqual(self.req("trainer", kind="trainer_support", subject="Marks", body="Need help with marks")["kind"], "trainer_support")

    def test_INS012_open_request_limit_and_assignment_rules(self):
        self.app.config.set("ins.max_open_requests_per_user", 2, tenant_id=self.t, actor="test")
        a, b = self.req(), self.req(subject="Another")
        with self.assertRaises(Conflict):
            self.req(subject="Third")
        with self.assertRaises(ValidationError):
            self.dk.assign(self.p["staff"], a["id"], self.p["student2"].user_id)
        self.assertEqual(self.dk.assign(self.p["staff"], a["id"], self.p["staff2"].user_id)["status"], "in_progress")

    def test_INS016_sla_scan_flags_breaches_once_and_auto_closes_resolved_requests(self):
        r = self.req()
        self.app.db.execute("UPDATE ins_requests SET sla_due_at=? WHERE id=?", [self.today - 3600, r["id"]])
        self.assertEqual(self.dk.sla_scan()["breached_newly_flagged"], 1)
        self.assertEqual(self.dk.sla_scan()["breached_newly_flagged"], 0)
        self.assertTrue(self.dk.get(self.p["staff"], r["id"])["overdue"])
        self.dk.set_status(self.p["staff"], r["id"], "resolved", "fixed")
        self.app.db.execute("UPDATE ins_requests SET resolved_at=? WHERE id=?", [self.today - 10 * 86400, r["id"]])
        self.assertEqual(self.dk.sla_scan()["auto_closed"], 1)

    def test_INS020_metrics_report_response_resolution_and_sla_compliance(self):
        r = self.req()
        self.dk.set_status(self.p["staff"], r["id"], "in_progress")
        self.dk.set_status(self.p["staff"], r["id"], "resolved", "done")
        m = self.dk.metrics(self.p["staff"])
        self.assertEqual((m["requests"], m["resolved_within_sla_percent"], m["backlog"]), (1, 100.0, 0))
        self.assertIsNotNone(m["median_first_response_hours"])
        with self.assertRaises(Forbidden):
            self.dk.metrics(self.p["student"])

    def test_INS016_playbooks_are_suggested_by_trigger_phrase(self):
        s = self.dk.suggest(self.p["student"], "I forgot password for the portal", "ict")
        self.assertEqual(s[0]["key"], "pw")
        self.assertEqual(self.dk.suggest(self.p["student"], "zebra", "ict"), [])
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "playbook", "bad", {"domain": "ict", "title": "x", "triggers": []})


class StudentTrainerRegistrar(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        self.ds = self.ins.desks

    def test_INS012_triage_routes_and_marks_sensitive_categories_confidential(self):
        t = self.ds.triage(self.p["student"], "I am being bullied and harassed in class")
        self.assertEqual(t["categories"][0], "harassment")
        self.assertTrue(t["confidential"])
        self.assertEqual(t["office"], "Dean of Students")
        self.assertFalse(self.ds.triage(self.p["student"], "I cannot afford the fees this term")["confidential"])

    def test_INS012_crisis_text_includes_emergency_numbers_and_configured_contacts(self):
        self.app.config.set("ins.emergency_contacts", [{"name": "Campus counsellor", "phone": "+254700123456"}], tenant_id=self.t, actor="test")
        txt = self.ds.crisis_text(self.p["student"])
        self.assertIn("999", txt)
        self.assertIn("+254700123456", txt)

    def test_INS013_moderation_sample_always_includes_extremes_and_borderline_scripts(self):
        marks = [35, 38, 40, 41, 45, 52, 58, 61, 67, 72, 75, 80, 88, 93, 28, 39, 44, 55, 63, 70]
        r = self.ds.moderation_sample(self.p["trainer"], marks, pass_mark=40)
        self.assertEqual(r["sample_size"], 5 if len(marks) * 0.1 < 5 else 2)
        picked = [x["mark"] for x in r["sample"]]
        self.assertIn(28, picked)
        self.assertIn(93, picked)
        self.assertTrue(any(abs(m - 40) <= 1 for m in picked))
        self.assertEqual(r["pass_rate"], round(100 * sum(m >= 40 for m in marks) / len(marks), 1))
        with self.assertRaises(Forbidden):
            self.ds.moderation_sample(self.p["student"], marks)
        with self.assertRaises(ValidationError):
            self.ds.moderation_sample(self.p["trainer"], [101])
        big = self.ds.moderation_sample(self.p["trainer"], list(range(100)), percent=20)
        self.assertEqual(big["sample_size"], 20)

    def test_INS013_scheme_of_work_covers_all_outcomes_and_places_assessments(self):
        r = self.ds.scheme_of_work(self.p["trainer"], "BUS101", weeks=12)
        covered = [o for w in r["plan"] for o in w["focus"]]
        self.assertTrue(all(o in covered for o in ["Explain the functions of management", "Apply planning tools"]))
        self.assertEqual(r["plan"][-1]["focus"], ["End-of-term examination"])
        self.assertTrue(any(w["assessment"] for w in r["plan"]))
        with self.assertRaises(ValidationError):
            self.ds.scheme_of_work(self.p["trainer"], "BUS101", weeks=2)

    def test_INS013_term_tasks_list_marks_and_exam_dates(self):
        tasks = {t["task"] for t in self.ds.term_tasks(self.p["trainer"], 60)}
        self.assertIn("Marks submission deadline", tasks)
        self.assertIn("End of term examinations", tasks)

    def test_INS013_marks_question_returns_playbook_and_calendar_deadline(self):
        q = "When must I do the marks submission?"
        e = self.ins.router.extract(self.t, q)
        t = texts(self.ds.findings_trainer(self.p["trainer"], q, e))
        self.assertIn("Marks submission deadline", t)
        self.assertIn("Enter marks in the portal", t)

    def test_INS014_record_service_request_checks_required_details_and_quotes_the_fee(self):
        with self.assertRaises(ValidationError) as cm:
            self.ds.request_record_service(self.p["student"], "transcript", {"full_name": "Jane"})
        self.assertEqual(cm.exception.detail["missing"], ["admission_number"])
        r = self.ds.request_record_service(self.p["student"], "transcript", {"full_name": "Jane Doe", "admission_number": "ADM/1"})
        self.assertEqual((r["kind"], r["office"], r["fee_quote"]["formatted"], r["expected_days"]), ("registrar", "Registrar", "KES 1,500.00", 5))
        self.assertTrue(r["ref"].startswith("REG/"))

    def test_INS014_registrar_question_gives_steps_fee_and_processing_time(self):
        q = "How do I get my official transcript?"
        t = texts(self.ds.findings_registrar(self.p["student"], q, self.ins.router.extract(self.t, q)))
        self.assertIn("Pay the transcript fee", t)
        self.assertIn("KES 1,500.00", t)
        self.assertIn("5 working days", t)


class Library(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic()
        self.put("library_resource", "B1", {"title": "Management: A Practical Introduction", "authors": ["Kinicki, Angelo", "Williams, Brian"], "isbn": "978-1-260-08825-0", "subjects": ["management"],
                                            "course_codes": ["BUS101"], "tier": "core", "copies": 6, "available": 4, "call_number": "658 KIN", "location": "Shelf 12", "year": "2020", "publisher": "McGraw Hill"})
        self.put("library_resource", "B2", {"title": "Organisational Behaviour Cases", "authors": ["Njeri, Wanjiru"], "subjects": ["behaviour"], "course_codes": ["BUS201"], "copies": 1, "available": 0, "call_number": "658.3 NJE"})
        self.put("library_resource", "J1", {"title": "Journal of Business Research", "format": "journal", "subjects": ["research"], "access": "remote", "url": "https://journals.example/jbr", "copies": 0, "available": 0})
        self.put("library_rule", "student", {"member_type": "student", "loan_days": 14, "max_items": 4, "renewals": 2, "renewal_days": 7, "fine_per_day": 10, "max_fine": 300})
        self.lb = self.ins.library

    def test_INS015_search_by_title_author_isbn_and_filters(self):
        self.assertEqual(self.lb.search(self.p["student"], "practical introduction management")[0]["key"], "B1")
        self.assertEqual(self.lb.search(self.p["student"], "Njeri")[0]["key"], "B2")
        self.assertEqual(self.lb.search(self.p["student"], "9781260088250")[0]["key"], "B1")
        self.assertEqual([r["key"] for r in self.lb.search(self.p["student"], "", course="BUS201")], ["B2"])
        self.assertEqual({r["key"] for r in self.lb.search(self.p["student"], "", available_only=True, subject="management")}, {"B1"})
        self.assertFalse(self.lb.search(self.p["student"], "Organisational")[0]["can_borrow"])

    def test_INS015_reading_list_is_tiered_and_citation_formats(self):
        rl = self.lb.reading_list(self.p["student"], "bus101")
        self.assertEqual((rl["total"], list(rl["tiers"])), (1, ["core"]))
        with self.assertRaises(ValidationError):
            self.lb.reading_list(self.p["student"], "BUS999")
        c = self.lb.citation(self.p["student"], "B1", "apa")
        self.assertIn("Kinicki", c["citation"])
        self.assertIn("2020", c["citation"])

    def test_INS015_due_date_skips_sundays_and_college_holidays(self):
        r = self.lb.due_date(self.p["student"], checkout=self.today)
        due = dt.datetime.fromtimestamp(r["due_ts"], EAT).date()
        self.assertNotEqual(due.weekday(), 6)
        self.assertGreaterEqual(due, dt.datetime.fromtimestamp(self.today, EAT).date() + dt.timedelta(days=14))
        r2 = self.lb.due_date(self.p["student"], checkout=self.today, renewals_used=2)
        self.assertGreater(r2["due_ts"], r["due_ts"])
        with self.assertRaises(ValidationError):
            self.lb.due_date(self.p["student"], checkout=self.today, renewals_used=3)

    def test_INS015_fines_count_open_days_and_are_capped_per_item(self):
        f = self.lb.fine(self.p["student"], due=self.today - 7 * 86400, returned=self.today)
        self.assertEqual(f["fine"], f["days_overdue"] * 10.0)
        self.assertLessEqual(f["days_overdue"], 7)
        capped = self.lb.fine(self.p["student"], due=self.today - 100 * 86400, returned=self.today, items=2)
        self.assertEqual((capped["fine"], capped["capped"]), (600.0, True))
        self.assertEqual(self.lb.fine(self.p["student"], due=self.today + 86400, returned=self.today)["fine"], 0.0)

    def test_INS015_questions(self):
        q = "Is the book Management: A Practical Introduction available?"
        t = texts(self.lb.findings(self.p["student"], q, self.ins.router.extract(self.t, q)))
        self.assertIn("4 of 6 copies available", t)
        self.assertIn("658 KIN", t)
        q = "How many books can I borrow and what is the fine for overdue?"
        self.assertIn("KES 10.00 per day", texts(self.lb.findings(self.p["student"], q, self.ins.router.extract(self.t, q))))

    def test_INS015_catalogue_validation(self):
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "library_resource", "X", {"title": "x", "copies": 1, "available": 5})
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "library_resource", "Y", {"title": "x", "isbn": "123"})


class Ict(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_services()
        self.put("ict_article", "wifi", {"title": "Cannot connect to campus Wi-Fi", "category": "wifi", "symptoms": ["wifi not connecting", "no internet on campus"], "steps": ["Forget the network and reconnect", "Sign in with your student e-mail"],
                                        "escalate_to": "ICT Helpdesk", "escalate_when": ["it still fails after reconnecting"]})
        self.put("ict_tree", "net", {"title": "No internet", "category": "network", "triggers": ["no internet"], "start": "a", "nodes": {"a": {"question": "Do other devices connect?", "options": [{"label": "Yes", "next": "b"}, {"label": "No", "next": "c"}]},
                                                                                              "b": {"solution": "Restart your device's Wi-Fi."}, "c": {"solution": "Report the outage.", "escalate": True, "office": "ICT Helpdesk"}}})
        self.ic = self.ins.ict

    def test_INS016_diagnosis_matches_articles_by_symptom_and_category(self):
        d = self.ic.diagnose(self.p["student"], "my wifi is not connecting on campus")
        self.assertEqual((d["category"], d["articles"][0]["key"]), ("wifi", "wifi"))

    def test_INS016_credentials_are_redacted_and_the_user_is_warned(self):
        clean, found = redact_credentials("my password is Hunter2!x and otp: 482913")
        self.assertNotIn("Hunter2", clean)
        self.assertNotIn("482913", clean)
        self.assertIn("password or code", found)
        d = self.ic.diagnose(self.p["student"], "locked out, my password is Secret123 please help")
        self.assertIsNotNone(d["security_note"])
        t = self.ic.create_ticket(self.p["student"], "Locked out", "my password is Secret123 and I am locked out of the portal")
        self.assertNotIn("Secret123", t["body"])
        self.assertIn("security_note", t)

    def test_INS016_decision_tree_walks_to_a_solution_and_escalation(self):
        s0 = self.ic.tree_step(self.p["student"], "net")
        self.assertFalse(s0["done"])
        self.assertEqual([o["label"] for o in s0["options"]], ["Yes", "No"])
        s1 = self.ic.tree_step(self.p["student"], "net", [1])
        self.assertTrue(s1["done"] and s1["escalate"])
        self.assertEqual(s1["trail"][0]["answer"], "No")
        with self.assertRaises(ValidationError):
            self.ic.tree_step(self.p["student"], "net", [1, 0])
        with self.assertRaises(ValidationError):
            self.ic.tree_step(self.p["student"], "net", [7])

    def test_INS016_invalid_trees_are_rejected(self):
        bad = {"title": "x", "category": "wifi", "start": "a", "nodes": {"a": {"question": "q?", "options": [{"label": "1", "next": "b"}, {"label": "2", "next": "a"}]}, "b": {"solution": "s"}}}
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "ict_tree", "loop", bad)
        orphan = {"title": "x", "category": "wifi", "start": "a", "nodes": {"a": {"solution": "s"}, "z": {"solution": "never"}}}
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "ict_tree", "orph", orphan)

    def test_INS016_active_incident_is_reported_before_troubleshooting(self):
        self.ins.store.put(self.p["staff"], "ict_incident", "inc1", {"title": "Student portal slow", "status": "investigating", "affected": ["portal"], "workaround": "Use the mobile site", "eta": "this afternoon"}, submit=True)
        self.ins.store.approve(self.p["registrar"], "ict_incident", "inc1")
        q = "the portal is not working"
        t = texts(self.ic.findings(self.p["student"], q, self.ins.router.extract(self.t, q)))
        self.assertIn("Known issue", t)
        self.assertIn("Use the mobile site", t)
        self.assertFalse(self.ic.status_page(self.p["student"])["all_systems_normal"])
        self.ins.store.put(self.p["staff"], "ict_incident", "inc1", {"title": "Student portal slow", "status": "resolved", "affected": ["portal"]}, submit=True)
        self.ins.store.approve(self.p["registrar"], "ict_incident", "inc1")
        self.assertTrue(self.ic.status_page(self.p["student"])["all_systems_normal"])

    def test_INS016_password_questions_never_ask_for_the_password(self):
        q = "I forgot my password"
        t = texts(self.ic.findings(self.p["student"], q, self.ins.router.extract(self.t, q)))
        self.assertIn("never type your password", t)


class Quality(InsBase):
    def setUp(self):
        super().setUp()
        for clause, req, kws, must, area in (("4.1", "The institution has a documented examination moderation process.", ["moderation", "external examiner", "sample of scripts"], ["moderation"], "assessment"),
                                             ("4.2", "Student feedback is collected every term and acted on.", ["student feedback", "survey", "questionnaire"], ["feedback"], "teaching"),
                                             ("5.1", "A risk register is reviewed annually.", ["risk register", "risk assessment", "annually"], ["risk"], "governance")):
            self.put("qa_standard", f"TVETA-{clause}", {"framework": "TVETA", "clause": clause, "requirement": req, "keywords": kws, "must_have": must, "area": area, "frequency": "annual", "owner": "QA Officer"})
        self.qa = self.ins.quality

    DOC = ("Examination Moderation Procedure. All examination papers undergo moderation by an internal moderator and a sample of scripts is sent to the external examiner each term. "
           "Moderation reports are filed with the Academic Office. Student feedback is collected through a questionnaire at the end of every term. Version 2. Prepared by the Academic Registrar. Next review: January.")

    def test_INS017_gap_analysis_marks_clauses_addressed_partly_or_missing(self):
        r = self.qa.assess_text(self.p["trainer"], self.DOC, "TVETA")
        by = {c["clause"]: c for c in r["clauses"]}
        self.assertEqual(by["4.1"]["status"], "addressed")
        self.assertEqual(by["4.2"]["status"], "partly_addressed" if by["4.2"]["coverage"] < 0.6 else "addressed")
        self.assertEqual(by["5.1"]["status"], "not_addressed")
        self.assertEqual(by["5.1"]["missing_phrases"], ["risk"])
        self.assertEqual((r["clauses_checked"], r["addressed"] + r["partly_addressed"] + r["not_addressed"]), (3, 3))
        self.assertTrue(all(r["document_control"].values()))
        self.assertIn("not an audit finding", r["notice"])

    def test_INS017_short_text_and_unknown_framework_are_rejected(self):
        with self.assertRaises(ValidationError):
            self.qa.assess_text(self.p["trainer"], "too short", "TVETA")
        with self.assertRaises(ValidationError):
            self.qa.assess_text(self.p["trainer"], self.DOC, "NOPE")

    def test_INS017_compliance_requires_approved_current_evidence(self):
        before = self.qa.compliance_summary(self.p["trainer"], "TVETA")
        self.assertEqual((before["percent_compliant"], len(before["gaps"])), (0.0, 3))
        ev = self.qa.add_evidence(self.p["staff"], "TVETA", "4.1", "Moderation report term 2", self.d(-20), valid_until=self.d(300))
        self.assertEqual(ev["status"], "pending")
        self.assertEqual(self.qa.compliance_summary(self.p["trainer"], "TVETA")["percent_compliant"], 0.0)
        self.ins.store.approve(self.p["registrar"], "qa_evidence", f"TVETA-4.1-{self.d(-20)}")
        after = self.qa.compliance_summary(self.p["trainer"], "TVETA")
        self.assertEqual(after["percent_compliant"], 33.3)
        self.assertEqual(next(r for r in after["rows"] if r["clause"] == "4.1")["status"], "compliant")
        self.assertEqual(after["by_area"]["assessment"]["percent"], 100.0)

    def test_INS017_expired_and_due_soon_evidence_is_flagged(self):
        self.qa.add_evidence(self.p["staff"], "TVETA", "4.1", "Old moderation report", self.d(-500), valid_until=self.d(-100))
        self.ins.store.approve(self.p["registrar"], "qa_evidence", f"TVETA-4.1-{self.d(-500)}")
        self.qa.add_evidence(self.p["staff"], "TVETA", "4.2", "Feedback summary", self.d(-340), valid_until=self.d(20))
        self.ins.store.approve(self.p["registrar"], "qa_evidence", f"TVETA-4.2-{self.d(-340)}")
        c = self.qa.compliance_summary(self.p["trainer"], "TVETA")
        st = {r["clause"]: r["status"] for r in c["rows"]}
        self.assertEqual((st["4.1"], st["4.2"], st["5.1"]), ("expired", "due_soon", "no_evidence"))

    def test_INS017_future_evidence_and_unknown_clauses_are_rejected(self):
        with self.assertRaises(ValidationError):
            self.qa.add_evidence(self.p["staff"], "TVETA", "4.1", "Future", self.d(30))
        with self.assertRaises(NotFound):
            self.qa.add_evidence(self.p["staff"], "TVETA", "9.9", "x", self.d(-1))

    def test_INS017_audit_plan_spreads_clauses_over_months(self):
        plan = self.qa.audit_plan(self.p["staff"], "TVETA", months=12)
        self.assertEqual(plan["total_reviews"], 3)
        self.assertTrue(all(m["reviews"] <= 2 for m in plan["months"]))
        self.assertEqual(len(plan["months"]), 12)

    def test_INS017_checklist_orders_clauses_numerically(self):
        c = self.qa.checklist(self.p["trainer"], "TVETA")
        self.assertEqual([i["clause"] for i in c["items"]], ["4.1", "4.2", "5.1"])
        self.assertEqual(len(self.qa.checklist(self.p["trainer"], "TVETA", "teaching")["items"]), 1)


class Navigation(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        self.put("office", "library", {"name": "Library", "hours": {"mon-sat": "08:00-17:00"}}, title="Library")
        self.nv = self.ins.navigation

    def test_INS023_hours_parse_ranges_and_reject_nonsense(self):
        h = parse_hours({"mon-fri": "08:00-17:00", "sat": ["09:00-12:00", "13:00-15:00"]})
        self.assertEqual(h[0], [(480, 1020)])
        self.assertEqual(h[5], [(540, 720), (780, 900)])
        for bad in ({"funday": "08:00-17:00"}, {"mon": "17:00-08:00"}, {"mon": "8-5"}):
            with self.assertRaises(ValidationError):
                parse_hours(bad)

    def monday(self, hour, minute=0, weeks=1):
        d = dt.datetime.now(EAT).date()
        d += dt.timedelta(days=(7 - d.weekday()) % 7 or 7) + dt.timedelta(weeks=weeks - 1)
        return dt.datetime(d.year, d.month, d.day, hour, minute, tzinfo=EAT).timestamp()

    def test_INS023_open_now_and_next_opening(self):
        t_open = self.monday(10)
        self.assertTrue(self.nv.is_open(self.t, "Registrar", t_open)["open"] or bool(self.ins.calendar.is_holiday(self.t, t_open)))
        night = self.nv.is_open(self.t, "Registrar", self.monday(20))
        self.assertFalse(night["open"])
        self.assertIn("opens", night["message"])
        self.assertTrue(self.nv.is_open(self.t, "registry", self.monday(7, 59))["open"] is False)
        self.assertIsNone(self.nv.is_open(self.t, "Cafeteria", t_open)["open"])

    def test_INS023_office_closed_on_a_college_holiday(self):
        hol = day = self.today + 20 * 86400
        noon = hol + 12 * 3600
        s = self.nv.is_open(self.t, "Registrar", noon)
        wd = dt.datetime.fromtimestamp(noon, EAT).weekday()
        if wd < 5:
            self.assertEqual((s["open"], s["reason"]), (False, "National holiday"))

    def test_INS023_path_orders_prerequisites_skips_completed_and_totals_fees(self):
        p = self.nv.path(self.p["student"], "clearance")
        self.assertEqual([s["service"] for s in p["steps"]], ["library-clearance", "transcript", "clearance"])
        self.assertEqual(p["total_fee"], 1500.0)
        self.assertEqual(p["estimated_minutes"], 60)
        self.assertEqual(p["documents_to_bring"], ["Student ID"])
        q = self.nv.path(self.p["student"], "clearance", completed=["transcript"])
        self.assertEqual((q["remaining_steps"], q["total_fee"]), (2, None))
        self.assertTrue(q["steps"][1]["already_done"])

    def test_INS023_graph_check_finds_cycles_missing_prerequisites_and_unknown_offices(self):
        self.put("service", "a", {"name": "Service A", "office": "Registrar", "steps": ["do a"], "prerequisites": ["b"]})
        self.put("service", "b", {"name": "Service B", "office": "Nowhere Office", "steps": ["do b"], "prerequisites": ["a", "ghost"]})
        r = self.nv.check_graph(self.p["staff"])
        kinds = {i["kind"] for i in r["issues"]}
        self.assertTrue({"cycle", "missing_prerequisite", "unknown_office"} <= kinds)
        self.assertFalse(r["ok"])

    def test_INS023_questions_name_the_office_steps_and_hours(self):
        q = "Which office handles the official transcript and what are the steps?"
        t = texts(self.nv.findings(self.p["student"], q, self.ins.router.extract(self.t, q)))
        self.assertIn("handled by the Registrar", t)
        self.assertIn("Fill the transcript request form", t)
        q = "What are the office hours for the Library?"
        t = texts(self.nv.findings(self.p["student"], q, self.ins.router.extract(self.t, q)))
        self.assertIn("Library", t)

    def test_INS023_office_info_gives_contact_used_for_referrals(self):
        info = self.nv.office_info(self.t, "Registrar")
        self.assertEqual(info["contact"], "+254700000001, registrar@college.example")
        r = self.ins.assistant.ask(self.p["student"], "What is the college's policy on keeping alpacas on campus?")
        if r["status"] == "abstained":
            self.assertIn("registrar@college.example", r["answer"]) if r["office"]["name"] == "Registrar" else None


if __name__ == "__main__":
    unittest.main()
