"""REST surface of the RES microservice (RES001-RES030).  Mounted under /api/v1/res/..."""
from __future__ import annotations

from ..errors import ValidationError
from .framework import Response, Router

R = Router()
STYLES = ["apa7", "harvard", "mla9", "ieee", "chicago", "vancouver"]


def S(req):
    return req.environ["silas.app"].res


def P(req):
    return req.principal


def _int(req, name, default, lo=0, hi=10**9):
    try:
        return max(lo, min(hi, int(req.q(name, str(default)))))
    except ValueError:
        raise ValidationError(f"{name} must be an integer")


def _download(data: bytes, mime: str, name: str) -> Response:
    return Response(200, raw=data, content_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ======================================================================================= RES024 workspace
@R.add("POST", "/res/projects", permission="res.use", feature="res.workspace", schema={"title": (str, True, {"min": 3, "max": 200}), "description": (str, False, {"default": "", "max": 2000}), "discipline": (str, False, {"max": 60}), "settings": (dict, False)}, codes=["RES024"])
def proj_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).workspace.create(P(req), b["title"], description=b["description"], discipline=b.get("discipline"), settings=b.get("settings"))})


@R.add("GET", "/res/projects", permission="res.use", feature="res.workspace", codes=["RES024"])
def proj_list(req, ctx):
    return S(req).workspace.list(P(req), status=req.q("status"))


@R.add("GET", "/res/projects/<pid>", permission="res.use", feature="res.workspace", codes=["RES024"])
def proj_get(req, ctx):
    return S(req).workspace.get(P(req), req.params["pid"])


@R.add("PATCH", "/res/projects/<pid>", permission="res.use", feature="res.workspace", schema={"title": (str, False, {"max": 200}), "description": (str, False, {"max": 2000}), "discipline": (str, False, {"max": 60}), "settings": (dict, False)}, codes=["RES024"])
def proj_update(req, ctx):
    return S(req).workspace.update(P(req), req.params["pid"], **ctx.body)


@R.add("GET", "/res/projects/<pid>/overview", permission="res.use", feature="res.workspace", codes=["RES024"])
def proj_overview(req, ctx):
    return S(req).workspace.overview(P(req), req.params["pid"])


@R.add("GET", "/res/projects/<pid>/activity", permission="res.use", feature="res.workspace", codes=["RES024", "RES026"])
def proj_activity(req, ctx):
    return S(req).workspace.activity(P(req), req.params["pid"], limit=_int(req, "limit", 50, 1, 200), action=req.q("action"))


@R.add("GET", "/res/projects/<pid>/search", permission="res.use", feature="res.workspace", codes=["RES024"])
def proj_search(req, ctx):
    return S(req).workspace.search(P(req), req.params["pid"], req.q("q", ""), limit=_int(req, "limit", 20, 1, 50))


@R.add("POST", "/res/projects/<pid>/sources", permission="res.use", feature="res.workspace", schema={"source": (dict, True), "text": (str, False, {"default": "", "max": 400000}), "tags": (list, False, {"max_items": 20}), "allow_duplicate": (bool, False, {"default": False})}, codes=["RES024"])
def src_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).workspace.add_source(P(req), req.params["pid"], b["source"], text=b["text"], tags=b.get("tags"), allow_duplicate=b["allow_duplicate"])})


@R.add("POST", "/res/projects/<pid>/sources/import", permission="res.use", feature="res.workspace", schema={"content": (str, True, {"max": 2000000}), "format": (str, True, {"choices": ["bibtex", "ris", "csl"]})}, codes=["RES024", "RES017"])
def src_import(req, ctx):
    return S(req).workspace.import_references(P(req), req.params["pid"], ctx.body["content"], ctx.body["format"])


@R.add("POST", "/res/projects/<pid>/sources/from-document", permission="res.use", feature="res.workspace", schema={"document_id": (str, True)}, codes=["RES024"])
def src_doc(req, ctx):
    return Response(201, {"data": S(req).workspace.add_document(P(req), req.params["pid"], ctx.body["document_id"])})


@R.add("POST", "/res/projects/<pid>/sources/from-knowledge", permission="res.use", feature="res.workspace", schema={"kno_document_id": (str, True)}, codes=["RES024"])
def src_kno(req, ctx):
    return Response(201, {"data": S(req).workspace.add_knowledge(P(req), req.params["pid"], ctx.body["kno_document_id"])})


@R.add("GET", "/res/projects/<pid>/sources", permission="res.use", feature="res.workspace", codes=["RES024"])
def src_list(req, ctx):
    return S(req).workspace.list_sources(P(req), req.params["pid"], q=req.q("q"), tag=req.q("tag"), year=req.q("year"), stype=req.q("type"))


@R.add("GET", "/res/projects/<pid>/sources/<sid>", permission="res.use", feature="res.workspace", codes=["RES024"])
def src_get(req, ctx):
    return S(req).workspace.get_source(P(req), req.params["pid"], req.params["sid"], text=req.q("text", "0") == "1")


@R.add("PUT", "/res/projects/<pid>/sources/<sid>/tags", permission="res.use", feature="res.workspace", schema={"tags": (list, True, {"max_items": 20})}, codes=["RES024"])
def src_tags(req, ctx):
    return S(req).workspace.tag_source(P(req), req.params["pid"], req.params["sid"], ctx.body["tags"])


@R.add("DELETE", "/res/projects/<pid>/sources/<sid>", permission="res.use", feature="res.workspace", codes=["RES024"])
def src_delete(req, ctx):
    return S(req).workspace.remove_source(P(req), req.params["pid"], req.params["sid"])


@R.add("POST", "/res/projects/<pid>/notes", permission="res.use", feature="res.workspace", schema={"title": (str, True, {"min": 1, "max": 200}), "body": (str, False, {"default": "", "max": 50000}), "tags": (list, False, {"max_items": 20})}, codes=["RES024"])
def note_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).workspace.add_note(P(req), req.params["pid"], b["title"], b["body"], b.get("tags"))})


@R.add("GET", "/res/projects/<pid>/notes", permission="res.use", feature="res.workspace", codes=["RES024"])
def note_list(req, ctx):
    return S(req).workspace.list_notes(P(req), req.params["pid"], tag=req.q("tag"), q=req.q("q"))


@R.add("GET", "/res/projects/<pid>/notes/<nid>", permission="res.use", feature="res.workspace", codes=["RES024"])
def note_get(req, ctx):
    return S(req).workspace.get_note(P(req), req.params["pid"], req.params["nid"])


@R.add("PATCH", "/res/projects/<pid>/notes/<nid>", permission="res.use", feature="res.workspace", schema={"title": (str, False, {"max": 200}), "body": (str, False, {"max": 50000}), "tags": (list, False, {"max_items": 20}), "expected_version": (float, False)}, codes=["RES024", "RES026"])
def note_update(req, ctx):
    return S(req).workspace.update_note(P(req), req.params["pid"], req.params["nid"], body=ctx.body.get("body"), title=ctx.body.get("title"), tags=ctx.body.get("tags"), expected_version=ctx.body.get("expected_version"))


