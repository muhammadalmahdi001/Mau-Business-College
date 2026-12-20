"""INS002 College Policy Assistant and INS003 Student Handbook Assistant.

Both answer from *approved* documents in the knowledge base (KNO).  Retrieval is narrowed to documents of the right type (policy, handbook ...), and each passage is returned
with the clause or section it came from, the document version and its effective date.  Before an answer is given the service checks the sources for the problems that make
policy answers wrong in practice: a document past its expiry date, an older version superseded by a newer one, two documents that state different numbers for the same topic.

``policy_rules`` turns a policy passage into a list of obligations ("must", "shall", "is not permitted") and entitlements ("may", "is entitled"), each with the sentence it came from,
so a trainer or student can see exactly what is required without reading a thirty-page document.
"""
from __future__ import annotations

import math
import re
import time

from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import DOMAINS, Finding, clip, fmt_date, norm, overlap_score, sentences, toks

CLAUSE_RX = re.compile(r"(?im)^\s*((?:section|article|clause|regulation|rule)\s+\d+(?:\.\d+)*|\d+(?:\.\d+){1,3})[.)]?\s+(?=\S)")
OBLIGATION = re.compile(r"(?i)\b(must|shall|is required to|are required to|has to|have to|is expected to|are expected to|should)\b")
PROHIBITION = re.compile(r"(?i)\b(must not|shall not|may not|is not permitted|are not permitted|is prohibited|are prohibited|not allowed|is forbidden|will not be allowed|cannot|can not)\b")
HEADING_PREFIX = re.compile(r"^(?:[A-Z][A-Za-z ]{2,30}\s+)?(?=\d+(?:\.\d+)+\s)")
ENTITLEMENT = re.compile(r"(?i)\b(may|is entitled to|are entitled to|is eligible|are eligible|can)\b")
CONSEQUENCE = re.compile(r"(?i)\b(penalty|penalised|penalized|fine[ds]?|suspended|suspension|expelled|expulsion|disciplinary action|warning|deregistered|forfeit)\b")
GENERIC = frozenset(toks("college student students policy policies school university institution rule rules regulation regulations"))
BOILERPLATE = frozenset("what does do did is are the a an say says about tell me please policy policies regarding concerning how can i my we our with for of to in on".split())
SECTION_REF = re.compile(r"(?i)\b(?:section|article|clause|regulation|rule|para(?:graph)?)\s+(\d+(?:\.\d+)*)\b")


