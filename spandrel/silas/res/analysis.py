"""RES019 Research Document Analysis, RES020 Research Argument Evaluation, RES021 Research Fact Checking.

* document analysis  - IMRaD structure, word allocation, abstract-vs-body numeric consistency, hedging, citation density, uncited quantitative claims, statistical-reporting completeness,
                       figure/table cross-references, research-question coverage in the conclusion, ethics/limitations/data statements, readability
* argument evaluation- segments claims, premises, evidence and counter-arguments from discourse markers and citations; scores support, evidence, balance and clarity; flags fallacy *cues*
                       (hasty generalisation, appeal to authority/popularity, false dilemma, slippery slope, ad hominem, post hoc, circular support, emotive language) with the exact words
* fact checking      - finds checkable claims, retrieves candidate evidence from the project (evidence items, source text), documents and the knowledge base, and decides supported /
                       contradicted / disputed / unverifiable; numeric disagreement is detected deterministically and overrides a model "supported"; a model verdict is kept only with a
                       verbatim quotation from the retrieved passages
"""
from __future__ import annotations
import re
from collections import Counter

from ..ai.textkit import BM25, find_quote, nstems, cosine, tfidf_vectors
from ..core.security import Principal
from ..core.util import jloads
from ..edu.common import numbers_in, readability
from ..errors import NotFound, ValidationError
from .citations import split_manuscript
from .common import Analyses, Projects, ResLLM, sentence_spans
from .evidence import polarity_of
from .sources import classify_source
from .stats import fmt_p

SECTION_ALIASES = {"abstract": ["abstract", "summary"], "introduction": ["introduction", "background"], "literature": ["literature review", "review of literature", "theoretical framework", "conceptual framework", "related work"],
                   "methods": ["method", "methods", "methodology", "research design", "materials and methods", "research methodology"], "results": ["results", "findings", "data analysis", "analysis and findings", "results and discussion"],
                   "discussion": ["discussion", "interpretation"], "conclusion": ["conclusion", "conclusions", "recommendations", "concluding remarks", "summary and conclusion"], "references": ["references", "bibliography", "works cited"]}
HEDGES = re.compile(r"\b(?:may|might|could|possibly|perhaps|suggests?|appears?|seems?|tends? to|likely|probably|potentially|indicates?|generally|approximately|about)\b", re.I)
HEAD_LINE = re.compile(r"(?m)^\s*(?:#{1,4}\s*)?(?:\d+(?:\.\d+)*[.)]?\s*)?([A-Z][A-Za-z &,/\-]{2,60}?)\s*:?\s*$")
CLAIM_MARK = re.compile(r"(?i)\b(?:therefore|thus|hence|consequently|it follows that|this (?:shows|demonstrates|proves|means)|we (?:conclude|argue|contend)|in conclusion|clearly|must|should|is (?:the )?(?:best|worst|main|primary|key))\b")
PREMISE_MARK = re.compile(r"(?i)\b(?:because|since|as|given that|due to|owing to|for example|for instance|such as|in fact|research (?:shows|indicates)|studies (?:show|indicate|found))\b")
COUNTER_MARK = re.compile(r"(?i)\b(?:however|although|though|on the other hand|critics (?:argue|claim)|some (?:argue|believe|claim)|despite|conversely|alternatively|in contrast|it could be argued)\b")
REBUT_MARK = re.compile(r"(?i)\b(?:nevertheless|nonetheless|still|yet|even so|this (?:objection|criticism) (?:overlooks|ignores)|but this)\b")
CITE_RX = re.compile(r"\([A-Z][A-Za-z\-]+(?: (?:&|and) [A-Z][A-Za-z\-]+| et al\.?)?,? (?:19|20)\d{2}[a-z]?(?:, p+\.? ?\d+)?\)|\[\d{1,3}(?:[,\u2013\-]\s*\d{1,3})*\]|\[[a-z]+\d{4}[a-z]?\]")
FALLACIES = [
    ("hasty_generalisation", r"\b(?:all|every|everyone|everybody|always|never|nobody|no one|none)\b[^.]{0,60}\b(?:are|is|do|does|will|have|has|can|cannot|fail|succeed)\b", "universal claim; check that the evidence covers every case"),
    ("appeal_to_authority", r"\b(?:experts|scientists|researchers|studies|analysts|economists|professors) (?:say|agree|show|believe|have shown|have found)\b(?![^.]{0,80}(?:\(|\[))", "authority invoked without a citation"),
    ("appeal_to_popularity", r"\b(?:everyone knows|everybody knows|most people (?:agree|believe|think)|it is (?:common|widely) (?:known|accepted)|nobody (?:would|doubts))\b", "popularity is not evidence"),
    ("false_dilemma", r"\b(?:either\b[^.]{3,80}\bor\b|the only (?:two )?(?:options?|choices?|alternatives?)|there (?:is|are) (?:only )?(?:no|two) (?:other|options?|alternatives?))", "presents two options as the only ones"),
    ("slippery_slope", r"\b(?:will (?:inevitably|certainly) lead to|(?:is|are) bound to (?:lead|result)|the next thing|before long|opens? the floodgates)\b", "a chain of consequences asserted without support"),
    ("ad_hominem", r"\b(?:stupid|idiots?|incompetent|ignorant|corrupt|fools?|liars?|lazy)\b", "attacks people rather than the argument"),
    ("post_hoc", r"\b(?:after (?:the|this)|since (?:the )?introduction of)[^.]{3,80}\b(?:therefore|so|hence|which (?:caused|proves))\b", "sequence treated as cause"),
    ("emotive_language", r"\b(?:shocking|devastating|disastrous|tragic|outrageous|terrible|catastrophic|miracle|horrific)\b", "emotive wording in place of evidence")]
