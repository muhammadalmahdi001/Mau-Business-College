"""RES024 Research Workspace and RES026 Research Collaboration.

A project is the container for everything: sources (with metadata, full text and a stable cite key), notes (with [[wiki links]] and #tags), evidence, questions, tasks, documents and
analyses.  Sources come from pasted metadata, BibTeX/RIS/CSL files, working documents (DOC) and the knowledge base (KNO).  The workspace has its own search, a dashboard and an activity feed.

Collaboration: owner / editor / commenter / viewer roles (enforced on every call), comment threads on any object with @mentions, notifications, task assignment, review requests
with approve / changes-requested verdicts, and optimistic locking (an edit based on a stale version is refused with the current version).  A document that its owner classified as
confidential or restricted cannot be placed in a project that has other members.
"""
from __future__ import annotations
import difflib
import re

from ..ai.textkit import BM25, find_quote, nstems
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .citations import make_cite_key, parse_bibtex, parse_ris, from_csl, to_ref
from .common import ROLE_RANK, Analyses, Projects

SOURCE_TYPES = ("journal", "book", "chapter", "report", "thesis", "web", "conference", "standard", "legal", "news", "dataset", "preprint", "policy", "grey", "other")
TARGET_KINDS = ("project", "source", "evidence", "note", "question", "task", "document")
MAX_TEXT = 400_000


