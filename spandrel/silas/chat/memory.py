"""INT004 Conversation Memory, INT005 Session Memory, INT006 Long-Term User Memory, INT007 Institutional Context Memory,
INT008 Conversation Summarization."""
from __future__ import annotations
import re
from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import estimate_tokens, jdumps, jloads, new_id, tokenize
from ..errors import Forbidden, NotFound, ValidationError
from ..models.base import ChatMessage

SCOPES = ("user", "institutional", "conversation")
MAX_VALUE_CHARS = 1000

_EXPLICIT = re.compile(r"(?is)\b(?:please\s+)?remember\s+(?:that\s+)?(.{3,300}?)(?:[.!?]|$)")
_FORGET = re.compile(r"(?is)\b(?:please\s+)?forget\s+(?:that\s+)?(.{3,200}?)(?:[.!?]|$)")
_FACT_PATTERNS = [
    ("name", re.compile(r"(?i)\bmy name is ([A-Z][a-z]+(?: [A-Z][a-z]+){0,2})")),
    ("programme", re.compile(r"(?i)\bi(?:'m| am) (?:studying|doing|enrolled in|taking) (?:a |an |the )?([A-Za-z&,\- ]{4,60}?)(?:\s+(?:at|in|course|programme|program)\b|[.,!]|$)")),
    ("year_of_study", re.compile(r"(?i)\bi(?:'m| am) in (?:my )?(first|second|third|fourth|1st|2nd|3rd|4th|final) year")),
    ("preferred_language", re.compile(r"(?i)\b(?:please )?(?:reply|answer|respond|talk) (?:to me )?in (english|kiswahili|swahili|french)")),
    ("study_preference", re.compile(r"(?i)\bi (?:prefer|like) (?:to learn )?(?:with |using )?(examples|diagrams|short answers|step[- ]by[- ]step explanations|detailed explanations)")),
]
SENSITIVE_MEMORY = re.compile(r"(?i)\b(password|passcode|pin\b|card number|cvv|id number|passport|national id|medical|diagnos|hiv|pregnan|religio|political|salary|bank account|mpesa pin)\b")


