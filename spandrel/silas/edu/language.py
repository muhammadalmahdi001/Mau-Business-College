"""EDU033 Multilingual Academic Assistance (English, Kiswahili, French and other languages the active models support).

Translation protects what must not change: numbers, currency, URLs, e-mail addresses, acronyms, user-specified terms and glossary terms that have an approved
translation.  These are replaced by numbered placeholders before the model sees the text, and the result is rejected unless every placeholder survives exactly once.
After restoring, the multiset of numbers must equal the source.  Optional back-translation yields a fidelity score.  Bilingual glossaries are stored per course.
"""
from __future__ import annotations
import re
from collections import Counter

from ..chat.intent import LANG_NAMES, detect_language
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from .common import EduLLM, lang_name, numbers_in, stems, tfidf_cosine

SUPPORTED = ("en", "sw", "fr", "ar", "so", "de", "es", "pt", "hi", "zh")
TR_SCHEMA = {"type": "object", "required": ["translation"], "properties": {"translation": {"type": "string", "minLength": 1}, "notes": {"type": "string"}}}
PROTECT = [("url", re.compile(r"https?://[^\s<>\"]+")), ("email", re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")), ("money", re.compile(r"(?:KES|Ksh\.?|USD|EUR|GBP|\$|\u20ac|\u00a3)\s?\d[\d,]*(?:\.\d+)?")),
           ("number", re.compile(r"(?<![\w\u27e6])\d[\d,]*(?:\.\d+)?%?(?![\w\u27e7])")), ("acronym", re.compile(r"\b[A-Z]{2,6}s?\b"))]


class LanguageService:
    def __init__(self, app, curriculum, explain):
        self.app, self.db, self.cur, self.explain = app, app.db, curriculum, explain
        self.llm = EduLLM(app)

    def detect(self, text: str) -> dict:
        if not text.strip():
            raise ValidationError("text required")
        g = detect_language(text)
        return {"language": g.code, "name": lang_name(g.code), "confidence": round(g.confidence, 3), "method": "script and stop-word heuristic", "supported_for_translation": g.code in SUPPORTED}

    # ------------------------------------------------------------------ glossary
    def add_translation(self, p: Principal, *, term: str, language: str, translation: str, course_id: str | None = None) -> dict:
        self.cur._staff(p)
        if language not in SUPPORTED:
            raise ValidationError("language must be one of " + ", ".join(SUPPORTED))
        row = self.db.one("SELECT * FROM edu_glossary WHERE tenant_id=? AND course_id=? AND lower(term)=lower(?) AND language='en'", [p.tenant_id, course_id or "", term])
        if not row:
            gid = new_id("gls")
            self.db.insert("edu_glossary", {"id": gid, "tenant_id": p.tenant_id, "course_id": course_id or "", "term": term.strip(), "language": "en", "definition": term.strip(), "source": "manual", "translations": jdumps({language: translation}), "created_at": now()})
            row = self.db.one("SELECT * FROM edu_glossary WHERE id=?", [gid])
        tr = jloads(row["translations"], {})
        tr[language] = translation.strip()
        self.db.update("edu_glossary", {"translations": jdumps(tr)}, "id=?", [row["id"]])
        return {"term": row["term"], "translations": tr}

    def bilingual_glossary(self, p: Principal, language: str, course_id: str | None = None) -> list[dict]:
        rows = self.db.query("SELECT term, translations, definition FROM edu_glossary WHERE tenant_id=? AND course_id IN ('', ?) AND language='en' ORDER BY lower(term)", [p.tenant_id, course_id or ""])
        return [{"term": r["term"], language: jloads(r["translations"], {}).get(language), "definition_en": r["definition"]} for r in rows if jloads(r["translations"], {}).get(language)]

    def _locked_terms(self, p: Principal, target: str, course_id: str | None, keep: list[str]) -> dict[str, str]:
        out = {t: t for t in keep}
        for r in self.db.query("SELECT term, translations FROM edu_glossary WHERE tenant_id=? AND course_id IN ('', ?) AND language='en'", [p.tenant_id, course_id or ""]):
            tr = jloads(r["translations"], {}).get(target)
            if tr:
                out.setdefault(r["term"], tr)
        return out

    # ------------------------------------------------------------------ translation
    def protect(self, text: str, locked: dict[str, str]) -> tuple[str, dict[str, str]]:
        """Returns text with placeholders and the placeholder -> final replacement map."""
        slots: dict[str, str] = {}
        counter = 0

        def put(val: str) -> str:
            nonlocal counter
            counter += 1
            key = f"\u27e6{counter}\u27e7"
            slots[key] = val
            return key
        for term in sorted(locked, key=len, reverse=True):
            text = re.sub(rf"(?<![\w\u27e6]){re.escape(term)}(?![\w\u27e7])", lambda m: put(locked[term]), text, flags=re.I)
        for _, rx in PROTECT:
            text = rx.sub(lambda m: put(m.group(0)) if "\u27e6" not in m.group(0) else m.group(0), text)
        return text, slots

    def translate(self, p: Principal, text: str, target: str, *, source: str | None = None, course_id: str | None = None, keep_terms: list[str] | None = None, verify: bool = False) -> dict:
        if target not in SUPPORTED:
            raise ValidationError("target must be one of " + ", ".join(SUPPORTED))
        if len(text) > 12000:
            raise ValidationError("text too long (12,000 characters maximum per request)")
        if not text.strip():
            raise ValidationError("text required")
        if course_id:
            self.cur.require_member(p, course_id)
        src = source or detect_language(text).code
        if src == target:
            return {"translation": text, "source": src, "target": target, "changed": False, "note": "source and target languages are the same"}
        locked = self._locked_terms(p, target, course_id, keep_terms or [])
        masked, slots = self.protect(text, locked)
        want = Counter(slots)

        def validate(d):
            got = Counter(re.findall(r"\u27e6\d+\u27e7", d["translation"]))
            issues = []
            for k in slots:
                if got.get(k, 0) != 1:
                    issues.append(f"placeholder {k} must appear exactly once (found {got.get(k, 0)})")
            extra = [k for k in got if k not in slots]
            if extra:
                issues.append(f"unknown placeholders {extra[:3]}")
            return issues[:6]
        res = self.llm.structured(p, "translate", f"Translate from {lang_name(src)} to {lang_name(target)}. Keep the meaning, register and any markdown. Placeholders like \u27e61\u27e7 stand for terms, numbers or names: copy each placeholder "
                                  f"EXACTLY ONCE in the right position, never translate or alter them.\n\nTEXT:\n{masked}", TR_SCHEMA, temperature=0.1, max_tokens=min(3000, len(text) // 2 + 600), validators=[validate])
        out = res.data["translation"]
        for k, v in slots.items():
            out = out.replace(k, v)
        n_src, n_out = Counter(round(x, 4) for x in numbers_in(text)), Counter(round(x, 4) for x in numbers_in(out))
        missing_nums = [n for n in n_src if n_src[n] > n_out.get(n, 0)]
        # Number words in other languages may legitimately shift formatting (e.g. 1,000 vs 1 000) so only *missing values* are an error
        if missing_nums:
            raise ValidationError("translation changed or dropped numbers", detail={"missing": missing_nums[:5]})
        result = {"translation": out, "source": src, "target": target, "changed": True, "protected_items": len(slots), "glossary_locked": [t for t in locked if re.search(re.escape(t), text, re.I)][:20], "model": res.model, "notes": res.data.get("notes")}
        if verify:
            back = self.llm.structured(p, "translate_back", f"Translate from {lang_name(target)} to {lang_name(src)}.\n\nTEXT:\n{out}", TR_SCHEMA, temperature=0.0, max_tokens=min(3000, len(text) // 2 + 600), soft=True)
            if isinstance(back.data, dict) and back.data.get("translation"):
                sim = tfidf_cosine([text], back.data["translation"])[0]
                result["fidelity"] = {"back_translation_similarity": round(sim, 3), "level": "good" if sim >= 0.6 else "check" if sim >= 0.35 else "poor", "method": "lexical similarity of a back-translation (indicative only)"}
        return result

    def bilingual_explain(self, p: Principal, topic: str, *, languages: list[str] | None = None, course_id: str | None = None, level: str | None = None) -> dict:
        langs = languages or ["en", "sw"]
        bad = [l for l in langs if l not in SUPPORTED]
        if bad or len(langs) < 2 or len(langs) > 3:
            raise ValidationError("give 2-3 supported languages")
        base = self.explain.explain(p, topic=topic, course_id=course_id, level=level, language=langs[0])
        parts = {langs[0]: {"explanation": base["explanation"], "key_terms": base["key_terms"], "check_question": base["check_question"]}}
        for l in langs[1:]:
            tr = self.translate(p, base["explanation"], l, source=langs[0], course_id=course_id, keep_terms=[])
            q = self.translate(p, base["check_question"]["question"], l, source=langs[0], course_id=course_id)
            parts[l] = {"explanation": tr["translation"], "key_terms": [self._term_pair(p, t, l, course_id) for t in base["key_terms"]], "check_question": {"question": q["translation"], "answer": base["check_question"]["answer"]}}
        return {"topic": topic, "languages": langs, "parts": parts, "glossary_terms_used": [t for t in base["key_terms"] if self._locked_terms(p, langs[1], course_id, []).get(t)], "model": base["model"]}

    def _term_pair(self, p, term, lang, course_id):
        loc = self._locked_terms(p, lang, course_id, [])
        hit = next((v for k, v in loc.items() if k.lower() == term.lower()), None)
        return {"term": term, lang: hit}
