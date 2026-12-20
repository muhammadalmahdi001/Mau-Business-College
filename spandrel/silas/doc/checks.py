"""DOC012 Document Quality Analysis, DOC013 Document Consistency Checking, DOC014 Document Completeness Checking.

All three are deterministic and return findings with severity, exact character offsets, a message and (where possible) a concrete suggestion.

* quality      - readability, sentence/paragraph length, passive voice, repeated words, spacing/punctuation, unbalanced brackets and quotes, UK/US spelling mix,
                 common misspellings, document-internal typos (rare words one edit away from a frequent word), placeholders, filler phrases, number formatting
* consistency  - table totals, written arithmetic, same item with different amounts, impossible/odd dates (end before start, weekday vs date), terminology variants,
                 name spelling variants, broken cross-references, acronym definition problems, numbering gaps
* completeness - built-in and custom checklists (lesson plan, exam paper, assignment brief, contract, policy, report, proposal, minutes, memo, scheme of work): required
                 sections present and not empty, unfilled placeholders, empty tables, missing signature/date lines
"""
from __future__ import annotations
import difflib
import re
from collections import Counter, defaultdict
from datetime import date

from ..ai.textkit import PATTERNS, parse_date, parse_money
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..edu.common import readability, sentences, words
from ..errors import NotFound, ValidationError
from .structure import split_sections
from .tables import check_totals, parse_number, tables_from_text

SEV_WEIGHT = {"error": 3.0, "warning": 1.0, "info": 0.25}
PLACEHOLDER = re.compile(r"(?i)\b(?:TBD|TBC|TODO|FIXME|XXX+|lorem ipsum)\b|\[(?:insert|name|date|add|enter|to be [a-z ]+|your [a-z ]+)[^\]]{0,40}\]|\?\?\?|_{4,}|<\s*(?:name|date|insert)[^>]*>")
FILLER = {"in order to": "to", "due to the fact that": "because", "at this point in time": "now", "in the event that": "if", "a large number of": "many", "has the ability to": "can",
          "with regard to": "about", "in spite of the fact that": "although", "it is important to note that": "(delete)", "for the purpose of": "for", "prior to": "before", "subsequent to": "after"}
MISSPELL = {"recieve": "receive", "seperate": "separate", "definately": "definitely", "occured": "occurred", "occurence": "occurrence", "accomodate": "accommodate", "adress": "address",
            "begining": "beginning", "beleive": "believe", "calender": "calendar", "commitee": "committee", "concious": "conscious", "dependant": "dependent", "enviroment": "environment",
            "existance": "existence", "goverment": "government", "independant": "independent", "knowlege": "knowledge", "liason": "liaison", "maintainance": "maintenance", "neccessary": "necessary",
            "noticable": "noticeable", "paramater": "parameter", "persistant": "persistent", "priviledge": "privilege", "publically": "publicly", "reccomend": "recommend", "refered": "referred",
            "relevent": "relevant", "responsability": "responsibility", "succesful": "successful", "sucess": "success", "tommorow": "tomorrow", "untill": "until", "wich": "which", "wether": "whether",
            "acheive": "achieve", "assesment": "assessment", "curiculum": "curriculum", "examinaton": "examination", "managment": "management", "accomodation": "accommodation", "agreeement": "agreement"}
UK_US = [("organisation", "organization"), ("centre", "center"), ("analyse", "analyze"), ("programme", "program"), ("behaviour", "behavior"), ("colour", "color"), ("licence", "license"),
         ("favour", "favor"), ("judgement", "judgment"), ("catalogue", "catalog"), ("enrol", "enroll"), ("travelling", "traveling"), ("recognise", "recognize"), ("prioritise", "prioritize")]
TERM_GROUPS = [("student", "learner", "trainee"), ("trainer", "lecturer", "instructor", "tutor"), ("semester", "term"), ("programme", "program")]
PASSIVE = re.compile(r"\b(?:is|are|was|were|be|been|being)\s+(?:\w+ly\s+)?(\w+ed|given|made|taken|shown|known|seen|done|written|held|paid|sent|built|chosen)\b", re.I)


def _finding(kind, sev, start, end, msg, suggestion=None, **extra):
    return {"kind": kind, "severity": sev, "start": start, "end": end, "message": msg, **({"suggestion": suggestion} if suggestion else {}), **extra}


def _levenshtein(a: str, b: str, cap: int = 2) -> int:
    if abs(len(a) - len(b)) > cap:
        return cap + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        if min(cur) > cap:
            return cap + 1
        prev = cur
    return prev[-1]


