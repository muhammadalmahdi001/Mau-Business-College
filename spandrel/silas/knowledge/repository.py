"""Institutional knowledge repository.

KNO001 Institutional Knowledge Base, KNO002 Knowledge Source Registration, KNO003 Institutional Document Repository,
KNO004 ingestion pipeline (orchestration), KNO011 Document Classification, KNO012 Document Metadata Extraction,
KNO023 Knowledge Source Versioning, KNO024 Knowledge Expiration Management, KNO025 Knowledge Approval Workflow,
KNO026 Institutional Knowledge Permissions, KNO028 Duplicate Knowledge Detection, KNO030 Knowledge Reindexing,
KNO031 Knowledge Update Detection, KNO033 Knowledge Quality Assessment.
"""
from __future__ import annotations
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path
from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import estimate_tokens, jdumps, jloads, new_id, row_json, sha256_hex, tokenize
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .chunking import Chunker
from .embedding import EmbeddingService
from .extract import Extracted, IngestionEngine
from .vectorstore import VectorStore

CLASS_RANK = {"public": 0, "internal": 1, "confidential": 2, "restricted": 3}
ROLE_CLEARANCE = {"student": 1, "trainer": 2, "staff": 2, "registrar": 3, "admin": 3}
DOC_TYPES = {
    "policy": r"\b(policy|policies|regulations?|code of conduct|statute|by-?laws?|guidelines?)\b",
    "handbook": r"\b(student handbook|staff handbook|handbook|manual)\b",
    "calendar": r"\b(academic calendar|calendar|term dates|semester dates|schedule of events)\b",
    "fees": r"\b(fee structure|fees?|tuition|payment|bursary|scholarship|invoice)\b",
    "timetable": r"\b(timetable|time table|class schedule|exam schedule|examination timetable)\b",
    "syllabus": r"\b(syllabus|course outline|unit outline|learning outcomes?|module descriptor|curriculum)\b",
    "form": r"\b(application form|registration form|form|request for|declaration)\b",
    "minutes": r"\b(minutes of|agenda|resolutions?)\b",
    "report": r"\b(annual report|report|audit|self-assessment|evaluation)\b",
    "notice": r"\b(notice|announcement|circular|memo(randum)?)\b",
    "lecture_notes": r"\b(lecture notes?|chapter|revision notes?|study guide|slides?)\b",
    "research": r"\b(abstract|methodology|literature review|references|findings|hypothesis)\b",
}
CATEGORIES = {"academic": r"\b(course|unit|exam|assessment|syllabus|lecture|curriculum|grading|transcript)\b", "finance": r"\b(fee|tuition|payment|bursary|invoice|refund|budget)\b",
              "admissions": r"\b(admission|application|intake|entry requirement|enrol)\b", "student_affairs": r"\b(discipline|counselling|welfare|hostel|clubs?|conduct)\b",
              "ict": r"\b(portal|lms|wifi|password|email account|ict)\b", "library": r"\b(library|borrow|catalogue|journal|database access)\b",
              "hr": r"\b(staff|payroll|leave|recruitment|promotion)\b", "quality": r"\b(quality assurance|accreditation|tvetc?a|cue|knec|audit)\b"}
_DATE_IN_TEXT = re.compile(r"(?i)\b(?:effective|valid|issued|dated|revised|approved)(?: on| from| date)?[:\s]+(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{4})")
_VERSION_IN_TEXT = re.compile(r"(?i)\b(?:version|ver\.?|v)\s?(\d+(?:\.\d+){0,2})\b")
_ACADEMIC_YEAR = re.compile(r"\b(20\d{2})\s?[/\-–]\s?(20\d{2}|\d{2})\b")


def classify_document(title: str, text: str) -> tuple[str, str, float]:
    """KNO011: returns (doc_type, category, confidence) by weighted lexical evidence (title counts 4x)."""
    sample = (title + " ") * 4 + text[:6000]
    def best(table):
        scores = {k: len(re.findall(rx, sample, re.I)) for k, rx in table.items()}
        k = max(scores, key=scores.get)
        tot = sum(scores.values())
        return (k, scores[k] / tot) if scores[k] else ("general", 0.0)
    t, tc = best(DOC_TYPES)
    c, cc = best(CATEGORIES)
    return t, c, round((tc + cc) / 2, 3)


