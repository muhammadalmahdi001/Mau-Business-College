"""REST surface of the EDU microservice (EDU001-EDU035)."""
from __future__ import annotations
from ..errors import ValidationError
from .framework import Request, Response, Router

R = Router()
LEVELS = ["novice", "intermediate", "advanced"]


def E(req):
    return req.environ["silas.app"].edu


def P(req):
    return req.principal


# ======================================================================================= curriculum / course context (EDU003, EDU005)
@R.add("GET", "/edu/courses", permission="edu.use", feature="edu.curriculum", codes=["EDU003"])
def courses(req, ctx):
    return E(req).curriculum.list_courses(P(req), mine=req.q("mine", "0") == "1")


@R.add("POST", "/edu/courses", permission="edu.teach", feature="edu.curriculum", schema={"code": (str, True, {"min": 2, "max": 30}), "title": (str, True, {"min": 3, "max": 200}), "subject": (str, False, {"default": "general"}),
       "level": (str, False), "programme": (str, False), "description": (str, False), "language": (str, False, {"default": "en"}), "document_ids": (list, False, {"max_items": 200})}, codes=["EDU003"])
def course_create(req, ctx):
    return Response(201, {"data": E(req).curriculum.create_course(P(req), **ctx.body)})


@R.add("POST", "/edu/curriculum/import", permission="edu.teach", feature="edu.curriculum", schema={"curriculum": (dict, True), "replace": (bool, False, {"default": False})}, codes=["EDU003", "EDU020"])
def curriculum_import(req, ctx):
    return Response(201, {"data": E(req).curriculum.import_curriculum(P(req), ctx.body["curriculum"], replace=ctx.body["replace"])})


@R.add("GET", "/edu/courses/<cid>", permission="edu.use", feature="edu.curriculum", codes=["EDU003"])
def course_outline(req, ctx):
    return E(req).curriculum.outline(P(req), req.params["cid"])


@R.add("PUT", "/edu/courses/<cid>/documents", permission="edu.teach", feature="edu.curriculum", schema={"document_ids": (list, True, {"max_items": 200})}, codes=["EDU003"])
def course_documents(req, ctx):
    return E(req).curriculum.set_documents(P(req), req.params["cid"], ctx.body["document_ids"])


@R.add("POST", "/edu/courses/<cid>/enrolments", permission="edu.teach", feature="edu.curriculum", schema={"user_id": (str, True), "role": (str, False, {"default": "learner", "choices": ["learner", "trainer"]})}, codes=["EDU003"])
def enrol(req, ctx):
    return Response(201, {"data": E(req).curriculum.enrol(P(req), req.params["cid"], ctx.body["user_id"], ctx.body["role"])})


@R.add("GET", "/edu/courses/<cid>/members", permission="edu.teach", feature="edu.curriculum", codes=["EDU003"])
def members(req, ctx):
    return E(req).curriculum.members(P(req), req.params["cid"], req.q("role"))


@R.add("GET", "/edu/courses/<cid>/context", permission="edu.use", feature="edu.curriculum", codes=["EDU003"])
def course_context(req, ctx):
    return E(req).curriculum.context(P(req), req.params["cid"], query=req.q("q"), unit_id=req.q("unit"), retrieve=req.q("retrieve", "1") == "1")


@R.add("POST", "/edu/objectives/recognize", permission="edu.use", feature="edu.curriculum", schema={"text": (str, False, {"max": 120000}), "document_ids": (list, False, {"max_items": 20}), "course_id": (str, False),
       "use_model": (bool, False, {"default": False}), "save": (bool, False, {"default": False})}, codes=["EDU005"])
def objectives_recognize(req, ctx):
    return E(req).curriculum.recognize(P(req), **ctx.body)


@R.add("POST", "/edu/objectives/check", permission="edu.use", feature="edu.curriculum", schema={"text": (str, True, {"min": 3, "max": 600})}, codes=["EDU005"])
def objective_check(req, ctx):
    return E(req).curriculum.check_objective(ctx.body["text"])


# ======================================================================================= tutor (EDU001, EDU002)
@R.add("GET", "/edu/subjects", permission="edu.use", feature="edu.tutor", codes=["EDU002"])
def subjects(req, ctx):
    from ..edu.calc import SOLVERS
    from ..edu.tutor import SUBJECTS
    return [{"id": k, "label": v["label"], "solvers": v["solvers"], "misconceptions_tracked": len(v["misconceptions"])} for k, v in SUBJECTS.items()] + [{"solver_catalogue": {k: s.doc for k, s in SOLVERS.items()}}]


@R.add("POST", "/edu/tutor/sessions", permission="edu.use", feature="edu.tutor", schema={"course_id": (str, False), "concept": (str, False), "subject": (str, False), "mode": (str, False, {"default": "guided", "choices": ["guided", "socratic", "direct", "practice"]}),
       "topic": (str, False, {"max": 300})}, codes=["EDU001", "EDU002", "EDU003"])
def tutor_start(req, ctx):
    return Response(201, {"data": E(req).tutor.start(P(req), **ctx.body)})


@R.add("GET", "/edu/tutor/sessions", permission="edu.use", feature="edu.tutor", codes=["EDU001"])
def tutor_list(req, ctx):
    return E(req).tutor.list(P(req), course_id=req.q("course_id"))


