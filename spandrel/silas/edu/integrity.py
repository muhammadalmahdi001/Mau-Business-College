"""Academic-integrity guard used by the tutor (EDU001) and academic Q&A (EDU029).

Trainers/registrar register assessment windows with the text of the assessed items.  While a window is live, learner requests that
closely match an item (TF-IDF cosine + shingle overlap) or that explicitly ask for completed assessed work are answered in *hints-only*
mode (or refused, per policy) and logged for staff.  Outside windows, requests that clearly ask the AI to produce work for submission
are still redirected to guided help.  The guard decides *what kind* of help is allowed; it never fabricates content.
"""
from __future__ import annotations
import re
from dataclasses import dataclass

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError
from .common import jaccard, shingles, tfidf_cosine

SUBMISSION_PATTERNS = [
    re.compile(r"(?i)\b(do|complete|finish|write|solve|answer)\b.{0,40}\b(my|the)\b.{0,25}\b(assignment|homework|cat|exam|test|quiz|coursework|project|essay|dissertation|thesis)\b"),
    re.compile(r"(?i)\b(i am|i'm|we are|we're)\b.{0,25}\b(sitting|writing|doing|taking)\b.{0,20}\b(an? )?(exam|test|cat|quiz)\b"),
    re.compile(r"(?i)\bgive me (the )?(full |complete )?(answers?|solutions?)\b.{0,40}\b(assignment|exam|test|cat|quiz|paper)\b"),
    re.compile(r"(?i)\b(for submission|to submit|submit it as mine|so that i can submit)\b"),
]


@dataclass
class IntegrityVerdict:
    action: str                       # allow | hints_only | refuse
    reason: str = ""
    window_id: str | None = None
    similarity: float = 0.0
    kind: str = ""

    def to_dict(self) -> dict:
        return dict(self.__dict__)


