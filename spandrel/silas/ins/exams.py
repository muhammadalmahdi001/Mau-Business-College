"""INS009 Examination Information Assistance and INS010 Assessment Information Assistance.

Examination rules, timetables, assessment schemes and grading scales are approved records.  On top of them this module provides calculators whose arithmetic is exact
(``Decimal``): the weighted course mark, whether the pass conditions are met (overall pass mark *and* any minimum exam mark), the grade, the exam mark still needed to pass or to
reach a target, GPA over several units, the award classification, and timetable clash detection.  Nothing here reads a student's real marks: the person supplies the numbers.
"""
from __future__ import annotations

import math
import re
from decimal import Decimal

from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import D, Finding, as_list, choice_field, clip, date_field, fmt_date, need, norm, num_field, q2, record_source, text_field, to_date
from .programmes import norm_code
from .records import KindSpec, Rec, RecordStore

RULE_CATEGORIES = ("conduct", "eligibility", "identification", "materials", "absence", "malpractice", "results", "appeals", "supplementary", "retake", "venue", "other")
COMPONENT_KINDS = ("cat", "assignment", "practical", "project", "exam", "portfolio", "attendance", "other")


def validate_rule(d: dict) -> dict:
    out = {"category": choice_field(d, "category", RULE_CATEGORIES), "text": text_field(d, "text", max_len=2500), "penalty": text_field(d, "penalty", max_len=600, required=False),
           "applies_to": [x.strip().lower() for x in as_list(d.get("applies_to"), "applies_to")], "steps": [clip(x, 300) for x in as_list(d.get("steps"), "steps")]}
    nums = d.get("numbers") or {}
    need(isinstance(nums, dict) and all(isinstance(v, (int, float, bool)) for v in nums.values()), "'numbers' must map names to numbers")
    out["numbers"] = nums
    return out


def validate_slot(d: dict) -> dict:
    out = {"course_code": norm_code(text_field(d, "course_code", max_len=20)), "paper": text_field(d, "paper", max_len=40, required=False), "venue": text_field(d, "venue", max_len=120, required=False),
           "programme_codes": [c.strip() for c in as_list(d.get("programme_codes"), "programme_codes")]}
    ts = date_field(d, "date")
    out["date"], out["date_ts"] = d["date"] if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(d["date"])) else to_date(ts).isoformat(), ts
    for f in ("start_time", "end_time"):
        v = d.get(f)
        need(isinstance(v, str) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v), f"'{f}' must be HH:MM (24-hour)")
        out[f] = v
    need(out["end_time"] > out["start_time"], "the paper ends before it starts")
    out["term"] = int(num_field(d, "term", lo=1, hi=24, required=False) or 0) or None
    return out


def validate_scheme(d: dict) -> dict:
    comps, total = [], Decimal(0)
    for c in d.get("components") or []:
        need(isinstance(c, dict) and c.get("name"), "every component needs a 'name'")
        w = D(c.get("weight"))
        need(0 < w <= 100, f"component '{c['name']}': weight must be between 0 and 100")
        total += w
        kind = c.get("kind", "other")
        need(kind in COMPONENT_KINDS, f"component '{c['name']}': kind must be one of {COMPONENT_KINDS}")
        count, best = int(c.get("count", 1)), c.get("best_of")
        need(1 <= count <= 20, f"component '{c['name']}': count must be 1 to 20")
        need(best is None or 1 <= int(best) <= count, f"component '{c['name']}': best_of cannot exceed count")
        comps.append({"name": c["name"].strip(), "kind": kind, "weight": float(w), "max_mark": float(c.get("max_mark", 100)), "count": count, "best_of": int(best) if best else None})
    need(comps, "a scheme needs at least one component")
    need(total == 100, f"component weights add up to {total}, not 100")
    need(len({c["name"].lower() for c in comps}) == len(comps), "component names must be unique")
    out = {"components": comps, "pass_mark": float(num_field(d, "pass_mark", lo=0, hi=100, default=40)), "min_exam_mark": num_field(d, "min_exam_mark", lo=0, hi=100, required=False),
           "grade_scale": text_field(d, "grade_scale", max_len=80, required=False), "supplementary_range": None, "notes": text_field(d, "notes", max_len=1000, required=False)}
    sr = d.get("supplementary_range")
    if sr:
        need(isinstance(sr, list) and len(sr) == 2 and sr[0] <= sr[1], "supplementary_range must be [low, high]")
        out["supplementary_range"] = [float(sr[0]), float(sr[1])]
    return out


