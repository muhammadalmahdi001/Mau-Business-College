"""OPS019 container deployment, OPS020 development environment, OPS021 production environment, OPS024 load testing, OPS025 deployment documentation, OPS030 production readiness - and the OPS routes."""
import json
import re
import time
import unittest

from silas.api.app import build_router
from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from silas.ops.loadtest import LoadTester, pct
from silas.ops.readiness import AREAS, chk
from tests.fixtures.stub_servers import StubServer
from tests.ops_base import OpsBase

GOOD_DOCKERFILE = """FROM python:3.12-slim-bookworm
ENV PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY silas ./silas
RUN useradd -r silas
USER silas
EXPOSE 8800
HEALTHCHECK CMD curl -f http://localhost:8800/api/v1/health/live || exit 1
CMD ["python", "-m", "silas.cli", "serve"]
"""
BAD_DOCKERFILE = """FROM python:latest
ENV API_KEY=abcd1234realvalue
ADD https://example.com/tool.tar.gz /tmp/
COPY silas ./silas
COPY requirements.txt .
RUN apt-get install -y curl
RUN curl -s https://get.example.com | sh
RUN pip install -r requirements.txt
"""


class DockerfileLint(OpsBase):
    def rules(self, text):
        return {f["rule"]: f for f in self.o.deploy.lint_dockerfile(text)["findings"]}

    def test_OPS019_a_sound_dockerfile_passes_with_only_informational_notes(self):
        res = self.o.deploy.lint_dockerfile(GOOD_DOCKERFILE)
        self.assertEqual((res["verdict"], res["counts"]["high"], res["counts"]["medium"]), ("pass", 0, 0))
        self.assertEqual(res["stages"], 1)

    def test_OPS019_a_careless_dockerfile_is_caught_rule_by_rule_with_line_numbers(self):
        r = self.rules(BAD_DOCKERFILE)
        for rule in ("pinned-base-image", "non-root-user", "healthcheck", "secret-in-image", "remote-add", "pipe-to-shell", "layer-cache", "apt-cache", "apt-recommends", "pip-cache", "start-command"):
            self.assertIn(rule, r, rule)
        self.assertEqual((r["secret-in-image"]["line"], r["remote-add"]["line"], r["layer-cache"]["line"]), (2, 3, 4))
        self.assertEqual(self.o.deploy.lint_dockerfile(BAD_DOCKERFILE)["verdict"], "fail")

    def test_OPS019_pinning_root_user_and_line_continuations_are_understood(self):
        self.assertNotIn("pinned-base-image", self.rules("FROM python:3.12\nUSER app\nCMD x"))
        self.assertIn("pinned-base-image", self.rules("FROM python\nUSER app\nCMD x"))
        self.assertIn("digest-pin", self.rules("FROM python:3.12\nUSER app\nCMD x"))
        self.assertNotIn("digest-pin", self.rules("FROM python:3.12@sha256:" + "a" * 64 + "\nUSER app\nCMD x"))
        self.assertIn("non-root-user", self.rules("FROM python:3.12\nUSER root\nCMD x"))
        split = self.rules("FROM python:3.12\nUSER app\nRUN apt-get install -y curl \\\n    && rm -rf /var/lib/apt/lists/* \\\n    --no-install-recommends\nCMD x")
        self.assertNotIn("apt-cache", split)
        self.assertNotIn("apt-recommends", split)
        self.assertNotIn("secret-in-image", self.rules("FROM python:3.12\nUSER app\nARG TOKEN=$BUILD_TOKEN\nCMD x"))

    def test_OPS019_the_real_dockerfile_of_this_project_is_linted_and_missing_files_reported(self):
        res = self.o.deploy.lint_dockerfile()
        self.assertEqual(res["source"], "deploy/Dockerfile")
        self.assertEqual(res["counts"]["high"], 0)
        from pathlib import Path
        from silas.ops.deploy import Deployment
        with self.assertRaises(NotFound):
            Deployment(self.app, Path("/nonexistent")).lint_dockerfile()


GOOD_COMPOSE = """
services:
  db:
    image: pgvector/pgvector:pg16
    restart: unless-stopped
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck: {test: [CMD, pg_isready]}
  platform:
    image: silas:1.0
    restart: unless-stopped
    command: [serve, --service, platform]
    environment: {SILAS_SECRET_KEY: "${SILAS_SECRET_KEY}"}
    healthcheck: {test: [CMD, true]}
  gateway:
    image: nginx:1.27
    restart: unless-stopped
    ports: ["8800:80"]
    healthcheck: {test: [CMD, true]}
volumes:
  pgdata: {}
"""
BAD_COMPOSE = """
services:
  db:
    image: postgres
    ports: ["5432:5432"]
    environment:
      POSTGRES_PASSWORD: hunter2
  app:
    image: silas:latest
    privileged: true
    volumes: [data:/data]
    command: serve --service chat
"""