def extract_metadata(title: str, filename: str, ex: Extracted) -> dict:
    """KNO012: bibliographic + institutional metadata derived from the file and its text."""
    text = ex.text
    md = {"filename": filename, "mime": ex.mime, "extraction_method": ex.method, "word_count": len(text.split()), "char_count": len(text),
          "pages": ex.metadata.get("pages") or ex.metadata.get("slides"), "warnings": ex.warnings[:10]}
    for k in ("title", "creator", "subject", "keywords", "created", "modified"):
        if ex.metadata.get(k):
            md["file_" + k] = ex.metadata[k]
    m = _DATE_IN_TEXT.search(text[:8000])
    if m:
        md["stated_effective_date"] = m.group(1)
    v = _VERSION_IN_TEXT.search(text[:3000])
    if v:
        md["stated_version"] = v.group(1)
    ay = _ACADEMIC_YEAR.search(title + " " + text[:3000])
    if ay:
        md["academic_year"] = f"{ay.group(1)}/{ay.group(2)[-2:]}"
    headings = [s.text for s in ex.sections if s.kind == "heading"][:25]
    if headings:
        md["outline"] = headings
    md["has_tables"] = any(s.kind in ("table", "sheet") for s in ex.sections)
    return md


def assess_quality(ex: Extracted, chunks: list, md: dict) -> tuple[float, list[str]]:
    """KNO033: 0..1 quality score with explicit reasons."""
    issues, score = [], 1.0
    words = md["word_count"]
    if words < 50:
        issues.append("very little text"); score -= 0.35
    if ex.warnings:
        issues.append("extraction warnings: " + "; ".join(ex.warnings[:2])); score -= 0.15
    text = ex.text
    if text:
        alpha = sum(c.isalpha() for c in text) / len(text)
        if alpha < 0.5:
            issues.append("low alphabetic ratio (garbled or table-heavy)"); score -= 0.2
        if "\ufffd" in text:
            issues.append("contains replacement characters (encoding problems)"); score -= 0.2
        lines = [l for l in text.splitlines() if len(l) > 20]
        if lines and len(set(lines)) / len(lines) < 0.6:
            issues.append("high duplication of lines"); score -= 0.15
    if not any(s.kind == "heading" for s in ex.sections) and words > 800:
        issues.append("long document without headings"); score -= 0.1
    conf = md.get("ocr_confidence")
    if conf is not None and conf < 0.7:
        issues.append(f"low OCR confidence {conf:.0%}"); score -= 0.25
    if chunks and sum(1 for c in chunks if c.token_count < 15) / len(chunks) > 0.3:
        issues.append("many tiny chunks"); score -= 0.1
    return round(max(0.0, min(1.0, score)), 2), issues


@dataclass
class IngestResult:
    document_id: str
    version: int
    chunks: int
    embedder: str
    semantic_embeddings: bool
    quality: float
    issues: list[str]
    duplicate_of: str | None = None
    approval_state: str = "draft"
    unchanged: bool = False


