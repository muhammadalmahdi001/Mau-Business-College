"""Persistence for generated academic content (revision packs, case studies, lesson plans, teaching materials, summaries...).

Every artifact records who generated it, the model, the grounding sources and the quality report, and is versioned: regenerating or
editing creates version n+1 linked to its parent, so a trainer can compare and roll back.  Artifacts are private to their owner until
published by a trainer (publishing makes them readable by course members).
"""
from __future__ import annotations
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError


class ArtifactStore:
    def __init__(self, app, curriculum=None):
        self.app, self.db, self.cur = app, app.db, curriculum

    def save(self, p: Principal, kind: str, title: str, content: dict, *, course_id: str | None = None, grounding: dict | None = None, quality: dict | None = None, model: str | None = None,
             parent_id: str | None = None) -> dict:
        version = 1
        if parent_id:
            parent = self._row(p, parent_id)
            version = parent["version"] + 1
        aid, t = new_id("art"), now()
        self.db.insert("edu_artifacts", {"id": aid, "tenant_id": p.tenant_id, "user_id": p.user_id, "kind": kind, "course_id": course_id, "title": title[:200], "content": jdumps(content),
                                         "grounding": jdumps(grounding or {}), "quality": jdumps(quality or {}), "model": model, "version": version, "parent_id": parent_id, "status": "draft", "created_at": t, "updated_at": t})
        return self.get(p, aid)

    def _row(self, p: Principal, aid: str) -> dict:
        r = self.db.one("SELECT * FROM edu_artifacts WHERE id=? AND tenant_id=?", [aid, p.tenant_id])
        if not r:
            raise NotFound("artifact not found")
        for f in ("content", "grounding", "quality"):
            r[f] = jloads(r[f], {})
        return r

    def get(self, p: Principal, aid: str) -> dict:
        r = self._row(p, aid)
        if r["user_id"] != p.user_id:
            published_ok = r["status"] == "published" and r["course_id"] and self.cur and self.cur.is_member(p, r["course_id"])
            if not (published_ok or p.role in ("admin", "registrar")):
                raise NotFound("artifact not found")
        return r

    def list(self, p: Principal, *, kind: str | None = None, course_id: str | None = None, limit: int = 50, include_published: bool = True) -> list[dict]:
        sql = "SELECT id,kind,course_id,title,version,status,model,created_at,updated_at,user_id FROM edu_artifacts WHERE tenant_id=? AND (user_id=?"
        prm: list = [p.tenant_id, p.user_id]
        if include_published and self.cur:
            mine = [c["id"] for c in self.cur.list_courses(p, mine=True)] if p.role != "student" or True else []
            if mine:
                sql += f" OR (status='published' AND course_id IN ({','.join('?' * len(mine))}))"
                prm += mine
        sql += ")"
        for col, v in (("kind", kind), ("course_id", course_id)):
            if v:
                sql, prm = sql + f" AND {col}=?", prm + [v]
        return self.db.query(sql + " ORDER BY created_at DESC LIMIT ?", prm + [limit])

    def versions(self, p: Principal, aid: str) -> list[dict]:
        r = self.get(p, aid)
        chain, cur = [], r
        while cur:
            chain.append({"id": cur["id"], "version": cur["version"], "created_at": cur["created_at"], "status": cur["status"], "model": cur["model"]})
            cur = self._row(p, cur["parent_id"]) if cur["parent_id"] else None
        return chain

    def update_content(self, p: Principal, aid: str, content: dict, *, title: str | None = None) -> dict:
        r = self._row(p, aid)
        if r["user_id"] != p.user_id:
            raise Forbidden("only the author can edit an artifact")
        return self.save(p, r["kind"], title or r["title"], content, course_id=r["course_id"], grounding=r["grounding"], quality={**r["quality"], "edited_by_author": True}, model=r["model"], parent_id=aid)

    def publish(self, p: Principal, aid: str, published: bool = True) -> dict:
        r = self._row(p, aid)
        if r["user_id"] != p.user_id:
            raise Forbidden("only the author can publish an artifact")
        if p.role == "student":
            raise Forbidden("learners cannot publish content to a course")
        if not r["course_id"]:
            raise ValidationError("only course-linked artifacts can be published")
        self.db.update("edu_artifacts", {"status": "published" if published else "draft", "updated_at": now()}, "id=?", [aid])
        self.app.audit.record("edu.artifact.publish", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"published": published})
        return self.get(p, aid)

    def delete(self, p: Principal, aid: str) -> dict:
        r = self._row(p, aid)
        if r["user_id"] != p.user_id and p.role != "admin":
            raise Forbidden("only the author can delete an artifact")
        self.db.execute("DELETE FROM edu_artifacts WHERE id=?", [aid])
        return {"deleted": aid}