class ComposeLint(OpsBase):
    def rules(self, text):
        return {(f["rule"], f["service"]): f for f in self.o.deploy.lint_compose(text)["findings"]}

    def test_OPS019_a_sound_compose_file_reports_only_what_it_does_not_deploy(self):
        res = self.o.deploy.lint_compose(GOOD_COMPOSE)
        self.assertEqual(res["counts"]["high"], 0)
        self.assertEqual(res["services"], ["db", "gateway", "platform"])
        self.assertEqual(res["microservices_deployed"], ["platform"])
        self.assertIn("sec", res["microservices_missing"])
        self.assertIn(("missing-services", None), self.rules(GOOD_COMPOSE))
        self.assertEqual(res["published_ports"], [("gateway", "8800:80")])

    def test_OPS019_unsafe_compose_files_are_flagged_per_service(self):
        r = self.rules(BAD_COMPOSE)
        for key in (("pinned-image", "db"), ("pinned-image", "app"), ("restart-policy", "db"), ("inline-secret", "db"), ("database-volume", "db"), ("privileged", "app"), ("undeclared-volume", "app"), ("published-ports", None)):
            self.assertIn(key, r, key)
        self.assertEqual(self.o.deploy.lint_compose(BAD_COMPOSE)["verdict"], "fail")
        self.assertEqual(self.o.deploy.lint_compose(BAD_COMPOSE)["microservices_deployed"], ["chat"])

    def test_OPS019_variable_substitution_is_not_an_inline_secret(self):
        self.assertNotIn(("inline-secret", "platform"), self.rules(GOOD_COMPOSE))

    def test_OPS019_invalid_yaml_and_wrong_shape_are_validation_errors(self):
        for bad in ("services: [unclosed", "just: a string", "services: {}\nversion: x\nfoo: [", "- a\n- b"):
            with self.assertRaises(ValidationError):
                self.o.deploy.lint_compose(bad)

    def test_OPS019_the_real_compose_file_loads_anchors_and_reveals_services_that_were_never_deployed(self):
        res = self.o.deploy.lint_compose()
        self.assertIn("db", res["services"])
        self.assertEqual(res["counts"]["high"], 0)
        self.assertTrue({"adm", "ops", "sec"} <= set(res["microservices_missing"]))


class EnvironmentLint(OpsBase):
    GOOD = {"SILAS_ENVIRONMENT": "production", "SILAS_DATABASE_URL": "postgresql://silas:pw@db:5432/silas", "SILAS_SECRET_KEY": "Zk3pQ8vLm2Xr7TnB4wYc9HdGfJ6sAe1UoIiKx5Vb0Nq", "SILAS_FERNET_KEY": "a" * 43 + "=",
            "SILAS_REDIS_URL": "redis://redis:6379/0", "HF_HUB_OFFLINE": "1", "SILAS_DOCUMENT_DIR": "/data/documents", "SILAS_BACKUP_DIR": "/backups"}

    def rules(self, env, profile="production"):
        return {f["rule"]: f for f in self.o.deploy.lint_environment(env, profile=profile)["findings"]}

    def test_OPS021_a_complete_production_environment_has_no_serious_findings(self):
        res = self.o.deploy.lint_environment(self.GOOD)
        self.assertEqual(res["counts"]["high"], 0, res["findings"])
        self.assertEqual(res["verdict"], "pass")

    def test_OPS021_every_startup_rule_is_reported_together_not_one_at_a_time(self):
        res = self.o.deploy.lint_environment({"SILAS_ENVIRONMENT": "production"})
        messages = " ".join(f["detail"] for f in res["findings"] if f["rule"] == "startup-validation")
        self.assertIn("SILAS_SECRET_KEY", messages)
        self.assertIn("FERNET", messages)
        self.assertIn("PostgreSQL", messages)
        self.assertGreaterEqual(res["counts"]["high"], 3)

    def test_OPS021_unknown_variables_get_a_did_you_mean_and_wrong_types_are_found(self):
        r = self.rules({**self.GOOD, "SILAS_SECRTE_KEY": "x", "SILAS_WORKER_COUNT": "four", "SILAS_TOKEN_TTL_S": "3600"})
        self.assertIn("SILAS_SECRET_KEY", r["unknown-variable"]["detail"])
        self.assertEqual(r["wrong-type"]["variable"], "SILAS_WORKER_COUNT")
        self.assertNotIn("SILAS_TOKEN_TTL_S", json.dumps(r))

    def test_OPS021_placeholders_weak_secrets_and_bad_locations_are_flagged(self):
        r = self.rules({**self.GOOD, "SILAS_SECRET_KEY": "CHANGE_ME_please_replace_with_something_long_enough"})
        self.assertIn("placeholder-secret", r)
        r = self.rules({**self.GOOD, "SILAS_SECRET_KEY": "a" * 40})
        self.assertIn("weak-secret", r)
        r = self.rules({**self.GOOD, "SILAS_BACKUP_DIR": "/data/documents/backups"})
        self.assertIn("backup-location", r)
        r = self.rules({**self.GOOD, "SILAS_DATABASE_URL": "postgresql://u:p@localhost/db"})
        self.assertIn("database-host", r)
        r = self.rules({k: v for k, v in self.GOOD.items() if k != "SILAS_REDIS_URL"})
        self.assertEqual(r["redis"]["severity"], "low")
        r = self.rules({**self.GOOD, "SILAS_PORTAL_BASE_URL": "https://portal.example.ac.ke"})
        self.assertIn("sso", r)
        r = self.rules({**self.GOOD, "SILAS_ENVIRONMENT": "staging"})
        self.assertIn("environment", r)

    def test_OPS020_the_development_profile_only_warns_about_production_leftovers(self):
        r = self.rules({"SILAS_ENVIRONMENT": "production"}, "development")
        self.assertIn("environment", r)
        r = self.rules({"SILAS_DATABASE_URL": "postgresql://u:p@db.college.ac.ke/prod"}, "development")
        self.assertIn("dev-database", r)
        self.assertEqual(self.o.deploy.lint_environment({"SILAS_DATABASE_URL": "sqlite:///dev.db"}, profile="development")["verdict"], "pass")
        with self.assertRaises(ValidationError):
            self.o.deploy.lint_environment({}, profile="staging")

    def test_OPS021_the_production_template_is_parsed_and_its_missing_required_keys_listed(self):
        res = self.o.deploy.lint_env_template()
        self.assertEqual(res["source"], "deploy/env.production.template")
        self.assertEqual(res["missing_required"], [])
        self.assertTrue(any(f["rule"] == "startup-validation" and "SECRET_KEY" in f["detail"] for f in res["findings"]))      # a template with empty secrets cannot start production
        small = self.o.deploy.lint_env_template("SILAS_ENVIRONMENT=production\n# comment\nexport SILAS_DATABASE_URL='postgresql://u:p@db/x'\n")
        self.assertEqual(small["missing_required"], ["SILAS_SECRET_KEY", "SILAS_FERNET_KEY"])
        self.assertEqual(self.o.deploy.parse_env("A=1\n# c\nB = 'two' # tail\nexport C=3"), {"A": "1", "B": "two", "C": "3"})

    def test_OPS021_the_live_environment_masks_secrets_and_says_what_production_would_need(self):
        live = self.o.deploy.live_environment()
        self.assertEqual(live["environment"], "development")
        self.assertRegex(live["settings"]["secret_key"], r"^\(set, \d+ chars\)$")
        self.assertNotIn(self.app.settings.secret_key, json.dumps(live))
        self.assertFalse(live["ready_for_production"])
        self.assertTrue(any("PostgreSQL" in g for g in live["would_block_production_start"]))

    def test_OPS020_profile_checklist_and_environment_comparison(self):
        prof = self.o.deploy.profile_checklist()
        self.assertTrue(any(x["expectation"] == "PostgreSQL database" and x["met"] is False for x in prof["production"]))
        self.assertTrue(any(x["met"] is None for x in prof["production"]))
        cmp = self.o.deploy.compare_env({"SILAS_ENVIRONMENT": "development", "SILAS_SECRET_KEY": "aaa", "SILAS_WORKER_COUNT": "2"}, {"SILAS_ENVIRONMENT": "production", "SILAS_SECRET_KEY": "bbb", "SILAS_WORKER_COUNT": "2", "SILAS_REDIS_URL": "redis://r"})
        by = {d["variable"]: d for d in cmp["differences"]}
        self.assertEqual(by["SILAS_SECRET_KEY"]["a"], "(hidden)")
        self.assertEqual(by["SILAS_REDIS_URL"]["only_in"], "b")
        self.assertEqual((cmp["count"], cmp["same"]), (3, 1))


