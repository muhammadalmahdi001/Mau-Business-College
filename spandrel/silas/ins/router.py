"""Question understanding for the institutional assistant (INS001): which part of the college is this question about, and which concrete things does it mention?

Routing is rule-based and explainable: every domain has weighted phrases (``common.DOMAINS``); entities such as course codes, known programmes, amounts, dates, grades and
academic periods add evidence.  The result lists the evidence behind each score so a wrong routing can be diagnosed and the keyword table corrected.  A model is never
needed to decide where a question goes.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal

from ..core.security import Principal
from .common import DOMAINS, MONTHS, find_dates, norm, stem, toks
from .records import RecordStore

COURSE_CODE = re.compile(r"\b([A-Z]{2,5})\s?-?(\d{3,4})\b")
COURSE_CODE_LOOSE = re.compile(r"\b([A-Za-z]{2,5})(\d{3,4})\b")
NOT_COURSE_PREFIX = frozenset("KES KSH SMS PDF ICT LMS KCSE KCPE HELB TVET THE AND OF IN ON AT BY TO FOR TERM YEAR YEARS DAY DAYS WEEK WEEKS ID NO".split())
AMOUNT = re.compile(r"(?i)\b(?:ksh?s?\.?|kes|shillings?)\s*([\d][\d,]*(?:\.\d+)?)\b|\b([\d][\d,]*(?:\.\d+)?)\s*(?:/=|ksh?s?\b|kes\b|shillings?\b)")
PERCENT = re.compile(r"(\d{1,3}(?:\.\d+)?)\s?%")
KCSE_GRADE = re.compile(r"\b(?:A-?|B[+-]?|C[+-]?|D[+-]?|E)\b(?!\w)")
TERM = re.compile(r"(?i)\b(term|semester|trimester|quarter)\s*(one|two|three|four|[1-4])\b")
ACAD_YEAR = re.compile(r"\b(20\d{2})\s?[/\-–]\s?(20\d{2}|\d{2})\b")
WORD_NUM = {"one": 1, "two": 2, "three": 3, "four": 4}
FOLLOW_UP_OPENERS = ("and ", "what about", "how about", "also ", "what of ", "does it", "is it", "can i also", "then ", "so ", "ok and", "what if", "how much is that", "when is that", "where is that", "is there")
LEVELS = {"certificate": "certificate", "diploma": "diploma", "advanced diploma": "advanced diploma", "degree": "degree", "bachelor": "degree", "masters": "masters", "short course": "short course", "artisan": "artisan", "craft": "craft"}


@dataclass
class Entities:
    text: str
    course_codes: list[str] = field(default_factory=list)
    programmes: list[str] = field(default_factory=list)
    amounts: list[Decimal] = field(default_factory=list)
    percents: list[float] = field(default_factory=list)
    dates: list[float] = field(default_factory=list)
    months: list[int] = field(default_factory=list)
    academic_years: list[str] = field(default_factory=list)
    terms: list[int] = field(default_factory=list)
    levels: list[str] = field(default_factory=list)
    grades: list[str] = field(default_factory=list)
    tokens: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        d = {k: v for k, v in self.__dict__.items() if k not in ("text",) and v}
        if "amounts" in d:
            d["amounts"] = [str(a) for a in d["amounts"]]
        return d


@dataclass
class Routing:
    primary: str
    scores: list[dict]
    secondary: list[str]
    ambiguous: bool
    follow_up: bool
    restricted: str | None
    entities: Entities
    reason: str

    def to_dict(self) -> dict:
        return {"primary": self.primary, "scores": self.scores[:5], "secondary": self.secondary, "ambiguous": self.ambiguous, "follow_up": self.follow_up, "restricted": self.restricted,
                "entities": self.entities.to_dict(), "reason": self.reason}


class DomainRouter:
    def __init__(self, app, store: RecordStore):
        self.app, self.store = app, store

    # ------------------------------------------------------------------ entities
    def extract(self, tenant_id: str, text: str) -> Entities:
        e = Entities(text=text)
        norm_text = norm(text)
        e.tokens = toks(text)
        for m in list(COURSE_CODE.finditer(text)) + [x for x in COURSE_CODE_LOOSE.finditer(text) if x[1].islower() or x[1].istitle()]:
            code = f"{m[1].upper()}{m[2]}"
            if code not in e.course_codes and m[1].upper() not in NOT_COURSE_PREFIX and m[1].lower() not in MONTHS:
                e.course_codes.append(code)
        for m in AMOUNT.finditer(text):
            raw = (m[1] or m[2]).replace(",", "")
            try:
                e.amounts.append(Decimal(raw))
            except Exception:  # noqa: BLE001 - not a number after all
                pass
        for m in PERCENT.finditer(text):
            e.percents.append(float(m[1]))
        e.dates = [ts for ts, _ in find_dates(text)]
        for w in re.findall(r"[a-z]+", norm_text):
            if w in ("may",) and not re.search(r"\bmay\s+(?:\d{1,2}|20\d{2})\b|\b(?:in|of|during|until|by|before|after|early|late|end of|start of)\s+may\b", norm_text):
                continue
            if w in ("march",) and re.search(r"\bmarch(?:ed|ing)\b", norm_text):
                continue
            m_no = MONTHS.get(w) if len(w) >= 3 else None
            if m_no and m_no not in e.months:
                e.months.append(m_no)
        for m in ACAD_YEAR.finditer(text):
            y1, y2 = int(m[1]), m[2]
            y2 = int(y2) if len(y2) == 4 else int(str(y1)[:2] + y2)
            if y2 == y1 + 1:
                e.academic_years.append(f"{y1}/{y2}")
        for m in TERM.finditer(text):
            n = m[2].lower()
            e.terms.append(int(n) if n.isdigit() else WORD_NUM[n])
        for k, v in LEVELS.items():
            if re.search(rf"\b{k}s?\b", norm_text) and v not in e.levels:
                e.levels.append(v)
        for m in KCSE_GRADE.finditer(text):
            g = m[0]
            if g.isupper() and (len(g) > 1 or re.search(rf"(?:grade|mean|score|got|scored|with|of|a)\s+{g}\b", text)):
                e.grades.append(g)
        for rec in self.store.live(tenant_id, "programme"):
            pk, pname = rec.key.lower(), rec.title.lower()
            if re.search(rf"\b{re.escape(pk)}\b", norm_text) or (len(pname) > 6 and pname in norm_text) or any(a.lower() in norm_text for a in rec.data.get("aliases", []) if len(a) > 3):
                e.programmes.append(rec.key)
        if not e.programmes:
            qt, best, best_n = set(e.tokens), None, 0
            generic = {"programme", "program", "diploma", "certificate", "degree", "in", "and", "of", "course"}
            for rec in self.store.live(tenant_id, "programme"):
                name_tokens = set(toks(rec.title)) - generic
                if name_tokens and name_tokens <= qt and len(name_tokens) > best_n:
                    best, best_n = rec.key, len(name_tokens)
            if best:
                e.programmes.append(best)
        return e

    # ------------------------------------------------------------------ classification
    @staticmethod
    def _phrase_hits(text: str, phrase: str) -> int:
        ph = re.escape(phrase.lower())
        tail = "[a-z]{0,3}" if " " not in phrase and len(phrase) >= 5 else ""
        return len(re.findall(rf"(?<![a-z0-9]){ph}{tail}(?![a-z0-9])", text))

    def classify(self, p: Principal, text: str, *, previous_domain: str | None = None, forced: str | None = None) -> Routing:
        ents = self.extract(p.tenant_id, text)
        nt = norm(text)
        if forced:
            if forced not in DOMAINS:
                from ..errors import ValidationError
                raise ValidationError(f"unknown domain '{forced}'", detail={"domains": sorted(DOMAINS)})
            return Routing(forced, [{"domain": forced, "score": 99.0, "evidence": ["requested explicitly"]}], [], False, False, None, ents, "domain chosen by the caller")
        scores: dict[str, dict] = {}
        for dom, spec in DOMAINS.items():
            total, ev = 0.0, []
            for phrase, w in spec["keywords"].items():
                n = self._phrase_hits(nt, phrase)
                if n:
                    total += w * (1 + 0.25 * min(n - 1, 2))
                    ev.append(phrase)
            scores[dom] = {"domain": dom, "score": total, "evidence": ev}

        def boost(dom, amount, why):
            scores[dom]["score"] += amount
            scores[dom]["evidence"].append(why)
        if ents.course_codes:
            boost("course", 3.0, f"course code {ents.course_codes[0]}")
        if ents.programmes:
            boost("programme", 2.0, f"programme {ents.programmes[0]}")
        if ents.amounts:
            boost("fees", 1.5, "an amount of money")
        if ents.dates or ents.months or ents.academic_years:
            boost("calendar", 0.8, "a date or month")
        if ents.terms:
            boost("calendar", 1.0, "a term or semester")
        if ents.grades and scores["admission"]["score"] > 0:
            boost("admission", 1.5, "a KCSE grade")
        if ents.percents:
            boost("assessment", 1.0, "a percentage")
        if ents.levels:
            boost("programme", 0.8, f"level {ents.levels[0]}")
        if re.search(r"\b(announcements?|circulars?)\b", nt):
            boost("announcement", 6.0, "mentions an announcement or circular")
        ranked = sorted(scores.values(), key=lambda s: -s["score"])
        follow_up = False
        short = len(ents.tokens) <= 6
        opener = any(nt.startswith(o) for o in FOLLOW_UP_OPENERS)
        reason = ""
        top = ranked[0]
        if previous_domain and previous_domain in DOMAINS and previous_domain != "general" and (top["score"] < 2.0 or (opener and short and top["score"] < 4.0)):
            follow_up = True
            top = next(s for s in ranked if s["domain"] == previous_domain)
            reason = f"looks like a follow-up to the previous '{previous_domain}' question"
        elif top["score"] < 1.5:
            top = next(s for s in ranked if s["domain"] == "general")
            reason = "no domain gathered enough evidence; answering as a general institutional enquiry"
        else:
            reason = "highest weighted evidence: " + ", ".join(top["evidence"][:4])
        restricted = None
        allowed = DOMAINS[top["domain"]]["roles"]
        if allowed and p.role not in allowed:
            restricted = top["domain"]
        second = [s for s in ranked if s["domain"] != top["domain"] and s["score"] >= max(2.5, 0.5 * top["score"])]
        ambiguous = bool(second) and second[0]["score"] >= 0.8 * top["score"] and top["score"] >= 2.5 and not follow_up
        return Routing(top["domain"], [{"domain": s["domain"], "score": round(s["score"], 2), "evidence": s["evidence"][:6]} for s in ranked if s["score"] > 0][:6], [s["domain"] for s in second[:2]],
                       ambiguous, follow_up, restricted, ents, reason)

    # ------------------------------------------------------------------ explanation for administrators fixing keyword tables
    def explain(self, p: Principal, text: str) -> dict:
        r = self.classify(p, text)
        return {**r.to_dict(), "tokens": r.entities.tokens, "stems": [stem(t) for t in r.entities.tokens]}

    def domains(self, p: Principal) -> list[dict]:
        return [{"domain": k, "feature": v["code"], "label": v["label"], "office": v["office"], "available": v["roles"] is None or p.role in v["roles"], "roles": v["roles"] or "everyone"}
                for k, v in DOMAINS.items()]
