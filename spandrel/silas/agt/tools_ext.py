"""Agent tools contributed by the other SILAS services (ANA, DOC, RES, EDU, INS).

Each tool is a thin, *typed* wrapper over a service method the person could call themselves: it runs as the person the agent acts for, with that person's role and permissions, so an
agent can never do more than its user.  The wrappers do three things the raw services do not:

* limit what flows back into the model - long text is cut, large tables are summarised to their shape and first rows, and every output is marked untrusted where it contains text written by
  other people (documents, datasets, notices), so the engine's injection screening applies;
* keep side effects explicit - everything here is read-only or computes without saving (``save=False``), except the two tools that open a service request or start a workflow case, which are
  marked as writes and require approval by default;
* turn the services' typed errors into messages the model can act on (what was missing or wrong), without exposing internals.

``install_extension_tools`` registers them; services that are not installed are skipped.
"""
from __future__ import annotations

import json
from typing import Any

from ..errors import NotFound, SilasError as AppError, ValidationError
from .tools import Tool, _INT, _STR, S

MAX_TEXT = 6000
MAX_ROWS = 20
ANA_SAFE_KINDS = ("describe", "quality", "missing", "outliers", "correlation", "frequency", "crosstab", "group_describe", "trend", "compare_groups", "kpi", "insights", "stat_test", "explain", "inst_enrolment",
                  "inst_retention", "inst_scorecard", "academic", "benchmark", "forecast")


# --------------------------------------------------------------------------- output shaping
def trim(value: Any, *, text: int = MAX_TEXT, rows: int = MAX_ROWS, depth: int = 0) -> Any:
    """Bounds a structure for the model: long strings are cut, long lists keep their first rows and say how many were dropped, deep nesting is flattened to text."""
    if depth > 5:
        return json.dumps(value, default=str)[:300]
    if isinstance(value, str):
        return value if len(value) <= text else value[:text] + f"… [{len(value) - text} more characters]"
    if isinstance(value, dict):
        return {str(k): trim(v, text=text, rows=rows, depth=depth + 1) for k, v in list(value.items())[:60]}
    if isinstance(value, (list, tuple)):
        out = [trim(v, text=text, rows=rows, depth=depth + 1) for v in value[:rows]]
        if len(value) > rows:
            out.append({"_omitted_items": len(value) - rows})
        return out
    if isinstance(value, float):
        return round(value, 6)
    return value


def guarded(fn):
    """Runs a handler and converts service errors into a ValidationError whose message says what to fix; unexpected errors are left to the engine (which logs them)."""
    def wrapper(ctx, a):
        try:
            return trim(fn(ctx, a))
        except NotFound as exc:
            raise ValidationError(f"not found: {exc.message}") from exc
        except AppError:
            raise
    wrapper.__name__ = fn.__name__
    return wrapper


def _svc(ctx, name: str):
    svc = getattr(ctx.app, name, None)
    if svc is None:
        raise ValidationError(f"the {name.upper()} service is not installed")
    return svc


# --------------------------------------------------------------------------- ANA
@guarded
def ana_datasets(ctx, a):
    rows = _svc(ctx, "ana").store.list(ctx.principal, q=a.get("query"), limit=int(a.get("limit", 15)))
    return {"datasets": [{"id": r["id"], "name": r.get("name"), "rows": r.get("rows"), "columns": r.get("columns"), "updated_at": r.get("updated_at")} for r in rows]}


@guarded
def ana_run(ctx, a):
    kind = a["kind"]
    if kind not in ANA_SAFE_KINDS:
        raise ValidationError(f"agents may run these analyses: {', '.join(ANA_SAFE_KINDS)}")
    res = _svc(ctx, "ana").engine.run(ctx.principal, kind, a["dataset_id"], a.get("params") or {}, save=False, label="agent")
    return {"kind": kind, "dataset_id": a["dataset_id"], "result": res}


@guarded
def ana_nlq(ctx, a):
    res = _svc(ctx, "ana").engine.run(ctx.principal, "nlq", a["dataset_id"], {"question": a["question"]}, save=False, label="agent")
    return {"question": a["question"], "result": res}


