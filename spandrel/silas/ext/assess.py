"""WEB011 Information Freshness Assessment, WEB012 External Source Reliability Assessment, WEB013 Research Source Comparison.

All three are rule-based and explain themselves: every score comes with the factors that produced it.  Reliability is an *indicator for a reviewer* built from observable signals
(kind of domain, named author, date, sourcing, tone, technical hygiene).  It is not a verdict on any organisation and it cannot detect a well-written falsehood on a respectable
domain - which is why WEB020 (verification) and WEB013 (comparison) look at what sources actually *say*.
"""
from __future__ import annotations

import datetime as dt
import math
import re
from collections import Counter
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from ..res.sources import PROMO, SENSATIONAL
from .common import clamp, registrable_domain, split_sentences, tokens
from .dates import age_days

# --------------------------------------------------------------------------- domain priors
GOV_RX = re.compile(r"(?:^|\.)(?:go\.ke|gov|gov\.[a-z]{2}|go\.tz|go\.ug|gov\.uk|gov\.za)$")
ACAD_RX = re.compile(r"(?:^|\.)(?:ac\.ke|edu|edu\.[a-z]{2}|ac\.uk|ac\.za|ac\.tz|ac\.ug|ac\.rw)$")
INTL = ("un.org", "worldbank.org", "imf.org", "oecd.org", "ilo.org", "who.int", "unesco.org", "wto.org", "afdb.org", "africa-union.org", "eac.int")
NEWS = ("nation.africa", "standardmedia.co.ke", "businessdailyafrica.com", "the-star.co.ke", "citizen.digital", "bbc.com", "bbc.co.uk", "reuters.com", "theguardian.com", "aljazeera.com", "apnews.com", "ft.com")
SOCIAL = ("facebook.com", "x.com", "twitter.com", "instagram.com", "tiktok.com", "youtube.com", "reddit.com", "quora.com", "medium.com", "blogspot.com", "wordpress.com", "substack.com", "linkedin.com",
          "pinterest.com", "telegram.org", "t.me", "whatsapp.com", "tumblr.com", "wixsite.com", "weebly.com")
REFERENCE = ("wikipedia.org", "britannica.com", "investopedia.com")
LOW_TLDS = (".xyz", ".top", ".click", ".biz", ".info", ".loan", ".work", ".gq", ".tk", ".ml", ".cf", ".ga", ".buzz", ".rest", ".icu", ".monster")


def domain_profile(host: str, overrides: dict | None = None) -> dict:
    """Prior trust for a host by *kind of site*.  ``overrides`` ({pattern: score 0-1}, set by an administrator) take precedence: e.g. a college's partner bank or regulator."""
    host = host.lower().rstrip(".")
    reg = registrable_domain(host)
    for pat, val in (overrides or {}).items():
        pt = pat.lower().lstrip("*.")
        if host == pt or host.endswith("." + pt):
            return {"class": "administrator-set", "prior": clamp(float(val)), "domain": reg, "reasons": [f"trust level set by the college for {pat}"]}
    if re.fullmatch(r"[\d.]+|\[?[0-9a-f:]+\]?", host):
        return {"class": "ip-address", "prior": 0.1, "domain": host, "reasons": ["address is a bare IP, not a named organisation"]}
    if GOV_RX.search(host):
        return {"class": "government", "prior": 0.9, "domain": reg, "reasons": ["government domain"]}
    if ACAD_RX.search(host):
        return {"class": "academic", "prior": 0.85, "domain": reg, "reasons": ["academic institution domain"]}
    if any(host == d or host.endswith("." + d) for d in INTL):
        return {"class": "international-organisation", "prior": 0.88, "domain": reg, "reasons": ["international organisation"]}
    if any(host == d or host.endswith("." + d) for d in NEWS):
        return {"class": "news", "prior": 0.65, "domain": reg, "reasons": ["established news organisation (reports, not primary records)"]}
    if any(host == d or host.endswith("." + d) for d in REFERENCE):
        return {"class": "reference", "prior": 0.6, "domain": reg, "reasons": ["general reference site (check its sources)"]}
    if any(host == d or host.endswith("." + d) for d in SOCIAL):
        return {"class": "social-or-user-generated", "prior": 0.3, "domain": reg, "reasons": ["user-generated platform: anyone can publish"]}
    if host.endswith(LOW_TLDS):
        return {"class": "low-reputation-tld", "prior": 0.25, "domain": reg, "reasons": ["top-level domain frequently used for spam"]}
    if host.startswith("xn--") or ".xn--" in host:
        return {"class": "internationalised-domain", "prior": 0.35, "domain": reg, "reasons": ["punycode host: check for look-alike spelling"]}
    if host.endswith((".or.ke", ".org", ".ngo", ".ne.ke")):
        return {"class": "organisation", "prior": 0.6, "domain": reg, "reasons": ["organisation domain"]}
    if host.endswith((".co.ke", ".com", ".net", ".co", ".io", ".biz.ke", ".co.uk", ".co.za")):
        return {"class": "commercial", "prior": 0.5, "domain": reg, "reasons": ["commercial domain"]}
    return {"class": "unclassified", "prior": 0.45, "domain": reg, "reasons": ["domain type not recognised"]}


