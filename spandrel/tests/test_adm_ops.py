"""ADM024 system logs, ADM025 backup administration, ADM026 maintenance management, ADM029 configuration export."""
import datetime as dt
import json
import os
import time
import unittest

from silas.adm.operations import EAT, plan_retention, scrub, signature
from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from tests.adm_base import DAY, AdmBase


class Logs(AdmBase):
    def test_ADM024_signature_groups_the_same_fault_with_different_details(self):
        a = signature("timeout after 30 s calling https://api.x.com/v1/a?id=991 for usr_1234567890abcdef")
        b = signature("timeout after 45 s calling https://api.y.org/v2/b?id=12 for usr_fedcba0987654321")
        self.assertEqual(a, b)
        self.assertNotEqual(a, signature("connection refused"))

    def test_ADM024_search_merges_sources_filters_by_level_text_and_actor(self):
        self.app.audit.record("chat.send", actor="u-1", tenant_id=self.t, outcome="denied")
        self.call("student", ok=0, error="provider returned 503")
        self.app.db.insert("health_checks", {"service": "queue", "status": "down", "latency_ms": 1.0, "detail": "no heartbeat", "checked_at": time.time()})
        everything = self.h.logs.search(self.t, min_level="info")
        self.assertEqual({e["source"] for e in everything["entries"]}, {"audit", "model", "health"})
        errors = self.h.logs.search(self.t, min_level="error")
        self.assertEqual([e["source"] for e in errors["entries"]], ["health"])
        self.assertEqual(len(self.h.logs.search(self.t, q="503")["entries"]), 1)
        self.assertEqual(len(self.h.logs.search(self.t, actor="u-1")["entries"]), 1)
        self.assertEqual(len(self.h.logs.search(self.t, sources=["model"])["entries"]), 1)
        with self.assertRaises(ValidationError):
            self.h.logs.search(self.t, sources=["nope"])
        with self.assertRaises(ValidationError):
            self.h.logs.search(self.t, min_level="loud")

    def test_ADM024_results_are_newest_first_and_paged_with_a_cursor(self):
        for i in range(6):
            self.call("student", ok=0, error=f"failure {i}", age=i * 60)
        first = self.h.logs.search(self.t, sources=["model"], limit=4)
        self.assertEqual(first["returned"], 4)
        self.assertTrue(first["entries"][0]["time"] > first["entries"][-1]["time"])
        second = self.h.logs.search(self.t, sources=["model"], limit=4, before=first["next_before"])
        self.assertEqual(second["returned"], 2)

    def test_ADM024_messages_are_redacted_before_they_leave(self):
        self.call("student", ok=0, error="could not send to 0712 345 678 or alice@mau.ac.ke")
        text = self.h.logs.search(self.t, sources=["model"])["entries"][0]["summary"]
        self.assertNotIn("0712 345 678", text)
        self.assertIn("[PHONE]", text)

    def test_ADM024_signatures_collapse_repeats_and_respect_marks(self):
        for i in range(5):
            self.call("student", ok=0, error=f"timeout after {i + 10} s on host 10.0.0.{i}")
        self.call("student", ok=0, error="quota exceeded")
        sigs = self.h.logs.signatures(self.t)
        self.assertEqual(sigs["groups"], 2)
        top = sigs["signatures"][0]
        self.assertEqual(top["count"], 5)
        self.assertTrue(top["new"])
        self.h.logs.mark(self.u["admin"], top["signature"], "acknowledged", "known provider issue")
        again = self.h.logs.signatures(self.t)
        self.assertEqual(again["unmarked"], 1)
        marked = next(s for s in again["signatures"] if s["signature"] == top["signature"])
        self.assertEqual(marked["mark"]["status"], "acknowledged")
        self.assertFalse(marked["new"])
        with self.assertRaises(ValidationError):
            self.h.logs.mark(self.u["admin"], top["signature"], "ignored", "")
        with self.assertRaises(ValidationError):
            self.h.logs.mark(self.u["admin"], top["signature"], "deleted")

    def test_ADM024_burst_detector_compares_recent_problems_with_the_usual_rate(self):
        for h in range(1, 20):                                   # one failure an hour for the day before
            self.call("student", ok=0, error="routine failure", age=h * 3600 + 1800)
        self.assertFalse(self.h.logs.burst(self.t)["burst"])
        for _ in range(9):
            self.call("student", ok=0, error="sudden failure", age=60)
        res = self.h.logs.burst(self.t)
        self.assertTrue(res["burst"])
        self.assertEqual(res["top_signatures"][0]["signature"], "chat call failed: sudden failure")
        self.assertEqual(res["top_signatures"][0]["count"], 9)

    def test_ADM024_watch_raises_one_alert_for_a_burst_not_one_per_line(self):
        for _ in range(8):
            self.call("student", ok=0, error="sudden failure", age=30)
        self.h.logs.watch(self.t)
        self.h.logs.watch(self.t)
        alerts = [a for a in self.app.sec.monitor.alerts(self.t) if a["kind"] == "log_error_burst"]
        self.assertEqual(len(alerts), 1)

    def test_ADM024_trace_follows_one_reference_across_sources_in_time_order(self):
        self.call("student", ok=0, error="first", age=120)
        self.app.audit.record("models.update", actor="adm", tenant_id=self.t, target=self.chat["id"])
        tr = self.h.logs.trace(self.t, self.chat["id"])
        self.assertEqual(tr["sources"], ["audit", "model"])
        self.assertLessEqual(tr["entries"][0]["time"], tr["entries"][-1]["time"])
        with self.assertRaises(ValidationError):
            self.h.logs.trace(self.t, "ab")

    def test_ADM024_csv_export_is_formula_safe_and_audited(self):
        self.app.audit.record("chat.send", actor="u-1", tenant_id=self.t, target="=HYPERLINK(\"http://evil\",\"x\")")
        raw = self.h.logs.export_csv(self.u["admin"], sources=["audit"], q="evil").decode("utf-8-sig")
        self.assertIn("'=HYPERLINK", raw)
        self.assertNotIn(",=HYPERLINK", raw)
        self.assertTrue(self.app.audit.search(tenant_id=self.t, action="adm.logs.export"))

    def test_ADM024_tail_returns_only_newer_entries_oldest_first(self):
        mark = time.time()
        time.sleep(0.01)
        self.call("student", ok=0, error="after the mark")
        t = self.h.logs.tail(self.t, mark)
        self.assertEqual(len(t["entries"]), 1)
        self.assertEqual(self.h.logs.tail(self.t, t["cursor"])["entries"], [])


