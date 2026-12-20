"""OPS009 application monitoring, OPS010 performance monitoring, OPS011 centralized logging, OPS013 worker alerts, OPS014 queue alerts, OPS015 API monitoring, OPS016 model alerts, OPS017 resource usage."""
import json
import logging
import time
import unittest

from silas.errors import ValidationError
from silas.ops.logs import JsonFormatter, scrub
from silas.ops.metrics import BUCKETS_MS, bucket_index, linear_fit, percentile_from_buckets
from tests.ops_base import OpsBase


class Maths(unittest.TestCase):
    def test_OPS010_bucket_index_places_values_on_the_right_edge(self):
        self.assertEqual([bucket_index(x) for x in (0, 5, 5.1, 100, 10000, 10001)], [0, 0, 1, 4, 10, 11])

    def test_OPS010_percentiles_interpolate_inside_the_bucket_and_cap_the_open_top_bucket(self):
        counts = [0] * (len(BUCKETS_MS) + 1)
        counts[bucket_index(40)] = 100                              # all between 25 and 50 ms
        self.assertEqual(percentile_from_buckets(counts, 0.5), 37.5)
        self.assertEqual(percentile_from_buckets(counts, 1.0), 50.0)
        counts[-1] = 1                                              # one request slower than 10 s
        self.assertEqual(percentile_from_buckets(counts, 1.0, max_ms=42000), 42000.0)
        self.assertIsNone(percentile_from_buckets([0] * 12, 0.5))

    def test_OPS017_linear_fit_finds_slope_and_refuses_flat_or_tiny_inputs(self):
        slope, icpt = linear_fit([(0, 10), (1, 8), (2, 6), (3, 4)])
        self.assertAlmostEqual(slope, -2.0)
        self.assertAlmostEqual(icpt, 10.0)
        self.assertIsNone(linear_fit([(0, 1), (1, 2)]))
        self.assertIsNone(linear_fit([(5, 1), (5, 2), (5, 3)]))


