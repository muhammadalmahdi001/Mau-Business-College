"""EDU022 Academic Resource Recommendations.

Candidates come from two places: the trainer-curated resource catalogue (links, videos, textbooks, LMS items) and the institutional knowledge base (approved
documents the learner is permitted to read, found with hybrid search).  Each candidate is scored on explainable components - topical relevance, level fit,
format preference, language, time budget, freshness and community/quality rating - and the response says *why* each resource was chosen.
"""
from __future__ import annotations
import math
import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError
from .common import tfidf_cosine

LEVELS = ("introductory", "intermediate", "advanced")
KINDS = ("reading", "video", "audio", "exercise", "tool", "textbook", "article", "slides", "lms_item", "past_paper")
LEVEL_RANK = {l: i for i, l in enumerate(LEVELS)}


class ResourceService:
    def __init__(self, app, curriculum, mastery):
        self.app, self.db, self.cur, self.mastery = app, app.db, curriculum, mastery

    def add(self, p: Principal, *, title: str, kind: str = "reading", course_id: str | None = None, concept: str | None = None, uri: str | None = None, document_id: str | None = None,
            language: str = "en", level: str = "intermediate", minutes: int | None = None, tags: list[str] | None = None) -> dict:
        self.cur._staff(p)
        if kind not in KINDS:
            raise ValidationError("kind must be one of " + ", ".join(KINDS))
        if level not in LEVELS:
            raise ValidationError("level must be one of " + ", ".join(LEVELS))
        if not uri and not document_id:
            raise ValidationError("a resource needs a uri or a knowledge-base document_id")
        if uri and not uri.startswith(("http://", "https://", "lms://", "/")):
            raise ValidationError("uri must be http(s), lms:// or a portal path")
        cid = None
        if course_id:
            self.cur.course(p, course_id)
            if concept:
                r = self.db.one("SELECT id FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept])
                if not r:
                    raise NotFound("concept not found")
                cid = r["id"]
        if document_id:
            self.app.knowledge.repo.get_document(p, document_id)
        rid = new_id("res")
        self.db.insert("edu_resources", {"id": rid, "tenant_id": p.tenant_id, "course_id": course_id, "concept_id": cid, "title": title, "kind": kind, "uri": uri, "document_id": document_id,
                                         "language": language, "level": level, "minutes": minutes, "tags": jdumps(tags or []), "created_by": p.user_id, "created_at": now()})
        return self.get(rid, p)

    def get(self, rid: str, p: Principal) -> dict:
        r = self.db.one("SELECT * FROM edu_resources WHERE id=? AND tenant_id=?", [rid, p.tenant_id])
        if not r:
            raise NotFound("resource not found")
        r["tags"] = jloads(r["tags"], [])
        r["rating"] = round(r["rating_sum"] / r["rating_n"], 2) if r["rating_n"] else None
        return r

    def rate(self, p: Principal, rid: str, stars: int) -> dict:
        if not 1 <= stars <= 5:
            raise ValidationError("stars must be 1-5")
        r = self.get(rid, p)
        if r["course_id"]:
            self.cur.require_member(p, r["course_id"])
        self.db.execute("UPDATE edu_resources SET rating_sum=rating_sum+?, rating_n=rating_n+1 WHERE id=?", [stars, rid])
        return self.get(rid, p)

    def _prefs(self, p: Principal) -> dict:
        try:
            return (self.app.users.get(p.user_id)["preferences"] or {}).get("edu", {}) or {}
        except Exception:
            return {}

    def recommend(self, p: Principal, *, query: str | None = None, course_id: str | None = None, concept: str | None = None, kinds: list[str] | None = None, level: str | None = None,
                  language: str | None = None, max_minutes: int | None = None, limit: int = 8, include_kb: bool = True) -> dict:
        cpt = None
        if course_id:
            self.cur.require_member(p, course_id)
        if concept and course_id:
            cpt = self.db.one("SELECT * FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept])
            if not cpt:
                raise NotFound("concept not found")
        q = " ".join(x for x in (query, cpt["name"] if cpt else None) if x)
        if not q.strip():
            raise ValidationError("give a query or a concept")
        prefs = self._prefs(p)
        want_lang = language or prefs.get("language") or "en"
        if not level:
            pk = None
            if cpt:
                r = self.db.one("SELECT p_known FROM edu_mastery WHERE user_id=? AND concept_id=?", [p.user_id, cpt["id"]])
                pk = r["p_known"] if r else None
            level = "introductory" if pk is None or pk < 0.35 else "intermediate" if pk < 0.75 else "advanced"
        if level not in LEVELS:
            raise ValidationError("level must be one of " + ", ".join(LEVELS))
        cands: list[dict] = []
        sql, prm = "SELECT * FROM edu_resources WHERE tenant_id=?", [p.tenant_id]
        if course_id:
            sql, prm = sql + " AND (course_id=? OR course_id IS NULL)", prm + [course_id]
        rows = self.db.query(sql, prm)
        if rows:
            texts = [r["title"] + " " + " ".join(jloads(r["tags"], [])) for r in rows]
            sims = tfidf_cosine(texts, q)
            for r, s in zip(rows, sims):
                bonus = 0.25 if cpt and r["concept_id"] == cpt["id"] else 0.0
                if s + bonus > 0.05:
                    cands.append({"source": "catalogue", "id": r["id"], "title": r["title"], "kind": r["kind"], "uri": r["uri"], "document_id": r["document_id"], "language": r["language"], "level": r["level"],
                                  "minutes": r["minutes"], "rating": (r["rating_sum"] / r["rating_n"]) if r["rating_n"] else None, "rating_n": r["rating_n"], "relevance": min(1.0, s * 1.5 + bonus), "age_days": None})
        if include_kb and getattr(self.app, "knowledge", None):
            try:
                hits = self.app.knowledge.search.hybrid(p, q, top_k=10)
            except Exception:
                hits = []
            seen = set()
            for h in hits:
                if h.document_id in seen:
                    continue
                seen.add(h.document_id)
                d = self.db.one("SELECT quality_score, effective_from, updated_at, language, doc_type FROM documents WHERE id=?", [h.document_id]) or {}
                age = (time.time() - (d.get("effective_from") or d.get("updated_at") or time.time())) / 86400
                cands.append({"source": "knowledge_base", "id": h.document_id, "title": h.title, "kind": "reading", "uri": None, "document_id": h.document_id, "language": d.get("language") or "en", "level": "intermediate",
                              "minutes": max(3, round(len(h.text.split()) / 200)), "rating": None, "rating_n": 0, "relevance": min(1.0, h.score), "age_days": age, "quality": d.get("quality_score"), "doc_type": d.get("doc_type")})
        scored = []
        for c in cands:
            if kinds and c["kind"] not in kinds:
                continue
            comp = {"relevance": c["relevance"]}
            comp["level_fit"] = round(1 - abs(LEVEL_RANK[c["level"]] - LEVEL_RANK[level]) / 2, 2)
            comp["language"] = 1.0 if c["language"] == want_lang else 0.3
            comp["format"] = 1.0 if prefs.get("format") == c["kind"] else 0.6
            if max_minutes and c["minutes"]:
                comp["time_fit"] = 1.0 if c["minutes"] <= max_minutes else max(0.0, 1 - (c["minutes"] - max_minutes) / max_minutes)
            if c["rating"] is not None:                      # Bayesian-averaged rating so one 5-star vote does not dominate
                comp["rating"] = ((c["rating"] * c["rating_n"]) + 3.5 * 3) / (c["rating_n"] + 3) / 5
            if c["age_days"] is not None:
                comp["freshness"] = round(math.exp(-c["age_days"] / 730), 3)
            if c.get("quality") is not None:
                comp["kb_quality"] = float(c["quality"])
            w = {"relevance": 0.45, "level_fit": 0.15, "language": 0.12, "format": 0.05, "time_fit": 0.08, "rating": 0.08, "freshness": 0.04, "kb_quality": 0.03}
            tot = sum(w[k] for k in comp)
            score = sum(w[k] * v for k, v in comp.items()) / tot
            if comp["language"] < 1 and want_lang != "en":
                score *= 0.8
            why = [f"{k.replace('_', ' ')} {round(v * 100)}%" for k, v in sorted(comp.items(), key=lambda kv: -kv[1] * w[kv[0]])[:3]]
            scored.append({**{k: c[k] for k in ("source", "id", "title", "kind", "uri", "document_id", "language", "level", "minutes")}, "score": round(score, 3), "components": {k: round(v, 3) for k, v in comp.items()}, "why": why})
        scored.sort(key=lambda r: -r["score"])
        return {"query": q, "level": level, "language": want_lang, "recommendations": scored[:limit], "candidates_considered": len(cands)}
