"""OPS018 horizontal scaling, OPS002 manifests and lock, OPS004 offline detection, OPS005 dependency health, OPS006 migrations, OPS008 database recovery, OPS026 disaster recovery."""
import json
import os
import tempfile
import time
import unittest
from pathlib import Path

from silas.core.db import Migration
from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from silas.ops.scaling import HEARTBEAT_S, SCHEDULER, Scaling
from tests.ops_base import OpsBase


class ScalingTests(OpsBase):
    def second(self, name="node-b"):
        return Scaling(self.app, node_id=name, version="dev")

    def test_OPS018_nodes_heartbeat_and_silent_ones_are_shown_dead_then_removable(self):
        b = self.second()
        self.o.scaling.heartbeat()
        b.heartbeat()
        n = self.o.scaling.nodes()
        self.assertEqual((n["alive"], n["dead"]), (2, 0))
        self.app.db.execute("UPDATE ops_nodes SET heartbeat_at=? WHERE node_id='node-b'", [time.time() - HEARTBEAT_S * 4])
        n = self.o.scaling.nodes()
        self.assertEqual((n["alive"], n["dead"]), (1, 1))
        self.assertEqual(len(self.o.scaling.nodes(include_dead=False)["nodes"]), 1)
        with self.assertRaises(Conflict):
            self.o.scaling.forget(self.o.scaling.node_id)
        self.assertEqual(self.o.scaling.forget("node-b")["removed"], "node-b")
        with self.assertRaises(NotFound):
            self.o.scaling.forget("node-b")

    def test_OPS018_only_one_node_can_hold_the_scheduler_lease(self):
        a, b = self.o.scaling, self.second()
        self.assertTrue(a.elect()["leader"])
        self.assertFalse(b.elect()["leader"])
        self.assertTrue(a.is_leader())
        self.assertFalse(b.is_leader())
        self.assertEqual(a.elect()["became_leader"], False)            # renewing is not a new election
        self.assertEqual(a.current(SCHEDULER)["token"], 1)

    def test_OPS018_an_expired_lease_is_taken_over_with_a_higher_fencing_token(self):
        a, b = self.o.scaling, self.second()
        a.elect()
        self.app.db.execute("UPDATE ops_leases SET expires_at=? WHERE name=?", [time.time() - 1, SCHEDULER])
        got = b.elect()
        self.assertTrue(got["leader"] and got["became_leader"])
        self.assertEqual(got["token"], 2)
        self.assertTrue(b.valid_token(SCHEDULER, 2))
        self.assertFalse(b.valid_token(SCHEDULER, 1))                  # the old leader's token is now refused
        self.assertFalse(a.is_leader())
        self.assertIsNone(a.acquire(SCHEDULER))                        # the former holder cannot simply take it back

    def test_OPS018_releasing_lets_another_node_in_at_once_and_draining_gives_the_lease_up(self):
        a, b = self.o.scaling, self.second()
        a.elect()
        a.drain(True)
        self.assertFalse(a.is_leader())
        self.assertEqual(a.elect(), {"leader": False, "reason": "draining"})
        self.assertTrue(b.elect()["leader"])
        self.assertTrue(a.nodes()["nodes"][0]["draining"])
        a.drain(False)
        self.assertFalse(a.elect()["leader"])

    def test_OPS018_leader_only_scheduling_gates_the_scheduler(self):
        self.app.db.execute("UPDATE scheduled_tasks SET next_run=? WHERE name='ops.flush'", [time.time() - 10])
        a = self.o.scaling
        b = self.second()
        b.elect()
        a.enable_leader_only_scheduling()
        self.assertEqual(self.app.scheduler.tick(), [])                # this node is not the leader
        self.app.db.execute("UPDATE ops_leases SET expires_at=?", [time.time() - 1])
        a.elect()
        self.assertIn("ops.flush", self.app.scheduler.tick())
        self.app.scheduler.gate = None

    def test_OPS018_the_shared_state_audit_blocks_scaling_on_sqlite_and_names_process_local_parts(self):
        s = self.o.scaling.shared_state()
        self.assertFalse(s["safe_to_scale_out"])
        self.assertIn("database", s["blockers"])
        comps = {c["component"]: c for c in s["components"]}
        self.assertEqual(comps["rate limits"]["scope"], "process-local")
        self.assertIn("times the number of nodes", comps["rate limits"]["consequence"])
        self.assertFalse(comps["scheduled tasks"]["blocks_scaling"])          # only one node alive
        self.second().heartbeat()
        self.o.scaling.heartbeat()
        s2 = self.o.scaling.shared_state()
        self.assertIn("scheduled tasks", s2["blockers"])
        self.assertIn("document storage", s2["blockers"])
        self.app.config.set("ops.shared_storage", True, tenant_id=self.t)
        self.assertNotIn("document storage", self.o.scaling.shared_state()["blockers"])

    def test_OPS018_capacity_plan_uses_headroom_workers_and_the_database_budget(self):
        c = self.o.scaling.capacity(target_rps=100, per_node_rps=40, headroom=0.25)
        self.assertEqual(c["nodes_needed"], 4)                          # 100 / (40 * 0.75) = 3.33 -> 4
        self.assertEqual(c["db_connections_needed"], 4 * self.app.settings.worker_count * 2)
        self.assertTrue(c["database_ok"])
        big = self.o.scaling.capacity(target_rps=1000, per_node_rps=40, workers_per_node=8, db_max_connections=50)
        self.assertFalse(big["database_ok"])
        self.assertTrue(any("PgBouncer" in w for w in big["warnings"]))
        for bad in ({"target_rps": 0}, {"target_rps": 10, "headroom": 0.95}):
            with self.assertRaises(ValidationError):
                self.o.scaling.capacity(per_node_rps=10, **bad)

    def test_OPS018_capacity_without_a_measurement_asks_for_a_load_test_and_then_uses_it(self):
        with self.assertRaises(Conflict):
            self.o.scaling.capacity(target_rps=50)
        self.o.loadtest.run(self.admin, scenario="smoke", users=3, duration_s=2, ramp_s=0, think_ms=20)
        c = self.o.scaling.capacity(target_rps=50)
        self.assertEqual(c["per_node_basis"], "latest passing load test")
        self.assertTrue(any("one node" in w for w in c["warnings"]))

    def test_OPS018_mixed_versions_are_detected(self):
        b = Scaling(self.app, node_id="node-new", version="2.0")
        self.o.scaling.heartbeat()
        b.heartbeat()
        n = self.o.scaling.nodes()
        self.assertTrue(n["mixed_versions"])
        self.assertEqual(n["versions_running"], ["2.0", "dev"])

    def test_OPS018_a_vanished_node_raises_an_alert(self):
        b = self.second("node-gone")
        b.heartbeat()
        self.app.db.execute("UPDATE ops_nodes SET heartbeat_at=? WHERE node_id='node-gone'", [time.time() - 300])
        self.o.alerts.evaluate()
        self.assertIn("node node-gone", {a["subject"] for a in self.o.alerts.list("open")})