@guarded
def ana_document(ctx, a):
    return _svc(ctx, "ana").engine.document(ctx.principal, a["dataset_id"], draft_with_model=False, save=False)


# --------------------------------------------------------------------------- DOC
@guarded
def doc_list(ctx, a):
    r = _svc(ctx, "doc").reader.list(ctx.principal, query=a.get("query"), limit=int(a.get("limit", 15)))
    items = r.get("items", r) if isinstance(r, dict) else r
    return {"documents": [{"id": d.get("id"), "title": d.get("title") or d.get("name"), "pages": d.get("pages"), "classification": d.get("classification")} for d in items]}


@guarded
def doc_read(ctx, a):
    r = _svc(ctx, "doc").reader.read(ctx.principal, a["file_id"], offset=int(a.get("offset", 0)), limit=int(a.get("limit", 4000)), section=a.get("section"))
    return {"file_id": a["file_id"], "text": r.get("text"), "offset": r.get("offset"), "total_chars": r.get("total_chars"), "next_offset": r.get("next_offset")}


@guarded
def doc_search(ctx, a):
    return _svc(ctx, "doc").search.search(ctx.principal, a["query"], limit=int(a.get("limit", 8)))


@guarded
def doc_ask(ctx, a):
    r = _svc(ctx, "doc").generate.ask(ctx.principal, a["file_id"], a["question"], k=int(a.get("k", 6)))
    return {"answer": r.get("answer"), "citations": r.get("citations") or r.get("sources"), "grounded": r.get("grounded"), "model_used": r.get("model_used")}


@guarded
def doc_summarize(ctx, a):
    r = _svc(ctx, "doc").generate.summarize(ctx.principal, a["file_id"], style=a.get("style", "tldr"), length=a.get("length", "medium"), section=a.get("section"))
    return {"summary": r.get("summary") or r.get("text"), "method": r.get("method"), "key_points": r.get("key_points")}


@guarded
def doc_compare(ctx, a):
    return _svc(ctx, "doc").generate.compare(ctx.principal, a["a_id"], a["b_id"], narrate=False)


# --------------------------------------------------------------------------- RES
@guarded
def res_stats(ctx, a):
    return _svc(ctx, "res").integrity.stats(ctx.principal, a["text"], alpha=float(a.get("alpha", 0.05)))


@guarded
def res_grim(ctx, a):
    return _svc(ctx, "res").integrity.grim(ctx.principal, float(a["mean"]), int(a["n"]), a.get("decimals"), int(a.get("items", 1)))


@guarded
def res_digits(ctx, a):
    return _svc(ctx, "res").integrity.digits(ctx.principal, [float(x) for x in a["values"]])


@guarded
def res_assess_source(ctx, a):
    return _svc(ctx, "res").reliability.assess_text(ctx.principal, {"url": a.get("url"), "title": a.get("title"), "published_at": a.get("published_at")}, a["text"], a.get("topic"))


@guarded
def res_project_ask(ctx, a):
    r = _svc(ctx, "res").assistant.ask(ctx.principal, a["project_id"], a["question"], k=int(a.get("k", 6)))
    return {"answer": r.get("answer"), "citations": r.get("citations"), "evidence_used": r.get("evidence_used")}


@guarded
def res_gaps(ctx, a):
    return _svc(ctx, "res").evidence.gaps(ctx.principal, a["project_id"], use_model=False)


@guarded
def res_contradictions(ctx, a):
    return {"contradictions": _svc(ctx, "res").evidence.contradictions(ctx.principal, a["project_id"], status=a.get("status"))}


# --------------------------------------------------------------------------- EDU
@guarded
def edu_explain(ctx, a):
    r = _svc(ctx, "edu").explain.explain(ctx.principal, topic=a["topic"], course_id=a.get("course_id"), level=a.get("level"), language=a.get("language"))
    return {"explanation": r.get("explanation") or r.get("text"), "sources": r.get("sources"), "grounded": r.get("grounded")}