FACT_SCHEMA = {"type": "object", "required": ["verdict", "quote"], "properties": {"verdict": {"type": "string", "enum": ["supported", "contradicted", "insufficient"]}, "quote": {"type": "string"}, "explanation": {"type": "string"}}}


def split_sections(text: str) -> list[dict]:
    heads = []
    for m in HEAD_LINE.finditer(text):
        name = m.group(1).strip().lower()
        for key, aliases in SECTION_ALIASES.items():
            if name in aliases or any(name.startswith(a + " ") for a in aliases if len(a) > 5):
                heads.append((key, m.start(), m.end(), m.group(1).strip()))
                break
    out = []
    for i, (key, s, e, label) in enumerate(heads):
        end = heads[i + 1][1] if i + 1 < len(heads) else len(text)
        out.append({"key": key, "label": label, "start": s, "end": end, "text": text[e:end].strip()})
    return out


def analyze_manuscript(text: str) -> dict:
    words_total = len(text.split())
    if words_total < 150:
        raise ValidationError("the text is too short to analyse as a research document (need at least 150 words)")
    secs = split_sections(text)
    by = {s["key"]: s for s in secs}
    findings: list[dict] = []

    def add(kind, sev, msg, **kw):
        findings.append({"kind": kind, "severity": sev, "message": msg, **kw})
    body, _, _ = split_manuscript(text)
    body_words = max(1, len(body.split()))
    alloc = {s["key"]: {"words": len(s["text"].split()), "percent": round(100 * len(s["text"].split()) / words_total, 1)} for s in secs}
    for need in ("introduction", "methods", "results", "discussion", "conclusion", "references"):
        if need not in by:
            add("missing_section", "warning" if need not in ("references",) else "error", f"no '{need}' section found")
    if "abstract" in by:
        aw = len(by["abstract"]["text"].split())
        if aw < 100 or aw > 300:
            add("abstract_length", "info", f"the abstract has {aw} words (typical range 150-250)")
        abs_nums = {round(n, 2) for n in numbers_in(by["abstract"]["text"]) if not (1900 <= n <= 2100)}
        rest = text.replace(by["abstract"]["text"], "")
        rest_nums = {round(n, 2) for n in numbers_in(rest)}
        missing = sorted(abs_nums - rest_nums)
        if missing:
            add("abstract_number_mismatch", "error", f"numbers in the abstract that appear nowhere else in the paper: {missing[:6]}")
        for part, rx in (("aim", r"aim|objective|purpose|examine|investigate"), ("method", r"method|survey|interview|sample|design"), ("result", r"result|found|show|reveal"), ("conclusion", r"conclu|implication|recommend")):
            if not re.search(rx, by["abstract"]["text"], re.I):
                add("abstract_part_missing", "info", f"the abstract does not seem to state the {part}")
    elif "introduction" in by:
        add("no_abstract", "warning", "no abstract found")
    kw = re.search(r"(?im)^\s*keywords?\s*[:\-]\s*(.+)$", text)
    if not kw:
        add("no_keywords", "info", "no keyword line found")
    # --- claims and citations
    cites = CITE_RX.findall(body)
    density = round(1000 * len(cites) / body_words, 1)
    if density < 3 and body_words > 800:
        add("low_citation_density", "warning", f"{density} citations per 1,000 words; academic writing usually has more")
    uncited = []
    for sec in secs:
        if sec["key"] not in ("introduction", "literature", "discussion"):
            continue
        for a, b in sentence_spans(sec["text"]):
            s = sec["text"][a:b]
            if re.search(r"\b\d+(?:\.\d+)?\s?%|\b(?:increased|decreased|grew|doubled|majority|most|study|studies|research)\b", s, re.I) and not CITE_RX.search(s) and len(s) > 40:
                uncited.append({"section": sec["key"], "text": s.strip()[:200], "start": sec["start"] + a})
    if len(uncited) >= 3:
        add("uncited_claims", "warning", f"{len(uncited)} factual statements in the introduction/discussion have no citation", examples=uncited[:5])
    hedges = len(HEDGES.findall(body))
    hedge_rate = round(100 * hedges / body_words, 2)
    if "discussion" in by:
        dh = len(HEDGES.findall(by["discussion"]["text"])) / max(1, len(by["discussion"]["text"].split())) * 100
        if dh < 0.3:
            add("overconfident_discussion", "info", "the discussion contains almost no hedging; interpretations of correlational data should be tentative")
    # --- statistics reporting
    res_text = by.get("results", {}).get("text", "") + " " + by.get("discussion", {}).get("text", "")
    stats = {"p_values": len(re.findall(r"\bp\s*[<=>]\s*\.?\d", res_text)), "effect_sizes": len(re.findall(r"\b(?:d|r|eta|η2?|R2|R²|β|beta|OR|Cohen's d|Cramér's V|V)\s*=", res_text)), "confidence_intervals": len(re.findall(r"\b9[059]\s?%\s?(?:CI|confidence)", res_text, re.I)),
             "tests_without_df": len(re.findall(r"\b[tF]\s*=\s*-?\d", res_text)) - len(re.findall(r"\b[tF]\s*\(\s*\d", res_text))}
    if stats["p_values"] and not stats["effect_sizes"] and not stats["confidence_intervals"]:
        add("no_effect_sizes", "warning", "p-values are reported without any effect size or confidence interval")
    if stats["tests_without_df"] > 0:
        add("tests_without_df", "warning", f"{stats['tests_without_df']} test statistic(s) reported without degrees of freedom")
    # --- figures and tables
    caps = {(m.group(1).lower(), m.group(2)) for m in re.finditer(r"(?im)^\s*(table|figure|fig\.)\s+(\d+)\s*[:.\-–]", text)}
    refs = {(m.group(1).lower().replace("fig.", "figure"), m.group(2)) for m in re.finditer(r"(?i)\b(table|figure|fig\.)\s+(\d+)\b", body)}
    caps = {(k.replace("fig.", "figure"), n) for k, n in caps}
    for k, n in sorted(refs - caps):
        add("missing_caption", "info", f"{k} {n} is referred to but has no caption in the document")
    mentions_body = re.sub(r"(?im)^\s*(?:table|figure|fig\.)\s+\d+\s*[:.\-–].*$", "", body)
    for k, n in sorted(caps):
        if len(re.findall(rf"(?i)\b{'fig\\.|figure' if k == 'figure' else k}\s+{n}\b", mentions_body)) < 1:
            add("unreferenced_caption", "info", f"{k} {n} has a caption but is never mentioned in the text")
    # --- research questions
    rqs = [m.group(0).strip() for m in re.finditer(r"(?im)(?:^|\n)\s*(?:RQ\s?\d|research question\s?\d?)[:.\s]+([^\n?]{15,200}\??)", text)]
    rq_terms = [set(nstems(q)) for q in rqs]
    if rqs and "conclusion" in by:
        con = set(nstems(by["conclusion"]["text"]))
        for q, t in zip(rqs, rq_terms):
            if t and len(t & con) / len(t) < 0.4:
                add("rq_not_answered", "warning", f"research question not clearly addressed in the conclusion: '{q[:100]}'")
    for name, rx, sev in (("limitations", r"limitations?\b", "warning"), ("ethics", r"ethic|informed consent|nacosti|confidential", "info"), ("data_availability", r"data availability|available (?:on|upon) request|data (?:are|is) available", "info")):
        if not re.search(rx, text, re.I):
            add(f"no_{name}", sev, f"no {name.replace('_', ' ')} statement found")
    cls = classify_source({"title": ""}, text)
    sc = 100.0 - 6 * sum(1 for f in findings if f["severity"] == "error") - 3 * sum(1 for f in findings if f["severity"] == "warning") - 1 * sum(1 for f in findings if f["severity"] == "info")
    return {"words": words_total, "sections": [{k: v for k, v in s.items() if k != "text"} | {"words": len(s["text"].split())} for s in secs], "allocation": alloc, "design_detected": (cls["designs"] or [{}])[0].get("design"), "citations": {"count": len(cites), "per_1000_words": density},
            "hedging_per_100_words": hedge_rate, "statistics_reporting": stats, "research_questions": rqs, "readability": readability(body), "findings": findings, "score": round(max(0.0, sc), 1),
            "summary": f"{len([f for f in findings if f['severity'] == 'error'])} error(s), {len([f for f in findings if f['severity'] == 'warning'])} warning(s)"}


