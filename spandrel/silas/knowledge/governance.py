"""KNO027 Knowledge Conflict Detection, KNO029 Knowledge Gap Identification, KNO032 Knowledge Access Analytics,
KNO034 Knowledge Backup, KNO035 Knowledge Restoration."""
from __future__ import annotations
import json
import re
import tarfile
import io
import os
import time
from collections import Counter, defaultdict
from pathlib import Path
from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id, sha256_hex, tokenize
from ..errors import Conflict, NotFound, ValidationError

_FACT = re.compile(r"(?i)([^.\n]{0,100}?\b(?:fee|fees|deadline|due|penalty|fine|minimum|maximum|pass mark|attendance|duration|credit|credits|hours|weeks|days|percent|%|kes|ksh)\b[^.\n]{0,120})")
_NUMBER = re.compile(r"(?<![\w.])(?:kes|ksh\.?|usd|\$)?\s?\d[\d,]*(?:\.\d+)?\s?%?(?![\w])", re.I)
_STOP = set("the a an of for to in on at is are be by and or with as that this will shall must may per each all any".split())


def _norm_num(s: str) -> str:
    return re.sub(r"[^\d.%]", "", s.lower())


def extract_numeric_claims(text: str) -> list[dict]:
    """Sentences stating a quantity, reduced to (topic words, numbers) for cross-document comparison."""
    claims = []
    for sent in re.split(r"(?<=[.!?])\s+|\n+", text):
        if not _FACT.search(sent):
            continue
        nums = [_norm_num(m.group(0)) for m in _NUMBER.finditer(sent) if re.search(r"\d", m.group(0))]
        nums = [n for n in nums if n and not (len(n) == 4 and n.startswith("20"))]   # drop bare years
        if not nums:
            continue
        topic = frozenset(t for t in tokenize(_NUMBER.sub(" ", sent)) if t not in _STOP and len(t) > 2)
        if len(topic) >= 3:
            claims.append({"sentence": sent.strip()[:300], "topic": topic, "numbers": set(nums)})
    return claims


