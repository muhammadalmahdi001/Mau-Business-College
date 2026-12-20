"""WEB010 Source Publication Date Extraction.

Finds when a page was *published* and when it was last *modified* from every place a date can live, weighs the evidence and says how sure it is:

  structured data (JSON-LD, ``article:published_time``, ``itemprop``, Dublin Core)  >  ``<time datetime>``  >  URL path (/2024/03/12/)  >  a "Published on ..." line in the text
  >  any date near the top of the page  >  HTTP Last-Modified  >  a copyright year.

Day/month order is ambiguous in numeric dates such as 03/04/2024.  Kenyan sources use day-first, which is the default, but the result says when the other reading was also valid.
Dates in the future, before 1990, or a modified date earlier than the published date are rejected with a note rather than silently returned.
"""
from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass, field
from email.utils import parsedate_to_datetime

MONTHS = {m: i for i, names in enumerate([
    ("january", "jan", "januari"), ("february", "feb", "februari"), ("march", "mar", "machi"), ("april", "apr", "aprili"), ("may", "mei"), ("june", "jun", "juni"),
    ("july", "jul", "julai"), ("august", "aug", "agosti"), ("september", "sep", "sept", "septemba"), ("october", "oct", "oktoba"), ("november", "nov", "novemba"),
    ("december", "dec", "desemba")], start=1) for m in names}
_MN = "|".join(sorted(MONTHS, key=len, reverse=True))
_ISO = re.compile(r"\b((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?)?\b")
_DMY_NAMED = re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?[\s,.\-]+({_MN})\.?,?[\s,.\-]+((?:19|20)\d{{2}})\b", re.I)
_MDY_NAMED = re.compile(rf"\b({_MN})\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?,?\s+((?:19|20)\d{{2}})\b", re.I)
_MY_NAMED = re.compile(rf"\b({_MN})\.?,?\s+((?:19|20)\d{{2}})\b", re.I)
_NUMERIC = re.compile(r"\b(\d{1,2})[/.](\d{1,2})[/.]((?:19|20)\d{2})\b")
_YMD_SLASH = re.compile(r"\b((?:19|20)\d{2})[/.](\d{1,2})[/.](\d{1,2})\b")
_URL_DATE = re.compile(r"/((?:19|20)\d{2})/(\d{1,2})(?:/(\d{1,2}))?(?=/|$|[-_.])")
_URL_COMPACT = re.compile(r"[/_-]((?:19|20)\d{2})(\d{2})(\d{2})(?=[/_.-]|$)")
_PUB_LABEL = re.compile(r"(?i)\b(?:published|posted|date\s+published|publication\s+date|released|issued|date|imechapishwa|tarehe)\b\s*(?:on|at|:|-|–)?\s*")
_MOD_LABEL = re.compile(r"(?i)\b(?:last\s+(?:updated|modified|revised|reviewed)|updated|modified|revised|reviewed|imesasishwa)\b\s*(?:on|at|:|-|–)?\s*")
_COPYRIGHT = re.compile(r"(?:©|&copy;|\(c\)|copyright)\s*(?:19|20)?(\d{2,4})?\s*(?:[-–]\s*)?((?:19|20)\d{2})", re.I)
_TIME_TAG = re.compile(r"<time\b[^>]*\bdatetime=[\"']([^\"']+)[\"'][^>]*>", re.I)

SOURCE_CONF = {"jsonld": 0.95, "meta-published": 0.95, "itemprop": 0.9, "dublin-core": 0.8, "time-tag": 0.72, "url-path": 0.68, "text-label": 0.7, "text-early": 0.4, "http-last-modified": 0.3, "copyright": 0.12}


@dataclass
class DateCandidate:
    date: str
    kind: str
    source: str
    confidence: float
    precision: str = "day"
    raw: str = ""
    ambiguous: bool = False
    note: str = ""

    def to_dict(self) -> dict:
        return {k: v for k, v in self.__dict__.items() if v not in ("", None) or k == "date"}


