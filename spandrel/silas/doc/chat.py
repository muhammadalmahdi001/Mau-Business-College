"""DOC021 Document Chat and DOC022 Multi-Document Reasoning.

Chat keeps a persistent conversation over one or more documents.  Each turn: access is re-checked (a revoked document silently stops being searchable and the reply says so),
follow-up questions are rewritten into standalone questions when they depend on earlier turns, passages are retrieved per document with BM25, and the answer goes through the
same grounded-answer routine as DOC003 (verified citations, refusal when the documents do not contain the answer).  Multi-document reasoning answers one question across
several documents: evidence per document, deterministic detection of conflicting amounts/dates between documents, a dated timeline, an attribute matrix, and a synthesis whose
claims about agreement/conflict are cross-checked against the deterministic findings.
"""
from __future__ import annotations
import re
from collections import defaultdict

from ..ai.textkit import BM25, PATTERNS, parse_date, parse_money
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from ..models.base import ChatMessage
from .checks import _key_before
from .common import DocLLM
from .generate import GenerateService
from .structure import split_sections

PRONOUN = re.compile(r"(?i)\b(it|its|this|that|they|them|their|those|these|he|she|the same|above|previous|former|latter|what about|how about|and the|also)\b")
REWRITE_SCHEMA = {"type": "object", "required": ["question"], "properties": {"question": {"type": "string", "minLength": 5}}}
REASON_SCHEMA = {"type": "object", "required": ["answer", "agreement", "per_document", "citations"], "properties": {"answer": {"type": "string"}, "agreement": {"type": "string", "enum": ["agree", "partial", "conflict", "insufficient"]},
                 "per_document": {"type": "array", "items": {"type": "object", "required": ["document", "finding"], "properties": {"document": {"type": "integer"}, "finding": {"type": "string"}}}},
                 "citations": {"type": "array", "items": {"type": "object", "required": ["passage"], "properties": {"passage": {"type": "integer", "minimum": 1}, "quote": {"type": "string"}}}}}}


