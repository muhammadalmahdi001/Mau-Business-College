"""RES005 Literature Analysis and RES006 Literature Review Assistance.

Analysis builds a structured profile for every source (aim, design, sample, setting, findings, limitations, keywords) from the text itself - each statement is a located sentence - and
then looks across the project: themes (k-means over TF-IDF with distinctive terms as labels), publication trends, design and setting distributions, sample sizes.

Review assistance turns the analysis into a review outline (thematic, chronological or methodological), a source x attribute matrix, and *grounded* section drafts: the model sees only
the evidence items of the sources in that section, and its draft is rejected if it cites a key that is not in the section, states a number that is not in the evidence, or quotes more than
15 consecutive words.  A coverage check reports which sources a draft leaves uncited.
"""
from __future__ import annotations
import math
import re
from collections import Counter, defaultdict
from datetime import date

from ..ai.textkit import cluster_terms, kmeans, nstems, rake, tfidf_vectors
from ..core.security import Principal
from ..core.util import jloads
from ..edu.common import numbers_in
from ..errors import NotFound, ValidationError
from .common import Analyses, Projects, ResLLM, cite_keys_in, sentence_spans, usage
from .evidence import CONTEXTS, EvidenceService, extract_candidates
from .sources import classify_source

AIM_RX = re.compile(r"(?i)\b(?:the (?:aim|objective|purpose|goal) of (?:this|the) (?:study|paper|research|article)|this (?:study|paper|research|article) (?:aims|seeks|examines|investigates|explores|analyses|analyzes|assesses|evaluates|tests)|we (?:aim|seek|examine|investigate|explore|assess|evaluate|test)|to (?:determine|examine|investigate|establish|assess|evaluate|analyse|analyze) the)\b")
SAMPLE_RX = [re.compile(r"(?i)\b(?:n|N)\s*=\s*(\d[\d,]*)"), re.compile(r"(?i)\b(?:sample|total) of (\d[\d,]*)"), re.compile(r"(?i)\b(\d[\d,]*) (?:respondents|participants|students|firms|households|employees|managers|smes|enterprises|interviewees|informants)")]
DRAFT_SCHEMA = {"type": "object", "required": ["draft"], "properties": {"draft": {"type": "string", "minLength": 60}, "claims": {"type": "array", "items": {"type": "string"}}}}


def longest_quote_run(draft: str, source_texts: list[str]) -> int:
    """Longest run of consecutive words of `draft` that appears verbatim in any source text (detects pasted passages)."""
    dw = re.findall(r"\w+", draft.lower())
    best = 0
    for t in source_texts:
        tw = " " + " ".join(re.findall(r"\w+", t.lower())) + " "
        i = 0
        while i < len(dw):
            n = best + 1
            while i + n <= len(dw) and (" " + " ".join(dw[i:i + n]) + " ") in tw:
                best = n
                n += 1
            i += 1
    return best