@R.add("GET", "/edu/tutor/sessions/<sid>", permission="edu.use", feature="edu.tutor", codes=["EDU001"])
def tutor_get(req, ctx):
    return E(req).tutor.get(P(req), req.params["sid"], with_turns=True)


@R.add("POST", "/edu/tutor/sessions/<sid>/messages", permission="edu.use", feature="edu.tutor", schema={"message": (str, True, {"min": 1, "max": 6000}), "language": (str, False)}, codes=["EDU001", "EDU002", "EDU006", "EDU007", "EDU008", "EDU017"])
def tutor_message(req, ctx):
    app = req.environ["silas.app"]
    res = app.gateway.idempotent(ctx, lambda: E(req).tutor.respond(P(req), req.params["sid"], ctx.body["message"], language=ctx.body.get("language")).to_dict())
    return res


@R.add("POST", "/edu/tutor/sessions/<sid>/end", permission="edu.use", feature="edu.tutor", codes=["EDU001"])
def tutor_end(req, ctx):
    return E(req).tutor.end(P(req), req.params["sid"])


# ======================================================================================= explanations (EDU006, EDU007, EDU018, EDU019)
@R.add("POST", "/edu/explain", permission="edu.use", feature="edu.explain", schema={"topic": (str, True, {"min": 2, "max": 300}), "course_id": (str, False), "concept": (str, False), "style": (str, False),
       "level": (str, False, {"choices": LEVELS}), "language": (str, False), "use_sources": (bool, False, {"default": True})}, codes=["EDU006"])
def explain(req, ctx):
    return E(req).explain.explain(P(req), **ctx.body)


@R.add("PUT", "/edu/me/preferences", permission="edu.use", feature="edu.explain", schema={"style": (str, False), "interests": (list, False, {"max_items": 6}), "level": (str, False, {"choices": LEVELS}), "language": (str, False)}, codes=["EDU006"])
def prefs(req, ctx):
    return E(req).explain.set_preferences(P(req), **ctx.body)


@R.add("POST", "/edu/explain/steps", permission="edu.use", feature="edu.explain", schema={"problem": (str, True, {"min": 5, "max": 3000}), "course_id": (str, False), "subject": (str, False), "level": (str, False, {"choices": LEVELS}),
       "language": (str, False)}, codes=["EDU007", "EDU002"])
def steps(req, ctx):
    return E(req).explain.step_by_step(P(req), **ctx.body)


@R.add("POST", "/edu/simplify", permission="edu.use", feature="edu.explain", schema={"text": (str, True, {"min": 20, "max": 12000}), "target_grade": (float, False, {"default": 8.0, "min": 3, "max": 14}),
       "keep_terms": (list, False, {"max_items": 40}), "language": (str, False)}, codes=["EDU018"])
def simplify(req, ctx):
    return E(req).explain.simplify(P(req), ctx.body["text"], target_grade=ctx.body["target_grade"], keep_terms=ctx.body.get("keep_terms"), language=ctx.body.get("language"))


@R.add("POST", "/edu/terms", permission="edu.use", feature="edu.explain", schema={"terms": (list, False, {"max_items": 30}), "text": (str, False, {"max": 12000}), "course_id": (str, False), "language": (str, False), "save": (bool, False, {"default": False})}, codes=["EDU019"])
def terms(req, ctx):
    return E(req).explain.explain_terms(P(req), **ctx.body)


@R.add("GET", "/edu/glossary", permission="edu.use", feature="edu.explain", codes=["EDU019"])
def glossary(req, ctx):
    return E(req).explain.glossary(P(req), req.q("course_id"), req.q("language", "en"), req.q("q"))


@R.add("POST", "/edu/glossary", permission="edu.teach", feature="edu.explain", schema={"term": (str, True, {"min": 2, "max": 120}), "definition": (str, True, {"min": 5, "max": 1000}), "course_id": (str, False), "language": (str, False, {"default": "en"}),
       "simple_definition": (str, False), "example": (str, False)}, codes=["EDU019"])
def glossary_add(req, ctx):
    return Response(201, {"data": E(req).explain.add_glossary_term(P(req), **ctx.body)})


# ======================================================================================= questions (EDU012-EDU014, EDU017)
@R.add("POST", "/edu/courses/<cid>/items/generate", permission="edu.use", feature="edu.questions", schema={"kind": (str, False, {"default": "mcq", "choices": ["mcq", "short", "calc", "mixed"]}), "count": (int, False, {"default": 5, "min": 1, "max": 15}),
       "unit_id": (str, False), "concept": (str, False), "bloom_level": (str, False), "difficulty": (str, False, {"default": "medium", "choices": ["easy", "medium", "hard"]}), "document_ids": (list, False, {"max_items": 20}),
       "language": (str, False), "save": (bool, False, {"default": True})}, codes=["EDU012", "EDU013", "EDU014"])
def items_generate(req, ctx):
    b = dict(ctx.body)
    if P(req).role == "student":
        b["save"] = False                                # learners get practice drafts to try, never bank entries
    return E(req).questions.generate(P(req), req.params["cid"], **b)


@R.add("POST", "/edu/courses/<cid>/items", permission="edu.teach", feature="edu.questions", schema={"kind": (str, True, {"choices": ["mcq", "short", "calc"]}), "stem": (str, True, {"min": 10, "max": 1500}), "payload": (dict, True),
       "concept": (str, False), "unit_id": (str, False), "difficulty": (float, False, {"default": 0.5, "min": 0.02, "max": 0.98}), "bloom_level": (str, False), "approve": (bool, False, {"default": False})}, codes=["EDU013", "EDU014"])
