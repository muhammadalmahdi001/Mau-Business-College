"""INS005 Programme Information Assistant and INS006 Course Information Assistant.

Programmes and units are approved records, so every answer about duration, levels, intakes, credits, prerequisites or unit lists is exactly what the college approved.  The
service also resolves prerequisite chains (with cycle detection), shows which programmes need a unit, compares programmes side by side, and audits the catalogue itself:
units that do not exist, prerequisites scheduled after the unit that needs them, credit totals that do not match the award, and units no programme uses.
"""
from __future__ import annotations

import re

from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import MONTHS, Finding, as_list, choice_field, clip, need, norm, num_field, record_source, text_field, toks
from .records import KindSpec, Rec, RecordStore

LEVELS = ("certificate", "diploma", "advanced diploma", "degree", "masters", "short course", "artisan", "craft")
MODES = ("full-time", "part-time", "evening", "weekend", "distance", "blended")
CODE_RX = r"[A-Z]{2,6}[ -]?\d{3,4}[A-Z]?"


def norm_code(c: str) -> str:
    return re.sub(r"[\s\-]", "", str(c)).upper()


def validate_programme(d: dict) -> dict:
    out = {"name": text_field(d, "name", max_len=200), "level": choice_field(d, "level", LEVELS), "department": text_field(d, "department", max_len=120, required=False),
           "award": text_field(d, "award", max_len=200, required=False), "description": text_field(d, "description", max_len=3000, required=False)}
    out["duration_months"] = int(num_field(d, "duration_months", lo=1, hi=120))
    modes = as_list(d.get("mode"), "mode")
    bad = [m for m in modes if m not in MODES]
    need(not bad, f"unknown study mode(s) {bad}", allowed=list(MODES))
    out["mode"] = modes or ["full-time"]
    intakes, raw_intakes = [], d.get("intakes") or []
    need(isinstance(raw_intakes, list), "'intakes' must be a list of months")
    for m in raw_intakes:
        n = m if isinstance(m, int) and not isinstance(m, bool) else MONTHS.get(str(m).strip().lower())
        need(isinstance(n, int) and 1 <= n <= 12, f"intake '{m}' is not a month")
        intakes.append(n)
    out["intakes"] = sorted(set(intakes))
    out["aliases"] = [a.strip() for a in as_list(d.get("aliases"), "aliases") if a.strip()]
    out["career_paths"] = [a.strip() for a in as_list(d.get("career_paths"), "career_paths")]
    out["accreditation"] = text_field(d, "accreditation", max_len=200, required=False)
    out["credits_required"] = num_field(d, "credits_required", lo=0, hi=1000, required=False)
    out["admission_key"] = text_field(d, "admission_key", max_len=80, required=False)
    out["fee_key"] = text_field(d, "fee_key", max_len=80, required=False)
    units = []
    seen = set()
    for u in d.get("units") or []:
        need(isinstance(u, dict) and u.get("code"), "every unit needs a 'code'")
        code = norm_code(u["code"])
        need(code not in seen, f"unit {code} is listed twice")
        seen.add(code)
        term = u.get("term", 1)
        need(isinstance(term, int) and 1 <= term <= 24, f"unit {code}: 'term' must be a whole number from 1 to 24")
        units.append({"code": code, "term": term, "core": bool(u.get("core", True))})
    out["units"] = units
    return out