class KnowledgeRepository:
    def __init__(self, db: Database, doc_dir: str, embedder: EmbeddingService, vectors: VectorStore, *, audit=None, events=None, config=None,
                 chunker: Chunker | None = None, engine: IngestionEngine | None = None):
        self.db, self.doc_dir, self.embedder, self.vectors = db, Path(doc_dir), embedder, vectors
        self.audit, self.events, self.config = audit, events, config
        self.chunker, self.engine = chunker or Chunker(), engine or IngestionEngine()
        self.doc_dir.mkdir(parents=True, exist_ok=True)

    # ---------- KNO002 sources
    def register_source(self, p: Principal, name: str, kind: str = "document_set", *, classification: str = "internal", owner: str = "", uri: str = "",
                        trust: float = 0.5, allowed_roles: list[str] | None = None, refresh_days: int | None = None) -> dict:
        p.require("knowledge.write")
        if classification not in CLASS_RANK:
            raise ValidationError("classification must be public|internal|confidential|restricted")
        if not 0 <= trust <= 1:
            raise ValidationError("trust must be 0..1")
        if self.db.one("SELECT id FROM knowledge_sources WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
            raise Conflict(f"source '{name}' already exists")
        roles = allowed_roles or ["student", "trainer", "staff", "registrar", "admin"]
        bad = [r for r in roles if r not in ROLE_CLEARANCE]
        if bad:
            raise ValidationError(f"unknown roles {bad}")
        sid = new_id("src")
        self.db.insert("knowledge_sources", {"id": sid, "tenant_id": p.tenant_id, "name": name, "kind": kind, "classification": classification, "owner": owner or p.user_id,
                                             "uri": uri or None, "trust": trust, "allowed_roles": jdumps(roles), "refresh_days": refresh_days, "created_at": now()})
        if self.audit:
            self.audit.record("knowledge.source.register", actor=p.user_id, tenant_id=p.tenant_id, target=sid, detail={"name": name, "classification": classification})
        return self.get_source(p, sid)

    def get_source(self, p: Principal, sid: str) -> dict:
        r = self.db.one("SELECT * FROM knowledge_sources WHERE id=? AND tenant_id=?", [sid, p.tenant_id])
        if not r:
            raise NotFound("knowledge source not found")
        return row_json(r, "allowed_roles")

    def list_sources(self, p: Principal) -> list[dict]:
        rows = [row_json(r, "allowed_roles") for r in self.db.query("SELECT s.*, (SELECT COUNT(*) FROM documents d WHERE d.source_id=s.id) doc_count FROM knowledge_sources s WHERE tenant_id=? ORDER BY name", [p.tenant_id])]
        return [r for r in rows if p.role in r["allowed_roles"] or p.can("knowledge.admin")]

    def set_source_status(self, p: Principal, sid: str, status: str) -> dict:
        p.require("knowledge.admin")
        if status not in ("active", "paused", "retired"):
            raise ValidationError("status must be active|paused|retired")
        self.get_source(p, sid)
        self.db.execute("UPDATE knowledge_sources SET status=? WHERE id=?", [status, sid])
        if status != "active":   # retired/paused sources must disappear from retrieval immediately
            self.db.execute("UPDATE chunks SET active=0 WHERE document_id IN (SELECT id FROM documents WHERE source_id=?)", [sid])
        else:
            self.db.execute("UPDATE chunks SET active=1 WHERE document_id IN (SELECT d.id FROM documents d WHERE d.source_id=? AND d.approval_state='approved') AND version=(SELECT current_version FROM documents WHERE id=chunks.document_id)", [sid])
        return self.get_source(p, sid)

    # ---------- KNO026 permissions
    def can_read_document(self, p: Principal, doc: dict, source: dict | None = None) -> bool:
        if doc["tenant_id"] != p.tenant_id:
            return False
        source = source or self.db.one("SELECT allowed_roles,status FROM knowledge_sources WHERE id=?", [doc["source_id"]])
        roles = jloads(source["allowed_roles"], []) if source and isinstance(source["allowed_roles"], str) else (source or {}).get("allowed_roles", [])
        if p.role not in roles and not p.can("knowledge.admin"):
            return False
        if CLASS_RANK.get(doc["classification"], 3) > ROLE_CLEARANCE.get(p.role, 0):
            return False
        if doc["approval_state"] != "approved" and not p.can("knowledge.write"):
            return False
        return True

    def retrieval_filters(self, p: Principal) -> dict:
        """Filters every search must apply on behalf of this principal (enforced in SQL, not after the fact)."""
        return {"approved_only": True, "not_expired": True, "max_classification_rank": ROLE_CLEARANCE.get(p.role, 0), "role": p.role}

    # ---------- KNO003/KNO004 ingestion
    def ingest(self, p: Principal, source_id: str, filename: str, data: bytes, *, title: str | None = None, mime: str | None = None, doc_type: str | None = None,
               category: str | None = None, classification: str | None = None, effective_from: float | None = None, expires_at: float | None = None,
               change_note: str = "", replace_document_id: str | None = None, auto_approve: bool = False, ocr_lang: str = "eng", allow_duplicate: bool = False) -> IngestResult:
        p.require("knowledge.write")
        src = self.get_source(p, source_id)
        if src["status"] != "active":
            raise Forbidden(f"source is {src['status']}")
        digest = sha256_hex(data)
        title = (title or filename.rsplit(".", 1)[0]).strip()[:300]
        existing = self.db.one("SELECT id,source_id,title,current_version FROM documents WHERE tenant_id=? AND sha256=?", [p.tenant_id, digest])
        if existing and not allow_duplicate and not replace_document_id:
            return IngestResult(existing["id"], existing["current_version"], 0, "", False, 0, ["identical file already ingested"], duplicate_of=existing["id"], unchanged=True)
        ex = self.engine.extract(filename, data, mime=mime, ocr_lang=ocr_lang)
        text = ex.text
        if not text.strip():
            raise ValidationError("no text could be extracted from this file", detail={"warnings": ex.warnings})
        md = extract_metadata(title, filename, ex)
        d_type, d_cat, d_conf = classify_document(title, text)
        doc_type, category = doc_type or d_type, category or d_cat
        md["classification_confidence"] = d_conf
        chunks = self.chunker.chunk(ex)
        quality, issues = assess_quality(ex, chunks, md)
        cls = classification or src["classification"]
        if CLASS_RANK[cls] < CLASS_RANK[src["classification"]]:
            raise ValidationError("a document cannot be less restricted than its source")
        near = self.find_near_duplicates(p, text, exclude=replace_document_id)
        if near and not allow_duplicate and not replace_document_id and near[0]["similarity"] >= 0.97:
            return IngestResult(near[0]["document_id"], 1, 0, "", False, quality, [f"near-duplicate of '{near[0]['title']}' ({near[0]['similarity']:.0%})"],
                                duplicate_of=near[0]["document_id"], unchanged=True)
        t = now()
        path = self._store_file(p.tenant_id, digest, filename, data)
        if replace_document_id:
            doc = self._doc(p, replace_document_id)
            if doc["source_id"] != source_id:
                raise ValidationError("replacement must stay in the same source")
            version = doc["current_version"] + 1
            self.db.update("documents", {"title": title, "doc_type": doc_type, "category": category, "mime": ex.mime, "sha256": digest, "current_version": version,
                                         "approval_state": "approved" if auto_approve and p.can("knowledge.approve") else "draft", "classification": cls,
                                         "metadata": jdumps(md), "effective_from": effective_from, "expires_at": expires_at, "quality_score": quality,
                                         "storage_path": str(path), "size_bytes": len(data), "updated_at": t}, "id=?", [doc["id"]])
            old_ids = [r["id"] for r in self.db.query("SELECT id FROM chunks WHERE document_id=? AND active=1", [doc["id"]])]
            self.db.execute("UPDATE chunks SET active=0 WHERE document_id=?", [doc["id"]])
            doc_id = doc["id"]
        else:
            doc_id, version, old_ids = new_id("doc"), 1, []
            self.db.insert("documents", {"id": doc_id, "tenant_id": p.tenant_id, "source_id": source_id, "title": title, "doc_type": doc_type, "category": category,
                                         "mime": ex.mime, "sha256": digest, "current_version": 1, "approval_state": "approved" if auto_approve and p.can("knowledge.approve") else "draft",
                                         "classification": cls, "metadata": jdumps(md), "effective_from": effective_from, "expires_at": expires_at,
                                         "quality_score": quality, "language": None, "storage_path": str(path), "size_bytes": len(data), "created_by": p.user_id,
                                         "created_at": t, "updated_at": t})
        self.db.insert("document_versions", {"id": new_id("ver"), "document_id": doc_id, "version": version, "sha256": digest, "text_content": text,
                                             "change_note": change_note or None, "created_by": p.user_id, "created_at": t})
        emb = self._index_chunks(p, doc_id, version, chunks, cls)
        if old_ids:
            self.vectors.delete_chunks(old_ids)
            self._drop_terms(old_ids)
        if self.audit:
            self.audit.record("knowledge.ingest", actor=p.user_id, tenant_id=p.tenant_id, target=doc_id, detail={"version": version, "chunks": len(chunks), "quality": quality})
        if self.events:
            self.events.publish("knowledge.document.ingested", {"document_id": doc_id, "version": version}, tenant_id=p.tenant_id)
        doc_state = self.db.scalar("SELECT approval_state FROM documents WHERE id=?", [doc_id])   # unapproved chunks are excluded at query time by the retrieval filters
        return IngestResult(doc_id, version, len(chunks), emb.embedder, emb.semantic, quality, issues, approval_state=doc_state)

    def _store_file(self, tenant_id: str, digest: str, filename: str, data: bytes) -> Path:
        safe = re.sub(r"[^A-Za-z0-9._-]", "_", filename)[-80:]
        d = self.doc_dir / tenant_id / digest[:2]
        d.mkdir(parents=True, exist_ok=True)
        path = d / f"{digest[:16]}_{safe}"
        if not path.exists():
            path.write_bytes(data)
        return path

    def _index_chunks(self, p: Principal, doc_id: str, version: int, chunks: list, classification: str, force_fallback: bool = False):
        rows, ids = [], []
        with self.db.transaction():
            for c in chunks:
                cid = new_id("chk")
                ids.append(cid)
                self.db.insert("chunks", {"id": cid, "tenant_id": p.tenant_id, "document_id": doc_id, "version": version, "ordinal": c.ordinal, "heading": c.heading,
                                          "text": c.text, "token_count": c.token_count, "char_start": c.char_start, "char_end": c.char_end, "page": c.page, "active": 1})
                tf: dict[str, int] = {}
                for tkn in tokenize((c.heading or "") + " " + c.text):
                    if 1 < len(tkn) <= 40:
                        tf[tkn] = tf.get(tkn, 0) + 1
                for term, n in tf.items():
                    self.db.insert("fts_terms", {"chunk_id": cid, "term": term, "tf": n, "tenant_id": p.tenant_id})
        emb = self.embedder.embed(p, [c.embed_text() for c in chunks], classification=classification, force_fallback=force_fallback)
        self.vectors.upsert(emb.embedder, list(zip(ids, emb.vectors)))
        return emb

    def _drop_terms(self, chunk_ids: list[str]):
        for i in range(0, len(chunk_ids), 500):
            part = chunk_ids[i:i + 500]
            self.db.execute(f"DELETE FROM fts_terms WHERE chunk_id IN ({','.join('?' * len(part))})", part)

    # ---------- documents
    def _doc(self, p: Principal, doc_id: str) -> dict:
        r = self.db.one("SELECT * FROM documents WHERE id=? AND tenant_id=?", [doc_id, p.tenant_id])
        if not r:
            raise NotFound("document not found")
        return row_json(r, "metadata")

    def get_document(self, p: Principal, doc_id: str) -> dict:
        d = self._doc(p, doc_id)
        if not self.can_read_document(p, d):
            raise NotFound("document not found")
        d["chunk_count"] = self.db.scalar("SELECT COUNT(*) FROM chunks WHERE document_id=? AND active=1", [doc_id], default=0)
        return d

    def list_documents(self, p: Principal, *, source_id: str | None = None, state: str | None = None, doc_type: str | None = None, query: str | None = None,
                       limit: int = 50, offset: int = 0) -> list[dict]:
        sql, prm = "SELECT * FROM documents WHERE tenant_id=?", [p.tenant_id]
        for col, v in (("source_id", source_id), ("approval_state", state), ("doc_type", doc_type)):
            if v:
                sql += f" AND {col}=?"; prm.append(v)
        if query:
            sql += " AND LOWER(title) LIKE ?"; prm.append(f"%{query.lower()}%")
        rows = [row_json(r, "metadata") for r in self.db.query(sql + " ORDER BY updated_at DESC LIMIT ? OFFSET ?", prm + [min(limit, 500), offset])]
        srcs = {r["id"]: r for r in self.db.query("SELECT id,allowed_roles,status FROM knowledge_sources WHERE tenant_id=?", [p.tenant_id])}
        return [r for r in rows if self.can_read_document(p, r, srcs.get(r["source_id"]))]

    def document_text(self, p: Principal, doc_id: str, version: int | None = None) -> str:
        d = self.get_document(p, doc_id)
        r = self.db.one("SELECT text_content FROM document_versions WHERE document_id=? AND version=?", [doc_id, version or d["current_version"]])
        if not r:
            raise NotFound("version not found")
        return r["text_content"]

    # ---------- KNO023 versioning
    def versions(self, p: Principal, doc_id: str) -> list[dict]:
        self.get_document(p, doc_id)
        return self.db.query("SELECT version,sha256,change_note,created_by,created_at,LENGTH(text_content) chars FROM document_versions WHERE document_id=? ORDER BY version DESC", [doc_id])

    def diff_versions(self, p: Principal, doc_id: str, v1: int, v2: int, max_lines: int = 200) -> dict:
        import difflib
        a, b = self.document_text(p, doc_id, v1).splitlines(), self.document_text(p, doc_id, v2).splitlines()
        diff = list(difflib.unified_diff(a, b, f"v{v1}", f"v{v2}", lineterm="", n=1))
        added = sum(1 for l in diff if l.startswith("+") and not l.startswith("+++"))
        removed = sum(1 for l in diff if l.startswith("-") and not l.startswith("---"))
        return {"added_lines": added, "removed_lines": removed, "similarity": round(difflib.SequenceMatcher(None, "\n".join(a), "\n".join(b), autojunk=False).quick_ratio(), 3),
                "diff": diff[:max_lines], "truncated": len(diff) > max_lines}

    def rollback_version(self, p: Principal, doc_id: str, version: int) -> IngestResult:
        p.require("knowledge.write")
        d = self._doc(p, doc_id)
        row = self.db.one("SELECT * FROM document_versions WHERE document_id=? AND version=?", [doc_id, version])
        if not row:
            raise NotFound("version not found")
        data = row["text_content"].encode("utf-8")
        return self.ingest(p, d["source_id"], f"{d['title']}.txt", data, title=d["title"], mime="text/plain", doc_type=d["doc_type"], category=d["category"],
                           classification=d["classification"], change_note=f"rollback to v{version}", replace_document_id=doc_id)

    # ---------- KNO025 approval workflow
    def request_approval(self, p: Principal, doc_id: str) -> dict:
        p.require("knowledge.write")
        d = self._doc(p, doc_id)
        if d["approval_state"] == "approved":
            raise Conflict("document already approved")
        if self.db.one("SELECT id FROM approval_requests WHERE document_id=? AND state='pending'", [doc_id]):
            raise Conflict("an approval request is already pending")
        rid = new_id("apr")
        self.db.insert("approval_requests", {"id": rid, "tenant_id": p.tenant_id, "document_id": doc_id, "requested_by": p.user_id, "created_at": now()})
        self.db.execute("UPDATE documents SET approval_state='pending_review' WHERE id=?", [doc_id])
        if self.events:
            self.events.publish("knowledge.approval.requested", {"document_id": doc_id, "request_id": rid}, tenant_id=p.tenant_id)
        return self.db.one("SELECT * FROM approval_requests WHERE id=?", [rid])

    def decide_approval(self, p: Principal, request_id: str, approve: bool, note: str = "") -> dict:
        p.require("knowledge.approve")
        r = self.db.one("SELECT * FROM approval_requests WHERE id=? AND tenant_id=?", [request_id, p.tenant_id])
        if not r:
            raise NotFound("approval request not found")
        if r["state"] != "pending":
            raise Conflict("request already decided")
        if r["requested_by"] == p.user_id and p.role != "admin":
            raise Forbidden("you cannot approve your own submission (four-eyes principle)")
        state = "approved" if approve else "rejected"
        self.db.update("approval_requests", {"state": state, "reviewer": p.user_id, "decision_note": note[:1000] or None, "decided_at": now()}, "id=?", [request_id])
        self.db.execute("UPDATE documents SET approval_state=?,updated_at=? WHERE id=?", ["approved" if approve else "rejected", now(), r["document_id"]])
        if self.audit:
            self.audit.record("knowledge.approval." + state, actor=p.user_id, tenant_id=p.tenant_id, target=r["document_id"], detail={"note": note[:200]})
        if self.events:
            self.events.publish("knowledge.approval.decided", {"document_id": r["document_id"], "approved": approve}, tenant_id=p.tenant_id)
        return self.db.one("SELECT * FROM approval_requests WHERE id=?", [request_id])

    def pending_approvals(self, p: Principal) -> list[dict]:
        p.require("knowledge.approve")
        return self.db.query("SELECT a.*, d.title FROM approval_requests a JOIN documents d ON d.id=a.document_id WHERE a.tenant_id=? AND a.state='pending' ORDER BY a.created_at", [p.tenant_id])

    def set_state(self, p: Principal, doc_id: str, state: str) -> dict:
        p.require("knowledge.admin")
        if state not in ("draft", "approved", "archived", "rejected"):
            raise ValidationError("bad state")
        self._doc(p, doc_id)
        self.db.execute("UPDATE documents SET approval_state=?,updated_at=? WHERE id=?", [state, now(), doc_id])
        return self.get_document(p, doc_id)

    def delete_document(self, p: Principal, doc_id: str) -> None:
        p.require("knowledge.admin")
        d = self._doc(p, doc_id)
        ids = [r["id"] for r in self.db.query("SELECT id FROM chunks WHERE document_id=?", [doc_id])]
        self.vectors.delete_chunks(ids)
        self._drop_terms(ids)
        with self.db.transaction():
            self.db.execute("DELETE FROM citations WHERE document_id=?", [doc_id])
            self.db.execute("DELETE FROM knowledge_access WHERE document_id=?", [doc_id])
            self.db.execute("DELETE FROM knowledge_conflicts WHERE doc_a=? OR doc_b=?", [doc_id, doc_id])
            self.db.execute("DELETE FROM approval_requests WHERE document_id=?", [doc_id])
            self.db.execute("DELETE FROM chunks WHERE document_id=?", [doc_id])
            self.db.execute("DELETE FROM document_versions WHERE document_id=?", [doc_id])
            self.db.execute("DELETE FROM documents WHERE id=?", [doc_id])
        if self.audit:
            self.audit.record("knowledge.delete", actor=p.user_id, tenant_id=p.tenant_id, target=doc_id, detail={"title": d["title"]})

    # ---------- KNO024 expiration
    def expire_due(self, tenant_id: str | None = None, warn_days: int = 14) -> dict:
        t = now()
        sql, prm = "SELECT id,tenant_id,title,expires_at FROM documents WHERE expires_at IS NOT NULL AND approval_state='approved'", []
        if tenant_id:
            sql += " AND tenant_id=?"; prm.append(tenant_id)
        expired, warned = [], []
        for d in self.db.query(sql, prm):
            if d["expires_at"] <= t:
                self.db.execute("UPDATE documents SET approval_state='archived',updated_at=? WHERE id=?", [t, d["id"]])
                expired.append(d["id"])
                if self.events:
                    self.events.publish("knowledge.document.expired", {"document_id": d["id"], "title": d["title"]}, tenant_id=d["tenant_id"])
            elif d["expires_at"] - t <= warn_days * 86400:
                warned.append({"id": d["id"], "title": d["title"], "days_left": round((d["expires_at"] - t) / 86400, 1)})
                if self.events:
                    self.events.publish("knowledge.document.expiring", {"document_id": d["id"], "title": d["title"]}, tenant_id=d["tenant_id"])
        return {"expired": expired, "expiring_soon": warned}

    def set_expiry(self, p: Principal, doc_id: str, expires_at: float | None) -> dict:
        p.require("knowledge.write")
        self._doc(p, doc_id)
        self.db.execute("UPDATE documents SET expires_at=?,updated_at=? WHERE id=?", [expires_at, now(), doc_id])
        return self.get_document(p, doc_id)

    # ---------- KNO028 duplicate detection
    @staticmethod
    def _shingles(text: str, k: int = 5) -> set[int]:
        toks = tokenize(text)
        return {hash(" ".join(toks[i:i + k])) for i in range(max(1, len(toks) - k + 1))} if toks else set()

    def find_near_duplicates(self, p: Principal, text: str, *, threshold: float = 0.85, exclude: str | None = None, limit: int = 5) -> list[dict]:
        sh = self._shingles(text)
        if not sh:
            return []
        out = []
        for d in self.db.query("SELECT d.id,d.title,v.text_content FROM documents d JOIN document_versions v ON v.document_id=d.id AND v.version=d.current_version WHERE d.tenant_id=?", [p.tenant_id]):
            if d["id"] == exclude:
                continue
            other = self._shingles(d["text_content"])
            if not other:
                continue
            j = len(sh & other) / len(sh | other)
            if j >= threshold:
                out.append({"document_id": d["id"], "title": d["title"], "similarity": round(j, 4)})
        return sorted(out, key=lambda x: -x["similarity"])[:limit]

    def duplicate_report(self, p: Principal, threshold: float = 0.85) -> list[dict]:
        p.require("knowledge.write")
        docs = self.db.query("SELECT d.id,d.title,v.text_content FROM documents d JOIN document_versions v ON v.document_id=d.id AND v.version=d.current_version WHERE d.tenant_id=?", [p.tenant_id])
        sh = {d["id"]: self._shingles(d["text_content"]) for d in docs}
        out = []
        ids = list(sh)
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                if sh[a] and sh[b]:
                    j = len(sh[a] & sh[b]) / len(sh[a] | sh[b])
                    if j >= threshold:
                        out.append({"a": a, "b": b, "titles": [next(d["title"] for d in docs if d["id"] == a), next(d["title"] for d in docs if d["id"] == b)], "similarity": round(j, 4)})
        return sorted(out, key=lambda x: -x["similarity"])

    # ---------- KNO030 reindexing
    def reindex(self, p: Principal, *, document_ids: list[str] | None = None, force_fallback: bool = False, batch_docs: int = 20) -> dict:
        """Rebuilds chunks, term index and embeddings from stored text (e.g. after switching embedding model or chunk settings)."""
        p.require("knowledge.admin")
        sql, prm = "SELECT d.*,v.text_content FROM documents d JOIN document_versions v ON v.document_id=d.id AND v.version=d.current_version WHERE d.tenant_id=?", [p.tenant_id]
        if document_ids:
            sql += f" AND d.id IN ({','.join('?' * len(document_ids))})"; prm += document_ids
        done, failed, embedder_used, semantic = 0, [], None, None
        for d in self.db.query(sql, prm):
            try:
                mime = d["mime"] if d["mime"] in ("text/markdown", "text/plain") else "text/plain"
                ex = self.engine.extract(d["title"] + ".txt", d["text_content"].encode(), mime=mime)
                chunks = self.chunker.chunk(ex)
                old = [r["id"] for r in self.db.query("SELECT id FROM chunks WHERE document_id=?", [d["id"]])]
                self.vectors.delete_chunks(old)
                self._drop_terms(old)
                self.db.execute("DELETE FROM chunks WHERE document_id=?", [d["id"]])
                emb = self._index_chunks(p, d["id"], d["current_version"], chunks, d["classification"], force_fallback)
                embedder_used, semantic = emb.embedder, emb.semantic
                done += 1
            except Exception as exc:
                failed.append({"document_id": d["id"], "error": f"{type(exc).__name__}: {exc}"})
        if self.audit:
            self.audit.record("knowledge.reindex", actor=p.user_id, tenant_id=p.tenant_id, detail={"documents": done, "failed": len(failed)})
        return {"reindexed": done, "failed": failed, "embedder": embedder_used, "semantic": semantic}

    # ---------- KNO031 update detection
    def detect_update(self, p: Principal, doc_id: str, new_data: bytes, filename: str = "") -> dict:
        """Compares a newly fetched copy against the stored version without ingesting it."""
        d = self.get_document(p, doc_id)
        digest = sha256_hex(new_data)
        if digest == d["sha256"]:
            return {"changed": False}
        ex = self.engine.extract(filename or d["title"], new_data, mime=d["mime"] if d["mime"] != "text/html" else None)
        import difflib
        old_text = self.document_text(p, doc_id)
        ratio = difflib.SequenceMatcher(None, old_text, ex.text, autojunk=False).quick_ratio() if len(old_text) < 200000 else None
        return {"changed": True, "old_sha256": d["sha256"], "new_sha256": digest, "text_similarity": round(ratio, 3) if ratio is not None else None,
                "significant": ratio is None or ratio < 0.98}

    def detect_stale(self, tenant_id: str | None = None) -> list[dict]:
        """Sources with refresh_days whose approved documents have not been updated within that window."""
        t = now()
        sql = ("SELECT d.id,d.title,d.updated_at,s.name source,s.refresh_days,d.tenant_id FROM documents d JOIN knowledge_sources s ON s.id=d.source_id "
               "WHERE s.refresh_days IS NOT NULL AND d.approval_state='approved' AND s.status='active'" + (" AND d.tenant_id=?" if tenant_id else ""))
        return [{**r, "age_days": round((t - r["updated_at"]) / 86400, 1)} for r in self.db.query(sql, [tenant_id] if tenant_id else [])
                if t - r["updated_at"] > r["refresh_days"] * 86400]
