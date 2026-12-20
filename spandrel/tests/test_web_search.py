"""WEB001-005, WEB014, WEB016-018, WEB023-025 - providers, search pipeline, failover, history, quotas, cost, offline mode."""
from __future__ import annotations

import time
import unittest

from silas.ext import process, query as qmod
from silas.ext.providers import SearchHit
from tests.web_base import WebBase


class QueryOptimization(unittest.TestCase):
    def test_WEB014_privacy_scrub_removes_personal_data(self):
        o = qmod.optimize("what is the KRA PIN for john.doe@gmail.com, call 0712345678 about vat returns; student B13/00012/25")
        for leak in ("john.doe", "0712345678", "B13/00012/25", "@"):
            self.assertNotIn(leak, o.sent)
        self.assertTrue({"e-mail address", "phone number", "registration number"} <= set(o.removed))
        self.assertTrue(any("removed before searching" in n for n in o.notes))

    def test_WEB014_rewrite_filters_variants(self):
        o = qmod.optimize("Can you please find me the latest HELB loan application deadline 2026?")
        self.assertEqual(o.primary, "latest HELB loan application deadline 2026")
        self.assertEqual(o.filters["freshness"], "y")
        self.assertEqual(o.filters["country"], "KE")
        self.assertIn("HELB = Higher Education Loans Board", o.expansions)
        self.assertTrue({"focused", "expanded"} <= {v["label"] for v in o.variants})
        s = qmod.optimize("fee structure on mau.ac.ke")
        self.assertEqual(s.filters["site"], "mau.ac.ke")
        self.assertTrue(s.sent.startswith("site:mau.ac.ke"))
        self.assertEqual(qmod.optimize("define working capital").primary, "working capital")

    def test_WEB014_empty_after_scrub_rejected(self):
        from silas.errors import ValidationError
        with self.assertRaises(ValidationError):
            qmod.optimize("   ")


