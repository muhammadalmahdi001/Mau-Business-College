"""Trainer-facing features.

EDU025 Lesson Outline Generator   - framework-based outline (Gagne / 5E / direct instruction / flipped); *minutes are allocated by the platform* so they always sum to the session
                                    length; the model writes content, and outcome coverage and Bloom progression are checked.
EDU024 Lesson Preparation Assistant - turns an outline into a full lesson plan enriched with class data: prerequisite readiness (from the learner model), anticipated misconceptions
                                    (subject library + misconceptions recorded for this class), formative checks from the approved item bank, resources and a materials checklist.
EDU026 Teaching Material Generation - handouts, slide decks, worksheets (+ answer key), rubrics and lecture notes, verified against course sources, exportable as DOCX/PPTX/HTML/MD.
EDU023 Trainer Teaching Assistant  - answers class-level questions (who needs help, what to reteach, what to do next lesson) from real cohort data; the narrative may only use numbers
                                    present in that data.
"""
from __future__ import annotations
import re
import statistics

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads
from ..errors import Forbidden, NotFound, ValidationError
from . import export as exporter
from .common import BLOOM_LEVELS, BLOOM_RANK, EduLLM, Grounder, bloom_of, numbers_in, stems, tfidf_cosine
from .tutor import SUBJECTS, detect_subject

FRAMEWORKS = {
    "gagne": [("Gain attention", 0.05), ("State objectives", 0.05), ("Recall prior learning", 0.10), ("Present content", 0.25), ("Provide guidance", 0.15), ("Elicit performance", 0.20),
              ("Give feedback", 0.08), ("Assess performance", 0.08), ("Enhance retention and transfer", 0.04)],
    "5e": [("Engage", 0.10), ("Explore", 0.25), ("Explain", 0.25), ("Elaborate", 0.25), ("Evaluate", 0.15)],
    "direct": [("Review prior learning", 0.10), ("State objectives", 0.05), ("Present new material", 0.25), ("Guided practice", 0.25), ("Independent practice", 0.25), ("Closure and check", 0.10)],
    "flipped": [("Quick quiz on pre-work", 0.15), ("Clarify misconceptions", 0.15), ("Apply in groups", 0.35), ("Present and critique", 0.20), ("Reflect and plan", 0.15)],
}
OUTLINE_SCHEMA = {"type": "object", "required": ["title", "phases"], "properties": {"title": {"type": "string"}, "phases": {"type": "array", "items": {"type": "object", "required": ["name", "teacher_activity", "learner_activity"], "properties": {
    "name": {"type": "string"}, "teacher_activity": {"type": "string", "minLength": 10}, "learner_activity": {"type": "string", "minLength": 10}, "objective_refs": {"type": "array", "items": {"type": "string"}}, "resources": {"type": "array", "items": {"type": "string"}},
    "check_for_understanding": {"type": "string"}}}}}}
PLAN_SCHEMA = {"type": "object", "required": ["big_idea", "differentiation", "board_plan"], "properties": {"big_idea": {"type": "string", "minLength": 15}, "differentiation": {"type": "object", "required": ["support", "extension"], "properties": {
    "support": {"type": "array", "items": {"type": "string"}}, "extension": {"type": "array", "items": {"type": "string"}}}}, "board_plan": {"type": "array", "items": {"type": "string"}}, "homework": {"type": "string"},
    "reflection_prompts": {"type": "array", "items": {"type": "string"}}}}
HANDOUT_SCHEMA = {"type": "object", "required": ["title", "sections"], "properties": {"title": {"type": "string"}, "intro": {"type": "string"}, "sections": {"type": "array", "items": {"type": "object", "required": ["heading", "body"], "properties": {
    "heading": {"type": "string"}, "body": {"type": "string", "minLength": 20}, "key_points": {"type": "array", "items": {"type": "string"}}, "example": {"type": "string"}}}}, "summary": {"type": "array", "items": {"type": "string"}}}}
SLIDES_SCHEMA = {"type": "object", "required": ["title", "slides"], "properties": {"title": {"type": "string"}, "slides": {"type": "array", "items": {"type": "object", "required": ["title", "bullets", "notes"], "properties": {
    "title": {"type": "string", "maxLength": 80}, "bullets": {"type": "array", "items": {"type": "string", "maxLength": 160}}, "notes": {"type": "string", "minLength": 10}}}}}}