class KnowledgeDomain:
    def __init__(self, app):
        self.app, self.db = app, app.db

    # ------------------------------------------------------------------ document scoping
    def document_ids(self, p: Principal, domain: str) -> list[str]:
        spec = DOMAINS[domain]
        types, cats = spec["doc_types"], spec["categories"]
        if not types and not cats:
            return []
        clauses, params = ["tenant_id=?", "approval_state='approved'", "(expires_at IS NULL OR expires_at>?)"], [p.tenant_id, time.time()]
        sub, sp = [], []
        if types:
            sub.append(f"doc_type IN ({','.join('?' * len(types))})")
            sp += types
        if cats and domain in ("quality", "reporting", "student_support", "ict", "library"):
            sub.append(f"category IN ({','.join('?' * len(cats))})")
            sp += cats
        if sub:
            clauses.append("(" + " OR ".join(sub) + ")")
            params += sp
        rows = self.db.query("SELECT id FROM documents WHERE " + " AND ".join(clauses), params)
        return [r["id"] for r in rows]

    def retrieve(self, p: Principal, query: str, domain: str, *, top_k: int = 5, strict: bool = False) -> tuple[list, dict]:
        kn = getattr(self.app, "knowledge", None)
        if kn is None:
            return [], {"scoped": False, "reason": "the knowledge base is not installed"}
        base = kn.repo.retrieval_filters(p)
        ids = self.document_ids(p, domain)
        info = {"scoped": bool(ids), "documents_in_scope": len(ids)}
        attempts = []
        if ids:
            attempts.append(({**base, "document_ids": ids}, "domain documents"))
        if not strict:
            attempts.append((base, "all approved documents"))
        condensed = " ".join(w for w in re.findall(r"[A-Za-z0-9']+", query) if w.lower() not in BOILERPLATE and len(w) > 1)
        for filt, label in attempts:
            for q, mode in ((query, "hybrid"), (query, "keyword"), (condensed, "keyword")):
                if not q.strip():
                    continue
                try:
                    hits = kn.search.contextual(p, q, top_k=top_k, window=1, max_tokens=2400, mode=mode, filters=filt, min_score=0.12 if mode == "hybrid" else 0.0, user_purpose="ins")
                except Exception:  # noqa: BLE001 - embeddings unavailable: the lexical modes still answer
                    continue
                if hits:
                    info["searched"], info["mode"] = label, mode + ("/condensed" if q is condensed else "")
                    return hits, info
        info["searched"] = "domain documents" if ids else "none"
        return [], info

    # ------------------------------------------------------------------ source health
    def source_warnings(self, p: Principal, hits: list) -> list[dict]:
        warnings, docs = [], {}
        for h in hits:
            docs.setdefault(h.document_id, h)
        for did, h in docs.items():
            row = self.db.one("SELECT title,current_version,expires_at,effective_from,quality_score FROM documents WHERE id=?", [did])
            if not row:
                continue
            if h.version < row["current_version"]:
                warnings.append({"kind": "old_version", "document": row["title"], "message": f"'{row['title']}' passage is from version {h.version} but version {row['current_version']} is current"})
            if row["expires_at"] and 0 < row["expires_at"] - time.time() < 30 * 86400:
                warnings.append({"kind": "expiring", "document": row["title"], "message": f"'{row['title']}' expires on {fmt_date(row['expires_at'], weekday=False)}"})
            if row["quality_score"] is not None and row["quality_score"] < 0.4:
                warnings.append({"kind": "low_quality_source", "document": row["title"], "message": f"'{row['title']}' was extracted with low quality; check the original"})
        titles = list(docs)
        if len(titles) >= 2:
            marks = ",".join("?" * len(titles))
            conflicts = self.db.query(f"SELECT doc_a, doc_b, topic FROM knowledge_conflicts WHERE tenant_id=? AND status='open' AND doc_a IN ({marks}) AND doc_b IN ({marks})", [p.tenant_id] + titles + titles)
            for c in conflicts:
                warnings.append({"kind": "conflict", "message": f"two sources disagree on '{c['topic']}'; the answer may be incomplete until the Registrar resolves it"})
        return warnings

    # ------------------------------------------------------------------ extraction helpers
    @staticmethod
    def tidy(sentence: str) -> str:
        """Drops a run-in heading and keeps the clause number: 'Attendance 3.1 A student must ...' -> '3.1 A student must ...'."""
        return HEADING_PREFIX.sub("", sentence, count=1).strip()

    @staticmethod
    def clause_of(text: str, claim: str) -> str | None:
        """The clause or section number that governs the sentence in a passage (the nearest numbered heading above it)."""
        pos = text.find(claim[:60])
        best = None
        for m in CLAUSE_RX.finditer(text):
            if pos < 0 or m.start() <= pos:
                best = m.group(1).strip()
        return best

    def best_sentences(self, query: str, text: str, k: int = 3) -> list[tuple[float, str]]:
        """Sentences that really address the question: at least half of its distinctive words (generic words like 'college' or 'student' do not count) must appear."""
        qt = set(toks(query)) - GENERIC
        if not qt:
            return []
        need_hits = max(1, math.ceil(len(qt) * 0.5))
        scored = []
        for s in sentences(text):
            if len(s) < 25:
                continue
            tt = set(toks(s))
            hits = len(qt & tt)
            if hits >= need_hits:
                scored.append((hits / len(qt) + (0.1 if OBLIGATION.search(s) or PROHIBITION.search(s) else 0.0), s))
        scored.sort(key=lambda x: -x[0])
        return scored[:k]

    def policy_rules(self, p: Principal, topic: str, *, domain: str = "policy", top_k: int = 4) -> dict:
        hits, info = self.retrieve(p, topic, domain, top_k=top_k)
        rules = []
        for h in hits:
            text = h.expanded_text or h.text
            for s in sentences(text):
                kind = "prohibition" if PROHIBITION.search(s) else "obligation" if OBLIGATION.search(s) else "entitlement" if ENTITLEMENT.search(s) else "consequence" if CONSEQUENCE.search(s) else None
                if kind and overlap_score(topic, s) > 0.2:
                    rules.append({"type": kind, "text": clip(self.tidy(s), 320), "clause": self.clause_of(text, s), "consequence": bool(CONSEQUENCE.search(s)), "document": h.title, "document_id": h.document_id, "version": h.version, "page": h.page})
        seen, out = set(), []
        for r in rules:
            k = norm(r["text"])[:80]
            if k not in seen:
                seen.add(k)
                out.append(r)
        order = {"prohibition": 0, "obligation": 1, "entitlement": 2, "consequence": 3}
        out.sort(key=lambda r: (order[r["type"]], r["document"]))
        return {"topic": topic, "rules": out[:20], "sources": [{"document_id": h.document_id, "title": h.title, "version": h.version} for h in hits], "warnings": self.source_warnings(p, hits), "retrieval": info}

    # ------------------------------------------------------------------ answering
    def findings(self, p: Principal, question: str, domain: str, *, top_k: int = 5) -> tuple[list[Finding], dict]:
        hits, info = self.retrieve(p, question, domain, top_k=top_k)
        meta = {"retrieval": info, "warnings": [], "passages": len(hits)}
        asked_section = SECTION_REF.search(question)
        if not hits and asked_section:
            direct = self.clause_lookup(p, domain, asked_section.group(1))
            if direct:
                meta["retrieval"] = {**info, "searched": "clause lookup"}
                return direct, meta
        if not hits:
            return [], meta
        meta["warnings"] = self.source_warnings(p, hits)
        out: list[Finding] = []
        used = 0
        for h in hits:
            text = h.expanded_text or h.text
            picks = self.best_sentences(question, text, 2)
            if asked_section:
                want = asked_section.group(1)
                sec = [s for s in sentences(text) if re.search(rf"\b{re.escape(want)}\b", s)]
                picks = [(1.0, s) for s in sec[:2]] or picks
            if not picks:
                continue
            doc_row = self.db.one("SELECT effective_from FROM documents WHERE id=?", [h.document_id]) or {}
            for score, s in picks:
                clause = self.clause_of(text, s)
                where = h.title + (f", {clause}" if clause else "") + (f", p.{h.page}" if h.page else "") + f" (v{h.version}"
                where += f", effective {fmt_date(doc_row['effective_from'], weekday=False)})" if doc_row.get("effective_from") else ")"
                out.append(Finding(domain, "kb", f"{clip(self.tidy(s), 420)} [{where}]", {"document": h.title, "clause": clause, "page": h.page, "version": h.version, "support": round(score, 2)},
                                   {"type": "kb", "document_id": h.document_id, "chunk_id": h.chunk_id, "title": h.title, "heading": h.heading, "page": h.page, "version": h.version}, confidence=min(0.9, 0.45 + 0.4 * min(1.0, h.score) + 0.15 * min(1.0, score)), structured=False))
                used += 1
            if used >= 4:
                break
        return out, meta

    def clause_lookup(self, p: Principal, domain: str, number: str) -> list[Finding]:
        """'What does clause 3.1 say?' - finds the numbered clause by reading the in-scope documents when word search cannot (numbers are not search terms)."""
        kn = self.app.knowledge
        out = []
        rx = re.compile(rf"(?m)^[ \t]*(?:(?:section|article|clause|regulation|rule)\s+)?{re.escape(number)}[.)]?[ \t]+(\S.*(?:\n(?![ \t]*(?:\d+(?:\.\d+)*[.)]?[ \t]|\n)).*)*)", re.I)
        for did in self.document_ids(p, domain)[:20]:
            try:
                text = kn.repo.document_text(p, did)
                doc = kn.repo.get_document(p, did)
            except Exception:  # noqa: BLE001 - unreadable document: skip it
                continue
            m = rx.search(text)
            if m:
                body = re.sub(r"\s+", " ", m.group(1)).strip()
                out.append(Finding(domain, "kb", f"{number} {clip(body, 420)} [{doc.get('title')}, {number} (v{doc.get('current_version')})]", {"document": doc.get("title"), "clause": number, "version": doc.get("current_version")},
                                   {"type": "kb", "document_id": did, "chunk_id": None, "title": doc.get("title"), "heading": None, "page": None, "version": doc.get("current_version")}, confidence=0.85, structured=False))
        return out

    def summarise_section(self, p: Principal, document_id: str, heading: str | None = None, max_points: int = 8) -> dict:
        kn = self.app.knowledge
        doc = kn.repo.get_document(p, document_id)
        text = kn.repo.document_text(p, document_id)
        if heading:
            m = re.search(rf"(?im)^.*{re.escape(heading)}.*$", text)
            if not m:
                raise NotFound(f"no section matching '{heading[:60]}' in this document")
            rest = text[m.end():]
            nxt = CLAUSE_RX.search(rest, 40)
            text = rest[: nxt.start()] if nxt else rest[:4000]
        pts = []
        for s in sentences(text):
            if OBLIGATION.search(s) or PROHIBITION.search(s) or ENTITLEMENT.search(s) or CONSEQUENCE.search(s):
                pts.append(clip(s, 260))
        if not pts:
            pts = [clip(s, 260) for s in sentences(text)[:max_points]]
        return {"document": doc.get("title"), "document_id": document_id, "heading": heading, "key_points": pts[:max_points], "points_found": len(pts)}
