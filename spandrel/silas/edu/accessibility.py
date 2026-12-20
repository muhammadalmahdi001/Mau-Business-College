"""EDU034 Academic Accessibility Assistance.

Adaptations a learner or trainer can apply to any academic text:
  * ``plain``         - plain-language rewrite to a target reading grade (model, with readability and fact-preservation checks via EDU018)
  * ``dyslexia``      - deterministic re-layout: short paragraphs and lines, list conversion, hard-word flags, plus display recommendations
  * ``screen_reader`` - deterministic linearisation: tables read as sentences, abbreviations/currency/percentages spoken in full, decorative symbols removed
  * ``speech``        - SSML script for text-to-speech engines (well-formed XML, number/abbreviation handling, pauses at headings), chunked per request
  * ``chunked``       - short reading chunks with a verified comprehension question each (model; answers must be supported by the chunk)
  * ``alt_text``      - image description via a vision-capable model (fails clearly when none is configured); always flagged for human review
Learner accessibility preferences are stored with their EDU preferences so other features can apply them.
"""
from __future__ import annotations
import re
import xml.dom.minidom
from xml.sax.saxutils import escape

from ..core.security import Principal
from ..core.util import jdumps
from ..errors import NoModelAvailable, ValidationError
from .common import EduLLM, readability, sentences, stems, syllables, words
from .explain import ExplainService

NEEDS = ("plain", "dyslexia", "screen_reader", "chunked", "speech")
ABBREV = {"KES": "Kenya shillings", "Ksh": "Kenya shillings", "USD": "US dollars", "VAT": "value added tax", "GDP": "gross domestic product", "KRA": "Kenya Revenue Authority", "SACCO": "savings and credit cooperative",
          "SME": "small and medium enterprise", "MSME": "micro, small and medium enterprise", "ICT": "information and communication technology", "HR": "human resources", "CPA": "Certified Public Accountant",
          "ROI": "return on investment", "NPV": "net present value", "IRR": "internal rate of return", "ROE": "return on equity", "ROA": "return on assets", "e.g.": "for example", "i.e.": "that is", "etc.": "and so on", "vs.": "versus", "approx.": "approximately"}
CHUNK_SCHEMA = {"type": "object", "required": ["question", "answer"], "properties": {"question": {"type": "string", "minLength": 8}, "answer": {"type": "string", "minLength": 2}, "type": {"type": "string"}}}
ALT_SCHEMA = {"type": "object", "required": ["alt", "long_description"], "properties": {"alt": {"type": "string", "minLength": 5, "maxLength": 160}, "long_description": {"type": "string", "minLength": 20, "maxLength": 1200}, "contains_text": {"type": "string"},
                                                                                         "image_kind": {"type": "string", "enum": ["chart", "diagram", "photo", "table", "screenshot", "other"]}}}
DISPLAY = {"dyslexia": {"font_family": "OpenDyslexic, Verdana, Arial, sans-serif", "font_size_pt": 14, "line_height": 1.7, "letter_spacing_em": 0.12, "word_spacing_em": 0.16, "background": "#FAF3E0", "text": "#1B1B1B", "align": "left", "max_line_chars": 60,
                         "avoid": ["justified text", "italics for emphasis", "underlining", "long all-caps passages"]},
           "low_vision": {"font_size_pt": 18, "line_height": 1.6, "contrast_ratio_min": 7.0, "background": "#000000", "text": "#FFFF00", "avoid": ["colour as the only signal", "text over images"]},
           "screen_reader": {"structure": "use real headings and list markup", "tables": "provide a header row", "images": "provide alt text", "links": "descriptive link text, not 'click here'"}}