def item_add(req, ctx):
    return Response(201, {"data": E(req).questions.add_item(P(req), req.params["cid"], **ctx.body)})


@R.add("GET", "/edu/courses/<cid>/items", permission="edu.use", feature="edu.questions", codes=["EDU012"])
def items_list(req, ctx):
    return E(req).questions.list_items(P(req), req.params["cid"], status=req.q("status"), kind=req.q("kind"), concept_id=req.q("concept_id"), limit=req.q("limit", 100, int))


@R.add("PUT", "/edu/items/<iid>/status", permission="edu.teach", feature="edu.questions", schema={"status": (str, True, {"choices": ["draft", "approved", "retired"]})}, codes=["EDU012"])
def item_status(req, ctx):
    return E(req).questions.set_status(P(req), req.params["iid"], ctx.body["status"])


@R.add("GET", "/edu/courses/<cid>/practice", permission="edu.use", feature="edu.questions", codes=["EDU012", "EDU009"])
def practice(req, ctx):
    kinds = req.q("kinds")
    return E(req).questions.practice_set(P(req), req.params["cid"], count=req.q("count", 5, int), concept=req.q("concept"), unit_id=req.q("unit"), strategy=req.q("strategy", "adaptive"), kinds=kinds.split(",") if kinds else None)


@R.add("POST", "/edu/items/<iid>/answer", permission="edu.use", feature="edu.questions", schema={"choice": (int, False), "response": (str, False, {"max": 6000}), "time_s": (float, False, {"min": 0, "max": 36000}), "hints_used": (int, False, {"default": 0, "min": 0, "max": 10})},
       codes=["EDU012", "EDU017", "EDU008"])
def item_answer(req, ctx):
    return E(req).questions.answer(P(req), req.params["iid"], **ctx.body)


@R.add("POST", "/edu/explain-answer", permission="edu.use", feature="edu.questions", schema={"item_id": (str, False), "choice": (int, False), "response": (str, False, {"max": 6000}), "question": (str, False, {"max": 3000}), "language": (str, False)}, codes=["EDU017"])
def explain_answer(req, ctx):
    return E(req).questions.explain_answer(P(req), **ctx.body)


@R.add("GET", "/edu/courses/<cid>/items/analysis", permission="edu.teach", feature="edu.questions", codes=["EDU013"])
def item_analysis(req, ctx):
    return E(req).questions.item_analysis(P(req), req.params["cid"], min_attempts=req.q("min_attempts", 8, int))


@R.add("POST", "/edu/courses/<cid>/cases", permission="edu.use", feature="edu.questions", schema={"topic": (str, False), "unit_id": (str, False), "concept": (str, False), "complexity": (str, False, {"default": "intermediate"}),
       "questions": (int, False, {"default": 4, "min": 3, "max": 8}), "context": (str, False, {"default": "kenyan_sme"}), "language": (str, False), "save": (bool, False, {"default": True})}, codes=["EDU015"])
def case_generate(req, ctx):
    return E(req).cases.generate_case(P(req), req.params["cid"], **ctx.body)


@R.add("POST", "/edu/courses/<cid>/practicals", permission="edu.use", feature="edu.questions", schema={"topic": (str, False), "unit_id": (str, False), "concept": (str, False), "duration_minutes": (int, False, {"default": 60, "min": 10, "max": 480}),
       "resources": (list, False, {"max_items": 20}), "group_size": (int, False, {"default": 1, "min": 1, "max": 12}), "language": (str, False), "save": (bool, False, {"default": True})}, codes=["EDU016"])
def practical_generate(req, ctx):
    return E(req).cases.generate_practical(P(req), req.params["cid"], **ctx.body)


# ======================================================================================= learner model, adaptive learning (EDU008, EDU009, EDU010, EDU011, EDU021)
@R.add("POST", "/edu/courses/<cid>/evidence", permission="edu.use", feature="edu.tutor", schema={"concept_id": (str, True), "correct": (float, True, {"min": 0, "max": 1}), "kind": (str, False, {"default": "self_report"}),
       "time_s": (float, False), "hints_used": (int, False, {"default": 0, "min": 0}), "misconception": (str, False, {"max": 200})}, codes=["EDU008", "EDU009"])
def evidence(req, ctx):
    return Response(201, {"data": E(req).mastery.record(P(req), course_id=req.params["cid"], **ctx.body)})


@R.add("GET", "/edu/courses/<cid>/mastery", permission="edu.use", feature="edu.tutor", codes=["EDU008", "EDU021"])
def mastery(req, ctx):
    return E(req).mastery.profile(P(req), req.params["cid"], req.q("user_id"))


@R.add("GET", "/edu/courses/<cid>/difficulties", permission="edu.use", feature="edu.tutor", codes=["EDU008"])
def difficulties(req, ctx):
    return E(req).mastery.identify_difficulties(P(req), req.params["cid"], req.q("user_id"))


@R.add("GET", "/edu/courses/<cid>/recommendations", permission="edu.use", feature="edu.planning", codes=["EDU009"])
def recommendations(req, ctx):
    return E(req).adaptive.recommend(P(req), req.params["cid"], limit=req.q("limit", 6, int), minutes_available=req.q("minutes", None, int))


