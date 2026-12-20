"""KNO016 Hybrid Search Engine, KNO017 Semantic Search, KNO018 Keyword Search, KNO019 Contextual Document Retrieval."""
from __future__ import annotations
import math
import re
import time
from dataclasses import dataclass, field
from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import tokenize
from ..errors import NoModelAvailable, ValidationError
from .embedding import EmbeddingService, HashingEmbedder
from .vectorstore import VectorStore, _filter_clause

DEFAULT_SYNONYMS = {
    "fee": ["fees", "tuition", "payment"], "fees": ["fee", "tuition", "payment"], "tuition": ["fees", "fee"], "exam": ["examination", "exams", "assessment"],
    "exams": ["exam", "examination", "assessment"], "examination": ["exam", "exams"], "cat": ["continuous", "assessment", "test"], "enrol": ["register", "registration", "enroll"],
    "register": ["registration", "enrol", "enroll"], "registration": ["register", "enrol"], "defer": ["deferment", "postpone"], "deferment": ["defer", "postpone"],
    "timetable": ["schedule"], "schedule": ["timetable"], "lecturer": ["trainer", "instructor"], "trainer": ["lecturer", "instructor"], "hostel": ["accommodation"],
    "fail": ["failure", "supplementary", "retake"], "retake": ["resit", "supplementary"], "resit": ["retake", "supplementary"], "bursary": ["scholarship", "sponsorship"],
    "scholarship": ["bursary", "sponsorship"], "graduation": ["graduate", "convocation"], "certificate": ["certification"], "diploma": ["diploma"], "refund": ["reimbursement"],
}
_STOP = set("a an the of for to in on at is are was were be been by and or with as that this it its from what when where which who how do does did can could should would will may i my me we our you your about".split())


def _stem(t: str) -> str:
    for suf in ("ations", "ation", "ings", "ing", "ies", "es", "s", "ed"):
        if len(t) > len(suf) + 3 and t.endswith(suf):
            return t[: -len(suf)] + ("y" if suf == "ies" else "")
    return t


@dataclass
class Hit:
    chunk_id: str
    document_id: str
    title: str
    heading: str | None
    text: str
    page: int | None
    ordinal: int
    version: int
    score: float
    doc_type: str | None = None
    source: str = ""
    trust: float = 0.5
    classification: str = "internal"
    effective_from: float | None = None
    components: dict = field(default_factory=dict)
    expanded_text: str | None = None

    def to_dict(self, with_text: bool = True) -> dict:
        d = {k: v for k, v in self.__dict__.items() if k not in ("text", "expanded_text")}
        if with_text:
            d["text"] = self.expanded_text or self.text
        return d


