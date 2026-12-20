"""REST surface of the CHAT microservice (INT001-INT030)."""
from __future__ import annotations
import base64
from ..chat.engine import TurnOptions
from ..chat.personas import PERSONAS
from ..errors import NotFound, ValidationError
from ..models.streaming import StreamHandle, to_sse
from .framework import Request, Response, Router

R = Router()
TURN = {"message": (str, True, {"min": 1, "max": 20000}), "conversation_id": (str, False), "persona": (str, False, {"default": "general", "choices": sorted(PERSONAS)}),
        "use_knowledge": (bool, False), "document_ids": (list, False, {"max_items": 20}), "temperature": (float, False, {"default": 0.3, "min": 0, "max": 2}),
        "max_tokens": (int, False, {"default": 900, "min": 16, "max": 4096}), "prefer_model": (str, False), "follow_ups": (bool, False, {"default": False}),
        "verify_citations": (bool, False, {"default": True}), "images": (list, False, {"max_items": 4}), "top_k": (int, False, {"default": 5, "min": 1, "max": 12}),
        "session_id": (str, False), "language": (str, False)}


def _opts(b: dict) -> TurnOptions:
    return TurnOptions(persona=b["persona"], use_knowledge=b.get("use_knowledge"), document_ids=b.get("document_ids", []), temperature=b["temperature"], max_tokens=b["max_tokens"],
                       prefer_model=b.get("prefer_model"), follow_ups=b["follow_ups"], verify_citations=b["verify_citations"], images=b.get("images", []), top_k=b["top_k"],
                       session_id=b.get("session_id"), language=b.get("language"))


@R.add("POST", "/chat/messages", permission="chat.use", feature="chat.basic", schema=TURN, codes=["INT001", "INT002", "INT003", "INT017", "INT019", "INT020", "INT027", "INT029", "INT030"])
def send(req: Request, ctx):
    app = req.environ["silas.app"]
    b = ctx.body
    res = app.gateway.idempotent(ctx, lambda: app.chat.engine.turn(req.principal, b["message"], b.get("conversation_id"), _opts(b)))
    app.metering.record("chat.turns", 1, tenant_id=req.principal.tenant_id, user_id=req.principal.user_id, dimension=res.get("model"))
    return res


@R.add("POST", "/chat/stream", permission="chat.use", feature="chat.streaming", schema=TURN, codes=["INT016"])
def stream(req: Request, ctx):
    app = req.environ["silas.app"]
    b = ctx.body
    handle = StreamHandle()
    events = app.chat.engine.stream_turn(req.principal, b["message"], b.get("conversation_id"), _opts(b), handle)

    def gen():
        try:
            for ev in events:
                yield to_sse(ev)
        except GeneratorExit:      # client disconnected: stop the model, keep the partial answer
            handle.cancel()
            raise
        except Exception as exc:
            app.exceptions.capture(exc, {"where": "chat.stream"})
            yield to_sse({"type": "error", "message": getattr(exc, "message", "stream failed")})
    app.metering.record("chat.turns", 1, tenant_id=req.principal.tenant_id, user_id=req.principal.user_id, dimension="stream")
    return Response(200, stream=gen(), content_type="text/event-stream")


@R.add("POST", "/chat/analyze", permission="chat.use", schema={"text": (str, True, {"max": 5000}), "has_document": (bool, False, {"default": False}), "has_history": (bool, False, {"default": False})}, codes=["INT021", "INT022", "INT023", "INT024", "INT026"])
def analyze(req, ctx):
    a = req.environ["silas.app"].chat.engine.analyse(req.principal, ctx.body["text"], has_history=ctx.body["has_history"], has_document=ctx.body["has_document"])
    return {k: v for k, v in a.items() if not k.startswith("_")}


@R.add("POST", "/chat/structured", permission="chat.use", schema={"instruction": (str, True, {"max": 8000}), "schema": (dict, True), "context": (str, False, {"max": 20000})}, codes=["INT028"])
def structured(req, ctx):
    return req.environ["silas.app"].chat.engine.structured(req.principal, ctx.body["instruction"], ctx.body["schema"], context=ctx.body.get("context", ""))


