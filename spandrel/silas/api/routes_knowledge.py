"""REST surface of the KNOWLEDGE microservice (KNO001-KNO035)."""
from __future__ import annotations
import base64
import os
import tempfile
from ..errors import NotFound, ValidationError
from .framework import Request, Response, Router

R = Router()


def _kn(req):
    return req.environ["silas.app"].knowledge


@R.add("GET", "/knowledge/sources", permission="knowledge.read", codes=["KNO001", "KNO002"])
def sources(req, ctx):
    return _kn(req).repo.list_sources(req.principal)


@R.add("POST", "/knowledge/sources", permission="knowledge.write", schema={"name": (str, True, {"min": 2, "max": 200}), "kind": (str, False, {"default": "document_set"}), "classification": (str, False, {"default": "internal"}),
       "owner": (str, False), "uri": (str, False), "trust": (float, False, {"default": 0.5, "min": 0, "max": 1}), "allowed_roles": (list, False), "refresh_days": (int, False, {"min": 1})}, codes=["KNO002", "KNO026"])
def add_source(req, ctx):
    b = dict(ctx.body)
    name = b.pop("name")
    return Response(201, {"data": _kn(req).repo.register_source(req.principal, name, **b)})


@R.add("PUT", "/knowledge/sources/<sid>/status", permission="knowledge.admin", schema={"status": (str, True, {"choices": ["active", "paused", "retired"]})}, codes=["KNO002"])
def source_status(req, ctx):
    return _kn(req).repo.set_source_status(req.principal, req.params["sid"], ctx.body["status"])


@R.add("GET", "/knowledge/documents", permission="knowledge.read", codes=["KNO003"])
def docs(req, ctx):
    return _kn(req).repo.list_documents(req.principal, source_id=req.q("source_id"), state=req.q("state"), doc_type=req.q("type"), query=req.q("q"), limit=req.q("limit", 50, int), offset=req.q("offset", 0, int))


@R.add("POST", "/knowledge/documents", permission="knowledge.write", raw_body=True, codes=["KNO003", "KNO004", "KNO005", "KNO006", "KNO007", "KNO008", "KNO009", "KNO010", "KNO011", "KNO012", "KNO013", "KNO014", "KNO028", "KNO033"])
def upload(req: Request, ctx):
    """multipart/form-data (file + fields) or JSON {source_id, filename, content_base64 | text}. async=1 queues ingestion as a job."""
    ct = req.headers.get("content-type", "")
    if "multipart/form-data" in ct:
        fields, files = req.multipart()
        if "file" not in files:
            raise ValidationError("multipart field 'file' required")
        filename, data, mime = files["file"]
        if mime in ("application/octet-stream", "binary/octet-stream", "", None):
            mime = None          # generic browser type: sniff the real format from the bytes
    else:
        fields = req.json()
        filename = fields.get("filename") or "document.txt"
        if fields.get("content_base64"):
            try:
                data = base64.b64decode(fields["content_base64"], validate=True)
            except Exception as exc:
                raise ValidationError("content_base64 is not valid base64") from exc
        elif isinstance(fields.get("text"), str):
            data = fields["text"].encode()
        else:
            raise ValidationError("provide content_base64 or text")
        mime = fields.get("mime")
    sid = fields.get("source_id")
    if not sid:
        raise ValidationError("source_id required")
    opts = {k: fields[k] for k in ("title", "doc_type", "category", "classification", "change_note") if fields.get(k)}
    if fields.get("replace_document_id"):
        opts["replace_document_id"] = fields["replace_document_id"]
    if str(fields.get("auto_approve", "")).lower() in ("1", "true", "yes"):
        opts["auto_approve"] = True
    for tf in ("expires_at", "effective_from"):
        if fields.get(tf):
            try:
                opts[tf] = float(fields[tf])
            except ValueError as exc:
                raise ValidationError(f"{tf} must be a unix timestamp") from exc
    app = req.environ["silas.app"]
    if req.q("async") == "1":
        os.makedirs(app.settings.document_dir + "/_incoming", exist_ok=True)
        fd, path = tempfile.mkstemp(dir=app.settings.document_dir + "/_incoming", suffix=".upload")
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(data)
            jid = app.jobs.submit("knowledge.ingest", {"path": path, "filename": filename, "source_id": sid, "user_id": req.principal.user_id, **opts}, queue="knowledge", tenant_id=req.principal.tenant_id)
        except Exception:
            try:
                os.unlink(path)
            except OSError:
                pass
            raise
        return Response(202, {"data": {"job_id": jid}})
    r = _kn(req).repo.ingest(req.principal, sid, filename, data, mime=mime, **opts)
    return Response(200 if r.unchanged else 201, {"data": vars(r)})


@R.add("GET", "/knowledge/documents/<did>", permission="knowledge.read", codes=["KNO003"])
def doc_get(req, ctx):
    return _kn(req).repo.get_document(req.principal, req.params["did"])


