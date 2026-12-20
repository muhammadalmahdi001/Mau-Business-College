"""RES016 Research Citation Formatting, RES017 Bibliography Generation, RES018 Reference Consistency Checking.

Builds on the APA 7 / Harvard / MLA 9 / IEEE / Chicago formatters of the learning module and adds Vancouver, source-type mapping (conference papers, standards, legal texts, datasets,
news), year-letter disambiguation (2020a/2020b), citation-order numbering, and BibTeX / RIS / CSL-JSON import and export.  Reference consistency checking works on a manuscript's
*text*: it finds the reference list, parses every entry, matches it to the project's sources, then reports orphan citations, uncited references, year and author mismatches, mixed
citation styles, ampersand/and and et-al. rules, ordering, duplicates, DOI syntax, direct quotes without page numbers and entries that do not match the formatted form of the source.
"""
from __future__ import annotations
import difflib
import json
import re
from collections import Counter, defaultdict

from ..core.security import Principal
from ..edu.references import DOI_RE, STYLES as EDU_STYLES, REQUIRED, _CITE_NARR, _CITE_NUM, _CITE_PAREN, format_reference as edu_format, in_text as edu_in_text, norm_ref, parse_reference
from ..errors import NotFound, ValidationError

STYLES = EDU_STYLES + ("vancouver",)
NUMERIC = ("ieee", "vancouver")
TYPE_MAP = {"conference": "chapter", "proceedings": "chapter", "inproceedings": "chapter", "standard": "report", "legal": "report", "act": "report", "dataset": "report", "news": "web", "website": "web",
            "article": "journal", "journal_article": "journal", "journal-article": "journal", "book_chapter": "chapter", "preprint": "journal", "grey": "report", "policy": "report", "magazine": "journal"}


def to_ref(data: dict) -> dict:
    """Source metadata -> a validated reference dict (maps research source types onto the formatter's six types)."""
    d = dict(data)
    t = (d.get("type") or "journal").lower()
    d["type"] = TYPE_MAP.get(t, t if t in ("book", "journal", "chapter", "report", "thesis", "web") else "report")
    for k in ("year", "doi"):
        if d.get(k) is not None:
            d[k] = str(d[k])
    if not d.get("authors"):
        d["authors"] = []
    return norm_ref(d)


def _vanc_authors(auth: list[dict]) -> str:
    out = []
    for a in auth[:6]:
        init = "".join(p[0].upper() for p in re.split(r"[\s.\-]+", a.get("given", "")) if p)
        out.append(f"{a['family']} {init}".strip())
    return ", ".join(out) + (", et al" if len(auth) > 6 else "")


def vancouver(r: dict, number: int | None = None) -> str:
    r = norm_ref(r) if "authors" not in r or "type" not in r or r["authors"] and "org" not in r["authors"][0] else r
    n = f"{number}. " if number is not None else ""
    au = _vanc_authors(r["authors"])
    t = r["type"]
    if t == "journal":
        loc = f"{r['year'] or ''}" + (f";{r['volume']}" if r["volume"] else "") + (f"({r['issue']})" if r["issue"] else "") + (f":{r['pages']}" if r["pages"] else "")
        s = f"{n}{au + '. ' if au else ''}{r['title'].rstrip('.')}. {r['container'] or ''}. {loc}."
    elif t == "chapter":
        s = f"{n}{au + '. ' if au else ''}{r['title'].rstrip('.')}. In: {r['container'] or ''}. {r['place'] + ': ' if r['place'] else ''}{r['publisher'] or ''}; {r['year'] or ''}" + (f". p. {r['pages']}" if r["pages"] else "") + "."
    elif t == "web":
        s = f"{n}{au + '. ' if au else ''}{r['title'].rstrip('.')} [Internet]. {r['publisher'] + '; ' if r['publisher'] else ''}{r['year'] or ''}" + (f" [cited {r['accessed']}]" if r["accessed"] else "") + (f". Available from: {r['url']}" if r["url"] else "") + "."
    else:
        s = f"{n}{au + '. ' if au else ''}{r['title'].rstrip('.')}. " + (f"{r['place']}: " if r["place"] else "") + (f"{r['publisher']}; " if r["publisher"] else "") + f"{r['year'] or ''}."
    if r["doi"] and t in ("journal", "chapter"):
        s += f" doi:{r['doi']}"
    return re.sub(r"\s+", " ", s).replace(" .", ".").replace("..", ".").strip()