@R.add("DELETE", "/res/projects/<pid>/notes/<nid>", permission="res.use", feature="res.workspace", codes=["RES024"])
def note_delete(req, ctx):
    return S(req).workspace.delete_note(P(req), req.params["pid"], req.params["nid"])


# ======================================================================================= RES026 collaboration
@R.add("GET", "/res/projects/<pid>/members", permission="res.use", feature="res.collaboration", codes=["RES026"])
def mem_list(req, ctx):
    return S(req).workspace.members(P(req), req.params["pid"])


@R.add("PUT", "/res/projects/<pid>/members/<uid>", permission="res.use", feature="res.collaboration", schema={"role": (str, True, {"choices": ["editor", "commenter", "viewer"]})}, codes=["RES026"])
def mem_set(req, ctx):
    return S(req).workspace.set_member(P(req), req.params["pid"], req.params["uid"], ctx.body["role"])


@R.add("DELETE", "/res/projects/<pid>/members/<uid>", permission="res.use", feature="res.collaboration", codes=["RES026"])
def mem_remove(req, ctx):
    return S(req).workspace.remove_member(P(req), req.params["pid"], req.params["uid"])


@R.add("POST", "/res/projects/<pid>/comments", permission="res.use", feature="res.collaboration", schema={"target_kind": (str, True), "target_id": (str, False, {"default": ""}), "body": (str, True, {"min": 1, "max": 4000}), "parent_id": (str, False)}, codes=["RES026"])
def com_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).workspace.add_comment(P(req), req.params["pid"], b["target_kind"], b["target_id"], b["body"], parent_id=b.get("parent_id"))})


@R.add("GET", "/res/projects/<pid>/comments", permission="res.use", feature="res.collaboration", codes=["RES026"])
def com_list(req, ctx):
    return S(req).workspace.comments(P(req), req.params["pid"], target_kind=req.q("target_kind"), target_id=req.q("target_id"), unresolved=req.q("unresolved", "0") == "1")


@R.add("PATCH", "/res/projects/<pid>/comments/<cid>", permission="res.use", feature="res.collaboration", schema={"resolved": (bool, True)}, codes=["RES026"])
def com_resolve(req, ctx):
    return S(req).workspace.resolve_comment(P(req), req.params["pid"], req.params["cid"], ctx.body["resolved"])


@R.add("POST", "/res/projects/<pid>/reviews", permission="res.use", feature="res.collaboration", schema={"target_kind": (str, True), "target_id": (str, True), "reviewer_id": (str, True), "message": (str, False, {"default": "", "max": 1000})}, codes=["RES026"])
def rev_request(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).workspace.request_review(P(req), req.params["pid"], b["target_kind"], b["target_id"], b["reviewer_id"], b["message"])})


@R.add("POST", "/res/projects/<pid>/reviews/<rid>", permission="res.use", feature="res.collaboration", schema={"verdict": (str, True, {"choices": ["approve", "changes_requested"]}), "comment": (str, False, {"default": "", "max": 4000})}, codes=["RES026"])
def rev_submit(req, ctx):
    return S(req).workspace.submit_review(P(req), req.params["pid"], req.params["rid"], ctx.body["verdict"], ctx.body["comment"])


@R.add("GET", "/res/projects/<pid>/reviews", permission="res.use", feature="res.collaboration", codes=["RES026"])
def rev_list(req, ctx):
    return S(req).workspace.reviews(P(req), req.params["pid"], req.q("status"))


@R.add("GET", "/res/notifications", permission="res.use", feature="res.collaboration", codes=["RES026"])
def notif_list(req, ctx):
    return S(req).workspace.notifications(P(req), unread=req.q("unread", "0") == "1", limit=_int(req, "limit", 50, 1, 200))


@R.add("POST", "/res/notifications/read", permission="res.use", feature="res.collaboration", schema={"ids": (list, False, {"max_items": 200})}, codes=["RES026"])
def notif_read(req, ctx):
    return S(req).workspace.mark_read(P(req), ctx.body.get("ids"))


# ======================================================================================= RES001 assistant, RES002-003 topics and questions
@R.add("POST", "/res/projects/<pid>/assistant/ask", permission="res.use", feature="res.assistant", schema={"message": (str, True, {"min": 1, "max": 3000}), "session": (str, False)}, codes=["RES001"])
def asst_ask(req, ctx):
    return S(req).assistant.ask(P(req), req.params["pid"], ctx.body["message"], session=ctx.body.get("session"))


@R.add("GET", "/res/projects/<pid>/assistant/plan", permission="res.use", feature="res.assistant", codes=["RES001"])
def asst_plan(req, ctx):
    return S(req).assistant.plan(P(req), req.params["pid"])


@R.add("GET", "/res/projects/<pid>/assistant/sessions", permission="res.use", feature="res.assistant", codes=["RES001"])
def asst_sessions(req, ctx):
    return S(req).assistant.sessions(P(req), req.params["pid"])


@R.add("GET", "/res/projects/<pid>/assistant/sessions/<sid>", permission="res.use", feature="res.assistant", codes=["RES001"])
def asst_history(req, ctx):
    return S(req).assistant.history(P(req), req.params["pid"], req.params["sid"])


@R.add("POST", "/res/topics/discover", permission="res.use", feature="res.topics", schema={"interests": (str, True, {"min": 5, "max": 1000}), "project_id": (str, False), "programme": (str, False, {"max": 100}), "k": (int, False, {"default": 6, "min": 1, "max": 12}),
       "use_model": (bool, False, {"default": False})}, codes=["RES002"])
def topics_discover(req, ctx):
    b = ctx.body
    return S(req).topics.discover(P(req), b["interests"], project_id=b.get("project_id"), programme=b.get("programme"), k=b["k"], use_model=b["use_model"])


@R.add("POST", "/res/questions/evaluate", permission="res.use", feature="res.questions", schema={"question": (str, True, {"min": 3, "max": 1000}), "project_id": (str, False)}, codes=["RES003"])
def q_evaluate(req, ctx):
    return S(req).topics.evaluate(P(req), ctx.body["question"], project_id=ctx.body.get("project_id"))


@R.add("POST", "/res/questions/generate", permission="res.use", feature="res.questions", schema={"topic": (str, True, {"min": 5, "max": 500}), "project_id": (str, False), "n": (int, False, {"default": 6, "min": 1, "max": 20}), "iv": (str, False, {"max": 120}),
       "dv": (str, False, {"max": 120}), "population": (str, False, {"max": 120}), "context": (str, False, {"max": 120}), "group_a": (str, False, {"max": 80}), "group_b": (str, False, {"max": 80}), "rq_types": (list, False, {"max_items": 6}),
       "use_model": (bool, False, {"default": False}), "save": (bool, False, {"default": False})}, codes=["RES003"])
def q_generate(req, ctx):
    return S(req).topics.generate(P(req), ctx.body.pop("topic"), project_id=ctx.body.pop("project_id", None), **ctx.body)