def validate_course(d: dict) -> dict:
    out = {"title": text_field(d, "title", max_len=200), "credits": num_field(d, "credits", lo=0, hi=60), "level": (choice_field(d, "level", LEVELS, required=False) or None),
           "department": text_field(d, "department", max_len=120, required=False), "description": text_field(d, "description", max_len=4000, required=False)}
    out["prerequisites"] = [norm_code(c) for c in as_list(d.get("prerequisites"), "prerequisites")]
    out["corequisites"] = [norm_code(c) for c in as_list(d.get("corequisites"), "corequisites")]
    out["learning_outcomes"] = [clip(x, 400) for x in as_list(d.get("learning_outcomes"), "learning_outcomes")]
    out["assessment_scheme"] = text_field(d, "assessment_scheme", max_len=80, required=False)
    out["delivery"] = [x for x in as_list(d.get("delivery"), "delivery")]
    out["contact_hours"] = int(num_field(d, "contact_hours", lo=0, hi=1000, required=False) or 0)
    out["offered_terms"] = [t for t in as_list(d.get("offered_terms"), "offered_terms", item_type=int) if 1 <= t <= 4]
    need(norm(out["title"]) != "", "title is required")
    return out


def duration_text(months: int) -> str:
    if months % 12 == 0:
        y = months // 12
        return f"{y} year{'s' if y != 1 else ''}"
    if months > 12:
        return f"{months // 12} year{'s' if months // 12 != 1 else ''} {months % 12} months"
    return f"{months} month{'s' if months != 1 else ''}"


def month_names(ms: list[int]) -> str:
    import calendar as _c
    return ", ".join(_c.month_name[m] for m in ms)