class Requests(OpsBase):
    def test_OPS009_every_request_is_counted_by_route_pattern_not_by_url(self):
        for sid in ("a", "b", "c"):
            self.c["admin"].get(f"/adm/users/{sid}")
        rows = {(r["method"], r["route"]): r for r in self.o.metrics.routes(5)}
        self.assertEqual(rows[("GET", "/adm/users/<uid>")]["requests"], 3)
        self.assertEqual(rows[("GET", "/adm/users/<uid>")]["client_error_rate"], 1.0)           # unknown ids answer 404
        self.assertNotIn(("GET", "/adm/users/a"), rows)

    def test_OPS009_unmatched_paths_are_grouped_and_server_errors_counted_separately(self):
        self.c["admin"].get("/no/such/thing")
        self.c["admin"].get("/also/missing")
        self.assertEqual({r["route"]: r["requests"] for r in self.o.metrics.routes(5)}["(unmatched)"], 2)
        saved = self.h.dashboards.overview
        self.h.dashboards.overview = lambda t: (_ for _ in ()).throw(RuntimeError("boom"))
        try:
            self.c["admin"].get("/adm/overview")
        finally:
            self.h.dashboards.overview = saved
        row = next(r for r in self.o.metrics.routes(5) if r["route"] == "/adm/overview")
        self.assertEqual((row["errors_5xx"], row["error_rate"]), (1, 1.0))

    def test_OPS009_in_flight_counter_rises_and_returns_to_zero(self):
        self.o.metrics.begin()
        self.o.metrics.begin()
        self.assertEqual(self.o.metrics.inflight, 2)
        self.o.metrics.observe("GET", "/x", 200, 0.01)
        self.o.metrics.observe("GET", "/x", 200, 0.01)
        self.assertEqual((self.o.metrics.inflight, self.o.metrics.peak_inflight), (0, 2))
        self.o.metrics.observe("GET", "/x", 200, 0.01)
        self.assertEqual(self.o.metrics.inflight, 0)

    def test_OPS009_flush_stores_finished_minutes_and_merges_a_second_flush_into_the_same_row(self):
        self.o.metrics.observe("GET", "/y", 200, 0.02)
        self.assertEqual(self.o.metrics.flush(), 0)                                  # the current minute is still open
        self.assertEqual(self.o.metrics.flush(include_current=True), 1)
        self.o.metrics.observe("GET", "/y", 500, 0.30)
        self.o.metrics.flush(include_current=True)
        row = self.app.db.one("SELECT count, e5xx, max_ms FROM ops_metric_minutes WHERE route='/y'")
        self.assertEqual((row["count"], row["e5xx"]), (2, 1))
        self.assertGreaterEqual(row["max_ms"], 299)
        self.assertEqual(self.o.metrics.overview(5)["requests"] >= 2, True)

    def test_OPS009_request_ids_are_issued_echoed_and_unsafe_ones_replaced(self):
        r = self.c["admin"].get("/me")
        rid = r["headers"]["X-Request-ID"]
        self.assertEqual(len(rid), 16)
        mine = self.c["admin"].call("GET", "/me", headers={"X-Request-ID": "trace-abc.123"})
        self.assertEqual(mine["headers"]["X-Request-ID"], "trace-abc.123")
        evil = self.c["admin"].call("GET", "/me", headers={"X-Request-ID": "bad id\r\nSet-Cookie: x=1"})
        self.assertNotIn("bad", evil["headers"]["X-Request-ID"])

    def test_OPS009_application_view_reports_budget_burn_from_error_rate(self):
        self.assertEqual(self.o.metrics.application()["status"], "idle" if self.o.metrics.overview(60)["requests"] == 0 else "ok")
        self.fake_minutes("/api", count=900, e5xx=0, minutes_ago=2)
        self.assertEqual(self.o.metrics.application()["status"], "ok")
        self.fake_minutes("/api", count=100, e5xx=60, minutes_ago=3)                      # 6% server errors over the hour
        a = self.o.metrics.application(0.995)
        self.assertGreaterEqual(a["error_budget_burn"]["last_hour"], 3)
        self.assertIn(a["status"], ("burning", "burning_fast"))

    def test_OPS010_performance_summarises_distribution_slowest_routes_and_database_probe(self):
        self.fake_minutes("/slow", count=50, p_ms=3000.0, minutes_ago=5)
        self.fake_minutes("/fast", count=200, p_ms=8.0, minutes_ago=5)
        p = self.o.metrics.performance(1)
        self.assertEqual(p["slowest_routes"][0]["route"], "/slow")
        self.assertGreater(p["summary"]["p95_ms"], 1000)
        self.assertEqual(sum(h["requests"] for h in p["histogram"]), p["summary"]["requests"])
        self.assertEqual(p["database"]["dialect"], "sqlite")
        self.assertLess(p["database"]["probe_ms_median"], 50)
        self.assertLessEqual(p["summary"]["apdex"], 0.9)

    def test_OPS010_drift_compares_the_first_and_second_half_of_the_window(self):
        for h, ms in enumerate((20, 20, 400, 400)):
            self.fake_minutes("/d2", count=30, p_ms=float(ms), minutes_ago=60 * (3 - h) + 5)
        d = self.o.metrics.performance(5)["p95_drift"]
        self.assertEqual(d["verdict"], "slower")

    def test_OPS015_api_view_flags_slow_failing_and_newly_degrading_routes(self):
        self.fake_minutes("/ok", count=100, p_ms=30.0, minutes_ago=3)
        self.fake_minutes("/slow", count=40, p_ms=4000.0, minutes_ago=3)
        self.fake_minutes("/bad", count=50, e5xx=10, p_ms=30.0, minutes_ago=3)
        self.fake_minutes("/regress", count=50, p_ms=60.0, minutes_ago=100)               # the previous period
        self.fake_minutes("/regress", count=50, p_ms=900.0, minutes_ago=3)
        api = self.o.metrics.api(60)
        issues = {r["route"]: r["issues"] for r in api["routes"]}
        self.assertEqual(issues["/ok"], [])
        self.assertTrue(any(i.startswith("slow") for i in issues["/slow"]))
        self.assertTrue(any(i.startswith("failing") for i in issues["/bad"]))
        self.assertTrue(any("doubled" in i for i in issues["/regress"]))
        self.assertIn("GET /slow", api["with_issues"])
        self.assertGreater(api["unused_routes"], 100)

    def test_OPS015_routes_sort_by_requests_slowest_or_errors(self):
        self.fake_minutes("/a", count=500, p_ms=10.0)
        self.fake_minutes("/b", count=10, p_ms=2000.0)
        self.fake_minutes("/c", count=20, e5xx=5, p_ms=10.0)
        self.assertEqual(self.o.metrics.routes(10)[0]["route"], "/a")
        self.assertEqual(self.o.metrics.routes(10, sort="slowest")[0]["route"], "/b")
        self.assertEqual(self.o.metrics.routes(10, sort="errors")[0]["route"], "/c")
        self.assertEqual([r["route"] for r in self.o.metrics.routes(10, min_requests=100)], ["/a"])

    def test_OPS009_prometheus_text_has_counters_histograms_and_gauges(self):
        self.traffic(5)
        self.o.resources.sample()
        text = self.o.metrics.prometheus()
        self.assertIn('silas_http_requests_total{method="GET",route="/me",class="2xx"} 5', text)
        self.assertIn('silas_http_request_duration_ms_bucket{method="GET",route="/me",le="+Inf"} 5', text)
        self.assertIn("silas_http_inflight", text)
        self.assertIn("silas_rss_mb", text)
        buckets = [int(l.rsplit(" ", 1)[1]) for l in text.splitlines() if l.startswith('silas_http_request_duration_ms_bucket{method="GET",route="/me"')]
        self.assertEqual(buckets, sorted(buckets))                                  # cumulative buckets never decrease

    def test_OPS009_metrics_endpoint_needs_ops_read_and_survives_maintenance(self):
        self.assertEqual(self.c["student"].get("/ops/metrics")["status"], 403)
        self.h.maintenance.emergency(self.admin, message="Database repair in progress.", expected_minutes=30, reason="replication broke")
        r = self.c["admin"].get("/ops/metrics")
        self.assertEqual(r["status"], 200)
        self.assertIn(b"silas_uptime_seconds", r["raw"])

    def test_OPS009_old_minutes_are_pruned(self):
        self.fake_minutes("/old", minutes_ago=20 * 1440)
        self.fake_minutes("/new", minutes_ago=5)
        self.assertEqual(self.o.metrics.prune(14), 1)


