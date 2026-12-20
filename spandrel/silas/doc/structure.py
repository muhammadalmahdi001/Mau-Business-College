"""DOC010 Document Structure Recognition.

Works on the canonical text of a document (plus optional hints from format-aware extractors) and recovers: headings with levels (numbered, "Chapter/Section/Article N",
ALL-CAPS, markdown, extractor hints), a nested outline and table of contents, lists, tables (markdown-pipe and whitespace-aligned), figure/table captions, running
headers/footers (lines repeated across pages), page map, numbering consistency problems (gaps, duplicates, skipped levels) and the clause tree of numbered legal text.
Every element carries character offsets into the text so other features can point at exact places.
"""
from __future__ import annotations
import re
from collections import Counter

NUM_HEAD = re.compile(r"^\s*(?P<num>\d{1,2}(?:\.\d{1,2}){0,4})[.)]?\s+(?P<title>[A-Z][^\n]{1,120})$")
WORD_HEAD = re.compile(r"(?i)^\s*(?P<kind>chapter|section|part|article|clause|schedule|appendix|annex(?:ure)?|unit|module|topic)\s+(?P<num>[0-9]+(?:\.[0-9]+)*|[IVXLC]+|[A-Z])\b[\s:.\-–—]*(?P<title>[^\n]{0,120})$")
MD_HEAD = re.compile(r"^(?P<hashes>#{1,6})\s+(?P<title>\S[^\n]*)$")
LIST_ITEM = re.compile(r"^\s*(?:[-*\u2022\u25AA\u25CF]|\(?[a-z]\)|\(?[ivx]+\)|\(?\d{1,2}\)|\d{1,2}\.|[a-z]\.)\s+\S")
CAPTION = re.compile(r"(?i)^\s*(?P<kind>table|figure|fig\.|chart|exhibit)\s+(?P<num>\d+(?:\.\d+)?)\s*[:.\-–]\s*(?P<title>.+)$")
PAGE_NO = re.compile(r"(?i)^\s*(?:page\s+)?\d{1,4}(?:\s*(?:of|/)\s*\d{1,4})?\s*$|^\s*-\s*\d{1,4}\s*-\s*$")
PIPE_ROW = re.compile(r"^\s*\|.*\|\s*$")
SEP_ROW = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$")


def _lines(text: str) -> list[tuple[int, int, str]]:
    out, pos = [], 0
    for ln in text.split("\n"):
        out.append((pos, pos + len(ln), ln))
        pos += len(ln) + 1
    return out


def _is_caps_heading(s: str) -> bool:
    t = s.strip()
    if not (3 <= len(t) <= 80) or t.endswith((".", ",", ";")):
        return False
    letters = [c for c in t if c.isalpha()]
    return len(letters) >= 3 and all(c.isupper() for c in letters) and len(t.split()) <= 9 and not re.fullmatch(r"[\d\W]+", t)


def parse_pipe_table(block: list[str]) -> dict | None:
    rows = []
    for ln in block:
        if SEP_ROW.match(ln):
            continue
        cells = [c.strip() for c in ln.strip().strip("|").split("|")]
        rows.append(cells)
    if len(rows) < 2:
        return None
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    return {"header": rows[0], "rows": rows[1:], "columns": width}


def _aligned_table(block: list[str]) -> dict | None:
    """Whitespace-aligned columns (PDF/plain text): split on 2+ spaces or tabs; accept when >=3 rows agree on the column count (>=2 columns)."""
    split = [re.split(r"\t+|\s{2,}", ln.strip()) for ln in block]
    counts = Counter(len(s) for s in split if len(s) >= 2)
    if not counts:
        return None
    width, n = counts.most_common(1)[0]
    good = [s for s in split if len(s) == width]
    if len(good) < 3 or len(good) / max(1, len(split)) < 0.7:
        return None
    return {"header": good[0], "rows": good[1:], "columns": width}


