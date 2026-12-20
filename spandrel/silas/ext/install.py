"""Wires the WEB (external information) subsystem into a SilasApp as ``app.web``."""
from __future__ import annotations

from types import SimpleNamespace

from .research import ResearchEngine
from .service import WebService

WEB_FEATURES = tuple(f"web.{n}" for n in ("providers", "search", "process", "rank", "dedupe", "extract", "summarize", "analyze_url", "cite", "dates", "freshness", "reliability", "compare", "query", "research",
                                          "history", "config", "failover", "cache", "verify", "domains", "security", "quota", "cost", "offline"))
CONFIG_DEFAULTS = {"web.domain_mode": "denylist", "web.cache_max_mb": 64, "web.respect_robots": True, "web.fetch_timeout_s": 12, "web.max_fetch_bytes": 3_000_000, "web.host_min_interval_s": 0.25,
                   "web.offline_mode": "auto", "web.history_retention_days": 90, "web.store_fetched_pages": True, "web.serve_stale_on_error": True, "web.circuit_cooldown_s": 60,
                   "web.user_daily_searches": 100, "web.tenant_daily_searches": 3000, "web.user_daily_fetches": 400, "web.monthly_budget": 0.0, "web.budget_hard_stop": False,
                   "web.security_redact_risk": 0.4, "web.security_block_risk": 0.8, "web.max_per_domain": 3, "web.allow_private_hosts": [], "web.domain_trust": {}}


def install_web(app) -> None:
    for f in WEB_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    svc = WebService(app)
    research = ResearchEngine(app, svc)
    app.web = SimpleNamespace(service=svc, research=research, providers=svc.providers, policy=svc.policy, cache=svc.cache, fetcher=svc.fetcher, usage=svc.usage, history=svc.history,
                              offline=svc.offline, security=svc.security)
    app.jobs.register("web.maintenance", lambda job: {"cache_purged": svc.cache.purge_expired(), "history_purged": svc.history.purge()})
    app.scheduler.schedule("web.maintenance", "web.maintenance", 86400, start_in=1800)

    def health():
        provs = [r for r in app.db.query("SELECT id,name,kind FROM web_providers WHERE enabled=1")]
        open_ = sum(1 for r in provs if svc.providers.health(r["id"])["state"] == "open")
        return {"status": "healthy" if not provs or open_ < len([r for r in provs if r["kind"] != "local"] or [1]) else "degraded", "providers": len(provs), "circuits_open": open_,
                "cache_entries": app.db.scalar("SELECT COUNT(*) FROM web_cache", default=0)}
    app.health.register("web", health)
