"""Shared building blocks for the INS module (institutional intelligence).

Everything that several INS services need lives here: the domain catalogue the router and the assistants share, date handling in East Africa Time, money arithmetic with
``Decimal``, the ``Finding`` envelope that carries one verified fact plus its source, gap-free reference numbers, and small validators.

Nothing in this file calls a model or the network.
"""
from __future__ import annotations

import datetime as dt
import re
import unicodedata
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Iterable

from ..core.db import Database, now
from ..errors import ValidationError

EAT = dt.timezone(dt.timedelta(hours=3))
MONTHS = {m.lower(): i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], 1)}
MONTHS.update({k[:3]: v for k, v in list(MONTHS.items())})
MONTHS["sept"] = 9
WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
DAY_S = 86400.0

# --------------------------------------------------------------------------- the domain catalogue
# keywords: phrase -> weight.  A question is routed by the weighted evidence it contains (see router.py).  ``office`` is where an unanswerable question is referred.
DOMAINS: dict[str, dict] = {
    "policy": {"code": "INS002", "label": "College policy", "office": "Registrar", "doc_types": ["policy"], "categories": ["quality", "student_affairs", "hr"], "roles": None,
               "keywords": {"policy": 3, "policies": 3, "regulation": 2.5, "regulations": 2.5, "rules": 1.5, "code of conduct": 3, "discipline": 2, "disciplinary": 2.5, "plagiarism": 2.5, "allowed": 1,
                            "permitted": 1.2, "prohibited": 2, "misconduct": 2.5, "grievance": 2.5, "complaint": 2, "sexual harassment": 3, "anti-bullying": 2.5, "data protection": 2.5, "sera": 2}},
    "handbook": {"code": "INS003", "label": "Student handbook", "office": "Dean of Students", "doc_types": ["handbook"], "categories": ["student_affairs"], "roles": None,
                 "keywords": {"handbook": 3, "dress code": 3, "uniform": 2.5, "hostel": 2.5, "accommodation": 2, "clubs": 2, "club": 1.5, "student council": 3, "attendance": 2, "student id": 2.5,
                              "lost id": 2.5, "campus": 1, "rules of the college": 2.5, "boarding": 1.5, "canteen": 2, "sports": 1.5, "student life": 2.5, "orientation": 2}},
    "calendar": {"code": "INS004", "label": "Academic calendar", "office": "Registrar", "doc_types": ["calendar"], "categories": ["academic"], "roles": None,
                 "keywords": {"calendar": 3, "term dates": 3.5, "semester": 2, "term": 1.5, "opening date": 3, "closing date": 3, "when does": 2, "when do": 2, "when is": 2, "holiday": 2.5, "half term": 3,
                              "reporting date": 3, "graduation date": 3, "deadline": 1.5, "starts": 1, "ends": 1, "break": 1.5, "recess": 2.5, "week": 0.7, "date": 1.2, "muhula": 2}},
    "programme": {"code": "INS005", "label": "Programme information", "office": "Admissions", "doc_types": ["syllabus"], "categories": ["academic"], "roles": None,
                  "keywords": {"programme": 3, "program": 2.5, "diploma": 2.5, "certificate": 2, "degree": 2, "duration": 2, "how long": 2, "levels offered": 3, "courses offered": 3, "what do you offer": 3,
                               "award": 1.5, "department": 1.5, "mode of study": 3, "part-time": 2, "full-time": 2, "evening classes": 2.5, "compare programmes": 3, "career": 1.5, "kozi": 1.5}},
    "course": {"code": "INS006", "label": "Course and unit information", "office": "Academic Office", "doc_types": ["syllabus"], "categories": ["academic"], "roles": None,
               "keywords": {"unit": 2, "units": 2, "course": 2, "module": 2, "prerequisite": 3.5, "prerequisites": 3.5, "credit": 2, "credits": 2, "credit hours": 3, "syllabus": 3, "learning outcomes": 3,
                            "course outline": 3, "co-requisite": 3, "what will i learn": 3, "course code": 3, "unit code": 3}},
    "admission": {"code": "INS007", "label": "Admission information", "office": "Admissions", "doc_types": ["form"], "categories": ["admissions"], "roles": None,
                  "keywords": {"admission": 3, "admissions": 3, "apply": 2.5, "application": 2.5, "intake": 3, "entry requirement": 3.5, "entry requirements": 3.5, "kcse": 3, "mean grade": 3, "eligible": 2.5,
                               "qualify": 2.5, "qualifications": 2, "admission letter": 3, "application fee": 3, "transfer": 1.5, "mature entry": 3, "bridging": 2.5, "kuomba": 2}},
    "registration": {"code": "INS008", "label": "Registration", "office": "Registrar", "doc_types": ["form"], "categories": ["academic"], "roles": None,
                     "keywords": {"register": 3, "registration": 3.5, "enrol": 2.5, "enroll": 2.5, "enrolment": 2.5, "late registration": 4, "unit registration": 4, "add a unit": 3, "drop a unit": 3, "deferment": 3,
                                  "defer": 3, "readmission": 3, "reporting": 1.5, "student number": 2, "new student": 2, "continuing student": 3, "jisajili": 2}},
    "examination": {"code": "INS009", "label": "Examinations", "office": "Examinations Office", "doc_types": ["timetable", "policy"], "categories": ["academic"], "roles": None,
                    "keywords": {"exam": 3, "exams": 3, "examination": 3.5, "examinations": 3.5, "timetable": 2.5, "exam card": 3.5, "exam venue": 3.5, "supplementary": 3.5, "resit": 3, "retake": 3, "missed exam": 3.5,
                                 "exam rules": 3.5, "malpractice": 3.5, "cheating": 2.5, "results": 2, "appeal": 2.5, "remarking": 3, "recorrection": 3, "mtihani": 3}},
    "assessment": {"code": "INS010", "label": "Assessment", "office": "Academic Office", "doc_types": ["syllabus", "policy"], "categories": ["academic"], "roles": None,
                   "keywords": {"assessment": 3, "cat": 1.5, "continuous assessment": 4, "assignment": 2.5, "weighting": 3, "weight": 1.5, "pass mark": 4, "grade": 2.5, "grading": 3, "gpa": 3.5, "marks": 2,
                                "mark": 1, "coursework": 2.5, "project": 1.2, "grade point": 3.5, "classification": 2.5, "distinction": 2.5, "credit pass": 3, "how is my": 1.5, "final mark": 3}},
    "fees": {"code": "INS011", "label": "Fees", "office": "Finance Office", "doc_types": ["fees"], "categories": ["finance"], "roles": None,
             "keywords": {"fee": 3.5, "fees": 3.5, "tuition": 3.5, "pay": 1.5, "payment": 2.5, "instalment": 3.5, "installment": 3.5, "refund": 3.5, "balance": 2, "bursary": 3, "scholarship": 3, "hELB": 3, "helb": 3,
                          "fee structure": 4, "late fee": 3.5, "penalty": 2, "mpesa": 2.5, "paybill": 3, "bank": 1, "deposit": 2, "how much": 2, "cost": 2, "ada": 2}},
    "student_support": {"code": "INS012", "label": "Student support", "office": "Student Support Office", "doc_types": ["handbook"], "categories": ["student_affairs"], "roles": None,
                        "keywords": {"counselling": 3.5, "counseling": 3.5, "stress": 2.5, "anxiety": 3, "depressed": 3.5, "struggling": 2.5, "disability": 3, "special needs": 3, "welfare": 3, "bullying": 3, "harassment": 3.5,
                                     "financial hardship": 3.5, "help me": 1, "support": 1.5, "mentor": 2, "homesick": 2.5, "health": 1.5, "clinic": 2.5, "emergency": 2, "msaada": 2}},
    "trainer_support": {"code": "INS013", "label": "Trainer support", "office": "Academic Office", "doc_types": ["handbook", "policy"], "categories": ["academic", "hr"], "roles": ["trainer", "staff", "registrar", "admin"],
                        "keywords": {"trainer": 3, "lecturer": 3, "marks submission": 4, "submit marks": 4, "moderation": 4, "moderate": 3, "scheme of work": 4, "lesson plan": 3, "class list": 3, "my students": 2.5,
                                     "scripts": 2.5, "invigilation": 3.5, "invigilate": 3.5, "teaching load": 3, "timetable clash": 3, "attendance register": 3.5, "external examiner": 3.5}},
    "registrar": {"code": "INS014", "label": "Registrar services", "office": "Registrar", "doc_types": ["form"], "categories": ["academic"], "roles": None,
                  "keywords": {"transcript": 4, "certificate": 2.5, "academic record": 3.5, "verification": 3, "verify certificate": 4, "letter": 1.5, "change of details": 3.5, "change name": 3, "convocation": 3,
                               "graduation clearance": 4, "clearance": 3, "transfer of credit": 3.5, "records": 2, "duplicate certificate": 4, "lost certificate": 4, "result slip": 3}},
    "library": {"code": "INS015", "label": "Library", "office": "Library", "doc_types": ["handbook"], "categories": ["library"], "roles": None,
                "keywords": {"library": 4, "book": 2, "books": 2, "borrow": 3.5, "loan": 3, "renew": 2.5, "overdue": 3, "fine": 2, "reading list": 4, "journal": 3, "ebook": 3, "e-book": 3, "database access": 3.5,
                             "isbn": 3, "textbook": 3, "reserve a book": 4, "opening hours library": 4, "maktaba": 3}},
    "ict": {"code": "INS016", "label": "ICT support", "office": "ICT Helpdesk", "doc_types": ["handbook"], "categories": ["ict"], "roles": None,
            "keywords": {"wifi": 3.5, "wi-fi": 3.5, "internet": 2, "password": 3, "reset password": 4, "login": 2.5, "log in": 2.5, "portal": 2.5, "lms": 3, "email account": 3, "student email": 3, "printer": 2.5,
                         "laptop": 2, "network": 2, "cannot access": 2.5, "can't access": 2.5, "locked out": 3.5, "account": 1.5, "vpn": 3, "software": 1.5, "computer lab": 3, "system down": 3, "not working": 1.5}},
    "quality": {"code": "INS017", "label": "Quality assurance", "office": "Quality Assurance Office", "doc_types": ["report", "policy"], "categories": ["quality"], "roles": ["trainer", "staff", "registrar", "admin"],
                "keywords": {"quality assurance": 4, "accreditation": 3.5, "tveta": 4, "cue": 2.5, "knec": 3, "iso 21001": 4, "audit": 3, "internal audit": 3.5, "self-assessment": 3.5, "standard": 1.5, "standards": 2,
                             "compliance": 3, "evidence": 2.5, "corrective action": 3.5, "inspection": 3, "benchmarking": 3, "quality manual": 4, "qa": 2}},
    "reporting": {"code": "INS018", "label": "Institutional reporting", "office": "Planning and Quality Office", "doc_types": ["report"], "categories": ["quality"], "roles": ["trainer", "staff", "registrar", "admin"],
                  "keywords": {"report": 2, "annual report": 4, "term report": 4, "enrolment report": 4, "performance report": 3.5, "dashboard": 2.5, "statistics": 2, "kpi": 3, "board report": 4, "summary of": 1.5,
                               "generate a report": 3.5, "management report": 4, "returns": 2.5}},
    "admin_docs": {"code": "INS019", "label": "Administrative documents", "office": "Registrar", "doc_types": ["notice", "minutes", "form"], "categories": ["hr"], "roles": ["trainer", "staff", "registrar", "admin"],
                   "keywords": {"memo": 4, "memorandum": 4, "circular": 3.5, "minutes": 4, "draft a letter": 4, "write a letter": 3.5, "notice": 2.5, "reference letter": 4, "recommendation letter": 4, "template": 3,
                                "draft": 1.5, "official letter": 4, "letterhead": 3.5, "action items": 3.5, "agenda": 3, "resolution": 2}},
    "announcement": {"code": "INS022", "label": "Announcements", "office": "Communications Office", "doc_types": ["notice"], "categories": ["academic"], "roles": None,
                     "keywords": {"announcement": 9, "announcements": 9, "notice": 2.5, "circular": 5, "what does this notice": 4, "explain this announcement": 4, "explain this notice": 4, "latest news": 2.5, "memo": 1.5}},
    "navigation": {"code": "INS023", "label": "Service navigation", "office": "Student Support Office", "doc_types": ["handbook"], "categories": ["student_affairs"], "roles": None,
                   "keywords": {"where do i": 3.5, "where can i": 3.5, "who do i": 3.5, "who handles": 3, "which office": 4, "what office": 4, "how do i get": 3, "how do i apply for": 3, "where is the": 3,
                                "office hours": 3.5, "open now": 3, "which department": 3.5, "steps to": 2.5, "process for": 2.5, "procedure": 2.5, "nifanyeje": 2}},
    "workflow": {"code": "INS024", "label": "Institutional workflows", "office": "Registrar", "doc_types": ["form"], "categories": ["academic", "hr"], "roles": None,
                 "keywords": {"leave request": 4, "request leave": 4, "approval": 2.5, "my case": 3, "status of my": 3.5, "track my": 3.5, "pending approval": 4, "who needs to approve": 4, "supplementary application": 3.5,
                              "deferment application": 3.5, "workflow": 3, "next step": 2.5, "what happens next": 3}},
    "decision": {"code": "INS025", "label": "Decision support", "office": "Principal's Office", "doc_types": ["report", "minutes"], "categories": ["quality"], "roles": ["staff", "registrar", "admin"],
                 "keywords": {"should we": 3.5, "options": 2, "trade-off": 3.5, "tradeoff": 3.5, "decision": 2.5, "compare options": 4, "recommend": 1.5, "pros and cons": 4, "which option": 4, "cost-benefit": 4,
                              "risk assessment": 3.5, "business case": 4, "prioritise": 2.5, "prioritize": 2.5}},
    "general": {"code": "INS001", "label": "General institutional enquiry", "office": "Reception", "doc_types": [], "categories": [], "roles": None, "keywords": {}},
}
DOMAIN_BY_CODE = {d["code"]: k for k, d in DOMAINS.items()}
OFFICE_FALLBACK = "Reception"
CRISIS_PATTERNS = [r"\bkill myself\b", r"\bend my life\b", r"\bsuicid", r"\bwant to die\b", r"\bself[- ]harm", r"\bhurt myself\b", r"\bno reason to live\b", r"\bbeing abused\b", r"\braped\b", r"\bsexually assaulted\b",
                   r"\bthreatened to kill\b", r"\bdomestic violence\b", r"\bnataka kufa\b", r"\bkujiua\b"]
