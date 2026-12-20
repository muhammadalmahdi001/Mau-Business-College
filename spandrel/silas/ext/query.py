"""WEB014 Search Query Optimization.

Turns what a person typed into queries a search engine answers well, and removes what must never leave the college:

  * privacy scrub - e-mail addresses, phone numbers, KRA PINs, national IDs, student registration numbers and URLs are removed before a query goes to an external provider;
  * conversational filler is stripped ("please can you find me ...") and question words become keywords;
  * college/Kenya abbreviations are expanded (KRA, HELB, KNEC, TVET, CUE, SACCO, ...) so both forms are searched;
  * intent signals (needs recent information, wants a PDF/form, names a site, Kenya-specific, wants a definition) become operators and provider filters;
  * a small set of variants (focused, exact-phrase, site-restricted, broadened) is produced so that multi-source research can search from several angles.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..res.sources import sanitise_query
from .common import STOPWORDS, tokens

FILLER = re.compile(r"(?i)^(?:(?:please|kindly|hey|hi|hello|ok|okay)[,\s]+)*(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:help\s+me\s+)?(?:to\s+)?(?:find|search|look\s+up|look\s+for|tell\s+me|show\s+me|get\s+me|give\s+me)\s+(?:for\s+|about\s+|me\s+)?|"
                    r"^(?:please\s+)?(?:find|search\s+for|look\s+up|look\s+for|tell\s+me\s+about|tell\s+me|show\s+me|i\s+(?:want|need)\s+(?:to\s+know\s+)?(?:about\s+)?|i'?m\s+looking\s+for)\s+(?:for\s+|about\s+|me\s+)?")
QUESTION_LEAD = re.compile(r"(?i)^(?:what|which|who|whom|when|where|why|how)\s+(?:is|are|was|were|do|does|did|can|could|should|many|much|long|old)?\s*(?:the\s+|a\s+|an\s+)?")
ABBREVIATIONS = {
    "kra": "Kenya Revenue Authority", "helb": "Higher Education Loans Board", "knec": "Kenya National Examinations Council", "cue": "Commission for University Education", "tvet": "technical and vocational education and training",
    "tvetA": "TVET Authority", "kuccps": "Kenya Universities and Colleges Central Placement Service", "knbs": "Kenya National Bureau of Statistics", "cbk": "Central Bank of Kenya", "nssf": "National Social Security Fund",
    "nhif": "National Hospital Insurance Fund", "sha": "Social Health Authority", "sacco": "savings and credit cooperative", "msme": "micro, small and medium enterprises", "sme": "small and medium enterprises",
    "ifrs": "International Financial Reporting Standards", "icpak": "Institute of Certified Public Accountants of Kenya", "cpa": "Certified Public Accountant", "kasneb": "Kenya Accountants and Secretaries National Examinations Board",
    "gdp": "gross domestic product", "vat": "value added tax", "paye": "pay as you earn", "kes": "Kenya shillings", "ict": "information and communication technology", "hr": "human resources", "m-pesa": "mobile money Kenya",
}
RECENT = re.compile(r"(?i)\b(?:latest|current|currently|new(?:est)?|recent(?:ly)?|today|this\s+(?:year|month|week|term|semester)|now|up[\s-]to[\s-]date|202\d|deadline|upcoming|announce(?:d|ment)s?|news)\b")
DOCUMENT = re.compile(r"(?i)\b(?:pdf|form|template|handbook|guidelines?|policy|report|gazette|act|regulations?|syllabus|curriculum|fee\s+structure|application\s+form|circular)\b")
KENYA = re.compile(r"(?i)\b(?:kenya|kenyan|nairobi|mombasa|kisumu|nakuru|thika|eldoret|county|kra|helb|knec|kuccps|nssf|nhif|m-?pesa|sacco|kes|ksh)\b")
DEFINE = re.compile(r"(?i)^(?:define|definition\s+of|meaning\s+of|what\s+(?:is|are)\s+(?:a|an|the)?\s*)")
SITE_RE = re.compile(r"(?i)\b(?:on|from|at|in)\s+((?:[a-z0-9-]+\.)+(?:ke|com|org|net|edu|gov|int|ac\.ke|co\.ke|go\.ke))\b")
YEAR_RE = re.compile(r"\b(20\d{2})\b")


@dataclass
class OptimizedQuery:
    original: str
    primary: str
    sent: str
    variants: list[dict] = field(default_factory=list)
    filters: dict = field(default_factory=dict)
    removed: list[str] = field(default_factory=list)
    expansions: list[str] = field(default_factory=list)
    signals: dict = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return dict(self.__dict__)


def privacy_scrub(q: str) -> tuple[str, list[str]]:
    removed = []
    out = sanitise_query(q)
    extra = [(r"\b[A-Z]{1,3}\d{2}/\d{3,6}/\d{2,4}\b", "registration number"), (r"(?i)\b(?:student|reg(?:istration)?)\s*(?:no|number|#)\.?\s*[:\-]?\s*[A-Z0-9/\-]{5,}", "student number"),
             (r"\b\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\b", "card number"), (r"(?i)\b(?:password|passcode|pin)\s*(?:is|:|=)\s*\S+", "credential")]
    for rx, label in extra:
        if re.search(rx, out):
            out = re.sub(rx, " ", out)
            removed.append(label)
    if out.strip() != q.strip():
        for key, label in (("@", "e-mail address"), ("http", "URL")):
            if key in q and key not in out:
                removed.append(label)
        if re.search(r"(?<!\d)(?:\+?254|0)[17]\d{8}(?!\d)", q):
            removed.append("phone number")
        if re.search(r"(?i)\b[AP]\d{9}[A-Z]\b", q):
            removed.append("KRA PIN")
    out = re.sub(r"\s+([,;:])", r"\1", re.sub(r"\s+", " ", out)).strip(" ,;:")
    out = re.sub(r"(?:^|\s)[,;:]+(?=\s|$)", " ", out)
    return re.sub(r"\s+", " ", out).strip(), sorted(set(removed))


def expand_abbreviations(q: str) -> tuple[str, list[str]]:
    exp = []
    for tok in re.findall(r"[A-Za-z][A-Za-z\-]{1,10}", q):
        full = ABBREVIATIONS.get(tok.lower())
        if full and full.lower() not in q.lower() and tok.isupper() | (tok.lower() in ("helb", "kra", "knec", "sacco")):
            exp.append(f"{tok.upper()} = {full}")
    return q, exp


def optimize(query: str, *, max_len: int = 200, language: str | None = None) -> OptimizedQuery:
    if not query or not query.strip():
        from ..errors import ValidationError
        raise ValidationError("a search query is required")
    scrubbed, removed = privacy_scrub(query)
    notes = []
    if removed:
        notes.append("removed before searching: " + ", ".join(removed))
    q = FILLER.sub("", scrubbed.strip().rstrip("?!. "))
    signals = {"recent": bool(RECENT.search(q)), "document": bool(DOCUMENT.search(q)), "kenya": bool(KENYA.search(q)), "definition": bool(DEFINE.match(q)), "question": bool(QUESTION_LEAD.match(q))}
    core = DEFINE.sub("", q).strip() if signals["definition"] else QUESTION_LEAD.sub("", q).strip() if signals["question"] else q
    words = re.findall(r"\S+", core)
    kept, quoted = [], re.findall(r'"([^"]{3,80})"', core)
    for w in words:
        lw = re.sub(r"^\W+|\W+$", "", w.lower())
        if lw in STOPWORDS and w[0].islower() and len(words) > 4 and lw not in ("not", "no", "and", "or"):
            continue
        kept.append(w)
    focused = " ".join(kept)[:max_len].strip() or core[:max_len]
    _, expansions = expand_abbreviations(focused)
    site = SITE_RE.search(focused)
    filters: dict = {}
    if site:
        filters["site"] = site.group(1).lower()
        focused = re.sub(SITE_RE, "", focused).strip()
    if signals["recent"]:
        filters["freshness"] = "m" if re.search(r"(?i)\b(?:today|this\s+week|news|announce)", q) else "y"
    if signals["kenya"] and not site:
        filters["country"] = "KE"
    if language:
        filters["language"] = language
    primary = focused
    if signals["document"] and not re.search(r"(?i)\bpdf\b", primary):
        filters["filetype_hint"] = "pdf"
    sent = (f"site:{filters['site']} " if filters.get("site") else "") + primary
    variants = [{"label": "focused", "query": sent}]
    kt = [t for t in tokens(primary) if not t.isdigit() or len(t) == 4]
    if len(kt) >= 3 and not quoted:
        variants.append({"label": "exact-phrase", "query": '"' + " ".join(kt[:6]) + '"'})
    for ab in expansions[:2]:
        short, full = ab.split(" = ")
        if re.search(rf"\b{re.escape(short)}\b", primary, re.I):
            variants.append({"label": "expanded", "query": re.sub(rf"\b{re.escape(short)}\b", full, primary, count=1, flags=re.I)})
    if signals["document"]:
        variants.append({"label": "document", "query": primary + " filetype:pdf"})
    if len(kt) > 3:
        variants.append({"label": "broad", "query": " ".join(sorted(kt, key=len, reverse=True)[:3])})
    if signals["kenya"] and not re.search(r"(?i)kenya", primary):
        variants.append({"label": "kenya", "query": primary + " Kenya"})
    seen, uniq = set(), []
    for v in variants:
        k = v["query"].lower()
        if k not in seen:
            seen.add(k)
            uniq.append(v)
    if primary.lower() != query.strip().lower():
        notes.append("query rewritten for search")
    if signals["recent"]:
        notes.append("recent information requested: results are limited to the last year/month and checked for freshness")
    return OptimizedQuery(query.strip(), primary, sent, uniq[:6], filters, removed, expansions, signals, notes)


def to_search_text(oq: OptimizedQuery) -> str:
    """Query text for providers that only take free text: operators (site:) are folded in; filters are passed separately to providers that support them."""
    return oq.sent