# ======================================================================================= DOC012 quality
def quality_findings(text: str, structure: dict, *, lang: str | None = "en") -> list[dict]:
    out: list[dict] = []
    english = lang in (None, "en")
    for m in PLACEHOLDER.finditer(text):
        out.append(_finding("placeholder", "error", m.start(), m.end(), f"unfilled placeholder '{m.group(0)}'", "replace it with the real content"))
    for m in re.finditer(r"\b(\w+)\s+\1\b", text, re.I):
        if m.group(1).lower() not in ("had", "that", "very") and not m.group(1).isdigit():
            out.append(_finding("repeated_word", "warning", m.start(), m.end(), f"repeated word '{m.group(1)}'", m.group(1)))
    for m in re.finditer(r"[ \t]+([,.;:!?])|([,;:])(?=[A-Za-z])|([,.;:!?])\3{1,}(?!\.)", text):
        out.append(_finding("punctuation_spacing", "info", m.start(), m.end(), "spacing/punctuation problem"))
    for m in re.finditer(r"(?<=\S)  +(?=\S)", text):
        out.append(_finding("double_space", "info", m.start(), m.end(), "double space"))
    for open_, close in (("(", ")"), ("[", "]")):
        for para in re.finditer(r"[^\n]+(?:\n(?!\n)[^\n]*)*", text):
            seg = para.group(0)
            if seg.count(open_) != seg.count(close) and not re.search(r"^\s*(?:\(?[a-z0-9]+\)|[ivx]+\))", seg):
                out.append(_finding("unbalanced_brackets", "warning", para.start(), min(para.end(), para.start() + 80), f"unbalanced '{open_}{close}'"))
    for para in re.finditer(r"[^\n]+", text):
        if para.group(0).count('"') % 2 == 1:
            out.append(_finding("unbalanced_quotes", "warning", para.start(), min(para.end(), para.start() + 80), "odd number of straight quotation marks"))
    ws_all = [(m.group(0), m.start()) for m in re.finditer(r"[A-Za-z][A-Za-z'\-]+", text)]
    freq = Counter(w.lower() for w, _ in ws_all)
    for w, pos in ws_all:
        fix = MISSPELL.get(w.lower())
        if fix:
            out.append(_finding("misspelling", "error", pos, pos + len(w), f"'{w}' is a common misspelling", fix))
    common = {w for w, c in freq.items() if c >= 3 and len(w) >= 6}
    for w, pos in ws_all:
        lw = w.lower()
        if freq[lw] == 1 and len(lw) >= 6 and lw not in MISSPELL and w[0].islower():
            near = next((c for c in common if _levenshtein(lw, c, 1) <= 1 and c != lw), None)
            if near:
                out.append(_finding("probable_typo", "warning", pos, pos + len(w), f"'{w}' appears once and is one edit from '{near}' used elsewhere", near))
    if english:
        low = text.lower()
        uk = [(a, len(re.findall(rf"\b{a}", low))) for a, _ in UK_US]
        us = [(b, len(re.findall(rf"\b{b}", low))) for _, b in UK_US]
        n_uk, n_us = sum(c for _, c in uk), sum(c for _, c in us)
        if n_uk and n_us:
            minority = "US" if n_us < n_uk else "UK"
            pairs = [(a, b) for (a, ca), (b, cb) in zip(uk, us) if (cb if minority == "US" else ca)]
            for a, b in pairs:
                w = b if minority == "US" else a
                for m in re.finditer(rf"\b{w}\w*", low):
                    out.append(_finding("mixed_spelling", "info", m.start(), m.end(), f"{minority} spelling '{m.group(0)}' in a mostly {'UK' if minority == 'US' else 'US'}-spelling document"))
        for ph, rep in FILLER.items():
            for m in re.finditer(rf"\b{ph}\b", low):
                out.append(_finding("filler_phrase", "info", m.start(), m.end(), f"wordy phrase '{ph}'", rep))
        for sm in re.finditer(r"[^.!?\n]+[.!?]", text):
            ws = len(words(sm.group(0)))
            if ws > 40:
                out.append(_finding("long_sentence", "warning", sm.start(), sm.end(), f"sentence has {ws} words", "split it"))
        for m in PASSIVE.finditer(text):
            out.append(_finding("passive_voice", "info", m.start(), m.end(), "passive construction"))
    for para in re.finditer(r"\S[^\n]*(?:\n(?!\s*\n)[^\n]*)*", text):
        n = len(para.group(0).split())
        if n > 250:
            out.append(_finding("long_paragraph", "warning", para.start(), para.start() + 80, f"paragraph has {n} words", "break it up"))
    for m in re.finditer(r"\b[A-Z]{5,}(?:\s+[A-Z]{3,}){2,}\b", text):
        if not any(h["start"] <= m.start() < h["end"] for h in structure.get("headings", [])):
            out.append(_finding("all_caps", "info", m.start(), m.end(), "long all-capitals phrase"))
    nums = Counter("comma" if re.search(r"\d,\d{3}", m) else "space" if re.search(r"\d \d{3}\b", m) else "plain" for m in re.findall(r"\b\d{1,3}(?:[, ]\d{3})+\b|\b\d{4,}\b", text) if not re.fullmatch(r"(19|20)\d{2}", m))
    if nums["comma"] and (nums["plain"] or nums["space"]):
        out.append(_finding("number_format", "info", 0, 0, f"thousands separators are used inconsistently ({dict(nums)})"))
    heads = structure.get("headings", [])
    for a, b in zip(heads, heads[1:]):
        if not text[a["end"]:b["start"]].strip():
            out.append(_finding("empty_section", "warning", a["start"], a["end"], f"heading '{a['text'][:60]}' has no content before the next heading"))
        if b["level"] > a["level"] + 1:
            out.append(_finding("heading_skip", "info", b["start"], b["end"], f"heading level jumps from {a['level']} to {b['level']}"))
    paras = [(m.start(), re.sub(r"\s+", " ", m.group(0)).strip().lower()) for m in re.finditer(r"\S[^\n]*", text)]
    seen: dict[str, int] = {}
    for pos, pt in paras:
        if len(pt.split()) >= 12:
            if pt in seen:
                out.append(_finding("duplicate_paragraph", "warning", pos, pos + 80, "paragraph repeats earlier text", first_at=seen[pt]))
            else:
                seen[pt] = pos
    return sorted(out, key=lambda x: (x["start"], x["kind"]))