class DeploymentGuide(OpsBase):
    def test_OPS025_the_guide_is_generated_from_the_live_installation(self):
        g = self.o.deploy.guide()
        for needle in ("## 3. Settings", "SILAS_DATABASE_URL", "SILAS_FERNET_KEY", "## 6. Upgrading", "## 9. Troubleshooting", "/api/v1/ops/migrations/plan", "17 migrations applied", self.app.settings.default_tenant_name):
            self.assertIn(needle, g, needle)
        self.assertNotIn(self.app.settings.secret_key, g)
        services = re.findall(r"^\| (\w+) \| .* \| `serve --service", g, re.M)
        from silas.core.service_descriptor import ALL_SERVICES
        self.assertEqual(set(services), {d.name for d in ALL_SERVICES if d.kind == "service"})
        self.assertIn("| adm |", g)
        self.assertIn("| ops |", g)

    def test_OPS025_every_setting_in_the_real_settings_class_is_documented(self):
        from silas.core.config import Settings
        from silas.ops.deploy import DESCRIPTIONS
        undocumented = [f for f in Settings.__dataclass_fields__ if f not in DESCRIPTIONS]
        self.assertEqual(undocumented, [])


class LoadTests(OpsBase):
    def test_OPS024_percentiles_and_summary_are_computed_from_samples(self):
        self.assertEqual(pct(list(range(1, 101)), 0.95), 95.0)
        self.assertIsNone(pct([], 0.5))
        samples = [(i * 0.01, "/a", 200, 10.0 + i % 10) for i in range(200)] + [(2.0 + i * 0.01, "/b", 500, 900.0) for i in range(10)]
        s = LoadTester.summarise(samples, 3.0, 5, 5, 500.0, 0.01)
        self.assertEqual((s["requests"], s["errors"]), (210, 10))
        self.assertAlmostEqual(s["error_rate"], 10 / 210, places=3)
        self.assertEqual(s["routes"][0]["route"], "/b")
        self.assertFalse(s["passed"])
        s = LoadTester.summarise(samples, 3.0, 5, 5, 15.0, 0.01)
        self.assertEqual(len(s["failures"]), 2)
        self.assertTrue(any("error rate" in f for f in s["failures"]))
        self.assertEqual(LoadTester.summarise([], 1.0, 1, 0, 100, 0.1)["failures"], ["no requests completed"])

    def test_OPS024_refusals_by_the_limiter_and_by_permissions_are_not_counted_as_good_throughput(self):
        limited = [(i * 0.01, "/me", 429 if i % 4 == 0 else 200, 5.0) for i in range(100)]
        s = LoadTester.summarise(limited, 1.0, 5, 5, 1000, 0.5)
        self.assertEqual(s["rate_limited"], 25)
        self.assertTrue(any("rate limited" in f for f in s["failures"]))
        denied = [(i * 0.01, "/adm/x", 403 if i % 2 else 200, 5.0) for i in range(100)]
        self.assertTrue(any("4xx" in f for f in LoadTester.summarise(denied, 1.0, 5, 5, 1000, 0.5)["failures"]))

    def test_OPS024_compare_flags_slower_latency_or_lower_throughput(self):
        base = {"requests": 100, "sustained_rps": 100.0, "latency_ms": {"p95": 50.0}}
        self.assertTrue(LoadTester.compare({"requests": 100, "sustained_rps": 100.0, "latency_ms": {"p95": 80.0}}, base)["regression"])
        self.assertTrue(LoadTester.compare({"requests": 100, "sustained_rps": 70.0, "latency_ms": {"p95": 50.0}}, base)["regression"])
        self.assertFalse(LoadTester.compare({"requests": 100, "sustained_rps": 95.0, "latency_ms": {"p95": 55.0}}, base)["regression"])
        self.assertIsNone(LoadTester.compare(base, {}))

    def test_OPS024_scenarios_are_validated_and_only_get_requests_are_allowed(self):
        T = self.o.loadtest
        self.assertEqual(T.validate_scenario([{"path": "/me", "weight": 2}])[0], {"path": "/me", "weight": 2.0, "auth": True})
        for bad in ([], "x", [{"path": "me"}], [{"path": "/a/../b"}], [{"path": "/x", "method": "POST"}], [{"path": "/x", "weight": 0}], [{"path": "/x", "weight": True}], [{"path": "/x"}] * 51):
            with self.assertRaises(ValidationError):
                T.validate_scenario(bad)
        self.assertEqual({s["name"] for s in T.scenarios()}, {"smoke", "read_mix", "dashboards"})
        self.assertTrue(all(x["method"] == "GET" if "method" in x else True for s in __import__("silas.ops.loadtest", fromlist=["SCENARIOS"]).SCENARIOS.values() for x in s["steps"]))

    def test_OPS024_guards_permissions_limits_unknown_scenarios_targets_and_maintenance(self):
        T = self.o.loadtest
        with self.assertRaises(Forbidden):
            T.run(self.u["staff"], scenario="smoke", users=1, duration_s=1)
        for kw in ({"users": 0}, {"users": 101}, {"duration_s": 0.5}, {"duration_s": 301}, {"ramp_s": 20, "duration_s": 5}, {"think_ms": -1}):
            with self.assertRaises(ValidationError):
                T.run(self.admin, **{"scenario": "smoke", "users": 1, "duration_s": 1, **kw})
        with self.assertRaises(NotFound):
            T.run(self.admin, scenario="nope", users=1, duration_s=1)
        with self.assertRaises(Forbidden) as cm:
            T.run(self.admin, scenario="smoke", users=1, duration_s=1, target="http://example.com", token="t")
        self.assertIn("example.com", cm.exception.message)
        with self.assertRaises(ValidationError):
            T.run(self.admin, scenario="smoke", users=1, duration_s=1, target="ftp://localhost")
        with self.assertRaises(ValidationError):
            T.run(self.admin, scenario="smoke", users=1, duration_s=1, target="http://127.0.0.1:9")                  # needs a token
        self.h.maintenance.emergency(self.admin, message="Database repair in progress.", expected_minutes=30, reason="replication broke")
        with self.assertRaises(Conflict):
            T.run(self.admin, scenario="smoke", users=1, duration_s=1)

    def test_OPS024_non_local_targets_need_an_allow_list_entry_and_a_confirmation(self):
        T = self.o.loadtest
        self.app.config.set("ops.loadtest.allowed_hosts", ["staging.college.ac.ke"], tenant_id=self.t)
        with self.assertRaises(Conflict) as cm:
            T.run(self.admin, scenario="smoke", users=1, duration_s=1, target="https://staging.college.ac.ke", token="t")
        self.assertIn("confirm=true", cm.exception.message)

    def test_OPS024_an_in_process_run_measures_real_requests_and_is_stored_and_compared(self):
        res = self.o.loadtest.run(self.admin, scenario="smoke", users=4, duration_s=2, ramp_s=0.5, think_ms=10)
        self.assertGreater(res["requests"], 20)
        self.assertEqual((res["errors"], res["passed"]), (0, True))
        self.assertGreater(res["latency_ms"]["p99"], 0)
        self.assertEqual({r["route"] for r in res["routes"]}, {"/health/live", "/health/ready", "/me"})
        self.assertIsNone(res["vs_previous"])
        self.assertEqual(res["peak_users"], 4)
        self.assertGreaterEqual(len(res["timeline"]), 2)
        again = self.o.loadtest.run(self.admin, scenario="smoke", users=4, duration_s=2, ramp_s=0, think_ms=10)
        self.assertIsNotNone(again["vs_previous"])
        hist = self.o.loadtest.history("smoke")
        self.assertEqual(len(hist), 2)
        self.assertEqual(self.o.loadtest.get(res["id"])["results"]["requests"], res["requests"])
        self.assertEqual(self.o.loadtest.latest_passing()["id"], again["id"])
        self.assertTrue(self.app.audit.search(tenant_id=self.t, action="ops.loadtest.run"))
        with self.assertRaises(NotFound):
            self.o.loadtest.get("lt_nope")

    def test_OPS024_the_rate_limiter_is_lifted_only_for_the_run_and_only_for_the_test_principal(self):
        gw = self.app.gateway
        res = self.o.loadtest.run(self.admin, scenario="smoke", users=6, duration_s=2, ramp_s=0, think_ms=0)
        self.assertEqual(res["rate_limited"], 0)                                         # far more than 120 requests a minute from one user
        self.assertGreater(res["requests"], 120)
        self.assertEqual((gw.exempt_users, gw.exempt_ips), (set(), set()))                # restored afterwards
        for _ in range(125):
            r = self.c["staff"].get("/me")
        self.assertEqual(r["status"], 429)                                               # the limiter still works for everyone else

    def test_OPS024_the_traffic_it_generates_shows_up_in_the_request_metrics(self):
        before = sum(r["requests"] for r in self.o.metrics.routes(5))
        res = self.o.loadtest.run(self.admin, scenario="smoke", users=2, duration_s=1, ramp_s=0, think_ms=10)
        after = sum(r["requests"] for r in self.o.metrics.routes(5))
        self.assertGreaterEqual(after - before, res["requests"])

    def test_OPS024_thresholds_decide_pass_or_fail_and_custom_steps_work(self):
        res = self.o.loadtest.run(self.admin, steps=[{"path": "/health/live", "auth": False}], users=2, duration_s=1, ramp_s=0, think_ms=5, p95_ms=0.0001)
        self.assertEqual(res["scenario"], "custom")
        self.assertFalse(res["passed"])
        self.assertTrue(any("95th percentile" in f for f in res["failures"]))

    def test_OPS024_a_http_target_is_driven_over_the_network_and_failures_are_counted(self):
        with StubServer() as srv:
            res = self.o.loadtest.run(self.admin, steps=[{"path": "/health/live", "auth": False}], users=2, duration_s=1, ramp_s=0, think_ms=20, target=srv.url, token="t", max_error_rate=1.0, p95_ms=5000)
        self.assertGreater(res["requests"], 5)
        self.assertEqual(res["client_errors"], res["requests"])                     # the stub answers 404: counted as refused, not as success
        down = self.o.loadtest.run(self.admin, steps=[{"path": "/x", "auth": False}], users=1, duration_s=1, ramp_s=0, think_ms=50, target="http://127.0.0.1:9", token="t")
        self.assertEqual(down["errors"], down["requests"])
        self.assertFalse(down["passed"])


