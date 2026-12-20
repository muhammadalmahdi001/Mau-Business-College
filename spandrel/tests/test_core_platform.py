"""SIL001-SIL025: platform core."""
import os
import tempfile
import threading
import time
import unittest

from silas.core.audit import AuditEngine
from silas.core.config import ConfigManager, Settings
from silas.core.db import Database, Migration, MigrationRunner
from silas.core.events import EventBus
from silas.core.exceptions import ExceptionManager
from silas.core.features import FeatureManager
from silas.core.gateway import RequestGateway, ResponseGateway, redact_obj, redact_secrets, validate_body
from silas.core.health import HealthMonitor
from silas.core.jobs import DbQueue, JobProcessor, TaskScheduler
from silas.core.lifecycle import Component, LifecycleManager, SilasApp
from silas.core.metering import UsageMeter
from silas.core.orchestration import Orchestrator, Step, Workflow
from silas.core.ratelimit import SlidingWindowLimiter, TokenBucket
from silas.core.registry import DependencyManager, ModuleDiscovery, ServiceDescriptor, ServiceRegistry
from silas.core.schema import ALL_MIGRATIONS
from silas.core.security import PERMISSIONS, Principal, PortalSSO, SecretBox, TokenService, sign_hs256
from silas.core.sessions import SessionManager
from silas.core.tenancy import TenantService, UserService, assert_same_tenant
from silas.errors import (AuthError, Conflict, FeatureDisabled, Forbidden, MaintenanceMode, NotFound, RateLimited, ValidationError)
from tests.helpers import make_app, make_user


def fresh_db():
    db = Database()
    MigrationRunner(db, ALL_MIGRATIONS).upgrade()
    return db


class DbAndMigrations(unittest.TestCase):
    def test_OPS006_migrations_up_down_checksum(self):
        db = Database()
        r = MigrationRunner(db, ALL_MIGRATIONS)
        self.assertEqual(r.upgrade(), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17])
        self.assertEqual(r.upgrade(), [])
        self.assertGreater(len(db.tables()), 30)
        self.assertEqual(r.downgrade(3), [17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4])
        self.assertNotIn("chunks", db.tables())
        r.upgrade()
        self.assertIn("chunks", db.tables())
        m = Migration(99, "x", ["T"], ["CREATE TABLE tmp_x(a INTEGER)"])
        MigrationRunner(db, ALL_MIGRATIONS + [m]).upgrade()
        m.up = ["CREATE TABLE tmp_y(a INTEGER)"]
        with self.assertRaises(Exception):
            MigrationRunner(db, ALL_MIGRATIONS + [m]).upgrade()
        with self.assertRaises(Exception):
            MigrationRunner(db, [Migration(1, "a", [], []), Migration(1, "b", [], [])])

    def test_every_migration_records_feature_codes(self):
        self.assertTrue(all(m.features for m in ALL_MIGRATIONS))

    def test_transaction_rollback_and_file_backup(self):
        db = fresh_db()
        db.insert("tenants", {"id": "t1", "name": "T", "created_at": 1})
        with self.assertRaises(RuntimeError):
            with db.transaction():
                db.insert("tenants", {"id": "t2", "name": "T", "created_at": 1})
                raise RuntimeError()
        self.assertIsNone(db.one("SELECT id FROM tenants WHERE id='t2'"))
        d = tempfile.mkdtemp()
        file_db = Database(f"sqlite:///{d}/a.db")
        MigrationRunner(file_db, ALL_MIGRATIONS).upgrade()
        file_db.insert("tenants", {"id": "x", "name": "X", "created_at": 1})
        size = file_db.backup_to(f"{d}/b.db")
        self.assertGreater(size, 0)
        self.assertEqual(Database(f"sqlite:///{d}/b.db").scalar("SELECT name FROM tenants WHERE id='x'"), "X")

    def test_threaded_inserts_on_file_db(self):
        d = tempfile.mkdtemp()
        db = Database(f"sqlite:///{d}/t.db")
        MigrationRunner(db, ALL_MIGRATIONS).upgrade()
        def work(i):
            for j in range(20):
                db.insert("usage_meter", {"metric": "m", "quantity": 1, "created_at": time.time()})
        ts = [threading.Thread(target=work, args=(i,)) for i in range(5)]
        [t.start() for t in ts]; [t.join() for t in ts]
        self.assertEqual(db.scalar("SELECT COUNT(*) FROM usage_meter"), 100)


