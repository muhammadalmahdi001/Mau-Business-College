"""KNO020 Retrieval-Augmented Generation, KNO021 Source Citation Engine, KNO022 Citation Verification, retrieval evaluation."""
from __future__ import annotations
import math
import re
import time
from dataclasses import dataclass, field
from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import estimate_tokens, jdumps, new_id, tokenize
from ..errors import NoModelAvailable, ValidationError
from ..models.base import ChatMessage
from ..models.normalize import extract_json
from .search import Hit, KnowledgeSearch

_MARK = re.compile(r"\[(\d{1,2})(?:\s*[,;]\s*(\d{1,2}))*\]")
_MARK_ALL = re.compile(r"\[(\d{1,2}(?:\s*[,;]\s*\d{1,2})*)\]")
_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")
_STOP = set("a an the of for to in on at is are was were be been by and or with as that this it its from you your will shall must may can not no yes".split())


@dataclass
class Passage:
    marker: int
    hit: Hit
    text: str

    def label(self) -> str:
        parts = [self.hit.title]
        if self.hit.heading and self.hit.heading != self.hit.title:
            parts.append(self.hit.heading)
        meta = []
        if self.hit.page:
            meta.append(f"p.{self.hit.page}")
        meta.append(f"v{self.hit.version}")
        return " — ".join(parts) + f" ({', '.join(meta)})"


@dataclass
class RagContext:
    query: str
    passages: list[Passage]
    context_text: str
    confidence: float
    grounded: bool
    tokens: int
    retrieval_ms: float = 0.0

    def source_list(self) -> list[dict]:
        return [{"marker": p.marker, "document_id": p.hit.document_id, "chunk_id": p.hit.chunk_id, "title": p.hit.title, "heading": p.hit.heading, "page": p.hit.page,
                 "version": p.hit.version, "score": round(p.hit.score, 3), "source": p.hit.source} for p in self.passages]


@dataclass
class VerifiedCitation:
    marker: int
    sentence: str
    support: float
    verified: bool
    problems: list[str] = field(default_factory=list)
    document_id: str | None = None
    chunk_id: str | None = None
    quote: str | None = None