@dataclass
class DateReport:
    published: DateCandidate | None = None
    modified: DateCandidate | None = None
    candidates: list[DateCandidate] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {"published": self.published.to_dict() if self.published else None, "modified": self.modified.to_dict() if self.modified else None,
                "candidates": [c.to_dict() for c in self.candidates[:12]], "notes": self.notes}


def _valid(y: int, m: int, d: int, today: dt.date) -> dt.date | None:
    try:
        v = dt.date(y, m, d)
    except ValueError:
        return None
    return v if dt.date(1990, 1, 1) <= v <= today + dt.timedelta(days=1) else None


def parse_date(raw: str, *, today: dt.date | None = None, dayfirst: bool = True) -> tuple[str, str, bool] | None:
    """Returns (ISO string, precision 'day'|'month'|'year', ambiguous) or None.  Understands ISO 8601, RFC 2822, '12 March 2024', 'March 12, 2024', 'Machi 2024', 12/03/2024."""
    today = today or dt.date.today()
    s = (raw or "").strip()
    if not s:
        return None
    m = _ISO.search(s)
    if m:
        v = _valid(int(m.group(1)), int(m.group(2)), int(m.group(3)), today)
        if v:
            return v.isoformat(), "day", False
    m = _DMY_NAMED.search(s)
    if m:
        v = _valid(int(m.group(3)), MONTHS[m.group(2).lower()], int(m.group(1)), today)
        if v:
            return v.isoformat(), "day", False
    m = _MDY_NAMED.search(s)
    if m:
        v = _valid(int(m.group(3)), MONTHS[m.group(1).lower()], int(m.group(2)), today)
        if v:
            return v.isoformat(), "day", False
    m = _YMD_SLASH.search(s)
    if m:
        v = _valid(int(m.group(1)), int(m.group(2)), int(m.group(3)), today)
        if v:
            return v.isoformat(), "day", False
    m = _NUMERIC.search(s)
    if m:
        a, b, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        first, second = (dt.date, dt.date)
        dmy, mdy = _valid(y, b, a, today), _valid(y, a, b, today)
        ambiguous = bool(dmy and mdy and a != b)
        v = (dmy or mdy) if dayfirst else (mdy or dmy)
        if v:
            return v.isoformat(), "day", ambiguous
    try:
        d = parsedate_to_datetime(s)
        v = _valid(d.year, d.month, d.day, today)
        if v:
            return v.isoformat(), "day", False
    except (TypeError, ValueError, IndexError):
        pass
    m = _MY_NAMED.search(s)
    if m:
        v = _valid(int(m.group(2)), MONTHS[m.group(1).lower()], 1, today)
        if v:
            return v.isoformat()[:7], "month", False
    m = re.fullmatch(r"\s*((?:19|20)\d{2})\s*", s)
    if m and _valid(int(m.group(1)), 1, 1, today):
        return m.group(1), "year", False
    return None


def _add(rep: DateReport, raw: str, kind: str, source: str, today: dt.date, *, conf: float | None = None, note: str = "") -> DateCandidate | None:
    p = parse_date(raw, today=today)
    if not p:
        return None
    iso, prec, amb = p
    c = conf if conf is not None else SOURCE_CONF[source]
    if prec == "month":
        c *= 0.85
    elif prec == "year":
        c *= 0.6
    if amb:
        c *= 0.85
        note = (note + "; " if note else "") + "numeric date is ambiguous (day-first reading used)"
    cand = DateCandidate(iso, kind, source, round(c, 3), prec, raw.strip()[:80], amb, note)
    rep.candidates.append(cand)
    return cand


