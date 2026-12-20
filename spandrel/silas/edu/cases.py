"""EDU015 Case Study Generation and EDU016 Practical Exercise Generation.

Case studies carry structured data tables and *solver specifications*; the platform computes the reference answers itself, so the numbers in the
teaching notes can never disagree with the data given to learners.  Practical exercises are validated for completeness (materials, steps, deliverables,
assessment criteria that add up) and aligned to the course's learning objectives.
"""
from __future__ import annotations
import re

from ..core.security import Principal
from ..core.util import jdumps
from ..errors import NotFound, ValidationError
from . import calc
from .common import BLOOM_LEVELS, EduLLM, Grounder, bloom_of, content_terms, numbers_in, stems, tfidf_cosine

CASE_SCHEMA = {"type": "object", "required": ["title", "background", "data", "questions"], "properties": {
    "title": {"type": "string", "minLength": 5}, "background": {"type": "string", "minLength": 80, "maxLength": 3500}, "organisation": {"type": "string"},
    "data": {"type": "object", "properties": {"tables": {"type": "array", "items": {"type": "object", "required": ["name", "columns", "rows"], "properties": {"name": {"type": "string"},
             "columns": {"type": "array", "items": {"type": "string"}}, "rows": {"type": "array", "items": {"type": "array"}}}}}, "facts": {"type": "array", "items": {"type": "string"}}}},
    "questions": {"type": "array", "items": {"type": "object", "required": ["text", "bloom_level"], "properties": {"text": {"type": "string", "minLength": 12}, "bloom_level": {"type": "string"},
                  "marks": {"type": "number"}, "solver": {"type": "object", "properties": {"problem_type": {"type": "string"}, "params": {"type": "object"}}}, "guidance": {"type": "string"}}}},
    "teaching_notes": {"type": "object", "properties": {"learning_points": {"type": "array", "items": {"type": "string"}}, "discussion_prompts": {"type": "array", "items": {"type": "string"}},
                       "common_errors": {"type": "array", "items": {"type": "string"}}, "extension": {"type": "string"}}}}}
PRACTICAL_SCHEMA = {"type": "object", "required": ["title", "objective", "materials", "steps", "deliverables", "assessment_criteria"], "properties": {
    "title": {"type": "string"}, "objective": {"type": "string", "minLength": 15}, "duration_minutes": {"type": "integer", "minimum": 10, "maximum": 480}, "setting": {"type": "string"},
    "materials": {"type": "array", "items": {"type": "string"}}, "safety_notes": {"type": "array", "items": {"type": "string"}},
    "steps": {"type": "array", "items": {"type": "object", "required": ["instruction", "minutes"], "properties": {"instruction": {"type": "string", "minLength": 8}, "minutes": {"type": "integer", "minimum": 1}, "expected_output": {"type": "string"},
             "tip": {"type": "string"}}}}, "deliverables": {"type": "array", "items": {"type": "string"}}, "assessment_criteria": {"type": "array", "items": {"type": "object", "required": ["criterion", "marks"], "properties": {
        "criterion": {"type": "string"}, "marks": {"type": "number", "minimum": 0.5}, "evidence": {"type": "string"}}}}, "variations": {"type": "array", "items": {"type": "string"}}}}


def _table_issues(case: dict) -> list[str]:
    issues = []
    for t in (case.get("data") or {}).get("tables", []):
        cols = len(t["columns"])
        for i, r in enumerate(t["rows"]):
            if len(r) != cols:
                issues.append(f"table '{t['name']}' row {i + 1} has {len(r)} cells but {cols} columns")
                break
    return issues


def validate_case(case: dict, *, min_questions: int = 3) -> list[str]:
    issues = _table_issues(case)
    qs = case.get("questions", [])
    if len(qs) < min_questions:
        issues.append(f"needs at least {min_questions} questions")
    levels = {q.get("bloom_level") for q in qs}
    if not levels & {"apply", "analyze", "evaluate", "create"}:
        issues.append("include at least one higher-order question (apply/analyze/evaluate/create)")
    if any(q.get("bloom_level") not in BLOOM_LEVELS for q in qs):
        issues.append("bloom_level must be one of " + ", ".join(BLOOM_LEVELS))
    for i, q in enumerate(qs):
        s = q.get("solver")
        if s and s.get("problem_type"):
            try:
                calc.solve(s["problem_type"], s.get("params") or {})
            except Exception as exc:
                issues.append(f"question {i + 1} solver invalid: {getattr(exc, 'message', exc)}")
    return issues


