"""EDU030 Academic Reference Assistance.

Deterministic reference tooling (no model needed, so output is exact and reproducible):
  * formatters for APA 7, Harvard, MLA 9, IEEE and Chicago (bibliography) for books, journal articles, chapters, reports, theses and web pages;
  * in-text citation generation per style;
  * a parser that turns a pasted reference string into structured fields with a confidence and the list of fields it could not find;
  * a bibliography consistency checker: citations without references, references never cited, year mismatches, ordering, duplicates, missing fields, DOI syntax;
  * personal reference collections (per learner) with export.
A model is used only as an optional fallback to parse messy strings, and its output is re-validated before use.
"""
from __future__ import annotations
import json
import re
import urllib.error
import urllib.request
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from .common import EduLLM

STYLES = ("apa7", "harvard", "mla9", "ieee", "chicago")
TYPES = ("book", "journal", "chapter", "report", "thesis", "web")
DOI_RE = re.compile(r"^10\.\d{4,9}/[-._;()/:A-Za-z0-9<>]+$")
REQUIRED = {"book": ["authors", "year", "title", "publisher"], "journal": ["authors", "year", "title", "container", "pages"], "chapter": ["authors", "year", "title", "container", "publisher"],
            "report": ["year", "title", "publisher"], "thesis": ["authors", "year", "title", "publisher"], "web": ["title", "url"]}
PARSE_SCHEMA = {"type": "object", "required": ["type", "title"], "properties": {"type": {"type": "string", "enum": list(TYPES)}, "authors": {"type": "array", "items": {"type": "object", "properties": {
    "family": {"type": "string"}, "given": {"type": "string"}}}}, "year": {"type": "string"}, "title": {"type": "string"}, "container": {"type": "string"}, "publisher": {"type": "string"}, "place": {"type": "string"},
    "volume": {"type": "string"}, "issue": {"type": "string"}, "pages": {"type": "string"}, "doi": {"type": "string"}, "url": {"type": "string"}, "edition": {"type": "string"}}}


def norm_ref(d: dict) -> dict:
    """Validates and normalises a reference dict."""
    t = d.get("type", "book")
    if t not in TYPES:
        raise ValidationError(f"type must be one of {', '.join(TYPES)}")
    authors = []
    for a in d.get("authors") or []:
        if isinstance(a, str):
            fam, _, giv = (a.partition(",") if "," in a else (a.split()[-1], "", " ".join(a.split()[:-1])))
            a = {"family": fam.strip(), "given": giv.strip()}
        if not a.get("family"):
            raise ValidationError("every author needs a family name (or use an organisation name as family)")
        authors.append({"family": a["family"].strip(), "given": (a.get("given") or "").strip(), "org": bool(a.get("org"))})
    out = {k: (str(d[k]).strip() if d.get(k) not in (None, "") else None) for k in ("year", "title", "container", "publisher", "place", "volume", "issue", "pages", "doi", "url", "accessed", "edition", "note")}
    out.update({"type": t, "authors": authors, "editors": d.get("editors") or []})
    if out["year"] and not re.fullmatch(r"(?:19|20)\d{2}[a-z]?|n\.d\.", out["year"]):
        raise ValidationError(f"year '{out['year']}' is not a valid year")
    if out["doi"]:
        out["doi"] = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", out["doi"], flags=re.I)
        if not DOI_RE.match(out["doi"]):
            raise ValidationError(f"DOI '{out['doi']}' is not syntactically valid")
    if not out["title"]:
        raise ValidationError("title is required")
    return out


def _initials(given: str, dot: bool = True, space: bool = True) -> str:
    parts = [x for x in re.split(r"[\s.]+", given) if x]
    sep = ". " if space else "."
    return (sep.join(x[0].upper() for x in parts) + ".") if parts and dot else "".join(x[0].upper() for x in parts)


def _pages(pg: str | None, style: str) -> str:
    if not pg:
        return ""
    pg = pg.replace("-", "\u2013").replace("--", "\u2013")
    return pg


def _sentence(s: str) -> str:
    s = s.strip()
    return s if s.endswith((".", "?", "!")) else s + "."


