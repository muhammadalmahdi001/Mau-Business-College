"""DOC002 Document Summarization, DOC003 Document Question Answering, DOC004 Document Comparison, DOC005 Document Translation, DOC006 Document Rewriting Assistance.

Every model output is checked against the source before it is returned:

* summaries are checked for unsupported numbers, acronyms and names (one repair round, remaining problems reported) and always say which method produced them
* answers must cite passages by number; citations that do not exist are rejected, quotes must appear verbatim in the cited passage, and with no relevant passage the service
  refuses to answer instead of guessing
* comparison is computed deterministically (paragraph alignment, numeric/date changes); the model only narrates the differences and every figure it states must be in a diff
* translation protects numbers, dates, identifiers and amounts with placeholders and verifies they survive; table cells are translated cell by cell
* rewriting reports exactly what changed (word diff), whether numbers/names/dates were preserved and the readability before and after
"""
from __future__ import annotations
import difflib
import re
from collections import Counter

from ..ai.textkit import BM25, PATTERNS, diff_stats, find_quote, word_diff
from ..core.security import Principal
from ..edu.common import chunk_text, numbers_in, readability, sentences, words
from ..edu.summarize import textrank, unsupported
from ..errors import NotFound, ValidationError
from .common import DocLLM
from .structure import breadcrumb, split_sections

STYLES = ("tldr", "bullets", "executive", "key_points", "action_items")
SUM_SCHEMA = {"type": "object", "required": ["summary"], "properties": {"summary": {"type": "string", "minLength": 20}, "key_points": {"type": "array", "items": {"type": "string"}}}}
POINTS_SCHEMA = {"type": "object", "required": ["points"], "properties": {"points": {"type": "array", "items": {"type": "string", "minLength": 6}}}}
ANSWER_SCHEMA = {"type": "object", "required": ["answerable", "answer", "citations"], "properties": {"answerable": {"type": "boolean"}, "answer": {"type": "string"},
                 "citations": {"type": "array", "items": {"type": "object", "required": ["passage"], "properties": {"passage": {"type": "integer", "minimum": 1}, "quote": {"type": "string"}}}}}}
NARRATE_SCHEMA = {"type": "object", "required": ["summary", "material_changes"], "properties": {"summary": {"type": "string", "minLength": 20}, "material_changes": {"type": "array", "items": {"type": "object", "required": ["change", "diff_ref"], "properties": {"change": {"type": "string"}, "diff_ref": {"type": "integer", "minimum": 1}, "impact": {"type": "string"}}}}}}
TRANSLATE_SCHEMA = {"type": "object", "required": ["translation"], "properties": {"translation": {"type": "string", "minLength": 1}}}
REWRITE_SCHEMA = {"type": "object", "required": ["rewritten"], "properties": {"rewritten": {"type": "string", "minLength": 1}, "notes": {"type": "array", "items": {"type": "string"}}}}
REWRITE_MODES = {"simplify": "Rewrite in plain, simple English for a general reader (short sentences, common words). Keep every fact.", "formal": "Rewrite in a formal, professional register suitable for official college correspondence.",
                 "shorten": "Shorten to about {ratio}% of the length by removing redundancy. Keep every number, name and date.", "expand": "Expand with clearer explanation and smoother transitions, without adding new facts.",
                 "proofread": "Correct spelling, grammar and punctuation only. Do not change wording otherwise.", "friendly": "Rewrite in a warm, friendly but professional tone.",
                 "academic": "Rewrite in a scholarly academic register with precise vocabulary and hedging where appropriate.", "bullets": "Convert into concise bullet points preserving all facts."}
PROTECT = re.compile("|".join(PATTERNS[k].pattern.replace("(?i)", "") for k in ("email", "url", "money_kes", "money_other", "date_iso", "date_text", "percent", "doi", "kra_pin")) + r"|\b[A-Z]{2,}\d{2,}[A-Z0-9\-/]*\b|\b\d[\d,]*(?:\.\d+)?\b", re.I)


def _usage(*rs):
    return {"model": next((r.model for r in rs if r and r.model), None), "tokens_in": sum(r.tokens_in for r in rs if r), "tokens_out": sum(r.tokens_out for r in rs if r)}


