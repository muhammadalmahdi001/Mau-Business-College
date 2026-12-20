"""INS012 Student Support Assistant, INS013 Trainer Support Assistant, INS014 Registrar Support Assistant.

These assistants never replace a person.  They (a) answer the routine question from an approved playbook, (b) tell the person which office handles the rest, and (c) open a tracked
request when asked.  What each adds on top of the shared desk engine (support.py):

* Student support - *triage*: welfare, disability access, financial hardship, harassment, discipline and academic difficulty are recognised, routed to the right office, and the
  sensitive ones are offered a **confidential** request.  Crisis language is answered with emergency contacts and a human referral; it is never logged as an ordinary question.
* Trainer support - the marks-submission and moderation tasks of the term with their real deadlines, a moderation sample calculator (always includes the highest, lowest and borderline
  scripts), and a scheme-of-work skeleton built from the unit's learning outcomes and assessment scheme.
* Registrar support - which record services exist (transcript, certificate verification, change of details, clearance), what each needs and costs, and a request with the required
  details checked before it is sent.
"""
from __future__ import annotations

import math
import re

from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import DOMAINS, Finding, clip, fmt_date, money, need, norm, record_source, text_field
from .programmes import norm_code
from .support import SupportDesk

TRIAGE = {
    "wellbeing": (r"\b(stress(?:ed)?|anxi(?:ety|ous)|depress(?:ed|ion)|overwhelmed|can'?t cope|lonely|homesick|panic|sleep|burn(?:ed|t)? out|counsel+ing)\b", "Student Support Office", True),
    "harassment": (r"\b(harass(?:ed|ment)|bully(?:ing|ed)?|abus(?:e|ed|ive)|stalk(?:ed|ing)|threat(?:en|s|ened)|assault(?:ed)?|discriminat(?:ed|ion))\b", "Dean of Students", True),
    "disability": (r"\b(disabilit(?:y|ies)|special needs|wheelchair|dyslexi[ac]|visual(?:ly)? impair|hearing impair|accommodation for exams|extra time|reasonable adjustment)\b", "Student Support Office", False),
    "financial": (r"\b(can'?t afford|cannot afford|financial hardship|no money|fee waiver|bursary|sponsor(?:ship)?|dropping out because of fees|hungry|food insecurity)\b", "Finance Office", False),
    "discipline": (r"\b(disciplinary|suspended|expelled|hearing|accused of|misconduct|plagiaris(?:m|ed))\b", "Dean of Students", True),
    "health": (r"\b(clinic|sick|ill(?:ness)?|hospital|medical|injur(?:y|ed)|pregnan(?:t|cy))\b", "Student Support Office", False),
    "accommodation": (r"\b(hostel|housing|accommodation|room allocation|landlord|rent)\b", "Dean of Students", False),
    "academic": (r"\b(failing|failed|struggling with|can'?t understand|repeat(?:ing)?|academic probation|study skills|tutor(?:ing)?|mentor)\b", "Academic Office", False),
}
RECORD_SERVICES = ("transcript", "certificate", "verification", "change of details", "clearance", "letter", "replacement id", "readmission")


def default_contacts(app, tenant_id: str) -> list[dict]:
    return app.config.get("ins.emergency_contacts", tenant_id, []) or []