@R.add("GET", "/res/projects/<pid>/questions", permission="res.use", feature="res.questions", codes=["RES003"])
def q_list(req, ctx):
    return S(req).topics.questions(P(req), req.params["pid"])


@R.add("POST", "/res/projects/<pid>/questions", permission="res.use", feature="res.questions", schema={"text": (str, True, {"min": 3, "max": 1000}), "status": (str, False, {"default": "candidate"})}, codes=["RES003"])
def q_add(req, ctx):
    return Response(201, {"data": S(req).topics.add_question(P(req), req.params["pid"], ctx.body["text"], ctx.body["status"])})


@R.add("PUT", "/res/projects/<pid>/questions/<qid>/status", permission="res.use", feature="res.questions", schema={"status": (str, True, {"choices": ["candidate", "selected", "rejected"]})}, codes=["RES003"])
def q_status(req, ctx):
    return S(req).topics.set_status(P(req), req.params["pid"], req.params["qid"], ctx.body["status"])


# ======================================================================================= RES004 proposal
@R.add("GET", "/res/proposal/sections", permission="res.use", feature="res.proposal", codes=["RES004"])
def prop_sections(req, ctx):
    return S(req).proposal.sections()


@R.add("POST", "/res/projects/<pid>/proposal/sections/<sec>/draft", permission="res.use", feature="res.proposal", schema={"instructions": (str, False, {"default": "", "max": 500})}, codes=["RES004"])
def prop_draft(req, ctx):
    return S(req).proposal.draft(P(req), req.params["pid"], req.params["sec"], instructions=ctx.body["instructions"])


@R.add("PUT", "/res/projects/<pid>/proposal/sections/<sec>", permission="res.use", feature="res.proposal", schema={"text": (str, True, {"min": 1, "max": 20000})}, codes=["RES004"])
def prop_save(req, ctx):
    return S(req).proposal.save_section(P(req), req.params["pid"], req.params["sec"], ctx.body["text"])


@R.add("GET", "/res/projects/<pid>/proposal/sections", permission="res.use", feature="res.proposal", codes=["RES004"])
def prop_saved(req, ctx):
    return S(req).proposal.saved(P(req), req.params["pid"])


@R.add("POST", "/res/proposal/alignment", permission="res.use", feature="res.proposal", schema={"project_id": (str, False), "text": (str, False, {"max": 200000})}, codes=["RES004"])
def prop_align(req, ctx):
    return S(req).proposal.alignment(P(req), ctx.body.get("project_id"), ctx.body.get("text"))


@R.add("POST", "/res/proposal/budget", permission="res.use", feature="res.proposal", schema={"items": (list, True, {"max_items": 200}), "contingency_pct": (float, False, {"default": 10.0}), "currency": (str, False, {"default": "KES", "max": 3}), "project_id": (str, False)}, codes=["RES004"])
def prop_budget(req, ctx):
    b = ctx.body
    return S(req).proposal.budget(P(req), b["items"], contingency_pct=b["contingency_pct"], currency=b["currency"], project_id=b.get("project_id"))


@R.add("GET", "/res/projects/<pid>/proposal/workplan", permission="res.use", feature="res.proposal", codes=["RES004", "RES023"])
def prop_workplan(req, ctx):
    return S(req).proposal.workplan(P(req), req.params["pid"])


@R.add("POST", "/res/projects/<pid>/proposal/assemble", permission="res.use", feature="res.proposal", codes=["RES004", "RES027"])
def prop_assemble(req, ctx):
    return S(req).proposal.assemble(P(req), req.params["pid"])


@R.add("GET", "/res/projects/<pid>/proposal/check", permission="res.use", feature="res.proposal", codes=["RES004"])
def prop_check(req, ctx):
    return S(req).proposal.check(P(req), req.params["pid"])


# ======================================================================================= RES005-006 literature, RES007-009 sources
@R.add("POST", "/res/projects/<pid>/literature/analyze/<sid>", permission="res.use", feature="res.literature", codes=["RES005"])
def lit_analyze(req, ctx):
    return S(req).literature.analyze(P(req), req.params["pid"], req.params["sid"])


@R.add("POST", "/res/projects/<pid>/literature/analyze-all", permission="res.use", feature="res.literature", codes=["RES005"])
def lit_all(req, ctx):
    return S(req).literature.analyze_all(P(req), req.params["pid"])


@R.add("POST", "/res/projects/<pid>/literature/themes", permission="res.use", feature="res.literature", schema={"k": (int, False, {"min": 2, "max": 12})}, codes=["RES005"])
def lit_themes(req, ctx):
    return S(req).literature.themes(P(req), req.params["pid"], k=ctx.body.get("k"))


@R.add("GET", "/res/projects/<pid>/literature/trends", permission="res.use", feature="res.literature", codes=["RES005"])
def lit_trends(req, ctx):
    return S(req).literature.trends(P(req), req.params["pid"])


@R.add("GET", "/res/projects/<pid>/review/outline", permission="res.use", feature="res.review", codes=["RES006"])
def rev_outline(req, ctx):
    return S(req).literature.outline(P(req), req.params["pid"], req.q("structure", "thematic"))


@R.add("GET", "/res/projects/<pid>/review/matrix", permission="res.use", feature="res.review", codes=["RES006"])
def rev_matrix(req, ctx):
    return S(req).literature.matrix(P(req), req.params["pid"])


@R.add("POST", "/res/projects/<pid>/review/draft", permission="res.use", feature="res.review", schema={"section": (str, True), "structure": (str, False, {"default": "thematic"})}, codes=["RES006"])
def rev_draft(req, ctx):
    return S(req).literature.draft_section(P(req), req.params["pid"], ctx.body["section"], structure=ctx.body["structure"])


@R.add("POST", "/res/projects/<pid>/review/check", permission="res.use", feature="res.review", schema={"text": (str, True, {"max": 200000})}, codes=["RES006"])
def rev_check(req, ctx):
    return S(req).literature.check_draft(P(req), req.params["pid"], ctx.body["text"])


@R.add("POST", "/res/discover/expand", permission="res.use", feature="res.discovery", schema={"query": (str, True, {"min": 2, "max": 300}), "use_model": (bool, False, {"default": False})}, codes=["RES007"])
def disc_expand(req, ctx):
    return S(req).discovery.expand(P(req), ctx.body["query"], use_model=ctx.body["use_model"])


@R.add("POST", "/res/discover", permission="res.use", feature="res.discovery", schema={"query": (str, True, {"min": 2, "max": 300}), "project_id": (str, False), "limit": (int, False, {"default": 10, "min": 1, "max": 50}), "year_from": (int, False),
       "year_to": (int, False), "source_types": (list, False, {"max_items": 10}), "open_access_only": (bool, False, {"default": False}), "external": (bool, False, {"default": True}), "use_model": (bool, False, {"default": False})}, codes=["RES007"])
