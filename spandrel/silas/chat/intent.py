"""INT021 Intent Recognition, INT022 Entity Recognition, INT023 Query Classification, INT024 Ambiguity Detection,
INT026 Conversation Language Detection.

These are transparent, deterministic NLP components (lexicons, patterns, scoring) - fast, auditable and independent of any
model being online.  When a model *is* available, ChatEngine can ask it to refine low-confidence results (see engine.py).
"""
from __future__ import annotations
import re
import unicodedata
from dataclasses import dataclass, field
from ..core.util import tokenize

# ---------------------------------------------------------------- INT026 language detection
STOPWORDS: dict[str, set[str]] = {
    "en": set("the of and to in is that it for with as was on are be this by at or from have an not but what all were when we there can your which their if do how will about out up them then she he you i my me".split()),
    "sw": set("na ya wa kwa ni za katika la kuwa cha hii huo hiyo kama pia au lakini sana yake yao wake mimi wewe sisi nini gani wapi lini nani jinsi tafadhali asante habari naomba nataka unaweza ninaweza kuna hapa pale kila mimi".split()),
    "fr": set("le la les de des du et en un une est que qui dans pour pas sur au avec ce il elle nous vous ils sont je tu mais ou où comment quoi bonjour merci".split()),
    "es": set("el la los las de del y en un una es que por con para como pero su al lo se no más muy qué cómo dónde cuándo hola gracias".split()),
    "de": set("der die das und ist in den von zu mit sich des auf für nicht ein eine dem er sie es wir ihr ich wie was wo wann bitte danke hallo".split()),
    "pt": set("o a os as de do da e em um uma é que para com não por mais como mas se ao seu sua você eu nós olá obrigado onde quando".split()),
}
SCRIPTS = [("ar", re.compile(r"[\u0600-\u06FF]")), ("zh", re.compile(r"[\u4E00-\u9FFF]")), ("ru", re.compile(r"[\u0400-\u04FF]")),
           ("hi", re.compile(r"[\u0900-\u097F]")), ("ja", re.compile(r"[\u3040-\u30FF]")), ("ko", re.compile(r"[\uAC00-\uD7AF]"))]
LANG_NAMES = {"en": "English", "sw": "Kiswahili", "fr": "French", "es": "Spanish", "de": "German", "pt": "Portuguese", "ar": "Arabic",
              "zh": "Chinese", "ru": "Russian", "hi": "Hindi", "ja": "Japanese", "ko": "Korean"}


@dataclass
class LanguageGuess:
    code: str
    confidence: float
    scores: dict[str, float] = field(default_factory=dict)

    @property
    def name(self) -> str:
        return LANG_NAMES.get(self.code, self.code)


def detect_language(text: str, default: str = "en") -> LanguageGuess:
    t = (text or "").strip()
    if not t:
        return LanguageGuess(default, 0.0)
    letters = [c for c in t if c.isalpha()]
    if letters:
        for code, rx in SCRIPTS:
            share = len(rx.findall(t)) / len(letters)
            if share > 0.4:
                return LanguageGuess(code, min(1.0, 0.6 + share / 2), {code: share})
    toks = tokenize(unicodedata.normalize("NFC", t))
    if not toks:
        return LanguageGuess(default, 0.0)
    scores = {lang: sum(1 for w in toks if w in sw) / len(toks) for lang, sw in STOPWORDS.items()}
    # code-mixed Sheng/English-Swahili is common in Kenya: keep English unless Swahili clearly dominates
    ranked = sorted(scores.items(), key=lambda kv: -kv[1])
    best, best_s = ranked[0]
    second_s = ranked[1][1] if len(ranked) > 1 else 0
    if best_s == 0 or len(toks) < 2 and best_s < 0.5:
        return LanguageGuess(default, 0.1, scores)
    conf = min(1.0, best_s * 2.2) * (0.6 + 0.4 * min(1.0, (best_s - second_s) / max(best_s, 1e-9)))
    if best == "sw" and scores["en"] >= scores["sw"] * 0.9:
        best, conf = "en", conf * 0.7
    return LanguageGuess(best, round(conf, 3), {k: round(v, 3) for k, v in scores.items()})


