"""REST surface of the INS microservice (INS001-INS025).  Mounted under /api/v1/ins/...

Roles: everyone with ``ins.use`` asks the assistant, uses the calculators and checkers, opens service requests and follows their own cases; ``ins.trainer`` (trainer and above) uses the trainer,
quality and document tools; ``ins.manage`` (staff, registrar, admin) maintains institutional records, FAQs, announcements and decision briefs; ``ins.approve`` (registrar, admin) approves
records, FAQs and announcements; ``ins.desk`` works the service desk; ``ins.analytics`` reads usage and performance figures; ``ins.admin`` runs maintenance.
"""
from __future__ import annotations

from ..errors import ValidationError
from ..ins.common import parse_date
from .framework import Response, Router

R = Router()
I = lambda req: req.environ["silas.app"].ins


def _int(req, name, default, lo=0, hi=10**6):
    return max(lo, min(hi, req.q(name, default, int)))


def _date(req, name):
    v = req.q(name)
    if v in (None, ""):
        return None
    ts = parse_date(v)
    if ts is None:
        raise ValidationError(f"'{name}' must be a date (YYYY-MM-DD)")
    return ts


def _file(out):
    data, mime, name = out
    return Response(200, raw=data, content_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ------------------------------------------------------------------ INS001 assistant, routing, history
@R.add("POST", "/ins/ask", permission="ins.use", feature="ins.assistant", codes=["INS001"],
       schema={"question": (str, True, {"min": 2, "max": 1500}), "domain": (str, False, {"max": 40}), "session_id": (str, False, {"max": 80}), "language": (str, False, {"choices": ["en", "sw"], "default": "en"}),
               "rephrase": (bool, False, {"default": False}), "as_of": (str, False, {"max": 20})})
def ask(req, ctx):
    b = ctx.body
    return I(req).assistant.ask(req.principal, b["question"], domain=b.get("domain"), session_id=b.get("session_id"), language=b["language"], as_of=parse_date(b["as_of"]) if b.get("as_of") else None, rephrase=b["rephrase"])


@R.add("POST", "/ins/answers/<qid>/feedback", permission="ins.use", feature="ins.assistant", codes=["INS001"], schema={"helpful": (bool, True), "note": (str, False, {"default": "", "max": 400})})
def answer_feedback(req, ctx):
    return I(req).assistant.feedback(req.principal, req.params["qid"], ctx.body["helpful"], ctx.body["note"])


@R.add("GET", "/ins/history", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def history(req, ctx):
    return {"questions": I(req).assistant.history(req.principal, limit=_int(req, "limit", 30, 1, 100), offset=_int(req, "offset", 0))}


@R.add("DELETE", "/ins/history", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def history_delete(req, ctx):
    return I(req).assistant.delete_history(req.principal)


@R.add("GET", "/ins/domains", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def domains(req, ctx):
    return {"domains": I(req).router.domains(req.principal)}


@R.add("POST", "/ins/route", permission="ins.manage", feature="ins.assistant", codes=["INS001"], schema={"question": (str, True, {"min": 2, "max": 1500})})
def route_explain(req, ctx):
    return I(req).router.explain(req.principal, ctx.body["question"])


# ------------------------------------------------------------------ institutional records (the approved data behind INS004-INS025)
@R.add("GET", "/ins/record-kinds", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def record_kinds(req, ctx):
    return {"kinds": I(req).store.describe_kinds()}


@R.add("GET", "/ins/records", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def records_list(req, ctx):
    return I(req).store.list(req.principal, req.q("kind"), status=req.q("status"), q=req.q("q"), limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/ins/records/search", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def records_search(req, ctx):
    kinds = [k for k in (req.q("kinds") or "").split(",") if k] or None
    return {"results": I(req).store.search(req.principal, req.q("q", ""), kinds=kinds, limit=_int(req, "limit", 20, 1, 50))}


@R.add("GET", "/ins/records/pending", permission="ins.approve", feature="ins.assistant", codes=["INS001"])
def records_pending(req, ctx):
    return {"pending": I(req).store.pending(req.principal)}


@R.add("GET", "/ins/records/stats", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def records_stats(req, ctx):
    return I(req).store.stats(req.principal)


@R.add("GET", "/ins/records/review-due", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def records_review_due(req, ctx):
    return I(req).store.review_due(req.principal, stale_days=_int(req, "stale_days", 365, 30, 3650), expiring_days=_int(req, "expiring_days", 30, 1, 365))


@R.add("GET", "/ins/records/export", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def records_export(req, ctx):
    kinds = [k for k in (req.q("kinds") or "").split(",") if k] or None
    return I(req).store.export(req.principal, kinds)


@R.add("POST", "/ins/records/<kind>/bulk", permission="ins.manage", feature="ins.assistant", codes=["INS001"],
       schema={"items": (list, True, {"max_items": 500}), "submit": (bool, False, {"default": False}), "approve": (bool, False, {"default": False})})
def records_bulk(req, ctx):
    return I(req).store.bulk_put(req.principal, req.params["kind"], ctx.body["items"], submit=ctx.body["submit"], approve=ctx.body["approve"])


@R.add("GET", "/ins/records/<kind>/<key>", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def record_get(req, ctx):
    return I(req).store.get(req.principal, req.params["kind"], req.params["key"], version=_int(req, "version", 0) or None, live=req.q("live", "1") != "0")


@R.add("PUT", "/ins/records/<kind>/<key>", permission="ins.manage", feature="ins.assistant", codes=["INS001"],
       schema={"data": (dict, True), "title": (str, False, {"max": 200}), "effective_from": (str, False, {"max": 20}), "effective_to": (str, False, {"max": 20}), "tags": (list, False, {"max_items": 20}),
               "note": (str, False, {"default": "", "max": 400}), "submit": (bool, False, {"default": False})})
def record_put(req, ctx):
    b = ctx.body
    return I(req).store.put(req.principal, req.params["kind"], req.params["key"], b["data"], title=b.get("title"), effective_from=parse_date(b["effective_from"]) if b.get("effective_from") else None,
                            effective_to=parse_date(b["effective_to"]) if b.get("effective_to") else None, tags=b.get("tags"), note=b["note"], submit=b["submit"])


@R.add("POST", "/ins/records/<kind>/<key>/submit", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def record_submit(req, ctx):
    return I(req).store.submit(req.principal, req.params["kind"], req.params["key"])


@R.add("POST", "/ins/records/<kind>/<key>/approve", permission="ins.approve", feature="ins.assistant", codes=["INS001"], schema={"note": (str, False, {"default": "", "max": 400}), "version": (int, False, {"min": 1})})
def record_approve(req, ctx):
    return I(req).store.approve(req.principal, req.params["kind"], req.params["key"], ctx.body["note"], ctx.body.get("version"))


@R.add("POST", "/ins/records/<kind>/<key>/reject", permission="ins.approve", feature="ins.assistant", codes=["INS001"], schema={"note": (str, True, {"min": 5, "max": 600})})
def record_reject(req, ctx):
    return I(req).store.reject(req.principal, req.params["kind"], req.params["key"], ctx.body["note"])


@R.add("POST", "/ins/records/<kind>/<key>/retire", permission="ins.approve", feature="ins.assistant", codes=["INS001"], schema={"reason": (str, False, {"default": "", "max": 600})})
def record_retire(req, ctx):
    return I(req).store.retire(req.principal, req.params["kind"], req.params["key"], ctx.body["reason"])


@R.add("POST", "/ins/records/<kind>/<key>/rollback", permission="ins.manage", feature="ins.assistant", codes=["INS001"], schema={"to_version": (int, True, {"min": 1}), "note": (str, False, {"default": "", "max": 400})})
def record_rollback(req, ctx):
    return I(req).store.rollback(req.principal, req.params["kind"], req.params["key"], ctx.body["to_version"], ctx.body["note"])


@R.add("DELETE", "/ins/records/<kind>/<key>", permission="ins.approve", feature="ins.assistant", codes=["INS001"])
def record_delete(req, ctx):
    return I(req).store.delete(req.principal, req.params["kind"], req.params["key"])


@R.add("GET", "/ins/records/<kind>/<key>/versions", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def record_versions(req, ctx):
    return {"versions": I(req).store.versions(req.principal, req.params["kind"], req.params["key"])}


@R.add("GET", "/ins/records/<kind>/<key>/diff", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def record_diff(req, ctx):
    return I(req).store.diff(req.principal, req.params["kind"], req.params["key"], _int(req, "from", 1, 1), _int(req, "to", 2, 1))


# ------------------------------------------------------------------ INS002 / INS003 policy and handbook
def _kb_ask(req, ctx, domain, code):
    kb = I(req).kb
    fs, meta = kb.findings(req.principal, ctx.body["question"], domain, top_k=ctx.body["top_k"])
    return {"domain": domain, "answers": [f.to_dict() for f in fs], "warnings": meta["warnings"], "retrieval": meta["retrieval"], "found": bool(fs)}


@R.add("POST", "/ins/policy/ask", permission="ins.use", feature="ins.policy", codes=["INS002"], schema={"question": (str, True, {"min": 3, "max": 1500}), "top_k": (int, False, {"default": 5, "min": 1, "max": 10})})
def policy_ask(req, ctx):
    return _kb_ask(req, ctx, "policy", "INS002")


@R.add("POST", "/ins/handbook/ask", permission="ins.use", feature="ins.handbook", codes=["INS003"], schema={"question": (str, True, {"min": 3, "max": 1500}), "top_k": (int, False, {"default": 5, "min": 1, "max": 10})})
def handbook_ask(req, ctx):
    return _kb_ask(req, ctx, "handbook", "INS003")


@R.add("POST", "/ins/policy/rules", permission="ins.use", feature="ins.policy", codes=["INS002"], schema={"topic": (str, True, {"min": 3, "max": 300}), "domain": (str, False, {"default": "policy", "choices": ["policy", "handbook"]})})
def policy_rules(req, ctx):
    return I(req).kb.policy_rules(req.principal, ctx.body["topic"], domain=ctx.body["domain"])


@R.add("POST", "/ins/policy/summarise", permission="ins.use", feature="ins.policy", codes=["INS002"], schema={"document_id": (str, True, {"max": 80}), "heading": (str, False, {"max": 200}), "max_points": (int, False, {"default": 8, "min": 1, "max": 20})})
def policy_summarise(req, ctx):
    b = ctx.body
    return I(req).kb.summarise_section(req.principal, b["document_id"], b.get("heading"), b["max_points"])


# ------------------------------------------------------------------ INS004 calendar
@R.add("GET", "/ins/calendar/events", permission="ins.use", feature="ins.calendar", codes=["INS004"])
def cal_events(req, ctx):
    return {"events": I(req).calendar.events(req.principal, start=_date(req, "start"), end=_date(req, "end"), category=req.q("category"), programme=req.q("programme"), level=req.q("level"),
                                             term=_int(req, "term", 0) or None, academic_year_=req.q("academic_year"), limit=_int(req, "limit", 200, 1, 500))}


@R.add("GET", "/ins/calendar/upcoming", permission="ins.use", feature="ins.calendar", codes=["INS004"])
def cal_upcoming(req, ctx):
    return {"events": I(req).calendar.upcoming(req.principal, days=_int(req, "days", 30, 1, 365), category=req.q("category"), programme=req.q("programme"), limit=_int(req, "limit", 10, 1, 100), at=_date(req, "at"))}


@R.add("GET", "/ins/calendar/term-status", permission="ins.use", feature="ins.calendar", codes=["INS004"])
def cal_term(req, ctx):
    return I(req).calendar.term_status(req.principal, at=_date(req, "at"), programme=req.q("programme"))


@R.add("GET", "/ins/calendar/deadlines", permission="ins.use", feature="ins.calendar", codes=["INS004"])
def cal_deadlines(req, ctx):
    return {"deadlines": I(req).calendar.deadlines(req.principal, days=_int(req, "days", 30, 1, 365), programme=req.q("programme"), at=_date(req, "at"))}


@R.add("GET", "/ins/calendar/ics", permission="ins.use", feature="ins.calendar", codes=["INS004"])
def cal_ics(req, ctx):
    text = I(req).calendar.ics(req.principal, start=_date(req, "start"), end=_date(req, "end"), category=req.q("category"), programme=req.q("programme"))
    return Response(200, raw=text.encode(), content_type="text/calendar; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="calendar.ics"'})


@R.add("GET", "/ins/calendar/integrity", permission="ins.manage", feature="ins.calendar", codes=["INS004"])
def cal_integrity(req, ctx):
    return I(req).calendar.integrity(req.principal, req.q("academic_year"))


@R.add("GET", "/ins/calendar/holiday", permission="ins.use", feature="ins.calendar", codes=["INS004"])
def cal_holiday(req, ctx):
    ts = _date(req, "date")
    if ts is None:
        raise ValidationError("date is required (YYYY-MM-DD)")
    h = I(req).calendar.is_holiday(req.principal.tenant_id, ts)
    return {"date": req.q("date"), "holiday": h}


# ------------------------------------------------------------------ INS005 / INS006 programmes and courses
@R.add("GET", "/ins/programmes", permission="ins.use", feature="ins.programmes", codes=["INS005"])
def prog_list(req, ctx):
    return {"programmes": I(req).programmes.list_programmes(req.principal, level=req.q("level"), mode=req.q("mode"), department=req.q("department"), q=req.q("q"), intake_month=_int(req, "intake_month", 0) or None)}


@R.add("POST", "/ins/programmes/compare", permission="ins.use", feature="ins.programmes", codes=["INS005"], schema={"programmes": (list, True, {"max_items": 4})})
def prog_compare(req, ctx):
    return I(req).programmes.compare(req.principal, ctx.body["programmes"])


@R.add("GET", "/ins/programmes/<code>", permission="ins.use", feature="ins.programmes", codes=["INS005"])
def prog_get(req, ctx):
    return I(req).programmes.programme_info(req.principal, req.params["code"])


@R.add("GET", "/ins/programmes/<code>/structure", permission="ins.use", feature="ins.programmes", codes=["INS005"])
def prog_structure(req, ctx):
    return I(req).programmes.structure(req.principal, req.params["code"])


@R.add("GET", "/ins/courses", permission="ins.use", feature="ins.courses", codes=["INS006"])
def course_search(req, ctx):
    return {"courses": I(req).programmes.search_courses(req.principal, req.q("q", ""), _int(req, "limit", 10, 1, 50))}


@R.add("GET", "/ins/courses/<code>", permission="ins.use", feature="ins.courses", codes=["INS006"])
def course_get(req, ctx):
    return I(req).programmes.course_info(req.principal, req.params["code"])


@R.add("GET", "/ins/courses/<code>/prerequisites", permission="ins.use", feature="ins.courses", codes=["INS006"])
def course_prereq(req, ctx):
    s = I(req).programmes
    return {**s.prerequisite_chain(req.principal, req.params["code"]), "required_by": s.dependents(req.principal, req.params["code"])}


@R.add("GET", "/ins/catalogue/check", permission="ins.manage", feature="ins.courses", codes=["INS005", "INS006"])
def catalogue_check(req, ctx):
    return I(req).programmes.catalogue_check(req.principal)


# ------------------------------------------------------------------ INS007 admissions
@R.add("POST", "/ins/admissions/<code>/eligibility", permission="ins.use", feature="ins.admissions", codes=["INS007"], schema={"qualifications": (dict, True)})
def adm_eligibility(req, ctx):
    return I(req).admissions.check_eligibility(req.principal, req.params["code"], ctx.body["qualifications"])


@R.add("GET", "/ins/admissions/<code>/checklist", permission="ins.use", feature="ins.admissions", codes=["INS007"])
def adm_checklist(req, ctx):
    return I(req).admissions.application_checklist(req.principal, req.params["code"])


@R.add("GET", "/ins/admissions/<code>/intake", permission="ins.use", feature="ins.admissions", codes=["INS007"])
def adm_intake(req, ctx):
    return I(req).admissions.intake_summary(req.principal, req.params["code"])


# ------------------------------------------------------------------ INS008 registration
@R.add("GET", "/ins/registration/checklist", permission="ins.use", feature="ins.registration", codes=["INS008"])
def reg_checklist(req, ctx):
    return I(req).registration.checklist(req.principal, req.q("student_type"), req.q("programme"))


@R.add("POST", "/ins/registration/validate", permission="ins.use", feature="ins.registration", codes=["INS008"],
       schema={"programme": (str, True, {"max": 80}), "term": (int, True, {"min": 1, "max": 24}), "selected": (list, True, {"max_items": 40}), "completed": (list, False, {"max_items": 400}), "student_type": (str, False, {"default": "continuing", "max": 20})})
def reg_validate(req, ctx):
    b = ctx.body
    return I(req).registration.validate_registration(req.principal, programme=b["programme"], term=b["term"], selected=b["selected"], completed=b.get("completed"), student_type=b["student_type"])


@R.add("GET", "/ins/registration/status", permission="ins.use", feature="ins.registration", codes=["INS008"])
def reg_status(req, ctx):
    return I(req).registration.late_status(req.principal, _date(req, "at"))


@R.add("GET", "/ins/profile", permission="ins.use", feature="ins.registration", codes=["INS008"])
def profile_get(req, ctx):
    return I(req).registration.profile(req.principal)


@R.add("PUT", "/ins/profile", permission="ins.use", feature="ins.registration", codes=["INS008"])
def profile_put(req, ctx):
    return I(req).registration.set_profile(req.principal, req.json())


@R.add("DELETE", "/ins/profile", permission="ins.use", feature="ins.registration", codes=["INS008"])
def profile_delete(req, ctx):
    return I(req).registration.clear_profile(req.principal)


# ------------------------------------------------------------------ INS009 examinations
@R.add("GET", "/ins/exams/timetable", permission="ins.use", feature="ins.examinations", codes=["INS009"])
def exam_timetable(req, ctx):
    codes = [c for c in (req.q("courses") or "").split(",") if c]
    return {"slots": I(req).exams.timetable(req.principal, course_codes=codes or None, programme=req.q("programme"), term=_int(req, "term", 0) or None, start=_date(req, "start"), end=_date(req, "end"))}


@R.add("POST", "/ins/exams/my-timetable", permission="ins.use", feature="ins.examinations", codes=["INS009"], schema={"courses": (list, True, {"max_items": 30})})
def exam_my_timetable(req, ctx):
    return I(req).exams.my_timetable(req.principal, ctx.body["courses"])


@R.add("POST", "/ins/exams/eligibility", permission="ins.use", feature="ins.examinations", codes=["INS009"],
       schema={"attendance_pct": (float, False, {"min": 0, "max": 100}), "fees_cleared": (bool, False), "coursework_done": (bool, False)})
def exam_eligibility(req, ctx):
    b = ctx.body
    return I(req).exams.check_eligibility(req.principal, attendance_pct=b.get("attendance_pct"), fees_cleared=b.get("fees_cleared"), coursework_done=b.get("coursework_done"))


# ------------------------------------------------------------------ INS010 assessment
@R.add("GET", "/ins/assessment/scheme", permission="ins.use", feature="ins.assessment", codes=["INS010"])
def assess_scheme(req, ctx):
    return I(req).exams.breakdown(req.principal, req.q("scheme"), req.q("course"))


@R.add("POST", "/ins/assessment/result", permission="ins.use", feature="ins.assessment", codes=["INS010"], schema={"marks": (dict, True), "scheme": (str, False, {"max": 80}), "course": (str, False, {"max": 20})})
def assess_result(req, ctx):
    b = ctx.body
    return I(req).exams.compute_result(req.principal, b["marks"], scheme=b.get("scheme"), course_code=b.get("course"))


@R.add("POST", "/ins/assessment/required-exam-mark", permission="ins.use", feature="ins.assessment", codes=["INS010"],
       schema={"coursework": (dict, True), "scheme": (str, False, {"max": 80}), "course": (str, False, {"max": 20}), "target": (float, False, {"min": 1, "max": 100})})
def assess_required(req, ctx):
    b = ctx.body
    return I(req).exams.required_exam_mark(req.principal, b["coursework"], scheme=b.get("scheme"), course_code=b.get("course"), target=b.get("target"))


@R.add("POST", "/ins/assessment/gpa", permission="ins.use", feature="ins.assessment", codes=["INS010"], schema={"courses": (list, True, {"max_items": 80}), "scale": (str, False, {"max": 80})})
def assess_gpa(req, ctx):
    return I(req).exams.gpa(req.principal, ctx.body["courses"], ctx.body.get("scale"))


# ------------------------------------------------------------------ INS011 fees
@R.add("GET", "/ins/fees/schedule", permission="ins.use", feature="ins.fees", codes=["INS011"])
def fee_schedule(req, ctx):
    return I(req).fees.schedule(req.principal, programme=req.q("programme"), level=req.q("level"), academic_year=req.q("academic_year"), include_optional=req.q("optional", "1") != "0")


@R.add("POST", "/ins/fees/instalments", permission="ins.use", feature="ins.fees", codes=["INS011"],
       schema={"total": ((int, float, str), True), "start": (str, False, {"max": 20}), "count": (int, False, {"min": 1, "max": 12}), "first_percent": (float, False, {"min": 0, "max": 100})})
def fee_instalments(req, ctx):
    b = ctx.body
    return I(req).fees.instalment_plan(req.principal, b["total"], start=parse_date(b["start"]) if b.get("start") else None, count=b.get("count"), first_percent=b.get("first_percent"))


@R.add("POST", "/ins/fees/refund", permission="ins.use", feature="ins.fees", codes=["INS011"], schema={"amount_paid": ((int, float, str), True), "days_since_start": (int, True, {"min": -365, "max": 3650})})
def fee_refund(req, ctx):
    return I(req).fees.refund(req.principal, ctx.body["amount_paid"], ctx.body["days_since_start"])


@R.add("POST", "/ins/fees/late-fee", permission="ins.use", feature="ins.fees", codes=["INS011"], schema={"balance": ((int, float, str), True), "due": (str, True, {"max": 20}), "today": (str, False, {"max": 20})})
def fee_late(req, ctx):
    b = ctx.body
    due = parse_date(b["due"])
    if due is None:
        raise ValidationError("'due' must be a date (YYYY-MM-DD)")
    return I(req).fees.late_fee(req.principal, b["balance"], due, today=parse_date(b["today"]) if b.get("today") else None)


@R.add("POST", "/ins/fees/balance", permission="ins.use", feature="ins.fees", codes=["INS011"], schema={"total_due": ((int, float, str), True), "paid": ((int, float, str), True)})
def fee_balance(req, ctx):
    return I(req).fees.balance_check(req.principal, total_due=ctx.body["total_due"], paid=ctx.body["paid"])


@R.add("GET", "/ins/fees/scholarships", permission="ins.use", feature="ins.fees", codes=["INS011"])
def fee_scholarships(req, ctx):
    gpa = req.q("gpa", None, float)
    need_ = req.q("in_need")
    return {"scholarships": I(req).fees.scholarships(req.principal, mean_grade=req.q("mean_grade"), gpa=gpa, in_need=None if need_ is None else need_ == "1")}


# ------------------------------------------------------------------ INS012-INS017 service desk (requests) and the support assistants
REQ_CODES = ["INS012", "INS013", "INS014", "INS015", "INS016", "INS017"]


@R.add("POST", "/ins/requests", permission="ins.use", feature="ins.student_support", codes=REQ_CODES,
       schema={"kind": (str, True, {"choices": ["student_support", "trainer_support", "registrar", "ict", "library", "quality"]}), "subject": (str, True, {"min": 3, "max": 200}), "body": (str, True, {"min": 3, "max": 6000}),
               "category": (str, False, {"max": 60}), "priority": (str, False, {"choices": ["low", "normal", "high", "urgent"]}), "confidential": (bool, False, {"default": False}), "data": (dict, False)})
def request_create(req, ctx):
    b = ctx.body
    kind = b["kind"]
    if kind == "ict":
        return Response(201, {"data": I(req).ict.create_ticket(req.principal, b["subject"], b["body"], category=b.get("category"), severity={"urgent": "critical", "high": "major"}.get(b.get("priority") or ""))})
    return Response(201, {"data": I(req).desk.create(req.principal, kind, b["subject"], b["body"], category=b.get("category"), priority=b.get("priority"), confidential=b["confidential"], data=b.get("data"))})


@R.add("GET", "/ins/requests", permission="ins.use", feature="ins.student_support", codes=REQ_CODES)
def request_mine(req, ctx):
    return {"requests": I(req).desk.mine(req.principal, status=req.q("status"), limit=_int(req, "limit", 30, 1, 100))}


@R.add("GET", "/ins/requests/<rid>", permission="ins.use", feature="ins.student_support", codes=REQ_CODES)
def request_get(req, ctx):
    return I(req).desk.get(req.principal, req.params["rid"])


@R.add("POST", "/ins/requests/<rid>/comments", permission="ins.use", feature="ins.student_support", codes=REQ_CODES, schema={"text": (str, True, {"min": 1, "max": 4000}), "internal": (bool, False, {"default": False})})
def request_comment(req, ctx):
    return I(req).desk.comment(req.principal, req.params["rid"], ctx.body["text"], internal=ctx.body["internal"])


@R.add("POST", "/ins/requests/<rid>/status", permission="ins.use", feature="ins.student_support", codes=REQ_CODES,
       schema={"status": (str, True, {"choices": ["open", "in_progress", "waiting_requester", "resolved", "closed", "cancelled"]}), "resolution": (str, False, {"max": 3000})})
def request_status(req, ctx):
    return I(req).desk.set_status(req.principal, req.params["rid"], ctx.body["status"], ctx.body.get("resolution"))


@R.add("POST", "/ins/requests/<rid>/rate", permission="ins.use", feature="ins.student_support", codes=REQ_CODES, schema={"rating": (int, True, {"min": 1, "max": 5}), "comment": (str, False, {"default": "", "max": 400})})
def request_rate(req, ctx):
    return I(req).desk.rate(req.principal, req.params["rid"], ctx.body["rating"], ctx.body["comment"])


@R.add("POST", "/ins/requests/<rid>/assign", permission="ins.desk", feature="ins.student_support", codes=REQ_CODES, schema={"assignee_id": (str, False, {"max": 80})})
def request_assign(req, ctx):
    return I(req).desk.assign(req.principal, req.params["rid"], ctx.body.get("assignee_id"))


@R.add("GET", "/ins/queue", permission="ins.desk", feature="ins.student_support", codes=REQ_CODES)
def desk_queue(req, ctx):
    return I(req).desk.queue(req.principal, kind=req.q("kind"), status=req.q("status"), office=req.q("office"), assignee=req.q("assignee"), overdue=req.q("overdue", "0") == "1", limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/ins/desk/metrics", permission="ins.analytics", feature="ins.student_support", codes=REQ_CODES)
def desk_metrics(req, ctx):
    return I(req).desk.metrics(req.principal, kind=req.q("kind"), days=_int(req, "days", 30, 1, 365))


@R.add("GET", "/ins/support/suggest", permission="ins.use", feature="ins.student_support", codes=["INS012", "INS013", "INS014", "INS016"])
def support_suggest(req, ctx):
    return {"playbooks": I(req).desk.suggest(req.principal, req.q("q", ""), req.q("domain"))}


@R.add("POST", "/ins/support/triage", permission="ins.use", feature="ins.student_support", codes=["INS012"], schema={"text": (str, True, {"min": 3, "max": 3000})})
def support_triage(req, ctx):
    from ..ins.common import is_crisis
    text = ctx.body["text"]
    if is_crisis(text):
        return {"urgent": True, "message": I(req).desks.crisis_text(req.principal), "stored": False}
    return I(req).desks.triage(req.principal, text)


@R.add("POST", "/ins/trainer/moderation-sample", permission="ins.trainer", feature="ins.trainer_support", codes=["INS013"],
       schema={"marks": (list, True, {"max_items": 2000}), "pass_mark": (float, False, {"default": 40.0, "min": 0, "max": 100}), "percent": (float, False, {"min": 1, "max": 100}), "minimum": (int, False, {"min": 1, "max": 100})})
def trainer_moderation(req, ctx):
    b = ctx.body
    return I(req).desks.moderation_sample(req.principal, b["marks"], pass_mark=b["pass_mark"], percent=b.get("percent"), minimum=b.get("minimum"))


@R.add("POST", "/ins/trainer/scheme-of-work", permission="ins.trainer", feature="ins.trainer_support", codes=["INS013"],
       schema={"course": (str, True, {"max": 20}), "weeks": (int, False, {"default": 12, "min": 4, "max": 30}), "sessions_per_week": (int, False, {"default": 2, "min": 1, "max": 10})})
def trainer_sow(req, ctx):
    b = ctx.body
    return I(req).desks.scheme_of_work(req.principal, b["course"], b["weeks"], sessions_per_week=b["sessions_per_week"])


@R.add("GET", "/ins/trainer/term-tasks", permission="ins.trainer", feature="ins.trainer_support", codes=["INS013"])
def trainer_tasks(req, ctx):
    return {"tasks": I(req).desks.term_tasks(req.principal, _int(req, "days", 60, 1, 365))}


@R.add("GET", "/ins/registrar/services", permission="ins.use", feature="ins.registrar", codes=["INS014"])
def registrar_services(req, ctx):
    return {"services": I(req).desks.record_services(req.principal)}


@R.add("POST", "/ins/registrar/requests", permission="ins.use", feature="ins.registrar", codes=["INS014"], schema={"service": (str, True, {"max": 80}), "details": (dict, True)})
def registrar_request(req, ctx):
    return Response(201, {"data": I(req).desks.request_record_service(req.principal, ctx.body["service"], ctx.body["details"])})


# ------------------------------------------------------------------ INS015 library
@R.add("GET", "/ins/library/search", permission="ins.use", feature="ins.library", codes=["INS015"])
def lib_search(req, ctx):
    return {"results": I(req).library.search(req.principal, req.q("q", ""), subject=req.q("subject"), course=req.q("course"), fmt=req.q("format"), available_only=req.q("available", "0") == "1", limit=_int(req, "limit", 10, 1, 50))}


@R.add("GET", "/ins/library/reading-list/<code>", permission="ins.use", feature="ins.library", codes=["INS015"])
def lib_reading(req, ctx):
    return I(req).library.reading_list(req.principal, req.params["code"])


@R.add("GET", "/ins/library/citation/<key>", permission="ins.use", feature="ins.library", codes=["INS015"])
def lib_citation(req, ctx):
    return I(req).library.citation(req.principal, req.params["key"], req.q("style", "apa"))


@R.add("POST", "/ins/library/due-date", permission="ins.use", feature="ins.library", codes=["INS015"], schema={"member_type": (str, False, {"max": 20}), "checkout": (str, False, {"max": 20}), "renewals_used": (int, False, {"default": 0, "min": 0, "max": 10})})
def lib_due(req, ctx):
    b = ctx.body
    return I(req).library.due_date(req.principal, member_type=b.get("member_type"), checkout=parse_date(b["checkout"]) if b.get("checkout") else None, renewals_used=b["renewals_used"])


@R.add("POST", "/ins/library/fine", permission="ins.use", feature="ins.library", codes=["INS015"],
       schema={"due": (str, True, {"max": 20}), "returned": (str, False, {"max": 20}), "member_type": (str, False, {"max": 20}), "items": (int, False, {"default": 1, "min": 1, "max": 100})})
def lib_fine(req, ctx):
    b = ctx.body
    due = parse_date(b["due"])
    if due is None:
        raise ValidationError("'due' must be a date (YYYY-MM-DD)")
    return I(req).library.fine(req.principal, due=due, returned=parse_date(b["returned"]) if b.get("returned") else None, member_type=b.get("member_type"), items=b["items"])


# ------------------------------------------------------------------ INS016 ICT
@R.add("POST", "/ins/ict/diagnose", permission="ins.use", feature="ins.ict", codes=["INS016"], schema={"text": (str, True, {"min": 3, "max": 2000})})
def ict_diagnose(req, ctx):
    return I(req).ict.diagnose(req.principal, ctx.body["text"])


@R.add("GET", "/ins/ict/status", permission="ins.use", feature="ins.ict", codes=["INS016"])
def ict_status(req, ctx):
    return I(req).ict.status_page(req.principal)


@R.add("POST", "/ins/ict/trees/<key>", permission="ins.use", feature="ins.ict", codes=["INS016"], schema={"answers": (list, False, {"default": [], "max_items": 30})})
def ict_tree(req, ctx):
    return I(req).ict.tree_step(req.principal, req.params["key"], ctx.body["answers"])


# ------------------------------------------------------------------ INS017 quality assurance
@R.add("GET", "/ins/quality/frameworks", permission="ins.trainer", feature="ins.quality", codes=["INS017"])
def qa_frameworks(req, ctx):
    return {"frameworks": I(req).quality.frameworks(req.principal)}


@R.add("GET", "/ins/quality/checklist", permission="ins.trainer", feature="ins.quality", codes=["INS017"])
def qa_checklist(req, ctx):
    return I(req).quality.checklist(req.principal, req.q("framework", ""), req.q("area"))


@R.add("POST", "/ins/quality/assess-text", permission="ins.trainer", feature="ins.quality", codes=["INS017"], schema={"text": (str, True, {"min": 80, "max": 200000}), "framework": (str, True, {"max": 60}), "area": (str, False, {"max": 80})})
def qa_assess_text(req, ctx):
    b = ctx.body
    return I(req).quality.assess_text(req.principal, b["text"], b["framework"], area=b.get("area"))


@R.add("POST", "/ins/quality/assess-document", permission="ins.trainer", feature="ins.quality", codes=["INS017"], schema={"document_id": (str, True, {"max": 80}), "framework": (str, True, {"max": 60}), "area": (str, False, {"max": 80})})
def qa_assess_document(req, ctx):
    b = ctx.body
    return I(req).quality.assess_document(req.principal, b["document_id"], b["framework"], area=b.get("area"))


@R.add("POST", "/ins/quality/evidence", permission="ins.manage", feature="ins.quality", codes=["INS017"],
       schema={"framework": (str, True, {"max": 60}), "clause": (str, True, {"max": 40}), "description": (str, True, {"min": 5, "max": 800}), "evidence_date": (str, True, {"max": 20}), "document_ref": (str, False, {"default": "", "max": 300}), "valid_until": (str, False, {"max": 20})})
def qa_evidence(req, ctx):
    b = ctx.body
    return Response(201, {"data": I(req).quality.add_evidence(req.principal, b["framework"], b["clause"], b["description"], b["evidence_date"], document_ref=b["document_ref"], valid_until=b.get("valid_until"))})


@R.add("GET", "/ins/quality/compliance", permission="ins.trainer", feature="ins.quality", codes=["INS017"])
def qa_compliance(req, ctx):
    return I(req).quality.compliance_summary(req.principal, req.q("framework", ""), at=_date(req, "at"))


@R.add("GET", "/ins/quality/audit-plan", permission="ins.manage", feature="ins.quality", codes=["INS017"])
def qa_plan(req, ctx):
    return I(req).quality.audit_plan(req.principal, req.q("framework", ""), start=req.q("start"), months=_int(req, "months", 12, 1, 24))


# ------------------------------------------------------------------ INS018 reporting
@R.add("GET", "/ins/reports/templates", permission="ins.analytics", feature="ins.reporting", codes=["INS018"])
def report_templates(req, ctx):
    return {"templates": I(req).reporting.templates(req.principal)}


@R.add("POST", "/ins/reports", permission="ins.analytics", feature="ins.reporting", codes=["INS018"],
       schema={"template": (str, True, {"max": 60}), "days": (int, False, {"default": 30, "min": 1, "max": 730}), "params": (dict, False, {"default": {}}), "title": (str, False, {"max": 200}), "notes": (str, False, {"default": "", "max": 1500})})
def report_generate(req, ctx):
    b = ctx.body
    return Response(201, {"data": I(req).reporting.generate(req.principal, b["template"], days=b["days"], params=b["params"], title=b.get("title"), notes=b["notes"])})


@R.add("GET", "/ins/reports", permission="ins.analytics", feature="ins.reporting", codes=["INS018"])
def report_list(req, ctx):
    return {"reports": I(req).reporting.list(req.principal, _int(req, "limit", 30, 1, 100))}


@R.add("GET", "/ins/reports/<rid>", permission="ins.analytics", feature="ins.reporting", codes=["INS018"])
def report_get(req, ctx):
    return I(req).reporting.get(req.principal, req.params["rid"])


@R.add("GET", "/ins/reports/<rid>/export", permission="ins.analytics", feature="ins.reporting", codes=["INS018"])
def report_export(req, ctx):
    return _file(I(req).reporting.export(req.principal, req.params["rid"], req.q("format", "md")))


# ------------------------------------------------------------------ INS019 administrative documents
@R.add("GET", "/ins/documents/templates", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"])
def doc_templates(req, ctx):
    return {"templates": I(req).admindocs.templates(req.principal, req.q("doc_type"))}


@R.add("POST", "/ins/documents/render", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"],
       schema={"template": (str, True, {"max": 80}), "values": (dict, True), "save": (bool, False, {"default": True})})
def doc_render(req, ctx):
    b = ctx.body
    return Response(201, {"data": I(req).admindocs.render(req.principal, b["template"], b["values"], save=b["save"])})


@R.add("POST", "/ins/documents/style-check", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"], schema={"text": (str, True, {"min": 10, "max": 60000}), "rules": (dict, False, {"default": {}})})
def doc_style(req, ctx):
    return I(req).admindocs.style_check(ctx.body["text"], ctx.body["rules"])


@R.add("POST", "/ins/documents/minutes", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"],
       schema={"notes": (str, True, {"min": 40, "max": 30000}), "title": (str, False, {"default": "Meeting", "max": 120}), "date": (str, False, {"max": 20}), "chair": (str, False, {"default": "", "max": 80}), "secretary": (str, False, {"default": "", "max": 80})})
def doc_minutes(req, ctx):
    b = ctx.body
    return I(req).admindocs.minutes_from_notes(req.principal, b["notes"], title=b["title"], date=b.get("date"), chair=b["chair"], secretary=b["secretary"])


@R.add("GET", "/ins/documents/drafts", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"])
def doc_drafts(req, ctx):
    return {"drafts": I(req).admindocs.drafts(req.principal, _int(req, "limit", 30, 1, 100))}


@R.add("GET", "/ins/documents/drafts/<did>", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"])
def doc_draft_get(req, ctx):
    return I(req).admindocs.draft(req.principal, req.params["did"])


@R.add("PUT", "/ins/documents/drafts/<did>", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"], schema={"text": (str, True, {"min": 10, "max": 60000})})
def doc_draft_edit(req, ctx):
    return I(req).admindocs.edit(req.principal, req.params["did"], ctx.body["text"])


@R.add("POST", "/ins/documents/drafts/<did>/finalise", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"])
def doc_draft_final(req, ctx):
    return I(req).admindocs.finalise(req.principal, req.params["did"])


@R.add("DELETE", "/ins/documents/drafts/<did>", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"])
def doc_draft_delete(req, ctx):
    return I(req).admindocs.delete_draft(req.principal, req.params["did"])


@R.add("GET", "/ins/documents/drafts/<did>/export", permission="ins.trainer", feature="ins.admin_docs", codes=["INS019"])
def doc_draft_export(req, ctx):
    return _file(I(req).admindocs.export(req.principal, req.params["did"], req.q("format", "docx")))


# ------------------------------------------------------------------ INS020 knowledge analytics
@R.add("GET", "/ins/analytics/overview", permission="ins.analytics", feature="ins.analytics", codes=["INS020"])
def an_overview(req, ctx):
    return I(req).analytics.overview(req.principal, _int(req, "days", 30, 1, 730), req.q("domain"))


@R.add("GET", "/ins/analytics/unanswered", permission="ins.analytics", feature="ins.analytics", codes=["INS020"])
def an_unanswered(req, ctx):
    return I(req).analytics.unanswered(req.principal, _int(req, "days", 30, 1, 730), _int(req, "limit", 15, 1, 50), _int(req, "min_cluster", 2, 2, 50))


@R.add("GET", "/ins/analytics/coverage", permission="ins.analytics", feature="ins.analytics", codes=["INS020"])
def an_coverage(req, ctx):
    return I(req).analytics.coverage(req.principal, _int(req, "days", 90, 1, 730))


@R.add("GET", "/ins/analytics/sources", permission="ins.analytics", feature="ins.analytics", codes=["INS020"])
def an_sources(req, ctx):
    return I(req).analytics.source_usage(req.principal, _int(req, "days", 90, 1, 730), _int(req, "limit", 15, 1, 50))


@R.add("GET", "/ins/analytics/freshness", permission="ins.analytics", feature="ins.analytics", codes=["INS020"])
def an_freshness(req, ctx):
    return I(req).analytics.freshness(req.principal, _int(req, "days", 90, 1, 730))


@R.add("GET", "/ins/analytics/trends", permission="ins.analytics", feature="ins.analytics", codes=["INS020"])
def an_trends(req, ctx):
    return I(req).analytics.trends(req.principal, _int(req, "days", 30, 7, 365), req.q("domain"))


@R.add("GET", "/ins/analytics/topics", permission="ins.analytics", feature="ins.analytics", codes=["INS020"])
def an_topics(req, ctx):
    return {"topics": I(req).analytics.topics(req.principal, _int(req, "days", 30, 1, 730), _int(req, "limit", 15, 1, 50))}


@R.add("GET", "/ins/analytics/office-load", permission="ins.analytics", feature="ins.analytics", codes=["INS020"])
def an_office(req, ctx):
    return {"offices": I(req).analytics.office_load(req.principal, _int(req, "days", 30, 1, 730))}


# ------------------------------------------------------------------ INS021 FAQ intelligence
@R.add("GET", "/ins/faq", permission="ins.use", feature="ins.faq", codes=["INS021"])
def faq_list(req, ctx):
    return I(req).faq.list(req.principal, domain=req.q("domain"), status=req.q("status"), q=req.q("q"), needs_review=req.q("needs_review", "0") == "1", limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/ins/faq/candidates", permission="ins.manage", feature="ins.faq", codes=["INS021"])
def faq_candidates(req, ctx):
    return I(req).faq.candidates(req.principal, _int(req, "days", 60, 1, 365), _int(req, "min_count", 3, 2, 100), _int(req, "limit", 20, 1, 100))


@R.add("GET", "/ins/faq/metrics", permission="ins.analytics", feature="ins.faq", codes=["INS021"])
def faq_metrics(req, ctx):
    return I(req).faq.metrics(req.principal, _int(req, "days", 30, 1, 365))


@R.add("POST", "/ins/faq", permission="ins.manage", feature="ins.faq", codes=["INS021"],
       schema={"domain": (str, True, {"max": 40}), "question": (str, True, {"min": 5, "max": 400}), "answer": (str, True, {"min": 5, "max": 4000}), "sources": (list, True, {"max_items": 20}), "variants": (list, False, {"max_items": 10}), "publish": (bool, False, {"default": False})})
def faq_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": I(req).faq.create(req.principal, b["domain"], b["question"], b["answer"], sources=b["sources"], variants=b.get("variants"), publish=b["publish"])})


@R.add("POST", "/ins/faq/from-question", permission="ins.manage", feature="ins.faq", codes=["INS021"], schema={"question_id": (str, True, {"max": 80}), "answer": (str, False, {"max": 4000})})
def faq_promote(req, ctx):
    return Response(201, {"data": I(req).faq.promote(req.principal, ctx.body["question_id"], edit_answer=ctx.body.get("answer"))})


@R.add("POST", "/ins/faq/review-scan", permission="ins.manage", feature="ins.faq", codes=["INS021"])
def faq_scan(req, ctx):
    return I(req).faq.review_scan(req.principal.tenant_id)


@R.add("GET", "/ins/faq/<fid>", permission="ins.use", feature="ins.faq", codes=["INS021"])
def faq_get(req, ctx):
    return I(req).faq.get(req.principal, req.params["fid"])


@R.add("PUT", "/ins/faq/<fid>", permission="ins.manage", feature="ins.faq", codes=["INS021"],
       schema={"question": (str, False, {"max": 400}), "answer": (str, False, {"max": 4000}), "variants": (list, False, {"max_items": 10}), "sources": (list, False, {"max_items": 20})})
def faq_update(req, ctx):
    b = ctx.body
    return I(req).faq.update(req.principal, req.params["fid"], question=b.get("question"), answer=b.get("answer"), variants=b.get("variants"), sources=b.get("sources"))


@R.add("POST", "/ins/faq/<fid>/publish", permission="ins.approve", feature="ins.faq", codes=["INS021"])
def faq_publish(req, ctx):
    return I(req).faq.publish(req.principal, req.params["fid"])


@R.add("POST", "/ins/faq/<fid>/confirm", permission="ins.manage", feature="ins.faq", codes=["INS021"])
def faq_confirm(req, ctx):
    return I(req).faq.confirm(req.principal, req.params["fid"])


@R.add("POST", "/ins/faq/<fid>/retire", permission="ins.manage", feature="ins.faq", codes=["INS021"])
def faq_retire(req, ctx):
    return I(req).faq.retire(req.principal, req.params["fid"])


@R.add("POST", "/ins/faq/<fid>/vote", permission="ins.use", feature="ins.faq", codes=["INS021"], schema={"helpful": (bool, True)})
def faq_vote(req, ctx):
    I(req).faq.get(req.principal, req.params["fid"])
    I(req).faq.vote(req.params["fid"], ctx.body["helpful"])
    return {"recorded": True}


# ------------------------------------------------------------------ INS022 announcements
@R.add("POST", "/ins/announcements/explain", permission="ins.use", feature="ins.announcements", codes=["INS022"], schema={"text": (str, True, {"min": 20, "max": 20000}), "language": (str, False, {"choices": ["en", "sw"], "default": "en"})})
def ann_explain(req, ctx):
    return I(req).announcements.explain(req.principal, ctx.body["text"], language=ctx.body["language"])


@R.add("POST", "/ins/announcements/ics", permission="ins.use", feature="ins.announcements", codes=["INS022"], schema={"text": (str, True, {"min": 20, "max": 20000}), "title": (str, False, {"default": "College notice", "max": 120})})
def ann_ics(req, ctx):
    text = I(req).announcements.ics(ctx.body["text"], title=ctx.body["title"])
    return Response(200, raw=text.encode(), content_type="text/calendar; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="notice.ics"'})


@R.add("POST", "/ins/announcements", permission="ins.manage", feature="ins.announcements", codes=["INS022"],
       schema={"title": (str, True, {"min": 3, "max": 200}), "body": (str, True, {"min": 20, "max": 20000}), "audience": (dict, False, {"default": {}}), "publish_at": (str, False, {"max": 20}), "expires_at": (str, False, {"max": 20}), "language": (str, False, {"default": "en", "max": 5})})
def ann_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": I(req).announcements.create(req.principal, b["title"], b["body"], audience=b["audience"], publish_at=parse_date(b["publish_at"]) if b.get("publish_at") else None,
                                                    expires_at=parse_date(b["expires_at"]) if b.get("expires_at") else None, language=b["language"])})


@R.add("GET", "/ins/announcements", permission="ins.use", feature="ins.announcements", codes=["INS022"])
def ann_inbox(req, ctx):
    return {"announcements": I(req).announcements.inbox(req.principal, unread_only=req.q("unread", "0") == "1", limit=_int(req, "limit", 30, 1, 100))}


@R.add("GET", "/ins/announcements/pending", permission="ins.manage", feature="ins.announcements", codes=["INS022"])
def ann_pending(req, ctx):
    return {"pending": I(req).announcements.pending(req.principal)}


@R.add("GET", "/ins/announcements/<aid>", permission="ins.use", feature="ins.announcements", codes=["INS022"])
def ann_get(req, ctx):
    return I(req).announcements.get(req.principal, req.params["aid"], explain=req.q("explain", "0") == "1")


@R.add("POST", "/ins/announcements/<aid>/approve", permission="ins.approve", feature="ins.announcements", codes=["INS022"], schema={"publish_now": (bool, False, {"default": True})})
def ann_approve(req, ctx):
    return I(req).announcements.approve(req.principal, req.params["aid"], publish_now=ctx.body["publish_now"])


@R.add("POST", "/ins/announcements/<aid>/withdraw", permission="ins.approve", feature="ins.announcements", codes=["INS022"], schema={"reason": (str, False, {"default": "", "max": 300})})
def ann_withdraw(req, ctx):
    return I(req).announcements.withdraw(req.principal, req.params["aid"], ctx.body["reason"])


@R.add("POST", "/ins/announcements/<aid>/read", permission="ins.use", feature="ins.announcements", codes=["INS022"], schema={"acknowledge": (bool, False, {"default": False})})
def ann_read(req, ctx):
    return I(req).announcements.mark_read(req.principal, req.params["aid"], acknowledge=ctx.body["acknowledge"])


@R.add("GET", "/ins/announcements/<aid>/readership", permission="ins.manage", feature="ins.announcements", codes=["INS022"])
def ann_readership(req, ctx):
    return I(req).announcements.readership(req.principal, req.params["aid"])


# ------------------------------------------------------------------ INS023 navigation
@R.add("GET", "/ins/navigation/services", permission="ins.use", feature="ins.navigation", codes=["INS023"])
def nav_services(req, ctx):
    return {"services": I(req).navigation.services(req.principal.tenant_id, req.principal.role)}


@R.add("GET", "/ins/navigation/find", permission="ins.use", feature="ins.navigation", codes=["INS023"])
def nav_find(req, ctx):
    return {"matches": [{**s, "score": sc} for s, sc in I(req).navigation.match_services(req.principal.tenant_id, req.q("q", ""), _int(req, "limit", 3, 1, 10), req.principal.role)]}


@R.add("GET", "/ins/navigation/path", permission="ins.use", feature="ins.navigation", codes=["INS023"])
def nav_path(req, ctx):
    done = [c for c in (req.q("completed") or "").split(",") if c]
    return I(req).navigation.path(req.principal, req.q("goal", ""), completed=done, at=_date(req, "at"))


@R.add("GET", "/ins/navigation/offices", permission="ins.use", feature="ins.navigation", codes=["INS023"])
def nav_offices(req, ctx):
    nav = I(req).navigation
    return {"offices": [{"key": o.key, "name": o.title, **{k: o.data[k] for k in ("location", "phone", "email", "hours", "responsibilities")}} for o in nav.offices(req.principal.tenant_id)]}


@R.add("GET", "/ins/navigation/offices/<name>/open", permission="ins.use", feature="ins.navigation", codes=["INS023"])
def nav_open(req, ctx):
    return I(req).navigation.is_open(req.principal.tenant_id, req.params["name"])


@R.add("GET", "/ins/navigation/check", permission="ins.manage", feature="ins.navigation", codes=["INS023"])
def nav_check(req, ctx):
    return I(req).navigation.check_graph(req.principal)


# ------------------------------------------------------------------ INS024 workflows
@R.add("GET", "/ins/processes", permission="ins.use", feature="ins.workflows", codes=["INS024"])
def proc_list(req, ctx):
    return {"processes": I(req).processes.processes(req.principal)}


@R.add("POST", "/ins/cases", permission="ins.use", feature="ins.workflows", codes=["INS024"], schema={"process": (str, True, {"max": 80}), "data": (dict, False, {"default": {}}), "subject_user_id": (str, False, {"max": 80})})
def case_start(req, ctx):
    b = ctx.body
    return Response(201, {"data": I(req).processes.start_case(req.principal, b["process"], b["data"], subject_user_id=b.get("subject_user_id"))})


@R.add("GET", "/ins/cases", permission="ins.use", feature="ins.workflows", codes=["INS024"])
def case_mine(req, ctx):
    return {"cases": I(req).processes.mine(req.principal, status=req.q("status"))}


@R.add("GET", "/ins/cases/stats", permission="ins.analytics", feature="ins.workflows", codes=["INS024"])
def case_stats(req, ctx):
    return I(req).processes.stats(req.principal, req.q("process"), _int(req, "days", 90, 1, 730))


@R.add("GET", "/ins/cases/<cid>", permission="ins.use", feature="ins.workflows", codes=["INS024"])
def case_get(req, ctx):
    return I(req).processes.get(req.principal, req.params["cid"])


@R.add("POST", "/ins/cases/<cid>/steps/<step>", permission="ins.use", feature="ins.workflows", codes=["INS024"],
       schema={"action": (str, False, {"default": "complete", "choices": ["complete", "approve", "reject", "request_info"]}), "note": (str, False, {"default": "", "max": 1500}), "data": (dict, False, {"default": {}})})
def case_advance(req, ctx):
    b = ctx.body
    return I(req).processes.advance(req.principal, req.params["cid"], req.params["step"], b["action"], note=b["note"], data=b["data"])


@R.add("POST", "/ins/cases/<cid>/respond", permission="ins.use", feature="ins.workflows", codes=["INS024"], schema={"data": (dict, False, {"default": {}}), "note": (str, False, {"default": "", "max": 1500})})
def case_respond(req, ctx):
    return I(req).processes.respond(req.principal, req.params["cid"], ctx.body["data"], ctx.body["note"])


@R.add("POST", "/ins/cases/<cid>/cancel", permission="ins.use", feature="ins.workflows", codes=["INS024"], schema={"reason": (str, False, {"default": "", "max": 300})})
def case_cancel(req, ctx):
    return I(req).processes.cancel(req.principal, req.params["cid"], ctx.body["reason"])


@R.add("POST", "/ins/cases/<cid>/steps/<step>/assign", permission="ins.desk", feature="ins.workflows", codes=["INS024"], schema={"assignee_id": (str, False, {"max": 80})})
def case_assign(req, ctx):
    return I(req).processes.reassign(req.principal, req.params["cid"], req.params["step"], ctx.body.get("assignee_id"))


@R.add("GET", "/ins/tasks", permission="ins.use", feature="ins.workflows", codes=["INS024"])
def my_tasks(req, ctx):
    return {"tasks": I(req).processes.my_tasks(req.principal)}


# ------------------------------------------------------------------ INS025 decision support
@R.add("POST", "/ins/decisions", permission="ins.manage", feature="ins.decisions", codes=["INS025"], schema={"title": (str, True, {"min": 3, "max": 200}), "question": (str, True, {"min": 5, "max": 1500}), "brief": (dict, True)})
def dec_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": I(req).decisions.create(req.principal, b["title"], b["question"], b["brief"])})


@R.add("GET", "/ins/decisions", permission="ins.manage", feature="ins.decisions", codes=["INS025"])
def dec_list(req, ctx):
    return {"decisions": I(req).decisions.list(req.principal, status=req.q("status"), mine=req.q("mine", "0") == "1", limit=_int(req, "limit", 30, 1, 100))}


@R.add("GET", "/ins/decisions/review-due", permission="ins.manage", feature="ins.decisions", codes=["INS025"])
def dec_review(req, ctx):
    return {"decisions": I(req).decisions.due_for_review(req.principal)}


@R.add("GET", "/ins/decisions/<did>", permission="ins.manage", feature="ins.decisions", codes=["INS025"])
def dec_get(req, ctx):
    return I(req).decisions.get(req.principal, req.params["did"])


@R.add("PUT", "/ins/decisions/<did>/brief", permission="ins.manage", feature="ins.decisions", codes=["INS025"], schema={"options": (list, False, {"max_items": 12}), "criteria": (list, False, {"max_items": 15}), "scores": (dict, False), "evidence": (dict, False),
                                                                                                                   "constraints": (list, False, {"max_items": 20}), "policy_topics": (list, False, {"max_items": 5}), "context": (str, False, {"max": 1500})})
def dec_update(req, ctx):
    return I(req).decisions.update_brief(req.principal, req.params["did"], ctx.body)


@R.add("POST", "/ins/decisions/<did>/analyse", permission="ins.manage", feature="ins.decisions", codes=["INS025"], schema={"seed": (int, False), "simulations": (int, False, {"default": 2000, "min": 100, "max": 20000})})
def dec_analyse(req, ctx):
    return I(req).decisions.analyse(req.principal, req.params["did"], seed=ctx.body.get("seed"), simulations=ctx.body["simulations"])


@R.add("POST", "/ins/decisions/<did>/decide", permission="ins.manage", feature="ins.decisions", codes=["INS025"], schema={"option": (str, True, {"max": 40}), "rationale": (str, True, {"min": 20, "max": 3000}), "review_on": (str, False, {"max": 20})})
def dec_decide(req, ctx):
    b = ctx.body
    return I(req).decisions.decide(req.principal, req.params["did"], b["option"], b["rationale"], review_on=b.get("review_on"))


@R.add("POST", "/ins/decisions/<did>/withdraw", permission="ins.manage", feature="ins.decisions", codes=["INS025"], schema={"reason": (str, True, {"min": 5, "max": 300})})
def dec_withdraw(req, ctx):
    return I(req).decisions.withdraw(req.principal, req.params["did"], ctx.body["reason"])


@R.add("GET", "/ins/decisions/<did>/record", permission="ins.manage", feature="ins.decisions", codes=["INS025"])
def dec_record(req, ctx):
    return Response(200, raw=I(req).decisions.record(req.principal, req.params["did"]).encode(), content_type="text/plain; charset=utf-8")


# ------------------------------------------------------------------ importing, readiness and the personal digest
@R.add("GET", "/ins/import/kinds", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def import_kinds(req, ctx):
    return {"kinds": I(req).importer.kinds()}


@R.add("GET", "/ins/import/template/<kind>", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def import_template(req, ctx):
    return I(req).importer.template(req.params["kind"])


@R.add("POST", "/ins/import/<kind>/plan", permission="ins.manage", feature="ins.assistant", codes=["INS001"],
       schema={"csv": (str, True, {"min": 5, "max": 2_000_000}), "mapping": (dict, False, {"default": {}}), "delimiter": (str, False, {"max": 1})})
def import_plan(req, ctx):
    from ..ins.importer import public_plan
    b = ctx.body
    return public_plan(I(req).importer.plan(req.principal, req.params["kind"], b["csv"], mapping=b["mapping"], delimiter=b.get("delimiter")))


@R.add("POST", "/ins/import/<kind>/apply", permission="ins.manage", feature="ins.assistant", codes=["INS001"],
       schema={"csv": (str, True, {"min": 5, "max": 2_000_000}), "mapping": (dict, False, {"default": {}}), "delimiter": (str, False, {"max": 1}), "submit": (bool, False, {"default": False}), "skip_errors": (bool, False, {"default": False})})
def import_apply(req, ctx):
    b = ctx.body
    return I(req).importer.apply(req.principal, req.params["kind"], b["csv"], mapping=b["mapping"], delimiter=b.get("delimiter"), submit=b["submit"], skip_errors=b["skip_errors"])


@R.add("GET", "/ins/readiness", permission="ins.manage", feature="ins.assistant", codes=["INS001"])
def readiness(req, ctx):
    return I(req).readiness.run(req.principal)


@R.add("GET", "/ins/digest", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def digest(req, ctx):
    return I(req).digest.build(req.principal, _int(req, "days", 14, 1, 60))


# ------------------------------------------------------------------ administration
@R.add("POST", "/ins/admin/maintenance", permission="ins.admin", feature="ins.assistant", codes=["INS001"])
def admin_maintenance(req, ctx):
    i = I(req)
    t = req.principal.tenant_id
    return {"sla": i.desk.sla_scan(t), "cases": i.processes.overdue_scan(t), "announcements": i.announcements.expire_scan(t), "faq": i.faq.review_scan(t), "questions_purged": i.assistant.purge(t)}


# ------------------------------------------------------------------ batch 6 carry-overs (session memory, escalation, flood control, starter pack, search, export)
@R.add("GET", "/ins/search", permission="ins.use", feature="ins.assistant", codes=["INS001", "INS003"])
def ins_search(req, ctx):
    kinds = req.q("kinds")
    return req.environ["silas.app"].ins.search.search(req.principal, req.q("q", ""), kinds=kinds.split(",") if kinds else None, limit=req.q("limit", 20, int))


@R.add("POST", "/ins/questions/<qid>/escalate", permission="ins.use", feature="ins.student_support", codes=["INS012", "INS018"], schema={"note": (str, False, {"max": 600})})
def ins_escalate(req, ctx):
    return req.environ["silas.app"].ins.escalation.escalate(req.principal, req.params["qid"], ctx.body.get("note", ""))


@R.add("GET", "/ins/escalations/stats", permission="ins.analytics", feature="ins.student_support", codes=["INS012"])
def ins_escalation_stats(req, ctx):
    return req.environ["silas.app"].ins.escalation.stats(req.principal.tenant_id, req.q("days", 30, int))


@R.add("DELETE", "/ins/sessions/<sid>", permission="ins.use", feature="ins.assistant", codes=["INS001"])
def ins_session_clear(req, ctx):
    return req.environ["silas.app"].ins.memory.clear(req.principal, req.params["sid"])


@R.add("GET", "/ins/flood/blocked", permission="ins.admin", feature="ins.assistant", codes=["INS020"])
def ins_flood_blocked(req, ctx):
    return {"blocked": req.environ["silas.app"].ins.flood.blocked(req.principal.tenant_id)}


@R.add("DELETE", "/ins/flood/blocked/<uid>", permission="ins.admin", feature="ins.assistant", codes=["INS020"])
def ins_flood_unblock(req, ctx):
    return req.environ["silas.app"].ins.flood.unblock(req.principal, req.params["uid"])


@R.add("GET", "/ins/starter", permission="ins.admin", feature="ins.records", codes=["INS001"])
def ins_starter(req, ctx):
    return req.environ["silas.app"].ins.starter.catalogue(req.principal.tenant_id)


@R.add("POST", "/ins/starter/seed", permission="ins.admin", feature="ins.records", codes=["INS001"], schema={"ids": (list, False)})
def ins_starter_seed(req, ctx):
    return req.environ["silas.app"].ins.starter.seed(req.principal, ctx.body.get("ids"))


@R.add("GET", "/ins/export/<kind>.csv", permission="ins.use", feature="ins.analytics", codes=["INS018"])
def ins_export(req, ctx):
    from .framework import Response
    data = req.environ["silas.app"].ins.exports.csv(req.principal, req.params["kind"], days=req.q("days", 30, int))
    return Response(200, raw=data, content_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="silas-{req.params["kind"]}.csv"'})


@R.add("GET", "/ins/exports", permission="ins.analytics", feature="ins.analytics", codes=["INS018"])
def ins_export_history(req, ctx):
    return {"exports": req.environ["silas.app"].ins.exports.history(req.principal.tenant_id)}