class ProgrammeService:
    def __init__(self, app, store: RecordStore):
        self.app, self.store = app, store
        store.register_kind(KindSpec("programme", "Programme", validate_programme, search_fields=("department", "award", "level", "description", "aliases", "career_paths"),
                                     description="A programme the college offers: level, duration, modes, intakes and the units of each term.",
                                     example={"name": "Diploma in Business Management", "level": "diploma", "duration_months": 24, "mode": ["full-time", "evening"], "intakes": ["January", "September"],
                                              "units": [{"code": "BUS101", "term": 1, "core": True}]}))
        store.register_kind(KindSpec("course", "Course / unit", validate_course, search_fields=("description", "learning_outcomes", "department"), key_pattern=CODE_RX,
                                     description="A unit with credits, prerequisites, learning outcomes and the terms in which it is offered.",
                                     example={"title": "Principles of Management", "credits": 3, "prerequisites": [], "offered_terms": [1, 3], "learning_outcomes": ["Explain the functions of management"]}))

    # ------------------------------------------------------------------ lookups
    def programmes(self, tenant_id: str) -> list[Rec]:
        return self.store.live(tenant_id, "programme")

    def programme(self, tenant_id: str, ref: str) -> Rec:
        rec = self.store.live_one(tenant_id, "programme", ref)
        if rec:
            return rec
        hits = self.store.find(tenant_id, "programme", ref, limit=1, min_score=0.5)
        if not hits:
            raise NotFound(f"no live programme matches '{ref[:60]}'")
        return hits[0][0]

    def course(self, tenant_id: str, code: str) -> Rec:
        rec = self.store.live_one(tenant_id, "course", norm_code(code))
        if not rec:
            hits = self.store.find(tenant_id, "course", code, limit=1, min_score=0.6)
            if hits:
                return hits[0][0]
            raise NotFound(f"no live course '{code[:40]}'")
        return rec

    def list_programmes(self, p: Principal, *, level: str | None = None, mode: str | None = None, department: str | None = None, q: str | None = None, intake_month: int | None = None) -> list[dict]:
        out = []
        qt = set(toks(q)) if q else set()
        for r in self.programmes(p.tenant_id):
            d = r.data
            if level and d["level"] != level or mode and mode not in d["mode"] or department and department.lower() not in d["department"].lower():
                continue
            if intake_month and d["intakes"] and intake_month not in d["intakes"]:
                continue
            if qt and not (qt & set(toks(r.search_text))):
                continue
            out.append(self._prog_public(r))
        return out

    @staticmethod
    def _prog_public(r: Rec) -> dict:
        d = r.data
        return {"code": r.key, "name": r.title, "level": d["level"], "award": d["award"] or None, "department": d["department"] or None, "duration": duration_text(d["duration_months"]), "duration_months": d["duration_months"],
                "mode": d["mode"], "intakes": month_names(d["intakes"]) if d["intakes"] else None, "intake_months": d["intakes"], "units": len(d["units"]), "version": r.version}

    def programme_info(self, p: Principal, ref: str) -> dict:
        r = self.programme(p.tenant_id, ref)
        d = r.data
        info = {**self._prog_public(r), "description": d["description"] or None, "career_paths": d["career_paths"], "accreditation": d["accreditation"] or None, "credits_required": d["credits_required"]}
        if d["admission_key"]:
            adm = self.store.live_one(p.tenant_id, "admission_requirement", d["admission_key"])
            info["admission_requirement"] = adm.key if adm else None
        return info

    def structure(self, p: Principal, ref: str) -> dict:
        r = self.programme(p.tenant_id, ref)
        by_term: dict[int, dict] = {}
        total = 0.0
        missing = []
        for u in r.data["units"]:
            c = self.store.live_one(p.tenant_id, "course", u["code"])
            term = by_term.setdefault(u["term"], {"term": u["term"], "units": [], "credits": 0.0})
            if not c:
                missing.append(u["code"])
                term["units"].append({"code": u["code"], "title": None, "credits": None, "core": u["core"], "note": "unit record not found"})
                continue
            term["units"].append({"code": u["code"], "title": c.title, "credits": c.data["credits"], "core": u["core"], "prerequisites": c.data["prerequisites"]})
            if u["core"]:
                term["credits"] += c.data["credits"]
                total += c.data["credits"]
        return {"programme": r.key, "name": r.title, "terms": [by_term[k] for k in sorted(by_term)], "core_credits": round(total, 2), "credits_required": r.data["credits_required"],
                "units_missing_records": missing, "version": r.version}

    def compare(self, p: Principal, refs: list[str]) -> dict:
        need(2 <= len(refs) <= 4, "compare between 2 and 4 programmes")
        recs = [self.programme(p.tenant_id, x) for x in refs]
        rows = [("level", lambda r: r.data["level"]), ("duration", lambda r: duration_text(r.data["duration_months"])), ("study modes", lambda r: ", ".join(r.data["mode"])),
                ("intakes", lambda r: month_names(r.data["intakes"]) or "not stated"), ("department", lambda r: r.data["department"] or "not stated"), ("award", lambda r: r.data["award"] or "not stated"),
                ("number of units", lambda r: str(len(r.data["units"]))), ("accreditation", lambda r: r.data["accreditation"] or "not stated")]
        table = [{"attribute": name, "values": {r.key: fn(r) for r in recs}, "differs": len({fn(r) for r in recs}) > 1} for name, fn in rows]
        shared = set.intersection(*[{u["code"] for u in r.data["units"]} for r in recs]) if recs else set()
        return {"programmes": [{"code": r.key, "name": r.title} for r in recs], "table": table, "differences": [t["attribute"] for t in table if t["differs"]], "shared_units": sorted(shared)}

    # ------------------------------------------------------------------ courses
    def course_info(self, p: Principal, code: str) -> dict:
        r = self.course(p.tenant_id, code)
        d = r.data
        used = [x.key for x in self.programmes(p.tenant_id) if any(u["code"] == r.key for u in x.data["units"])]
        return {"code": r.key, "title": r.title, "credits": d["credits"], "level": d["level"], "department": d["department"] or None, "description": d["description"] or None, "prerequisites": d["prerequisites"],
                "corequisites": d["corequisites"], "learning_outcomes": d["learning_outcomes"], "contact_hours": d["contact_hours"] or None, "offered_terms": d["offered_terms"], "programmes": used,
                "assessment_scheme": d["assessment_scheme"] or None, "version": r.version}

    def search_courses(self, p: Principal, q: str, limit: int = 10) -> list[dict]:
        return [{"code": r.key, "title": r.title, "credits": r.data["credits"], "score": round(s, 3)} for r, s in self.store.find(p.tenant_id, "course", q, limit=limit, min_score=0.25)]

    def prerequisite_chain(self, p: Principal, code: str) -> dict:
        code = norm_code(code)
        root = self.course(p.tenant_id, code)
        order, seen, stack, cycle = [], set(), [], None

        def visit(c: str, depth: int):
            nonlocal cycle
            if c in stack:
                cycle = stack[stack.index(c):] + [c]
                return
            if c in seen:
                return
            rec = self.store.live_one(p.tenant_id, "course", c)
            stack.append(c)
            if rec is None:
                order.append({"code": c, "title": None, "depth": depth, "missing_record": True})
            else:
                for pre in rec.data["prerequisites"]:
                    visit(pre, depth + 1)
                order.append({"code": c, "title": rec.title, "depth": depth, "credits": rec.data["credits"]})
            stack.pop()
            seen.add(c)
        visit(root.key, 0)
        return {"course": root.key, "title": root.title, "sequence": [o for o in order if o["code"] != root.key], "cycle": cycle, "direct": root.data["prerequisites"]}

    def dependents(self, p: Principal, code: str) -> list[str]:
        code = norm_code(code)
        return sorted(r.key for r in self.store.live(p.tenant_id, "course") if code in r.data["prerequisites"])

    # ------------------------------------------------------------------ catalogue audit
    def catalogue_check(self, p: Principal) -> dict:
        p.require("ins.manage")
        courses = {r.key: r for r in self.store.live(p.tenant_id, "course")}
        progs = self.programmes(p.tenant_id)
        issues: list[dict] = []

        def issue(sev, kind, msg, *recs):
            issues.append({"severity": sev, "kind": kind, "message": msg, "records": list(recs)})
        used: set[str] = set()
        for pr in progs:
            terms = {u["code"]: u["term"] for u in pr.data["units"]}
            core = 0.0
            for u in pr.data["units"]:
                used.add(u["code"])
                c = courses.get(u["code"])
                if c is None:
                    issue("error", "missing_unit", f"{pr.key}: unit {u['code']} has no approved course record", pr.key)
                    continue
                if u["core"]:
                    core += c.data["credits"]
                for pre in c.data["prerequisites"]:
                    if pre not in courses:
                        issue("error", "missing_prerequisite", f"{c.key} requires {pre}, which has no approved course record", c.key)
                    elif pre in terms and terms[pre] >= u["term"]:
                        issue("error", "prerequisite_not_before", f"{pr.key}: {pre} (term {terms[pre]}) must come before {c.key} (term {u['term']})", pr.key, c.key, pre)
                    elif pre not in terms:
                        issue("warning", "prerequisite_not_in_programme", f"{pr.key}: {c.key} needs {pre}, which is not in this programme", pr.key, c.key)
                for co in c.data["corequisites"]:
                    if co in terms and terms[co] != u["term"]:
                        issue("warning", "corequisite_other_term", f"{pr.key}: {c.key} and its co-requisite {co} are in different terms", pr.key, c.key)
            if pr.data.get("credits_required") and abs(core - pr.data["credits_required"]) > 0.01:
                issue("warning", "credit_mismatch", f"{pr.key}: core units add up to {core:g} credits but the award needs {pr.data['credits_required']:g}", pr.key)
            if pr.data["units"]:
                n_terms = max(u["term"] for u in pr.data["units"])
                expected = pr.data["duration_months"] / 4
                if n_terms and abs(n_terms - expected) > 1.01 and pr.data["duration_months"] % 4 == 0:
                    issue("info", "duration_vs_terms", f"{pr.key}: unit list spans {n_terms} terms but the duration of {duration_text(pr.data['duration_months'])} suggests about {expected:g}", pr.key)
            else:
                issue("warning", "no_units", f"{pr.key} has no units listed", pr.key)
        for code, c in courses.items():
            if code not in used:
                issue("info", "unused_course", f"{code} ({c.title}) is not in any programme", code)
            chain = self.prerequisite_chain(p, code)
            if chain["cycle"]:
                issue("error", "prerequisite_cycle", "circular prerequisites: " + " -> ".join(chain["cycle"]), *chain["cycle"])
        seen, unique = set(), []
        for i in issues:
            k = (i["kind"], i["message"])
            if k not in seen:
                seen.add(k)
                unique.append(i)
        return {"programmes": len(progs), "courses": len(courses), "ok": not any(i["severity"] == "error" for i in unique), "errors": sum(i["severity"] == "error" for i in unique),
                "warnings": sum(i["severity"] == "warning" for i in unique), "issues": unique}

    # ------------------------------------------------------------------ question answering
    def findings_programme(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        refs = ents.programmes
        aspects = {"duration": r"\b(how long|duration|years?|months?|take)\b", "intake": r"\b(intake|intakes|start|begin|when can i (?:join|start))\b", "mode": r"\b(mode|part[- ]time|full[- ]time|evening|weekend|distance|online|blended)\b",
                   "units": r"\b(units?|modules?|subjects?|courses? (?:in|under)|syllabus|curriculum|what (?:will|do) (?:i|you) (?:learn|study))\b", "careers": r"\b(career|jobs?|employment|work after)\b",
                   "award": r"\b(award|qualification|certificate (?:i|will)|accredit)\b"}
        want = [a for a, rx in aspects.items() if re.search(rx, n)]
        if re.search(r"\b(compare|difference between|versus|vs\.?|better)\b", n) and len(refs) >= 2:
            c = self.compare(p, refs[:3])
            src = {"type": "record", "kind": "programme", "key": ",".join(refs[:3]), "version": None, "title": "programme comparison"}
            for row in c["table"]:
                if row["differs"]:
                    out.append(Finding("programme", "comparison", f"{row['attribute'].capitalize()}: " + "; ".join(f"{k}: {v}" for k, v in row["values"].items()) + ".", {"attribute": row["attribute"]}, src))
            if not out:
                out.append(Finding("programme", "comparison", "The approved records show no differences in level, duration, study mode, intake or department.", {}, src))
            return out
        if refs:
            r = self.programme(p.tenant_id, refs[0])
            d, src = r.data, record_source(r)
            if "duration" in want or not want:
                out.append(Finding("programme", "duration", f"{r.title} ({r.key}) is a {d['level']} programme lasting {duration_text(d['duration_months'])}.", {"duration_months": d["duration_months"], "level": d["level"]}, src))
            if "mode" in want or not want:
                out.append(Finding("programme", "mode", f"It is offered {', '.join(d['mode'])}.", {"mode": d["mode"]}, src))
            if "intake" in want or not want:
                if d["intakes"]:
                    out.append(Finding("programme", "intake", f"Intakes are in {month_names(d['intakes'])}.", {"intakes": d["intakes"]}, src))
                elif "intake" in want:
                    out.append(Finding("programme", "intake", f"The approved record for {r.title} does not state its intake months; the Admissions office can confirm.", {}, src, confidence=0.5))
            if "units" in want:
                st = self.structure(p, r.key)
                for t in st["terms"][:6]:
                    names = ", ".join((u["title"] or u["code"]) for u in t["units"][:8])
                    out.append(Finding("programme", "units", f"Term {t['term']}: {names}.", {"term": t["term"], "credits": t["credits"]}, src))
                if st["credits_required"]:
                    out.append(Finding("programme", "credits", f"The award requires {st['credits_required']:g} credits; the core units listed add up to {st['core_credits']:g}.", {"core_credits": st["core_credits"]}, src))
            if "careers" in want and d["career_paths"]:
                out.append(Finding("programme", "careers", "Typical career paths: " + ", ".join(d["career_paths"][:6]) + ".", {}, src))
            if "award" in want and (d["award"] or d["accreditation"]):
                out.append(Finding("programme", "award", f"Award: {d['award'] or 'not stated'}. Accreditation: {d['accreditation'] or 'not stated'}.", {}, src))
            if not want and d["description"]:
                out.append(Finding("programme", "description", clip(d["description"], 400), {}, src, confidence=0.8))
            return out
        lvl = ents.levels[0] if ents.levels else None
        items = self.list_programmes(p, level=lvl, q=None if lvl or re.search(r"\b(offer|programmes?|courses?|available)\b", n) else question)
        if items:
            names = "; ".join(f"{i['name']} ({i['code']}, {i['duration']})" for i in items[:10])
            out.append(Finding("programme", "list", f"The college offers {len(items)} {lvl or ''} programme{'s' if len(items) != 1 else ''}: {names}.".replace("  ", " "), {"count": len(items)},
                               {"type": "record", "kind": "programme", "key": "*", "version": None, "title": "approved programmes"}))
        return out

    def findings_course(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        rec = None
        for code in ents.course_codes:
            rec = self.store.live_one(p.tenant_id, "course", code)
            if rec:
                break
        if rec is None:
            hits = self.store.find(p.tenant_id, "course", question, limit=2, min_score=0.5)
            rec = hits[0][0] if hits else None
        if rec is None:
            return out
        d, src = rec.data, record_source(rec)
        info = self.course_info(p, rec.key)
        asks_pre = bool(re.search(r"\b(prerequisites?|before (?:i|taking)|need to (?:take|have done)|requirements?)\b", n))
        asks_out = bool(re.search(r"\b(outcomes?|learn|objectives?|cover|about)\b", n))
        asks_credit = bool(re.search(r"\b(credits?|hours|weight)\b", n))
        generic = not (asks_pre or asks_out or asks_credit)
        if generic or asks_credit:
            out.append(Finding("course", "credits", f"{rec.title} ({rec.key}) carries {d['credits']:g} credit{'s' if d['credits'] != 1 else ''}" + (f" with {d['contact_hours']} contact hours." if d["contact_hours"] else "."), {"credits": d["credits"]}, src))
        if generic or asks_pre:
            ch = self.prerequisite_chain(p, rec.key)
            if d["prerequisites"]:
                full = [s["code"] for s in ch["sequence"]]
                out.append(Finding("course", "prerequisites", f"{rec.key} requires {', '.join(d['prerequisites'])}" + (f" (the full chain is {' → '.join(full)} → {rec.key})." if len(full) > len(d["prerequisites"]) else "."),
                                   {"prerequisites": d["prerequisites"]}, src))
            else:
                out.append(Finding("course", "prerequisites", f"{rec.key} has no prerequisites.", {"prerequisites": []}, src))
            if d["corequisites"]:
                out.append(Finding("course", "corequisites", f"It must be taken together with {', '.join(d['corequisites'])}.", {"corequisites": d["corequisites"]}, src))
        if generic or asks_out:
            if d["learning_outcomes"]:
                out.append(Finding("course", "outcomes", "On completion you should be able to: " + "; ".join(d["learning_outcomes"][:5]) + ".", {"outcomes": len(d["learning_outcomes"])}, src))
            elif d["description"]:
                out.append(Finding("course", "description", clip(d["description"], 400), {}, src, confidence=0.8))
        if d["offered_terms"] and generic:
            out.append(Finding("course", "offered", f"It is offered in term{'s' if len(d['offered_terms']) > 1 else ''} {', '.join(map(str, d['offered_terms']))}.", {"offered_terms": d["offered_terms"]}, src))
        if info["programmes"] and generic:
            out.append(Finding("course", "programmes", f"It is part of {', '.join(info['programmes'][:5])}.", {"programmes": info["programmes"]}, src))
        return out
