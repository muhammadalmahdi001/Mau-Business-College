"""Wires the model infrastructure into a SilasApp (composition) and offers bootstrap helpers for Hugging Face models."""
from __future__ import annotations
from ..core.util import jdumps
from .huggingface import HuggingFaceHubManager
from .limits import ProviderRateLimiter
from .monitoring import ModelBenchmarker, ModelMonitor
from .registry import KeyManager, ModelRegistry
from .router import ModelRouter
from .service import ModelService
from .base import ChatMessage, ChatRequest


def install_models(app) -> None:
    keys = KeyManager(app.db, app.secret_box, app.audit)
    registry = ModelRegistry(app.db, keys, app.config, app.audit, app.events)
    monitor = ModelMonitor(app.db, app.config)
    limiter = ProviderRateLimiter()

    def bench_chat(model_id: str, msgs: list, max_tokens: int):
        m = registry.get_model(model_id)
        ad = registry.adapter(m["provider_id"])
        r = ad.chat(ChatRequest([ChatMessage(role, content) for role, content in msgs], m["model_name"], 0.0, min(max_tokens, m["max_output"])))
        return r.text, r.usage.tokens_out, r.latency_ms

    benchmarker = ModelBenchmarker(app.db, bench_chat)
    router = ModelRouter(registry, monitor, benchmarker, limiter, app.events, app.audit)
    service = ModelService(registry, router, monitor, benchmarker, audit=app.audit, meter=app.metering)
    app.model_keys, app.model_registry, app.model_monitor, app.model_limiter, app.model_router, app.models = keys, registry, monitor, limiter, router, service
    app.hf_hub = HuggingFaceHubManager(app.settings.hf_home or None, app.settings.hf_token)
    app.models.limiter = limiter

    def job_benchmark(job):
        p = job["payload"]
        return benchmarker.run(p["model_id"], p.get("suite", "basic_qa"))

    def job_discover(job):
        p = job["payload"]
        return [m["id"] for m in registry.discover(p["provider_id"], actor="job", auto_enable=bool(p.get("auto_enable")))]

    def job_key_expiry(job):
        n = 0
        for t in app.tenants.list():
            exp = keys.expiring(t["id"])
            if exp:
                app.events.publish("model.key.expiring", {"keys": [e["id"] for e in exp]}, tenant_id=t["id"])
                n += len(exp)
        return {"expiring": n}

    def job_hf_download(job):
        pl = job["payload"]
        path = app.hf_hub.download(pl["repo_id"], revision=pl.get("revision"))
        app.events.publish("model.hf.downloaded", {"repo_id": pl["repo_id"], "path": str(path)})
        app.audit.record("model.hf.download", actor=pl.get("user_id"), target=pl["repo_id"])
        return {"path": str(path), "complete": app.hf_hub.is_cached(pl["repo_id"])}

    app.jobs.register("models.hf_download", job_hf_download)
    app.jobs.register("models.benchmark", job_benchmark)
    app.jobs.register("models.discover", job_discover)
    app.jobs.register("models.key_expiry_check", job_key_expiry)
    app.scheduler.schedule("models.key_expiry_check", "models.key_expiry_check", 6 * 3600, start_in=600)

    def model_health():
        avail = registry.list_available_models(app.settings.default_tenant)
        if not avail:
            return {"status": "degraded", "available_models": 0, "note": "no model available; AI endpoints answer no_model_available"}
        return {"status": "healthy", "available_models": len(avail)}
    app.health.register("models", model_health)
    for f in ("chat.basic", "chat.streaming", "chat.rag", "knowledge.search", "knowledge.ingest", "models.compare", "models.admin"):
        app.features.defaults.setdefault(f, True)


def bootstrap_huggingface(app, tenant_id: str, *, actor: str = "bootstrap", chat_models: list[str] | None = None,
                          embedding_models: list[str] | None = None, reranker_models: list[str] | None = None, require_downloaded: bool = True) -> dict:
    """Register a local Hugging Face provider and the given repos.  With require_downloaded=True only repos present in
    the local HF cache are registered, so a half-installed node never advertises a model it cannot load."""
    s = app.settings
    chat_models = chat_models if chat_models is not None else ([s.hf_chat_model] if s.hf_chat_model else [])
    embedding_models = embedding_models if embedding_models is not None else ([s.hf_embedding_model] if s.hf_embedding_model else [])
    reranker_models = reranker_models if reranker_models is not None else ([s.hf_reranker_model] if s.hf_reranker_model else [])
    hub = app.hf_hub
    existing = [p for p in app.model_registry.list_providers(tenant_id) if p["kind"] == "huggingface_local"]
    prov = existing[0] if existing else app.model_registry.register_provider(
        tenant_id, "huggingface_local", "Hugging Face (local)", options={"device": s.hf_device, "hf_home": str(hub.home)}, actor=actor, priority=40)
    registered, skipped = [], []
    known = {m["model_name"] for m in app.model_registry.list_models(tenant_id)}
    for group, task, caps, ctx in ((chat_models, "chat", ["chat", "stream"], 4096), (embedding_models, "embedding", ["embeddings"], 512),
                                   (reranker_models, "rerank", ["rerank"], 512)):
        for repo in group:
            if repo in known:
                continue
            if require_downloaded and not hub.is_cached(repo):
                skipped.append({"repo": repo, "reason": "not downloaded"})
                continue
            m = app.model_registry.register_model(tenant_id, prov["id"], repo, task=task, capabilities=caps, context_window=ctx,
                                                  max_output=1024 if task == "chat" else 1, actor=actor)
            registered.append(m["id"])
    return {"provider_id": prov["id"], "registered": registered, "skipped": skipped}