def score_quality(findings: list[dict], word_count: int) -> dict:
    per_k = max(1.0, word_count / 1000)
    pen = sum(SEV_WEIGHT[f["severity"]] for f in findings) / per_k
    score = max(0.0, round(100 - min(100, pen * 2.2), 1))
    return {"score": score, "grade": "A" if score >= 90 else "B" if score >= 80 else "C" if score >= 65 else "D" if score >= 50 else "E", "penalty_per_1000_words": round(pen, 2)}


# ======================================================================================= DOC013 consistency
def _key_before(text: str, pos: int) -> str:
    seg = text[max(0, pos - 90):pos]
    seg = re.split(r"[.;\n:]", seg)[-1] if re.search(r"[.;\n]", seg) else seg
    toks = [t for t in re.findall(r"[a-z]+", seg.lower()) if t not in {"is", "are", "of", "the", "a", "an", "at", "to", "be", "will", "shall", "for", "per", "and", "or", "in", "on", "by", "kes", "ksh", "payable", "amounts", "amount", "equal", "equals", "was", "were", "has", "have", "stands"}]
    return " ".join(toks[-2:])


def consistency_findings(text: str, structure: dict) -> list[dict]:
    out: list[dict] = []
    for t in tables_from_text(text, structure):
        for c in t["total_checks"]:
            if not c["ok"]:
                out.append(_finding("table_total", "error", t["start"], t["end"], f"column '{c['header']}': stated total {c['claimed']:g} but rows add up to {c['computed']:g}", f"{c['computed']:g}", table=t["index"]))
    for m in re.finditer(r"(\d[\d,]*(?:\.\d+)?)\s*([+\-×x*/])\s*(\d[\d,]*(?:\.\d+)?)\s*=\s*(\d[\d,]*(?:\.\d+)?)", text):
        a, op, b, r = (float(m.group(i).replace(",", "")) for i in (1, 3, 4)) if False else (float(m.group(1).replace(",", "")), m.group(2), float(m.group(3).replace(",", "")), float(m.group(4).replace(",", "")))
        calc = {"+": a + b, "-": a - b, "×": a * b, "x": a * b, "*": a * b, "/": (a / b if b else None)}[op]
        if calc is not None and abs(calc - r) > max(0.01 * abs(calc), 0.005):
            out.append(_finding("arithmetic", "error", m.start(), m.end(), f"{m.group(0)} - the result should be {calc:g}", f"{calc:g}"))
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s?%\s+of\s+(?:KES\s?|KSh\.?\s?)?(\d[\d,]*(?:\.\d+)?)\s+(?:is|=|equals|gives)\s+(?:KES\s?|KSh\.?\s?)?(\d[\d,]*(?:\.\d+)?)", text, re.I):
        pct, base, res = float(m.group(1)), float(m.group(2).replace(",", "")), float(m.group(3).replace(",", ""))
        if abs(pct / 100 * base - res) > max(0.01 * res, 0.01):
            out.append(_finding("percent_claim", "error", m.start(), m.end(), f"{pct:g}% of {base:g} is {pct / 100 * base:g}, not {res:g}"))
    amounts: dict[str, list[tuple[float, int, int]]] = defaultdict(list)
    for m in PATTERNS["money_kes"].finditer(text):
        v = parse_money(m.group(0))
        key = _key_before(text, m.start())
        if v is not None and key:
            amounts[key].append((v, m.start(), m.end()))
    for key, items in amounts.items():
        vals = {round(v, 2) for v, _, _ in items}
        if len(vals) > 1 and len(items) >= 2:
            first, other = items[0], next(i for i in items if round(i[0], 2) != round(items[0][0], 2))
            out.append(_finding("conflicting_amounts", "warning", other[1], other[2], f"'{key}' is {first[0]:g} earlier and {other[0]:g} here", first_at=first[1], confidence="heuristic"))
    for m in re.finditer(r"(?i)\b(?:from|between|starting|commencing)\s+(.{3,30}?)\s+(?:to|and|until|till|-)\s+(.{3,30}?)(?=[.,;\n)]|$)", text):
        d1, d2 = parse_date(m.group(1).strip()), parse_date(m.group(2).strip())
        if d1 and d2 and d2 < d1:
            out.append(_finding("date_order", "error", m.start(), m.end(), f"end date {d2} is before start date {d1}"))
    days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    for m in re.finditer(r"(?i)\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)[,\s]+((?:\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?)?[A-Za-z]{3,9}\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(?:19|20)\d{2}|\d{1,2}[/.]\d{1,2}[/.](?:19|20)?\d{2}|\d{4}-\d{2}-\d{2})", text):
        iso = parse_date(m.group(2))
        if iso:
            try:
                y, mo, d = map(int, iso.split("-"))
                actual = days[date(y, mo, d).weekday()]
            except ValueError:
                out.append(_finding("impossible_date", "error", m.start(), m.end(), f"'{m.group(2)}' is not a real calendar date"))
                continue
            if actual != m.group(1).lower():
                out.append(_finding("weekday_mismatch", "error", m.start(), m.end(), f"{iso} is a {actual.title()}, not {m.group(1).title()}", f"{actual.title()} {m.group(2)}"))
    low = text.lower()
    for group in TERM_GROUPS:
        used = {t: len(re.findall(rf"\b{t}\b", low)) for t in group}
        used = {t: n for t, n in used.items() if n}
        if len(used) > 1:
            out.append(_finding("terminology_variants", "info", 0, 0, f"document uses {', '.join(f'{t} ({n})' for t, n in sorted(used.items(), key=lambda kv: -kv[1]))} for similar things; choose one", terms=used))
    names = Counter(m.group(0) for m in re.finditer(r"\b[A-Z][a-z]{3,}(?:\s[A-Z][a-z]{3,})\b", text))
    keys = list(names)
    for i, a in enumerate(keys):
        for b in keys[i + 1:]:
            if a != b and _levenshtein(a.lower(), b.lower(), 1) <= 1 and a.split()[0] != b.split()[0] or (a != b and a.split()[-1] == b.split()[-1] and _levenshtein(a.split()[0].lower(), b.split()[0].lower(), 1) <= 1):
                pos = text.find(b)
                out.append(_finding("name_variants", "warning", pos, pos + len(b), f"'{a}' and '{b}' look like spellings of the same name", a))
    heads = {h.get("number"): h for h in structure.get("headings", []) if h.get("number")}
    cap_labels = {f"{c['kind']} {c['number']}".lower() for c in structure.get("captions", [])}
    for m in re.finditer(r"(?i)\b(?:see|refer to|in|under|per)\s+(section|clause|article|chapter|appendix|annex(?:ure)?)\s+(\d+(?:\.\d+)*|[A-Z])\b", text):
        kind, num = m.group(1).lower(), m.group(2)
        found = num in heads or any(re.search(rf"(?i)\b{kind}\s+{re.escape(num)}\b", h["text"]) for h in structure.get("headings", []))
        if not found and structure.get("headings"):
            out.append(_finding("broken_reference", "warning", m.start(), m.end(), f"{kind} {num} is referred to but no such heading exists"))
    for m in re.finditer(r"(?i)\b(table|figure|chart)\s+(\d+(?:\.\d+)?)\b", text):
        if structure.get("captions") is not None and f"{m.group(1).lower()} {m.group(2)}" not in cap_labels and not re.match(r"(?i)\s*(?:table|figure)\s+\d+\s*[:.\-–]", text[max(0, m.start() - 1):m.end() + 3]):
            if cap_labels or structure.get("tables"):
                out.append(_finding("missing_caption_target", "info", m.start(), m.end(), f"'{m.group(0)}' is mentioned but has no caption in the document"))
    defined = {}
    for m in re.finditer(r"\b([A-Z][A-Za-z]+(?:\s+(?:and\s+|of\s+|for\s+)?[A-Z][A-Za-z]+){1,6})\s*\(\s*([A-Z]{2,8})\s*\)", text):
        ac = m.group(2)
        initials = "".join(w[0] for w in m.group(1).split() if w[0].isupper())
        if ac in defined and defined[ac][0] != m.group(1):
            out.append(_finding("acronym_redefined", "warning", m.start(), m.end(), f"{ac} is defined as '{defined[ac][0]}' and again as '{m.group(1)}'"))
        defined.setdefault(ac, (m.group(1), m.start()))
        if not initials.startswith(ac[:2]) and ac not in initials:
            out.append(_finding("acronym_mismatch", "info", m.start(), m.end(), f"{ac} does not match the initials of '{m.group(1)}'"))
    for ac in {m.group(0) for m in re.finditer(r"\b[A-Z]{3,6}\b", text)} - set(defined) - set(ORG_ACR_COMMON):
        first = re.search(rf"\b{ac}\b", text)
        if len(re.findall(rf"\b{ac}\b", text)) >= 3 and not re.search(rf"\({ac}\)", text) and first:
            out.append(_finding("acronym_undefined", "info", first.start(), first.end(), f"{ac} is used {len(re.findall(rf'{chr(92)}b{ac}{chr(92)}b', text))} times but never defined"))
    for pr in structure.get("numbering_problems", []):
        out.append(_finding(pr["kind"], "warning", pr["offset"], pr["offset"] + len(pr["title"]), f"{pr['kind'].replace('_', ' ')}: {pr['number']}" + (f" (expected {pr['expected']})" if pr.get("expected") else "")))
    return sorted(out, key=lambda x: (x["start"], x["kind"]))