@R.add("POST", "/edu/courses/<cid>/plans", permission="edu.use", feature="edu.planning", schema={"start": (str, False), "end": (str, False), "exam_date": (str, False), "availability": (dict, False), "minutes_per_day": (int, False, {"default": 60, "min": 10, "max": 600}),
       "session_minutes": (int, False, {"default": 40, "min": 10, "max": 120}), "exclude_dates": (list, False, {"max_items": 100}), "concept_ids": (list, False, {"max_items": 200}), "title": (str, False), "save": (bool, False, {"default": True})}, codes=["EDU010"])
def plan_create(req, ctx):
    return Response(201, {"data": E(req).adaptive.build_plan(P(req), req.params["cid"], **ctx.body)})


@R.add("GET", "/edu/plans", permission="edu.use", feature="edu.planning", codes=["EDU010"])
def plans(req, ctx):
    return E(req).adaptive.list_plans(P(req), req.q("course_id"))


@R.add("GET", "/edu/plans/<pid>", permission="edu.use", feature="edu.planning", codes=["EDU010"])
def plan_get(req, ctx):
    return E(req).adaptive.get_plan(P(req), req.params["pid"])


@R.add("POST", "/edu/plans/<pid>/sessions/<sid>", permission="edu.use", feature="edu.planning", schema={"done": (bool, False, {"default": True})}, codes=["EDU010"])
def plan_session(req, ctx):
    return E(req).adaptive.complete_session(P(req), req.params["pid"], req.params["sid"], done=ctx.body["done"])


@R.add("POST", "/edu/plans/<pid>/replan", permission="edu.use", feature="edu.planning", codes=["EDU010"])
def plan_replan(req, ctx):
    return E(req).adaptive.replan(P(req), req.params["pid"])


@R.add("POST", "/edu/courses/<cid>/revision", permission="edu.use", feature="edu.planning", schema={"kind": (str, False, {"default": "notes", "choices": ["notes", "flashcards", "cheatsheet", "mnemonics"]}), "concept": (str, False), "unit_id": (str, False),
       "weak_only": (bool, False, {"default": False}), "count": (int, False, {"default": 12, "min": 3, "max": 40}), "language": (str, False), "document_ids": (list, False), "save": (bool, False, {"default": True})}, codes=["EDU011"])
def revision(req, ctx):
    return E(req).adaptive.revision_pack(P(req), req.params["cid"], **ctx.body)


@R.add("GET", "/edu/courses/<cid>/progress", permission="edu.use", feature="edu.analytics", codes=["EDU021"])
def progress(req, ctx):
    return E(req).analytics.interpret(P(req), req.params["cid"], req.q("user_id"), language=req.q("language"), days=req.q("days", 30, int))


# ======================================================================================= knowledge map, outcomes, competencies (EDU004, EDU020, EDU027, EDU028)
@R.add("GET", "/edu/courses/<cid>/map", permission="edu.use", feature="edu.curriculum", codes=["EDU020"])
def kmap(req, ctx):
    return E(req).knowledgemap.map(P(req), req.params["cid"], unit_id=req.q("unit"))


@R.add("GET", "/edu/courses/<cid>/map/dot", permission="edu.use", feature="edu.curriculum", codes=["EDU020"])
def kmap_dot(req, ctx):
    return Response(200, raw=E(req).knowledgemap.to_dot(P(req), req.params["cid"]).encode(), content_type="text/vnd.graphviz; charset=utf-8")


@R.add("GET", "/edu/courses/<cid>/path", permission="edu.use", feature="edu.curriculum", codes=["EDU020", "EDU009"])
def kpath(req, ctx):
    if not req.q("target"):
        raise ValidationError("query parameter 'target' (concept) required")
    return E(req).knowledgemap.learning_path(P(req), req.params["cid"], req.q("target"), mastery_threshold=req.q("threshold", 0.7, float))


@R.add("POST", "/edu/courses/<cid>/concepts", permission="edu.teach", feature="edu.curriculum", schema={"name": (str, True, {"min": 2, "max": 120}), "unit_id": (str, False), "description": (str, False), "importance": (float, False, {"default": 0.5, "min": 0, "max": 1}),
       "prerequisites": (list, False, {"max_items": 20}), "aliases": (list, False, {"max_items": 10})}, codes=["EDU020"])
def concept_add(req, ctx):
    b = dict(ctx.body)
    return Response(201, {"data": E(req).knowledgemap.add_concept(P(req), req.params["cid"], b.pop("name"), **b)})


@R.add("POST", "/edu/courses/<cid>/concepts/edges", permission="edu.teach", feature="edu.curriculum", schema={"src": (str, True), "dst": (str, True), "kind": (str, False, {"default": "prerequisite", "choices": ["prerequisite", "related"]})}, codes=["EDU020"])
def edge_add(req, ctx):
    return Response(201, {"data": E(req).knowledgemap.add_edge(P(req), req.params["cid"], ctx.body["src"], ctx.body["dst"], kind=ctx.body["kind"])})


@R.add("POST", "/edu/courses/<cid>/map/propose", permission="edu.teach", feature="edu.curriculum", schema={"document_ids": (list, False, {"max_items": 10}), "text": (str, False, {"max": 60000}), "max_concepts": (int, False, {"default": 25, "min": 3, "max": 60}),
       "apply": (bool, False, {"default": False})}, codes=["EDU020"])
def map_propose(req, ctx):
    return E(req).knowledgemap.propose_from_text(P(req), req.params["cid"], **ctx.body)