@guarded
def edu_simplify(ctx, a):
    r = _svc(ctx, "edu").explain.simplify(ctx.principal, a["text"], target_grade=float(a.get("target_grade", 8.0)))
    return {"text": r.get("text") or r.get("simplified"), "reading_grade_before": r.get("grade_before"), "reading_grade_after": r.get("grade_after"), "terms_kept": r.get("kept_terms")}


@guarded
def edu_qa(ctx, a):
    r = _svc(ctx, "edu").qa.ask(ctx.principal, a["question"], course_id=a.get("course_id"), language=a.get("language"))
    return {"answer": r.get("answer"), "sources": r.get("sources"), "grounded": r.get("grounded"), "confidence": r.get("confidence")}


@guarded
def edu_glossary(ctx, a):
    return {"terms": _svc(ctx, "edu").explain.glossary(ctx.principal, a.get("course_id"), a.get("language", "en"), a.get("query"))}


@guarded
def edu_detect_language(ctx, a):
    return _svc(ctx, "edu").language.detect(a["text"])


# --------------------------------------------------------------------------- INS
def _ins(ctx):
    return _svc(ctx, "ins")


@guarded
def ins_ask(ctx, a):
    r = _ins(ctx).assistant.ask(ctx.principal, a["question"], domain=a.get("domain"), session_id=a.get("session_id") or (getattr(ctx.run, "id", None) if ctx.run else None))
    return {"answer": r["answer"], "status": r["status"], "domain": r["domain"], "confidence": r["confidence"], "office": r["office"], "sources": r["sources"][:6], "warnings": r["warnings"][:3]}


@guarded
def ins_calendar(ctx, a):
    cal = _ins(ctx).calendar
    what = a.get("what", "upcoming")
    if what == "term_status":
        return cal.term_status(ctx.principal)
    if what == "deadlines":
        return {"deadlines": cal.deadlines(ctx.principal, days=int(a.get("days", 30)), programme=a.get("programme"))}
    return {"events": cal.upcoming(ctx.principal, days=int(a.get("days", 30)), category=a.get("category"), programme=a.get("programme"), limit=int(a.get("limit", 10)))}


@guarded
def ins_fees(ctx, a):
    f = _ins(ctx).fees
    what = a["what"]
    if what == "schedule":
        return f.schedule(ctx.principal, programme=a.get("programme"), level=a.get("level"), academic_year=a.get("academic_year"))
    if what == "refund":
        return f.refund(ctx.principal, a["amount"], int(a["days_since_start"]))
    if what == "instalments":
        return f.instalment_plan(ctx.principal, a["amount"], count=a.get("count"), first_percent=a.get("first_percent"))
    if what == "balance":
        return f.balance_check(ctx.principal, total_due=a["amount"], paid=a.get("paid", 0))
    raise ValidationError("what must be schedule, refund, instalments or balance")


@guarded
def ins_eligibility(ctx, a):
    return _ins(ctx).admissions.check_eligibility(ctx.principal, a["programme"], a["qualifications"])


@guarded
def ins_assessment(ctx, a):
    ex = _ins(ctx).exams
    what = a["what"]
    if what == "result":
        return ex.compute_result(ctx.principal, a["marks"], scheme=a.get("scheme"), course_code=a.get("course"))
    if what == "required_exam_mark":
        return ex.required_exam_mark(ctx.principal, a["marks"], scheme=a.get("scheme"), course_code=a.get("course"), target=a.get("target"))
    if what == "gpa":
        return ex.gpa(ctx.principal, a["courses"], a.get("scale"))
    raise ValidationError("what must be result, required_exam_mark or gpa")


@guarded
def ins_programme(ctx, a):
    pg = _ins(ctx).programmes
    if a.get("course"):
        return {"course": pg.course_info(ctx.principal, a["course"]), "prerequisite_chain": pg.prerequisite_chain(ctx.principal, a["course"])["sequence"]}
    if a.get("programme"):
        return {"programme": pg.programme_info(ctx.principal, a["programme"]), "structure": pg.structure(ctx.principal, a["programme"])}
    return {"programmes": pg.list_programmes(ctx.principal, level=a.get("level"))}