class Resources(OpsBase):
    def test_OPS017_a_sample_records_process_and_host_facts(self):
        s = self.o.resources.sample()
        self.assertGreater(s["rss_mb"], 5)
        self.assertGreaterEqual(s["threads"], 1)
        self.assertIsNotNone(s["disk_free_gb"])
        self.assertEqual(self.o.resources.latest()["ts"], s["ts"])
        self.o.resources.sample(store=False)
        self.assertEqual(len(self.o.resources.history(1)), 1)          # store=False samples are not written

    def _series(self, name, values, step=600):
        t0 = time.time() - step * len(values)
        for i, v in enumerate(values):
            row = {"ts": t0 + i * step, "node": self.o.metrics.node, "rss_mb": 100.0, "cpu_pct": 5.0, "threads": 5, "fds": 10, "load1": 0.1, "disk_free_gb": 50.0, "db_mb": 10.0, "inflight": 0}
            row[name] = v
            self.app.db.insert("ops_resource_samples", row)

    def test_OPS017_report_forecasts_when_the_disk_will_fill(self):
        self._series("disk_free_gb", [20.0 - i * 0.2 for i in range(30)])                      # 0.2 GB per 10 minutes = 28.8 GB a day
        rep = self.o.resources.report(24)
        fc = rep["disk_forecast"]
        self.assertAlmostEqual(fc["shrinking_gb_per_day"], 28.8, delta=1.0)
        self.assertLess(fc["days_until_full"], 1)
        self.assertTrue(any("run out" in f["finding"] and f["severity"] == "high" for f in rep["findings"]))

    def test_OPS017_report_notices_steady_memory_growth_but_not_a_flat_or_noisy_line(self):
        self._series("rss_mb", [200 + i * 4.0 for i in range(40)])                              # +24 MB/hour for ~6.7 hours
        rep = self.o.resources.report(24)
        self.assertAlmostEqual(rep["memory_trend"]["growing_mb_per_hour"], 24.0, delta=2.0)
        self.assertTrue(any("memory use has grown" in f["finding"] for f in rep["findings"]))
        self.app.db.execute("DELETE FROM ops_resource_samples")
        self._series("rss_mb", [200 + (3 if i % 2 else -3) for i in range(40)])
        self.assertNotIn("memory_trend", self.o.resources.report(24))

    def test_OPS017_history_is_thinned_to_the_requested_limit_and_old_samples_pruned(self):
        self._series("rss_mb", [150.0] * 100, step=60)
        self.assertEqual(len(self.o.resources.history(6, limit=20)), 20)
        self.app.db.insert("ops_resource_samples", {"ts": time.time() - 30 * 86400, "node": self.o.metrics.node, "rss_mb": 1.0})
        self.assertEqual(self.o.resources.prune(14), 1)