class ConfigAudit(unittest.TestCase):
    def test_SIL003_SIL018_config_versioning_rollback_diff_export(self):
        db = fresh_db()
        c = ConfigManager(db, {"a": 1})
        self.assertEqual(c.get("a"), 1)
        c.set("a", {"x": 1, "y": 2}, actor="u1"); c.set("a", {"x": 1, "y": 3}, actor="u2", reason="tune")
        self.assertEqual(c.get("a"), {"x": 1, "y": 3})
        self.assertEqual([h["version"] for h in c.history("a")], [2, 1])
        self.assertEqual(c.diff("a", 1, 2), {"changed": {"y": [2, 3]}})
        c.rollback("a", 1, actor="u3")
        self.assertEqual(c.get("a"), {"x": 1, "y": 2})
        self.assertEqual(len(c.history("a")), 3)
        c.set("a", "tenant-override", tenant_id="t1")
        self.assertEqual(c.get("a", "t1"), "tenant-override")
        self.assertEqual(c.get("a", "t2"), {"x": 1, "y": 2})
        self.assertIn("a", c.export("*"))
        self.assertEqual(c.import_({"a": {"x": 1, "y": 2}, "b": 5}), 1)
        with self.assertRaises(ValidationError):
            c.set("bad key!", 1)
        with self.assertRaises(NotFound):
            c.rollback("a", 99)

    def test_settings_from_env_and_production_validation(self):
        s = Settings.from_env({"SILAS_WORKER_COUNT": "7", "SILAS_OLLAMA_URL": "http://o:1"})
        self.assertEqual((s.worker_count, s.ollama_url), (7, "http://o:1"))
        with self.assertRaises(ValidationError):
            Settings.from_env({"SILAS_ENVIRONMENT": "production"})
        ok = Settings.from_env({"SILAS_ENVIRONMENT": "production", "SILAS_SECRET_KEY": "k" * 40, "SILAS_FERNET_KEY": "f", "SILAS_DATABASE_URL": "postgresql://x"})
        self.assertEqual(ok.environment, "production")

    def test_SIL025_audit_chain_detects_tampering(self):
        db = fresh_db(); a = AuditEngine(db)
        for i in range(5):
            a.record("act", actor=f"u{i}", tenant_id="t", detail={"i": i})
        self.assertTrue(a.verify_chain()["ok"])
        db.execute("UPDATE audit_log SET actor='mallory' WHERE id=3")
        v = a.verify_chain()
        self.assertFalse(v["ok"]); self.assertEqual(v["broken_at"], 3)
        self.assertEqual(len(a.search(actor="u1")), 1)
        self.assertEqual(len(a.search(action="ac*")), 5)