@guarded
def ins_navigate(ctx, a):
    return _ins(ctx).navigation.path(ctx.principal, a["goal"], completed=a.get("completed") or [])


@guarded
def ins_faq(ctx, a):
    return _ins(ctx).faq.list(ctx.principal, q=a["query"], limit=int(a.get("limit", 5)))


@guarded
def ins_policy_rules(ctx, a):
    return _ins(ctx).kb.policy_rules(ctx.principal, a["topic"])


@guarded
def ins_explain_notice(ctx, a):
    return _ins(ctx).announcements.explain(ctx.principal, a["text"], language=a.get("language", "en"))


@guarded
def ins_open_request(ctx, a):
    return _ins(ctx).desk.create(ctx.principal, a["kind"], a["subject"], a["body"], category=a.get("category"), priority=a.get("priority"))


@guarded
def ins_start_case(ctx, a):
    return _ins(ctx).processes.start_case(ctx.principal, a["process"], a.get("data") or {})


@guarded
def ins_my_tasks(ctx, a):
    ins = _ins(ctx)
    return {"tasks": ins.processes.my_tasks(ctx.principal), "cases": [{"ref": c["ref"], "process": c["process_name"], "next": (c["next_action"] or {}).get("text")} for c in ins.processes.mine(ctx.principal, status="open")]}


_ID = lambda: _STR(80)
_OBJ = {"type": "object"}
_ARR = {"type": "array"}