class GenerateService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db, self.llm = app, reader, app.db, DocLLM(app)
        self.cache = reader.cache

    def _log(self, p, fid, action, params, result, u=None):
        u = u or {}
        self.reader.history.record(p.tenant_id, fid, action, actor=p.user_id, params=params, result=result, model=u.get("model"), tokens_in=u.get("tokens_in", 0), tokens_out=u.get("tokens_out", 0))

    # =============================================================== DOC002 summarisation
    def summarize(self, p: Principal, file_id: str, *, style: str = "tldr", method: str = "auto", length: str = "medium", section: str | None = None, language: str | None = None, refresh: bool = False) -> dict:
        if style not in STYLES:
            raise ValidationError("style must be one of " + ", ".join(STYLES))
        if method not in ("auto", "extractive", "abstractive"):
            raise ValidationError("method must be auto, extractive or abstractive")
        f = self.reader.load(p, file_id)
        text = f["text"]
        if section:
            hit = next((s for s in split_sections(text, f["structure"]) if section.lower() in s["title"].lower()), None)
            if not hit:
                raise NotFound(f"section '{section}' not found")
            text = hit["text"] or hit["title"]
        n = {"short": 3, "medium": 6, "long": 12}.get(length, 6)
        params = {"style": style, "method": method, "length": length, "section": section, "language": language}
        if not refresh and (c := self.cache.get(file_id, "summary", params, f["text_sha"])):
            return c
        ext = textrank(text, n)
        used = "extractive" if method == "extractive" else "abstractive"
        if method == "auto":
            used = "extractive" if len(words(text)) < 60 else "abstractive"
        out: dict = {"file_id": file_id, "style": style, "method": used, "length": length}
        usage: dict = {}
        if used == "extractive" or not ext:
            out["summary"] = " ".join(s for _, s, _ in ext) if style != "bullets" else "\n".join("- " + s for _, s, _ in ext)
            out["key_points"] = [s for _, s, _ in ext[:5]]
            out["sources"] = [{"sentence": s, "position": i} for i, s, _ in ext]
            out["faithfulness"] = {"ok": True, "note": "sentences are quoted from the document"}
        else:
            if len(text) > 9000:                                   # hybrid: extractive reduction bounds cost, then map-reduce
                parts = chunk_text(text, 3500)
                points, results = [], []
                for part in parts[:12]:
                    r = self.llm.structured(p, "summarize-map", "List the key points of this part of the DOCUMENT as short factual sentences.", POINTS_SCHEMA, context="DOCUMENT PART:\n" + part,
                                            classification=f["classification"], max_tokens=500, soft=True)
                    results.append(r)
                    points += (r.data or {}).get("points", []) if isinstance(r.data, dict) else []
                source_for_check = text
                material = "KEY POINTS FROM THE DOCUMENT:\n" + "\n".join("- " + x for x in points[:60])
                out["map_reduce"] = {"parts": min(len(parts), 12), "of": len(parts)}
            else:
                results, material, source_for_check = [], "DOCUMENT:\n" + text, text
            style_hint = {"tldr": "a single paragraph of 2-4 sentences", "bullets": "5-8 bullet-style sentences in 'summary' separated by newlines starting with '- '", "executive": "an executive summary: purpose, main findings, decisions or actions needed",
                          "key_points": "a short paragraph plus 4-8 'key_points'", "action_items": "'summary' naming the actions, deadlines and owners that are explicitly stated"}[style]
            ask = f"Summarise the document as {style_hint}. Length: {length}. State only what the {'KEY POINTS' if 'map_reduce' in out else 'DOCUMENT'} support."
            r = self.llm.structured(p, "summarize", ask, SUM_SCHEMA, context=material, classification=f["classification"], max_tokens=900, language=language or (f["language"] if f["language"] not in (None, "en") else None), soft=True)
            data = r.data if isinstance(r.data, dict) else {}
            check = unsupported(data.get("summary", "") + " " + " ".join(data.get("key_points", [])), source_for_check)
            if not check["ok"]:
                fix = self.llm.structured(p, "summarize-repair", "The summary contains items that are not in the document: " + str({k: v for k, v in check.items() if k != 'ok' and v}) + ". Rewrite the summary without them.",
                                          SUM_SCHEMA, context=material + "\n\nPREVIOUS SUMMARY:\n" + data.get("summary", ""), classification=f["classification"], max_tokens=900, soft=True)
                results.append(fix)
                if isinstance(fix.data, dict) and fix.data.get("summary"):
                    data = fix.data
                    check = unsupported(data.get("summary", "") + " " + " ".join(data.get("key_points", [])), source_for_check)
            if not data.get("summary"):
                raise ValidationError("the model did not return a usable summary")
            out.update({"summary": data["summary"], "key_points": data.get("key_points", []), "faithfulness": check, "sources": [{"sentence": s, "position": i} for i, s, _ in ext[:n]]})
            usage = _usage(r, *results)
            out["model"] = usage["model"]
        out["compression"] = round(len(out["summary"]) / max(1, len(text)), 3)
        self.cache.put(p.tenant_id, file_id, "summary", params, out, text_sha=f["text_sha"], model=usage.get("model"), user=p.user_id)
        self._log(p, file_id, "summarize", params, {"method": used, "chars": len(out["summary"]), "faithful": out["faithfulness"].get("ok")}, usage)
        return out

    # =============================================================== DOC003 question answering
    def passages(self, f: dict, question: str, k: int = 6) -> list[dict]:
        rows = self.db.query("SELECT ordinal, start_char, end_char, section, page, text FROM doc_chunks WHERE file_id=? ORDER BY ordinal", [f["id"]])
        if not rows:
            return []
        bm = BM25([r["text"] for r in rows])
        out = []
        for i, sc in bm.search(question, limit=k):
            r = rows[i]
            out.append({"n": len(out) + 1, "score": round(sc, 3), "start": r["start_char"], "end": r["end_char"], "section": r["section"], "page": r["page"], "text": r["text"], "file_id": f["id"], "title": f["title"]})
        return out

    def answer_from(self, p: Principal, question: str, passages: list[dict], *, classification: str, history: str = "", language: str | None = None) -> dict:
        """Core grounded-answer routine shared by Q&A, chat and multi-document reasoning."""
        if not passages:
            return {"answerable": False, "answer": "The document does not contain information that answers this question.", "citations": [], "grounded": True}
        ctx = "\n\n".join(f"[{x['n']}] ({x.get('title', '')}{', ' + x['section'] if x.get('section') else ''}{', page ' + str(x['page']) if x.get('page') else ''})\n{x['text']}" for x in passages)
        by_n = {x["n"]: x for x in passages}

        def validate(d):
            issues = []
            if d.get("answerable") and not d.get("citations"):
                issues.append("an answerable response must cite at least one passage")
            for c in d.get("citations", []):
                if c["passage"] not in by_n:
                    issues.append(f"citation [{c['passage']}] does not exist")
                elif c.get("quote") and not find_quote(by_n[c["passage"]]["text"], c["quote"]):
                    issues.append(f"quote for [{c['passage']}] is not verbatim from that passage")
            return issues
        res = self.llm.structured(p, "doc-qa", ("Conversation so far:\n" + history + "\n\n" if history else "") + f"QUESTION: {question}\nAnswer only from the PASSAGES. If they do not contain the answer set answerable=false. Cite passage numbers; 'quote' must be an exact excerpt.",
                                  ANSWER_SCHEMA, context="PASSAGES:\n" + ctx, classification=classification, max_tokens=700, validators=[validate], language=language, soft=True)
        d = res.data if isinstance(res.data, dict) else {}
        bad = validate(d) if d else ["no answer"]
        cites = []
        for c in d.get("citations", []):
            if c.get("passage") in by_n:
                x = by_n[c["passage"]]
                q = find_quote(x["text"], c.get("quote", "")) if c.get("quote") else None
                cites.append({"passage": c["passage"], "file_id": x["file_id"], "title": x.get("title"), "section": x.get("section"), "page": x.get("page"),
                              "start": x["start"] + (q[0] if q else 0), "end": x["start"] + (q[1] if q else len(x["text"])), "quote": x["text"][q[0]:q[1]] if q else None})
        if bad and not cites:
            return {"answerable": False, "answer": "I could not produce an answer that is supported by the document.", "citations": [], "grounded": False, "issues": bad, "usage": _usage(res)}
        return {"answerable": bool(d.get("answerable")) and bool(cites), "answer": d.get("answer", ""), "citations": cites, "grounded": not bad or bool(cites), "issues": bad if bad else [], "usage": _usage(res)}

    def ask(self, p: Principal, file_id: str, question: str, *, k: int = 6, language: str | None = None) -> dict:
        if not question.strip():
            raise ValidationError("question is empty")
        f = self.reader.load(p, file_id)
        ps = self.passages(f, question, k)
        ps = [x for x in ps if x["score"] > 0.3] or ([] if not ps else ps[:0])
        for i, x in enumerate(ps, 1):
            x["n"] = i
        res = self.answer_from(p, question, ps, classification=f["classification"], language=language)
        u = res.pop("usage", {})
        res.update({"file_id": file_id, "question": question, "passages_considered": len(ps)})
        self._log(p, file_id, "ask", {"question": question}, {"answerable": res["answerable"], "citations": len(res["citations"])}, u)
        return res

    # =============================================================== DOC004 comparison
    def compare(self, p: Principal, a_id: str, b_id: str, *, narrate: bool = False, a_version: int | None = None, b_version: int | None = None) -> dict:
        fa, fb = self.reader.load(p, a_id), self.reader.load(p, b_id)
        ta = self.reader.snapshot(p, a_id, a_version)["text"] if a_version else fa["text"]
        tb = self.reader.snapshot(p, b_id, b_version)["text"] if b_version else fb["text"]
        pa, pb = [x.strip() for x in re.split(r"\n\s*\n", ta) if x.strip()], [x.strip() for x in re.split(r"\n\s*\n", tb) if x.strip()]
        sm = difflib.SequenceMatcher(None, pa, pb, autojunk=False)
        changes, ref = [], 0
        for tag, i1, i2, j1, j2 in sm.get_opcodes():
            if tag == "equal":
                continue
            old, new = "\n\n".join(pa[i1:i2]), "\n\n".join(pb[j1:j2])
            kind = {"replace": "changed", "delete": "removed", "insert": "added"}[tag]
            ref += 1
            ch = {"ref": ref, "kind": kind, "old": old[:1500] or None, "new": new[:1500] or None}
            if kind == "changed":
                ch["similarity"] = round(difflib.SequenceMatcher(None, old, new).ratio(), 3)
                ch["words"] = word_diff(old, new)[:80]
                ch["figures"] = self._figure_changes(old, new)
            changes.append(ch)
        figs = [c for ch in changes for c in ch.get("figures", [])]
        sec_a = {s["title"].lower(): s for s in split_sections(ta, fa["structure"])}
        sec_b = {s["title"].lower(): s for s in split_sections(tb, fb["structure"])}
        out = {"a": {"id": a_id, "title": fa["title"], "version": a_version or fa["version"]}, "b": {"id": b_id, "title": fb["title"], "version": b_version or fb["version"]},
               "similarity": round(difflib.SequenceMatcher(None, ta, tb, autojunk=False).ratio(), 4) if len(ta) + len(tb) < 400_000 else diff_stats(ta, tb)["ratio"],
               "stats": {**diff_stats(ta, tb), "paragraphs_a": len(pa), "paragraphs_b": len(pb), "changes": len(changes)},
               "sections": {"added": sorted(sec_b[k]["title"] for k in sec_b.keys() - sec_a.keys()), "removed": sorted(sec_a[k]["title"] for k in sec_a.keys() - sec_b.keys()),
                            "changed": sorted(sec_a[k]["title"] for k in sec_a.keys() & sec_b.keys() if " ".join(sec_a[k]["text"].split()) != " ".join(sec_b[k]["text"].split()))},
               "figure_changes": figs, "changes": changes[:200], "identical": not changes}
        usage = {}
        if narrate and changes:
            listing = "\n".join(f"#{c['ref']} {c['kind']}: OLD={str(c['old'])[:300]!r} NEW={str(c['new'])[:300]!r}" for c in changes[:25])
            r = self.llm.structured(p, "compare-narrate", "Explain the material differences between version A and version B. Reference each point by its diff number (diff_ref). Do not mention figures that are not in a diff.", NARRATE_SCHEMA,
                                    context="DIFFS:\n" + listing, classification="internal", max_tokens=700, soft=True, validators=[lambda d: [f"diff_ref {m['diff_ref']} does not exist" for m in d.get("material_changes", []) if m["diff_ref"] > ref or m["diff_ref"] < 1]])
            if isinstance(r.data, dict):
                allowed = {round(x, 4) for c in changes for x in numbers_in((c["old"] or "") + " " + (c["new"] or ""))}
                bad = sorted({n for n in numbers_in(r.data.get("summary", "")) if round(n, 4) not in allowed and n > 5})
                out["narrative"] = {**r.data, "unsupported_figures": bad, "model": r.model}
            usage = _usage(r)
        self._log(p, a_id, "compare", {"with": b_id, "a_version": a_version, "b_version": b_version}, {"changes": len(changes), "similarity": out["similarity"]}, usage)
        return out

    @staticmethod
    def _figure_changes(old: str, new: str) -> list[dict]:
        out = []
        on, nn = [m.group(0) for m in PROTECT.finditer(old)], [m.group(0) for m in PROTECT.finditer(new)]
        for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, on, nn, autojunk=False).get_opcodes():
            if tag == "replace":
                for a, b in zip(on[i1:i2], nn[j1:j2]):
                    out.append({"from": a, "to": b, "kind": "changed"})
            elif tag == "delete":
                out += [{"from": a, "to": None, "kind": "removed"} for a in on[i1:i2]]
            elif tag == "insert":
                out += [{"from": None, "to": b, "kind": "added"} for b in nn[j1:j2]]
        return out

    # =============================================================== DOC005 translation
    @staticmethod
    def protect(text: str) -> tuple[str, dict[str, str]]:
        mapping: dict[str, str] = {}

        def sub(m):
            key = f"⟦{len(mapping) + 1}⟧"
            mapping[key] = m.group(0)
            return key
        return PROTECT.sub(sub, text), mapping

    def translate_text(self, p: Principal, text: str, target: str, *, source: str | None, classification: str) -> tuple[str, dict]:
        protected, mapping = self.protect(text)
        chunks = chunk_text(protected, 2500) or [protected]
        outs, results, problems = [], [], []
        for ch in chunks:
            keys = re.findall(r"⟦\d+⟧", ch)
            r = self.llm.structured(p, "translate", f"Translate to {target}{' from ' + source if source else ''}. Keep every ⟦n⟧ token exactly as it is. Keep formatting and line breaks.", TRANSLATE_SCHEMA, context="TEXT:\n" + ch,
                                    classification=classification, max_tokens=min(3500, 400 + len(ch)), temperature=0.1, soft=True,
                                    validators=[lambda d, keys=keys: [f"token {k} is missing" for k in keys if k not in d.get("translation", "")]])
            results.append(r)
            t = r.data.get("translation", "") if isinstance(r.data, dict) else ""
            if not t:
                problems.append("empty translation for a chunk"); t = ch
            lost = [k for k in keys if k not in t]
            if lost:
                problems.append(f"lost placeholders {lost}: original text kept for those values")
                t += "\n" + " ".join(lost)
            outs.append(t)
        out = "\n".join(outs)
        for k, v in mapping.items():
            out = out.replace(k, v)
        out = re.sub(r"⟦\d+⟧", "", out)
        orig_nums, new_nums = Counter(round(x, 4) for x in numbers_in(text)), Counter(round(x, 4) for x in numbers_in(out))
        missing = sorted(n for n in orig_nums if new_nums[n] < orig_nums[n])
        return out, {"protected_values": len(mapping), "numbers_missing": missing[:10], "problems": problems, "usage": _usage(*results), "numbers_preserved": not missing}

    def translate(self, p: Principal, file_id: str, target: str, *, source: str | None = None, save: bool = False, refresh: bool = False) -> dict:
        from ..chat.intent import LANG_NAMES
        if target not in LANG_NAMES:
            raise ValidationError("unsupported target language", detail={"supported": sorted(LANG_NAMES)})
        f = self.reader.load(p, file_id)
        src = source or f["language"] or "en"
        if src == target:
            raise ValidationError("document is already in the target language")
        params = {"target": target, "source": src}
        if not refresh and (c := self.cache.get(file_id, "translation", params, f["text_sha"])) and not save:
            return c
        out_text, meta = self.translate_text(p, f["text"], LANG_NAMES[target], source=LANG_NAMES.get(src, src), classification=f["classification"])
        res = {"file_id": file_id, "source": src, "target": target, "translation": out_text, "length_ratio": round(len(out_text) / max(1, len(f["text"])), 2), **{k: v for k, v in meta.items() if k != "usage"}, "model": meta["usage"]["model"]}
        self.cache.put(p.tenant_id, file_id, "translation", params, res, text_sha=f["text_sha"], model=meta["usage"]["model"], user=p.user_id)
        if save:
            doc = self.reader.from_text(p, f"{f['title']} ({target})", out_text, classification=f["classification"], origin="translation", metadata={"translated_from": file_id, "target": target})
            res["saved_as"] = doc["id"]
        self._log(p, file_id, "translate", params, {"chars": len(out_text), "numbers_preserved": meta["numbers_preserved"], "problems": len(meta["problems"])}, meta["usage"])
        return res

    # =============================================================== DOC006 rewriting
    def rewrite(self, p: Principal, *, text: str | None = None, file_id: str | None = None, section: str | None = None, mode: str = "proofread", ratio: int = 60, audience: str | None = None,
                language: str | None = None) -> dict:
        if mode not in REWRITE_MODES:
            raise ValidationError("mode must be one of " + ", ".join(REWRITE_MODES))
        cls = "internal"
        if file_id:
            f = self.reader.load(p, file_id)
            cls = f["classification"]
            text = f["text"] if not section else next((s["text"] for s in split_sections(f["text"], f["structure"]) if section.lower() in s["title"].lower()), None)
            if text is None:
                raise NotFound(f"section '{section}' not found")
        if not text or not text.strip():
            raise ValidationError("provide text or a document")
        if len(text) > 12000:
            raise ValidationError("rewrite at most 12,000 characters at a time (name a section)")
        instruction = REWRITE_MODES[mode].format(ratio=ratio) + (f" Audience: {audience}." if audience else "") + " Do not add facts. Keep every number, name, date and amount exactly."
        guard = PROTECT.findall(text)
        crit = sorted({g for g in guard if re.search(r"\d", g)})

        def validate(d):
            lost = [c for c in crit if c not in d.get("rewritten", "") and c.replace(",", "") not in d.get("rewritten", "").replace(",", "")]
            return [f"the figures {lost[:6]} were lost or changed; keep them exactly"] if lost and mode != "bullets" else []
        r = self.llm.structured(p, "rewrite", instruction, REWRITE_SCHEMA, context="TEXT:\n" + text, classification=cls, max_tokens=min(3000, 300 + len(text)), temperature=0.3, validators=[validate],
                                language=language, soft=True)
        d = r.data if isinstance(r.data, dict) else {}
        if not d.get("rewritten"):
            raise ValidationError("the model did not return a rewrite")
        new = d["rewritten"]
        lost = [c for c in crit if c not in new and c.replace(",", "") not in new.replace(",", "")]
        names_before, names_after = set(re.findall(r"\b[A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})*\b", text)), set(re.findall(r"\b[A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})*\b", new))
        res = {"mode": mode, "original": text if len(text) < 4000 else None, "rewritten": new, "notes": d.get("notes", []), "changes": word_diff(text, new)[:400], "stats": {**diff_stats(text, new), "words_before": len(words(text)), "words_after": len(words(new))},
               "preservation": {"figures_checked": len(crit), "figures_lost": lost, "names_dropped": sorted(names_before - names_after)[:10], "ok": not lost},
               "readability": {"before": readability(text), "after": readability(new)}, "model": r.model}
        self._log(p, file_id, "rewrite", {"mode": mode, "section": section}, {"ok": res["preservation"]["ok"], "words_after": res["stats"]["words_after"]}, _usage(r)) if file_id else None
        return res