# ---------------------------------------------------------------- INT021 intent recognition
INTENTS: dict[str, dict] = {
    "greeting": {"patterns": [r"^(hi|hello|hey|good (morning|afternoon|evening)|habari|jambo|mambo)\b"], "weight": 2.0, "max_len": 40},
    "farewell": {"patterns": [r"\b(bye|goodbye|see you|asante sana|thanks?,? bye|kwaheri)\b"], "weight": 2.0, "max_len": 60},
    "thanks": {"patterns": [r"^(thanks|thank you|asante|cheers)\b"], "weight": 2.0, "max_len": 60},
    "fees_query": {"keywords": ["fee", "fees", "tuition", "pay", "payment", "balance", "installment", "invoice", "mpesa", "bursary", "scholarship", "waiver"], "weight": 1.2},
    "exam_query": {"keywords": ["exam", "exams", "examination", "cat", "test", "timetable", "resit", "supplementary", "retake", "invigilator", "grading", "marks", "results", "transcript"], "weight": 1.2},
    "registration_query": {"keywords": ["register", "registration", "enrol", "enroll", "enrolment", "unit", "units", "deferment", "defer", "readmission", "reporting", "semester"], "weight": 1.1},
    "admission_query": {"keywords": ["admission", "apply", "application", "intake", "requirements", "kcse", "entry", "eligible", "eligibility", "prospectus"], "weight": 1.2},
    "policy_query": {"keywords": ["policy", "regulation", "regulations", "rule", "rules", "handbook", "code of conduct", "plagiarism", "discipline", "attendance", "allowed", "permitted", "procedure"], "weight": 1.1},
    "calendar_query": {"keywords": ["calendar", "deadline", "when", "date", "schedule", "term dates", "holiday", "graduation", "orientation"], "weight": 0.8},
    "course_query": {"keywords": ["course", "programme", "program", "module", "curriculum", "syllabus", "diploma", "certificate", "degree", "credit", "prerequisite"], "weight": 1.0},
    "academic_help": {"keywords": ["explain", "understand", "concept", "theory", "example", "solve", "calculate", "formula", "assignment", "revise", "revision", "notes", "lecture"], "weight": 1.0},
    "practice_request": {"patterns": [r"\b(quiz|practice|test me|mcq|multiple[- ]choice|flash ?cards?|past paper|exercise)\b"], "weight": 2.2},
    "study_plan": {"patterns": [r"\b(study (plan|schedule|timetable)|revision (plan|schedule)|how (should|do) i (study|prepare))\b"], "weight": 2.4},
    "summarize": {"patterns": [r"\b(summari[sz]e|summary|tl;?dr|key points|main points|brief(ly)? (explain|outline))\b"], "weight": 2.2},
    "translate": {"patterns": [r"\b(translate|in (swahili|english|french|kiswahili)|kwa kiswahili)\b"], "weight": 2.2},
    "rewrite": {"patterns": [r"\b(rewrite|rephrase|paraphrase|proofread|improve (my|this) (writing|essay|text)|edit my)\b"], "weight": 2.2},
    "research_help": {"keywords": ["research", "literature", "citation", "reference", "references", "bibliography", "methodology", "hypothesis", "dissertation", "thesis", "proposal", "apa", "harvard"], "weight": 1.3},
    "data_analysis": {"keywords": ["dataset", "csv", "spreadsheet", "excel", "average", "mean", "median", "regression", "correlation", "chart", "graph", "statistics"], "weight": 1.2},
    "code_help": {"patterns": [r"```", r"\b(python|javascript|sql|java|c\+\+|html|css|bug|error|exception|compile)\b"], "weight": 1.5},
    "support_request": {"patterns": [r"\b(can'?t (log ?in|access)|forgot (my )?password|portal (is )?(down|not working)|wifi|lms (is )?(down|not working)|reset (my )?password)\b"], "weight": 2.4},
    "complaint": {"keywords": ["complaint", "unfair", "wrong", "mistake", "appeal", "dispute", "harassment", "grievance"], "weight": 1.0},
    "document_task": {"patterns": [r"\b(this|the|attached|uploaded) (document|file|pdf|doc|paper|article)\b"], "weight": 1.8},
    "smalltalk": {"patterns": [r"\b(how are you|who are you|what('?s| is) your name|what can you do|tell me a joke)\b"], "weight": 1.6},
}
INTENT_KNOWLEDGE_SENSITIVE = {"fees_query", "exam_query", "registration_query", "admission_query", "policy_query", "calendar_query", "course_query", "support_request", "complaint"}