class Logging(OpsBase):
    def test_OPS011_secrets_are_removed_from_log_lines_before_storage(self):
        for text, bad in (("login with password=hunter2 ok", "hunter2"), ("header Authorization: Bearer abcdefghijklmnop1234", "abcdefghijklmnop1234"), ("key sk-abcdefghijklmnopqrstuv used", "abcdefghijklmnop"),
                          ("jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk end", "eyJzdWIiOi"), ("api_key: 'my-secret-value'", "my-secret-value")):
            self.assertNotIn(bad, scrub(text), text)
        self.assertEqual(scrub("nothing secret here"), "nothing secret here")

    def test_OPS011_records_are_buffered_flushed_in_batches_and_searchable(self):
        self.log("ERROR", "payment failed for order 123 token=abc999")
        self.log("INFO", "routine message")
        self.assertEqual(self.o.logs.written, 0)
        res = self.o.logs.search(min_level="ERROR")
        self.assertEqual([e["message"] for e in res["entries"]], ["payment failed for order 123 token=[REDACTED]"])
        self.assertEqual(len(self.o.logs.search(min_level="INFO")["entries"]), 2)
        self.assertEqual(len(self.o.logs.search(q="routine", min_level="DEBUG")["entries"]), 1)
        self.assertEqual(len(self.o.logs.search(logger="silas.te", min_level="DEBUG")["entries"]), 2)
        with self.assertRaises(ValidationError):
            self.o.logs.search(min_level="LOUD")

    def test_OPS011_a_full_buffer_flushes_itself_and_an_overflow_is_counted(self):
        for i in range(205):
            self.log("WARNING", f"burst {i}")
        self.assertGreaterEqual(self.o.logs.written, 200)
        small = type(self.o.logs)(self.app, "n", buffer_size=3)
        for i in range(5):
            small._push({"ts": time.time(), "level": "INFO", "logger": "x", "message": str(i), "request_id": None, "fields": None})
        self.assertEqual(small.dropped, 2)

    def test_OPS011_a_request_id_ties_log_lines_to_one_http_request(self):
        original = self.h.dashboards.overview

        def noisy(t):
            logging.getLogger("silas.adm").warning("computing overview for tenant")
            return original(t)
        self.h.dashboards.overview = noisy
        try:
            r = self.c["admin"].call("GET", "/adm/overview", headers={"X-Request-ID": "req-find-me-1"})
        finally:
            self.h.dashboards.overview = original
        self.assertEqual(r["status"], 200)
        story = self.o.logs.request("req-find-me-1")
        self.assertTrue(story["found"])
        self.assertEqual([l["message"] for l in story["log_lines"]], ["computing overview for tenant"])
        self.assertFalse(self.o.logs.request("req-unknown")["found"])

    def test_OPS011_exceptions_are_recorded_with_type_and_scrubbed_text(self):
        try:
            raise ConnectionError("cannot reach host with password=swordfish")
        except ConnectionError:
            logging.getLogger("silas.test").exception("upstream failed")
        msg = self.o.logs.search(min_level="ERROR")["entries"][0]["message"]
        self.assertIn("ConnectionError", msg)
        self.assertNotIn("swordfish", msg)

    def test_OPS011_stats_tail_and_paging(self):
        for i in range(6):
            self.log("ERROR" if i % 2 else "INFO", f"item {i}")
        s = self.o.logs.stats(1)
        self.assertEqual(s["by_level"], {"ERROR": 3, "INFO": 3})
        self.assertEqual(s["noisiest_loggers"][0]["logger"], "silas.test")
        first = self.o.logs.search(min_level="DEBUG", limit=4)
        second = self.o.logs.search(min_level="DEBUG", limit=4, before_id=first["next_before_id"])
        self.assertEqual((first["returned"], second["returned"]), (4, 2))
        t1 = self.o.logs.tail(0)
        self.log("INFO", "newer")
        self.assertEqual([e["message"] for e in self.o.logs.tail(t1["cursor"])["entries"]], ["newer"])

    def test_OPS011_levels_can_change_at_runtime_but_only_under_silas(self):
        self.assertEqual(self.o.logs.set_level("silas.chat", "debug")["to"], "DEBUG")
        self.assertEqual(logging.getLogger("silas.chat").level, logging.DEBUG)
        for bad in ("root", "urllib3", "silas..x;drop"):
            with self.assertRaises(ValidationError):
                self.o.logs.set_level(bad, "INFO")
        with self.assertRaises(ValidationError):
            self.o.logs.set_level("silas.chat", "chatty")
        logging.getLogger("silas.chat").setLevel(logging.NOTSET)

    def test_OPS011_json_lines_export_and_formatter(self):
        self.log("ERROR", "exported line")
        lines = self.o.logs.export_jsonl().decode().strip().splitlines()
        self.assertEqual(json.loads(lines[-1])["message"], "exported line")
        rec = logging.LogRecord("silas.x", logging.ERROR, "f", 1, "hello token=zzz", None, None)
        out = json.loads(JsonFormatter().format(rec))
        self.assertEqual((out["level"], out["message"]), ("ERROR", "hello token=[REDACTED]"))

    def test_OPS011_prune_by_age_and_by_count(self):
        for i in range(10):
            self.log("INFO", f"m{i}")
        self.o.logs.flush()
        self.app.db.execute("UPDATE ops_logs SET ts=? WHERE message IN ('m0','m1')", [time.time() - 60 * 86400])
        self.assertEqual(self.o.logs.prune(30), 2)
        self.assertGreaterEqual(self.o.logs.prune(30, max_rows=5), 2)
        self.assertLessEqual(self.app.db.scalar("SELECT COUNT(*) FROM ops_logs"), 5)

    def test_OPS011_the_handler_never_logs_about_its_own_database_writes(self):
        self.log("INFO", "one line")
        self.o.logs.flush()
        before = self.app.db.scalar("SELECT COUNT(*) FROM ops_logs")
        self.o.logs.flush()
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM ops_logs"), before)


