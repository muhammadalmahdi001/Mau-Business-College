"""INS008 Registration Assistance.

Two things students ask constantly: "what do I have to do to register?" and "can I register for these units?".  The first is answered from approved registration rules for the
student's type (new, continuing, returning, transfer, deferred) with deadlines taken from the calendar.  The second is checked mechanically against the unit records:
prerequisites completed, co-requisites selected together, unit offered this term, no duplicates, credit load within the limits, and the programme's core units for that term.

The student may save a small *declared* profile (programme, level, student type, completed units).  It is typed in by the student, stored only for them, and can be erased at any time;
SILAS does not read the college's student records here (that is the portal integration, a later module).
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads
from ..errors import NotFound, ValidationError
from .common import Finding, as_list, choice_field, clip, day_start, fmt_date, need, norm, num_field, record_source, text_field
from .programmes import norm_code
from .records import KindSpec, RecordStore

STUDENT_TYPES = ("new", "continuing", "returning", "transfer", "deferred")
TYPE_WORDS = {"new": r"\b(new|first[- ]year|fresh|joining|freshman)\b", "continuing": r"\b(continuing|returning to class|second[- ]year|next term)\b", "returning": r"\b(returning|resum|after a break|come back|readmi)\b",
              "transfer": r"\b(transfer|from another (?:college|institution))\b", "deferred": r"\b(deferred|deferment|postponed)\b"}


def validate_rule(d: dict) -> dict:
    out = {"student_type": choice_field(d, "student_type", STUDENT_TYPES), "programme_codes": [c.strip() for c in as_list(d.get("programme_codes"), "programme_codes")], "notes": text_field(d, "notes", max_len=1500, required=False)}
    steps = []
    for i, s in enumerate(d.get("steps") or [], 1):
        need(isinstance(s, dict) and s.get("title"), "every step needs a 'title'")
        steps.append({"order": int(s.get("order", i)), "title": clip(s["title"], 200), "office": clip(s.get("office", ""), 120), "documents": [clip(x, 150) for x in as_list(s.get("documents"), "documents")],
                      "deadline_event": (s.get("deadline_event") or "").strip(), "online": bool(s.get("online", False)), "detail": clip(s.get("detail", ""), 600)})
    need(steps, "a registration rule needs at least one step")
    out["steps"] = sorted(steps, key=lambda x: x["order"])
    out["min_credits"] = num_field(d, "min_credits", lo=0, hi=200, required=False)
    out["max_credits"] = num_field(d, "max_credits", lo=0, hi=200, required=False)
    need(out["min_credits"] is None or out["max_credits"] is None or out["min_credits"] <= out["max_credits"], "min_credits is above max_credits")
    out["late_fee_item"] = text_field(d, "late_fee_item", max_len=80, required=False)
    return out


class RegistrationService:
    def __init__(self, app, store: RecordStore, calendar, programmes):
        self.app, self.store, self.calendar, self.programmes, self.db = app, store, calendar, programmes, app.db
        store.register_kind(KindSpec("registration_rule", "Registration rule", validate_rule, search_fields=("student_type", "notes", "steps"),
                                     description="Registration steps, documents and credit limits for one type of student.",
                                     example={"student_type": "new", "steps": [{"title": "Pay the registration fee", "office": "Finance"}, {"title": "Collect your student ID", "office": "Registrar"}], "min_credits": 12, "max_credits": 24}))

    # ------------------------------------------------------------------ declared profile (the student's own data)
    def profile(self, p: Principal) -> dict:
        row = self.db.one("SELECT * FROM ins_profiles WHERE user_id=?", [p.user_id])
        return {**jloads(row["data"], {}), "updated_at": row["updated_at"]} if row else {}

    def set_profile(self, p: Principal, data: dict) -> dict:
        allowed = {"programme": 80, "level": 40, "student_type": 20, "term": 3, "completed_units": 200, "intake": 40}
        extra = set(data) - set(allowed)
        need(not extra, f"unknown profile fields {sorted(extra)}", allowed=sorted(allowed))
        clean: dict = {}
        if data.get("programme"):
            clean["programme"] = self.programmes.programme(p.tenant_id, str(data["programme"])).key
        if data.get("level"):
            clean["level"] = text_field(data, "level", max_len=40)
        if data.get("student_type"):
            clean["student_type"] = choice_field(data, "student_type", STUDENT_TYPES)
        if data.get("term") is not None:
            clean["term"] = int(num_field(data, "term", lo=1, hi=24))
        if data.get("completed_units") is not None:
            clean["completed_units"] = sorted({norm_code(c) for c in as_list(data["completed_units"], "completed_units")})
        if data.get("intake"):
            clean["intake"] = text_field(data, "intake", max_len=40)
        cur = self.profile(p)
        cur.pop("updated_at", None)
        cur.update(clean)
        self.db.execute("DELETE FROM ins_profiles WHERE user_id=?", [p.user_id])
        self.db.insert("ins_profiles", {"user_id": p.user_id, "tenant_id": p.tenant_id, "data": jdumps(cur), "updated_at": now()})
        return {**cur, "updated_at": now()}

    def clear_profile(self, p: Principal) -> dict:
        return {"deleted": bool(self.db.execute("DELETE FROM ins_profiles WHERE user_id=?", [p.user_id]))}

    # ------------------------------------------------------------------ checklist
    def _rule(self, tenant_id: str, student_type: str, programme: str | None):
        rules = [r for r in self.store.live(tenant_id, "registration_rule") if r.data["student_type"] == student_type]
        specific = [r for r in rules if programme and programme.lower() in [c.lower() for c in r.data["programme_codes"]]]
        general = [r for r in rules if not r.data["programme_codes"]]
        pick = (specific or general or [None])[0]
        if pick is None:
            raise NotFound(f"no approved registration steps for '{student_type}' students" + (f" in {programme}" if programme else ""), detail={"student_type": student_type})
        return pick

    def checklist(self, p: Principal, student_type: str | None = None, programme: str | None = None) -> dict:
        prof = self.profile(p)
        student_type = student_type or prof.get("student_type") or "new"
        if student_type not in STUDENT_TYPES:
            raise ValidationError(f"student_type must be one of {STUDENT_TYPES}")
        programme = programme or prof.get("programme")
        rule = self._rule(p.tenant_id, student_type, programme)
        steps = []
        for s in rule.data["steps"]:
            item = {**s, "deadline": None, "days_left": None}
            if s["deadline_event"]:
                ev = self.store.live_one(p.tenant_id, "calendar_event", s["deadline_event"])
                if ev:
                    end = ev.data.get("end_ts") or ev.data["start_ts"]
                    item["deadline"] = fmt_date(end)
                    item["days_left"] = round((end - day_start(now())) / 86400)
                    item["overdue"] = end + 86399 < now()
            steps.append(item)
        return {"student_type": student_type, "programme": programme, "steps": steps, "notes": rule.data["notes"] or None, "credit_limits": {"min": rule.data["min_credits"], "max": rule.data["max_credits"]}, "version": rule.version}

    # ------------------------------------------------------------------ unit registration check
    def validate_registration(self, p: Principal, *, programme: str, term: int, selected: list[str], completed: list[str] | None = None, student_type: str = "continuing") -> dict:
        prog = self.programmes.programme(p.tenant_id, programme)
        selected = [norm_code(c) for c in as_list(selected, "selected", max_items=40)]
        completed_set = {norm_code(c) for c in as_list(completed or self.profile(p).get("completed_units"), "completed", max_items=400)}
        need(selected, "select at least one unit")
        issues, credits = [], 0.0
        seen: set[str] = set()
        prog_units = {u["code"]: u for u in prog.data["units"]}
        for code in selected:
            if code in seen:
                issues.append({"severity": "error", "unit": code, "kind": "duplicate", "message": f"{code} is selected twice"})
                continue
            seen.add(code)
            c = self.store.live_one(p.tenant_id, "course", code)
            if c is None:
                issues.append({"severity": "error", "unit": code, "kind": "unknown_unit", "message": f"{code} is not an approved unit"})
                continue
            credits += c.data["credits"]
            if code in completed_set:
                issues.append({"severity": "error", "unit": code, "kind": "already_completed", "message": f"{code} is already marked as completed"})
            for pre in c.data["prerequisites"]:
                if pre not in completed_set:
                    issues.append({"severity": "error", "unit": code, "kind": "prerequisite", "message": f"{code} needs {pre} to be completed first"})
            for co in c.data["corequisites"]:
                if co not in selected and co not in completed_set:
                    issues.append({"severity": "error", "unit": code, "kind": "corequisite", "message": f"{code} must be taken together with {co}"})
            if c.data["offered_terms"] and ((term - 1) % 3) + 1 not in c.data["offered_terms"] and term not in c.data["offered_terms"]:
                issues.append({"severity": "warning", "unit": code, "kind": "not_offered", "message": f"{code} is normally offered in term(s) {', '.join(map(str, c.data['offered_terms']))}"})
            if code not in prog_units:
                issues.append({"severity": "warning", "unit": code, "kind": "outside_programme", "message": f"{code} is not part of {prog.key}; approval from the Academic Office is needed"})
            elif prog_units[code]["term"] != term:
                issues.append({"severity": "info", "unit": code, "kind": "other_term", "message": f"{code} is scheduled for term {prog_units[code]['term']} of {prog.key}"})
        try:
            rule = self._rule(p.tenant_id, student_type, prog.key)
            lo, hi = rule.data["min_credits"], rule.data["max_credits"]
        except NotFound:
            lo = hi = None
        if hi is not None and credits > hi:
            issues.append({"severity": "error", "unit": None, "kind": "credit_overload", "message": f"{credits:g} credits is above the maximum of {hi:g}"})
        if lo is not None and credits < lo:
            issues.append({"severity": "warning", "unit": None, "kind": "credit_underload", "message": f"{credits:g} credits is below the minimum of {lo:g}"})
        for code, u in prog_units.items():
            if u["term"] == term and u["core"] and code not in selected and code not in completed_set:
                issues.append({"severity": "warning", "unit": code, "kind": "core_missing", "message": f"core unit {code} of term {term} is not selected"})
        return {"programme": prog.key, "term": term, "credits": round(credits, 2), "ok": not any(i["severity"] == "error" for i in issues), "issues": issues,
                "notice": "This checks the unit rules only. Final registration is confirmed by the Registrar."}

    def late_status(self, p: Principal, at: float | None = None) -> dict:
        t = at if at is not None else now()
        regs = [r for r in self.store.live(p.tenant_id, "calendar_event", any_date=True) if r.data["category"] == "registration"]
        regs.sort(key=lambda r: r.data["start_ts"])
        for r in regs:
            end = r.data.get("end_ts") or r.data["start_ts"]
            if r.data["start_ts"] <= t <= end + 86399:
                return {"status": "open", "event": r.title, "closes": fmt_date(end), "days_left": round((end - day_start(t)) / 86400)}
        later = next((r for r in regs if r.data["start_ts"] > t), None)
        earlier = [r for r in regs if (r.data.get("end_ts") or r.data["start_ts"]) + 86399 < t]
        if later and (not earlier or later.data["start_ts"] - t < t - (earlier[-1].data.get("end_ts") or earlier[-1].data["start_ts"])):
            return {"status": "not_yet_open", "event": later.title, "opens": fmt_date(later.data["start_ts"]), "days_until": round((later.data["start_ts"] - t) / 86400)}
        if earlier:
            last = earlier[-1]
            return {"status": "closed", "event": last.title, "closed": fmt_date(last.data.get("end_ts") or last.data["start_ts"]), "late_registration": "ask the Registrar about late registration and any late fee"}
        return {"status": "unknown", "message": "no registration dates are in the approved calendar"}

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        if re.search(r"\b(late registration|registration (?:open|closed|deadline)|is registration|can i still register|deadline)\b", n):
            s = self.late_status(p)
            text = {"open": f"Registration ({s.get('event')}) is open until {s.get('closes')}; {s.get('days_left')} days left.", "closed": f"Registration ({s.get('event')}) closed on {s.get('closed')}; {s.get('late_registration')}.",
                    "not_yet_open": f"Registration ({s.get('event')}) opens on {s.get('opens')}, in {s.get('days_until')} days.", "unknown": s.get("message", "")}[s["status"]]
            out.append(Finding("registration", "status", text, s, None, confidence=0.85 if s["status"] != "unknown" else 0.4))
        stype = next((t for t, rx in TYPE_WORDS.items() if re.search(rx, n)), None)
        if re.search(r"\b(steps?|how do i|process|what do i need|how to|checklist|register)\b", n) or stype:
            try:
                cl = self.checklist(p, stype, ents.programmes[0] if ents.programmes else None)
                src = {"type": "record", "kind": "registration_rule", "key": cl["student_type"], "version": cl["version"], "title": f"registration steps ({cl['student_type']})"}
                for s in cl["steps"][:8]:
                    extra = (f" Bring: {', '.join(s['documents'])}." if s["documents"] else "") + (f" Deadline: {s['deadline']}." if s["deadline"] else "")
                    out.append(Finding("registration", "step", f"Step {s['order']}: {s['title']}" + (f" ({s['office']})" if s["office"] else "") + "." + extra, {"order": s["order"]}, src))
                if cl["credit_limits"]["max"]:
                    out.append(Finding("registration", "credit_limits", f"Credit load per term: {cl['credit_limits']['min'] or 0:g} to {cl['credit_limits']['max']:g}.", cl["credit_limits"], src))
            except NotFound as exc:
                if not out:
                    out.append(Finding("registration", "unknown", exc.message + ". The Registrar can confirm.", {}, None, confidence=0.4))
        return out