class EventsJobsScheduler(unittest.TestCase):
    def test_SIL014_events_dispatch_wildcards_isolation_replay(self):
        db = fresh_db(); bus = EventBus(db); got = []
        bus.subscribe("chat.*", lambda e: got.append(e["topic"]), "good")
        bus.subscribe("chat.turn.*", lambda e: 1 / 0, "bad")
        bus.publish("chat.turn.completed", {"x": 1}, tenant_id="t")
        bus.publish("other.topic", {})
        self.assertEqual(got, ["chat.turn.completed"])
        self.assertEqual(bus.handler_errors[0]["handler"], "bad")
        self.assertEqual(db.scalar("SELECT status FROM events WHERE topic='chat.turn.completed'"), "failed")
        self.assertEqual(bus.unsubscribe("bad"), 1)
        self.assertEqual(bus.replay(), 1)
        self.assertEqual(db.scalar("SELECT status FROM events WHERE topic='chat.turn.completed'"), "processed")
        self.assertEqual(len(bus.recent("chat.*")), 1)

    def test_SIL013_SIL015_jobs_retry_dead_letter_and_priority(self):
        db = fresh_db(); jp = JobProcessor(DbQueue(db), base_delay=0.0)
        order, attempts = [], {"n": 0}
        jp.register("rec", lambda j: order.append(j["payload"]["n"]))
        def flaky(j):
            attempts["n"] += 1
            if attempts["n"] < 3:
                raise RuntimeError("transient")
            return {"ok": True}
        jp.register("flaky", flaky); jp.register("always_bad", lambda j: 1 / 0)
        jp.submit("rec", {"n": 2}, priority=9); jp.submit("rec", {"n": 1}, priority=1)
        jp.drain()
        self.assertEqual(order, [1, 2])
        jid = jp.submit("flaky", max_attempts=3); jp.drain()
        self.assertEqual(jp.queue.get(jid)["status"], "done"); self.assertEqual(attempts["n"], 3)
        bid = jp.submit("always_bad", max_attempts=2); jp.drain()
        self.assertEqual(jp.queue.get(bid)["status"], "dead"); self.assertIn("ZeroDivisionError", jp.queue.get(bid)["error"])
        later = jp.submit("rec", {"n": 3}, delay=3600)
        self.assertIsNone(jp.run_once())
        with self.assertRaises(NotFound):
            jp.submit("unknown_kind")
        self.assertGreaterEqual(jp.monitor()["processed"], 3)

    def test_SIL013_background_workers_process_concurrently(self):
        db = Database(f"sqlite:///{tempfile.mkdtemp()}/j.db"); MigrationRunner(db, ALL_MIGRATIONS).upgrade()
        jp = JobProcessor(DbQueue(db)); seen = set(); lock = threading.Lock()
        def h(j):
            with lock:
                seen.add(j["payload"]["i"])
        jp.register("h", h)
        for i in range(30):
            jp.submit("h", {"i": i})
        jp.start(workers=3, poll=0.01)
        deadline = time.time() + 5
        while len(seen) < 30 and time.time() < deadline:
            time.sleep(0.02)
        jp.stop()
        self.assertEqual(len(seen), 30)
        self.assertEqual(db.scalar("SELECT COUNT(*) FROM jobs WHERE status='done'"), 30)   # no double execution

    def test_stale_running_jobs_are_reclaimed(self):
        db = fresh_db(); q = DbQueue(db, stale_lock_s=0.01); jp = JobProcessor(q)
        jp.register("x", lambda j: {"ran": True})
        jid = jp.submit("x")
        q.claim("default", "crashed-worker")        # worker dies without completing
        time.sleep(0.02)
        self.assertEqual(jp.run_once()["status"], "done")

    def test_SIL016_scheduler_ticks_and_toggles(self):
        db = fresh_db(); jp = JobProcessor(DbQueue(db)); jp.register("ping", lambda j: {"pong": 1}); sch = TaskScheduler(db, jp)
        sch.schedule("p", "ping", 0.05, start_in=0)
        self.assertEqual(sch.tick(), ["p"])
        self.assertEqual(sch.tick(), [])
        time.sleep(0.06)
        self.assertEqual(sch.tick(), ["p"])
        self.assertEqual(jp.drain("scheduled"), 2)
        sch.set_enabled("p", False); time.sleep(0.06)
        self.assertEqual(sch.tick(), [])
        self.assertEqual(sch.schedule("p", "ping", 10, start_in=0), sch.list()[0]["id"])   # idempotent upsert
        with self.assertRaises(ValueError):
            sch.schedule("bad", "ping", 0)


