"""Batch 6 carry-overs for the institutional assistant.

* SessionMemory   - remembers the programme, course, term and level a person was just asking about, so "and the fees for it?" or "what about term 2?" is understood
* Escalation      - turns an unsatisfactory answer into a support request, with the question and what the assistant said attached
* FloodControl    - per-person limits so one account cannot overwhelm the assistant; repeat offenders are paused for growing periods; optionally (config ``ins.flood_duplicates``) an identical question within 90 seconds returns the earlier answer
* StarterPack     - blank templates (as drafts, never approved) so a new college can see what each kind of record looks like
* GlobalSearch    - one search box across approved records, FAQs, announcements, knowledge documents and the person's own requests
* Exports         - spreadsheet-safe CSV of the question log, requests and records for staff, with every export logged
"""
from __future__ import annotations

import re
import time
from collections import defaultdict, deque

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, RateLimited, ValidationError
from ..sec.common import csv_rows

FOLLOW_UP_START = re.compile(r"(?i)^\s*(and|what about|how about|also|then|so|ok|okay|but|what of)\b")
FOLLOW_UP_WORDS = re.compile(r"(?i)\b(it|that|this|there|those|them|same|again|too)\b")
ENTITY_FIELDS = ("programmes", "course_codes", "terms", "levels", "academic_years")


class SessionMemory:
    """Short-lived context for one conversation. Stored per person and session; cleared with the session or on request."""

    TTL_S = 3 * 3600

    def __init__(self, app):
        self.app = app
        self.db = app.db

    def recall(self, p: Principal, session_id: str | None) -> dict:
        if not session_id:
            return {}
        row = self.db.one(
            "SELECT entities, last_domain, turns, updated_at FROM ins_session_state WHERE tenant_id=? AND user_id=? AND session_id=?",
            [p.tenant_id, p.user_id, session_id],
        )
        if not row or now() - row["updated_at"] > self.TTL_S:
            return {}
        return {"entities": jloads(row["entities"], {}), "domain": row["last_domain"], "turns": row["turns"]}

    def is_follow_up(self, question: str) -> bool:
        words = re.findall(r"\w+", question)
        return bool(FOLLOW_UP_START.match(question) or FOLLOW_UP_WORDS.search(question) or len(words) <= 5)

    def augment(self, entities, question: str, context: dict) -> list[str]:
        """Fills entity lists the question left empty. Returns what was carried over so the answer can say so."""
        carried: list[str] = []
        known = context.get("entities") or {}
        if not known or not self.is_follow_up(question):
            return carried
        for name in ENTITY_FIELDS:
            if known.get(name) and not getattr(entities, name, None):
                setattr(entities, name, list(known[name]))
                carried.append(f"{name.replace('_', ' ')}: {', '.join(map(str, known[name]))}")
        return carried

    def remember(self, p: Principal, session_id: str | None, entities, domain: str, question_id: str) -> None:
        if not session_id:
            return
        new = {name: list(getattr(entities, name, []) or []) for name in ENTITY_FIELDS}
        new = {k: v for k, v in new.items() if v}
        old = self.recall(p, session_id)
        merged = dict(old.get("entities", {}))
        merged.update(new)
        row = {
            "entities": jdumps(merged),
            "last_domain": domain,
            "last_question_id": question_id,
            "turns": old.get("turns", 0) + 1,
            "updated_at": now(),
        }
        key = [p.tenant_id, p.user_id, session_id]
        updated = self.db.update("ins_session_state", row, "tenant_id=? AND user_id=? AND session_id=?", key)
        if not updated:
            self.db.insert("ins_session_state", {"tenant_id": p.tenant_id, "user_id": p.user_id, "session_id": session_id, **row})

    def clear(self, p: Principal, session_id: str) -> dict:
        removed = self.db.execute(
            "DELETE FROM ins_session_state WHERE tenant_id=? AND user_id=? AND session_id=?",
            [p.tenant_id, p.user_id, session_id],
        )
        return {"cleared": bool(removed)}

    def purge(self) -> int:
        return self.db.execute("DELETE FROM ins_session_state WHERE updated_at<?", [now() - self.TTL_S])