class WorkspaceService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an = app, app.db, projects, analyses

    # ------------------------------------------------------------------ projects
    def create(self, p: Principal, title: str, *, description: str = "", discipline: str | None = None, settings: dict | None = None) -> dict:
        p.require("res.use")
        title = title.strip()
        if not 3 <= len(title) <= 200:
            raise ValidationError("title must be 3-200 characters")
        pid, ts = new_id("rp"), now()
        self.db.insert("res_projects", {"id": pid, "tenant_id": p.tenant_id, "owner_id": p.user_id, "title": title, "description": description, "discipline": discipline, "status": "active",
                                        "settings": jdumps({"citation_style": "apa7", **(settings or {})}), "created_at": ts, "updated_at": ts})
        self.pr.log(p, pid, "project.created", pid, {"title": title})
        self.app.audit.record("res.project_created", actor=p.user_id, tenant_id=p.tenant_id, target=pid)
        return self.get(p, pid)

    def get(self, p: Principal, pid: str) -> dict:
        pr = self.pr.project(p, pid)
        return {k: pr[k] for k in ("id", "title", "description", "discipline", "status", "settings", "owner_id", "role", "created_at", "updated_at")}

    def update(self, p: Principal, pid: str, **fields) -> dict:
        pr = self.pr.writable(p, pid, "owner")
        upd = {}
        if "title" in fields and fields["title"]:
            upd["title"] = fields["title"].strip()[:200]
        for k in ("description", "discipline"):
            if k in fields:
                upd[k] = fields[k]
        if fields.get("settings"):
            s = {**pr["settings"], **fields["settings"]}
            if s.get("citation_style") not in ("apa7", "harvard", "mla9", "ieee", "chicago", "vancouver"):
                raise ValidationError("citation_style must be apa7, harvard, mla9, ieee, chicago or vancouver")
            upd["settings"] = jdumps(s)
        if upd:
            self.db.update("res_projects", {**upd, "updated_at": now()}, "id=?", [pid])
            self.pr.log(p, pid, "project.updated", pid, {"fields": list(upd)})
        return self.get(p, pid)

    def list(self, p: Principal, *, status: str | None = None) -> list[dict]:
        rows = self.db.query("""SELECT * FROM res_projects WHERE tenant_id=? AND (owner_id=? OR id IN (SELECT project_id FROM res_members WHERE user_id=?))""" + (" AND status=?" if status else "") + " ORDER BY updated_at DESC",
                             [p.tenant_id, p.user_id, p.user_id] + ([status] if status else []))
        return [{"id": r["id"], "title": r["title"], "discipline": r["discipline"], "status": r["status"], "role": "owner" if r["owner_id"] == p.user_id else self.pr.role(p, r["id"]), "updated_at": r["updated_at"]} for r in rows]

    def overview(self, p: Principal, pid: str) -> dict:
        pr = self.pr.project(p, pid)
        c = lambda t, w="": self.db.scalar(f"SELECT COUNT(*) FROM {t} WHERE project_id=?{w}", [pid], default=0)
        tasks = {r["status"]: r["n"] for r in self.db.query("SELECT status, COUNT(*) n FROM res_tasks WHERE project_id=? GROUP BY status", [pid])}
        total_t = sum(tasks.values())
        prog = self.db.scalar("SELECT AVG(progress) FROM res_tasks WHERE project_id=?", [pid], default=0) or 0
        ev_by = {r["kind"]: r["n"] for r in self.db.query("SELECT kind, COUNT(*) n FROM res_evidence WHERE project_id=? GROUP BY kind", [pid])}
        analysed = len(self.an.all(pid, "literature"))
        n_src = c("res_sources")
        readiness = [("has_research_questions", c("res_questions") > 0), ("has_sources", n_src >= 5), ("sources_analysed", n_src > 0 and analysed >= n_src), ("has_evidence", sum(ev_by.values()) >= 5),
                     ("has_timeline", total_t > 0), ("has_draft", c("res_documents") > 0)]
        members = self.members(p, pid)
        return {"project": self.get(p, pid), "counts": {"sources": n_src, "evidence": sum(ev_by.values()), "notes": c("res_notes"), "questions": c("res_questions"), "documents": c("res_documents"), "tasks": total_t, "members": len(members)},
                "evidence_by_kind": ev_by, "tasks": {"by_status": tasks, "progress": round(prog, 3)}, "sources_analysed": analysed, "readiness": [{"check": k, "done": v} for k, v in readiness],
                "readiness_score": round(sum(v for _, v in readiness) / len(readiness), 2), "recent_activity": self.activity(p, pid, limit=8), "open_comments": self.db.scalar("SELECT COUNT(*) FROM res_comments WHERE project_id=? AND resolved=0 AND parent_id IS NULL", [pid], default=0)}

    def activity(self, p: Principal, pid: str, *, limit: int = 50, action: str | None = None) -> list[dict]:
        self.pr.project(p, pid)
        names = {u["id"]: u["display_name"] for u in self.db.query("SELECT id, display_name FROM users WHERE tenant_id=?", [p.tenant_id])}
        q, a = "SELECT * FROM res_activity WHERE project_id=?", [pid]
        if action:
            q += " AND action LIKE ?"; a.append(action + "%")
        return [{"at": r["created_at"], "actor": names.get(r["actor"], r["actor"]), "action": r["action"], "target": r["target"], "detail": jloads(r["detail"], {})} for r in self.db.query(q + " ORDER BY created_at DESC, rowid DESC LIMIT ?", a + [min(limit, 200)])]

    # ------------------------------------------------------------------ sources
    def _source_row(self, r: dict, *, text: bool = False) -> dict:
        d = jloads(r["data"], {})
        out = {"id": r["id"], "cite_key": r["cite_key"], "title": d.get("title"), "authors": d.get("authors", []), "year": d.get("year"), "type": r["source_type"] or d.get("type"), "container": d.get("container"), "doi": d.get("doi"), "url": d.get("url"),
               "abstract": d.get("abstract"), "doc_file_id": r["doc_file_id"], "kno_document_id": r["kno_document_id"], "tags": jloads(r["tags"], []), "classification": jloads(r["classification"], {}), "reliability": jloads(r["reliability"], {}), "chars": len(r["text"] or ""), "created_at": r["created_at"]}
        if text:
            out["text"] = r["text"]
        return out

    def add_source(self, p: Principal, pid: str, data: dict, *, text: str = "", doc_file_id: str | None = None, kno_document_id: str | None = None, tags: list[str] | None = None, allow_duplicate: bool = False) -> dict:
        pr = self.pr.writable(p, pid)
        d = dict(data)
        d["title"] = (d.get("title") or "").strip()
        if not d["title"]:
            raise ValidationError("a source needs a title")
        stype = (d.get("type") or "journal").lower()
        if stype not in SOURCE_TYPES:
            raise ValidationError("type must be one of " + ", ".join(SOURCE_TYPES))
        authors = []
        for a in d.get("authors") or []:
            authors.append(a if isinstance(a, dict) else {"family": a.split(",")[0].strip(), "given": a.partition(",")[2].strip()} if "," in a else {"family": a.split()[-1], "given": " ".join(a.split()[:-1])})
        d["authors"] = authors
        try:
            ref = to_ref({**d, "type": stype})
        except ValidationError as e:
            raise ValidationError("invalid source metadata: " + e.message)
        if len(text) > MAX_TEXT:
            raise ValidationError(f"source text is limited to {MAX_TEXT:,} characters")
        if not allow_duplicate:
            for r in self.db.query("SELECT id, cite_key, data FROM res_sources WHERE project_id=?", [pid]):
                od = jloads(r["data"], {})
                same_doi = ref["doi"] and od.get("doi") and ref["doi"].lower() == str(od["doi"]).lower()
                same_title = difflib.SequenceMatcher(None, ref["title"].lower(), (od.get("title") or "").lower()).ratio() >= 0.92 and (od.get("year") == ref["year"] or not od.get("year") or not ref["year"])
                if same_doi or same_title:
                    raise Conflict("this source is already in the project", detail={"existing_id": r["id"], "cite_key": r["cite_key"]})
        existing = {r["cite_key"] for r in self.db.query("SELECT cite_key FROM res_sources WHERE project_id=?", [pid])}
        key = (d.get("cite_key") if re.fullmatch(r"[a-z][a-z0-9\-]*\d{4}[a-z]?", d.get("cite_key") or "") and d["cite_key"] not in existing else None) or make_cite_key(ref, existing)
        sid = new_id("rs")
        stored = {k: d.get(k) for k in ("title", "authors", "year", "container", "volume", "issue", "pages", "publisher", "place", "doi", "url", "edition", "abstract", "keywords", "citations", "open_access", "country")}
        stored["type"] = stype
        if ref["doi"]:
            stored["doi"] = ref["doi"]
        self.db.insert("res_sources", {"id": sid, "project_id": pid, "tenant_id": p.tenant_id, "cite_key": key, "data": jdumps(stored), "doc_file_id": doc_file_id, "kno_document_id": kno_document_id, "text": text or (d.get("abstract") or ""),
                                       "source_type": stype, "classification": "{}", "reliability": "{}", "tags": jdumps(tags or []), "added_by": p.user_id, "created_at": now()})
        self.db.update("res_projects", {"updated_at": now()}, "id=?", [pid])
        self.pr.log(p, pid, "source.added", sid, {"cite_key": key, "title": d["title"][:80]})
        return self.get_source(p, pid, sid)

    def get_source(self, p: Principal, pid: str, sid: str, *, text: bool = False) -> dict:
        self.pr.project(p, pid)
        r = self.db.one("SELECT * FROM res_sources WHERE project_id=? AND (id=? OR cite_key=?)", [pid, sid, sid])
        if not r:
            raise NotFound("source not found")
        return self._source_row(r, text=text)

    def list_sources(self, p: Principal, pid: str, *, q: str | None = None, tag: str | None = None, year: str | None = None, stype: str | None = None) -> list[dict]:
        self.pr.project(p, pid)
        rows = [self._source_row(r) for r in self.db.query("SELECT * FROM res_sources WHERE project_id=? ORDER BY created_at", [pid])]
        if q:
            ql = q.lower()
            rows = [r for r in rows if ql in (r["title"] or "").lower() or ql in r["cite_key"] or any(ql in (a.get("family", "")).lower() for a in r["authors"])]
        if tag:
            rows = [r for r in rows if tag in r["tags"]]
        if year:
            rows = [r for r in rows if str(r["year"]) == year]
        if stype:
            rows = [r for r in rows if r["type"] == stype]
        return rows

    def tag_source(self, p: Principal, pid: str, sid: str, tags: list[str]) -> dict:
        self.pr.writable(p, pid)
        s = self.get_source(p, pid, sid)
        clean = sorted({t.strip().lower() for t in tags if re.fullmatch(r"[\w\-]{1,30}", t.strip())})
        self.db.update("res_sources", {"tags": jdumps(clean)}, "id=?", [s["id"]])
        return {**s, "tags": clean}

    def remove_source(self, p: Principal, pid: str, sid: str) -> dict:
        self.pr.writable(p, pid)
        s = self.get_source(p, pid, sid)
        ev = self.db.execute("DELETE FROM res_evidence WHERE source_id=?", [s["id"]])
        self.db.execute("DELETE FROM res_analyses WHERE project_id=? AND subject_id=?", [pid, s["id"]])
        self.db.execute("DELETE FROM res_appraisals WHERE source_id=?", [s["id"]])
        self.db.execute("DELETE FROM res_sources WHERE id=?", [s["id"]])
        self.pr.log(p, pid, "source.removed", s["id"], {"cite_key": s["cite_key"], "evidence_removed": ev})
        return {"removed": True, "evidence_removed": ev}

    def import_references(self, p: Principal, pid: str, content: str, fmt: str) -> dict:
        if fmt not in ("bibtex", "ris", "csl"):
            raise ValidationError("format must be bibtex, ris or csl")
        items = parse_bibtex(content) if fmt == "bibtex" else parse_ris(content) if fmt == "ris" else from_csl(content)
        if not items:
            raise ValidationError("no references found in the file")
        added, skipped = [], []
        for it in items[:500]:
            abstract = it.pop("abstract", None)
            try:
                s = self.add_source(p, pid, {**it, "abstract": abstract, "type": it.get("type", "journal")}, text=abstract or "")
                added.append({"cite_key": s["cite_key"], "title": s["title"]})
            except Conflict as e:
                skipped.append({"title": it.get("title"), "reason": "duplicate", "existing": e.detail.get("cite_key")})
            except ValidationError as e:
                skipped.append({"title": it.get("title"), "reason": e.message})
        return {"added": added, "skipped": skipped}

    def add_document(self, p: Principal, pid: str, file_id: str) -> dict:
        pr = self.pr.writable(p, pid)
        f = self.app.doc.reader.load(p, file_id)
        others = [m for m in self.pr.members(pid) if m != p.user_id]
        if others and f["classification"] in ("confidential", "restricted"):
            raise ValidationError(f"a {f['classification']} document cannot be added to a project that has other members", detail={"classification": f["classification"]})
        meta = f["metadata"]
        year = (re.search(r"\b(19|20)\d{2}\b", f["text"][:1500]) or [None])[0]
        authors = [{"family": g["name"].split()[-1], "given": " ".join(g["name"].split()[:-1])} for g in self.app.doc.entities.extract(p, file_id, save=False)["entities"] if g["type"] == "person" and any(m["start"] < 1200 for m in g["mentions"])][:4]
        s = self.add_source(p, pid, {"title": f["title"], "authors": authors, "year": year, "type": "report", "abstract": f["text"][:600]}, text=f["text"][:MAX_TEXT], doc_file_id=file_id)
        self.pr.log(p, pid, "source.from_document", s["id"], {"file_id": file_id})
        return s

    def add_knowledge(self, p: Principal, pid: str, kno_id: str) -> dict:
        self.pr.writable(p, pid)
        k = self.app.knowledge.repo
        d = k.get_document(p, kno_id)
        text = k.document_text(p, kno_id)
        year = (re.search(r"\b(19|20)\d{2}\b", text[:1500]) or [None])[0]
        return self.add_source(p, pid, {"title": d.get("title") or kno_id, "authors": [], "year": year, "type": "policy" if (d.get("doc_type") or "") in ("policy", "regulation") else "report", "abstract": text[:600]}, text=text[:MAX_TEXT], kno_document_id=kno_id)

    # ------------------------------------------------------------------ notes
    WIKI = re.compile(r"\[\[([^\[\]]{1,80})\]\]")

    def _links(self, pid: str, body: str) -> list[dict]:
        out = []
        for m in self.WIKI.finditer(body):
            name = m.group(1).strip()
            s = self.db.one("SELECT id, cite_key FROM res_sources WHERE project_id=? AND cite_key=?", [pid, name.lower()])
            n = self.db.one("SELECT id FROM res_notes WHERE project_id=? AND lower(title)=?", [pid, name.lower()])
            out.append({"text": name, "kind": "source" if s else "note" if n else None, "id": (s or n or {}).get("id") if (s or n) else None, "resolved": bool(s or n)})
        return out

    def _note_row(self, r: dict) -> dict:
        return {"id": r["id"], "title": r["title"], "body": r["body"], "tags": jloads(r["tags"], []), "links": jloads(r["links"], []), "author_id": r["author_id"], "created_at": r["created_at"], "updated_at": r["updated_at"], "version": r["updated_at"]}

    def add_note(self, p: Principal, pid: str, title: str, body: str, tags: list[str] | None = None) -> dict:
        self.pr.writable(p, pid)
        title = title.strip()
        if not title:
            raise ValidationError("a note needs a title")
        if self.db.one("SELECT 1 FROM res_notes WHERE project_id=? AND lower(title)=?", [pid, title.lower()]):
            raise Conflict("a note with this title already exists")
        tg = sorted({t.lower() for t in (tags or [])} | {t.lower() for t in re.findall(r"(?<!\w)#([A-Za-z][\w\-]{1,29})", body)})
        nid, ts = new_id("rn"), now()
        self.db.insert("res_notes", {"id": nid, "project_id": pid, "tenant_id": p.tenant_id, "author_id": p.user_id, "title": title[:200], "body": body, "tags": jdumps(tg), "links": jdumps(self._links(pid, body)), "created_at": ts, "updated_at": ts})
        self.pr.log(p, pid, "note.added", nid, {"title": title[:80]})
        return self.get_note(p, pid, nid)

    def get_note(self, p: Principal, pid: str, nid: str) -> dict:
        self.pr.project(p, pid)
        r = self.db.one("SELECT * FROM res_notes WHERE project_id=? AND id=?", [pid, nid])
        if not r:
            raise NotFound("note not found")
        out = self._note_row(r)
        out["backlinks"] = [{"id": x["id"], "title": x["title"]} for x in self.db.query("SELECT id, title FROM res_notes WHERE project_id=? AND id!=? AND lower(body) LIKE ?", [pid, nid, f"%[[{r['title'].lower()}]]%"])]
        return out

    def update_note(self, p: Principal, pid: str, nid: str, *, body: str | None = None, title: str | None = None, tags: list[str] | None = None, expected_version: float | None = None) -> dict:
        self.pr.writable(p, pid)
        r = self.db.one("SELECT * FROM res_notes WHERE project_id=? AND id=?", [pid, nid])
        if not r:
            raise NotFound("note not found")
        if expected_version is not None and abs(float(expected_version) - r["updated_at"]) > 1e-6:
            raise Conflict("the note was changed by someone else after you opened it", detail={"current_version": r["updated_at"], "current": self._note_row(r)})
        upd = {}
        if body is not None:
            upd.update({"body": body, "links": jdumps(self._links(pid, body))})
            upd["tags"] = jdumps(sorted(set(jloads(r["tags"], [])) | {t.lower() for t in re.findall(r"(?<!\w)#([A-Za-z][\w\-]{1,29})", body)}))
        if title:
            upd["title"] = title.strip()[:200]
        if tags is not None:
            upd["tags"] = jdumps(sorted({t.lower() for t in tags}))
        self.db.update("res_notes", {**upd, "updated_at": now()}, "id=?", [nid])
        self.pr.log(p, pid, "note.updated", nid)
        return self.get_note(p, pid, nid)

    def delete_note(self, p: Principal, pid: str, nid: str) -> dict:
        self.pr.writable(p, pid)
        if not self.db.execute("DELETE FROM res_notes WHERE project_id=? AND id=?", [pid, nid]):
            raise NotFound("note not found")
        return {"deleted": True}

    def list_notes(self, p: Principal, pid: str, *, tag: str | None = None, q: str | None = None) -> list[dict]:
        self.pr.project(p, pid)
        rows = [self._note_row(r) for r in self.db.query("SELECT * FROM res_notes WHERE project_id=? ORDER BY updated_at DESC", [pid])]
        if tag:
            rows = [r for r in rows if tag.lower() in r["tags"]]
        if q:
            rows = [r for r in rows if q.lower() in (r["title"] + " " + r["body"]).lower()]
        return rows

    # ------------------------------------------------------------------ workspace search
    def search(self, p: Principal, pid: str, query: str, *, limit: int = 20) -> dict:
        self.pr.project(p, pid)
        corpus = []
        for r in self.db.query("SELECT id, cite_key, data, text FROM res_sources WHERE project_id=?", [pid]):
            d = jloads(r["data"], {})
            corpus.append(("source", r["id"], f"{d.get('title', '')} {d.get('abstract', '') or ''} {r['text'][:5000]}", d.get("title"), r["cite_key"]))
        for r in self.db.query("SELECT id, title, body FROM res_notes WHERE project_id=?", [pid]):
            corpus.append(("note", r["id"], r["title"] + " " + r["body"], r["title"], None))
        for r in self.db.query("SELECT id, text, source_id FROM res_evidence WHERE project_id=?", [pid]):
            corpus.append(("evidence", r["id"], r["text"], r["text"][:80], r["source_id"]))
        for r in self.db.query("SELECT id, text FROM res_questions WHERE project_id=?", [pid]):
            corpus.append(("question", r["id"], r["text"], r["text"][:80], None))
        if not corpus or not query.strip():
            return {"query": query, "results": []}
        bm = BM25([c[2] for c in corpus])
        res = []
        for i, sc in bm.search(query, limit=limit):
            kind, oid, text, title, extra = corpus[i]
            m = re.search(r"\b" + re.escape(nstems(query)[0] if nstems(query) else query.split()[0]) + r"\w*", text, re.I) if query.split() else None
            pos = m.start() if m else 0
            res.append({"kind": kind, "id": oid, "title": title, "ref": extra, "score": round(sc, 3), "snippet": text[max(0, pos - 60):pos + 140].replace("\n", " ")})
        return {"query": query, "results": res}

    # ------------------------------------------------------------------ RES026 collaboration
    def members(self, p: Principal, pid: str) -> list[dict]:
        pr = self.pr.project(p, pid)
        names = {u["id"]: u for u in self.db.query("SELECT id, display_name, role FROM users WHERE tenant_id=?", [p.tenant_id])}
        out = [{"user_id": pr["owner_id"], "name": names.get(pr["owner_id"], {}).get("display_name"), "role": "owner"}]
        for m in self.db.query("SELECT user_id, role, created_at FROM res_members WHERE project_id=? ORDER BY created_at", [pid]):
            out.append({"user_id": m["user_id"], "name": names.get(m["user_id"], {}).get("display_name"), "role": m["role"], "since": m["created_at"]})
        return out

    def set_member(self, p: Principal, pid: str, user_id: str, role: str) -> dict:
        pr = self.pr.writable(p, pid, "owner")
        if role not in ("editor", "commenter", "viewer"):
            raise ValidationError("role must be editor, commenter or viewer")
        if user_id == pr["owner_id"]:
            raise ValidationError("the owner's role cannot be changed")
        u = self.db.one("SELECT id, display_name FROM users WHERE id=? AND tenant_id=? AND status='active'", [user_id, p.tenant_id])
        if not u:
            raise NotFound("user not found in this tenant")
        exists = self.db.one("SELECT 1 FROM res_members WHERE project_id=? AND user_id=?", [pid, user_id])
        if exists:
            self.db.update("res_members", {"role": role}, "project_id=? AND user_id=?", [pid, user_id])
        else:
            self.db.insert("res_members", {"project_id": pid, "tenant_id": p.tenant_id, "user_id": user_id, "role": role, "invited_by": p.user_id, "created_at": now()})
            leaks = self.db.query("SELECT d.id FROM res_sources s JOIN doc_files d ON d.id=s.doc_file_id WHERE s.project_id=? AND d.classification IN ('confidential','restricted')", [pid])
            if leaks:
                self.db.execute("DELETE FROM res_members WHERE project_id=? AND user_id=?", [pid, user_id])
                raise ValidationError("this project contains confidential or restricted documents and cannot be shared", detail={"documents": [x["id"] for x in leaks]})
        self.notify(p, pid, [user_id], "project.invited", {"role": role, "title": pr["title"]})
        self.pr.log(p, pid, "member.set", user_id, {"role": role})
        self.app.audit.record("res.member_set", actor=p.user_id, tenant_id=p.tenant_id, target=pid, detail={"user": user_id, "role": role})
        return {"user_id": user_id, "name": u["display_name"], "role": role}

    def remove_member(self, p: Principal, pid: str, user_id: str) -> dict:
        pr = self.pr.project(p, pid)
        if user_id != p.user_id and pr["role"] != "owner":
            raise Forbidden("only the owner can remove other members")
        if not self.db.execute("DELETE FROM res_members WHERE project_id=? AND user_id=?", [pid, user_id]):
            raise NotFound("not a member")
        self.db.execute("UPDATE res_tasks SET assignee=NULL WHERE project_id=? AND assignee=?", [pid, user_id])
        self.pr.log(p, pid, "member.removed", user_id)
        return {"removed": True}

    def notify(self, p: Principal, pid: str | None, user_ids: list[str], kind: str, payload: dict) -> int:
        n = 0
        for uid in dict.fromkeys(user_ids):
            if uid == p.user_id:
                continue
            self.db.insert("res_notifications", {"id": new_id("rno"), "tenant_id": p.tenant_id, "user_id": uid, "project_id": pid, "kind": kind, "payload": jdumps({**payload, "from": p.user_id}), "read": 0, "created_at": now()})
            n += 1
        return n

    def _mentions(self, p: Principal, pid: str, body: str) -> list[str]:
        out = []
        members = self.pr.members(pid)
        users = {u["id"]: (u["display_name"] or "").lower() for u in self.db.query("SELECT id, display_name FROM users WHERE tenant_id=?", [p.tenant_id]) if u["id"] in members}
        for m in re.finditer(r"@([\w.\-]+)", body):
            tok = m.group(1).lower()
            for uid, name in users.items():
                if tok == uid.lower() or (name and tok in re.split(r"\s+", name)):
                    out.append(uid)
        return list(dict.fromkeys(out))

    def add_comment(self, p: Principal, pid: str, target_kind: str, target_id: str, body: str, *, parent_id: str | None = None) -> dict:
        self.pr.writable(p, pid, "commenter")
        if target_kind not in TARGET_KINDS:
            raise ValidationError("target_kind must be one of " + ", ".join(TARGET_KINDS))
        if not body.strip():
            raise ValidationError("comment is empty")
        tables = {"source": "res_sources", "evidence": "res_evidence", "note": "res_notes", "question": "res_questions", "task": "res_tasks", "document": "res_documents"}
        if target_kind == "project":
            target_id = pid
        elif not self.db.one(f"SELECT 1 FROM {tables[target_kind]} WHERE id=? AND project_id=?", [target_id, pid]):
            raise NotFound(f"{target_kind} not found in this project")
        if parent_id and not self.db.one("SELECT 1 FROM res_comments WHERE id=? AND project_id=?", [parent_id, pid]):
            raise NotFound("parent comment not found")
        ment = self._mentions(p, pid, body)
        cid = new_id("rc")
        self.db.insert("res_comments", {"id": cid, "project_id": pid, "tenant_id": p.tenant_id, "target_kind": target_kind, "target_id": target_id, "author_id": p.user_id, "body": body.strip()[:4000], "mentions": jdumps(ment), "parent_id": parent_id, "resolved": 0, "created_at": now()})
        notify = list(ment)
        if parent_id:
            notify.append(self.db.scalar("SELECT author_id FROM res_comments WHERE id=?", [parent_id]))
        self.notify(p, pid, notify, "comment", {"comment_id": cid, "target": f"{target_kind}:{target_id}", "mentioned": p.user_id and [m for m in ment]})
        self.pr.log(p, pid, "comment.added", cid, {"target": f"{target_kind}:{target_id}"})
        return {"id": cid, "target_kind": target_kind, "target_id": target_id, "mentions": ment}

    def comments(self, p: Principal, pid: str, *, target_kind: str | None = None, target_id: str | None = None, unresolved: bool = False) -> list[dict]:
        self.pr.project(p, pid)
        q, a = "SELECT * FROM res_comments WHERE project_id=?", [pid]
        if target_kind:
            q += " AND target_kind=?"; a.append(target_kind)
        if target_id:
            q += " AND target_id=?"; a.append(target_id)
        if unresolved:
            q += " AND resolved=0"
        names = {u["id"]: u["display_name"] for u in self.db.query("SELECT id, display_name FROM users WHERE tenant_id=?", [p.tenant_id])}
        rows = [{"id": r["id"], "target_kind": r["target_kind"], "target_id": r["target_id"], "author": names.get(r["author_id"]), "author_id": r["author_id"], "body": r["body"], "mentions": jloads(r["mentions"], []), "parent_id": r["parent_id"],
                 "resolved": bool(r["resolved"]), "created_at": r["created_at"], "replies": []} for r in self.db.query(q + " ORDER BY created_at, rowid", a)]
        by = {r["id"]: r for r in rows}
        roots = []
        for r in rows:
            (by[r["parent_id"]]["replies"] if r["parent_id"] in by else roots).append(r)
        return roots

    def resolve_comment(self, p: Principal, pid: str, cid: str, resolved: bool = True) -> dict:
        self.pr.writable(p, pid, "commenter")
        r = self.db.one("SELECT * FROM res_comments WHERE id=? AND project_id=?", [cid, pid])
        if not r:
            raise NotFound("comment not found")
        if r["author_id"] != p.user_id and ROLE_RANK[self.pr.role(p, pid)] < ROLE_RANK["editor"]:
            raise Forbidden("only the author or an editor can resolve a comment")
        self.db.update("res_comments", {"resolved": int(resolved)}, "id=? OR parent_id=?", [cid, cid])
        return {"id": cid, "resolved": resolved}

    def request_review(self, p: Principal, pid: str, target_kind: str, target_id: str, reviewer_id: str, message: str = "") -> dict:
        self.pr.writable(p, pid, "editor")
        if reviewer_id not in self.pr.members(pid):
            raise ValidationError("the reviewer must be a member of the project")
        if reviewer_id == p.user_id:
            raise ValidationError("you cannot review your own work")
        if target_kind not in ("document", "note", "source", "question"):
            raise ValidationError("target_kind must be document, note, source or question")
        tbl = {"document": "res_documents", "note": "res_notes", "source": "res_sources", "question": "res_questions"}[target_kind]
        if not self.db.one(f"SELECT 1 FROM {tbl} WHERE id=? AND project_id=?", [target_id, pid]):
            raise NotFound(f"{target_kind} not found in this project")
        rid = self.an.put(p, pid, "review", new_id("rv"), {"target_kind": target_kind, "target_id": target_id, "requested_by": p.user_id, "reviewer": reviewer_id, "message": message, "status": "requested", "requested_at": now()}, replace=False)
        sub = self.db.one("SELECT subject_id FROM res_analyses WHERE id=?", [rid])["subject_id"]
        self.notify(p, pid, [reviewer_id], "review.requested", {"review_id": sub, "target": f"{target_kind}:{target_id}"})
        self.pr.log(p, pid, "review.requested", sub, {"reviewer": reviewer_id})
        return {"review_id": sub, "status": "requested"}

    def submit_review(self, p: Principal, pid: str, review_id: str, verdict: str, comment: str = "") -> dict:
        self.pr.writable(p, pid, "commenter")
        if verdict not in ("approve", "changes_requested"):
            raise ValidationError("verdict must be approve or changes_requested")
        r = self.db.one("SELECT * FROM res_analyses WHERE project_id=? AND kind='review' AND subject_id=?", [pid, review_id])
        if not r:
            raise NotFound("review not found")
        d = jloads(r["result"], {})
        if d["reviewer"] != p.user_id:
            raise Forbidden("only the requested reviewer can submit this review")
        if d["status"] != "requested":
            raise Conflict("this review has already been submitted")
        if verdict == "changes_requested" and not comment.strip():
            raise ValidationError("explain the changes you are requesting")
        d.update({"status": verdict, "comment": comment, "decided_at": now()})
        self.db.update("res_analyses", {"result": jdumps(d)}, "id=?", [r["id"]])
        self.notify(p, pid, [d["requested_by"]], "review." + verdict, {"review_id": review_id, "target": f"{d['target_kind']}:{d['target_id']}"})
        self.pr.log(p, pid, "review." + verdict, review_id)
        return {"review_id": review_id, "status": verdict}

    def reviews(self, p: Principal, pid: str, status: str | None = None) -> list[dict]:
        self.pr.project(p, pid)
        out = [{"review_id": r["subject_id"], **jloads(r["result"], {})} for r in self.db.query("SELECT * FROM res_analyses WHERE project_id=? AND kind='review' ORDER BY created_at", [pid])]
        return [r for r in out if not status or r["status"] == status]

    def notifications(self, p: Principal, *, unread: bool = False, limit: int = 50) -> list[dict]:
        q, a = "SELECT * FROM res_notifications WHERE tenant_id=? AND user_id=?", [p.tenant_id, p.user_id]
        if unread:
            q += " AND read=0"
        return [{"id": r["id"], "project_id": r["project_id"], "kind": r["kind"], "payload": jloads(r["payload"], {}), "read": bool(r["read"]), "at": r["created_at"]} for r in self.db.query(q + " ORDER BY created_at DESC, rowid DESC LIMIT ?", a + [min(limit, 200)])]

    def mark_read(self, p: Principal, ids: list[str] | None = None) -> dict:
        if ids:
            n = self.db.execute(f"UPDATE res_notifications SET read=1 WHERE user_id=? AND id IN ({','.join('?' * len(ids))})", [p.user_id] + ids)
        else:
            n = self.db.execute("UPDATE res_notifications SET read=1 WHERE user_id=? AND read=0", [p.user_id])
        return {"marked": n}
