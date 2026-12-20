"""Shared fixture for the INS tests: an app with users in every role and a seeded, *approved* college (calendar, programmes, units, fees, rules, services ...), so each test exercises
the real approval path instead of poking rows into tables.  Dates are relative to the real clock so the suite never goes stale."""
from __future__ import annotations

import datetime as dt
import unittest

from silas.api.app import create_wsgi
from silas.ins.common import EAT, day_start, to_date
from tests.helpers import make_app, make_user
from tests.test_api import Client

POLICY_TEXT = b"""STUDENT CONDUCT POLICY

1. Purpose
This policy sets the standards of conduct expected of every student of the college.

2. Examinations
2.1 A student must carry a valid student identity card into every examination room.
2.2 A student shall not bring a mobile phone into an examination room.
2.3 A student found cheating will be suspended for one term and the paper will be cancelled.
2.4 A student may appeal an examination result within 14 days of its release.

3. Attendance
3.1 A student must attend at least 75% of scheduled classes to be eligible for examinations.
"""


def iso(ts: float) -> str:
    return dt.datetime.fromtimestamp(ts, EAT).strftime("%Y-%m-%d")


class InsBase(unittest.TestCase):
    def setUp(self):
        self.app = make_app()
        self.app.start()
        self.t = self.app.settings.default_tenant
        self.users = {r: make_user(self.app, r, r + "1") for r in ("student", "trainer", "staff", "registrar", "admin")}
        self.users["staff2"] = make_user(self.app, "staff", "staff2")
        self.users["student2"] = make_user(self.app, "student", "student2")
        self.p = self.users
        self.ins = self.app.ins
        self.wsgi = create_wsgi(self.app)
        self.c = {r: Client(self.wsgi, self.app.tokens.issue(p)) for r, p in self.users.items()}
        self.today = day_start(dt.datetime.now(EAT).date())

    def tearDown(self):
        self.app.stop()

    # -- records go through draft -> pending -> approved like production
    def put(self, kind, key, data, title=None, **kw):
        s = self.ins.store
        s.put(self.p["staff"], kind, key, data, title=title, submit=True, **kw)
        return s.approve(self.p["registrar"], kind, key)

    def d(self, days: int) -> str:
        return iso(self.today + days * 86400)

    def seed_calendar(self):
        self.put("calendar_event", "TERM-NOW", {"category": "term", "start": self.d(-30), "end": self.d(40), "term": 3}, title="Term 3")
        self.put("calendar_event", "TERM-NEXT", {"category": "term", "start": self.d(80), "end": self.d(150), "term": 1}, title="Term 1 next year")
        self.put("calendar_event", "EXAMS", {"category": "exam", "start": self.d(30), "end": self.d(38)}, title="End of term examinations")
        self.put("calendar_event", "MIDBREAK", {"category": "break", "start": self.d(10), "end": self.d(14)}, title="Mid-term break")
        self.put("calendar_event", "FEEDL", {"category": "deadline", "start": self.d(5)}, title="Fee payment deadline")
        self.put("calendar_event", "HOL", {"category": "holiday", "start": self.d(20)}, title="National holiday")
        self.put("calendar_event", "MARKS", {"category": "marks", "start": self.d(42)}, title="Marks submission deadline")

    def seed_academic(self):
        self.put("course", "BUS101", {"title": "Principles of Management", "credits": 3, "offered_terms": [1, 3], "learning_outcomes": ["Explain the functions of management", "Apply planning tools"], "assessment_scheme": "default"})
        self.put("course", "BUS201", {"title": "Organisational Behaviour", "credits": 3, "prerequisites": ["BUS101"], "learning_outcomes": ["Describe motivation theories"]})
        self.put("course", "BUS301", {"title": "Strategic Management", "credits": 4, "prerequisites": ["BUS201"], "corequisites": ["BUS302"]})
        self.put("course", "BUS302", {"title": "Business Research", "credits": 3, "prerequisites": ["BUS101"]})
        self.put("programme", "DBM", {"name": "Diploma in Business Management", "level": "diploma", "duration_months": 24, "mode": ["full-time", "evening"], "intakes": ["January", "September"],
                                      "units": [{"code": "BUS101", "term": 1}, {"code": "BUS201", "term": 2}, {"code": "BUS302", "term": 2}, {"code": "BUS301", "term": 3}], "credits_required": 13,
                                      "career_paths": ["Supervisor", "Office manager"], "department": "Business"}, title="Diploma in Business Management")
        self.put("programme", "CBM", {"name": "Certificate in Business Management", "level": "certificate", "duration_months": 12, "mode": ["full-time"], "intakes": ["January"], "units": [{"code": "BUS101", "term": 1}]},
                 title="Certificate in Business Management")
        self.put("admission_requirement", "DBM", {"programme_code": "DBM", "min_mean_grade": "C-", "subjects": [{"name": "English", "min_grade": "C-"}, {"name": "Mathematics", "min_grade": "D+", "any_of": ["Business Studies"]}],
                                                  "documents": ["KCSE certificate", "National ID"], "application_fee": 1000,
                                                  "alt_routes": [{"name": "Certificate bridging", "description": "Complete the Certificate in Business Management first.", "min_mean_grade": "D"}]})
        self.put("registration_rule", "new", {"student_type": "new", "steps": [{"title": "Pay the registration fee", "office": "Finance Office", "deadline_event": "FEEDL"}, {"title": "Collect your student ID", "office": "Registrar", "documents": ["Fee receipt"]}],
                                             "min_credits": 3, "max_credits": 24})
        self.put("assessment_scheme", "default", {"components": [{"name": "CAT", "kind": "cat", "weight": 15, "count": 2, "max_mark": 30}, {"name": "Assignment", "kind": "assignment", "weight": 15, "max_mark": 20}, {"name": "Exam", "kind": "exam", "weight": 70}],
                                                  "pass_mark": 40, "min_exam_mark": 30, "grade_scale": "default", "supplementary_range": [35, 39]})
        self.put("grading_scale", "default", {"bands": [{"min": 70, "grade": "A", "points": 4, "descriptor": "Distinction"}, {"min": 60, "grade": "B", "points": 3}, {"min": 50, "grade": "C", "points": 2}, {"min": 40, "grade": "D", "points": 1}, {"min": 0, "grade": "E", "points": 0}],
                                              "classification": [{"min_gpa": 3.5, "name": "Distinction"}, {"min_gpa": 2.5, "name": "Credit"}, {"min_gpa": 1.0, "name": "Pass"}]})
        self.put("exam_rule", "ELIG", {"category": "eligibility", "text": "A student must attend at least 75% of classes and clear fees to sit examinations.", "numbers": {"min_attendance_pct": 75, "requires_fee_clearance": True}})
        self.put("exam_rule", "MAL", {"category": "malpractice", "text": "Cheating in an examination leads to cancellation of the paper.", "penalty": "Suspension for one term."})
        self.put("exam_slot", "BUS101-A", {"course_code": "BUS101", "date": self.d(30), "start_time": "09:00", "end_time": "11:00", "venue": "Main Hall"})
        self.put("exam_slot", "BUS302-A", {"course_code": "BUS302", "date": self.d(30), "start_time": "10:00", "end_time": "12:00", "venue": "Hall B"})
        self.put("fee_item", "T-DBM", {"name": "Tuition - DBM", "category": "tuition", "amount": 45000, "per": "term", "programme_codes": ["DBM"]})
        self.put("fee_item", "T-CBM", {"name": "Tuition - CBM", "category": "tuition", "amount": 30000, "per": "term", "programme_codes": ["CBM"]})
        self.put("fee_item", "REG", {"name": "Registration fee", "category": "registration", "amount": 2500, "per": "once"})
        self.put("fee_item", "TRANSCRIPT", {"name": "Transcript fee", "category": "certificate", "amount": 1500, "per": "once", "mandatory": False})
        self.put("fee_policy", "default", {"refund_bands": [{"within_days": 14, "percent": 75}, {"within_days": 28, "percent": 50}], "refund_admin_fee": 500, "late_fee": {"percent": 2, "period_days": 7, "grace_days": 7, "cap_percent": 10},
                                          "instalments": {"min_first_percent": 50, "max_count": 3}, "payment_channels": [{"name": "M-Pesa Paybill", "details": "Paybill 123456, account = admission number"}],
                                          "scholarships": [{"name": "Merit bursary", "criteria": "Mean grade B or above", "percent": 25, "min_mean_grade": "B"}, {"name": "Hardship fund", "criteria": "Demonstrated need", "amount": 10000, "need_based": True}]})

    def seed_services(self):
        self.put("office", "registrar", {"name": "Registrar", "location": "Admin block", "email": "registrar@college.example", "phone": "+254700000001", "hours": {"mon-fri": "08:00-17:00"}, "aliases": ["registry"]}, title="Registrar")
        self.put("office", "finance", {"name": "Finance Office", "location": "Admin block", "phone": "+254700000002", "hours": {"mon-fri": "08:00-16:00"}}, title="Finance Office")
        self.put("service", "transcript", {"name": "Official transcript", "office": "Registrar", "steps": ["Fill the transcript request form", "Pay the transcript fee", "Collect after processing"], "documents": ["Student ID"],
                                          "fee_key": "TRANSCRIPT", "sla_days": 5, "keywords": ["transcript", "academic record"], "required_details": ["full_name", "admission_number"], "minutes": 20})
        self.put("service", "clearance", {"name": "Graduation clearance", "office": "Registrar", "steps": ["Collect the clearance form", "Get signatures"], "prerequisites": ["library-clearance", "transcript"], "keywords": ["clearance"], "minutes": 30})
        self.put("service", "library-clearance", {"name": "Library clearance", "office": "Library", "steps": ["Return all books"], "keywords": ["library clearance"], "minutes": 10})
        self.put("playbook", "pw", {"domain": "ict", "title": "Reset portal password", "triggers": ["forgot password", "reset my password"], "steps": ["Open the portal and choose Forgot password", "Use your student e-mail"],
                                   "office": "ICT Helpdesk", "escalate_when": ["the reset e-mail does not arrive in 15 minutes"]})
        self.put("playbook", "marks", {"domain": "trainer_support", "title": "Submit marks", "triggers": ["submit marks", "marks submission"], "steps": ["Enter marks in the portal", "Print and sign the mark sheet"], "office": "Academic Office"})

    def seed_policy_doc(self):
        kn = self.app.knowledge
        src = kn.repo.register_source(self.p["staff"], "Policies", classification="internal", trust=0.9)
        r = kn.repo.ingest(self.p["staff"], src["id"], "conduct.txt", POLICY_TEXT, title="Student Conduct Policy", doc_type="policy")
        req = kn.repo.request_approval(self.p["staff"], r.document_id)
        kn.repo.decide_approval(self.p["registrar"], req["id"], True, "ok")
        return r.document_id