class Escalation:
    """Hand a question to a person. One escalation per question, and only by the person who asked it."""

    OFFICE_KIND = {"fees": "student_support", "ict": "ict", "library": "library"}

    def __init__(self, app, ins):
        self.app = app
        self.ins = ins
        self.db = app.db

    def escalate(self, p: Principal, question_id: str, note: str = "") -> dict:
        q = self.db.one("SELECT * FROM ins_questions WHERE id=? AND tenant_id=?", [question_id, p.tenant_id])
        if not q or q["user_id"] != p.user_id:
            raise NotFound("question not found")
        existing = self.db.one("SELECT request_id FROM ins_escalations WHERE tenant_id=? AND question_id=?", [p.tenant_id, question_id])
        if existing:
            raise Conflict("this question was already escalated", detail={"request_id": existing["request_id"]})
        structured = jloads(q["structured"], {})
        said = structured.get("answer") if isinstance(structured, dict) else None
        lines = [
            f"Question: {q['question']}",
            f"Topic: {q['domain']}",
            f"The assistant's status: {q['status']} (confidence {q['confidence']})",
        ]
        if said:
            lines.append(f"What the assistant said: {said[:800]}")
        if note.strip():
            lines.append(f"The person adds: {note.strip()[:600]}")
        subject = f"Assistant could not resolve: {q['question'][:90]}"
        request = self.ins.desk.create(p, "student_support", subject, "\n".join(lines), confidential=q["status"] == "referred")
        self.db.insert("ins_escalations", {
            "id": new_id("esc"), "tenant_id": p.tenant_id, "question_id": question_id,
            "request_id": request["id"], "user_id": p.user_id, "reason": note[:300], "created_at": now(),
        })
        self.db.execute("UPDATE ins_questions SET status=? WHERE id=? AND status IN ('abstained','partial')", ["escalated", question_id])
        self.app.audit.record("ins.question.escalate", actor=p.user_id, tenant_id=p.tenant_id, target=question_id, detail={"request": request["id"]})
        return {"question_id": question_id, "request": request}

    def stats(self, tenant_id: str, days: int = 30) -> dict:
        rows = self.db.query(
            "SELECT q.domain, COUNT(*) n FROM ins_escalations e JOIN ins_questions q ON q.id=e.question_id "
            "WHERE e.tenant_id=? AND e.created_at>=? GROUP BY q.domain ORDER BY n DESC",
            [tenant_id, now() - days * 86400],
        )
        return {"days": days, "by_topic": rows, "total": sum(r["n"] for r in rows)}


