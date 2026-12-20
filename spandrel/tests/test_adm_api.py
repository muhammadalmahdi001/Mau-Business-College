"""ADM001-ADM030 over HTTP: authentication, the permission matrix for every /adm route, end-to-end flows, privacy export, background jobs and health."""
import io
import json
import re
import time
import unittest
import zipfile

from silas.api.app import build_router
from tests.adm_base import AdmBase

ADM_ROUTES = [r for r in build_router().table() if r["path"].startswith("/adm/")]


def concrete(path: str) -> str:
    return re.sub(r"<\w+>", "x", path)


class Surface(AdmBase):
    def test_every_adm_feature_code_is_served_by_at_least_one_route(self):
        cited = {c for r in ADM_ROUTES for c in (r.get("codes") or [])}
        self.assertEqual({f"ADM{n:03d}" for n in range(1, 31)} - cited, set())

    def test_no_adm_route_is_public_and_every_route_names_a_permission_and_a_feature_switch(self):
        self.assertGreaterEqual(len(ADM_ROUTES), 120)
        for r in ADM_ROUTES:
            self.assertTrue(r["auth"], r)
            self.assertIn(r["permission"], ("adm.report", "adm.use", "adm.moderate", "adm.admin"), r)
            self.assertTrue(r["feature"].startswith("adm."), r)
        for r in ADM_ROUTES:
            if r["method"] in ("PUT", "POST", "PATCH", "DELETE") and r["path"] not in ("/adm/moderation/reports", "/adm/reports", "/adm/config/settings/preview", "/adm/prompts/<key>/render"):
                self.assertIn(r["permission"], ("adm.moderate", "adm.admin"), f"mutating route is open to too many roles: {r}")

    def test_unauthenticated_requests_are_refused_on_every_route(self):
        from tests.test_api import Client
        anon = Client(self.wsgi)
        for r in ADM_ROUTES:
            self.assertEqual(anon.call(r["method"], concrete(r["path"]), {} if r["method"] != "GET" else None)["status"], 401, r)

    def test_permission_matrix_students_blocked_staff_limited_admins_never_get_a_server_error(self):
        allowed = {"student": {"adm.report"}, "trainer": {"adm.report"}, "staff": {"adm.report", "adm.use"}, "registrar": {"adm.report", "adm.use", "adm.moderate"}, "admin": {"adm.report", "adm.use", "adm.moderate", "adm.admin"}}
        for role, perms in allowed.items():
            for r in ADM_ROUTES:
                body = {} if r["method"] != "GET" else None
                status = self.c[role].call(r["method"], concrete(r["path"]), body)["status"]
                if r["permission"] in perms:
                    self.assertNotIn(status, (401, 403, 500), f"{role} {r['method']} {r['path']} -> {status}")
                else:
                    self.assertEqual(status, 403, f"{role} {r['method']} {r['path']} should be forbidden, got {status}")

    def test_switching_a_feature_off_closes_its_routes(self):
        self.h.modules.deactivate(self.u["admin"], "adm.logs", reason="logs view disabled for the exam week")
        self.assertEqual(self.c["admin"].get("/adm/logs")["status"], 503)          # a switched-off feature answers "service unavailable"
        self.assertEqual(self.c["admin"].get("/adm/overview")["status"], 200)