def _authors(auth: list[dict], style: str) -> str:
    if not auth:
        return ""
    def fam_first(a, init=True):
        return a["family"] if a.get("org") or not a["given"] else f"{a['family']}, {_initials(a['given']) if init else a['given']}"
    def given_first(a):
        return a["family"] if a.get("org") or not a["given"] else f"{_initials(a['given'])} {a['family']}"
    n = len(auth)
    if style == "apa7":
        if n == 1:
            return fam_first(auth[0])
        if n <= 20:
            return ", ".join(fam_first(a) for a in auth[:-1]) + ", & " + fam_first(auth[-1])
        return ", ".join(fam_first(a) for a in auth[:19]) + ", ... " + fam_first(auth[-1])
    if style == "harvard":
        def h(a):
            return a["family"] if a.get("org") or not a["given"] else f"{a['family']}, {_initials(a['given'], space=False)}"
        if n == 1:
            return h(auth[0])
        return ", ".join(h(a) for a in auth[:-1]) + " and " + h(auth[-1])
    if style == "mla9":
        a0 = auth[0]
        first = a0["family"] if a0.get("org") or not a0["given"] else f"{a0['family']}, {a0['given']}"
        if n == 1:
            return first
        if n == 2:
            a1 = auth[1]
            return f"{first}, and {a1['given'] + ' ' if a1['given'] else ''}{a1['family']}"
        return first + ", et al"
    if style == "ieee":
        names = [given_first(a) for a in auth]
        if n > 6:
            return names[0] + " et al."
        return names[0] if n == 1 else ", ".join(names[:-1]) + (", and " if n > 2 else " and ") + names[-1]
    if style == "chicago":
        a0 = auth[0]
        first = a0["family"] if a0.get("org") or not a0["given"] else f"{a0['family']}, {a0['given']}"
        rest = [(a["family"] if a.get("org") or not a["given"] else f"{a['given']} {a['family']}") for a in auth[1:]]
        if not rest:
            return first
        if n <= 10:
            return first + ", " + ", ".join(rest[:-1]) + (", and " if len(rest) > 1 else "and ") + rest[-1] if len(rest) > 1 else first + ", and " + rest[0]
        return first + ", et al"
    raise ValidationError("unknown style")


def title_case(t: str) -> str:
    small = {"a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on", "or", "the", "to", "up", "with"}
    ws = t.split()
    return " ".join(w if (i and w.lower() in small) else (w if w.isupper() else w[0].upper() + w[1:]) for i, w in enumerate(ws))


def format_reference(r: dict, style: str, number: int | None = None) -> str:
    return re.sub(r"(?<!\.)\.\.(?!\.)", ".", _format_reference(r, style, number)).replace(" .", ".")