class KnowledgeGovernance:
    def __init__(self, db: Database, repo, *, audit=None, events=None):
        self.db, self.repo, self.audit, self.events = db, repo, audit, events

    # ---------- KNO027
    def detect_conflicts(self, p: Principal, *, min_topic_overlap: float = 0.6, only_document: str | None = None) -> list[dict]:
        """Finds approved documents that state different numbers for substantially the same topic (e.g. two fee schedules)."""
        p.require("knowledge.write")
        docs = self.db.query("SELECT d.id,d.title,d.effective_from,d.updated_at,v.text_content FROM documents d JOIN document_versions v ON v.document_id=d.id AND v.version=d.current_version "
                             "WHERE d.tenant_id=? AND d.approval_state='approved'", [p.tenant_id])
        claims = {d["id"]: extract_numeric_claims(d["text_content"]) for d in docs}
        titles = {d["id"]: d for d in docs}
        found = []
        ids = list(claims)
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                if only_document and only_document not in (a, b):
                    continue
                for ca in claims[a]:
                    for cb in claims[b]:
                        inter = len(ca["topic"] & cb["topic"])
                        union = len(ca["topic"] | cb["topic"])
                        if union and inter / union >= min_topic_overlap and ca["numbers"] != cb["numbers"] and not (ca["numbers"] & cb["numbers"]):
                            newer = a if (titles[a]["effective_from"] or titles[a]["updated_at"]) >= (titles[b]["effective_from"] or titles[b]["updated_at"]) else b
                            found.append({"doc_a": a, "doc_b": b, "title_a": titles[a]["title"], "title_b": titles[b]["title"], "claim_a": ca["sentence"], "claim_b": cb["sentence"],
                                          "numbers_a": sorted(ca["numbers"]), "numbers_b": sorted(cb["numbers"]), "newer": newer, "topic": " ".join(sorted(ca["topic"] & cb["topic"]))[:120]})
        saved = []
        seen = {(r["doc_a"], r["doc_b"], r["topic"]) for r in self.db.query("SELECT doc_a,doc_b,topic FROM knowledge_conflicts WHERE tenant_id=?", [p.tenant_id])}   # any status: a resolved conflict must not be re-raised
        for f in found:
            key = (f["doc_a"], f["doc_b"], f["topic"])
            if key in seen:
                continue
            seen.add(key)
            cid = new_id("cfl")
            self.db.insert("knowledge_conflicts", {"id": cid, "tenant_id": p.tenant_id, "doc_a": f["doc_a"], "doc_b": f["doc_b"], "topic": f["topic"],
                                                   "evidence": jdumps({k: f[k] for k in ("claim_a", "claim_b", "numbers_a", "numbers_b", "newer")}), "created_at": now()})
            f["id"] = cid
            saved.append(f)
        if saved and self.events:
            self.events.publish("knowledge.conflicts.detected", {"count": len(saved)}, tenant_id=p.tenant_id)
        return saved

    def list_conflicts(self, p: Principal, status: str = "open") -> list[dict]:
        p.require("knowledge.write")
        rows = self.db.query("SELECT c.*,da.title title_a,db.title title_b FROM knowledge_conflicts c JOIN documents da ON da.id=c.doc_a JOIN documents db ON db.id=c.doc_b "
                             "WHERE c.tenant_id=? AND c.status=? ORDER BY c.created_at DESC", [p.tenant_id, status])
        for r in rows:
            r["evidence"] = jloads(r["evidence"], {})
        return rows

    def resolve_conflict(self, p: Principal, conflict_id: str, resolution: str, *, archive_document: str | None = None) -> dict:
        p.require("knowledge.approve")
        c = self.db.one("SELECT * FROM knowledge_conflicts WHERE id=? AND tenant_id=?", [conflict_id, p.tenant_id])
        if not c:
            raise NotFound("conflict not found")
        if resolution not in ("keep_both", "superseded", "dismissed"):
            raise ValidationError("resolution must be keep_both|superseded|dismissed")
        if archive_document:
            if archive_document not in (c["doc_a"], c["doc_b"]):
                raise ValidationError("archive_document must be one of the conflicting documents")
            self.db.execute("UPDATE documents SET approval_state='archived',updated_at=? WHERE id=? AND tenant_id=?", [now(), archive_document, p.tenant_id])
        self.db.execute("UPDATE knowledge_conflicts SET status=? WHERE id=?", ["resolved:" + resolution, conflict_id])
        if self.audit:
            self.audit.record("knowledge.conflict.resolve", actor=p.user_id, tenant_id=p.tenant_id, target=conflict_id, detail={"resolution": resolution})
        return self.db.one("SELECT * FROM knowledge_conflicts WHERE id=?", [conflict_id])

    # ---------- KNO029 gaps
    @staticmethod
    def _topic_of(query: str) -> str:
        toks = [t for t in tokenize(query) if t not in _STOP and len(t) > 2]
        return " ".join(sorted(set(toks))[:6])

    def record_miss(self, tenant_id: str, query: str) -> None:
        topic = self._topic_of(query)
        if not topic:
            return
        t = now()
        row = self.db.one("SELECT id,sample_queries FROM knowledge_gaps WHERE tenant_id=? AND topic=?", [tenant_id, topic])
        if row:
            samples = jloads(row["sample_queries"], [])
            if query not in samples and len(samples) < 5:
                samples.append(query[:200])
            self.db.execute("UPDATE knowledge_gaps SET query_count=query_count+1,last_seen=?,sample_queries=?,status=CASE WHEN status='resolved' THEN 'open' ELSE status END WHERE id=?",
                            [t, jdumps(samples), row["id"]])
        else:
            self.db.insert("knowledge_gaps", {"id": new_id("gap"), "tenant_id": tenant_id, "topic": topic, "sample_queries": jdumps([query[:200]]), "first_seen": t, "last_seen": t})

    def gaps(self, p: Principal, *, min_count: int = 1, status: str = "open", limit: int = 50) -> list[dict]:
        p.require("knowledge.write")
        rows = self.db.query("SELECT * FROM knowledge_gaps WHERE tenant_id=? AND status=? AND query_count>=? ORDER BY query_count DESC,last_seen DESC LIMIT ?", [p.tenant_id, status, min_count, limit])
        for r in rows:
            r["sample_queries"] = jloads(r["sample_queries"], [])
        return rows

    def resolve_gap(self, p: Principal, gap_id: str, status: str = "resolved") -> None:
        p.require("knowledge.write")
        if status not in ("resolved", "ignored", "open"):
            raise ValidationError("bad status")
        if not self.db.execute("UPDATE knowledge_gaps SET status=? WHERE id=? AND tenant_id=?", [status, gap_id, p.tenant_id]):
            raise NotFound("gap not found")

    def coverage_by_category(self, p: Principal) -> dict:
        """Which categories have approved documents, and how fresh are they - the 'what do we know about' view for administrators."""
        p.require("knowledge.write")
        rows = self.db.query("SELECT category,COUNT(*) n,MAX(updated_at) latest,AVG(quality_score) quality FROM documents WHERE tenant_id=? AND approval_state='approved' GROUP BY category", [p.tenant_id])
        known = {r["category"] for r in rows}
        from .repository import CATEGORIES
        return {"covered": [{"category": r["category"], "documents": r["n"], "avg_quality": round(r["quality"] or 0, 2), "days_since_update": round((now() - r["latest"]) / 86400, 1)} for r in rows],
                "missing_categories": sorted(set(CATEGORIES) - known)}

    # ---------- KNO032 analytics
    def log_access(self, p: Principal, doc_ids_chunks: list[tuple[str, str]], purpose: str = "rag") -> None:
        t = now()
        for doc_id, chunk_id in doc_ids_chunks:
            self.db.insert("knowledge_access", {"tenant_id": p.tenant_id, "user_id": p.user_id, "document_id": doc_id, "chunk_id": chunk_id, "purpose": purpose, "created_at": t})

    def analytics(self, p: Principal, *, since: float | None = None) -> dict:
        p.require("knowledge.write")
        since = since or now() - 30 * 86400
        t = p.tenant_id
        top = self.db.query("SELECT a.document_id,d.title,COUNT(*) hits,COUNT(DISTINCT a.user_id) users FROM knowledge_access a JOIN documents d ON d.id=a.document_id "
                            "WHERE a.tenant_id=? AND a.created_at>=? GROUP BY a.document_id,d.title ORDER BY hits DESC LIMIT 15", [t, since])
        unused = self.db.query("SELECT d.id,d.title,d.updated_at FROM documents d WHERE d.tenant_id=? AND d.approval_state='approved' AND d.id NOT IN "
                               "(SELECT document_id FROM knowledge_access WHERE tenant_id=? AND created_at>=?) ORDER BY d.updated_at LIMIT 25", [t, t, since])
        s = self.db.one("SELECT COUNT(*) n, AVG(result_count) avg_results, AVG(top_score) avg_top, AVG(latency_ms) avg_latency, SUM(CASE WHEN result_count=0 THEN 1 ELSE 0 END) zero FROM search_log WHERE tenant_id=? AND created_at>=?", [t, since])
        by_day = self.db.query("SELECT CAST(created_at/86400 AS INTEGER) day, COUNT(*) searches FROM search_log WHERE tenant_id=? AND created_at>=? GROUP BY day ORDER BY day", [t, since])
        top_q = Counter(r["query"].lower().strip() for r in self.db.query("SELECT query FROM search_log WHERE tenant_id=? AND created_at>=?", [t, since])).most_common(15)
        return {"since": since, "searches": s["n"] or 0, "zero_result_rate": round((s["zero"] or 0) / s["n"], 3) if s["n"] else None, "avg_results": s["avg_results"], "avg_top_score": s["avg_top"],
                "avg_latency_ms": s["avg_latency"], "most_used_documents": top, "unused_documents": unused, "searches_by_day": by_day, "top_queries": [{"query": q, "count": c} for q, c in top_q]}

    # ---------- KNO034 / KNO035 backup & restore
    def backup(self, p: Principal, backup_dir: str) -> dict:
        """Portable, verifiable snapshot of the tenant's knowledge (documents, versions, sources, approvals; vectors are rebuilt on restore)."""
        p.require("knowledge.admin")
        t = p.tenant_id
        data = {"format": "silas-knowledge-backup/1", "tenant_id": t, "created_at": now(),
                "sources": self.db.query("SELECT * FROM knowledge_sources WHERE tenant_id=?", [t]),
                "documents": self.db.query("SELECT * FROM documents WHERE tenant_id=?", [t]),
                "versions": self.db.query("SELECT v.* FROM document_versions v JOIN documents d ON d.id=v.document_id WHERE d.tenant_id=?", [t]),
                "approvals": self.db.query("SELECT * FROM approval_requests WHERE tenant_id=?", [t])}
        payload = json.dumps(data, ensure_ascii=False, default=str).encode()
        os.makedirs(backup_dir, exist_ok=True)
        bid = new_id("bkp")
        path = Path(backup_dir) / f"knowledge_{t}_{time.strftime('%Y%m%dT%H%M%SZ', time.gmtime())}_{bid[-6:]}.tar"
        manifest = {"sha256": sha256_hex(payload), "documents": len(data["documents"]), "bytes": len(payload)}
        with tarfile.open(path, "w") as tar:
            for name, blob in (("knowledge.json", payload), ("manifest.json", json.dumps(manifest).encode())):
                ti = tarfile.TarInfo(name)
                ti.size = len(blob)
                ti.mtime = int(time.time())
                tar.addfile(ti, io.BytesIO(blob))
            for d in data["documents"]:   # original files, when still on disk
                fp = d.get("storage_path")
                if fp and os.path.isfile(fp):
                    tar.add(fp, arcname=f"files/{d['id']}_{os.path.basename(fp)}")
        size = path.stat().st_size
        self.db.insert("knowledge_backups", {"id": bid, "tenant_id": t, "path": str(path), "sha256": manifest["sha256"], "doc_count": manifest["documents"], "size_bytes": size,
                                             "created_by": p.user_id, "created_at": now()})
        if self.audit:
            self.audit.record("knowledge.backup", actor=p.user_id, tenant_id=t, target=bid, detail=manifest)
        return {"backup_id": bid, "path": str(path), **manifest, "size_bytes": size}

    def list_backups(self, p: Principal) -> list[dict]:
        p.require("knowledge.admin")
        return self.db.query("SELECT * FROM knowledge_backups WHERE tenant_id=? ORDER BY created_at DESC", [p.tenant_id])

    @staticmethod
    def verify_backup(path: str) -> dict:
        with tarfile.open(path) as tar:
            payload = tar.extractfile("knowledge.json").read()
            manifest = json.loads(tar.extractfile("manifest.json").read())
        ok = sha256_hex(payload) == manifest["sha256"]
        return {"ok": ok, "documents": manifest["documents"], "sha256": manifest["sha256"]}

    def restore(self, p: Principal, path: str, *, mode: str = "merge") -> dict:
        """mode=merge: add what is missing, keep what exists.  mode=replace: wipe this tenant's knowledge first.  Vectors/terms are rebuilt."""
        p.require("knowledge.admin")
        if mode not in ("merge", "replace"):
            raise ValidationError("mode must be merge|replace")
        v = self.verify_backup(path)
        if not v["ok"]:
            raise ValidationError("backup integrity check failed (checksum mismatch)")
        with tarfile.open(path) as tar:
            data = json.loads(tar.extractfile("knowledge.json").read())
            files = {m.name: tar.extractfile(m).read() for m in tar.getmembers() if m.name.startswith("files/") and m.isfile()}
        if data["tenant_id"] != p.tenant_id:
            raise ValidationError("backup belongs to a different tenant")
        if mode == "replace":
            for d in self.db.query("SELECT id FROM documents WHERE tenant_id=?", [p.tenant_id]):
                self.repo.delete_document(p, d["id"])
        have_src = {r["id"] for r in self.db.query("SELECT id FROM knowledge_sources WHERE tenant_id=?", [p.tenant_id])}
        have_doc = {r["id"] for r in self.db.query("SELECT id FROM documents WHERE tenant_id=?", [p.tenant_id])}
        restored = {"sources": 0, "documents": 0, "versions": 0, "skipped_documents": 0}
        with self.db.transaction():
            for s in data["sources"]:
                if s["id"] not in have_src:
                    self.db.insert("knowledge_sources", s); restored["sources"] += 1
            for d in data["documents"]:
                if d["id"] in have_doc:
                    restored["skipped_documents"] += 1
                    continue
                self.db.insert("documents", d); restored["documents"] += 1
            for ver in data["versions"]:
                if not self.db.one("SELECT id FROM document_versions WHERE id=?", [ver["id"]]) and ver["document_id"] not in have_doc:
                    self.db.insert("document_versions", ver); restored["versions"] += 1
            for a in data["approvals"]:
                self.db.insert("approval_requests", a, ignore=True)
        new_ids = [d["id"] for d in data["documents"] if d["id"] not in have_doc]
        reidx = self.repo.reindex(p, document_ids=new_ids) if new_ids else {"reindexed": 0, "failed": []}
        if self.audit:
            self.audit.record("knowledge.restore", actor=p.user_id, tenant_id=p.tenant_id, detail={**restored, "mode": mode})
        return {**restored, "mode": mode, "reindexed": reidx["reindexed"], "reindex_failed": reidx["failed"]}

    def prune_backups(self, p: Principal, keep: int = 7) -> int:
        p.require("knowledge.admin")
        rows = self.db.query("SELECT id,path FROM knowledge_backups WHERE tenant_id=? ORDER BY created_at DESC", [p.tenant_id])
        n = 0
        for r in rows[keep:]:
            try:
                os.remove(r["path"])
            except OSError:
                pass
            self.db.execute("DELETE FROM knowledge_backups WHERE id=?", [r["id"]])
            n += 1
        return n