class CitationEngine:
    """KNO021 + KNO022."""

    def __init__(self, db: Database, *, support_threshold: float = 0.45):
        self.db, self.threshold = db, support_threshold

    @staticmethod
    def markers_in(text: str) -> list[int]:
        out = []
        for m in _MARK_ALL.finditer(text):
            out += [int(x) for x in re.split(r"[,;]\s*", m.group(1))]
        return out

    @staticmethod
    def split_claims(answer: str) -> list[str]:
        parts = [x.strip() for x in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\[])|\n+", answer) if x.strip()]
        merged: list[str] = []
        for part in parts:   # a trailing "[1]" after the full stop belongs to the previous sentence
            if merged and re.fullmatch(r"(?:\[\d{1,2}(?:\s*[,;]\s*\d{1,2})*\]\s*)+[.!?]?", part):
                merged[-1] += " " + part
            else:
                merged.append(part)
        return [x for x in merged if len(x) > 12]

    @staticmethod
    def _content_terms(s: str) -> set[str]:
        s = _MARK_ALL.sub(" ", s)
        return {t for t in tokenize(s) if t not in _STOP and len(t) > 2}

    @staticmethod
    def _numbers(s: str) -> set[str]:
        return {n.replace(",", "") for n in _NUM.findall(_MARK_ALL.sub(" ", s))}

    def best_quote(self, claim: str, passage_text: str, max_chars: int = 280) -> str:
        sents = re.split(r"(?<=[.!?])\s+|\n+", passage_text)
        ct = self._content_terms(claim)
        best, best_s = "", -1.0
        for i, s in enumerate(sents):
            if not s.strip():
                continue
            sc = len(ct & self._content_terms(s)) / (len(ct) or 1)
            if sc > best_s:
                best, best_s = s.strip(), sc
        return best[:max_chars]

    def verify(self, answer: str, passages: list[Passage]) -> dict:
        """Lexical-entailment verification: every claim that carries a marker must (a) cite an existing source, (b) have its content
        words covered by that source, and (c) have every number it states present in the source. Uncited factual claims are flagged."""
        by_marker = {p.marker: p for p in passages}
        cites: list[VerifiedCitation] = []
        uncited: list[str] = []
        invalid: set[int] = set()
        for claim in self.split_claims(answer):
            ms = self.markers_in(claim)
            if not ms:
                if self._numbers(claim) and not re.match(r"(?i)^(i |sorry|unfortunately|please|you can|you may|if you|for more|contact)", claim):
                    uncited.append(claim)
                continue
            for m in dict.fromkeys(ms):
                p = by_marker.get(m)
                if not p:
                    invalid.add(m)
                    cites.append(VerifiedCitation(m, claim, 0.0, False, ["marker does not match any provided source"]))
                    continue
                ct = self._content_terms(claim)
                pt = self._content_terms(p.text) | self._content_terms(p.hit.title)
                stems = lambda ss: {t[:-1] if t.endswith("s") and len(t) > 4 else t for t in ss}
                coverage = len(stems(ct) & stems(pt)) / len(ct) if ct else 1.0
                problems = []
                nums = self._numbers(claim)
                ptext_nums = self._numbers(p.text)
                missing = sorted(n for n in nums if n not in ptext_nums and n not in {str(m_) for m_ in ms})
                if missing:
                    problems.append("number(s) not found in source: " + ", ".join(missing))
                if coverage < self.threshold:
                    problems.append(f"only {coverage:.0%} of the claim's content is supported by the source")
                support = coverage * (0.5 if missing else 1.0)
                cites.append(VerifiedCitation(m, claim, round(support, 3), not problems, problems, p.hit.document_id, p.hit.chunk_id, self.best_quote(claim, p.text)))
        verified = sum(c.verified for c in cites)
        return {"citations": cites, "uncited_factual_claims": uncited, "invalid_markers": sorted(invalid), "verified": verified, "total": len(cites),
                "support_rate": round(verified / len(cites), 3) if cites else None, "ok": bool(cites) and verified == len(cites) and not invalid}

    def persist(self, tenant_id: str, message_id: str | None, report: dict) -> int:
        n = 0
        seen = set()
        for c in report["citations"]:
            if not c.chunk_id or (c.marker, c.chunk_id) in seen:
                continue
            seen.add((c.marker, c.chunk_id))
            self.db.insert("citations", {"id": new_id("cit"), "message_id": message_id, "tenant_id": tenant_id, "chunk_id": c.chunk_id, "document_id": c.document_id,
                                         "marker": c.marker, "quote": c.quote, "verified": int(c.verified), "support_score": c.support, "created_at": now()})
            n += 1
        return n

    def sources_for_message(self, message_id: str) -> list[dict]:
        return self.db.query("SELECT c.marker,c.document_id,d.title,c.quote,c.verified,c.support_score,ch.heading,ch.page FROM citations c JOIN documents d ON d.id=c.document_id "
                             "JOIN chunks ch ON ch.id=c.chunk_id WHERE c.message_id=? ORDER BY c.marker", [message_id])

    def strip_invalid_markers(self, answer: str, valid: set[int]) -> str:
        def fix(m):
            nums = [int(x) for x in re.split(r"[,;]\s*", m.group(1))]
            keep = [n for n in nums if n in valid]
            return f"[{', '.join(map(str, keep))}]" if keep else ""
        return re.sub(r"\s{2,}", " ", _MARK_ALL.sub(fix, answer)).strip()

    def external_llm_check(self, claim: str, source_text: str, ask) -> bool | None:
        """Optional second opinion from a model (`ask(prompt)->str`): does the source support the claim? None if unavailable."""
        try:
            raw = ask('Answer with JSON {"supported": true|false}. Is the CLAIM fully supported by the SOURCE?\nSOURCE:\n' + source_text[:2500] + "\nCLAIM:\n" + claim)
            return bool(extract_json(raw).get("supported"))
        except Exception:
            return None