@dataclass
class IntentResult:
    intent: str
    confidence: float
    alternatives: list[tuple[str, float]] = field(default_factory=list)
    needs_institutional_knowledge: bool = False


def recognize_intent(text: str) -> IntentResult:
    t = (text or "").strip().lower()
    toks = set(tokenize(t))
    scores: dict[str, float] = {}
    for name, spec in INTENTS.items():
        s = 0.0
        if "max_len" in spec and len(t) > spec["max_len"]:
            continue
        for pat in spec.get("patterns", []):
            if re.search(pat, t, re.I):
                s += spec["weight"]
        for kw in spec.get("keywords", []):
            if (" " in kw and kw in t) or kw in toks:
                s += spec["weight"] * 0.6
        if s:
            scores[name] = s
    if not scores:
        return IntentResult("general_question", 0.3, [])
    ranked = sorted(scores.items(), key=lambda kv: -kv[1])
    top, top_s = ranked[0]
    total = sum(scores.values())
    conf = min(0.99, 0.35 + 0.65 * (top_s / total) * min(1.0, top_s / 2.0))
    return IntentResult(top, round(conf, 3), [(n, round(s / total, 3)) for n, s in ranked[1:4]], top in INTENT_KNOWLEDGE_SENSITIVE)


# ---------------------------------------------------------------- INT022 entity recognition
@dataclass
class Entity:
    type: str
    text: str
    value: object
    start: int
    end: int