# --------------------------------------------------------------------------- freshness (WEB011)
VOLATILITY = [
    ("very_high", 30, r"\b(?:news|today|breaking|announce\w*|exchange\s+rate|share\s+price|stock|forex|deadline|intake\s+(?:date|opens?)|closing\s+date|results?\s+released|strike|election|inflation\s+rate|interest\s+rate|cbr)\b"),
    ("high", 200, r"\b(?:fees?|tuition|cost|price|salary|tax\s+rate|paye|vat|nssf|nhif|sha|helb|loan\s+limit|bursar\w*|scholarship|requirements?|admission|timetable|calendar|regulations?|amendment|finance\s+act|policy|policies|minimum\s+wage|licen[cs]e)\b"),
    ("medium", 730, r"\b(?:guidelines?|procedure|process|how\s+to|programme|curriculum|syllabus|statistics|survey|report|market|trends?|software|platform|app|technology|framework|standard|ifrs)\b"),
    ("low", 3000, r"\b(?:theory|concept|definition|history|principle|formula|equation|accounting\s+equation|economics|mathematics|law\s+of|model|method(?:ology)?|textbook|introduction\s+to)\b"),
]
VERDICTS = ((0.7, "current"), (0.4, "acceptable"), (0.15, "stale"), (0.0, "outdated"))


def classify_volatility(text: str) -> tuple[str, int, list[str]]:
    hits = []
    for name, half, rx in VOLATILITY:
        m = re.findall(rx, (text or "").lower())
        if m:
            hits.append((name, half, sorted(set(m))[:4]))
    if not hits:
        return "medium", 730, []
    name, half, words = hits[0]                       # the most volatile cue wins: one deadline makes the whole answer perishable
    return name, half, words


def assess_freshness(published: str | None, modified: str | None = None, *, topic: str = "", query: str = "", text: str = "", today: dt.date | None = None,
                     date_confidence: float | None = None) -> dict:
    today = today or dt.date.today()
    vol, half, cues = classify_volatility(f"{query} {topic}")
    if not cues and text:
        vol, half, cues = classify_volatility(text[:1500])
    age_p, age_m = age_days(published, today), age_days(modified, today)
    ref_age = min([a for a in (age_p, age_m) if a is not None], default=None)
    notes: list[str] = []
    if ref_age is None:
        return {"score": 0.35, "verdict": "unknown", "age_days": None, "volatility": vol, "half_life_days": half, "cues": cues, "notes": ["no date available: freshness cannot be judged"],
                "action": "Treat as unverified for time-sensitive facts; confirm with the official source." if vol in ("very_high", "high") else "Acceptable for stable background topics if the content is otherwise reliable."}
    score = 0.5 ** (max(0, ref_age) / half)
    if date_confidence is not None and date_confidence < 0.4:
        score = 0.5 * score + 0.5 * 0.35
        notes.append("the date is a weak guess, so the freshness score is pulled toward 'unknown'")
    qy = [int(y) for y in re.findall(r"\b(20\d{2})\b", query or "")]
    if qy and published:
        py = int(published[:4])
        if py < max(qy):
            score *= 0.6
            notes.append(f"you asked about {max(qy)} but the page was published in {py}")
    years_in_text = [int(y) for y in re.findall(r"\b(20[12]\d)\b", text or "") if int(y) <= today.year + 1]
    if published and years_in_text and max(years_in_text) > int(published[:4]) + 1:
        notes.append(f"the text mentions {max(years_in_text)}, later than its publication date: the date may be wrong or the page was edited")
    if age_m is not None and age_p is not None and age_m < age_p - 30:
        notes.append(f"updated {age_m} days ago (published {age_p} days ago)")
    score = round(clamp(score), 3)
    verdict = next(v for thr, v in VERDICTS if score >= thr)
    action = {"current": "Fresh enough for this kind of information.", "acceptable": "Usable, but check anything with dates, amounts or rules against the official source.",
              "stale": "Likely out of date for this topic: find a newer source or confirm directly with the institution.", "outdated": "Do not rely on this for current facts; use it only as history."}[verdict]
    return {"score": score, "verdict": verdict, "age_days": ref_age, "published_age_days": age_p, "modified_age_days": age_m, "volatility": vol, "half_life_days": half, "cues": cues, "notes": notes, "action": action}


