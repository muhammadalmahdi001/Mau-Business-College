"""Wires the knowledge subsystem into a SilasApp; registers jobs, schedules and health checks."""
from __future__ import annotations
import os
from types import SimpleNamespace
from .embedding import EmbeddingService
from .governance import KnowledgeGovernance
from .rag import CitationEngine, RagPipeline
from .repository import KnowledgeRepository
from .search import KnowledgeSearch
from .vectorstore import PgVectorStore, SqliteVectorStore


def install_knowledge(app) -> None:
    s = app.settings
    embedder = EmbeddingService(app.models)
    backend = app.config.get("knowledge.vector_backend", s.default_tenant, "pgvector" if app.db.dialect == "postgresql" else "sqlite")
    vectors = PgVectorStore(app.db, int(app.config.get("knowledge.embedding_dim", s.default_tenant, 384))) if backend == "pgvector" else SqliteVectorStore(app.db)
    repo = KnowledgeRepository(app.db, s.document_dir, embedder, vectors, audit=app.audit, events=app.events, config=app.config)
    gov = KnowledgeGovernance(app.db, repo, audit=app.audit, events=app.events)
    search = KnowledgeSearch(app.db, repo, embedder, vectors, app.models, config=app.config, governance=gov)
    citations = CitationEngine(app.db)
    rag = RagPipeline(search, citations, app.models, app.db, app.config)
    app.knowledge = SimpleNamespace(repo=repo, governance=gov, search=search, citations=citations, rag=rag, embedder=embedder, vectors=vectors)

    def as_principal(job):
        return app.users.principal(job["payload"]["user_id"])

    def job_ingest(job):
        p, pl = as_principal(job), job["payload"]
        path = pl["path"]
        with open(path, "rb") as fh:
            data = fh.read()
        try:
            r = repo.ingest(p, pl["source_id"], pl["filename"], data, title=pl.get("title"), doc_type=pl.get("doc_type"), category=pl.get("category"),
                            classification=pl.get("classification"), auto_approve=bool(pl.get("auto_approve")), replace_document_id=pl.get("replace_document_id"),
                            change_note=pl.get("change_note", ""))
        finally:
            if pl.get("delete_after", True):
                try:
                    os.remove(path)
                except OSError:
                    pass
        return vars(r)

    def job_reindex(job):
        return repo.reindex(as_principal(job), document_ids=job["payload"].get("document_ids"), force_fallback=bool(job["payload"].get("force_fallback")))

    def job_expire(job):
        return repo.expire_due()

    def job_backup(job):
        out = []
        for t in app.tenants.list():
            admin = next((u for u in app.users.list(t["id"], "admin")), None)
            if not admin:
                continue
            p = app.users.principal(admin["id"])
            out.append(gov.backup(p, s.backup_dir)["backup_id"])
            gov.prune_backups(p, keep=int(app.config.get("knowledge.backups_keep", t["id"], 7)))
        return {"backups": out}

    def job_conflicts(job):
        n = 0
        for t in app.tenants.list():
            admin = next((u for u in app.users.list(t["id"], "admin")), None)
            if admin:
                n += len(gov.detect_conflicts(app.users.principal(admin["id"])))
        return {"new_conflicts": n}

    for k, fn in (("knowledge.ingest", job_ingest), ("knowledge.reindex", job_reindex), ("knowledge.expire", job_expire),
                  ("knowledge.backup", job_backup), ("knowledge.detect_conflicts", job_conflicts)):
        app.jobs.register(k, fn)
    app.scheduler.schedule("knowledge.expire", "knowledge.expire", 86400, start_in=300)
    app.scheduler.schedule("knowledge.backup", "knowledge.backup", 86400, start_in=3600)
    app.scheduler.schedule("knowledge.detect_conflicts", "knowledge.detect_conflicts", 7 * 86400, start_in=7200)

    def health():
        n = app.db.scalar("SELECT COUNT(*) FROM chunks WHERE active=1", default=0)
        emb = vectors.stats()
        return {"status": "healthy", "active_chunks": n, "vector_backend": vectors.name, **({"embedders": emb.get("embedders")} if "embedders" in emb else {})}
    app.health.register("knowledge", health)