class RetentionPlan(unittest.TestCase):
    NOW = dt.datetime(2026, 11, 30, 12, 0, tzinfo=EAT).timestamp()

    def entries(self, ages_days):
        return [{"id": f"b{n}", "created_at": self.NOW - d * 86400} for n, d in enumerate(ages_days)]

    def test_ADM025_keeps_newest_per_day_week_and_month_and_drops_the_rest(self):
        ages = [0, 0.1, 1, 2, 3, 4, 5, 6, 9, 16, 23, 40, 70, 100, 200, 500]
        plan = plan_retention(self.entries(ages), self.NOW, daily=7, weekly=4, monthly=6, min_keep=1)
        kept = {k["id"] for k in plan["keep"]}
        self.assertIn("b0", kept)
        self.assertNotIn("b1", kept)                    # second backup of the same day
        self.assertIn("b2", kept)
        self.assertNotIn("b15", kept)                   # 500 days old, outside every rule
        self.assertEqual(len(kept) + len(plan["delete"]), len(ages))
        self.assertTrue(all(k["reasons"] for k in plan["keep"]))

    def test_ADM025_never_deletes_the_newest_ones_or_protected_ones(self):
        plan = plan_retention(self.entries([300, 301, 302, 303]), self.NOW, daily=1, weekly=0, monthly=0, min_keep=2, protect={"b3"})
        self.assertEqual(sorted(k["id"] for k in plan["keep"]), ["b0", "b1", "b3"])
        self.assertEqual([d["id"] for d in plan["delete"]], ["b2"])

    def test_ADM025_empty_input_and_future_dated_entries_are_handled(self):
        self.assertEqual(plan_retention([], self.NOW)["delete"], [])
        plan = plan_retention([{"id": "future", "created_at": self.NOW + 5 * 86400}], self.NOW, min_keep=0)
        self.assertEqual([d["id"] for d in plan["delete"]], ["future"])


