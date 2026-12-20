"""WEB009 External Source Citation - references and in-text citations for web pages in APA 7, Harvard, MLA 9, IEEE and Chicago, built on the platform's reference formatter.

Web pages are awkward sources: authors are often missing (the publishing organisation is cited instead), dates are uncertain (``n.d.`` is used and flagged), pages change (an access
date is always recorded) and some are pages of another kind (PDF reports).  Every citation carries warnings that say what is missing or uncertain, and a bibliography builder handles
ordering, year-letter disambiguation (2025a/2025b) and numbering.
"""
from __future__ import annotations

import datetime as dt
import re
from urllib.parse import urlsplit

from ..edu.references import STYLES, format_reference, in_text, norm_ref
from ..errors import ValidationError
from .common import registrable_domain

ORG_NAMES = {"mau.ac.ke": "MAU Business College", "kra.go.ke": "Kenya Revenue Authority", "helb.co.ke": "Higher Education Loans Board", "knbs.or.ke": "Kenya National Bureau of Statistics",
             "centralbank.go.ke": "Central Bank of Kenya", "worldbank.org": "World Bank", "imf.org": "International Monetary Fund", "who.int": "World Health Organization"}


def publisher_name(host: str, site_name: str = "") -> str:
    if site_name and 2 < len(site_name) < 80:
        return site_name.strip()
    reg = registrable_domain(host)
    if reg in ORG_NAMES:
        return ORG_NAMES[reg]
    stem = reg.split(".")[0].replace("-", " ")
    return stem.title() if stem else reg


def clean_title(title: str, site_name: str = "") -> str:
    t = re.sub(r"\s+", " ", title or "").strip()
    for sep in (" | ", " – ", " — ", " - "):
        if sep in t:
            head, _, tail = t.rpartition(sep)
            if site_name and (tail.lower() in site_name.lower() or site_name.lower() in tail.lower()) or (len(tail) < 28 and len(head) > 12 and tail.split()[0:1] and not tail.endswith("?")):
                t = head.strip()
                break
    return t or "Untitled web page"


ORG_WORDS = re.compile(r"(?i)\b(?:office|college|university|authority|board|commission|ministry|department|bureau|institute|institution|council|limited|ltd|inc|llc|association|bank|agency|services|team|staff|"
                       r"committee|secretariat|registry|registrar|foundation|society|company|corporation|group|organi[sz]ation|school|centre|center|union|government|republic)\b")


def page_to_ref(page: dict, accessed: str | None = None) -> tuple[dict, list[str]]:
    """``page``: url, title, authors (list of str), published_at (ISO or None), site_name, content_type.  Returns (reference dict, warnings)."""
    url = page.get("final_url") or page.get("url") or ""
    host = urlsplit(url).hostname or ""
    warnings: list[str] = []
    authors = [a for a in (page.get("authors") or []) if a and 2 < len(a) < 80 and not re.search(r"https?://|@", a)]
    publisher = publisher_name(host, page.get("site_name", ""))
    if authors:
        auth = []
        for a in authors[:6]:
            if ORG_WORDS.search(a) or len(a.split()) > 5:
                auth.append({"family": a, "given": "", "org": True})
            elif "," in a or len(a.split()) <= 5:
                auth.append(a)
            else:
                auth.append({"family": a, "given": "", "org": True})
    else:
        auth = [{"family": publisher, "given": "", "org": True}]
        warnings.append("no named author: the publishing organisation is cited as the author")
    pub = page.get("published_at")
    year = pub[:4] if pub and re.match(r"(?:19|20)\d{2}", pub) else None
    if not year:
        warnings.append("no publication date found: cited as n.d. (no date)")
    elif (page.get("date_confidence") if page.get("date_confidence") is not None else ((page.get("dates") or {}).get("published") or {}).get("confidence", 1.0)) < 0.5:
        warnings.append("the publication date is uncertain; verify it before submitting")
    acc = accessed or dt.date.today().isoformat()
    ref = {"type": "web", "title": clean_title(page.get("title") or "", page.get("site_name", "")), "authors": auth, "year": year or "n.d.", "publisher": publisher if publisher != (auth[0].get("family") if isinstance(auth[0], dict) else "") else None,
           "url": url, "accessed": acc}
    if page.get("content_type") == "application/pdf":
        ref["type"] = "report"
        ref["publisher"] = publisher
    rel = page.get("reliability")
    rel = rel.get("score") if isinstance(rel, dict) else rel
    if rel is not None and rel < 0.45:
        warnings.append("low-reliability source: consider citing a more authoritative one")
    return ref, warnings


def cite_page(page: dict, style: str = "apa7", *, accessed: str | None = None, number: int | None = None, page_hint: str | None = None) -> dict:
    if style not in STYLES:
        raise ValidationError("style must be one of " + ", ".join(STYLES))
    ref, warnings = page_to_ref(page, accessed)
    try:
        norm = norm_ref(ref)
    except ValidationError as exc:
        raise ValidationError(f"this page cannot be cited: {exc.message}")
    out = {"style": style, "reference": format_reference(norm, style, number), "in_text": in_text(norm, style, number=number, page=page_hint), "narrative": in_text(norm, style, number=number, narrative=True),
           "fields": {k: v for k, v in norm.items() if v}, "warnings": warnings, "url": norm["url"], "accessed": norm["accessed"]}
    if norm["url"]:
        out["archive_hint"] = f"https://web.archive.org/web/{(norm['accessed'] or '').replace('-', '')}/{norm['url']}"
    return out


def bibliography(pages: list[dict], style: str = "apa7", *, accessed: str | None = None) -> dict:
    """Unique sources only (same canonical URL cited once), ordered as the style requires, with year letters for same-author same-year entries."""
    if style not in STYLES:
        raise ValidationError("style must be one of " + ", ".join(STYLES))
    seen, items = set(), []
    for pg in pages:
        key = re.sub(r"^https?://(?:www\.)?", "", (pg.get("final_url") or pg.get("url") or "").lower()).rstrip("/")
        if key in seen:
            continue
        seen.add(key)
        ref, warns = page_to_ref(pg, accessed)
        items.append({"ref": ref, "warnings": warns, "page": pg})
    if style != "ieee":
        items.sort(key=lambda it: ((it["ref"]["authors"][0]["family"] if isinstance(it["ref"]["authors"][0], dict) else it["ref"]["authors"][0].split()[-1]).lower(), it["ref"]["year"], it["ref"]["title"].lower()))
        groups: dict[tuple, list] = {}
        for it in items:
            a = it["ref"]["authors"][0]
            fam = (a["family"] if isinstance(a, dict) else a.split()[-1]).lower()
            groups.setdefault((fam, it["ref"]["year"]), []).append(it)
        for (fam, yr), g in groups.items():
            if len(g) > 1 and yr != "n.d.":
                for i, it in enumerate(g):
                    it["ref"]["year"] = yr + "abcdefghijklmnopqrstuvwxyz"[i]
    entries = []
    for n, it in enumerate(items, 1):
        norm = norm_ref(it["ref"])
        entries.append({"number": n if style == "ieee" else None, "reference": format_reference(norm, style, n if style == "ieee" else None), "in_text": in_text(norm, style, number=n),
                        "url": norm["url"], "warnings": it["warnings"]})
    return {"style": style, "count": len(entries), "entries": entries, "text": "\n".join(e["reference"] for e in entries)}