class RegistryHealthFeatures(unittest.TestCase):
    def test_SIL004_registry_and_SIL005_discovery(self):
        db = fresh_db(); reg = ServiceRegistry(db, heartbeat_ttl_s=0.05)
        reg.register(ServiceDescriptor("svc", capabilities=["llm"], depends_on=["db"]))
        self.assertEqual(reg.get("svc")["capabilities"], ["llm"])
        reg.heartbeat("svc", "healthy")
        self.assertEqual([s["name"] for s in reg.find("llm")], ["svc"])
        time.sleep(0.06)
        self.assertTrue(reg.get("svc")["stale"]); self.assertEqual(reg.find("llm"), [])
        self.assertTrue(reg.deregister("svc"))
        with self.assertRaises(NotFound):
            reg.get("svc")
        found = {d.name for d in ModuleDiscovery().discover()}
        self.assertIn("models", found)

    def test_SIL012_dependency_order_cycles_missing_packages(self):
        dm = DependencyManager()
        for n, deps in (("c", ["b"]), ("b", ["a"]), ("a", [])):
            dm.add(ServiceDescriptor(n, depends_on=deps))
        self.assertEqual(dm.start_order(), ["a", "b", "c"])
        self.assertEqual(dm.dependents_of("a"), {"b", "c"})
        with self.assertRaises(Conflict):
            dm.add(ServiceDescriptor("a"))
        cyc = DependencyManager()
        cyc.add(ServiceDescriptor("x", depends_on=["y"])); cyc.add(ServiceDescriptor("y", depends_on=["x"]))
        with self.assertRaises(ValidationError):
            cyc.start_order()
        miss = DependencyManager(); miss.add(ServiceDescriptor("m", depends_on=["ghost"], optional_packages=["definitely_not_installed_pkg"]))
        with self.assertRaises(ValidationError):
            miss.start_order()
        self.assertEqual(miss.missing_packages(), {"m": ["definitely_not_installed_pkg"]})

    def test_SIL006_health_monitor(self):
        db = fresh_db(); hm = HealthMonitor(db)
        hm.register("ok", lambda: {"status": "healthy"}); hm.register("slow", lambda: {"status": "degraded"}); hm.register("boom", lambda: 1 / 0)
        r = hm.run_all()
        self.assertEqual(r["status"], "unhealthy")
        self.assertIn("ZeroDivisionError", r["checks"]["boom"]["error"])
        self.assertEqual(hm.uptime_ratio("ok"), 1.0); self.assertEqual(hm.uptime_ratio("boom"), 0.0)
        self.assertEqual(len(hm.history("ok")), 1)

    def test_SIL019_feature_flags_rollout_prerequisites(self):
        db = fresh_db(); fm = FeatureManager(db, {"a": True, "b": False}, {"a": ["pre"]})
        fm.defaults["pre"] = False
        self.assertFalse(fm.is_enabled("a"))            # prerequisite disabled -> dependent feature unavailable
        fm.defaults["pre"] = True
        self.assertTrue(fm.is_enabled("a")); self.assertFalse(fm.is_enabled("b"))
        fm.set("pre", False); self.assertFalse(fm.is_enabled("a"))
        fm.set("pre", True); fm.set("a", True, rollout=0.5)
        on = sum(fm.is_enabled("a", user_id=f"u{i}") for i in range(400))
        self.assertTrue(120 < on < 280, on)
        self.assertEqual(fm.is_enabled("a", user_id="u7"), fm.is_enabled("a", user_id="u7"))   # sticky per user
        fm.set("b", True, tenant_id="t1")
        self.assertTrue(fm.is_enabled("b", "t1")); self.assertFalse(fm.is_enabled("b", "t2"))
        with self.assertRaises(FeatureDisabled):
            fm.require("b", "t2")
        self.assertIn("a", fm.snapshot())

    def test_SIL020_metering_and_quotas(self):
        db = fresh_db(); cfg = ConfigManager(db); m = UsageMeter(db, cfg)
        for _ in range(3):
            m.record("chat.turns", 1, tenant_id="t", user_id="u1", dimension="web")
        m.record("chat.turns", 5, tenant_id="t", user_id="u2")
        self.assertEqual(m.total("chat.turns", tenant_id="t"), 8); self.assertEqual(m.total("chat.turns", user_id="u1"), 3)
        self.assertEqual(m.summary(tenant_id="t", group_by="user_id")[0]["k"], "u2")
        self.assertTrue(m.timeseries("chat.turns", tenant_id="t"))
        cfg.set("quota.chat.turns.user", 3, tenant_id="t")
        with self.assertRaises(RateLimited):
            m.check_quota("chat.turns", tenant_id="t", user_id="u1")
        m.check_quota("chat.turns", tenant_id="t", user_id="u3")
        with self.assertRaises(ValueError):
            m.summary(group_by="1;DROP TABLE x")

    def test_SIL022_exception_manager_dedupes_by_fingerprint(self):
        db = fresh_db(); em = ExceptionManager(db)
        def boom(n):
            raise ValueError(f"bad value {n}")
        fps = set()
        for n in (1, 2, 3):
            try:
                boom(n)
            except ValueError as e:
                fps.add(em.capture(e, {"n": n}))
        self.assertEqual(len(fps), 1)
        row = em.list()[0]; self.assertEqual(row["count"], 3)
        em.set_status(row["fingerprint"], "resolved")
        try:
            boom(9)
        except ValueError as e:
            em.capture(e)
        self.assertEqual(em.list()[0]["status"], "open")        # regression re-opens
        self.assertIn("open", em.stats())


