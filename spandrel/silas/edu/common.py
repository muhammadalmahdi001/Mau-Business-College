"""EDU shared infrastructure (used by every EDU feature).

* ``EduLLM``   - schema-validated model calls with quality validators and one repair round.  Every call goes through
                 ``ModelService.chat`` (routing, data-policy, fallback, metering).  No model => ``503 no_model_available``;
                 nothing in this package fabricates model output.
* ``Grounder`` - course-aware retrieval over the institutional knowledge base (KNO) with permission filtering.
* text analytics (readability, sentence/word splitting, TF-IDF, shingles) and the Bloom taxonomy used by the
  objective, question, lesson and outcome features.
"""
from __future__ import annotations
import hashlib
import json
import math
import random
import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable

from ..chat.intent import LANG_NAMES
from ..core.security import Principal
from ..core.util import estimate_tokens, jdumps, jloads, tokenize
from ..errors import NotFound, ValidationError
from ..models.base import ChatMessage
from ..models.normalize import extract_json, validate_response

EDU_BASE = (
    "You are the academic engine of SILAS, the AI platform of MAU BUSINESS COLLEGE (a Kenyan business college using competency-based, "
    "outcome-oriented education). Produce accurate, classroom-ready content for business, accounting, management, ICT, entrepreneurship, "
    "marketing, human-resource and related subjects. Use only facts you are given or that are standard textbook knowledge; never invent "
    "statistics, citations, case-law, college policies, dates or fees. When SOURCE passages are provided, base the content on them and "
    "cite their markers like [1]. Use Kenyan context (KES, M-Pesa, SACCOs, KRA, county governments) where it helps, not as decoration."
)

# --------------------------------------------------------------------------------------------------- Bloom's revised taxonomy
BLOOM_LEVELS = ["remember", "understand", "apply", "analyze", "evaluate", "create"]
BLOOM_RANK = {b: i for i, b in enumerate(BLOOM_LEVELS)}
BLOOM_VERBS: dict[str, set[str]] = {
    "remember": {"define", "list", "state", "name", "identify", "recall", "recognise", "recognize", "label", "outline", "describe", "mention", "match", "select", "memorise", "memorize", "repeat", "reproduce", "cite"},
    "understand": {"explain", "summarise", "summarize", "classify", "discuss", "interpret", "illustrate", "paraphrase", "distinguish", "differentiate", "compare", "contrast", "predict", "estimate", "review", "extend", "infer", "clarify"},
    "apply": {"apply", "calculate", "compute", "solve", "demonstrate", "use", "prepare", "construct", "complete", "operate", "implement", "record", "post", "draw", "modify", "show", "execute", "perform", "produce", "install", "configure", "conduct"},
    "analyze": {"analyse", "analyze", "examine", "differentiate", "organise", "organize", "break", "diagnose", "test", "investigate", "categorise", "categorize", "deduce", "attribute", "reconcile", "audit", "trace", "detect", "relate"},
    "evaluate": {"evaluate", "assess", "justify", "critique", "judge", "defend", "recommend", "appraise", "argue", "support", "validate", "rate", "prioritise", "prioritize", "verify", "measure", "determine"},
    "create": {"design", "develop", "formulate", "create", "plan", "propose", "compose", "devise", "generate", "build", "write", "invent", "integrate", "synthesise", "synthesize", "originate", "establish", "launch", "set"},
}
_VERB_TO_LEVEL: dict[str, str] = {}
for _lvl in BLOOM_LEVELS:                       # a verb that appears at several levels keeps its highest-ranked home only when unambiguous
    for _v in BLOOM_VERBS[_lvl]:
        _VERB_TO_LEVEL.setdefault(_v, _lvl)
_LEAD = re.compile(r"(?i)\b(?:be able to|will be able to|should be able to|can|to)\s+([a-z]+)")