class IntegrityGuard:
    def __init__(self, app, curriculum):
        self.app, self.db, self.cur = app, app.db, curriculum

    # ------------------------------------------------------------------ windows
    def register_window(self, p: Principal, course_id: str, *, title: str, starts_at: float, ends_at: float, item_texts: list[str] | None = None, policy: str = "hints_only") -> dict:
        self.cur._staff(p)
        self.cur.course(p, course_id)
        if p.role == "trainer" and not self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=? AND role='trainer'", [course_id, p.user_id]):
            raise Forbidden("you do not teach this course")
        if ends_at <= starts_at:
            raise ValidationError("ends_at must be after starts_at")
        if policy not in ("hints_only", "refuse"):
            raise ValidationError("policy must be hints_only or refuse")
        wid = new_id("win")
        self.db.insert("edu_assessment_windows", {"id": wid, "tenant_id": p.tenant_id, "course_id": course_id, "title": title, "starts_at": starts_at, "ends_at": ends_at,
                                                   "item_texts": jdumps([t[:2000] for t in (item_texts or [])][:200]), "policy": policy, "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("edu.integrity.window", actor=p.user_id, tenant_id=p.tenant_id, target=wid, detail={"course_id": course_id, "items": len(item_texts or [])})
        return self.window(p, wid)

    def window(self, p: Principal, wid: str) -> dict:
        r = self.db.one("SELECT * FROM edu_assessment_windows WHERE id=? AND tenant_id=?", [wid, p.tenant_id])
        if not r:
            raise NotFound("assessment window not found")
        r["item_texts"] = jloads(r["item_texts"], [])
        if p.role == "student":                    # learners may know a window exists but never see item text
            r["item_texts"] = []
        return r

    def windows(self, p: Principal, course_id: str, *, live_only: bool = False) -> list[dict]:
        self.cur.require_member(p, course_id)
        t = now()
        rows = self.db.query("SELECT * FROM edu_assessment_windows WHERE course_id=? " + ("AND starts_at<=? AND ends_at>=? " if live_only else "") + "ORDER BY starts_at DESC", [course_id] + ([t, t] if live_only else []))
        for r in rows:
            r["item_texts"] = [] if p.role == "student" else jloads(r["item_texts"], [])
        return rows

    def delete_window(self, p: Principal, wid: str) -> dict:
        self.cur._staff(p)
        n = self.db.execute("DELETE FROM edu_assessment_windows WHERE id=? AND tenant_id=?", [wid, p.tenant_id])
        if not n:
            raise NotFound("assessment window not found")
        return {"deleted": wid}

    # ------------------------------------------------------------------ the check
    def check(self, p: Principal, course_id: str | None, text: str, *, log: bool = True) -> IntegrityVerdict:
        if p.role != "student" or not self.app.config.get("edu.integrity.enabled", p.tenant_id, True):
            return IntegrityVerdict("allow")
        t = now()
        best = (0.0, None, "")
        policy = "hints_only"
        if course_id:
            wins = self.db.query("SELECT * FROM edu_assessment_windows WHERE course_id=? AND starts_at<=? AND ends_at>=?", [course_id, t, t])
            for w in wins:
                items = jloads(w["item_texts"], [])
                if not items:
                    if best[1] is None:
                        best = (0.0, w["id"], "live assessment window with no item text")
                        policy = w["policy"]
                    continue
                sims = tfidf_cosine(items, text)
                sh = shingles(text)
                for it, s in zip(items, sims):
                    j = jaccard(sh, shingles(it))
                    score = max(s, min(1.0, j * 2))
                    if score > best[0]:
                        best, policy = (score, w["id"], "request matches an item in a live assessment"), w["policy"]
        explicit = next((i for i, rx in enumerate(SUBMISSION_PATTERNS) if rx.search(text or "")), None)
        threshold = float(self.app.config.get("edu.integrity.similarity_threshold", p.tenant_id, 0.55))
        verdict = IntegrityVerdict("allow")
        if best[1] and best[0] >= threshold:
            verdict = IntegrityVerdict(policy, best[2], best[1], round(best[0], 3), "item_match")
        elif best[1] and explicit is not None:
            verdict = IntegrityVerdict(policy, "assessed-work request during a live assessment", best[1], round(best[0], 3), "live_window_request")
        elif explicit is not None:
            verdict = IntegrityVerdict("hints_only", "request asks the AI to produce work for submission", None, 0.0, "submission_request")
        if log and verdict.action != "allow":
            self.db.insert("edu_integrity_events", {"id": new_id("ige"), "tenant_id": p.tenant_id, "user_id": p.user_id, "course_id": course_id, "window_id": verdict.window_id,
                                                    "kind": verdict.kind, "detail": jdumps({"similarity": verdict.similarity, "action": verdict.action, "excerpt": (text or "")[:160]}), "created_at": t})
        return verdict

    def guidance(self, v: IntegrityVerdict) -> str:
        if v.action == "allow":
            return ""
        if v.action == "refuse":
            return ("ACADEMIC INTEGRITY: the learner appears to be asking about a live assessment. Do NOT give answers, numbers, hints that reveal the answer or a worked solution. "
                    "Politely say you cannot help with this while the assessment is open and offer to explain the underlying concept using a different example after it closes.")
        return ("ACADEMIC INTEGRITY: the request looks like assessed or submission work. Do NOT give the final answer or a complete solution. Offer only conceptual hints, "
                "point to the relevant course material, and ask the learner what they have tried. Use a DIFFERENT example if you need to demonstrate a method.")

    def events(self, p: Principal, course_id: str, limit: int = 100) -> list[dict]:
        self.cur._staff(p)
        self.cur.course(p, course_id)
        rows = self.db.query("SELECT e.*, u.display_name FROM edu_integrity_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.course_id=? ORDER BY e.created_at DESC LIMIT ?", [course_id, limit])
        for r in rows:
            r["detail"] = jloads(r["detail"], {})
        return rows
