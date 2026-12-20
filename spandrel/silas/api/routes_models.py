"""REST surface of the MODELS microservice (MOD001-MOD035) incl. Hugging Face model management."""
from __future__ import annotations
import os
import tempfile
import time
from ..core.util import new_id
from ..errors import NotFound, ValidationError
from ..models.base import ChatMessage
from ..models.install import bootstrap_huggingface
from ..models.monitoring import BENCH_SUITES
from ..models.router import Requirements
from .framework import Request, Response, Router

R = Router()
MSG = {"messages": (list, True, {"max_items": 100}), "task": (str, False, {"default": "chat"}), "classification": (str, False, {"default": "internal", "choices": ["public", "internal", "confidential", "restricted"]}),
       "max_tokens": (int, False, {"default": 512, "min": 1, "max": 8192}), "temperature": (float, False, {"default": 0.2, "min": 0, "max": 2}), "json_mode": (bool, False, {"default": False}),
       "prefer_model": (str, False), "strategy": (str, False, {"default": "auto", "choices": ["auto", "quality", "latency", "cost", "balanced"]})}


def _msgs(raw):
    out = []
    for m in raw:
        if not isinstance(m, dict) or m.get("role") not in ("system", "user", "assistant") or not isinstance(m.get("content"), str):
            raise ValidationError("each message needs role (system|user|assistant) and string content")
        out.append(ChatMessage(m["role"], m["content"]))
    return out


@R.add("POST", "/models/chat", permission="models.use", feature="chat.basic", schema=MSG, codes=["MOD001", "MOD014", "MOD015", "MOD016"])
def chat(req, ctx):
    app = req.environ["silas.app"]
    b = ctx.body
    return app.models.chat(req.principal, _msgs(b["messages"]), task=b["task"], classification=b["classification"], max_tokens=b["max_tokens"], temperature=b["temperature"],
                           json_mode=b["json_mode"], prefer_model=b.get("prefer_model"), strategy=b["strategy"]).to_dict()


@R.add("POST", "/models/embed", permission="models.use", schema={"texts": (list, True, {"max_items": 256}), "classification": (str, False, {"default": "internal"})}, codes=["KNO014", "MOD001"])
def embed(req, ctx):
    r = req.environ["silas.app"].models.embed(req.principal, [str(t) for t in ctx.body["texts"]], classification=ctx.body["classification"])
    return {"model": r.model, "dim": r.dim, "vectors": r.vectors}


@R.add("GET", "/models/available", permission="models.use", codes=["MOD017"])
def available(req, ctx):
    ms = req.environ["silas.app"].models.list_available_models(req.principal.tenant_id)
    return [{"id": m["id"], "name": m["display_name"], "task": m["task"], "capabilities": m["capabilities"], "context_window": m["context_window"]} for m in ms]


@R.add("GET", "/models", permission="models.admin", codes=["MOD009", "MOD013"])
def list_models(req, ctx):
    return req.environ["silas.app"].model_registry.list_models(req.principal.tenant_id, task=req.q("task"))


@R.add("GET", "/models/capabilities", permission="models.use", codes=["MOD013"])
def capabilities(req, ctx):
    return req.environ["silas.app"].model_registry.capability_matrix(req.principal.tenant_id)


@R.add("POST", "/models", permission="models.admin", schema={"provider_id": (str, True), "model_name": (str, True, {"min": 1, "max": 200}), "task": (str, False), "capabilities": (list, False),
       "context_window": (int, False, {"default": 4096, "min": 128}), "max_output": (int, False, {"default": 1024, "min": 1}), "version": (str, False), "cost_in_per_1k": (float, False, {"default": 0}),
       "cost_out_per_1k": (float, False, {"default": 0}), "display_name": (str, False), "params": (dict, False)}, codes=["MOD009", "MOD011"])
def register_model(req, ctx):
    b = dict(ctx.body)
    pid, name = b.pop("provider_id"), b.pop("model_name")
    return Response(201, {"data": req.environ["silas.app"].model_registry.register_model(req.principal.tenant_id, pid, name, actor=req.principal.user_id, **b)})


@R.add("PATCH", "/models/<mid>", permission="models.admin", codes=["MOD011"])
def update_model(req, ctx):
    app = req.environ["silas.app"]
    m = app.model_registry.get_model(req.params["mid"])
    if m["tenant_id"] != req.principal.tenant_id:
        raise NotFound("model not found")
    return app.model_registry.update_model(req.params["mid"], **req.json())


@R.add("POST", "/models/<mid>/enable", permission="models.admin", codes=["MOD009"])
def enable(req, ctx):
    return _toggle(req, True)