ORG_ACR_COMMON = {"KES", "USD", "PDF", "HTML", "CSV", "TBD", "TBC", "FAQ", "ICT", "ISO", "SMS", "PIN", "VAT", "KRA", "NHIF", "NSSF", "CPA", "HOD", "THE", "AND", "UK", "USA", "ATM", "GDP", "CEO", "MPESA", "LMS", "SACCO", "KNEC", "NOT", "FOR", "ALL"}

# ======================================================================================= DOC014 completeness
CHECKLISTS: dict[str, dict] = {
    "lesson_plan": {"title": "Lesson plan", "items": [
        {"id": "objectives", "label": "Learning objectives", "any": ["objective", "outcome", "by the end"], "min_words": 10}, {"id": "prior", "label": "Prior knowledge", "any": ["prior knowledge", "prerequisite", "previous lesson"], "required": False},
        {"id": "activities", "label": "Teaching activities", "any": ["activit", "procedure", "introduction", "development", "learning experience"], "min_words": 20},
        {"id": "resources", "label": "Resources", "any": ["resource", "materials", "equipment", "textbook"], "min_words": 3}, {"id": "assessment", "label": "Assessment", "any": ["assessment", "evaluation", "check for understanding", "quiz"], "min_words": 5},
        {"id": "duration", "label": "Duration", "any": ["duration", "minutes", "hours", "time allocation"], "min_words": 1}, {"id": "homework", "label": "Homework / follow-up", "any": ["homework", "assignment", "follow-up", "follow up"], "required": False}]},
    "exam_paper": {"title": "Examination paper", "items": [
        {"id": "unit", "label": "Unit / course title or code", "any": ["unit", "course", "paper", "code"]}, {"id": "time", "label": "Time allowed", "any": ["time allowed", "duration", "hours", "minutes"]},
        {"id": "instructions", "label": "Instructions to candidates", "any": ["instruction", "answer all", "answer any", "attempt"], "min_words": 6}, {"id": "marks", "label": "Mark allocation", "any": ["marks", "mark scheme", "total marks"]},
        {"id": "questions", "label": "Questions", "any": ["question"], "min_words": 15}, {"id": "date", "label": "Date or session", "any": ["date", "session", "semester", "term"], "required": False}]},
    "assignment_brief": {"title": "Assignment brief", "items": [
        {"id": "task", "label": "Task description", "any": ["task", "assignment", "instructions"], "min_words": 20}, {"id": "outcomes", "label": "Learning outcomes covered", "any": ["outcome", "objective", "competenc"], "min_words": 5},
        {"id": "deadline", "label": "Submission deadline", "any": ["deadline", "due", "submit by", "submission date"], "min_words": 2}, {"id": "criteria", "label": "Assessment criteria", "any": ["criteria", "rubric", "marking", "marks"], "min_words": 5},
        {"id": "format", "label": "Format and length", "any": ["format", "word count", "pages", "words"], "required": False}, {"id": "integrity", "label": "Academic integrity notice", "any": ["plagiar", "academic integrity", "original work"], "required": False}]},
    "contract": {"title": "Contract / agreement", "items": [
        {"id": "parties", "label": "Parties", "any": ["between", "parties", "party"], "min_words": 5}, {"id": "date", "label": "Date of agreement", "any": ["dated", "date", "effective"], "min_words": 1},
        {"id": "scope", "label": "Scope / services", "any": ["scope", "services", "deliverables", "obligations"], "min_words": 15}, {"id": "payment", "label": "Payment terms", "any": ["payment", "fee", "price", "consideration"], "min_words": 8},
        {"id": "term", "label": "Term and termination", "any": ["term", "termination", "terminate", "duration"], "min_words": 8}, {"id": "law", "label": "Governing law / disputes", "any": ["governing law", "laws of kenya", "dispute", "arbitration", "jurisdiction"], "min_words": 4},
        {"id": "signatures", "label": "Signature block", "any": ["signed", "signature", "witness"], "min_words": 1}]},
    "policy": {"title": "Policy document", "items": [
        {"id": "purpose", "label": "Purpose", "any": ["purpose", "introduction", "background"], "min_words": 12}, {"id": "scope", "label": "Scope", "any": ["scope", "applies to", "applicability"], "min_words": 8},
        {"id": "definitions", "label": "Definitions", "any": ["definition", "means", "interpretation"], "required": False}, {"id": "policy", "label": "Policy statements", "any": ["policy", "shall", "must", "requirements"], "min_words": 30},
        {"id": "roles", "label": "Roles and responsibilities", "any": ["responsib", "roles", "accountab"], "min_words": 10}, {"id": "review", "label": "Review / effective date", "any": ["review", "effective", "approved", "version"], "min_words": 2}]},
    "report": {"title": "Report", "items": [
        {"id": "summary", "label": "Executive summary / abstract", "any": ["summary", "abstract"], "min_words": 40}, {"id": "intro", "label": "Introduction", "any": ["introduction", "background"], "min_words": 40},
        {"id": "method", "label": "Method", "any": ["method", "approach", "procedure"], "min_words": 30}, {"id": "findings", "label": "Findings / results", "any": ["findings", "results", "analysis"], "min_words": 50},
        {"id": "conclusion", "label": "Conclusion", "any": ["conclusion"], "min_words": 25}, {"id": "recommendations", "label": "Recommendations", "any": ["recommendation"], "required": False}, {"id": "references", "label": "References", "any": ["reference", "bibliography"], "min_words": 5}]},
    "proposal": {"title": "Proposal", "items": [
        {"id": "problem", "label": "Problem statement", "any": ["problem", "background", "justification"], "min_words": 40}, {"id": "objectives", "label": "Objectives", "any": ["objective", "aim"], "min_words": 15},
        {"id": "method", "label": "Methodology", "any": ["method", "approach"], "min_words": 40}, {"id": "workplan", "label": "Work plan / timeline", "any": ["work plan", "timeline", "schedule", "gantt"], "min_words": 10},
        {"id": "budget", "label": "Budget", "any": ["budget", "cost"], "min_words": 5}, {"id": "outcomes", "label": "Expected outcomes", "any": ["outcome", "deliverable", "expected"], "min_words": 12}]},
    "minutes": {"title": "Meeting minutes", "items": [
        {"id": "date", "label": "Date and venue", "any": ["date", "venue", "held on", "held at"]}, {"id": "attendance", "label": "Attendance", "any": ["present", "attendance", "apologies", "in attendance"], "min_words": 3},
        {"id": "agenda", "label": "Agenda items", "any": ["agenda", "min "], "min_words": 6}, {"id": "actions", "label": "Action points", "any": ["action", "resolved", "resolution"], "min_words": 5},
        {"id": "next", "label": "Next meeting / AOB", "any": ["next meeting", "any other business", "aob", "adjourn"], "required": False}, {"id": "sign", "label": "Chair signature", "any": ["chair", "signed", "confirmed"], "required": False}]},
    "memo": {"title": "Memo", "items": [
        {"id": "to", "label": "To", "any": ["to:", "to "], "min_words": 1}, {"id": "from", "label": "From", "any": ["from:"], "min_words": 1}, {"id": "date", "label": "Date", "any": ["date:"], "min_words": 1},
        {"id": "subject", "label": "Subject", "any": ["subject:", "re:"], "min_words": 1}]},
}
SIGN_LINE = re.compile(r"(?i)\b(?:signature|signed|sign)\b[:\s_.\-]*(?:_{3,}|\.{4,})?")