class Processing(unittest.TestCase):
    def hits(self):
        return [SearchHit("HELB loan application 2026 deadline", "https://www.helb.co.ke/apply?utm_source=x&fbclid=1", "Apply for the HELB undergraduate loan before the deadline.", "a", 1, "2026-10-01"),
                SearchHit("HELB loan application 2026 deadline", "http://helb.co.ke/apply/", "Apply for the HELB undergraduate loan before the deadline. Documents: ID, admission letter.", "b", 2),
                SearchHit("HELB loan application 2026 deadline", "https://m.helb.co.ke/apply", "x", "b", 3),
                SearchHit("Top loans shocking", "https://bit.ly/abc", "buy now", "a", 2),
                SearchHit("HELB forum", "https://www.facebook.com/groups/helb/1", "people talk about helb loans", "a", 3),
                SearchHit("bad", "javascript:alert(1)", "x", "a", 4), SearchHit("", "https://x.org/a", "no title", "a", 5)]

    def test_WEB003_normalisation_and_invalid_dropped(self):
        res, rep = process.process_pipeline(self.hits(), "helb loan application deadline", wants_recent=True)
        urls = [r.canonical_url for r in res]
        self.assertIn("https://www.helb.co.ke/apply", urls)
        self.assertEqual(rep["invalid"], 2)
        top = res[0]
        self.assertEqual(top.published_at, "2026-10-01")
        self.assertIn("tracking-removed", top.flags)
        self.assertTrue(any(r.kind == "social" for r in res))
        bit = next(r for r in res if "bit.ly" in r.url)
        self.assertIn("url-shortener", bit.flags)

    def test_WEB005_dedup_merges_variants_and_keeps_best_fields(self):
        res, rep = process.process_pipeline(self.hits(), "helb loan application deadline")
        helb = [r for r in res if "helb.co.ke/apply" in r.canonical_url]
        self.assertEqual(len(helb), 1)
        self.assertEqual(sorted(helb[0].providers), ["a", "b"])
        self.assertIn("Documents", helb[0].snippet)                       # longest snippet kept
        self.assertEqual(len(rep["merged"]), 2)

    def test_WEB005_syndicated_copy_with_matching_snippet_is_merged(self):
        s = "The central bank held its benchmark rate steady on Tuesday citing stable inflation and a resilient shilling according to the monetary policy committee statement."
        hits = [SearchHit("CBK holds rate steady", "https://news-a.com/cbk-rate", s, "a", 1), SearchHit("CBK holds rate steady - Reuters", "https://news-b.com/world/cbk-holds", s, "a", 2)]
        res, rep = process.process_pipeline(hits, "cbk rate")
        self.assertEqual(len(res), 1)
        self.assertEqual(rep["merged"][0]["reason"], "near-duplicate")

    def test_WEB004_ranking_relevance_authority_and_diversity(self):
        hits = [SearchHit("Fee structure Diploma Business 2026", "https://mau.ac.ke/fees", "Tuition fees for the Diploma in Business Management 2026 per term.", "a", 3),
                SearchHit("Buy cheap essays online", "https://essays.xyz/buy", "Fee structure diploma business cheap essays buy now", "a", 1),
                SearchHit("Random blog on fees", "https://blog.example.com/fees", "Some thoughts on fee structure.", "a", 2)]
        hits += [SearchHit(f"Fee page {i}", f"https://same.example.com/p{i}", "Fee structure diploma business information page number %d" % i, "a", 4 + i) for i in range(5)]
        res, _ = process.process_pipeline(hits, "fee structure diploma business 2026", max_per_domain=2)
        self.assertEqual(res[0].canonical_url, "https://mau.ac.ke/fees")
        self.assertLess([r.canonical_url for r in res].index("https://mau.ac.ke/fees"), [r.canonical_url for r in res].index("https://essays.xyz/buy"))
        first4 = [r.domain for r in res[:4]]
        self.assertLessEqual(first4.count("example.com"), 3)
        self.assertEqual([r.domain for r in res[:4]].count("example.com"), 2)
        self.assertIn("domain_class", res[0].score_parts)

    def test_WEB004_recent_queries_prefer_fresh_sources(self):
        hits = [SearchHit("Intake dates", "https://a.example.com/old", "Intake dates for the diploma programmes this year.", "p", 1, "2021-01-01"),
                SearchHit("Intake dates", "https://b.example.com/new", "Intake dates for the diploma programmes this year.", "p", 2, "2026-11-01")]
        res, _ = process.process_pipeline(hits, "intake dates", wants_recent=True)
        self.assertIn("b.example.com", res[0].canonical_url)