@R.add("POST", "/chat/translate", permission="chat.use", schema={"text": (str, True, {"max": 20000}), "target": (str, True, {"max": 5})}, codes=["INT027"])
def translate(req, ctx):
    return req.environ["silas.app"].chat.engine.ensure_language(req.principal, ctx.body["text"], ctx.body["target"])


@R.add("GET", "/chat/personas", permission="chat.use", codes=["INT001"])
def personas(req, ctx):
    return sorted(PERSONAS)


@R.add("GET", "/chat/conversations", permission="chat.use", codes=["INT011", "INT015"])
def conv_list(req, ctx):
    s = req.environ["silas.app"].chat.store
    return {"conversations": s.list(req.principal, status=req.q("status", "active"), limit=req.q("limit", 50, int), offset=req.q("offset", 0, int), persona=req.q("persona")),
            "shared_with_me": s.shared_with_me(req.principal)}


@R.add("POST", "/chat/conversations", permission="chat.use", schema={"title": (str, False, {"max": 200}), "persona": (str, False, {"default": "general", "choices": sorted(PERSONAS)})}, codes=["INT015"])
def conv_create(req, ctx):
    return Response(201, {"data": req.environ["silas.app"].chat.store.create(req.principal, title=ctx.body.get("title", ""), persona=ctx.body["persona"])})


@R.add("GET", "/chat/conversations/<cid>", permission="chat.use", codes=["INT011", "INT009"])
def conv_get(req, ctx):
    s = req.environ["silas.app"].chat.store
    c = s.get(req.principal, req.params["cid"])
    return {**c, "messages": s.messages(req.principal, req.params["cid"], after_seq=req.q("after_seq", 0, int))}


@R.add("PATCH", "/chat/conversations/<cid>", permission="chat.use", schema={"title": (str, False, {"max": 200}), "archived": (bool, False)}, codes=["INT011"])
def conv_patch(req, ctx):
    s = req.environ["silas.app"].chat.store
    if "title" in ctx.body:
        s.rename(req.principal, req.params["cid"], ctx.body["title"])
    if "archived" in ctx.body:
        s.archive(req.principal, req.params["cid"], ctx.body["archived"])
    return s.get(req.principal, req.params["cid"])


@R.add("DELETE", "/chat/conversations/<cid>", permission="chat.use", codes=["INT011"])
def conv_delete(req, ctx):
    req.environ["silas.app"].chat.store.delete(req.principal, req.params["cid"])
    return {"deleted": req.params["cid"]}


@R.add("POST", "/chat/conversations/<cid>/regenerate", permission="chat.use", schema={"different_model": (bool, False, {"default": False}), "temperature": (float, False, {"default": 0.5})}, codes=["INT017"])
def regen(req, ctx):
    return req.environ["silas.app"].chat.engine.regenerate(req.principal, req.params["cid"], opts=TurnOptions(temperature=ctx.body["temperature"]), different_model=ctx.body["different_model"])


@R.add("POST", "/chat/conversations/<cid>/branch", permission="chat.use", schema={"from_message_id": (str, True), "title": (str, False)}, codes=["INT010"])
def branch(req, ctx):
    return Response(201, {"data": req.environ["silas.app"].chat.store.branch(req.principal, req.params["cid"], ctx.body["from_message_id"], title=ctx.body.get("title", ""))})


@R.add("GET", "/chat/conversations/<cid>/branches", permission="chat.use", codes=["INT010"])
def branches(req, ctx):
    return req.environ["silas.app"].chat.store.branches(req.principal, req.params["cid"])


@R.add("GET", "/chat/search", permission="chat.use", codes=["INT012", "INT009"])
def search(req, ctx):
    q = req.q("q", "")
    if not q.strip():
        raise ValidationError("q is required")
    return req.environ["silas.app"].chat.store.search(req.principal, q, limit=req.q("limit", 20, int), include_shared=req.q("shared", "0") == "1")