@R.add("GET", "/edu/courses/<cid>/map/validate", permission="edu.teach", feature="edu.curriculum", codes=["EDU020"])
def map_validate(req, ctx):
    return E(req).knowledgemap.validate(P(req), req.params["cid"])


@R.add("POST", "/edu/courses/<cid>/outcomes/map", permission="edu.teach", feature="edu.curriculum", schema={"entries": (list, False, {"max_items": 500}), "include_bank": (bool, False, {"default": True}), "use_model": (bool, False, {"default": False})}, codes=["EDU027"])
def outcomes_map(req, ctx):
    return E(req).outcomes.map_outcomes(P(req), req.params["cid"], **ctx.body)


@R.add("POST", "/edu/courses/<cid>/competency/evidence", permission="edu.teach", feature="edu.competency", schema={"user_id": (str, True), "competency": (str, True), "criterion_code": (str, True), "outcome": (str, True, {"choices": ["competent", "not_yet"]}),
       "evidence_type": (str, False, {"default": "assessment"}), "note": (str, False, {"max": 1000})}, codes=["EDU004"])
def comp_evidence(req, ctx):
    return Response(201, {"data": E(req).outcomes.record_evidence(P(req), req.params["cid"], **ctx.body)})


@R.add("GET", "/edu/courses/<cid>/competency/status", permission="edu.use", feature="edu.competency", codes=["EDU004"])
def comp_status(req, ctx):
    return E(req).outcomes.status(P(req), req.params["cid"], req.q("user_id"))


@R.add("GET", "/edu/courses/<cid>/competency/<comp>/guidance", permission="edu.use", feature="edu.competency", codes=["EDU004"])
def comp_guidance(req, ctx):
    return E(req).outcomes.guidance(P(req), req.params["cid"], req.params["comp"], user_id=req.q("user_id"), suggest_tasks=req.q("tasks", "0") == "1", language=req.q("language"))


@R.add("GET", "/edu/courses/<cid>/competency/gaps", permission="edu.use", feature="edu.competency", codes=["EDU028"])
def comp_gaps(req, ctx):
    return E(req).outcomes.gap_analysis(P(req), req.params["cid"], user_id=req.q("user_id"))


@R.add("GET", "/edu/courses/<cid>/competency/cohort", permission="edu.teach", feature="edu.competency", codes=["EDU028"])
def comp_cohort(req, ctx):
    return E(req).outcomes.cohort_gaps(P(req), req.params["cid"])


# ======================================================================================= resources, references (EDU022, EDU030)
@R.add("POST", "/edu/resources", permission="edu.teach", feature="edu.curriculum", schema={"title": (str, True, {"min": 3, "max": 200}), "kind": (str, False, {"default": "reading"}), "course_id": (str, False), "concept": (str, False), "uri": (str, False),
       "document_id": (str, False), "language": (str, False, {"default": "en"}), "level": (str, False, {"default": "intermediate"}), "minutes": (int, False, {"min": 1}), "tags": (list, False, {"max_items": 20})}, codes=["EDU022"])
def resource_add(req, ctx):
    return Response(201, {"data": E(req).resources.add(P(req), **ctx.body)})


@R.add("POST", "/edu/resources/<rid>/rate", permission="edu.use", feature="edu.curriculum", schema={"stars": (int, True, {"min": 1, "max": 5})}, codes=["EDU022"])
def resource_rate(req, ctx):
    return E(req).resources.rate(P(req), req.params["rid"], ctx.body["stars"])


@R.add("POST", "/edu/resources/recommend", permission="edu.use", feature="edu.curriculum", schema={"query": (str, False, {"max": 300}), "course_id": (str, False), "concept": (str, False), "kinds": (list, False), "level": (str, False),
       "language": (str, False), "max_minutes": (int, False, {"min": 1}), "limit": (int, False, {"default": 8, "min": 1, "max": 25}), "include_kb": (bool, False, {"default": True})}, codes=["EDU022"])
def resource_recommend(req, ctx):
    return E(req).resources.recommend(P(req), **ctx.body)


REF = {"type": (str, False, {"default": "book"}), "authors": (list, False), "year": (str, False), "title": (str, False), "container": (str, False), "publisher": (str, False), "place": (str, False), "volume": (str, False), "issue": (str, False),
       "pages": (str, False), "doi": (str, False), "url": (str, False), "edition": (str, False), "editors": (list, False), "accessed": (str, False)}


@R.add("POST", "/edu/references/format", permission="edu.use", feature="edu.references", schema={"references": (list, True, {"max_items": 300}), "style": (str, True, {"choices": ["apa7", "harvard", "mla9", "ieee", "chicago"]}), "sort": (bool, False, {"default": True})}, codes=["EDU030"])
def ref_format(req, ctx):
    return E(req).references.format(ctx.body["references"], ctx.body["style"], sort=ctx.body["sort"])


@R.add("POST", "/edu/references/parse", permission="edu.use", feature="edu.references", schema={"text": (str, True, {"min": 15, "max": 2000}), "use_model": (bool, False, {"default": False})}, codes=["EDU030"])
def ref_parse(req, ctx):
    return E(req).references.parse(ctx.body["text"], use_model=ctx.body["use_model"], p=P(req))


@R.add("POST", "/edu/references/check", permission="edu.use", feature="edu.references", schema={"text": (str, True, {"max": 60000}), "style": (str, True, {"choices": ["apa7", "harvard", "mla9", "ieee", "chicago"]}), "references": (list, False, {"max_items": 300}),
       "collection": (str, False)}, codes=["EDU030"])
