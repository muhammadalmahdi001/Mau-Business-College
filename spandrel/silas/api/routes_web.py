"""REST surface of the WEB microservice (WEB001-WEB025).  Mounted under /api/v1/web/...

Users need ``web.use``; configuring providers, domain policy, quotas and offline mode needs ``web.admin``.  Every response that carries text from the internet has passed the
content security filter (WEB022); pages that tried to instruct AI tools are reported as quarantined and their text is withheld.
"""
from __future__ import annotations

from ..errors import ValidationError
from ..ext import assess, cite, dates, query as qmod, security, summarize
from ..ext.install import CONFIG_DEFAULTS
from ..ext.providers import KINDS
from .framework import Response, Router

R = Router()
S = lambda req: req.environ["silas.app"].web


def _int(req, name, default, lo=0, hi=10**6):
    return max(lo, min(hi, req.q(name, default, int)))


# ------------------------------------------------------------------ providers (WEB001, WEB017, WEB018)
@R.add("POST", "/web/providers", permission="web.admin", feature="web.config", codes=["WEB017", "WEB001"], summary="Register a search provider (SearXNG, Brave, JSON API, local)",
       schema={"name": (str, True, {"min": 2, "max": 40}), "kind": (str, True, {"choices": KINDS}), "base_url": (str, False, {"max": 500}), "api_key": (str, False, {"max": 500}), "options": (dict, False),
               "priority": (int, False, {"default": 50, "min": 0, "max": 1000}), "cost_per_search": (float, False, {"default": 0.0, "min": 0}), "daily_quota": (int, False, {"min": 1}),
               "monthly_quota": (int, False, {"min": 1}), "data_policy": (str, False, {"default": "public", "choices": ("public", "institutional")}), "enabled": (bool, False, {"default": True})})
def provider_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).providers.create(req.principal, b["name"], b["kind"], base_url=b.get("base_url"), api_key=b.get("api_key"), options=b.get("options"), priority=b["priority"],
                                                           cost_per_search=b["cost_per_search"], daily_quota=b.get("daily_quota"), monthly_quota=b.get("monthly_quota"), data_policy=b["data_policy"], enabled=b["enabled"])})


@R.add("GET", "/web/providers", permission="web.use", feature="web.config", codes=["WEB017"])
def provider_list(req, ctx):
    S(req).providers.ensure_local(req.principal.tenant_id)
    rows = S(req).providers.list(req.principal.tenant_id)
    if not req.principal.can("web.admin"):
        rows = [{"name": r["name"], "kind": r["kind"], "enabled": r["enabled"], "priority": r["priority"], "state": r["health"]["state"]} for r in rows]
    return {"providers": rows, "kinds": list(KINDS)}


@R.add("GET", "/web/providers/<pid>", permission="web.admin", feature="web.config", codes=["WEB017"])
def provider_get(req, ctx):
    return S(req).providers.get(req.principal, req.params["pid"])


@R.add("PATCH", "/web/providers/<pid>", permission="web.admin", feature="web.config", codes=["WEB017"],
       schema={"base_url": (str, False, {"max": 500}), "api_key": (str, False, {"max": 500}), "clear_api_key": (bool, False), "options": (dict, False), "priority": (int, False, {"min": 0, "max": 1000}),
               "cost_per_search": (float, False, {"min": 0}), "daily_quota": (int, False, {"min": 1}), "monthly_quota": (int, False, {"min": 1}), "enabled": (bool, False),
               "data_policy": (str, False, {"choices": ("public", "institutional")})})
def provider_update(req, ctx):
    return S(req).providers.update(req.principal, req.params["pid"], **ctx.body)


@R.add("DELETE", "/web/providers/<pid>", permission="web.admin", feature="web.config", codes=["WEB017"])
def provider_delete(req, ctx):
    return S(req).providers.delete(req.principal, req.params["pid"])


@R.add("POST", "/web/providers/<pid>/test", permission="web.admin", feature="web.failover", codes=["WEB018", "WEB001"], schema={"query": (str, False, {"default": "test", "max": 200})})
def provider_test(req, ctx):
    return S(req).providers.probe(req.principal, req.params["pid"], ctx.body["query"])


@R.add("POST", "/web/providers/<pid>/reset", permission="web.admin", feature="web.failover", codes=["WEB018"])
def provider_reset(req, ctx):
    S(req).providers.get(req.principal, req.params["pid"])
    S(req).providers.reset_health(req.params["pid"])
    return {"reset": req.params["pid"]}