def grounded_in_data(case: dict) -> list[str]:
    """Every solver parameter that is a number must appear in the case's data/background, otherwise the question uses figures learners were never given."""
    text = (case.get("background", "") + " " + jdumps(case.get("data", {}))).replace(",", "")
    given = set()
    for n in numbers_in(text):
        given.add(round(n, 6))
        given.add(round(n / 100, 6))                # percentages written as 12% vs 0.12
    missing = []

    def nums(o):
        if isinstance(o, (int, float)) and not isinstance(o, bool):
            yield float(o)
        elif isinstance(o, dict):
            for v in o.values():
                yield from nums(v)
        elif isinstance(o, list):
            for v in o:
                yield from nums(v)
    for i, q in enumerate(case.get("questions", [])):
        s = q.get("solver") or {}
        stem_nums = {round(n, 6) for n in numbers_in(q.get("text", ""))}
        for v in nums(s.get("params", {})):
            if round(v, 6) not in given and round(v, 6) not in stem_nums and round(v / 100, 6) not in stem_nums and abs(v) > 1 and v not in (12, 365, 4, 2, 1):
                missing.append(f"question {i + 1}: parameter {v:g} is not stated in the case or question")
    return missing


class CaseService:
    def __init__(self, app, curriculum, artifacts):
        self.app, self.cur, self.artifacts = app, curriculum, artifacts
        self.llm, self.grounder = EduLLM(app), Grounder(app)

    def _scope(self, p: Principal, course_id: str, unit_id: str | None, concept: str | None):
        c = self.cur.require_member(p, course_id)
        unit = self.app.db.one("SELECT * FROM edu_units WHERE id=? AND course_id=?", [unit_id, course_id]) if unit_id else None
        cpt = self.app.db.one("SELECT * FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept]) if concept else None
        if concept and not cpt:
            raise NotFound("concept not found")
        objs = self.cur.objectives(course_id, unit["id"] if unit else None)
        topic = cpt["name"] if cpt else unit["title"] if unit else c["title"]
        return c, topic, objs

    # ------------------------------------------------------------------ EDU015
    def generate_case(self, p: Principal, course_id: str, *, topic: str | None = None, unit_id: str | None = None, concept: str | None = None, complexity: str = "intermediate", questions: int = 4,
                      context: str = "kenyan_sme", language: str | None = None, save: bool = True) -> dict:
        self.cur._staff(p) if save and p.role == "student" else None
        if complexity not in ("introductory", "intermediate", "advanced"):
            raise ValidationError("complexity must be introductory|intermediate|advanced")
        if not 3 <= questions <= 8:
            raise ValidationError("questions must be between 3 and 8")
        c, scope_topic, objs = self._scope(p, course_id, unit_id, concept)
        topic = topic or scope_topic
        g = self.grounder.retrieve(p, topic, course_id=course_id, top_k=4, budget_tokens=1600)
        ctx = ("Course material (the case must exercise these ideas; do not copy text):\n" + "\n".join(f"[{x.marker}] {x.text[:700]}" for x in g.passages) + "\n\n") if g.grounded else ""
        if objs:
            ctx += "Learning objectives to cover:\n" + "\n".join(f"- {o['text']}" for o in objs[:6])
        setting = {"kenyan_sme": "a fictional Kenyan small or medium enterprise (use realistic KES amounts, M-Pesa, SACCO or county-licence details where relevant)", "corporate": "a fictional medium-sized listed company",
                   "ngo": "a fictional non-governmental organisation in East Africa", "public_sector": "a fictional county government department"}.get(context, context)
        ins = (f"Write a {complexity} teaching case study on '{topic}' for {c['title']} set in {setting}. The organisation and people must be fictional. Give all the data learners need in `data.tables`/`data.facts`. "
               f"Write {questions} questions spanning Bloom levels up to at least 'analyze'. For numeric questions provide `solver` {{problem_type, params}} (types: {', '.join(sorted(calc.SOLVERS))}) using ONLY figures given in the case. "
               "Provide teaching notes: learning points, discussion prompts, common errors.")
        res = self.llm.structured(p, "case_study", ins, CASE_SCHEMA, context=ctx, temperature=0.6, max_tokens=3000, language=language, classification=g.classification,
                                  validators=[lambda d: validate_case(d, min_questions=min(3, questions)), grounded_in_data])
        case = res.data
        answers = []
        for i, q in enumerate(case["questions"], 1):
            s = q.get("solver")
            if s and s.get("problem_type"):
                r = calc.solve(s["problem_type"], s.get("params") or {})
                answers.append({"question": i, "answer": r["answer"], "unit": r["unit"], "method": r["steps"], "verified_by": "platform_calculator"})
        for q in case["questions"]:
            q.pop("solver", None) if p.role == "student" else None
        quality = {"table_shape_ok": not _table_issues(case), "numeric_answers_verified": len(answers), "higher_order_questions": sum(1 for q in case["questions"] if q["bloom_level"] in ("analyze", "evaluate", "create")),
                   "grounded": g.grounded}
        out = {"case": case, "reference_answers": answers if p.role != "student" else [], "quality": quality, "grounding": g.to_dict(), "model": res.model}
        if save:
            out["artifact"] = self.artifacts.save(p, "case_study", case["title"], {**case, "reference_answers": answers}, course_id=course_id, grounding=g.to_dict(), quality=quality, model=res.model)["id"]
        return out

    # ------------------------------------------------------------------ EDU016
    def generate_practical(self, p: Principal, course_id: str, *, topic: str | None = None, unit_id: str | None = None, concept: str | None = None, duration_minutes: int = 60,
                           resources: list[str] | None = None, group_size: int = 1, language: str | None = None, save: bool = True) -> dict:
        if not 10 <= duration_minutes <= 480:
            raise ValidationError("duration_minutes must be between 10 and 480")
        c, scope_topic, objs = self._scope(p, course_id, unit_id, concept)
        topic = topic or scope_topic
        g = self.grounder.retrieve(p, topic, course_id=course_id, top_k=3, budget_tokens=1200)
        ctx = ("Course material:\n" + "\n".join(f"[{x.marker}] {x.text[:600]}" for x in g.passages) + "\n\n") if g.grounded else ""
        apply_objs = [o for o in objs if (o.get("bloom_level") in ("apply", "analyze", "create"))][:4] or objs[:4]
        if apply_objs:
            ctx += "Objectives this practical should let learners demonstrate:\n" + "\n".join(f"- {o['text']}" for o in apply_objs)

        def validate(d):
            issues = []
            total = sum(s["minutes"] for s in d.get("steps", []))
            if not (0.6 * duration_minutes <= total <= 1.1 * duration_minutes):
                issues.append(f"step minutes add up to {total}, but the session is {duration_minutes} minutes (steps must fill 60-110% of it)")
            marks = sum(float(a["marks"]) for a in d.get("assessment_criteria", []))
            if marks <= 0:
                issues.append("assessment criteria need marks")
            if len(d.get("steps", [])) < 3:
                issues.append("at least 3 steps required")
            if not d.get("deliverables"):
                issues.append("state at least one deliverable")
            avail = {w for r in (resources or []) for w in stems(r)}
            if resources:
                mats = " ".join(d.get("materials", []))
                if not (set(stems(mats)) & avail):
                    issues.append("materials must use the resources the college has: " + ", ".join(resources))
            return issues
        ins = (f"Design a hands-on practical exercise on '{topic}' for {c['title']}: {duration_minutes} minutes, group size {group_size}. "
               + (f"Available resources: {', '.join(resources)}. Do not require anything else. " if resources else "Assume only a classroom, paper, a calculator and a spreadsheet-capable computer. ")
               + "Each step has minutes and an expected output; assessment criteria carry marks and the observable evidence.")
        res = self.llm.structured(p, "practical_exercise", ins, PRACTICAL_SCHEMA, context=ctx, temperature=0.5, max_tokens=2200, validators=[validate], language=language, classification=g.classification)
        d = res.data
        total_marks = round(sum(float(a["marks"]) for a in d["assessment_criteria"]), 2)
        d["total_marks"] = total_marks
        d["total_step_minutes"] = sum(s["minutes"] for s in d["steps"])
        d["duration_minutes"] = duration_minutes
        lv = [bloom_of(s["instruction"])[0] for s in d["steps"]]
        quality = {"step_minutes_vs_duration": round(d["total_step_minutes"] / duration_minutes, 2), "bloom_of_steps": {l: lv.count(l) for l in set(lv) if l}, "aligned_objectives": [o["id"] for o in apply_objs if max(tfidf_cosine([o["text"]], d["objective"])[0:1] or [0]) > 0.1]}
        out = {"practical": d, "quality": quality, "grounding": g.to_dict(), "model": res.model}
        if save:
            out["artifact"] = self.artifacts.save(p, "practical_exercise", d["title"], d, course_id=course_id, grounding=g.to_dict(), quality=quality, model=res.model)["id"]
        return out