_CRISIS_RX = re.compile("|".join(CRISIS_PATTERNS), re.I)
PERSONAL_RECORD_RX = re.compile(r"(?i)\b(?:my|his|her|their|[a-z]+'s)\s+(?:marks?|grades?|results?|fee balance|balance|transcript|gpa|attendance record|disciplinary record|medical record)\b")
OTHER_PERSON_RX = re.compile(r"(?i:\b(?:student|learner|admission)\s+(?:no\.?|number|#)\s*)[A-Z0-9/\-]*\d[A-Z0-9/\-]*|(?i:\b(?:his|her|their)\s+)(?i:marks?|grades?|results?|fee balance|transcript|gpa)\b|\b[A-Z][a-z]{2,}'s\s+(?i:marks?|grades?|results?|fee balance|transcript|gpa)\b")


def is_crisis(text: str) -> bool:
    return bool(_CRISIS_RX.search(text or ""))


THIRD_PARTY_OF_RX = re.compile(r"(?i:\b(?:marks?|grades?|results?|fee balance|balance|transcript|gpa|attendance|fees)\s+(?:of|for)\s+)(?!(?i:my|me|the|a|an|this|that|each|every|students?|diploma|certificate|degree|term|year|unit|course|programme|new|all)\b)[A-Z][a-z]+")