def extract_dates(*, html: str = "", text: str = "", url: str = "", headers: dict | None = None, meta: dict | None = None, jsonld: list[dict] | None = None,
                  today: dt.date | None = None) -> DateReport:
    today = today or dt.date.today()
    rep = DateReport()
    meta = {k.lower(): v for k, v in (meta or {}).items()}
    if html and not meta:
        meta = _meta_from_html(html)
    if html and jsonld is None:
        jsonld = _jsonld_from_html(html)
    for o in jsonld or []:
        for key, kind in (("datePublished", "published"), ("dateCreated", "published"), ("uploadDate", "published"), ("dateModified", "modified")):
            if isinstance(o.get(key), str):
                _add(rep, o[key], kind, "jsonld", today)
    for key, kind in (("article:published_time", "published"), ("og:published_time", "published"), ("published_time", "published"), ("datepublished", "published"), ("pubdate", "published"),
                      ("publishdate", "published"), ("citation_publication_date", "published"), ("citation_date", "published"), ("article:modified_time", "modified"),
                      ("og:updated_time", "modified"), ("og:modified_time", "modified"), ("datemodified", "modified"), ("last-modified", "modified"), ("modified_time", "modified")):
        if meta.get(key):
            _add(rep, meta[key], kind, "meta-published" if kind == "published" or "modified" in key else "meta-published", today)
    for k in ("dc.date", "dc.date.issued", "dc.date.created", "dcterms.issued", "dcterms.created", "dc.date.modified", "dcterms.modified"):
        if meta.get(k):
            _add(rep, meta[k], "modified" if "modif" in k else "published", "dublin-core", today)
    if html:
        for m in re.finditer(r"<[^>]+\bitemprop=[\"'](datePublished|dateModified|dateCreated)[\"'][^>]*>", html, re.I):
            tag = m.group(0)
            v = re.search(r"(?:content|datetime)=[\"']([^\"']+)[\"']", tag, re.I)
            if v:
                _add(rep, v.group(1), "modified" if "Modified" in m.group(1) else "published", "itemprop", today)
        for i, m in enumerate(_TIME_TAG.finditer(html)):
            if i >= 6:
                break
            ctx = html[max(0, m.start() - 160): m.end() + 120].lower()
            kind = "modified" if re.search(r"updated|modified|revised|imesasishwa", ctx) else "published"
            _add(rep, m.group(1), kind, "time-tag", today)
    path = re.sub(r"^https?://[^/]+", "", url or "")
    m = _URL_DATE.search(path)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3) or 1)
        if _valid(y, mo, d, today) and 1 <= mo <= 12:
            _add(rep, f"{y}-{mo:02d}-{d:02d}" if m.group(3) else f"{MONTHS_REV[mo]} {y}", "published", "url-path", today, note="date taken from the URL path")
    else:
        m = _URL_COMPACT.search(path)
        if m and _valid(int(m.group(1)), int(m.group(2)), int(m.group(3)), today):
            _add(rep, f"{m.group(1)}-{m.group(2)}-{m.group(3)}", "published", "url-path", today, note="date taken from the URL path")
    plain = re.sub(r"\s+", " ", text or (re.sub(r"(?is)<(script|style)\b.*?</\1>|<[^>]+>", " ", html) if html else ""))
    head = plain[:1500]
    for rx, kind in ((_PUB_LABEL, "published"), (_MOD_LABEL, "modified")):
        for m in rx.finditer(plain[:6000]):
            seg = plain[m.end(): m.end() + 40]
            if _add(rep, seg, kind, "text-label", today):
                break
    if not any(c.kind == "published" for c in rep.candidates):
        for rx in (_DMY_NAMED, _MDY_NAMED, _ISO, _NUMERIC):
            m = rx.search(head)
            if m:
                pd = parse_date(m.group(0), today=today)
                if pd and any(c.kind == "modified" and c.date == pd[0] for c in rep.candidates):
                    continue
                if _add(rep, m.group(0), "published", "text-early", today):
                    break
    lm = (headers or {}).get("last-modified") or (headers or {}).get("Last-Modified")
    if lm:
        _add(rep, lm, "modified", "http-last-modified", today, note="the server's Last-Modified header reflects the file, not necessarily the article")
    if not rep.candidates:
        m = _COPYRIGHT.search(plain[-1500:] + " " + plain[:300])
        if m:
            yr = m.group(2) or (("20" + m.group(1)) if m.group(1) and len(m.group(1)) == 2 else m.group(1))
            if yr and _valid(int(yr), 1, 1, today):
                _add(rep, str(yr), "published", "copyright", today, note="only a copyright year was found")
    _decide(rep, today)
    return rep