class Alerts(OpsBase):
    def alert_for(self, rule):
        return [a for a in self.o.alerts.list("open") if a["rule"] == rule]

    def test_OPS009_error_rate_opens_one_alert_and_resolves_when_it_clears(self):
        self.fake_minutes("/api", count=200, e5xx=30, minutes_ago=0)
        res = self.o.alerts.evaluate()
        self.assertIn("http_errors/all routes", res["opened"])
        a = self.alert_for("http_errors")[0]
        self.assertEqual(a["severity"], "high")
        self.assertEqual(self.o.alerts.evaluate()["opened"], [])
        self.assertEqual(self.alert_for("http_errors")[0]["occurrences"], 2)
        self.assertEqual(len(self.alert_for("http_errors")), 1)
        self.app.db.execute("DELETE FROM ops_metric_minutes")
        self.app.db.execute("UPDATE ops_alerts SET last_seen=? WHERE rule='http_errors'", [time.time() - 400])
        self.assertIn("http_errors/all routes", self.o.alerts.evaluate()["resolved"])
        self.assertEqual(self.alert_for("http_errors"), [])

    def test_OPS009_a_high_alert_notifies_security_monitor_and_administrators_once(self):
        self.fake_minutes("/api", count=200, e5xx=30, minutes_ago=0)
        self.o.alerts.evaluate()
        self.o.alerts.evaluate()
        sec = [a for a in self.app.sec.monitor.alerts(self.t) if a["kind"] == "ops_http_errors"]
        self.assertEqual(len(sec), 1)
        n = self.app.db.scalar("SELECT COUNT(*) FROM intg_notifications WHERE user_id=?", [self.admin.user_id], default=0)
        self.assertGreaterEqual(n, 1)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM intg_notifications WHERE user_id=? AND subject='Operations alert: http_errors'", [self.admin.user_id], default=0), 1)

    def test_OPS009_low_traffic_never_alerts_on_percentages(self):
        self.fake_minutes("/api", count=5, e5xx=5, minutes_ago=0)
        self.assertEqual(self.o.alerts.evaluate()["opened"], [])

    def test_OPS013_a_dead_worker_pool_and_a_stale_worker_are_reported(self):
        self.app.jobs._threads = [object(), object()]
        self.app.jobs.monitor = lambda: {"workers_alive": 0, "seconds_since_beat": {}}
        self.o.alerts.evaluate()
        self.assertEqual(self.alert_for("worker_stale")[0]["severity"], "critical")
        self.app.jobs.monitor = lambda: {"workers_alive": 2, "seconds_since_beat": {"w1": 5, "w2": 900}}
        self.o.alerts.evaluate()
        subjects = {a["subject"] for a in self.alert_for("worker_stale")}
        self.assertIn("worker w2", subjects)
        self.assertNotIn("worker w1", subjects)

    def test_OPS014_queue_depth_and_age_are_judged_separately(self):
        t = time.time()
        for i in range(230):
            self.app.db.insert("jobs", {"kind": "noop", "payload": "{}", "status": "pending", "run_at": t - 1000, "attempts": 0, "max_attempts": 3, "created_at": t - 1000})
        self.o.alerts.evaluate()
        subjects = {a["subject"] for a in self.alert_for("queue_backlog")}
        self.assertEqual(subjects, {"queue depth", "queue age"})
        self.assertEqual(next(a for a in self.alert_for("queue_backlog") if a["subject"] == "queue depth")["severity"], "warning")
        self.app.db.execute("DELETE FROM jobs WHERE kind='noop'")
        self.app.db.execute("UPDATE ops_alerts SET last_seen=? WHERE rule='queue_backlog'", [t - 400])
        self.o.alerts.evaluate()
        self.assertEqual(self.alert_for("queue_backlog"), [])

    def test_OPS013_dead_jobs_raise_an_alert_naming_the_job_kinds(self):
        for _ in range(2):
            self.app.db.insert("jobs", {"kind": "report.send", "payload": "{}", "status": "dead", "run_at": time.time(), "attempts": 5, "max_attempts": 5, "created_at": time.time(), "finished_at": time.time(), "error": "x"})
        self.o.alerts.evaluate()
        a = self.alert_for("job_failures")[0]
        self.assertEqual((a["subject"], a["detail"]["kinds"]), ("dead jobs", ["report.send"]))

    def test_OPS016_failing_models_and_slow_models_are_reported_per_model(self):
        for _ in range(12):
            self.call("student", ok=0, error="timeout")
        for _ in range(12):
            self.call("student", ok=1, latency=40000.0, model=self.emb["id"])
        self.o.alerts.evaluate()
        self.assertEqual(self.alert_for("model_failures")[0]["subject"], f"model {self.chat['id']}")
        self.assertEqual(self.alert_for("model_slow")[0]["subject"], f"model {self.emb['id']}")
        self.assertEqual(self.alert_for("model_failures")[0]["detail"]["rate"], 1.0)

    def test_OPS011_error_log_bursts_alert(self):
        for i in range(30):
            self.log("ERROR", f"failure {i}")
        self.o.alerts.evaluate()
        self.assertEqual(self.alert_for("log_errors")[0]["detail"]["count"], 30)

    def test_OPS009_late_scheduled_tasks_alert(self):
        self.app.db.execute("UPDATE scheduled_tasks SET next_run=? WHERE name='ops.flush'", [time.time() - 3600])
        self.o.alerts.evaluate()
        self.assertIn("task ops.flush", {a["subject"] for a in self.alert_for("scheduler_late")})

    def test_OPS009_acknowledge_records_who_and_rejects_resolved_alerts(self):
        self.fake_minutes("/api", count=200, e5xx=30, minutes_ago=0)
        self.o.alerts.evaluate()
        a = self.alert_for("http_errors")[0]
        self.o.alerts.acknowledge(self.admin, a["id"], "looking at it")
        self.assertEqual(self.o.alerts.list("acknowledged")[0]["acknowledged_by"], self.admin.user_id)
        self.assertFalse(next(x for x in self.o.alerts.list("open") if x["id"] == a["id"])["acknowledged_at"] is None)
        self.app.db.execute("UPDATE ops_alerts SET state='resolved' WHERE id=?", [a["id"]])
        from silas.errors import Conflict, NotFound
        with self.assertRaises(Conflict):
            self.o.alerts.acknowledge(self.admin, a["id"])
        with self.assertRaises(NotFound):
            self.o.alerts.acknowledge(self.admin, "alt_nope")

    def test_OPS009_a_broken_rule_is_reported_and_does_not_stop_the_others(self):
        self.o.alerts.register("broken", "always raises", lambda: 1 / 0)
        self.fake_minutes("/api", count=200, e5xx=30, minutes_ago=0)
        res = self.o.alerts.evaluate()
        self.assertIn("ZeroDivisionError", res["rule_errors"]["broken"])
        self.assertIn("http_errors/all routes", res["opened"])

    def test_OPS009_rules_can_be_switched_off_by_configuration(self):
        self.fake_minutes("/api", count=200, e5xx=30, minutes_ago=0)
        self.app.config.set("ops.alert_rules_disabled", ["http_errors", "error_budget_burn"], tenant_id=self.t)
        self.assertEqual(self.o.alerts.evaluate()["opened"], [])
        with self.assertRaises(ValidationError):
            self.o.alerts.list("bogus")

    def test_OPS009_thresholds_come_from_configuration(self):
        self.fake_minutes("/api", count=200, e5xx=10, minutes_ago=0)                     # 5%: high by default
        self.app.config.set("ops.alert.http_error_high", 0.2, tenant_id=self.t)
        self.app.config.set("ops.alert.http_error_warn", 0.03, tenant_id=self.t)
        self.o.alerts.evaluate()
        self.assertEqual(self.alert_for("http_errors")[0]["severity"], "warning")


if __name__ == "__main__":
    unittest.main()