def format_reference(ref: dict, style: str, number: int | None = None) -> str:
    if style not in STYLES:
        raise ValidationError("style must be one of " + ", ".join(STYLES))
    r = to_ref(ref)
    return vancouver(r, number) if style == "vancouver" else edu_format(r, style, number)


def in_text(ref: dict, style: str, *, page: str | None = None, number: int | None = None, narrative: bool = False) -> str:
    r = to_ref(ref)
    if style == "vancouver":
        return f"[{number or 1}]"
    return edu_in_text(r, style, page=page, number=number, narrative=narrative)


def author_key(r: dict) -> str:
    return (r["authors"][0]["family"] if r.get("authors") else r.get("title", "")).lower()


def make_cite_key(ref: dict, existing: set[str]) -> str:
    fam = re.sub(r"[^a-z]", "", (ref["authors"][0]["family"] if ref.get("authors") else re.sub(r"[^A-Za-z ]", "", ref.get("title", "src")).split()[0]).lower()) or "src"
    yr = (ref.get("year") or "nd")
    yr = yr if re.fullmatch(r"\d{4}", str(yr)) else "0000"
    base, key, i = f"{fam}{yr}", f"{fam}{yr}", 0
    while key in existing:
        key = f"{base}{chr(ord('a') + i)}"; i += 1
        if i > 25:
            key = f"{base}{len(existing)}"; break
    return key


def build_bibliography(items: list[dict], style: str, *, order: list[str] | None = None) -> dict:
    """items: [{"key", "ref"}].  Author-date styles: alphabetical with 2020a/2020b suffixes; numeric styles: order of first citation (given) or input order."""
    if style not in STYLES:
        raise ValidationError("style must be one of " + ", ".join(STYLES))
    rows = []
    for it in items:
        try:
            rows.append({"key": it["key"], "ref": to_ref(it["ref"])})
        except ValidationError as e:
            rows.append({"key": it["key"], "ref": None, "error": e.message})
    good = [r for r in rows if r["ref"]]
    if style in NUMERIC:
        if order:
            pos = {k: i for i, k in enumerate(order)}
            good.sort(key=lambda r: (pos.get(r["key"], 10**6), r["key"]))
    else:
        good.sort(key=lambda r: (author_key(r["ref"]), r["ref"]["year"] or "", r["ref"]["title"].lower()))
        groups = defaultdict(list)
        for r in good:
            groups[(tuple(a["family"].lower() for a in r["ref"]["authors"][:2]), re.sub(r"[a-z]$", "", r["ref"]["year"] or ""))].append(r)
        for g in groups.values():
            if len(g) > 1 and (g[0]["ref"]["year"] or "").isdigit():
                for i, r in enumerate(g):
                    r["ref"] = {**r["ref"], "year": r["ref"]["year"] + chr(ord("a") + i)}
    entries = []
    for n, r in enumerate(good, 1):
        entries.append({"key": r["key"], "number": n if style in NUMERIC else None, "reference": format_reference(r["ref"], style, n if style in NUMERIC else None), "in_text": in_text(r["ref"], style, number=n),
                        "narrative": in_text(r["ref"], style, number=n, narrative=True) if style not in NUMERIC else f"[{n}]", "year_suffix": r["ref"]["year"] if re.search(r"[a-z]$", r["ref"]["year"] or "") else None})
    missing = {}
    for r in good:
        miss = [f for f in REQUIRED[r["ref"]["type"]] if not r["ref"].get(f)]
        if miss:
            missing[r["key"]] = miss
    return {"style": style, "count": len(entries), "entries": entries, "errors": [{"key": r["key"], "error": r["error"]} for r in rows if not r["ref"]], "incomplete": missing,
            "text": "\n".join(e["reference"] for e in entries)}