class Backups(AdmBase):
    def test_ADM025_status_is_at_risk_without_backups_and_protected_after_a_verified_run(self):
        st = self.h.backups.status(self.t)
        self.assertEqual(st["verdict"], "at_risk")
        self.assertTrue(any("no usable database backup" in f["problem"] for f in st["findings"]))
        run = self.h.backups.run(self.u["admin"])
        self.assertEqual(run["status"], "ok")
        self.assertTrue(run["results"]["database"]["verified"])
        st = self.h.backups.status(self.t)
        self.assertEqual(st["kinds"]["database"]["within_objective"], True)
        self.assertNotEqual(st["verdict"], "at_risk")

    def test_ADM025_inventory_lists_files_flags_orphans_and_missing_files(self):
        self.h.backups.run(self.u["admin"], ["database"])
        stray = os.path.join(self.app.settings.backup_dir, "old-copy.db")
        with open(stray, "wb") as f:
            f.write(b"SQLite format 3\0" + b"x" * 50)
        inv = self.h.backups.inventory(self.t)
        self.assertEqual(inv["count"], 1)
        self.assertEqual([o["file"] for o in inv["unregistered_files"]], ["old-copy.db"])
        path = self.app.db.scalar("SELECT path FROM sec_backups LIMIT 1")
        os.remove(path)
        st = self.h.backups.status(self.t)
        self.assertEqual(st["verdict"], "at_risk")
        self.assertTrue(any("file is missing" in f["problem"] for f in st["findings"]))

    def test_ADM025_a_stale_backup_breaks_the_objective(self):
        self.h.backups.run(self.u["admin"], ["database"])
        self.app.db.execute("UPDATE sec_backups SET created_at=?", [time.time() - 3 * DAY])
        st = self.h.backups.status(self.t)
        self.assertFalse(st["kinds"]["database"]["within_objective"])
        self.assertTrue(any("hours old" in f["problem"] for f in st["findings"]))

    def test_ADM025_a_corrupted_backup_fails_verification_and_is_marked(self):
        self.h.backups.run(self.u["admin"], ["database"], verify=False)
        path = self.app.db.scalar("SELECT path FROM sec_backups LIMIT 1")
        bid = self.app.db.scalar("SELECT id FROM sec_backups LIMIT 1")
        with open(path, "r+b") as f:
            f.seek(-20, 2)
            f.write(b"CORRUPTED-BYTES-XX")
        res = self.h.backups.verify(self.u["admin"], bid)
        self.assertFalse(res["ok"])
        self.assertEqual(self.app.db.scalar("SELECT status FROM sec_backups WHERE id=?", [bid]), "corrupt")
        self.assertEqual(self.h.backups.status(self.t)["verdict"], "at_risk")

    def test_ADM025_restore_drill_records_the_result_and_never_touches_the_live_database(self):
        self.h.backups.run(self.u["admin"], ["database"])
        bid = self.app.db.scalar("SELECT id FROM sec_backups LIMIT 1")
        before = self.app.db.scalar("SELECT COUNT(*) FROM users", default=0)
        d = self.h.backups.drill(self.u["admin"], bid)
        self.assertTrue(d["ok"])
        self.assertEqual({c["check"] for c in d["checks"]}, {"file readable and checksum matches", "no table recorded in the manifest is missing"})
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM users", default=0), before)
        self.assertEqual(self.h.backups.status(self.t)["last_restore_drill"]["backup"], bid)
        with self.assertRaises(NotFound):
            self.h.backups.drill(self.u["admin"], "bkp_nope")

    def test_ADM025_knowledge_backups_are_taken_verified_and_counted(self):
        run = self.h.backups.run(self.u["admin"], ["knowledge"])
        self.assertTrue(run["results"]["knowledge"]["verified"])
        self.assertEqual(self.h.backups.inventory(self.t, "knowledge")["count"], 1)
        with self.assertRaises(ValidationError):
            self.h.backups.inventory(self.t, "tape")

    def test_ADM025_only_one_run_at_a_time_and_failures_raise_an_alert(self):
        self.app.db.insert("adm_backup_runs", {"id": "bkr_busy", "tenant_id": self.t, "kinds": "[]", "status": "running", "started_at": time.time()})
        with self.assertRaises(Conflict):
            self.h.backups.run(self.u["admin"])
        self.app.db.execute("DELETE FROM adm_backup_runs")
        saved = self.app.sec.backups.create
        self.app.sec.backups.create = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("disk full"))
        try:
            res = self.h.backups.run(self.u["admin"], ["database"])
        finally:
            self.app.sec.backups.create = saved
        self.assertEqual(res["status"], "failed")
        self.assertIn("disk full", res["results"]["database"]["problem"])
        self.assertTrue([a for a in self.app.sec.monitor.alerts(self.t) if a["kind"] == "backup_failed"])

    def test_ADM025_retention_dry_run_lists_deletions_and_apply_needs_an_admin_and_protects_the_newest(self):
        for i in range(5):
            self.h.backups.run(self.u["admin"], ["database"], verify=False)
        ids = [r["id"] for r in self.app.db.query("SELECT id FROM sec_backups ORDER BY created_at")]
        for n, bid in enumerate(ids):
            self.app.db.execute("UPDATE sec_backups SET created_at=? WHERE id=?", [time.time() - (400 - n * 5) * DAY, bid])
        self.app.db.execute("UPDATE sec_backups SET created_at=? WHERE id=?", [time.time() - 60, ids[-1]])
        dry = self.h.backups.retention(self.u["admin"], daily=1, weekly=0, monthly=0)
        self.assertFalse(dry["applied"])
        self.assertTrue(dry["delete"])
        self.assertIn(ids[-1], [k["id"] for k in dry["keep"]])
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM sec_backups", default=0), 5)
        with self.assertRaises(Forbidden):
            self.h.backups.retention(self.u["registrar"], daily=1, weekly=0, monthly=0, apply=True)
        done = self.h.backups.retention(self.u["admin"], daily=1, weekly=0, monthly=0, apply=True)
        self.assertEqual(len(done["removed"]), len(dry["delete"]))
        self.assertGreaterEqual(self.app.db.scalar("SELECT COUNT(*) FROM sec_backups", default=0), 1)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM sec_backups WHERE id=?", [ids[-1]], default=0), 1)

    def test_ADM025_runbook_is_specific_to_the_backup_and_the_database_type(self):
        self.h.backups.run(self.u["admin"], ["database", "knowledge"])
        db_id = self.app.db.scalar("SELECT id FROM sec_backups LIMIT 1")
        rb = self.h.backups.runbook(self.u["admin"], db_id)
        self.assertEqual(rb["database_dialect"], "sqlite")
        self.assertEqual([s["step"] for s in rb["steps"]], list(range(1, 10)))
        self.assertIn(rb["backup"]["sha256"], json.dumps(rb["steps"]))
        kn_id = self.app.db.scalar("SELECT id FROM knowledge_backups LIMIT 1")
        self.assertIn("Restore knowledge", [s["title"] for s in self.h.backups.runbook(self.u["admin"], kn_id)["steps"]])

    def test_ADM025_nightly_backs_up_only_when_stale_and_reports_the_verdict(self):
        first = self.h.backups.nightly(self.t)
        self.assertIn("database", first["stale"])
        self.assertIn("run", first)
        second = self.h.backups.nightly(self.t)
        self.assertEqual(second["stale"], [])
        self.assertNotIn("run", second)
        self.app.config.set("adm.backup_auto", False, tenant_id=self.t)
        self.app.db.execute("UPDATE sec_backups SET created_at=?", [time.time() - 5 * DAY])
        self.assertNotIn("run", self.h.backups.nightly(self.t))


