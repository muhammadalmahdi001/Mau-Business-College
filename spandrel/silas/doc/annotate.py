"""DOC019 Document Annotation and DOC020 Document Highlighting.

Annotations (comment, question, task, issue) are anchored to a character span together with the quoted text, so they survive edits: when a document gets a new version every
annotation is re-anchored (exact match, then context-aware fuzzy match) and marked ``exact`` / ``fuzzy`` / ``orphaned``.  Threads, resolution and export are supported.
Highlights are private to their author.  They can be added by hand or generated: by search query, entities, key sentences, amounts, deadlines, definitions or obligations
("shall/must").  ``render`` produces safe HTML (all text escaped, overlapping spans merged) or Markdown with ``==highlight==`` marks.
"""
from __future__ import annotations
import html
import re

from ..ai.textkit import PATTERNS, find_quote, reanchor
from ..core.db import now
from ..core.security import Principal
from ..core.util import new_id
from ..edu.summarize import textrank
from ..errors import Forbidden, NotFound, ValidationError
from .entities import extract_rules

KINDS = ("comment", "question", "task", "issue")
COLORS = {"yellow": "#fff3a3", "green": "#c8f0c8", "blue": "#c6dcff", "pink": "#ffd1e0", "orange": "#ffdcb0"}
STRATEGIES = {"query": "yellow", "entities": "blue", "key_sentences": "green", "amounts": "orange", "deadlines": "pink", "definitions": "green", "obligations": "orange"}
DEADLINE_CUE = re.compile(r"(?i)\b(?:deadline|due|submit(?:ted)? by|not later than|no later than|before|by|on or before|closing date|last day)\b")
DEFINITION = re.compile(r"(?i)\b[A-Z][\w\- ]{2,40}\s+(?:means|refers to|is defined as|shall mean|is the)\b[^.\n]{10,160}\.")
OBLIGATION = re.compile(r"(?i)[^.\n]*\b(?:shall|must|is required to|are required to|will be required to|may not|shall not)\b[^.\n]*\.")