# ---------------------------------------------------------------------------------------------------------------- BibTeX / RIS / CSL
BIB_TYPES = {"journal": "article", "book": "book", "chapter": "incollection", "report": "techreport", "thesis": "phdthesis", "web": "misc"}


def _bib_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("&", "\\&").replace("%", "\\%")


def to_bibtex(items: list[dict]) -> str:
    out = []
    for it in items:
        r = to_ref(it["ref"])
        f = {"author": " and ".join(f"{a['family']}, {a['given']}" if a["given"] else f"{{{a['family']}}}" for a in r["authors"]), "title": r["title"], "year": r["year"], "doi": r["doi"], "url": r["url"], "volume": r["volume"],
             "number": r["issue"], "pages": (r["pages"] or "").replace("-", "--") if r["pages"] else None, "publisher": r["publisher"], "address": r["place"], "edition": r["edition"]}
        f["journal" if r["type"] == "journal" else "booktitle"] = r["container"]
        body = ",\n".join(f"  {k} = {{{_bib_escape(str(v))}}}" for k, v in f.items() if v)
        out.append(f"@{BIB_TYPES[r['type']]}{{{it['key']},\n{body}\n}}")
    return "\n\n".join(out) + "\n"


def _split_bib_fields(body: str) -> dict:
    fields, i, n = {}, 0, len(body)
    while i < n:
        m = re.compile(r"\s*,?\s*([A-Za-z_\-]+)\s*=\s*").match(body, i)
        if not m:
            break
        i = m.end()
        if i >= n:
            break
        if body[i] == "{":
            depth, j = 1, i + 1
            while j < n and depth:
                depth += (body[j] == "{") - (body[j] == "}")
                j += 1
            val, i = body[i + 1:j - 1], j
        elif body[i] == '"':
            j = body.index('"', i + 1) if '"' in body[i + 1:] else n
            val, i = body[i + 1:j], j + 1
        else:
            m2 = re.compile(r"[^,\s}]+").match(body, i)
            val, i = (m2.group(0) if m2 else ""), (m2.end() if m2 else i + 1)
        key = m.group(1).lower()
        cleaned = val if key == "author" else val.replace("{", "").replace("}", "")
        fields[key] = re.sub(r"\s+", " ", re.sub(r"\\([&%{}_])", r"\1", cleaned)).strip()
    return fields


def parse_bibtex(text: str) -> list[dict]:
    out = []
    for m in re.finditer(r"@(\w+)\s*\{\s*([^,\s]+)\s*,", text):
        depth, j = 1, m.end()
        while j < len(text) and depth:
            depth += (text[j] == "{") - (text[j] == "}")
            j += 1
        f = _split_bib_fields(text[m.end():j - 1])
        et = m.group(1).lower()
        if et in ("comment", "string", "preamble"):
            continue
        authors = []
        for a in re.split(r"\s+and\s+(?![^{]*\})", f.get("author", "")) if f.get("author") else []:
            a = a.strip()
            if a.startswith("{") and a.endswith("}"):
                authors.append({"family": a[1:-1].strip(), "given": "", "org": True})
            elif "," in a:
                fam, _, giv = a.partition(",")
                authors.append({"family": fam.strip().replace("{", "").replace("}", ""), "given": giv.strip().replace("{", "").replace("}", "")})
            elif a:
                parts = a.replace("{", "").replace("}", "").split()
                authors.append({"family": parts[-1], "given": " ".join(parts[:-1])} if len(parts) > 1 else {"family": a, "given": "", "org": True})
        t = {"article": "journal", "book": "book", "incollection": "chapter", "inproceedings": "chapter", "conference": "chapter", "inbook": "chapter", "techreport": "report", "phdthesis": "thesis", "mastersthesis": "thesis", "misc": "web", "online": "web"}.get(et, "report")
        out.append({"cite_key": m.group(2), "type": t, "authors": authors, "year": f.get("year") or (re.search(r"(19|20)\d{2}", f.get("date", "")) or [None])[0], "title": f.get("title", ""), "container": f.get("journal") or f.get("booktitle") or f.get("series"),
                    "volume": f.get("volume"), "issue": f.get("number"), "pages": (f.get("pages") or "").replace("--", "-") or None, "publisher": f.get("publisher") or f.get("institution") or f.get("school"), "place": f.get("address"),
                    "doi": f.get("doi"), "url": f.get("url"), "edition": f.get("edition"), "abstract": f.get("abstract")})
    return out