class TenancySessions(unittest.TestCase):
    def test_SIL011_tenants_users_isolation(self):
        db = fresh_db(); ts, us = TenantService(db), UserService(db)
        ts.create("mau-business-college", "MAU"); ts.create("other-college", "Other")
        with self.assertRaises(ValidationError):
            ts.create("Bad Id!", "x")
        with self.assertRaises(Conflict):
            ts.create("other-college", "dup")
        u = us.upsert_external("mau-business-college", "S1", role="student", email="a@x.ke", display_name="A")
        u2 = us.upsert_external("mau-business-college", "S1", role="trainer")
        self.assertEqual(u["id"], u2["id"]); self.assertEqual(us.get(u["id"])["role"], "trainer")
        other = us.upsert_external("other-college", "S1", role="student")
        self.assertNotEqual(other["id"], u["id"])
        p = us.principal(u["id"])
        with self.assertRaises(Forbidden):
            assert_same_tenant(p, "other-college")
        ts.set_status("other-college", "suspended")
        with self.assertRaises(Forbidden):
            ts.assert_active("other-college")
        with self.assertRaises(ValidationError):
            us.upsert_external("mau-business-college", "S2", role="emperor")
        us.deactivate(u["id"])
        with self.assertRaises(Forbidden):
            us.principal(u["id"])
        self.assertEqual(us.set_preferences(other["id"], {"tone": "formal"}), {"tone": "formal"})

    def test_SIL009_session_ttl_sliding_expiry_cap_and_ownership(self):
        db = fresh_db(); TenantService(db).create("t1", "T"); us = UserService(db)
        a = us.principal(us.upsert_external("t1", "a", role="student")["id"]); b = us.principal(us.upsert_external("t1", "b", role="student")["id"])
        sm = SessionManager(db, ttl_s=0.2, max_active_per_user=2)
        s1 = sm.create(a, context={"k": 1}); sm.create(a); sm.create(a)
        self.assertEqual(db.scalar("SELECT COUNT(*) FROM ai_sessions WHERE user_id=? AND state='active'", [a.user_id]), 2)   # LRU eviction
        with self.assertRaises(AuthError):
            sm.get(s1["id"], a)
        s = sm.create(a); self.assertEqual(sm.update_context(s["id"], a, {"x": 2})["context"]["x"], 2)
        with self.assertRaises(NotFound):
            sm.get(s["id"], b)
        time.sleep(0.12); sm.get(s["id"], a, touch=True); time.sleep(0.12)
        sm.get(s["id"], a)                                      # sliding expiry kept it alive
        time.sleep(0.25)
        with self.assertRaises(AuthError):
            sm.get(s["id"], a)
        with self.assertRaises(ValidationError):
            sm2 = SessionManager(db, ttl_s=60); sm2.update_context(sm2.create(a)["id"], a, {"big": "x" * 40000})