def disc_search(req, ctx):
    b = ctx.body
    return S(req).discovery.discover(P(req), b["query"], project_id=b.get("project_id"), limit=b["limit"], year_from=b.get("year_from"), year_to=b.get("year_to"), source_types=b.get("source_types"),
                                     open_access_only=b["open_access_only"], external=b["external"], use_model=b["use_model"])


@R.add("POST", "/res/projects/<pid>/discover/add", permission="res.use", feature="res.discovery", schema={"result": (dict, True)}, codes=["RES007", "RES024"])
def disc_add(req, ctx):
    return Response(201, {"data": S(req).discovery.add_result(P(req), req.params["pid"], ctx.body["result"])})


@R.add("POST", "/res/projects/<pid>/sources/<sid>/classify", permission="res.use", feature="res.classification", codes=["RES008"])
def cls_source(req, ctx):
    return S(req).reliability.classify(P(req), req.params["pid"], req.params["sid"])


@R.add("POST", "/res/classify", permission="res.use", feature="res.classification", schema={"metadata": (dict, False), "text": (str, True, {"max": 400000})}, codes=["RES008"])
def cls_text(req, ctx):
    return S(req).reliability.classify_text(P(req), ctx.body.get("metadata", {}), ctx.body["text"])


@R.add("POST", "/res/projects/<pid>/sources/<sid>/assess", permission="res.use", feature="res.reliability", schema={"topic": (str, False, {"max": 300})}, codes=["RES009"])
def rel_assess(req, ctx):
    return S(req).reliability.assess(P(req), req.params["pid"], req.params["sid"], topic=ctx.body.get("topic"))


@R.add("POST", "/res/projects/<pid>/sources/assess-all", permission="res.use", feature="res.reliability", schema={"topic": (str, False, {"max": 300})}, codes=["RES009"])
def rel_assess_all(req, ctx):
    return S(req).reliability.assess_all(P(req), req.params["pid"], topic=ctx.body.get("topic"))


@R.add("POST", "/res/reliability/assess-text", permission="res.use", feature="res.reliability", schema={"metadata": (dict, False), "text": (str, True, {"max": 400000}), "topic": (str, False, {"max": 300})}, codes=["RES009"])
def rel_text(req, ctx):
    return S(req).reliability.assess_text(P(req), ctx.body.get("metadata", {}), ctx.body["text"], ctx.body.get("topic"))


@R.add("GET", "/res/reliability/watchlist", permission="res.use", feature="res.reliability", codes=["RES009"])
def rel_watch(req, ctx):
    return S(req).reliability.watchlist(P(req))


@R.add("POST", "/res/reliability/watchlist", permission="res.admin", feature="res.reliability", schema={"kind": (str, True), "value": (str, True, {"min": 3, "max": 200}), "note": (str, False, {"default": "", "max": 300})}, codes=["RES009"])
def rel_watch_add(req, ctx):
    return Response(201, {"data": S(req).reliability.watch_add(P(req), ctx.body["kind"], ctx.body["value"], ctx.body["note"])})


@R.add("DELETE", "/res/reliability/watchlist/<wid>", permission="res.admin", feature="res.reliability", codes=["RES009"])
def rel_watch_del(req, ctx):
    return S(req).reliability.watch_remove(P(req), req.params["wid"])


# ======================================================================================= RES010-012, RES022 evidence
@R.add("POST", "/res/projects/<pid>/sources/<sid>/evidence/extract", permission="res.use", feature="res.evidence", schema={"use_model": (bool, False, {"default": False}), "max_items": (int, False, {"default": 120, "min": 1, "max": 300})}, codes=["RES010"])
def ev_extract(req, ctx):
    return S(req).evidence.extract(P(req), req.params["pid"], req.params["sid"], use_model=ctx.body["use_model"], max_items=ctx.body["max_items"])


@R.add("GET", "/res/projects/<pid>/evidence", permission="res.use", feature="res.evidence", codes=["RES010"])
def ev_list(req, ctx):
    return S(req).evidence.list(P(req), req.params["pid"], source=req.q("source"), kind=req.q("kind"), tag=req.q("tag"), q=req.q("q"), limit=_int(req, "limit", 200, 1, 1000))


@R.add("POST", "/res/projects/<pid>/evidence", permission="res.use", feature="res.evidence", schema={"source": (str, True), "quote": (str, True, {"min": 5, "max": 700}), "kind": (str, False, {"default": "finding"}), "tags": (list, False, {"max_items": 10})}, codes=["RES010"])
def ev_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).evidence.add_manual(P(req), req.params["pid"], b["source"], b["quote"], b["kind"], b.get("tags"))})


@R.add("PUT", "/res/projects/<pid>/evidence/<eid>/tags", permission="res.use", feature="res.evidence", schema={"tags": (list, True, {"max_items": 10})}, codes=["RES010"])
def ev_tag(req, ctx):
    return S(req).evidence.tag(P(req), req.params["pid"], req.params["eid"], ctx.body["tags"])


@R.add("DELETE", "/res/projects/<pid>/evidence/<eid>", permission="res.use", feature="res.evidence", codes=["RES010"])
def ev_delete(req, ctx):
    return S(req).evidence.delete(P(req), req.params["pid"], req.params["eid"])


@R.add("POST", "/res/projects/<pid>/compare", permission="res.use", feature="res.compare", schema={"sources": (list, True, {"max_items": 12}), "tolerance": (float, False, {"default": 0.2})}, codes=["RES011"])
def ev_compare(req, ctx):
    return S(req).evidence.compare(P(req), req.params["pid"], ctx.body["sources"], tolerance=ctx.body["tolerance"])


@R.add("POST", "/res/projects/<pid>/gaps", permission="res.use", feature="res.gaps", schema={"use_model": (bool, False, {"default": False}), "min_theme_sources": (int, False, {"default": 2, "min": 1, "max": 10})}, codes=["RES012"])
def ev_gaps(req, ctx):
    return S(req).evidence.gaps(P(req), req.params["pid"], use_model=ctx.body["use_model"], min_theme_sources=ctx.body["min_theme_sources"])


@R.add("POST", "/res/projects/<pid>/contradictions/detect", permission="res.use", feature="res.contradictions", schema={"tolerance": (float, False, {"default": 0.2}), "adjudicate": (bool, False, {"default": False}), "min_similarity": (float, False, {"default": 0.25})}, codes=["RES022"])
def contra_detect(req, ctx):
    b = ctx.body
    return S(req).evidence.detect_contradictions(P(req), req.params["pid"], tolerance=b["tolerance"], adjudicate=b["adjudicate"], min_similarity=b["min_similarity"])


@R.add("GET", "/res/projects/<pid>/contradictions", permission="res.use", feature="res.contradictions", codes=["RES022"])
def contra_list(req, ctx):
    return S(req).evidence.contradictions(P(req), req.params["pid"], req.q("status"))


@R.add("PATCH", "/res/projects/<pid>/contradictions/<cid>", permission="res.use", feature="res.contradictions", schema={"status": (str, True, {"choices": ["open", "resolved", "dismissed"]}), "note": (str, False, {"default": "", "max": 1000})}, codes=["RES022"])
def contra_resolve(req, ctx):
    return S(req).evidence.resolve_contradiction(P(req), req.params["pid"], req.params["cid"], ctx.body["status"], ctx.body["note"])