class Maintenance(AdmBase):
    def sched(self, offset_h=48, hours=2, mode="full", **kw):
        start = time.time() + offset_h * 3600
        return self.h.maintenance.schedule(self.u["admin"], title="Database upgrade", message="We are upgrading the database server.", starts_at=start, ends_at=start + hours * 3600, mode=mode, **kw)

    def test_ADM026_schedule_validates_length_notice_and_text(self):
        M = self.h.maintenance
        now = time.time()
        with self.assertRaises(ValidationError):
            M.schedule(self.u["admin"], title="x", message="too short", starts_at=now + 99999, ends_at=now + 100999)
        with self.assertRaises(ValidationError):
            M.schedule(self.u["admin"], title="Upgrade", message="A proper long message here.", starts_at=now + 99999, ends_at=now + 99000)
        with self.assertRaises(ValidationError):
            M.schedule(self.u["admin"], title="Upgrade", message="A proper long message here.", starts_at=now + 99999, ends_at=now + 99999 + 60)
        with self.assertRaises(ValidationError):
            M.schedule(self.u["admin"], title="Upgrade", message="A proper long message here.", starts_at=now + 3 * 3600, ends_at=now + 5 * 3600)      # < 24h notice
        with self.assertRaises(ValidationError):
            M.schedule(self.u["admin"], title="Upgrade", message="A proper long message here.", starts_at=now + 99999, ends_at=now + 99999 + 20 * 3600)
        self.assertEqual(self.sched(mode="notice", offset_h=2)["mode"], "notice")      # notice-only needs just an hour

    def test_ADM026_overlapping_windows_are_refused(self):
        self.sched(offset_h=48, hours=3)
        with self.assertRaises(Conflict) as cm:
            self.sched(offset_h=49, hours=2)
        self.assertEqual(len(cm.exception.detail["windows"]), 1)
        self.sched(offset_h=60, hours=1)

    def test_ADM026_blackouts_block_unless_overridden_with_a_reason(self):
        start = time.time() + 72 * 3600
        self.app.config.set("adm.maint_blackouts", [{"start": start - 3600, "end": start + 7200, "reason": "end-of-term exams"}], tenant_id=self.t)
        with self.assertRaises(Conflict) as cm:
            self.h.maintenance.schedule(self.u["admin"], title="Upgrade", message="A proper long message here.", starts_at=start, ends_at=start + 3600)
        self.assertEqual(cm.exception.detail["conflicts"][0]["reason"], "end-of-term exams")
        w = self.h.maintenance.schedule(self.u["admin"], title="Upgrade", message="A proper long message here.", starts_at=start, ends_at=start + 3600, override_reason="security patch cannot wait")
        self.assertEqual(w["overridden"][0]["source"], "configured blackout")

    def test_ADM026_preflight_blocks_without_a_backup_and_passes_after_one(self):
        w = self.sched()
        pre = self.h.maintenance.preflight(self.t, w["id"])
        self.assertFalse(pre["ready"])
        self.assertTrue(any(b.startswith("recent backup") for b in pre["blockers"]))
        self.h.backups.run(self.u["admin"])
        self.assertTrue(self.h.maintenance.preflight(self.t, w["id"])["ready"])
        self.assertIsNotNone(self.h.maintenance.get(self.t, w["id"])["preflight"])

    def test_ADM026_tick_starts_and_ends_windows_and_switches_the_platform_maintenance_mode(self):
        w = self.sched(offset_h=48, hours=1)
        self.assertEqual(self.h.maintenance.tick()["started"], [])
        self.app.db.execute("UPDATE adm_maintenance SET starts_at=?, ends_at=? WHERE id=?", [time.time() - 60, time.time() + 600, w["id"]])
        self.assertEqual(self.h.maintenance.tick()["started"], [w["id"]])
        self.assertTrue(self.app.maintenance.active())
        self.assertEqual(self.h.maintenance.current(self.t)["id"], w["id"])
        # a non-admin is turned away while it is on; the notice route stays open
        self.assertEqual(self.c["student"].get("/adm/maintenance/notice")["status"], 200)
        self.app.db.execute("UPDATE adm_maintenance SET ends_at=? WHERE id=?", [time.time() - 1, w["id"]])
        self.assertEqual(self.h.maintenance.tick()["completed"], [w["id"]])
        self.assertFalse(self.app.maintenance.active())
        self.assertEqual(self.h.maintenance.get(self.t, w["id"])["status"], "completed")

    def test_ADM026_notice_only_windows_do_not_touch_the_platform_switch(self):
        w = self.sched(offset_h=2, hours=1, mode="notice")
        self.app.db.execute("UPDATE adm_maintenance SET starts_at=?, ends_at=? WHERE id=?", [time.time() - 60, time.time() + 600, w["id"]])
        self.h.maintenance.tick()
        self.assertFalse(self.app.maintenance.active())
        self.assertEqual(self.h.maintenance.current(self.t)["mode"], "notice")

    def test_ADM026_a_platform_maintenance_someone_else_turned_on_is_not_taken_over_or_switched_off(self):
        self.app.maintenance.enable(actor="ops-person", message="manual maintenance")
        w = self.sched(offset_h=48, hours=1)
        self.app.db.execute("UPDATE adm_maintenance SET starts_at=?, ends_at=? WHERE id=?", [time.time() - 60, time.time() + 600, w["id"]])
        self.h.maintenance.tick()
        self.app.db.execute("UPDATE adm_maintenance SET ends_at=? WHERE id=?", [time.time() - 1, w["id"]])
        self.h.maintenance.tick()
        self.assertTrue(self.app.maintenance.active())
        self.assertEqual(self.app.maintenance.status()["by"], "ops-person")

    def test_ADM026_missed_windows_are_marked_and_notices_go_out_once(self):
        near = self.h.maintenance.schedule(self.u["admin"], title="Patch", message="Applying security patches.", starts_at=time.time() + 25 * 3600, ends_at=time.time() + 26 * 3600)
        self.assertEqual(self.h.maintenance.tick()["notified"], [])           # 25h away: outside the 24h notice horizon
        self.app.db.execute("UPDATE adm_maintenance SET starts_at=?, ends_at=? WHERE id=?", [time.time() + 20 * 3600, time.time() + 21 * 3600, near["id"]])
        sent = self.h.maintenance.tick()["notified"]
        self.assertEqual(sent[0]["id"], near["id"])
        self.assertGreaterEqual(sent[0]["people"], 1)
        self.assertEqual(self.h.maintenance.tick()["notified"], [])
        gone = self.sched(offset_h=100, hours=1)
        self.app.db.execute("UPDATE adm_maintenance SET starts_at=?, ends_at=? WHERE id=?", [time.time() - 7200, time.time() - 3600, gone["id"]])
        self.assertEqual(self.h.maintenance.tick()["missed"], [gone["id"]])

    def test_ADM026_extend_is_limited_in_size_count_and_overlap(self):
        w = self.sched(offset_h=48, hours=2)
        self.app.db.execute("UPDATE adm_maintenance SET starts_at=?, ends_at=? WHERE id=?", [time.time() - 60, time.time() + 1800, w["id"]])
        self.h.maintenance.tick()
        M = self.h.maintenance
        with self.assertRaises(ValidationError):
            M.extend(self.u["admin"], w["id"], 1, "just a bit more")
        for _ in range(3):
            M.extend(self.u["admin"], w["id"], 10, "still migrating data")
        with self.assertRaises(Conflict):
            M.extend(self.u["admin"], w["id"], 10, "one more time please")
        self.assertEqual(self.app.maintenance.status()["ends_at"], M.get(self.t, w["id"])["ends_at"])

    def test_ADM026_cancel_needs_a_reason_and_releases_an_active_window(self):
        w = self.sched()
        with self.assertRaises(ValidationError):
            self.h.maintenance.cancel(self.u["admin"], w["id"], "no")
        self.assertEqual(self.h.maintenance.cancel(self.u["admin"], w["id"], "vendor postponed the upgrade")["status"], "cancelled")
        with self.assertRaises(Conflict):
            self.h.maintenance.cancel(self.u["admin"], w["id"], "again and again")
        self.assertEqual(self.h.maintenance.upcoming(self.t, 1000), [])

    def test_ADM026_emergency_window_starts_at_once_and_blocks_a_second(self):
        w = self.h.maintenance.emergency(self.u["admin"], message="Fixing a database fault now.", expected_minutes=30, reason="replication stopped")
        self.assertEqual((w["status"], w["kind"]), ("active", "emergency"))
        self.assertTrue(self.app.maintenance.active())
        with self.assertRaises(Conflict):
            self.h.maintenance.emergency(self.u["admin"], message="Another emergency here.", expected_minutes=30, reason="a second problem found")
        self.h.maintenance.complete(self.u["admin"], w["id"])
        self.assertFalse(self.app.maintenance.active())
        st = self.h.maintenance.stats(self.t)
        self.assertEqual((st["emergency"], st["completed"]), (1, 1))
        self.assertEqual(st["emergency_share"], 1.0)

    def test_ADM026_start_now_respects_preflight_unless_an_admin_forces_it(self):
        w = self.sched()
        with self.assertRaises(Conflict):
            self.h.maintenance.start_now(self.u["registrar"], w["id"])
        with self.assertRaises(Forbidden):
            self.h.maintenance.start_now(self.u["registrar"], w["id"], force=True)
        self.assertEqual(self.h.maintenance.start_now(self.u["admin"], w["id"], force=True)["status"], "active")

    def test_ADM026_slot_finder_proposes_the_quietest_hours_from_real_usage(self):
        # heavy daytime use on every day of the last four weeks, nothing between 02:00 and 04:00 EAT
        for day in range(28):
            base = dt.datetime.fromtimestamp(time.time() - day * DAY, EAT).replace(minute=0, second=0, microsecond=0)
            for hour in range(8, 18):
                ts = (base.replace(hour=hour)).timestamp() + 5
                if ts < time.time():
                    for _ in range(3):
                        self.app.db.insert("usage_meter", {"tenant_id": self.t, "user_id": self.u["student"].user_id, "metric": "chat.message", "quantity": 1, "created_at": ts})
        res = self.h.maintenance.suggest_slots(self.t, duration_min=120, within_days=7, count=3)
        self.assertTrue(res["reliable"])
        self.assertEqual(len(res["slots"]), 3)
        for slot in res["slots"]:
            hour = dt.datetime.fromtimestamp(slot["starts_at"], EAT).hour
            self.assertNotIn(hour, range(8, 18), slot["local"])
            self.assertEqual(slot["expected_requests"], 0.0)
        starts = [s["starts_at"] for s in res["slots"]]
        self.assertTrue(all(abs(a - b) >= 6 * 3600 for i, a in enumerate(starts) for b in starts[i + 1:]))

    def test_ADM026_slot_finder_says_so_when_there_is_little_history_and_skips_booked_windows(self):
        res = self.h.maintenance.suggest_slots(self.t, within_days=3)
        self.assertFalse(res["reliable"])
        self.assertIn("little usage history", res["note"])
        top = res["slots"][0]
        self.h.maintenance.schedule(self.u["admin"], title="Upgrade", message="A proper long message here.", starts_at=top["starts_at"], ends_at=top["ends_at"])
        self.assertNotIn(top["starts_at"], [s["starts_at"] for s in self.h.maintenance.suggest_slots(self.t, within_days=3)["slots"]])