# ------------------------------------------------------------------ search (WEB002, WEB003-5, WEB014)
@R.add("POST", "/web/search", permission="web.use", feature="web.search", codes=["WEB002", "WEB003", "WEB004", "WEB005", "WEB014", "WEB016", "WEB018", "WEB019", "WEB023"],
       schema={"query": (str, True, {"min": 2, "max": 500}), "limit": (int, False, {"default": 10, "min": 1, "max": 30}), "mode": (str, False, {"default": "failover", "choices": ("failover", "merge")}),
               "freshness": (str, False, {"choices": ("d", "w", "m", "y")}), "language": (str, False, {"max": 8}), "use_cache": (bool, False, {"default": True}), "allow_offline": (bool, False, {"default": True})})
def search(req, ctx):
    b = ctx.body
    return S(req).service.search(req.principal, b["query"], limit=b["limit"], mode=b["mode"], freshness=b.get("freshness"), language=b.get("language"), use_cache=b["use_cache"], allow_offline=b["allow_offline"])


@R.add("POST", "/web/query/optimize", permission="web.use", feature="web.query", codes=["WEB014"], schema={"query": (str, True, {"min": 2, "max": 500}), "language": (str, False, {"max": 8})})
def query_optimize(req, ctx):
    return qmod.optimize(ctx.body["query"], language=ctx.body.get("language")).to_dict()


# ------------------------------------------------------------------ pages (WEB006-WEB010)
@R.add("POST", "/web/pages/read", permission="web.use", feature="web.extract", codes=["WEB006", "WEB010", "WEB011", "WEB012", "WEB019", "WEB021", "WEB022"],
       schema={"url": (str, True, {"max": 2048}), "save": (bool, False, {"default": False}), "use_cache": (bool, False, {"default": True}), "max_chars": (int, False, {"default": 40000, "min": 500, "max": 200000}),
               "include_links": (bool, False, {"default": False})})
def page_read(req, ctx):
    b = ctx.body
    return S(req).service.read_page(req.principal, b["url"], save=b["save"], use_cache=b["use_cache"], max_chars=b["max_chars"], include_links=b["include_links"])


@R.add("GET", "/web/pages", permission="web.use", feature="web.extract", codes=["WEB006", "WEB025"])
def pages_list(req, ctx):
    return S(req).service.saved_pages(req.principal, saved_only=req.q("all", "0") != "1", limit=_int(req, "limit", 50, 1, 200), offset=_int(req, "offset", 0))


@R.add("DELETE", "/web/pages/<pid>", permission="web.use", feature="web.extract", codes=["WEB006"])
def pages_delete(req, ctx):
    return S(req).service.delete_page(req.principal, req.params["pid"])


@R.add("POST", "/web/pages/summarize", permission="web.use", feature="web.summarize", codes=["WEB007"],
       schema={"url": (str, False, {"max": 2048}), "text": (str, False, {"max": 200000}), "length": (str, False, {"default": "medium", "choices": ("short", "medium", "long")}),
               "query": (str, False, {"max": 300}), "use_model": (bool, False, {"default": False}), "language": (str, False, {"max": 8})})
def page_summarize(req, ctx):
    b = ctx.body
    if bool(b.get("url")) == bool(b.get("text")):
        raise ValidationError("send either 'url' or 'text'")
    if b.get("url"):
        return S(req).service.summarize_url(req.principal, b["url"], length=b["length"], query=b.get("query"), use_model=b["use_model"], language=b.get("language"))
    clean, verdict = S(req).security.clean_text(req.principal.tenant_id, b["text"], actor=req.principal.user_id)
    out = summarize.summarize(req.environ["silas.app"], req.principal, clean, length=b["length"], query=b.get("query"), use_model=b["use_model"], language=b.get("language"))
    out["security"] = {k: verdict[k] for k in ("action", "level", "risk")}
    return out


@R.add("POST", "/web/urls/analyze", permission="web.use", feature="web.analyze_url", codes=["WEB008", "WEB021", "WEB022"],
       schema={"url": (str, True, {"max": 2048}), "fetch": (bool, False, {"default": True}), "use_model": (bool, False, {"default": False})})
def url_analyze(req, ctx):
    return S(req).service.analyze_url(req.principal, ctx.body["url"], fetch=ctx.body["fetch"], use_model=ctx.body["use_model"])


