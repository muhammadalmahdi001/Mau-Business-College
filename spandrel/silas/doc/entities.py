"""DOC011 Document Entity Extraction.

Rule-based extraction that needs no model: e-mail, Kenyan phone numbers, KRA PINs, national-ID mentions, URLs, DOIs, money (KES and other), percentages, dates (ISO, numeric,
textual), course codes, academic years, persons (titles and role cues), organisations (suffix cues + a Kenyan institution gazetteer + acronym expansion) and locations
(all 47 counties, major towns, countries).  Mentions are normalised and merged into entities with aliases, counts and offsets.  With ``use_model`` the model proposes
additional entities, but only those whose text is found verbatim in the document are kept.  Results are stored in ``doc_entities`` for search and linking (DOC023).
"""
from __future__ import annotations
import re
from collections import defaultdict

from ..ai.textkit import PATTERNS, find_quote, parse_date, parse_money
from ..core.security import Principal
from ..core.util import new_id
from ..errors import ValidationError
from .common import DocLLM

COUNTIES = ("Mombasa Kwale Kilifi Tana River Lamu Taita Taveta Garissa Wajir Mandera Marsabit Isiolo Meru Tharaka Nithi Embu Kitui Machakos Makueni Nyandarua Nyeri Kirinyaga Murang'a Kiambu "
            "Turkana West Pokot Samburu Trans Nzoia Uasin Gishu Elgeyo Marakwet Nandi Baringo Laikipia Nakuru Narok Kajiado Kericho Bomet Kakamega Vihiga Bungoma Busia Siaya Kisumu Homa Bay Migori Kisii Nyamira Nairobi")
MULTI_COUNTIES = ["Tana River", "Taita Taveta", "Tharaka Nithi", "West Pokot", "Trans Nzoia", "Uasin Gishu", "Elgeyo Marakwet", "Homa Bay"]
TOWNS = ["Thika", "Eldoret", "Nakuru", "Kisumu", "Mombasa", "Nairobi", "Nyeri", "Meru", "Malindi", "Naivasha", "Kitale", "Machakos", "Kakamega", "Kisii", "Embu", "Garissa", "Kericho", "Nanyuki", "Ruiru", "Kikuyu", "Karatina"]
COUNTRIES = ["Kenya", "Uganda", "Tanzania", "Rwanda", "Ethiopia", "Somalia", "South Sudan", "Nigeria", "South Africa", "Ghana", "United Kingdom", "United States", "China", "India", "Germany"]
LOCATIONS = set(MULTI_COUNTIES + [c for c in COUNTIES.replace(" ".join(MULTI_COUNTIES), "").split()]) | set(TOWNS) | set(COUNTRIES)
ORG_ACRONYMS = {"KRA": "Kenya Revenue Authority", "KNEC": "Kenya National Examinations Council", "TVETA": "Technical and Vocational Education and Training Authority", "CUE": "Commission for University Education",
                "KUCCPS": "Kenya Universities and Colleges Central Placement Service", "HELB": "Higher Education Loans Board", "NSSF": "National Social Security Fund", "NHIF": "National Hospital Insurance Fund",
                "SHA": "Social Health Authority", "CBK": "Central Bank of Kenya", "ICPAK": "Institute of Certified Public Accountants of Kenya", "KASNEB": "Kenya Accountants and Secretaries National Examination Board",
                "NACOSTI": "National Commission for Science, Technology and Innovation", "ODPC": "Office of the Data Protection Commissioner", "KICD": "Kenya Institute of Curriculum Development",
                "MOE": "Ministry of Education", "TSC": "Teachers Service Commission", "KEBS": "Kenya Bureau of Standards", "CAK": "Competition Authority of Kenya", "SACCO": "Savings and Credit Co-operative"}