class LiteratureService:
    def __init__(self, app, projects: Projects, analyses: Analyses, evidence: EvidenceService):
        self.app, self.db, self.pr, self.an, self.ev, self.llm = app, app.db, projects, analyses, evidence, ResLLM(app)

    def _rows(self, pid, ids=None):
        rows = [dict(r) for r in self.db.query("SELECT * FROM res_sources WHERE project_id=? ORDER BY created_at, rowid", [pid])]
        return [r for r in rows if not ids or r["id"] in ids or r["cite_key"] in ids]

    # ---------------------------------------------------------------- RES005
    def profile(self, s: dict) -> dict:
        text, d = s["text"] or "", jloads(s["data"], {})
        cls = jloads(s["classification"], {}) or classify_source(d, text)
        aim = next(({"text": text[a:b].strip(), "start": a, "end": b} for a, b in sentence_spans(text) if AIM_RX.search(text[a:b]) and 20 < b - a < 450), None)
        sample = None
        for rx in SAMPLE_RX:
            m = rx.search(text)
            if m:
                try:
                    sample = {"n": int(m.group(1).replace(",", "")), "evidence": text[max(0, m.start() - 40):m.end() + 40].replace("\n", " ").strip()}
                    break
                except ValueError:
                    pass
        cands = extract_candidates(text, (cls.get("designs") or [{}])[0].get("design"), max_items=60)
        findings = [c for c in cands if c["kind"] in ("finding", "statistic")][:5]
        lims = [c for c in cands if c["kind"] == "limitation"][:3]
        kw = [k for k, _ in rake((d.get("title") or "") + ". " + (d.get("abstract") or "") + " " + text[:3000], 6, 3)]
        setting = [c.title() if len(c) > 4 else c.upper() for c in CONTEXTS if re.search(r"\b" + re.escape(c) + r"\b", text.lower())][:5]
        return {"title": d.get("title"), "year": d.get("year"), "type": cls.get("source_type"), "design": (cls.get("designs") or [{}])[0].get("design"), "design_evidence": (cls.get("designs") or [{}])[0].get("evidence"),
                "disciplines": cls.get("disciplines", []), "aim": aim, "sample": sample, "setting": [x.lower() for x in setting], "findings": [{"text": f["text"], "start": f["start"], "end": f["end"], "polarity": f["polarity"]} for f in findings],
                "limitations": [{"text": l["text"], "start": l["start"], "end": l["end"]} for l in lims], "keywords": kw, "words": len(text.split())}

    def analyze(self, p: Principal, pid: str, sid: str) -> dict:
        self.pr.writable(p, pid)
        rows = self._rows(pid, {sid})
        if not rows:
            raise NotFound("source not found")
        s = rows[0]
        if len(s["text"] or "") < 80:
            raise ValidationError("this source has too little text to analyse (add the abstract or full text)")
        res = {"source_id": s["id"], "cite_key": s["cite_key"], **self.profile(s)}
        self.an.put(p, pid, "literature", s["id"], res)
        self.pr.log(p, pid, "literature.analysed", s["id"], {"design": res["design"]})
        return res

    def analyze_all(self, p: Principal, pid: str) -> dict:
        self.pr.writable(p, pid)
        done, skipped = [], []
        for s in self._rows(pid):
            if len(s["text"] or "") < 80:
                skipped.append({"cite_key": s["cite_key"], "reason": "too little text"})
                continue
            self.analyze(p, pid, s["id"])
            done.append(s["cite_key"])
        return {"analysed": done, "skipped": skipped}

    def themes(self, p: Principal, pid: str, *, k: int | None = None) -> dict:
        self.pr.writable(p, pid)
        rows = [r for r in self._rows(pid) if len(r["text"] or "") >= 80]
        if len(rows) < 3:
            raise ValidationError("need at least 3 sources with text to find themes")
        texts = [(jloads(r["data"], {}).get("title") or "") + " " + (jloads(r["data"], {}).get("abstract") or "") + " " + r["text"][:4000] for r in rows]
        vecs, _ = tfidf_vectors(texts)
        k = k or max(2, min(8, round(math.sqrt(len(rows) / 2))))
        labels = kmeans(vecs, k)
        terms = cluster_terms(texts, labels, 5)
        themes = []
        for c in sorted(set(labels)):
            members = [rows[i] for i in range(len(rows)) if labels[i] == c]
            themes.append({"id": f"t{c + 1}", "label": " / ".join(terms.get(c, [])[:3]) or f"theme {c + 1}", "terms": terms.get(c, []), "sources": [m["id"] for m in members], "cite_keys": [m["cite_key"] for m in members]})
        themes.sort(key=lambda t: -len(t["sources"]))
        res = {"k": k, "themes": themes, "unassigned": [r["cite_key"] for r in self._rows(pid) if r not in rows]}
        self.an.put(p, pid, "themes", None, res)
        self.pr.log(p, pid, "literature.themes", None, {"k": k})
        return res

    def trends(self, p: Principal, pid: str) -> dict:
        self.pr.project(p, pid)
        lits = self.an.all(pid, "literature")
        if not lits:
            raise ValidationError("analyse the sources first")
        by_year = Counter(str(l["year"]) for l in lits if l.get("year"))
        designs, settings = Counter(l["design"] for l in lits if l.get("design")), Counter(s for l in lits for s in l.get("setting", []))
        ns = sorted(l["sample"]["n"] for l in lits if l.get("sample"))
        themes = self.an.get(pid, "themes") or {}
        theme_year: dict[str, Counter] = defaultdict(Counter)
        yr = {l["_subject"]: l.get("year") for l in lits}
        for t in themes.get("themes", []):
            for sid in t["sources"]:
                if yr.get(sid):
                    theme_year[t["label"]][str(yr[sid])] += 1
        years = sorted(int(y) for y in by_year if y.isdigit())
        return {"sources": len(lits), "by_year": dict(sorted(by_year.items())), "span": [years[0], years[-1]] if years else None, "recent_share": round(sum(1 for y in years if y >= date.today().year - 5) / len(years), 2) if years else None,
                "designs": dict(designs), "settings": dict(settings.most_common(10)), "sample_sizes": {"n": len(ns), "min": ns[0], "median": ns[len(ns) // 2], "max": ns[-1]} if ns else None,
                "themes_over_time": {k: dict(sorted(v.items())) for k, v in theme_year.items()}, "design_diversity": round(1 - max(designs.values()) / sum(designs.values()), 2) if designs else None}

    # ---------------------------------------------------------------- RES006
    def outline(self, p: Principal, pid: str, structure: str = "thematic") -> dict:
        self.pr.project(p, pid)
        if structure not in ("thematic", "chronological", "methodological"):
            raise ValidationError("structure must be thematic, chronological or methodological")
        lits = {l["_subject"]: l for l in self.an.all(pid, "literature")}
        if not lits:
            raise ValidationError("analyse the sources first")
        keys = {r["id"]: r["cite_key"] for r in self._rows(pid)}
        sections: list[dict] = []
        if structure == "thematic":
            th = self.an.get(pid, "themes")
            if not th:
                raise ValidationError("run theme analysis first")
            for t in th["themes"]:
                sections.append({"key": t["id"], "title": t["label"].title(), "sources": [keys[s] for s in t["sources"] if s in keys]})
        elif structure == "chronological":
            buckets = defaultdict(list)
            for sid, l in lits.items():
                y = int(l["year"]) if str(l.get("year") or "").isdigit() else None
                label = "Undated" if y is None else f"{(y // 5) * 5}-{(y // 5) * 5 + 4}"
                buckets[label].append(keys.get(sid))
            sections = [{"key": f"p{i}", "title": k, "sources": [x for x in v if x]} for i, (k, v) in enumerate(sorted(buckets.items()), 1)]
        else:
            buckets = defaultdict(list)
            for sid, l in lits.items():
                buckets[(l.get("design") or "unclassified").replace("_", " ")].append(keys.get(sid))
            sections = [{"key": f"m{i}", "title": k.title(), "sources": [x for x in v if x]} for i, (k, v) in enumerate(sorted(buckets.items(), key=lambda kv: -len(kv[1])), 1)]
        for s in sections:
            ev = self.db.query(f"SELECT e.kind FROM res_evidence e JOIN res_sources r ON r.id=e.source_id WHERE e.project_id=? AND r.cite_key IN ({','.join('?' * max(1, len(s['sources'])))}) AND e.kind IN ('finding','statistic','claim')", [pid] + (s["sources"] or [""]))
            s["evidence_items"] = len(ev)
            s["ready"] = len(ev) >= 2
        return {"structure": structure, "sections": sections, "intro": "Introduce the scope, search strategy and inclusion criteria.", "closing": ["Synthesis across sections", "Gaps and contradictions", "Link to the research questions"]}

    def matrix(self, p: Principal, pid: str) -> dict:
        self.pr.project(p, pid)
        lits = self.an.all(pid, "literature")
        keys = {r["id"]: r["cite_key"] for r in self._rows(pid)}
        rows = [{"source": keys.get(l["_subject"]), "year": l.get("year"), "design": l.get("design"), "sample_n": (l.get("sample") or {}).get("n"), "setting": l.get("setting"), "aim": (l.get("aim") or {}).get("text"),
                 "main_finding": (l["findings"][0]["text"] if l.get("findings") else None), "limitation": (l["limitations"][0]["text"] if l.get("limitations") else None)} for l in lits]
        return {"columns": ["source", "year", "design", "sample_n", "setting", "aim", "main_finding", "limitation"], "rows": sorted(rows, key=lambda r: (r["year"] or "", r["source"] or ""))}

    def draft_section(self, p: Principal, pid: str, section_key: str, *, structure: str = "thematic", min_citations: int | None = None) -> dict:
        self.pr.writable(p, pid)
        out = self.outline(p, pid, structure)
        sec = next((s for s in out["sections"] if s["key"] == section_key or s["title"].lower() == section_key.lower()), None)
        if not sec:
            raise NotFound("section not found in the outline")
        if not sec["sources"]:
            raise ValidationError("this section has no sources")
        evid = self.db.query(f"""SELECT e.id, e.text, e.kind, s.cite_key FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=? AND s.cite_key IN ({','.join('?' * len(sec['sources']))})
                                 AND e.kind IN ('finding','statistic','claim','definition') ORDER BY s.cite_key, e.start_char""", [pid] + sec["sources"])
        if len(evid) < 2:
            raise ValidationError("extract evidence from the sources in this section first")
        per = defaultdict(list)
        for e in evid:
            if len(per[e["cite_key"]]) < 4:
                per[e["cite_key"]].append(e["text"])
        allowed = set(per)
        ctx = "\n".join(f"[{k}] " + " ".join(v) for k, v in per.items())
        allowed_nums = {round(n, 2) for e in evid for n in numbers_in(e["text"])}
        need = min_citations if min_citations is not None else max(1, math.ceil(len(allowed) / 2))
        texts = [e["text"] for e in evid] + [r["text"] or "" for r in self.db.query(f"SELECT text FROM res_sources WHERE project_id=? AND cite_key IN ({','.join('?' * len(sec['sources']))})", [pid] + sec["sources"])]

        def validate(d):
            iss = []
            draft = d.get("draft", "")
            used = set(cite_keys_in(draft))
            iss += [f"[{k}] is not a source in this section" for k in used - allowed]
            if len(used & allowed) < need:
                iss.append(f"cite at least {need} different sources from the section")
            bad = sorted({n for n in numbers_in(draft) if round(n, 2) not in allowed_nums and not (1900 <= n <= 2100)})
            if bad:
                iss.append(f"these numbers are not in the evidence: {bad[:5]}")
            if longest_quote_run(draft, texts) > 15:
                iss.append("do not copy more than 15 consecutive words from a source; paraphrase")
            return iss
        r = self.llm.structured(p, "review-section", f"Write one or two paragraphs of a literature review section titled '{sec['title']}'. Synthesise (compare, group, note agreement and disagreement) rather than list. Cite sources only as [cite_key]. Use only the EVIDENCE.",
                                DRAFT_SCHEMA, context="EVIDENCE:\n" + ctx, classification="internal", max_tokens=900, validators=[validate], soft=True)
        d = r.data if isinstance(r.data, dict) else {}
        if not d.get("draft"):
            raise ValidationError("the model did not return a draft")
        issues = validate(d)
        cited = sorted(set(cite_keys_in(d["draft"])) & allowed)
        res = {"section": sec["title"], "draft": d["draft"], "cited": cited, "uncited": sorted(allowed - set(cited)), "issues": issues, "grounded": not issues, "evidence_used": len(evid), "model": r.model}
        self.an.put(p, pid, "review-draft", sec["key"], res, model=r.model)
        self.pr.log(p, pid, "review.drafted", sec["key"], {"grounded": res["grounded"], "cited": len(cited)})
        return res

    def check_draft(self, p: Principal, pid: str, text: str) -> dict:
        self.pr.project(p, pid)
        keys = {r["cite_key"]: r for r in self._rows(pid)}
        used = cite_keys_in(text)
        unknown = sorted(set(used) - set(keys))
        uncited = sorted(set(keys) - set(used))
        ev_nums = {round(n, 2) for e in self.db.query("SELECT text FROM res_evidence WHERE project_id=?", [pid]) for n in numbers_in(e["text"])}
        stray = sorted({n for n in numbers_in(text) if round(n, 2) not in ev_nums and not (1900 <= n <= 2100) and n > 10})
        runs = longest_quote_run(text, [r["text"] or "" for r in keys.values()])
        return {"citations": len(used), "distinct": len(set(used)), "unknown_keys": unknown, "uncited_sources": uncited, "coverage": round(1 - len(uncited) / len(keys), 2) if keys else None, "numbers_not_in_evidence": stray[:10],
                "longest_copied_run_words": runs, "copy_warning": runs > 15, "ok": not unknown and not stray and runs <= 15}