def analyze(text: str, *, hints: list[dict] | None = None, pages: list[dict] | None = None) -> dict:
    """`hints`: [{"start","end","level","kind"}] from format-aware extraction (e.g. Word heading styles); `pages`: [{"page","start","end"}]."""
    lines = _lines(text)
    hint_by_start = {h["start"]: h for h in (hints or [])}
    heads, lists, tables, captions = [], [], [], []
    i, n = 0, len(lines)
    in_fence = False
    while i < n:
        s, e, ln = lines[i]
        t = ln.strip()
        if t.startswith("```"):
            in_fence = not in_fence
            i += 1
            continue
        if not t or in_fence:
            i += 1
            continue
        hint = hint_by_start.get(s)
        if hint and hint.get("kind") == "heading":
            heads.append({"start": s, "end": e, "text": t, "level": hint.get("level") or 1, "number": (NUM_HEAD.match(ln).group("num") if NUM_HEAD.match(ln) else None), "source": "style"})
            i += 1
            continue
        if PIPE_ROW.match(ln):                                             # markdown / extractor tables
            j = i
            while j < n and PIPE_ROW.match(lines[j][2]):
                j += 1
            tb = parse_pipe_table([x[2] for x in lines[i:j]])
            if tb:
                tables.append({**tb, "start": s, "end": lines[j - 1][1], "kind": "pipe"})
                i = j
                continue
        m = MD_HEAD.match(ln)
        if m:
            heads.append({"start": s, "end": e, "text": m.group("title").strip(), "level": len(m.group("hashes")), "number": None, "source": "markdown"})
            i += 1
            continue
        cap = CAPTION.match(ln)
        if cap:
            captions.append({"start": s, "end": e, "kind": cap.group("kind").lower().rstrip("."), "number": cap.group("num"), "title": cap.group("title").strip()})
            i += 1
            continue
        m = WORD_HEAD.match(ln)
        if m and len(t) <= 110:
            kind = m.group("kind").lower()
            lvl = 1 if kind in ("chapter", "part", "schedule", "appendix", "annex", "annexure", "module", "unit") else 2
            heads.append({"start": s, "end": e, "text": t, "level": lvl, "number": m.group("num"), "source": "keyword", "keyword": kind})
            i += 1
            continue
        m = NUM_HEAD.match(ln)
        if m and not t.endswith((".", ";", ",")) and len(t.split()) <= 14 and not re.match(r"^\d+\.\d+\s+\d", t):
            nxt = lines[i + 1][2].strip() if i + 1 < n else ""
            prev_blank = i == 0 or not lines[i - 1][2].strip()
            if prev_blank or not nxt or len(t) < 70:
                heads.append({"start": s, "end": e, "text": t, "level": m.group("num").count(".") + 1, "number": m.group("num"), "source": "numbering"})
                i += 1
                continue
        if _is_caps_heading(t) and (i == 0 or not lines[i - 1][2].strip()) and not PAGE_NO.match(t):
            heads.append({"start": s, "end": e, "text": t, "level": 1, "number": None, "source": "caps"})
            i += 1
            continue
        if LIST_ITEM.match(ln):                                            # group consecutive list items
            j = i
            items = []
            while j < n and (LIST_ITEM.match(lines[j][2]) or (lines[j][2].startswith("   ") and lines[j][2].strip() and items)):
                if LIST_ITEM.match(lines[j][2]):
                    items.append(lines[j][2].strip())
                j += 1
            if len(items) >= 2:
                ordered = bool(re.match(r"^\s*(?:\(?\d{1,2}[.)]|\(?[a-z][.)]|\(?[ivx]+\))", lines[i][2]))
                lists.append({"start": s, "end": lines[j - 1][1], "items": len(items), "ordered": ordered})
                i = j
                continue
        # whitespace-aligned table: a run of non-blank lines with 2+ space gaps
        if re.search(r"\S(?:\t+|\s{2,})\S", ln):
            j = i
            while j < n and lines[j][2].strip() and re.search(r"\S(?:\t+|\s{2,})\S", lines[j][2]):
                j += 1
            tb = _aligned_table([x[2] for x in lines[i:j]]) if j - i >= 3 else None
            if tb:
                tables.append({**tb, "start": s, "end": lines[j - 1][1], "kind": "aligned"})
                i = j
                continue
        i += 1
    heads = _fix_levels(heads)
    running = _running_lines(text, pages)
    problems = _numbering_problems(heads)
    return {"headings": heads, "outline": _tree(heads), "toc": [{"level": h["level"], "number": h["number"], "title": h["text"], "offset": h["start"], "page": _page_of(h["start"], pages)} for h in heads],
            "lists": lists, "tables": tables, "captions": captions, "running_text": running, "pages": pages or [], "numbering_problems": problems,
            "stats": {"headings": len(heads), "max_depth": max((h["level"] for h in heads), default=0), "tables": len(tables), "lists": len(lists), "captions": len(captions),
                      "sources": dict(Counter(h["source"] for h in heads))}}


def _page_of(offset: int, pages: list[dict] | None) -> int | None:
    for pg in pages or []:
        if pg["start"] <= offset < pg["end"] or (pg["start"] <= offset and pg is (pages or [])[-1]):
            return pg["page"]
    return None


def _fix_levels(heads: list[dict]) -> list[dict]:
    """Caps/keyword headings get a level relative to their neighbours: a numbered 1.2 under a caps heading is level 2."""
    out, last_level = [], 0
    for h in heads:
        h = dict(h)
        if h["source"] == "caps" and out:
            h["level"] = 1
        if h["level"] > last_level + 1 and last_level:
            h["level_jump"] = True
        last_level = h["level"]
        out.append(h)
    return out


