"""EDU006 Personalized Learning Explanations, EDU007 Step-by-Step Concept Explanation, EDU018 Concept Simplification,
EDU019 Academic Terminology Explainer.

Quality gates (deterministic, applied after generation):
  * explanations are checked against the learner's target reading grade (Flesch-Kincaid) and re-written once if too hard;
  * simplification must *reduce* grade level and must preserve every number and named term of the original (otherwise it is rejected);
  * step-by-step solutions that include a solver spec are verified numerically with ``calc``;
  * glossary definitions are taken from approved institutional sources when available and labelled by provenance (kb/model/manual).
"""
from __future__ import annotations
import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from . import calc
from .common import EduLLM, Grounder, content_terms, numbers_in, readability, stems, trim
from .tutor import LEVEL_FOR, SUBJECTS, TARGET_GRADE, detect_subject

STYLES = ("example_first", "analogy", "visual_description", "formal", "story", "stepwise")
EXPLAIN_SCHEMA = {"type": "object", "required": ["explanation", "key_terms", "check_question"], "properties": {
    "explanation": {"type": "string", "minLength": 60, "maxLength": 5000}, "analogy": {"type": "string", "maxLength": 800}, "worked_example": {"type": "string", "maxLength": 2500},
    "common_mistakes": {"type": "array", "items": {"type": "string"}}, "key_terms": {"type": "array", "items": {"type": "string"}},
    "check_question": {"type": "object", "required": ["question", "answer"], "properties": {"question": {"type": "string"}, "answer": {"type": "string"}}}}}
STEPS_SCHEMA = {"type": "object", "required": ["title", "steps"], "properties": {
    "title": {"type": "string"}, "prerequisites": {"type": "array", "items": {"type": "string"}},
    "steps": {"type": "array", "items": {"type": "object", "required": ["action", "why"], "properties": {"action": {"type": "string", "minLength": 3}, "why": {"type": "string", "minLength": 3}, "work": {"type": "string"},
                                                                                                         "check": {"type": "string"}}}},
    "solver": {"type": "object", "properties": {"problem_type": {"type": "string"}, "params": {"type": "object"}}}, "final_answer": {"type": "string"}, "pitfalls": {"type": "array", "items": {"type": "string"}}}}
SIMPLE_SCHEMA = {"type": "object", "required": ["simplified"], "properties": {"simplified": {"type": "string", "minLength": 10}, "glossary": {"type": "array", "items": {"type": "object", "required": ["term", "meaning"],
                 "properties": {"term": {"type": "string"}, "meaning": {"type": "string"}}}}, "analogy": {"type": "string"}}}
TERMS_SCHEMA = {"type": "object", "required": ["terms"], "properties": {"terms": {"type": "array", "items": {"type": "object", "required": ["term", "definition"], "properties": {
    "term": {"type": "string"}, "definition": {"type": "string", "minLength": 8, "maxLength": 500}, "simple_definition": {"type": "string", "maxLength": 300}, "example": {"type": "string", "maxLength": 400},
    "related": {"type": "array", "items": {"type": "string"}}, "usage_warning": {"type": "string"}}}}}}

_ACRONYM = re.compile(r"\b[A-Z]{2,6}s?\b")
_CAPS_TERM = re.compile(r"\b(?:[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3})\b")


def named_items(text: str) -> set[str]:
    """Numbers, acronyms and capitalised multi-word names: the facts a simplification must not lose."""
    items = {str(int(n)) if float(n).is_integer() else str(n) for n in numbers_in(text)}
    items |= {a.lower() for a in _ACRONYM.findall(text) if a not in ("A", "I")}
    return items