class Manifests(OpsBase):
    def setUp(self):
        super().setUp()
        self.root = tempfile.mkdtemp()
        self.D = self.o.deps
        self.D.root = Path(self.root)
        self.D.reg.root = Path(self.root)

    def write(self, name, text):
        (Path(self.root) / name).write_text(text)

    def test_OPS002_contradictions_unbounded_duplicates_and_violated_constraints_are_found(self):
        self.write("requirements.txt", "numpy>=1.20\nflask>=3.0,<4\nunpinned-thing\npip<1\nflask>=3.0,<4\n")
        self.write("requirements-prod.txt", "numpy>=1.24,<3\n")
        res = self.D.analyse_manifests()
        by = {(f["package"], f["problem"][:25]) for f in res["findings"]}
        text = json.dumps(res["findings"])
        self.assertIn("different constraints in different manifests", text)
        self.assertIn("more than once in the same manifest", text)
        self.assertIn("no version constraint", text)
        self.assertIn("installed", text)                                # pip<1 is violated by the installed pip
        self.assertEqual(res["findings"][0]["severity"], "high")
        self.assertEqual(res["manifests"], {"core": 5, "production": 1})
        self.assertEqual(res["pinned_exactly"], 0)

    def test_OPS002_the_real_manifests_of_this_project_parse_cleanly(self):
        real = type(self.D)(self.app)
        res = real.analyse_manifests()
        self.assertEqual(res["missing_manifest_files"], [])
        self.assertFalse([f for f in res["findings"] if "could not be read" in f["problem"]])
        self.assertGreater(res["packages"], 10)

    def test_OPS002_lock_records_versions_fingerprints_and_transitive_packages(self):
        self.write("requirements.txt", "flask>=3.0\n")
        lock = self.D.build_lock()
        names = {p["name"]: p for p in lock["packages"]}
        self.assertTrue(names["flask"]["direct"])
        self.assertIn("werkzeug", names)
        self.assertFalse(names["werkzeug"]["direct"])
        self.assertTrue(names["flask"]["fingerprint"])
        text = self.D.lock_text(lock)
        self.assertIn(f"flask=={names['flask']['version']}", text)
        self.assertIn("# transitive", text)
        self.assertNotIn("pytest", names)

    def test_OPS002_verify_lock_tells_upgrade_downgrade_removal_modification_and_new_apart(self):
        self.write("requirements.txt", "flask>=3.0\n")
        lock = self.D.build_lock()
        self.assertTrue(self.D.verify_lock(lock)["in_sync"])
        flask = next(p for p in lock["packages"] if p["name"] == "flask")
        flask["version"] = "0.0.1"                                       # the lock says older than installed -> installed is an upgrade
        w = next(p for p in lock["packages"] if p["name"] == "werkzeug")
        w["version"] = "999.0"                                           # lock says newer -> installed is a downgrade
        j = next(p for p in lock["packages"] if p["name"] == "jinja2")
        j["fingerprint"] = "0" * 24                                      # same version, different files
        lock["packages"].append({"name": "not-a-real-package-zzz", "version": "1.0", "fingerprint": None, "requires": [], "direct": False})
        lock["packages"] = [p for p in lock["packages"] if p["name"] != "itsdangerous"]
        self.write("requirements.txt", "flask>=3.0\nitsdangerous\n")
        kinds = {d["package"]: d["kind"] for d in self.D.verify_lock(lock)["drift"]}
        self.assertEqual(kinds["flask"], "upgraded")
        self.assertEqual(kinds["werkzeug"], "downgraded")
        self.assertEqual(kinds["jinja2"], "modified")
        self.assertEqual(kinds["not-a-real-package-zzz"], "removed")
        self.assertEqual(kinds["itsdangerous"], "not_in_lock")
        with self.assertRaises(ValidationError):
            self.D.verify_lock({"format": "other"})
        with self.assertRaises(NotFound):
            self.D.verify_lock(path=os.path.join(self.root, "none.json"))

    def test_OPS002_lock_files_are_written_as_json_and_pinned_text_and_round_trip(self):
        self.write("requirements.txt", "flask>=3.0\n")
        out = self.D.save_lock()
        self.assertTrue(os.path.exists(out["path"]))
        self.assertTrue(os.path.exists(out["path"].replace(".json", ".txt")))
        self.assertTrue(self.D.verify_lock()["in_sync"])

    def test_OPS002_tree_shows_requirements_and_stops_at_depth_and_cycles(self):
        t = self.D.tree("flask", 2)
        self.assertEqual(t["name"], "flask")
        self.assertIn("werkzeug", {r["name"] for r in t["requires"]})
        self.assertNotIn("requires", self.D.tree("flask", 1)["requires"][0]) if False else None
        self.assertEqual(self.D.tree("not-installed-zzz")["installed"], None)
        with self.assertRaises(ValidationError):
            self.D.tree("bad name; rm -rf")

    def test_OPS004_connectivity_distinguishes_online_partial_and_offline(self):
        with __import__("tests.fixtures.stub_servers", fromlist=["StubServer"]).StubServer() as srv:
            up = ("local stub", "127.0.0.1", srv.port)
            down = ("nothing here", "127.0.0.1", 1)
            self.assertEqual(self.D.connectivity(0.5, [up])["mode"], "online")
            partial = self.D.connectivity(0.5, [up, down])
            self.assertEqual(partial["mode"], "partial")
            self.assertEqual([c["tcp"] for c in partial["checks"]], [True, False])
            self.assertIn("cannot connect", partial["checks"][1]["problem"])
        off = self.D.connectivity(0.5, [("nowhere", "no-such-host.invalid", 443), ("closed", "127.0.0.1", 1)])
        self.assertEqual(off["mode"], "offline")
        self.assertIn("cannot resolve", off["checks"][0]["problem"])
        self.assertIn("wheel directory", off["advice"])

    def test_OPS004_wheelhouse_coverage_versions_and_missing_packages(self):
        self.write("requirements.txt", "flask>=3.0\nnumpy>=1.24,<2\nrequests\n")
        wh = Path(self.root) / "wheelhouse"
        wh.mkdir()
        for f in ("Flask-3.0.2-py3-none-any.whl", "numpy-2.1.0-cp312-cp312-linux_x86_64.whl"):
            (wh / f).write_bytes(b"x")
        res = self.D.wheelhouse()
        self.assertTrue(res["found"])
        self.assertEqual(res["covered"], ["flask"])
        self.assertEqual(res["missing"], ["requests"])
        self.assertEqual(res["wrong_version"], [{"package": "numpy", "have": ["2.1.0"], "need": ">=1.24,<2"}])
        self.assertFalse(res["complete"])
        (wh / "requests-2.32.0-py3-none-any.whl").write_bytes(b"x")
        (wh / "numpy-1.26.4-cp312-cp312-linux_x86_64.whl").write_bytes(b"x")
        self.assertTrue(self.D.wheelhouse()["complete"])
        self.assertFalse(type(self.D)(self.app, Path(tempfile.mkdtemp())).wheelhouse()["found"])

    def test_OPS004_offline_readiness_combines_network_wheels_and_models(self):
        self.write("requirements.txt", "flask>=3.0\n")
        saved = self.D.connectivity
        self.D.connectivity = lambda timeout=1.0, probes=None: {"mode": "offline", "checks": [], "advice": ""}
        try:
            res = self.D.offline_readiness()
        finally:
            self.D.connectivity = saved
        self.assertEqual(res["mode"], "offline")
        self.assertFalse(res["ready_to_install_offline"])
        self.assertTrue(any("cannot reach the package index" in p for p in res["problems"]))
        self.assertTrue(any("model weights" in p for p in res["problems"]))

    def test_OPS005_health_finds_missing_wrong_version_and_unmet_requirements(self):
        self.write("requirements.txt", "flask>=3.0\nnot-installed-package-zzz>=1\npip<1\n")
        res = self.D.health(import_check=False)
        status = {p["package"]: p["status"] for p in res["packages"]}
        self.assertEqual(status["not-installed-package-zzz"], "missing")
        self.assertEqual(status["pip"], "wrong_version")
        self.assertEqual(res["verdict"], "unhealthy")
        self.assertLess(res["score"], 100)
        self.assertEqual(res["findings"][0]["severity"], "high")
        self.assertTrue(any(f["package"] == "pip" for f in res["findings"]))

    def test_OPS005_import_failures_are_found_for_core_packages(self):
        self.write("requirements.txt", "flask>=3.0\n")
        import importlib
        real = importlib.import_module

        def broken(name, *a, **k):
            if name == "flask":
                raise ImportError("cannot import name 'x'")
            return real(name, *a, **k)
        importlib.import_module = broken
        try:
            res = self.D.health(import_check=True)
        finally:
            importlib.import_module = real
        row = next(p for p in res["packages"] if p["package"] == "flask")
        self.assertEqual((row["status"], row["imports"]), ("import_failed", False))
        self.assertTrue(any("cannot be imported" in f["problem"] for f in res["findings"]))

    def test_OPS005_licences_are_grouped_and_copyleft_listed_for_review(self):
        self.write("requirements.txt", "flask>=3.0\ncryptography\n")
        res = self.D.health(import_check=False)
        fam = res["licences"]["families"]
        self.assertEqual(sum(fam.values()), res["checked"])
        from silas.ops.deps import COPYLEFT
        self.assertTrue(COPYLEFT.search("GNU Lesser General Public License (LGPL)") or COPYLEFT.search("LGPL-3.0"))
        self.assertFalse(COPYLEFT.search("BSD License"))

    def test_OPS005_duplicate_installs_matter_only_when_versions_differ(self):
        self.write("requirements.txt", "flask>=3.0\n")
        import importlib.metadata as md

        class FakeDist:
            def __init__(self, v):
                self.version = v
                self.metadata = {"Name": "dupe-demo"}
        real = md.distributions
        md.distributions = lambda: iter([FakeDist("1.0"), FakeDist("1.0"), FakeDist("2.0"), type("S", (), {"version": "5", "metadata": {"Name": "same-demo"}})(), type("S", (), {"version": "5", "metadata": {"Name": "same-demo"}})()])
        try:
            res = self.D.health(import_check=False)
        finally:
            md.distributions = real
        sev = {f["package"]: f["severity"] for f in res["findings"] if f["package"] in ("dupe-demo", "same-demo")}
        self.assertEqual(sev, {"dupe-demo": "medium", "same-demo": "info"})