RIS_TYPES = {"journal": "JOUR", "book": "BOOK", "chapter": "CHAP", "report": "RPRT", "thesis": "THES", "web": "ELEC"}


def to_ris(items: list[dict]) -> str:
    out = []
    for it in items:
        r = to_ref(it["ref"])
        lines = [f"TY  - {RIS_TYPES[r['type']]}", f"ID  - {it['key']}"] + [f"AU  - {a['family']}, {a['given']}" if a["given"] else f"AU  - {a['family']}" for a in r["authors"]] + [f"TI  - {r['title']}"]
        for tag, v in (("T2", r["container"]), ("PY", r["year"]), ("VL", r["volume"]), ("IS", r["issue"]), ("PB", r["publisher"]), ("CY", r["place"]), ("DO", r["doi"]), ("UR", r["url"])):
            if v:
                lines.append(f"{tag}  - {v}")
        if r["pages"]:
            sp, _, ep = r["pages"].partition("-")
            lines += [f"SP  - {sp.strip()}"] + ([f"EP  - {ep.strip()}"] if ep else [])
        out.append("\n".join(lines + ["ER  - "]))
    return "\n\n".join(out) + "\n"


def parse_ris(text: str) -> list[dict]:
    out, cur = [], None
    rev = {v: k for k, v in RIS_TYPES.items()} | {"JFULL": "journal", "CONF": "chapter", "GEN": "report", "RPRT": "report", "ELEC": "web"}
    for raw in text.splitlines():
        m = re.match(r"^([A-Z][A-Z0-9])  - ?(.*)$", raw)
        if not m:
            continue
        tag, val = m.group(1), m.group(2).strip()
        if tag == "TY":
            cur = {"type": rev.get(val, "report"), "authors": []}
        elif tag == "ER":
            if cur and cur.get("title"):
                out.append(cur)
            cur = None
        elif cur is not None:
            if tag in ("AU", "A1"):
                fam, _, giv = val.partition(",")
                cur["authors"].append({"family": fam.strip(), "given": giv.strip()})
            elif tag in ("TI", "T1"):
                cur["title"] = val
            elif tag in ("T2", "JO", "JF", "BT"):
                cur["container"] = val
            elif tag in ("PY", "Y1"):
                cur["year"] = (re.search(r"(?:19|20)\d{2}", val) or [None])[0]
            elif tag == "VL":
                cur["volume"] = val
            elif tag == "IS":
                cur["issue"] = val
            elif tag == "SP":
                cur["pages"] = val
            elif tag == "EP":
                cur["pages"] = (cur.get("pages") or "") + "-" + val
            elif tag == "PB":
                cur["publisher"] = val
            elif tag == "CY":
                cur["place"] = val
            elif tag == "DO":
                cur["doi"] = val
            elif tag == "UR":
                cur["url"] = val
            elif tag == "AB":
                cur["abstract"] = val
            elif tag == "ID":
                cur["cite_key"] = val
    return out


def to_csl(items: list[dict]) -> str:
    tmap = {"journal": "article-journal", "book": "book", "chapter": "chapter", "report": "report", "thesis": "thesis", "web": "webpage"}
    out = []
    for it in items:
        r = to_ref(it["ref"])
        d = {"id": it["key"], "type": tmap[r["type"]], "title": r["title"], "author": [({"literal": a["family"]} if a.get("org") else {"family": a["family"], "given": a["given"]}) for a in r["authors"]]}
        if r["year"] and r["year"][:4].isdigit():
            d["issued"] = {"date-parts": [[int(r["year"][:4])]]}
        for k, v in (("container-title", r["container"]), ("volume", r["volume"]), ("issue", r["issue"]), ("page", r["pages"]), ("publisher", r["publisher"]), ("publisher-place", r["place"]), ("DOI", r["doi"]), ("URL", r["url"])):
            if v:
                d[k] = v
        out.append(d)
    return json.dumps(out, ensure_ascii=False, indent=1)