def bloom_of(text: str) -> tuple[str | None, str | None, float]:
    """Classifies an objective/question stem: (level, verb, confidence). The verb following 'able to'/'to' (or the first word) wins."""
    t = (text or "").strip().lower()
    if not t:
        return None, None, 0.0
    m = _LEAD.search(t)
    cands = [m.group(1)] if m else []
    first = re.findall(r"[a-z]+", t)[:1]
    cands += first
    for v in cands:
        if v in _VERB_TO_LEVEL:
            return _VERB_TO_LEVEL[v], v, 0.9 if m and v == m.group(1) else 0.75
    found = [(BLOOM_RANK[_VERB_TO_LEVEL[w]], w) for w in re.findall(r"[a-z]+", t) if w in _VERB_TO_LEVEL]
    if found:
        r, w = max(found)
        return BLOOM_LEVELS[r], w, 0.45
    return None, None, 0.0


# --------------------------------------------------------------------------------------------------- text analytics
_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])|\n{2,}|\n(?=[-*\u2022]|\d+[.)]\s)")
_ABBREV = re.compile(r"\b(e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|Prof|No|Ltd|Inc|approx|fig|eq)\.$", re.I)


def sentences(text: str) -> list[str]:
    out: list[str] = []
    for part in _SENT.split(text or ""):
        part = part.strip()
        if not part:
            continue
        if out and _ABBREV.search(out[-1]):
            out[-1] += " " + part
        else:
            out.append(part)
    return out


def words(text: str) -> list[str]:
    return re.findall(r"[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F'\-]*", text or "")


def syllables(word: str) -> int:
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return 0
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", w)
    w = re.sub(r"^y", "", w)
    return max(1, len(re.findall(r"[aeiouy]{1,2}", w)))


def readability(text: str) -> dict:
    """Flesch Reading Ease, Flesch-Kincaid grade, SMOG and average sentence/word length for English text."""
    sents, ws = sentences(text), words(text)
    if not sents or not ws:
        return {"words": 0, "sentences": 0, "flesch_reading_ease": None, "fk_grade": None, "smog": None, "avg_sentence_words": 0, "avg_syllables": 0, "complex_word_share": 0}
    syl = [syllables(w) for w in ws]
    n_s, n_w, n_syl = len(sents), len(ws), sum(syl)
    fre = 206.835 - 1.015 * (n_w / n_s) - 84.6 * (n_syl / n_w)
    fk = 0.39 * (n_w / n_s) + 11.8 * (n_syl / n_w) - 15.59
    poly = sum(1 for s in syl if s >= 3)
    smog = 1.043 * math.sqrt(poly * (30 / n_s)) + 3.1291 if n_s else None
    return {"words": n_w, "sentences": n_s, "flesch_reading_ease": round(fre, 1), "fk_grade": round(max(0.0, fk), 1), "smog": round(smog, 1) if smog else None,
            "avg_sentence_words": round(n_w / n_s, 1), "avg_syllables": round(n_syl / n_w, 2), "complex_word_share": round(poly / n_w, 3)}


STOP = set("a an and are as at be by for from has have he in is it its of on or that the their there these they this to was were will with you your we our not can may "
           "also than then which who whom what when where why how into over under between about each any all both such other more most some".split())


def content_terms(text: str, *, min_len: int = 3) -> list[str]:
    return [t for t in tokenize(text) if len(t) >= min_len and t not in STOP and not t.isdigit()]


def stem(t: str) -> str:
    for suf in ("ations", "ation", "ings", "ing", "ies", "ied", "ers", "er", "ed", "es", "s", "ly"):
        if t.endswith(suf) and len(t) - len(suf) >= 4:
            return t[: -len(suf)] + ("y" if suf in ("ies", "ied") else "")
    return t


def stems(text: str) -> list[str]:
    return [stem(t) for t in content_terms(text)]


