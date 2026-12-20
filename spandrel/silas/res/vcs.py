"""RES027 Research Version Control.

A small, real version-control system for research documents (proposals, reviews, reports, drafts): content-addressed blobs, commits with parents, branches, tags, history with
per-commit change statistics, line and word diffs, three-way merge with git-style conflict markers (a merge with conflicts is *not* committed until a resolved text is supplied),
fast-forward and already-merged detection, revert, line-level blame, and optimistic concurrency (a commit that names a stale head is refused).
"""
from __future__ import annotations
import difflib
import hashlib
import re

from ..ai.textkit import diff_stats, merge3, unified_diff, word_diff
from ..core.db import now
from ..core.security import Principal
from ..core.util import new_id
from ..errors import Conflict, NotFound, ValidationError
from .common import Projects

KINDS = ("proposal", "review", "report", "draft", "notes")
MARKER = re.compile(r"^(<{7}|={7}|>{7})( .*)?$", re.M)


class VersionControl:
    def __init__(self, app, projects: Projects):
        self.app, self.db, self.pr = app, app.db, projects

    # ---------------------------------------------------------------- plumbing
    def _blob(self, content: str) -> str:
        sha = hashlib.sha256(content.encode("utf-8")).hexdigest()
        if not self.db.one("SELECT 1 FROM res_blobs WHERE sha=?", [sha]):
            self.db.insert("res_blobs", {"sha": sha, "content": content})
        return sha

    def _content(self, vid: str) -> str:
        r = self.db.one("SELECT b.content FROM res_doc_versions v JOIN res_blobs b ON b.sha=v.content_sha WHERE v.id=?", [vid])
        if not r:
            raise NotFound("version not found")
        return r["content"]

    def _doc(self, p: Principal, doc_id: str, need: str = "viewer", write: bool = False) -> tuple[dict, dict]:
        d = self.db.one("SELECT * FROM res_documents WHERE id=?", [doc_id])
        if not d or d["tenant_id"] != p.tenant_id:
            raise NotFound("document not found")
        pr = self.pr.writable(p, d["project_id"], need) if write else self.pr.project(p, d["project_id"], need)
        return dict(d), pr

    def _head(self, doc_id: str, branch: str) -> str:
        r = self.db.one("SELECT head FROM res_doc_branches WHERE document_id=? AND name=?", [doc_id, branch])
        if not r:
            raise NotFound(f"branch '{branch}' not found")
        return r["head"]

    def _version(self, vid: str) -> dict:
        v = self.db.one("SELECT * FROM res_doc_versions WHERE id=?", [vid])
        if not v:
            raise NotFound("version not found")
        return dict(v)

    def _ancestors(self, vid: str) -> dict[str, int]:
        """All ancestors (including itself) mapped to their distance in commits."""
        dist, frontier, d = {vid: 0}, [vid], 0
        while frontier:
            d += 1
            nxt = []
            for x in frontier:
                v = self._version(x)
                for par in (v["parent_id"], v["parent2_id"]):
                    if par and par not in dist:
                        dist[par] = d
                        nxt.append(par)
            frontier = nxt
        return dist

    def merge_base(self, a: str, b: str) -> str | None:
        da, db_ = self._ancestors(a), self._ancestors(b)
        common = set(da) & set(db_)
        return min(common, key=lambda x: (da[x] + db_[x], x)) if common else None

    def _pub(self, v: dict) -> dict:
        return {"id": v["id"], "parent_id": v["parent_id"], "parent2_id": v["parent2_id"], "branch": v["branch"], "message": v["message"], "author": v["author"], "content_sha": v["content_sha"], "created_at": v["created_at"], "merge": bool(v["parent2_id"])}

    # ---------------------------------------------------------------- documents and commits
    def create(self, p: Principal, pid: str, title: str, content: str, *, kind: str = "draft", message: str = "Initial version") -> dict:
        self.pr.writable(p, pid)
        if kind not in KINDS:
            raise ValidationError("kind must be one of " + ", ".join(KINDS))
        if not title.strip():
            raise ValidationError("title is required")
        did, vid = new_id("rd"), new_id("rv")
        with self.db.transaction():
            self.db.insert("res_documents", {"id": did, "project_id": pid, "tenant_id": p.tenant_id, "title": title.strip()[:200], "kind": kind, "created_by": p.user_id, "created_at": now()})
            self.db.insert("res_doc_versions", {"id": vid, "document_id": did, "tenant_id": p.tenant_id, "parent_id": None, "parent2_id": None, "branch": "main", "message": message[:200], "author": p.user_id, "content_sha": self._blob(content), "created_at": now()})
            self.db.insert("res_doc_branches", {"document_id": did, "name": "main", "head": vid})
        self.pr.log(p, pid, "document.created", did, {"title": title[:80], "kind": kind})
        return {"id": did, "title": title, "kind": kind, "head": vid, "branch": "main"}

    def list(self, p: Principal, pid: str) -> list[dict]:
        self.pr.project(p, pid)
        out = []
        for d in self.db.query("SELECT * FROM res_documents WHERE project_id=? ORDER BY created_at", [pid]):
            head = self.db.one("SELECT head FROM res_doc_branches WHERE document_id=? AND name='main'", [d["id"]])["head"]
            v = self._version(head)
            out.append({"id": d["id"], "title": d["title"], "kind": d["kind"], "head": head, "updated_at": v["created_at"], "branches": [b["name"] for b in self.db.query("SELECT name FROM res_doc_branches WHERE document_id=?", [d["id"]])]})
        return out

    def get(self, p: Principal, doc_id: str, *, branch: str = "main", version: str | None = None) -> dict:
        d, _ = self._doc(p, doc_id)
        vid = version or self._head(doc_id, branch)
        v = self._version(vid)
        if v["document_id"] != doc_id:
            raise NotFound("version not found in this document")
        text = self._content(vid)
        return {"id": doc_id, "title": d["title"], "kind": d["kind"], "version": self._pub(v), "content": text, "words": len(text.split()), "branches": {b["name"]: b["head"] for b in self.db.query("SELECT name, head FROM res_doc_branches WHERE document_id=?", [doc_id])},
                "tags": {t["name"]: t["version_id"] for t in self.db.query("SELECT name, version_id FROM res_doc_tags WHERE document_id=?", [doc_id])}}

    def commit(self, p: Principal, doc_id: str, content: str, message: str, *, branch: str = "main", expected_head: str | None = None) -> dict:
        d, _ = self._doc(p, doc_id, "editor", write=True)
        head = self._head(doc_id, branch)
        if expected_head and expected_head != head:
            raise Conflict("the branch has moved since you opened it", detail={"current_head": head, "your_base": expected_head})
        if not (message or "").strip():
            raise ValidationError("a commit message is required")
        if MARKER.search(content) and re.search(r"(?m)^<{7}", content) and re.search(r"(?m)^>{7}", content):
            raise ValidationError("the text still contains merge conflict markers")
        old = self._content(head)
        if old == content:
            raise ValidationError("nothing to commit: the content is identical to the branch head")
        vid = new_id("rv")
        self.db.insert("res_doc_versions", {"id": vid, "document_id": doc_id, "tenant_id": p.tenant_id, "parent_id": head, "parent2_id": None, "branch": branch, "message": message.strip()[:200], "author": p.user_id, "content_sha": self._blob(content), "created_at": now()})
        self.db.update("res_doc_branches", {"head": vid}, "document_id=? AND name=?", [doc_id, branch])
        self.pr.log(p, d["project_id"], "document.commit", doc_id, {"branch": branch, "message": message[:80]})
        return {"id": vid, "branch": branch, "stats": diff_stats(old, content), "parent": head}

    def history(self, p: Principal, doc_id: str, *, branch: str = "main", limit: int = 50) -> list[dict]:
        self._doc(p, doc_id)
        out, vid, seen = [], self._head(doc_id, branch), set()
        names = {u["id"]: u["display_name"] for u in self.db.query("SELECT id, display_name FROM users WHERE tenant_id=?", [p.tenant_id])}
        queue = [vid]
        while queue and len(out) < min(limit, 500):
            x = queue.pop(0)
            if x in seen:
                continue
            seen.add(x)
            v = self._version(x)
            parent = self._content(v["parent_id"]) if v["parent_id"] else ""
            out.append({**self._pub(v), "author_name": names.get(v["author"]), "stats": diff_stats(parent, self._content(x))})
            queue += [q for q in (v["parent_id"], v["parent2_id"]) if q]
            queue.sort(key=lambda q: -self._version(q)["created_at"])
        return out

    def diff(self, p: Principal, doc_id: str, a: str, b: str, *, words: bool = False) -> dict:
        self._doc(p, doc_id)
        va, vb = self._version(a), self._version(b)
        if va["document_id"] != doc_id or vb["document_id"] != doc_id:
            raise NotFound("version not found in this document")
        ta, tb = self._content(a), self._content(b)
        out = {"a": a, "b": b, "stats": diff_stats(ta, tb), "unified": unified_diff(ta, tb, a_name=a, b_name=b)}
        if words:
            out["words"] = word_diff(ta, tb)[:1000]
        return out

    # ---------------------------------------------------------------- branches, merge, tags, revert
    def branch(self, p: Principal, doc_id: str, name: str, *, from_branch: str = "main", from_version: str | None = None) -> dict:
        self._doc(p, doc_id, "editor", write=True)
        if not re.fullmatch(r"[a-z0-9][a-z0-9._\-/]{0,39}", name):
            raise ValidationError("branch name: lowercase letters, digits, . _ - / (max 40)")
        if self.db.one("SELECT 1 FROM res_doc_branches WHERE document_id=? AND name=?", [doc_id, name]):
            raise Conflict("a branch with this name already exists")
        head = from_version or self._head(doc_id, from_branch)
        if self._version(head)["document_id"] != doc_id:
            raise NotFound("version not found in this document")
        self.db.insert("res_doc_branches", {"document_id": doc_id, "name": name, "head": head})
        return {"name": name, "head": head}

    def branches(self, p: Principal, doc_id: str) -> list[dict]:
        self._doc(p, doc_id)
        out = []
        main = self._head(doc_id, "main")
        for b in self.db.query("SELECT name, head FROM res_doc_branches WHERE document_id=? ORDER BY name", [doc_id]):
            anc_b, anc_m = self._ancestors(b["head"]), self._ancestors(main)
            out.append({"name": b["name"], "head": b["head"], "ahead_of_main": len([x for x in anc_b if x not in anc_m]), "behind_main": len([x for x in anc_m if x not in anc_b])})
        return out

    def merge(self, p: Principal, doc_id: str, source: str, target: str = "main", *, message: str | None = None, resolution: str | None = None) -> dict:
        d, _ = self._doc(p, doc_id, "editor", write=True)
        if source == target:
            raise ValidationError("cannot merge a branch into itself")
        s_head, t_head = self._head(doc_id, source), self._head(doc_id, target)
        if s_head in self._ancestors(t_head):
            return {"status": "already_merged", "head": t_head}
        if t_head in self._ancestors(s_head):                                     # target has nothing the source lacks: fast-forward
            self.db.update("res_doc_branches", {"head": s_head}, "document_id=? AND name=?", [doc_id, target])
            self.pr.log(p, d["project_id"], "document.merge", doc_id, {"from": source, "into": target, "mode": "fast-forward"})
            return {"status": "fast_forward", "head": s_head}
        base = self.merge_base(t_head, s_head)
        tb, ours, theirs = (self._content(base) if base else ""), self._content(t_head), self._content(s_head)
        res = merge3(tb, ours, theirs, labels=(target, source))
        text = res["text"]
        if not res["clean"]:
            if resolution is None:
                return {"status": "conflict", "conflicts": res["conflicts"], "merged_text": text, "base": base, "ours": t_head, "theirs": s_head,
                        "hint": "resolve the conflict markers and send the final text as 'resolution'"}
            if MARKER.search(resolution) and re.search(r"(?m)^<{7}", resolution):
                raise ValidationError("the resolution still contains conflict markers")
            text = resolution
        elif resolution is not None:
            text = resolution
        vid = new_id("rv")
        self.db.insert("res_doc_versions", {"id": vid, "document_id": doc_id, "tenant_id": p.tenant_id, "parent_id": t_head, "parent2_id": s_head, "branch": target, "message": (message or f"Merge {source} into {target}")[:200],
                                            "author": p.user_id, "content_sha": self._blob(text), "created_at": now()})
        self.db.update("res_doc_branches", {"head": vid}, "document_id=? AND name=?", [doc_id, target])
        self.pr.log(p, d["project_id"], "document.merge", doc_id, {"from": source, "into": target, "conflicts_resolved": res["conflicts"]})
        return {"status": "merged", "head": vid, "conflicts_resolved": res["conflicts"], "base": base}

    def tag(self, p: Principal, doc_id: str, name: str, version: str | None = None, *, branch: str = "main") -> dict:
        self._doc(p, doc_id, "editor", write=True)
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._\-]{0,39}", name):
            raise ValidationError("tag name: letters, digits, . _ - (max 40)")
        if self.db.one("SELECT 1 FROM res_doc_tags WHERE document_id=? AND name=?", [doc_id, name]):
            raise Conflict("a tag with this name already exists")
        vid = version or self._head(doc_id, branch)
        if self._version(vid)["document_id"] != doc_id:
            raise NotFound("version not found in this document")
        self.db.insert("res_doc_tags", {"document_id": doc_id, "name": name, "version_id": vid})
        return {"tag": name, "version": vid}

    def revert(self, p: Principal, doc_id: str, version: str, *, branch: str = "main") -> dict:
        v = self._version(version)
        if v["document_id"] != doc_id:
            raise NotFound("version not found in this document")
        return self.commit(p, doc_id, self._content(version), f"Revert to {version[:12]}", branch=branch)

    def blame(self, p: Principal, doc_id: str, *, branch: str = "main") -> list[dict]:
        """For each line of the branch head: the commit that introduced it (first-parent walk)."""
        self._doc(p, doc_id)
        chain, x = [], self._head(doc_id, branch)
        while x:
            chain.append(x)
            x = self._version(x)["parent_id"]
        chain.reverse()
        lines: list[tuple[str, str]] = []
        for vid in chain:
            new = self._content(vid).splitlines()
            old = [l for l, _ in lines]
            nxt = []
            for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
                if tag == "equal":
                    nxt += lines[i1:i2]
                elif tag in ("replace", "insert"):
                    nxt += [(l, vid) for l in new[j1:j2]]
            lines = nxt
        meta = {vid: self._version(vid) for _, vid in lines}
        names = {u["id"]: u["display_name"] for u in self.db.query("SELECT id, display_name FROM users WHERE tenant_id=?", [p.tenant_id])}
        return [{"line": i + 1, "text": l, "version": vid, "author": names.get(meta[vid]["author"]), "message": meta[vid]["message"]} for i, (l, vid) in enumerate(lines)]