class ConfigExport(AdmBase):
    def test_ADM029_scrub_removes_secret_keys_and_secret_looking_values_and_says_where(self):
        found = []
        out = scrub({"api_key": "abc", "nested": {"client_secret": "xyz", "note": "token sk-abcdefghijklmnop1234"}, "ok": 1, "empty_token": ""}, "", found)
        self.assertEqual(out["api_key"], "***removed***")
        self.assertEqual(out["nested"]["client_secret"], "***removed***")
        self.assertEqual(out["nested"]["note"], "***removed***")
        self.assertEqual((out["ok"], out["empty_token"]), (1, ""))
        self.assertEqual(sorted(found), ["api_key", "nested.client_secret", "nested.note"])

    def test_ADM029_export_has_every_section_a_checksum_and_no_secret_values(self):
        self.app.config.set("custom.setting", {"mode": "x", "api_token": "SHOULD-NOT-LEAK"}, tenant_id=self.t, actor="t", reason="test")
        self.h.prompts.create(self.u["admin"], "tone", "Be brief and polite when answering students.")
        self.h.prompts.approve(self.u["registrar"], "tone")
        out = self.h.config.build(self.u["admin"])
        raw = json.dumps(out["bundle"])
        self.assertNotIn("SHOULD-NOT-LEAK", raw)
        self.assertNotIn("sk-test-key-123456", raw)
        self.assertEqual(set(out["bundle"]["sections"]), {"config", "features", "providers", "models", "roles", "prompts", "eval_suites", "connectors", "retention", "schedules"})
        self.assertEqual(out["bundle"]["sections"]["config"]["custom.setting"]["api_token"], "***removed***")
        self.assertEqual(out["bundle"]["sections"]["prompts"]["tone"]["version"], 1)
        self.assertEqual(out["bundle"]["sections"]["providers"]["stub"]["kind"], "openai_compatible")
        self.assertGreaterEqual(out["bundle"]["left_out"]["secret_values_removed"], 1)
        self.assertEqual(self.h.config.history(self.t)[0]["checksum"], out["bundle"]["checksum"])

    def test_ADM029_export_can_be_limited_to_sections_and_rejects_unknown_ones(self):
        out = self.h.config.build(self.u["admin"], ["features", "config"])
        self.assertEqual(sorted(out["bundle"]["sections"]), ["config", "features"])
        with self.assertRaises(ValidationError):
            self.h.config.build(self.u["admin"], ["passwords"])

    def test_ADM029_tampering_is_detected_by_the_checksum(self):
        b = self.h.config.build(self.u["admin"], ["config"])["bundle"]
        self.assertTrue(self.h.config.check(b)["valid"])
        b["sections"]["config"]["injected"] = 1
        chk = self.h.config.check(b)
        self.assertFalse(chk["valid"])
        self.assertIn("checksum", chk["problems"][0])
        with self.assertRaises(ValidationError):
            self.h.config.check({"format": "something-else"})
        with self.assertRaises(ValidationError):
            self.h.config.plan_import(self.u["admin"], b)

    def test_ADM029_diff_shows_added_removed_and_changed_keys(self):
        self.app.config.set("custom.a", 1, tenant_id=self.t, actor="t", reason="x")
        b = self.h.config.build(self.u["admin"], ["config"])["bundle"]
        self.app.config.set("custom.a", 2, tenant_id=self.t, actor="t", reason="x")
        self.app.config.set("custom.b", 3, tenant_id=self.t, actor="t", reason="x")
        d = self.h.config.diff(self.u["admin"], b)["sections"]["config"]
        self.assertEqual(d["different"], ["custom.a"])
        self.assertEqual(d["only_in_live"], ["custom.b"])
        self.assertFalse(self.h.config.diff(self.u["admin"], b)["identical"])
        fresh = self.h.config.build(self.u["admin"], ["config"])["bundle"]
        self.assertTrue(self.h.config.diff(self.u["admin"], fresh)["identical"])

    def test_ADM029_import_applies_only_safe_sections_after_a_plan_and_a_matching_checksum(self):
        self.app.config.set("custom.a", 1, tenant_id=self.t, actor="t", reason="x")
        b = self.h.config.build(self.u["admin"], ["config", "features", "providers"])["bundle"]
        self.app.config.set("custom.a", 99, tenant_id=self.t, actor="t", reason="x")
        self.h.modules.deactivate(self.u["admin"], "adm.prompts", reason="temporary switch off")
        plan = self.h.config.plan_import(self.u["admin"], b)
        keys = {(a["section"], a["key"]) for a in plan["actions"]}
        self.assertIn(("config", "custom.a"), keys)
        self.assertIn(("features", "adm.prompts"), keys)
        self.assertEqual(plan["not_applied_automatically"], ["providers"])
        with self.assertRaises(Conflict):
            self.h.config.apply_import(self.u["admin"], b, sections=None, expected_checksum="0" * 64, reason="restore the baseline")
        with self.assertRaises(ValidationError):
            self.h.config.apply_import(self.u["admin"], b, sections=None, expected_checksum=b["checksum"], reason="short")
        res = self.h.config.apply_import(self.u["admin"], b, sections=None, expected_checksum=b["checksum"], reason="restore the baseline")
        self.assertEqual(res["failed"], [])
        self.assertEqual(self.app.config.get("custom.a", self.t), 1)
        self.assertTrue(self.app.features.is_enabled("adm.prompts", self.t))

    def test_ADM029_import_refuses_security_settings_unknown_and_protected_features_and_secret_placeholders(self):
        b = self.h.config.build(self.u["admin"], ["config", "features"])["bundle"]
        b["sections"]["config"]["sec.allow_self_approval"] = True
        b["sections"]["config"]["custom.token"] = "***removed***"
        b["sections"]["features"]["sec.audit"] = {"enabled": False, "rollout": 1.0}
        b["sections"]["features"]["made.up"] = {"enabled": True, "rollout": 1.0}
        import hashlib
        from silas.adm.operations import checksum_of
        b["checksum"] = checksum_of(b["sections"])
        plan = self.h.config.plan_import(self.u["admin"], b)
        self.assertEqual(plan["actions"], [])
        text = " ".join(plan["warnings"])
        for needle in ("security-sensitive", "protected feature 'sec.audit'", "'made.up' is not known", "was a secret"):
            self.assertIn(needle, text)

    def test_ADM029_prompt_and_suite_imports_create_drafts_needing_second_person_approval(self):
        self.h.prompts.create(self.u["admin"], "tone", "Be brief and polite when answering students.")
        self.h.prompts.approve(self.u["registrar"], "tone")
        self.h.evaluations.save_suite(self.u["admin"], "mine", [{"id": "a", "prompt": "q", "checks": [{"type": "contains", "value": "x"}]}])
        b = self.h.config.build(self.u["admin"], ["prompts", "eval_suites"])["bundle"]
        b["sections"]["prompts"]["tone"]["body"] = "Be brief, polite and accurate always."
        b["sections"]["prompts"]["fresh.one"] = {"description": "new", "body": "A brand new prompt text for testing.", "version": 1}
        b["sections"]["eval_suites"]["imported"] = {"task": "chat", "cases": [{"id": "z", "prompt": "q", "checks": [{"type": "contains", "value": "y"}]}]}
        from silas.adm.operations import checksum_of
        b["checksum"] = checksum_of(b["sections"])
        res = self.h.config.apply_import(self.u["admin"], b, sections=None, expected_checksum=b["checksum"], reason="bring over the pilot college")
        self.assertEqual(res["failed"], [])
        self.assertIn("Be brief and polite", self.h.prompts.active(self.t, "tone", ""))          # still the old text: only a draft was added
        self.assertEqual(self.h.prompts.get(self.t, "tone")["versions"][0]["status"], "draft")
        self.assertEqual(self.h.prompts.get(self.t, "fresh.one")["body"], None)
        self.assertIn("imported", [s["name"] for s in self.h.evaluations.suites(self.t)])


if __name__ == "__main__":
    unittest.main()