def build_tools(app) -> list[Tool]:
    tools: list[Tool] = []
    if getattr(app, "ana", None):
        tools += [
            Tool("ana.datasets", "List the datasets the user can analyse (id, name, size).", S(query=_STR(120, req=False), limit=_INT(1, 50)), ana_datasets, permission="ana.use", side_effect="read"),
            Tool("ana.run", "Run a read-only analysis on a dataset (describe, quality, missing, outliers, correlation, frequency, trend, compare_groups, kpi, stat_test, forecast ...). Results are not saved.",
                 S(kind=_STR(40), dataset_id=_ID(), params=_OBJ), ana_run, permission="ana.use", side_effect="read", untrusted_output=True, timeout_s=60),
            Tool("ana.ask", "Ask a plain-language question about one dataset; the answer is computed from the data, not guessed.", S(dataset_id=_ID(), question=_STR(400)), ana_nlq, permission="ana.use", untrusted_output=True, timeout_s=60),
            Tool("ana.document", "Describe a dataset's columns, types, ranges and quality notes (a data dictionary).", S(dataset_id=_ID()), ana_document, permission="ana.use", untrusted_output=True),
        ]
    if getattr(app, "doc", None):
        tools += [
            Tool("doc.list", "List documents the user can read.", S(query=_STR(120, req=False), limit=_INT(1, 50)), doc_list, permission="doc.use"),
            Tool("doc.read", "Read part of a document (use offset/limit to page; returns the next offset).", S(file_id=_ID(), offset=_INT(0, 10_000_000), limit=_INT(200, 8000), section=_STR(120, req=False)), doc_read, permission="doc.use", untrusted_output=True),
            Tool("doc.search", "Search across the user's documents for passages.", S(query=_STR(300), limit=_INT(1, 20)), doc_search, permission="doc.use", untrusted_output=True),
            Tool("doc.ask", "Ask a question about one document; the answer quotes the passages it relies on.", S(file_id=_ID(), question=_STR(500), k=_INT(1, 12)), doc_ask, permission="doc.use", untrusted_output=True, timeout_s=60),
            Tool("doc.summarize", "Summarise a document or one section of it.", S(file_id=_ID(), style={"type": "string", "enum": ["tldr", "bullets", "executive", "detailed"]}, length={"type": "string", "enum": ["short", "medium", "long"]},
                                                                                   section=_STR(120, req=False)), doc_summarize, permission="doc.use", untrusted_output=True, timeout_s=90),
            Tool("doc.compare", "Compare two documents (or two versions) and list what was added, removed and changed.", S(a_id=_ID(), b_id=_ID()), doc_compare, permission="doc.use", untrusted_output=True),
        ]
    if getattr(app, "res", None):
        tools += [
            Tool("res.stats_check", "Check statistics reported in a text for consistency (test statistic, degrees of freedom and p-value agree).", S(text=_STR(20000), alpha={"type": "number", "minimum": 0.001, "maximum": 0.2}), res_stats, permission="res.use", side_effect="none"),
            Tool("res.grim", "GRIM test: can this mean be produced by integer data of this sample size?", S(mean={"type": "number", "_req": True}, n=_INT(1, 100000, True), decimals=_INT(0, 6), items=_INT(1, 50)), res_grim, permission="res.use", side_effect="none"),
            Tool("res.digit_check", "Check the last-digit distribution of reported values for signs of fabrication.", S(values={"type": "array", "items": {"type": "number"}, "maxItems": 2000, "_req": True}), res_digits, permission="res.use", side_effect="none"),
            Tool("res.assess_source", "Grade how reliable a source is from its text, address and date.", S(text=_STR(30000), url=_STR(2000, req=False), title=_STR(300, req=False), published_at=_STR(40, req=False), topic=_STR(200, req=False)), res_assess_source, permission="res.use", untrusted_output=True),
            Tool("res.project_ask", "Ask a question of a research project's collected evidence.", S(project_id=_ID(), question=_STR(500), k=_INT(1, 12)), res_project_ask, permission="res.use", untrusted_output=True, timeout_s=60),
            Tool("res.gaps", "List themes in a research project that have too little evidence.", S(project_id=_ID()), res_gaps, permission="res.use", untrusted_output=True),
            Tool("res.contradictions", "List contradictions found between a project's sources.", S(project_id=_ID(), status={"type": "string", "enum": ["open", "resolved", "dismissed"]}), res_contradictions, permission="res.use", untrusted_output=True),
        ]
    if getattr(app, "edu", None):
        tools += [
            Tool("edu.explain", "Explain a topic for a learner, grounded in the course's approved materials when available.", S(topic=_STR(300), course_id=_STR(80, req=False), level=_STR(40, req=False), language=_STR(10, req=False)), edu_explain, permission="edu.use", untrusted_output=True, timeout_s=60),
            Tool("edu.simplify", "Rewrite a text at an easier reading level while keeping named terms.", S(text=_STR(12000), target_grade={"type": "number", "minimum": 3, "maximum": 14}), edu_simplify, permission="edu.use", untrusted_output=True, timeout_s=60),
            Tool("edu.qa", "Answer a course question from approved course materials, with sources.", S(question=_STR(500), course_id=_STR(80, req=False), language=_STR(10, req=False)), edu_qa, permission="edu.use", untrusted_output=True, timeout_s=60),
            Tool("edu.glossary", "Look up course glossary terms.", S(course_id=_STR(80, req=False), language=_STR(10, req=False), query=_STR(120, req=False)), edu_glossary, permission="edu.use", side_effect="none"),
            Tool("edu.detect_language", "Detect the language of a text (English, Kiswahili and others).", S(text=_STR(5000)), edu_detect_language, permission="edu.use", side_effect="none"),
        ]
    if getattr(app, "ins", None):
        tools += [
            Tool("ins.ask", "Ask the institutional assistant about the college: calendar, programmes, admissions, fees, exams, library, ICT, policy. Answers come only from approved records and documents, with sources.",
                 S(question=_STR(1500), domain=_STR(40, req=False), session_id=_STR(80, req=False)), ins_ask, permission="ins.use", untrusted_output=True, timeout_s=60),
            Tool("ins.calendar", "Academic calendar: upcoming events, deadlines or the current term status.", S(what={"type": "string", "enum": ["upcoming", "deadlines", "term_status"]}, days=_INT(1, 365), category=_STR(30, req=False), programme=_STR(60, req=False), limit=_INT(1, 50)),
                 ins_calendar, permission="ins.use", side_effect="none"),
            Tool("ins.fees", "Fee calculations from approved fee records and policy: schedule, refund, instalments or balance.",
                 S(what={"type": "string", "enum": ["schedule", "refund", "instalments", "balance"], "_req": True}, programme=_STR(60, req=False), level=_STR(30, req=False), academic_year=_STR(9, req=False), amount={"type": ["number", "string"]},
                   days_since_start=_INT(-365, 3650), count=_INT(1, 12), first_percent={"type": "number", "minimum": 0, "maximum": 100}, paid={"type": ["number", "string"]}), ins_fees, permission="ins.use", side_effect="none"),
            Tool("ins.eligibility", "Check entry requirements for a programme against stated grades (guidance only).", S(programme=_STR(80), qualifications=dict(_OBJ, _req=True)), ins_eligibility, permission="ins.use", side_effect="none"),
            Tool("ins.assessment", "Exact assessment arithmetic: weighted course result, the exam mark still needed, or GPA.", S(what={"type": "string", "enum": ["result", "required_exam_mark", "gpa"], "_req": True}, marks=_OBJ, courses=_ARR,
                                                                                                                      scheme=_STR(80, req=False), course=_STR(20, req=False), target={"type": "number", "minimum": 1, "maximum": 100}, scale=_STR(80, req=False)), ins_assessment, permission="ins.use", side_effect="none"),
            Tool("ins.programme", "Programme or course information: structure, duration, prerequisites.", S(programme=_STR(80, req=False), course=_STR(20, req=False), level=_STR(30, req=False)), ins_programme, permission="ins.use", side_effect="none"),
            Tool("ins.navigate", "How to get a college service done: the ordered steps, offices, documents, fees and whether each office is open now.", S(goal=_STR(120), completed={"type": "array", "items": {"type": "string"}, "maxItems": 20}), ins_navigate, permission="ins.use", side_effect="none"),
            Tool("ins.faq", "Search the published FAQ.", S(query=_STR(300), limit=_INT(1, 10)), ins_faq, permission="ins.use", side_effect="none", untrusted_output=True),
            Tool("ins.policy_rules", "List the obligations, prohibitions and entitlements an approved policy states about a topic, with clause numbers.", S(topic=_STR(300)), ins_policy_rules, permission="ins.use", side_effect="none", untrusted_output=True),
            Tool("ins.explain_notice", "Extract and explain a college notice: who, what, when, where, cost, contacts and whether it applies to the user.", S(text=_STR(20000), language={"type": "string", "enum": ["en", "sw"]}), ins_explain_notice, permission="ins.use", side_effect="none", untrusted_output=True),
            Tool("ins.my_tasks", "The user's open workflow cases and the tasks waiting for them.", S(), ins_my_tasks, permission="ins.use", side_effect="read"),
            Tool("ins.open_request", "Open a service request with a college office on the user's behalf (a person must approve first).",
                 S(kind={"type": "string", "enum": ["student_support", "registrar", "ict", "library", "trainer_support", "quality"], "_req": True}, subject=_STR(200), body=_STR(4000), category=_STR(60, req=False),
                   priority={"type": "string", "enum": ["low", "normal", "high"]}), ins_open_request, permission="ins.use", side_effect="external", requires_approval=True, max_calls_per_run=2),
            Tool("ins.start_case", "Start an institutional workflow case (leave, deferment, purchase ...) for the user (a person must approve first).", S(process=_STR(80), data=_OBJ), ins_start_case, permission="ins.use", side_effect="write", requires_approval=True, max_calls_per_run=1),
        ]
    return tools


def install_extension_tools(app) -> list[str]:
    """Registers every available tool; returns their names.  Called after all services are installed."""
    registry = app.agt.tools
    names = []
    for t in build_tools(app):
        t.source = t.name.split(".")[0]
        try:
            registry.register_extension(t)
            names.append(t.name)
        except ValidationError:
            continue
    return names