class GatewayTests(unittest.TestCase):
    def setUp(self):
        self.app = make_app()
        self.gw = RequestGateway(self.app, per_user_per_min=5)
        self.p = make_user(self.app, "student")

    def test_SIL007_admission_checks(self):
        ctx = self.gw.admit(self.p, "chat.send", {"message": "hi"}, permission="chat.use", feature="chat.basic",
                            schema={"message": (str, True, {"max": 10}), "n": (int, False, {"default": 3, "min": 1, "max": 5})})
        self.assertEqual(ctx.body, {"message": "hi", "n": 3}); self.assertTrue(ctx.request_id.startswith("req_"))
        with self.assertRaises(Forbidden):
            self.gw.admit(self.p, "x", {}, permission="platform.admin")
        with self.assertRaises(ValidationError) as cm:
            self.gw.admit(self.p, "x", {"message": "x" * 11, "n": 9}, schema={"message": (str, True, {"max": 10}), "n": (int, False, {"max": 5})})
        self.assertEqual(set(cm.exception.detail["fields"]), {"message", "n"})
        with self.assertRaises(ValidationError):
            self.gw.admit(self.p, "x", {}, raw_size=10**9)
        self.app.features.set("chat.basic", False)
        with self.assertRaises(FeatureDisabled):
            self.gw.admit(self.p, "x", {}, feature="chat.basic")
        self.app.features.set("chat.basic", True)

    def test_rate_limit_and_maintenance_mode(self):
        for _ in range(5):
            self.gw.admit(self.p, "x", {})
        with self.assertRaises(RateLimited):
            self.gw.admit(self.p, "x", {})
        admin = make_user(self.app, "admin")
        self.app.maintenance.enable(actor=admin.user_id, message="Upgrading models")
        gw2 = RequestGateway(self.app)
        with self.assertRaises(MaintenanceMode) as cm:
            gw2.admit(self.p, "x", {})
        self.assertIn("Upgrading", cm.exception.message)
        gw2.admit(admin, "x", {})                                   # admins still work
        gw2.admit(self.p, "health", {}, allow_in_maintenance=True)
        self.app.maintenance.disable(actor=admin.user_id)
        gw2.admit(self.p, "x", {})

    def test_SIL024_scheduled_maintenance_window(self):
        m = self.app.maintenance
        m.enable(actor="a", starts_at=time.time() + 3600, ends_at=time.time() + 7200)
        self.assertFalse(m.active())
        m.enable(actor="a", starts_at=time.time() - 10, ends_at=time.time() + 100)
        self.assertTrue(m.active()); self.assertIn("Expected back", m.message())
        m.enable(actor="a", starts_at=time.time() - 100, ends_at=time.time() - 10)
        self.assertFalse(m.active())
        with self.assertRaises(ValidationError):
            m.enable(actor="a", starts_at=10, ends_at=5)

    def test_idempotency_and_tenant_suspension(self):
        ctx = self.gw.admit(self.p, "op", {}, idempotency_key="k1")
        calls = []
        f = lambda: (calls.append(1), {"v": len(calls)})[1]
        self.assertEqual(self.gw.idempotent(ctx, f)["v"], 1)
        self.assertTrue(self.gw.idempotent(ctx, f)["idempotent_replay"]); self.assertEqual(len(calls), 1)
        self.app.tenants.set_status(self.p.tenant_id, "suspended")
        with self.assertRaises(Forbidden):
            self.gw.admit(self.p, "x", {})
        self.app.tenants.set_status(self.p.tenant_id, "active")

    def test_SIL008_response_gateway_redacts_and_paginates(self):
        s, body = ResponseGateway.ok(None, {"api_key": "sk-abcdefghijklmnopqrstuv", "note": "token hf_abcdefghijklmnopqrstuvwxyz1234 here", "ok": 1})
        self.assertEqual(body["data"]["api_key"], "***"); self.assertIn("hf_***", body["data"]["note"])
        st, eb = ResponseGateway.error(RuntimeError("secret sk-abcdefghijklmnopqrstuv leaked"))
        self.assertEqual(st, 500); self.assertNotIn("secret", eb["error"]["message"])
        st, eb = ResponseGateway.error(NotFound("nope"))
        self.assertEqual((st, eb["error"]["code"]), (404, "not_found"))
        pg = ResponseGateway.paginate(list(range(53)), page=3, per_page=20)
        self.assertEqual((len(pg["items"]), pg["pages"], pg["total"]), (13, 3, 53))
        self.assertEqual(redact_secrets("Authorization: Bearer abcdefghijklmnop1234"), "Authorization: Bearer ***")

    def test_validate_body_types(self):
        sch = {"n": (int, True), "f": (float, False), "s": (str, False, {"choices": ["a", "b"]}), "l": (list, False, {"max_items": 2}), "flag": (bool, False)}
        self.assertEqual(validate_body({"n": 1, "f": 2, "s": "a", "flag": True}, sch)["f"], 2.0)
        for bad in ({"n": True}, {"n": "1"}, {"n": 1, "s": "z"}, {"n": 1, "l": [1, 2, 3]}, {"n": 1, "flag": "yes"}, {}):
            with self.assertRaises(ValidationError):
                validate_body(bad, sch)
        with self.assertRaises(ValidationError):
            validate_body([], sch)


