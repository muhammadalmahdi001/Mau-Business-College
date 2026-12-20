"""EDU035 Learning Content Summarization.

Two clearly labelled methods:
  * ``extractive``  - TextRank over TF-IDF sentence similarity (deterministic, no model, quotes the source).
  * ``abstractive`` - model summary using map-reduce for long inputs; very long inputs are first reduced by the extractive method to bound cost ("hybrid").
Every abstractive summary is checked for *faithfulness*: numbers, acronyms and capitalised names that appear in the summary must appear in the source; unsupported items trigger
one repair round and are reported.  Output styles: tldr, bullets, study_notes, cornell, exam_points - optionally organised under learning objectives.
"""
from __future__ import annotations
import math
import re
from collections import Counter

from ..core.security import Principal
from ..core.util import jdumps
from ..errors import ValidationError
from .artifacts import ArtifactStore
from .common import EduLLM, Grounder, chunk_text, numbers_in, sentences, stems, tfidf_cosine, words

STYLES = ("tldr", "bullets", "study_notes", "cornell", "exam_points")
MAP_SCHEMA = {"type": "object", "required": ["points"], "properties": {"points": {"type": "array", "items": {"type": "string", "minLength": 8}}}}
STYLE_SCHEMAS = {
    "tldr": {"type": "object", "required": ["summary"], "properties": {"summary": {"type": "string", "minLength": 20}}},
    "bullets": {"type": "object", "required": ["bullets"], "properties": {"bullets": {"type": "array", "items": {"type": "string", "minLength": 8}}}},
    "study_notes": {"type": "object", "required": ["sections"], "properties": {"sections": {"type": "array", "items": {"type": "object", "required": ["heading", "points"], "properties": {"heading": {"type": "string"}, "points": {"type": "array", "items": {"type": "string"}}}}}}},
    "cornell": {"type": "object", "required": ["cues", "notes", "summary"], "properties": {"cues": {"type": "array", "items": {"type": "string"}}, "notes": {"type": "array", "items": {"type": "string"}}, "summary": {"type": "string"}}},
    "exam_points": {"type": "object", "required": ["points"], "properties": {"points": {"type": "array", "items": {"type": "object", "required": ["point", "why_it_matters"], "properties": {"point": {"type": "string"}, "why_it_matters": {"type": "string"}}}}}},
}
_ACR = re.compile(r"\b[A-Z]{2,6}s?\b")
_NAME = re.compile(r"\b[A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})+\b")


def textrank(text: str, n: int, *, damping: float = 0.85, iters: int = 40) -> list[tuple[int, str, float]]:
    """Returns the top-n (position, sentence, score) in document order."""
    sents = [s for s in sentences(text) if len(words(s)) >= 5]
    if len(sents) <= n:
        return [(i, s, 1.0) for i, s in enumerate(sents)]
    sim = tfidf_cosine(sents)
    m = len(sents)
    for i in range(m):
        sim[i][i] = 0.0
    rowsum = [sum(r) or 1.0 for r in sim]
    score = [1.0 / m] * m
    for _ in range(iters):
        new = [(1 - damping) / m + damping * sum(sim[j][i] / rowsum[j] * score[j] for j in range(m)) for i in range(m)]
        if sum(abs(a - b) for a, b in zip(new, score)) < 1e-8:
            score = new
            break
        score = new
    for i in range(m):                                      # mild lead bias: teaching texts front-load definitions
        score[i] *= 1 + 0.25 * math.exp(-i / max(3, m / 6))
    top = sorted(sorted(range(m), key=lambda i: -score[i])[:n])
    return [(i, sents[i], round(score[i], 5)) for i in top]


def unsupported(summary: str, source: str) -> dict:
    src_l = source.lower()
    src_nums = {round(x, 4) for x in numbers_in(source)} | {round(x / 100, 4) for x in numbers_in(source)}
    bad_nums = sorted({n for n in numbers_in(summary) if round(n, 4) not in src_nums and n not in (1, 2, 3, 4, 5)})
    bad_acr = sorted({a for a in _ACR.findall(summary) if a not in source and a.rstrip("s") not in source and a not in ("A", "I")})
    bad_names = sorted({n for n in _NAME.findall(summary) if n.lower() not in src_l and not all(w.lower() in src_l for w in n.split())})
    return {"numbers": bad_nums[:8], "acronyms": bad_acr[:8], "names": bad_names[:8], "ok": not (bad_nums or bad_acr or bad_names)}