def evaluate_argument(text: str) -> dict:
    if len(text.split()) < 40:
        raise ValidationError("the text is too short to evaluate (need at least 40 words)")
    paras = [(m.start(), m.group(0)) for m in re.finditer(r"\S[^\n]*(?:\n(?!\s*\n)[^\n]*)*", text)]
    units, claims = [], []
    for pstart, para in paras:
        sents = [(pstart + a, pstart + b) for a, b in sentence_spans(para)]
        for idx, (a, b) in enumerate(sents):
            s = text[a:b]
            role = []
            if CLAIM_MARK.search(s) or idx == len(sents) - 1 and len(sents) > 2:
                role.append("claim")
            if PREMISE_MARK.search(s):
                role.append("premise")
            if CITE_RX.search(s) or re.search(r"\b\d+(?:\.\d+)?\s?%|\baccording to\b|\b(?:19|20)\d{2}\b", s):
                role.append("evidence")
            if COUNTER_MARK.search(s):
                role.append("counter")
            if REBUT_MARK.search(s) and "counter" not in role:
                role.append("rebuttal")
            if not role and idx == 0 and len(sents) > 1:
                role.append("claim")
            u = {"start": a, "end": b, "text": s.strip(), "roles": role, "paragraph": pstart}
            units.append(u)
            if "claim" in role:
                claims.append(u)
    for c in claims:
        support = [u for u in units if u["paragraph"] == c["paragraph"] and u is not c and ("premise" in u["roles"] or "evidence" in u["roles"]) and u["start"] < c["start"] + 600]
        c["support"] = [{"start": u["start"], "text": u["text"][:160], "kind": "evidence" if "evidence" in u["roles"] else "premise"} for u in support[:4]]
        c["supported"] = bool(support)
        c["has_evidence"] = any("evidence" in u["roles"] for u in support) or "evidence" in c["roles"]
    fall = []
    for name, rx, why in FALLACIES:
        for m in re.finditer(rx, text, re.I):
            fall.append({"type": name, "start": m.start(), "end": m.end(), "text": text[max(0, m.start() - 20):m.end() + 20].replace("\n", " "), "why": why})
    circular = []
    for c in claims:
        for sp in c["support"]:
            va, vb = tfidf_vectors([c["text"], sp["text"]])[0]
            if cosine(va, vb) >= 0.8:
                circular.append({"claim": c["text"][:120], "premise": sp["text"][:120]})
                fall.append({"type": "circular_support", "start": c["start"], "end": c["end"], "text": c["text"][:120], "why": "the supporting statement repeats the claim"})
    nclaims = max(1, len(claims))
    counters = [u for u in units if "counter" in u["roles"]]
    rebuts = [u for u in units if "rebuttal" in u["roles"]]
    hedge = len(HEDGES.findall(text)) / max(1, len(text.split())) * 100
    sc_support = 100 * sum(1 for c in claims if c["supported"]) / nclaims
    sc_evidence = 100 * sum(1 for c in claims if c["has_evidence"]) / nclaims
    sc_balance = 0 if not counters else 60 + (40 if rebuts else 0)
    sc_clarity = max(0, 100 - 12 * len(fall))
    total = round(0.3 * sc_support + 0.3 * sc_evidence + 0.2 * sc_balance + 0.2 * sc_clarity, 1)
    adv = []
    unsupported = [c for c in claims if not c["supported"]]
    if unsupported:
        adv.append(f"{len(unsupported)} claim(s) have no premise or evidence in the same paragraph, e.g. '{unsupported[0]['text'][:90]}'")
    if claims and sc_evidence < 50:
        adv.append("fewer than half of the claims are backed by data or citations")
    if not counters:
        adv.append("no counter-argument is considered; acknowledging and answering an objection strengthens the argument")
    elif not rebuts:
        adv.append("an objection is mentioned but not answered")
    if fall:
        adv.append("wording matches typical fallacy patterns: " + ", ".join(sorted({f['type'].replace('_', ' ') for f in fall})))
    return {"claims": [{"start": c["start"], "end": c["end"], "text": c["text"][:240], "supported": c["supported"], "has_evidence": c["has_evidence"], "support": c["support"]} for c in claims[:40]], "counter_arguments": [u["text"][:160] for u in counters[:10]],
            "rebuttals": [u["text"][:160] for u in rebuts[:10]], "fallacy_cues": fall[:40], "circular": circular[:5], "scores": {"support": round(sc_support, 1), "evidence": round(sc_evidence, 1), "balance": sc_balance, "clarity": sc_clarity, "overall": total},
            "hedging_per_100_words": round(hedge, 2), "advice": adv, "caveat": "Pattern-based screening of argument structure; fallacy cues are prompts to re-read, not rulings."}