class FloodControl:
    """Sliding-window limit per person, duplicate suppression and escalating pauses."""

    PAUSES_S = (60, 300, 900, 3600)

    def __init__(self, app):
        self.app = app
        self.db = app.db
        self._hits: dict[tuple[str, str], deque] = defaultdict(deque)
        self._recent: dict[tuple[str, str], tuple[str, float, str]] = {}

    def _limit(self, tenant_id: str) -> int:
        return int(self.app.config.get("ins.flood_per_minute", tenant_id, 20))

    def admit(self, p: Principal, question: str) -> dict | None:
        """Returns None to proceed, a dict for a duplicate (answer already given), or raises RateLimited."""
        if p.can("ins.manage"):
            return None
        key = (p.tenant_id, p.user_id)
        block = self.db.one("SELECT blocked_until, strikes FROM ins_blocks WHERE tenant_id=? AND user_id=?", key)
        if block and block["blocked_until"] > now():
            wait = int(block["blocked_until"] - now()) + 1
            raise RateLimited("You are asking too quickly. Please wait a little and try again.", detail={"retry_after": wait})
        t = time.monotonic()
        window = self._hits[key]
        while window and t - window[0] > 60:
            window.popleft()
        window.append(t)
        if len(window) > self._limit(p.tenant_id):
            strikes = (block["strikes"] if block else 0) + 1
            pause = self.PAUSES_S[min(strikes - 1, len(self.PAUSES_S) - 1)]
            row = {"blocked_until": now() + pause, "strikes": strikes, "reason": "too many questions per minute", "updated_at": now()}
            if not self.db.update("ins_blocks", row, "tenant_id=? AND user_id=?", key):
                self.db.insert("ins_blocks", {"tenant_id": p.tenant_id, "user_id": p.user_id, **row})
            self.app.audit.record("ins.flood.block", actor=p.user_id, tenant_id=p.tenant_id, outcome="denied", detail={"strikes": strikes, "pause_s": pause})
            raise RateLimited("Too many questions in a minute. Please slow down.", detail={"retry_after": pause})
        norm = re.sub(r"\W+", " ", question.lower()).strip()
        last = self._recent.get(key)
        if last and last[0] == norm and t - last[1] < 90 and self.app.config.get("ins.flood_duplicates", p.tenant_id, False):
            return {"duplicate": True, "previous_question_id": last[2]}
        return None

    def note_answer(self, p: Principal, question_id: str, question: str, status: str) -> None:
        """Only a finished answer makes the same question a duplicate; a consent prompt or an error must not."""
        if status in ("answered", "abstained"):
            self._recent[(p.tenant_id, p.user_id)] = (re.sub(r"\W+", " ", question.lower()).strip(), time.monotonic(), question_id)

    def blocked(self, tenant_id: str) -> list[dict]:
        return self.db.query(
            "SELECT user_id, blocked_until, strikes, reason FROM ins_blocks WHERE tenant_id=? AND blocked_until>? ORDER BY blocked_until DESC",
            [tenant_id, now()],
        )

    def unblock(self, p: Principal, user_id: str) -> dict:
        n = self.db.execute("DELETE FROM ins_blocks WHERE tenant_id=? AND user_id=?", [p.tenant_id, user_id])
        self._hits.pop((p.tenant_id, user_id), None)
        self.app.audit.record("ins.flood.unblock", actor=p.user_id, tenant_id=p.tenant_id, target=user_id)
        return {"unblocked": bool(n)}


GLOSSARY_STARTER = [
    ("CDACC", "TVET Curriculum Development, Assessment and Certification Council, the body that develops competency-based curricula and certifies TVET assessments.", ["tvet cdacc"]),
    ("TVETA", "The Technical and Vocational Education and Training Authority, which licenses and accredits TVET institutions.", ["tveta kenya"]),
    ("KNEC", "The Kenya National Examinations Council, which sets and marks national examinations.", []),
    ("CBET", "Competency Based Education and Training: learners are assessed on whether they can perform tasks to a standard.", ["cbt", "competency based"]),
    ("Unit of competency", "A defined set of skills and knowledge a learner must demonstrate; assessed as competent or not yet competent.", ["unit of competence"]),
    ("CAT", "Continuous assessment test, a test taken during the term that counts towards the final mark.", ["continuous assessment"]),
    ("Supplementary examination", "A second chance to sit an examination you narrowly failed.", ["supp", "supps"]),
    ("Deferment", "Formal permission to postpone studies for a set period and resume later.", ["defer", "deferring"]),
    ("Clearance", "Confirmation from each department that a student owes nothing, required before graduation or leaving.", ["cleared"]),
    ("Transcript", "An official record of the units taken and the marks or grades obtained.", ["academic record"]),
]

GRADING_STARTER = {
    "bands": [
        {"min": 70, "grade": "A", "points": 4.0, "descriptor": "Distinction"},
        {"min": 60, "grade": "B", "points": 3.0, "descriptor": "Credit"},
        {"min": 50, "grade": "C", "points": 2.0, "descriptor": "Pass"},
        {"min": 40, "grade": "D", "points": 1.0, "descriptor": "Marginal pass"},
        {"min": 0, "grade": "E", "points": 0.0, "descriptor": "Fail"},
    ],
    "classification": [{"min_gpa": 3.5, "name": "Distinction"}, {"min_gpa": 2.5, "name": "Credit"}, {"min_gpa": 1.5, "name": "Pass"}],
    "pass_grade_min": 40,
}