class SummarizeService:
    def __init__(self, app, curriculum, artifacts: ArtifactStore):
        self.app, self.cur, self.artifacts = app, curriculum, artifacts
        self.llm, self.grounder = EduLLM(app), Grounder(app)

    def summarize(self, p: Principal, *, text: str | None = None, document_ids: list[str] | None = None, style: str = "bullets", method: str = "auto", target_words: int | None = None,
                  objectives: list[str] | None = None, course_id: str | None = None, language: str | None = None, save: bool = False) -> dict:
        if style not in STYLES:
            raise ValidationError("style must be one of " + ", ".join(STYLES))
        if method not in ("auto", "extractive", "abstractive"):
            raise ValidationError("method must be auto|extractive|abstractive")
        if not text and not document_ids:
            raise ValidationError("provide 'text' or 'document_ids'")
        classification = "internal"
        if document_ids:
            text = self.grounder.source_text(p, document_ids, max_chars=120000)
            try:
                classification = max((self.app.knowledge.repo.get_document(p, d)["classification"] for d in document_ids), key=["public", "internal", "confidential", "restricted"].index)
            except Exception:
                pass
        src_words = len(words(text))
        if src_words < 60:
            raise ValidationError("source too short to summarise (60 words minimum)")
        if len(text) > 400000:
            raise ValidationError("source too long (400,000 characters maximum)")
        target = target_words or max(40, min(400, src_words // 5))
        used = "extractive" if method == "extractive" else "abstractive"
        pre_reduced = False
        work = text
        if method == "extractive":
            sents_n = max(2, round(target / 22))
            top = textrank(text, sents_n)
            body = " ".join(s for _, s, _ in top)
            out = self._shape_extractive(top, style)
            res = {"method": "extractive", "content": out, "model": None}
        else:
            if len(text) > 24000:                           # hybrid: bound the model's input
                keep = max(40, round(24000 / 130))
                work = " ".join(s for _, s, _ in textrank(text, keep))
                pre_reduced = True
            chunks = chunk_text(work, 3500)
            ctx_obj = ("Organise the summary so it serves these learning objectives:\n" + "\n".join(f"- {o}" for o in objectives) + "\n\n") if objectives else ""
            if len(chunks) > 1:
                pts: list[str] = []
                for ch in chunks[:12]:
                    r = self.llm.structured(p, "summary_map", "List the key facts, definitions, formulas and steps in this passage as short points. Use only the passage; keep numbers exactly.\n\n" + ch, MAP_SCHEMA,
                                            temperature=0.1, max_tokens=700, language=language, classification=classification, soft=True)
                    if isinstance(r.data, dict):
                        pts += r.data.get("points", [])
                material = "\n".join("- " + x for x in pts)
            else:
                material = work
            instr = {"tldr": f"Summarise in about {target} words as one paragraph.", "bullets": f"Summarise as 5-9 bullet points, about {target} words in total.",
                     "study_notes": f"Write study notes (about {target} words): headed sections of short points a learner can revise from.", "cornell": f"Write Cornell-style notes: `cues` (questions/keywords), `notes` (brief answers) of the same count, and a 2-sentence `summary`; about {target} words.",
                     "exam_points": f"List 5-8 exam-focused points with `why_it_matters`, about {target} words."}[style]
            instr += " Use only facts in the text; keep every number exactly as given; do not add examples or names that are not in the text."
            source_for_check = text

            def validate(d):
                flat = " ".join(self._strings(d))
                u = unsupported(flat, source_for_check)
                issues = []
                if u["numbers"]:
                    issues.append(f"numbers not in the source: {u['numbers']}")
                if u["acronyms"]:
                    issues.append(f"acronyms not in the source: {u['acronyms']}")
                if u["names"]:
                    issues.append(f"names not in the source: {u['names']}")
                return issues
            r = self.llm.structured(p, f"summary_{style}", instr, STYLE_SCHEMAS[style], context=ctx_obj + "SOURCE:\n" + material, temperature=0.2, max_tokens=1400, validators=[validate], language=language, classification=classification, soft=True)
            if not isinstance(r.data, dict):
                raise ValidationError("the model did not return a usable summary")
            res = {"method": "hybrid" if pre_reduced else ("map_reduce" if len(chunks) > 1 else "abstractive"), "content": r.data, "model": r.model, "repair_issues": r.warnings}
        flat = " ".join(self._strings(res["content"]))
        faith = unsupported(flat, text) if res["method"] != "extractive" else {"numbers": [], "acronyms": [], "names": [], "ok": True, "note": "extractive: every sentence is quoted from the source"}
        key = [w for w, _ in Counter(stems(text)).most_common(25)]
        kept = sum(1 for k in key if k in set(stems(flat)))
        sw = len(words(flat))
        out = {"style": style, **res, "metrics": {"source_words": src_words, "summary_words": sw, "compression_ratio": round(sw / src_words, 3), "key_term_coverage": round(kept / len(key), 3) if key else None}, "faithfulness": faith}
        if save:
            out["artifact"] = self.artifacts.save(p, "summary", f"Summary ({style})", {**res["content"], "summary": res["content"].get("summary") if isinstance(res["content"], dict) else None, "style": style}, course_id=course_id,
                                                 quality={"faithfulness_ok": faith["ok"], **out["metrics"]}, model=res.get("model"))["id"]
        return out

    @staticmethod
    def _shape_extractive(top, style):
        sents = [s for _, s, _ in top]
        if style == "tldr":
            return {"summary": " ".join(sents)}
        if style in ("bullets", "study_notes"):
            return {"bullets": sents} if style == "bullets" else {"sections": [{"heading": "Key points", "points": sents}]}
        if style == "cornell":
            return {"cues": [" ".join(s.split()[:5]) + "..." for s in sents], "notes": sents, "summary": " ".join(sents[:2])}
        return {"points": [{"point": s, "why_it_matters": "high-centrality sentence in the source"} for s in sents]}

    @staticmethod
    def _strings(o):
        if isinstance(o, str):
            yield o
        elif isinstance(o, dict):
            for v in o.values():
                yield from SummarizeService._strings(v)
        elif isinstance(o, list):
            for v in o:
                yield from SummarizeService._strings(v)