@R.add("POST", "/models/<mid>/disable", permission="models.admin", codes=["MOD009"])
def disable(req, ctx):
    return _toggle(req, False)


def _toggle(req, on):
    app = req.environ["silas.app"]
    if app.model_registry.get_model(req.params["mid"])["tenant_id"] != req.principal.tenant_id:
        raise NotFound("model not found")
    return app.model_registry.set_enabled(req.params["mid"], on, req.principal.user_id)


@R.add("POST", "/models/<mid>/versions", permission="models.admin", schema={"version": (str, True, {"min": 1, "max": 50})}, codes=["MOD012"])
def new_version(req, ctx):
    app = req.environ["silas.app"]
    if app.model_registry.get_model(req.params["mid"])["tenant_id"] != req.principal.tenant_id:
        raise NotFound("model not found")
    return Response(201, {"data": app.model_registry.new_version(req.params["mid"], ctx.body["version"], actor=req.principal.user_id)})


@R.add("POST", "/models/rollback", permission="models.admin", schema={"model_name": (str, True), "version": (str, True, {"max": 50})}, codes=["MOD012"])
def rollback(req, ctx):
    return req.environ["silas.app"].model_registry.rollback_version(req.principal.tenant_id, ctx.body["model_name"], ctx.body["version"], req.principal.user_id)


@R.add("GET", "/models/providers", permission="models.admin", codes=["MOD009", "MOD011"])
def providers(req, ctx):
    app = req.environ["silas.app"]
    out = []
    for p in app.model_registry.list_providers(req.principal.tenant_id):
        p = dict(p)
        p["breaker"] = app.model_registry.breaker(p["id"]).state
        out.append(p)
    return out


@R.add("POST", "/models/providers", permission="models.admin", schema={"kind": (str, True), "name": (str, True, {"min": 1, "max": 100}), "base_url": (str, False), "api_key": (str, False, {"max": 500}),
       "options": (dict, False), "data_policy": (str, False, {"choices": ["local_only", "institutional", "external"]}), "priority": (int, False, {"default": 50, "min": 0, "max": 100})}, codes=["MOD009", "MOD028", "MOD029"])
def add_provider(req, ctx):
    b = ctx.body
    p = req.environ["silas.app"].model_registry.register_provider(req.principal.tenant_id, b["kind"], b["name"], base_url=b.get("base_url", ""), api_key=b.get("api_key", ""),
                                                                   options=b.get("options"), data_policy=b.get("data_policy"), priority=b["priority"], actor=req.principal.user_id)
    return Response(201, {"data": p})


@R.add("PATCH", "/models/providers/<pid>", permission="models.admin", codes=["MOD011", "MOD026"])
def patch_provider(req, ctx):
    app = req.environ["silas.app"]
    p = app.model_registry.get_provider(req.params["pid"])
    if p["tenant_id"] != req.principal.tenant_id:
        raise NotFound("provider not found")
    changes = req.json()
    out = app.model_registry.configure_provider(req.params["pid"], actor=req.principal.user_id, **changes)
    if "options" in changes:
        o = changes["options"]
        app.model_limiter.configure(req.params["pid"], o.get("rpm"), o.get("tpm"))
    return out


@R.add("POST", "/models/providers/<pid>/discover", permission="models.admin", codes=["MOD010"])
def discover(req, ctx):
    app = req.environ["silas.app"]
    if app.model_registry.get_provider(req.params["pid"])["tenant_id"] != req.principal.tenant_id:
        raise NotFound("provider not found")
    return app.model_registry.discover(req.params["pid"], actor=req.principal.user_id)


@R.add("GET", "/models/providers/<pid>/health", permission="models.admin", codes=["MOD017"])
def prov_health(req, ctx):
    app = req.environ["silas.app"]
    if app.model_registry.get_provider(req.params["pid"])["tenant_id"] != req.principal.tenant_id:
        raise NotFound("provider not found")
    return {**app.model_registry.probe(req.params["pid"], force=True), "breaker": app.model_registry.breaker(req.params["pid"]).state}


@R.add("POST", "/models/providers/<pid>/keys", permission="models.admin", schema={"api_key": (str, True, {"min": 8, "max": 500}), "label": (str, False), "expires_at": (float, False)}, codes=["MOD028", "MOD029"])
def store_key(req, ctx):
    app = req.environ["silas.app"]
    if app.model_registry.get_provider(req.params["pid"])["tenant_id"] != req.principal.tenant_id:
        raise NotFound("provider not found")
    kid = app.model_keys.store(req.principal.tenant_id, req.params["pid"], ctx.body["api_key"], label=ctx.body.get("label", ""), created_by=req.principal.user_id, expires_at=ctx.body.get("expires_at"))
    app.model_registry.invalidate(req.params["pid"])
    return Response(201, {"data": {"key_id": kid}})