def _format_reference(r: dict, style: str, number: int | None = None) -> str:
    if style not in STYLES:
        raise ValidationError("style must be one of " + ", ".join(STYLES))
    r = norm_ref(r)
    t, au, yr = r["type"], _authors(r["authors"], style), r["year"] or "n.d."
    doi = f"https://doi.org/{r['doi']}" if r["doi"] else None
    link = doi or r["url"]
    ed = f" ({r['edition']} ed.)" if r["edition"] and style in ("apa7",) else (f", {r['edition']} edn" if r["edition"] and style == "harvard" else (f", {r['edition']} ed." if r["edition"] else ""))
    pg = _pages(r["pages"], style)
    # *italic* markers use markdown asterisks so the portal can render them
    if style == "apa7":
        lead = (au + " " if au else "") + f"({yr}). "
        if t == "book" or t == "thesis" or t == "report":
            body = f"*{r['title']}*{ed}" + (f" [{'Doctoral dissertation' if t == 'thesis' else 'Report'}]" if t != "book" else "") + ". " + (_sentence(r["publisher"]) if r["publisher"] else "")
            return (lead if au else f"*{r['title']}*{ed}. ({yr}). " + (_sentence(r["publisher"]) if r["publisher"] else "")).strip() + (" " + link if link else "") if not au else (lead + body).strip() + (" " + link if link else "")
        if t == "journal":
            vol = f", *{r['volume']}*" if r["volume"] else ""
            iss = f"({r['issue']})" if r["issue"] else ""
            return f"{lead}{_sentence(r['title'])} *{r['container']}*{vol}{iss}" + (f", {pg}" if pg else "") + "." + (f" {link}" if link else "")
        if t == "chapter":
            eds = ", ".join(_initials(e.get("given", "")) + " " + e["family"] if isinstance(e, dict) else str(e) for e in r["editors"])
            return f"{lead}{_sentence(r['title'])} In " + (f"{eds} (Ed{'s' if len(r['editors']) > 1 else ''}.), " if eds else "") + f"*{r['container']}*" + (f" (pp. {pg})" if pg else "") + f". {r['publisher']}." + (f" {link}" if link else "")
        return (f"{au + ' ' if au else ''}({yr}). *{r['title']}*. " + (r["container"] + ". " if r["container"] else "") + (f"Retrieved {r['accessed']}, from " if r["accessed"] else "") + (r["url"] or "")).strip()
    if style == "harvard":
        lead = (au or r["title"]) + f" ({yr})"
        if t in ("book", "thesis", "report"):
            return f"{lead} *{r['title']}*{ed}. " + (f"{r['place']}: " if r["place"] else "") + (_sentence(r["publisher"]) if r["publisher"] else "") + (f" Available at: {link}" if link else "") if au else f"*{r['title']}* ({yr}){ed}. " + (_sentence(r["publisher"]) if r["publisher"] else "")
        if t == "journal":
            return f"{lead} '{r['title']}', *{r['container']}*" + (f", {r['volume']}" if r["volume"] else "") + (f"({r['issue']})" if r["issue"] else "") + (f", pp. {pg}" if pg else "") + "." + (f" Available at: {link}" if link else "")
        if t == "chapter":
            return f"{lead} '{r['title']}', in *{r['container']}*. " + (f"{r['place']}: " if r["place"] else "") + (_sentence(r["publisher"]) if r["publisher"] else "") + (f" pp. {pg}." if pg else "")
        return f"{lead} *{r['title']}*. " + (f"Available at: {r['url']}" if r["url"] else "") + (f" (Accessed: {r['accessed']})." if r["accessed"] else "")
    if style == "mla9":
        lead = (au + ". ") if au else ""
        if t in ("book", "thesis", "report"):
            return f"{lead}*{r['title']}*{ed}. " + (f"{r['publisher']}, " if r["publisher"] else "") + f"{yr}." + (f" {link}." if link else "")
        if t == "journal":
            return f"{lead}\"{r['title']}.\" *{r['container']}*" + (f", vol. {r['volume']}" if r["volume"] else "") + (f", no. {r['issue']}" if r["issue"] else "") + f", {yr}" + (f", pp. {pg}" if pg else "") + "." + (f" {link}." if link else "")
        if t == "chapter":
            return f"{lead}\"{r['title']}.\" *{r['container']}*, " + (f"{r['publisher']}, " if r["publisher"] else "") + f"{yr}" + (f", pp. {pg}" if pg else "") + "."
        return f"{lead}\"{r['title']}.\" " + (r["container"] + ", " if r["container"] else "") + (r["url"] or "") + "." + (f" Accessed {r['accessed']}." if r["accessed"] else "")
    if style == "ieee":
        n = f"[{number}] " if number else ""
        if t in ("book", "thesis", "report"):
            return f"{n}{au + ', ' if au else ''}*{r['title']}*{ed}. " + (f"{r['place']}: " if r["place"] else "") + (f"{r['publisher']}, " if r["publisher"] else "") + f"{yr}."
        if t == "journal":
            return f"{n}{au + ', ' if au else ''}\"{r['title']},\" *{r['container']}*" + (f", vol. {r['volume']}" if r["volume"] else "") + (f", no. {r['issue']}" if r["issue"] else "") + (f", pp. {pg}" if pg else "") + f", {yr}." + (f" doi: {r['doi']}." if r["doi"] else "")
        if t == "chapter":
            return f"{n}{au + ', ' if au else ''}\"{r['title']},\" in *{r['container']}*. " + (f"{r['publisher']}, " if r["publisher"] else "") + f"{yr}" + (f", pp. {pg}" if pg else "") + "."
        return f"{n}{au + ', ' if au else ''}\"{r['title']}.\" " + (r["url"] or "") + (f" (accessed {r['accessed']})." if r["accessed"] else ".")
    # chicago bibliography
    lead = (au + ". ") if au else ""
    if t in ("book", "thesis", "report"):
        return f"{lead}*{r['title']}*{ed}. " + (f"{r['place']}: " if r["place"] else "") + (f"{r['publisher']}, " if r["publisher"] else "") + f"{yr}." + (f" {link}." if link else "")
    if t == "journal":
        return f"{lead}\"{r['title']}.\" *{r['container']}*" + (f" {r['volume']}" if r["volume"] else "") + (f", no. {r['issue']}" if r["issue"] else "") + f" ({yr})" + (f": {pg}" if pg else "") + "." + (f" {link}." if link else "")
    if t == "chapter":
        return f"{lead}\"{r['title']}.\" In *{r['container']}*, " + (f"{pg}. " if pg else "") + (f"{r['place']}: " if r["place"] else "") + (f"{r['publisher']}, " if r["publisher"] else "") + f"{yr}."
    return f"{lead}\"{r['title']}.\" " + (r["container"] + ". " if r["container"] else "") + (r["url"] or "") + "."