def _tree(heads: list[dict]) -> list[dict]:
    root: list[dict] = []
    stack: list[tuple[int, dict]] = []
    for h in heads:
        node = {"title": h["text"], "number": h["number"], "level": h["level"], "start": h["start"], "children": []}
        while stack and stack[-1][0] >= h["level"]:
            stack.pop()
        (stack[-1][1]["children"] if stack else root).append(node)
        stack.append((h["level"], node))
    return root


def _numbering_problems(heads: list[dict]) -> list[dict]:
    out, seen = [], {}
    prev_by_parent: dict[str, int] = {}
    for h in heads:
        num = h.get("number")
        if not num or not re.fullmatch(r"\d+(?:\.\d+)*", num):
            continue
        if num in seen:
            out.append({"kind": "duplicate_number", "number": num, "title": h["text"], "offset": h["start"], "first_title": seen[num]})
        seen[num] = h["text"]
        parts = num.split(".")
        parent, last = ".".join(parts[:-1]), int(parts[-1])
        prev = prev_by_parent.get(parent)
        if prev is not None and last > prev + 1:
            out.append({"kind": "numbering_gap", "number": num, "title": h["text"], "offset": h["start"], "expected": f"{parent + '.' if parent else ''}{prev + 1}"})
        elif prev is None and last > 1 and parent == "":
            out.append({"kind": "numbering_gap", "number": num, "title": h["text"], "offset": h["start"], "expected": "1"})
        if len(parts) > 1 and parent not in {x for x in seen} and parent:
            out.append({"kind": "missing_parent", "number": num, "title": h["text"], "offset": h["start"], "expected_parent": parent})
        prev_by_parent[parent] = last
        prev_by_parent.pop(num, None)
    return out


def _running_lines(text: str, pages: list[dict] | None) -> list[dict]:
    """Running headers/footers: short lines that open/close several different pages, or that repeat verbatim 3+ times at page boundaries."""
    if not pages or len(pages) < 3:
        return []
    firsts, lasts = Counter(), Counter()
    for pg in pages:
        ls = [x.strip() for x in text[pg["start"]:pg["end"]].split("\n") if x.strip()]
        if ls:
            firsts[re.sub(r"\d+", "#", ls[0])] += 1
            lasts[re.sub(r"\d+", "#", ls[-1])] += 1
    out = []
    for kind, c in (("header", firsts), ("footer", lasts)):
        for line, k in c.items():
            if k >= max(3, int(0.6 * len(pages))) and len(line) < 100:
                out.append({"kind": kind, "text": line, "pages": k})
    return out


def section_at(structure: dict, offset: int) -> str:
    """Title of the nearest heading at or before `offset` (breadcrumb for citations)."""
    best = None
    for h in structure.get("headings", []):
        if h["start"] <= offset:
            best = h
        else:
            break
    return best["text"] if best else ""


def breadcrumb(structure: dict, offset: int) -> list[str]:
    trail: list[tuple[int, str]] = []
    for h in structure.get("headings", []):
        if h["start"] > offset:
            break
        while trail and trail[-1][0] >= h["level"]:
            trail.pop()
        trail.append((h["level"], h["text"]))
    return [t for _, t in trail]


def split_sections(text: str, structure: dict) -> list[dict]:
    """Body text per heading: [{"title","level","number","start","end","text"}]; text before the first heading is the 'preamble'."""
    heads = structure.get("headings", [])
    out = []
    first = heads[0]["start"] if heads else len(text)
    if text[:first].strip():
        out.append({"title": "(preamble)", "level": 0, "number": None, "start": 0, "end": first, "text": text[:first].strip()})
    for i, h in enumerate(heads):
        end = heads[i + 1]["start"] if i + 1 < len(heads) else len(text)
        body = text[h["end"]:end].strip()
        out.append({"title": h["text"], "level": h["level"], "number": h.get("number"), "start": h["start"], "end": end, "text": body})
    return out


def clause_tree(text: str, structure: dict) -> list[dict]:
    """Numbered clauses (1., 1.1, (a), (i)) with parent links - legal/policy documents."""
    out, stack = [], []
    for s, e, ln in _lines(text):
        m = re.match(r"^\s*(?P<n>\d+(?:\.\d+)*)[.)]?\s+(?P<t>\S.*)$", ln)
        depth, label = None, None
        if m:
            depth, label = m.group("n").count(".") + 1, m.group("n")
        else:
            m2 = re.match(r"^\s*\((?P<n>[a-z]|[ivx]{1,4})\)\s+(?P<t>\S.*)$", ln)
            if m2:
                depth, label = (4 if re.fullmatch(r"[ivx]{2,4}", m2.group("n")) else 3) , f"({m2.group('n')})"
        if depth is None:
            continue
        while stack and stack[-1]["depth"] >= depth:
            stack.pop()
        node = {"label": label, "depth": depth, "start": s, "end": e, "text": ln.strip()[:240], "parent": stack[-1]["label"] if stack else None}
        out.append(node)
        stack.append(node)
    return out