def from_csl(text: str) -> list[dict]:
    tmap = {"article-journal": "journal", "article": "journal", "book": "book", "chapter": "chapter", "paper-conference": "chapter", "report": "report", "thesis": "thesis", "webpage": "web"}
    try:
        data = json.loads(text)
    except ValueError:
        raise ValidationError("not valid JSON")
    out = []
    for d in data if isinstance(data, list) else [data]:
        out.append({"cite_key": d.get("id"), "type": tmap.get(d.get("type"), "report"), "title": d.get("title", ""), "authors": [({"family": a.get("literal"), "given": "", "org": True} if a.get("literal") else {"family": a.get("family", ""), "given": a.get("given", "")}) for a in d.get("author", [])],
                    "year": str((d.get("issued", {}).get("date-parts") or [[None]])[0][0] or "") or None, "container": d.get("container-title"), "volume": d.get("volume"), "issue": d.get("issue"), "pages": d.get("page"), "publisher": d.get("publisher"),
                    "place": d.get("publisher-place"), "doi": d.get("DOI"), "url": d.get("URL")})
    return out


# ---------------------------------------------------------------------------------------------------------------- RES018 manuscript consistency
REF_HEAD = re.compile(r"(?im)^\s*(?:#+\s*)?(references|reference list|bibliography|works cited|sources)\s*:?\s*$")


def split_manuscript(text: str) -> tuple[str, str, int]:
    """(body, reference_section_text, offset_of_reference_section)."""
    ms = list(REF_HEAD.finditer(text))
    if not ms:
        return text, "", len(text)
    m = ms[-1]
    return text[:m.start()], text[m.end():], m.end()


def split_entries(section: str) -> list[tuple[str, int]]:
    """Reference entries (paragraph or line per entry; numbered '1.' / '[1]' prefixes are removed)."""
    paras = [(m.group(0), m.start()) for m in re.finditer(r"\S[^\n]*(?:\n(?!\s*\n)(?!\s*(?:\[?\d{1,3}[\].)]\s))[^\n]*)*", section)]
    out = []
    for p, pos in paras:
        p = re.sub(r"\s*\n\s*", " ", p).strip()
        p = re.sub(r"^\s*(?:\[\d{1,3}\]|\d{1,3}[.)])\s*", "", p)
        if len(p) > 12:
            out.append((p, pos))
    return out


def _name_set(r: dict) -> list[str]:
    return [a["family"].lower() for a in r.get("authors", [])]