@R.add("POST", "/web/cite", permission="web.use", feature="web.cite", codes=["WEB009"],
       schema={"url": (str, True, {"max": 2048}), "style": (str, False, {"default": "apa7", "choices": ("apa7", "harvard", "mla9", "ieee", "chicago")}), "accessed": (str, False, {"pattern": r"\d{4}-\d{2}-\d{2}"})})
def cite_url(req, ctx):
    return S(req).service.cite(req.principal, ctx.body["url"], ctx.body["style"], accessed=ctx.body.get("accessed"))


@R.add("POST", "/web/cite/bibliography", permission="web.use", feature="web.cite", codes=["WEB009"],
       schema={"urls": (list, True, {"max_items": 40}), "style": (str, False, {"default": "apa7", "choices": ("apa7", "harvard", "mla9", "ieee", "chicago")})})
def cite_bibliography(req, ctx):
    pages, errors = [], []
    for u in ctx.body["urls"]:
        pg, err = S(req).service._safe_read(req.principal, str(u))
        (pages.append(pg) if pg else errors.append({"url": u, "error": err}))
    out = cite.bibliography(pages, ctx.body["style"])
    out["errors"] = errors
    return out


@R.add("POST", "/web/dates/extract", permission="web.use", feature="web.dates", codes=["WEB010"],
       schema={"html": (str, False, {"max": 500000}), "text": (str, False, {"max": 200000}), "url": (str, False, {"max": 2048}), "headers": (dict, False)})
def dates_extract(req, ctx):
    b = ctx.body
    if not (b.get("html") or b.get("text") or b.get("url")):
        raise ValidationError("send 'html', 'text' or 'url'")
    return dates.extract_dates(html=b.get("html", ""), text=b.get("text", ""), url=b.get("url", ""), headers=b.get("headers")).to_dict()


@R.add("POST", "/web/assess/freshness", permission="web.use", feature="web.freshness", codes=["WEB011"],
       schema={"published": (str, False, {"max": 20}), "modified": (str, False, {"max": 20}), "topic": (str, False, {"max": 400}), "query": (str, False, {"max": 400}), "text": (str, False, {"max": 20000})})
def assess_freshness(req, ctx):
    b = ctx.body
    return assess.assess_freshness(b.get("published"), b.get("modified"), topic=b.get("topic", ""), query=b.get("query", ""), text=b.get("text", ""))


@R.add("POST", "/web/assess/reliability", permission="web.use", feature="web.reliability", codes=["WEB012"],
       schema={"url": (str, True, {"max": 2048}), "text": (str, False, {"max": 200000}), "title": (str, False, {"max": 300}), "authors": (list, False, {"max_items": 10}), "published": (str, False, {"max": 20})})
def assess_reliability(req, ctx):
    b = ctx.body
    ov = S(req).service._overrides(req.principal.tenant_id)
    if b.get("text") is None:
        pg = S(req).service.read_page(req.principal, b["url"])
        return {"url": pg["final_url"], **pg["reliability"], "freshness": pg["freshness"]}
    return assess.assess_reliability(url=b["url"], text=b["text"], title=b.get("title", ""), authors=b.get("authors"), published=b.get("published"), overrides=ov)


@R.add("POST", "/web/compare", permission="web.use", feature="web.compare", codes=["WEB013"], schema={"urls": (list, False, {"max_items": 8}), "texts": (list, False, {"max_items": 8})})
def compare(req, ctx):
    b = ctx.body
    srcs, errors = [], []
    for u in b.get("urls") or []:
        pg, err = S(req).service._safe_read(req.principal, str(u))
        if pg and pg["text"]:
            srcs.append({"url": pg["final_url"], "title": pg["title"], "text": pg["text"], "reliability": pg["reliability"]["score"], "freshness": pg["freshness"]["score"], "published_at": pg["published_at"]})
        else:
            errors.append({"url": u, "error": err or "no text"})
    for i, t in enumerate(b.get("texts") or []):
        if isinstance(t, dict) and t.get("text"):
            clean, _ = S(req).security.clean_text(req.principal.tenant_id, str(t["text"]), actor=req.principal.user_id)
            srcs.append({"url": t.get("url") or f"text-{i + 1}", "title": t.get("title", ""), "text": clean, "reliability": float(t.get("reliability", 0.5)), "freshness": float(t.get("freshness", 0.5))})
    if len(srcs) < 2:
        raise ValidationError("at least two readable sources are needed", detail={"errors": errors})
    out = assess.compare_sources(srcs)
    out["errors"] = errors
    return out