def in_text(r: dict, style: str, *, page: str | None = None, number: int | None = None, narrative: bool = False) -> str:
    r = norm_ref(r)
    au = r["authors"]
    yr = r["year"] or "n.d."
    def names(sep_and: str) -> str:
        if not au:
            return title_case(r["title"]).split(":")[0]
        if len(au) == 1:
            return au[0]["family"]
        if len(au) == 2:
            return f"{au[0]['family']} {sep_and} {au[1]['family']}"
        return f"{au[0]['family']} et al."
    if style == "ieee":
        return f"[{number or 1}]"
    if style == "apa7":
        n = names("&" if not narrative else "and")
        p = f", p. {page}" if page else ""
        return f"{n} ({yr}{p})" if narrative else f"({n}, {yr}{p})"
    if style == "harvard":
        n = names("and")
        p = f", p. {page}" if page else ""
        return f"{n} ({yr}{p})" if narrative else f"({n}, {yr}{p})"
    if style == "mla9":
        n = names("and")
        return f"{n}" + (f" ({page})" if page else "") if narrative else f"({n}{' ' + page if page else ''})"
    n = names("and")
    return f"{n} ({yr})" if narrative else f"({n} {yr}{', ' + page if page else ''})"


# ---------------------------------------------------------------------------------------------------- parsing
_YEAR = re.compile(r"\((\d{4}[a-z]?|n\.d\.)\)|\b((?:19|20)\d{2}[a-z]?)\b")
_DOI = re.compile(r"(?:doi:\s*|https?://(?:dx\.)?doi\.org/)(10\.\d{4,9}/[^\s,;]+)", re.I)
_URL = re.compile(r"https?://[^\s<>\"]+")
_PAGES = re.compile(r"(?:pp?\.\s*)?(\d{1,5}\s*[-\u2013]\s*\d{1,5})")