def ref_check(req, ctx):
    return E(req).references.check(P(req), ctx.body["text"], ctx.body["style"], refs=ctx.body.get("references"), collection=ctx.body.get("collection"))


@R.add("POST", "/edu/references/cite", permission="edu.use", feature="edu.references", schema={"reference": (dict, True), "style": (str, True, {"choices": ["apa7", "harvard", "mla9", "ieee", "chicago"]}), "page": (str, False), "narrative": (bool, False, {"default": False})}, codes=["EDU030"])
def ref_cite(req, ctx):
    from ..edu.references import in_text
    b = ctx.body
    return {"in_text": in_text(b["reference"], b["style"], page=b.get("page"), narrative=b["narrative"])}


@R.add("POST", "/edu/references/library", permission="edu.use", feature="edu.references", schema={"reference": (dict, True), "collection": (str, False, {"default": "default"})}, codes=["EDU030"])
def ref_save(req, ctx):
    return Response(201, {"data": E(req).references.save(P(req), ctx.body["reference"], collection=ctx.body["collection"])})


@R.add("GET", "/edu/references/library", permission="edu.use", feature="edu.references", codes=["EDU030"])
def ref_library(req, ctx):
    return E(req).references.collection(P(req), req.q("collection", "default"))


@R.add("DELETE", "/edu/references/library/<rid>", permission="edu.use", feature="edu.references", codes=["EDU030"])
def ref_delete(req, ctx):
    return E(req).references.delete(P(req), req.params["rid"])


@R.add("GET", "/edu/references/library/export", permission="edu.use", feature="edu.references", codes=["EDU030"])
def ref_export(req, ctx):
    return E(req).references.export(P(req), req.q("style", "apa7"), req.q("collection", "default"))


@R.add("GET", "/edu/references/doi", permission="edu.use", feature="edu.references", codes=["EDU030"])
def ref_doi(req, ctx):
    if not req.q("doi"):
        raise ValidationError("query parameter 'doi' required")
    return E(req).references.verify_doi(P(req), req.q("doi"))


# ======================================================================================= teaching (EDU023-EDU026) and artifacts
@R.add("POST", "/edu/courses/<cid>/lessons/outline", permission="edu.teach", feature="edu.teaching", schema={"topic": (str, False), "unit_id": (str, False), "concept": (str, False), "duration_minutes": (int, False, {"default": 60}),
       "framework": (str, False, {"default": "gagne", "choices": ["gagne", "5e", "direct", "flipped"]}), "objective_ids": (list, False, {"max_items": 20}), "language": (str, False), "save": (bool, False, {"default": True})}, codes=["EDU025"])
def lesson_outline(req, ctx):
    return E(req).teaching.outline(P(req), req.params["cid"], **ctx.body)


@R.add("POST", "/edu/courses/<cid>/lessons/plan", permission="edu.teach", feature="edu.teaching", schema={"outline_id": (str, False), "topic": (str, False), "unit_id": (str, False), "concept": (str, False), "duration_minutes": (int, False, {"default": 60}),
       "framework": (str, False, {"default": "gagne"}), "language": (str, False), "save": (bool, False, {"default": True})}, codes=["EDU024"])
def lesson_plan(req, ctx):
    return E(req).teaching.prepare_lesson(P(req), req.params["cid"], **ctx.body)


@R.add("POST", "/edu/courses/<cid>/materials", permission="edu.teach", feature="edu.teaching", schema={"kind": (str, True, {"choices": ["handout", "slides", "worksheet", "rubric", "lecture_notes", "quiz"]}), "topic": (str, False), "unit_id": (str, False),
       "concept": (str, False), "from_artifact": (str, False), "language": (str, False), "slides": (int, False, {"default": 8, "min": 3, "max": 20}), "level": (str, False, {"default": "intermediate"}), "save": (bool, False, {"default": True})}, codes=["EDU026"])
def materials(req, ctx):
    return E(req).teaching.materials(P(req), req.params["cid"], **ctx.body)


@R.add("POST", "/edu/courses/<cid>/assistant", permission="edu.teach", feature="edu.teaching", schema={"request": (str, True, {"min": 5, "max": 1500}), "language": (str, False)}, codes=["EDU023"])
def trainer_assistant(req, ctx):
    return E(req).teaching.assist(P(req), req.params["cid"], ctx.body["request"], language=ctx.body.get("language"))


@R.add("GET", "/edu/artifacts", permission="edu.use", feature="edu.teaching", codes=["EDU011", "EDU015", "EDU016", "EDU024", "EDU025", "EDU026"])
def artifacts(req, ctx):
    return E(req).artifacts.list(P(req), kind=req.q("kind"), course_id=req.q("course_id"), limit=req.q("limit", 50, int))


@R.add("GET", "/edu/artifacts/<aid>", permission="edu.use", feature="edu.teaching", codes=["EDU026"])
def artifact_get(req, ctx):
    return E(req).artifacts.get(P(req), req.params["aid"])


@R.add("GET", "/edu/artifacts/<aid>/versions", permission="edu.use", feature="edu.teaching", codes=["EDU026"])
def artifact_versions(req, ctx):
    return E(req).artifacts.versions(P(req), req.params["aid"])