class MemoryService:
    """Three memory tiers:
    * conversation memory  - rolling summary + facts bound to one conversation (scope='conversation', key prefixed by conversation id)
    * user memory (INT006)  - durable personal preferences/facts the user asked to keep; consent-gated, viewable, deletable
    * institutional memory (INT007) - admin/registrar-curated facts about MAU BUSINESS COLLEGE that every conversation receives
    """

    def __init__(self, db: Database, audit=None):
        self.db, self.audit = db, audit

    # ---------- generic
    def _enabled(self, p: Principal) -> bool:
        u = self.db.one("SELECT preferences FROM users WHERE id=?", [p.user_id])
        prefs = jloads(u["preferences"], {}) if u else {}
        return prefs.get("memory_enabled", True) is not False

    def set(self, p: Principal, scope: str, key: str, value: str, *, importance: float = 0.5, source_conversation: str | None = None) -> dict:
        if scope not in SCOPES:
            raise ValidationError("scope must be user|institutional|conversation")
        key = key.strip().lower()[:100]
        value = value.strip()
        if not key or not value:
            raise ValidationError("key and value required")
        if len(value) > MAX_VALUE_CHARS:
            raise ValidationError(f"memory value limited to {MAX_VALUE_CHARS} characters")
        if scope == "institutional":
            p.require("memory.institutional.write")
        if scope == "user":
            if not self._enabled(p):
                raise Forbidden("memory is turned off in your settings")
            if SENSITIVE_MEMORY.search(value) or SENSITIVE_MEMORY.search(key):
                raise ValidationError("SILAS does not store passwords, financial, medical or other sensitive personal details in memory")
        uid = p.user_id if scope in ("user", "conversation") else None
        t = now()
        n = self.db.execute("UPDATE memory_items SET value=?,importance=?,source_conversation=?,updated_at=? WHERE tenant_id=? AND scope=? AND COALESCE(user_id,'')=? AND key=?",
                            [value, importance, source_conversation, t, p.tenant_id, scope, uid or "", key])
        if n == 0:
            self.db.insert("memory_items", {"id": new_id("mem"), "tenant_id": p.tenant_id, "user_id": uid, "scope": scope, "key": key, "value": value,
                                            "source_conversation": source_conversation, "importance": importance, "created_at": t, "updated_at": t})
        if self.audit and scope == "institutional":
            self.audit.record("memory.institutional.set", actor=p.user_id, tenant_id=p.tenant_id, target=key)
        return self.db.one("SELECT * FROM memory_items WHERE tenant_id=? AND scope=? AND COALESCE(user_id,'')=? AND key=?", [p.tenant_id, scope, uid or "", key])

    def list(self, p: Principal, scope: str = "user") -> list[dict]:
        if scope == "institutional":
            return self.db.query("SELECT * FROM memory_items WHERE tenant_id=? AND scope='institutional' ORDER BY importance DESC,key", [p.tenant_id])
        return self.db.query("SELECT * FROM memory_items WHERE tenant_id=? AND user_id=? AND scope=? ORDER BY importance DESC,updated_at DESC", [p.tenant_id, p.user_id, scope])

    def delete(self, p: Principal, memory_id: str) -> None:
        r = self.db.one("SELECT * FROM memory_items WHERE id=? AND tenant_id=?", [memory_id, p.tenant_id])
        if not r:
            raise NotFound("memory not found")
        if r["scope"] == "institutional":
            p.require("memory.institutional.write")
        elif r["user_id"] != p.user_id:
            raise Forbidden("not your memory")
        self.db.execute("DELETE FROM memory_items WHERE id=?", [memory_id])

    def delete_matching(self, p: Principal, phrase: str) -> int:
        terms = set(tokenize(phrase))
        n = 0
        for r in self.list(p, "user"):
            if terms and len(terms & set(tokenize(r["key"] + " " + r["value"]))) / len(terms) >= 0.6:
                self.db.execute("DELETE FROM memory_items WHERE id=?", [r["id"]])
                n += 1
        return n

    def erase_all(self, p: Principal) -> int:
        """Right-to-erasure helper (Kenya DPA): removes every user-scoped memory item for the caller."""
        n = self.db.execute("DELETE FROM memory_items WHERE tenant_id=? AND user_id=?", [p.tenant_id, p.user_id])
        if self.audit:
            self.audit.record("memory.erase_all", actor=p.user_id, tenant_id=p.tenant_id, detail={"deleted": n})
        return n

    def export(self, p: Principal) -> dict:
        return {"user_id": p.user_id, "exported_at": now(), "items": [{"scope": r["scope"], "key": r["key"], "value": r["value"], "updated_at": r["updated_at"]}
                                                                      for r in self.db.query("SELECT * FROM memory_items WHERE tenant_id=? AND user_id=?", [p.tenant_id, p.user_id])]}

    # ---------- INT006 capture from conversation
    def capture_from_message(self, p: Principal, text: str, conversation_id: str | None = None) -> list[dict]:
        """Consent-gated, high-precision extraction: explicit 'remember ...' requests and a few self-descriptive statements."""
        if not self._enabled(p):
            return []
        saved = []
        m = _FORGET.search(text)
        if m:
            self.delete_matching(p, m.group(1))
        m = _EXPLICIT.search(text)
        if m:
            fact = m.group(1).strip()
            if not SENSITIVE_MEMORY.search(fact):
                key = "note:" + "-".join(tokenize(fact)[:5])
                saved.append(self.set(p, "user", key, fact, importance=0.8, source_conversation=conversation_id))
        for key, rx in _FACT_PATTERNS:
            fm = rx.search(text)
            if fm:
                saved.append(self.set(p, "user", key, fm.group(1).strip(), importance=0.6, source_conversation=conversation_id))
        return saved

    # ---------- prompt assembly
    def render_for_prompt(self, p: Principal, query: str = "", *, max_tokens: int = 400) -> dict[str, str]:
        """Select the most relevant memories (importance + term overlap) within a token budget."""
        q = set(tokenize(query))
        out = {}
        for scope, label in (("institutional", "Institutional context"), ("user", "About this user")):
            items = self.list(p, scope)
            scored = sorted(items, key=lambda r: -(r["importance"] + (len(q & set(tokenize(r["key"] + " " + r["value"]))) * 0.3)))
            lines, used = [], 0
            for r in scored:
                line = f"- {r['value']}" if r["key"].startswith("note:") else f"- {r['key'].replace('_', ' ')}: {r['value']}"
                tok = estimate_tokens(line)
                if used + tok > max_tokens // (2 if scope == "user" else 1):
                    continue
                lines.append(line)
                used += tok
            if lines:
                out[label] = "\n".join(lines)
        return out