ORG_SUFFIX = r"(?:Ltd|Limited|Inc|LLC|Company|Co\.|Bank|University|College|Institute|Ministry|Authority|Commission|Council|Board|SACCO|Sacco|Foundation|Association|Society|Committee|Department|School|Hospital|Agency|Services?|Fund|Union|Group|Holdings|Trust|Academy|Centre|Center|Polytechnic)"
ORG_RE = re.compile(rf"\b((?:[A-Z][A-Za-z&'\-]+\s+){{0,5}}{ORG_SUFFIX}(?:\s+of\s+(?:[A-Z][A-Za-z&'\-]+\s?){{1,4}})?)\b")
ORG_OF_RE = re.compile(r"\b((?:Ministry|Department|Commission|Institute|University|Board|Council|Authority)\s+of\s+(?:[A-Z][a-z]+(?:\s+and\s+|\s+)?){1,4})")
TITLE = r"(?:Mr|Mrs|Ms|Miss|Dr|Prof|Hon|Eng|Rev|Sir|Madam|CPA|Cpa|Fr|Sr|Amb)"
PERSON_TITLED = re.compile(rf"\b{TITLE}\.?\s+((?:[A-Z][a-z'\-]+)(?:\s+[A-Z][a-z'\-]+){{0,2}})")
PERSON_ROLE = re.compile(r"(?i:signed by|prepared by|approved by|chaired by|reviewed by|submitted by|trainer|lecturer|principal|registrar|chairperson|director|manager|supervisor|dean|HOD)[:\s,]+((?:[A-Z][a-z'\-]+)(?:\s+[A-Z][a-z'\-]+){1,2})")
COURSE_CODE = re.compile(r"\b([A-Z]{2,5}\s?[-]?\s?\d{3}[A-Z]?)\b")
ACAD_YEAR = re.compile(r"\b(20\d{2})\s?[/\-–]\s?(20\d{2}|\d{2})\b")
NOT_PERSON = {"The", "This", "That", "These", "Those", "Students", "Student", "Fees", "Fee", "Table", "Figure", "Section", "Chapter", "Annual", "General", "Page", "Term", "Semester"}
ENTITY_SCHEMA = {"type": "object", "required": ["entities"], "properties": {"entities": {"type": "array", "items": {"type": "object", "required": ["text", "type"], "properties": {
    "text": {"type": "string", "minLength": 2}, "type": {"type": "string", "enum": ["person", "organization", "location", "date", "money", "product", "event", "course", "other"]}}}}}}


def _norm(etype: str, text: str) -> str:
    t = re.sub(r"\s+", " ", text.strip().strip(".,;:()"))
    if etype == "person":
        t = re.sub(rf"^{TITLE}\.?\s+", "", t)
        return t.lower()
    if etype == "date":
        return parse_date(t) or t.lower()
    if etype == "money":
        v = parse_money(t)
        return f"{v:.2f}" if v is not None else t.lower()
    if etype == "phone":
        d = re.sub(r"\D", "", t)
        return "254" + d[-9:] if len(d) >= 9 else d
    if etype == "organization":
        return t.lower().replace("limited", "ltd")
    return t.lower()


def extract_rules(text: str) -> list[dict]:
    found: list[dict] = []

    def add(etype, m_start, m_end, conf=0.9, display=None, source="rule"):
        raw = display if display is not None else text[m_start:m_end]
        found.append({"type": etype, "text": raw.strip(), "start": m_start, "end": m_end, "confidence": conf, "source": source})
    for key, etype in (("email", "email"), ("phone_ke", "phone"), ("kra_pin", "kra_pin"), ("national_id", "national_id"), ("url", "url"), ("doi", "doi"), ("percent", "percent")):
        for m in PATTERNS[key].finditer(text):
            add(etype, m.start(), m.end())
    for key in ("money_kes", "money_other"):
        for m in PATTERNS[key].finditer(text):
            add("money", m.start(), m.end())
    taken: list[tuple[int, int]] = []
    for key in ("date_text", "date_iso", "date_slash"):
        for m in PATTERNS[key].finditer(text):
            if any(s <= m.start() < e for s, e in taken):
                continue
            if parse_date(m.group(0)) or key == "date_text":
                add("date", m.start(), m.end(), 0.95 if key != "date_slash" else 0.7)
                taken.append((m.start(), m.end()))
    for m in ACAD_YEAR.finditer(text):
        add("academic_year", m.start(), m.end(), 0.9)
    for m in COURSE_CODE.finditer(text):
        if re.search(r"[A-Z]{2,5}\s?-?\s?\d{3}", m.group(1)) and not re.match(r"^(?:KES|USD|ISO|SMS|PDF|KSH)\s?\d", m.group(1)):
            add("course_code", m.start(1), m.end(1), 0.7)
    for m in ORG_RE.finditer(text):
        t = m.group(1).strip()
        if len(t.split()) >= 2 or t.split()[0] in ("SACCO",):
            add("organization", m.start(1), m.end(1), 0.8)
    for m in ORG_OF_RE.finditer(text):
        add("organization", m.start(1), m.end(1), 0.75, m.group(1).strip())
    for ac, full in ORG_ACRONYMS.items():
        for m in re.finditer(rf"\b{ac}\b", text):
            add("organization", m.start(), m.end(), 0.85, ac)
        for m in re.finditer(re.escape(full), text, re.I):
            add("organization", m.start(), m.end(), 0.9)
    for loc in sorted(LOCATIONS, key=len, reverse=True):
        for m in re.finditer(rf"\b{re.escape(loc)}\b(?:\s+County)?", text):
            add("location", m.start(), m.end(), 0.85 if loc not in ("Meru", "Kisii", "Embu") else 0.7)
    for rx, conf in ((PERSON_TITLED, 0.85), (PERSON_ROLE, 0.7)):
        for m in rx.finditer(text):
            nm = m.group(1).strip()
            first = nm.split()[0]
            if first in NOT_PERSON or nm in LOCATIONS or any(w in ("University", "College", "Ltd") for w in nm.split()):
                continue
            add("person", m.start(1), m.end(1), conf, nm)
    return _drop_overlaps(found)