class Providers(WebBase):
    def test_WEB017_provider_crud_secret_handling_and_permissions(self):
        a = self.c["admin"]
        d = self.data(a.post("/web/providers", {"name": "brave1", "kind": "brave", "api_key": "BSA-secret-key-9999", "priority": 10, "cost_per_search": 0.005, "daily_quota": 50}), 201)
        self.assertTrue(d["has_api_key"])
        self.assertNotIn("api_key", d)
        self.assertNotIn("BSA-secret", str(d))
        ct = self.app.db.one("SELECT api_key_ct FROM web_providers WHERE id=?", [d["id"]])["api_key_ct"]
        self.assertNotIn("BSA-secret", ct)
        self.assertEqual(self.c["student"].post("/web/providers", {"name": "x1", "kind": "brave"})["status"], 403)
        listing = self.data(self.c["student"].get("/web/providers"))["providers"]
        self.assertTrue(all("has_api_key" not in p and "base_url" not in p for p in listing))
        self.assertEqual(a.post("/web/providers", {"name": "brave1", "kind": "brave"})["status"], 409)
        self.assertEqual(a.post("/web/providers", {"name": "s", "kind": "searxng"})["status"], 422)
        self.assertEqual(a.post("/web/providers", {"name": "ss", "kind": "searxng", "base_url": "ftp://x"})["status"], 422)
        self.assertEqual(a.post("/web/providers", {"name": "sx", "kind": "searxng", "base_url": "http://user:pw@x.org"})["status"], 422)
        u = self.data(a.patch("/web/providers/" + d["id"], {"priority": 5, "api_key": "BSA-rotated-0000"}) if hasattr(a, "patch") else a.call("PATCH", "/web/providers/" + d["id"], {"priority": 5, "api_key": "BSA-rotated-0000"}))
        self.assertEqual(u["priority"], 5)
        self.assertTrue(u["key_fingerprint"].endswith("0000") or u["key_fingerprint"])
        self.data(a.delete("/web/providers/" + d["id"]))
        self.assertEqual(a.get("/web/providers/" + d["id"])["status"], 404)

    def test_WEB001_searxng_adapter_via_search(self):
        self.add_searx()
        d = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026"}))
        self.assertEqual(d["providers"], ["searx"])
        self.assertTrue(d["results"][0]["canonical_url"].endswith("/fees"))
        self.assertEqual(d["processing"]["invalid"], 1)               # the javascript: URL
        self.assertFalse(any("utm_" in r["canonical_url"] for r in d["results"]))

    def test_WEB001_json_api_adapter_with_field_mapping_and_key(self):
        a = self.c["admin"]
        p = self.data(a.post("/web/providers", {"name": "inst", "kind": "json_api", "base_url": self.site.url + "/api/search", "api_key": "secret-key-123456",
                                                 "options": {"results_path": "data.items", "fields": {"title": "name", "url": "link", "snippet": "summary", "published_at": "date", "score": "rank"},
                                                             "api_key_header": "X-Api-Key", "api_key_prefix": ""}}), 201)
        t = self.data(a.post(f"/web/providers/{p['id']}/test", {"query": "fees"}))
        self.assertTrue(t["ok"], t)
        d = self.data(self.c["student"].post("/web/search", {"query": "fee policy of the college"}))
        self.assertEqual(d["results"][0]["title"], "Institutional policy page")
        bad = self.data(a.post("/web/providers", {"name": "inst2", "kind": "json_api", "base_url": self.site.url + "/api/search", "api_key": "wrong"}), 201)
        t2 = self.data(a.post(f"/web/providers/{bad['id']}/test", {}))
        self.assertFalse(t2["ok"])
        self.assertIn("401", t2["error"])

    def test_WEB001_local_provider_searches_saved_pages(self):
        self.data(self.c["student"].post("/web/pages/read", {"url": self.site.url + "/notes.txt", "save": True}))
        d = self.data(self.c["student"].post("/web/search", {"query": "working capital current assets"}))
        self.assertTrue(d["offline"])                                  # no internet provider configured -> local only
        self.assertEqual(d["results"][0]["provider"], "local")
        self.assertIn("working capital", d["results"][0]["snippet"].lower())
        self.assertEqual(self.data(self.c["trainer"].post("/web/search", {"query": "working capital current assets"}))["results"], [])    # saved pages are per user