def asks_other_persons_record(text: str) -> bool:
    return bool(OTHER_PERSON_RX.search(text or "") or THIRD_PARTY_OF_RX.search(text or ""))


# --------------------------------------------------------------------------- text
_STOP = frozenset("a an the of for to in on at is are was were be been by and or with as that this it its from you your will shall must may can not no yes about what when where which who how do does did i my me we our "
                  "please tell give show find need want know there their them they if so than then these those would should could have has had am any some much many".split())


CANON = {"exam": "examin", "exams": "examin", "regist": "register", "enrol": "enrol", "enrolment": "enrol", "payment": "pay", "fee": "fee"}


def stem(t: str) -> str:
    """A light suffix stripper tuned for college vocabulary (phones -> phone, registration -> registr, exams -> examin); good enough to match a question to the wording of a record."""
    if len(t) > 4 and t.endswith("ies"):
        t = t[:-3] + "y"
    elif len(t) > 4 and t.endswith("sses"):
        t = t[:-2]
    elif len(t) > 4 and re.search(r"(?:ch|sh|x|z)es$", t):
        t = t[:-2]
    elif len(t) > 3 and t.endswith("s") and not t.endswith(("ss", "us", "is")):
        t = t[:-1]
    for suf in ("ations", "ation", "ingly", "ings", "ing", "ers", "er", "ed"):
        if len(t) > len(suf) + 3 and t.endswith(suf):
            t = t[: -len(suf)]
            break
    return CANON.get(t, t)