def _drop_overlaps(items: list[dict]) -> list[dict]:
    """Longer, more confident spans win; identical-type duplicates at the same place collapse; money inside a longer match etc. are kept only once."""
    items = sorted(items, key=lambda x: (x["start"], -(x["end"] - x["start"]), -x["confidence"]))
    out: list[dict] = []
    for it in items:
        clash = next((o for o in out if it["start"] < o["end"] and o["start"] < it["end"]), None)
        if clash is None:
            out.append(it)
        elif clash["type"] != it["type"] and it["type"] in ("organization", "person", "location") and clash["type"] in ("location", "organization", "person"):
            if (it["end"] - it["start"], it["confidence"]) > (clash["end"] - clash["start"], clash["confidence"]):
                out[out.index(clash)] = it
    return sorted(out, key=lambda x: x["start"])


def merge_mentions(mentions: list[dict]) -> list[dict]:
    groups: dict[tuple[str, str], dict] = {}
    for m in mentions:
        key = (m["type"], _norm(m["type"], m["text"]))
        g = groups.setdefault(key, {"type": m["type"], "norm": key[1], "name": m["text"], "aliases": set(), "count": 0, "mentions": [], "confidence": 0.0, "sources": set()})
        g["aliases"].add(m["text"])
        g["count"] += 1
        g["mentions"].append({"start": m["start"], "end": m["end"]})
        g["confidence"] = max(g["confidence"], m["confidence"])
        g["sources"].add(m["source"])
        if len(m["text"]) > len(g["name"]):
            g["name"] = m["text"]
    out = []
    for g in groups.values():
        g["aliases"], g["sources"] = sorted(g["aliases"]), sorted(g["sources"])
        out.append(g)
    # acronym <-> expansion: "KRA" and "Kenya Revenue Authority" are one organisation
    orgs = [g for g in out if g["type"] == "organization"]
    for g in list(orgs):
        full = ORG_ACRONYMS.get(g["name"].upper())
        other = next((o for o in orgs if full and o is not g and o["norm"] == full.lower()), None)
        if other:
            other["aliases"] = sorted(set(other["aliases"]) | set(g["aliases"]))
            other["count"] += g["count"]
            other["mentions"] += g["mentions"]
            out.remove(g)
    return sorted(out, key=lambda g: (-g["count"], g["type"], g["norm"]))


