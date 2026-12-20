"""INS019 Administrative Document Assistance.

Memos, circulars, letters, notices, reference letters and meeting minutes follow the college's house templates.  A template (approved record) declares its fields - with types, required
flags, choices and patterns - and a body written in a small, safe template language:

    {{name}}  {{date|date}}  {{amount|money}}  {{name|upper}}  {{tags|list}}  {{note|default:None}}
    {{#if flag}} ... {{/if}}        {{#each items}} - {{.title}} (due {{.due|date}}) {{/each}}

There is no expression evaluation: a template cannot run code.  Rendering validates every value, reserves the next reference number for the document type (REF/2026/00012), runs a style
check (unresolved placeholders, informal wording, ambiguous dates, long sentences, missing salutation or sign-off, forbidden phrases, length) and saves the draft with its version history.

``minutes_from_notes`` turns free-form meeting notes into structured minutes: attendance, apologies, agenda items, resolutions and action items with owner and due date found in the text.
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from . import docx_min
from .common import D, Finding, as_list, choice_field, clip, find_dates, fmt_date, money, need, norm, parse_date, ref_no, sentences, text_field, to_date, toks
from .records import KindSpec, Rec, RecordStore

DOC_TYPES = ("memo", "letter", "notice", "circular", "minutes", "reference_letter", "admission_letter", "report_cover", "other")
FIELD_TYPES = ("text", "longtext", "date", "number", "choice", "list", "bool", "email")
INFORMAL = ["gonna", "wanna", "gotta", "kinda", "sorta", "ain't", "lol", "asap pls", "thx", "u r", "pls", "btw", "fyi"]
PLACEHOLDERS = re.compile(r"\{\{[^}]*\}\}|\bTBD\b|\bTBC\b|\bXXX+\b|\[insert[^\]]*\]|\bLorem ipsum\b", re.I)
AMBIGUOUS_DATE = re.compile(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b")
ACTION_RX = re.compile(r"(?i)\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)?|the [a-z ]{3,30}|[A-Z]{2,6})\s+(?:to|will|shall|is to|are to)\s+([^.;\n]{5,160}?)(?:\s+(?:by|before|on|no later than)\s+([^.;\n]{4,30}))?(?:[.;\n]|$)")
RESOLUTION_RX = re.compile(r"(?i)^\s*(?:resolved|it was (?:resolved|agreed|decided)|agreed|decision|the meeting (?:resolved|agreed))[:\s,-]*(.{8,300})$")


def validate_template(d: dict) -> dict:
    out = {"doc_type": choice_field(d, "doc_type", DOC_TYPES), "body": text_field(d, "body", max_len=12000), "ref_prefix": text_field(d, "ref_prefix", max_len=8, required=False).upper(), "description": text_field(d, "description", max_len=400, required=False)}
    fields, names = [], set()
    for f in d.get("fields") or []:
        need(isinstance(f, dict) and re.fullmatch(r"[a-z][a-z0-9_]{0,40}", str(f.get("name", ""))), "every field needs a 'name' of lower-case letters, digits and underscores")
        need(f["name"] not in names, f"field '{f['name']}' is listed twice")
        names.add(f["name"])
        t = f.get("type", "text")
        need(t in FIELD_TYPES, f"field '{f['name']}': type must be one of {FIELD_TYPES}")
        if t == "choice":
            need(isinstance(f.get("choices"), list) and f["choices"], f"field '{f['name']}': choices are required")
        if f.get("pattern"):
            try:
                re.compile(f["pattern"])
            except re.error as exc:
                raise ValidationError(f"field '{f['name']}': invalid pattern ({exc})") from exc
        fields.append({"name": f["name"], "label": clip(f.get("label", f["name"]), 100), "type": t, "required": bool(f.get("required", True)), "choices": f.get("choices"), "pattern": f.get("pattern"),
                       "default": f.get("default"), "max": int(f.get("max") or 0) or None})
    out["fields"] = fields
    used = set(re.findall(r"\{\{\s*(?:#if\s+|#each\s+)?([a-z][a-z0-9_]*)", out["body"]))
    unknown = sorted(used - names)
    need(not unknown, f"the body uses fields that are not declared: {unknown}")
    need(out["body"].count("{{#if") == out["body"].count("{{/if}}") and out["body"].count("{{#each") == out["body"].count("{{/each}}"), "unbalanced {{#if}} or {{#each}} blocks")
    st = d.get("style") or {}
    out["style"] = {"salutation": bool(st.get("salutation", out["doc_type"] in ("letter", "reference_letter", "admission_letter"))), "sign_off": bool(st.get("sign_off", out["doc_type"] in ("letter", "reference_letter", "admission_letter"))),
                    "max_words": int(st.get("max_words") or 0) or None, "forbidden": [str(x).lower() for x in st.get("forbidden", [])], "require_phrases": [str(x).lower() for x in st.get("require_phrases", [])]}
    return out


def _fmt_value(v, flt: str | None):
    if v is None:
        return ""
    if flt:
        name, _, arg = flt.partition(":")
        name = name.strip()
        if name == "date":
            ts = parse_date(v)
            return fmt_date(ts, weekday=False) if ts is not None else str(v)
        if name == "upper":
            return str(v).upper()
        if name == "title":
            return str(v).title()
        if name == "money":
            try:
                return money(v)
            except ValidationError:
                return str(v)
        if name == "list":
            return "\n".join(f"- {x}" for x in v) if isinstance(v, list) else str(v)
        if name == "default":
            return str(v) if str(v).strip() else arg
    if isinstance(v, bool):
        return "Yes" if v else "No"
    if isinstance(v, list):
        return ", ".join(str(x) for x in v)
    return str(v)


def render_template(body: str, values: dict, depth: int = 0) -> str:
    if depth > 4:
        raise ValidationError("template blocks are nested too deeply")

    def each(m):
        items = values.get(m.group(1)) or []
        if not isinstance(items, list):
            return ""
        out = []
        for it in items[:200]:
            inner = m.group(2)
            if isinstance(it, dict):
                inner = re.sub(r"\{\{\s*\.([a-z_][a-z0-9_]*)(?:\|([^}]+))?\s*\}\}", lambda mm: _fmt_value(it.get(mm.group(1)), mm.group(2)), inner)
            else:
                inner = re.sub(r"\{\{\s*\.(?:\|([^}]+))?\s*\}\}", lambda mm: _fmt_value(it, mm.group(1)), inner)
            out.append(inner.strip("\n"))
        return ("\n" if "\n" in m.group(2) else "").join(out)
    body = re.sub(r"\{\{#each ([a-z][a-z0-9_]*)\}\}(.*?)\{\{/each\}\}", each, body, flags=re.S)
    body = re.sub(r"\{\{#if ([a-z][a-z0-9_]*)\}\}(.*?)\{\{/if\}\}", lambda m: render_template(m.group(2), values, depth + 1) if values.get(m.group(1)) else "", body, flags=re.S)
    return re.sub(r"\{\{\s*([a-z][a-z0-9_]*)(?:\|([^}]+))?\s*\}\}", lambda m: _fmt_value(values.get(m.group(1)), m.group(2)), body)


def reading_ease(text: str) -> float | None:
    words = re.findall(r"[A-Za-z']+", text)
    sents = [s for s in sentences(text) if re.search(r"[A-Za-z]", s)]
    if len(words) < 30 or not sents:
        return None
    def syl(w: str) -> int:
        w = w.lower()
        n = len(re.findall(r"[aeiouy]+", w))
        if w.endswith("e") and n > 1:
            n -= 1
        return max(1, n)
    return round(206.835 - 1.015 * (len(words) / len(sents)) - 84.6 * (sum(syl(w) for w in words) / len(words)), 1)


class AdminDocService:
    def __init__(self, app, store: RecordStore):
        self.app, self.store, self.db = app, store, app.db
        store.register_kind(KindSpec("doc_template", "Document template", validate_template, search_fields=("doc_type", "description", "body"),
                                     description="A house template with typed fields, a body in the safe template language and style rules.",
                                     example={"doc_type": "memo", "ref_prefix": "MEM", "fields": [{"name": "to", "label": "To"}, {"name": "subject"}, {"name": "message", "type": "longtext"}],
                                              "body": "MEMORANDUM\nTo: {{to}}\nSubject: {{subject|upper}}\n\n{{message}}"}))

    # ------------------------------------------------------------------ templates
    def templates(self, p: Principal, doc_type: str | None = None) -> list[dict]:
        return [{"key": r.key, "title": r.title, "doc_type": r.data["doc_type"], "description": r.data["description"] or None, "fields": r.data["fields"], "version": r.version}
                for r in self.store.live(p.tenant_id, "doc_template") if not doc_type or r.data["doc_type"] == doc_type]

    def template(self, tenant_id: str, key: str) -> Rec:
        rec = self.store.live_one(tenant_id, "doc_template", key)
        if rec is None:
            hits = self.store.find(tenant_id, "doc_template", key, limit=1, min_score=0.6)
            if not hits:
                raise NotFound(f"no live template '{key[:60]}'")
            rec = hits[0][0]
        return rec

    @staticmethod
    def validate_values(fields: list[dict], values: dict) -> dict:
        extra = set(values) - {f["name"] for f in fields}
        need(not extra, f"unknown field(s) {sorted(extra)}", allowed=[f["name"] for f in fields])
        clean: dict = {}
        for f in fields:
            v = values.get(f["name"], f.get("default"))
            if v in (None, "", []):
                need(not f["required"], f"'{f['label']}' is required", field=f["name"])
                continue
            t, lim = f["type"], f.get("max") or (4000 if f["type"] == "longtext" else 300)
            if t in ("text", "longtext", "email"):
                need(isinstance(v, str), f"'{f['label']}' must be text", field=f["name"])
                need(len(v) <= lim, f"'{f['label']}' is longer than {lim} characters", field=f["name"])
                if t == "email":
                    need(re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", v), f"'{f['label']}' is not a valid e-mail address", field=f["name"])
            elif t == "date":
                need(parse_date(v) is not None, f"'{f['label']}' must be a date (YYYY-MM-DD)", field=f["name"])
            elif t == "number":
                need(isinstance(v, (int, float)) and not isinstance(v, bool), f"'{f['label']}' must be a number", field=f["name"])
            elif t == "bool":
                need(isinstance(v, bool), f"'{f['label']}' must be true or false", field=f["name"])
            elif t == "choice":
                need(v in f["choices"], f"'{f['label']}' must be one of {f['choices']}", field=f["name"])
            elif t == "list":
                need(isinstance(v, list) and len(v) <= 200, f"'{f['label']}' must be a list of at most 200 items", field=f["name"])
            if f.get("pattern") and isinstance(v, str):
                need(re.fullmatch(f["pattern"], v), f"'{f['label']}' is not in the expected format", field=f["name"])
            clean[f["name"]] = v
        return clean

    # ------------------------------------------------------------------ style check
    def style_check(self, text: str, rules: dict | None = None, doc_type: str = "other") -> dict:
        rules = rules or {}
        issues = []

        def add(sev, kind, msg, where=None):
            issues.append({"severity": sev, "kind": kind, "message": msg, **({"excerpt": clip(where, 80)} if where else {})})
        for m in PLACEHOLDERS.finditer(text):
            add("error", "placeholder", f"unfinished placeholder '{m.group(0)[:30]}'", m.group(0))
        low = text.lower()
        for w in INFORMAL:
            if re.search(rf"\b{re.escape(w)}\b", low):
                add("warning", "informal", f"informal wording '{w}'")
        for m in AMBIGUOUS_DATE.finditer(text):
            if int(m.group(1)) <= 12 and int(m.group(2)) <= 12:
                add("warning", "ambiguous_date", f"'{m.group(0)}' could be day/month or month/day; write the month in words", m.group(0))
        for s in sentences(text):
            wc = len(s.split())
            if wc > 45:
                add("info", "long_sentence", f"a sentence of {wc} words; consider splitting it", s)
        words = len(re.findall(r"\w+", text))
        if rules.get("max_words") and words > rules["max_words"]:
            add("warning", "too_long", f"{words} words; the template allows {rules['max_words']}")
        if rules.get("salutation") and not re.search(r"(?im)^\s*(dear|to whom it may concern|honou?rable)\b", text):
            add("error", "salutation", "the letter has no salutation (for example 'Dear Sir/Madam')")
        if rules.get("sign_off") and not re.search(r"(?im)^\s*(yours (?:sincerely|faithfully)|regards|best regards|sincerely)\b", text):
            add("error", "sign_off", "the letter has no sign-off (for example 'Yours faithfully')")
        for f in rules.get("forbidden", []):
            if f in low:
                add("error", "forbidden_phrase", f"the phrase '{f}' must not be used in this document")
        for f in rules.get("require_phrases", []):
            if f not in low:
                add("warning", "missing_phrase", f"expected wording '{f}' is missing")
        if re.search(r"  +", text.replace("\n", " ")) and not re.search(r"\|", text):
            add("info", "spacing", "double spaces found")
        ease = reading_ease(text)
        if ease is not None and ease < 30:
            add("info", "reading_ease", f"reading ease {ease} (very difficult); use shorter sentences and simpler words")
        counts = {k: sum(i["severity"] == k for i in issues) for k in ("error", "warning", "info")}
        return {"ok": counts["error"] == 0, "counts": counts, "issues": issues, "words": words, "reading_ease": ease}

    # ------------------------------------------------------------------ rendering and drafts
    def render(self, p: Principal, template_key: str, values: dict, *, save: bool = True, reserve_ref: bool = True) -> dict:
        p.require("ins.trainer")
        t = self.template(p.tenant_id, template_key)
        d = t.data
        clean = self.validate_values(d["fields"], values or {})
        ref = None
        if reserve_ref and save and d["ref_prefix"]:
            ref = ref_no(self.db, p.tenant_id, d["ref_prefix"], f"doc-{d['ref_prefix'].lower()}")
            clean_for_render = {**clean, "ref": ref}
        else:
            clean_for_render = clean
        text = render_template(d["body"], clean_for_render)
        if ref and "{{ref" not in d["body"]:
            text = f"Ref: {ref}\n" + text
        text = re.sub(r"\n{3,}", "\n\n", text).strip() + "\n"
        checks = self.style_check(text, d["style"], d["doc_type"])
        out = {"template": t.key, "doc_type": d["doc_type"], "ref": ref, "text": text, "checks": checks}
        if save:
            did, ts = new_id("insdr"), now()
            self.db.insert("ins_drafts", {"id": did, "tenant_id": p.tenant_id, "user_id": p.user_id, "template_key": t.key, "template_version": t.version, "ref": ref, "params": jdumps(clean), "text": text,
                                          "checks": jdumps(checks), "version": 1, "status": "draft", "created_at": ts, "updated_at": ts})
            out["draft_id"] = did
            self.app.audit.record("ins.document_render", actor=p.user_id, tenant_id=p.tenant_id, target=did, detail={"template": t.key, "ref": ref})
        return out

    def _draft(self, p: Principal, did: str) -> dict:
        r = self.db.one("SELECT * FROM ins_drafts WHERE id=? AND tenant_id=? AND user_id=?", [did, p.tenant_id, p.user_id])
        if not r:
            raise NotFound("draft not found")
        return r

    def draft(self, p: Principal, did: str) -> dict:
        r = self._draft(p, did)
        return {"id": r["id"], "template": r["template_key"], "ref": r["ref"], "text": r["text"], "params": jloads(r["params"], {}), "checks": jloads(r["checks"], {}), "version": r["version"], "status": r["status"], "updated_at": r["updated_at"]}

    def drafts(self, p: Principal, limit: int = 30) -> list[dict]:
        return [{"id": r["id"], "template": r["template_key"], "ref": r["ref"], "version": r["version"], "status": r["status"], "updated_at": r["updated_at"], "preview": clip(r["text"], 120)}
                for r in self.db.query("SELECT * FROM ins_drafts WHERE tenant_id=? AND user_id=? ORDER BY updated_at DESC LIMIT ?", [p.tenant_id, p.user_id, limit])]

    def edit(self, p: Principal, did: str, text: str) -> dict:
        r = self._draft(p, did)
        need(r["status"] == "draft", "a finalised document cannot be edited; render a new one")
        need(isinstance(text, str) and 10 <= len(text) <= 60000, "the text must be between 10 and 60,000 characters")
        t = self.store.live_one(p.tenant_id, "doc_template", r["template_key"])
        rules = t.data["style"] if t else {}
        checks = self.style_check(text, rules)
        self.db.update("ins_drafts", {"text": text, "checks": jdumps(checks), "version": r["version"] + 1, "updated_at": now()}, "id=?", [did])
        return self.draft(p, did)

    def finalise(self, p: Principal, did: str) -> dict:
        r = self._draft(p, did)
        checks = jloads(r["checks"], {})
        if not checks.get("ok", False):
            raise ValidationError("fix the style errors before finalising", detail={"errors": [i for i in checks.get("issues", []) if i["severity"] == "error"]})
        self.db.update("ins_drafts", {"status": "final", "updated_at": now()}, "id=?", [did])
        return self.draft(p, did)

    def delete_draft(self, p: Principal, did: str) -> dict:
        self._draft(p, did)
        self.db.execute("DELETE FROM ins_drafts WHERE id=?", [did])
        return {"deleted": True}

    def export(self, p: Principal, did: str, fmt: str = "docx") -> tuple[bytes, str, str]:
        d = self.draft(p, did)
        blocks = [{"type": "p", "text": para} for para in re.split(r"\n{2,}", d["text"].strip())]
        safe = re.sub(r"[^A-Za-z0-9_-]+", "_", (d["ref"] or d["template"]))[:50] or "document"
        if fmt == "docx":
            return docx_min.from_blocks(blocks, footer=d["ref"] or ""), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", f"{safe}.docx"
        if fmt in ("txt", "md"):
            return d["text"].encode(), "text/plain; charset=utf-8", f"{safe}.{fmt}"
        raise ValidationError("format must be docx, txt or md")

    # ------------------------------------------------------------------ minutes
    def minutes_from_notes(self, p: Principal, notes: str, *, title: str = "Meeting", date: str | None = None, chair: str = "", secretary: str = "") -> dict:
        p.require("ins.trainer")
        need(isinstance(notes, str) and 40 <= len(notes) <= 30000, "notes must be between 40 and 30,000 characters")
        lines = [l.strip() for l in notes.splitlines() if l.strip()]
        present, apologies, agenda, resolutions, actions = [], [], [], [], []
        for l in lines:
            m = re.match(r"(?i)^(present|attendees|in attendance)\s*[:\-]\s*(.+)$", l)
            if m:
                present += [x.strip() for x in re.split(r"[;,]", m.group(2)) if x.strip()]
                continue
            m = re.match(r"(?i)^apolog(?:y|ies)\s*[:\-]\s*(.+)$", l)
            if m:
                apologies += [x.strip() for x in re.split(r"[;,]", m.group(1)) if x.strip()]
                continue
            m = re.match(r"^(?:\d+[.)]|item\s+\d+[:.]?|agenda\s*[:\-])\s*(.{4,120})$", l, re.I)
            if m and not ACTION_RX.search(l):
                agenda.append(m.group(1).strip())
                continue
            m = RESOLUTION_RX.match(l)
            if m:
                resolutions.append(m.group(1).strip())
                continue
        dated = find_dates(notes)
        for s in sentences(notes):
            m = ACTION_RX.search(s)
            if m and not re.match(r"(?i)^(present|apolog)", s):
                owner = m.group(1).strip()
                if owner.lower() in ("the meeting", "it", "this", "that", "there"):
                    continue
                due_raw = (m.group(3) or "").strip()
                due_ts = parse_date(due_raw) if due_raw else None
                if due_ts is None and due_raw:
                    for ts, raw in dated:
                        if raw in s:
                            due_ts = ts
                actions.append({"owner": owner, "action": clip(m.group(2).strip(), 200), "due": to_date(due_ts).isoformat() if due_ts else None, "due_text": due_raw or None})
        seen, uniq = set(), []
        for a in actions:
            k = (norm(a["owner"]), norm(a["action"])[:60])
            if k not in seen:
                seen.add(k)
                uniq.append(a)
        mdate = parse_date(date) if date else (dated[0][0] if dated else None)
        lines_out = [title.upper(), f"Date: {fmt_date(mdate, weekday=False) if mdate else 'not stated'}"] + ([f"Chair: {chair}"] if chair else []) + ([f"Secretary: {secretary}"] if secretary else [])
        lines_out += ["", "PRESENT: " + (", ".join(present) or "not recorded"), "APOLOGIES: " + (", ".join(apologies) or "none recorded"), ""]
        if agenda:
            lines_out += ["AGENDA"] + [f"{i}. {a}" for i, a in enumerate(agenda, 1)] + [""]
        if resolutions:
            lines_out += ["RESOLUTIONS"] + [f"- {r}" for r in resolutions] + [""]
        if uniq:
            lines_out += ["ACTION ITEMS"] + [f"- {a['owner']}: {a['action']}" + (f" (by {fmt_date(parse_date(a['due']), weekday=False)})" if a["due"] else " (no due date)") for a in uniq]
        text = "\n".join(lines_out) + "\n"
        warnings = [f"action '{a['action'][:50]}' for {a['owner']} has no due date" for a in uniq if not a["due"]]
        if not present:
            warnings.append("no attendance found; add a 'Present:' line")
        return {"text": text, "present": present, "apologies": apologies, "agenda": agenda, "resolutions": resolutions, "actions": uniq, "warnings": warnings,
                "notice": "Extracted from the wording of the notes; the secretary must check it before circulation."}

    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        for t in self.templates(p):
            if t["doc_type"].replace("_", " ") in n or any(w in n for w in norm(t["title"]).split() if len(w) > 4):
                req = ", ".join(f["label"] for f in t["fields"] if f["required"])
                out.append(Finding("admin_docs", "template", f"{t['title']} template ({t['doc_type'].replace('_', ' ')}): you supply {req}. SILAS adds the reference number, checks the style and saves a draft.", {"template": t["key"]},
                                   {"type": "record", "kind": "doc_template", "key": t["key"], "version": t["version"], "title": t["title"]}, confidence=0.75))
        return out[:2]