# ======================================================================================= RES013 method, RES014 stats
@R.add("POST", "/res/method/recommend", permission="res.use", feature="res.method", schema={"rq_type": (str, True), "data_preference": (str, False, {"default": "any"}), "population_size": (int, False, {"min": 1}), "access": (str, False, {"default": "moderate"}),
       "timeline_weeks": (int, False, {"min": 1, "max": 300}), "budget_kes": (int, False, {"min": 0}), "sensitive": (bool, False, {"default": False}), "generalise": (bool, False, {"default": False}), "can_manipulate": (bool, False, {"default": False}),
       "existing_data": (bool, False, {"default": False}), "literature_exists": (bool, False, {"default": False}), "project_id": (str, False)}, codes=["RES013"])
def meth_recommend(req, ctx):
    from ..res.method import recommend
    b = dict(ctx.body)
    pid = b.pop("project_id", None)
    res = recommend(b.pop("rq_type"), **b)
    if pid:
        S(req).projects.writable(P(req), pid)
        top = res["recommendations"][0]
        S(req).analyses.put(P(req), pid, "method-recommendation", None, {**res, "summary": f"Recommended design: {top['label']}. Sampling: {top['sampling']}. Instruments: {', '.join(top['instruments'])}. Analysis: {top['analysis']}."})
    return res


@R.add("POST", "/res/method/sample-size", permission="res.use", feature="res.method", schema={"method": (str, True), "population": (int, False), "margin": (float, False), "confidence": (float, False), "p": (float, False), "effect_size": (float, False),
       "alpha": (float, False), "power": (float, False), "p1": (float, False), "p2": (float, False), "r": (float, False), "predictors": (int, False), "nonresponse": (float, False)}, codes=["RES013"])
def meth_sample(req, ctx):
    from ..res.method import sample_size
    b = dict(ctx.body)
    return sample_size(b.pop("method"), **b)


@R.add("POST", "/res/method/cronbach", permission="res.use", feature="res.method", schema={"rows": (list, True, {"max_items": 5000}), "labels": (list, False)}, codes=["RES013"])
def meth_alpha(req, ctx):
    from ..res.method import cronbach_alpha
    return cronbach_alpha(ctx.body["rows"], labels=ctx.body.get("labels"))


@R.add("POST", "/res/method/content-validity", permission="res.use", feature="res.method", schema={"ratings": (list, True, {"max_items": 50}), "labels": (list, False)}, codes=["RES013"])
def meth_cvi(req, ctx):
    from ..res.method import content_validity
    return content_validity(ctx.body["ratings"], labels=ctx.body.get("labels"))


@R.add("POST", "/res/method/ethics", permission="res.use", feature="res.method", codes=["RES013"])
def meth_ethics(req, ctx):
    from ..res.method import ethics_checklist
    b = req.json() or {}
    allowed = {"human_participants", "minors", "personal_data", "sensitive_topic", "audio_video", "organisation_access", "vulnerable", "incentives", "online", "ai_assisted", "collects_health_or_biometric"}
    return ethics_checklist(**{k: bool(v) for k, v in b.items() if k in allowed})


@R.add("POST", "/res/method/choose-test", permission="res.use", feature="res.stats", schema={"outcome": (str, True), "predictors": (str, False, {"default": "none"}), "groups": (int, False, {"default": 2, "min": 2, "max": 20}), "paired": (bool, False, {"default": False}),
       "normal": (bool, False), "n_predictors": (int, False, {"default": 1, "min": 1, "max": 50})}, codes=["RES013", "RES014"])
def meth_choose(req, ctx):
    from ..res.stats import choose_test
    return choose_test(**ctx.body)


@R.add("POST", "/res/stats/run", permission="res.use", feature="res.stats", schema={"test": (str, True), "data": (dict, True)}, codes=["RES014"])
def stats_run(req, ctx):
    from ..res.stats import run_test
    return run_test(ctx.body["test"], ctx.body["data"])


@R.add("POST", "/res/projects/<pid>/stats", permission="res.use", feature="res.stats", schema={"test": (str, True), "data": (dict, True), "label": (str, True, {"min": 1, "max": 120})}, codes=["RES014"])
def stats_save(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).results.run(P(req), req.params["pid"], b["test"], b["data"], b["label"])})


@R.add("GET", "/res/projects/<pid>/stats", permission="res.use", feature="res.stats", codes=["RES014"])
def stats_list(req, ctx):
    return S(req).results.list(P(req), req.params["pid"])


@R.add("POST", "/res/projects/<pid>/stats/<rid>/explain", permission="res.use", feature="res.stats", schema={"use_model": (bool, False, {"default": False}), "audience": (str, False, {"default": "student", "max": 40})}, codes=["RES014"])
def stats_explain(req, ctx):
    return S(req).results.explain(P(req), req.params["pid"], req.params["rid"], use_model=ctx.body["use_model"], audience=ctx.body["audience"])


# ======================================================================================= RES015 report, RES025 export
@R.add("POST", "/res/projects/<pid>/report/generate", permission="res.use", feature="res.report", schema={"kind": (str, False, {"default": "imrad", "choices": ["imrad", "short"]}), "use_model": (bool, False, {"default": False}), "commit": (bool, False, {"default": True}),
       "style": (str, False, {"choices": STYLES}), "title": (str, False, {"max": 200})}, codes=["RES015"])
def rep_generate(req, ctx):
    return S(req).report.generate(P(req), req.params["pid"], **ctx.body)


@R.add("GET", "/res/projects/<pid>/export", permission="res.use", feature="res.export", codes=["RES025"])
def rep_export(req, ctx):
    fm = req.q("formats")
    data, manifest = S(req).report.export(P(req), req.params["pid"], formats=fm.split(",") if fm else None, style=req.q("style"))
    return _download(data, "application/zip", "research-project.zip")


@R.add("GET", "/res/projects/<pid>/exports", permission="res.use", feature="res.export", codes=["RES025"])
def rep_exports(req, ctx):
    return S(req).report.exports(P(req), req.params["pid"])


# ======================================================================================= RES016-018 citations
@R.add("POST", "/res/citations/format", permission="res.use", feature="res.citations", schema={"reference": (dict, True), "style": (str, True, {"choices": STYLES}), "number": (int, False, {"min": 1}), "page": (str, False, {"max": 20})}, codes=["RES016"])
def cit_format(req, ctx):
    from ..res.citations import format_reference, in_text
    b = ctx.body
    return {"reference": format_reference(b["reference"], b["style"], b.get("number")), "in_text": in_text(b["reference"], b["style"], page=b.get("page"), number=b.get("number")), "narrative": in_text(b["reference"], b["style"], number=b.get("number"), narrative=True) if b["style"] not in ("ieee", "vancouver") else None}