class ChatService:
    def __init__(self, app, reader, gen: GenerateService):
        self.app, self.reader, self.gen, self.db, self.llm = app, reader, gen, app.db, DocLLM(app)

    # ------------------------------------------------------------ DOC021
    def create(self, p: Principal, file_ids: list[str], title: str | None = None) -> dict:
        p.require("doc.use")
        if not 1 <= len(file_ids) <= 10:
            raise ValidationError("a chat covers between 1 and 10 documents")
        files = [self.reader.load(p, fid) for fid in dict.fromkeys(file_ids)]
        cid = new_id("dch")
        ts = now()
        self.db.insert("doc_chats", {"id": cid, "tenant_id": p.tenant_id, "user_id": p.user_id, "title": (title or files[0]["title"])[:120], "file_ids": jdumps([f["id"] for f in files]), "created_at": ts, "updated_at": ts})
        return {"id": cid, "title": (title or files[0]["title"])[:120], "documents": [{"id": f["id"], "title": f["title"]} for f in files], "suggestions": self.suggest_questions(p, files[0]["id"])}

    def _chat(self, p, cid) -> dict:
        c = self.db.one("SELECT * FROM doc_chats WHERE id=? AND tenant_id=? AND user_id=?", [cid, p.tenant_id, p.user_id])
        if not c:
            raise NotFound("chat not found")
        return c

    def list(self, p: Principal) -> list[dict]:
        return [{"id": r["id"], "title": r["title"], "documents": len(jloads(r["file_ids"], [])), "updated_at": r["updated_at"]} for r in self.db.query("SELECT * FROM doc_chats WHERE tenant_id=? AND user_id=? ORDER BY updated_at DESC LIMIT 100", [p.tenant_id, p.user_id])]

    def get(self, p: Principal, cid: str) -> dict:
        c = self._chat(p, cid)
        turns = self.db.query("SELECT seq, role, content, meta, created_at FROM doc_chat_turns WHERE chat_id=? ORDER BY seq", [cid])
        return {"id": cid, "title": c["title"], "file_ids": jloads(c["file_ids"], []), "turns": [{**t, "meta": jloads(t["meta"], {})} for t in turns]}

    def delete(self, p: Principal, cid: str) -> dict:
        self._chat(p, cid)
        self.db.execute("DELETE FROM doc_chat_turns WHERE chat_id=?", [cid])
        self.db.execute("DELETE FROM doc_chats WHERE id=?", [cid])
        return {"deleted": True}

    def suggest_questions(self, p: Principal, file_id: str) -> list[str]:
        f = self.reader.load(p, file_id)
        qs = [f"What is the purpose of {f['title']}?"]
        for s in split_sections(f["text"], f["structure"])[:5]:
            name = re.sub(r"^[\d.\s]+", "", s["title"]).strip()
            if s["level"] and s["text"].strip() and name[:1].isalpha():
                qs.append(f"What does the section '{name[:60]}' say?")
        if PATTERNS["money_kes"].search(f["text"]):
            qs.append("Which amounts are mentioned and what are they for?")
        if re.search(r"(?i)deadline|due|by \d", f["text"]):
            qs.append("What deadlines or important dates are mentioned?")
        return qs[:8]

    def _standalone(self, p, history: list[dict], message: str, cls: str) -> tuple[str, dict]:
        if not history or not PRONOUN.search(message) and len(message.split()) > 6:
            return message, {}
        convo = "\n".join(f"{t['role']}: {t['content'][:300]}" for t in history[-4:])
        r = self.llm.structured(p, "chat-rewrite", f"Rewrite the LAST QUESTION as a standalone question that needs no earlier context. Do not answer it.\nLAST QUESTION: {message}", REWRITE_SCHEMA,
                                context="CONVERSATION:\n" + convo, classification=cls, max_tokens=120, temperature=0.0, soft=True)
        q = (r.data or {}).get("question", "") if isinstance(r.data, dict) else ""
        return (q if len(q) >= 5 else message), {"model": r.model, "tokens_in": r.tokens_in, "tokens_out": r.tokens_out}

    def _gather(self, p, file_ids, question, k_each=4, k_total=8) -> tuple[list[dict], list[str]]:
        usable, dropped, cands = [], [], []
        for fid in file_ids:
            if not self.reader.acl.can(p, fid, "view"):
                dropped.append(fid)
                continue
            f = self.reader.load(p, fid)
            usable.append(f)
            for x in self.gen.passages(f, question, k_each):
                cands.append(x)
        cands = [c for c in cands if c["score"] > 0.3]
        cands.sort(key=lambda c: -c["score"])
        top = cands[:k_total]
        for i, c in enumerate(top, 1):
            c["n"] = i
        return top, dropped

    def send(self, p: Principal, cid: str, message: str, *, language: str | None = None) -> dict:
        if not (message or "").strip():
            raise ValidationError("message is empty")
        c = self._chat(p, cid)
        fids = jloads(c["file_ids"], [])
        past = [{**t} for t in self.db.query("SELECT role, content FROM doc_chat_turns WHERE chat_id=? ORDER BY seq DESC LIMIT 8", [cid])][::-1]
        files = [self.reader.load(p, fid) for fid in fids if self.reader.acl.can(p, fid, "view")]
        cls = max((f["classification"] for f in files), key=lambda x: ["public", "internal", "confidential", "restricted"].index(x), default="internal")
        standalone, u1 = self._standalone(p, past, message.strip(), cls)
        passages, dropped = self._gather(p, fids, standalone)
        hist = "\n".join(f"{t['role']}: {t['content'][:300]}" for t in past[-4:])
        res = self.gen.answer_from(p, standalone, passages, classification=cls, history=hist, language=language)
        u2 = res.pop("usage", {})
        seq = (self.db.scalar("SELECT MAX(seq) FROM doc_chat_turns WHERE chat_id=?", [cid], default=0) or 0) + 1
        ts = now()
        self.db.insert("doc_chat_turns", {"id": new_id("dct"), "chat_id": cid, "seq": seq, "role": "user", "content": message.strip(), "meta": jdumps({"standalone": standalone if standalone != message.strip() else None}), "created_at": ts})
        meta = {"citations": res["citations"], "answerable": res["answerable"], "grounded": res["grounded"], "standalone_question": standalone, "inaccessible_documents": dropped, "model": u2.get("model")}
        answer = res["answer"] + (f"\n\n(Note: {len(dropped)} document(s) in this chat are no longer accessible to you and were not searched.)" if dropped else "")
        self.db.insert("doc_chat_turns", {"id": new_id("dct"), "chat_id": cid, "seq": seq + 1, "role": "assistant", "content": answer, "meta": jdumps(meta), "created_at": now()})
        self.db.update("doc_chats", {"updated_at": now()}, "id=?", [cid])
        for f in files:
            self.reader.history.record(p.tenant_id, f["id"], "chat", actor=p.user_id, params={"chat": cid}, result={"answerable": res["answerable"], "citations": len(res["citations"])},
                                       model=u2.get("model"), tokens_in=u2.get("tokens_in", 0) + u1.get("tokens_in", 0), tokens_out=u2.get("tokens_out", 0) + u1.get("tokens_out", 0))
        return {"chat_id": cid, "answer": answer, "answerable": res["answerable"], "citations": res["citations"], "standalone_question": standalone, "inaccessible_documents": dropped}

    # ------------------------------------------------------------ DOC022
    def _amount_facts(self, f: dict) -> list[dict]:
        out = []
        for m in PATTERNS["money_kes"].finditer(f["text"]):
            v = parse_money(m.group(0))
            key = _key_before(f["text"], m.start())
            if v is not None and key:
                out.append({"key": key, "value": v, "file_id": f["id"], "title": f["title"], "start": m.start(), "text": m.group(0)})
        return out

    def _dated_events(self, f: dict) -> list[dict]:
        out = []
        for sm in re.finditer(r"[^.\n]+[.\n]?", f["text"]):
            seg = sm.group(0)
            for key in ("date_text", "date_iso", "date_slash"):
                for m in PATTERNS[key].finditer(seg):
                    iso = parse_date(m.group(0))
                    if iso:
                        out.append({"date": iso, "event": seg.strip()[:240], "file_id": f["id"], "title": f["title"], "start": sm.start() + m.start()})
        return out

    def reason(self, p: Principal, question: str, file_ids: list[str], *, mode: str = "answer", attributes: list[str] | None = None) -> dict:
        if mode not in ("answer", "timeline", "matrix", "conflicts"):
            raise ValidationError("mode must be answer, timeline, matrix or conflicts")
        if not 2 <= len(file_ids) <= 12:
            raise ValidationError("give between 2 and 12 documents")
        files = [self.reader.load(p, fid) for fid in dict.fromkeys(file_ids)]
        if len(files) < 2:
            raise ValidationError("give at least two different documents")
        amounts = [a for f in files for a in self._amount_facts(f)]
        by_key = defaultdict(list)
        for a in amounts:
            by_key[a["key"]].append(a)
        conflicts = [{"item": k, "values": [{"value": a["value"], "document": a["title"], "file_id": a["file_id"], "start": a["start"]} for a in v]} for k, v in by_key.items()
                     if len({a["file_id"] for a in v}) > 1 and len({round(a["value"], 2) for a in v}) > 1]
        out: dict = {"question": question, "mode": mode, "documents": [{"n": i, "id": f["id"], "title": f["title"]} for i, f in enumerate(files, 1)], "conflicts": conflicts}
        if mode == "timeline":
            ev = sorted((e for f in files for e in self._dated_events(f)), key=lambda e: (e["date"], e["title"]))
            out["timeline"] = ev[:200]
        elif mode == "matrix":
            attrs = [a.strip() for a in (attributes or re.findall(r"[\w' \-]{3,40}", question)) if a.strip()][:10]
            if not attrs:
                raise ValidationError("give attributes to compare")
            rows = []
            for a in attrs:
                row = {"attribute": a, "cells": []}
                for f in files:
                    best = self.gen.passages(f, a, 1)
                    sent = None
                    if best and best[0]["score"] > 0.3:
                        ss = re.split(r"(?<=[.!?])\s+", best[0]["text"])
                        bm = BM25(ss)
                        top = bm.search(a, 1)
                        sent = ss[top[0][0]].strip() if top else None
                    row["cells"].append({"file_id": f["id"], "text": sent, "start": best[0]["start"] if sent else None})
                rows.append(row)
            out["matrix"] = rows
        elif mode == "answer":
            passages = []
            for i, f in enumerate(files, 1):
                for x in self.gen.passages(f, question, 3):
                    if x["score"] > 0.3:
                        passages.append({**x, "doc_n": i})
            passages.sort(key=lambda x: -x["score"])
            passages = passages[:9]
            for i, x in enumerate(passages, 1):
                x["n"] = i
            if not passages:
                out.update({"answerable": False, "answer": "None of the documents contains information that answers this question.", "agreement": "insufficient", "citations": []})
            else:
                by_n = {x["n"]: x for x in passages}
                ctx = "\n\n".join(f"[{x['n']}] (document {x['doc_n']}: {x['title']})\n{x['text']}" for x in passages)

                def validate(d):
                    iss = [f"citation [{c['passage']}] does not exist" for c in d.get("citations", []) if c["passage"] not in by_n]
                    if d.get("agreement") != "insufficient" and not d.get("citations"):
                        iss.append("cite the passages that support the answer")
                    if d.get("agreement") == "agree" and conflicts and any(c["item"] in d.get("answer", "").lower() for c in conflicts):
                        iss.append("the documents disagree on an amount mentioned; do not report agreement")
                    return iss
                cls = max((f["classification"] for f in files), key=lambda x: ["public", "internal", "confidential", "restricted"].index(x))
                r = self.llm.structured(p, "doc-reason", f"QUESTION: {question}\nAnswer using the PASSAGES from several documents. Say whether the documents agree, partly agree, conflict or do not give enough information, and what each document says.",
                                        REASON_SCHEMA, context="PASSAGES:\n" + ctx, classification=cls, max_tokens=900, validators=[validate], soft=True)
                d = r.data if isinstance(r.data, dict) else {}
                cites = [{"passage": c["passage"], "document": by_n[c["passage"]]["title"], "file_id": by_n[c["passage"]]["file_id"], "start": by_n[c["passage"]]["start"], "end": by_n[c["passage"]]["end"]}
                         for c in d.get("citations", []) if c.get("passage") in by_n]
                if d and (cites or d.get("agreement") == "insufficient"):
                    agreement = d.get("agreement")
                    if conflicts and agreement == "agree":
                        agreement = "partial"
                    out.update({"answerable": agreement != "insufficient", "answer": d.get("answer", ""), "agreement": agreement, "per_document": [x for x in d.get("per_document", []) if 1 <= x.get("document", 0) <= len(files)], "citations": cites, "model": r.model})
                else:
                    out.update({"answerable": False, "answer": "I could not produce a supported answer across these documents.", "agreement": "insufficient", "citations": []})
        for f in files:
            self.reader.history.record(p.tenant_id, f["id"], "multi_document_" + mode, actor=p.user_id, params={"question": question, "with": [x["id"] for x in files if x["id"] != f["id"]]}, result={"conflicts": len(conflicts)})
        return out