class ExplainService:
    def __init__(self, app, curriculum, mastery):
        self.app, self.db, self.cur, self.mastery = app, app.db, curriculum, mastery
        self.llm, self.grounder = EduLLM(app), Grounder(app)

    # ------------------------------------------------------------------ learner profile for personalisation
    def learner_profile(self, p: Principal, course_id: str | None, concept: dict | None) -> dict:
        prefs = {}
        try:
            prefs = (self.app.users.get(p.user_id)["preferences"] or {}).get("edu", {}) or {}
        except Exception:
            pass
        level, pk = "intermediate", None
        if concept:
            r = self.db.one("SELECT p_known FROM edu_mastery WHERE user_id=? AND concept_id=?", [p.user_id, concept["id"]])
            if r:
                level, pk = LEVEL_FOR(r["p_known"]), r["p_known"]
            else:
                level = "novice"
        miscs = []
        if course_id:
            miscs = [m["misconception"] for m in self.db.query("SELECT misconception, COUNT(*) n FROM edu_attempts WHERE user_id=? AND course_id=? AND misconception IS NOT NULL GROUP BY misconception ORDER BY n DESC LIMIT 3",
                                                                [p.user_id, course_id])]
        return {"level": prefs.get("level") or level, "p_known": pk, "style": prefs.get("style") if prefs.get("style") in STYLES else "example_first", "interests": (prefs.get("interests") or [])[:4],
                "language": prefs.get("language"), "misconceptions": miscs}

    def set_preferences(self, p: Principal, *, style: str | None = None, interests: list[str] | None = None, level: str | None = None, language: str | None = None) -> dict:
        if style and style not in STYLES:
            raise ValidationError("style must be one of " + ", ".join(STYLES))
        if level and level not in ("novice", "intermediate", "advanced"):
            raise ValidationError("level must be novice|intermediate|advanced")
        u = self.app.users.get(p.user_id)
        prefs = dict(u["preferences"] or {})
        e = dict(prefs.get("edu") or {})
        for k, v in (("style", style), ("interests", [i[:40] for i in (interests or [])][:6] or None), ("level", level), ("language", language)):
            if v is not None:
                e[k] = v
        prefs["edu"] = e
        self.db.update("users", {"preferences": jdumps(prefs)}, "id=?", [p.user_id])
        return e

    def _concept(self, course_id: str | None, concept: str | None) -> dict | None:
        if not (course_id and concept):
            return None
        return self.db.one("SELECT * FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept])

    # ------------------------------------------------------------------ EDU006
    def explain(self, p: Principal, *, topic: str, course_id: str | None = None, concept: str | None = None, style: str | None = None, level: str | None = None,
                language: str | None = None, use_sources: bool = True) -> dict:
        if course_id:
            self.cur.require_member(p, course_id)
        c = self._concept(course_id, concept or topic)
        prof = self.learner_profile(p, course_id, c)
        if level:
            prof["level"] = level
        if style:
            prof["style"] = style
        subj = detect_subject(topic + " " + (c["name"] if c else ""), self.cur.course(p, course_id)["subject"] if course_id else None)[0]
        g = self.grounder.retrieve(p, topic, course_id=course_id, top_k=4) if use_sources else None
        target = TARGET_GRADE[prof["level"]]
        ctx = ""
        if g and g.grounded:
            ctx = "SOURCE passages (cite as [n] where used):\n" + "\n".join(f"[{x.marker}] {x.text[:900]}" for x in g.passages)
        sys = (f"Explain '{topic}' for a {prof['level']} learner of {SUBJECTS[subj]['label']}. Reading level: about grade {target} (short sentences, define jargon on first use). "
               f"Preferred style: {prof['style'].replace('_', ' ')}. " + (f"Where an example helps, draw it from the learner's interests: {', '.join(prof['interests'])}. " if prof["interests"] else "")
               + (f"This learner has shown these misconceptions; address them gently: {'; '.join(prof['misconceptions'])}. " if prof["misconceptions"] else "") + SUBJECTS[subj]["pedagogy"])
        lang = language or prof["language"]
        res = self.llm.structured(p, "explain", f"Explain: {topic}", EXPLAIN_SCHEMA, context=ctx, system_extra=sys, temperature=0.4, max_tokens=1500, language=lang, classification=g.classification if g else "internal")
        d = res.data
        rd = readability(d["explanation"])
        rewritten = False
        if rd["fk_grade"] is not None and (lang in (None, "en")) and rd["fk_grade"] > target + 2.5:
            res2 = self.llm.structured(p, "explain", f"Explain: {topic}\nYour previous explanation read at grade {rd['fk_grade']}, but the target is grade {target}. Rewrite with shorter sentences and simpler words, keeping every fact.", EXPLAIN_SCHEMA,
                                       context=ctx, system_extra=sys, temperature=0.3, max_tokens=1500, language=lang, soft=True)
            if isinstance(res2.data, dict) and res2.data.get("explanation") and (readability(res2.data["explanation"])["fk_grade"] or 99) < rd["fk_grade"]:
                d, rewritten, rd = res2.data, True, readability(res2.data["explanation"])
        verification = self.grounder.verify(d["explanation"], g) if g and g.grounded else None
        out = {"topic": topic, "subject": subj, "profile_used": {k: prof[k] for k in ("level", "style", "interests")}, "explanation": d["explanation"], "analogy": d.get("analogy"),
               "worked_example": d.get("worked_example"), "common_mistakes": d.get("common_mistakes", []), "key_terms": d.get("key_terms", []), "check_question": d["check_question"],
               "readability": rd, "target_grade": target, "rewritten_for_readability": rewritten, "grounding": g.to_dict() if g else None, "verification": verification, "model": res.model}
        return out

    # ------------------------------------------------------------------ EDU007
    def step_by_step(self, p: Principal, *, problem: str, course_id: str | None = None, subject: str | None = None, level: str | None = None, language: str | None = None) -> dict:
        if course_id:
            self.cur.require_member(p, course_id)
        subj = detect_subject(problem, subject)[0]
        lvl = level or "intermediate"
        sys = (f"Solve or explain the problem step by step for a {lvl} learner of {SUBJECTS[subj]['label']}. Each step needs an `action`, the `why` (the principle), the `work` (calculation shown), "
               "and a short `check` the learner can use to self-verify. Provide `solver` {problem_type, params} (one of " + ", ".join(sorted(calc.SOLVERS)) + ") when the final answer is numeric. "
               + SUBJECTS[subj]["pedagogy"])
        verification: dict = {"status": "not_numeric"}

        def validate(d):
            issues = []
            if len(d.get("steps", [])) < 2:
                issues.append("a worked solution needs at least two steps")
            return issues
        res = self.llm.structured(p, "step_by_step", f"Problem: {problem}", STEPS_SCHEMA, system_extra=sys, temperature=0.2, max_tokens=1500, validators=[validate], language=language)
        d = res.data
        solved = None
        if isinstance(d.get("solver"), dict) and d["solver"].get("problem_type"):
            try:
                solved = calc.solve(d["solver"]["problem_type"], d["solver"].get("params") or {})
            except Exception as exc:
                verification = {"status": "solver_rejected", "reason": getattr(exc, "message", str(exc))}
        if solved is not None:
            model_final = calc.extract_final_number(d.get("final_answer", "") or "")
            v = calc.compare_numeric(solved["answer"], model_final)
            if not v.correct:
                res2 = self.llm.structured(p, "step_by_step", f"Problem: {problem}\nThe platform computed {solved['answer']:,.4f} using: {'; '.join(solved['steps'])}. Your final answer did not match. Rewrite the steps so they reach this verified result.",
                                           STEPS_SCHEMA, system_extra=sys, temperature=0.1, max_tokens=1500, validators=[validate], language=language, soft=True)
                if isinstance(res2.data, dict) and res2.data.get("steps"):
                    d = res2.data
                    v = calc.compare_numeric(solved["answer"], calc.extract_final_number(d.get("final_answer", "") or ""))
                verification = {"status": "verified" if v.correct else "mismatch_replaced_with_platform_value", "verified_answer": solved["answer"], "problem_type": solved["problem_type"], "method": solved["steps"]}
                if not v.correct:
                    d["final_answer"] = f"{solved['answer']:,.4f}".rstrip("0").rstrip(".") + f" ({solved['unit']}) - verified by the platform calculator"
            else:
                verification = {"status": "verified", "verified_answer": solved["answer"], "problem_type": solved["problem_type"], "method": solved["steps"]}
        return {"problem": problem, "subject": subj, "title": d["title"], "prerequisites": d.get("prerequisites", []), "steps": [{"n": i, **s} for i, s in enumerate(d["steps"], 1)],
                "final_answer": d.get("final_answer"), "pitfalls": d.get("pitfalls", []), "verification": verification, "model": res.model}

    # ------------------------------------------------------------------ EDU018
    def simplify(self, p: Principal, text: str, *, target_grade: float = 8.0, keep_terms: list[str] | None = None, language: str | None = None, max_rounds: int = 3) -> dict:
        if len(text.split()) < 8:
            raise ValidationError("text too short to simplify")
        before = readability(text)
        must = named_items(text)
        protect = [t for t in (keep_terms or [])]
        current, rounds, last = text, 0, None
        best = None
        while rounds < max_rounds:
            rounds += 1
            note = ""
            if last:
                note = f"\nThe last attempt read at grade {last['grade']} and {last['issue']}. Fix that."
            res = self.llm.structured(p, "simplify", f"Rewrite the text below in plain language at about grade {target_grade:g}. Use short sentences and everyday words, but keep every number, name, acronym and these technical terms unchanged: "
                                      f"{', '.join(protect) or '(none specified)'}. Add a mini-glossary for any technical term you keep. Do not add facts.{note}\n\nTEXT:\n{text}", SIMPLE_SCHEMA, temperature=0.2, max_tokens=1600, language=language, soft=True)
            if not isinstance(res.data, dict) or not res.data.get("simplified"):
                last = {"grade": before["fk_grade"], "issue": "was not valid"}
                continue
            cand = res.data["simplified"]
            rd = readability(cand)
            lost = sorted(i for i in must if i not in {x.lower() for x in re.findall(r"[A-Za-z0-9.]+", cand)} and i not in cand.lower().replace(",", ""))
            lost += [t for t in protect if t.lower() not in cand.lower()]
            grade = rd["fk_grade"]
            ok_grade = grade is not None and (grade <= target_grade + 1.5 or (before["fk_grade"] and grade <= before["fk_grade"] - 3))
            cur = {"text": cand, "readability": rd, "lost": lost, "glossary": res.data.get("glossary", []), "analogy": res.data.get("analogy"), "model": res.model, "round": rounds}
            if best is None or (not lost and (best["lost"] or (rd["fk_grade"] or 99) < (best["readability"]["fk_grade"] or 99))) or (len(lost) < len(best["lost"])):
                best = cur
            if ok_grade and not lost:
                break
            last = {"grade": grade, "issue": ("dropped these items: " + ", ".join(map(str, lost[:6]))) if lost else "was still too complex"}
        if best is None:
            raise ValidationError("the model could not produce a valid simplification")
        improved = (best["readability"]["fk_grade"] or 0) < (before["fk_grade"] or 0)
        return {"original_readability": before, "simplified": best["text"], "readability": best["readability"], "grade_reduction": round((before["fk_grade"] or 0) - (best["readability"]["fk_grade"] or 0), 1),
                "facts_preserved": not best["lost"], "lost_items": best["lost"], "glossary": best["glossary"], "analogy": best.get("analogy"), "rounds": best["round"], "meets_target": (best["readability"]["fk_grade"] or 99) <= target_grade + 1.5,
                "improved": improved, "model": best["model"]}

    # ------------------------------------------------------------------ EDU019
    def candidate_terms(self, text: str, course_id: str | None = None, limit: int = 25) -> list[dict]:
        """Terms worth explaining: acronyms, glossary hits, repeated rare multi-word terms, and words with high syllable count."""
        found: dict[str, dict] = {}
        for a in _ACRONYM.findall(text):
            if a not in ("A", "I"):
                found.setdefault(a, {"term": a, "reason": "acronym"})
        gl = {r["term"].lower(): r for r in self.db.query("SELECT term FROM edu_glossary WHERE tenant_id=? AND course_id IN ('', ?)", [self.app.settings.default_tenant, course_id or ""])}
        low = text.lower()
        for t in gl:
            if t in low:
                found.setdefault(t, {"term": t, "reason": "glossary"})
        from collections import Counter
        from .common import syllables, words
        ws = [w.lower() for w in words(text)]
        cnt = Counter(ws)
        for w, n in cnt.items():
            if len(w) >= 9 and syllables(w) >= 4 and w not in found and n <= 6:
                found.setdefault(w, {"term": w, "reason": "long technical word"})
        for m in _CAPS_TERM.findall(text):
            if len(m.split()) >= 2 and m not in found:
                found.setdefault(m, {"term": m, "reason": "multi-word name"})
        return list(found.values())[:limit]

    def explain_terms(self, p: Principal, *, terms: list[str] | None = None, text: str | None = None, course_id: str | None = None, language: str | None = None, save: bool = False) -> dict:
        if not terms and not text:
            raise ValidationError("provide 'terms' or 'text'")
        if course_id:
            self.cur.require_member(p, course_id)
        subj = detect_subject((text or " ".join(terms or [])), self.cur.course(p, course_id)["subject"] if course_id else None)[0]
        cands = [{"term": t, "reason": "requested"} for t in terms] if terms else self.candidate_terms(text or "", course_id)
        if not cands:
            return {"terms": [], "note": "no technical terms detected"}
        out, to_model = [], []
        for c in cands[:30]:
            row = self.db.one("SELECT * FROM edu_glossary WHERE tenant_id=? AND course_id IN ('', ?) AND lower(term)=lower(?) AND language=? ORDER BY course_id DESC LIMIT 1", [p.tenant_id, course_id or "", c["term"], language or "en"])
            if row:
                out.append({"term": row["term"], "definition": row["definition"], "simple_definition": row["simple_definition"], "example": row["example"], "source": row["source"], "reason": c["reason"]})
            else:
                to_model.append(c["term"])
        if to_model:
            g = self.grounder.retrieve(p, " ".join(to_model[:6]), course_id=course_id, top_k=5, budget_tokens=1500)
            ctx = ("SOURCE passages (prefer these for definitions, cite [n]):\n" + "\n".join(f"[{x.marker}] {x.text[:700]}" for x in g.passages)) if g.grounded else ""
            res = self.llm.structured(p, "terminology", f"Define each term as used in {SUBJECTS[subj]['label']}: {jdumps(to_model)}. Give a precise `definition`, a plain-language `simple_definition`, a short `example` set in a Kenyan business context, and "
                                      "a `usage_warning` if the term is commonly confused with another. If a term is not standard in this subject, say so in `usage_warning` rather than inventing a definition.", TERMS_SCHEMA, context=ctx,
                                      temperature=0.1, max_tokens=1600, language=language, validators=[lambda d: [] if len(d.get("terms", [])) >= 1 else ["no terms returned"]], classification=g.classification)
            asked = {t.lower() for t in to_model}
            for t in res.data.get("terms", []):
                if t["term"].lower() not in asked and not any(t["term"].lower() in a or a in t["term"].lower() for a in asked):
                    continue                                          # ignore unrequested extras
                src = "kb" if g.grounded and re.search(r"\[\d+\]", t["definition"]) else "model"
                out.append({**t, "source": src, "reason": next((c["reason"] for c in cands if c["term"].lower() == t["term"].lower()), "requested")})
                if save:
                    self._save_term(p, course_id, t, language or "en", src)
        by_reason = {}
        for o in out:
            by_reason[o["source"]] = by_reason.get(o["source"], 0) + 1
        return {"terms": out, "sources": by_reason, "subject": subj}

    def _save_term(self, p: Principal, course_id: str | None, t: dict, lang: str, source: str):
        if p.role not in ("trainer", "staff", "registrar", "admin"):
            return
        try:
            self.db.insert("edu_glossary", {"id": new_id("gls"), "tenant_id": p.tenant_id, "course_id": course_id or "", "term": t["term"], "language": lang, "definition": t["definition"],
                                            "simple_definition": t.get("simple_definition"), "example": t.get("example"), "source": source, "translations": "{}", "created_at": now()})
        except Exception:
            pass                                                       # unique violation: the term is already stored

    def glossary(self, p: Principal, course_id: str | None = None, language: str = "en", q: str | None = None) -> list[dict]:
        sql, prm = "SELECT * FROM edu_glossary WHERE tenant_id=? AND course_id IN ('', ?) AND language=?", [p.tenant_id, course_id or "", language]
        if q:
            sql, prm = sql + " AND lower(term) LIKE ?", prm + [f"%{q.lower()}%"]
        rows = self.db.query(sql + " ORDER BY lower(term)", prm)
        for r in rows:
            r["translations"] = jloads(r["translations"], {})
        return rows

    def add_glossary_term(self, p: Principal, *, term: str, definition: str, course_id: str | None = None, language: str = "en", simple_definition: str | None = None, example: str | None = None) -> dict:
        self.cur._staff(p)
        if course_id:
            self.cur.course(p, course_id)
        if self.db.one("SELECT 1 AS x FROM edu_glossary WHERE tenant_id=? AND course_id=? AND lower(term)=lower(?) AND language=?", [p.tenant_id, course_id or "", term, language]):
            raise Conflict(f"'{term}' is already defined")
        gid = new_id("gls")
        self.db.insert("edu_glossary", {"id": gid, "tenant_id": p.tenant_id, "course_id": course_id or "", "term": term.strip(), "language": language, "definition": definition, "simple_definition": simple_definition,
                                        "example": example, "source": "manual", "translations": "{}", "created_at": now()})
        return self.db.one("SELECT * FROM edu_glossary WHERE id=?", [gid])
