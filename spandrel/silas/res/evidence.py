"""RES010 Research Evidence Extraction, RES011 Research Comparison Engine, RES012 Research Gap Identification, RES022 Contradictory Evidence Detection.

Evidence items are *spans of the source text*: every item stores the character offsets and the exact quotation, so nothing can be invented.  Candidates are found by rules (statistics,
findings, definitions, limitations, methods, claims) and may be added by the model, but a model item is kept only if its quotation is found verbatim in the source.  Each item gets a
metric/value/unit when it states a number, a polarity (positive / negative / null result) and a strength derived from the study design and the statistical signals reported.

Comparison aligns sources on design, sample, setting, findings and limitations and compares numeric evidence per metric.  Gap identification builds theme x design and theme x context coverage
matrices, collects explicit "future research" statements from the sources and ranks gaps with their supporting quotes.  Contradiction detection pairs evidence on the same topic and flags numeric
disagreements and opposite directions, noting differences in context, time or design that could explain them; the model may adjudicate but can only downgrade with a stated reason.
"""
from __future__ import annotations
import math
import re
from collections import Counter, defaultdict
from datetime import date

from ..ai.textkit import cosine, find_quote, nstems, rake, tfidf_vectors
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from .common import Analyses, Projects, ResLLM, sentence_spans, usage
from .sources import classify_source

DESIGN_STRENGTH = {"systematic_review": 0.9, "randomised_trial": 0.85, "quasi_experiment": 0.7, "cohort_longitudinal": 0.65, "secondary_data": 0.55, "cross_sectional_survey": 0.5, "mixed_methods": 0.55,
                   "qualitative_interviews": 0.45, "action_research": 0.4, "case_study": 0.4, "content_analysis": 0.4, "ethnography": 0.4, "conceptual_theoretical": 0.25}
KIND_RULES = [
    ("limitation", r"\b(?:limitations?|limited to|further research|more research|future (?:research|studies|work)|should (?:be )?(?:explored|investigated|examined|explore|investigate|examine|test|use)|did not (?:examine|consider|include|account)|could not|not addressed|beyond the scope|only (?:included|covered|focused))\b"),
    ("definition", r"\b(?:is defined as|are defined as|refers? to|we define|is understood as|means that|is the process of)\b"),
    ("method", r"\b(?:we (?:used|conducted|collected|surveyed|interviewed|administered|analysed|analyzed)|a (?:sample|total) of \d+|data (?:was|were) collected|respondents were|participants were|questionnaire was|interviews? (?:was|were) conducted)\b"),
    ("statistic", r"(?:\bp\s*[<=>]\s*0?\.\d+|\b[rR]\s*=\s*-?0?\.\d+|\bn\s*=\s*\d+|\b\d+(?:\.\d+)?\s?%|\bmean\s+(?:of|=)|\b(?:β|beta)\s*=|\bodds ratio|\bOR\s*=|\bt\s*\(\d+\)|\bF\s*\(\d+,)"),
    ("finding", r"\b(?:found that|findings? (?:show|reveal|indicate|suggest)|results? (?:show|reveal|indicate|suggest|demonstrate)|revealed that|showed that|indicated that|(?:was|were|is|are) (?:significantly|positively|negatively) (?:associated|related|correlated)|significant(?:ly)? (?:effect|impact|relationship|difference)|no significant|(?:did not|does not|do not|not) (?:statistically )?significantly|improved|increased|decreased|reduced)\b"),
    ("claim", r"\b(?:argue[sd]? that|suggest(?:s|ed)? that|propose[sd]? that|contend|posit|conclude[sd]? that|it is (?:clear|evident) that)\b")]