@R.add("GET", "/knowledge/documents/<did>/text", permission="knowledge.read", codes=["KNO003"])
def doc_text(req, ctx):
    return {"text": _kn(req).repo.document_text(req.principal, req.params["did"], req.q("version", None, int))}


@R.add("DELETE", "/knowledge/documents/<did>", permission="knowledge.admin", codes=["KNO003"])
def doc_del(req, ctx):
    _kn(req).repo.delete_document(req.principal, req.params["did"])
    return {"deleted": req.params["did"]}


@R.add("GET", "/knowledge/documents/<did>/versions", permission="knowledge.read", codes=["KNO023"])
def versions(req, ctx):
    return _kn(req).repo.versions(req.principal, req.params["did"])


@R.add("GET", "/knowledge/documents/<did>/diff", permission="knowledge.read", codes=["KNO023"])
def diff(req, ctx):
    return _kn(req).repo.diff_versions(req.principal, req.params["did"], req.q("from", 1, int), req.q("to", 2, int))


@R.add("POST", "/knowledge/documents/<did>/rollback", permission="knowledge.write", schema={"version": (int, True, {"min": 1})}, codes=["KNO023"])
def rollback(req, ctx):
    return vars(_kn(req).repo.rollback_version(req.principal, req.params["did"], ctx.body["version"]))


@R.add("POST", "/knowledge/documents/<did>/approval", permission="knowledge.write", codes=["KNO025"])
def req_approval(req, ctx):
    return Response(201, {"data": _kn(req).repo.request_approval(req.principal, req.params["did"])})


@R.add("GET", "/knowledge/approvals", permission="knowledge.approve", codes=["KNO025"])
def pending(req, ctx):
    return _kn(req).repo.pending_approvals(req.principal)


@R.add("POST", "/knowledge/approvals/<rid>", permission="knowledge.approve", schema={"approve": (bool, True), "note": (str, False, {"max": 1000})}, codes=["KNO025"])
def decide(req, ctx):
    return _kn(req).repo.decide_approval(req.principal, req.params["rid"], ctx.body["approve"], ctx.body.get("note", ""))


@R.add("PUT", "/knowledge/documents/<did>/expiry", permission="knowledge.write", schema={"expires_at": (float, False)}, codes=["KNO024"])
def expiry(req, ctx):
    return _kn(req).repo.set_expiry(req.principal, req.params["did"], ctx.body.get("expires_at"))


@R.add("POST", "/knowledge/search", permission="knowledge.read", feature="knowledge.search", schema={"query": (str, True, {"min": 1, "max": 1000}), "mode": (str, False, {"default": "hybrid", "choices": ["hybrid", "keyword", "semantic"]}),
       "top_k": (int, False, {"default": 5, "min": 1, "max": 20}), "window": (int, False, {"default": 1, "min": 0, "max": 3}), "document_ids": (list, False)}, codes=["KNO016", "KNO017", "KNO018", "KNO019"])
def search(req, ctx):
    b, kn = ctx.body, _kn(req)
    filters = {**kn.repo.retrieval_filters(req.principal), "document_ids": b["document_ids"]} if b.get("document_ids") else None
    hits = kn.search.contextual(req.principal, b["query"], top_k=b["top_k"], window=b["window"], mode=b["mode"], filters=filters)
    return {"query": b["query"], "mode": b["mode"], "hits": [h.to_dict() for h in hits]}


@R.add("POST", "/knowledge/ask", permission="knowledge.read", feature="chat.rag", schema={"question": (str, True, {"min": 1, "max": 2000}), "top_k": (int, False, {"default": 5, "min": 1, "max": 10}), "verify": (bool, False, {"default": True})}, codes=["KNO020", "KNO021", "KNO022"])
def ask(req, ctx):
    return _kn(req).rag.answer(req.principal, ctx.body["question"], top_k=ctx.body["top_k"], verify=ctx.body["verify"])


@R.add("POST", "/knowledge/citations/verify", permission="knowledge.read", schema={"answer": (str, True, {"max": 20000}), "question": (str, True, {"max": 2000})}, codes=["KNO022"])
def verify(req, ctx):
    kn = _kn(req)
    ctxr = kn.rag.build_context(req.principal, ctx.body["question"])
    rep = kn.citations.verify(ctx.body["answer"], ctxr.passages)
    return {**{k: v for k, v in rep.items() if k != "citations"}, "citations": [vars(c) for c in rep["citations"]], "sources": ctxr.source_list()}


@R.add("GET", "/knowledge/messages/<mid>/citations", permission="knowledge.read", codes=["KNO021"])
def msg_citations(req, ctx):
    app = req.environ["silas.app"]
    row = app.db.one("SELECT c.tenant_id FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.id=?", [req.params["mid"]])
    if not row or row["tenant_id"] != req.principal.tenant_id:
        raise NotFound("message not found")
    app.chat.store.message(req.principal, req.params["mid"])      # enforces conversation access
    return _kn(req).citations.sources_for_message(req.params["mid"])