@R.add("POST", "/web/verify", permission="web.use", feature="web.verify", codes=["WEB020"],
       schema={"claim": (str, True, {"min": 8, "max": 600}), "urls": (list, False, {"max_items": 8}), "search": (bool, False, {"default": True}), "max_sources": (int, False, {"default": 6, "min": 1, "max": 10})})
def verify_claim(req, ctx):
    b = ctx.body
    return S(req).service.verify(req.principal, b["claim"], urls=b.get("urls"), search=b["search"], max_sources=b["max_sources"])


@R.add("GET", "/web/verify", permission="web.use", feature="web.verify", codes=["WEB020"])
def verify_list(req, ctx):
    return {"verifications": S(req).service.verifications(req.principal, _int(req, "limit", 25, 1, 100))}


# ------------------------------------------------------------------ research (WEB015)
@R.add("POST", "/web/research", permission="web.use", feature="web.research", codes=["WEB015"],
       schema={"question": (str, True, {"min": 8, "max": 600}), "max_sources": (int, False, {"default": 6, "min": 1, "max": 12}), "max_queries": (int, False, {"default": 3, "min": 1, "max": 5}),
               "max_cost": (float, False, {"min": 0}), "urls": (list, False, {"max_items": 10}), "max_per_domain": (int, False, {"default": 2, "min": 1, "max": 6}), "style": (str, False, {"default": "apa7", "choices": ("apa7", "harvard", "mla9", "ieee", "chicago")}),
               "use_model": (bool, False, {"default": False}), "language": (str, False, {"max": 8}), "freshness": (str, False, {"choices": ("d", "w", "m", "y")}), "deadline_s": (float, False, {"default": 90.0, "min": 5, "max": 300})})
def research_run(req, ctx):
    b = ctx.body
    return S(req).research.run(req.principal, b["question"], max_sources=b["max_sources"], max_queries=b["max_queries"], max_cost=b.get("max_cost"), deadline_s=b["deadline_s"], urls=b.get("urls"), max_per_domain=b["max_per_domain"],
                               style=b["style"], use_model=b["use_model"], language=b.get("language"), freshness=b.get("freshness"))


@R.add("GET", "/web/research", permission="web.use", feature="web.research", codes=["WEB015"])
def research_list(req, ctx):
    return S(req).research.list(req.principal, _int(req, "limit", 25, 1, 100), _int(req, "offset", 0))


@R.add("GET", "/web/research/<rid>", permission="web.use", feature="web.research", codes=["WEB015"])
def research_get(req, ctx):
    return S(req).research.get(req.principal, req.params["rid"])


@R.add("DELETE", "/web/research/<rid>", permission="web.use", feature="web.research", codes=["WEB015"])
def research_delete(req, ctx):
    return S(req).research.delete(req.principal, req.params["rid"])


# ------------------------------------------------------------------ history (WEB016)
@R.add("GET", "/web/history", permission="web.use", feature="web.history", codes=["WEB016"])
def history_list(req, ctx):
    return S(req).history.list(req.principal, q=req.q("q"), since=req.q("since", None, float), until=req.q("until", None, float), mode=req.q("mode"), domain=req.q("domain"),
                               limit=_int(req, "limit", 25, 1, 200), offset=_int(req, "offset", 0))


@R.add("GET", "/web/history/stats", permission="web.use", feature="web.history", codes=["WEB016"])
def history_stats(req, ctx):
    return S(req).history.stats(req.principal, own=req.q("scope", "own") != "tenant", days=_int(req, "days", 30, 1, 365))


