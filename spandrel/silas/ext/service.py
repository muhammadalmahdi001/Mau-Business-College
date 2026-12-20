"""WebService - the facade that runs the WEB pipeline end to end.

search:  scrub + optimise query -> quota check -> cache -> providers with failover -> normalise/dedupe/rank -> domain policy -> annotate -> history + usage
page:    policy + SSRF + robots -> fetch (cache) -> extract -> security scan/neutralise -> dates -> reliability -> freshness -> optionally saved
Everything the user is shown has passed the security filter; quarantined pages are reported, never returned as text.
"""
from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ProviderError, ServiceUnavailable, ValidationError
from . import assess, cite, dates, process, query as qmod, summarize, verify
from .cache import ContentCache
from .common import canonicalize_url, clean_text, registrable_domain, sha, parse_url
from .domains import DomainPolicy
from .extract import ExtractedPage, extract_content, link_graph_summary
from .fetch import FetchError, Fetcher
from .history import SearchHistory
from .offline import OfflineResearch
from .providers import ProviderRegistry
from .security import SecurityFilter
from .usage import UsageMonitor


class WebService:
    def __init__(self, app, *, transport=None, resolver=None):
        self.app, self.db = app, app.db
        self.policy = DomainPolicy(app)
        self.cache = ContentCache(app)
        kw = {}
        if transport:
            kw["transport"] = transport
        if resolver:
            kw["resolver"] = resolver
        self.fetcher = Fetcher(app, self.policy, self.cache, **kw)
        self.providers = ProviderRegistry(app)
        self.security = SecurityFilter(app)
        self.usage = UsageMonitor(app)
        self.history = SearchHistory(app)
        self.offline = OfflineResearch(app, self.providers, self.cache)

    # ------------------------------------------------------------------ helpers
    def _overrides(self, tenant_id: str) -> dict:
        v = self.app.config.get("web.domain_trust", tenant_id, {})
        return v if isinstance(v, dict) else {}

    # ------------------------------------------------------------------ WEB002 search
    def search(self, p: Principal, query: str, *, limit: int = 10, mode: str = "failover", freshness: str | None = None, language: str | None = None, use_cache: bool = True,
               allow_offline: bool = True, context_ref: str | None = None, count_quota: bool = True) -> dict:
        p.require("web.use")
        if not isinstance(query, str) or not 2 <= len(query.strip()) <= 500:
            raise ValidationError("query must be 2-500 characters")
        limit = max(1, min(int(limit), 30))
        t0 = time.perf_counter()
        oq = qmod.optimize(query, language=language)
        if not oq.primary.strip():
            raise ValidationError("nothing is left to search for after removing personal data from the query", detail={"removed": oq.removed})
        filters = dict(oq.filters)
        if freshness in ("d", "w", "m", "y"):
            filters["freshness"] = freshness
        offline, why = self.offline.is_offline(p.tenant_id)
        base = {"query": query, "optimized": oq.to_dict()}
        if offline and allow_offline:
            return self._finish_offline(p, query, oq, limit, why, t0, context_ref)
        if count_quota:
            self.usage.check_search(p)
        ckey = jdumps({"q": oq.sent, "f": filters, "l": limit, "m": mode})
        if use_cache:
            ent = self.cache.get(p.tenant_id, "search", ckey)
            if ent is not None:
                data = jloads(ent.content.decode("utf-8"), {})
                results = data.get("results", [])
                sid = self.history.record(p, query=query, sent_query=oq.sent, mode=mode, providers=data.get("providers", []), attempts=[{"provider": "cache", "status": "hit"}], n_raw=data.get("n_raw", 0),
                                          results=results, from_cache=True, offline=False, cost=0.0, latency_ms=(time.perf_counter() - t0) * 1000, context_ref=context_ref)
                return {**base, "search_id": sid, "results": results, "providers": data.get("providers", []), "from_cache": True, "cached_age_s": round(ent.age_s), "offline": False,
                        "blocked": data.get("blocked", []), "processing": data.get("processing", {}), "cost": 0.0}
        rows = {r["name"]: r for r in self.db.query("SELECT * FROM web_providers WHERE tenant_id=?", [p.tenant_id])}
        skip = {n for n, r in rows.items() if not self.usage.provider_available(p.tenant_id, r)[0]}
        hits, attempts = self.providers.search(p, qmod.to_search_text(oq), limit=limit * 2, filters=filters, mode=mode, skip=skip)
        for n in skip:
            attempts.append({"provider": n, "kind": rows[n]["kind"], "status": "skipped", "reason": self.usage.provider_available(p.tenant_id, rows[n])[1]})
        ok = [a for a in attempts if a.get("status") == "ok"]
        external = [a for a in attempts if a.get("kind") != "local" and a.get("status") != "skipped"]
        if allow_offline and external and not any(a["status"] == "ok" for a in external) and any(a["status"] == "failed" for a in external):
            res = self._finish_offline(p, query, oq, limit, "all providers failed: " + "; ".join(f"{a['provider']}: {a.get('error', '')}" for a in attempts if a.get("status") == "failed")[:300], t0, context_ref)
            res["attempts"] = attempts
            return res
        cost = 0.0
        for a in ok:
            c = float(a.get("cost") or 0)
            cost += c
            self.usage.record(p, a["provider"], "search", cost=c)
        wants_recent = bool(oq.signals.get("recent"))
        ranked, rep = process.process_pipeline(hits, oq.primary, wants_recent=wants_recent, wants_document=bool(oq.signals.get("document")), domain_overrides=self._overrides(p.tenant_id), max_per_domain=int(self.app.config.get("web.max_per_domain", p.tenant_id, 3)))
        allowed, blocked = [], []
        for r in ranked:
            if r.kind == "institutional":
                allowed.append(r)
                continue
            d = self.policy.evaluate(p.tenant_id, r.host)
            (allowed if d["allowed"] else blocked).append(r if d["allowed"] else {"url": r.canonical_url, "reason": d["reason"]})
        results = []
        for r in allowed[:limit]:
            d = r.to_dict()
            d["freshness"] = assess.assess_freshness(r.published_at, topic=r.title + " " + r.snippet, query=query, today=None) if r.kind != "institutional" else None
            results.append(d)
        providers_used = sorted({a["provider"] for a in ok})
        sid = self.history.record(p, query=query, sent_query=oq.sent, mode=mode, providers=providers_used, attempts=attempts, n_raw=len(hits), results=results, from_cache=False, offline=False,
                                  cost=cost, latency_ms=(time.perf_counter() - t0) * 1000, context_ref=context_ref)
        if use_cache and ok:
            self.cache.put(p.tenant_id, "search", ckey, jdumps({"results": results, "providers": providers_used, "n_raw": len(hits), "blocked": blocked, "processing": {k: v for k, v in rep.items()}}).encode(),
                           ttl_s=float(self.app.config.get("web.search_ttl_s", p.tenant_id, 1800 if wants_recent else 3600)))
        self.app.metering.record("web.searches", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        return {**base, "search_id": sid, "results": results, "providers": providers_used, "attempts": attempts, "from_cache": False, "offline": False, "blocked": blocked, "processing": rep, "cost": round(cost, 6)}

    def _finish_offline(self, p, query, oq, limit, why, t0, context_ref) -> dict:
        res = self.offline.search(p, oq.primary, limit=limit)
        sid = self.history.record(p, query=query, sent_query=oq.sent, mode="offline", providers=["offline"], attempts=[{"provider": "offline", "status": "ok", "reason": why}], n_raw=len(res["results"]),
                                  results=[{**r, "canonical_url": r.get("url", ""), "domain": registrable_domain(r["url"].split("/")[2]) if r.get("url", "").startswith("http") else "local", "providers": [r.get("provider", "offline")]} for r in res["results"]],
                                  from_cache=False, offline=True, cost=0.0, latency_ms=(time.perf_counter() - t0) * 1000, context_ref=context_ref)
        return {**res, "search_id": sid, "optimized": oq.to_dict(), "reason": why, "providers": ["offline"], "from_cache": False, "cost": 0.0}

    # ------------------------------------------------------------------ WEB006 page
    def read_page(self, p: Principal, url: str, *, save: bool = False, use_cache: bool = True, max_chars: int = 60000, include_links: bool = False) -> dict:
        p.require("web.use")
        canon = canonicalize_url(url)
        self.policy.check(p.tenant_id, canon)
        forced = self.offline.mode(p.tenant_id) == "on"
        if forced:
            return self._offline_page(p, canon, max_chars, "offline mode is switched on by an administrator")
        self.usage.check_fetch(p)
        try:
            f = self.fetcher.fetch(p, canon, use_cache=use_cache)
        except FetchError as exc:
            # the network itself failed (not a refusal by policy/robots/4xx): fall back to a stored copy when one exists
            if exc.retryable and self.offline.mode(p.tenant_id) == "auto" and self.offline.page(p, canon):
                return self._offline_page(p, canon, max_chars, "the site could not be reached: " + exc.message)
            raise
        page = extract_content(f.body, f.content_type, f.final_url)
        raw_text = f.body.decode("utf-8", "replace") if f.content_type.startswith(("text/html", "application/xhtml")) else page.text
        verdict = self.security.process(p.tenant_id, raw_text, f.content_type, url=canon, actor=p.user_id)
        if verdict["action"] == "quarantine":
            text, removed = "", {}
        elif verdict["action"] == "redact":
            from .security import neutralise
            text, removed = neutralise(page.text)
        else:
            text, removed = page.text, {}
        drep = dates.extract_dates(html=raw_text if f.content_type.startswith(("text/html", "application/xhtml")) else "", text=page.text[:4000], url=f.final_url, headers=f.headers,
                                   meta=page.meta, jsonld=page.jsonld)
        pub = drep.published.date if drep.published else None
        rel = assess.assess_reliability(url=f.final_url, text=text, title=page.title, authors=page.authors, published=pub, links=page.links, security_level=verdict["level"], redirects=len(f.redirects),
                                        overrides=self._overrides(p.tenant_id), content_type=f.content_type)
        fresh = assess.assess_freshness(pub, drep.modified.date if drep.modified else None, topic=page.title, text=text, date_confidence=drep.published.confidence if drep.published else None)
        out = {"url": canon, "final_url": f.final_url, "title": page.title, "description": page.description, "authors": page.authors, "site_name": page.site_name, "language": page.language,
               "content_type": f.content_type, "text": text[:max_chars], "truncated_text": len(text) > max_chars, "word_count": page.word_count, "headings": page.headings[:40], "tables": page.tables[:5],
               "published_at": pub, "modified_at": drep.modified.date if drep.modified else None, "dates": drep.to_dict(), "reliability": rel, "freshness": fresh,
               "security": {"action": verdict["action"], "level": verdict["level"], "risk": verdict["risk"], "findings": verdict["findings"], "removed": removed}, "quarantined": verdict["action"] == "quarantine",
               "fetch": f.meta(), "extraction": {"method": page.method, "warnings": page.warnings, **page.dom_stats}, "links": link_graph_summary(page, f.final_url)}
        if include_links:
            out["link_list"] = page.links[:100]
        if verdict["action"] == "quarantine":
            out["notice"] = "This page contains content that looks like an attempt to manipulate AI tools, so its text is withheld. The findings are listed under 'security'."
        if save or self.app.config.get("web.store_fetched_pages", p.tenant_id, True):
            self._store_page(p, out, text, saved=save)
        return out

    def _offline_page(self, p: Principal, canon: str, max_chars: int, why: str) -> dict:
        got = self.offline.page(p, canon)
        if not got:
            raise ServiceUnavailable("offline: this page is not stored and the internet is not reachable", detail={"reason": why, "url": canon})
        text, verdict = self.security.clean_text(p.tenant_id, got["text"], url=canon, actor=p.user_id)
        return {**got, "text": text[:max_chars] if text else "", "security": verdict, "quarantined": verdict["action"] == "quarantine", "reason": why, "final_url": canon, "word_count": len(text.split()),
                "authors": [], "site_name": "", "content_type": "text/html", "headings": [], "tables": [], "language": None, "modified_at": None, "description": "", "links": {}, "dates": {},
                "reliability": assess.assess_reliability(url=canon, text=text, title=got.get("title", ""), published=got.get("published_at"), security_level=verdict["level"], overrides=self._overrides(p.tenant_id)),
                "freshness": assess.assess_freshness(got.get("published_at"), topic=got.get("title", ""), text=text), "fetch": {"from_cache": True, "stale": True, "redirects": [], "robots": "offline"}}

    def _store_page(self, p: Principal, out: dict, text: str, *, saved: bool) -> str | None:
        if out["quarantined"] or not text:
            return None
        canon = canonicalize_url(out["final_url"])
        row = {"tenant_id": p.tenant_id, "user_id": p.user_id, "url": out["url"], "canonical_url": canon, "domain": registrable_domain(parse_url(canon)[1]), "title": out["title"], "text": text[:200000],
               "published_at": out["published_at"], "modified_at": out["modified_at"], "language": out["language"], "content_hash": sha(text), "word_count": out["word_count"],
               "meta": jdumps({"reliability": out["reliability"]["score"], "grade": out["reliability"]["grade"], "authors": out["authors"], "site_name": out["site_name"]}),
               "security": jdumps({"level": out["security"]["level"], "risk": out["security"]["risk"]}), "fetched_at": now()}
        ex = self.db.one("SELECT id,saved FROM web_pages WHERE tenant_id=? AND user_id=? AND canonical_url=?", [p.tenant_id, p.user_id, canon])
        if ex:
            self.db.update("web_pages", {**row, "saved": 1 if (saved or ex["saved"]) else 0}, "id=?", [ex["id"]])
            return ex["id"]
        pid = new_id("wpg")
        self.db.insert("web_pages", {"id": pid, **row, "saved": int(saved)})
        return pid

    def saved_pages(self, p: Principal, *, saved_only: bool = True, limit: int = 50, offset: int = 0) -> dict:
        sql = "FROM web_pages WHERE tenant_id=? AND user_id=?" + (" AND saved=1" if saved_only else "")
        rows = self.db.query("SELECT id,url,canonical_url,domain,title,published_at,word_count,fetched_at,saved,meta " + sql + " ORDER BY fetched_at DESC LIMIT ? OFFSET ?", [p.tenant_id, p.user_id, limit, offset])
        for r in rows:
            r["meta"] = jloads(r["meta"], {})
        return {"total": self.db.scalar("SELECT COUNT(*) " + sql, [p.tenant_id, p.user_id], default=0), "items": rows}

    def delete_page(self, p: Principal, page_id: str) -> dict:
        if not self.db.execute("DELETE FROM web_pages WHERE id=? AND tenant_id=? AND user_id=?", [page_id, p.tenant_id, p.user_id]):
            raise NotFound("page not found")
        return {"deleted": page_id}

    # ------------------------------------------------------------------ WEB007 / WEB008 / WEB009 / WEB020 wrappers
    def summarize_url(self, p: Principal, url: str, *, length: str = "medium", query: str | None = None, use_model: bool = False, language: str | None = None) -> dict:
        page = self.read_page(p, url)
        if page["quarantined"]:
            raise ValidationError(page["notice"], detail={"security": page["security"]})
        s = summarize.summarize(self.app, p, page["text"], url=page["final_url"], length=length, query=query, use_model=use_model, language=language)
        return {"url": page["url"], "title": page["title"], "published_at": page["published_at"], "freshness": page["freshness"], "reliability": {k: page["reliability"][k] for k in ("score", "grade", "cautions")}, **s}

    def analyze_url(self, p: Principal, url: str, *, fetch: bool = True, use_model: bool = False) -> dict:
        p.require("web.use")
        static = summarize.analyze_url(url, overrides=self._overrides(p.tenant_id))
        out = {"static": static, "policy": self.policy.evaluate(p.tenant_id, static["host"])}
        if not out["policy"]["allowed"]:
            out["fetched"] = False
            out["reason"] = "blocked by the college's domain policy: " + out["policy"]["reason"]
            return out
        if static["level"] == "high" and not self.app.config.get("web.fetch_high_risk_urls", p.tenant_id, False):
            out["fetched"] = False
            out["reason"] = "the address looks dangerous, so the page was not opened; review the findings"
            return out
        if not fetch:
            out["fetched"] = False
            return out
        try:
            page = self.read_page(p, url)
        except (ProviderError, ValidationError, ServiceUnavailable) as exc:
            out.update({"fetched": False, "reason": exc.message, "detail": exc.detail})
            return out
        out["fetched"] = True
        summ = summarize.summarize(self.app, p, page["text"], url=page["final_url"], length="short", use_model=use_model) if page["text"] else None
        out.update({"page": {k: page[k] for k in ("final_url", "title", "description", "authors", "site_name", "language", "content_type", "word_count", "published_at", "modified_at", "headings")},
                    "summary": summ["summary"] if summ else None, "reliability": page["reliability"], "freshness": page["freshness"], "security": page["security"], "links": page["links"], "dates": page["dates"],
                    "redirects": page["fetch"]["redirects"], "citation": cite.cite_page({**page}, "apa7") if page["text"] else None})
        risk = max(static["risk"], page["security"]["risk"])
        out["overall"] = {"risk": round(risk, 3), "reliability_grade": page["reliability"]["grade"], "freshness": page["freshness"]["verdict"],
                          "advice": "Do not open this page; treat it as hostile." if page["quarantined"] else "Usable; check the cautions." if risk < 0.4 else "Use with care; review findings first."}
        return out

    def cite(self, p: Principal, url: str, style: str = "apa7", *, accessed: str | None = None) -> dict:
        page = self.read_page(p, url)
        return {"page": {k: page[k] for k in ("url", "title", "published_at", "authors")}, **cite.cite_page(page, style, accessed=accessed)}

    # ------------------------------------------------------------------ WEB020 verification
    def verify(self, p: Principal, claim: str, *, urls: list[str] | None = None, search: bool = True, max_sources: int = 6) -> dict:
        p.require("web.use")
        if not 8 <= len(claim.strip()) <= 600:
            raise ValidationError("claim must be 8-600 characters")
        pages, errors = [], []
        targets = list(urls or [])
        if search and len(targets) < max_sources:
            sr = self.search(p, claim, limit=max_sources, use_cache=True)
            targets += [r["url"] for r in sr["results"] if r["url"].startswith("http") and r["url"] not in targets]
        with ThreadPoolExecutor(max_workers=4) as ex:
            futs = {u: ex.submit(self._safe_read, p, u) for u in targets[:max_sources]}
            for u, f in futs.items():
                pg, err = f.result()
                if pg:
                    pages.append(pg)
                else:
                    errors.append({"url": u, "error": err})
        sources = [{"url": pg["final_url"], "title": pg["title"], "text": pg["text"], "reliability": pg["reliability"]["score"], "freshness": pg["freshness"]["score"], "published_at": pg["published_at"]} for pg in pages if pg["text"]]
        res = verify.verify_claim(claim, sources)
        res["sources_read"] = [{"url": s["url"], "reliability": s["reliability"], "freshness": s["freshness"]} for s in sources]
        res["errors"] = errors
        vid = new_id("wvr")
        self.db.insert("web_verifications", {"id": vid, "tenant_id": p.tenant_id, "user_id": p.user_id, "claim": claim[:600], "verdict": res["verdict"], "confidence": res["confidence"],
                                             "evidence": jdumps(res["evidence"]), "method": "lexical", "created_at": now()})
        res["verification_id"] = vid
        return res

    def _safe_read(self, p: Principal, url: str):
        try:
            return self.read_page(p, url), None
        except Exception as exc:  # noqa: BLE001 - one failed source must not fail the whole verification
            return None, getattr(exc, "message", str(exc))[:200]

    def verifications(self, p: Principal, limit: int = 25) -> list[dict]:
        rows = self.db.query("SELECT id,claim,verdict,confidence,method,created_at FROM web_verifications WHERE tenant_id=? AND user_id=? ORDER BY created_at DESC LIMIT ?", [p.tenant_id, p.user_id, limit])
        return rows