class OrchestrationLifecycle(unittest.TestCase):
    def test_SIL017_orchestration_parallel_retry_timeout_compensation(self):
        order, comp = [], []
        def mk(n, ret=None, delay=0, fail=0):
            state = {"c": 0}
            def fn(ctx):
                state["c"] += 1
                if delay: time.sleep(delay)
                if state["c"] <= fail: raise RuntimeError(n)
                order.append(n); return ret or n
            return fn
        wf = Workflow("w", [Step("a", mk("a")), Step("b", mk("b", delay=0.05), ["a"]), Step("c", mk("c", delay=0.05), ["a"]),
                            Step("d", lambda ctx: ctx["results"]["b"] + ctx["results"]["c"], ["b", "c"])])
        t0 = time.perf_counter(); r = Orchestrator().run(wf); dt = time.perf_counter() - t0
        self.assertTrue(r["ok"]); self.assertEqual(r["outputs"]["d"], "bc"); self.assertLess(dt, 0.09)       # b and c ran in parallel
        r = Orchestrator().run(Workflow("r", [Step("x", mk("x", fail=2), retries=2)])); self.assertTrue(r["ok"]); self.assertEqual(r["steps"]["x"]["attempts"], 3)
        r = Orchestrator().run(Workflow("t", [Step("slow", lambda c: time.sleep(0.5), timeout_s=0.05)])); self.assertFalse(r["ok"]); self.assertIn("timeout", r["steps"]["slow"]["error"])
        wf = Workflow("saga", [Step("one", lambda c: 1, compensate=lambda c: comp.append("undo-one")), Step("two", lambda c: 2, ["one"], compensate=lambda c: comp.append("undo-two")),
                               Step("three", lambda c: 1 / 0, ["two"]), Step("four", lambda c: 4, ["three"])])
        r = Orchestrator().run(wf)
        self.assertFalse(r["ok"]); self.assertEqual(comp, ["undo-two", "undo-one"]); self.assertEqual(r["steps"]["four"]["status"], "skipped")
        opt = Orchestrator().run(Workflow("o", [Step("n", lambda c: 1 / 0, optional=True), Step("m", lambda c: 5, ["n"], optional=True)]))
        self.assertTrue(opt["ok"])
        with self.assertRaises(ValidationError):
            Workflow("cyc", [Step("a", lambda c: 1, ["b"]), Step("b", lambda c: 1, ["a"])])
        with self.assertRaises(ValidationError):
            Workflow("miss", [Step("a", lambda c: 1, ["zzz"])])

    def test_SIL001_SIL002_lifecycle_ordering_rollback_and_graceful_stop(self):
        log = []
        lm = LifecycleManager()
        lm.add(Component("db", start=lambda: log.append("start-db"), stop=lambda: log.append("stop-db")))
        lm.add(Component("api", start=lambda: log.append("start-api"), stop=lambda: log.append("stop-api"), depends_on=["db"]))
        self.assertEqual(lm.start()["state"], "running")
        lm.stop()
        self.assertEqual(log, ["start-db", "start-api", "stop-api", "stop-db"])
        log.clear()
        lm = LifecycleManager()
        lm.add(Component("db", start=lambda: log.append("start-db"), stop=lambda: log.append("stop-db")))
        lm.add(Component("bad", start=lambda: 1 / 0, depends_on=["db"]))
        with self.assertRaises(Exception):
            lm.start()
        self.assertEqual(log, ["start-db", "stop-db"]); self.assertEqual(lm.state, "failed")
        lm = LifecycleManager()
        lm.add(Component("opt", start=lambda: 1 / 0, optional=True)); lm.add(Component("ok"))
        self.assertEqual(lm.start()["state"], "degraded")

    def test_SIL023_recovery_restarts_with_budget(self):
        state = {"healthy": False, "starts": 0}
        def start():
            state["starts"] += 1
            state["healthy"] = state["starts"] >= 2
        lm = LifecycleManager(); lm.add(Component("svc", start=lambda: None, check=lambda: state["healthy"]))
        lm.components["svc"].start = start; lm.components["svc"].status = "running"
        self.assertEqual(lm.recover_cycle()[0]["action"], "restarted")        # restart #1 (still unhealthy)
        self.assertEqual(lm.recover_cycle()[0]["action"], "restarted")        # restart #2 -> healthy
        self.assertEqual(lm.recover_cycle(), [])
        always = LifecycleManager(); always.add(Component("dead", check=lambda: False)); always.components["dead"].status = "running"
        acts = [always.recover_cycle(max_restarts=2)[0]["action"] for _ in range(4)]
        self.assertEqual(acts, ["restarted", "restarted", "gave_up", "gave_up"])

    def test_full_app_boot_diagnostics_cleanup_and_registry(self):
        app = make_app()
        st = app.start()
        try:
            self.assertEqual(st["state"], "running")
            names = {s["name"] for s in app.registry.list()}
            self.assertTrue({"platform", "models", "chat", "knowledge"} <= names)
            d = app.diagnostics.run()
            self.assertIn("no model currently available - AI features will report no_model_available", d["problems"])
            self.assertEqual(d["database"]["migrations_pending"], 0)
            self.assertTrue(app.audit.verify_chain()["ok"])
            app.jobs.submit("platform.cleanup"); self.assertEqual(app.jobs.run_once()["status"], "done")
            self.assertTrue(app.scheduler.list())
        finally:
            app.stop()


class RateLimiters(unittest.TestCase):
    def test_sliding_window_and_token_bucket_with_fake_clock(self):
        now = [0.0]; clock = lambda: now[0]
        lim = SlidingWindowLimiter(3, 10, clock)
        self.assertTrue(all(lim.check("k")[0] for _ in range(3)))
        ok, retry = lim.check("k"); self.assertFalse(ok); self.assertAlmostEqual(retry, 10)
        now[0] = 10.1; self.assertTrue(lim.check("k")[0]); self.assertEqual(lim.remaining("k"), 2)
        self.assertTrue(lim.check("other")[0])
        tb = TokenBucket(10, 1, clock); self.assertTrue(tb.try_take(10)); self.assertFalse(tb.try_take(1)); self.assertAlmostEqual(tb.wait_time(5), 5)
        now[0] += 5; self.assertTrue(tb.try_take(5))