@R.add("GET", "/web/history/export", permission="web.use", feature="web.history", codes=["WEB016"])
def history_export(req, ctx):
    data, mime, name = S(req).history.export(req.principal, req.q("format", "json"))
    return Response(200, raw=data, content_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'})


@R.add("GET", "/web/history/<sid>", permission="web.use", feature="web.history", codes=["WEB016"])
def history_get(req, ctx):
    return S(req).history.get(req.principal, req.params["sid"])


@R.add("POST", "/web/history/<sid>/rerun", permission="web.use", feature="web.history", codes=["WEB016", "WEB002"])
def history_rerun(req, ctx):
    h = S(req).history.get(req.principal, req.params["sid"])
    return S(req).service.search(req.principal, h["query"], mode="merge" if h["mode"] == "merge" else "failover", use_cache=False)


@R.add("DELETE", "/web/history/<sid>", permission="web.use", feature="web.history", codes=["WEB016"])
def history_delete(req, ctx):
    return S(req).history.delete(req.principal, req.params["sid"])


@R.add("DELETE", "/web/history", permission="web.use", feature="web.history", codes=["WEB016"])
def history_clear(req, ctx):
    return S(req).history.clear(req.principal, before=req.q("before", None, float))


# ------------------------------------------------------------------ domain policy (WEB021)
@R.add("GET", "/web/domains", permission="web.use", feature="web.domains", codes=["WEB021"])
def domains_get(req, ctx):
    t = req.principal.tenant_id
    return {"mode": S(req).policy.mode(t), "rules": S(req).policy.rules(t)}


@R.add("PUT", "/web/domains/mode", permission="web.admin", feature="web.domains", codes=["WEB021"], schema={"mode": (str, True, {"choices": ("allowlist", "denylist")})})
def domains_mode(req, ctx):
    return S(req).policy.set_mode(req.principal, ctx.body["mode"])


@R.add("POST", "/web/domains/rules", permission="web.admin", feature="web.domains", codes=["WEB021"],
       schema={"pattern": (str, True, {"max": 253}), "action": (str, True, {"choices": ("allow", "deny")}), "reason": (str, False, {"default": "", "max": 300})})
def domains_add(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).policy.add(req.principal, b["pattern"], b["action"], b["reason"])})


@R.add("POST", "/web/domains/import", permission="web.admin", feature="web.domains", codes=["WEB021"],
       schema={"patterns": (list, True, {"max_items": 500}), "action": (str, True, {"choices": ("allow", "deny")}), "reason": (str, False, {"default": "", "max": 300})})
def domains_import(req, ctx):
    b = ctx.body
    return S(req).policy.import_rules(req.principal, [str(x) for x in b["patterns"]], b["action"], b["reason"])


@R.add("DELETE", "/web/domains/rules/<rid>", permission="web.admin", feature="web.domains", codes=["WEB021"])
def domains_remove(req, ctx):
    return S(req).policy.remove(req.principal, req.params["rid"])


@R.add("POST", "/web/domains/test", permission="web.use", feature="web.domains", codes=["WEB021"], schema={"url": (str, True, {"max": 2048})})
def domains_test(req, ctx):
    return S(req).policy.evaluate(req.principal.tenant_id, ctx.body["url"])


# ------------------------------------------------------------------ cache (WEB019), security (WEB022)
@R.add("GET", "/web/cache", permission="web.admin", feature="web.cache", codes=["WEB019"])
def cache_stats(req, ctx):
    return S(req).cache.stats(req.principal.tenant_id)


@R.add("DELETE", "/web/cache", permission="web.admin", feature="web.cache", codes=["WEB019"])
def cache_clear(req, ctx):
    n = S(req).cache.invalidate(req.principal.tenant_id, url_prefix=req.q("url_prefix"), kind=req.q("kind"))
    req.environ["silas.app"].audit.record("web.cache_invalidate", actor=req.principal.user_id, tenant_id=req.principal.tenant_id, detail={"removed": n})
    return {"removed": n}


@R.add("POST", "/web/security/scan", permission="web.use", feature="web.security", codes=["WEB022"],
       schema={"content": (str, True, {"max": 500000}), "content_type": (str, False, {"default": "text/plain", "max": 80}), "neutralise": (bool, False, {"default": False})})
def security_scan(req, ctx):
    b = ctx.body
    rep = security.scan(b["content"], b["content_type"]).to_dict()
    if b["neutralise"]:
        text, removed = security.neutralise(b["content"])
        rep["neutralised_text"], rep["removed"] = text[:20000], removed
    return rep


# ------------------------------------------------------------------ quota / cost (WEB023, WEB024)
@R.add("GET", "/web/usage/quota", permission="web.use", feature="web.quota", codes=["WEB023"])
def usage_quota(req, ctx):
    return S(req).usage.status(req.principal)


@R.add("GET", "/web/usage/cost", permission="web.admin", feature="web.cost", codes=["WEB024"])
def usage_cost(req, ctx):
    return S(req).usage.cost_report(req.principal.tenant_id, days=_int(req, "days", 30, 1, 365), group_by=req.q("group_by", "provider"))