@R.add("POST", "/res/projects/<pid>/bibliography", permission="res.use", feature="res.bibliography", schema={"style": (str, False, {"choices": STYLES}), "keys": (list, False, {"max_items": 500}), "format": (str, False, {"default": "text", "choices": ["text", "bibtex", "ris", "csl"]})}, codes=["RES017"])
def cit_bibliography(req, ctx):
    from ..res.citations import build_bibliography, to_bibtex, to_csl, to_ris
    from ..core.util import jloads
    pr = S(req).projects.project(P(req), req.params["pid"])
    b = ctx.body
    rows = [{"key": r["cite_key"], "ref": {**jloads(r["data"], {}), "type": r["source_type"] or "journal"}} for r in req.environ["silas.app"].db.query("SELECT cite_key, data, source_type FROM res_sources WHERE project_id=? ORDER BY cite_key", [req.params["pid"]])]
    if b.get("keys"):
        rows = [r for r in rows if r["key"] in b["keys"]]
    if not rows:
        raise ValidationError("the project has no sources" if not b.get("keys") else "none of the keys are sources in this project")
    fmt = b["format"]
    if fmt == "bibtex":
        return {"format": "bibtex", "text": to_bibtex(rows)}
    if fmt == "ris":
        return {"format": "ris", "text": to_ris(rows)}
    if fmt == "csl":
        return {"format": "csl", "text": to_csl(rows)}
    return build_bibliography(rows, b.get("style") or pr["settings"].get("citation_style", "apa7"), order=b.get("keys"))


@R.add("POST", "/res/projects/<pid>/references/check", permission="res.use", feature="res.refcheck", schema={"text": (str, True, {"min": 20, "max": 300000}), "style": (str, False, {"choices": STYLES})}, codes=["RES018"])
def cit_check(req, ctx):
    from ..res.citations import check_manuscript
    from ..core.util import jloads
    pr = S(req).projects.project(P(req), req.params["pid"])
    rows = [{"key": r["cite_key"], "ref": {**jloads(r["data"], {}), "type": r["source_type"] or "journal"}} for r in req.environ["silas.app"].db.query("SELECT cite_key, data, source_type FROM res_sources WHERE project_id=? ORDER BY cite_key", [req.params["pid"]])]
    return check_manuscript(ctx.body["text"], rows, ctx.body.get("style") or pr["settings"].get("citation_style", "apa7"))


# ======================================================================================= RES019-021 analysis
@R.add("POST", "/res/analyze/document", permission="res.use", feature="res.docanalysis", schema={"project_id": (str, False), "text": (str, False, {"max": 400000}), "document_id": (str, False)}, codes=["RES019"])
def an_doc(req, ctx):
    b = ctx.body
    return S(req).analysis.document(P(req), b.get("project_id"), text=b.get("text"), document_id=b.get("document_id"))


@R.add("POST", "/res/analyze/argument", permission="res.use", feature="res.argument", schema={"project_id": (str, False), "text": (str, False, {"max": 200000}), "document_id": (str, False)}, codes=["RES020"])
def an_arg(req, ctx):
    b = ctx.body
    return S(req).analysis.argument(P(req), b.get("project_id"), text=b.get("text"), document_id=b.get("document_id"))


@R.add("POST", "/res/factcheck", permission="res.use", feature="res.factcheck", schema={"claim": (str, False, {"max": 1000}), "text": (str, False, {"max": 100000}), "project_id": (str, False), "use_model": (bool, False, {"default": False}), "evidence": (list, False, {"max_items": 50})}, codes=["RES021"])
def an_fact(req, ctx):
    b = ctx.body
    return S(req).analysis.fact_check(P(req), claim=b.get("claim"), text=b.get("text"), project_id=b.get("project_id"), use_model=b["use_model"], extra_evidence=b.get("evidence"))


# ======================================================================================= RES023 timeline
@R.add("POST", "/res/projects/<pid>/tasks", permission="res.use", feature="res.timeline", schema={"title": (str, True, {"min": 1, "max": 200}), "duration_days": (float, False, {"default": 1}), "depends_on": (list, False, {"max_items": 50}), "assignee": (str, False),
       "milestone": (bool, False, {"default": False}), "start_date": (str, False), "due_date": (str, False), "description": (str, False, {"default": "", "max": 2000})}, codes=["RES023"])
def tl_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).timeline.add_task(P(req), req.params["pid"], b["title"], duration_days=b["duration_days"], depends_on=b.get("depends_on"), assignee=b.get("assignee"), milestone=b["milestone"],
                                                           start_date=b.get("start_date"), due_date=b.get("due_date"), description=b["description"])})


@R.add("GET", "/res/projects/<pid>/tasks", permission="res.use", feature="res.timeline", codes=["RES023"])
def tl_list(req, ctx):
    return S(req).timeline.tasks(P(req), req.params["pid"], status=req.q("status"), assignee=req.q("assignee"))


@R.add("PATCH", "/res/projects/<pid>/tasks/<tid>", permission="res.use", feature="res.timeline", schema={"status": (str, False), "progress": (float, False), "title": (str, False, {"max": 200}), "description": (str, False, {"max": 2000}), "duration_days": (float, False),
       "depends_on": (list, False, {"max_items": 50}), "assignee": (str, False), "start_date": (str, False), "due_date": (str, False)}, codes=["RES023"])
def tl_update(req, ctx):
    return S(req).timeline.update_task(P(req), req.params["pid"], req.params["tid"], **ctx.body)


@R.add("DELETE", "/res/projects/<pid>/tasks/<tid>", permission="res.use", feature="res.timeline", codes=["RES023"])
def tl_delete(req, ctx):
    return S(req).timeline.delete_task(P(req), req.params["pid"], req.params["tid"])


@R.add("PUT", "/res/projects/<pid>/calendar", permission="res.use", feature="res.timeline", schema={"days_off": (list, False, {"max_items": 400}), "workdays": (list, False, {"max_items": 7}), "kenya_holidays": (bool, False), "start_date": (str, False), "deadline": (str, False)}, codes=["RES023"])
def tl_calendar(req, ctx):
    return S(req).timeline.set_calendar(P(req), req.params["pid"], **ctx.body)


@R.add("GET", "/res/projects/<pid>/schedule", permission="res.use", feature="res.timeline", codes=["RES023"])
def tl_schedule(req, ctx):
    return S(req).timeline.schedule(P(req), req.params["pid"], start=req.q("start"))


@R.add("GET", "/res/projects/<pid>/progress", permission="res.use", feature="res.timeline", codes=["RES023"])
def tl_progress(req, ctx):
    return S(req).timeline.progress(P(req), req.params["pid"], as_of=req.q("as_of"), start=req.q("start"))


@R.add("POST", "/res/projects/<pid>/what-if", permission="res.use", feature="res.timeline", schema={"task_id": (str, True), "delay_days": (int, True, {"min": 1, "max": 365})}, codes=["RES023"])
def tl_whatif(req, ctx):
    return S(req).timeline.what_if(P(req), req.params["pid"], ctx.body["task_id"], ctx.body["delay_days"], start=req.q("start"))


