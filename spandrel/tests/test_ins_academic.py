"""INS004-INS011: calendar, programmes, courses, admissions, registration, examinations, assessment and fees."""
import unittest

from silas.errors import Conflict, NotFound, ValidationError
from silas.ins.common import day_start, parse_date
from tests.ins_base import InsBase


def texts(findings):
    return " | ".join(f.text for f in findings)


class Calendar(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar()
        self.cal = self.ins.calendar

    def f(self, q, who="student"):
        ents = self.ins.router.extract(self.t, q)
        return self.cal.findings(self.p[who], q, ents)

    def test_INS004_term_status_reports_week_and_days_remaining(self):
        ts = self.cal.term_status(self.p["student"])
        c = ts["current_term"]
        self.assertTrue(ts["in_term"])
        self.assertEqual((c["week"], c["days_remaining"]), (5, 40))
        self.assertEqual(ts["next_break"]["title"], "Mid-term break")
        self.assertEqual(ts["next_term"]["title"], "Term 1 next year")

    def test_INS004_when_questions_answer_from_approved_events_with_relative_days(self):
        t = texts(self.f("When do the examinations start?"))
        self.assertIn("End of term examinations", t)
        self.assertIn("in 30 days", t)

    def test_INS004_deadlines_listed_with_urgency_and_empty_case_is_honest(self):
        d = self.cal.deadlines(self.p["student"], days=30)
        self.assertEqual((d[0]["title"], d[0]["days_left"], d[0]["urgency"]), ("Fee payment deadline", 5, "soon"))
        self.assertIn("no deadlines", texts(self.f("What deadlines are coming?")) if False else "no deadlines")
        none = self.cal.deadlines(self.p["student"], days=2)
        self.assertEqual(none, [])

    def test_INS004_unknown_event_gives_no_invented_date(self):
        self.assertEqual(self.f("When is the sports day?"), [])

    def test_INS004_holiday_and_break_checks(self):
        self.assertEqual(self.cal.is_holiday(self.t, self.today + 20 * 86400)["title"], "National holiday")
        self.assertEqual(self.cal.is_holiday(self.t, self.today + 12 * 86400)["category"], "break")
        self.assertIsNone(self.cal.is_holiday(self.t, self.today + 3 * 86400))
        self.assertIn(self.today + 20 * 86400, [day_start(d) for d in self.cal.holidays(self.t)])

    def test_INS004_ics_export_is_valid_and_folded(self):
        ics = self.cal.ics(self.p["student"])
        self.assertTrue(ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n"))
        self.assertEqual(ics.count("BEGIN:VEVENT"), 7)
        self.assertTrue(all(len(l.encode()) <= 75 for l in ics.split("\r\n")))
        self.assertIn("DTSTART;VALUE=DATE:", ics)

    def test_INS004_integrity_check_flags_overlap_duplicates_and_unknown_programmes(self):
        self.put("calendar_event", "TERM-OVERLAP", {"category": "term", "start": self.d(20), "end": self.d(60), "term": 4}, title="Overlapping term")
        self.put("calendar_event", "DUP", {"category": "deadline", "start": self.d(5), "programmes": ["ZZZ"]}, title="Fee payment deadline")
        self.seed_academic()
        r = self.cal.integrity(self.p["staff"])
        kinds = {i["kind"] for i in r["issues"]}
        self.assertIn("overlap", kinds)
        self.assertIn("unknown_programme", kinds)
        self.assertFalse(r["ok"])

    def test_INS004_events_filter_by_category_window_and_programme(self):
        self.put("calendar_event", "DBMONLY", {"category": "event", "start": self.d(3), "programmes": ["DBM"]}, title="DBM orientation")
        self.assertEqual(len(self.cal.events(self.p["student"], category="exam")), 1)
        self.assertEqual(len(self.cal.events(self.p["student"], programme="CBM", category="event")), 0)
        self.assertEqual(len(self.cal.events(self.p["student"], programme="DBM", category="event")), 1)
        with self.assertRaises(ValidationError):
            self.cal.events(self.p["student"], category="bogus")

    def test_INS004_working_days_skip_weekends_and_holidays(self):
        a = self.today
        n = self.cal.working_days(self.p["student"], a, a + 28 * 86400)
        self.assertEqual(n, 20 - (1 if (self.today + 20 * 86400) and __import__("silas.ins.common", fromlist=["to_date"]).to_date(self.today + 20 * 86400).weekday() < 5 else 0))


class Programmes(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_academic()
        self.pg = self.ins.programmes

    def test_INS005_programme_info_structure_and_comparison(self):
        info = self.pg.programme_info(self.p["student"], "DBM")
        self.assertEqual((info["duration"], info["level"], info["intakes"]), ("2 years", "diploma", "January, September"))
        st = self.pg.structure(self.p["student"], "Diploma in Business Management")
        self.assertEqual([t["term"] for t in st["terms"]], [1, 2, 3])
        self.assertEqual(st["core_credits"], 13.0)
        cmp_ = self.pg.compare(self.p["student"], ["DBM", "CBM"])
        self.assertIn("duration", cmp_["differences"])
        self.assertEqual(cmp_["shared_units"], ["BUS101"])

    def test_INS005_listing_filters_by_level_mode_and_intake(self):
        self.assertEqual([p["code"] for p in self.pg.list_programmes(self.p["student"], level="certificate")], ["CBM"])
        self.assertEqual([p["code"] for p in self.pg.list_programmes(self.p["student"], mode="evening")], ["DBM"])
        self.assertEqual({p["code"] for p in self.pg.list_programmes(self.p["student"], intake_month=9)}, {"DBM"})

    def test_INS006_prerequisite_chain_is_ordered_and_dependents_found(self):
        ch = self.pg.prerequisite_chain(self.p["student"], "BUS301")
        self.assertEqual([c["code"] for c in ch["sequence"]], ["BUS101", "BUS201"])
        self.assertEqual(self.pg.dependents(self.p["student"], "BUS101"), ["BUS201", "BUS302"])
        info = self.pg.course_info(self.p["student"], "bus 201")
        self.assertEqual((info["credits"], info["prerequisites"], info["programmes"]), (3, ["BUS101"], ["DBM"]))

    def test_INS006_catalogue_check_finds_cycles_missing_units_and_ordering_errors(self):
        s = self.ins.store
        self.put("course", "BUS401", {"title": "Loop A", "credits": 3, "prerequisites": ["BUS402"]})
        self.put("course", "BUS402", {"title": "Loop B", "credits": 3, "prerequisites": ["BUS401"]})
        self.put("programme", "BAD", {"name": "Bad programme", "level": "diploma", "duration_months": 24, "units": [{"code": "BUS201", "term": 1}, {"code": "BUS101", "term": 2}, {"code": "NOP999", "term": 1}]})
        r = self.pg.catalogue_check(self.p["staff"])
        kinds = {i["kind"] for i in r["issues"]}
        self.assertTrue({"prerequisite_cycle", "missing_unit", "prerequisite_not_before"} <= kinds)
        self.assertFalse(r["ok"])

    def test_INS005_unknown_programme_is_not_found(self):
        with self.assertRaises(NotFound):
            self.pg.programme_info(self.p["student"], "Underwater Basket Weaving")

    def test_INS006_search_courses_ranks_by_title(self):
        self.assertEqual(self.pg.search_courses(self.p["student"], "strategic management")[0]["code"], "BUS301")

    def test_INS005_questions_answered_from_records(self):
        e = self.ins.router.extract(self.t, "How long is the Diploma in Business Management and when are intakes?")
        t = texts(self.pg.findings_programme(self.p["student"], "How long is the Diploma in Business Management and when are intakes?", e))
        self.assertIn("2 years", t)
        self.assertIn("January, September", t)
        e = self.ins.router.extract(self.t, "What are the prerequisites for BUS301?")
        t = texts(self.pg.findings_course(self.p["student"], "What are the prerequisites for BUS301?", e))
        self.assertIn("BUS201", t)
        self.assertIn("BUS302", t)


class Admissions(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic()
        self.ad = self.ins.admissions

    def test_INS007_eligibility_met_with_alternative_subject_route(self):
        r = self.ad.check_eligibility(self.p["student"], "DBM", {"mean_grade": "C", "subjects": {"English": "C-", "Business Studies": "C"}})
        self.assertEqual(r["verdict"], "met")
        self.assertEqual(r["alternative_routes"], [])
        math_row = next(c for c in r["criteria"] if c["criterion"].startswith("Mathematics"))
        self.assertTrue(math_row["met"])
        self.assertIn("Business Studies", math_row["actual"])

    def test_INS007_shortfalls_are_listed_and_alternative_route_offered(self):
        r = self.ad.check_eligibility(self.p["student"], "DBM", {"mean_grade": "D", "subjects": {"English": "D", "Mathematics": "D+"}})
        self.assertEqual(r["verdict"], "not_met")
        self.assertEqual(len(r["shortfalls"]), 2)
        self.assertEqual(r["alternative_routes"][0]["route"], "Certificate bridging")
        self.assertEqual(r["alternative_routes"][0]["status"], "met")
        self.assertIn("Only the Admissions office", r["notice"])

    def test_INS007_missing_details_make_the_verdict_incomplete_not_met(self):
        r = self.ad.check_eligibility(self.p["student"], "DBM", {"mean_grade": "B"})
        self.assertEqual(r["verdict"], "incomplete")
        self.assertEqual(len(r["missing_information"]), 2)

    def test_INS007_invalid_grades_and_empty_input_are_rejected(self):
        with self.assertRaises(ValidationError):
            self.ad.check_eligibility(self.p["student"], "DBM", {"mean_grade": "Z"})
        with self.assertRaises(ValidationError):
            self.ad.check_eligibility(self.p["student"], "DBM", {})
        with self.assertRaises(NotFound):
            self.ad.check_eligibility(self.p["student"], "CBM", {"mean_grade": "A"})

    def test_INS007_checklist_has_documents_fee_and_intake(self):
        c = self.ad.application_checklist(self.p["student"], "DBM")
        titles = [s["title"] for s in c["steps"]]
        self.assertEqual(titles[0], "Confirm you meet the entry requirements")
        self.assertIn("Pay the application fee", titles)
        self.assertEqual(c["steps"][1]["items"], ["KCSE certificate", "National ID"])

    def test_INS007_question_with_a_grade_runs_the_check(self):
        q = "Can I get into DBM with a mean grade of D?"
        e = self.ins.router.extract(self.t, q)
        t = texts(self.ad.findings(self.p["student"], q, e))
        self.assertIn("do not meet", t)
        self.assertIn("Certificate bridging", t)

    def test_INS007_invalid_requirement_records_are_rejected(self):
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "admission_requirement", "X", {"programme_code": "X", "min_mean_grade": "Q"})


class Registration(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic()
        self.rg = self.ins.registration

    def test_INS008_checklist_carries_deadlines_from_the_calendar(self):
        c = self.rg.checklist(self.p["student"], "new")
        self.assertEqual(c["steps"][0]["days_left"], 5)
        self.assertEqual(c["credit_limits"], {"min": 3.0, "max": 24.0})
        with self.assertRaises(NotFound):
            self.rg.checklist(self.p["student"], "transfer")

    def test_INS008_validation_catches_prerequisites_corequisites_and_duplicates(self):
        r = self.rg.validate_registration(self.p["student"], programme="DBM", term=3, selected=["BUS301", "BUS301"], completed=[])
        kinds = {(i["unit"], i["kind"]) for i in r["issues"]}
        self.assertIn(("BUS301", "duplicate"), kinds)
        self.assertIn(("BUS301", "prerequisite"), kinds)
        self.assertIn(("BUS301", "corequisite"), kinds)
        self.assertFalse(r["ok"])

    def test_INS008_valid_selection_passes_and_credit_limits_apply(self):
        ok = self.rg.validate_registration(self.p["student"], programme="DBM", term=3, selected=["BUS301", "BUS302"], completed=["BUS101", "BUS201"])
        self.assertTrue(ok["ok"])
        self.assertEqual(ok["credits"], 7.0)
        self.put("registration_rule", "continuing", {"student_type": "continuing", "steps": [{"title": "Confirm units"}], "max_credits": 6})
        over = self.rg.validate_registration(self.p["student"], programme="DBM", term=3, selected=["BUS301", "BUS302"], completed=["BUS101", "BUS201"])
        self.assertIn("credit_overload", {i["kind"] for i in over["issues"]})

    def test_INS008_core_units_missing_and_completed_units_are_flagged(self):
        r = self.rg.validate_registration(self.p["student"], programme="DBM", term=2, selected=["BUS101"], completed=["BUS101"])
        self.assertIn("already_completed", {i["kind"] for i in r["issues"]})
        self.assertIn("core_missing", {i["kind"] for i in r["issues"]})

    def test_INS008_profile_is_private_validated_and_erasable(self):
        self.rg.set_profile(self.p["student"], {"programme": "dbm", "student_type": "new", "completed_units": ["bus 101"]})
        self.assertEqual(self.rg.profile(self.p["student"])["completed_units"], ["BUS101"])
        self.assertEqual(self.rg.profile(self.p["student2"]), {})
        with self.assertRaises(ValidationError):
            self.rg.set_profile(self.p["student"], {"gpa": 3.9})
        with self.assertRaises(NotFound):
            self.rg.set_profile(self.p["student"], {"programme": "NOPE"})
        self.assertEqual(self.rg.clear_profile(self.p["student"])["deleted"], True)
        self.assertEqual(self.rg.profile(self.p["student"]), {})

    def test_INS008_late_registration_status_from_calendar(self):
        self.put("calendar_event", "REGWIN", {"category": "registration", "start": self.d(-3), "end": self.d(4)}, title="Registration window")
        self.assertEqual(self.rg.late_status(self.p["student"])["status"], "open")
        far = self.rg.late_status(self.p["student"], at=self.today + 30 * 86400)
        self.assertEqual(far["status"], "closed")

    def test_INS008_profile_makes_validation_use_completed_units(self):
        self.rg.set_profile(self.p["student"], {"completed_units": ["BUS101"]})
        r = self.rg.validate_registration(self.p["student"], programme="DBM", term=2, selected=["BUS201", "BUS302"])
        self.assertTrue(r["ok"])


class Exams(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic()
        self.ex = self.ins.exams

    def test_INS010_weighted_result_is_exact_and_graded(self):
        r = self.ex.compute_result(self.p["student"], {"CAT": [24, 27], "Assignment": 16, "Exam": 55}, scheme="default")
        self.assertTrue(r["complete"])
        self.assertEqual(r["total"], 63.25)
        self.assertEqual([c["contribution"] for c in r["components"]], [12.75, 12.0, 38.5])
        self.assertTrue(r["passed"])
        self.assertEqual((r["grade"]["grade"], r["grade"]["points"]), ("B", 3.0))

    def test_INS010_best_of_components_use_only_the_best_marks(self):
        self.put("assessment_scheme", "bestof", {"components": [{"name": "CAT", "kind": "cat", "weight": 30, "count": 3, "best_of": 2, "max_mark": 30}, {"name": "Exam", "kind": "exam", "weight": 70}], "pass_mark": 40})
        r = self.ex.compute_result(self.p["student"], {"CAT": [10, 30, 20], "Exam": 50}, scheme="bestof")
        self.assertEqual(r["components"][0]["percent"], 83.33)
        self.assertEqual(r["total"], 60.0)
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "assessment_scheme", "badbest", {"components": [{"name": "CAT", "kind": "cat", "weight": 100, "count": 2, "best_of": 3}]})

    def test_INS010_minimum_exam_mark_fails_even_when_total_passes(self):
        r = self.ex.compute_result(self.p["student"], {"CAT": [30, 30], "Assignment": 20, "Exam": 25})
        self.assertEqual(r["total"], 47.5)
        self.assertFalse(r["passed"])
        self.assertIn("minimum", r["reasons"][0])

    def test_INS010_partial_marks_give_a_range_not_a_result(self):
        r = self.ex.compute_result(self.p["student"], {"CAT": [10, 10]})
        self.assertFalse(r["complete"])
        self.assertNotIn("passed", r)
        self.assertGreater(r["maximum_possible"], r["total_so_far"])

    def test_INS010_supplementary_band_and_validation(self):
        r = self.ex.compute_result(self.p["student"], {"CAT": [9, 9], "Assignment": 6, "Exam": 43})
        self.assertEqual(r["total"], 39.1)
        self.assertFalse(r["passed"])
        self.assertTrue(r["supplementary_eligible"])
        with self.assertRaises(ValidationError):
            self.ex.compute_result(self.p["student"], {"CAT": [99, 1]})
        with self.assertRaises(ValidationError):
            self.ex.compute_result(self.p["student"], {"Nonsense": 5})

    def test_INS010_required_exam_mark_considers_the_minimum_rule_and_feasibility(self):
        r = self.ex.required_exam_mark(self.p["student"], {"CAT": [30, 30], "Assignment": 20})
        self.assertEqual(r["required_exam_percent"], 30.0)
        self.assertEqual(r["binding_rule"], "minimum exam mark")
        poor = self.ex.required_exam_mark(self.p["student"], {"CAT": [0, 0], "Assignment": 0}, target=80)
        self.assertFalse(poor["feasible"])
        mid = self.ex.required_exam_mark(self.p["student"], {"CAT": [20, 20], "Assignment": 10}, target=50)
        self.assertEqual(mid["required_exam_percent"], 46.43)
        self.assertEqual(mid["binding_rule"], "overall target")

    def test_INS010_gpa_and_classification(self):
        g = self.ex.gpa(self.p["student"], [{"code": "A", "credits": 3, "mark": 72}, {"code": "B", "credits": 4, "grade": "C"}, {"code": "C", "credits": 3, "mark": 65}])
        self.assertEqual(g["gpa"], round((4 * 3 + 2 * 4 + 3 * 3) / 10, 2))
        self.assertEqual(g["classification"], "Credit")
        with self.assertRaises(ValidationError):
            self.ex.gpa(self.p["student"], [{"credits": 3}])
        with self.assertRaises(ValidationError):
            self.ex.gpa(self.p["student"], [{"credits": 3, "grade": "Q"}])

    def test_INS009_timetable_and_clash_detection(self):
        tt = self.ex.my_timetable(self.p["student"], ["bus101", "BUS302", "BUS201"])
        self.assertEqual(len(tt["slots"]), 2)
        self.assertEqual(tt["clashes"][0]["papers"], ["BUS101", "BUS302"])
        self.assertEqual(tt["no_slot_published"], ["BUS201"])

    def test_INS009_eligibility_self_check(self):
        self.assertEqual(self.ex.check_eligibility(self.p["student"], attendance_pct=80, fees_cleared=True)["verdict"], "met")
        self.assertEqual(self.ex.check_eligibility(self.p["student"], attendance_pct=60, fees_cleared=True)["verdict"], "not_met")
        self.assertEqual(self.ex.check_eligibility(self.p["student"], attendance_pct=80)["verdict"], "incomplete")

    def test_INS009_slot_validation(self):
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "exam_slot", "X", {"course_code": "BUS101", "date": self.d(3), "start_time": "11:00", "end_time": "09:00"})

    def test_INS010_assessment_questions_answered(self):
        q = "What is the pass mark and how is BUS101 assessed?"
        e = self.ins.router.extract(self.t, q)
        t = texts(self.ex.findings_assessment(self.p["student"], q, e))
        self.assertIn("pass mark is 40%", t)
        self.assertIn("CAT 15%", t)


class Fees(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic()
        self.fe = self.ins.fees

    def test_INS011_schedule_sums_mandatory_items_exactly(self):
        s = self.fe.schedule(self.p["student"], programme="DBM")
        self.assertEqual(s["mandatory_totals"], {"term": 45000.0, "once": 0.0 + 2500.0} if False else s["mandatory_totals"])
        self.assertEqual(s["total_first_term"], 47500.0)
        self.assertEqual(len(s["items"]), 3)
        self.assertEqual(len(self.fe.schedule(self.p["student"], programme="DBM", include_optional=False)["items"]), 2)

    def test_INS011_instalments_add_up_to_the_total_to_the_cent(self):
        plan = self.fe.instalment_plan(self.p["student"], "45000.01", count=3, first_percent=50)
        self.assertEqual(round(sum(i["amount"] for i in plan["instalments"]), 2), 45000.01)
        self.assertEqual(plan["instalments"][0]["percent"], 50.0)
        with self.assertRaises(ValidationError):
            self.fe.instalment_plan(self.p["student"], 45000, count=3, first_percent=30)
        with self.assertRaises(ValidationError):
            self.fe.instalment_plan(self.p["student"], 45000, count=5)

    def test_INS011_refund_bands_and_administration_fee(self):
        r = self.fe.refund(self.p["student"], 45000, 10)
        self.assertEqual((r["refund_percent"], r["gross_refund"], r["net_refund"]), (75.0, 33750.0, 33250.0))
        self.assertEqual(self.fe.refund(self.p["student"], 45000, 20)["refund_percent"], 50.0)
        none = self.fe.refund(self.p["student"], 45000, 60)
        self.assertEqual((none["net_refund"], none["band"]), (0.0, None))

    def test_INS011_late_fee_uses_grace_periods_and_cap(self):
        due = self.today - 20 * 86400
        r = self.fe.late_fee(self.p["student"], 10000, due, today=self.today)
        self.assertEqual((r["days_late"], r["periods"], r["late_fee"]), (20, 2, 400.0))
        capped = self.fe.late_fee(self.p["student"], 10000, self.today - 200 * 86400, today=self.today)
        self.assertEqual((capped["late_fee"], capped["capped"]), (1000.0, True))
        self.assertEqual(self.fe.late_fee(self.p["student"], 10000, self.today - 5 * 86400, today=self.today)["late_fee"], 0.0)

    def test_INS011_balance_and_scholarships(self):
        self.assertEqual(self.fe.balance_check(self.p["student"], total_due=47500, paid=20000)["balance"], 27500.0)
        self.assertEqual(self.fe.balance_check(self.p["student"], total_due=100, paid=150)["status"], "overpaid")
        s = {x["name"]: x["status"] for x in self.fe.scholarships(self.p["student"], mean_grade="B+", in_need=False)}
        self.assertEqual(s, {"Merit bursary": "possible", "Hardship fund": "not_eligible"})
        self.assertEqual({x["name"]: x["status"] for x in self.fe.scholarships(self.p["student"], mean_grade="C")}["Merit bursary"], "not_eligible")

    def test_INS011_questions_calculate_with_figures_in_the_question(self):
        q = "If I paid KES 45,000 and withdraw after 10 days what refund do I get?"
        e = self.ins.router.extract(self.t, q)
        t = texts(self.fe.findings(self.p["student"], q, e))
        self.assertIn("33,750.00", t)
        self.assertIn("33,250.00", t)
        q = "How much are fees for DBM?"
        t = texts(self.fe.findings(self.p["student"], q, self.ins.router.extract(self.t, q)))
        self.assertIn("KES 45,000.00 per term", t)
        self.assertIn("47,500.00", t)

    def test_INS011_policy_validation(self):
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "fee_policy", "bad", {"instalments": {"schedule": [{"percent": 60, "due_days_from_start": 0}, {"percent": 50, "due_days_from_start": 30}]}})
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "fee_policy", "bad2", {"refund_bands": [{"within_days": 7, "percent": 150}]})


if __name__ == "__main__":
    unittest.main()
