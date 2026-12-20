"""REST surface of the DOC microservice (DOC001-DOC025).  Mounted under /api/v1/doc/..."""
from __future__ import annotations
import base64
import binascii

from ..errors import ValidationError
from .framework import Request, Response, Router

R = Router()
CLASSES = ["public", "internal", "confidential", "restricted"]
LANGS = ["en", "sw", "fr", "ar", "de", "es", "pt", "hi", "zh"]


def D(req):
    return req.environ["silas.app"].doc


def P(req):
    return req.principal


def _download(data: bytes, mime: str, name: str) -> Response:
    return Response(200, raw=data, content_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'})


def _int(req, name, default, lo=0, hi=10**9):
    try:
        return max(lo, min(hi, int(req.q(name, str(default)))))
    except ValueError:
        raise ValidationError(f"{name} must be an integer")


# ======================================================================================= DOC001 reader
def _upload(req) -> tuple[str, bytes, dict]:
    ct = req.headers.get("content-type", "")
    if "multipart/form-data" in ct:
        fields, files = req.multipart()
        if "file" not in files:
            raise ValidationError("multipart field 'file' required")
        fn, data, _mime = files["file"]
        return fn or "upload.bin", data, fields
    b = req.json() or {}
    fn = b.get("filename") or "document.txt"
    if "content_base64" in b:
        try:
            data = base64.b64decode(b["content_base64"], validate=True)
        except (binascii.Error, ValueError):
            raise ValidationError("content_base64 is not valid base64")
    elif "text" in b:
        data = str(b["text"]).encode("utf-8")
    else:
        raise ValidationError("send multipart 'file', or JSON {filename, content_base64 | text}")
    return fn, data, b


@R.add("POST", "/doc/documents", permission="doc.use", feature="doc.reader", codes=["DOC001", "DOC010"])
def doc_upload(req, ctx):
    """multipart/form-data (file + title, classification, replace_id, allow_duplicate) or JSON {filename, content_base64 | text, ...}."""
    fn, data, f = _upload(req)
    truthy = lambda v: str(v).lower() in ("1", "true", "yes", "on")
    res = D(req).reader.ingest(P(req), fn, data, title=f.get("title") or None, classification=f.get("classification") or "internal", language=f.get("language") or None,
                               allow_duplicate=truthy(f.get("allow_duplicate", False)), replace_id=f.get("replace_id") or None)
    return Response(200 if res.get("duplicate") or res.get("replaced") else 201, {"data": res})


@R.add("POST", "/doc/documents/import-knowledge", permission="doc.use", feature="doc.reader", schema={"kno_document_id": (str, True), "classification": (str, False, {"choices": CLASSES})}, codes=["DOC001", "DOC023"])
def doc_import_kno(req, ctx):
    return Response(201, {"data": D(req).reader.import_knowledge(P(req), ctx.body["kno_document_id"], classification=ctx.body.get("classification"))})


@R.add("GET", "/doc/documents", permission="doc.use", feature="doc.reader", codes=["DOC001", "DOC024"])
def doc_list(req, ctx):
    return D(req).reader.list(P(req), query=req.q("q"), label=req.q("label"), classification=req.q("classification"), mine=req.q("mine", "0") == "1", shared=req.q("shared", "0") == "1",
                              collection_id=req.q("collection"), limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/doc/documents/<did>", permission="doc.use", feature="doc.reader", codes=["DOC001"])
def doc_get(req, ctx):
    return D(req).reader.get(P(req), req.params["did"], structure=req.q("structure", "0") == "1")


@R.add("GET", "/doc/documents/<did>/read", permission="doc.use", feature="doc.reader", codes=["DOC001"])
def doc_read(req, ctx):
    page = req.q("page")
    return D(req).reader.read(P(req), req.params["did"], offset=_int(req, "offset", 0), limit=_int(req, "limit", 8000, 200, 60000), page=int(page) if page else None, section=req.q("section"))


@R.add("GET", "/doc/documents/<did>/original", permission="doc.use", feature="doc.reader", codes=["DOC001"])
def doc_original(req, ctx):
    data, f = D(req).reader.original(P(req), req.params["did"])
    return _download(data, f["mime"], f["filename"])


@R.add("GET", "/doc/documents/<did>/versions", permission="doc.use", feature="doc.reader", codes=["DOC001", "DOC004"])
def doc_versions(req, ctx):
    return D(req).reader.versions(P(req), req.params["did"])


@R.add("DELETE", "/doc/documents/<did>", permission="doc.use", feature="doc.reader", codes=["DOC001", "DOC024"])
def doc_delete(req, ctx):
    return D(req).reader.delete(P(req), req.params["did"])


# ======================================================================================= DOC010 structure, DOC009 tables
@R.add("GET", "/doc/documents/<did>/structure", permission="doc.use", feature="doc.structure", codes=["DOC010"])
def doc_structure(req, ctx):
    from ..doc.structure import clause_tree
    f = D(req).reader.load(P(req), req.params["did"])
    st = f["structure"]
    out = {"file_id": f["id"], "outline": st.get("outline", []), "toc": st.get("toc", []), "headings": st.get("headings", []), "lists": st.get("lists", []), "captions": st.get("captions", []),
           "running_text": st.get("running_text", []), "numbering_problems": st.get("numbering_problems", []), "stats": st.get("stats", {}), "pages": st.get("pages", [])}
    if req.q("clauses", "0") == "1":
        out["clauses"] = clause_tree(f["text"], st)
    D(req).history.record(f["tenant_id"], f["id"], "structure", actor=P(req).user_id, result=out["stats"])
    return out


@R.add("GET", "/doc/documents/<did>/tables", permission="doc.use", feature="doc.tables", codes=["DOC009"])
def doc_tables(req, ctx):
    return D(req).tables.extract(P(req), req.params["did"], min_rows=_int(req, "min_rows", 1, 0, 1000))


@R.add("GET", "/doc/documents/<did>/tables/export", permission="doc.use", feature="doc.tables", codes=["DOC009"])
def doc_tables_export(req, ctx):
    idx = req.q("index")
    data, mime, name = D(req).tables.export(P(req), req.params["did"], req.q("format", "csv"), index=int(idx) if idx else None)
    return _download(data, mime, name)


# ======================================================================================= DOC002 summarise, DOC003 Q&A, DOC004 compare, DOC005 translate, DOC006 rewrite
@R.add("POST", "/doc/documents/<did>/summary", permission="doc.use", feature="doc.summarize",
       schema={"style": (str, False, {"default": "tldr"}), "method": (str, False, {"default": "auto", "choices": ["auto", "extractive", "abstractive"]}), "length": (str, False, {"default": "medium", "choices": ["short", "medium", "long"]}),
               "section": (str, False), "language": (str, False, {"choices": LANGS}), "refresh": (bool, False, {"default": False})}, codes=["DOC002"])
def doc_summary(req, ctx):
    return D(req).generate.summarize(P(req), req.params["did"], **ctx.body)


@R.add("POST", "/doc/documents/<did>/ask", permission="doc.use", feature="doc.qa", schema={"question": (str, True, {"min": 3, "max": 2000}), "k": (int, False, {"default": 6, "min": 1, "max": 12}), "language": (str, False, {"choices": LANGS})}, codes=["DOC003"])
def doc_ask(req, ctx):
    return D(req).generate.ask(P(req), req.params["did"], ctx.body["question"], k=ctx.body["k"], language=ctx.body.get("language"))


@R.add("POST", "/doc/compare", permission="doc.use", feature="doc.compare", schema={"a": (str, True), "b": (str, True), "narrate": (bool, False, {"default": False}), "a_version": (int, False, {"min": 1}), "b_version": (int, False, {"min": 1})}, codes=["DOC004"])
def doc_compare(req, ctx):
    b = ctx.body
    return D(req).generate.compare(P(req), b["a"], b["b"], narrate=b["narrate"], a_version=b.get("a_version"), b_version=b.get("b_version"))


@R.add("POST", "/doc/documents/<did>/translate", permission="doc.use", feature="doc.translate",
       schema={"target": (str, True, {"choices": LANGS}), "source": (str, False, {"choices": LANGS}), "save": (bool, False, {"default": False}), "refresh": (bool, False, {"default": False})}, codes=["DOC005"])
def doc_translate(req, ctx):
    return D(req).generate.translate(P(req), req.params["did"], ctx.body["target"], source=ctx.body.get("source"), save=ctx.body["save"], refresh=ctx.body["refresh"])


@R.add("POST", "/doc/rewrite", permission="doc.use", feature="doc.rewrite", schema={"text": (str, False, {"max": 12000}), "document_id": (str, False), "section": (str, False), "mode": (str, False, {"default": "proofread"}),
       "ratio": (int, False, {"default": 60, "min": 20, "max": 90}), "audience": (str, False, {"max": 120}), "language": (str, False, {"choices": LANGS})}, codes=["DOC006"])
def doc_rewrite(req, ctx):
    b = ctx.body
    return D(req).generate.rewrite(P(req), text=b.get("text"), file_id=b.get("document_id"), section=b.get("section"), mode=b["mode"], ratio=b["ratio"], audience=b.get("audience"), language=b.get("language"))


# ======================================================================================= DOC007 classify, DOC008 extract
@R.add("POST", "/doc/documents/<did>/classify", permission="doc.use", feature="doc.classify", schema={"taxonomy": (str, False, {"default": "doctype", "max": 40}), "labels": (list, False, {"max_items": 40}),
       "use_model": (bool, False, {"default": False}), "apply": (bool, False, {"default": False})}, codes=["DOC007"])
def doc_classify(req, ctx):
    b = ctx.body
    return D(req).classify.classify(P(req), req.params["did"], taxonomy=b["taxonomy"], labels=b.get("labels"), use_model=b["use_model"], apply=b["apply"])


@R.add("PUT", "/doc/documents/<did>/label", permission="doc.use", feature="doc.classify", schema={"label": (str, True, {"min": 2, "max": 41}), "taxonomy": (str, False, {"default": "doctype"})}, codes=["DOC007"])
def doc_label(req, ctx):
    return D(req).classify.label(P(req), req.params["did"], ctx.body["label"], taxonomy=ctx.body["taxonomy"])


@R.add("POST", "/doc/classifier/train", permission="doc.use", feature="doc.classify", schema={"taxonomy": (str, False, {"default": "doctype"}), "min_per_class": (int, False, {"default": 2, "min": 1, "max": 50})}, codes=["DOC007"])
def doc_train(req, ctx):
    return D(req).classify.train(P(req), taxonomy=ctx.body["taxonomy"], min_per_class=ctx.body["min_per_class"])


@R.add("GET", "/doc/classifier", permission="doc.use", feature="doc.classify", codes=["DOC007"])
def doc_classifiers(req, ctx):
    return D(req).classify.models(P(req))


@R.add("GET", "/doc/templates", permission="doc.use", feature="doc.extract", codes=["DOC008"])
def doc_templates(req, ctx):
    return D(req).extract.templates(P(req))


@R.add("POST", "/doc/templates", permission="doc.use", feature="doc.extract", schema={"name": (str, True, {"min": 2, "max": 40}), "fields": (list, True, {"max_items": 60}), "table": (dict, False)}, codes=["DOC008"])
def doc_template_save(req, ctx):
    return Response(201, {"data": D(req).extract.save_template(P(req), ctx.body["name"], ctx.body["fields"], ctx.body.get("table"))})


@R.add("POST", "/doc/documents/<did>/extract", permission="doc.use", feature="doc.extract", schema={"template": (str, False), "fields": (list, False, {"max_items": 60}), "use_model": (bool, False, {"default": False})}, codes=["DOC008"])
def doc_extract(req, ctx):
    return D(req).extract.extract(P(req), req.params["did"], template=ctx.body.get("template"), fields=ctx.body.get("fields"), use_model=ctx.body["use_model"])


@R.add("POST", "/doc/extract/batch", permission="doc.use", feature="doc.extract", schema={"document_ids": (list, True, {"max_items": 50}), "template": (str, True), "use_model": (bool, False, {"default": False}),
       "format": (str, False, {"default": "json", "choices": ["json", "csv"]})}, codes=["DOC008"])
def doc_extract_batch(req, ctx):
    b = ctx.body
    return D(req).extract.extract_many(P(req), b["document_ids"], template=b["template"], use_model=b["use_model"], fmt=b["format"])


# ======================================================================================= DOC011 entities, DOC012-014 checks, DOC015 metadata
@R.add("POST", "/doc/documents/<did>/entities", permission="doc.use", feature="doc.entities", schema={"use_model": (bool, False, {"default": False}), "types": (list, False, {"max_items": 20})}, codes=["DOC011"])
def doc_entities(req, ctx):
    return D(req).entities.extract(P(req), req.params["did"], use_model=ctx.body["use_model"], types=ctx.body.get("types"))


@R.add("GET", "/doc/entities", permission="doc.use", feature="doc.entities", codes=["DOC011", "DOC017"])
def doc_entity_find(req, ctx):
    return D(req).entities.find(P(req), etype=req.q("type"), query=req.q("q"), limit=_int(req, "limit", 50, 1, 200))


@R.add("GET", "/doc/documents/<did>/entities/relations", permission="doc.use", feature="doc.entities", codes=["DOC011"])
def doc_entity_relations(req, ctx):
    return D(req).entities.relations(P(req), req.params["did"], window=_int(req, "window", 200, 20, 2000), min_count=_int(req, "min_count", 1, 1, 50))


@R.add("GET", "/doc/documents/<did>/quality", permission="doc.use", feature="doc.quality", codes=["DOC012"])
def doc_quality(req, ctx):
    return D(req).checks.quality(P(req), req.params["did"], min_severity=req.q("min_severity", "info"))


@R.add("GET", "/doc/documents/<did>/consistency", permission="doc.use", feature="doc.consistency", codes=["DOC013"])
def doc_consistency(req, ctx):
    return D(req).checks.consistency(P(req), req.params["did"])


@R.add("GET", "/doc/checklists", permission="doc.use", feature="doc.completeness", codes=["DOC014"])
def doc_checklists(req, ctx):
    return D(req).checks.checklists(P(req))


@R.add("POST", "/doc/checklists", permission="doc.use", feature="doc.completeness", schema={"name": (str, True, {"min": 2, "max": 40}), "title": (str, True, {"max": 120}), "items": (list, True, {"max_items": 60})}, codes=["DOC014"])
def doc_checklist_save(req, ctx):
    return Response(201, {"data": D(req).checks.save_checklist(P(req), ctx.body["name"], ctx.body["title"], ctx.body["items"])})


@R.add("POST", "/doc/documents/<did>/completeness", permission="doc.use", feature="doc.completeness", schema={"checklist": (str, False), "items": (list, False, {"max_items": 60})}, codes=["DOC014"])
def doc_completeness(req, ctx):
    return D(req).checks.completeness(P(req), req.params["did"], checklist=ctx.body.get("checklist"), items=ctx.body.get("items"))


@R.add("GET", "/doc/documents/<did>/metadata", permission="doc.use", feature="doc.metadata", codes=["DOC015"])
def doc_metadata(req, ctx):
    return D(req).metadata.analyze(P(req), req.params["did"])


# ======================================================================================= DOC016 conversion
@R.add("GET", "/doc/convert/engines", permission="doc.use", feature="doc.convert", codes=["DOC016"])
def doc_engines(req, ctx):
    return D(req).convert.engines()


@R.add("GET", "/doc/documents/<did>/convert", permission="doc.use", feature="doc.convert", codes=["DOC016"])
def doc_convert(req, ctx):
    data, mime, name = D(req).convert.convert(P(req), req.params["did"], req.q("target", ""), engine=req.q("engine", "internal"))
    return _download(data, mime, name)


@R.add("POST", "/doc/convert", permission="doc.use", feature="doc.convert", codes=["DOC016"])
def doc_convert_upload(req, ctx):
    fn, data, f = _upload(req)
    out, mime, name = D(req).convert.convert_upload(P(req), fn, data, f.get("target") or req.q("target", ""), engine=f.get("engine") or req.q("engine", "internal"))
    return _download(out, mime, name)


# ======================================================================================= DOC017 search, DOC018 collections
@R.add("GET", "/doc/search", permission="doc.use", feature="doc.search", codes=["DOC017"])
def doc_search(req, ctx):
    return D(req).search.search(P(req), req.q("q", ""), limit=_int(req, "limit", 10, 1, 50), label=req.q("label"), collection_id=req.q("collection"), semantic=req.q("semantic", "0") == "1")


@R.add("GET", "/doc/documents/<did>/similar", permission="doc.use", feature="doc.search", codes=["DOC017", "DOC023"])
def doc_similar(req, ctx):
    D(req).reader.acl.file(P(req), req.params["did"], "view")
    return D(req).search.similar(P(req), req.params["did"], limit=_int(req, "limit", 5, 1, 20))


@R.add("GET", "/doc/collections", permission="doc.use", feature="doc.collections", codes=["DOC018"])
def col_list(req, ctx):
    return D(req).collections.list(P(req))


@R.add("POST", "/doc/collections", permission="doc.use", feature="doc.collections", schema={"name": (str, True, {"min": 2, "max": 80}), "description": (str, False, {"default": "", "max": 500})}, codes=["DOC018"])
def col_create(req, ctx):
    return Response(201, {"data": D(req).collections.create(P(req), ctx.body["name"], ctx.body["description"])})


@R.add("GET", "/doc/collections/<cid>", permission="doc.use", feature="doc.collections", codes=["DOC018"])
def col_get(req, ctx):
    return D(req).collections.get(P(req), req.params["cid"])


@R.add("DELETE", "/doc/collections/<cid>", permission="doc.use", feature="doc.collections", codes=["DOC018"])
def col_delete(req, ctx):
    return D(req).collections.delete(P(req), req.params["cid"])


@R.add("POST", "/doc/collections/<cid>/documents", permission="doc.use", feature="doc.collections", schema={"document_ids": (list, True, {"max_items": 200})}, codes=["DOC018"])
def col_add(req, ctx):
    return D(req).collections.add(P(req), req.params["cid"], ctx.body["document_ids"])


@R.add("DELETE", "/doc/collections/<cid>/documents/<did>", permission="doc.use", feature="doc.collections", codes=["DOC018"])
def col_remove(req, ctx):
    return D(req).collections.remove(P(req), req.params["cid"], req.params["did"])


@R.add("PUT", "/doc/collections/<cid>/members/<uid>", permission="doc.use", feature="doc.collections", schema={"permission": (str, True, {"choices": ["view", "comment", "edit"]})}, codes=["DOC018", "DOC024"])
def col_member(req, ctx):
    return D(req).collections.set_member(P(req), req.params["cid"], req.params["uid"], ctx.body["permission"])


@R.add("DELETE", "/doc/collections/<cid>/members/<uid>", permission="doc.use", feature="doc.collections", codes=["DOC018", "DOC024"])
def col_member_remove(req, ctx):
    return D(req).collections.remove_member(P(req), req.params["cid"], req.params["uid"])


@R.add("GET", "/doc/collections/<cid>/digest", permission="doc.use", feature="doc.collections", codes=["DOC018"])
def col_digest(req, ctx):
    return D(req).collections.digest(P(req), req.params["cid"])


# ======================================================================================= DOC019 annotations, DOC020 highlights
@R.add("GET", "/doc/documents/<did>/annotations", permission="doc.use", feature="doc.annotate", codes=["DOC019"])
def ann_list(req, ctx):
    return D(req).annotate.list(P(req), req.params["did"], kind=req.q("kind"), status=req.q("status"), author=req.q("author"), threads=req.q("threads", "1") == "1")


@R.add("POST", "/doc/documents/<did>/annotations", permission="doc.use", feature="doc.annotate", schema={"kind": (str, False, {"default": "comment", "choices": ["comment", "question", "task", "issue"]}), "body": (str, True, {"min": 1, "max": 4000}),
       "start": (int, False, {"min": 0}), "end": (int, False, {"min": 1}), "quote": (str, False, {"max": 5000}), "parent_id": (str, False)}, codes=["DOC019"])
def ann_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": D(req).annotate.add(P(req), req.params["did"], b["kind"], b["body"], start=b.get("start"), end=b.get("end"), quote=b.get("quote"), parent_id=b.get("parent_id"))})


@R.add("PATCH", "/doc/annotations/<aid>", permission="doc.use", feature="doc.annotate", schema={"body": (str, False, {"max": 4000}), "status": (str, False, {"choices": ["open", "resolved"]})}, codes=["DOC019"])
def ann_update(req, ctx):
    if "status" in ctx.body:
        return D(req).annotate.set_status(P(req), req.params["aid"], ctx.body["status"])
    if "body" in ctx.body:
        return D(req).annotate.update(P(req), req.params["aid"], ctx.body["body"])
    raise ValidationError("send body or status")


@R.add("DELETE", "/doc/annotations/<aid>", permission="doc.use", feature="doc.annotate", codes=["DOC019"])
def ann_delete(req, ctx):
    return D(req).annotate.delete(P(req), req.params["aid"])


@R.add("GET", "/doc/documents/<did>/annotations/export", permission="doc.use", feature="doc.annotate", codes=["DOC019"])
def ann_export(req, ctx):
    return D(req).annotate.export(P(req), req.params["did"], req.q("format", "markdown"))


@R.add("GET", "/doc/documents/<did>/highlights", permission="doc.use", feature="doc.highlight", codes=["DOC020"])
def hl_list(req, ctx):
    return D(req).annotate.highlights(P(req), req.params["did"])


@R.add("POST", "/doc/documents/<did>/highlights", permission="doc.use", feature="doc.highlight", schema={"start": (int, True, {"min": 0}), "end": (int, True, {"min": 1}), "color": (str, False, {"default": "yellow"}), "label": (str, False, {"max": 60})}, codes=["DOC020"])
def hl_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": D(req).annotate.highlight(P(req), req.params["did"], b["start"], b["end"], color=b["color"], label=b.get("label"))})


@R.add("POST", "/doc/documents/<did>/highlights/auto", permission="doc.use", feature="doc.highlight", schema={"strategy": (str, True), "query": (str, False, {"max": 300}), "types": (list, False, {"max_items": 20}), "color": (str, False),
       "replace": (bool, False, {"default": True}), "limit": (int, False, {"default": 100, "min": 1, "max": 500})}, codes=["DOC020"])
def hl_auto(req, ctx):
    b = ctx.body
    return D(req).annotate.auto_highlight(P(req), req.params["did"], b["strategy"], query=b.get("query"), types=b.get("types"), color=b.get("color"), replace=b["replace"], limit=b["limit"])


@R.add("GET", "/doc/documents/<did>/highlights/render", permission="doc.use", feature="doc.highlight", codes=["DOC020"])
def hl_render(req, ctx):
    end = req.q("end")
    return D(req).annotate.render(P(req), req.params["did"], fmt=req.q("format", "html"), start=_int(req, "start", 0), end=int(end) if end else None)


@R.add("DELETE", "/doc/highlights/<hid>", permission="doc.use", feature="doc.highlight", codes=["DOC020"])
def hl_delete(req, ctx):
    return D(req).annotate.remove_highlight(P(req), req.params["hid"])


# ======================================================================================= DOC021 chat, DOC022 multi-document reasoning
@R.add("POST", "/doc/chats", permission="doc.use", feature="doc.chat", schema={"document_ids": (list, True, {"max_items": 10}), "title": (str, False, {"max": 120})}, codes=["DOC021"])
def chat_create(req, ctx):
    return Response(201, {"data": D(req).chat.create(P(req), ctx.body["document_ids"], ctx.body.get("title"))})


@R.add("GET", "/doc/chats", permission="doc.use", feature="doc.chat", codes=["DOC021"])
def chat_list(req, ctx):
    return D(req).chat.list(P(req))


@R.add("GET", "/doc/chats/<cid>", permission="doc.use", feature="doc.chat", codes=["DOC021"])
def chat_get(req, ctx):
    return D(req).chat.get(P(req), req.params["cid"])


@R.add("POST", "/doc/chats/<cid>/messages", permission="doc.use", feature="doc.chat", schema={"message": (str, True, {"min": 1, "max": 4000}), "language": (str, False, {"choices": LANGS})}, codes=["DOC021"])
def chat_send(req, ctx):
    return D(req).chat.send(P(req), req.params["cid"], ctx.body["message"], language=ctx.body.get("language"))


@R.add("DELETE", "/doc/chats/<cid>", permission="doc.use", feature="doc.chat", codes=["DOC021"])
def chat_delete(req, ctx):
    return D(req).chat.delete(P(req), req.params["cid"])


@R.add("GET", "/doc/documents/<did>/suggested-questions", permission="doc.use", feature="doc.chat", codes=["DOC021"])
def chat_suggest(req, ctx):
    return D(req).chat.suggest_questions(P(req), req.params["did"])


@R.add("POST", "/doc/reason", permission="doc.use", feature="doc.reasoning", schema={"question": (str, True, {"min": 3, "max": 2000}), "document_ids": (list, True, {"max_items": 12}),
       "mode": (str, False, {"default": "answer", "choices": ["answer", "timeline", "matrix", "conflicts"]}), "attributes": (list, False, {"max_items": 10})}, codes=["DOC022"])
def doc_reason(req, ctx):
    b = ctx.body
    return D(req).chat.reason(P(req), b["question"], b["document_ids"], mode=b["mode"], attributes=b.get("attributes"))


# ======================================================================================= DOC023 links
@R.add("GET", "/doc/documents/<did>/links", permission="doc.use", feature="doc.links", codes=["DOC023"])
def link_list(req, ctx):
    return D(req).links.links(P(req), req.params["did"])


@R.add("POST", "/doc/documents/<did>/links", permission="doc.use", feature="doc.links", schema={"dst_kind": (str, True, {"choices": ["doc", "kno"]}), "dst_id": (str, True), "relation": (str, False, {"default": "related"}), "note": (str, False, {"max": 300})}, codes=["DOC023"])
def link_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": D(req).links.link(P(req), req.params["did"], b["dst_kind"], b["dst_id"], relation=b["relation"], note=b.get("note"))})


@R.add("DELETE", "/doc/links/<lid>", permission="doc.use", feature="doc.links", codes=["DOC023"])
def link_delete(req, ctx):
    return D(req).links.unlink(P(req), req.params["lid"])


@R.add("GET", "/doc/documents/<did>/related", permission="doc.use", feature="doc.links", codes=["DOC023"])
def link_related(req, ctx):
    return D(req).links.related(P(req), req.params["did"], limit=_int(req, "limit", 8, 1, 30))


@R.add("POST", "/doc/documents/<did>/links/auto", permission="doc.use", feature="doc.links", codes=["DOC023"])
def link_auto(req, ctx):
    return D(req).links.auto_link(P(req), req.params["did"])


@R.add("GET", "/doc/documents/<did>/knowledge-matches", permission="doc.use", feature="doc.links", codes=["DOC023"])
def link_kno(req, ctx):
    return D(req).links.knowledge_matches(P(req), req.params["did"], limit=_int(req, "limit", 6, 1, 20))


@R.add("GET", "/doc/documents/<did>/graph", permission="doc.use", feature="doc.links", codes=["DOC023"])
def link_graph(req, ctx):
    return D(req).links.graph(P(req), req.params["did"], depth=_int(req, "depth", 2, 1, 3))


@R.add("POST", "/doc/documents/<did>/publish-knowledge", permission="doc.use", feature="doc.links", schema={"source_id": (str, True), "doc_type": (str, False)}, codes=["DOC023"])
def link_publish(req, ctx):
    return Response(201, {"data": D(req).links.publish_to_knowledge(P(req), req.params["did"], ctx.body["source_id"], doc_type=ctx.body.get("doc_type"))})


# ======================================================================================= DOC024 access control
@R.add("GET", "/doc/documents/<did>/access", permission="doc.use", feature="doc.access", codes=["DOC024"])
def acl_grants(req, ctx):
    return D(req).acl.grants(P(req), req.params["did"])


@R.add("GET", "/doc/documents/<did>/access/effective", permission="doc.use", feature="doc.access", codes=["DOC024"])
def acl_effective(req, ctx):
    return D(req).acl.effective_access(P(req), req.params["did"])


@R.add("POST", "/doc/documents/<did>/share", permission="doc.use", feature="doc.access", schema={"principal_type": (str, True, {"choices": ["user", "role", "tenant"]}), "principal_id": (str, False, {"default": "*"}),
       "permission": (str, True, {"choices": ["view", "comment", "edit", "admin"]}), "expires_at": (float, False)}, codes=["DOC024"])
def acl_share(req, ctx):
    b = ctx.body
    return Response(201, {"data": D(req).acl.share(P(req), req.params["did"], b["principal_type"], b["principal_id"], b["permission"], expires_at=b.get("expires_at"))})


@R.add("DELETE", "/doc/documents/<did>/share", permission="doc.use", feature="doc.access", codes=["DOC024"])
def acl_revoke(req, ctx):
    """Query: principal_type=user|role|tenant & principal_id (omit for tenant)."""
    pt = req.q("principal_type", "")
    if pt not in ("user", "role", "tenant"):
        raise ValidationError("principal_type must be user, role or tenant")
    return D(req).acl.revoke(P(req), req.params["did"], pt, req.q("principal_id", "*"))


@R.add("PUT", "/doc/documents/<did>/classification", permission="doc.use", feature="doc.access", schema={"classification": (str, True, {"choices": CLASSES})}, codes=["DOC024"])
def acl_classify(req, ctx):
    return D(req).acl.set_classification(P(req), req.params["did"], ctx.body["classification"])


@R.add("GET", "/doc/admin/overview", permission="doc.admin", feature="doc.access", codes=["DOC024"])
def acl_overview(req, ctx):
    return D(req).acl.admin_overview(P(req))


# ======================================================================================= DOC025 history
@R.add("GET", "/doc/documents/<did>/history", permission="doc.use", feature="doc.history", codes=["DOC025"])
def hist_list(req, ctx):
    D(req).acl.file(P(req), req.params["did"], "view")
    return D(req).history.list(P(req), req.params["did"], action=req.q("action"), since_seq=_int(req, "since", 0), limit=_int(req, "limit", 100, 1, 500))


@R.add("GET", "/doc/documents/<did>/history/verify", permission="doc.use", feature="doc.history", codes=["DOC025"])
def hist_verify(req, ctx):
    D(req).acl.file(P(req), req.params["did"], "view")
    return D(req).history.verify(P(req), req.params["did"])


@R.add("GET", "/doc/documents/<did>/history/summary", permission="doc.use", feature="doc.history", codes=["DOC025"])
def hist_summary(req, ctx):
    D(req).acl.file(P(req), req.params["did"], "view")
    return D(req).history.summary(P(req), req.params["did"])


@R.add("GET", "/doc/activity", permission="doc.use", feature="doc.history", codes=["DOC025"])
def hist_activity(req, ctx):
    return D(req).history.user_activity(P(req), limit=_int(req, "limit", 100, 1, 500))