# --------------------------------------------------------------------------- reliability (WEB012)
@dataclass
class Factor:
    name: str
    effect: float
    detail: str

    def to_dict(self) -> dict:
        return {"factor": self.name, "effect": round(self.effect, 3), "detail": self.detail}


def assess_reliability(*, url: str, text: str = "", title: str = "", authors: list[str] | None = None, published: str | None = None, links: list[dict] | None = None,
                       security_level: str = "none", redirects: int = 0, overrides: dict | None = None, content_type: str = "text/html", has_contact: bool | None = None) -> dict:
    host = urlsplit(url).hostname or ""
    prof = domain_profile(host, overrides)
    factors = [Factor("domain", (prof["prior"] - 0.5) * 0.7, f"{prof['class']}: {'; '.join(prof['reasons'])}")]
    wc = len(re.findall(r"\w+", text))
    low = (text or "").lower()
    if authors:
        factors.append(Factor("named_author", 0.08, f"author named ({authors[0]})"))
    elif prof["class"] not in ("government", "academic", "international-organisation", "administrator-set"):
        factors.append(Factor("no_author", -0.06, "no named author"))
    if published:
        factors.append(Factor("dated", 0.05, "publication date available"))
    else:
        factors.append(Factor("undated", -0.07, "no publication date"))
    links = links or []
    own = registrable_domain(host)
    ext = [l for l in links if registrable_domain(urlsplit(l["url"]).hostname or "") not in ("", own)]
    auth_links = [l for l in ext if domain_profile(urlsplit(l["url"]).hostname or "")["prior"] >= 0.8]
    if auth_links:
        factors.append(Factor("cites_authorities", min(0.12, 0.04 * len(auth_links)), f"links to {len(auth_links)} government/academic/international source(s)"))
    elif wc > 400 and not ext:
        factors.append(Factor("no_sources", -0.05, "long text with no outbound references"))
    if re.search(r"(?i)\b(?:references|bibliography|sources|footnotes|according to|et al\.|\(\d{4}\))", text or ""):
        factors.append(Factor("cites_sources_in_text", 0.05, "refers to its sources in the text"))
    sens = sum(1 for w in SENSATIONAL if w in low)
    promo = sum(1 for w in PROMO if w in low)
    if sens:
        factors.append(Factor("sensational_tone", -min(0.2, 0.07 * sens), f"{sens} sensational phrase(s)"))
    if promo >= 2:
        factors.append(Factor("promotional", -min(0.15, 0.04 * promo), f"{promo} promotional phrases"))
    caps = sum(1 for w in re.findall(r"\b[A-Z]{4,}\b", text or "")) / max(1, wc)
    if caps > 0.03 or (text or "").count("!") / max(1, wc) > 0.01:
        factors.append(Factor("shouting", -0.06, "heavy use of capitals or exclamation marks"))
    if title and re.search(r"(?i)\b(?:you won't believe|number \d+ will|what happens next|this one trick|hate him)\b", title):
        factors.append(Factor("clickbait_title", -0.12, "clickbait-style headline"))
    if wc < 120 and content_type.startswith("text/html"):
        factors.append(Factor("thin_content", -0.07, f"only {wc} words"))
    elif wc > 600:
        factors.append(Factor("substantial", 0.03, f"{wc} words"))
    if has_contact is None:
        has_contact = bool(re.search(r"(?i)\b(?:contact us|about us|our address|p\.?o\.? box|@[\w-]+\.[a-z.]{2,})", text or "")) or any(re.search(r"(?i)contact|about", l.get("text", "")) for l in links)
    if has_contact:
        factors.append(Factor("identifiable_publisher", 0.03, "contact/about information present"))
    if not url.startswith("https://"):
        factors.append(Factor("no_https", -0.08, "page is not served over HTTPS"))
    if redirects >= 3:
        factors.append(Factor("many_redirects", -0.05, f"{redirects} redirects"))
    if security_level in ("medium", "high"):
        factors.append(Factor("security_findings", -0.25 if security_level == "high" else -0.1, f"content security scan: {security_level} risk"))
    score = round(clamp(0.5 + sum(f.effect for f in factors)), 3)
    grade = "A" if score >= 0.8 else "B" if score >= 0.65 else "C" if score >= 0.45 else "D"
    cautions = []
    if prof["class"] in ("social-or-user-generated", "low-reputation-tld", "ip-address", "internationalised-domain"):
        cautions.append("Anyone can publish here; use it only as a lead and confirm with an official or academic source.")
    if prof["class"] == "news":
        cautions.append("News reports are secondary: check the primary document (the law, the notice, the dataset) where one exists.")
    if prof["class"] == "commercial":
        cautions.append("Commercial sites may have a stake in the subject; compare with an independent source.")
    if not published:
        cautions.append("No date: do not use for fees, deadlines, rules or prices without confirmation.")
    return {"score": score, "grade": grade, "domain_class": prof["class"], "domain": prof["domain"], "factors": [f.to_dict() for f in factors], "cautions": cautions,
            "basis": "indicator built from observable signals; it does not verify the claims made on the page"}