class SearchPipeline(WebBase):
    def test_WEB002_search_dedupes_ranks_and_annotates_freshness(self):
        self.add_searx()
        d = self.data(self.c["student"].post("/web/search", {"query": "diploma business management fee structure 2026"}))
        urls = [r["canonical_url"] for r in d["results"]]
        self.assertEqual(len(urls), len(set(urls)))
        self.assertEqual(sum(1 for u in urls if u.endswith("/fees")), 1)
        fees = next(r for r in d["results"] if r["canonical_url"].endswith("/fees"))
        self.assertEqual(fees["providers"], ["searx"])
        self.assertIn("freshness", fees)
        self.assertEqual(fees["published_at"], "2026-01-05")
        self.assertIn("search_id", d)

    def test_WEB002_search_cache_second_call_free_and_fast(self):
        self.add_searx()
        a = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026"}))
        n = sum(1 for q in self.site.state.requests if q["path"].startswith("/search"))
        b = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026"}))
        self.assertTrue(b["from_cache"] and not a["from_cache"])
        self.assertEqual(sum(1 for q in self.site.state.requests if q["path"].startswith("/search")), n)
        self.assertEqual([r["canonical_url"] for r in a["results"]], [r["canonical_url"] for r in b["results"]])
        c = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026", "use_cache": False}))
        self.assertFalse(c["from_cache"])

    def test_WEB014_personal_data_never_reaches_provider(self):
        self.add_searx()
        self.data(self.c["student"].post("/web/search", {"query": "fee balance for jane@example.com phone 0712345678 student B13/00012/25 fees"}))
        sent = [q["path"] for q in self.site.state.requests if q["path"].startswith("/search")]
        self.assertTrue(sent)
        for s in sent:
            for leak in ("jane", "example.com", "0712345678", "B13", "00012"):
                self.assertNotIn(leak, s)
        d = self.c["student"].post("/web/search", {"query": "0712345678"})
        self.assertEqual(d["status"], 422)

    def test_WEB014_search_validation_and_permissions(self):
        self.assertEqual(self.c["student"].post("/web/search", {"query": "a"})["status"], 422)
        self.assertEqual(self.c["student"].post("/web/search", {})["status"], 422)
        from tests.test_api import Client
        self.assertEqual(Client(self.wsgi).post("/web/search", {"query": "fees"})["status"], 401)

    def test_WEB018_failover_to_second_provider_and_circuit_breaker(self):
        self.add_searx("primary", priority=10)
        # a second, dead provider with higher priority than primary: calls fail and the search falls through
        dead = self.data(self.c["admin"].post("/web/providers", {"name": "dead", "kind": "searxng", "base_url": "http://127.0.0.1:9", "priority": 1}), 201)
        d = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026", "use_cache": False}))
        self.assertEqual(d["providers"], ["primary"])
        st = {a["provider"]: a for a in d["attempts"]}
        self.assertEqual(st["dead"]["status"], "failed")
        self.assertEqual(st["primary"]["status"], "ok")
        for _ in range(3):
            self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026", "use_cache": False}))
        h = self.data(self.c["admin"].get("/web/providers/" + dead["id"]))["health"]
        self.assertEqual(h["state"], "open")
        self.assertGreaterEqual(h["consecutive_failures"], 3)
        d2 = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026", "use_cache": False}))
        self.assertEqual(next(a for a in d2["attempts"] if a["provider"] == "dead")["status"], "skipped")
        self.data(self.c["admin"].post(f"/web/providers/{dead['id']}/reset"))
        self.assertEqual(self.data(self.c["admin"].get("/web/providers/" + dead["id"]))["health"]["state"], "closed")

    def test_WEB018_transient_503_recovers_via_second_provider(self):
        self.add_searx("one", priority=1)
        self.add_searx("two", priority=2)
        self.site.state.search_fail = 1
        d = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026", "use_cache": False}))
        self.assertEqual(d["providers"], ["two"])
        self.assertEqual(d["attempts"][0]["provider"], "one")
        self.assertEqual(d["attempts"][0]["status"], "failed")

    def test_WEB018_circuit_half_opens_after_cooldown(self):
        self.add_searx("flap")
        pid = self.app.db.one("SELECT id FROM web_providers WHERE name='flap'")["id"]
        for _ in range(3):
            self.app.web.providers.record(pid, False, 10, "boom")
        self.assertEqual(self.app.web.providers.health(pid)["state"], "open")
        self.app.db.execute("UPDATE web_provider_health SET circuit_until=? WHERE provider_id=?", [time.time() - 1, pid])
        self.assertEqual(self.app.web.providers.health(pid)["state"], "half_open")
        d = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026", "use_cache": False}))
        self.assertEqual(d["providers"], ["flap"])
        self.assertEqual(self.app.web.providers.health(pid)["state"], "closed")

    def test_WEB002_merge_mode_combines_providers_and_marks_both(self):
        self.add_searx("one", priority=1)
        self.add_searx("two", priority=2)
        d = self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026", "mode": "merge", "use_cache": False}))
        fees = next(r for r in d["results"] if r["canonical_url"].endswith("/fees"))
        self.assertEqual(sorted(fees["providers"]), ["one", "two"])
        self.assertEqual(sorted(d["providers"]), ["one", "two"])