class Flows(AdmBase):
    def test_ADM001_ADM012_dashboards_over_http(self):
        self.meter("student", n=4)
        self.call("student", cost=1.0)
        self.assertEqual(self.ok(self.c["staff"].get("/adm/overview"))["people"]["total"], 6)
        self.assertEqual(self.ok(self.c["staff"].get("/adm/usage", query="days=7"))["requests"], 4)
        self.assertEqual(self.ok(self.c["staff"].get("/adm/cost"))["total_cost"], 1.0)
        self.assertIn("overall", self.ok(self.c["staff"].get("/adm/performance")))
        self.assertEqual(self.ok(self.c["staff"].get("/adm/errors"))["model_calls"], 1)
        self.assertIn("services", self.ok(self.c["staff"].get("/adm/health")))
        self.assertTrue(self.ok(self.c["staff"].get("/adm/audit"))["chain"]["ok"])

    def test_ADM003_ADM004_user_management_flow_with_dry_run_and_audit(self):
        a = self.c["admin"]
        sid = self.u["student"].user_id
        self.assertEqual(self.ok(a.get(f"/adm/users/{sid}/role-preview", query="role=staff"))["raises_privilege"], True)
        self.assertEqual(a.call("PATCH", f"/adm/users/{sid}", {"role": "staff"})["status"], 422)               # reason missing
        out = self.ok(a.call("PATCH", f"/adm/users/{sid}", {"role": "staff", "reason": "joined the exams office"}))
        self.assertEqual(out["role"], "staff")
        dry = self.ok(a.post("/adm/users/bulk", {"user_ids": [sid, self.u["trainer"].user_id], "action": "status", "value": "inactive", "reason": "term finished"}))
        self.assertTrue(dry["dry_run"])
        self.assertEqual(self.ok(self.c["staff"].get("/adm/users/stats"))["administrators"], 2)
        self.ok(a.post(f"/adm/users/{sid}/notes", {"note": "Name corrected at registrar's request"}), 200)
        self.assertEqual(len(self.ok(a.get(f"/adm/users/{sid}"))["notes"]), 1)
        self.assertEqual(self.c["staff"].call("PATCH", f"/adm/users/{sid}", {"role": "admin", "reason": "should not work"})["status"], 403)

    def test_ADM020_report_review_and_decide_flow_and_the_reporter_can_see_who_read_it(self):
        cid, mids = self.conversation("student", ("question", "an unsafe-looking answer"))
        rep = self.ok(self.c["student"].post("/adm/moderation/reports", {"conversation_id": cid, "message_id": mids[1], "reason": "the answer looks unsafe", "category": "unsafe"}))
        mid = rep["id"]
        self.assertEqual(self.c["student"].get("/adm/moderation/queue")["status"], 403)
        self.assertEqual(len(self.ok(self.c["registrar"].get("/adm/moderation/queue"))["reports"]), 1)
        self.assertEqual(self.c["registrar"].post(f"/adm/moderation/{mid}/view", {"reason": "short"})["status"], 422)
        view = self.ok(self.c["registrar"].post(f"/adm/moderation/{mid}/view", {"reason": "reviewing a safety report"}))
        self.assertEqual(len(view["messages"]), 2)
        self.ok(self.c["registrar"].post(f"/adm/moderation/{mid}/decision", {"action": "hide_message", "note": "unsafe content removed"}))
        mine = self.ok(self.c["student"].get("/adm/moderation/mine/views"))["views"]
        self.assertEqual(mine[0]["reason"], "reviewing a safety report")
        self.assertEqual(self.c["registrar"].post(f"/adm/moderation/{mid}/decision", {"action": "dismiss"})["status"], 409)
        self.assertEqual(self.ok(self.c["staff"].get("/adm/moderation/stats"))["by_action"], {"hide_message": 1})

    def test_ADM023_prompt_lifecycle_with_two_person_approval(self):
        a, reg = self.c["admin"], self.c["registrar"]
        self.ok(a.post("/adm/prompts", {"key": "tone.main", "body": "Answer briefly and politely for {role} users.", "description": "Main tone"}))
        self.assertEqual(a.post("/adm/prompts/tone.main/approve", {})["status"], 403)                  # the author cannot approve
        self.assertEqual(self.ok(reg.post("/adm/prompts/tone.main/approve", {}))["versions"][0]["status"], "active")
        self.assertEqual(self.ok(self.c["staff"].post("/adm/prompts/tone.main/render", {"variables": {"role": "student"}}))["text"], "Answer briefly and politely for student users.")
        self.ok(a.post("/adm/prompts/tone.main/versions", {"body": "Answer briefly, politely and accurately for {role} users.", "note": "added accuracy"}))
        self.assertEqual(self.ok(self.c["staff"].get("/adm/prompts/tone.main/diff", query="a=1&b=2"))["changed"], True)
        reg.post("/adm/prompts/tone.main/approve", {})
        self.ok(a.post("/adm/prompts/tone.main/rollback", {"to_version": 1, "reason": "accuracy wording confused trainers"}))
        self.assertEqual(len(self.ok(self.c["staff"].get("/adm/prompts"))["prompts"]), 1)

    def test_ADM025_backup_flow_over_http(self):
        a = self.c["admin"]
        self.assertEqual(self.ok(a.get("/adm/backups/status"))["verdict"], "at_risk")
        run = self.ok(a.post("/adm/backups/run", {"kinds": ["database"]}))
        self.assertEqual(run["status"], "ok")
        bid = self.ok(a.get("/adm/backups"))["backups"][0]["id"]
        self.assertTrue(self.ok(a.post(f"/adm/backups/{bid}/verify", {}))["ok"])
        self.assertTrue(self.ok(a.post(f"/adm/backups/{bid}/drill", {}))["ok"])
        self.assertEqual(len(self.ok(a.get(f"/adm/backups/{bid}/runbook"))["steps"]), 9)
        plan = self.ok(a.post("/adm/backups/retention", {"daily": 1, "weekly": 0, "monthly": 0}))
        self.assertFalse(plan["applied"])
        self.assertEqual(self.ok(self.c["staff"].get("/adm/backups/runs"))["runs"][0]["status"], "ok")
        self.assertEqual(self.c["staff"].post("/adm/backups/run", {})["status"], 403)

    def test_ADM026_maintenance_blocks_ordinary_users_but_not_admins_and_the_notice_stays_readable(self):
        a = self.c["admin"]
        self.ok(a.post("/adm/maintenance/emergency", {"message": "Database repair in progress.", "expected_minutes": 30, "reason": "replication broke"}))
        self.assertEqual(self.c["student"].get("/me")["status"], 503)
        self.assertEqual(self.c["student"].get("/adm/maintenance/notice")["status"], 200)
        self.assertEqual(self.ok(self.c["student"].get("/adm/maintenance/notice"))["current"]["message"], "Database repair in progress.")
        self.assertEqual(a.get("/me")["status"], 200)
        wid = self.ok(a.get("/adm/maintenance", query="status=active"))["windows"][0]["id"]
        self.ok(a.post(f"/adm/maintenance/{wid}/extend", {"minutes": 15, "reason": "needs longer to resync"}))
        self.ok(a.post(f"/adm/maintenance/{wid}/complete", {}))
        self.assertEqual(self.c["student"].get("/me")["status"], 200)

    def test_ADM026_schedule_and_cancel_over_http_with_validation(self):
        a = self.c["admin"]
        start = time.time() + 3 * 86400
        bad = a.post("/adm/maintenance", {"title": "Upgrade", "message": "short", "starts_at": start, "ends_at": start + 3600})
        self.assertEqual(bad["status"], 422)
        w = self.ok(a.post("/adm/maintenance", {"title": "Upgrade", "message": "Upgrading the database server.", "starts_at": start, "ends_at": start + 3600}))
        self.assertEqual(self.ok(self.c["student"].get("/adm/maintenance/notice", query="hours=100"))["upcoming"][0]["id"], w["id"])
        self.assertNotIn("created_by", self.ok(self.c["student"].get("/adm/maintenance/notice", query="hours=100"))["upcoming"][0])
        self.assertEqual(a.post("/adm/maintenance", {"title": "Clash", "message": "Overlapping window attempt.", "starts_at": start + 600, "ends_at": start + 1200})["status"], 409)
        self.assertEqual(self.ok(a.post(f"/adm/maintenance/{w['id']}/cancel", {"reason": "vendor delayed the upgrade"}))["status"], "cancelled")
        self.assertEqual(len(self.ok(self.c["staff"].get("/adm/maintenance/slots"))["slots"]), 5)

    def test_ADM024_logs_over_http_and_csv_export_is_admin_only(self):
        self.call("student", ok=0, error="provider timeout")
        d = self.ok(self.c["staff"].get("/adm/logs", query="sources=model&level=warning"))
        self.assertEqual(d["returned"], 1)
        self.assertEqual(self.ok(self.c["staff"].get("/adm/logs/signatures"))["groups"], 1)
        self.assertEqual(self.c["staff"].get("/adm/logs/export")["status"], 403)
        csv = self.c["admin"].get("/adm/logs/export", query="sources=model")
        self.assertEqual(csv["status"], 200)
        self.assertIn("text/csv", csv["headers"]["Content-Type"])
        self.assertIn("provider timeout", csv["raw"].decode("utf-8-sig"))
        self.assertEqual(self.c["staff"].get("/adm/logs", query="level=loud")["status"], 422)

    def test_ADM027_ADM028_registers_over_http(self):
        s = self.ok(self.c["staff"].get("/adm/register/summary"))
        self.assertEqual(sum(s["by_status"].values()), s["total"])
        self.assertEqual(self.ok(self.c["staff"].get("/adm/register/features/ADM030"))["code"], "ADM030")
        self.assertGreaterEqual(self.ok(self.c["staff"].get("/adm/register/features/ADM030"))["route_count"], 3)
        self.assertEqual(self.c["staff"].get("/adm/register/features/NOPE001")["status"], 404)
        drift = self.ok(self.c["staff"].get("/adm/register/drift"))
        self.assertEqual([p for p in drift["problems"] if p["kind"] in ("unknown_code", "file_missing")], [])
        self.assertIn("verdict", self.ok(self.c["staff"].get("/adm/dependencies")))
        self.assertIn("systems", self.ok(self.c["staff"].get("/adm/dependencies/external")))
        csv = self.c["staff"].get("/adm/register/export", query="module=ADM")
        self.assertIn("ADM001", csv["raw"].decode("utf-8-sig"))

    def test_ADM029_export_diff_import_round_trip_over_http(self):
        a = self.c["admin"]
        self.ok(a.put("/adm/config/settings/adm.reports_keep", {"value": 11, "reason": "keep eleven reports"}))
        exp = self.ok(a.post("/adm/config/export", {"sections": ["config", "features"]}))
        bundle = exp["bundle"]
        self.ok(a.put("/adm/config/settings/adm.reports_keep", {"value": 3, "reason": "keep only three reports"}))
        diff = self.ok(a.post("/adm/config/diff", {"bundle": bundle}))
        self.assertIn("adm.reports_keep", diff["sections"]["config"]["different"])
        plan = self.ok(a.post("/adm/config/import/plan", {"bundle": bundle}))
        self.assertTrue(plan["actions"])
        self.assertEqual(a.post("/adm/config/import/apply", {"bundle": bundle, "expected_checksum": "f" * 64, "reason": "restore the baseline"})["status"], 409)
        res = self.ok(a.post("/adm/config/import/apply", {"bundle": bundle, "expected_checksum": bundle["checksum"], "reason": "restore the baseline"}))
        self.assertEqual(res["failed"], [])
        self.assertEqual(self.app.config.get("adm.reports_keep", self.t), 11)
        self.assertEqual(len(self.ok(a.get("/adm/config/exports"))["exports"]), 1)
        self.assertEqual(self.c["registrar"].post("/adm/config/export", {})["status"], 403)

    def test_ADM030_report_build_list_download_and_compare_over_http(self):
        self.meter("student", n=5)
        r1 = self.ok(self.c["staff"].post("/adm/reports", {"kind": "weekly"}))
        r2 = self.ok(self.c["staff"].post("/adm/reports", {"kind": "weekly"}))
        self.assertEqual(self.ok(self.c["staff"].get("/adm/reports", query="kind=weekly"))["reports"][0]["id"], r2["id"])
        cmp = self.ok(self.c["staff"].get("/adm/reports/compare", query=f"a={r1['id']}&b={r2['id']}"))
        self.assertEqual(cmp["metrics"]["requests"]["verdict"], "same")
        docx = self.c["staff"].get(f"/adm/reports/{r1['id']}/download", query="format=docx")
        self.assertEqual(docx["status"], 200)
        self.assertEqual(docx["raw"][:2], b"PK")
        self.assertEqual(self.c["staff"].get(f"/adm/reports/{r1['id']}/download", query="format=exe")["status"], 422)
        self.assertEqual(self.ok(self.c["staff"].get("/adm/reports/trend", query="kind=weekly&metric=requests"))["points"], 2)
        self.assertEqual(self.c["staff"].post("/adm/reports", {"kind": "yearly"})["status"], 422)

    def test_ADM008_key_values_never_appear_in_any_response(self):
        a = self.c["admin"]
        self.ok(a.put(f"/adm/keys/{self.prov['id']}", {"secret": "sk-live-ABCDEFGHIJKLMNOP", "label": "rotated"}))
        for path in ("/adm/keys", "/adm/providers", "/adm/models", f"/adm/keys/expiring", "/adm/config/settings", "/adm/dependencies/external"):
            self.assertNotIn("ABCDEFGHIJKLMNOP", a.get(path)["raw"].decode(), path)
        self.assertEqual(self.c["staff"].get("/adm/keys")["status"], 403)
        exp = a.post("/adm/config/export", {})
        self.assertNotIn("ABCDEFGHIJKLMNOP", exp["raw"].decode())

    def test_ADM009_ADM010_ADM011_module_switches_over_http(self):
        a = self.c["admin"]
        mods = self.ok(self.c["staff"].get("/adm/modules"))
        self.assertTrue(mods["modules"])
        self.assertEqual(a.post("/adm/features/adm.prompts/deactivate", {"reason": "x"})["status"], 422)
        self.ok(a.post("/adm/features/adm.prompts/deactivate", {"reason": "prompt freeze during exams"}))
        self.assertEqual(self.c["staff"].get("/adm/prompts")["status"], 503)
        self.ok(a.post("/adm/features/adm.prompts/activate", {"reason": "exams are over now", "rollout": 1.0}))
        self.assertEqual(self.c["staff"].get("/adm/prompts")["status"], 200)
        hist = self.ok(self.c["staff"].get("/adm/features/history", query="feature=adm.prompts"))["history"]
        self.assertEqual([h["action"] for h in hist][:2], ["activate", "deactivate"])
        self.assertEqual(a.post("/adm/features/sec.audit/deactivate", {"reason": "reduce the noise please"})["status"], 409)