@R.add("POST", "/res/projects/<pid>/baselines", permission="res.use", feature="res.timeline", schema={"label": (str, False, {"default": "baseline", "max": 60})}, codes=["RES023"])
def tl_baseline(req, ctx):
    return Response(201, {"data": S(req).timeline.save_baseline(P(req), req.params["pid"], ctx.body["label"], start=req.q("start"))})


@R.add("GET", "/res/projects/<pid>/variance", permission="res.use", feature="res.timeline", codes=["RES023"])
def tl_variance(req, ctx):
    return S(req).timeline.variance(P(req), req.params["pid"], req.q("baseline"), as_of=req.q("as_of"))


@R.add("GET", "/res/projects/<pid>/gantt", permission="res.use", feature="res.timeline", codes=["RES023"])
def tl_gantt(req, ctx):
    return S(req).timeline.gantt(P(req), req.params["pid"], start=req.q("start"))


@R.add("GET", "/res/projects/<pid>/timeline.ics", permission="res.use", feature="res.timeline", codes=["RES023"])
def tl_ics(req, ctx):
    return _download(S(req).timeline.ics(P(req), req.params["pid"], start=req.q("start")).encode("utf-8"), "text/calendar", "research-timeline.ics")


@R.add("POST", "/res/projects/<pid>/reminders", permission="res.use", feature="res.timeline", schema={"days_ahead": (int, False, {"default": 3, "min": 0, "max": 60}), "as_of": (str, False), "notify": (bool, False, {"default": False})}, codes=["RES023"])
def tl_reminders(req, ctx):
    b = ctx.body
    return S(req).timeline.reminders(P(req), req.params["pid"], days_ahead=b["days_ahead"], as_of=b.get("as_of"), notify=b["notify"], start=req.q("start"))


@R.add("GET", "/res/holidays/<year>", permission="res.use", feature="res.timeline", codes=["RES023"])
def tl_holidays(req, ctx):
    try:
        y = int(req.params["year"])
    except ValueError:
        raise ValidationError("year must be a number")
    return S(req).timeline.holidays(y)


# ======================================================================================= RES027 version control
@R.add("POST", "/res/projects/<pid>/documents", permission="res.use", feature="res.vcs", schema={"title": (str, True, {"min": 1, "max": 200}), "content": (str, True, {"max": 2000000}), "kind": (str, False, {"default": "draft"}), "message": (str, False, {"default": "Initial version", "max": 200})}, codes=["RES027"])
def vc_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).vcs.create(P(req), req.params["pid"], b["title"], b["content"], kind=b["kind"], message=b["message"])})


@R.add("GET", "/res/projects/<pid>/documents", permission="res.use", feature="res.vcs", codes=["RES027"])
def vc_list(req, ctx):
    return S(req).vcs.list(P(req), req.params["pid"])


@R.add("GET", "/res/documents/<did>", permission="res.use", feature="res.vcs", codes=["RES027"])
def vc_get(req, ctx):
    return S(req).vcs.get(P(req), req.params["did"], branch=req.q("branch", "main"), version=req.q("version"))


@R.add("POST", "/res/documents/<did>/commits", permission="res.use", feature="res.vcs", schema={"content": (str, True, {"max": 2000000}), "message": (str, True, {"min": 1, "max": 200}), "branch": (str, False, {"default": "main"}), "expected_head": (str, False)}, codes=["RES027"])
def vc_commit(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).vcs.commit(P(req), req.params["did"], b["content"], b["message"], branch=b["branch"], expected_head=b.get("expected_head"))})


@R.add("GET", "/res/documents/<did>/history", permission="res.use", feature="res.vcs", codes=["RES027"])
def vc_history(req, ctx):
    return S(req).vcs.history(P(req), req.params["did"], branch=req.q("branch", "main"), limit=_int(req, "limit", 50, 1, 500))


@R.add("GET", "/res/documents/<did>/diff", permission="res.use", feature="res.vcs", codes=["RES027"])
def vc_diff(req, ctx):
    return S(req).vcs.diff(P(req), req.params["did"], req.q("a", ""), req.q("b", ""), words=req.q("words", "0") == "1")


@R.add("GET", "/res/documents/<did>/branches", permission="res.use", feature="res.vcs", codes=["RES027"])
def vc_branches(req, ctx):
    return S(req).vcs.branches(P(req), req.params["did"])


@R.add("POST", "/res/documents/<did>/branches", permission="res.use", feature="res.vcs", schema={"name": (str, True, {"min": 1, "max": 40}), "from_branch": (str, False, {"default": "main"}), "from_version": (str, False)}, codes=["RES027"])
def vc_branch(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).vcs.branch(P(req), req.params["did"], b["name"], from_branch=b["from_branch"], from_version=b.get("from_version"))})


@R.add("POST", "/res/documents/<did>/merge", permission="res.use", feature="res.vcs", schema={"source": (str, True), "target": (str, False, {"default": "main"}), "message": (str, False, {"max": 200}), "resolution": (str, False, {"max": 2000000})}, codes=["RES027"])
def vc_merge(req, ctx):
    b = ctx.body
    return S(req).vcs.merge(P(req), req.params["did"], b["source"], b["target"], message=b.get("message"), resolution=b.get("resolution"))


@R.add("POST", "/res/documents/<did>/tags", permission="res.use", feature="res.vcs", schema={"name": (str, True, {"min": 1, "max": 40}), "version": (str, False), "branch": (str, False, {"default": "main"})}, codes=["RES027"])
def vc_tag(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).vcs.tag(P(req), req.params["did"], b["name"], b.get("version"), branch=b["branch"])})


@R.add("POST", "/res/documents/<did>/revert", permission="res.use", feature="res.vcs", schema={"version": (str, True), "branch": (str, False, {"default": "main"})}, codes=["RES027"])
def vc_revert(req, ctx):
    return Response(201, {"data": S(req).vcs.revert(P(req), req.params["did"], ctx.body["version"], branch=ctx.body["branch"])})


@R.add("GET", "/res/documents/<did>/blame", permission="res.use", feature="res.vcs", codes=["RES027"])
def vc_blame(req, ctx):
    return S(req).vcs.blame(P(req), req.params["did"], branch=req.q("branch", "main"))


# ======================================================================================= RES028 appraisal
@R.add("GET", "/res/appraisal/checklists", permission="res.use", feature="res.appraisal", codes=["RES028"])
def ap_checklists(req, ctx):
    return S(req).appraisal.checklists()


@R.add("POST", "/res/projects/<pid>/sources/<sid>/appraise", permission="res.use", feature="res.appraisal", schema={"checklist": (str, False)}, codes=["RES028"])
def ap_appraise(req, ctx):
    return S(req).appraisal.appraise(P(req), req.params["pid"], req.params["sid"], checklist=ctx.body.get("checklist"))


