"""RES030 Research Knowledge Archive.

Completed work becomes institutional memory.  Archiving freezes a project into a content-addressed snapshot (sources with text, evidence, notes, questions, tasks, version-controlled documents with
their full history, analyses and comments), records a manifest with a SHA-256 of the canonical snapshot, sets a retention date (legal hold supported) and makes the project read-only.  Archives are
searchable (BM25 over title, questions, key phrases, source titles and the report abstract), visible to the people who worked on the project, and - once a staff member *publishes* an archive that
contains no confidential or restricted documents - to the whole college and, optionally, the knowledge base through its approval workflow.  Snapshots can be verified, downloaded and restored as a new
project with provenance.
"""
from __future__ import annotations
import base64
import hashlib
import json
import re
import zlib
from datetime import datetime, timezone

from ..ai.textkit import BM25, rake
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import Analyses, Projects

SKIP_ANALYSES = {"assistant-turn"}


def canonical(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def pack(obj) -> tuple[str, str]:
    raw = canonical(obj)
    return base64.b64encode(zlib.compress(raw, 6)).decode("ascii"), hashlib.sha256(raw).hexdigest()


def unpack(blob: str) -> dict:
    return json.loads(zlib.decompress(base64.b64decode(blob)))


class ArchiveService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an = app, app.db, projects, analyses

    # ---------------------------------------------------------------- snapshot
    def _snapshot(self, pid: str) -> dict:
        q = lambda sql, *a: [dict(r) for r in self.db.query(sql, list(a))]
        pr = dict(self.db.one("SELECT * FROM res_projects WHERE id=?", [pid]))
        docs = []
        for d in q("SELECT * FROM res_documents WHERE project_id=? ORDER BY created_at, rowid", pid):
            vers = []
            for v in q("SELECT v.*, b.content FROM res_doc_versions v JOIN res_blobs b ON b.sha=v.content_sha WHERE v.document_id=? ORDER BY v.created_at, v.rowid", d["id"]):
                vers.append({k: v[k] for k in ("id", "parent_id", "parent2_id", "branch", "message", "author", "created_at", "content")})
            docs.append({"id": d["id"], "title": d["title"], "kind": d["kind"], "created_by": d["created_by"], "created_at": d["created_at"], "versions": vers,
                         "branches": {b["name"]: b["head"] for b in q("SELECT name, head FROM res_doc_branches WHERE document_id=?", d["id"])}, "tags": {t["name"]: t["version_id"] for t in q("SELECT name, version_id FROM res_doc_tags WHERE document_id=?", d["id"])}})
        return {"format": 1, "project": {k: pr[k] for k in ("id", "title", "description", "discipline", "owner_id", "settings", "created_at")},
                "members": q("SELECT user_id, role FROM res_members WHERE project_id=?", pid),
                "sources": q("SELECT id, cite_key, data, text, source_type, classification, reliability, tags, doc_file_id, kno_document_id, created_at FROM res_sources WHERE project_id=? ORDER BY cite_key", pid),
                "evidence": q("SELECT id, source_id, kind, text, quote, start_char, end_char, locator, value, unit, metric, polarity, strength, tags, verified FROM res_evidence WHERE project_id=? ORDER BY source_id, start_char", pid),
                "notes": q("SELECT title, body, tags, links, author_id, created_at FROM res_notes WHERE project_id=? ORDER BY created_at", pid),
                "questions": q("SELECT id, text, qtype, scores, status FROM res_questions WHERE project_id=? ORDER BY created_at", pid),
                "tasks": q("SELECT id, title, description, assignee, status, duration_days, depends_on, start_date, due_date, milestone, progress FROM res_tasks WHERE project_id=? ORDER BY created_at, rowid", pid),
                "documents": docs, "analyses": [a for a in q("SELECT kind, subject_id, result, model FROM res_analyses WHERE project_id=? ORDER BY created_at, rowid", pid) if a["kind"] not in SKIP_ANALYSES],
                "contradictions": q("SELECT evidence_a, evidence_b, kind, severity, detail, status FROM res_contradictions WHERE project_id=?", pid),
                "comments": q("SELECT target_kind, target_id, author_id, body, parent_id, resolved, created_at FROM res_comments WHERE project_id=? ORDER BY created_at", pid)}

    def archive(self, p: Principal, pid: str, *, title: str | None = None, retention_years: float = 7, tags: list[str] | None = None, hold: bool = False, force: bool = False) -> dict:
        pr = self.pr.project(p, pid, "owner")
        if pr["status"] == "archived":
            raise Conflict("this project is already archived")
        open_tasks = self.db.scalar("SELECT COUNT(*) FROM res_tasks WHERE project_id=? AND status!='done'", [pid], default=0)
        if open_tasks and not force:
            raise ValidationError(f"{open_tasks} task(s) are not done; finish them or archive with force=true", detail={"open_tasks": open_tasks})
        if not 0 < retention_years <= 50:
            raise ValidationError("retention_years must be between 0 and 50")
        snap = self._snapshot(pid)
        blob, digest = pack(snap)
        last = snap["documents"][-1]["versions"][-1]["content"] if snap["documents"] and snap["documents"][-1]["versions"] else ""
        rep = next((d for d in reversed(snap["documents"]) if d["kind"] == "report"), None)
        abstract = (rep["versions"][-1]["content"][:1500] if rep else last[:1500])
        phrases = [k for k, _ in rake(" ".join([pr["title"], pr["description"] or ""] + [q["text"] for q in snap["questions"]] + [jloads(s["data"], {}).get("title", "") for s in snap["sources"]]), 12, 4)]
        search_text = " ".join([title or pr["title"], pr["description"] or "", " ".join(q["text"] for q in snap["questions"]), " ".join(phrases), " ".join(jloads(s["data"], {}).get("title", "") for s in snap["sources"]), " ".join(n["title"] for n in snap["notes"]), abstract])
        classes = [r["classification"] for r in self.db.query("SELECT DISTINCT d.classification FROM res_sources s JOIN doc_files d ON d.id=s.doc_file_id WHERE s.project_id=?", [pid])]
        order = ["public", "internal", "confidential", "restricted"]
        max_class = max(classes, key=order.index) if classes else "public"
        members = [pr["owner_id"]] + [m["user_id"] for m in snap["members"]]
        manifest = {"project_id": pid, "owner": pr["owner_id"], "members": members, "counts": {"sources": len(snap["sources"]), "evidence": len(snap["evidence"]), "notes": len(snap["notes"]), "questions": len(snap["questions"]), "tasks": len(snap["tasks"]),
                                                                                         "documents": len(snap["documents"]), "versions": sum(len(d["versions"]) for d in snap["documents"]), "analyses": len(snap["analyses"])},
                    "max_document_classification": max_class, "key_phrases": phrases[:8], "archived_at": datetime.now(timezone.utc).isoformat(), "retention_years": retention_years, "legal_hold": hold, "snapshot_sha256": digest, "snapshot_bytes": len(blob)}
        aid = new_id("rar")
        ts = now()
        with self.db.transaction():
            self.db.insert("res_archives", {"id": aid, "tenant_id": p.tenant_id, "project_id": pid, "title": (title or pr["title"])[:200], "manifest": jdumps(manifest), "sha256": digest, "snapshot": blob, "search_text": search_text[:20000],
                                            "tags": jdumps(sorted({t.lower() for t in (tags or [])} | ({"hold"} if hold else set()))), "retention_until": ts + retention_years * 365.25 * 86400, "state": "archived", "created_by": p.user_id, "created_at": ts})
            self.db.update("res_projects", {"status": "archived", "updated_at": ts}, "id=?", [pid])
        self.pr.log(p, pid, "project.archived", aid, {"sha256": digest[:16]})
        self.app.audit.record("res.archived", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"project": pid, "sha256": digest})
        return {"id": aid, "title": title or pr["title"], "sha256": digest, "state": "archived", "retention_until": ts + retention_years * 365.25 * 86400, "counts": manifest["counts"]}

    # ---------------------------------------------------------------- access
    def _row(self, p: Principal, aid: str, *, member_only: bool = False) -> dict:
        r = self.db.one("SELECT * FROM res_archives WHERE id=?", [aid])
        if not r or r["tenant_id"] != p.tenant_id:
            raise NotFound("archive not found")
        man = jloads(r["manifest"], {})
        is_member = p.user_id in man.get("members", [])
        if not is_member and (member_only or r["state"] != "published"):
            raise NotFound("archive not found")
        return {**dict(r), "_man": man, "_member": is_member}

    def _pub(self, r: dict) -> dict:
        m = r["_man"]
        return {"id": r["id"], "title": r["title"], "state": r["state"], "project_id": r["project_id"], "tags": jloads(r["tags"], []), "counts": m.get("counts"), "key_phrases": m.get("key_phrases"), "sha256": r["sha256"],
                "archived_at": m.get("archived_at"), "retention_until": r["retention_until"], "legal_hold": m.get("legal_hold", False), "member": r["_member"], "kno_document_id": r["kno_document_id"]}

    def list(self, p: Principal, *, scope: str = "mine") -> list[dict]:
        rows = [{**dict(r), "_man": jloads(r["manifest"], {})} for r in self.db.query("SELECT * FROM res_archives WHERE tenant_id=? ORDER BY created_at DESC", [p.tenant_id])]
        out = []
        for r in rows:
            r["_member"] = p.user_id in r["_man"].get("members", [])
            if (scope == "mine" and r["_member"]) or (scope == "college" and r["state"] == "published") or (scope == "all" and (r["_member"] or r["state"] == "published")):
                out.append(self._pub(r))
        return out

    def get(self, p: Principal, aid: str) -> dict:
        r = self._row(p, aid)
        out = self._pub(r)
        snap = unpack(r["snapshot"])
        out["project"] = {k: snap["project"][k] for k in ("title", "description", "discipline")}
        out["questions"] = [q["text"] for q in snap["questions"]]
        out["sources"] = [{"cite_key": s["cite_key"], "title": jloads(s["data"], {}).get("title"), "year": jloads(s["data"], {}).get("year")} for s in snap["sources"]]
        out["documents"] = [{"title": d["title"], "kind": d["kind"], "versions": len(d["versions"])} for d in snap["documents"]]
        return out

    def search(self, p: Principal, query: str, *, scope: str = "all", limit: int = 10) -> dict:
        vis = {a["id"]: a for a in self.list(p, scope=scope)}
        if not vis or not query.strip():
            return {"query": query, "results": []}
        rows = [r for r in self.db.query(f"SELECT id, search_text FROM res_archives WHERE tenant_id=? AND id IN ({','.join('?' * len(vis))})", [p.tenant_id] + list(vis))]
        bm = BM25([r["search_text"] for r in rows])
        out = []
        for i, sc in bm.search(query, limit=limit):
            t = rows[i]["search_text"]
            m = re.search(r"\b" + re.escape(query.split()[0]) + r"\w*", t, re.I)
            pos = m.start() if m else 0
            out.append({**vis[rows[i]["id"]], "score": round(sc, 3), "snippet": t[max(0, pos - 80):pos + 200].replace("\n", " ")})
        return {"query": query, "results": out}

    def verify(self, p: Principal, aid: str) -> dict:
        r = self._row(p, aid)
        try:
            raw = canonical(unpack(r["snapshot"]))
            actual = hashlib.sha256(raw).hexdigest()
        except Exception as e:
            return {"ok": False, "reason": f"snapshot cannot be read: {type(e).__name__}"}
        return {"ok": actual == r["sha256"] == r["_man"].get("snapshot_sha256"), "expected": r["sha256"], "actual": actual, "bytes": len(raw)}

    def download(self, p: Principal, aid: str) -> tuple[bytes, str]:
        r = self._row(p, aid)
        snap = unpack(r["snapshot"])
        if not r["_member"]:
            for s in snap["sources"]:
                s["text"] = s["text"][:2000]                     # non-members of the project only get excerpts of source text
        self.app.audit.record("res.archive_download", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"member": r["_member"]})
        return json.dumps({"archive_id": aid, "manifest": r["_man"], "snapshot": snap}, ensure_ascii=False, indent=1).encode("utf-8"), re.sub(r"[^\w\-]+", "_", r["title"])[:50] + ".silas-archive.json"

    # ---------------------------------------------------------------- publication, retention, restore
    def publish(self, p: Principal, aid: str, *, kno_source_id: str | None = None) -> dict:
        p.require("res.archive.publish")
        r = self._row(p, aid, member_only=True)
        if r["state"] == "published":
            raise Conflict("already published")
        mc = r["_man"].get("max_document_classification", "public")
        if mc in ("confidential", "restricted"):
            raise ValidationError(f"this archive contains {mc} documents and cannot be published to the college", detail={"classification": mc})
        kid = None
        if kno_source_id:
            snap = unpack(r["snapshot"])
            rep = next((d for d in reversed(snap["documents"]) if d["kind"] == "report"), None)
            text = (rep["versions"][-1]["content"] if rep else "\n\n".join([snap["project"]["title"], snap["project"]["description"] or ""] + [q["text"] for q in snap["questions"]]))
            res = self.app.knowledge.repo.ingest(p, kno_source_id, re.sub(r"[^\w\-]+", "_", r["title"])[:60] + ".md", text.encode("utf-8"), title=r["title"], mime="text/markdown", doc_type="research")
            kid = getattr(res, "document_id", None) or (res.get("document_id") if isinstance(res, dict) else None)
        self.db.update("res_archives", {"state": "published", "kno_document_id": kid}, "id=?", [aid])
        self.app.audit.record("res.archive_published", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"kno_document_id": kid})
        return {"id": aid, "state": "published", "kno_document_id": kid}

    def unpublish(self, p: Principal, aid: str) -> dict:
        p.require("res.archive.publish")
        r = self._row(p, aid, member_only=True) if not p.can("res.admin") else self._row(p, aid)
        self.db.update("res_archives", {"state": "archived"}, "id=?", [aid])
        self.app.audit.record("res.archive_unpublished", actor=p.user_id, tenant_id=p.tenant_id, target=aid)
        return {"id": aid, "state": "archived"}

    def set_hold(self, p: Principal, aid: str, hold: bool) -> dict:
        p.require("res.admin")
        r = self.db.one("SELECT * FROM res_archives WHERE id=? AND tenant_id=?", [aid, p.tenant_id])
        if not r:
            raise NotFound("archive not found")
        man = jloads(r["manifest"], {})
        man["legal_hold"] = hold
        tags = set(jloads(r["tags"], []))
        (tags.add if hold else tags.discard)("hold")
        self.db.update("res_archives", {"manifest": jdumps(man), "tags": jdumps(sorted(tags))}, "id=?", [aid])
        self.app.audit.record("res.archive_hold", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"hold": hold})
        return {"id": aid, "legal_hold": hold}

    def purge_expired(self, p: Principal, *, dry_run: bool = True, as_of: float | None = None) -> dict:
        p.require("res.admin")
        t = as_of or now()
        due = [r for r in self.db.query("SELECT id, title, manifest, retention_until FROM res_archives WHERE tenant_id=? AND retention_until<?", [p.tenant_id, t])]
        held = [r["id"] for r in due if jloads(r["manifest"], {}).get("legal_hold")]
        purge = [r for r in due if r["id"] not in held]
        if not dry_run:
            for r in purge:
                self.db.execute("DELETE FROM res_archives WHERE id=?", [r["id"]])
                self.app.audit.record("res.archive_purged", actor=p.user_id, tenant_id=p.tenant_id, target=r["id"], detail={"title": r["title"]})
        return {"dry_run": dry_run, "expired": len(due), "on_legal_hold": held, "purged": [] if dry_run else [r["id"] for r in purge], "would_purge": [r["id"] for r in purge] if dry_run else []}

    def restore(self, p: Principal, aid: str, *, title: str | None = None) -> dict:
        p.require("res.use")
        r = self._row(p, aid)
        snap = unpack(r["snapshot"])
        if not r["_member"]:
            for s in snap["sources"]:
                s["text"] = s["text"][:2000]
        ts = now()
        new_pid = new_id("rp")
        idmap: dict[str, str] = {}
        sp = snap["project"]
        settings = jloads(sp["settings"], {})
        settings["restored_from"] = aid
        with self.db.transaction():
            self.db.insert("res_projects", {"id": new_pid, "tenant_id": p.tenant_id, "owner_id": p.user_id, "title": (title or sp["title"] + " (restored)")[:200], "description": sp["description"], "discipline": sp["discipline"], "status": "active", "settings": jdumps(settings), "created_at": ts, "updated_at": ts})
            for s in snap["sources"]:
                nid = idmap[s["id"]] = new_id("rs")
                self.db.insert("res_sources", {"id": nid, "project_id": new_pid, "tenant_id": p.tenant_id, "cite_key": s["cite_key"], "data": s["data"], "doc_file_id": None, "kno_document_id": s["kno_document_id"], "text": s["text"], "source_type": s["source_type"],
                                               "classification": s["classification"], "reliability": s["reliability"], "tags": s["tags"], "added_by": p.user_id, "created_at": ts})
            for e in snap["evidence"]:
                if e["source_id"] in idmap:
                    nid = idmap[e["id"]] = new_id("re")
                    self.db.insert("res_evidence", {"id": nid, "project_id": new_pid, "tenant_id": p.tenant_id, "source_id": idmap[e["source_id"]], "kind": e["kind"], "text": e["text"], "quote": e["quote"], "start_char": e["start_char"], "end_char": e["end_char"], "locator": e["locator"],
                                                    "value": e["value"], "unit": e["unit"], "metric": e["metric"], "polarity": e["polarity"], "strength": e["strength"], "tags": e["tags"], "verified": e["verified"], "created_by": p.user_id, "created_at": ts})
            for n in snap["notes"]:
                self.db.insert("res_notes", {"id": new_id("rn"), "project_id": new_pid, "tenant_id": p.tenant_id, "author_id": p.user_id, "title": n["title"], "body": n["body"], "tags": n["tags"], "links": n["links"], "created_at": ts, "updated_at": ts})
            for q in snap["questions"]:
                idmap[q["id"]] = new_id("rq")
                self.db.insert("res_questions", {"id": idmap[q["id"]], "project_id": new_pid, "tenant_id": p.tenant_id, "text": q["text"], "qtype": q["qtype"], "scores": q["scores"], "status": q["status"], "created_by": p.user_id, "created_at": ts})
            for t in snap["tasks"]:
                idmap[t["id"]] = new_id("rt")
            for t in snap["tasks"]:
                self.db.insert("res_tasks", {"id": idmap[t["id"]], "project_id": new_pid, "tenant_id": p.tenant_id, "title": t["title"], "description": t["description"], "assignee": None, "status": t["status"], "duration_days": t["duration_days"],
                                             "depends_on": jdumps([idmap[d] for d in jloads(t["depends_on"], []) if d in idmap]), "start_date": t["start_date"], "due_date": t["due_date"], "milestone": t["milestone"], "progress": t["progress"], "created_at": ts, "updated_at": ts})
            for d in snap["documents"]:
                did = new_id("rd")
                self.db.insert("res_documents", {"id": did, "project_id": new_pid, "tenant_id": p.tenant_id, "title": d["title"], "kind": d["kind"], "created_by": p.user_id, "created_at": ts})
                vmap = {}
                for v in d["versions"]:
                    vmap[v["id"]] = new_id("rv")
                    sha = hashlib.sha256(v["content"].encode("utf-8")).hexdigest()
                    if not self.db.one("SELECT 1 FROM res_blobs WHERE sha=?", [sha]):
                        self.db.insert("res_blobs", {"sha": sha, "content": v["content"]})
                    self.db.insert("res_doc_versions", {"id": vmap[v["id"]], "document_id": did, "tenant_id": p.tenant_id, "parent_id": vmap.get(v["parent_id"]), "parent2_id": vmap.get(v["parent2_id"]), "branch": v["branch"], "message": v["message"], "author": v["author"], "content_sha": sha, "created_at": v["created_at"]})
                for name, head in d["branches"].items():
                    self.db.insert("res_doc_branches", {"document_id": did, "name": name, "head": vmap[head]})
                for name, vid in d["tags"].items():
                    self.db.insert("res_doc_tags", {"document_id": did, "name": name, "version_id": vmap[vid]})
            for a in snap["analyses"]:
                self.db.insert("res_analyses", {"id": new_id("an"), "project_id": new_pid, "tenant_id": p.tenant_id, "kind": a["kind"], "subject_id": idmap.get(a["subject_id"], a["subject_id"]) if a["kind"] in ("literature", "appraisal") else a["subject_id"],
                                                "result": a["result"], "model": a["model"], "created_by": p.user_id, "created_at": ts})
        self.pr.log(p, new_pid, "project.restored", aid, {"from": r["project_id"]})
        self.app.audit.record("res.archive_restored", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"new_project": new_pid})
        return {"project_id": new_pid, "restored_from": aid, "sources": len(snap["sources"]), "evidence": sum(1 for e in snap["evidence"] if e["source_id"] in idmap), "documents": len(snap["documents"]), "excerpts_only": not r["_member"]}
