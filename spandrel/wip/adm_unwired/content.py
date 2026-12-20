"""ADM018 AI Knowledge Management Dashboard, ADM019 AI Document Management, ADM020 AI Conversation Moderation, ADM021 AI Feedback Management, ADM023 AI Prompt Management.

* knowledge dashboard / documents - what the knowledge base holds, what is waiting, what is stale, what is unused; list, filter and archive documents in bulk
* moderation   - anyone can report a message or conversation; moderators decide (dismiss, hide the message, warn the person) and every decision is recorded.  A moderator reads another person's
                 conversation only with a written reason, and each such view is logged and visible to the person (privacy)
* feedback     - thumbs and comments on answers are aggregated by model and by tag; negative feedback forms a review queue (message text redacted)
* prompts      - named, versioned prompt templates with variables; a new version needs approval by someone other than its author; any earlier version can be restored; ``render`` fills variables safely
"""
from __future__ import annotations

import re
import string
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import bounded, day_key, fill_days, ratio, since

CATEGORIES = ("harassment", "unsafe", "inaccurate", "private_data", "cheating", "off_topic", "other")


class KnowledgeAdmin:
    """ADM018 and ADM019."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    def dashboard(self, tenant_id: str) -> dict:
        states = self.db.query("SELECT approval_state, COUNT(*) n FROM documents WHERE tenant_id=? GROUP BY approval_state", [tenant_id])
        classes = self.db.query("SELECT classification, COUNT(*) n FROM documents WHERE tenant_id=? GROUP BY classification", [tenant_id])
        types = self.db.query("SELECT doc_type, COUNT(*) n FROM documents WHERE tenant_id=? GROUP BY doc_type ORDER BY n DESC LIMIT 10", [tenant_id])
        stale_cut = now() - 365 * 86400
        stale = self.db.scalar("SELECT COUNT(*) FROM documents WHERE tenant_id=? AND approval_state='approved' AND COALESCE(updated_at, created_at)<?", [tenant_id, stale_cut], default=0) if self._has("documents", "updated_at") else None
        sources = self.db.query("SELECT s.name, s.kind, COUNT(d.id) docs FROM knowledge_sources s LEFT JOIN documents d ON d.source_id=s.id WHERE s.tenant_id=? GROUP BY s.id ORDER BY docs DESC", [tenant_id])
        chunks = self.db.scalar("SELECT COUNT(*) FROM chunks WHERE tenant_id=? AND active=1", [tenant_id], default=0)
        questions = self.db.query("SELECT domain, COUNT(*) n FROM ins_questions WHERE tenant_id=? AND status IN ('abstained','partial') AND created_at>=? GROUP BY domain ORDER BY n DESC LIMIT 8", [tenant_id, since(days=30)]) if "ins_questions" in self.db.tables() else []
        return {
            "documents": sum(r["n"] for r in states), "by_state": {r["approval_state"]: r["n"] for r in states}, "by_classification": {r["classification"]: r["n"] for r in classes},
            "by_type": {r["doc_type"] or "untyped": r["n"] for r in types}, "active_chunks": chunks, "sources": sources, "stale_over_1y": stale,
            "unanswered_topics_30d": questions, "waiting_for_approval": next((r["n"] for r in states if r["approval_state"] == "pending"), 0),
        }

    def _has(self, table: str, column: str) -> bool:
        return column in [r["name"] for r in self.db.query(f"PRAGMA table_info({table})")] if self.db.dialect == "sqlite" else True

    def documents(self, p: Principal, *, state: str | None = None, doc_type: str | None = None, classification: str | None = None, q: str | None = None, limit: int = 50, offset: int = 0) -> dict:
        where, params = "d.tenant_id=?", [p.tenant_id]
        for col, v in (("approval_state", state), ("doc_type", doc_type), ("classification", classification)):
            if v:
                where, params = where + f" AND d.{col}=?", params + [v]
        if q:
            where, params = where + " AND LOWER(d.title) LIKE ?", params + [f"%{q.lower()}%"]
        total = self.db.scalar(f"SELECT COUNT(*) FROM documents d WHERE {where}", params, default=0)
        rows = self.db.query(
            f"SELECT d.id, d.title, d.doc_type, d.category, d.approval_state, d.classification, d.current_version, s.name source, "
            f"(SELECT COUNT(*) FROM chunks c WHERE c.document_id=d.id AND c.active=1) chunks FROM documents d JOIN knowledge_sources s ON s.id=d.source_id WHERE {where} ORDER BY d.title LIMIT ? OFFSET ?",
            params + [bounded(limit, 1, 200), max(0, offset)],
        )
        return {"total": total, "documents": rows}

    def bulk_archive(self, p: Principal, document_ids: list[str], reason: str, dry_run: bool = True) -> dict:
        ids = list(dict.fromkeys(document_ids))
        if not ids or len(ids) > 100:
            raise ValidationError("give between 1 and 100 documents")
        if len((reason or "").strip()) < 5:
            raise ValidationError("a reason is required")
        found = self.db.query(f"SELECT id, title, approval_state FROM documents WHERE tenant_id=? AND id IN ({','.join('?' * len(ids))})", [p.tenant_id, *ids])
        archivable = [d for d in found if d["approval_state"] != "archived"]
        if not dry_run:
            for d in archivable:
                self.db.update("documents", {"approval_state": "archived"}, "id=?", [d["id"]])
                self.db.execute("UPDATE chunks SET active=0 WHERE document_id=?", [d["id"]])
            self.app.audit.record("adm.documents.archive", actor=p.user_id, tenant_id=p.tenant_id, detail={"count": len(archivable), "reason": reason[:100]})
        return {"dry_run": dry_run, "would_archive" if dry_run else "archived": [{"id": d["id"], "title": d["title"]} for d in archivable],
                "not_found": sorted(set(ids) - {d["id"] for d in found}), "already_archived": [d["id"] for d in found if d["approval_state"] == "archived"]}


class Moderation:
    """ADM020."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    def report(self, p: Principal, conversation_id: str, *, message_id: str | None = None, reason: str, category: str = "other") -> dict:
        if category not in CATEGORIES:
            raise ValidationError(f"category must be one of {list(CATEGORIES)}")
        if len((reason or "").strip()) < 5:
            raise ValidationError("say what is wrong (5+ characters)")
        conv = self.db.one("SELECT id, user_id FROM conversations WHERE id=? AND tenant_id=?", [conversation_id, p.tenant_id])
        if not conv or (conv["user_id"] != p.user_id and not p.can("adm.moderate")):
            raise NotFound("conversation not found")
        subject = conv["user_id"]
        if message_id and not self.db.one("SELECT 1 FROM messages WHERE id=? AND conversation_id=?", [message_id, conversation_id]):
            raise NotFound("message not found in that conversation")
        mid = new_id("mod")
        self.db.insert("adm_moderation", {"id": mid, "tenant_id": p.tenant_id, "conversation_id": conversation_id, "message_id": message_id, "reporter_id": p.user_id, "subject_user_id": subject,
                                          "reason": reason[:500], "category": category, "created_at": now()})
        self.app.audit.record("adm.moderation.report", actor=p.user_id, tenant_id=p.tenant_id, target=conversation_id, detail={"category": category})
        return {"id": mid, "status": "open"}

    def queue(self, tenant_id: str, status: str = "open", category: str | None = None, limit: int = 100) -> list[dict]:
        sql, params = "SELECT id, conversation_id, message_id, category, reason, status, action, created_at, decided_at FROM adm_moderation WHERE tenant_id=? AND status=?", [tenant_id, status]
        if category:
            sql, params = sql + " AND category=?", params + [category]
        return self.db.query(sql + " ORDER BY created_at LIMIT ?", params + [min(limit, 500)])

    def view(self, p: Principal, moderation_id: str, reason: str) -> dict:
        """The conversation around a report. Reading needs a reason, is logged, and the person can see that it happened."""
        item = self.db.one("SELECT * FROM adm_moderation WHERE id=? AND tenant_id=?", [moderation_id, p.tenant_id])
        if not item:
            raise NotFound("report not found")
        if len((reason or "").strip()) < 10:
            raise ValidationError("a reason of at least 10 characters is required to read a conversation")
        self.db.insert("adm_conversation_views", {"tenant_id": p.tenant_id, "conversation_id": item["conversation_id"], "actor": p.user_id, "reason": reason[:300], "created_at": now()})
        self.app.audit.record("adm.conversation.view", actor=p.user_id, tenant_id=p.tenant_id, target=item["subject_user_id"], detail={"report": moderation_id})
        msgs = self.db.query("SELECT id, seq, role, content, created_at FROM messages WHERE conversation_id=? ORDER BY seq", [item["conversation_id"]])
        if item["message_id"]:
            idx = next((i for i, m in enumerate(msgs) if m["id"] == item["message_id"]), 0)
            msgs = msgs[max(0, idx - 3): idx + 4]
        else:
            msgs = msgs[:12]
        scanner = self.app.sec.scanner if getattr(self.app, "sec", None) else None
        for m in msgs:
            m["content"] = scanner.redact(m["content"], "label")[0][:2000] if scanner else m["content"][:2000]
        return {"report": {k: item[k] for k in ("id", "category", "reason", "status")}, "messages": msgs, "note": "Personal identifiers are masked. This view has been recorded."}

    def decide(self, p: Principal, moderation_id: str, action: str, note: str = "") -> dict:
        if action not in ("dismiss", "hide_message", "warn_user", "escalate"):
            raise ValidationError("action must be dismiss, hide_message, warn_user or escalate")
        item = self.db.one("SELECT * FROM adm_moderation WHERE id=? AND tenant_id=?", [moderation_id, p.tenant_id])
        if not item:
            raise NotFound("report not found")
        if item["status"] != "open":
            raise Conflict(f"report is already {item['status']}")
        if action != "dismiss" and len((note or "").strip()) < 5:
            raise ValidationError("a note is required for this action")
        if item["reporter_id"] == p.user_id and not p.can("adm.admin"):
            raise Forbidden("you cannot decide a report you made")
        if action == "hide_message":
            if not item["message_id"]:
                raise ValidationError("this report names no message to hide")
            self.db.execute("UPDATE messages SET superseded=1 WHERE id=?", [item["message_id"]])
        if action == "warn_user" and getattr(self.app, "intg", None):
            self.app.intg.notify.send(p.tenant_id, item["subject_user_id"], "in_app", subject="A message in your conversation was reviewed", body=(note or "A moderator reviewed a reported message.")[:500], urgent=True)
        if action == "escalate" and getattr(self.app, "sec", None):
            self.app.sec.incidents.open(p, f"Moderation escalation: {item['category']}", "policy_violation", "medium", f"Report {moderation_id}: {item['reason']}")
        self.db.update("adm_moderation", {"status": "closed", "action": action, "decided_by": p.user_id, "decided_at": now(), "note": note[:500]}, "id=?", [moderation_id])
        self.app.audit.record("adm.moderation.decide", actor=p.user_id, tenant_id=p.tenant_id, target=moderation_id, detail={"action": action})
        return {"id": moderation_id, "status": "closed", "action": action}

    def my_views(self, p: Principal) -> list[dict]:
        """Transparency: who has read the person's reported conversations, and why."""
        return self.db.query(
            "SELECT v.actor, v.reason, v.created_at FROM adm_conversation_views v JOIN conversations c ON c.id=v.conversation_id WHERE c.user_id=? AND v.tenant_id=? ORDER BY v.id DESC LIMIT 50",
            [p.user_id, p.tenant_id])

    def stats(self, tenant_id: str, days: int = 30) -> dict:
        rows = self.db.query("SELECT category, status, action, created_at, decided_at FROM adm_moderation WHERE tenant_id=? AND created_at>=?", [tenant_id, since(days=days)])
        times = [(r["decided_at"] - r["created_at"]) / 3600 for r in rows if r["decided_at"]]
        return {"days": days, "reports": len(rows), "open": sum(r["status"] == "open" for r in rows), "by_category": dict(Counter(r["category"] for r in rows)), "by_action": dict(Counter(r["action"] for r in rows if r["action"])),
                "median_hours_to_decision": sorted(times)[len(times) // 2] if times else None}


class FeedbackAdmin:
    """ADM021."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    def summary(self, tenant_id: str, days: int = 30) -> dict:
        rows = self.db.query(
            "SELECT f.rating, f.tags, f.created_at, m.model FROM message_feedback f JOIN messages m ON m.id=f.message_id JOIN conversations c ON c.id=m.conversation_id WHERE c.tenant_id=? AND f.created_at>=?",
            [tenant_id, since(days=days)])
        by_model: dict[str, list[int]] = defaultdict(list)
        tags: Counter = Counter()
        daily: dict[str, list[int]] = defaultdict(list)
        for r in rows:
            by_model[r["model"] or "unknown"].append(r["rating"])
            daily[day_key(r["created_at"])].append(r["rating"])
            if r["rating"] < 0:
                tags.update(jloads(r["tags"], []))
        positive = sum(1 for r in rows if r["rating"] > 0)
        return {
            "days": days, "total": len(rows), "positive": positive, "negative": sum(1 for r in rows if r["rating"] < 0), "satisfaction": ratio(positive, len(rows)),
            "by_model": {m: {"responses_rated": len(v), "satisfaction": ratio(sum(1 for x in v if x > 0), len(v))} for m, v in by_model.items()},
            "negative_tags": dict(tags.most_common(10)), "daily_satisfaction": fill_days({d: round(sum(1 for x in v if x > 0) / len(v), 3) for d, v in daily.items()}, min(days, 60)),
        }

    def review_queue(self, p: Principal, limit: int = 50) -> list[dict]:
        rows = self.db.query(
            "SELECT f.id, f.rating, f.tags, f.comment, f.created_at, m.model, m.content FROM message_feedback f JOIN messages m ON m.id=f.message_id JOIN conversations c ON c.id=m.conversation_id "
            "LEFT JOIN adm_feedback_review r ON r.feedback_id=f.id WHERE c.tenant_id=? AND f.rating<0 AND r.feedback_id IS NULL ORDER BY f.created_at DESC LIMIT ?", [p.tenant_id, min(limit, 200)])
        scanner = self.app.sec.scanner if getattr(self.app, "sec", None) else None
        for r in rows:
            r["tags"] = jloads(r["tags"], [])
            r["answer_excerpt"] = (scanner.redact(r.pop("content"), "label")[0] if scanner else r.pop("content"))[:400]
            r["comment"] = scanner.redact(r["comment"] or "", "label")[0] if scanner else r["comment"]
        return rows

    def mark_reviewed(self, p: Principal, feedback_id: str, note: str = "", status: str = "reviewed") -> dict:
        if status not in ("reviewed", "actioned", "ignored"):
            raise ValidationError("status must be reviewed, actioned or ignored")
        if not self.db.one("SELECT 1 FROM message_feedback WHERE id=?", [feedback_id]):
            raise NotFound("feedback not found")
        self.db.execute("DELETE FROM adm_feedback_review WHERE feedback_id=?", [feedback_id])
        self.db.insert("adm_feedback_review", {"feedback_id": feedback_id, "tenant_id": p.tenant_id, "status": status, "note": note[:300], "reviewed_by": p.user_id, "reviewed_at": now()})
        return {"feedback_id": feedback_id, "status": status}


class PromptAdmin:
    """ADM023."""

    KEY_RX = re.compile(r"[a-z][a-z0-9_.-]{2,60}")

    def __init__(self, app):
        self.app = app
        self.db = app.db

    @staticmethod
    def variables_in(body: str) -> list[str]:
        return sorted({name for _, name, _, _ in string.Formatter().parse(body) if name})

    def create(self, p: Principal, key: str, body: str, description: str = "") -> dict:
        if not self.KEY_RX.fullmatch(key or ""):
            raise ValidationError("key: lowercase letters, digits, . _ - (3-61 characters, starting with a letter)")
        if len((body or "").strip()) < 10:
            raise ValidationError("the prompt text is too short")
        if self.db.one("SELECT 1 FROM adm_prompts WHERE tenant_id=? AND key=?", [p.tenant_id, key]):
            raise Conflict(f"prompt '{key}' exists; add a version instead")
        pid = new_id("prm")
        self.db.insert("adm_prompts", {"id": pid, "tenant_id": p.tenant_id, "key": key, "description": description[:300], "created_by": p.user_id, "created_at": now()})
        self._add(p, pid, 1, body, "first version")
        self.app.audit.record("adm.prompt.create", actor=p.user_id, tenant_id=p.tenant_id, target=key)
        return self.get(p.tenant_id, key)

    def _add(self, p: Principal, pid: str, version: int, body: str, note: str) -> None:
        self.db.insert("adm_prompt_versions", {"id": new_id("pvr"), "prompt_id": pid, "tenant_id": p.tenant_id, "version": version, "body": body, "variables": jdumps(self.variables_in(body)),
                                               "change_note": note[:300], "created_by": p.user_id, "created_at": now()})

    def _row(self, tenant_id: str, key: str) -> dict:
        row = self.db.one("SELECT * FROM adm_prompts WHERE tenant_id=? AND key=?", [tenant_id, key])
        if not row:
            raise NotFound(f"prompt '{key}' not found")
        return row

    def add_version(self, p: Principal, key: str, body: str, note: str) -> dict:
        row = self._row(p.tenant_id, key)
        if len((note or "").strip()) < 5:
            raise ValidationError("say what changed (5+ characters)")
        latest = self.db.scalar("SELECT MAX(version) FROM adm_prompt_versions WHERE prompt_id=?", [row["id"]], default=0)
        self._add(p, row["id"], latest + 1, body, note)
        return {"key": key, "draft_version": latest + 1}

    def approve(self, p: Principal, key: str, version: int | None = None) -> dict:
        row = self._row(p.tenant_id, key)
        target = version or self.db.scalar("SELECT MAX(version) FROM adm_prompt_versions WHERE prompt_id=?", [row["id"]])
        ver = self.db.one("SELECT * FROM adm_prompt_versions WHERE prompt_id=? AND version=?", [row["id"], target])
        if not ver:
            raise NotFound("version not found")
        if ver["created_by"] == p.user_id and not self.app.config.get("sec.allow_self_approval", p.tenant_id, False):
            raise Forbidden("a prompt version must be approved by someone other than its author")
        self.db.execute("UPDATE adm_prompt_versions SET status='superseded' WHERE prompt_id=? AND status='active'", [row["id"]])
        self.db.update("adm_prompt_versions", {"status": "active", "approved_by": p.user_id, "approved_at": now()}, "id=?", [ver["id"]])
        self.db.update("adm_prompts", {"current_version": target}, "id=?", [row["id"]])
        self.app.audit.record("adm.prompt.approve", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"version": target})
        return self.get(p.tenant_id, key)

    def rollback(self, p: Principal, key: str, to_version: int, reason: str) -> dict:
        row = self._row(p.tenant_id, key)
        old = self.db.one("SELECT body FROM adm_prompt_versions WHERE prompt_id=? AND version=?", [row["id"], to_version])
        if not old:
            raise NotFound("version not found")
        latest = self.db.scalar("SELECT MAX(version) FROM adm_prompt_versions WHERE prompt_id=?", [row["id"]], default=0)
        self._add(p, row["id"], latest + 1, old["body"], f"restore of version {to_version}: {reason}")
        self.app.audit.record("adm.prompt.rollback", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"to": to_version, "new_version": latest + 1})
        return {"key": key, "draft_version": latest + 1, "note": "Approve the new version to make it active."}

    def get(self, tenant_id: str, key: str) -> dict:
        row = self._row(tenant_id, key)
        versions = self.db.query("SELECT version, status, variables, change_note, created_by, approved_by, approved_at, created_at FROM adm_prompt_versions WHERE prompt_id=? ORDER BY version DESC", [row["id"]])
        for v in versions:
            v["variables"] = jloads(v["variables"], [])
        active = self.db.one("SELECT body, version FROM adm_prompt_versions WHERE prompt_id=? AND status='active'", [row["id"]])
        return {"key": key, "description": row["description"], "current_version": row["current_version"], "body": active and active["body"], "versions": versions}

    def list(self, tenant_id: str) -> list[dict]:
        return self.db.query("SELECT key, description, current_version, created_at FROM adm_prompts WHERE tenant_id=? ORDER BY key", [tenant_id])

    def diff(self, tenant_id: str, key: str, a: int, b: int) -> dict:
        row = self._row(tenant_id, key)
        import difflib
        bodies = {v["version"]: v["body"] for v in self.db.query("SELECT version, body FROM adm_prompt_versions WHERE prompt_id=? AND version IN (?,?)", [row["id"], a, b])}
        if a not in bodies or b not in bodies:
            raise NotFound("version not found")
        lines = list(difflib.unified_diff(bodies[a].splitlines(), bodies[b].splitlines(), f"v{a}", f"v{b}", lineterm=""))
        return {"from": a, "to": b, "diff": lines, "changed": bool(lines)}

    def render(self, tenant_id: str, key: str, variables: dict, *, version: int | None = None) -> str:
        row = self._row(tenant_id, key)
        ver = self.db.one("SELECT body, variables FROM adm_prompt_versions WHERE prompt_id=? AND " + ("version=?" if version else "status='active'"), [row["id"]] + ([version] if version else []))
        if not ver:
            raise NotFound("no active version; approve one first")
        needed = jloads(ver["variables"], [])
        missing = [v for v in needed if v not in variables]
        if missing:
            raise ValidationError(f"missing variables: {missing}")
        return ver["body"].format(**{k: str(variables[k]).replace("{", "(").replace("}", ")") for k in needed})

    def active(self, tenant_id: str, key: str, default: str) -> str:
        """What other modules call: the approved text, or their built-in default when none exists."""
        row = self.db.one("SELECT v.body FROM adm_prompts p JOIN adm_prompt_versions v ON v.prompt_id=p.id AND v.status='active' WHERE p.tenant_id=? AND p.key=?", [tenant_id, key])
        return row["body"] if row else default
