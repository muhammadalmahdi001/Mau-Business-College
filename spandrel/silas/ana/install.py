"""Wires the ANA (analytical intelligence) subsystem into a SilasApp as ``app.ana``."""
from __future__ import annotations

from types import SimpleNamespace

from .engine import AnaEngine
from .store import AnaStore

ANA_FEATURES = tuple(f"ana.{n}" for n in ("engine", "csv", "excel", "json", "sql", "stats", "describe", "quality", "missing", "outliers", "patterns", "trends", "compare", "forecast", "chart_recommend", "charts", "reports", "nlq", "bi", "finance",
                                           "academic", "institution", "explain", "formulas", "spreadsheet", "transform", "docs", "insights", "recommend", "repro"))
CONFIG_DEFAULTS = {"ana.max_upload_mb": 40, "ana.max_datasets_per_user": 200, "ana.hf_timeseries_repo": "amazon/chronos-t5-small"}


def install_ana(app) -> None:
    for f in ANA_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    store = AnaStore(app)
    engine = AnaEngine(app, store)
    app.ana = SimpleNamespace(store=store, engine=engine)
    app.jobs.register("ana.run", engine.job_handler)
    app.jobs.register("ana.purge", lambda job: {"purged": store.purge_deleted()})
    app.scheduler.schedule("ana.purge", "ana.purge", 86400, start_in=3600)

    def health():
        return {"status": "healthy", "datasets": app.db.scalar("SELECT COUNT(*) FROM ana_datasets WHERE deleted_at IS NULL", default=0), "analyses": len(__import__("silas.ana.runners", fromlist=["REGISTRY"]).REGISTRY),
                "models_available": bool(app.model_registry.list_models(app.settings.default_tenant, enabled_only=True))}
    app.health.register("ana", health)