@R.add("GET", "/web/usage/alerts", permission="web.admin", feature="web.quota", codes=["WEB023", "WEB024"])
def usage_alerts(req, ctx):
    return {"alerts": S(req).usage.alerts(req.principal.tenant_id, days=_int(req, "days", 7, 1, 90))}


@R.add("GET", "/web/usage/top-queries", permission="web.admin", feature="web.history", codes=["WEB016", "WEB023"])
def usage_top(req, ctx):
    return {"queries": S(req).usage.top_queries(req.principal.tenant_id, _int(req, "days", 30, 1, 365))}


# ------------------------------------------------------------------ offline (WEB025) and configuration
@R.add("GET", "/web/offline/status", permission="web.use", feature="web.offline", codes=["WEB025"])
def offline_status(req, ctx):
    return S(req).offline.status(req.principal)


@R.add("PUT", "/web/offline/mode", permission="web.admin", feature="web.offline", codes=["WEB025"], schema={"mode": (str, True, {"choices": ("auto", "on", "off")})})
def offline_mode(req, ctx):
    app = req.environ["silas.app"]
    app.config.set("web.offline_mode", ctx.body["mode"], tenant_id=req.principal.tenant_id, actor=req.principal.user_id, reason="offline mode")
    app.audit.record("web.offline_mode", actor=req.principal.user_id, tenant_id=req.principal.tenant_id, detail={"mode": ctx.body["mode"]})
    return S(req).offline.status(req.principal)


@R.add("POST", "/web/offline/search", permission="web.use", feature="web.offline", codes=["WEB025"], schema={"query": (str, True, {"min": 2, "max": 500}), "limit": (int, False, {"default": 10, "min": 1, "max": 30})})
def offline_search(req, ctx):
    return S(req).offline.search(req.principal, qmod.optimize(ctx.body["query"]).primary, limit=ctx.body["limit"])


@R.add("POST", "/web/offline/prefetch", permission="web.use", feature="web.offline", codes=["WEB025", "WEB006"], schema={"urls": (list, True, {"max_items": 20})})
def offline_prefetch(req, ctx):
    done, failed = [], []
    for u in ctx.body["urls"]:
        pg, err = S(req).service._safe_read(req.principal, str(u)) if S(req).offline.mode(req.principal.tenant_id) != "on" else (None, "offline: cannot fetch")
        if pg and not pg["quarantined"]:
            S(req).service._store_page(req.principal, pg, pg["text"], saved=True)
            done.append(pg["final_url"])
        else:
            failed.append({"url": u, "error": err or "quarantined"})
    return {"saved": done, "failed": failed}


CONFIG_KEYS = {k: type(v) for k, v in CONFIG_DEFAULTS.items() if k not in ("web.offline_mode", "web.domain_mode")}


@R.add("GET", "/web/config", permission="web.admin", feature="web.config", codes=["WEB017"])
def config_get(req, ctx):
    app = req.environ["silas.app"]
    return {k: app.config.get(k, req.principal.tenant_id, CONFIG_DEFAULTS[k]) for k in sorted(CONFIG_DEFAULTS)}


@R.add("PUT", "/web/config", permission="web.admin", feature="web.config", codes=["WEB017"], schema={"values": (dict, True)})
def config_set(req, ctx):
    app = req.environ["silas.app"]
    changed = {}
    for k, v in ctx.body["values"].items():
        if k not in CONFIG_KEYS:
            raise ValidationError(f"'{k}' is not a web setting you can change here", detail={"allowed": sorted(CONFIG_KEYS)})
        want = CONFIG_KEYS[k]
        if want is float and isinstance(v, int) and not isinstance(v, bool):
            v = float(v)
        if want is int and isinstance(v, float) and v == int(v):
            v = int(v)
        if not isinstance(v, want) or (want is not bool and isinstance(v, bool)):
            raise ValidationError(f"'{k}' must be {want.__name__}")
        if want in (int, float) and v < 0:
            raise ValidationError(f"'{k}' must not be negative")
        app.config.set(k, v, tenant_id=req.principal.tenant_id, actor=req.principal.user_id, reason="web settings")
        changed[k] = v
    app.audit.record("web.config_set", actor=req.principal.user_id, tenant_id=req.principal.tenant_id, detail={"keys": sorted(changed)})
    return {"changed": changed}