class Readiness(OpsBase):
    def stub_all(self, **overrides):
        """Replaces every area with a single synthetic check so verdict rules can be tested exactly."""
        for area in AREAS:
            res = overrides.get(area, [chk(area, f"{area}.x", f"{area} ok", "pass", "fine", weight=1)])
            setattr(self.o.readiness, area, (lambda r: (lambda: r))(res))

    def test_OPS030_the_real_assessment_of_a_development_install_is_no_go_with_named_blockers(self):
        res = self.o.readiness.assess(self.admin)
        self.assertEqual(res["verdict"], "no_go")
        names = {b["check"] for b in res["blockers"]}
        self.assertIn("Running in production mode", names)
        self.assertIn("PostgreSQL is used", names)
        self.assertIn("Encryption key for stored credentials and backups is set", names)
        self.assertEqual(set(res["areas"]), set(AREAS))
        self.assertEqual(sum(res["counts"].values()), len(res["checks"]))
        self.assertTrue(res["next_actions"][0]["blocker"])
        self.assertTrue(all(c["remediation"] for c in res["checks"] if c["status"] != "pass"))
        self.assertGreater(len(res["checks"]), 40)

    def test_OPS030_no_check_in_the_real_assessment_errors_out(self):
        res = self.o.readiness.assess(self.admin, store=False)
        broken = [(c["id"], c["evidence"]) for c in res["checks"] if c["status"] == "unknown" and c["id"].endswith(".error")]
        self.assertEqual(broken, [])

    def test_OPS030_verdict_rules_blockers_override_score_and_unknown_blockers_prevent_go(self):
        self.stub_all()
        self.assertEqual((self.o.readiness.assess(self.admin, store=False)["verdict"], self.o.readiness.assess(self.admin, store=False)["score"]), ("go", 100))
        blocker = chk("database", "db.engine", "PostgreSQL is used", "fail", "sqlite", "move", weight=1, blocker=True)
        self.stub_all(database=[blocker, *[chk("database", f"d{i}", "ok", "pass", "x", weight=5) for i in range(5)]])
        res = self.o.readiness.assess(self.admin, store=False)
        self.assertGreater(res["score"], 90)
        self.assertEqual(res["verdict"], "no_go")                                           # a high score does not outvote a blocker
        unknown = chk("database", "db.engine", "PostgreSQL is used", "unknown", "could not check", "fix", blocker=True)
        self.stub_all(database=[unknown])
        self.assertEqual(self.o.readiness.assess(self.admin, store=False)["verdict"], "go_with_conditions")
        self.assertEqual(self.o.readiness.assess(self.admin, store=False)["unknown_blockers"], ["PostgreSQL is used"])
        self.stub_all(monitoring=[chk("monitoring", "m", "m", "fail", "x", "y", weight=1)] * 6)
        self.assertIn(self.o.readiness.assess(self.admin, store=False)["verdict"], ("go_with_conditions", "no_go"))

    def test_OPS030_warnings_count_half_and_unknown_counts_nothing_either_way(self):
        self.stub_all(monitoring=[chk("monitoring", "a", "a", "pass", "", weight=1), chk("monitoring", "b", "b", "warn", "", "fix", weight=1)])
        self.assertEqual(self.o.readiness.assess(self.admin, store=False)["areas"]["monitoring"]["score"], 75)
        self.stub_all(monitoring=[chk("monitoring", "a", "a", "unknown", "", "fix", weight=1)])
        res = self.o.readiness.assess(self.admin, store=False)
        self.assertIsNone(res["areas"]["monitoring"]["score"])
        self.assertEqual(res["counts"]["unknown"], 1)

    def test_OPS030_a_check_that_raises_is_reported_as_unknown_not_swallowed_or_passed(self):
        self.stub_all()
        self.o.readiness.security = lambda: 1 / 0
        res = self.o.readiness.assess(self.admin, store=False)
        c = next(c for c in res["checks"] if c["id"] == "security.error")
        self.assertEqual(c["status"], "unknown")
        self.assertIn("ZeroDivisionError", c["evidence"])

    def test_OPS030_assessments_are_stored_listed_compared_and_exported(self):
        self.stub_all()
        a = self.o.readiness.assess(self.admin)
        self.stub_all(security=[chk("security", "security.x", "security ok", "warn", "x", "fix", weight=1)])
        b = self.o.readiness.assess(self.admin)
        self.assertEqual([h["id"] for h in self.o.readiness.history()], [b["id"], a["id"]])
        cmp = self.o.readiness.compare(a["id"], b["id"])
        self.assertEqual(cmp["worse"], ["security.x"])
        self.assertLess(cmp["score_change"], 0)
        stored = self.o.readiness.get(a["id"])
        self.assertEqual(stored["score"], 100)
        md = self.o.readiness.markdown(b)
        self.assertIn("# Production readiness assessment", md)
        self.assertIn("security ok", md)
        with self.assertRaises(NotFound):
            self.o.readiness.get("rdy_nope")
        with self.assertRaises(ValidationError):
            self.o.readiness.assess(self.admin, areas=["vibes"])

    def test_OPS030_a_partial_assessment_covers_only_the_asked_areas_and_is_not_stored(self):
        res = self.o.readiness.assess(self.admin, areas=["configuration"])
        self.assertEqual(set(res["areas"]), {"configuration"})
        self.assertTrue(res["partial"])
        self.assertNotIn("id", res)
        self.assertEqual(self.o.readiness.history(), [])

    def test_OPS030_evidence_responds_to_the_actual_state_of_the_system(self):
        res = {c["id"]: c for c in self.o.readiness.assess(self.admin, store=False)["checks"]}
        self.assertEqual(res["bk.fresh"]["status"], "fail")
        self.h.backups.run(self.admin, ["database"])
        res = {c["id"]: c for c in self.o.readiness.assess(self.admin, store=False)["checks"]}
        self.assertEqual(res["bk.fresh"]["status"], "pass")
        self.assertEqual(res["bk.verified"]["status"], "pass")
        self.assertEqual(res["perf.loadtest"]["status"], "fail")
        self.o.loadtest.run(self.admin, scenario="smoke", users=2, duration_s=1, ramp_s=0, think_ms=10)
        res = {c["id"]: c for c in self.o.readiness.assess(self.admin, store=False)["checks"]}
        self.assertEqual(res["perf.loadtest"]["status"], "pass")
        self.app.config.set("ops.required_modules", ["ADM"], tenant_id=self.t)
        res = {c["id"]: c for c in self.o.readiness.assess(self.admin, store=False)["checks"]}
        self.assertEqual(res["reg.gate"]["status"], "fail")                                  # ADM features still need their screens
        self.assertIn("ADM", res["reg.gate"]["evidence"])

    def test_OPS030_critical_alerts_and_unhealthy_services_block(self):
        self.fake_minutes("/api", count=900, e5xx=0, minutes_ago=2)
        self.fake_minutes("/api", count=100, e5xx=80, minutes_ago=0)
        self.o.alerts.evaluate()
        res = {c["id"]: c for c in self.o.readiness.assess(self.admin, store=False)["checks"]}
        self.assertEqual(res["mon.alerts"]["status"], "fail")
        self.assertTrue(res["mon.alerts"]["blocker"])