WORKSHEET_SCHEMA = {"type": "object", "required": ["title", "sections"], "properties": {"title": {"type": "string"}, "instructions": {"type": "string"}, "sections": {"type": "array", "items": {"type": "object", "required": ["heading", "questions"], "properties": {
    "heading": {"type": "string"}, "questions": {"type": "array", "items": {"type": "object", "required": ["text", "answer", "marks"], "properties": {"text": {"type": "string", "minLength": 8}, "answer": {"type": "string", "minLength": 1}, "marks": {"type": "number", "minimum": 0.5}}}}}}}}}
RUBRIC_SCHEMA = {"type": "object", "required": ["title", "levels", "criteria"], "properties": {"title": {"type": "string"}, "levels": {"type": "array", "items": {"type": "string"}}, "criteria": {"type": "array", "items": {"type": "object",
    "required": ["name", "weight", "descriptors"], "properties": {"name": {"type": "string"}, "weight": {"type": "number", "minimum": 1}, "descriptors": {"type": "array", "items": {"type": "string"}}}}}}}
NOTES_SCHEMA = {"type": "object", "required": ["title", "sections"], "properties": {"title": {"type": "string"}, "sections": {"type": "array", "items": {"type": "object", "required": ["heading", "paragraphs"], "properties": {
    "heading": {"type": "string"}, "paragraphs": {"type": "array", "items": {"type": "string"}}, "discussion": {"type": "string"}}}}}}
ASSIST_SCHEMA = {"type": "object", "required": ["answer", "actions"], "properties": {"answer": {"type": "string", "minLength": 20, "maxLength": 1500}, "actions": {"type": "array", "items": {"type": "string"}}}}


def allocate_minutes(shares: list[float], total: int, step: int = 5) -> list[int]:
    """Largest-remainder allocation in `step` minute units so the parts sum exactly to `total` (total must be a multiple of step)."""
    units = total // step
    if units < len(shares):
        raise ValidationError(f"{total} minutes is too short for {len(shares)} phases; allow at least {len(shares) * step} minutes")
    raw = [s * units for s in shares]
    base = [int(x) for x in raw]
    base = [max(1, b) for b in base]
    while sum(base) > units:
        i = max(range(len(base)), key=lambda k: base[k])
        base[i] -= 1
    rem = sorted(range(len(raw)), key=lambda k: -(raw[k] - int(raw[k])))
    j = 0
    while sum(base) < units:
        base[rem[j % len(rem)]] += 1
        j += 1
    return [b * step for b in base]