class RagPipeline:
    SYSTEM = ("Answer using ONLY the numbered institutional sources below. Cite the source marker like [1] after each statement it supports. "
              "If the sources do not contain the answer, say so plainly and suggest which college office to contact; do not guess.")

    def __init__(self, search: KnowledgeSearch, citations: CitationEngine, models, db: Database, config=None):
        self.search, self.citations, self.models, self.db, self.config = search, citations, models, db, config

    # ---------- context construction (KNO020)
    def build_context(self, p: Principal, query: str, *, top_k: int = 5, budget_tokens: int = 2200, mode: str = "hybrid", min_score: float | None = None,
                      filters: dict | None = None, window: int = 1) -> RagContext:
        t0 = time.perf_counter()
        thr = min_score if min_score is not None else float(self.config.get("knowledge.min_score", p.tenant_id, 0.12)) if self.config else 0.12
        hits = self.search.contextual(p, query, top_k=top_k, window=window, max_tokens=budget_tokens, mode=mode, filters=filters, min_score=thr, user_purpose="rag")
        passages, blocks, used = [], [], 0
        for i, h in enumerate(hits, 1):
            text = (h.expanded_text or h.text).strip()
            tok = estimate_tokens(text)
            if used + tok > budget_tokens and passages:
                break
            passages.append(Passage(i, h, text))
            blocks.append(f"[{i}] {Passage(i, h, text).label()}\n{text}")
            used += tok
        conf = self._confidence(passages)
        ctx_text = ("Institutional sources:\n\n" + "\n\n".join(blocks)) if blocks else "Institutional sources: (none found for this question)"
        return RagContext(query, passages, ctx_text, conf, bool(passages) and conf >= 0.2, used, (time.perf_counter() - t0) * 1000)

    @staticmethod
    def _confidence(passages: list[Passage]) -> float:
        if not passages:
            return 0.0
        s = [p.hit.score for p in passages]
        top, margin = s[0], (s[0] - s[1]) if len(s) > 1 else s[0]
        return round(min(1.0, 0.7 * top + 0.3 * min(1.0, margin * 3 + 0.3)), 3)

    # ---------- full RAG answer (KNO020)
    def answer(self, p: Principal, query: str, *, history: list[ChatMessage] | None = None, top_k: int = 5, verify: bool = True, classification: str = "internal",
               max_tokens: int = 700, extra_system: str = "", message_id: str | None = None, **model_kw) -> dict:
        ctx = self.build_context(p, query, top_k=top_k)
        system = self.SYSTEM + ("\n" + extra_system if extra_system else "")
        user = f"{ctx.context_text}\n\nQuestion: {query}"
        msgs = [ChatMessage("system", system)] + list(history or []) + [ChatMessage("user", user)]
        top_class = max((p_.hit.classification for p_ in ctx.passages), key=lambda c: ["public", "internal", "confidential", "restricted"].index(c), default=classification)
        res = self.models.chat(p, msgs, task="chat", classification=top_class if ctx.passages else classification, max_tokens=max_tokens, **model_kw)
        valid = {x.marker for x in ctx.passages}
        report = self.citations.verify(res.text, ctx.passages) if verify else None
        answer_text = res.text
        if report and report["invalid_markers"]:
            answer_text = self.citations.strip_invalid_markers(answer_text, valid)
        if report and message_id:
            self.citations.persist(p.tenant_id, message_id, report)
        return {"answer": answer_text, "grounded": ctx.grounded, "confidence": ctx.confidence, "sources": ctx.source_list(), "model": res.model, "usage": {"in": res.tokens_in, "out": res.tokens_out},
                "verification": None if not report else {"ok": report["ok"], "support_rate": report["support_rate"], "invalid_markers": report["invalid_markers"],
                                                         "uncited_factual_claims": report["uncited_factual_claims"],
                                                         "citations": [vars(c) for c in report["citations"]]},
                "retrieval_ms": round(ctx.retrieval_ms, 1)}

    # ---------- retrieval evaluation
    def evaluate(self, p: Principal, cases: list[dict], *, k: int = 5, mode: str = "hybrid") -> dict:
        """cases: [{'query': str, 'relevant_documents': [doc_id or title, ...]}].  Metrics: hit-rate@k, recall@k, MRR, nDCG@k."""
        if not cases:
            raise ValidationError("no evaluation cases supplied")
        rows, hit, rec, mrr, ndcg = [], 0, 0.0, 0.0, 0.0
        for c in cases:
            rel = {str(x).lower() for x in c["relevant_documents"]}
            hits = self.search.contextual(p, c["query"], top_k=k, mode=mode, window=0, log=False)
            ranked = []
            for h in hits:
                if h.document_id not in [r for r, _ in ranked]:
                    ranked.append((h.document_id, h.title))
            flags = [(d.lower() in rel or t.lower() in rel) for d, t in ranked[:k]]
            first = next((i for i, f in enumerate(flags) if f), None)
            found = sum(flags)
            h1 = 1 if found else 0
            r = found / len(rel) if rel else 0.0
            m = 1 / (first + 1) if first is not None else 0.0
            dcg = sum(1 / math.log2(i + 2) for i, f in enumerate(flags) if f)
            idcg = sum(1 / math.log2(i + 2) for i in range(min(len(rel), k)))
            n = dcg / idcg if idcg else 0.0
            hit, rec, mrr, ndcg = hit + h1, rec + r, mrr + m, ndcg + n
            rows.append({"query": c["query"], "hit": bool(h1), "recall": round(r, 3), "rr": round(m, 3), "ndcg": round(n, 3), "returned": [t for _, t in ranked[:k]]})
        n = len(cases)
        return {"cases": n, "k": k, "mode": mode, "hit_rate": round(hit / n, 3), "recall": round(rec / n, 3), "mrr": round(mrr / n, 3), "ndcg": round(ndcg / n, 3), "details": rows}