@R.add("GET", "/chat/conversations/<cid>/export", permission="chat.use", codes=["INT013"])
def export(req, ctx):
    name, mime, body = req.environ["silas.app"].chat.store.export(req.principal, req.params["cid"], req.q("format", "json"))
    return Response(200, raw=body, content_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'})


@R.add("POST", "/chat/conversations/<cid>/shares", permission="chat.use", schema={"user_id": (str, False), "role": (str, False), "permission": (str, False, {"default": "read", "choices": ["read", "write"]}),
       "expires_in_s": (float, False, {"min": 60})}, codes=["INT014"])
def share(req, ctx):
    b = ctx.body
    return Response(201, {"data": req.environ["silas.app"].chat.store.share(req.principal, req.params["cid"], user_id=b.get("user_id"), role=b.get("role"), permission=b["permission"], expires_in_s=b.get("expires_in_s"))})


@R.add("GET", "/chat/conversations/<cid>/shares", permission="chat.use", codes=["INT014"])
def shares(req, ctx):
    return req.environ["silas.app"].chat.store.shares(req.principal, req.params["cid"])


@R.add("DELETE", "/chat/conversations/<cid>/shares/<gid>", permission="chat.use", codes=["INT014"])
def unshare(req, ctx):
    return {"removed": req.environ["silas.app"].chat.store.unshare(req.principal, req.params["cid"], req.params["gid"])}


@R.add("POST", "/chat/messages/<mid>/feedback", permission="chat.use", schema={"rating": (int, True, {"min": -1, "max": 5}), "tags": (list, False, {"max_items": 8}), "comment": (str, False, {"max": 2000})}, codes=["INT018"])
def feedback(req, ctx):
    return req.environ["silas.app"].chat.store.feedback(req.principal, req.params["mid"], ctx.body["rating"], tags=ctx.body.get("tags"), comment=ctx.body.get("comment", ""))


@R.add("GET", "/chat/feedback/summary", permission="chat.moderate", codes=["INT018"])
def fb_summary(req, ctx):
    return req.environ["silas.app"].chat.store.feedback_summary(req.principal.tenant_id, req.q("since", None, float))


@R.add("GET", "/chat/memory", permission="chat.use", codes=["INT006", "INT007"])
def mem_list(req, ctx):
    m = req.environ["silas.app"].chat.memory
    return {"user": m.list(req.principal, "user"), "institutional": m.list(req.principal, "institutional")}


@R.add("PUT", "/chat/memory", permission="chat.use", schema={"scope": (str, True, {"choices": ["user", "institutional"]}), "key": (str, True, {"max": 100}), "value": (str, True, {"max": 1000}), "importance": (float, False, {"default": 0.5, "min": 0, "max": 1})}, codes=["INT006", "INT007"])
def mem_set(req, ctx):
    b = ctx.body
    return req.environ["silas.app"].chat.memory.set(req.principal, b["scope"], b["key"], b["value"], importance=b["importance"])


@R.add("DELETE", "/chat/memory/<mid>", permission="chat.use", codes=["INT006"])
def mem_del(req, ctx):
    req.environ["silas.app"].chat.memory.delete(req.principal, req.params["mid"])
    return {"deleted": req.params["mid"]}


@R.add("DELETE", "/chat/memory", permission="chat.use", codes=["INT006"])
def mem_erase(req, ctx):
    return {"deleted": req.environ["silas.app"].chat.memory.erase_all(req.principal)}


@R.add("GET", "/chat/memory/export", permission="chat.use", codes=["INT006"])
def mem_export(req, ctx):
    return req.environ["silas.app"].chat.memory.export(req.principal)


@R.add("GET", "/chat/sessions/<sid>/memory", permission="chat.use", codes=["INT005"])
def sess_mem(req, ctx):
    return req.environ["silas.app"].chat.session_memory.recall(req.params["sid"], req.principal)


@R.add("PUT", "/chat/sessions/<sid>/memory", permission="chat.use", codes=["INT005"])
def sess_mem_set(req, ctx):
    body = req.json()
    if not isinstance(body, dict):
        raise ValidationError("object body required")
    return req.environ["silas.app"].chat.session_memory.remember(req.params["sid"], req.principal, **{k: v for k, v in body.items() if isinstance(k, str)})


@R.add("POST", "/chat/conversations/<cid>/summarize", permission="chat.use", codes=["INT008"])
def summarize(req, ctx):
    app = req.environ["silas.app"]
    app.chat.store.get(req.principal, req.params["cid"], "write")
    jid = app.jobs.submit("chat.summarize", {"user_id": req.principal.user_id, "conversation_id": req.params["cid"]}, tenant_id=req.principal.tenant_id)
    return Response(202, {"data": {"job_id": jid}})