MONTHS = {m: i for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"], 1)}
MONTHS.update({k[:3]: v for k, v in list(MONTHS.items())})
MONTHS["sept"] = 9

_PATTERNS: list[tuple[str, re.Pattern]] = [
    ("email", re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")),
    ("url", re.compile(r"https?://[^\s<>\"']+")),
    ("phone", re.compile(r"(?<!\d)(?:\+?254|0)[\s-]?[17]\d{2}[\s-]?\d{6}(?!\d)")),
    ("money", re.compile(r"(?i)(?:kes|ksh\.?|kshs\.?|usd|\$|€|£)\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:kes|ksh|kshs|shillings|usd|dollars)\b")),
    ("percentage", re.compile(r"\d+(?:\.\d+)?\s?%")),
    ("course_code", re.compile(r"\b[A-Z]{2,5}\s?-?\d{3,4}[A-Z]?\b")),
    ("semester", re.compile(r"(?i)\b(?:semester|term|trimester|year)\s?(?:[1-9]|one|two|three|four|i{1,3}v?)\b")),
    ("time", re.compile(r"(?i)\b(?:[01]?\d|2[0-3]):[0-5]\d\s?(?:am|pm)?\b|\b(?:1[0-2]|[1-9])\s?(?:am|pm)\b")),
]
_DATE_RES = [
    re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b"),
    re.compile(r"\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b"),
    re.compile(r"(?i)\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,?\s*(\d{4})?\b"),
    re.compile(r"(?i)\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b"),
]
_REL_DATES = re.compile(r"(?i)\b(today|tomorrow|yesterday|next week|this week|next month|this month|next semester|this semester|end of (?:the )?(?:term|semester|year))\b")


def _parse_date(m: re.Match, idx: int):
    g = m.groups()
    try:
        if idx == 0:
            return {"year": int(g[0]), "month": int(g[1]), "day": int(g[2])}
        if idx == 1:
            return {"year": int(g[2]), "month": int(g[1]), "day": int(g[0])}
        if idx == 2:
            return {"year": int(g[2]) if g[2] else None, "month": MONTHS[g[1].lower().rstrip(".")[:4] if g[1].lower().startswith("sept") else g[1].lower()[:3] if g[1].lower()[:3] in MONTHS else g[1].lower()], "day": int(g[0])}
        return {"year": int(g[2]) if g[2] else None, "month": MONTHS[g[0].lower()[:3]], "day": int(g[1])}
    except (KeyError, ValueError):
        return None


class EntityRecognizer:
    """Pattern entities + an institutional gazetteer (programme / department / office names loaded from the knowledge base)."""

    def __init__(self, gazetteer: dict[str, list[str]] | None = None, reg_number_pattern: str | None = None):
        self.gazetteer: dict[str, list[str]] = {k: sorted(v, key=len, reverse=True) for k, v in (gazetteer or {}).items()}
        self.reg_re = re.compile(reg_number_pattern) if reg_number_pattern else None

    def set_gazetteer(self, kind: str, names: list[str]) -> None:
        self.gazetteer[kind] = sorted({n for n in names if n}, key=len, reverse=True)

    def extract(self, text: str) -> list[Entity]:
        ents: list[Entity] = []
        taken: list[tuple[int, int]] = []

        def free(s, e):
            return all(e <= a or s >= b for a, b in taken)

        for i, rx in enumerate(_DATE_RES):
            for m in rx.finditer(text):
                val = _parse_date(m, i)
                if val and 1 <= val["month"] <= 12 and 1 <= val["day"] <= 31 and free(m.start(), m.end()):
                    ents.append(Entity("date", m.group(0), val, m.start(), m.end())); taken.append((m.start(), m.end()))
        for m in _REL_DATES.finditer(text):
            if free(m.start(), m.end()):
                ents.append(Entity("relative_date", m.group(0), m.group(0).lower(), m.start(), m.end())); taken.append((m.start(), m.end()))
        for typ, rx in _PATTERNS:
            for m in rx.finditer(text):
                if not free(m.start(), m.end()):
                    continue
                raw = m.group(0)
                val: object = raw
                if typ == "money":
                    num = re.search(r"\d[\d,]*(?:\.\d+)?", raw).group(0).replace(",", "")
                    cur = "USD" if re.search(r"(?i)usd|\$|dollar", raw) else "EUR" if "€" in raw else "GBP" if "£" in raw else "KES"
                    val = {"amount": float(num), "currency": cur}
                elif typ == "percentage":
                    val = float(raw.replace("%", "").strip())
                elif typ == "phone":
                    d = re.sub(r"\D", "", raw)
                    val = "+254" + d[-9:]
                elif typ == "course_code":
                    val = re.sub(r"[\s\-]", "", raw).upper()
                ents.append(Entity(typ, raw, val, m.start(), m.end())); taken.append((m.start(), m.end()))
        if self.reg_re:
            for m in self.reg_re.finditer(text):
                if free(m.start(), m.end()):
                    ents.append(Entity("registration_number", m.group(0), m.group(0), m.start(), m.end())); taken.append((m.start(), m.end()))
        low = text.lower()
        for kind, names in self.gazetteer.items():
            for name in names:
                idx = low.find(name.lower())
                while idx != -1:
                    s, e = idx, idx + len(name)
                    if free(s, e) and (s == 0 or not low[s - 1].isalnum()) and (e == len(low) or not low[e].isalnum()):
                        ents.append(Entity(kind, text[s:e], name, s, e)); taken.append((s, e))
                    idx = low.find(name.lower(), idx + 1)
        return sorted(ents, key=lambda e: e.start)


# ---------------------------------------------------------------- INT023 query classification
@dataclass
class QueryClass:
    form: str                    # factual | definition | how_to | comparison | opinion | computation | generation | yes_no | command
    source: str                  # knowledge | general | analytics | document | none
    complexity: str              # low | medium | high
    needs_grounding: bool
    time_sensitive: bool


_FORM_RULES = [
    ("definition", re.compile(r"(?i)^(what (is|are|does)|define|meaning of|what do you mean by)\b")),
    ("how_to", re.compile(r"(?i)\b(how (do|can|should|to)|steps to|procedure for|process (of|for)|guide me)\b")),
    ("comparison", re.compile(r"(?i)\b(compare|difference between|versus|\bvs\.?\b|better than|pros and cons|similarities)\b")),
    ("computation", re.compile(r"(?i)\b(calculate|compute|work out|how much (is|will)|what is \d|solve|find the (value|sum|mean|npv|irr))\b|\d+\s*[\+\-\*/\^x×÷]\s*\d+")),
    ("generation", re.compile(r"(?i)\b(write|draft|compose|generate|create|make|prepare|outline|brainstorm)\b")),
    ("opinion", re.compile(r"(?i)\b(do you think|should i|is it (good|worth)|which is best|recommend|your opinion)\b")),
    ("yes_no", re.compile(r"(?i)^(is|are|can|could|do|does|did|will|would|am|has|have|may|must)\b")),
    ("factual", re.compile(r"(?i)^(who|when|where|which|how (many|much|long|old))\b")),
]
_TIME_SENSITIVE = re.compile(r"(?i)\b(current|currently|latest|now|today|this (week|month|semester|year)|upcoming|deadline|next|new)\b")


def classify_query(text: str, intent: IntentResult | None = None, has_document: bool = False) -> QueryClass:
    t = (text or "").strip()
    intent = intent or recognize_intent(t)
    form = next((name for name, rx in _FORM_RULES if rx.search(t)), "command" if not t.endswith("?") else "factual")
    if has_document or intent.intent == "document_task":
        source = "document"
    elif intent.intent == "data_analysis":
        source = "analytics"
    elif intent.needs_institutional_knowledge:
        source = "knowledge"
    elif intent.intent in ("greeting", "farewell", "thanks", "smalltalk"):
        source = "none"
    else:
        source = "general"
    words = len(t.split())
    complexity = "high" if words > 80 or form in ("comparison",) and words > 25 else "medium" if words > 20 or form in ("computation", "generation", "how_to") else "low"
    return QueryClass(form, source, complexity, source in ("knowledge", "document"), bool(_TIME_SENSITIVE.search(t)))


# ---------------------------------------------------------------- INT024 ambiguity detection
@dataclass
class AmbiguityReport:
    ambiguous: bool
    reasons: list[str] = field(default_factory=list)
    clarifying_questions: list[str] = field(default_factory=list)
    severity: float = 0.0


_PRONOUN_START = re.compile(r"(?i)^(it|that|this|those|these|they|them|he|she|there|the same|and|also|what about|how about|why)\b")
_VAGUE_REF = re.compile(r"(?i)\b(that|the|this) (form|document|policy|course|unit|exam|office|rule|deadline|fee|process|one)\b")


def detect_ambiguity(text: str, *, has_history: bool, entities: list[Entity] | None = None, intent: IntentResult | None = None,
                     has_document: bool = False, programmes_known: int = 0) -> AmbiguityReport:
    t = (text or "").strip()
    entities = entities or []
    intent = intent or recognize_intent(t)
    rep = AmbiguityReport(False)
    words = t.split()
    if intent.intent in ("greeting", "farewell", "thanks", "smalltalk"):
        return rep
    if len(words) <= 2 and not has_history and not entities:
        rep.reasons.append("very_short_without_context")
        rep.clarifying_questions.append("Could you tell me a little more about what you need help with?")
        rep.severity += 0.7
    if _PRONOUN_START.search(t) and not has_history:
        rep.reasons.append("refers_to_missing_context")
        rep.clarifying_questions.append("What are you referring to? I don't have earlier context in this conversation.")
        rep.severity += 0.8
    if _VAGUE_REF.search(t) and not has_history and not entities and not has_document:
        rep.reasons.append("vague_reference")
        m = _VAGUE_REF.search(t)
        rep.clarifying_questions.append(f"Which {m.group(2)} do you mean? Please give its name or code.")
        rep.severity += 0.5
    if re.search(r"(?i)\b(this|the) (document|file|pdf|paper)\b", t) and not has_document:
        rep.reasons.append("document_not_provided")
        rep.clarifying_questions.append("Which document do you mean? Please upload it or select one from your library.")
        rep.severity += 0.9
    dates = [e for e in entities if e.type == "date"]
    if len(dates) > 1 and intent.intent in ("calendar_query", "exam_query"):
        rep.reasons.append("multiple_dates")
        rep.clarifying_questions.append("You mentioned more than one date - which one should I focus on?")
        rep.severity += 0.3
    if intent.confidence < 0.45 and intent.alternatives and abs(intent.confidence - intent.alternatives[0][1]) < 0.1:
        rep.reasons.append("competing_intents")
        rep.clarifying_questions.append(f"Are you asking about {intent.intent.replace('_query', '').replace('_', ' ')} or {intent.alternatives[0][0].replace('_query', '').replace('_', ' ')}?")
        rep.severity += 0.4
    if intent.intent in ("fees_query", "registration_query", "admission_query", "course_query") and programmes_known > 1 \
            and not any(e.type in ("programme", "course_code") for e in entities) and not has_history:
        rep.reasons.append("programme_unspecified")
        rep.clarifying_questions.append("Which programme or level (certificate, diploma, degree) is this for?")
        rep.severity += 0.45
    rep.severity = round(min(1.0, rep.severity), 2)
    rep.ambiguous = rep.severity >= 0.5
    return rep