@R.add("GET", "/models/keys", permission="models.admin", codes=["MOD028", "MOD029"])
def list_keys(req, ctx):
    return req.environ["silas.app"].model_keys.list(req.principal.tenant_id)


@R.add("DELETE", "/models/providers/<pid>/keys", permission="models.admin", codes=["MOD028"])
def revoke_key(req, ctx):
    app = req.environ["silas.app"]
    n = app.model_keys.revoke(req.principal.tenant_id, req.params["pid"], req.principal.user_id)
    app.model_registry.invalidate(req.params["pid"])
    return {"revoked": n}


@R.add("POST", "/models/compare", permission="models.use", feature="models.compare", schema={"prompt": (str, True, {"max": 8000}), "model_ids": (list, True, {"max_items": 6}), "system": (str, False),
       "reference": (str, False), "max_tokens": (int, False, {"default": 300, "min": 1, "max": 2000})}, codes=["MOD030"])
def compare(req, ctx):
    b = ctx.body
    return req.environ["silas.app"].models.compare(req.principal, b["prompt"], b["model_ids"], max_tokens=b["max_tokens"], system=b.get("system", ""), reference=b.get("reference"))


@R.add("POST", "/models/<mid>/benchmark", permission="models.admin", schema={"suite": (str, False, {"default": "basic_qa", "choices": sorted(BENCH_SUITES)})}, codes=["MOD018"])
def benchmark(req, ctx):
    app = req.environ["silas.app"]
    if app.model_registry.get_model(req.params["mid"])["tenant_id"] != req.principal.tenant_id:
        raise NotFound("model not found")
    return app.models.benchmarker.run(req.params["mid"], ctx.body["suite"])


@R.add("POST", "/models/<mid>/integration-test", permission="models.admin", codes=["MOD035"])
def integration_test(req, ctx):
    return req.environ["silas.app"].models.integration_test(req.principal, req.params["mid"])


@R.add("GET", "/models/<mid>/stats", permission="models.admin", codes=["MOD019", "MOD021"])
def stats(req, ctx):
    app = req.environ["silas.app"]
    if app.model_registry.get_model(req.params["mid"])["tenant_id"] != req.principal.tenant_id:
        raise NotFound("model not found")
    return {"latency": app.model_monitor.latency_stats(req.params["mid"], req.q("window", 3600, float)), "benchmarks": app.models.benchmarker.latest_scores(req.params["mid"]),
            "inflight": app.model_router.inflight().get(req.params["mid"], 0)}


@R.add("GET", "/models/cost", permission="platform.read", codes=["MOD020"])
def cost(req, ctx):
    app = req.environ["silas.app"]
    return {"by_model": app.model_monitor.cost_summary(req.principal.tenant_id, req.q("since", None, float)), "budget": app.model_monitor.check_budget(req.principal.tenant_id)}


@R.add("GET", "/models/huggingface/cache", permission="models.admin", codes=["MOD007"])
def hf_cache(req, ctx):
    app = req.environ["silas.app"]
    return {"hf_home": str(app.hf_hub.home), "models": app.hf_hub.list_cached(), "disk_bytes": app.hf_hub.disk_usage_bytes()}


@R.add("POST", "/models/huggingface/download", permission="models.admin", schema={"repo_id": (str, True, {"max": 200}), "revision": (str, False)}, codes=["MOD007"])
def hf_download(req, ctx):
    app = req.environ["silas.app"]
    app.hf_hub._dir_name(ctx.body["repo_id"])           # validates the id before queueing
    jid = app.jobs.submit("models.hf_download", {"repo_id": ctx.body["repo_id"], "revision": ctx.body.get("revision"), "user_id": req.principal.user_id}, queue="default", max_attempts=2)
    return Response(202, {"data": {"job_id": jid}})


@R.add("POST", "/models/huggingface/bootstrap", permission="models.admin", schema={"chat_models": (list, False), "embedding_models": (list, False), "reranker_models": (list, False)}, codes=["MOD007", "MOD009"])
def hf_bootstrap(req, ctx):
    return bootstrap_huggingface(req.environ["silas.app"], req.principal.tenant_id, actor=req.principal.user_id, chat_models=ctx.body.get("chat_models"),
                                 embedding_models=ctx.body.get("embedding_models"), reranker_models=ctx.body.get("reranker_models"))