def parse_reference(raw: str) -> dict:
    """Heuristic parser for APA/Harvard-like strings.  Returns {'reference', 'confidence', 'missing', 'type'}."""
    s = re.sub(r"\s+", " ", raw or "").strip().replace("*", "").replace("_", "")
    if len(s) < 15:
        raise ValidationError("reference text too short to parse")
    doi_m = _DOI.search(s)
    doi = doi_m.group(1).rstrip(".") if doi_m else None
    if doi_m:
        s = s.replace(doi_m.group(0), "").strip()
    url_m = _URL.search(s)
    url = url_m.group(0).rstrip(".") if url_m else None
    if url_m:
        s = s.replace(url_m.group(0), "").replace("Available at:", "").replace("Retrieved from", "").strip()
    ym = _YEAR.search(s)
    year = (ym.group(1) or ym.group(2)) if ym else None
    authors_part, rest = "", s
    if ym:
        authors_part, rest = s[:ym.start()].strip(" ,.("), s[ym.end():].strip(" .,)")
    authors: list[dict] = []
    for chunk in re.split(r"\s*(?:&|\band\b|;)\s*|(?<=\.),\s+(?=[A-Z][a-z]+,)", authors_part):
        chunk = chunk.strip(" ,.")
        if not chunk:
            continue
        m = re.match(r"^([A-Z][\w'\-]+(?:\s[A-Z][\w'\-]+)*),\s*((?:[A-Z]\.?\s*)+)$", chunk)
        if m:
            authors.append({"family": m.group(1), "given": m.group(2).strip()})
        elif re.match(r"^[A-Z][\w'\- ]+$", chunk) and len(chunk.split()) <= 5:
            authors.append({"family": chunk, "given": "", "org": len(chunk.split()) > 1})
    pages_m = _PAGES.search(rest)
    pages = pages_m.group(1).replace(" ", "") if pages_m else None
    parts = [x.strip(" .,'\"") for x in re.split(r"(?<=[.?!])\s+|\.\s+(?=[A-Z])", rest) if x.strip(" .,'\"")]
    title = parts[0] if parts else None
    edition = None
    if title:
        em = re.search(r"\s*\(?(\d{1,2}(?:st|nd|rd|th))\s+ed(?:ition|n)?\.?\)?$", title, re.I)
        if em:
            edition, title = em.group(1), title[:em.start()].strip(" ,.")
    container, volume, issue, publisher = None, None, None, None
    tail = parts[1] if len(parts) > 1 else ""
    vm = re.search(r"(\d{1,4})\s*\((\d{1,3})\)", rest)
    if vm:
        volume, issue = vm.group(1), vm.group(2)
    typ = "web" if url and not doi and not vm and not pages else "book"
    if vm or pages and re.search(r"(?i)journal|review|quarterly|studies|research", rest):
        typ = "journal"
        container = re.split(r",\s*\d", tail)[0].strip(" .,") if tail else None
    elif tail:
        publisher = re.sub(r"^[A-Z][a-z]+:\s*", "", tail).strip(" .,")
    if re.search(r"(?i)\bin\s+[A-Z].*\(eds?\.?\)|\bpp\.", rest) and typ == "book":
        typ = "chapter"
    ref = {"type": typ, "authors": authors, "year": year, "title": title, "container": container, "publisher": publisher, "volume": volume, "issue": issue, "pages": pages, "doi": doi, "url": url, "edition": edition}
    missing = [f for f in REQUIRED.get(typ, []) if not ref.get(f)]
    conf = round(max(0.1, 1 - 0.2 * len(missing) - (0.2 if not title else 0)), 2)
    return {"reference": {k: v for k, v in ref.items() if v}, "type": typ, "confidence": conf, "missing": missing}


# ---------------------------------------------------------------------------------------------------- consistency
_CITE_PAREN = re.compile(r"\(([A-Z][A-Za-z'\-]+(?:\s(?:&|and)\s[A-Z][A-Za-z'\-]+|\set al\.?)?),?\s(\d{4}[a-z]?|n\.d\.)(?:,\s*pp?\.\s*[\d\u2013-]+)?\)")
_CITE_NARR = re.compile(r"\b([A-Z][A-Za-z'\-]+(?:\s(?:&|and)\s[A-Z][A-Za-z'\-]+|\set al\.?)?)\s\((\d{4}[a-z]?|n\.d\.)\)")
_CITE_NUM = re.compile(r"\[(\d{1,3}(?:\s*[,\u2013-]\s*\d{1,3})*)\]")