def norm(text: str) -> str:
    t = unicodedata.normalize("NFKC", text or "").lower()
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s/\-']", " ", t)).strip()


def toks(text: str, *, keep_stop: bool = False) -> list[str]:
    raw = re.findall(r"[a-z0-9]+(?:['\-][a-z0-9]+)*", norm(text))
    return [stem(w) for w in raw if len(w) > 1 and (keep_stop or w not in _STOP)]


def tokset(text: str) -> set[str]:
    return set(toks(text))


def jaccard(a: Iterable, b: Iterable) -> float:
    a, b = set(a), set(b)
    return len(a & b) / len(a | b) if a and b else 0.0


def overlap_score(query: str | Iterable[str], text: str) -> float:
    """Share of the query's content words found in ``text`` (0..1)."""
    q = tokset(query) if isinstance(query, str) else set(query)
    return len(q & tokset(text)) / len(q) if q else 0.0


def clip(text: str, n: int) -> str:
    text = re.sub(r"\s+", " ", text or "").strip()
    return text if len(text) <= n else text[: n - 1].rsplit(" ", 1)[0] + "…"


def sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])|\n{2,}|\n(?=\s*(?:[-*•]|\d+[.)])\s)", text or "")
    return [re.sub(r"\s+", " ", s).strip() for s in parts if len(s.strip()) > 2]


