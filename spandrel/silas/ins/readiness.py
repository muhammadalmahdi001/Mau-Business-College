"""Go-live readiness audit for the institutional assistants.

An assistant that is "installed" but has no approved calendar, no fee policy and no emergency contacts will abstain on most questions - or worse, answer a crisis question without a phone number.
This audit tells the registrar, before launch and after every term, exactly what is missing or inconsistent, by feature code, with the record kind to add and a severity:

* ``blocker``  - the assistant would give a wrong, empty or unsafe answer in this area (no emergency contacts, calendar without a current term, a fee item for an unknown programme)
* ``warning``  - answers will be thin or stale (no FAQ, unit without learning outcomes, office without hours)
* ``info``     - housekeeping

Checks cover: required record kinds per feature, references between kinds (programme -> fee items, units -> courses, services -> offices and fees, exam slots -> courses ...), currency (a calendar
for this and the next academic year, fee items for the current year, records about to end), configuration (emergency contacts, service levels, self-approval) and the review backlog.
The score is the weighted share of checks that pass; blockers are listed first.
"""
from __future__ import annotations

import datetime as dt

from ..core.db import now
from ..core.security import Principal
from .common import DAY_S, DOMAINS, academic_year, day_start, norm, to_date
from .records import RecordStore

SEV_WEIGHT = {"blocker": 5, "warning": 2, "info": 1}


class Check:
    def __init__(self, feature: str, area: str, severity: str, ok: bool, message: str, fix: str = "", detail: list | None = None):
        self.feature, self.area, self.severity, self.ok, self.message, self.fix, self.detail = feature, area, severity, ok, message, fix, detail or []

    def to_dict(self) -> dict:
        return {"feature": self.feature, "area": self.area, "severity": self.severity, "status": "pass" if self.ok else "fail", "message": self.message, "fix": self.fix or None, "examples": self.detail[:5] or None}