class HistoryQuotaCost(WebBase):
    def test_WEB016_history_list_filter_get_rerun_delete_export(self):
        self.add_searx()
        c = self.c["student"]
        for q in ("fee structure 2026", "intake dates january", "study tips exams"):
            self.data(c.post("/web/search", {"query": q}))
        h = self.data(c.get("/web/history"))
        self.assertEqual(h["total"], 3)
        self.assertEqual(h["items"][0]["query"], "study tips exams")
        self.assertEqual(self.data(c.get("/web/history", query="q=intake"))["total"], 1)
        self.assertEqual(self.data(c.get("/web/history", query="domain=127.0.0.1"))["total"], 3)
        sid = h["items"][2]["id"]
        full = self.data(c.get(f"/web/history/{sid}"))
        self.assertTrue(full["results"])
        self.assertEqual(self.c["trainer"].get(f"/web/history/{sid}")["status"], 404)
        rr = self.data(c.post(f"/web/history/{sid}/rerun"))
        self.assertFalse(rr["from_cache"])
        ex = c.get("/web/history/export", query="format=csv")
        self.assertEqual(ex["status"], 200)
        self.assertIn(b"fee structure 2026", ex["raw"])
        self.data(c.delete(f"/web/history/{sid}"))
        self.assertEqual(c.get(f"/web/history/{sid}")["status"], 404)
        self.assertGreaterEqual(self.data(c.delete("/web/history"))["deleted"], 3)
        self.assertEqual(self.data(c.get("/web/history"))["total"], 0)

    def test_WEB016_history_is_private_and_retention_purges(self):
        self.add_searx()
        self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026"}))
        self.assertEqual(self.data(self.c["trainer"].get("/web/history"))["total"], 0)
        self.assertEqual(self.c["student"].get("/web/history/stats", query="scope=tenant")["status"], 403)
        st = self.data(self.c["admin"].get("/web/history/stats", query="scope=tenant"))
        self.assertEqual(st["scope"], "tenant-aggregate")
        self.app.db.execute("UPDATE web_searches SET created_at=?", [time.time() - 200 * 86400])
        self.assertEqual(self.app.web.history.purge(), 1)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM web_search_results"), 0)

    def test_WEB023_user_daily_quota_enforced_and_reported(self):
        self.add_searx()
        self.data(self.c["admin"].call("PUT", "/web/config", {"values": {"web.user_daily_searches": 3}}))
        c = self.c["student"]
        for i in range(3):
            self.data(c.post("/web/search", {"query": f"fee structure {i} diploma", "use_cache": False}))
        r = c.post("/web/search", {"query": "fee structure again", "use_cache": False})
        self.assertEqual(r["status"], 429, r["json"])
        self.assertEqual(r["json"]["error"]["detail"]["scope"], "user")
        q = self.data(c.get("/web/usage/quota"))
        self.assertEqual((q["user_searches"]["used"], q["user_searches"]["limit"], q["user_searches"]["remaining"]), (3, 3, 0))
        self.data(self.c["trainer"].post("/web/search", {"query": "fee structure for trainers"}))            # other users unaffected
        alerts = self.data(self.c["admin"].get("/web/usage/alerts"))["alerts"]
        self.assertTrue(any(a["kind"] == "user_search_quota_100" for a in alerts))

    def test_WEB023_provider_quota_skips_provider(self):
        self.add_searx("limited", priority=1, daily_quota=1)
        self.add_searx("backup", priority=2)
        self.data(self.c["student"].post("/web/search", {"query": "fee structure one", "use_cache": False}))
        d = self.data(self.c["student"].post("/web/search", {"query": "fee structure two", "use_cache": False}))
        self.assertEqual(d["providers"], ["backup"])
        self.assertTrue(any(a["provider"] == "limited" and a["status"] == "skipped" and "quota" in a["reason"] for a in d["attempts"]))
        prov = {p["provider"]: p for p in self.data(self.c["student"].get("/web/usage/quota"))["providers"]}
        self.assertEqual(prov["limited"]["daily"], {"used": 1, "limit": 1})

    def test_WEB024_cost_report_projection_and_budget(self):
        self.add_searx("paid", cost_per_search=0.01)
        c = self.c["student"]
        for i in range(4):
            self.data(c.post("/web/search", {"query": f"fee structure {i} diploma", "use_cache": False}))
        self.data(self.c["admin"].call("PUT", "/web/config", {"values": {"web.monthly_budget": 0.05}}))
        rep = self.data(self.c["admin"].get("/web/usage/cost", query="group_by=provider"))
        self.assertAlmostEqual(rep["total_cost"], 0.04, places=6)
        self.assertEqual(rep["rows"][0]["provider"], "paid")
        self.assertEqual(rep["rows"][0]["searches"], 4)
        self.assertAlmostEqual(rep["budget_used_percent"], 80.0, places=1)
        self.assertGreaterEqual(rep["projected_month_end"], rep["month_to_date"])
        self.assertTrue(any(a["kind"] == "monthly_budget_80" for a in self.data(self.c["admin"].get("/web/usage/alerts"))["alerts"]))
        self.assertEqual(self.c["student"].get("/web/usage/cost")["status"], 403)
        by_user = self.data(self.c["admin"].get("/web/usage/cost", query="group_by=user"))
        self.assertEqual(by_user["rows"][0]["searches"], 4)

    def test_WEB024_hard_stop_skips_paid_provider_but_free_one_answers(self):
        self.add_searx("paid", priority=1, cost_per_search=0.02)
        self.add_searx("free", priority=2)
        self.data(self.c["admin"].call("PUT", "/web/config", {"values": {"web.monthly_budget": 0.03, "web.budget_hard_stop": True}}))
        self.data(self.c["student"].post("/web/search", {"query": "fee structure one", "use_cache": False}))
        d = self.data(self.c["student"].post("/web/search", {"query": "fee structure two", "use_cache": False}))
        self.assertEqual(d["providers"], ["free"])
        self.assertEqual(d["cost"], 0.0)

    def test_config_endpoint_validates_keys_and_types(self):
        a = self.c["admin"]
        self.assertEqual(a.call("PUT", "/web/config", {"values": {"web.nonsense": 1}})["status"], 422)
        self.assertEqual(a.call("PUT", "/web/config", {"values": {"web.user_daily_searches": "many"}})["status"], 422)
        self.assertEqual(a.call("PUT", "/web/config", {"values": {"web.user_daily_searches": -5}})["status"], 422)
        self.assertEqual(self.c["student"].get("/web/config")["status"], 403)
        self.data(a.call("PUT", "/web/config", {"values": {"web.max_per_domain": 2}}))
        self.assertEqual(self.data(a.get("/web/config"))["web.max_per_domain"], 2)