@R.add("POST", "/knowledge/evaluate", permission="knowledge.admin", schema={"cases": (list, True, {"max_items": 200}), "k": (int, False, {"default": 5, "min": 1, "max": 20}), "mode": (str, False, {"default": "hybrid"})}, codes=["KNO020"])
def evaluate(req, ctx):
    return _kn(req).rag.evaluate(req.principal, ctx.body["cases"], k=ctx.body["k"], mode=ctx.body["mode"])


@R.add("POST", "/knowledge/conflicts/detect", permission="knowledge.write", codes=["KNO027"])
def detect_conflicts(req, ctx):
    return _kn(req).governance.detect_conflicts(req.principal)


@R.add("GET", "/knowledge/conflicts", permission="knowledge.write", codes=["KNO027"])
def conflicts(req, ctx):
    return _kn(req).governance.list_conflicts(req.principal, req.q("status", "open"))


@R.add("POST", "/knowledge/conflicts/<cid>/resolve", permission="knowledge.approve", schema={"resolution": (str, True, {"choices": ["keep_both", "superseded", "dismissed"]}), "archive_document": (str, False)}, codes=["KNO027"])
def resolve_conflict(req, ctx):
    return _kn(req).governance.resolve_conflict(req.principal, req.params["cid"], ctx.body["resolution"], archive_document=ctx.body.get("archive_document"))


@R.add("GET", "/knowledge/duplicates", permission="knowledge.write", codes=["KNO028"])
def duplicates(req, ctx):
    return _kn(req).repo.duplicate_report(req.principal, req.q("threshold", 0.85, float))


@R.add("GET", "/knowledge/gaps", permission="knowledge.write", codes=["KNO029"])
def gaps(req, ctx):
    kn = _kn(req)
    return {"gaps": kn.governance.gaps(req.principal, min_count=req.q("min_count", 1, int)), "coverage": kn.governance.coverage_by_category(req.principal)}


@R.add("PUT", "/knowledge/gaps/<gid>", permission="knowledge.write", schema={"status": (str, True, {"choices": ["resolved", "ignored", "open"]})}, codes=["KNO029"])
def gap_status(req, ctx):
    _kn(req).governance.resolve_gap(req.principal, req.params["gid"], ctx.body["status"])
    return {"id": req.params["gid"], "status": ctx.body["status"]}


@R.add("POST", "/knowledge/reindex", permission="knowledge.admin", schema={"document_ids": (list, False), "force_fallback": (bool, False, {"default": False})}, codes=["KNO030"])
def reindex(req, ctx):
    jid = req.environ["silas.app"].jobs.submit("knowledge.reindex", {"user_id": req.principal.user_id, "document_ids": ctx.body.get("document_ids"), "force_fallback": ctx.body["force_fallback"]}, queue="knowledge")
    return Response(202, {"data": {"job_id": jid}})


@R.add("GET", "/knowledge/stale", permission="knowledge.write", codes=["KNO031", "KNO024"])
def stale(req, ctx):
    kn = _kn(req)
    return {"stale_sources": kn.repo.detect_stale(req.principal.tenant_id), "expiry": kn.repo.expire_due(req.principal.tenant_id) if req.q("apply") == "1" and req.principal.can("knowledge.admin") else None}


@R.add("GET", "/knowledge/analytics", permission="knowledge.write", codes=["KNO032"])
def analytics(req, ctx):
    return _kn(req).governance.analytics(req.principal, since=req.q("since", None, float))


@R.add("POST", "/knowledge/backups", permission="knowledge.admin", codes=["KNO034"])
def backup(req, ctx):
    return Response(201, {"data": _kn(req).governance.backup(req.principal, req.environ["silas.app"].settings.backup_dir)})


@R.add("GET", "/knowledge/backups", permission="knowledge.admin", codes=["KNO034"])
def backups(req, ctx):
    return _kn(req).governance.list_backups(req.principal)


@R.add("POST", "/knowledge/backups/<bid>/restore", permission="knowledge.admin", schema={"mode": (str, False, {"default": "merge", "choices": ["merge", "replace"]})}, codes=["KNO035"])
def restore(req, ctx):
    app = req.environ["silas.app"]
    row = app.db.one("SELECT path FROM knowledge_backups WHERE id=? AND tenant_id=?", [req.params["bid"], req.principal.tenant_id])
    if not row:
        raise NotFound("backup not found")
    return _kn(req).governance.restore(req.principal, row["path"], mode=ctx.body["mode"])


@R.add("GET", "/knowledge/vector-store", permission="knowledge.admin", codes=["KNO015"])
def vstats(req, ctx):
    return _kn(req).vectors.stats(req.principal.tenant_id)


@R.add("GET", "/knowledge/capabilities", permission="knowledge.read", codes=["KNO004"])
def caps(req, ctx):
    from ..knowledge.extract import IngestionEngine
    return IngestionEngine.supported()