# --------------------------------------------------------------------------- comparison (WEB013)
NUM = re.compile(r"(?P<cur>KES|Ksh\.?|KSh\.?|USD|US\$|\$|€|£)?\s?(?P<num>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(?P<unit>%|percent|per\s?cent|million|billion|thousand|m\b|bn\b|k\b|days?|weeks?|months?|years?|terms?|credits?|units?|hours?)?", re.I)
DATE_RX = re.compile(r"\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+20\d{2})?|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?,?(?:\s+20\d{2})?)\b", re.I)
SCALE = {"million": 1e6, "m": 1e6, "billion": 1e9, "bn": 1e9, "thousand": 1e3, "k": 1e3}


@dataclass
class Fact:
    key: frozenset
    value: float | str
    unit: str
    sentence: str
    source: int
    kind: str = "number"

    def to_dict(self) -> dict:
        return {"value": self.value, "unit": self.unit, "sentence": self.sentence[:240], "source": self.source}


def _norm_unit(cur: str | None, unit: str | None) -> str:
    c = (cur or "").upper().replace(".", "").replace("KSH", "KES").replace("US$", "USD").replace("$", "USD")
    u = (unit or "").lower().replace("per cent", "percent").replace(" ", "")
    if u in SCALE:
        u = ""
    u = {"percent": "%", "day": "days", "week": "weeks", "month": "months", "year": "years", "term": "terms", "credit": "credits", "unit": "units", "hour": "hours"}.get(u, u)
    return (c + " " + u).strip()


def extract_facts(text: str, source: int) -> list[Fact]:
    facts: list[Fact] = []
    for sent in split_sentences(text, 20)[:400]:
        for m in NUM.finditer(sent):
            raw = m.group("num")
            val = float(raw.replace(",", ""))
            if re.fullmatch(r"(?:19|20)\d{2}", raw) and not m.group("unit") and not m.group("cur"):
                continue
            unit_raw = (m.group("unit") or "").lower().replace(" ", "")
            val *= SCALE.get(unit_raw, 1)
            unit = _norm_unit(m.group("cur"), m.group("unit"))
            if not unit and val < 10 and "." not in raw:
                continue
            before = tokens(sent[:m.start()])[-6:] + tokens(sent[m.end():m.end() + 40])[:2]
            key = frozenset(t for t in before if not t.isdigit())
            if len(key) >= 2:
                facts.append(Fact(key, val, unit, sent, source))
        for m in DATE_RX.finditer(sent):
            key = frozenset(tokens(sent[:m.start()])[-6:] + tokens(sent[m.end():m.end() + 50])[:3])
            if len(key) >= 1:
                facts.append(Fact(key, re.sub(r"(?<=\d)(st|nd|rd|th)", "", m.group(0).lower()), "date", sent, source, "date"))
    return facts