class Surface(OpsBase):
    ROUTES = [r for r in build_router().table() if r["path"].startswith("/ops/")]

    def test_every_ops_feature_with_a_route_is_covered_and_no_route_is_public(self):
        cited = {c for r in self.ROUTES for c in (r.get("codes") or [])}
        self.assertEqual({"OPS002", "OPS004", "OPS005", "OPS006", "OPS008", "OPS009", "OPS010", "OPS011", "OPS013", "OPS014", "OPS015", "OPS016", "OPS017", "OPS018", "OPS019", "OPS020", "OPS021", "OPS024", "OPS025", "OPS026", "OPS030"} - cited, set())
        for r in self.ROUTES:
            self.assertTrue(r["auth"], r)
            self.assertIn(r["permission"], ("ops.read", "ops.admin"), r)
            self.assertTrue(r["feature"].startswith("ops."), r)
        for r in self.ROUTES:
            if r["method"] in ("PUT", "DELETE", "PATCH") or (r["method"] == "POST" and not r["path"].startswith(("/ops/deployment", "/ops/readiness", "/ops/scaling/capacity"))):
                self.assertEqual(r["permission"], "ops.admin", f"state-changing route open to staff: {r}")

    def test_unauthenticated_and_underprivileged_requests_are_refused_and_admins_never_see_a_server_error_on_reads(self):
        from tests.test_api import Client
        anon = Client(self.wsgi)
        for r in self.ROUTES:
            self.assertEqual(anon.call(r["method"], re.sub(r"<\w+>", "x", r["path"]), {} if r["method"] != "GET" else None)["status"], 401, r)
        for role in ("student", "trainer"):
            for r in self.ROUTES:
                self.assertEqual(self.c[role].call(r["method"], re.sub(r"<\w+>", "x", r["path"]), {} if r["method"] != "GET" else None)["status"], 403, (role, r))
        for r in self.ROUTES:
            path = re.sub(r"<\w+>", "x", r["path"])
            body = {} if r["method"] != "GET" else None
            if r["permission"] == "ops.admin":
                self.assertEqual(self.c["staff"].call(r["method"], path, body)["status"], 403, r)
            if r["method"] == "GET":
                self.assertNotEqual(self.c["admin"].call("GET", path)["status"], 500, r)
                if r["permission"] == "ops.read":
                    self.assertNotIn(self.c["staff"].call("GET", path)["status"], (401, 403, 500), r)

    def test_OPS009_OPS010_OPS015_OPS017_monitoring_over_http(self):
        self.traffic(8)
        a = self.c["staff"]
        self.assertIn("status", self.ok(a.get("/ops/overview")))
        self.assertGreaterEqual(self.ok(a.get("/ops/performance", query="hours=1"))["summary"]["requests"], 8)
        self.assertTrue(self.ok(a.get("/ops/api", query="minutes=30"))["routes"])
        self.assertTrue(self.ok(a.get("/ops/api/routes", query="sort=slowest"))["routes"])
        self.assertIn("now", self.ok(a.get("/ops/resources")))
        self.assertEqual(self.c["staff"].post("/ops/resources/sample", {})["status"], 403)
        self.assertIn("rss_mb", self.ok(self.c["admin"].post("/ops/resources/sample", {})))
        self.assertIn("samples", self.ok(a.get("/ops/resources/history")))

    def test_OPS011_logs_over_http_with_level_control_and_export(self):
        self.log("ERROR", "visible over http")
        a = self.c["staff"]
        self.assertEqual(self.ok(a.get("/ops/logs", query="level=ERROR&q=visible"))["returned"], 1)
        self.assertEqual(a.get("/ops/logs", query="level=LOUD")["status"], 422)
        self.assertIn("by_level", self.ok(a.get("/ops/logs/stats")))
        self.assertIn("cursor", self.ok(a.get("/ops/logs/tail")))
        self.assertEqual(a.put("/ops/logs/levels", {"logger": "silas.chat", "level": "DEBUG"})["status"], 403)
        self.assertEqual(self.ok(self.c["admin"].put("/ops/logs/levels", {"logger": "silas.chat", "level": "DEBUG"}))["to"], "DEBUG")
        self.assertEqual(self.c["admin"].put("/ops/logs/levels", {"logger": "root", "level": "DEBUG"})["status"], 422)
        logging_level = __import__("logging").getLogger("silas.chat")
        logging_level.setLevel(0)
        export = self.c["admin"].get("/ops/logs/export")
        self.assertEqual(export["status"], 200)
        self.assertIn(b"visible over http", export["raw"])
        self.assertEqual(a.get("/ops/logs/export")["status"], 403)

    def test_alerts_scaling_dependencies_and_migrations_over_http(self):
        a, adm = self.c["staff"], self.c["admin"]
        self.assertIn("rules", self.ok(a.get("/ops/alerts/summary")))
        self.fake_minutes("/api", count=200, e5xx=40, minutes_ago=0)
        res = self.ok(adm.post("/ops/alerts/evaluate", {}))
        self.assertIn("http_errors/all routes", res["opened"])
        aid = self.ok(a.get("/ops/alerts"))["alerts"][0]["id"]
        self.assertEqual(self.ok(adm.post(f"/ops/alerts/{aid}/acknowledge", {"note": "on it"}))["acknowledged_by"], self.admin.user_id)
        self.assertIn("nodes", self.ok(a.get("/ops/scaling/nodes")))
        self.assertFalse(self.ok(a.get("/ops/scaling/state"))["safe_to_scale_out"])
        self.assertEqual(self.ok(a.post("/ops/scaling/capacity", {"target_rps": 100, "per_node_rps": 50}))["nodes_needed"], 3)
        self.assertEqual(a.post("/ops/scaling/capacity", {"target_rps": 100})["status"], 409)
        self.assertEqual(self.ok(a.get("/ops/migrations"))["state"], "current")
        self.assertEqual(self.ok(a.get("/ops/migrations/plan", query="direction=down&target=16"))["migrations"], 1)
        self.assertTrue(self.ok(adm.post("/ops/migrations/rehearse", {"direction": "down", "target": 16}))["ok"])
        self.assertEqual(adm.post("/ops/migrations/rollback", {"target": 16, "confirm": "wrong"})["status"] in (409, 200), True)
        self.assertEqual(self.ok(a.get("/ops/dependencies/manifests"))["missing_manifest_files"], [])
        self.assertIn("verdict", self.ok(a.get("/ops/dependencies/health", query="import_check=0")))
        self.assertEqual(a.get("/ops/dependencies/tree/bad%20name")["status"] in (404, 422), True)

    def test_recovery_deployment_loadtest_and_readiness_over_http(self):
        a, adm = self.c["staff"], self.c["admin"]
        self.ok(adm.post("/adm/backups/run", {"kinds": ["database"]}))
        bid = self.app.db.scalar("SELECT id FROM sec_backups LIMIT 1")
        staged = self.ok(adm.post("/ops/recovery/stage", {"backup_id": bid}))
        self.assertTrue(staged["ok"])
        self.assertEqual(len(self.ok(a.get("/ops/recovery/staging"))["files"]), 1)
        self.assertEqual(a.post("/ops/recovery/stage", {"backup_id": bid})["status"], 403)
        self.assertEqual(len(self.ok(a.get("/ops/dr/scenarios"))["scenarios"]), 8)
        self.assertEqual(self.ok(a.get("/ops/dr/scenarios/disk_full"))["rto_hours"], 2)
        plan = a.get("/ops/dr/plan")
        self.assertIn(b"# Disaster recovery plan", plan["raw"])
        d = self.ok(adm.post("/ops/dr/drills", {"scenario": "disk_full"}))
        self.assertEqual(adm.post(f"/ops/dr/drills/{d['id']}/steps/2", {})["status"], 409)
        self.assertEqual(self.ok(adm.post(f"/ops/dr/drills/{d['id']}/steps/1", {"note": "ok"}))["remaining"], 3)
        self.assertEqual(adm.post(f"/ops/dr/drills/{d['id']}/finish", {"outcome": "passed"})["status"], 409)
        self.assertEqual(self.ok(adm.post(f"/ops/dr/drills/{d['id']}/finish", {"outcome": "abandoned"}))["outcome"], "abandoned")
        self.assertEqual(a.post("/ops/deployment/dockerfile", {"text": BAD_DOCKERFILE})["json"]["data"]["verdict"], "fail")
        self.assertEqual(self.ok(a.post("/ops/deployment/compose", {"text": GOOD_COMPOSE}))["counts"]["high"], 0)
        self.assertEqual(a.post("/ops/deployment/compose", {"text": "- not a mapping"})["status"], 422)
        self.assertEqual(self.ok(a.post("/ops/deployment/environment", {"env": {"SILAS_ENVIRONMENT": "production"}}))["verdict"], "fail")
        self.assertEqual(a.post("/ops/deployment/environment", {"env": {"SILAS_X": ["list"]}})["status"], 422)
        self.assertFalse(self.ok(a.get("/ops/deployment/live"))["ready_for_production"])
        self.assertIn(b"## 9. Troubleshooting", a.get("/ops/deployment/guide")["raw"])
        self.assertEqual(self.ok(a.post("/ops/deployment/compare", {"a": {"A": "1"}, "b": {"A": "2"}}))["count"], 1)
        self.assertEqual(self.c["staff"].post("/ops/loadtests", {"scenario": "smoke"})["status"], 403)
        lt = self.ok(adm.post("/ops/loadtests", {"scenario": "smoke", "users": 2, "duration_s": 1, "ramp_s": 0, "think_ms": 10}))
        self.assertTrue(lt["passed"])
        self.assertEqual(self.ok(a.get(f"/ops/loadtests/{lt['id']}"))["results"]["requests"], lt["requests"])
        self.assertEqual(len(self.ok(a.get("/ops/loadtests"))["tests"]), 1)
        self.assertEqual(adm.post("/ops/loadtests", {"scenario": "smoke", "users": 1000})["status"], 422)
        rd = self.ok(a.post("/ops/readiness", {}))
        self.assertEqual(rd["verdict"], "no_go")
        md = a.get(f"/ops/readiness/{rd['id']}/download")
        self.assertIn(b"Production readiness assessment", md["raw"])
        self.assertEqual(len(self.ok(a.get("/ops/readiness/history"))["assessments"]), 1)
        self.assertEqual(a.post("/ops/readiness", {"areas": ["bogus"]})["status"], 422)

    def test_drain_stays_available_during_maintenance_while_other_pages_close_to_non_administrators(self):
        self.h.maintenance.emergency(self.admin, message="Database repair in progress.", expected_minutes=30, reason="replication broke")
        self.assertEqual(self.ok(self.c["admin"].post("/ops/scaling/drain", {"on": True}))["draining"], True)
        self.assertEqual(self.c["staff"].get("/ops/scaling/nodes")["status"], 503)            # ordinary pages are closed to non-administrators during maintenance
        self.assertEqual(self.c["admin"].get("/ops/scaling/nodes")["status"], 200)
        self.ok(self.c["admin"].post("/ops/scaling/drain", {"on": False}))