class SecurityTests(unittest.TestCase):
    def test_tokens_expiry_tamper_and_sso(self):
        ts = TokenService("s" * 32, ttl_s=60)
        p = Principal("u1", "t1", "trainer", "e@x", "N", {"extra"})
        tok = ts.issue(p); q = ts.verify(tok)
        self.assertEqual((q.user_id, q.role, q.scopes), ("u1", "trainer", {"extra"}))
        with self.assertRaises(AuthError):
            ts.verify(tok[:-2] + "xx")
        with self.assertRaises(AuthError):
            ts.verify(ts.issue(p, ttl_s=-100))
        with self.assertRaises(AuthError):
            TokenService("other-secret-0123456789").verify(tok)
        with self.assertRaises(AuthError):
            ts.verify("garbage")
        none_alg = ".".join(["eyJhbGciOiJub25lIn0", tok.split(".")[1], ""])
        with self.assertRaises(AuthError):
            ts.verify(none_alg)
        sso = PortalSSO(secret="portal-secret-123456", tenant_id="t1")
        good = sign_hs256({"iss": "mau-portal", "aud": "silas", "sub": "S9", "role": "Lecturer", "email": "l@mau.ke", "exp": time.time() + 60}, b"portal-secret-123456")
        pr = sso.authenticate(good); self.assertEqual((pr.role, PortalSSO.external_id(pr)), ("trainer", "S9"))
        for claims in ({"iss": "evil", "aud": "silas", "sub": "1", "role": "student"}, {"iss": "mau-portal", "aud": "other", "sub": "1", "role": "student"},
                       {"iss": "mau-portal", "aud": "silas", "sub": "1", "role": "janitor"}, {"iss": "mau-portal", "aud": "silas", "role": "student"}):
            with self.assertRaises((AuthError, Forbidden)):
                sso.authenticate(sign_hs256({**claims, "exp": time.time() + 60}, b"portal-secret-123456"))
        with self.assertRaises(AuthError):
            sso.authenticate(sign_hs256({"iss": "mau-portal", "aud": "silas", "sub": "1", "role": "student", "exp": time.time() - 999}, b"portal-secret-123456"))
        with self.assertRaises(AuthError):
            sso.authenticate(sign_hs256({"iss": "mau-portal", "aud": "silas", "sub": "1", "role": "student", "exp": time.time() + 60}, b"wrong-secret-xxxxxxxx"))

    def test_login_with_portal_creates_user_and_token(self):
        app = make_app(portal_sso_secret="portal-secret-123456") if False else None
        from silas.core.lifecycle import SilasApp
        import tempfile
        s = Settings(database_url="sqlite:///:memory:", secret_key="k" * 40, portal_sso_secret="portal-secret-123456", document_dir=tempfile.mkdtemp(), backup_dir=tempfile.mkdtemp())
        app = SilasApp.create(s)
        a = sign_hs256({"iss": "mau-portal", "aud": "silas", "sub": "STU-001", "role": "student", "name": "Amina", "email": "a@mau.ke", "exp": time.time() + 60}, b"portal-secret-123456")
        p, token = app.login_with_portal(a)
        self.assertEqual((p.role, p.display_name, p.via), ("student", "Amina", "portal_sso"))
        self.assertEqual(app.tokens.verify(token).user_id, p.user_id)
        p2, _ = app.login_with_portal(a); self.assertEqual(p.user_id, p2.user_id)
        self.assertTrue(app.audit.search(action="auth.portal_sso"))

    def test_secretbox_roundtrip_and_wrong_key(self):
        b = SecretBox(); c = b.encrypt("sk-secret-value")
        self.assertNotIn("secret", c); self.assertEqual(b.decrypt(c), "sk-secret-value")
        with self.assertRaises(ValidationError):
            SecretBox().decrypt(c)
        self.assertEqual(SecretBox.mask("sk-abcdefghij"), "sk-…ij"); self.assertEqual(SecretBox.mask("short"), "••••")

    def test_permission_matrix(self):
        s, a = Principal("1", "t", "student"), Principal("2", "t", "admin")
        self.assertTrue(s.can("chat.use")); self.assertFalse(s.can("knowledge.write")); self.assertTrue(a.can("models.admin"))
        self.assertFalse(Principal("3", "t", "trainer").can("knowledge.approve"))
        self.assertTrue(Principal("3", "t", "student", scopes={"knowledge.write"}).can("knowledge.write"))
        self.assertTrue(all(isinstance(v, set) for v in PERMISSIONS.values()))


if __name__ == "__main__":
    unittest.main()