class SessionMemory:
    """INT005: short-lived working memory attached to an AI session (task state, last topic, active document ids, retrieved
    sources) - dies with the session."""

    def __init__(self, sessions):
        self.sessions = sessions

    def remember(self, session_id: str, p: Principal, **items) -> dict:
        s = self.sessions.update_context(session_id, p, {"memory": {**self.sessions.get(session_id, p)["context"].get("memory", {}), **items}})
        return s["context"]["memory"]

    def recall(self, session_id: str, p: Principal) -> dict:
        return self.sessions.get(session_id, p, touch=True)["context"].get("memory", {})

    def forget(self, session_id: str, p: Principal, *keys: str) -> dict:
        mem = self.recall(session_id, p)
        for k in keys or list(mem):
            mem.pop(k, None)
        self.sessions.update_context(session_id, p, {"memory": mem})
        return mem


class ConversationSummarizer:
    """INT008: rolling, incremental summaries.  Needs a model (injected `summarize_fn`); never fabricates a summary."""

    def __init__(self, db: Database, store, summarize_fn):
        self.db, self.store, self.fn = db, store, summarize_fn

    def needs_summary(self, c: dict, msgs: list[dict], *, min_new_tokens: int = 1500) -> bool:
        fresh = [m for m in msgs if m["seq"] > c["summary_upto"]]
        return sum(estimate_tokens(m["content"]) for m in fresh) >= min_new_tokens and len(fresh) >= 6

    def summarize(self, p: Principal, cid: str, *, keep_recent: int = 4) -> dict | None:
        c = self.store.get(p, cid, "write")
        msgs = self.store.messages(p, cid)
        body = [m for m in msgs if m["role"] in ("user", "assistant")]
        if len(body) <= keep_recent:
            return None
        target = body[:-keep_recent]
        fresh = [m for m in target if m["seq"] > c["summary_upto"]]
        if not fresh:
            return {"summary": c["summary"], "upto": c["summary_upto"], "unchanged": True}
        transcript = "\n".join(f"{m['role'].upper()}: {m['content'][:1500]}" for m in fresh)
        prompt = ("Update the running summary of a conversation between a student/staff member and SILAS (the MAU BUSINESS COLLEGE assistant).\n"
                  "Keep: the user's goals, decisions, facts they gave, unresolved questions, and sources cited. Omit pleasantries. Max 180 words.\n\n"
                  f"Existing summary:\n{c['summary'] or '(none)'}\n\nNew messages:\n{transcript}\n\nUpdated summary:")
        summary = self.fn(prompt).strip()
        if not summary:
            return None
        upto = fresh[-1]["seq"]
        self.db.execute("UPDATE conversations SET summary=?,summary_upto=?,updated_at=updated_at WHERE id=?", [summary, upto, cid])
        return {"summary": summary, "upto": upto, "unchanged": False}