def as_list(v, name: str = "value", *, max_items: int = 200, item_type=str) -> list:
    if v is None:
        return []
    if not isinstance(v, list):
        raise ValidationError(f"'{name}' must be a list")
    if len(v) > max_items:
        raise ValidationError(f"'{name}' has more than {max_items} items")
    for x in v:
        if not isinstance(x, item_type):
            raise ValidationError(f"every item in '{name}' must be {item_type.__name__}")
    return v


def need(cond: bool, message: str, **detail) -> None:
    if not cond:
        raise ValidationError(message, detail=detail or None)


def text_field(d: dict, name: str, *, max_len: int = 2000, required: bool = True) -> str:
    v = d.get(name)
    if v is None or (isinstance(v, str) and not v.strip()):
        if required:
            raise ValidationError(f"'{name}' is required")
        return ""
    if not isinstance(v, str):
        raise ValidationError(f"'{name}' must be text")
    if len(v) > max_len:
        raise ValidationError(f"'{name}' is longer than {max_len} characters")
    return v.strip()


def choice_field(d: dict, name: str, choices: Iterable[str], *, required: bool = True, default: str | None = None) -> str | None:
    v = d.get(name, default)
    if v is None:
        if required:
            raise ValidationError(f"'{name}' is required")
        return None
    if v not in set(choices):
        raise ValidationError(f"'{name}' must be one of {sorted(choices)}", detail={"field": name})
    return v