class AnalysisService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an, self.llm = app, app.db, projects, analyses, ResLLM(app)

    def _doc_text(self, p, pid, document_id) -> str:
        d = self.db.one("SELECT * FROM res_documents WHERE id=? AND project_id=?", [document_id, pid])
        if not d:
            raise NotFound("document not found in this project")
        return self.app.res.vcs.get(p, document_id)["content"]

    def document(self, p: Principal, pid: str | None, *, text: str | None = None, document_id: str | None = None) -> dict:
        p.require("res.use")
        if pid:
            self.pr.project(p, pid)
        if document_id:
            if not pid:
                raise ValidationError("document_id needs a project_id")
            text = self._doc_text(p, pid, document_id)
        if not text:
            raise ValidationError("provide text or a document_id")
        res = analyze_manuscript(text)
        if pid:
            self.an.put(p, pid, "document-analysis", document_id, {k: res[k] for k in ("score", "summary", "words")})
            self.pr.log(p, pid, "document.analysed", document_id, {"score": res["score"]})
        return res

    def argument(self, p: Principal, pid: str | None, *, text: str | None = None, document_id: str | None = None) -> dict:
        p.require("res.use")
        if document_id and pid:
            self.pr.project(p, pid)
            text = self._doc_text(p, pid, document_id)
        if not text:
            raise ValidationError("provide text or a document_id")
        res = evaluate_argument(text)
        if pid:
            self.an.put(p, pid, "argument", document_id, {"scores": res["scores"], "advice": res["advice"]})
        return res

    # ---------------------------------------------------------------- RES021
    def check_worthy(self, text: str, limit: int = 10) -> list[dict]:
        out = []
        for a, b in sentence_spans(text):
            s = text[a:b].strip()
            if len(s) < 30 or s.endswith("?"):
                continue
            score = 0
            score += 2 if re.search(r"\b\d[\d,]*(?:\.\d+)?\s?(?:%|percent|million|billion|KES|Ksh|USD)", s, re.I) else 0
            score += 1 if re.search(r"\b(?:19|20)\d{2}\b", s) else 0
            score += 1 if re.search(r"\b(?:increased|decreased|grew|fell|rose|doubled|highest|lowest|majority|most|more than|less than|caused|led to|is|are|was|were)\b", s, re.I) else 0
            score += 1 if re.search(r"\b[A-Z][a-z]+ (?:Act|Authority|Bank|University|Commission)\b", s) else 0
            if score >= 2:
                out.append({"text": s, "start": a, "end": b, "score": score})
        return sorted(out, key=lambda c: -c["score"])[:limit]

    def _evidence_pool(self, p: Principal, pid: str | None) -> list[dict]:
        pool = []
        if pid:
            for e in self.db.query("SELECT e.id, e.text, e.metric, e.value, e.unit, s.cite_key FROM res_evidence e JOIN res_sources s ON s.id=e.source_id WHERE e.project_id=?", [pid]):
                pool.append({"ref": f"[{e['cite_key']}]", "text": e["text"], "kind": "evidence", "metric": e["metric"], "value": e["value"], "unit": e["unit"]})
            for s in self.db.query("SELECT cite_key, text FROM res_sources WHERE project_id=?", [pid]):
                for a, b in sentence_spans(s["text"] or ""):
                    if b - a > 40:
                        pool.append({"ref": f"[{s['cite_key']}]", "text": s["text"][a:b].strip(), "kind": "source", "metric": None, "value": None, "unit": None})
        try:
            for d in self.app.doc.reader.acl.visible(p, limit=40):
                for a, b in sentence_spans(d["text"][:60000]):
                    if b - a > 40:
                        pool.append({"ref": f"doc:{d['title']}", "text": d["text"][a:b].strip(), "kind": "document", "metric": None, "value": None, "unit": None})
        except Exception:
            pass
        return pool[:20000]

    def check_claim(self, p: Principal, claim: str, pool: list[dict], *, pid: str | None, use_model: bool, extra: list[dict] | None = None) -> dict:
        pool = pool + (extra or [])
        cstems = set(nstems(claim))
        cnums = [round(n, 2) for n in numbers_in(claim) if not (1900 <= n <= 2100)]
        if not pool or not cstems:
            return {"claim": claim, "verdict": "unverifiable", "confidence": "low", "reason": "no evidence available to check against", "evidence": []}
        bm = BM25([x["text"] for x in pool])
        hits = [(pool[i], sc) for i, sc in bm.search(claim, limit=6, min_score=0.0)]
        top = [h for h, sc in hits if len(set(nstems(h["text"])) & cstems) / max(1, len(cstems)) >= 0.4]
        if not top:
            return {"claim": claim, "verdict": "unverifiable", "confidence": "low", "reason": "no retrieved passage is about this claim", "evidence": []}
        verdict, reason, quotes = None, "", []
        sup_q, con_q = [], []
        for h in top[:4]:
            hn = [round(n, 2) for n in numbers_in(h["text"]) if not (1900 <= n <= 2100)]
            if cnums and hn:
                match = [n for n in cnums if n in hn]
                if match and len(match) == len(cnums):
                    sup_q.append(h)
                elif not match:
                    same_unit = ("%" in claim) == ("%" in h["text"])
                    if same_unit and len(set(nstems(h["text"])) & cstems) / max(1, len(cstems)) >= 0.6:
                        con_q.append((h, hn))
            elif not cnums:
                pc, ph = polarity_of(claim), polarity_of(h["text"])
                if pc and ph and pc != ph and {pc, ph} != {"null"} and len(set(nstems(h["text"])) & cstems) >= 3:
                    verdict, reason = "disputed", f"the passage points in the opposite direction ({ph} vs {pc})"
                    quotes.append(h)
                elif len(set(nstems(h["text"])) & cstems) / max(1, len(cstems)) >= 0.7 and not verdict:
                    verdict, reason = "supported", "a passage closely matches the claim"
                    quotes.append(h)
        if sup_q and con_q:
            verdict, reason, quotes = "disputed", f"sources disagree: {len(sup_q)} passage(s) match the claim, {len(con_q)} give different figures ({con_q[0][1][:3]})", sup_q[:1] + [h for h, _ in con_q[:2]]
        elif con_q:
            verdict, reason, quotes = "contradicted", f"the passage gives {con_q[0][1][:3]} where the claim says {cnums[:3]}", [con_q[0][0]]
        elif sup_q:
            verdict, reason, quotes = "supported", "the numbers in the claim appear in the passage", sup_q[:3]
        model_meta = None
        if use_model and verdict not in ("contradicted", "disputed"):
            ctx = "\n".join(f"[{i + 1}] {h['text']}" for i, h in enumerate(top[:5]))
            r = self.llm.structured(p, "fact-check", f"CLAIM: {claim}\nUsing only the PASSAGES decide: supported, contradicted or insufficient. 'quote' must be an exact excerpt from one passage that justifies the verdict.", FACT_SCHEMA,
                                    context="PASSAGES:\n" + ctx, classification="internal", max_tokens=300, soft=True)
            model_meta = r.meta()
            d = r.data if isinstance(r.data, dict) else {}
            hit = next((h for h in top[:5] if find_quote(h["text"], d.get("quote", ""))), None) if d.get("verdict") in ("supported", "contradicted") else None
            if d.get("verdict") in ("supported", "contradicted") and hit:
                verdict, reason = d["verdict"], "model judgement backed by a verbatim quotation: " + (d.get("explanation") or "")[:160]
                quotes = [hit]
            elif d.get("verdict") in ("supported", "contradicted"):
                reason += " (the model's verdict was ignored because its quotation is not in the passages)"
        if not verdict:
            return {"claim": claim, "verdict": "unverifiable", "confidence": "low", "reason": "related passages were found but none confirms or contradicts the claim", "evidence": [{"ref": h["ref"], "quote": h["text"][:260]} for h in top[:3]]}
        conf = "high" if verdict in ("supported", "contradicted") and len({q["ref"] for q in quotes}) >= 2 else "medium"
        return {"claim": claim, "verdict": verdict, "confidence": conf, "reason": reason, "evidence": [{"ref": q["ref"], "quote": q["text"][:300], "kind": q["kind"]} for q in quotes[:3]], "model": model_meta}

    def fact_check(self, p: Principal, *, claim: str | None = None, text: str | None = None, project_id: str | None = None, use_model: bool = False, extra_evidence: list[str] | None = None) -> dict:
        p.require("res.use")
        if project_id:
            self.pr.project(p, project_id)
        if not claim and not text:
            raise ValidationError("provide a claim or a text")
        claims = [{"text": claim.strip(), "start": 0}] if claim else self.check_worthy(text)
        if not claims:
            return {"claims_checked": 0, "results": [], "note": "no checkable claims were found in the text"}
        pool = self._evidence_pool(p, project_id)
        extra = [{"ref": f"supplied:{i + 1}", "text": t, "kind": "supplied", "metric": None, "value": None, "unit": None} for i, t in enumerate(extra_evidence or [])]
        results = [{**self.check_claim(p, c["text"], pool, pid=project_id, use_model=use_model, extra=extra), "start": c.get("start")} for c in claims]
        tally = Counter(r["verdict"] for r in results)
        out = {"claims_checked": len(results), "tally": dict(tally), "results": results, "evidence_pool": len(pool) + len(extra),
               "note": "Verdicts are relative to the evidence available to SILAS (project sources, your documents, the knowledge base). 'unverifiable' means no evidence was found, not that the claim is false."}
        if project_id:
            self.an.put(p, project_id, "factcheck", None, {"tally": out["tally"], "claims": len(results)}, replace=False)
            self.pr.log(p, project_id, "factcheck.run", None, {"claims": len(results), "tally": dict(tally)})
        return out