@R.add("PUT", "/res/projects/<pid>/sources/<sid>/appraisal/<item>", permission="res.use", feature="res.appraisal", schema={"checklist": (str, True), "answer": (str, True, {"choices": ["yes", "no", "unclear"]}), "note": (str, False, {"default": "", "max": 500})}, codes=["RES028"])
def ap_override(req, ctx):
    b = ctx.body
    return S(req).appraisal.override(P(req), req.params["pid"], req.params["sid"], b["checklist"], req.params["item"], b["answer"], b["note"])


@R.add("GET", "/res/projects/<pid>/appraisals", permission="res.use", feature="res.appraisal", codes=["RES028"])
def ap_list(req, ctx):
    return S(req).appraisal.list(P(req), req.params["pid"])


@R.add("GET", "/res/projects/<pid>/certainty", permission="res.use", feature="res.appraisal", codes=["RES028"])
def ap_certainty(req, ctx):
    return S(req).appraisal.certainty(P(req), req.params["pid"])


@R.add("POST", "/res/appraisal/prisma", permission="res.use", feature="res.appraisal", schema={"text": (str, True, {"min": 50, "max": 300000})}, codes=["RES028"])
def ap_prisma(req, ctx):
    return S(req).appraisal.prisma_check(P(req), ctx.body["text"])


# ======================================================================================= RES029 integrity
@R.add("POST", "/res/projects/<pid>/integrity/similarity", permission="res.use", feature="res.integrity", schema={"text": (str, False, {"max": 400000}), "document_id": (str, False), "include_knowledge": (bool, False, {"default": True}), "extra_sources": (dict, False)}, codes=["RES029"])
def int_sim(req, ctx):
    b = ctx.body
    return S(req).integrity.similarity(P(req), req.params["pid"], b.get("text"), document_id=b.get("document_id"), include_knowledge=b["include_knowledge"], extra_sources=b.get("extra_sources"))


@R.add("POST", "/res/integrity/statistics", permission="res.use", feature="res.integrity", schema={"text": (str, True, {"min": 10, "max": 300000}), "alpha": (float, False, {"default": 0.05})}, codes=["RES029"])
def int_stats(req, ctx):
    return S(req).integrity.stats(P(req), ctx.body["text"], ctx.body["alpha"])


@R.add("POST", "/res/integrity/grim", permission="res.use", feature="res.integrity", schema={"mean": (float, True), "n": (int, True, {"min": 1, "max": 100000}), "decimals": (int, False, {"min": 0, "max": 6}), "items": (int, False, {"default": 1, "min": 1, "max": 100})}, codes=["RES029"])
def int_grim(req, ctx):
    b = ctx.body
    return S(req).integrity.grim(P(req), b["mean"], b["n"], b.get("decimals"), b["items"])


@R.add("POST", "/res/integrity/digits", permission="res.use", feature="res.integrity", schema={"values": (list, True, {"max_items": 100000})}, codes=["RES029"])
def int_digits(req, ctx):
    return S(req).integrity.digits(P(req), ctx.body["values"])


@R.add("POST", "/res/projects/<pid>/integrity/references", permission="res.use", feature="res.integrity", schema={"lookup": (bool, False, {"default": False})}, codes=["RES029"])
def int_refs(req, ctx):
    return S(req).integrity.check_references(P(req), req.params["pid"], lookup=ctx.body["lookup"])


@R.add("GET", "/res/projects/<pid>/integrity/declaration", permission="res.use", feature="res.integrity", codes=["RES029"])
def int_decl(req, ctx):
    return S(req).integrity.declaration(P(req), req.params["pid"])


@R.add("POST", "/res/projects/<pid>/integrity/report", permission="res.use", feature="res.integrity", schema={"document_id": (str, False)}, codes=["RES029"])
def int_report(req, ctx):
    return S(req).integrity.report(P(req), req.params["pid"], document_id=ctx.body.get("document_id"))


# ======================================================================================= RES030 archive
@R.add("POST", "/res/projects/<pid>/archive", permission="res.use", feature="res.archive", schema={"title": (str, False, {"max": 200}), "retention_years": (float, False, {"default": 7}), "tags": (list, False, {"max_items": 20}), "hold": (bool, False, {"default": False}),
       "force": (bool, False, {"default": False})}, codes=["RES030"])
def arc_create(req, ctx):
    return Response(201, {"data": S(req).archive.archive(P(req), req.params["pid"], **ctx.body)})


@R.add("GET", "/res/archives", permission="res.use", feature="res.archive", codes=["RES030"])
def arc_list(req, ctx):
    return S(req).archive.list(P(req), scope=req.q("scope", "mine"))


@R.add("GET", "/res/archives/search", permission="res.use", feature="res.archive", codes=["RES030"])
def arc_search(req, ctx):
    return S(req).archive.search(P(req), req.q("q", ""), scope=req.q("scope", "all"), limit=_int(req, "limit", 10, 1, 50))


@R.add("GET", "/res/archives/<aid>", permission="res.use", feature="res.archive", codes=["RES030"])
def arc_get(req, ctx):
    return S(req).archive.get(P(req), req.params["aid"])


@R.add("GET", "/res/archives/<aid>/verify", permission="res.use", feature="res.archive", codes=["RES030"])
def arc_verify(req, ctx):
    return S(req).archive.verify(P(req), req.params["aid"])


@R.add("GET", "/res/archives/<aid>/download", permission="res.use", feature="res.archive", codes=["RES030"])
def arc_download(req, ctx):
    data, name = S(req).archive.download(P(req), req.params["aid"])
    return _download(data, "application/json", name)


@R.add("POST", "/res/archives/<aid>/publish", permission="res.archive.publish", feature="res.archive", schema={"kno_source_id": (str, False)}, codes=["RES030"])
def arc_publish(req, ctx):
    return S(req).archive.publish(P(req), req.params["aid"], kno_source_id=ctx.body.get("kno_source_id"))


@R.add("POST", "/res/archives/<aid>/unpublish", permission="res.archive.publish", feature="res.archive", codes=["RES030"])
def arc_unpublish(req, ctx):
    return S(req).archive.unpublish(P(req), req.params["aid"])


@R.add("PUT", "/res/archives/<aid>/hold", permission="res.admin", feature="res.archive", schema={"hold": (bool, True)}, codes=["RES030"])
def arc_hold(req, ctx):
    return S(req).archive.set_hold(P(req), req.params["aid"], ctx.body["hold"])


@R.add("POST", "/res/archives/purge", permission="res.admin", feature="res.archive", schema={"dry_run": (bool, False, {"default": True}), "as_of": (float, False)}, codes=["RES030"])
def arc_purge(req, ctx):
    return S(req).archive.purge_expired(P(req), dry_run=ctx.body["dry_run"], as_of=ctx.body.get("as_of"))


@R.add("POST", "/res/archives/<aid>/restore", permission="res.use", feature="res.archive", schema={"title": (str, False, {"max": 200})}, codes=["RES030"])
def arc_restore(req, ctx):
    return Response(201, {"data": S(req).archive.restore(P(req), req.params["aid"], title=ctx.body.get("title"))})