PLAYBOOK_STARTER = [
    ("reset-portal-password", {"domain": "ict", "title": "Reset student portal password", "triggers": ["forgot password", "cannot log in to the portal"],
                               "steps": ["Open the portal sign-in page.", "Choose 'Forgot password' and follow the instructions sent to your registered address."],
                               "office": "ICT Helpdesk", "escalate_when": ["the reset message does not arrive within 15 minutes"]}),
    ("lost-id-card", {"domain": "student_support", "title": "Replace a lost student ID card", "triggers": ["lost my id", "lost student card"],
                      "steps": ["Report the loss to the registrar's office.", "Pay the replacement fee if one applies.", "Collect the new card when notified."],
                      "office": "Registrar", "escalate_when": ["the card is needed for an examination within three days"]}),
]


class StarterPack:
    """Templates for a new college. Every item is created as a *draft that is not submitted*: nothing reaches an answer until a person edits and approves it."""

    NOTE = "Starter template. Replace every figure and name with the college's own before submitting."

    def __init__(self, app, store):
        self.app = app
        self.store = store

    def items(self) -> list[dict]:
        out = [{"id": "grading-scale", "kind": "grading_scale", "key": "default", "title": "Grading scale (template)", "data": GRADING_STARTER}]
        out += [{"id": f"glossary-{term.lower().replace(' ', '-')}", "kind": "glossary", "key": term.lower().replace(" ", "-"), "title": term,
                 "data": {"term": term, "meaning": meaning, "aliases": aliases}} for term, meaning, aliases in GLOSSARY_STARTER]
        out += [{"id": f"playbook-{key}", "kind": "playbook", "key": key, "title": data["title"], "data": data} for key, data in PLAYBOOK_STARTER]
        return out

    def catalogue(self, tenant_id: str) -> dict:
        items = self.items()
        for item in items:
            item["exists"] = self.store.live_one(tenant_id, item["kind"], item["key"]) is not None or self._has_any_version(tenant_id, item)
        return {"items": items, "note": self.NOTE}

    def _has_any_version(self, tenant_id: str, item: dict) -> bool:
        row = self.store.db.one("SELECT 1 FROM ins_records WHERE tenant_id=? AND kind=? AND rkey=?", [tenant_id, item["kind"], item["key"]])
        return bool(row)

    def seed(self, p: Principal, ids: list[str] | None = None) -> dict:
        p.require("ins.admin")
        created, skipped, failed = [], [], []
        for item in self.items():
            if ids and item["id"] not in ids:
                continue
            if self._has_any_version(p.tenant_id, item):
                skipped.append(item["id"])
                continue
            try:
                self.store.put(p, item["kind"], item["key"], item["data"], title=item["title"], note=self.NOTE, submit=False)
                created.append(item["id"])
            except ValidationError as exc:
                failed.append({"id": item["id"], "error": exc.message})
        self.app.audit.record("ins.starter.seed", actor=p.user_id, tenant_id=p.tenant_id, detail={"created": len(created)})
        return {"created_as_drafts": created, "already_present": skipped, "failed": failed, "note": self.NOTE}


SEARCH_KINDS = ("office", "service", "process", "programme", "course", "fee_item", "fee_policy", "calendar_event", "exam_rule", "registration_rule", "library_rule", "glossary", "admission_requirement")


