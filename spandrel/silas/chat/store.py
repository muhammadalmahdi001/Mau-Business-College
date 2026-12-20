"""INT010 Conversation Branching, INT011 Conversation History, INT009 Conversation Retrieval, INT012 Conversation Search,
INT013 Conversation Export, INT014 Conversation Sharing Permissions, INT015 Multiple AI Conversation Sessions,
INT018 AI Response Feedback."""
from __future__ import annotations
import csv
import io
import json
import math
import time
from collections import Counter
from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id, tokenize
from ..errors import Conflict, Forbidden, NotFound, ValidationError

ROLES_OK = {"student", "trainer", "staff", "registrar", "admin"}


class ConversationStore:
    MAX_ACTIVE = 200

    def __init__(self, db: Database, events=None, audit=None):
        self.db, self.events, self.audit = db, events, audit

    # ---------- access control
    def _row(self, cid: str) -> dict:
        r = self.db.one("SELECT * FROM conversations WHERE id=?", [cid])
        if not r:
            raise NotFound("conversation not found")
        return r

    def _access(self, p: Principal, cid: str, need: str = "read") -> dict:
        c = self._row(cid)
        if c["tenant_id"] != p.tenant_id:
            raise NotFound("conversation not found")          # do not reveal cross-tenant existence
        if c["user_id"] == p.user_id:
            return c
        if need == "moderate" and p.can("chat.moderate"):
            return c
        t = now()
        can_read = False
        for g in self.db.query("SELECT * FROM conversation_shares WHERE conversation_id=?", [cid]):
            if g["expires_at"] and g["expires_at"] < t:
                continue
            if (g["grantee_user_id"] == p.user_id) or (g["grantee_role"] and g["grantee_role"] == p.role):
                can_read = True
                if need == "read" or g["permission"] == "write" and need in ("read", "write"):
                    return c
        if can_read:    # you may see it, but not do this: tell the caller why
            raise Forbidden("you do not have permission to modify this conversation")
        raise NotFound("conversation not found")          # no existence leak for strangers

    # ---------- conversations (INT015 multiple sessions/conversations per user)
    def create(self, p: Principal, *, title: str = "", persona: str = "general", session_id: str | None = None, language: str | None = None) -> dict:
        active = self.db.scalar("SELECT COUNT(*) FROM conversations WHERE tenant_id=? AND user_id=? AND status='active'", [p.tenant_id, p.user_id], default=0)
        if active >= self.MAX_ACTIVE:
            raise Conflict("too many active conversations; archive or delete some")
        cid, t = new_id("cnv"), now()
        self.db.insert("conversations", {"id": cid, "tenant_id": p.tenant_id, "user_id": p.user_id, "session_id": session_id, "title": title or None,
                                         "persona": persona, "language": language, "status": "active", "created_at": t, "updated_at": t})
        return self.get(p, cid)

    def get(self, p: Principal, cid: str, need: str = "read") -> dict:
        c = self._access(p, cid, need)
        c["message_count"] = self.db.scalar("SELECT COUNT(*) FROM messages WHERE conversation_id=? AND superseded=0", [cid], default=0)
        return c

    def list(self, p: Principal, *, status: str = "active", limit: int = 50, offset: int = 0, persona: str | None = None) -> list[dict]:
        sql, prm = "SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id=c.id AND m.superseded=0) message_count FROM conversations c WHERE tenant_id=? AND user_id=? AND status=?", [p.tenant_id, p.user_id, status]
        if persona:
            sql += " AND persona=?"; prm.append(persona)
        return self.db.query(sql + " ORDER BY updated_at DESC LIMIT ? OFFSET ?", prm + [min(limit, 200), offset])

    def shared_with_me(self, p: Principal) -> list[dict]:
        t = now()
        return self.db.query("SELECT c.id,c.title,c.user_id owner,c.updated_at,s.permission FROM conversation_shares s JOIN conversations c ON c.id=s.conversation_id "
                             "WHERE c.tenant_id=? AND (s.grantee_user_id=? OR s.grantee_role=?) AND (s.expires_at IS NULL OR s.expires_at>?) ORDER BY c.updated_at DESC",
                             [p.tenant_id, p.user_id, p.role, t])

    def rename(self, p: Principal, cid: str, title: str) -> dict:
        self._own(p, cid)
        self.db.execute("UPDATE conversations SET title=?,updated_at=? WHERE id=?", [title.strip()[:200], now(), cid])
        return self.get(p, cid)

    def _own(self, p: Principal, cid: str) -> dict:
        c = self._access(p, cid, "write")
        if c["user_id"] != p.user_id and not p.can("chat.moderate"):
            raise Forbidden("only the owner can change this conversation")
        return c

    def archive(self, p: Principal, cid: str, archived: bool = True) -> None:
        self._own(p, cid)
        self.db.execute("UPDATE conversations SET status=?,updated_at=? WHERE id=?", ["archived" if archived else "active", now(), cid])

    def delete(self, p: Principal, cid: str) -> None:
        c = self._own(p, cid)
        with self.db.transaction():
            self.db.execute("DELETE FROM message_feedback WHERE message_id IN (SELECT id FROM messages WHERE conversation_id=?)", [cid])
            self.db.execute("DELETE FROM citations WHERE message_id IN (SELECT id FROM messages WHERE conversation_id=?)", [cid])
            self.db.execute("DELETE FROM messages WHERE conversation_id=?", [cid])
            self.db.execute("DELETE FROM conversation_shares WHERE conversation_id=?", [cid])
            self.db.execute("UPDATE conversations SET parent_id=NULL WHERE parent_id=?", [cid])
            self.db.execute("DELETE FROM conversations WHERE id=?", [cid])
        if self.audit:
            self.audit.record("conversation.delete", actor=p.user_id, tenant_id=p.tenant_id, target=cid)

    # ---------- messages (INT011)
    def append(self, p: Principal, cid: str, role: str, content: str, *, model: str | None = None, provider: str | None = None,
               tokens_in: int | None = None, tokens_out: int | None = None, meta: dict | None = None) -> dict:
        if role not in ("user", "assistant", "system", "tool"):
            raise ValidationError("bad role")
        c = self._access(p, cid, "write")
        with self.db.transaction():
            seq = self.db.scalar("SELECT COALESCE(MAX(seq),0)+1 FROM messages WHERE conversation_id=?", [cid], default=1)
            mid, t = new_id("msg"), now()
            self.db.insert("messages", {"id": mid, "conversation_id": cid, "seq": seq, "role": role, "content": content, "model": model, "provider": provider,
                                        "tokens_in": tokens_in, "tokens_out": tokens_out, "meta": jdumps(meta or {}), "created_at": t})
            self.db.execute("UPDATE conversations SET updated_at=? WHERE id=?", [t, cid])
            if not c["title"] and role == "user":
                self.db.execute("UPDATE conversations SET title=? WHERE id=?", [self._auto_title(content), cid])
        return self.message(p, mid)

    @staticmethod
    def _auto_title(text: str) -> str:
        t = " ".join(text.split())
        return (t[:57] + "…") if len(t) > 60 else t

    def message(self, p: Principal, mid: str) -> dict:
        r = self.db.one("SELECT * FROM messages WHERE id=?", [mid])
        if not r:
            raise NotFound("message not found")
        self._access(p, r["conversation_id"], "read")
        r["meta"] = jloads(r["meta"], {})
        return r

    def messages(self, p: Principal, cid: str, *, include_superseded: bool = False, after_seq: int = 0, limit: int = 500) -> list[dict]:
        self._access(p, cid, "read")
        rows = self.db.query("SELECT * FROM messages WHERE conversation_id=? AND seq>? " + ("" if include_superseded else "AND superseded=0 ") + "ORDER BY seq LIMIT ?",
                             [cid, after_seq, min(limit, 2000)])
        for r in rows:
            r["meta"] = jloads(r["meta"], {})
        return rows

    def supersede(self, p: Principal, mid: str) -> None:
        r = self.message(p, mid)
        self._access(p, r["conversation_id"], "write")
        self.db.execute("UPDATE messages SET superseded=1 WHERE id=?", [mid])

    def last_message(self, p: Principal, cid: str, role: str | None = None) -> dict | None:
        self._access(p, cid, "read")
        r = self.db.one("SELECT * FROM messages WHERE conversation_id=? AND superseded=0 " + ("AND role=? " if role else "") + "ORDER BY seq DESC LIMIT 1",
                        [cid] + ([role] if role else []))
        if r:
            r["meta"] = jloads(r["meta"], {})
        return r

    # ---------- INT010 branching
    def branch(self, p: Principal, cid: str, from_message_id: str, *, title: str = "") -> dict:
        src = self._access(p, cid, "read")
        pivot = self.db.one("SELECT seq FROM messages WHERE id=? AND conversation_id=?", [from_message_id, cid])
        if not pivot:
            raise NotFound("branch point not found in this conversation")
        new = self.create(p, title=title or f"{src['title'] or 'Conversation'} (branch)", persona=src["persona"], language=src["language"])
        with self.db.transaction():
            for r in self.db.query("SELECT * FROM messages WHERE conversation_id=? AND seq<=? AND superseded=0 ORDER BY seq", [cid, pivot["seq"]]):
                self.db.insert("messages", {"id": new_id("msg"), "conversation_id": new["id"], "seq": r["seq"], "role": r["role"], "content": r["content"],
                                            "model": r["model"], "provider": r["provider"], "tokens_in": r["tokens_in"], "tokens_out": r["tokens_out"],
                                            "meta": r["meta"], "created_at": r["created_at"]})
            self.db.execute("UPDATE conversations SET parent_id=?,branch_point=?,summary=?,summary_upto=? WHERE id=?",
                            [cid, from_message_id, src["summary"] if src["summary_upto"] <= pivot["seq"] else None,
                             src["summary_upto"] if src["summary_upto"] <= pivot["seq"] else 0, new["id"]])
        return self.get(p, new["id"])

    def branches(self, p: Principal, cid: str) -> list[dict]:
        self._access(p, cid, "read")
        return self.db.query("SELECT id,title,branch_point,created_at FROM conversations WHERE parent_id=? AND tenant_id=?", [cid, p.tenant_id])

    # ---------- INT009 retrieval / INT012 search
    def search(self, p: Principal, query: str, *, limit: int = 20, include_shared: bool = False) -> list[dict]:
        """BM25-ranked search over the caller's own messages (and optionally conversations shared with them)."""
        terms = list(dict.fromkeys(tokenize(query)))
        if not terms:
            return []
        likes = " OR ".join("LOWER(m.content) LIKE ?" for _ in terms)
        scope = "(c.user_id=?)" if not include_shared else "(c.user_id=? OR c.id IN (SELECT conversation_id FROM conversation_shares WHERE grantee_user_id=? OR grantee_role=?))"
        prm = [p.tenant_id, p.user_id] + ([p.user_id, p.role] if include_shared else []) + [f"%{t}%" for t in terms]
        rows = self.db.query(f"SELECT m.id,m.conversation_id,m.role,m.content,m.created_at,c.title FROM messages m JOIN conversations c ON c.id=m.conversation_id "
                             f"WHERE c.tenant_id=? AND {scope} AND m.superseded=0 AND ({likes}) LIMIT 2000", prm)
        if not rows:
            return []
        docs = [Counter(tokenize(r["content"])) for r in rows]
        lens = [sum(d.values()) or 1 for d in docs]
        avg = sum(lens) / len(lens)
        n = len(rows)
        df = {t: sum(1 for d in docs if t in d) for t in terms}
        out = []
        for r, d, L in zip(rows, docs, lens):
            s = 0.0
            for t in terms:
                f = d.get(t, 0)
                if f:
                    idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
                    s += idf * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * L / avg))
            if s:
                low = r["content"].lower()
                pos = min((low.find(t) for t in terms if t in low), default=0)
                snippet = r["content"][max(0, pos - 60): pos + 140].replace("\n", " ")
                out.append({"message_id": r["id"], "conversation_id": r["conversation_id"], "title": r["title"], "role": r["role"], "score": round(s, 4),
                            "snippet": ("…" if pos > 60 else "") + snippet, "created_at": r["created_at"]})
        return sorted(out, key=lambda x: -x["score"])[:limit]

    # ---------- INT013 export
    def export(self, p: Principal, cid: str, fmt: str = "json") -> tuple[str, str, bytes]:
        c = self._access(p, cid, "read")
        msgs = self.messages(p, cid)
        if self.audit:
            self.audit.record("conversation.export", actor=p.user_id, tenant_id=p.tenant_id, target=cid, detail={"format": fmt})
        title = c["title"] or "conversation"
        safe = "".join(ch if ch.isalnum() or ch in "-_ " else "_" for ch in title)[:60].strip() or "conversation"
        if fmt == "json":
            body = json.dumps({"id": cid, "title": c["title"], "persona": c["persona"], "created_at": c["created_at"], "exported_at": now(),
                               "messages": [{"seq": m["seq"], "role": m["role"], "content": m["content"], "model": m["model"], "created_at": m["created_at"],
                                             "citations": m["meta"].get("citations", [])} for m in msgs]}, indent=2, ensure_ascii=False).encode()
            return f"{safe}.json", "application/json", body
        if fmt in ("md", "markdown"):
            lines = [f"# {title}", "", f"*Exported from SILAS on {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime())}*", ""]
            for m in msgs:
                who = {"user": "You", "assistant": "SILAS"}.get(m["role"], m["role"].title())
                lines += [f"**{who}:**", "", m["content"], ""]
                cites = m["meta"].get("citations") or []
                if cites:
                    lines += ["Sources:"] + [f"- [{x.get('marker')}] {x.get('title')}" for x in cites] + [""]
            return f"{safe}.md", "text/markdown", "\n".join(lines).encode()
        if fmt == "txt":
            return f"{safe}.txt", "text/plain", "\n\n".join(f"{m['role'].upper()}: {m['content']}" for m in msgs).encode()
        if fmt == "csv":
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["seq", "role", "created_at", "model", "content"])
            for m in msgs:
                w.writerow([m["seq"], m["role"], m["created_at"], m["model"] or "", m["content"]])
            return f"{safe}.csv", "text/csv", buf.getvalue().encode()
        raise ValidationError("format must be json|markdown|txt|csv")

    # ---------- INT014 sharing
    def share(self, p: Principal, cid: str, *, user_id: str | None = None, role: str | None = None, permission: str = "read",
              expires_in_s: float | None = None) -> dict:
        c = self._own(p, cid)
        if c["user_id"] != p.user_id:
            raise Forbidden("only the owner can share")
        if bool(user_id) == bool(role):
            raise ValidationError("specify exactly one of user_id or role")
        if permission not in ("read", "write"):
            raise ValidationError("permission must be read|write")
        if role and role not in ROLES_OK:
            raise ValidationError("unknown role")
        if user_id:
            u = self.db.one("SELECT tenant_id FROM users WHERE id=?", [user_id])
            if not u or u["tenant_id"] != p.tenant_id:
                raise NotFound("user not found")
        if role and role == "student" and p.role == "student":
            raise Forbidden("students cannot share a conversation with all students")
        gid = new_id("shr")
        self.db.insert("conversation_shares", {"id": gid, "conversation_id": cid, "grantee_user_id": user_id, "grantee_role": role, "permission": permission,
                                               "granted_by": p.user_id, "created_at": now(), "expires_at": now() + expires_in_s if expires_in_s else None})
        if self.audit:
            self.audit.record("conversation.share", actor=p.user_id, tenant_id=p.tenant_id, target=cid, detail={"to_user": user_id, "to_role": role, "permission": permission})
        if self.events:
            self.events.publish("conversation.shared", {"conversation_id": cid, "grant_id": gid, "user_id": user_id, "role": role}, tenant_id=p.tenant_id)
        return self.db.one("SELECT * FROM conversation_shares WHERE id=?", [gid])

    def shares(self, p: Principal, cid: str) -> list[dict]:
        self._own(p, cid)
        return self.db.query("SELECT * FROM conversation_shares WHERE conversation_id=? ORDER BY created_at DESC", [cid])

    def unshare(self, p: Principal, cid: str, grant_id: str) -> bool:
        self._own(p, cid)
        n = self.db.execute("DELETE FROM conversation_shares WHERE id=? AND conversation_id=?", [grant_id, cid])
        if n and self.audit:
            self.audit.record("conversation.unshare", actor=p.user_id, tenant_id=p.tenant_id, target=cid, detail={"grant": grant_id})
        return bool(n)

    # ---------- INT018 feedback
    def feedback(self, p: Principal, message_id: str, rating: int, *, tags: list[str] | None = None, comment: str = "") -> dict:
        m = self.message(p, message_id)
        if m["role"] != "assistant":
            raise ValidationError("feedback can only be given on assistant messages")
        if rating not in (-1, 1) and not 1 <= rating <= 5:
            raise ValidationError("rating must be -1/1 (thumbs) or 1-5")
        tags = [t for t in (tags or []) if t in ("incorrect", "outdated", "unhelpful", "unsafe", "too_long", "too_short", "missing_source", "great", "clear")]
        row = {"rating": rating, "tags": jdumps(tags), "comment": comment[:2000] or None, "created_at": now()}
        if self.db.execute("UPDATE message_feedback SET rating=?,tags=?,comment=?,created_at=? WHERE message_id=? AND user_id=?",
                           [row["rating"], row["tags"], row["comment"], row["created_at"], message_id, p.user_id]) == 0:
            self.db.insert("message_feedback", {"id": new_id("fbk"), "message_id": message_id, "user_id": p.user_id, **row})
        if rating == -1 or rating == 2:      # thumbs-down, or 2 stars
            if self.events:
                self.events.publish("chat.feedback.negative", {"message_id": message_id, "tags": tags}, tenant_id=p.tenant_id)
        return {"message_id": message_id, "rating": rating, "tags": tags}

    def feedback_summary(self, tenant_id: str, since: float | None = None) -> dict:
        rows = self.db.query("SELECT f.rating,f.tags,m.model FROM message_feedback f JOIN messages m ON m.id=f.message_id JOIN conversations c ON c.id=m.conversation_id "
                             "WHERE c.tenant_id=? AND f.created_at>=?", [tenant_id, since or 0])
        pos = sum(1 for r in rows if r["rating"] == 1 or r["rating"] >= 4)
        neg = sum(1 for r in rows if r["rating"] == -1 or 1 < r["rating"] <= 2)
        tags = Counter(t for r in rows for t in jloads(r["tags"], []))
        by_model: dict[str, list[int]] = {}
        for r in rows:
            by_model.setdefault(r["model"] or "unknown", []).append(1 if (r["rating"] == 1 or r["rating"] >= 4) else 0)
        return {"total": len(rows), "positive": pos, "negative": neg, "satisfaction": round(pos / len(rows), 3) if rows else None, "top_tags": tags.most_common(8),
                "by_model": {k: {"n": len(v), "positive_rate": round(sum(v) / len(v), 3)} for k, v in by_model.items()}}