class AccessibilityService:
    def __init__(self, app, explain: ExplainService):
        self.app, self.explain = app, explain
        self.llm = EduLLM(app)

    # ------------------------------------------------------------------ preferences
    def set_preferences(self, p: Principal, *, needs: list[str], language: str | None = None, target_grade: float | None = None) -> dict:
        bad = [n for n in needs if n not in NEEDS]
        if bad:
            raise ValidationError("unknown needs " + ", ".join(bad) + "; choose from " + ", ".join(NEEDS))
        u = self.app.users.get(p.user_id)
        prefs = dict(u["preferences"] or {})
        edu = dict(prefs.get("edu") or {})
        edu["accessibility"] = {"needs": needs, "target_grade": target_grade}
        if language:
            edu["language"] = language
        prefs["edu"] = edu
        self.app.db.update("users", {"preferences": jdumps(prefs)}, "id=?", [p.user_id])
        return edu["accessibility"]

    def get_preferences(self, p: Principal) -> dict:
        prefs = (self.app.users.get(p.user_id)["preferences"] or {}).get("edu", {}) or {}
        needs = (prefs.get("accessibility") or {}).get("needs", [])
        return {"needs": needs, "target_grade": (prefs.get("accessibility") or {}).get("target_grade"), "display_recommendations": {k: v for k, v in DISPLAY.items() if k in needs or (k == "dyslexia" and "dyslexia" in needs)}}

    # ------------------------------------------------------------------ deterministic adaptations
    def dyslexia(self, text: str, *, max_line: int = 60) -> dict:
        if not text.strip():
            raise ValidationError("text required")
        paras = [x.strip() for x in re.split(r"\n{2,}", text) if x.strip()]
        out, hard = [], {}
        for para in paras:
            if re.match(r"^\s*(#|\*\*[^*]+\*\*\s*$)", para):
                out.append(re.sub(r"^#+\s*", "", para).upper() if len(para) < 60 else para)
                continue
            sents = sentences(para)
            # a run of 3+ short items joined by commas/semicolons after a colon becomes a list
            m = re.match(r"^(.{5,120}?):\s*(.+;\s*.+;?.*)$", para, re.S)
            if m:
                out.append(m.group(1) + ":")
                out += ["\u2022 " + x.strip(" .;") for x in re.split(r";\s*", m.group(2)) if x.strip()]
                continue
            for i in range(0, len(sents), 3):               # at most 3 sentences per paragraph
                out.append(self._wrap(" ".join(sents[i:i + 3]), max_line))
        for w in words(text):
            lw = w.lower()
            if len(lw) >= 9 and syllables(lw) >= 4:
                hard.setdefault(lw, 0)
                hard[lw] += 1
        rd_before, rd_after = readability(text), readability("\n\n".join(out))
        return {"text": "\n\n".join(out), "hard_words": sorted(hard, key=lambda w: -hard[w])[:15], "paragraphs_before": len(paras), "paragraphs_after": len(out),
                "readability_before": rd_before, "readability_after": rd_after, "display": DISPLAY["dyslexia"], "note": "layout changes only: wording is unchanged"}

    @staticmethod
    def _wrap(text: str, width: int) -> str:
        lines, cur = [], ""
        for w in text.split():
            if len(cur) + len(w) + 1 > width and cur:
                lines.append(cur)
                cur = w
            else:
                cur = (cur + " " + w).strip()
        if cur:
            lines.append(cur)
        return "\n".join(lines)

    def screen_reader(self, text: str) -> dict:
        if not text.strip():
            raise ValidationError("text required")
        warnings, out = [], []
        lines = text.splitlines()
        i, table_n = 0, 0
        while i < len(lines):
            ln = lines[i]
            if "|" in ln and i + 1 < len(lines) and re.match(r"^\s*\|?\s*:?-{2,}", lines[i + 1]):
                header = [c.strip() for c in ln.strip().strip("|").split("|")]
                rows = []
                i += 2
                while i < len(lines) and "|" in lines[i]:
                    rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                    i += 1
                table_n += 1
                out.append(f"Table {table_n} with {len(rows)} rows and {len(header)} columns: {', '.join(header)}.")
                for r_i, r in enumerate(rows, 1):
                    out.append(f"Row {r_i}: " + "; ".join(f"{h}: {c}" for h, c in zip(header, r)) + ".")
                out.append("End of table.")
                continue
            h = re.match(r"^(#{1,6})\s+(.*)", ln)
            if h:
                out.append(f"Heading level {len(h.group(1))}: {h.group(2).strip()}.")
            elif re.match(r"^\s*([-*\u2022]|\d+[.)])\s+", ln):
                j = i
                items = []
                while j < len(lines) and re.match(r"^\s*([-*\u2022]|\d+[.)])\s+", lines[j]):
                    items.append(re.sub(r"^\s*([-*\u2022]|\d+[.)])\s+", "", lines[j]).strip())
                    j += 1
                out.append(f"List of {len(items)} items.")
                out += [f"Item {k}: {it}" for k, it in enumerate(items, 1)]
                out.append("End of list.")
                i = j
                continue
            elif ln.strip():
                out.append(ln.strip())
            i += 1
        t = "\n".join(out)
        t = re.sub(r"[*_`~]{1,3}", "", t)
        t = re.sub(r"[\u2192\u2190\u2191\u2193\u2022\u25CF\u25A0\u2605\u2713\u2714]", "", t)
        t = re.sub(r"(KES|Ksh\.?)\s?(\d[\d,]*(?:\.\d+)?)", lambda m: f"{m.group(2)} Kenya shillings", t)
        t = re.sub(r"\$\s?(\d[\d,]*(?:\.\d+)?)", lambda m: f"{m.group(1)} dollars", t)
        t = re.sub(r"(\d+(?:\.\d+)?)\s?%", r"\1 percent", t)
        for ab, full in ABBREV.items():
            t = re.sub(rf"(?<![\w.]){re.escape(ab)}(?![\w])", f"{full}", t) if ab.isupper() or ab.endswith(".") else t
        if re.search(r"!\[[^\]]*\]\([^)]*\)", t) or re.search(r"<img", t, re.I):
            warnings.append("images found: add alt text (use the alt_text adaptation)")
        t = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1 (link)", t)
        if re.search(r"(?i)\b(click here|read more)\b", text):
            warnings.append("non-descriptive link text ('click here'/'read more') detected")
        return {"text": t, "tables_linearised": table_n, "warnings": warnings, "display": DISPLAY["screen_reader"]}

    def speech(self, text: str, *, lang: str = "en-GB", chunk_chars: int = 1500) -> dict:
        if not text.strip():
            raise ValidationError("text required")
        if not re.fullmatch(r"[a-z]{2,3}(-[A-Z]{2})?", lang):
            raise ValidationError("lang must look like en-GB or sw-KE")
        lin = self.screen_reader(text)["text"]
        segs: list[tuple[str, str]] = []                       # (kind, escaped ssml fragment); sentences are split individually so no chunk can exceed the limit
        for b in (x.strip() for x in re.split(r"\n+", lin) if x.strip()):
            body = escape(b)
            body = re.sub(r"(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(?![\w.])", lambda m: f'<say-as interpret-as="cardinal">{m.group(1).replace(",", "")}</say-as>', body)
            if b.startswith("Heading level"):
                segs.append(("h", f"<s>{body}</s>"))
            else:
                segs += [("s", f"<s>{x}</s>") for x in re.split(r"(?<=[.!?])\s+", body) if x]
                segs.append(("end", ""))
        parts: list[list[tuple[str, str]]] = [[]]
        size = 0
        for kind, frag in segs:
            if size + len(frag) > chunk_chars and parts[-1] and kind != "end":
                parts.append([])
                size = 0
            parts[-1].append((kind, frag))
            size += len(frag)

        def render(part):
            out, cur = [], []
            for kind, frag in part:
                if kind == "s":
                    cur.append(frag)
                    continue
                if cur:
                    out.append("<p>" + "".join(cur) + "</p>")
                    cur = []
                if kind == "h":
                    out.append(f'<p>{frag}<break time="700ms"/></p>')
            if cur:
                out.append("<p>" + "".join(cur) + "</p>")
            return "".join(out)
        docs = [f'<speak version="1.1" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="{lang}">' + render(part) + "</speak>" for part in parts if part]
        for d in docs:
            xml.dom.minidom.parseString(d)                                  # raises if not well-formed
        return {"lang": lang, "chunks": len(docs), "ssml": docs, "characters": sum(len(d) for d in docs), "note": "pass each chunk to your text-to-speech engine; audio synthesis is not performed here"}

    # ------------------------------------------------------------------ model-assisted adaptations
    def plain(self, p: Principal, text: str, *, target_grade: float = 7.0, keep_terms: list[str] | None = None, language: str | None = None) -> dict:
        r = self.explain.simplify(p, text, target_grade=target_grade, keep_terms=keep_terms, language=language)
        return {**r, "adaptation": "plain"}

    def chunked(self, p: Principal, text: str, *, words_per_chunk: int = 120, max_chunks: int = 8, language: str | None = None) -> dict:
        ws = text.split()
        if len(ws) < 40:
            raise ValidationError("text too short to chunk (40 words minimum)")
        sents = sentences(text)
        chunks, cur = [], []
        for s in sents:
            cur.append(s)
            if sum(len(x.split()) for x in cur) >= words_per_chunk:
                chunks.append(" ".join(cur))
                cur = []
        if cur:
            if chunks and sum(len(x.split()) for x in cur) < words_per_chunk // 3:
                chunks[-1] += " " + " ".join(cur)
            else:
                chunks.append(" ".join(cur))
        out = []
        for i, ch in enumerate(chunks[:max_chunks], 1):
            cs = set(stems(ch))

            def validate(d, cs=cs):
                a = set(stems(d["answer"]))
                return [] if not a or len(a & cs) / len(a) >= 0.5 else ["the answer must be found in the passage"]
            res = self.llm.structured(p, "chunk_question", f"Passage:\n{ch}\n\nWrite ONE short comprehension question that can be answered from this passage alone, and its answer (copy wording from the passage).", CHUNK_SCHEMA,
                                      temperature=0.2, max_tokens=250, validators=[validate], language=language, soft=True)
            q = res.data if isinstance(res.data, dict) and res.data.get("question") and not res.warnings else None   # warnings non-empty => failed the support check
            out.append({"n": i, "text": ch, "words": len(ch.split()), "readability": readability(ch), "question": q["question"] if q else None, "answer": q["answer"] if q else None, "question_verified": bool(q)})
        return {"chunks": out, "total_chunks": len(chunks), "truncated": len(chunks) > max_chunks}

    def alt_text(self, p: Principal, image_b64: str, *, context: str = "", language: str | None = None) -> dict:
        if not image_b64 or len(image_b64) < 100:
            raise ValidationError("image_b64 required")
        if len(image_b64) > 8_000_000:
            raise ValidationError("image too large (6 MB maximum)")
        caps = self.app.model_registry.list_models(p.tenant_id, enabled_only=True, capability="vision")
        if not caps:
            raise NoModelAvailable("no vision-capable model is configured; install one (e.g. a Hugging Face vision-language model) to generate alt text")
        res = self.llm.structured(p, "alt_text", "Describe this image for a learner who cannot see it. `alt`: one concise sentence (under 125 characters). `long_description`: what a sighted learner would take from it, including any numbers, axes or labels. "
                                  "Quote any visible text in `contains_text`. Do not guess facts that are not visible." + (f"\nContext: {context}" if context else ""), ALT_SCHEMA, images=[image_b64], temperature=0.1, max_tokens=600, language=language)
        d = res.data
        return {"alt": d["alt"], "long_description": d["long_description"], "contains_text": d.get("contains_text"), "image_kind": d.get("image_kind"), "needs_human_review": True,
                "review_note": "AI-generated descriptions can be wrong; a trainer should check them before publishing", "model": res.model}

    def adapt(self, p: Principal, text: str, needs: list[str], *, target_grade: float = 7.0) -> dict:
        bad = [n for n in needs if n not in NEEDS]
        if bad or not needs:
            raise ValidationError("choose needs from " + ", ".join(NEEDS))
        current, applied, extras = text, [], {}
        if "plain" in needs:
            r = self.plain(p, current, target_grade=target_grade)
            current = r["simplified"]
            applied.append("plain")
            extras["plain"] = {"grade_reduction": r["grade_reduction"], "facts_preserved": r["facts_preserved"]}
        if "screen_reader" in needs:
            current = self.screen_reader(current)["text"]
            applied.append("screen_reader")
        if "dyslexia" in needs:
            r = self.dyslexia(current)
            current = r["text"]
            applied.append("dyslexia")
            extras["dyslexia"] = {"hard_words": r["hard_words"], "display": r["display"]}
        out = {"text": current, "applied": applied, "details": extras}
        if "speech" in needs:
            out["speech"] = self.speech(text if "screen_reader" not in applied else current)
            applied.append("speech")
        if "chunked" in needs:
            out["chunked"] = self.chunked(p, text)
            applied.append("chunked")
        return out