def validate_scale(d: dict) -> dict:
    bands = []
    for b in d.get("bands") or []:
        need(isinstance(b, dict) and b.get("grade") is not None, "every band needs a 'grade'")
        bands.append({"min": float(b["min"]), "grade": str(b["grade"]), "points": float(b.get("points", 0)), "descriptor": clip(b.get("descriptor", ""), 80)})
    need(bands, "a grading scale needs bands")
    bands.sort(key=lambda b: -b["min"])
    need(bands[-1]["min"] == 0, "the lowest band must start at 0")
    need(len({b["min"] for b in bands}) == len(bands), "two bands start at the same mark")
    cls = [{"min_gpa": float(c["min_gpa"]), "name": c["name"]} for c in (d.get("classification") or [])]
    cls.sort(key=lambda c: -c["min_gpa"])
    return {"bands": bands, "classification": cls, "scale_max": float(d.get("scale_max", max(b["points"] for b in bands))), "pass_grade_min": num_field(d, "pass_grade_min", lo=0, hi=100, required=False)}


class ExamService:
    def __init__(self, app, store: RecordStore, calendar):
        self.app, self.store, self.calendar = app, store, calendar
        store.register_kind(KindSpec("exam_rule", "Examination rule", validate_rule, search_fields=("category", "text", "penalty", "steps"),
                                     description="A rule or procedure about examinations: conduct, eligibility, identification, absence, malpractice, results, appeals, supplementary and retake.",
                                     example={"category": "eligibility", "text": "A student must attend at least 75% of classes and clear fees to sit examinations.", "numbers": {"min_attendance_pct": 75, "requires_fee_clearance": True}}))
        store.register_kind(KindSpec("exam_slot", "Examination timetable slot", validate_slot, search_fields=("course_code", "venue", "paper"), key_pattern=r"[A-Za-z0-9][A-Za-z0-9_.\-/ ]{0,79}",
                                     description="One paper in the examination timetable.", example={"course_code": "BUS101", "date": "2026-11-30", "start_time": "09:00", "end_time": "11:00", "venue": "Main Hall"}))
        store.register_kind(KindSpec("assessment_scheme", "Assessment scheme", validate_scheme, search_fields=("components", "notes"),
                                     description="Components, weights and pass conditions for a course or a type of course.",
                                     example={"components": [{"name": "CAT 1", "kind": "cat", "weight": 15}, {"name": "CAT 2", "kind": "cat", "weight": 15}, {"name": "Final exam", "kind": "exam", "weight": 70}], "pass_mark": 40, "min_exam_mark": 30, "grade_scale": "default"}))
        store.register_kind(KindSpec("grading_scale", "Grading scale", validate_scale, search_fields=("bands", "classification"),
                                     description="Mark bands to grades and grade points, and GPA to award classification.",
                                     example={"bands": [{"min": 70, "grade": "A", "points": 4.0, "descriptor": "Distinction"}, {"min": 0, "grade": "E", "points": 0.0}], "classification": [{"min_gpa": 3.5, "name": "Distinction"}]}))

    # ------------------------------------------------------------------ schemes and scales
    def scheme(self, tenant_id: str, ref: str | None = None, course_code: str | None = None) -> Rec:
        if course_code:
            c = self.store.live_one(tenant_id, "course", norm_code(course_code))
            if c and c.data.get("assessment_scheme"):
                ref = c.data["assessment_scheme"]
        rec = self.store.live_one(tenant_id, "assessment_scheme", ref or "default")
        if rec is None:
            raise NotFound(f"no approved assessment scheme '{ref or 'default'}'")
        return rec

    def scale(self, tenant_id: str, ref: str | None) -> Rec:
        rec = self.store.live_one(tenant_id, "grading_scale", ref or "default")
        if rec is None:
            raise NotFound(f"no approved grading scale '{ref or 'default'}'")
        return rec

    @staticmethod
    def grade_for(scale: Rec, mark: Decimal) -> dict:
        for b in scale.data["bands"]:
            if mark >= D(b["min"]):
                return b
        return scale.data["bands"][-1]

    def breakdown(self, p: Principal, ref: str | None = None, course_code: str | None = None) -> dict:
        rec = self.scheme(p.tenant_id, ref, course_code)
        d = rec.data
        return {"scheme": rec.key, "title": rec.title, "components": d["components"], "pass_mark": d["pass_mark"], "min_exam_mark": d["min_exam_mark"], "supplementary_range": d["supplementary_range"], "grade_scale": d["grade_scale"] or None, "notes": d["notes"] or None, "version": rec.version}

    # ------------------------------------------------------------------ calculators
    def _component_pct(self, comp: dict, entry) -> tuple[Decimal | None, list]:
        marks = entry if isinstance(entry, list) else [entry]
        marks = [m for m in marks if m is not None]
        for m in marks:
            need(not isinstance(m, bool) and isinstance(m, (int, float, str)), f"marks for '{comp['name']}' must be numbers")
            need(0 <= D(m) <= D(comp["max_mark"]), f"a mark for '{comp['name']}' is outside 0 to {comp['max_mark']:g}")
        if not marks:
            return None, []
        pcts = sorted((D(m) / D(comp["max_mark"]) * 100 for m in marks), reverse=True)
        if comp["best_of"]:
            pcts = pcts[: comp["best_of"]]
            return sum(pcts) / len(pcts), marks
        return sum(pcts) / len(pcts), marks

    def compute_result(self, p: Principal, marks: dict, *, scheme: str | None = None, course_code: str | None = None) -> dict:
        need(isinstance(marks, dict) and marks, "marks must be an object of component name to mark(s)")
        rec = self.scheme(p.tenant_id, scheme, course_code)
        d = rec.data
        lowered = {k.strip().lower(): v for k, v in marks.items()}
        unknown = [k for k in lowered if k not in {c["name"].lower() for c in d["components"]}]
        need(not unknown, f"unknown component(s) {unknown}", allowed=[c["name"] for c in d["components"]])
        rows, earned, weight_done = [], Decimal(0), Decimal(0)
        exam_pct = None
        for c in d["components"]:
            pct, got = self._component_pct(c, lowered.get(c["name"].lower()))
            w = D(c["weight"])
            if pct is None:
                rows.append({"component": c["name"], "weight": c["weight"], "entered": False})
                continue
            contrib = pct * w / 100
            earned += contrib
            weight_done += w
            if c["kind"] == "exam":
                exam_pct = pct
            rows.append({"component": c["name"], "weight": c["weight"], "entered": True, "marks": [float(x) for x in got], "percent": float(q2(pct)), "contribution": float(q2(contrib))})
        complete = weight_done == 100
        out = {"scheme": rec.key, "components": rows, "weight_entered": float(weight_done), "complete": complete, "total_so_far": float(q2(earned))}
        if not complete:
            out["maximum_possible"] = float(q2(earned + (100 - weight_done)))
            out["note"] = f"{float(100 - weight_done):g}% of the assessment has no mark yet, so this is not a final result"
            return out
        total = q2(earned)
        reasons, passed = [], total >= D(d["pass_mark"])
        if not passed:
            reasons.append(f"overall mark {total} is below the pass mark of {d['pass_mark']:g}")
        if d["min_exam_mark"] is not None and exam_pct is not None and exam_pct < D(d["min_exam_mark"]):
            passed = False
            reasons.append(f"exam mark {q2(exam_pct)}% is below the minimum of {d['min_exam_mark']:g}% required in the examination")
        out.update({"total": float(total), "passed": passed, "reasons": reasons})
        sr = d["supplementary_range"]
        if not passed and sr and sr[0] <= math.floor(float(total)) <= sr[1]:
            out["supplementary_eligible"] = True
        if d["grade_scale"] or True:
            try:
                scale = self.scale(p.tenant_id, d["grade_scale"] or None)
                b = self.grade_for(scale, total)
                out["grade"] = {"grade": b["grade"], "points": b["points"], "descriptor": b["descriptor"] or None, "scale": scale.key}
                if scale.data.get("pass_grade_min") is not None and total < D(scale.data["pass_grade_min"]):
                    out["passed"], passed = False, False
            except NotFound:
                out["grade"] = None
        return out

    def required_exam_mark(self, p: Principal, coursework: dict, *, scheme: str | None = None, course_code: str | None = None, target: float | None = None) -> dict:
        rec = self.scheme(p.tenant_id, scheme, course_code)
        d = rec.data
        exam = next((c for c in d["components"] if c["kind"] == "exam"), None)
        need(exam is not None, "this scheme has no examination component")
        lowered = {k.strip().lower(): v for k, v in (coursework or {}).items()}
        earned = Decimal(0)
        for c in d["components"]:
            if c is exam:
                continue
            pct, _ = self._component_pct(c, lowered.get(c["name"].lower()))
            need(pct is not None, f"enter a mark for '{c['name']}' (all coursework must be known)")
            earned += pct * D(c["weight"]) / 100
        goal = D(target if target is not None else d["pass_mark"])
        need(0 < goal <= 100, "the target must be between 0 and 100")
        needed_pct = (goal - earned) / D(exam["weight"]) * 100
        floor = D(d["min_exam_mark"]) if d["min_exam_mark"] is not None else Decimal(0)
        needed_pct = max(needed_pct, floor, Decimal(0))
        feasible = needed_pct <= 100
        return {"scheme": rec.key, "coursework_contribution": float(q2(earned)), "target": float(goal), "exam_weight": exam["weight"], "required_exam_percent": float(q2(needed_pct)) if feasible else None,
                "required_exam_mark": float(q2(needed_pct / 100 * D(exam["max_mark"]))) if feasible else None, "feasible": feasible, "binding_rule": "minimum exam mark" if floor > (goal - earned) / D(exam["weight"]) * 100 and floor > 0 else "overall target",
                "message": (f"You need at least {q2(needed_pct)}% in the examination to reach {goal:g}." if feasible else f"Even full marks in the examination would give {q2(earned + D(exam['weight']))}, below the target of {goal:g}.")}

    def gpa(self, p: Principal, courses: list[dict], scale: str | None = None) -> dict:
        need(isinstance(courses, list) and courses, "give at least one course")
        need(len(courses) <= 80, "at most 80 courses")
        sc = self.scale(p.tenant_id, scale)
        rows, pts, cr = [], Decimal(0), Decimal(0)
        grade_map = {b["grade"].upper(): b for b in sc.data["bands"]}
        for c in courses:
            need(isinstance(c, dict), "each course must be an object")
            credits = D(c.get("credits"))
            need(0 < credits <= 60, "credits must be between 0 and 60")
            if c.get("mark") is not None:
                need(0 <= D(c["mark"]) <= 100, "a mark is outside 0 to 100")
                b = self.grade_for(sc, D(c["mark"]))
            elif c.get("grade"):
                b = grade_map.get(str(c["grade"]).upper())
                need(b is not None, f"grade '{c['grade']}' is not in the scale", allowed=list(grade_map))
            else:
                raise ValidationError("every course needs a 'mark' or a 'grade'")
            pts += D(b["points"]) * credits
            cr += credits
            rows.append({"code": c.get("code"), "credits": float(credits), "grade": b["grade"], "points": b["points"]})
        gpa = (pts / cr).quantize(Decimal("0.01"))
        cls = next((x["name"] for x in sc.data["classification"] if gpa >= D(x["min_gpa"])), None)
        return {"gpa": float(gpa), "credits": float(cr), "courses": rows, "classification": cls, "scale": sc.key, "scale_max": sc.data["scale_max"]}

    # ------------------------------------------------------------------ timetable
    def timetable(self, p: Principal, *, course_codes: list[str] | None = None, programme: str | None = None, term: int | None = None, start: float | None = None, end: float | None = None) -> list[dict]:
        codes = {norm_code(c) for c in course_codes or []}
        out = []
        for r in self.store.live(p.tenant_id, "exam_slot", any_date=True):
            d = r.data
            if codes and d["course_code"] not in codes or term and d.get("term") and d["term"] != term:
                continue
            if programme and d["programme_codes"] and programme.lower() not in [x.lower() for x in d["programme_codes"]]:
                continue
            if start is not None and d["date_ts"] < start or end is not None and d["date_ts"] > end:
                continue
            out.append({"key": r.key, "course_code": d["course_code"], "paper": d["paper"] or None, "date": d["date"], "date_ts": d["date_ts"], "start_time": d["start_time"], "end_time": d["end_time"], "venue": d["venue"] or None, "version": r.version})
        out.sort(key=lambda x: (x["date"], x["start_time"]))
        return out

    @staticmethod
    def clashes(slots: list[dict]) -> list[dict]:
        out = []
        for i, a in enumerate(slots):
            for b in slots[i + 1:]:
                if a["date"] == b["date"] and a["start_time"] < b["end_time"] and b["start_time"] < a["end_time"]:
                    out.append({"date": a["date"], "papers": [a["course_code"], b["course_code"]], "times": [f"{a['start_time']}-{a['end_time']}", f"{b['start_time']}-{b['end_time']}"]})
        return out

    def my_timetable(self, p: Principal, course_codes: list[str]) -> dict:
        slots = self.timetable(p, course_codes=course_codes)
        found = {s["course_code"] for s in slots}
        return {"slots": slots, "clashes": self.clashes(slots), "no_slot_published": sorted({norm_code(c) for c in course_codes} - found)}

    def check_eligibility(self, p: Principal, *, attendance_pct: float | None = None, fees_cleared: bool | None = None, coursework_done: bool | None = None) -> dict:
        rules = [r for r in self.store.live(p.tenant_id, "exam_rule") if r.data["category"] == "eligibility"]
        need(rules, "no approved examination eligibility rule exists")
        checks, ok = [], True
        for r in rules:
            n = r.data["numbers"]
            if "min_attendance_pct" in n:
                met = None if attendance_pct is None else attendance_pct >= n["min_attendance_pct"]
                checks.append({"rule": r.key, "requirement": f"attendance of at least {n['min_attendance_pct']:g}%", "actual": attendance_pct, "met": met})
            if n.get("requires_fee_clearance"):
                checks.append({"rule": r.key, "requirement": "fees cleared", "actual": fees_cleared, "met": fees_cleared})
            if n.get("requires_coursework"):
                checks.append({"rule": r.key, "requirement": "coursework submitted", "actual": coursework_done, "met": coursework_done})
        verdict = "not_met" if any(c["met"] is False for c in checks) else "incomplete" if any(c["met"] is None for c in checks) else "met"
        return {"verdict": verdict, "checks": checks, "rule_text": [r.data["text"] for r in rules], "notice": "The Examinations Office confirms eligibility; this is a self-check against the published rules."}

    # ------------------------------------------------------------------ question answering
    def findings_exam(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        cats = {"eligibility": r"\b(eligible|allowed to sit|barred|attendance|75|clear(?:ed|ance)?|exam card)\b", "identification": r"\b(id|identification|card|what (?:to )?bring|materials?|calculator)\b",
                "absence": r"\b(missed|miss|absent|sick|illness|emergency)\b", "malpractice": r"\b(malpractice|cheat|cheating|copy|phone|caught)\b", "supplementary": r"\b(supplementary|supp|resit|re-sit|retake|repeat)\b",
                "appeals": r"\b(appeal|remark|re-mark|recorrect|complain|dispute)\b", "results": r"\b(results?|release|when will|published)\b", "conduct": r"\b(rules|conduct|behave|late to|arrive|leave early)\b", "venue": r"\b(venue|where|room|hall)\b"}
        slot_q = ents.course_codes or re.search(r"\b(timetable|when is (?:the )?exam|what time|exam date|paper)\b", n)
        if slot_q:
            slots = self.timetable(p, course_codes=ents.course_codes or None, programme=ents.programmes[0] if ents.programmes else None)
            slots = [s for s in slots if s["date_ts"] >= __import__("time").time() - 86400] or slots
            for s in slots[:6]:
                out.append(Finding("examination", "slot", f"{s['course_code']}{' (' + s['paper'] + ')' if s['paper'] else ''}: {fmt_date(s['date_ts'])}, {s['start_time']}–{s['end_time']}" + (f", {s['venue']}." if s["venue"] else "."), {"date": s["date"]},
                                   {"type": "record", "kind": "exam_slot", "key": s["key"], "version": s["version"], "title": f"exam {s['course_code']}"}))
            cl = self.clashes(slots) if len(ents.course_codes) > 1 else []
            for c in cl:
                out.append(Finding("examination", "clash", f"Clash on {c['date']}: {c['papers'][0]} ({c['times'][0]}) and {c['papers'][1]} ({c['times'][1]}) overlap. Report it to the Examinations Office.", c, None))
        wanted = [c for c, rx in cats.items() if re.search(rx, n)]
        rules = self.store.live(p.tenant_id, "exam_rule")
        for r in rules:
            if r.data["category"] in wanted and (not ents.levels or not r.data["applies_to"] or any(l in r.data["applies_to"] for l in ents.levels)):
                text = r.data["text"] + (f" Penalty: {r.data['penalty']}" if r.data["penalty"] else "")
                if r.data["steps"]:
                    text += " Steps: " + "; ".join(f"{i}. {s}" for i, s in enumerate(r.data["steps"], 1))
                out.append(Finding("examination", r.data["category"], text, {"category": r.data["category"], **r.data["numbers"]}, record_source(r)))
        return out[:10]

    def findings_assessment(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        code = ents.course_codes[0] if ents.course_codes else None
        try:
            rec = self.scheme(p.tenant_id, None, code)
        except NotFound:
            return out
        d, src = rec.data, record_source(rec)
        if re.search(r"\b(weight|weighting|how is|breakdown|made up|composed|components?|marked|assess)\b", n) or not re.search(r"\b(pass|gpa|grade|classification|distinction)\b", n):
            comp = ", ".join(f"{c['name']} {c['weight']:g}%" + (f" (best {c['best_of']} of {c['count']})" if c["best_of"] else f" ({c['count']} items)" if c["count"] > 1 else "") for c in d["components"])
            out.append(Finding("assessment", "scheme", f"Assessment{' for ' + code if code else ''}: {comp}.", {"scheme": rec.key}, src))
        if re.search(r"\b(pass|passing|pass mark|fail|minimum)\b", n):
            txt = f"The pass mark is {d['pass_mark']:g}%."
            if d["min_exam_mark"] is not None:
                txt += f" You must also score at least {d['min_exam_mark']:g}% in the examination."
            if d["supplementary_range"]:
                txt += f" Students scoring {d['supplementary_range'][0]:g}–{d['supplementary_range'][1]:g}% may be offered a supplementary examination."
            out.append(Finding("assessment", "pass_mark", txt, {"pass_mark": d["pass_mark"]}, src))
        if re.search(r"\b(grade|grading|gpa|classification|distinction|points)\b", n):
            try:
                sc = self.scale(p.tenant_id, d["grade_scale"] or None)
                bands = "; ".join(f"{b['min']:g}+ = {b['grade']}" + (f" ({b['descriptor']})" if b["descriptor"] else "") for b in sc.data["bands"])
                out.append(Finding("assessment", "grading", f"Grading scale: {bands}.", {"scale": sc.key}, record_source(sc)))
                if sc.data["classification"] and re.search(r"\b(classification|gpa|class)\b", n):
                    out.append(Finding("assessment", "classification", "Classification by GPA: " + "; ".join(f"{c['min_gpa']:g}+ = {c['name']}" for c in sc.data["classification"]) + ".", {}, record_source(sc)))
            except NotFound:
                pass
        return out