class ReadinessAudit:
    def __init__(self, app, store: RecordStore, ins):
        self.app, self.store, self.ins = app, store, ins

    def live(self, t: str, kind: str):
        return self.store.live(t, kind, any_date=True)

    def run(self, p: Principal) -> dict:
        p.require("ins.manage")
        t = p.tenant_id
        checks: list[Check] = []
        add = lambda *a, **k: checks.append(Check(*a, **k))
        L = lambda kind: self.live(t, kind)
        today = day_start(now())
        year = academic_year(today)
        next_year = f"{int(year[:4]) + 1}/{int(year[:4]) + 2}"

        # ---- safety and configuration
        contacts = self.app.config.get("ins.emergency_contacts", t, []) or []
        add("INS012", "Student support", "blocker", bool(contacts), "Emergency contacts are configured for the crisis response" if contacts else "No emergency contacts are configured; the crisis response will only give generic advice",
            "Set the config key ins.emergency_contacts to a list of {name, phone}")
        if self.app.config.get("ins.allow_self_approval", t, False):
            add("INS001", "Governance", "warning", False, "Self-approval is enabled: authors of records can approve their own work", "Set ins.allow_self_approval to false for production")
        sla = self.app.config.get("ins.sla_hours", t, {}) or {}
        add("INS016", "Service desk", "warning", all(k in sla for k in ("urgent", "high", "normal", "low")), "Service levels are defined for every priority" if all(k in sla for k in ("urgent", "high", "normal", "low")) else "Service levels are missing for some priorities",
            "Set ins.sla_hours with urgent, high, normal and low (hours)")

        # ---- calendar
        events = L("calendar_event")
        terms = [r for r in events if r.data["category"] == "term"]
        cur = [r for r in terms if r.data["start_ts"] <= today <= (r.data.get("end_ts") or r.data["start_ts"])]
        future = [r for r in terms if r.data["start_ts"] > today]
        add("INS004", "Academic calendar", "blocker", bool(events), f"{len(events)} calendar events are approved" if events else "The academic calendar is empty", "Add term, registration and examination events (kind calendar_event) or import a CSV")
        add("INS004", "Academic calendar", "blocker", bool(cur or future), "A current or upcoming term exists" if (cur or future) else "No current or upcoming term is in the calendar; term questions will not be answered", "Add the next term (category term)")
        add("INS004", "Academic calendar", "warning", any(r.data["academic_year"] == next_year for r in events) or bool(future), "The calendar looks ahead to the next academic year" if (any(r.data["academic_year"] == next_year for r in events) or future) else f"No events for {next_year}", f"Add the {next_year} calendar")
        for cat in ("exam", "registration"):
            add("INS004", "Academic calendar", "warning", any(r.data["category"] == cat and (r.data.get("end_ts") or r.data["start_ts"]) >= today for r in events), f"An upcoming '{cat}' event exists" if any(r.data["category"] == cat and (r.data.get("end_ts") or r.data["start_ts"]) >= today for r in events) else f"No upcoming '{cat}' event", f"Add the {cat} dates")
        integ = self.ins.calendar.integrity(p)
        add("INS004", "Academic calendar", "warning", integ["errors"] == 0, "The calendar passes its integrity check" if integ["errors"] == 0 else f"The calendar has {integ['errors']} integrity error(s)", "Run /ins/calendar/integrity", [i["message"] for i in integ["issues"] if i["severity"] == "error"])

        # ---- programmes, courses, admissions
        progs, courses = L("programme"), L("course")
        add("INS005", "Programmes", "blocker", bool(progs), f"{len(progs)} programmes are approved" if progs else "No programmes are approved", "Add programmes (kind programme) or import a CSV")
        add("INS006", "Courses", "blocker", bool(courses), f"{len(courses)} units are approved" if courses else "No units are approved", "Add units (kind course) or import a CSV")
        if progs and courses:
            cat = self.ins.programmes.catalogue_check(p)
            add("INS006", "Courses", "blocker", cat["errors"] == 0, "The programme and unit catalogue is consistent" if cat["errors"] == 0 else f"The catalogue has {cat['errors']} error(s)", "Run /ins/catalogue/check", [i["message"] for i in cat["issues"] if i["severity"] == "error"])
        no_adm = [r.key for r in progs if not self.store.live_one(t, "admission_requirement", r.data.get("admission_key") or r.key) and not any(a.data["programme_code"].lower() == r.key.lower() for a in L("admission_requirement"))]
        add("INS007", "Admissions", "warning", not no_adm, "Every programme has entry requirements" if not no_adm else f"{len(no_adm)} programme(s) have no entry requirements", "Add admission_requirement records", no_adm)
        no_fee = [r.key for r in progs if not any((not f.data["programme_codes"]) is False and r.key.lower() in [c.lower() for c in f.data["programme_codes"]] and f.data["category"] == "tuition" for f in L("fee_item"))]
        add("INS011", "Fees", "blocker", not no_fee, "Every programme has a tuition fee item" if not no_fee else f"{len(no_fee)} programme(s) have no tuition fee", "Add fee_item records with category tuition", no_fee)
        no_units = [r.key for r in progs if not r.data["units"]]
        add("INS005", "Programmes", "warning", not no_units, "Every programme lists its units" if not no_units else f"{len(no_units)} programme(s) list no units", "Add the unit list", no_units)
        no_outcomes = [r.key for r in courses if not r.data["learning_outcomes"]]
        add("INS006", "Courses", "info", len(no_outcomes) <= max(1, len(courses) // 10), "Most units state learning outcomes" if len(no_outcomes) <= max(1, len(courses) // 10) else f"{len(no_outcomes)} units have no learning outcomes", "Add learning outcomes", no_outcomes)
        add("INS008", "Registration", "warning", any(r.data["student_type"] == "new" for r in L("registration_rule")), "Registration steps exist for new students" if any(r.data["student_type"] == "new" for r in L("registration_rule")) else "No registration steps for new students", "Add a registration_rule for new students")
        add("INS008", "Registration", "info", any(r.data["student_type"] == "continuing" for r in L("registration_rule")), "Registration steps exist for continuing students" if any(r.data["student_type"] == "continuing" for r in L("registration_rule")) else "No registration steps for continuing students", "Add a registration_rule for continuing students")

        # ---- examinations, assessment
        schemes = {r.key.lower(): r for r in L("assessment_scheme")}
        scales = {r.key.lower() for r in L("grading_scale")}
        add("INS010", "Assessment", "blocker", "default" in schemes, "A default assessment scheme exists" if "default" in schemes else "No assessment scheme named 'default'; result calculators cannot run", "Add an assessment_scheme with key default")
        add("INS010", "Assessment", "blocker", "default" in scales, "A default grading scale exists" if "default" in scales else "No grading scale named 'default'; grades and GPA cannot be calculated", "Add a grading_scale with key default")
        bad_scale = [r.key for r in schemes.values() if r.data["grade_scale"] and r.data["grade_scale"].lower() not in scales]
        add("INS010", "Assessment", "blocker", not bad_scale, "Every scheme names an existing grading scale" if not bad_scale else f"{len(bad_scale)} scheme(s) name a grading scale that does not exist", "Fix grade_scale", bad_scale)
        bad_scheme = [r.key for r in courses if r.data.get("assessment_scheme") and r.data["assessment_scheme"].lower() not in schemes]
        add("INS010", "Assessment", "warning", not bad_scheme, "Every unit names an existing assessment scheme" if not bad_scheme else f"{len(bad_scheme)} unit(s) name a scheme that does not exist", "Fix assessment_scheme on the unit", bad_scheme)
        rules = L("exam_rule")
        add("INS009", "Examinations", "warning", any(r.data["category"] == "eligibility" for r in rules), "Examination eligibility rules exist" if any(r.data["category"] == "eligibility" for r in rules) else "No examination eligibility rule", "Add an exam_rule with category eligibility")
        codes = {r.key for r in courses}
        bad_slot = [r.key for r in L("exam_slot") if r.data["course_code"] not in codes]
        add("INS009", "Examinations", "warning", not bad_slot, "Every timetable slot refers to a known unit" if not bad_slot else f"{len(bad_slot)} timetable slot(s) refer to unknown units", "Fix course_code on the slots", bad_slot)

        # ---- fees
        add("INS011", "Fees", "blocker", bool(L("fee_policy")), "A fee policy exists" if L("fee_policy") else "No fee policy: refunds, late fees and instalments cannot be answered", "Add a fee_policy record")
        prog_codes = {r.key.lower() for r in progs}
        bad_fee = [r.key for r in L("fee_item") if any(c.lower() not in prog_codes for c in r.data["programme_codes"])]
        add("INS011", "Fees", "blocker", not bad_fee, "Every fee item refers to known programmes" if not bad_fee else f"{len(bad_fee)} fee item(s) refer to unknown programmes", "Fix programme_codes", bad_fee)
        stale = [r.key for r in L("fee_item") if r.data["academic_year"] and r.data["academic_year"] < year]
        add("INS011", "Fees", "warning", not stale, "No fee item is for a past year" if not stale else f"{len(stale)} fee item(s) are for a past academic year", "Retire or update them", stale)

        # ---- offices, services, support
        offices = {norm(o.title) for o in L("office")} | {norm(a) for o in L("office") for a in o.data["aliases"]}
        add("INS023", "Navigation", "warning", bool(offices), f"{len(offices)} offices are defined" if offices else "No offices are defined; referrals will name an office without contact details", "Add office records")
        no_hours = [o.key for o in L("office") if not o.data["hours"]]
        add("INS023", "Navigation", "info", not no_hours, "Every office has opening hours" if not no_hours else f"{len(no_hours)} office(s) have no opening hours", "Add hours", no_hours)
        needed = sorted({d["office"] for d in DOMAINS.values()} - {"Reception"})
        missing_off = [o for o in needed if norm(o) not in offices]
        add("INS023", "Navigation", "warning", not missing_off or not offices, "Every referral office has a record" if not missing_off else f"{len(missing_off)} office(s) used for referrals have no record", "Add the offices", missing_off)
        graph = self.ins.navigation.check_graph(p)
        add("INS023", "Navigation", "warning", graph["ok"], "The service graph has no cycles or missing steps" if graph["ok"] else "The service graph has errors", "Run /ins/navigation/check", [i["message"] for i in graph["issues"] if i["severity"] == "error"])
        services = L("service")
        add("INS014", "Registrar support", "warning", bool(services), f"{len(services)} services are defined" if services else "No services are defined (transcripts, clearance ...)", "Add service records or import a CSV")
        books = L("library_resource")
        bad_books = [r.key for r in books if any(c not in codes for c in r.data["course_codes"])]
        add("INS015", "Library", "info", not bad_books, "Library resources link only to known units" if not bad_books else f"{len(bad_books)} resource(s) link to unknown units", "Fix course_codes", bad_books)
        add("INS015", "Library", "warning", bool(L("library_rule")), "Borrowing rules exist" if L("library_rule") else "No library borrowing rule", "Add a library_rule")
        for dom, code in (("ict", "INS016"), ("student_support", "INS012"), ("registrar", "INS014"), ("trainer_support", "INS013")):
            n = sum(1 for r in L("playbook") if r.data["domain"] == dom)
            add(code, DOMAINS[dom]["label"], "warning", n > 0, f"{n} playbook(s) for {DOMAINS[dom]['label'].lower()}" if n else f"No playbooks for {DOMAINS[dom]['label'].lower()}", "Add playbook records")
        add("INS016", "ICT support", "info", bool(L("ict_article")), "ICT articles exist" if L("ict_article") else "No ICT knowledge articles", "Add ict_article records")
        add("INS017", "Quality assurance", "info", bool(L("qa_standard")), "Quality standards are loaded" if L("qa_standard") else "No quality standards are loaded", "Add qa_standard records for your frameworks")

        # ---- documents, templates, processes, glossary, FAQ
        kn = self.app.db
        docs = {r["doc_type"]: r["n"] for r in kn.query("SELECT doc_type, COUNT(*) AS n FROM documents WHERE tenant_id=? AND approval_state='approved' GROUP BY doc_type", [t])}
        add("INS002", "Policy", "blocker", docs.get("policy", 0) > 0, f"{docs.get('policy', 0)} approved policy document(s)" if docs.get("policy") else "No approved policy documents; policy questions will abstain", "Ingest and approve policies in the knowledge base")
        add("INS003", "Handbook", "warning", docs.get("handbook", 0) > 0, f"{docs.get('handbook', 0)} approved handbook(s)" if docs.get("handbook") else "No approved student handbook", "Ingest and approve the handbook")
        tmpl = {r.data["doc_type"] for r in L("doc_template")}
        add("INS019", "Documents", "warning", {"memo", "letter"} <= tmpl, "Memo and letter templates exist" if {"memo", "letter"} <= tmpl else "Memo and/or letter templates are missing", "Add doc_template records", sorted({"memo", "letter"} - tmpl))
        add("INS024", "Workflows", "warning", bool(L("process")), f"{len(L('process'))} process(es) defined" if L("process") else "No institutional processes are defined", "Add process records (leave, deferment ...)")
        add("INS022", "Announcements", "info", bool(L("glossary")), f"{len(L('glossary'))} glossary terms" if L("glossary") else "No glossary: notices will not explain institutional terms", "Add glossary records")
        faq = self.app.db.scalar("SELECT COUNT(*) FROM ins_faq WHERE tenant_id=? AND status='published' AND needs_review=0 AND deleted_at IS NULL", [t], default=0)
        add("INS021", "FAQ", "info", faq > 0, f"{faq} published FAQ(s)" if faq else "No published FAQ yet (expected at launch; it grows from the question log)", "Use /ins/faq/candidates after the first weeks")
        flagged = self.app.db.scalar("SELECT COUNT(*) FROM ins_faq WHERE tenant_id=? AND needs_review=1 AND deleted_at IS NULL", [t], default=0)
        add("INS021", "FAQ", "warning", flagged == 0, "No FAQ is waiting for review" if flagged == 0 else f"{flagged} FAQ(s) need review because their sources changed", "Review them in /ins/faq?needs_review=1")

        # ---- housekeeping
        due = self.store.review_due(p)
        add("INS001", "Records", "warning", not due["expired"], "No live record has passed its end date" if not due["expired"] else f"{len(due['expired'])} live record(s) have passed their end date", "Retire or extend them", [f"{x['kind']}:{x['key']}" for x in due["expired"]])
        pending = self.app.db.query("SELECT r.kind, r.rkey, v.submitted_at FROM ins_records r JOIN ins_record_versions v ON v.record_id=r.id AND v.version=r.latest_version WHERE r.tenant_id=? AND v.status='pending' AND v.submitted_at<?", [t, now() - 7 * DAY_S])
        add("INS001", "Records", "warning", not pending, "No record has waited more than a week for approval" if not pending else f"{len(pending)} record(s) have waited over a week for approval", "Review /ins/records/pending", [f"{x['kind']}:{x['rkey']}" for x in pending])

        total_w = sum(SEV_WEIGHT[c.severity] for c in checks)
        got = sum(SEV_WEIGHT[c.severity] for c in checks if c.ok)
        failing = sorted((c for c in checks if not c.ok), key=lambda c: -SEV_WEIGHT[c.severity])
        by_feature: dict[str, dict] = {}
        for c in checks:
            f = by_feature.setdefault(c.feature, {"passed": 0, "failed": 0})
            f["passed" if c.ok else "failed"] += 1
        return {"score": round(100 * got / total_w, 1) if total_w else 0.0, "ready_for_launch": not any(c.severity == "blocker" for c in failing), "blockers": [c.to_dict() for c in failing if c.severity == "blocker"],
                "warnings": [c.to_dict() for c in failing if c.severity == "warning"], "info": [c.to_dict() for c in failing if c.severity == "info"], "passed": [c.to_dict() for c in checks if c.ok], "by_feature": dict(sorted(by_feature.items())),
                "checks": len(checks), "academic_year": year}