class Platform(OpsBase):
    def test_ops_jobs_are_registered_scheduled_and_run_cleanly(self):
        for name in ("ops.flush", "ops.heartbeat", "ops.alerts", "ops.housekeeping"):
            self.assertIn(name, self.app.jobs.handlers)
            self.assertTrue(self.app.db.one("SELECT 1 FROM scheduled_tasks WHERE name=?", [name]), name)
            self.assertIsInstance(self.app.jobs.handlers[name](type("J", (), {"payload": {}})()), dict)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM ops_nodes", default=0), 1)
        self.assertTrue(self.o.scaling.is_leader())

    def test_ops_health_check_turns_degraded_on_a_critical_alert(self):
        self.assertEqual(self.app.health.run_all()["checks"]["ops"]["status"], "healthy")
        self.app.db.insert("ops_alerts", {"id": "alt_c", "rule": "x", "severity": "critical", "subject": "s", "state": "open", "first_seen": time.time(), "last_seen": time.time()})
        self.assertEqual(self.app.health.run_all()["checks"]["ops"]["status"], "degraded")

    def test_ops_privacy_provider_keeps_operational_records_and_lists_them_for_the_person(self):
        import io
        import zipfile
        self.o.migrate.history()
        self.app.db.insert("ops_migration_runs", {"id": "mig_x", "action": "upgrade", "from_version": 16, "to_version": 17, "status": "ok", "actor": self.u["staff"].user_id, "started_at": time.time()})
        z = zipfile.ZipFile(io.BytesIO(self.app.privacy.export(self.u["staff"], ["ops"])))
        data = json.loads(z.read("ops/operations_actions_i_took.json"))
        self.assertEqual(data["count"], 1)
        plan = self.app.privacy.plan(self.u["staff"], ["ops"])
        self.assertEqual({a["dataset"]: a["action"] for a in plan["actions"]}["operations_actions_i_took"], "keep")

    def test_the_gateway_hook_adds_request_ids_and_records_metrics_even_when_a_handler_fails(self):
        r = self.c["admin"].get("/me")
        self.assertIn("X-Request-ID", r["headers"])
        saved = self.h.dashboards.overview
        self.h.dashboards.overview = lambda t: (_ for _ in ()).throw(RuntimeError("boom"))
        try:
            r = self.c["admin"].get("/adm/overview")
        finally:
            self.h.dashboards.overview = saved
        self.assertEqual(r["status"], 500)
        self.assertIn("X-Request-ID", r["headers"])
        self.assertEqual(self.o.metrics.inflight, 0)

    def test_the_ops_module_is_a_registered_service_with_switches(self):
        mods = {m["name"]: m for m in self.h.modules.modules(self.t)}
        self.assertIn("ops", mods)
        self.assertGreaterEqual(mods["ops"]["switches"], 10)
        self.h.modules.deactivate(self.admin, "ops.loadtest", reason="no load tests during the exam week")
        self.assertEqual(self.c["admin"].get("/ops/loadtests/scenarios")["status"], 503)


if __name__ == "__main__":
    unittest.main()