class EntityService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db, self.llm = app, reader, app.db, DocLLM(app)

    def extract(self, p: Principal, file_id: str, *, use_model: bool = False, types: list[str] | None = None, save: bool = True) -> dict:
        f = self.reader.load(p, file_id)
        text = f["text"]
        mentions = extract_rules(text)
        model_meta = None
        if use_model:
            sample = text[:12000]
            res = self.llm.structured(p, "entities", "List the named people, organisations, locations, courses, products and events in the DOCUMENT. Copy each entity text exactly as written.",
                                      ENTITY_SCHEMA, context="DOCUMENT:\n" + sample, classification=f["classification"], max_tokens=1200, soft=True)
            dropped = 0
            for e in (res.data or {}).get("entities", []) if isinstance(res.data, dict) else []:
                hit = find_quote(text, e.get("text", ""))
                etype = {"organization": "organization", "person": "person", "location": "location", "date": "date", "money": "money", "course": "course_code"}.get(e.get("type"), e.get("type", "other"))
                if hit and not any(m["start"] <= hit[0] < m["end"] and m["type"] == etype for m in mentions):
                    mentions.append({"type": etype, "text": text[hit[0]:hit[1]], "start": hit[0], "end": hit[1], "confidence": 0.6, "source": "model"})
                elif not hit:
                    dropped += 1
            model_meta = {**res.meta(), "dropped_not_in_text": dropped}
        if types:
            mentions = [m for m in mentions if m["type"] in types]
        ents = merge_mentions(mentions)
        if save:
            self.db.execute("DELETE FROM doc_entities WHERE file_id=?", [file_id])
            for g in ents:
                for m in g["mentions"][:50]:
                    self.db.insert("doc_entities", {"id": new_id("de"), "tenant_id": p.tenant_id, "file_id": file_id, "etype": g["type"], "text": g["name"][:200], "norm": g["norm"][:200],
                                                    "start_char": m["start"], "end_char": m["end"], "source": g["sources"][0], "confidence": g["confidence"]})
        by_type: dict[str, int] = defaultdict(int)
        for g in ents:
            by_type[g["type"]] += 1
        self.reader.history.record(p.tenant_id, file_id, "extract_entities", actor=p.user_id, params={"use_model": use_model}, result={"entities": len(ents), "by_type": dict(by_type)},
                                   model=(model_meta or {}).get("model"), tokens_in=(model_meta or {}).get("tokens", {}).get("in", 0), tokens_out=(model_meta or {}).get("tokens", {}).get("out", 0))
        return {"file_id": file_id, "count": len(ents), "by_type": dict(by_type), "entities": ents, "model": model_meta}

    def find(self, p: Principal, *, etype: str | None = None, query: str | None = None, limit: int = 50) -> list[dict]:
        """Entities across the caller's accessible documents (search by type and/or name)."""
        vis = {f["id"]: f for f in self.reader.acl.visible(p, limit=5000)}
        if not vis:
            return []
        q, a = "SELECT file_id, etype, norm, MAX(text) text, COUNT(*) n FROM doc_entities WHERE tenant_id=?", [p.tenant_id]
        if etype:
            q += " AND etype=?"; a.append(etype)
        if query:
            q += " AND (norm LIKE ? OR lower(text) LIKE ?)"; a += [f"%{query.lower()}%"] * 2
        rows = self.db.query(q + " GROUP BY file_id, etype, norm ORDER BY n DESC LIMIT 1000", a)
        agg: dict[tuple, dict] = {}
        for r in rows:
            if r["file_id"] not in vis:
                continue
            g = agg.setdefault((r["etype"], r["norm"]), {"type": r["etype"], "name": r["text"], "norm": r["norm"], "mentions": 0, "documents": []})
            g["mentions"] += r["n"]
            g["documents"].append({"id": r["file_id"], "title": vis[r["file_id"]]["title"]})
        return sorted(agg.values(), key=lambda g: (-len(g["documents"]), -g["mentions"]))[:limit]

    def relations(self, p: Principal, file_id: str, *, window: int = 200, min_count: int = 1) -> dict:
        """Co-occurrence of people/organisations/locations within `window` characters - who appears with what."""
        ex = self.extract(p, file_id, save=False)
        pts = [(m["start"], g["type"], g["norm"], g["name"]) for g in ex["entities"] if g["type"] in ("person", "organization", "location") for m in g["mentions"]]
        pts.sort()
        pairs: dict[tuple, int] = defaultdict(int)
        for i, a in enumerate(pts):
            for b in pts[i + 1:]:
                if b[0] - a[0] > window:
                    break
                if (a[1], a[2]) != (b[1], b[2]):
                    key = tuple(sorted([(a[1], a[3]), (b[1], b[3])]))
                    pairs[key] += 1
        return {"pairs": [{"a": {"type": k[0][0], "name": k[0][1]}, "b": {"type": k[1][0], "name": k[1][1]}, "count": v} for k, v in sorted(pairs.items(), key=lambda kv: -kv[1]) if v >= min_count][:100]}