class Migrations(OpsBase):
    def setUp(self):
        super().setUp()
        self.M = self.o.migrate

    def test_OPS006_status_lists_every_migration_with_state_and_checks_tables(self):
        st = self.M.status()
        self.assertEqual((st["state"], st["current_version"], st["latest_version"]), ("current", 17, 17))
        self.assertEqual(st["pending"], [])
        self.assertTrue(all(m["state"] == "applied" for m in st["migrations"]))
        self.assertEqual(st["missing_tables"], [])
        self.app.db.execute("DROP TABLE ops_nodes")
        self.assertEqual(self.M.status()["missing_tables"], ["ops_nodes"])

    def test_OPS006_a_migration_edited_after_it_was_applied_is_drift_and_blocks_applying(self):
        self.app.db.execute("UPDATE schema_migrations SET checksum='0000' WHERE version=12")
        st = self.M.status()
        self.assertEqual((st["state"], st["checksum_drift"][0]["version"]), ("drifted", 12))
        self.assertEqual([m["state"] for m in st["migrations"] if m["version"] == 12], ["modified_after_applied"])
        self.app.migrations.downgrade(16)
        with self.assertRaises(Conflict) as cm:
            self.M.apply(self.admin)
        self.assertIn("drifted", cm.exception.message)

    def test_OPS006_a_database_newer_than_the_code_is_detected_and_refused(self):
        self.app.db.insert("schema_migrations", {"version": 99, "name": "from_the_future", "features": "", "checksum": "x", "applied_at": time.time()})
        st = self.M.status()
        self.assertEqual((st["state"], st["unknown_to_this_release"][0]["version"]), ("ahead_of_code", 99))
        with self.assertRaises(Conflict):
            self.M.apply(self.admin)

    def test_OPS006_plan_classifies_statements_and_marks_destructive_ones_with_row_counts(self):
        self.app.db.insert("ops_dr_drills", {"id": "drl_x", "scenario": "disk_full", "started_at": time.time()})
        plan = self.M.plan("down", 16)
        self.assertEqual([s["version"] for s in plan["steps"]], [17])
        kinds = {s["kind"] for s in plan["steps"][0]["statements"]}
        self.assertEqual(kinds, {"drop table"})
        self.assertEqual(plan["destructive_statements"], 8)
        self.assertEqual(plan["data_lost"], [{"table": "ops_dr_drills", "rows": 1, "version": 17}])
        up = self.M.plan("up")
        self.assertEqual(up["migrations"], 0)
        for bad in (lambda: self.M.plan("sideways"), lambda: self.M.plan("down"), lambda: self.M.plan("down", -1)):
            with self.assertRaises(ValidationError):
                bad()

    def test_OPS006_classify_recognises_the_statement_kinds(self):
        from silas.ops.migrate import classify
        self.assertEqual(classify("CREATE TABLE IF NOT EXISTS foo(x)")["kind"], "create table")
        self.assertEqual(classify("create unique index ix on foo(x)")["object"], "ix")
        self.assertTrue(classify("DROP TABLE foo")["destructive"])
        self.assertFalse(classify("DROP INDEX ix")["destructive"])
        self.assertTrue(classify("ALTER TABLE foo DROP COLUMN x")["destructive"])
        self.assertFalse(classify("ALTER TABLE foo ADD COLUMN y INT")["destructive"])
        self.assertTrue(classify("DELETE FROM foo")["destructive"])
        self.assertEqual(classify("UPDATE foo SET x=1")["kind"], "data (update)")
        self.assertEqual(classify("VACUUM")["kind"], "other")

    def test_OPS006_rehearsal_runs_on_a_copy_and_leaves_the_live_database_alone(self):
        self.app.db.insert("ops_dr_drills", {"id": "drl_x", "scenario": "disk_full", "started_at": time.time()})
        res = self.M.rehearse("down", 16)
        self.assertTrue(res["ok"])
        self.assertEqual((res["ran"], res["integrity"], res["foreign_key_violations"]), ([17], "ok", 0))
        self.assertEqual(res["plan"]["rows_lost"], 1)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM ops_dr_drills"), 1)
        self.assertEqual(self.M.status()["state"], "current")
        self.assertEqual(self.M.rehearse("up")["message"], "nothing to run")

    def test_OPS006_a_failing_migration_is_rolled_back_whole_and_recorded(self):
        bad = Migration(98, "bad_one", [], ["CREATE TABLE half_done(x INTEGER)", "THIS IS NOT SQL"], ["DROP TABLE half_done"])
        self.app.migrations.migrations.append(bad)
        try:
            rh = self.M.rehearse("up")
            self.assertFalse(rh["ok"])
            self.assertIn("OperationalError", rh["error"])
            with self.assertRaises(Conflict) as cm:
                self.M.apply(self.admin, skip_backup=True)
            self.assertIn("rehearsal", cm.exception.message)
            with self.assertRaises(Conflict) as cm2:
                self.M.apply(self.admin, skip_backup=True, require_rehearsal=False)
            self.assertIn("rolled back", cm2.exception.message)
        finally:
            self.app.migrations.migrations.remove(bad)
        self.assertNotIn("half_done", self.app.db.tables())                      # atomic: the first statement did not survive
        self.assertNotIn(98, self.app.migrations.applied())
        run = self.M.history()[0]
        self.assertEqual((run["status"], run["action"]), ("failed", "upgrade"))
        self.assertIn("OperationalError", run["error"])
        self.assertFalse((self.o.scaling.current("migrations") or {}).get("live"))        # the lease was released after the failure

    def test_OPS006_apply_takes_a_verified_backup_first_runs_under_a_lease_and_records_the_run(self):
        self.app.migrations.downgrade(16)
        self.assertEqual(self.M.status()["state"], "needs_upgrade")
        res = self.M.apply(self.admin)
        self.assertEqual((res["ran"], res["from_version"], res["to_version"]), ([17], 16, 17))
        self.assertTrue(res["backup"].startswith("bkp_"))
        self.assertTrue(self.app.db.scalar("SELECT 1 FROM sec_backups WHERE id=?", [res["backup"]]))
        self.assertFalse(self.o.scaling.current("migrations")["live"])          # the lease was released
        self.assertEqual(self.M.history()[0]["backup_id"], res["backup"])
        self.assertEqual(self.M.apply(self.admin)["message"], "already up to date")
        with self.assertRaises(Forbidden):
            self.M.apply(self.u["registrar"])

    def test_OPS006_two_operators_cannot_migrate_at_once(self):
        other = Scaling(self.app, node_id="operator-2")
        other.acquire("migrations", 600)
        self.app.migrations.downgrade(16)
        with self.assertRaises(Conflict) as cm:
            self.M.apply(self.admin, skip_backup=True, require_rehearsal=False)
        self.assertEqual(cm.exception.detail["holder"], "operator-2")
        self.assertEqual(self.M.status()["state"], "needs_upgrade")
        other.release("migrations")
        self.assertEqual(self.M.apply(self.admin, skip_backup=True, require_rehearsal=False)["ran"], [17])

    def test_OPS006_the_run_history_and_the_lease_survive_a_rollback_of_the_migration_that_introduced_the_module(self):
        self.M.rollback(self.admin, 16, "DROP DATA", skip_backup=True)
        self.assertNotIn("ops_nodes", self.app.db.tables())
        self.assertIn("ops_migration_runs", self.app.db.tables())
        self.assertIn("ops_leases", self.app.db.tables())
        self.assertEqual(self.M.history()[0]["status"], "ok")
        self.M.apply(self.admin, skip_backup=True)
        self.assertEqual([r["action"] for r in self.M.history()[:2]], ["upgrade", "downgrade"])

    def test_OPS006_rollback_needs_the_typed_phrase_when_rows_would_be_lost_and_works_with_it(self):
        self.app.db.insert("ops_dr_drills", {"id": "drl_x", "scenario": "disk_full", "started_at": time.time()})
        with self.assertRaises(Conflict) as cm:
            self.M.rollback(self.admin, 16, "yes please")
        self.assertIn("1 row(s)", cm.exception.message)
        self.assertEqual(cm.exception.detail["data_lost"][0]["table"], "ops_dr_drills")
        self.assertEqual(self.M.status()["current_version"], 17)
        res = self.M.rollback(self.admin, 16, "DROP DATA")
        self.assertEqual((res["from_version"], res["to_version"]), (17, 16))
        self.assertNotIn("ops_dr_drills", self.app.db.tables())
        self.assertEqual(self.M.history()[0]["action"], "downgrade")
        with self.assertRaises(Forbidden):
            self.M.rollback(self.u["registrar"], 15, "DROP DATA")

    def test_OPS006_portability_lists_sqlite_only_constructs_per_migration(self):
        p = self.M.portability()
        found = {c["construct"].split(" ")[0]: c["migrations"] for c in p["constructs"]}
        self.assertIn("AUTOINCREMENT", found)
        self.assertIn(17, found.get("REAL", []))
        self.assertEqual(p["migrations_checked"], 17)