def num_field(d: dict, name: str, *, lo: float | None = None, hi: float | None = None, required: bool = True, default=None):
    v = d.get(name, default)
    if v is None:
        if required:
            raise ValidationError(f"'{name}' is required")
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float, str)):
        raise ValidationError(f"'{name}' must be a number")
    try:
        x = float(v) if not isinstance(v, str) else float(v.replace(",", ""))
    except ValueError as exc:
        raise ValidationError(f"'{name}' must be a number") from exc
    if lo is not None and x < lo or hi is not None and x > hi:
        raise ValidationError(f"'{name}' must be between {lo} and {hi}")
    return x


# --------------------------------------------------------------------------- dates (East Africa Time)
def to_dt(ts: float) -> dt.datetime:
    return dt.datetime.fromtimestamp(ts, EAT)


def to_date(ts: float) -> dt.date:
    return to_dt(ts).date()


def day_start(d: dt.date | float) -> float:
    d = d if isinstance(d, dt.date) else to_date(d)
    return dt.datetime(d.year, d.month, d.day, tzinfo=EAT).timestamp()


def fmt_date(ts: float | None, *, weekday: bool = True) -> str:
    if ts is None:
        return ""
    d = to_date(ts)
    return f"{d.strftime('%A ') if weekday else ''}{d.day} {d.strftime('%B %Y')}"


def fmt_range(a: float, b: float | None) -> str:
    if b is None or to_date(a) == to_date(b):
        return fmt_date(a)
    da, db = to_date(a), to_date(b)
    if da.year == db.year and da.month == db.month:
        return f"{da.day}–{db.day} {da.strftime('%B %Y')}"
    return f"{fmt_date(a, weekday=False)} – {fmt_date(b, weekday=False)}"


_ISO = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})$")
_DMY_TEXT = re.compile(r"(?i)\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\.?,?\s+(\d{4})\b")
_MDY_TEXT = re.compile(r"(?i)\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b")
_DMY_NUM = re.compile(r"\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\b")


def parse_date(s) -> float | None:
    """Parses one date (ISO, '12 March 2026', 'March 12, 2026', day-first 12/03/2026) to midnight EAT; None when it is not a valid date."""
    if isinstance(s, (int, float)) and not isinstance(s, bool):
        return float(s)
    if not isinstance(s, str):
        return None
    s = s.strip()
    try:
        m = _ISO.match(s)
        if m:
            return day_start(dt.date(int(m[1]), int(m[2]), int(m[3])))
        m = _DMY_TEXT.search(s)
        if m and m[2].lower() in MONTHS:
            return day_start(dt.date(int(m[3]), MONTHS[m[2].lower()], int(m[1])))
        m = _MDY_TEXT.search(s)
        if m and m[1].lower() in MONTHS:
            return day_start(dt.date(int(m[3]), MONTHS[m[1].lower()], int(m[2])))
        m = _DMY_NUM.search(s)
        if m:
            return day_start(dt.date(int(m[3]), int(m[2]), int(m[1])))
    except ValueError:
        return None
    return None