def _cos(a: Counter, b: Counter) -> float:
    num = sum(a[t] * b[t] for t in a.keys() & b.keys())
    den = math.sqrt(sum(v * v for v in a.values())) * math.sqrt(sum(v * v for v in b.values()))
    return num / den if den else 0.0


def compare_sources(sources: list[dict], *, tolerance: float = 0.01) -> dict:
    """``sources``: dicts with url, title, text and optionally reliability (0-1), freshness (0-1), published_at.  Finds where sources agree, where they conflict on a figure or date,
    and what only one of them covers."""
    n = len(sources)
    tf = [Counter(tokens(s.get("text", ""))) for s in sources]
    sim = [[round(_cos(tf[i], tf[j]), 3) if i != j else 1.0 for j in range(n)] for i in range(n)]
    facts = [f for i, s in enumerate(sources) for f in extract_facts(s.get("text", ""), i)]
    agreements, conflicts = [], []
    used: set[int] = set()
    for i, f in enumerate(facts):
        if i in used:
            continue
        group = [f]
        for j in range(i + 1, len(facts)):
            g = facts[j]
            if j in used or g.source == f.source or g.unit != f.unit or g.kind != f.kind:
                continue
            if len(f.key & g.key) / max(1, len(f.key | g.key)) >= 0.45 and len(f.key & g.key) >= (1 if f.kind == 'date' else 2) and all(g.source != x.source for x in group):
                group.append(g)
                used.add(j)
        if len(group) < 2:
            continue
        used.add(i)
        vals = [x.value for x in group]
        if f.kind == "date":
            same = len(set(vals)) == 1
        else:
            lo, hi = min(vals), max(vals)
            same = (hi - lo) <= tolerance * max(abs(hi), 1e-9)
        entry = {"topic": " ".join(sorted(f.key))[:80], "unit": f.unit, "kind": f.kind, "values": [{"source": x.source, "url": sources[x.source].get("url"), "value": x.value, "sentence": x.sentence[:220]} for x in group]}
        (agreements if same else conflicts).append(entry)
    topics = [set(w for w, _ in tf[i].most_common(40)) for i in range(n)]
    unique = []
    for i in range(n):
        others = set().union(*(topics[j] for j in range(n) if j != i)) if n > 1 else set()
        only = [w for w, c in tf[i].most_common(60) if w not in others and c >= 2 and len(w) > 3][:8]
        unique.append({"source": i, "url": sources[i].get("url"), "only_here": only})
    scored = []
    for i, s in enumerate(sources):
        scored.append((round(0.6 * float(s.get("reliability", 0.5)) + 0.4 * float(s.get("freshness", 0.5)), 3), i))
    scored.sort(reverse=True)
    pair_sims = [sim[i][j] for i in range(n) for j in range(i + 1, n)]
    total = len(agreements) + len(conflicts)
    return {"sources": [{"index": i, "url": s.get("url"), "title": s.get("title"), "published_at": s.get("published_at"), "reliability": s.get("reliability"), "freshness": s.get("freshness")} for i, s in enumerate(sources)],
            "similarity": sim, "mean_similarity": round(sum(pair_sims) / len(pair_sims), 3) if pair_sims else None, "agreements": agreements, "conflicts": conflicts,
            "agreement_ratio": round(len(agreements) / total, 3) if total else None, "unique_coverage": unique,
            "ranking": [{"source": i, "score": sc, "url": sources[i].get("url")} for sc, i in scored], "preferred": sources[scored[0][1]].get("url") if scored else None,
            "summary": _summary(n, agreements, conflicts), "caution": "Agreement between sources can come from copying; conflicts can come from different dates or definitions. Check dates and the primary document."}


def _summary(n: int, agree: list, conflicts: list) -> str:
    if n < 2:
        return "Only one source: nothing to compare against."
    if not agree and not conflicts:
        return "The sources share no comparable figures or dates, so they can only be compared on coverage."
    s = f"{len(agree)} matching and {len(conflicts)} conflicting figure/date comparison(s) across {n} sources."
    if conflicts:
        c = conflicts[0]
        s += f" Example conflict ({c['topic']}): " + " vs ".join(str(v["value"]) for v in c["values"]) + "."
    return s