class Platform(AdmBase):
    def test_privacy_export_lists_what_administration_holds_about_a_person_and_the_reader_log_is_not_erasable(self):
        cid, mids = self.conversation("student")
        mid = self.h.moderation.report(self.u["student"], cid, reason="please review this chat", category="other")["id"]
        self.h.moderation.view(self.u["registrar"], mid, "reviewing the report as asked")
        self.h.users.add_note(self.u["admin"], self.u["student"].user_id, "Asked about transcripts")
        z = zipfile.ZipFile(io.BytesIO(self.app.privacy.export(self.u["student"], ["adm"])))
        names = z.namelist()
        self.assertIn("adm/who_read_my_conversations.json", names)
        views = json.loads(z.read("adm/who_read_my_conversations.json"))
        self.assertEqual(views["count"], 1)
        self.assertEqual(json.loads(z.read("adm/moderation_reports_i_made.json"))["count"], 1)
        notes = json.loads(z.read("adm/administrator_notes_about_me.json"))
        self.assertEqual(notes["count"], 1)
        self.assertNotIn("author", notes["records"][0])
        plan = self.app.privacy.plan(self.u["student"], ["adm"])
        actions = {a["dataset"]: a["action"] for a in plan["actions"]}
        self.assertEqual(actions["who_read_my_conversations"], "keep")
        self.assertEqual(actions["moderation_reports_i_made"], "anonymise")

    def test_background_jobs_are_registered_and_scheduled_and_run_cleanly(self):
        for name in ("adm.maintenance", "adm.logs", "adm.backup", "adm.reports"):
            self.assertIn(name, self.app.jobs.handlers)
            self.assertTrue(self.app.db.one("SELECT 1 FROM scheduled_tasks WHERE name=?", [name]), name)
        for name in ("adm.maintenance", "adm.logs", "adm.backup", "adm.reports"):
            out = self.app.jobs.handlers[name](type("J", (), {"payload": {}})())
            self.assertIsInstance(out, dict, name)
        self.assertTrue(self.h.backups.inventory(self.t)["count"] >= 1)
        self.assertEqual(len(self.h.reports.list(self.t)), 2)

    def test_adm_health_check_is_registered_and_turns_degraded_only_after_a_failed_backup(self):
        before = self.app.health.run_all()["checks"]["adm"]
        self.assertEqual(before["status"], "healthy")
        self.assertEqual(before["backups"], "at_risk")                      # reported, but a missing first backup is not by itself an outage
        self.app.db.insert("adm_backup_runs", {"id": "bkr_x", "tenant_id": self.t, "kinds": "[]", "status": "failed", "started_at": time.time()})
        self.assertEqual(self.app.health.run_all()["checks"]["adm"]["status"], "degraded")


if __name__ == "__main__":
    unittest.main()