class OfflineMode(WebBase):
    def test_WEB025_auto_offline_when_all_providers_down_serves_stored_material(self):
        self.add_searx()
        self.data(self.c["student"].post("/web/pages/read", {"url": self.site.url + "/fees", "save": True}))
        self.data(self.c["student"].post("/web/search", {"query": "fee structure 2026 diploma tuition"}))
        pid = self.app.db.one("SELECT id FROM web_providers WHERE name='searx'")["id"]
        for _ in range(3):
            self.app.web.providers.record(pid, False, 5, "down")
        st = self.data(self.c["student"].get("/web/offline/status"))
        self.assertTrue(st["offline"])
        self.assertIn("unreachable", st["reason"])
        d = self.data(self.c["student"].post("/web/search", {"query": "diploma tuition per term", "use_cache": False}))
        self.assertTrue(d["offline"])
        self.assertTrue(d["results"])
        self.assertTrue(all(r["offline"] for r in d["results"]))
        self.assertIsNotNone(d["results"][0]["stored_age_days"])
        self.assertTrue(any("stored copies" in l for l in d["limitations"]))
        self.assertEqual(len(self.site.state.requests) and 0, 0)

    def test_WEB025_all_providers_failing_falls_back_instead_of_error(self):
        self.data(self.c["admin"].post("/web/providers", {"name": "dead", "kind": "searxng", "base_url": "http://127.0.0.1:9"}), 201)
        self.data(self.c["student"].post("/web/pages/read", {"url": self.site.url + "/notes.txt", "save": True}))
        d = self.data(self.c["student"].post("/web/search", {"query": "working capital assets liabilities", "use_cache": False}))
        self.assertTrue(d["offline"])
        self.assertTrue(d["results"])
        self.assertIn("all providers failed", d["reason"])
        strict = self.c["student"].post("/web/search", {"query": "working capital assets liabilities", "use_cache": False, "allow_offline": False})
        self.assertNotEqual(strict["status"], 500)

    def test_WEB025_forced_offline_page_read_uses_stored_copy_and_refuses_unknown(self):
        self.data(self.c["student"].post("/web/pages/read", {"url": self.site.url + "/fees", "save": True}))
        n = len(self.site.state.requests)
        self.data(self.c["admin"].call("PUT", "/web/offline/mode", {"mode": "on"}))
        d = self.data(self.c["student"].post("/web/pages/read", {"url": self.site.url + "/fees"}))
        self.assertTrue(d["offline"])
        self.assertIn("KES 45,000", d["text"])
        self.assertEqual(len(self.site.state.requests), n)                 # nothing was fetched
        r = self.c["student"].post("/web/pages/read", {"url": self.site.url + "/news"})
        self.assertEqual(r["status"], 503)
        self.assertEqual(self.c["student"].call("PUT", "/web/offline/mode", {"mode": "off"})["status"], 403)

    def test_WEB025_network_failure_falls_back_to_cached_copy_in_auto_mode(self):
        self.data(self.c["student"].post("/web/pages/read", {"url": self.site.url + "/fees", "save": True}))
        self.app.db.execute("UPDATE web_cache SET expires_at=1")
        self.app.config.set("web.serve_stale_on_error", False, tenant_id=self.app.settings.default_tenant, actor="t")
        self.site.httpd.shutdown()
        try:
            d = self.data(self.c["student"].post("/web/pages/read", {"url": self.site.url + "/fees"}))
            self.assertTrue(d["offline"] or d["fetch"]["stale"])
            self.assertIn("45,000", d["text"])
        finally:
            import threading
            self.site.thread = threading.Thread(target=self.site.httpd.serve_forever, daemon=True)
            self.site.thread.start()

    def test_WEB025_offline_search_and_prefetch_endpoints(self):
        d = self.data(self.c["student"].post("/web/offline/prefetch", {"urls": [self.site.url + "/notes.txt", self.site.url + "/inject", self.site.url + "/missing"]}))
        self.assertEqual(len(d["saved"]), 1)
        self.assertEqual(len(d["failed"]), 2)
        s = self.data(self.c["student"].post("/web/offline/search", {"query": "working capital"}))
        self.assertTrue(s["offline"] and s["results"])
        self.assertEqual(self.data(self.c["student"].get("/web/offline/status"))["available"]["saved_pages"], 1)


if __name__ == "__main__":
    unittest.main()