def find_dates_pos(text: str) -> list[tuple[int, float, str]]:
    """Every valid date in a text as (offset, midnight EAT, exact words), in reading order."""
    seen, out = set(), []
    for rx in (_DMY_TEXT, _MDY_TEXT, _DMY_NUM, re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")):
        for m in rx.finditer(text or ""):
            ts = parse_date(m.group(0))
            if ts is not None and not any(m.start() < e and s_ < m.end() for s_, e in seen):
                seen.add((m.start(), m.end()))
                out.append((m.start(), ts, m.group(0)))
    out.sort()
    return out


def find_dates(text: str) -> list[tuple[float, str]]:
    """Every date written in a text with the exact words used for it."""
    return [(ts, raw) for _, ts, raw in find_dates_pos(text)]


def date_field(d: dict, name: str, *, required: bool = True) -> float | None:
    v = d.get(name)
    if v in (None, ""):
        if required:
            raise ValidationError(f"'{name}' is required (YYYY-MM-DD)")
        return None
    ts = parse_date(v)
    if ts is None:
        raise ValidationError(f"'{name}' is not a valid date; use YYYY-MM-DD", detail={"field": name, "value": str(v)[:40]})
    return ts


def academic_year(ts: float, start_month: int = 9) -> str:
    d = to_date(ts)
    y = d.year if d.month >= start_month else d.year - 1
    return f"{y}/{y + 1}"


def add_working_days(start: float, days: int, holidays: set[dt.date] | None = None) -> float:
    d, n, holidays = to_date(start), 0, holidays or set()
    while n < days:
        d += dt.timedelta(days=1)
        if d.weekday() < 5 and d not in holidays:
            n += 1
    return day_start(d)


def working_days_between(a: float, b: float, holidays: set[dt.date] | None = None) -> int:
    holidays = holidays or set()
    da, db = to_date(a), to_date(b)
    sign = 1 if db >= da else -1
    lo, hi = (da, db) if sign == 1 else (db, da)
    n, d = 0, lo
    while d < hi:
        d += dt.timedelta(days=1)
        if d.weekday() < 5 and d not in holidays:
            n += 1
    return sign * n


# --------------------------------------------------------------------------- money
def D(x) -> Decimal:
    if isinstance(x, Decimal):
        return x
    try:
        return Decimal(str(x).replace(",", "").strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValidationError(f"'{x}' is not a valid amount") from exc


def q2(x: Decimal) -> Decimal:
    return x.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def money(x, cur: str = "KES") -> str:
    return f"{cur} {q2(D(x)):,.2f}"


def pct(x: float, nd: int = 1) -> str:
    return f"{round(x * 100, nd):g}%"


# --------------------------------------------------------------------------- findings
@dataclass
class Finding:
    """One verified statement plus where it came from.  Structured findings come from approved institutional records; ``kb`` findings from approved documents."""
    domain: str
    kind: str
    text: str
    facts: dict = field(default_factory=dict)
    source: dict | None = None
    confidence: float = 0.9
    structured: bool = True

    def to_dict(self) -> dict:
        return {"domain": self.domain, "kind": self.kind, "text": self.text, "facts": self.facts, "source": self.source, "confidence": round(self.confidence, 3), "structured": self.structured}


def record_source(rec) -> dict:
    return {"type": "record", "record_id": rec.id, "kind": rec.kind, "key": rec.key, "version": rec.version, "title": rec.title}


# --------------------------------------------------------------------------- reference numbers
def next_seq(db: Database, tenant_id: str, name: str, year: int | None = None) -> int:
    year = year or to_date(now()).year
    with db.transaction():
        row = db.one("SELECT value FROM ins_sequences WHERE tenant_id=? AND name=? AND year=?", [tenant_id, name, year])
        if row is None:
            db.insert("ins_sequences", {"tenant_id": tenant_id, "name": name, "year": year, "value": 1})
            return 1
        db.execute("UPDATE ins_sequences SET value=value+1 WHERE tenant_id=? AND name=? AND year=?", [tenant_id, name, year])
        return row["value"] + 1


def ref_no(db: Database, tenant_id: str, prefix: str, name: str | None = None) -> str:
    y = to_date(now()).year
    return f"{prefix}/{y}/{next_seq(db, tenant_id, name or prefix.lower(), y):05d}"


def strip_pii(text: str) -> tuple[str, list[str]]:
    """Removes e-mail addresses, phone numbers, student/registration numbers, KRA PINs and credentials from text before it is stored for analytics."""
    from ..ext.query import privacy_scrub
    return privacy_scrub(text)


def cfg(app, tenant_id: str, key: str, default=None):
    return app.config.get(key, tenant_id, default)