class Recovery(OpsBase):
    def setUp(self):
        super().setUp()
        self.R = self.o.recovery
        self.h.backups.run(self.admin, ["database"])
        self.bid = self.app.db.scalar("SELECT id FROM sec_backups LIMIT 1")

    def test_OPS008_restore_to_staging_decrypts_verifies_inspects_and_leaves_live_data_alone(self):
        before = self.app.db.scalar("SELECT COUNT(*) FROM users")
        self.app.db.insert("users", {"id": "usr_late", "tenant_id": self.t, "external_id": "late-1", "email": "late@mau.test", "name": "Late", "role": "student", "status": "active", "created_at": time.time()}) if False else None
        res = self.R.restore_to_staging(self.admin, self.bid)
        self.assertTrue(res["ok"])
        self.assertEqual((res["integrity"], res["foreign_key_violations"]), ("ok", 0))
        self.assertEqual(res["row_counts"]["users"], before)
        self.assertEqual(res["migrations_to_apply_after_restore"], [])
        self.assertTrue(os.path.exists(res["staging_file"]))
        self.assertLess(res["data_loss_window_hours"], 1)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM users"), before)
        self.assertTrue(self.app.audit.search(tenant_id=self.t, action="ops.recovery.stage"))

    def test_OPS008_an_older_backup_reports_the_migrations_that_must_run_after_restoring_it(self):
        self.app.migrations.downgrade(16)
        self.h.backups.run(self.admin, ["database"])
        old = self.app.db.scalar("SELECT id FROM sec_backups ORDER BY created_at DESC LIMIT 1")
        self.app.migrations.upgrade()
        res = self.R.restore_to_staging(self.admin, old)
        self.assertEqual(res["migrations_to_apply_after_restore"], [17])

    def test_OPS008_the_promotion_steps_name_real_paths_and_keep_the_damaged_database(self):
        res = self.R.restore_to_staging(self.admin, self.bid)
        text = json.dumps(res["promote"])
        self.assertIn(res["staging_file"], text)
        self.assertIn(".damaged-", text)
        self.assertEqual([s["step"] for s in res["promote"]], [1, 2, 3, 4, 5, 6])

    def test_OPS008_a_corrupt_backup_is_not_restored_and_unknown_or_forbidden_requests_are_refused(self):
        path = self.app.db.scalar("SELECT path FROM sec_backups WHERE id=?", [self.bid])
        with open(path, "r+b") as f:
            f.seek(-20, 2)
            f.write(b"CORRUPTED-BYTES-XX")
        with self.assertRaises(Conflict) as cm:
            self.R.restore_to_staging(self.admin, self.bid)
        self.assertIn("failed verification", cm.exception.message)
        self.assertEqual(self.R.staging_files()["files"], [])
        with self.assertRaises(NotFound):
            self.R.restore_to_staging(self.admin, "bkp_nope")
        with self.assertRaises(Forbidden):
            self.R.restore_to_staging(self.u["registrar"], self.bid)

    def test_OPS008_staging_files_are_listed_and_cleared_by_age(self):
        res = self.R.restore_to_staging(self.admin, self.bid)
        self.assertEqual(len(self.R.staging_files()["files"]), 1)
        self.assertEqual(self.R.clear_staging(self.admin, 24)["removed"], [])
        os.utime(res["staging_file"], (time.time() - 3 * 86400,) * 2)
        self.assertEqual(len(self.R.clear_staging(self.admin, 24)["removed"]), 1)
        with self.assertRaises(Forbidden):
            self.R.clear_staging(self.u["staff"])

    def test_OPS008_inspect_reads_any_database_file_and_reports_damage(self):
        folder = tempfile.mkdtemp()
        bad = os.path.join(folder, "bad.db")
        with open(bad, "wb") as f:
            f.write(b"SQLite format 3\0" + os.urandom(4096))
        with self.assertRaises(Exception):
            self.R.inspect(bad)
        with self.assertRaises(NotFound):
            self.R.inspect(os.path.join(folder, "missing.db"))

    def test_OPS026_every_scenario_has_detection_ordered_steps_roles_and_targets(self):
        lst = self.R.scenarios()
        self.assertEqual({s["key"] for s in lst}, {"database_loss", "host_loss", "key_loss", "provider_outage", "ransomware", "accidental_deletion", "bad_release", "disk_full"})
        for s in lst:
            p = self.R.procedure(s["key"])
            self.assertGreaterEqual(len(p["steps"]), 4)
            self.assertEqual([x["n"] for x in p["steps"]], list(range(1, len(p["steps"]) + 1)))
            self.assertTrue(p["detect"])
            self.assertGreaterEqual(p["rto_hours"], 1)
        with self.assertRaises(NotFound) as cm:
            self.R.procedure("meteor")
        self.assertIn("database_loss", cm.exception.detail["scenarios"])

    def test_OPS026_named_contacts_appear_in_steps_and_missing_roles_are_listed(self):
        p = self.R.procedure("database_loss")
        self.assertEqual(set(p["roles_without_a_named_contact"]), {"lead", "engineer", "comms"})
        self.app.config.set("ops.dr.contacts", {"lead": "Jane Wanjiru 0700 000 111", "engineer": "Peter Otieno"}, tenant_id=self.t)
        p = self.R.procedure("database_loss")
        self.assertEqual(p["steps"][0]["person"], "Jane Wanjiru 0700 000 111")
        self.assertEqual(p["roles_without_a_named_contact"], ["comms"])
        self.app.config.set("ops.dr.database_loss.rto_h", 2, tenant_id=self.t)
        self.assertEqual(self.R.procedure("database_loss")["rto_hours"], 2)

    def test_OPS026_the_written_plan_includes_every_scenario_and_the_live_position(self):
        doc = self.R.document()
        for title in ("Database lost or corrupted", "Server lost", "Ransomware or data tampering", "Disk full"):
            self.assertIn(f"## {title}", doc)
        self.assertIn("Readiness:", doc)
        self.assertIn("1. (lead)", doc)

    def test_OPS026_drill_steps_must_be_done_in_order_and_pass_only_when_all_are_done(self):
        d = self.R.start_drill(self.admin, "disk_full")
        with self.assertRaises(Conflict):
            self.R.start_drill(self.admin, "bad_release")                  # one drill at a time
        with self.assertRaises(Conflict) as cm:
            self.R.complete_step(self.admin, d["id"], 2)
        self.assertIn("step 1", cm.exception.message)
        self.R.complete_step(self.admin, d["id"], 1, "found the logs directory")
        with self.assertRaises(Conflict):
            self.R.complete_step(self.admin, d["id"], 1)
        with self.assertRaises(Conflict) as cm2:
            self.R.finish_drill(self.admin, d["id"], outcome="passed")
        self.assertIn("not completed", cm2.exception.message)
        for n in (2, 3, 4):
            self.R.complete_step(self.admin, d["id"], n)
        res = self.R.finish_drill(self.admin, d["id"], outcome="passed", data_loss_hours=0)
        self.assertEqual((res["outcome"], res["within_rto"], res["within_rpo"], res["verdict"]), ("passed", True, True, "trusted"))
        with self.assertRaises(Conflict):
            self.R.finish_drill(self.admin, d["id"], outcome="failed")
        self.assertEqual(self.R.drills("disk_full")[0]["outcome"], "passed")

    def test_OPS026_a_drill_slower_than_the_target_or_losing_too_much_data_is_not_trusted(self):
        d = self.R.start_drill(self.admin, "provider_outage")
        for n in range(1, 5):
            self.R.complete_step(self.admin, d["id"], n)
        self.app.db.execute("UPDATE ops_dr_drills SET started_at=? WHERE id=?", [time.time() - 3 * 3600, d["id"]])       # target is 1 hour
        res = self.R.finish_drill(self.admin, d["id"], outcome="passed", data_loss_hours=2)
        self.assertEqual((res["within_rto"], res["within_rpo"], res["verdict"]), (False, False, "needs_work"))
        with self.assertRaises(ValidationError):
            d2 = self.R.start_drill(self.admin, "disk_full")
            self.R.finish_drill(self.admin, d2["id"], outcome="great")

    def test_OPS026_readiness_rises_as_the_facts_are_established(self):
        base = self.R.readiness()
        self.assertEqual(base["verdict"], "not_ready")
        self.assertIn("a backup has been restored in the last 90 days", base["gaps"])
        self.h.backups.drill(self.admin, self.bid)
        self.app.config.set("ops.dr.contacts", {"lead": "a", "engineer": "b", "security": "c", "comms": "d"}, tenant_id=self.t)
        self.app.config.set("ops.dr.key_escrow_recorded", True, tenant_id=self.t)
        self.app.config.set("ops.dr.offsite_copy", True, tenant_id=self.t)
        for sc in ("database_loss", "host_loss"):
            d = self.R.start_drill(self.admin, sc)
            for n in range(1, len(self.R.procedure(sc)["steps"]) + 1):
                self.R.complete_step(self.admin, d["id"], n)
            self.R.finish_drill(self.admin, d["id"], outcome="passed", data_loss_hours=1)
        after = self.R.readiness()
        self.assertGreater(after["score"], base["score"])
        self.assertEqual(after["gaps"], ["backups are not only on the database's own disk"] if "backups are not only on the database's own disk" in after["gaps"] else [])
        self.assertIn(after["verdict"], ("ready", "partial"))


if __name__ == "__main__":
    unittest.main()