def tfidf_cosine(texts: list[str], query: str | None = None) -> list[list[float]] | list[float]:
    """Pairwise TF-IDF cosine matrix of `texts`, or similarity of each text to `query` when given."""
    docs = [Counter(stems(t)) for t in texts]
    q = Counter(stems(query)) if query is not None else None
    df: Counter = Counter()
    for d in docs + ([q] if q is not None else []):
        df.update(d.keys())
    n = len(docs) + (1 if q is not None else 0)
    idf = {t: math.log((1 + n) / (1 + c)) + 1 for t, c in df.items()}

    def vec(c: Counter) -> dict[str, float]:
        v = {t: (1 + math.log(f)) * idf[t] for t, f in c.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1.0
        return {t: x / norm for t, x in v.items()}

    vs = [vec(d) for d in docs]

    def cos(a, b):
        if len(a) > len(b):
            a, b = b, a
        return sum(x * b.get(t, 0.0) for t, x in a.items())

    if q is not None:
        qv = vec(q)
        return [round(cos(v, qv), 4) for v in vs]
    return [[round(cos(a, b), 4) for b in vs] for a in vs]


def shingles(text: str, k: int = 4) -> set[int]:
    toks = tokenize(text)
    if len(toks) < k:
        return {hash(" ".join(toks))} if toks else set()
    return {int(hashlib.md5(" ".join(toks[i:i + k]).encode()).hexdigest()[:12], 16) for i in range(len(toks) - k + 1)}


def jaccard(a: set, b: set) -> float:
    return len(a & b) / len(a | b) if a | b else 0.0


def fingerprint(text: str) -> str:
    return hashlib.sha256(" ".join(sorted(set(stems(text)))).encode()).hexdigest()[:24]


_NUM = re.compile(r"(?<![\w.])[-+]?\d[\d,]*(?:\.\d+)?%?")


def numbers_in(text: str) -> list[float]:
    out = []
    for m in _NUM.findall(text or ""):
        s = m.replace(",", "").rstrip("%")
        try:
            out.append(float(s))
        except ValueError:
            pass
    return out


def seeded(*parts: Any) -> random.Random:
    """Deterministic RNG (so shuffles of options are reproducible per item)."""
    return random.Random(int(hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()[:12], 16))


def trim(text: str, max_tokens: int) -> str:
    if estimate_tokens(text) <= max_tokens:
        return text
    return text[: max_tokens * 4].rsplit(" ", 1)[0] + " ..."


def lang_name(code: str | None) -> str:
    return LANG_NAMES.get((code or "en"), code or "English")


def chunk_text(text: str, max_chars: int = 3500, overlap: int = 0) -> list[str]:
    """Paragraph-aligned splitter used by summarisation and mapping features."""
    paras, out, cur = [p for p in re.split(r"\n{2,}", text or "") if p.strip()], [], ""
    for p in paras:
        if len(p) > max_chars:                      # very long paragraph: split on sentences
            for s in sentences(p) or [p]:
                if len(cur) + len(s) + 1 > max_chars and cur:
                    out.append(cur.strip()); cur = cur[-overlap:] if overlap else ""
                cur += s + " "
            continue
        if len(cur) + len(p) + 2 > max_chars and cur:
            out.append(cur.strip()); cur = cur[-overlap:] if overlap else ""
        cur += p + "\n\n"
    if cur.strip():
        out.append(cur.strip())
    return out


# --------------------------------------------------------------------------------------------------- structured LLM access
@dataclass
class LLMResult:
    data: Any
    model: str = ""
    tokens_in: int = 0
    tokens_out: int = 0
    attempts: int = 1
    warnings: list[str] = field(default_factory=list)
    raw: str = ""

    def meta(self) -> dict:
        return {"model": self.model, "tokens": {"in": self.tokens_in, "out": self.tokens_out}, "attempts": self.attempts, "warnings": self.warnings}


Validator = Callable[[Any], list[str]]


class EduLLM:
    """Schema-validated generation. `task` names the prompt family (`[edu-task:<task>]` marker) so operators can route, monitor and test per task."""

    def __init__(self, app):
        self.app = app

    def _chat(self, p: Principal, msgs: list[ChatMessage], *, classification: str, temperature: float, max_tokens: int, json_schema: dict | None, prefer_model: str | None):
        return self.app.models.chat(p, msgs, classification=classification, temperature=temperature, max_tokens=max_tokens, json_schema=json_schema,
                                    prefer_model=prefer_model, require_valid=False)

    def structured(self, p: Principal, task: str, instruction: str, schema: dict, *, context: str = "", system_extra: str = "", classification: str = "internal",
                   temperature: float = 0.3, max_tokens: int = 1800, validators: Iterable[Validator] = (), language: str | None = None, soft: bool = False,
                   prefer_model: str | None = None, images: list[str] | None = None) -> LLMResult:
        lang = f"\nWrite all human-readable text in {lang_name(language)}." if language and language != "en" else ""
        system = (f"{EDU_BASE}\n[edu-task:{task}]\n{system_extra}{lang}\nReturn ONLY a JSON value that satisfies this JSON Schema, with no commentary:\n{jdumps(schema)}")
        user = (context + "\n\n" if context else "") + instruction
        msgs = [ChatMessage("system", system), ChatMessage("user", user, images or [])]
        res = self._chat(p, msgs, classification=classification, temperature=temperature, max_tokens=max_tokens, json_schema=schema, prefer_model=prefer_model)
        tin, tout, attempts, model = res.tokens_in, res.tokens_out, 1, res.model
        issues = self._issues(res.text, schema, validators)
        parsed = self._parse(res.text)
        if issues:
            msgs += [ChatMessage("assistant", res.text), ChatMessage("user", "That output has problems: " + "; ".join(issues[:8]) + ". Return the corrected JSON only.")]
            res = self._chat(p, msgs, classification=classification, temperature=max(0.0, temperature - 0.2), max_tokens=max_tokens, json_schema=schema, prefer_model=prefer_model)
            tin, tout, attempts, model = tin + res.tokens_in, tout + res.tokens_out, 2, res.model
            issues = self._issues(res.text, schema, validators)
            parsed = self._parse(res.text)
        if issues and not soft:
            raise ValidationError("model output failed quality checks", detail={"task": task, "issues": issues[:10]})
        self.app.metering.record("edu.generations", 1, tenant_id=p.tenant_id, user_id=p.user_id, dimension=task)
        return LLMResult(parsed, model, tin, tout, attempts, issues[:10] if issues else [], res.text)

    @staticmethod
    def _parse(text: str) -> Any:
        try:
            return extract_json(text)
        except ValueError:
            return None

    @staticmethod
    def _issues(text: str, schema: dict, validators: Iterable[Validator]) -> list[str]:
        rep = validate_response(text, json_schema=schema, expect_json=True)
        issues = list(rep.issues)
        if rep.parsed is not None and not issues:
            for v in validators:
                issues += v(rep.parsed)
        return issues

    def text(self, p: Principal, task: str, instruction: str, *, context: str = "", system_extra: str = "", classification: str = "internal", temperature: float = 0.3,
             max_tokens: int = 1200, history: list[ChatMessage] | None = None, language: str | None = None, prefer_model: str | None = None) -> LLMResult:
        lang = f"\nReply in {lang_name(language)}." if language and language != "en" else ""
        msgs = [ChatMessage("system", f"{EDU_BASE}\n[edu-task:{task}]\n{system_extra}{lang}")] + list(history or []) + [ChatMessage("user", (context + "\n\n" if context else "") + instruction)]
        res = self._chat(p, msgs, classification=classification, temperature=temperature, max_tokens=max_tokens, json_schema=None, prefer_model=prefer_model)
        self.app.metering.record("edu.generations", 1, tenant_id=p.tenant_id, user_id=p.user_id, dimension=task)
        return LLMResult(res.text, res.model, res.tokens_in, res.tokens_out)


# --------------------------------------------------------------------------------------------------- grounding
@dataclass
class Grounding:
    text: str
    grounded: bool
    confidence: float
    sources: list[dict]
    classification: str = "internal"
    passages: list = field(default_factory=list)

    def to_dict(self) -> dict:
        return {"grounded": self.grounded, "confidence": self.confidence, "sources": self.sources}


class Grounder:
    """Retrieves course material for a query (KNO019/KNO020) honouring the user's permissions, optionally pinned to a course's documents."""

    def __init__(self, app):
        self.app = app

    def course_document_ids(self, course_id: str | None) -> list[str]:
        if not course_id:
            return []
        r = self.app.db.one("SELECT document_ids FROM edu_courses WHERE id=?", [course_id])
        return jloads(r["document_ids"], []) if r else []

    def retrieve(self, p: Principal, query: str, *, course_id: str | None = None, document_ids: list[str] | None = None, top_k: int = 5, budget_tokens: int = 1800) -> Grounding:
        k = getattr(self.app, "knowledge", None)
        if k is None or not query.strip():
            return Grounding("", False, 0.0, [])
        ids = list(document_ids or []) or self.course_document_ids(course_id)
        filters = {**k.repo.retrieval_filters(p), "document_ids": ids} if ids else None
        ctx = None
        for q in self._query_variants(query):                  # long multi-topic queries can match nothing lexically; retry with fewer, more distinctive terms
            ctx = k.rag.build_context(p, q, top_k=top_k, budget_tokens=budget_tokens, filters=filters, min_score=0.0 if ids else None)
            if ctx.passages:
                break
        if not ctx or not ctx.passages:
            return Grounding("", False, 0.0, [])
        order = ["public", "internal", "confidential", "restricted"]
        top = max((x.hit.classification for x in ctx.passages), key=order.index)
        return Grounding(ctx.context_text, ctx.grounded, ctx.confidence, ctx.source_list(), top, ctx.passages)

    @staticmethod
    def _query_variants(query: str) -> list[str]:
        q = " ".join(query.split())
        out = [q]
        terms = list(dict.fromkeys(content_terms(q, min_len=4)))
        if len(q.split()) > 8 and len(terms) > 4:
            out.append(" ".join(terms[:8]))
        if len(terms) > 3:
            out.append(" ".join(terms[:3]))
        return list(dict.fromkeys(out))

    def source_text(self, p: Principal, document_ids: list[str], *, max_chars: int = 24000) -> str:
        """Full text of explicitly chosen documents (permission-checked by the repository)."""
        k = getattr(self.app, "knowledge", None)
        if not k:
            raise ValidationError("knowledge service is not available")
        out, used = [], 0
        for did in document_ids:
            t = k.repo.document_text(p, did)
            title = (k.repo.get_document(p, did) or {}).get("title", did)
            piece = f"# {title}\n{t}"
            if used + len(piece) > max_chars:
                piece = piece[: max_chars - used]
            out.append(piece)
            used += len(piece)
            if used >= max_chars:
                break
        return "\n\n".join(out)

    def lexical_support(self, text: str, grounding: Grounding, *, min_overlap: float = 0.6) -> dict | None:
        """Share of the text's sentences/points whose content words are found in the retrieved passages (works even when the model did not emit [n] markers)."""
        if not grounding.passages:
            return None
        source = set()
        for x in grounding.passages:
            source |= set(stems(x.text))
        units = [u for u in re.split(r"(?<=[.!?])\s+|\n+", text) if len(words(u)) >= 4]
        if not units:
            return {"units": 0, "supported_share": None, "unsupported_examples": []}
        bad = []
        for u in units:
            st = set(stems(u))
            if st and len(st & source) / len(st) < min_overlap:
                bad.append(u[:120])
        return {"units": len(units), "supported_share": round(1 - len(bad) / len(units), 3), "unsupported_examples": bad[:3], "method": "stem overlap with retrieved passages"}

    def verify(self, answer: str, grounding: Grounding) -> dict | None:
        if not grounding.passages:
            return None
        rep = self.app.knowledge.citations.verify(answer, grounding.passages)
        return {"ok": rep["ok"], "support_rate": rep["support_rate"], "invalid_markers": rep["invalid_markers"], "uncited_factual_claims": rep["uncited_factual_claims"]}


# --------------------------------------------------------------------------------------------------- shared helpers for services
def need(row, what: str):
    if row is None:
        raise NotFound(f"{what} not found")
    return row


def require_role_scope(p: Principal, tenant_id: str):
    if p.tenant_id != tenant_id:
        raise NotFound("not found")


def dumps_compact(o: Any) -> str:
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"), default=str)


def stable_id(*parts: str) -> str:
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:20]


def top_terms(text: str, n: int = 12) -> list[tuple[str, int]]:
    c = Counter(content_terms(text, min_len=4))
    return c.most_common(n)


def percent(x: float, nd: int = 1) -> float:
    return round(100 * x, nd)