class GlobalSearch:
    def __init__(self, app, ins):
        self.app = app
        self.ins = ins
        self.db = app.db

    def search(self, p: Principal, query: str, *, kinds: list[str] | None = None, limit: int = 20) -> dict:
        query = (query or "").strip()
        if len(query) < 2:
            raise ValidationError("search needs at least two characters")
        groups: dict[str, list[dict]] = {}
        wanted = [k for k in (kinds or SEARCH_KINDS) if k in self.ins.store.kinds]
        for kind in wanted:
            try:
                hits = self.ins.store.find(p.tenant_id, kind, query, limit=4, min_score=0.2)
            except Exception:  # noqa: BLE001 - one unsearchable kind must not break the whole search
                continue
            if hits:
                groups[kind] = [{"key": rec.key, "title": rec.title, "score": round(score, 2), "summary": self._summary(rec)} for rec, score in hits]
        faq = getattr(self.ins, "faq", None)
        if faq is not None:
            hit = faq.match(p, query)
            if hit:
                groups["faq"] = [{"key": hit["id"], "title": hit.get("question", "FAQ"), "score": round(hit["score"], 2), "summary": hit["answer"][:200]}]
        like = f"%{query.lower()}%"
        notices = self.db.query(
            "SELECT id, title FROM ins_announcements WHERE tenant_id=? AND status='published' AND LOWER(title) LIKE ? ORDER BY created_at DESC LIMIT 5",
            [p.tenant_id, like],
        ) if "ins_announcements" in self.db.tables() else []
        if notices:
            groups["announcement"] = [{"key": n["id"], "title": n["title"], "score": 0.5, "summary": ""} for n in notices]
        mine = self.db.query(
            "SELECT id, subject, status FROM ins_requests WHERE tenant_id=? AND requester_id=? AND LOWER(subject) LIKE ? ORDER BY created_at DESC LIMIT 5",
            [p.tenant_id, p.user_id, like],
        )
        if mine:
            groups["my_request"] = [{"key": r["id"], "title": r["subject"], "score": 0.5, "summary": r["status"]} for r in mine]
        total = sum(len(v) for v in groups.values())
        return {"query": query, "total": total, "groups": groups, "searched": wanted}

    @staticmethod
    def _summary(rec) -> str:
        data = rec.data or {}
        for field in ("description", "meaning", "text", "answer", "location", "responsibilities"):
            value = data.get(field)
            if isinstance(value, str) and value:
                return value[:200]
        return ""


class Exports:
    """CSV downloads for staff. Cells that begin with = + - @ are neutralised; each export is logged."""

    KINDS = {
        "questions": ("ins.analytics", ["id", "time", "role", "topic", "status", "confidence", "office"],
                      "SELECT id, created_at, role, domain, status, confidence, office FROM ins_questions WHERE tenant_id=? AND created_at>=? ORDER BY created_at DESC LIMIT ?"),
        "requests": ("ins.desk", ["id", "time", "kind", "category", "priority", "status", "subject"],
                     "SELECT id, created_at, kind, category, priority, status, subject FROM ins_requests WHERE tenant_id=? AND confidential=0 AND created_at>=? ORDER BY created_at DESC LIMIT ?"),
        "records": ("ins.manage", ["id", "kind", "key", "title", "approved_version", "latest_version"],
                    "SELECT id, kind, rkey, title, approved_version, latest_version FROM ins_records WHERE tenant_id=? AND deleted_at IS NULL AND updated_at>=? ORDER BY kind, rkey LIMIT ?"),
    }

    def __init__(self, app):
        self.app = app
        self.db = app.db

    def csv(self, p: Principal, kind: str, *, days: int = 30, limit: int = 5000) -> bytes:
        if kind not in self.KINDS:
            raise ValidationError(f"export kind must be one of {sorted(self.KINDS)}")
        permission, header, sql = self.KINDS[kind]
        p.require(permission)
        since = 0 if kind == "records" else now() - days * 86400
        rows = self.db.query(sql, [p.tenant_id, since, min(limit, 20000)])
        body = []
        for row in rows:
            cells = list(row.values())
            if len(cells) > 1 and isinstance(cells[1], float) and kind != "records":
                cells[1] = time.strftime("%Y-%m-%d %H:%M", time.gmtime(cells[1]))
            body.append(cells)
        self.db.insert("ins_exports", {"id": new_id("exp"), "tenant_id": p.tenant_id, "user_id": p.user_id, "kind": kind,
                                       "rows": len(rows), "filters": jdumps({"days": days}), "created_at": now()})
        self.app.audit.record("ins.export", actor=p.user_id, tenant_id=p.tenant_id, detail={"kind": kind, "rows": len(rows)})
        return csv_rows(header, body)

    def history(self, tenant_id: str, limit: int = 50) -> list[dict]:
        return self.db.query("SELECT id, user_id, kind, rows, created_at FROM ins_exports WHERE tenant_id=? ORDER BY created_at DESC LIMIT ?", [tenant_id, limit])