POS = ["increase", "increased", "higher", "improve", "improved", "positive", "positively", "gain", "growth", "greater", "enhance", "enhanced", "rise", "rose", "more", "support", "supported", "benefit"]
NEG = ["decrease", "decreased", "lower", "worsen", "worsened", "negative", "negatively", "decline", "declined", "reduce", "reduced", "less", "fall", "fell", "loss", "weaken", "oppose", "harm", "drop"]
NEGATORS = r"\b(?:no|not|never|neither|nor|without|failed to|did not|does not|do not|cannot|insignificant|non-?significant)\b"
UNIT_RX = re.compile(r"(?P<num>-?\d[\d,]*(?:\.\d+)?)\s?(?P<unit>%|percent|per cent|KES|Ksh\.?|shillings|USD|US\$|\$|million|billion|years?|months?|hours?|respondents|participants|students|firms|households)?", re.I)
STOP_METRIC = {"the", "a", "an", "of", "in", "to", "and", "was", "were", "is", "are", "by", "with", "for", "that", "this", "at", "on", "as", "from", "about", "around", "approximately", "only", "some", "had", "has", "have", "which", "who", "their", "its", "our"}
CONTEXTS = ["kenya", "uganda", "tanzania", "rwanda", "ethiopia", "nigeria", "south africa", "ghana", "east africa", "sub-saharan africa", "africa", "nairobi", "mombasa", "kisumu", "nakuru", "thika", "eldoret", "rural", "urban",
            "sacco", "bank", "manufacturing", "retail", "agriculture", "education", "health", "hospitality", "transport", "sme", "msme", "public sector", "private sector", "ngo", "university", "college", "tvet", "secondary school"]
FUTURE = re.compile(r"(?i)\b(?:future (?:research|studies|work)|further (?:research|studies|investigation)|more research|should (?:be )?(?:explored|investigated|examined|tested)|needs? (?:to be )?(?:explored|studied)|remains? (?:unclear|unknown|unexplored)|not (?:been )?(?:addressed|explored))\b")
ADJ_SCHEMA = {"type": "object", "required": ["verdict", "reason"], "properties": {"verdict": {"type": "string", "enum": ["contradict", "compatible", "unclear"]}, "reason": {"type": "string", "minLength": 8}}}
GAP_SCHEMA = {"type": "object", "required": ["gaps"], "properties": {"gaps": {"type": "array", "items": {"type": "object", "required": ["statement", "evidence"], "properties": {"statement": {"type": "string", "minLength": 20}, "evidence": {"type": "array", "items": {"type": "string"}}}}}}}
FIND_SCHEMA = {"type": "object", "required": ["items"], "properties": {"items": {"type": "array", "items": {"type": "object", "required": ["quote", "kind"], "properties": {"quote": {"type": "string"}, "kind": {"type": "string", "enum": ["finding", "claim", "limitation", "definition", "method", "statistic"]}}}}}}


def metric_of(sentence: str, m: re.Match) -> str | None:
    before = re.findall(r"[A-Za-z][A-Za-z\-']+", sentence[:m.start()])
    after = re.findall(r"[A-Za-z][A-Za-z\-']+", sentence[m.end():m.end() + 60])
    toks = [w.lower() for w in before[-6:] if w.lower() not in STOP_METRIC and not re.fullmatch(r"(?:increased|decreased|rose|fell|reached|stood|was|were)", w.lower())][-3:]
    if not toks:
        toks = [w.lower() for w in after[:5] if w.lower() not in STOP_METRIC][:3]
    return " ".join(toks) or None


def polarity_of(s: str) -> str | None:
    low = s.lower()
    neg_ctx = re.search(NEGATORS, low) is not None
    if re.search(r"\b(?:no|not)\s+(?:statistically\s+)?significant|non-?significant|insignificant|failed to (?:find|show)|no (?:evidence|effect|relationship|difference)", low):
        return "null"
    pos = sum(1 for w in POS if re.search(r"\b" + w + r"\b", low))
    neg = sum(1 for w in NEG if re.search(r"\b" + w + r"\b", low))
    if not pos and not neg:
        return None
    if neg_ctx:
        pos, neg = neg, pos
    return "positive" if pos > neg else "negative" if neg > pos else None


def extract_candidates(text: str, design: str | None, *, max_items: int = 120) -> list[dict]:
    out = []
    base = DESIGN_STRENGTH.get(design, 0.35)
    for a, b in sentence_spans(text):
        s = text[a:b]
        if len(s) < 25 or len(s) > 700 or s.strip().endswith("?"):
            continue
        kind = next((k for k, rx in KIND_RULES if re.search(rx, s, re.I)), None)
        if not kind:
            continue
        item = {"kind": kind, "text": s.strip(), "start": a, "end": b, "quote": s, "metric": None, "value": None, "unit": None, "polarity": polarity_of(s) if kind in ("finding", "statistic", "claim") else None}
        if kind in ("statistic", "finding"):
            for m in UNIT_RX.finditer(s):
                u = (m.group("unit") or "").lower()
                if u and u not in ("respondents", "participants", "students", "firms", "households") or (m.group("unit") is None and False):
                    try:
                        item["value"] = float(m.group("num").replace(",", ""))
                    except ValueError:
                        continue
                    item["unit"] = {"percent": "%", "per cent": "%", "ksh": "KES", "ksh.": "KES", "shillings": "KES", "us$": "USD", "$": "USD"}.get(u, u)
                    item["metric"] = metric_of(s, m)
                    break
        strength = base
        if re.search(r"\bp\s*<\s*0?\.0[0-5]", s):
            strength += 0.05
        if re.search(r"\bn\s*=\s*\d{3,}|\b\d{3,}\s+(?:respondents|participants)", s):
            strength += 0.05
        if re.search(r"\b(?:may|might|could|suggests?|appears?|possibly)\b", s, re.I):
            strength -= 0.05
        if kind in ("limitation", "definition", "method"):
            strength = None
        item["strength"] = round(max(0.05, min(0.95, strength)), 2) if strength is not None else None
        out.append(item)
        if len(out) >= max_items:
            break
    return out