class KnowledgeSearch:
    def __init__(self, db: Database, repo, embedder: EmbeddingService, vectors: VectorStore, models=None, *, config=None, governance=None):
        self.db, self.repo, self.embedder, self.vectors, self.models, self.config, self.gov = db, repo, embedder, vectors, models, config, governance
        self.synonyms = dict(DEFAULT_SYNONYMS)
        self._stats_cache: dict[str, tuple[float, dict]] = {}

    # ---------- helpers
    def expand_query(self, query: str) -> list[str]:
        terms = [t for t in tokenize(query) if t not in _STOP and len(t) > 1]
        out = list(dict.fromkeys(terms))
        for t in terms:
            for s in self.synonyms.get(t, []) + self.synonyms.get(_stem(t), []):
                if s not in out:
                    out.append(s)
        return out

    def _stats(self, tenant_id: str, filt_sql: str, prm: list) -> dict:
        r = self.db.one("SELECT COUNT(*) n, AVG(c.token_count) avgdl FROM chunks c JOIN documents d ON d.id=c.document_id WHERE c.tenant_id=?" + filt_sql, [tenant_id] + prm)
        return {"n": r["n"] or 0, "avgdl": r["avgdl"] or 1.0}

    def _hydrate(self, scored: list[tuple[str, float]], components: dict[str, dict]) -> list[Hit]:
        if not scored:
            return []
        ids = [c for c, _ in scored]
        rows = {}
        for i in range(0, len(ids), 400):
            part = ids[i:i + 400]
            for r in self.db.query("SELECT c.id,c.document_id,c.heading,c.text,c.page,c.ordinal,c.version,d.title,d.doc_type,d.classification,d.effective_from,s.name source,s.trust "
                                   f"FROM chunks c JOIN documents d ON d.id=c.document_id JOIN knowledge_sources s ON s.id=d.source_id WHERE c.id IN ({','.join('?' * len(part))})", part):
                rows[r["id"]] = r
        hits = []
        for cid, sc in scored:
            r = rows.get(cid)
            if r:
                hits.append(Hit(cid, r["document_id"], r["title"], r["heading"], r["text"], r["page"], r["ordinal"], r["version"], sc, r["doc_type"], r["source"], r["trust"],
                                r["classification"], r["effective_from"], components.get(cid, {})))
        return hits

    # ---------- KNO018 keyword (BM25)
    def keyword(self, p: Principal, query: str, *, top_k: int = 20, filters: dict | None = None, expand: bool = True, k1: float = 1.4, b: float = 0.75) -> list[Hit]:
        filt = filters if filters is not None else self.repo.retrieval_filters(p)
        clause, prm = _filter_clause(filt)
        terms = self.expand_query(query) if expand else [t for t in tokenize(query) if t not in _STOP]
        if not terms:
            return []
        orig = set(tokenize(query))
        st = self._stats(p.tenant_id, clause, prm)
        if not st["n"]:
            return []
        scores: dict[str, float] = {}
        for term in terms:
            variants = {term, _stem(term)}
            rows = self.db.query(f"SELECT t.chunk_id,t.tf,c.token_count FROM fts_terms t JOIN chunks c ON c.id=t.chunk_id JOIN documents d ON d.id=c.document_id "
                                 f"WHERE t.tenant_id=? AND t.term IN ({','.join('?' * len(variants))})" + clause, [p.tenant_id] + list(variants) + prm)
            if not rows:
                continue
            df = len({r["chunk_id"] for r in rows})
            idf = math.log(1 + (st["n"] - df + 0.5) / (df + 0.5))
            weight = 1.0 if term in orig else 0.45          # expansions count less than the user's own words
            seen = set()
            for r in rows:
                if r["chunk_id"] in seen:
                    continue
                seen.add(r["chunk_id"])
                tf = sum(x["tf"] for x in rows if x["chunk_id"] == r["chunk_id"]) if len(rows) > 1 else r["tf"]
                norm = tf * (k1 + 1) / (tf + k1 * (1 - b + b * r["token_count"] / st["avgdl"]))
                scores[r["chunk_id"]] = scores.get(r["chunk_id"], 0.0) + idf * norm * weight
        top = sorted(scores.items(), key=lambda kv: -kv[1])[:top_k]
        return self._hydrate(top, {c: {"keyword": s} for c, s in top})

    # ---------- KNO017 semantic
    def _stored_embedders(self, tenant_id: str) -> list[str]:
        return [r["embedder"] for r in self.vectors.stats(tenant_id).get("embedders", [])]

    def semantic(self, p: Principal, query: str, *, top_k: int = 20, filters: dict | None = None) -> tuple[list[Hit], dict]:
        filt = filters if filters is not None else self.repo.retrieval_filters(p)
        embedders = self._stored_embedders(p.tenant_id)
        merged: dict[str, float] = {}
        raw: dict[str, float] = {}
        used = {}
        for emb in embedders:
            try:
                if emb.startswith("model:"):
                    r = self.models.embed(p, [query], model_id=emb[6:])
                    qv, semantic = r.vectors[0], True
                else:
                    qv, semantic = HashingEmbedder(self.embedder.hashing.dim).embed_one(query), False
            except (NoModelAvailable, Exception):
                continue
            hits = self.vectors.search(emb, qv, tenant_id=p.tenant_id, top_k=top_k, filters=filt)
            used[emb] = {"semantic": semantic, "hits": len(hits)}
            w = 1.0 if semantic else 0.6
            for h in hits:
                merged[h.chunk_id] = max(merged.get(h.chunk_id, -1.0), h.score * w)
                raw[h.chunk_id] = max(raw.get(h.chunk_id, -1.0), h.score)
        top = sorted(merged.items(), key=lambda kv: -kv[1])[:top_k]
        return self._hydrate(top, {c: {"semantic": s, "semantic_cos": raw[c]} for c, s in top}), used

    # ---------- KNO016 hybrid
    def hybrid(self, p: Principal, query: str, *, top_k: int = 8, candidates: int = 40, filters: dict | None = None, rrf_k: int = 60,
               keyword_weight: float = 1.0, semantic_weight: float = 1.0, rerank: bool = True) -> list[Hit]:
        kw = self.keyword(p, query, top_k=candidates, filters=filters)
        sem, used = self.semantic(p, query, top_k=candidates, filters=filters)
        any_semantic = any(u["semantic"] for u in used.values())
        sw = semantic_weight * (1.0 if any_semantic else 0.6)
        fused: dict[str, dict] = {}
        for rank, h in enumerate(kw):
            f = fused.setdefault(h.chunk_id, {"hit": h, "rrf": 0.0, "comp": {}})
            f["rrf"] += keyword_weight / (rrf_k + rank + 1)
            f["comp"]["keyword"] = h.components.get("keyword")
            f["comp"]["keyword_rank"] = rank + 1
        for rank, h in enumerate(sem):
            f = fused.setdefault(h.chunk_id, {"hit": h, "rrf": 0.0, "comp": {}})
            f["rrf"] += sw / (rrf_k + rank + 1)
            f["comp"]["semantic"] = h.components.get("semantic")
            f["comp"]["semantic_cos"] = h.components.get("semantic_cos")
            f["comp"]["semantic_rank"] = rank + 1
        out = []
        sem_min = float(self.config.get("knowledge.semantic_min", p.tenant_id, 0.30)) if self.config else 0.30
        min_cov = float(self.config.get("knowledge.min_coverage", p.tenant_id, 0.5)) if self.config else 0.5
        for f in fused.values():
            h = f["hit"]
            h.components = f["comp"]
            # absolute relevance gate: nearest-neighbour search always returns *something*; require lexical evidence or real similarity
            cov = self._coverage(query, h)
            f["comp"]["coverage"] = round(cov, 3)
            if (f["comp"].get("semantic_cos") or 0.0) < sem_min and cov < min_cov:
                continue
            trust_boost = 1 + 0.15 * (h.trust - 0.5)
            h.score = f["rrf"] * trust_boost * (1 + self._freshness(h))
            out.append(h)
        out.sort(key=lambda h: -h.score)
        top = out[: max(top_k * 2, top_k)]
        if rerank and top:
            top = self._rerank(p, query, top)
        # normalise scores to 0..1 relative to the theoretical best RRF so thresholds are meaningful
        best = (keyword_weight + sw) / (rrf_k + 1)
        for h in top:
            h.components["raw_fused"] = h.score
            h.score = round(min(1.0, h.score / best), 4) if "rerank" not in h.components else h.score
        top.sort(key=lambda h: -h.score)
        return top[:top_k]

    @staticmethod
    def _coverage(query: str, h: Hit) -> float:
        """Fraction of the query's content words (stemmed) present in the passage - a lexical relevance floor."""
        q = {_stem(t) for t in tokenize(query) if t not in _STOP and len(t) > 1}
        if not q:
            return 1.0
        body = {_stem(t) for t in tokenize((h.heading or "") + " " + h.text)}
        return len(q & body) / len(q)

    @staticmethod
    def _freshness(h: Hit) -> float:
        if not h.effective_from:
            return 0.0
        age_years = (now() - h.effective_from) / (365 * 86400)
        return max(-0.1, 0.05 - 0.05 * age_years)

    def _rerank(self, p: Principal, query: str, hits: list[Hit]) -> list[Hit]:
        """Cross-encoder rerank through any registered rerank model; otherwise a transparent lexical reranker."""
        if self.models is not None:
            try:
                scores = self.models.rerank(p, query, [(h.heading + "\n" if h.heading else "") + h.text for h in hits])
                lo, hi = min(scores), max(scores)
                for h, s in zip(hits, scores):
                    norm = (s - lo) / (hi - lo) if hi > lo else 0.5
                    h.components["rerank"] = s
                    h.components["rerank_model"] = True
                    h.score = 0.7 * norm + 0.3 * min(1.0, h.score * 30)
                return sorted(hits, key=lambda h: -h.score)
            except Exception:
                pass
        q = [t for t in tokenize(query) if t not in _STOP]
        qs = {_stem(t) for t in q}
        phrase = " ".join(q)
        for h in hits:
            body = tokenize((h.heading or "") + " " + h.text)
            bs = {_stem(t) for t in body}
            coverage = len(qs & bs) / len(qs) if qs else 0
            phrase_hit = 1.0 if phrase and phrase in " ".join(body) else 0.0
            head = len(qs & {_stem(t) for t in tokenize(h.heading or "")}) / len(qs) if qs else 0
            h.components["rerank"] = round(0.6 * coverage + 0.25 * phrase_hit + 0.15 * head, 4)
            h.components["rerank_model"] = False
            h.score = 0.55 * h.components["rerank"] + 0.45 * min(1.0, h.score * 30)
        return sorted(hits, key=lambda h: -h.score)

    # ---------- KNO019 contextual retrieval
    def contextual(self, p: Principal, query: str, *, top_k: int = 5, window: int = 1, max_tokens: int = 2400, per_doc_cap: int = 3, mode: str = "hybrid",
                   filters: dict | None = None, min_score: float = 0.0, log: bool = True, user_purpose: str = "search") -> list[Hit]:
        """Hybrid retrieval, then (1) cap results per document for diversity, (2) pull neighbouring chunks of each hit to restore
        surrounding context, (3) merge overlapping neighbours, (4) trim to a token budget."""
        t0 = time.perf_counter()
        if mode == "keyword":
            hits = self.keyword(p, query, top_k=top_k * 3, filters=filters)
        elif mode == "semantic":
            hits, _ = self.semantic(p, query, top_k=top_k * 3, filters=filters)
        elif mode == "hybrid":
            hits = self.hybrid(p, query, top_k=top_k * 3, filters=filters)
        else:
            raise ValidationError("mode must be hybrid|keyword|semantic")
        hits = [h for h in hits if h.score >= min_score]
        chosen, per_doc = [], {}
        for h in hits:
            if per_doc.get(h.document_id, 0) >= per_doc_cap:
                continue
            per_doc[h.document_id] = per_doc.get(h.document_id, 0) + 1
            chosen.append(h)
            if len(chosen) >= top_k:
                break
        used = 0
        out: list[Hit] = []
        covered: dict[str, set[int]] = {}
        for h in chosen:
            ords = [o for o in range(h.ordinal - window, h.ordinal + window + 1) if o >= 0]
            fresh = [o for o in ords if o not in covered.get(h.document_id, set())]
            if h.ordinal not in fresh:   # this chunk is already part of a previous hit's window
                continue
            rows = self.db.query("SELECT ordinal,text,heading FROM chunks WHERE document_id=? AND version=? AND active=1 AND ordinal IN (%s) ORDER BY ordinal" % ",".join("?" * len(fresh)),
                                 [h.document_id, h.version] + fresh)
            text = "\n\n".join(r["text"] for r in rows) if rows else h.text
            from ..core.util import estimate_tokens
            tok = estimate_tokens(text)
            if used + tok > max_tokens and out:
                text, tok = h.text, estimate_tokens(h.text)
                if used + tok > max_tokens:
                    break
            h.expanded_text = text
            covered.setdefault(h.document_id, set()).update(fresh)
            used += tok
            out.append(h)
        if log:
            self._log(p, query, mode, out, (time.perf_counter() - t0) * 1000, user_purpose)
        return out

    def _log(self, p: Principal, query: str, mode: str, hits: list[Hit], ms: float, purpose: str):
        top = hits[0].score if hits else None
        self.db.insert("search_log", {"tenant_id": p.tenant_id, "user_id": p.user_id, "query": query[:500], "mode": mode, "result_count": len(hits), "top_score": top,
                                      "latency_ms": ms, "created_at": now()})
        if self.gov:
            if hits:
                self.gov.log_access(p, [(h.document_id, h.chunk_id) for h in hits], purpose)
            weak = not hits or (top is not None and top < float(self.config.get("knowledge.gap_threshold", p.tenant_id, 0.18)) if self.config else not hits)
            if weak:
                self.gov.record_miss(p.tenant_id, query)