class TeachingService:
    def __init__(self, app, curriculum, mastery, questions, resources, artifacts, analytics):
        self.app, self.db, self.cur, self.mastery, self.questions, self.resources, self.artifacts, self.analytics = app, app.db, curriculum, mastery, questions, resources, artifacts, analytics
        self.llm, self.grounder = EduLLM(app), Grounder(app)

    def _teacher(self, p: Principal, course_id: str) -> dict:
        self.cur._staff(p)
        c = self.cur.course(p, course_id)
        if p.role == "trainer" and not self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=? AND role='trainer'", [course_id, p.user_id]):
            raise Forbidden("you do not teach this course")
        return c

    def _scope(self, course_id: str, unit_id: str | None, concept: str | None, topic: str | None, course: dict):
        unit = self.db.one("SELECT * FROM edu_units WHERE id=? AND course_id=?", [unit_id, course_id]) if unit_id else None
        if unit_id and not unit:
            raise NotFound("unit not found in this course")
        cpt = self.db.one("SELECT * FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept]) if concept else None
        if concept and not cpt:
            raise NotFound("concept not found")
        if cpt and not unit and cpt["unit_id"]:
            unit = self.db.one("SELECT * FROM edu_units WHERE id=?", [cpt["unit_id"]])
        name = topic or (cpt["name"] if cpt else unit["title"] if unit else course["title"])
        objs = self.cur.objectives(course_id, unit["id"] if unit else None)
        return unit, cpt, name, objs

    # ------------------------------------------------------------------ EDU025
    def outline(self, p: Principal, course_id: str, *, topic: str | None = None, unit_id: str | None = None, concept: str | None = None, duration_minutes: int = 60, framework: str = "gagne",
                objective_ids: list[str] | None = None, language: str | None = None, save: bool = True) -> dict:
        c = self._teacher(p, course_id)
        if framework not in FRAMEWORKS:
            raise ValidationError("framework must be one of " + ", ".join(FRAMEWORKS))
        if duration_minutes % 5 or not 20 <= duration_minutes <= 240:
            raise ValidationError("duration_minutes must be a multiple of 5 between 20 and 240")
        unit, cpt, name, objs = self._scope(course_id, unit_id, concept, topic, c)
        if objective_ids:
            sel = [o for o in objs if o["id"] in objective_ids]
            if len(sel) != len(set(objective_ids)):
                raise NotFound("one or more objective_ids are not in this scope")
            objs = sel
        g = self.grounder.retrieve(p, name, course_id=course_id, top_k=4, budget_tokens=1500)
        phases = FRAMEWORKS[framework]
        mins = allocate_minutes([s for _, s in phases], duration_minutes)
        ctx = ("Course material:\n" + "\n".join(f"[{x.marker}] {x.text[:700]}" for x in g.passages) + "\n\n") if g.grounded else ""
        if objs:
            ctx += "Learning objectives (reference by id in `objective_refs`):\n" + "\n".join(f"{o['id']}: {o['text']}" for o in objs[:8])
        subj = detect_subject(name, c["subject"])[0]
        valid_ids = {o["id"] for o in objs}
        names = [n for n, _ in phases]

        def validate(d):
            issues = []
            got = [ph["name"].strip().lower() for ph in d["phases"]]
            if got != [n.lower() for n in names]:
                issues.append("phases must be exactly, in order: " + "; ".join(names))
            bad = [r for ph in d["phases"] for r in ph.get("objective_refs", []) if r not in valid_ids]
            if bad:
                issues.append(f"unknown objective ids: {bad[:3]}")
            if valid_ids and not {r for ph in d["phases"] for r in ph.get("objective_refs", [])}:
                issues.append("link at least one phase to the learning objectives")
            return issues
        res = self.llm.structured(p, "lesson_outline", f"Plan a {duration_minutes}-minute {SUBJECTS[subj]['label']} lesson on '{name}' for {c['title']} using the {framework} framework. "
                                  f"Use exactly these phase names in order: {names}. Teacher and learner activities must be specific and observable. Include a check for understanding where useful.", OUTLINE_SCHEMA,
                                  context=ctx, system_extra=SUBJECTS[subj]["pedagogy"], temperature=0.4, max_tokens=2200, validators=[validate], language=language, classification=g.classification)
        d = res.data
        for ph, m in zip(d["phases"], mins):
            ph["minutes"] = m                                   # platform-controlled timing
        covered = {r for ph in d["phases"] for r in ph.get("objective_refs", [])}
        blooms = [BLOOM_RANK[o["bloom_level"]] for o in objs if o.get("bloom_level") in BLOOM_RANK]
        outline = {"title": d["title"], "framework": framework, "duration_minutes": duration_minutes, "topic": name, "phases": d["phases"], "objectives": [{"id": o["id"], "text": o["text"], "bloom_level": o.get("bloom_level")} for o in objs]}
        quality = {"minutes_total": sum(ph["minutes"] for ph in d["phases"]), "objectives_covered": len(covered & valid_ids), "objectives_total": len(valid_ids), "uncovered_objectives": sorted(valid_ids - covered),
                   "highest_bloom_target": BLOOM_LEVELS[max(blooms)] if blooms else None, "timing_source": "platform"}
        out = {"outline": outline, "quality": quality, "grounding": g.to_dict(), "model": res.model}
        if save:
            out["artifact"] = self.artifacts.save(p, "lesson_outline", d["title"], outline, course_id=course_id, grounding=g.to_dict(), quality=quality, model=res.model)["id"]
        return out

    # ------------------------------------------------------------------ EDU024
    def prepare_lesson(self, p: Principal, course_id: str, *, outline_id: str | None = None, topic: str | None = None, unit_id: str | None = None, concept: str | None = None,
                       duration_minutes: int = 60, framework: str = "gagne", language: str | None = None, save: bool = True) -> dict:
        c = self._teacher(p, course_id)
        if outline_id:
            a = self.artifacts.get(p, outline_id)
            if a["kind"] != "lesson_outline" or a["course_id"] != course_id:
                raise ValidationError("outline_id must be a lesson_outline artifact of this course")
            outline = a["content"]
            name = outline["topic"]
            unit, cpt, _, objs = self._scope(course_id, unit_id, concept, name, c)
        else:
            o = self.outline(p, course_id, topic=topic, unit_id=unit_id, concept=concept, duration_minutes=duration_minutes, framework=framework, language=language, save=False)
            outline, name = o["outline"], o["outline"]["topic"]
            unit, cpt, _, objs = self._scope(course_id, unit_id, concept, topic, c)
        concepts = self.cur.concepts(course_id, unit["id"] if unit else None)
        edges = self.db.query("SELECT src,dst FROM edu_concept_edges WHERE course_id=? AND kind='prerequisite'", [course_id])
        target_ids = [cpt["id"]] if cpt else [k["id"] for k in concepts]
        pre_ids = {e["src"] for e in edges if e["dst"] in target_ids} - set(target_ids)
        learners = [r["user_id"] for r in self.db.query("SELECT user_id FROM edu_enrolments WHERE course_id=? AND role='learner'", [course_id])]
        names = {k["id"]: k["name"] for k in self.cur.concepts(course_id)}
        readiness = []
        for pid_ in sorted(pre_ids):
            vals = [r["p_known"] for r in self.db.query("SELECT p_known FROM edu_mastery WHERE concept_id=?", [pid_])]
            ready = sum(1 for v in vals if v >= 0.6)
            readiness.append({"prerequisite": names.get(pid_, pid_), "learners_with_data": len(vals), "ready": ready, "ready_share": round(ready / len(learners), 3) if learners else None,
                              "action": "start with a 5-minute recap" if learners and ready / len(learners) < 0.6 else "no recap needed"})
        misc_lib = []
        subj = detect_subject(name, c["subject"])[0]
        for m in SUBJECTS[subj]["misconceptions"]:
            misc_lib.append({"misconception": m["description"], "remedy": m["remedy"], "source": "subject library"})
        for r in self.db.query("SELECT misconception, COUNT(DISTINCT user_id) AS learners FROM edu_attempts WHERE course_id=? AND misconception IS NOT NULL GROUP BY misconception ORDER BY learners DESC LIMIT 4", [course_id]):
            misc_lib.append({"misconception": r["misconception"], "learners": r["learners"], "source": "recorded in this class"})
        formative = []
        if target_ids:
            rows = self.db.query(f"SELECT id, kind, stem FROM edu_items WHERE course_id=? AND status='approved' AND concept_id IN ({','.join('?' * len(target_ids))}) ORDER BY difficulty LIMIT 4", [course_id, *target_ids])
            formative = [{"item_id": r["id"], "kind": r["kind"], "stem": r["stem"]} for r in rows]
        try:
            recs = self.resources.recommend(p, query=name, course_id=course_id, limit=4)["recommendations"]
        except ValidationError:
            recs = []
        ctx = f"Lesson: {name}\nPhases: " + "; ".join(f"{ph['name']} ({ph['minutes']} min)" for ph in outline["phases"]) + "\nObjectives:\n" + "\n".join(f"- {o['text']}" for o in outline.get("objectives", [])[:6])
        if readiness:
            ctx += "\nClass readiness on prerequisites: " + "; ".join(f"{r['prerequisite']} {round((r['ready_share'] or 0) * 100)}% ready" for r in readiness)
        res = self.llm.structured(p, "lesson_plan", "Write the teacher's lesson-plan extras: the big idea, differentiation (support and extension ideas), a board plan (what to write where, in order), homework and reflection prompts.",
                                  PLAN_SCHEMA, context=ctx, system_extra=SUBJECTS[subj]["pedagogy"], temperature=0.4, max_tokens=1200, language=language)
        lp = res.data
        materials = sorted({r for ph in outline["phases"] for r in ph.get("resources", [])} | {"Marker/chalk and board", "Learner copies of the handout"} | ({"Calculators"} if SUBJECTS[subj]["solvers"] else set()))
        plan = {"topic": name, "course": {"id": c["id"], "code": c["code"], "title": c["title"]}, "outline": outline, "big_idea": lp["big_idea"], "differentiation": lp["differentiation"], "board_plan": lp["board_plan"],
                "homework": lp.get("homework"), "reflection_prompts": lp.get("reflection_prompts", []), "prerequisite_readiness": readiness, "anticipated_misconceptions": misc_lib, "formative_checks": formative,
                "recommended_resources": recs, "materials_checklist": materials, "class_size": len(learners),
                "warnings": ([f"{r['prerequisite']}: only {round((r['ready_share'] or 0) * 100)}% of the class shows mastery - plan a recap" for r in readiness if r["ready_share"] is not None and r["ready_share"] < 0.6]
                             + (["no approved practice items exist for this concept: generate and approve some (EDU012)"] if not formative else []))}
        out = {"plan": plan, "model": res.model}
        if save:
            out["artifact"] = self.artifacts.save(p, "lesson_plan", f"Lesson plan: {name}", plan, course_id=course_id, quality={"warnings": len(plan["warnings"])}, model=res.model)["id"]
        return out

    # ------------------------------------------------------------------ EDU026
    def materials(self, p: Principal, course_id: str, *, kind: str, topic: str | None = None, unit_id: str | None = None, concept: str | None = None, from_artifact: str | None = None,
                  language: str | None = None, slides: int = 8, level: str = "intermediate", save: bool = True) -> dict:
        c = self._teacher(p, course_id)
        if kind not in ("handout", "slides", "worksheet", "rubric", "lecture_notes", "quiz"):
            raise ValidationError("kind must be handout|slides|worksheet|rubric|lecture_notes|quiz")
        unit, cpt, name, objs = self._scope(course_id, unit_id, concept, topic, c)
        base = ""
        if from_artifact:
            a = self.artifacts.get(p, from_artifact)
            if a["course_id"] != course_id:
                raise ValidationError("source artifact belongs to a different course")
            base = "Base the material on this lesson plan:\n" + jdumps(a["content"])[:3500] + "\n\n"
        if kind == "quiz":
            return self._quiz(p, c, cpt, unit, name, save)
        g = self.grounder.retrieve(p, name, course_id=course_id, top_k=6, budget_tokens=2400)
        if not g.grounded and not base:
            raise ValidationError("no course material found for this topic; link documents to the course or supply a lesson plan (from_artifact)")
        ctx = base + (("SOURCE passages (use only these for facts; cite [n] in notes):\n" + "\n".join(f"[{x.marker}] {x.text[:1000]}" for x in g.passages)) if g.grounded else "")
        if objs:
            ctx += "\n\nObjectives:\n" + "\n".join(f"- {o['text']}" for o in objs[:6])
        subj = detect_subject(name, c["subject"])[0]
        spec = {"handout": (HANDOUT_SCHEMA, f"Write a learner handout on '{name}' at {level} level: short sections with key points and one worked example per section where relevant.", []),
                "slides": (SLIDES_SCHEMA, f"Write a {slides}-slide deck on '{name}' (first slide = title). Max 6 bullets per slide, each under 18 words; speaker notes explain what to say.", [self._v_slides(slides)]),
                "worksheet": (WORKSHEET_SCHEMA, f"Write a practice worksheet on '{name}' with 2-3 sections of graded questions, model answers and marks.", [self._v_worksheet]),
                "rubric": (RUBRIC_SCHEMA, f"Write an analytic marking rubric for an assessment on '{name}': 4 performance levels, 3-6 criteria, descriptors for every level, weights summing to 100.", [self._v_rubric]),
                "lecture_notes": (NOTES_SCHEMA, f"Write lecture notes on '{name}' for the trainer: sections with explanatory paragraphs and one discussion question each.", [])}[kind]
        res = self.llm.structured(p, f"material_{kind}", spec[1], spec[0], context=ctx, system_extra=SUBJECTS[subj]["pedagogy"], temperature=0.4, max_tokens=3000, validators=spec[2], language=language, classification=g.classification)
        d = res.data
        flat = "\n".join(self._strings(d))
        ver = self.grounder.verify(flat, g) if g.grounded else None
        quality = {"source_support": ver, "lexical_support": self.grounder.lexical_support(flat, g) if g.grounded else None, "grounded": g.grounded}
        if kind == "worksheet":
            quality["total_marks"] = sum(q["marks"] for s in d["sections"] for q in s["questions"])
        if kind == "rubric":
            quality["weights_total"] = sum(cr["weight"] for cr in d["criteria"])
        out = {"kind": kind, "content": d, "quality": quality, "grounding": g.to_dict(), "model": res.model, "formats": ["json", "docx", "html", "md"] + (["pptx"] if kind == "slides" else [])}
        if save:
            out["artifact"] = self.artifacts.save(p, f"material_{kind}", d.get("title") or f"{kind}: {name}", d, course_id=course_id, grounding=g.to_dict(), quality=quality, model=res.model)["id"]
        return out

    SKIP_KEYS = ("notes", "title", "instructions", "intro", "discussion", "heading", "label", "levels")

    @staticmethod
    def _strings(o):
        if isinstance(o, str):
            yield o
        elif isinstance(o, dict):
            for k, v in o.items():
                if k not in TeachingService.SKIP_KEYS:
                    yield from TeachingService._strings(v)
        elif isinstance(o, list):
            for v in o:
                yield from TeachingService._strings(v)

    @staticmethod
    def _v_slides(n: int):
        def v(d):
            issues = []
            sl = d.get("slides", [])
            if not (max(3, n - 2) <= len(sl) <= n + 2):
                issues.append(f"expected about {n} slides, got {len(sl)}")
            for i, s in enumerate(sl, 1):
                if len(s["bullets"]) > 6:
                    issues.append(f"slide {i} has more than 6 bullets")
                if any(len(b.split()) > 22 for b in s["bullets"]):
                    issues.append(f"slide {i} has a bullet over 22 words")
                if i > 1 and not s["bullets"]:
                    issues.append(f"slide {i} has no bullets")
            return issues[:6]
        return v

    @staticmethod
    def _v_worksheet(d):
        return [] if sum(len(s["questions"]) for s in d.get("sections", [])) >= 4 else ["a worksheet needs at least 4 questions"]

    @staticmethod
    def _v_rubric(d):
        issues = []
        n = len(d.get("levels", []))
        if not 3 <= n <= 5:
            issues.append("3-5 performance levels required")
        if abs(sum(c["weight"] for c in d.get("criteria", [])) - 100) > 0.5:
            issues.append("criterion weights must sum to 100")
        for c in d.get("criteria", []):
            if len(c["descriptors"]) != n:
                issues.append(f"criterion '{c['name']}' needs one descriptor per level")
        return issues

    def _quiz(self, p, c, cpt, unit, name, save):
        sql, prm = "SELECT * FROM edu_items WHERE course_id=? AND status='approved'", [c["id"]]
        if cpt:
            sql, prm = sql + " AND concept_id=?", prm + [cpt["id"]]
        elif unit:
            sql, prm = sql + " AND unit_id=?", prm + [unit["id"]]
        rows = self.db.query(sql + " ORDER BY difficulty LIMIT 12", prm)
        if len(rows) < 3:
            raise ValidationError("fewer than 3 approved items for this scope; generate and approve questions first (EDU012-EDU014)")
        items = []
        for r in rows:
            pl = jloads(r["payload"], {})
            items.append({"item_id": r["id"], "kind": r["kind"], "stem": r["stem"], "options": pl.get("options"), "key": pl.get("correct") if r["kind"] == "mcq" else pl.get("answer") if r["kind"] == "calc" else pl.get("model_answer"),
                          "marks": pl.get("max_marks", 1)})
        content = {"title": f"Quiz: {name}", "items": items, "total_marks": sum(i["marks"] for i in items)}
        out = {"kind": "quiz", "content": content, "quality": {"source": "approved item bank", "items": len(items)}, "formats": ["json", "docx", "html", "md"]}
        if save:
            out["artifact"] = self.artifacts.save(p, "material_quiz", content["title"], content, course_id=c["id"], quality=out["quality"])["id"]
        return out

    # ---- export
    def to_blocks(self, art: dict, *, include_answers: bool = True) -> tuple[list, list[dict] | None]:
        k, d = art["kind"], art["content"]
        blocks: list = [("title", d.get("title") or art["title"])]
        slides = None
        if k == "material_handout":
            if d.get("intro"):
                blocks.append(("p", d["intro"]))
            for s in d["sections"]:
                blocks += [("h1", s["heading"]), ("p", s["body"])] + [("li", x) for x in s.get("key_points", [])] + ([("quote", "Example: " + s["example"])] if s.get("example") else [])
            if d.get("summary"):
                blocks += [("h1", "Summary")] + [("li", x) for x in d["summary"]]
        elif k == "material_slides":
            slides = [{"title": s["title"], "bullets": s["bullets"], "notes": s["notes"]} for s in d["slides"]]
            for s in d["slides"]:
                blocks += [("h1", s["title"])] + [("li", b) for b in s["bullets"]] + [("p", "*Notes:* " + s["notes"])]
        elif k == "material_worksheet":
            if d.get("instructions"):
                blocks.append(("p", d["instructions"]))
            n = 0
            for s in d["sections"]:
                blocks.append(("h1", s["heading"]))
                for q in s["questions"]:
                    n += 1
                    blocks.append(("p", f"**{n}.** {q['text']} ({q['marks']:g} marks)"))
            if include_answers:
                blocks += [("pagebreak", ""), ("h1", "Answer key")]
                n = 0
                for s in d["sections"]:
                    for q in s["questions"]:
                        n += 1
                        blocks.append(("p", f"**{n}.** {q['answer']}"))
        elif k == "material_rubric":
            header = ["Criterion (weight)"] + d["levels"]
            blocks.append(("table", {"header": header, "rows": [[f"{c['name']} ({c['weight']:g}%)"] + c["descriptors"] for c in d["criteria"]]}))
        elif k == "material_lecture_notes":
            for s in d["sections"]:
                blocks += [("h1", s["heading"])] + [("p", x) for x in s["paragraphs"]] + ([("quote", "Discuss: " + s["discussion"])] if s.get("discussion") else [])
        elif k == "material_quiz":
            for i, it in enumerate(d["items"], 1):
                blocks.append(("p", f"**{i}.** {it['stem']}"))
                if it.get("options"):
                    blocks += [("li", f"{chr(65 + j)}. {o}") for j, o in enumerate(it["options"])]
            if include_answers:
                blocks += [("pagebreak", ""), ("h1", "Answer key")] + [("p", f"{i}. " + (chr(65 + it['key']) if it["kind"] == "mcq" else str(it["key"]))) for i, it in enumerate(d["items"], 1)]
        elif k == "lesson_plan":
            o = d["outline"]
            blocks += [("p", f"**Big idea:** {d['big_idea']}"), ("h1", "Timeline")]
            blocks.append(("table", {"header": ["Phase", "Min", "Teacher", "Learners"], "rows": [[ph["name"], ph["minutes"], ph["teacher_activity"], ph["learner_activity"]] for ph in o["phases"]]}))
            blocks += [("h1", "Anticipated misconceptions")] + [("li", f"{m['misconception']} - {m.get('remedy', '')}") for m in d["anticipated_misconceptions"]]
            blocks += [("h1", "Differentiation")] + [("li", "Support: " + x) for x in d["differentiation"]["support"]] + [("li", "Extension: " + x) for x in d["differentiation"]["extension"]]
            blocks += [("h1", "Board plan")] + [("li", x) for x in d["board_plan"]] + [("h1", "Materials")] + [("li", x) for x in d["materials_checklist"]]
        elif k == "lesson_outline":
            blocks.append(("table", {"header": ["Phase", "Minutes", "Teacher activity", "Learner activity"], "rows": [[ph["name"], ph["minutes"], ph["teacher_activity"], ph["learner_activity"]] for ph in d["phases"]]}))
        elif k == "case_study":
            blocks += [("p", d["background"])]
            for t in d.get("data", {}).get("tables", []):
                blocks += [("h2", t["name"]), ("table", {"header": t["columns"], "rows": t["rows"]})]
            blocks.append(("h1", "Questions"))
            blocks += [("p", f"**{i}.** {q['text']}" + (f" ({q['marks']:g} marks)" if q.get("marks") else "")) for i, q in enumerate(d["questions"], 1)]
        elif k == "practical_exercise":
            blocks += [("p", f"**Objective:** {d['objective']}"), ("h1", "Materials")] + [("li", m) for m in d["materials"]] + [("h1", "Steps")] + [("li", f"({s['minutes']} min) {s['instruction']}") for s in d["steps"]]
            blocks += [("h1", "Deliverables")] + [("li", x) for x in d["deliverables"]] + [("h1", "Assessment")] + [("li", f"{a['criterion']} - {a['marks']:g} marks") for a in d["assessment_criteria"]]
        elif k.startswith("revision_"):
            if "sections" in d:
                for s in d["sections"]:
                    blocks += [("h1", s["heading"])] + [("li", x) for x in s["points"]]
            elif "cards" in d:
                blocks.append(("table", {"header": ["Front", "Back"], "rows": [[c["front"], c["back"]] for c in d["cards"]]}))
            elif "blocks" in d:
                for b in d["blocks"]:
                    blocks += [("h2", b["label"]), ("p", b["content"])]
            elif "items" in d:
                for it in d["items"]:
                    blocks += [("p", f"**{it['mnemonic']}** - {it['explanation']}")]
        elif k == "summary":
            blocks += [("p", d.get("summary", ""))] + [("li", x) for x in d.get("bullets", [])]
        else:
            blocks.append(("p", jdumps(d)))
        return blocks, slides

    def export(self, p: Principal, artifact_id: str, fmt: str) -> tuple[bytes, str, str]:
        art = self.artifacts.get(p, artifact_id)
        staff = p.role != "student"
        blocks, slides = self.to_blocks(art, include_answers=staff)
        title = art["title"]
        fname = re.sub(r"[^A-Za-z0-9_-]+", "_", title)[:60] or "document"
        if fmt == "docx":
            return exporter.to_docx(blocks, title=title), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", f"{fname}.docx"
        if fmt == "pptx":
            if slides is None:
                slides = self._slides_from_blocks(blocks, title)
            return exporter.to_pptx(slides, title=title), "application/vnd.openxmlformats-officedocument.presentationml.presentation", f"{fname}.pptx"
        if fmt == "html":
            return exporter.to_html(blocks, title=title).encode("utf-8"), "text/html; charset=utf-8", f"{fname}.html"
        if fmt == "md":
            return exporter.to_markdown(blocks).encode("utf-8"), "text/markdown; charset=utf-8", f"{fname}.md"
        if fmt == "json":
            return jdumps(art["content"]).encode("utf-8"), "application/json", f"{fname}.json"
        raise ValidationError("format must be docx|pptx|html|md|json")

    @staticmethod
    def _slides_from_blocks(blocks, title) -> list[dict]:
        slides = [{"title": title, "bullets": [], "notes": ""}]
        for kind, val in blocks[1:]:
            if kind in ("h1", "h2"):
                slides.append({"title": str(val), "bullets": [], "notes": ""})
            elif kind in ("li", "p") and slides:
                slides[-1]["bullets"].append(str(val)[:160])
            elif kind == "table":
                slides[-1]["bullets"] += [" | ".join(map(str, r))[:160] for r in val.get("rows", [])[:6]]
        return [s for s in slides if s["bullets"] or s is slides[0]]

    # ------------------------------------------------------------------ EDU023
    INTENTS = [("at_risk", r"(?i)\b(struggl|at.?risk|who needs help|falling behind|disengaged|inactive|support)\w*"), ("reteach", r"(?i)\b(re.?teach|misconception|common (error|mistake)|weak(est)? (topic|concept)|what (did|do) (they|learners|students) (not|n't) (get|understand))"),
               ("next_lesson", r"(?i)\b(next (lesson|class|session)|what should i teach|plan (the )?(next|my)|where (do|should) we (go|start))"), ("overview", r"(?i)\b(overview|how is (the|my) class|class (status|summary|performance)|summar(y|ise) (the )?class)"),
               ("activity", r"(?i)\b(activity|starter|ice.?breaker|group work|role.?play|game|exercise idea)")]

    def classify_request(self, text: str) -> str:
        for name, rx in self.INTENTS:
            if re.search(rx, text or ""):
                return name
        return "general"

    def assist(self, p: Principal, course_id: str, request: str, *, language: str | None = None) -> dict:
        c = self._teacher(p, course_id)
        if len(request.strip()) < 5:
            raise ValidationError("please describe what you need")
        intent = self.classify_request(request)
        coh = self.analytics.cohort(p, course_id)
        data: dict = {"learners": coh["learners"], "class_mean_mastery_percent": round(100 * coh["class_mean_mastery"]) if coh.get("class_mean_mastery") is not None else None,
                      "engagement_rate_percent": round(100 * coh["engagement_rate"]) if coh.get("engagement_rate") is not None else None}
        heat = [h for h in coh["concept_heatmap"] if h["mean_p_known"] is not None]
        if intent in ("at_risk", "overview"):
            data["at_risk"] = [{"name": r["name"], "risk": r["level"], "why": r["top_factors"]} for r in coh.get("at_risk", [])[:6]]
            data["risk_levels"] = coh.get("risk_levels", {})
        if intent in ("reteach", "next_lesson", "overview"):
            data["weakest_concepts"] = [{"concept": h["concept"], "mastery_percent": round(100 * h["mean_p_known"]), "below_50_percent_of_class": round(100 * h["share_below_50"])} for h in heat[:5]]
            data["top_misconceptions"] = [{"misconception": m["misconception"], "learners": m["learners"]} for m in coh.get("top_misconceptions", [])[:4]]
        if intent == "next_lesson" and heat:
            data["suggested_focus"] = heat[0]["concept"]
        if not heat and intent != "activity":
            data["note"] = "no learner evidence has been recorded yet; the class view is empty"
        allowed = {float(x) for x in numbers_in(jdumps(data))} | {float(i) for i in range(0, 11)}
        allowed |= {float(len(data.get("at_risk", []))), float(len(data.get("weakest_concepts", [])))}

        def validate(d):
            bad = [m for m in re.findall(r"(?<![\w.])\d+(?:\.\d+)?", d["answer"] + " " + " ".join(d["actions"])) if float(m) not in allowed]
            return [f"numbers not in the class data: {sorted(set(bad))[:4]}"] if bad else []
        res = self.llm.structured(p, f"trainer_assist_{intent}", f"Trainer request: {request}\n\nCLASS DATA (the only facts you may use; never invent names or numbers):\n{jdumps(data)}\n\nAnswer the trainer concisely and give 2-4 concrete actions for the coming week.",
                                  ASSIST_SCHEMA, temperature=0.3, max_tokens=700, validators=[validate], language=language, system_extra=f"You advise a trainer of {c['title']}. Be practical and respectful of learners' privacy.")
        return {"intent": intent, "answer": res.data["answer"], "actions": res.data["actions"], "data": data, "model": res.model}
