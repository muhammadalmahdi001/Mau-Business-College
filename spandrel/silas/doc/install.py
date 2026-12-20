"""Wires the DOC (document intelligence) subsystem into a SilasApp as ``app.doc``."""
from __future__ import annotations
from types import SimpleNamespace

from .acl import AccessControl
from .annotate import AnnotationService
from .chat import ChatService
from .checks import CheckService
from .classify import ClassifyService
from .common import ResultCache
from .convert import ConvertService
from .entities import EntityService
from .extract import ExtractService
from .generate import GenerateService
from .history import HistoryLog
from .links import LinkService
from .metadata import MetadataService
from .search import CollectionService, SearchService
from .store import DocumentReader
from .tables import TableService

DOC_FEATURES = ("doc.reader", "doc.summarize", "doc.qa", "doc.compare", "doc.translate", "doc.rewrite", "doc.classify", "doc.extract", "doc.tables", "doc.structure", "doc.entities", "doc.quality",
                "doc.consistency", "doc.completeness", "doc.metadata", "doc.convert", "doc.search", "doc.collections", "doc.annotate", "doc.highlight", "doc.chat", "doc.reasoning", "doc.links",
                "doc.access", "doc.history")
CONFIG_DEFAULTS = {"doc.max_bytes": 25 * 1024 * 1024, "doc.block_high_risk": True, "doc.chunk_chars": 900, "doc.chunk_overlap": 120}


def install_doc(app) -> None:
    for f in DOC_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    acl, history, cache = AccessControl(app), HistoryLog(app), None
    cache = ResultCache(app.db)
    reader = DocumentReader(app, acl, history, cache)
    gen = GenerateService(app, reader)
    app.doc = SimpleNamespace(acl=acl, history=history, reader=reader, generate=gen, tables=TableService(app, reader), entities=EntityService(app, reader), metadata=MetadataService(app, reader),
                              checks=CheckService(app, reader), classify=ClassifyService(app, reader), extract=ExtractService(app, reader), convert=ConvertService(app, reader),
                              search=SearchService(app, reader), collections=CollectionService(app, reader), annotate=AnnotationService(app, reader), chat=ChatService(app, reader, gen),
                              links=LinkService(app, reader))

    def health():
        return {"status": "healthy", "documents": app.db.scalar("SELECT COUNT(*) FROM doc_files WHERE status!='deleted'", default=0), "chunks": app.db.scalar("SELECT COUNT(*) FROM doc_chunks", default=0),
                "models_available": bool(app.model_registry.list_models(app.settings.default_tenant, enabled_only=True))}
    app.health.register("doc", health)