def check_manuscript(text: str, sources: list[dict], style: str) -> dict:
    """sources: [{"key","ref"}] project references.  Returns findings with severity and the matches found."""
    if style not in STYLES:
        raise ValidationError("style must be one of " + ", ".join(STYLES))
    body, refsec, off = split_manuscript(text)
    findings: list[dict] = []

    def add(kind, sev, msg, **kw):
        findings.append({"kind": kind, "severity": sev, "message": msg, **kw})
    if not refsec.strip():
        add("no_reference_list", "error", "no 'References' section was found in the manuscript")
    refs = [to_ref(s["ref"]) for s in sources]
    keys = [s["key"] for s in sources]
    entries = split_entries(refsec)
    parsed = []
    for raw, pos in entries:
        pr = parse_reference(raw)
        parsed.append({"raw": raw, "pos": off + pos, "parsed": pr})
    # --- style detection of in-text citations
    paren = [(m.group(1), m.group(2), m.start()) for m in _CITE_PAREN.finditer(body)]
    narr = [(m.group(1), m.group(2), m.start()) for m in _CITE_NARR.finditer(body)]
    nums = [(m.group(1), m.start()) for m in _CITE_NUM.finditer(body)]
    has_ad, has_num = bool(paren or narr), bool(nums)
    if has_ad and has_num:
        add("mixed_citation_styles", "error", f"author-date citations ({len(paren) + len(narr)}) and numeric citations ({len(nums)}) are mixed in the text")
    elif has_ad and style in NUMERIC:
        add("wrong_citation_style", "warning", f"the text uses author-date citations but {style.upper()} requires numbers")
    elif has_num and style not in NUMERIC:
        add("wrong_citation_style", "warning", f"the text uses numeric citations but {style.upper()} is author-date")
    # --- match in-text author-date citations to project sources / listed references
    cited_idx: set[int] = set()
    listed_fams = [[a["family"].lower() for a in p["parsed"].get("authors", [])] for p in parsed]
    for names, yr, pos in dict.fromkeys(paren + narr):
        fam = re.split(r"\s(?:&|and)\s|\set al", names)[0].strip().lower()
        hits = [i for i, r in enumerate(refs) if r["authors"] and r["authors"][0]["family"].lower() == fam]
        if not hits:
            if not any(fam in lf[:1] for lf in listed_fams):
                add("citation_without_reference", "error", f"'{names} ({yr})' has no matching reference", offset=pos, citation=f"{names} {yr}")
            continue
        exact = [i for i in hits if (refs[i]["year"] or "n.d.") == yr or re.sub(r"[a-z]$", "", refs[i]["year"] or "") == yr]
        if not exact:
            add("year_mismatch", "error", f"'{names} ({yr})': the source has year {', '.join(sorted({refs[i]['year'] or 'n.d.' for i in hits}))}", offset=pos, citation=f"{names} {yr}")
        else:
            cited_idx.update(exact)
            r = refs[exact[0]]
            n_auth = len(r["authors"])
            if "et al" in names and n_auth < 3 and style in ("apa7", "harvard"):
                add("et_al_misuse", "warning", f"'{names}': et al. is for three or more authors, this source has {n_auth}", offset=pos)
            if n_auth >= 3 and "et al" not in names and style == "apa7":
                add("et_al_missing", "warning", f"'{names} ({yr})': APA 7 shortens three or more authors to 'First et al.'", offset=pos)
            if n_auth == 2 and "et al" not in names and style == "apa7":
                amp = "&" if "&" in names else ("and" if " and " in names else None)
                inparen = any(names == p[0] for p in paren)
                if amp == "and" and inparen:
                    add("ampersand_rule", "info", "APA 7 uses '&' between authors inside parentheses", offset=pos)
                if amp == "&" and not inparen:
                    add("ampersand_rule", "info", "APA 7 uses 'and' between authors in running text", offset=pos)
            if n_auth == 2 and style == "harvard" and "&" in names:
                add("ampersand_rule", "info", "Harvard uses 'and' between authors", offset=pos)
    for g, pos in nums:
        for part in re.split(r"\s*,\s*", g):
            ns = [int(x) for x in re.findall(r"\d+", part)]
            if len(ns) == 2 and re.search(r"[\u2013-]", part):
                ns = list(range(ns[0], ns[1] + 1))
            for n in ns:
                if n > max(len(refs), len(parsed)) or n < 1:
                    add("citation_without_reference", "error", f"[{n}] has no matching reference number", offset=pos, citation=f"[{n}]")
                elif n <= len(refs):
                    cited_idx.add(n - 1)
    if text.strip() and not (not refsec.strip()):
        for i, r in enumerate(refs):
            if i not in cited_idx and style not in NUMERIC:
                add("reference_not_cited", "warning", f"{keys[i]}: '{r['title'][:60]}' is in the project but never cited in the text", key=keys[i])
    # --- reference list entries: match to sources, compare formatting, duplicates, order, DOI
    seen_doi, seen_title = {}, {}
    matched_entries = []
    for p in parsed:
        pr = p["parsed"]
        best, best_s = None, 0.0
        raw_doi = (PATTERNS["doi"].search(p["raw"]) or [None])[0] if False else None
        m_doi = re.search(r"10\.\d{4,9}/[^\s,;]+[A-Za-z0-9]", p["raw"])
        raw_doi = m_doi.group(0).rstrip(".") if m_doi else None
        for i, r in enumerate(refs):
            s = difflib.SequenceMatcher(None, (pr.get("title") or p["raw"]).lower(), r["title"].lower()).ratio()
            if r["title"].lower().rstrip(".") in p["raw"].lower():
                s = max(s, 0.95)
            if (pr.get("doi") or raw_doi) and r["doi"] and (pr.get("doi") or raw_doi).lower().rstrip(".") == r["doi"].lower():
                s = 1.0
            if s > best_s:
                best, best_s = i, s
        entry = {"raw": p["raw"][:160], "offset": p["pos"], "source": keys[best] if best is not None and best_s >= 0.75 else None}
        if entry["source"] is None:
            add("reference_not_in_project", "info", f"'{p['raw'][:70]}...' does not match any source in the project", offset=p["pos"])
        else:
            expected = format_reference(sources[best]["ref"], style, len(matched_entries) + 1 if style in NUMERIC else None)
            plain = lambda s: re.sub(r"[\s*_]+", " ", s).strip().lower()
            ratio = difflib.SequenceMatcher(None, plain(p["raw"]), plain(expected)).ratio()
            entry["format_similarity"] = round(ratio, 3)
            if ratio < 0.88:
                add("format_mismatch", "warning", f"reference does not follow {style.upper()} for this source", offset=p["pos"], expected=expected, found=p["raw"][:200], similarity=round(ratio, 3), key=keys[best])
        d = pr.get("doi") or raw_doi
        if d:
            if not DOI_RE.match(d):
                add("invalid_doi", "error", f"DOI '{d}' is not syntactically valid", offset=p["pos"])
            if d.lower().rstrip(".") in seen_doi:
                add("duplicate_reference", "error", f"duplicate reference (same DOI {d})", offset=p["pos"])
            seen_doi[d.lower().rstrip('.')] = 1
        tk = re.sub(r"\W+", " ", (pr.get("title") or "").lower()).strip()
        if tk:
            if tk in seen_title:
                add("duplicate_reference", "error", f"duplicate reference '{(pr.get('title') or '')[:60]}'", offset=p["pos"])
            seen_title[tk] = 1
        matched_entries.append(entry)
    if style not in NUMERIC and len(parsed) > 1:
        fams = [(lf[0] if lf else "") for lf in listed_fams]
        if fams != sorted(fams):
            first_bad = next(i for i in range(1, len(fams)) if fams[i] < fams[i - 1])
            add("not_alphabetical", "warning", f"{style.upper()} reference lists are alphabetical: '{fams[first_bad]}' comes after '{fams[first_bad - 1]}'", offset=parsed[first_bad]["pos"])
    # --- listed references never cited
    if style not in NUMERIC:
        for p, e in zip(parsed, matched_entries):
            if e["source"]:
                continue
            fam = (p["parsed"].get("authors") or [{}])[0].get("family", "").lower()
            if fam and not any(fam == re.split(r"\s(?:&|and)\s|\set al", n)[0].strip().lower() for n, _, _ in paren + narr):
                add("listed_not_cited", "warning", f"'{p['raw'][:60]}...' is listed but no in-text citation uses '{fam}'", offset=p["pos"])
    # --- direct quotes without page numbers (APA/Harvard/MLA)
    if style in ("apa7", "harvard", "mla9", "chicago"):
        for m in re.finditer(r"[\"“]([^\"”]{25,})[\"”]\s*(\([A-Z][^)]*\d{4}[a-z]?\))", body):
            if not re.search(r"\bpp?\.\s*\d", m.group(2)):
                add("quote_without_page", "warning", "a direct quotation is cited without a page number", offset=m.start(), citation=m.group(2))
    sev = Counter(f["severity"] for f in findings)
    return {"style": style, "citations_found": {"author_date": len(set(paren + narr)), "numeric": len(nums)}, "reference_entries": len(parsed), "sources_in_project": len(refs), "entries": matched_entries,
            "counts": dict(Counter(f["kind"] for f in findings)), "findings": sorted(findings, key=lambda f: (f.get("offset", 10**9), f["kind"])), "ok": sev["error"] == 0 and sev["warning"] == 0, "errors": sev["error"], "warnings": sev["warning"]}