class DeskAssistants:
    def __init__(self, app, store, desk: SupportDesk, calendar, programmes, exams):
        self.app, self.store, self.desk, self.calendar, self.programmes, self.exams = app, store, desk, calendar, programmes, exams

    # ------------------------------------------------------------------ INS012 student support
    def crisis_text(self, p: Principal) -> str:
        contacts = default_contacts(self.app, p.tenant_id)
        lines = ["I am concerned about what you wrote, and I want you to get help from a person right now.",
                 "If you are in immediate danger or thinking about harming yourself, call the emergency number 999 or 112, or go to the nearest hospital or ask someone near you to stay with you."]
        if contacts:
            lines.append("People who can help: " + "; ".join(f"{c.get('name')}: {c.get('phone') or c.get('contact')}" for c in contacts if c.get("name")) + ".")
        lines.append("You can also go to the Student Support Office, or ask me to open a confidential request so a counsellor contacts you. You do not have to handle this alone.")
        return "\n".join(lines)

    def triage(self, p: Principal, text: str) -> dict:
        n = norm(text)
        hits = [(cat, office, conf) for cat, (rx, office, conf) in TRIAGE.items() if re.search(rx, n)]
        cats = [h[0] for h in hits]
        confidential = any(h[2] for h in hits)
        office = hits[0][1] if hits else DOMAINS["student_support"]["office"]
        pbs = self.desk.suggest(p, text, "student_support", limit=2)
        return {"categories": cats or ["general"], "office": office, "confidential": confidential, "playbooks": pbs,
                "recommendation": ("Open a confidential request so only the responsible officer sees it." if confidential else "Self-help steps are listed; open a request if they do not solve it."),
                "urgent": bool(re.search(r"(?i)\b(urgent|emergency|tonight|today|right now)\b", text))}

    def findings_student(self, p: Principal, question: str, ents) -> list[Finding]:
        t = self.triage(p, question)
        out = self.desk.findings_for(p, question, "student_support")
        if t["categories"] != ["general"]:
            cat = t["categories"][0]
            txt = {"wellbeing": "The Student Support Office offers free, confidential counselling.", "harassment": "Harassment and bullying are handled confidentially by the Dean of Students; reports can be made without fear of retaliation.",
                   "disability": "The Student Support Office arranges reasonable adjustments (for example extra time or accessible venues); ask early, before the examination period.", "financial": "The Finance Office reviews hardship cases and can explain bursaries and payment plans.",
                   "discipline": "Disciplinary matters follow the student discipline procedure, and you have the right to be heard; the Dean of Students can explain the process.", "health": "The college clinic and the Student Support Office can help with health needs and with medical documentation for absences.",
                   "accommodation": "The Dean of Students handles hostel and accommodation matters.", "academic": "The Academic Office can arrange mentoring or tutoring."}[cat]
            out.append(Finding("student_support", "triage", f"{txt} The responsible office is the {t['office']}." + (" You can open a confidential request." if t["confidential"] else ""), {"category": cat, "office": t["office"], "confidential": t["confidential"]}, None, confidence=0.7))
        return out

    # ------------------------------------------------------------------ INS013 trainer support
    def moderation_sample(self, p: Principal, marks: list[float], *, pass_mark: float = 40.0, percent: float | None = None, minimum: int | None = None) -> dict:
        p.require("ins.trainer")
        need(isinstance(marks, list) and marks, "give the list of marks")
        need(len(marks) <= 2000, "at most 2000 scripts")
        for m in marks:
            need(isinstance(m, (int, float)) and not isinstance(m, bool) and 0 <= m <= 100, "marks must be numbers from 0 to 100")
        pct = percent if percent is not None else float(self.app.config.get("ins.moderation_percent", p.tenant_id, 10))
        mn = minimum if minimum is not None else int(self.app.config.get("ins.moderation_minimum", p.tenant_id, 5))
        n = len(marks)
        size = min(n, max(mn, math.ceil(n * pct / 100)))
        order = sorted(range(n), key=lambda i: marks[i])
        chosen: dict[int, str] = {order[0]: "lowest mark", order[-1]: "highest mark"}
        border = sorted(range(n), key=lambda i: abs(marks[i] - pass_mark))
        for i in border:
            if len(chosen) >= min(size, 2 + max(1, size // 3)):
                break
            chosen.setdefault(i, f"borderline (within {abs(marks[i] - pass_mark):g} of the pass mark)")
        step = max(1, n // max(1, size - len(chosen)))
        for j in range(0, n, step):
            if len(chosen) >= size:
                break
            chosen.setdefault(order[j], "even spread across the range")
        for i in order:
            if len(chosen) >= size:
                break
            chosen.setdefault(i, "fill to sample size")
        picks = [{"script_position": i + 1, "mark": marks[i], "reason": r} for i, r in sorted(chosen.items(), key=lambda kv: marks[kv[0]])]
        return {"scripts": n, "sample_size": len(picks), "rule": f"{pct:g}% of scripts, at least {mn} (or all if fewer)", "pass_mark": pass_mark, "sample": picks,
                "pass_rate": round(100 * sum(m >= pass_mark for m in marks) / n, 1), "mean": round(sum(marks) / n, 2), "note": "Positions refer to the order in which you listed the marks (1 = first)."}

    def scheme_of_work(self, p: Principal, course_code: str, weeks: int = 12, *, sessions_per_week: int = 2) -> dict:
        p.require("ins.trainer")
        need(4 <= weeks <= 30, "weeks must be between 4 and 30")
        c = self.programmes.course(p.tenant_id, course_code)
        outcomes = c.data["learning_outcomes"] or [c.title]
        revision = 1 if weeks >= 8 else 0
        exam_weeks = 1
        teach = weeks - revision - exam_weeks
        per = max(1, math.ceil(len(outcomes) / teach))
        plan = []
        try:
            scheme = self.exams.scheme(p.tenant_id, None, c.key)
            comps = [x for x in scheme.data["components"] if x["kind"] != "exam"]
        except NotFound:
            scheme, comps = None, []
        assess_weeks = {}
        if comps:
            slots = [max(2, round(teach * (i + 1) / (len(comps) * max(1, c_["count"]) + 1))) for i, c_ in enumerate(comps)]
            for c_, w in zip(comps, slots):
                assess_weeks.setdefault(min(w, teach), []).append(c_["name"])
        for w in range(1, weeks + 1):
            if w <= teach:
                chunk = outcomes[(w - 1) * per: w * per] or [outcomes[-1]]
                plan.append({"week": w, "focus": chunk, "sessions": sessions_per_week, "assessment": assess_weeks.get(w, [])})
            elif w == teach + 1 and revision:
                plan.append({"week": w, "focus": ["Revision and past papers"], "sessions": sessions_per_week, "assessment": []})
            else:
                plan.append({"week": w, "focus": ["End-of-term examination"], "sessions": 0, "assessment": ["Final examination"] if scheme else []})
        return {"course": c.key, "title": c.title, "credits": c.data["credits"], "weeks": weeks, "plan": plan, "assessment_scheme": scheme.key if scheme else None, "outcomes_total": len(outcomes),
                "note": "A starting skeleton from the approved learning outcomes; adjust the pace to your class."}

    def term_tasks(self, p: Principal, days: int = 60) -> list[dict]:
        p.require("ins.trainer")
        out = []
        for e in self.calendar.upcoming(p, days=days, limit=100):
            if e["category"] in ("marks", "exam", "deadline"):
                out.append({"task": e["title"], "category": e["category"], "due": fmt_date(e["start_ts"]), "days_until": e["days_until"]})
        return out

    def findings_trainer(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), self.desk.findings_for(p, question, "trainer_support")
        if re.search(r"\b(marks? submission|submit (?:the )?marks|results? (?:release|deadline)|when (?:are|must) marks)\b", n):
            for t in [t for t in self.term_tasks(p, 120) if "mark" in t["task"].lower()][:3]:
                out.append(Finding("trainer_support", "task", f"{t['task']}: {t['due']} (in {t['days_until']} days).", t, None, confidence=0.85))
        if re.search(r"\b(invigilat\w*|moderat\w*)\b", n) and not out:
            rules = [r for r in self.store.live(p.tenant_id, "exam_rule") if r.data["category"] in ("conduct", "other")]
            for r in rules[:2]:
                out.append(Finding("trainer_support", "rule", r.data["text"], {}, record_source(r), confidence=0.6))
        return out

    # ------------------------------------------------------------------ INS014 registrar support
    def record_services(self, p: Principal) -> list[dict]:
        nav = getattr(self.app.ins, "navigation", None)
        if nav is None:
            return []
        out = []
        for s in nav.services(p.tenant_id):
            if any(k in norm(s["name"] + " " + " ".join(s["keywords"])) for k in RECORD_SERVICES):
                out.append(s)
        return out

    def request_record_service(self, p: Principal, service_key: str, details: dict) -> dict:
        nav = self.app.ins.navigation
        s = nav.service(p.tenant_id, service_key)
        missing = [f for f in s["required_details"] if not str(details.get(f, "")).strip()]
        if missing:
            raise ValidationError("some required details are missing", detail={"missing": missing, "required": s["required_details"]})
        fee = None
        if s["fee_key"]:
            item = self.store.live_one(p.tenant_id, "fee_item", s["fee_key"])
            fee = {"item": item.title, "amount": item.data["amount"], "formatted": money(item.data["amount"], item.data["currency"])} if item else None
        subject = f"{s['name']}"
        body = "\n".join(f"{k}: {clip(str(v), 300)}" for k, v in details.items() if k in s["required_details"] or k in ("notes", "delivery"))
        req = self.desk.create(p, "registrar", subject, body or subject, category=s["key"], data={"service": s["key"], "fee": fee, "details": {k: clip(str(v), 200) for k, v in details.items()}}, office=s["office"])
        req["fee_quote"] = fee
        req["expected_days"] = s["sla_days"]
        return req

    def findings_registrar(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), self.desk.findings_for(p, question, "registrar")
        nav = getattr(self.app.ins, "navigation", None)
        if nav is None:
            return out
        for s, score in nav.match_services(p.tenant_id, question, limit=2):
            if not any(k in norm(s["name"] + " " + " ".join(s["keywords"])) for k in RECORD_SERVICES) and score < 0.6:
                continue
            fee = ""
            if s["fee_key"]:
                item = self.store.live_one(p.tenant_id, "fee_item", s["fee_key"])
                if item:
                    fee = f" Fee: {money(item.data['amount'], item.data['currency'])}."
            docs = f" Required: {', '.join(s['documents'])}." if s["documents"] else ""
            out.append(Finding("registrar", "service", f"{s['name']} ({s['office']}): " + " ".join(f"{i}. {x}" for i, x in enumerate(s["steps"], 1)) + docs + fee + (f" Usual processing time: {s['sla_days']} working days." if s["sla_days"] else ""),
                               {"service": s["key"]}, {"type": "record", "kind": "service", "key": s["key"], "version": s["version"], "title": s["name"]}, confidence=min(0.95, 0.5 + score / 2)))
        return out