class AnnotationService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db = app, reader, app.db
        reader.on_replace.append(self._on_replace)

    # ------------------------------------------------------------ anchoring
    def _span(self, f: dict, start, end, quote) -> tuple[int | None, int | None, str | None]:
        text = f["text"]
        if start is not None and end is not None:
            if not (0 <= start < end <= len(text)):
                raise ValidationError("start/end are outside the document")
            if end - start > 5000:
                raise ValidationError("an annotated span can be at most 5,000 characters")
            return start, end, text[start:end]
        if quote:
            hit = find_quote(text, quote)
            if not hit:
                raise ValidationError("the quoted text was not found in the document")
            return hit[0], hit[1], text[hit[0]:hit[1]]
        return None, None, None

    def add(self, p: Principal, file_id: str, kind: str, body: str, *, start: int | None = None, end: int | None = None, quote: str | None = None, parent_id: str | None = None) -> dict:
        if kind not in KINDS:
            raise ValidationError("kind must be one of " + ", ".join(KINDS))
        f = self.reader.load(p, file_id, "comment")
        if kind == "task":
            self.reader.load(p, file_id, "edit")
        if not (body or "").strip():
            raise ValidationError("body is required")
        if parent_id:
            par = self.db.one("SELECT file_id FROM doc_annotations WHERE id=?", [parent_id])
            if not par or par["file_id"] != file_id:
                raise NotFound("parent annotation not found")
        s, e, q = self._span(f, start, end, quote)
        aid = new_id("an")
        ts = now()
        self.db.insert("doc_annotations", {"id": aid, "tenant_id": p.tenant_id, "file_id": file_id, "version": f["version"], "author_id": p.user_id, "kind": kind, "start_char": s, "end_char": e, "quote": q,
                                           "body": body.strip()[:4000], "color": None, "label": None, "status": "open", "parent_id": parent_id, "anchor_status": "exact", "created_at": ts, "updated_at": ts})
        self.reader.history.record(p.tenant_id, file_id, "annotate", actor=p.user_id, params={"kind": kind}, result={"id": aid, "anchored": s is not None})
        return self.get(p, aid)

    def get(self, p: Principal, aid: str) -> dict:
        r = self.db.one("SELECT * FROM doc_annotations WHERE id=? AND tenant_id=?", [aid, p.tenant_id])
        if not r:
            raise NotFound("annotation not found")
        self.reader.acl.file(p, r["file_id"], "view")
        if r["kind"] == "highlight" and r["author_id"] != p.user_id:
            raise NotFound("annotation not found")
        return self._pub(r)

    def _pub(self, r: dict) -> dict:
        return {k: r[k] for k in ("id", "file_id", "version", "author_id", "kind", "start_char", "end_char", "quote", "body", "color", "label", "status", "parent_id", "anchor_status", "created_at", "updated_at")}

    def list(self, p: Principal, file_id: str, *, kind: str | None = None, status: str | None = None, author: str | None = None, threads: bool = True) -> dict:
        self.reader.acl.file(p, file_id, "view")
        q, a = "SELECT * FROM doc_annotations WHERE file_id=? AND tenant_id=? AND kind!='highlight'", [file_id, p.tenant_id]
        if kind:
            q += " AND kind=?"; a.append(kind)
        if status:
            q += " AND status=?"; a.append(status)
        if author:
            q += " AND author_id=?"; a.append(author)
        rows = [self._pub(r) for r in self.db.query(q + " ORDER BY COALESCE(start_char, 1e12), created_at", a)]
        names = {u["id"]: u["display_name"] for u in self.db.query("SELECT id, display_name FROM users WHERE tenant_id=?", [p.tenant_id])}
        for r in rows:
            r["author"] = names.get(r["author_id"])
        if threads:
            by = {r["id"]: {**r, "replies": []} for r in rows}
            roots = []
            for r in by.values():
                (by[r["parent_id"]]["replies"] if r["parent_id"] in by else roots).append(r)
            rows = roots
        counts = {"open": sum(1 for r in self.db.query("SELECT status FROM doc_annotations WHERE file_id=? AND kind!='highlight' AND parent_id IS NULL", [file_id]) if r["status"] == "open")}
        return {"file_id": file_id, "count": len(rows), "annotations": rows, "open_threads": counts["open"]}

    def _mutable(self, p, aid) -> dict:
        r = self.db.one("SELECT * FROM doc_annotations WHERE id=? AND tenant_id=?", [aid, p.tenant_id])
        if not r:
            raise NotFound("annotation not found")
        self.reader.acl.file(p, r["file_id"], "view" if r["kind"] == "highlight" else "comment")
        return r

    def update(self, p: Principal, aid: str, body: str) -> dict:
        r = self._mutable(p, aid)
        if r["author_id"] != p.user_id:
            raise Forbidden("only the author can edit an annotation")
        self.db.update("doc_annotations", {"body": body.strip()[:4000], "updated_at": now()}, "id=?", [aid])
        return self.get(p, aid)

    def set_status(self, p: Principal, aid: str, status: str) -> dict:
        if status not in ("open", "resolved"):
            raise ValidationError("status must be open or resolved")
        r = self._mutable(p, aid)
        if r["author_id"] != p.user_id and not self.reader.acl.can(p, r["file_id"], "edit"):
            raise Forbidden("only the author or an editor can change the status")
        self.db.update("doc_annotations", {"status": status, "updated_at": now()}, "id=? OR parent_id=?", [aid, aid])
        self.reader.history.record(p.tenant_id, r["file_id"], "annotation_" + status, actor=p.user_id, result={"id": aid})
        return self.get(p, aid)

    def delete(self, p: Principal, aid: str) -> dict:
        r = self._mutable(p, aid)
        if r["author_id"] != p.user_id and not self.reader.acl.can(p, r["file_id"], "admin"):
            raise Forbidden("only the author or a document admin can delete an annotation")
        self.db.execute("DELETE FROM doc_annotations WHERE id=? OR parent_id=?", [aid, aid])
        return {"deleted": True}

    def _on_replace(self, p: Principal, file_id: str, old_text: str, new_text: str) -> None:
        f = self.db.one("SELECT version FROM doc_files WHERE id=?", [file_id])
        for r in self.db.query("SELECT id, start_char, end_char FROM doc_annotations WHERE file_id=? AND start_char IS NOT NULL", [file_id]):
            res = reanchor(old_text, new_text, r["start_char"], r["end_char"])
            upd = {"anchor_status": res["status"], "version": f["version"], "updated_at": now()}
            if res["status"] != "orphaned":
                upd.update({"start_char": res["start"], "end_char": res["end"], "quote": new_text[res["start"]:res["end"]]})
            self.db.update("doc_annotations", upd, "id=?", [r["id"]])

    def export(self, p: Principal, file_id: str, fmt: str = "markdown") -> dict:
        data = self.list(p, file_id, threads=True)
        if fmt == "json":
            return data
        lines = [f"# Annotations ({data['count']} threads, {data['open_threads']} open)\n"]
        for a in data["annotations"]:
            lines.append(f"- **{a['kind']}** by {a.get('author') or a['author_id']} [{a['status']}, anchor {a['anchor_status']}]" + (f" on “{(a['quote'] or '')[:100]}”" if a.get("quote") else "") + f": {a['body']}")
            lines += [f"    - reply by {r.get('author') or r['author_id']}: {r['body']}" for r in a["replies"]]
        return {"format": "markdown", "text": "\n".join(lines)}

    # ------------------------------------------------------------ DOC020 highlighting
    def highlight(self, p: Principal, file_id: str, start: int, end: int, *, color: str = "yellow", label: str | None = None) -> dict:
        f = self.reader.load(p, file_id)
        if color not in COLORS:
            raise ValidationError("color must be one of " + ", ".join(COLORS))
        s, e, q = self._span(f, start, end, None)
        aid = new_id("hl")
        ts = now()
        self.db.insert("doc_annotations", {"id": aid, "tenant_id": p.tenant_id, "file_id": file_id, "version": f["version"], "author_id": p.user_id, "kind": "highlight", "start_char": s, "end_char": e, "quote": q,
                                           "body": None, "color": color, "label": label, "status": "open", "parent_id": None, "anchor_status": "exact", "created_at": ts, "updated_at": ts})
        return {"id": aid, "start": s, "end": e, "color": color, "label": label, "quote": q}

    def highlights(self, p: Principal, file_id: str) -> list[dict]:
        self.reader.acl.file(p, file_id, "view")
        return [{"id": r["id"], "start": r["start_char"], "end": r["end_char"], "color": r["color"], "label": r["label"], "quote": r["quote"], "anchor_status": r["anchor_status"]}
                for r in self.db.query("SELECT * FROM doc_annotations WHERE file_id=? AND author_id=? AND kind='highlight' ORDER BY start_char", [file_id, p.user_id])]

    def remove_highlight(self, p: Principal, hid: str) -> dict:
        r = self.db.one("SELECT author_id FROM doc_annotations WHERE id=? AND kind='highlight' AND tenant_id=?", [hid, p.tenant_id])
        if not r or r["author_id"] != p.user_id:
            raise NotFound("highlight not found")
        self.db.execute("DELETE FROM doc_annotations WHERE id=?", [hid])
        return {"deleted": True}

    def spans_for(self, f: dict, strategy: str, *, query: str | None = None, types: list[str] | None = None, limit: int = 40) -> list[tuple[int, int, str]]:
        text, out = f["text"], []
        if strategy == "query":
            terms = [t for t in re.findall(r"[\w'\-]{3,}", query or "")]
            if not terms:
                raise ValidationError("query is required for the query strategy")
            out = [(m.start(), m.end(), "match") for m in re.finditer(r"\b(?:" + "|".join(re.escape(t) for t in terms) + r")\w*", text, re.I)]
        elif strategy == "entities":
            out = [(m["start"], m["end"], m["type"]) for m in extract_rules(text) if not types or m["type"] in types]
        elif strategy == "key_sentences":
            for _, s, _ in textrank(text, 6):
                i = text.find(s)
                if i >= 0:
                    out.append((i, i + len(s), "key"))
        elif strategy == "amounts":
            out = [(m.start(), m.end(), "amount") for k in ("money_kes", "money_other", "percent") for m in PATTERNS[k].finditer(text)]
        elif strategy == "deadlines":
            for m in DEADLINE_CUE.finditer(text):
                seg = text[m.start():m.start() + 120]
                d = next((x for k in ("date_text", "date_iso", "date_slash") for x in [PATTERNS[k].search(seg)] if x), None)
                if d:
                    out.append((m.start(), m.start() + d.end(), "deadline"))
        elif strategy == "definitions":
            out = [(m.start(), m.end(), "definition") for m in DEFINITION.finditer(text)]
        elif strategy == "obligations":
            out = [(m.start() + (len(m.group(0)) - len(m.group(0).lstrip())), m.end(), "obligation") for m in OBLIGATION.finditer(text)]
        else:
            raise ValidationError("strategy must be one of " + ", ".join(STRATEGIES))
        return sorted(set(out))[:limit * 5][:max(limit, 1) * 5]

    def auto_highlight(self, p: Principal, file_id: str, strategy: str, *, query: str | None = None, types: list[str] | None = None, color: str | None = None, replace: bool = True, limit: int = 100) -> dict:
        f = self.reader.load(p, file_id)
        if strategy not in STRATEGIES:
            raise ValidationError("strategy must be one of " + ", ".join(STRATEGIES))
        color = color or STRATEGIES[strategy]
        if color not in COLORS:
            raise ValidationError("color must be one of " + ", ".join(COLORS))
        spans = self.spans_for(f, strategy, query=query, types=types, limit=limit)[:limit]
        if replace:
            self.db.execute("DELETE FROM doc_annotations WHERE file_id=? AND author_id=? AND kind='highlight' AND label=?", [file_id, p.user_id, f"auto:{strategy}"])
        ts = now()
        for s, e, _ in spans:
            self.db.insert("doc_annotations", {"id": new_id("hl"), "tenant_id": p.tenant_id, "file_id": file_id, "version": f["version"], "author_id": p.user_id, "kind": "highlight", "start_char": s, "end_char": e,
                                               "quote": f["text"][s:e][:300], "body": None, "color": color, "label": f"auto:{strategy}", "status": "open", "parent_id": None, "anchor_status": "exact", "created_at": ts, "updated_at": ts})
        self.reader.history.record(p.tenant_id, file_id, "highlight", actor=p.user_id, params={"strategy": strategy}, result={"spans": len(spans)})
        return {"strategy": strategy, "color": color, "count": len(spans), "spans": [{"start": s, "end": e, "kind": k, "text": f["text"][s:e][:120]} for s, e, k in spans[:50]]}

    def render(self, p: Principal, file_id: str, *, fmt: str = "html", start: int = 0, end: int | None = None) -> dict:
        f = self.reader.load(p, file_id)
        text = f["text"]
        end = len(text) if end is None else min(end, len(text))
        if not (0 <= start < end) or end - start > 200_000:
            raise ValidationError("invalid range")
        hs = [h for h in self.highlights(p, file_id) if h["start"] is not None and h["end"] > start and h["start"] < end]
        cuts = sorted({start, end} | {max(start, h["start"]) for h in hs} | {min(end, h["end"]) for h in hs})
        parts_html, parts_md = [], []
        for a, b in zip(cuts, cuts[1:]):
            cover = [h for h in hs if h["start"] <= a and h["end"] >= b]
            seg = text[a:b]
            if cover:
                col = COLORS[cover[-1]["color"]]
                labels = ", ".join(sorted({h["label"] or h["color"] for h in cover}))
                parts_html.append(f'<mark style="background:{col}" title="{html.escape(labels, quote=True)}">{html.escape(seg)}</mark>')
                parts_md.append(f"=={seg}==")
            else:
                parts_html.append(html.escape(seg))
                parts_md.append(seg)
        legend = sorted({(h["color"], h["label"]) for h in hs}, key=lambda x: (x[0], x[1] or ""))
        if fmt == "markdown":
            return {"format": "markdown", "text": "".join(parts_md), "highlights": len(hs)}
        body = "".join(parts_html).replace("\n", "<br>\n")
        return {"format": "html", "html": f'<div class="silas-doc">{body}</div>', "highlights": len(hs), "legend": [{"color": c, "label": l} for c, l in legend]}