def _item_status(item: dict, text: str, secs: list[dict]) -> dict:
    terms = [t.lower() for t in item["any"]]
    min_words = item.get("min_words", 0)
    best = None
    for s in secs:                                                   # 1) a heading that names the item and has body text
        if any(t in s["title"].lower() for t in terms):
            wc = len(s["text"].split())
            cand = {"status": "present" if wc >= min_words else "thin", "where": "heading", "heading": s["title"], "start": s["start"], "words": wc}
            if best is None or wc > best.get("words", 0):
                best = cand
    if best:
        return best
    low = text.lower()                                               # 2) the term appears in running text
    for t in terms:
        i = low.find(t)
        if i >= 0:
            window = text[i:i + 400]
            wc = len(window.split())
            return {"status": "present" if wc >= max(min_words, 1) else "thin", "where": "text", "start": i, "words": min(wc, 60), "matched": t}
    return {"status": "missing"}


def completeness_report(text: str, structure: dict, checklist: dict) -> dict:
    secs = split_sections(text, structure)
    results, got, total = [], 0.0, 0.0
    for item in checklist["items"]:
        r = _item_status(item, text, secs)
        req = item.get("required", True)
        w = 1.0 if req else 0.4
        total += w
        got += w * {"present": 1.0, "thin": 0.5, "missing": 0.0}[r["status"]]
        results.append({"id": item["id"], "label": item["label"], "required": req, **r})
    extra = []
    for m in PLACEHOLDER.finditer(text):
        extra.append(_finding("placeholder", "error", m.start(), m.end(), f"unfilled placeholder '{m.group(0)}'"))
    for t in tables_from_text(text, structure):
        cells = [c for r in t["rows"] for c in r]
        if cells and sum(1 for c in cells if not c.strip()) / len(cells) > 0.3:
            extra.append(_finding("sparse_table", "warning", t["start"], t["end"], f"{round(100 * sum(1 for c in cells if not c.strip()) / len(cells))}% of table cells are empty"))
    if checklist.get("title", "").lower().startswith(("contract", "memo", "minutes")) and not SIGN_LINE.search(text):
        extra.append(_finding("no_signature", "warning", 0, 0, "no signature or sign-off line found"))
    penalty = min(0.3, 0.03 * len([e for e in extra if e["kind"] == "placeholder"]) + 0.05 * len([e for e in extra if e["kind"] != "placeholder"]))
    score = round(max(0.0, (got / total if total else 1.0) - penalty) * 100, 1)
    return {"checklist": checklist["title"], "score": score, "complete": score >= 90 and not any(r["status"] == "missing" and r["required"] for r in results), "items": results,
            "missing": [r["label"] for r in results if r["status"] == "missing" and r["required"]], "thin": [r["label"] for r in results if r["status"] == "thin"], "other_findings": extra}


