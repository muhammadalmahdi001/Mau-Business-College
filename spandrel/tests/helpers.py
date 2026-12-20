"""Shared test helpers: build an in-memory SILAS app and register providers backed by the local stub server."""
from __future__ import annotations
import tempfile
from silas.core.config import Settings
from silas.core.lifecycle import SilasApp
from silas.core.security import Principal


def make_app(**kw) -> SilasApp:
    tmp = tempfile.mkdtemp(prefix="silas-test-")
    s = Settings(database_url="sqlite:///:memory:", document_dir=tmp + "/docs", backup_dir=tmp + "/bk", secret_key="t" * 40, worker_count=1, **kw)
    app = SilasApp.create(s)
    return app


def make_user(app: SilasApp, role="student", ext=None, name="Test User", tenant=None) -> Principal:
    tenant = tenant or app.settings.default_tenant
    u = app.users.upsert_external(tenant, ext or f"{role}-1", role=role, email=f"{role}@mau.test", display_name=name)
    return app.users.principal(u["id"])


def add_chat_stack(app: SilasApp, stub_url: str, *, tenant=None, with_embeddings=True, kind="openai_compatible", name="stub", priority=50, policy="local_only"):
    """Registers a stub-backed provider with a chat model (and optionally an embedding model)."""
    tenant = tenant or app.settings.default_tenant
    prov = app.model_registry.register_provider(tenant, kind, name, base_url=stub_url + ("/v1" if kind in ("openai_compatible", "deepseek") else ""), options={"timeout_s": 10},
                                                data_policy=policy, priority=priority, api_key="sk-test-key-123456")
    chat = app.model_registry.register_model(tenant, prov["id"], "stub-chat", task="chat", capabilities=["chat", "stream", "json_mode"], context_window=8192, max_output=1024,
                                             cost_in_per_1k=0.001, cost_out_per_1k=0.002)
    emb = app.model_registry.register_model(tenant, prov["id"], "stub-embed", task="embedding", capabilities=["embeddings"], context_window=512, max_output=1) if with_embeddings else None
    return prov, chat, emb