def check_bibliography(text: str, refs: list[dict], style: str = "apa7") -> dict:
    """Cross-checks in-text citations against a reference list."""
    if style not in STYLES:
        raise ValidationError("style must be one of " + ", ".join(STYLES))
    norm = [norm_ref(r) for r in refs]
    problems: list[dict] = []
    for i, r in enumerate(norm, 1):
        miss = [f for f in REQUIRED[r["type"]] if not r.get(f)]
        if miss:
            problems.append({"kind": "missing_fields", "reference": i, "title": r["title"][:60], "fields": miss})
    keys = Counter((tuple(a["family"].lower() for a in r["authors"]), r["year"], r["title"].lower()) for r in norm)
    for k, n in keys.items():
        if n > 1:
            problems.append({"kind": "duplicate_reference", "title": k[2][:60], "count": n})
    cited: list[tuple[str, str]] = []
    unmatched: list[dict] = []
    used = set()
    if style == "ieee":
        nums = set()
        for m in _CITE_NUM.finditer(text):
            for part in re.split(r"\s*,\s*", m.group(1)):
                if re.search(r"[\u2013-]", part):
                    a, b = re.split(r"\s*[\u2013-]\s*", part)
                    nums |= set(range(int(a), int(b) + 1))
                else:
                    nums.add(int(part))
        for n in sorted(nums):
            if n > len(norm) or n < 1:
                unmatched.append({"citation": f"[{n}]", "problem": "no reference with this number"})
            else:
                used.add(n - 1)
        order = []
        for m in _CITE_NUM.finditer(text):
            for n in re.findall(r"\d+", m.group(1)):
                if int(n) not in order:
                    order.append(int(n))
        if order and order != sorted(order):
            problems.append({"kind": "ieee_numbering_order", "detail": "IEEE numbers must appear in order of first citation", "first_citation_order": order[:12]})
    else:
        found = [(m.group(1), m.group(2)) for m in _CITE_PAREN.finditer(text)] + [(m.group(1), m.group(2)) for m in _CITE_NARR.finditer(text)]
        for names, yr in dict.fromkeys(found):
            fam = re.split(r"\s(?:&|and)\s|\set al", names)[0].strip().lower()
            hits = [i for i, r in enumerate(norm) if r["authors"] and r["authors"][0]["family"].lower() == fam]
            if not hits:
                unmatched.append({"citation": f"{names} {yr}", "problem": "no reference by this author"})
                continue
            exact = [i for i in hits if (norm[i]["year"] or "n.d.") == yr]
            if not exact:
                unmatched.append({"citation": f"{names} {yr}", "problem": f"year differs from reference list ({', '.join(sorted({norm[i]['year'] or 'n.d.' for i in hits}))})"})
            else:
                used.update(exact)
            if "et al" in names and exact and len(norm[exact[0]]["authors"]) < 3 and style in ("apa7", "harvard"):
                problems.append({"kind": "et_al_misuse", "citation": f"{names} {yr}", "detail": "et al. should only be used for 3+ authors"})
        if style in ("apa7", "harvard", "chicago", "mla9"):
            keyed = [(r["authors"][0]["family"].lower() if r["authors"] else r["title"].lower(), r["year"] or "") for r in norm]
            if keyed != sorted(keyed):
                problems.append({"kind": "not_alphabetical", "detail": f"{style.upper()} reference lists are alphabetical by first author"})
    uncited = [{"reference": i + 1, "title": norm[i]["title"][:70]} for i in range(len(norm)) if i not in used] if text.strip() else []
    return {"style": style, "references": len(norm), "citations_unmatched": unmatched, "references_uncited": uncited, "problems": problems,
            "ok": not (unmatched or uncited or problems)}


def verify_doi_online(doi: str, *, base: str = "https://api.crossref.org/works/", timeout: float = 6.0) -> dict:
    """Resolves a DOI against Crossref (BLACK without internet; tested with a local stand-in server)."""
    if not DOI_RE.match(doi):
        raise ValidationError("DOI is not syntactically valid")
    try:
        with urllib.request.urlopen(urllib.request.Request(base + doi, headers={"User-Agent": "SILAS/1.0 (mailto:registrar@mau.ac.ke)"}), timeout=timeout) as r:
            msg = json.loads(r.read())["message"]
    except urllib.error.HTTPError as exc:
        return {"doi": doi, "exists": False if exc.code == 404 else None, "status": exc.code}
    except (OSError, ValueError) as exc:
        return {"doi": doi, "exists": None, "error": f"lookup unavailable: {type(exc).__name__}"}
    return {"doi": doi, "exists": True, "title": (msg.get("title") or [""])[0], "year": ((msg.get("issued") or {}).get("date-parts") or [[None]])[0][0], "container": (msg.get("container-title") or [""])[0],
            "authors": [{"family": a.get("family", ""), "given": a.get("given", "")} for a in msg.get("author", [])]}