def guess_checklist(title: str, text: str) -> list[tuple[str, float]]:
    sample = (title + " ") * 3 + text[:3000]
    low = sample.lower()
    cues = {"lesson_plan": ["lesson plan", "lesson objectives", "teaching aids", "lesson"], "exam_paper": ["time allowed", "answer all questions", "examination", "marks"], "assignment_brief": ["assignment", "submission", "marking criteria", "deadline"],
            "contract": ["agreement", "parties", "hereinafter", "witness whereof", "governing law"], "policy": ["policy", "shall", "scope", "purpose"], "report": ["executive summary", "findings", "conclusion", "recommendations"],
            "proposal": ["proposal", "budget", "objectives", "methodology"], "minutes": ["minutes", "apologies", "any other business", "present:"], "memo": ["memo", "memorandum", "to:", "from:", "subject:"]}
    sc = {k: sum(low.count(c) for c in v) for k, v in cues.items()}
    tot = sum(sc.values()) or 1
    return sorted([(k, round(v / tot, 3)) for k, v in sc.items() if v], key=lambda kv: -kv[1])


class CheckService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db = app, reader, app.db

    def quality(self, p: Principal, file_id: str, *, min_severity: str = "info") -> dict:
        f = self.reader.load(p, file_id)
        fs = quality_findings(f["text"], f["structure"], lang=f["language"])
        wc = len(f["text"].split())
        order = ["info", "warning", "error"]
        shown = [x for x in fs if order.index(x["severity"]) >= order.index(min_severity)]
        for x in shown:
            x["excerpt"] = f["text"][max(0, x["start"] - 20):x["end"] + 20].replace("\n", " ")
        counts = Counter(x["kind"] for x in fs)
        rep = {"file_id": file_id, **score_quality(fs, wc), "words": wc, "readability": readability(f["text"]) if f["language"] in (None, "en") else None, "counts": dict(counts), "findings": shown[:500]}
        self.reader.history.record(p.tenant_id, file_id, "quality_analysis", actor=p.user_id, result={"score": rep["score"], "findings": len(fs)})
        return rep

    def consistency(self, p: Principal, file_id: str) -> dict:
        f = self.reader.load(p, file_id)
        fs = consistency_findings(f["text"], f["structure"])
        for x in fs:
            x["excerpt"] = f["text"][max(0, x["start"] - 20):x["end"] + 40].replace("\n", " ")
        rep = {"file_id": file_id, "consistent": not any(x["severity"] == "error" for x in fs), "errors": sum(x["severity"] == "error" for x in fs), "warnings": sum(x["severity"] == "warning" for x in fs),
               "counts": dict(Counter(x["kind"] for x in fs)), "findings": fs[:500]}
        self.reader.history.record(p.tenant_id, file_id, "consistency_check", actor=p.user_id, result={"errors": rep["errors"], "warnings": rep["warnings"]})
        return rep

    # ---- checklists
    def checklists(self, p: Principal) -> list[dict]:
        out = [{"name": k, "title": v["title"], "items": len(v["items"]), "builtin": True} for k, v in CHECKLISTS.items()]
        for r in self.db.query("SELECT name, fields FROM doc_templates WHERE tenant_id=? AND kind='checklist' ORDER BY name", [p.tenant_id]):
            d = jloads(r["fields"], {})
            out.append({"name": r["name"], "title": d.get("title", r["name"]), "items": len(d.get("items", [])), "builtin": False})
        return out

    def save_checklist(self, p: Principal, name: str, title: str, items: list[dict]) -> dict:
        if not re.fullmatch(r"[a-z0-9_\-]{2,40}", name):
            raise ValidationError("name must be 2-40 characters of a-z, 0-9, _ or -")
        if name in CHECKLISTS:
            raise ValidationError("built-in checklists cannot be replaced; choose another name")
        seen = set()
        for it in items:
            if not it.get("id") or not it.get("label") or not isinstance(it.get("any"), list) or not it["any"]:
                raise ValidationError("every item needs id, label and a non-empty 'any' list of terms")
            if it["id"] in seen:
                raise ValidationError(f"duplicate item id '{it['id']}'")
            seen.add(it["id"])
        self.db.execute("DELETE FROM doc_templates WHERE tenant_id=? AND kind='checklist' AND name=?", [p.tenant_id, name])
        self.db.insert("doc_templates", {"id": new_id("dt"), "tenant_id": p.tenant_id, "name": name, "kind": "checklist", "fields": jdumps({"title": title, "items": items}), "builtin": 0, "created_by": p.user_id, "created_at": now()})
        return {"name": name, "items": len(items)}

    def completeness(self, p: Principal, file_id: str, *, checklist: str | None = None, items: list[dict] | None = None) -> dict:
        f = self.reader.load(p, file_id)
        guess = None
        if items:
            cl = {"title": "Custom checklist", "items": items}
        else:
            if not checklist:
                g = guess_checklist(f["title"], f["text"])
                if not g:
                    raise ValidationError("could not tell what kind of document this is; name a checklist", detail={"available": list(CHECKLISTS)})
                checklist, guess = g[0][0], g
            if checklist in CHECKLISTS:
                cl = CHECKLISTS[checklist]
            else:
                r = self.db.one("SELECT fields FROM doc_templates WHERE tenant_id=? AND kind='checklist' AND name=?", [p.tenant_id, checklist])
                if not r:
                    raise NotFound(f"checklist '{checklist}' not found")
                cl = jloads(r["fields"], {})
        rep = completeness_report(f["text"], f["structure"], cl)
        rep.update({"file_id": file_id, "checklist_name": checklist, "guessed_from": guess})
        self.reader.history.record(p.tenant_id, file_id, "completeness_check", actor=p.user_id, params={"checklist": checklist}, result={"score": rep["score"], "missing": rep["missing"]})
        return rep