class EvidenceService:
    def __init__(self, app, projects: Projects, analyses: Analyses, workspace):
        self.app, self.db, self.pr, self.an, self.ws, self.llm = app, app.db, projects, analyses, workspace, ResLLM(app)

    def _src(self, pid: str, sid: str) -> dict:
        r = self.db.one("SELECT * FROM res_sources WHERE project_id=? AND (id=? OR cite_key=?)", [pid, sid, sid])
        if not r:
            raise NotFound("source not found")
        return dict(r)

    def _pub(self, r: dict) -> dict:
        return {"id": r["id"], "source_id": r["source_id"], "kind": r["kind"], "text": r["text"], "quote": r["quote"], "start": r["start_char"], "end": r["end_char"], "locator": r["locator"], "metric": r["metric"], "value": r["value"], "unit": r["unit"],
                "polarity": r["polarity"], "strength": r["strength"], "tags": jloads(r["tags"], []), "verified": bool(r["verified"])}

    # ---------------------------------------------------------------- RES010
    def extract(self, p: Principal, pid: str, sid: str, *, use_model: bool = False, max_items: int = 120) -> dict:
        self.pr.writable(p, pid)
        s = self._src(pid, sid)
        text = s["text"] or ""
        if len(text) < 80:
            raise ValidationError("this source has too little text to extract evidence from (add the full text or abstract)")
        cls = jloads(s["classification"], {}) or classify_source(jloads(s["data"], {}), text)
        design = (cls.get("designs") or [{}])[0].get("design")
        cands = extract_candidates(text, design, max_items=max_items)
        model_meta, dropped = None, 0
        if use_model:
            r = self.llm.structured(p, "evidence-extract", "List the most important findings, claims and limitations in the SOURCE. For each give 'quote' (an exact sentence or phrase copied from the SOURCE) and 'kind'.", FIND_SCHEMA,
                                    context="SOURCE:\n" + text[:14000], classification="internal", max_tokens=1200, soft=True)
            model_meta = r.meta()
            have = {c["start"] for c in cands}
            for it in (r.data or {}).get("items", []) if isinstance(r.data, dict) else []:
                hit = find_quote(text, it.get("quote", ""))
                if not hit:
                    dropped += 1
                    continue
                a, b = hit
                if any(abs(a - h) < 20 for h in have):
                    continue
                have.add(a)
                seg = text[a:b]
                cands.append({"kind": it["kind"], "text": seg, "start": a, "end": b, "quote": seg, "metric": None, "value": None, "unit": None, "polarity": polarity_of(seg) if it["kind"] in ("finding", "claim") else None,
                              "strength": round(DESIGN_STRENGTH.get(design, 0.35), 2) if it["kind"] in ("finding", "claim", "statistic") else None, "model": True})
        existing = {(r["start_char"]) for r in self.db.query("SELECT start_char FROM res_evidence WHERE source_id=?", [s["id"]])}
        added = []
        for c in cands:
            if c["start"] in existing:
                continue
            eid = new_id("re")
            self.db.insert("res_evidence", {"id": eid, "project_id": pid, "tenant_id": p.tenant_id, "source_id": s["id"], "kind": c["kind"], "text": c["text"][:700], "quote": c["quote"][:700], "start_char": c["start"], "end_char": c["end"],
                                            "locator": f"chars {c['start']}-{c['end']}", "value": c["value"], "unit": c["unit"], "metric": c["metric"], "polarity": c["polarity"], "strength": c["strength"],
                                            "tags": jdumps(["model"] if c.get("model") else []), "verified": 1, "created_by": p.user_id, "created_at": now()})
            added.append(eid)
        self.pr.log(p, pid, "evidence.extracted", s["id"], {"added": len(added), "design": design})
        kinds = Counter(c["kind"] for c in cands)
        return {"source_id": s["id"], "cite_key": s["cite_key"], "design": design, "added": len(added), "already_present": len(cands) - len(added), "by_kind": dict(kinds), "model": model_meta, "dropped_not_in_source": dropped}

    def list(self, p: Principal, pid: str, *, source: str | None = None, kind: str | None = None, tag: str | None = None, q: str | None = None, limit: int = 200) -> list[dict]:
        self.pr.project(p, pid)
        sql, a = "SELECT e.*, s.cite_key FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=?", [pid]
        if source:
            sql += " AND (s.id=? OR s.cite_key=?)"; a += [source, source]
        if kind:
            sql += " AND e.kind=?"; a.append(kind)
        rows = [{**self._pub(r), "cite_key": r["cite_key"]} for r in self.db.query(sql + " ORDER BY s.created_at, e.start_char LIMIT ?", a + [min(limit, 1000)])]
        if tag:
            rows = [r for r in rows if tag in r["tags"]]
        if q:
            rows = [r for r in rows if q.lower() in r["text"].lower()]
        return rows

    def add_manual(self, p: Principal, pid: str, sid: str, quote: str, kind: str = "finding", tags: list[str] | None = None) -> dict:
        self.pr.writable(p, pid)
        s = self._src(pid, sid)
        hit = find_quote(s["text"] or "", quote)
        if not hit:
            raise ValidationError("the quotation was not found in the source text; evidence must be copied exactly from the source")
        if kind not in ("finding", "claim", "limitation", "definition", "method", "statistic"):
            raise ValidationError("kind must be finding, claim, limitation, definition, method or statistic")
        a, b = hit
        seg = s["text"][a:b]
        eid = new_id("re")
        cls = jloads(s["classification"], {})
        design = (cls.get("designs") or [{}])[0].get("design")
        self.db.insert("res_evidence", {"id": eid, "project_id": pid, "tenant_id": p.tenant_id, "source_id": s["id"], "kind": kind, "text": seg[:700], "quote": seg[:700], "start_char": a, "end_char": b, "locator": f"chars {a}-{b}", "value": None, "unit": None, "metric": None,
                                        "polarity": polarity_of(seg) if kind in ("finding", "claim") else None, "strength": DESIGN_STRENGTH.get(design, 0.35) if kind in ("finding", "claim", "statistic") else None, "tags": jdumps(sorted({t.lower() for t in (tags or [])})),
                                        "verified": 1, "created_by": p.user_id, "created_at": now()})
        return self._pub(self.db.one("SELECT * FROM res_evidence WHERE id=?", [eid]))

    def tag(self, p: Principal, pid: str, eid: str, tags: list[str]) -> dict:
        self.pr.writable(p, pid)
        r = self.db.one("SELECT * FROM res_evidence WHERE id=? AND project_id=?", [eid, pid])
        if not r:
            raise NotFound("evidence not found")
        t = sorted({x.strip().lower() for x in tags if re.fullmatch(r"[\w\-]{1,30}", x.strip())})
        self.db.update("res_evidence", {"tags": jdumps(t)}, "id=?", [eid])
        return {**self._pub(r), "tags": t}

    def delete(self, p: Principal, pid: str, eid: str) -> dict:
        self.pr.writable(p, pid)
        self.db.execute("DELETE FROM res_contradictions WHERE project_id=? AND (evidence_a=? OR evidence_b=?)", [pid, eid, eid])
        if not self.db.execute("DELETE FROM res_evidence WHERE id=? AND project_id=?", [eid, pid]):
            raise NotFound("evidence not found")
        return {"deleted": True}

    # ---------------------------------------------------------------- RES011 comparison
    def compare(self, p: Principal, pid: str, source_ids: list[str], *, tolerance: float = 0.2) -> dict:
        self.pr.project(p, pid)
        if not 2 <= len(source_ids) <= 12:
            raise ValidationError("compare between 2 and 12 sources")
        rows = [self._src(pid, s) for s in dict.fromkeys(source_ids)]
        if len(rows) < 2:
            raise ValidationError("give at least two different sources")
        table, texts = [], []
        for s in rows:
            d = jloads(s["data"], {})
            cls = jloads(s["classification"], {}) or classify_source(d, s["text"] or "")
            lit = self.an.get(pid, "literature", s["id"]) or {}
            ev = self.db.query("SELECT kind, text FROM res_evidence WHERE source_id=?", [s["id"]])
            rel = jloads(s["reliability"], {})
            table.append({"source": s["cite_key"], "title": d.get("title"), "year": d.get("year"), "type": cls.get("source_type"), "design": (cls.get("designs") or [{}])[0].get("design"), "sample": lit.get("sample"),
                          "setting": lit.get("setting") or [c for c in CONTEXTS if c in (s["text"] or "").lower()][:4], "aim": lit.get("aim"), "findings": [e["text"][:200] for e in ev if e["kind"] == "finding"][:3],
                          "limitations": [e["text"][:200] for e in ev if e["kind"] == "limitation"][:2], "reliability": rel.get("overall"), "evidence_items": len(ev)})
            texts.append(s["text"] or "")
        vecs, _ = tfidf_vectors(texts)
        sim = [[round(cosine(a, b), 3) for b in vecs] for a in vecs]
        ids = [r["id"] for r in rows]
        by_metric: dict[str, list[dict]] = defaultdict(list)
        for e in self.db.query(f"SELECT * FROM res_evidence WHERE project_id=? AND source_id IN ({','.join('?' * len(ids))}) AND value IS NOT NULL AND metric IS NOT NULL", [pid] + ids):
            by_metric[(e["metric"], e["unit"])].append(e)
        numeric = []
        key_stems = {k: set(nstems(k[0])) for k in by_metric}
        merged: dict[tuple, list] = {}
        for k, es in by_metric.items():
            tgt = next((m for m in merged if m[1] == k[1] and key_stems[m] and len(key_stems[m] & key_stems[k]) / max(1, len(key_stems[m] | key_stems[k])) >= 0.5), k)
            merged.setdefault(tgt, []).extend(es)
        cite = {r["id"]: r["cite_key"] for r in rows}
        for (metric, unit), es in merged.items():
            if len({e["source_id"] for e in es}) < 2:
                continue
            vals = [e["value"] for e in es]
            m = sum(vals) / len(vals)
            sdv = math.sqrt(sum((v - m) ** 2 for v in vals) / (len(vals) - 1)) if len(vals) > 1 else 0
            numeric.append({"metric": metric, "unit": unit, "values": [{"source": cite[e["source_id"]], "value": e["value"], "evidence_id": e["id"], "quote": e["quote"][:160]} for e in es], "min": min(vals), "max": max(vals), "range": max(vals) - min(vals),
                            "mean": round(m, 3), "relative_spread": round((max(vals) - min(vals)) / max(abs(max(vals)), abs(min(vals)), 1e-9), 3), "consistent": (max(vals) - min(vals)) / max(abs(max(vals)), abs(min(vals)), 1e-9) <= tolerance})
        pol = defaultdict(Counter)
        for e in self.db.query(f"SELECT source_id, polarity FROM res_evidence WHERE project_id=? AND source_id IN ({','.join('?' * len(ids))}) AND polarity IS NOT NULL AND kind IN ('finding','statistic','claim')", [pid] + ids):
            pol[cite[e["source_id"]]][e["polarity"]] += 1
        stance = {c: (max(cn, key=cn.get) if cn else None) for c, cn in pol.items()}
        agree = Counter(v for v in stance.values() if v)
        return {"sources": [r["cite_key"] for r in rows], "table": table, "similarity_matrix": {"order": [r["cite_key"] for r in rows], "values": sim}, "numeric_comparison": sorted(numeric, key=lambda x: -x["relative_spread"]),
                "stance_by_source": stance, "agreement": {"tally": dict(agree), "unanimous": len(agree) == 1 and len(stance) == len(rows)}, "common_terms": self._common_terms(texts)}

    @staticmethod
    def _common_terms(texts: list[str]) -> list[str]:
        sets = [set(nstems(t)) for t in texts]
        common = set.intersection(*sets) if sets else set()
        freq = Counter(w for st in sets for w in st)
        return [w for w, _ in sorted(((w, freq[w]) for w in common), key=lambda x: (-len(x[0]), x[0]))][:15]

    # ---------------------------------------------------------------- RES022 contradictions
    def detect_contradictions(self, p: Principal, pid: str, *, tolerance: float = 0.2, adjudicate: bool = False, min_similarity: float = 0.25) -> dict:
        self.pr.writable(p, pid)
        ev = [dict(r) for r in self.db.query("SELECT e.*, s.cite_key, s.data, s.classification, s.text src_text FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=? AND e.kind IN ('finding','statistic','claim')", [pid])]
        if len(ev) < 2:
            return {"candidates": 0, "contradictions": [], "note": "not enough evidence items; extract evidence from at least two sources first"}
        vecs, _ = tfidf_vectors([e["text"] for e in ev])
        found, usage_acc = [], []
        for i in range(len(ev)):
            for j in range(i + 1, len(ev)):
                a, b = ev[i], ev[j]
                if a["source_id"] == b["source_id"]:
                    continue
                sim = cosine(vecs[i], vecs[j])
                kind, sev, detail = None, 0.0, {}
                ma, mb = set(nstems(a["metric"] or "")), set(nstems(b["metric"] or ""))
                if a["value"] is not None and b["value"] is not None and a["unit"] == b["unit"] and ma and mb and len(ma & mb) / len(ma | mb) >= 0.5:
                    rel = abs(a["value"] - b["value"]) / max(abs(a["value"]), abs(b["value"]), 1e-9)
                    if rel > tolerance:
                        kind, sev, detail = "numeric", round(min(1.0, rel), 2), {"metric": a["metric"], "unit": a["unit"], "values": [a["value"], b["value"]], "relative_difference": round(rel, 3)}
                if kind is None and sim >= min_similarity and a["polarity"] and b["polarity"] and {a["polarity"], b["polarity"]} in ({"positive", "negative"}, {"positive", "null"}, {"negative", "null"}):
                    shared = set(nstems(a["text"])) & set(nstems(b["text"]))
                    if len(shared) >= 3:
                        kind, sev, detail = "direction", round(min(1.0, 0.4 + sim), 2), {"polarities": [a["polarity"], b["polarity"]], "shared_terms": sorted(shared)[:8], "similarity": round(sim, 3)}
                if not kind:
                    continue
                da, db_ = jloads(a["data"], {}), jloads(b["data"], {})
                ca = jloads(a["classification"], {}) or classify_source(da, a["src_text"] or ""); cb = jloads(b["classification"], {}) or classify_source(db_, b["src_text"] or "")
                why = []
                ctx_a, ctx_b = {c for c in CONTEXTS if c in (a["text"] + (da.get("title") or "")).lower()}, {c for c in CONTEXTS if c in (b["text"] + (db_.get("title") or "")).lower()}
                if ctx_a and ctx_b and not ctx_a & ctx_b:
                    why.append(f"different settings ({', '.join(sorted(ctx_a))} vs {', '.join(sorted(ctx_b))})")
                try:
                    if abs(int(da.get("year")) - int(db_.get("year"))) >= 8:
                        why.append(f"studies are {abs(int(da['year']) - int(db_['year']))} years apart")
                except (TypeError, ValueError):
                    pass
                d1, d2 = (ca.get("designs") or [{}])[0].get("design"), (cb.get("designs") or [{}])[0].get("design")
                if d1 and d2 and d1 != d2:
                    why.append(f"different designs ({d1.replace('_', ' ')} vs {d2.replace('_', ' ')})")
                item = {"evidence_a": a["id"], "evidence_b": b["id"], "source_a": a["cite_key"], "source_b": b["cite_key"], "kind": kind, "severity": sev, "detail": detail, "quote_a": a["quote"][:220], "quote_b": b["quote"][:220], "possible_explanations": why}
                found.append(item)
        found.sort(key=lambda x: -x["severity"])
        model_meta = None
        if adjudicate and found:
            for it in found[:10]:
                r = self.llm.structured(p, "contradiction-adjudicate", "Do these two statements from different sources contradict each other? Answer contradict, compatible or unclear and give the reason in one sentence.", ADJ_SCHEMA,
                                        context=f"STATEMENT A [{it['source_a']}]: {it['quote_a']}\nSTATEMENT B [{it['source_b']}]: {it['quote_b']}", classification="internal", max_tokens=200, soft=True)
                if isinstance(r.data, dict) and r.data.get("verdict") in ("contradict", "compatible", "unclear"):
                    it["adjudication"] = {"verdict": r.data["verdict"], "reason": r.data["reason"], "model": r.model}
                    if r.data["verdict"] == "compatible":
                        it["severity"] = round(it["severity"] * 0.4, 2)
                model_meta = {"model": r.model}
        saved = 0
        for it in found[:300]:
            a, b = sorted([it["evidence_a"], it["evidence_b"]])
            if self.db.one("SELECT 1 FROM res_contradictions WHERE project_id=? AND evidence_a=? AND evidence_b=? AND kind=?", [pid, a, b, it["kind"]]):
                self.db.update("res_contradictions", {"severity": it["severity"], "detail": jdumps({**it["detail"], "explanations": it["possible_explanations"], "adjudication": it.get("adjudication")})}, "project_id=? AND evidence_a=? AND evidence_b=? AND kind=?", [pid, a, b, it["kind"]])
                continue
            self.db.insert("res_contradictions", {"id": new_id("rcx"), "project_id": pid, "tenant_id": p.tenant_id, "evidence_a": a, "evidence_b": b, "kind": it["kind"], "severity": it["severity"],
                                                  "detail": jdumps({**it["detail"], "explanations": it["possible_explanations"], "adjudication": it.get("adjudication")}), "status": "open", "created_at": now()})
            saved += 1
        self.pr.log(p, pid, "contradictions.detected", None, {"found": len(found), "new": saved})
        return {"candidates": len(ev), "found": len(found), "new": saved, "contradictions": found[:50], "model": model_meta}

    def contradictions(self, p: Principal, pid: str, status: str | None = None) -> list[dict]:
        self.pr.project(p, pid)
        sql, a = "SELECT c.*, ea.quote qa, eb.quote qb, sa.cite_key ka, sb.cite_key kb FROM res_contradictions c JOIN res_evidence ea ON ea.id=c.evidence_a JOIN res_evidence eb ON eb.id=c.evidence_b JOIN res_sources sa ON sa.id=ea.source_id JOIN res_sources sb ON sb.id=eb.source_id WHERE c.project_id=?", [pid]
        if status:
            sql += " AND c.status=?"; a.append(status)
        return [{"id": r["id"], "kind": r["kind"], "severity": r["severity"], "status": r["status"], "source_a": r["ka"], "source_b": r["kb"], "quote_a": r["qa"][:220], "quote_b": r["qb"][:220], "detail": jloads(r["detail"], {})} for r in self.db.query(sql + " ORDER BY c.severity DESC", a)]

    def resolve_contradiction(self, p: Principal, pid: str, cid: str, status: str, note: str = "") -> dict:
        self.pr.writable(p, pid)
        if status not in ("open", "resolved", "dismissed"):
            raise ValidationError("status must be open, resolved or dismissed")
        r = self.db.one("SELECT * FROM res_contradictions WHERE id=? AND project_id=?", [cid, pid])
        if not r:
            raise NotFound("contradiction not found")
        d = jloads(r["detail"], {})
        d["resolution_note"] = note
        self.db.update("res_contradictions", {"status": status, "detail": jdumps(d)}, "id=?", [cid])
        return {"id": cid, "status": status}

    # ---------------------------------------------------------------- RES012 gaps
    def gaps(self, p: Principal, pid: str, *, use_model: bool = False, min_theme_sources: int = 2) -> dict:
        self.pr.project(p, pid)
        lits = self.an.all(pid, "literature")
        if len(lits) < 3:
            raise ValidationError("analyse at least 3 sources (literature analysis) before looking for gaps")
        themes = self.an.get(pid, "themes") or {}
        theme_of: dict[str, list[str]] = defaultdict(list)
        for t in themes.get("themes", []):
            for s in t["sources"]:
                theme_of[s].append(t["label"])
        rows = {r["id"]: r for r in self.db.query("SELECT id, cite_key, data FROM res_sources WHERE project_id=?", [pid])}
        this = date.today().year
        cells: dict[tuple[str, str, str], list[str]] = defaultdict(list)       # (axis, theme, value) -> cite keys
        row_tot, col_tot = defaultdict(Counter), defaultdict(Counter)
        for l in lits:
            sid, key = l["_subject"], rows[l["_subject"]]["cite_key"] if l["_subject"] in rows else None
            if not key:
                continue
            for th in theme_of.get(sid, []) or ["(unthemed)"]:
                for axis, vals in (("design", [l.get("design")] if l.get("design") else []), ("context", l.get("setting") or [])):
                    for v in vals:
                        cells[(axis, th, v)].append(key); row_tot[axis][th] += 1; col_tot[axis][v] += 1
        gaps = []
        for axis in ("design", "context"):
            for th, rt in row_tot[axis].items():
                if rt < min_theme_sources or th == "(unthemed)":
                    continue
                for v, ct in col_tot[axis].items():
                    if ct >= 2 and not cells.get((axis, th, v)):
                        gaps.append({"type": "methodological" if axis == "design" else "contextual", "theme": th, axis: v, "priority": rt + ct,
                                     "statement": f"No source in this project examines '{th}' using {v.replace('_', ' ')}" if axis == "design" else f"'{th}' has not been studied in the {v} context by the sources reviewed",
                                     "support": {"theme_sources": rt, f"{axis}_sources": ct}})
        for t in themes.get("themes", []):
            yrs = [int(rows[s]["data"] and jloads(rows[s]["data"], {}).get("year") or 0) for s in t["sources"] if s in rows and str(jloads(rows[s]["data"], {}).get("year") or "").isdigit()]
            if len(yrs) >= min_theme_sources and max(yrs) <= this - 8:
                gaps.append({"type": "temporal", "theme": t["label"], "priority": len(yrs) + 1, "statement": f"The most recent source on '{t['label']}' is from {max(yrs)}; the evidence base may be out of date", "support": {"latest_year": max(yrs), "sources": len(yrs)}})
        explicit = []
        for e in self.db.query("SELECT e.id, e.quote, e.start_char, s.cite_key FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=? AND e.kind='limitation'", [pid]):
            if FUTURE.search(e["quote"]):
                explicit.append({"evidence_id": e["id"], "source": e["cite_key"], "quote": e["quote"][:260]})
        if explicit:
            vecs, _ = tfidf_vectors([x["quote"] for x in explicit])
            used = set()
            for i in range(len(explicit)):
                if i in used:
                    continue
                grp = [i] + [j for j in range(i + 1, len(explicit)) if j not in used and cosine(vecs[i], vecs[j]) >= 0.3]
                used.update(grp)
                phrases = [ph for ph, _ in rake(" ".join(explicit[k]["quote"] for k in grp), 3, 4)]
                gaps.append({"type": "explicit", "theme": phrases[0] if phrases else "unspecified", "priority": 2 + 2 * len(grp), "statement": f"{len(grp)} source(s) call for further research on {', '.join(phrases[:2]) or 'a related topic'}",
                             "support": {"evidence": [explicit[k] for k in grp]}})
        gaps.sort(key=lambda g: (-g["priority"], g["type"], g.get("theme", "")))
        top = max((g["priority"] for g in gaps), default=1)
        for g in gaps:
            g["score"] = round(g["priority"] / top, 2)
        model_meta = None
        if use_model and gaps:
            allowed = {r["cite_key"] for r in rows.values()}
            facts = "\n".join(f"- ({g['type']}) {g['statement']}" + (" Quotes: " + " | ".join(f"[{x['source']}] {x['quote'][:140]}" for x in g["support"].get("evidence", [])[:2]) if g["type"] == "explicit" else "") for g in gaps[:8])
            r = self.llm.structured(p, "gap-statements", "Write up to 4 research-gap statements for a literature review, using ONLY the GAP FACTS. 'evidence' lists the cite keys in square brackets that support each statement.", GAP_SCHEMA, context="GAP FACTS:\n" + facts,
                                    classification="internal", max_tokens=700, soft=True, validators=[lambda d: [f"unknown cite key {k}" for g in d.get("gaps", []) for k in g.get("evidence", []) if k.strip("[]") not in allowed]])
            model_meta = r.meta()
            if isinstance(r.data, dict):
                ok = [g for g in r.data.get("gaps", []) if all(k.strip("[]") in allowed for k in g.get("evidence", []))]
                for g in ok:
                    g["evidence"] = [k.strip("[]") for k in g["evidence"]]
                model_meta["statements"] = ok
        out = {"sources_analysed": len(lits), "gaps": gaps[:40], "coverage": {"design": {th: dict(Counter({k[2]: len(v) for k, v in cells.items() if k[0] == "design" and k[1] == th})) for th in row_tot["design"]},
                                                                        "context": {th: dict(Counter({k[2]: len(v) for k, v in cells.items() if k[0] == "context" and k[1] == th})) for th in row_tot["context"]}}, "model": model_meta}
        self.an.put(p, pid, "gaps", None, {k: out[k] for k in ("sources_analysed", "gaps")})
        return out