def _meta_from_html(html: str) -> dict:
    out: dict[str, str] = {}
    for m in re.finditer(r"<meta\b[^>]*>", html[:60000], re.I):
        tag = m.group(0)
        k = re.search(r"(?:property|name|itemprop|http-equiv)=[\"']([^\"']+)[\"']", tag, re.I)
        v = re.search(r"content=[\"']([^\"']*)[\"']", tag, re.I)
        if k and v and k.group(1).lower() not in out:
            out[k.group(1).lower()] = v.group(1)
    return out


def _jsonld_from_html(html: str) -> list[dict]:
    import json
    out: list[dict] = []
    for m in re.finditer(r"<script[^>]+ld\+json[^>]*>(.*?)</script>", html, re.I | re.S):
        try:
            d = json.loads(m.group(1))
        except ValueError:
            continue
        for o in (d if isinstance(d, list) else d.get("@graph", [d]) if isinstance(d, dict) else []):
            if isinstance(o, dict):
                out.append(o)
    return out


MONTHS_REV = {1: "January", 2: "February", 3: "March", 4: "April", 5: "May", 6: "June", 7: "July", 8: "August", 9: "September", 10: "October", 11: "November", 12: "December"}


def _decide(rep: DateReport, today: dt.date) -> None:
    pubs = sorted((c for c in rep.candidates if c.kind == "published"), key=lambda c: (-c.confidence, c.date))
    mods = sorted((c for c in rep.candidates if c.kind == "modified"), key=lambda c: (-c.confidence, c.date), reverse=False)
    if pubs:
        rep.published = pubs[0]
        if len(pubs) > 1:
            a, b = pubs[0], pubs[1]
            try:
                gap = abs((dt.date.fromisoformat(_full(a.date)) - dt.date.fromisoformat(_full(b.date))).days)
            except ValueError:
                gap = 0
            if gap > 30 and b.confidence >= 0.6 * a.confidence and a.source != b.source:
                rep.notes.append(f"sources disagree about the publication date ({a.date} from {a.source} vs {b.date} from {b.source}); the more reliable source was used")
                rep.published = DateCandidate(a.date, a.kind, a.source, round(a.confidence * 0.8, 3), a.precision, a.raw, a.ambiguous, a.note)
    if mods:
        best = max(mods, key=lambda c: (c.confidence, c.date))
        if rep.published and _full(best.date) < _full(rep.published.date):
            rep.notes.append("a modified date earlier than the publication date was ignored")
        else:
            rep.modified = best
    if rep.published is None and rep.modified is not None:
        m = rep.modified
        rep.published = DateCandidate(m.date, "published", m.source, round(min(m.confidence, 0.25), 3), m.precision, m.raw, m.ambiguous, "no publication date found; the last-modified date is a lower bound only")
        rep.notes.append("only a modification date was found; the page may be older than it suggests")
    if rep.published is None:
        rep.notes.append("no date could be found on this page")


def _full(d: str) -> str:
    return d + "-01-01"[len(d) - 4:] if len(d) in (4, 7) else d


def age_days(date_iso: str | None, today: dt.date | None = None) -> int | None:
    if not date_iso:
        return None
    today = today or dt.date.today()
    try:
        return (today - dt.date.fromisoformat(_full(date_iso))).days
    except ValueError:
        return None