@R.add("PUT", "/edu/artifacts/<aid>", permission="edu.use", feature="edu.teaching", schema={"content": (dict, True), "title": (str, False)}, codes=["EDU026"])
def artifact_edit(req, ctx):
    return E(req).artifacts.update_content(P(req), req.params["aid"], ctx.body["content"], title=ctx.body.get("title"))


@R.add("POST", "/edu/artifacts/<aid>/publish", permission="edu.teach", feature="edu.teaching", schema={"published": (bool, False, {"default": True})}, codes=["EDU026"])
def artifact_publish(req, ctx):
    return E(req).artifacts.publish(P(req), req.params["aid"], ctx.body["published"])


@R.add("GET", "/edu/artifacts/<aid>/export", permission="edu.use", feature="edu.teaching", codes=["EDU026"])
def artifact_export(req, ctx):
    data, mime, name = E(req).teaching.export(P(req), req.params["aid"], req.q("format", "docx"))
    return Response(200, raw=data, content_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ======================================================================================= analytics, integrity (EDU031, EDU029)
@R.add("GET", "/edu/courses/<cid>/analytics/me", permission="edu.use", feature="edu.analytics", codes=["EDU031"])
def analytics_me(req, ctx):
    return E(req).analytics.learner(P(req), req.params["cid"], req.q("user_id"), days=req.q("days", 30, int))


@R.add("GET", "/edu/courses/<cid>/analytics/cohort", permission="edu.analytics", feature="edu.analytics", codes=["EDU031"])
def analytics_cohort(req, ctx):
    return E(req).analytics.cohort(P(req), req.params["cid"], with_risk=req.q("risk", "1") == "1")


@R.add("POST", "/edu/courses/<cid>/integrity/windows", permission="edu.teach", feature="edu.qa", schema={"title": (str, True, {"min": 3, "max": 200}), "starts_at": (float, True), "ends_at": (float, True), "item_texts": (list, False, {"max_items": 200}),
       "policy": (str, False, {"default": "hints_only", "choices": ["hints_only", "refuse"]})}, codes=["EDU029", "EDU001"])
def window_create(req, ctx):
    return Response(201, {"data": E(req).integrity.register_window(P(req), req.params["cid"], **ctx.body)})


@R.add("GET", "/edu/courses/<cid>/integrity/windows", permission="edu.use", feature="edu.qa", codes=["EDU029"])
def window_list(req, ctx):
    return E(req).integrity.windows(P(req), req.params["cid"], live_only=req.q("live", "0") == "1")


@R.add("DELETE", "/edu/integrity/windows/<wid>", permission="edu.teach", feature="edu.qa", codes=["EDU029"])
def window_delete(req, ctx):
    return E(req).integrity.delete_window(P(req), req.params["wid"])


@R.add("GET", "/edu/courses/<cid>/integrity/events", permission="edu.teach", feature="edu.qa", codes=["EDU029"])
def integrity_events(req, ctx):
    return E(req).integrity.events(P(req), req.params["cid"], req.q("limit", 100, int))


@R.add("POST", "/edu/ask", permission="edu.use", feature="edu.qa", schema={"question": (str, True, {"min": 5, "max": 4000}), "course_id": (str, False), "language": (str, False), "allow_general": (bool, False)}, codes=["EDU029", "EDU003"])
def ask(req, ctx):
    return req.environ["silas.app"].gateway.idempotent(ctx, lambda: E(req).qa.ask(P(req), ctx.body["question"], course_id=ctx.body.get("course_id"), language=ctx.body.get("language"), allow_general=ctx.body.get("allow_general")))


# ======================================================================================= feedback (EDU032)
RUBRIC = {"title": (str, True, {"min": 3, "max": 200}), "criteria": (list, True, {"max_items": 12}), "course_id": (str, False)}


@R.add("POST", "/edu/rubrics", permission="edu.teach", feature="edu.analytics", schema=RUBRIC, codes=["EDU032"])
def rubric_create(req, ctx):
    return Response(201, {"data": E(req).feedback.create_rubric(P(req), **ctx.body)})


@R.add("GET", "/edu/rubrics", permission="edu.use", feature="edu.analytics", codes=["EDU032"])
def rubrics(req, ctx):
    return E(req).feedback.rubrics(P(req), req.q("course_id"))


@R.add("GET", "/edu/rubrics/<rid>", permission="edu.use", feature="edu.analytics", codes=["EDU032"])
def rubric_get(req, ctx):
    return E(req).feedback.rubric(P(req), req.params["rid"])


@R.add("POST", "/edu/feedback", permission="edu.use", feature="edu.analytics", schema={"text": (str, True, {"min": 100, "max": 30000}), "rubric_id": (str, False), "criteria": (list, False, {"max_items": 12}), "task": (str, False, {"max": 1000}),
       "user_id": (str, False), "language": (str, False), "release": (bool, False, {"default": False})}, codes=["EDU032"])
def feedback(req, ctx):
    return Response(201, {"data": E(req).feedback.generate(P(req), **ctx.body)})


@R.add("GET", "/edu/feedback", permission="edu.use", feature="edu.analytics", codes=["EDU032"])
def feedback_history(req, ctx):
    return E(req).feedback.history(P(req), req.q("limit", 20, int))


@R.add("GET", "/edu/feedback/<fid>", permission="edu.use", feature="edu.analytics", codes=["EDU032"])
def feedback_get(req, ctx):
    return E(req).feedback.view(P(req), req.params["fid"])


@R.add("POST", "/edu/feedback/<fid>/release", permission="edu.teach", feature="edu.analytics", codes=["EDU032"])
def feedback_release(req, ctx):
    return E(req).feedback.release(P(req), req.params["fid"])


# ======================================================================================= language and accessibility (EDU033, EDU034)
@R.add("POST", "/edu/language/detect", permission="edu.use", feature="edu.language", schema={"text": (str, True, {"min": 1, "max": 5000})}, codes=["EDU033"])
def lang_detect(req, ctx):
    return E(req).language.detect(ctx.body["text"])


@R.add("POST", "/edu/language/translate", permission="edu.use", feature="edu.language", schema={"text": (str, True, {"min": 1, "max": 12000}), "target": (str, True, {"max": 5}), "source": (str, False), "course_id": (str, False), "keep_terms": (list, False, {"max_items": 50}),
       "verify": (bool, False, {"default": False})}, codes=["EDU033"])
def lang_translate(req, ctx):
    return E(req).language.translate(P(req), ctx.body["text"], ctx.body["target"], source=ctx.body.get("source"), course_id=ctx.body.get("course_id"), keep_terms=ctx.body.get("keep_terms"), verify=ctx.body["verify"])


@R.add("POST", "/edu/language/explain", permission="edu.use", feature="edu.language", schema={"topic": (str, True, {"min": 2, "max": 300}), "languages": (list, False, {"max_items": 3}), "course_id": (str, False), "level": (str, False, {"choices": LEVELS})}, codes=["EDU033", "EDU006"])
def lang_explain(req, ctx):
    return E(req).language.bilingual_explain(P(req), ctx.body["topic"], languages=ctx.body.get("languages"), course_id=ctx.body.get("course_id"), level=ctx.body.get("level"))


@R.add("POST", "/edu/language/glossary", permission="edu.teach", feature="edu.language", schema={"term": (str, True, {"min": 2, "max": 120}), "language": (str, True, {"max": 5}), "translation": (str, True, {"min": 1, "max": 200}), "course_id": (str, False)}, codes=["EDU033"])
def lang_glossary_add(req, ctx):
    return Response(201, {"data": E(req).language.add_translation(P(req), **ctx.body)})


@R.add("GET", "/edu/language/glossary", permission="edu.use", feature="edu.language", codes=["EDU033"])
def lang_glossary(req, ctx):
    return E(req).language.bilingual_glossary(P(req), req.q("language", "sw"), req.q("course_id"))


NEEDS = ["plain", "dyslexia", "screen_reader", "chunked", "speech"]


@R.add("PUT", "/edu/accessibility/preferences", permission="edu.use", feature="edu.accessibility", schema={"needs": (list, True, {"max_items": 5}), "language": (str, False), "target_grade": (float, False, {"min": 3, "max": 14})}, codes=["EDU034"])
def acc_prefs_set(req, ctx):
    return E(req).accessibility.set_preferences(P(req), **ctx.body)


@R.add("GET", "/edu/accessibility/preferences", permission="edu.use", feature="edu.accessibility", codes=["EDU034"])
def acc_prefs(req, ctx):
    return E(req).accessibility.get_preferences(P(req))


@R.add("POST", "/edu/accessibility/adapt", permission="edu.use", feature="edu.accessibility", schema={"text": (str, True, {"min": 10, "max": 20000}), "needs": (list, False, {"max_items": 5}), "target_grade": (float, False, {"default": 7.0, "min": 3, "max": 14})}, codes=["EDU034"])
def acc_adapt(req, ctx):
    needs = ctx.body.get("needs") or E(req).accessibility.get_preferences(P(req))["needs"]
    if not needs:
        raise ValidationError("pass 'needs' or save your accessibility preferences first")
    return E(req).accessibility.adapt(P(req), ctx.body["text"], needs, target_grade=ctx.body["target_grade"])


@R.add("POST", "/edu/accessibility/speech", permission="edu.use", feature="edu.accessibility", schema={"text": (str, True, {"min": 1, "max": 30000}), "lang": (str, False, {"default": "en-GB"})}, codes=["EDU034"])
def acc_speech(req, ctx):
    return E(req).accessibility.speech(ctx.body["text"], lang=ctx.body["lang"])


@R.add("POST", "/edu/accessibility/alt-text", permission="edu.use", feature="edu.accessibility", schema={"image_b64": (str, True, {"min": 100}), "context": (str, False, {"max": 500}), "language": (str, False)}, codes=["EDU034"])
def acc_alt(req, ctx):
    return E(req).accessibility.alt_text(P(req), ctx.body["image_b64"], context=ctx.body.get("context", ""), language=ctx.body.get("language"))


# ======================================================================================= summarisation (EDU035)
@R.add("POST", "/edu/summarize", permission="edu.use", feature="edu.summarize", schema={"text": (str, False, {"max": 400000}), "document_ids": (list, False, {"max_items": 10}), "style": (str, False, {"default": "bullets"}),
       "method": (str, False, {"default": "auto", "choices": ["auto", "extractive", "abstractive"]}), "target_words": (int, False, {"min": 20, "max": 1500}), "objectives": (list, False, {"max_items": 12}), "course_id": (str, False),
       "language": (str, False), "save": (bool, False, {"default": False})}, codes=["EDU035"])
def summarize(req, ctx):
    return E(req).summarize.summarize(P(req), **ctx.body)