class ReferenceService:
    def __init__(self, app):
        self.app, self.db, self.llm = app, app.db, EduLLM(app)

    def format(self, refs: list[dict], style: str, *, sort: bool = True) -> dict:
        if not refs:
            raise ValidationError("no references supplied")
        if len(refs) > 300:
            raise ValidationError("at most 300 references per request")
        normed = [norm_ref(r) for r in refs]
        order = list(range(len(normed)))
        if sort and style != "ieee":
            order.sort(key=lambda i: ((normed[i]["authors"][0]["family"].lower() if normed[i]["authors"] else normed[i]["title"].lower()), normed[i]["year"] or "", normed[i]["title"].lower()))
        lines = [format_reference(normed[i], style, number=n + 1 if style == "ieee" else None) for n, i in enumerate(order)]
        return {"style": style, "references": lines, "in_text": [in_text(normed[i], style, number=n + 1) for n, i in enumerate(order)], "text": "\n\n".join(lines)}

    def parse(self, raw: str, *, use_model: bool = False, p: Principal | None = None) -> dict:
        res = parse_reference(raw)
        if use_model and p and (res["confidence"] < 0.7 or res["missing"]):
            m = self.llm.structured(p, "reference_parse", "Parse this reference string into fields. Copy values exactly as written; leave a field out if it is not in the text.\n\n" + raw, PARSE_SCHEMA, temperature=0.0, max_tokens=600, soft=True)
            if isinstance(m.data, dict) and m.data.get("title"):
                flat = " ".join(re.sub(r"\W+", " ", raw.lower()).split())
                grounded = {k: v for k, v in m.data.items() if k in ("title", "container", "publisher", "year", "volume", "issue", "pages") and v and re.sub(r"\W+", " ", str(v).lower()).strip() in flat}
                merged = {**res["reference"], **{k: v for k, v in grounded.items() if k not in res["reference"]}}
                res = {**res, "reference": merged, "missing": [f for f in REQUIRED.get(res["type"], []) if not merged.get(f)], "model_assisted": True, "model": m.model}
                res["confidence"] = round(max(res["confidence"], 1 - 0.2 * len(res["missing"])), 2)
        return res

    # ---- collections
    def save(self, p: Principal, ref: dict, *, collection: str = "default") -> dict:
        n = norm_ref(ref)
        base = (n["authors"][0]["family"].lower() if n["authors"] else re.sub(r"\W+", "", n["title"].lower())[:12]) + (n["year"] or "nd")
        key, i = base, 0
        while self.db.one("SELECT 1 AS x FROM edu_references WHERE user_id=? AND collection=? AND cite_key=?", [p.user_id, collection, key]):
            i += 1
            key = base + chr(96 + i) if i < 27 else base + str(i)
        rid = new_id("ref")
        self.db.insert("edu_references", {"id": rid, "tenant_id": p.tenant_id, "user_id": p.user_id, "collection": collection, "data": jdumps(n), "cite_key": key, "created_at": now()})
        return {"id": rid, "cite_key": key, "reference": n}

    def collection(self, p: Principal, collection: str = "default") -> list[dict]:
        return [{"id": r["id"], "cite_key": r["cite_key"], "reference": jloads(r["data"], {})} for r in
                self.db.query("SELECT * FROM edu_references WHERE user_id=? AND collection=? ORDER BY cite_key", [p.user_id, collection])]

    def delete(self, p: Principal, rid: str) -> dict:
        if not self.db.execute("DELETE FROM edu_references WHERE id=? AND user_id=?", [rid, p.user_id]):
            raise NotFound("reference not found")
        return {"deleted": rid}

    def export(self, p: Principal, style: str, collection: str = "default") -> dict:
        items = self.collection(p, collection)
        if not items:
            raise NotFound("this collection is empty")
        return self.format([i["reference"] for i in items], style)

    def check(self, p: Principal, text: str, style: str, *, refs: list[dict] | None = None, collection: str | None = None) -> dict:
        if refs is None:
            refs = [i["reference"] for i in self.collection(p, collection or "default")]
        return check_bibliography(text, refs, style)

    def verify_doi(self, p: Principal, doi: str) -> dict:
        if not self.app.config.get("edu.references.online_verify", p.tenant_id, False):
            return {"doi": doi, "syntax_valid": bool(DOI_RE.match(doi)), "exists": None, "note": "online verification is disabled (set config edu.references.online_verify=true)"}
        base = self.app.config.get("edu.references.crossref_base", p.tenant_id, "https://api.crossref.org/works/")
        return verify_doi_online(doi, base=base)
