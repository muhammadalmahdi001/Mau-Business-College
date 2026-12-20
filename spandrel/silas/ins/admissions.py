"""INS007 Admission Information Assistant.

Entry requirements are approved records per programme.  ``check_eligibility`` compares an applicant's declared qualifications with each criterion and reports, criterion by
criterion, what is met and what is short - including alternative routes (bridging, mature entry, lower-level certificate).  It is guidance, never an admission decision: the
result always says that the Admissions office decides.  KCSE grades map to points (A = 12 ... E = 1); other schemes can be added through ``GRADE_SCHEMES``.
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import Finding, as_list, choice_field, clip, fmt_range, money, need, norm, num_field, record_source, text_field
from .records import KindSpec, RecordStore

KCSE = {"A": 12, "A-": 11, "B+": 10, "B": 9, "B-": 8, "C+": 7, "C": 6, "C-": 5, "D+": 4, "D": 3, "D-": 2, "E": 1}
GRADE_SCHEMES = {"KCSE": KCSE}
POINTS_TO_GRADE = {v: k for k, v in KCSE.items()}


def grade_points(g: str, scheme: str = "KCSE") -> int:
    table = GRADE_SCHEMES.get(scheme.upper())
    if table is None:
        raise ValidationError(f"unknown grade scheme '{scheme}'", detail={"schemes": sorted(GRADE_SCHEMES)})
    key = str(g).strip().upper().replace("PLUS", "+").replace("MINUS", "-")
    if key not in table:
        raise ValidationError(f"'{g}' is not a {scheme} grade", detail={"grades": list(table)})
    return table[key]


def _criteria(d: dict) -> dict:
    out = {"min_mean_grade": None, "min_aggregate_points": None, "subjects": [], "min_age": None}
    scheme = (d.get("scheme") or "KCSE").upper()
    if d.get("min_mean_grade"):
        grade_points(d["min_mean_grade"], scheme)
        out["min_mean_grade"] = str(d["min_mean_grade"]).upper()
    if d.get("min_aggregate_points") is not None:
        out["min_aggregate_points"] = num_field(d, "min_aggregate_points", lo=0, hi=100)
    if d.get("min_age") is not None:
        out["min_age"] = int(num_field(d, "min_age", lo=10, hi=80))
    for s in d.get("subjects") or []:
        need(isinstance(s, dict) and s.get("name"), "every subject requirement needs a 'name'")
        grade_points(s["min_grade"], scheme)
        out["subjects"].append({"name": s["name"].strip(), "min_grade": str(s["min_grade"]).upper(), "any_of": [x.strip() for x in as_list(s.get("any_of"), "any_of")]})
    return out


def validate_requirement(d: dict) -> dict:
    out = {"programme_code": text_field(d, "programme_code", max_len=80), "scheme": (d.get("scheme") or "KCSE").upper()}
    out.update(_criteria(d))
    out["documents"] = [clip(x, 200) for x in as_list(d.get("documents"), "documents")]
    out["other"] = [clip(x, 300) for x in as_list(d.get("other"), "other")]
    out["application_fee"] = num_field(d, "application_fee", lo=0, hi=1_000_000, required=False)
    out["currency"] = (d.get("currency") or "KES").upper()[:3]
    routes = []
    for r in d.get("alt_routes") or []:
        need(isinstance(r, dict) and r.get("name"), "every alternative route needs a 'name'")
        routes.append({"name": r["name"].strip(), "description": clip(r.get("description", ""), 400), **_criteria({**r, "scheme": out["scheme"]}), "documents": [clip(x, 200) for x in as_list(r.get("documents"), "documents")]})
    out["alt_routes"] = routes
    return out


class AdmissionService:
    def __init__(self, app, store: RecordStore, calendar, programmes):
        self.app, self.store, self.calendar, self.programmes = app, store, calendar, programmes
        store.register_kind(KindSpec("admission_requirement", "Admission requirement", validate_requirement, search_fields=("programme_code", "documents", "other"),
                                     description="Entry requirements, documents and alternative routes for one programme.",
                                     example={"programme_code": "DBM", "min_mean_grade": "C-", "subjects": [{"name": "English", "min_grade": "C-"}, {"name": "Mathematics", "min_grade": "D+", "any_of": ["Business Studies"]}],
                                              "documents": ["KCSE certificate", "National ID or birth certificate"], "application_fee": 1000}))

    def requirement(self, tenant_id: str, programme_ref: str):
        prog = self.programmes.programme(tenant_id, programme_ref)
        rec = self.store.live_one(tenant_id, "admission_requirement", prog.data.get("admission_key") or prog.key)
        if rec is None:
            rec = next((r for r in self.store.live(tenant_id, "admission_requirement") if r.data["programme_code"].lower() == prog.key.lower()), None)
        if rec is None:
            raise NotFound(f"no approved entry requirements are recorded for {prog.title}", detail={"programme": prog.key})
        return prog, rec

    # ------------------------------------------------------------------ eligibility
    @staticmethod
    def _evaluate(c: dict, q: dict, scheme: str) -> list[dict]:
        rows: list[dict] = []
        subjects = {k.strip().lower(): v for k, v in (q.get("subjects") or {}).items()}
        mean = q.get("mean_grade")
        if c.get("min_mean_grade"):
            if mean is None:
                rows.append({"criterion": "mean grade", "required": c["min_mean_grade"], "actual": None, "met": None, "note": "mean grade not provided"})
            else:
                ok = grade_points(mean, scheme) >= grade_points(c["min_mean_grade"], scheme)
                rows.append({"criterion": "mean grade", "required": c["min_mean_grade"], "actual": str(mean).upper(), "met": ok})
        if c.get("min_aggregate_points") is not None:
            pts = q.get("aggregate_points")
            if pts is None and mean is not None:
                rows.append({"criterion": "aggregate points", "required": c["min_aggregate_points"], "actual": None, "met": None, "note": "aggregate points not provided"})
            else:
                rows.append({"criterion": "aggregate points", "required": c["min_aggregate_points"], "actual": pts, "met": pts is not None and pts >= c["min_aggregate_points"]})
        for s in c.get("subjects", []):
            names = [s["name"]] + s.get("any_of", [])
            got = [(n, subjects.get(n.lower())) for n in names if subjects.get(n.lower()) is not None]
            need_pts = grade_points(s["min_grade"], scheme)
            label = s["name"] + (f" (or {' / '.join(s['any_of'])})" if s.get("any_of") else "")
            if not got:
                rows.append({"criterion": label, "required": s["min_grade"], "actual": None, "met": None, "note": "subject grade not provided"})
                continue
            best = max(got, key=lambda x: grade_points(x[1], scheme))
            rows.append({"criterion": label, "required": s["min_grade"], "actual": f"{best[1].upper()} ({best[0]})", "met": grade_points(best[1], scheme) >= need_pts})
        if c.get("min_age"):
            age = q.get("age")
            rows.append({"criterion": "minimum age", "required": c["min_age"], "actual": age, "met": None if age is None else age >= c["min_age"], **({} if age is not None else {"note": "age not provided"})})
        return rows

    @staticmethod
    def _verdict(rows: list[dict]) -> str:
        if any(r["met"] is False for r in rows):
            return "not_met"
        if any(r["met"] is None for r in rows):
            return "incomplete"
        return "met"

    def check_eligibility(self, p: Principal, programme_ref: str, qualifications: dict) -> dict:
        need(isinstance(qualifications, dict), "qualifications must be an object")
        prog, rec = self.requirement(p.tenant_id, programme_ref)
        scheme = rec.data["scheme"]
        q = dict(qualifications)
        if q.get("mean_grade"):
            grade_points(q["mean_grade"], scheme)
        for g in (q.get("subjects") or {}).values():
            grade_points(g, scheme)
        if not q.get("mean_grade") and q.get("aggregate_points") is None and not q.get("subjects"):
            raise ValidationError("give at least a mean grade or some subject grades")
        rows = self._evaluate(rec.data, q, scheme)
        verdict = self._verdict(rows)
        routes = []
        for r in rec.data["alt_routes"]:
            rr = self._evaluate(r, q, scheme)
            routes.append({"route": r["name"], "description": r["description"], "status": self._verdict(rr) if rr else "ask_admissions", "criteria": rr, "documents": r["documents"]})
        shortfalls = [f"{r['criterion']}: needs {r['required']}, you have {r['actual']}" for r in rows if r["met"] is False]
        missing = [f"{r['criterion']}: {r.get('note', 'not provided')}" for r in rows if r["met"] is None]
        msg = {"met": f"Based on what you entered, you meet the stated entry requirements for {prog.title}.", "not_met": f"Based on what you entered, you do not meet all entry requirements for {prog.title}.",
               "incomplete": f"I cannot tell yet: some details needed for {prog.title} were not provided."}[verdict]
        return {"programme": prog.key, "name": prog.title, "verdict": verdict, "message": msg, "criteria": rows, "shortfalls": shortfalls, "missing_information": missing,
                "alternative_routes": [x for x in routes if x["status"] in ("met", "incomplete", "ask_admissions")] if verdict != "met" else [],
                "documents": rec.data["documents"], "other_requirements": rec.data["other"], "version": rec.version,
                "notice": "This is guidance based on the approved entry requirements. Only the Admissions office can offer a place."}

    # ------------------------------------------------------------------ checklist and intake
    def application_checklist(self, p: Principal, programme_ref: str) -> dict:
        prog, rec = self.requirement(p.tenant_id, programme_ref)
        d = rec.data
        steps = [{"step": 1, "title": "Confirm you meet the entry requirements", "detail": self._requirement_text(d)}, {"step": 2, "title": "Prepare your documents", "items": d["documents"]}]
        if d["application_fee"]:
            steps.append({"step": 3, "title": "Pay the application fee", "detail": money(d["application_fee"], d["currency"])})
        steps.append({"step": len(steps) + 1, "title": "Submit the application before the closing date", "detail": self.intake_summary(p, prog.key)["text"]})
        return {"programme": prog.key, "name": prog.title, "steps": steps, "other_requirements": d["other"], "version": rec.version}

    @staticmethod
    def _requirement_text(d: dict) -> str:
        parts = []
        if d["min_mean_grade"]:
            parts.append(f"a mean grade of at least {d['min_mean_grade']}")
        for s in d["subjects"]:
            alt = f" (or {' / '.join(s['any_of'])})" if s["any_of"] else ""
            parts.append(f"{s['name']}{alt} at {s['min_grade']} or better")
        if d["min_aggregate_points"] is not None:
            parts.append(f"at least {d['min_aggregate_points']:g} aggregate points")
        if d["min_age"]:
            parts.append(f"age {d['min_age']} or over")
        return ("You need " + ", ".join(parts) + ".") if parts else "No minimum grades are recorded."

    def intake_summary(self, p: Principal, programme_ref: str) -> dict:
        prog = self.programmes.programme(p.tenant_id, programme_ref)
        events = [e for e in self.calendar.upcoming(p, days=270, programme=prog.key, limit=20) if e["category"] in ("intake", "registration", "deadline", "orientation")]
        text = f"{prog.title} intakes: {', '.join(__import__('calendar').month_name[m] for m in prog.data['intakes'])}." if prog.data["intakes"] else f"The intake months for {prog.title} are not recorded."
        if events:
            e = events[0]
            text += f" Next dated event: {e['title']} ({fmt_range(e['start_ts'], e['end_ts'])})."
        return {"programme": prog.key, "intakes": prog.data["intakes"], "upcoming": events[:5], "text": text}

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        refs = ents.programmes
        if not refs:
            reqs = self.store.live(p.tenant_id, "admission_requirement")
            if reqs and re.search(r"\b(entry|requirements?|apply|admission)\b", n):
                names = []
                for r in reqs[:10]:
                    try:
                        names.append(self.programmes.programme(p.tenant_id, r.data["programme_code"]).title)
                    except NotFound:
                        names.append(r.data["programme_code"])
                out.append(Finding("admission", "list", "Entry requirements are published for: " + "; ".join(names) + ". Name the programme to see its requirements.", {"programmes": len(reqs)},
                                   {"type": "record", "kind": "admission_requirement", "key": "*", "version": None, "title": "admission requirements"}, confidence=0.6))
            return out
        try:
            prog, rec = self.requirement(p.tenant_id, refs[0])
        except NotFound as exc:
            return [Finding("admission", "unknown", exc.message + ". The Admissions office can confirm.", {}, None, confidence=0.4)]
        d, src = rec.data, record_source(rec)
        has_grades = bool(ents.grades) and re.search(r"\b(qualify|eligible|get in|admitted|enough|can i|will i|do i meet|scored|got|mean grade|with a)\b", n)
        if has_grades:
            mean = None
            m = re.search(r"(?i)(?:mean (?:grade )?(?:of )?|grade (?:of )?|scored |got |with an? |a )((?:[a-e][+-]?))\b", question)
            mean = (m.group(1) if m else ents.grades[0]).upper()
            try:
                res = self.check_eligibility(p, prog.key, {"mean_grade": mean})
                out.append(Finding("admission", "eligibility", res["message"] + (" " + "; ".join(res["shortfalls"]) + "." if res["shortfalls"] else "") + (" Subject grades are also required: " + "; ".join(res["missing_information"]) + "." if res["missing_information"] else ""),
                                   {"verdict": res["verdict"]}, src))
                for r in res["alternative_routes"][:2]:
                    out.append(Finding("admission", "alternative_route", f"Alternative route: {r['route']}. {r['description']}".strip(), {"route": r["route"]}, src, confidence=0.75))
                out.append(Finding("admission", "notice", res["notice"], {}, src, confidence=0.9))
                return out
            except ValidationError:
                pass
        if re.search(r"\b(documents?|bring|attach|papers|certificates? needed)\b", n):
            out.append(Finding("admission", "documents", f"For {prog.title} you need: " + "; ".join(d["documents"]) + ".", {"documents": d["documents"]}, src) if d["documents"] else Finding("admission", "documents", "No document list is recorded for this programme.", {}, src, confidence=0.5))
        if re.search(r"\b(fee|cost|pay)\b", n) and re.search(r"\bappl", n) and d["application_fee"]:
            out.append(Finding("admission", "application_fee", f"The application fee for {prog.title} is {money(d['application_fee'], d['currency'])}.", {"amount": d["application_fee"]}, src))
        if re.search(r"\b(intake|when|deadline|closing|start)\b", n):
            s = self.intake_summary(p, prog.key)
            out.append(Finding("admission", "intake", s["text"], {"intakes": s["intakes"]}, src))
        if re.search(r"\b(alternative|mature|bridging|other route|did not|didn't|failed|below)\b", n) and d["alt_routes"]:
            for r in d["alt_routes"][:3]:
                out.append(Finding("admission", "alternative_route", f"{r['name']}: {r['description']}".strip(": "), {"route": r["name"]}, src))
        if not out:
            out.append(Finding("admission", "requirements", f"Entry requirements for {prog.title}: " + self._requirement_text(d) + (" Other: " + "; ".join(d["other"]) if d["other"] else ""), {"min_mean_grade": d["min_mean_grade"]}, src))
        return out
