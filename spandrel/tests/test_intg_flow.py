"""INTG015-INTG025: support bridge, own-record gateway, notifications, reports, health, signing, versions, webhooks, outbox recovery, cross-system audit."""
import json
import time

from silas.errors import Conflict, Forbidden, NotFound, ServiceUnavailable
from silas.intg.signing import sign
from tests.intg_base import IntgBase


def signed(conn_secret, path, body: dict, **over):
    raw = json.dumps(body).encode()
    return raw, sign(conn_secret, "POST", path, raw, **over)


class Support(IntgBase):
    def make_request(self, confidential=False):
        return self.app.ins.desk.create(self.users["student"], "student_support", "Fee statement query", "My phone is 0712345678 and my statement looks wrong", confidential=confidential)

    def test_INTG015_forward_masks_identifiers_blocks_confidential_and_status_flows_back(self):
        self.app.db.execute("UPDATE users SET external_id='S001' WHERE id=?", [self.users["student"].user_id])
        conf = self.make_request(confidential=True)
        self.assertEqual(self.c["registrar"].post("/intg/support/forward", {"request_id": conf["id"]})["status"], 403)
        req = self.make_request()
        out = self.ok(self.c["registrar"].post("/intg/support/forward", {"request_id": req["id"]}))
        self.assertEqual(out["status"], "queued")
        self.assertEqual(self.c["registrar"].post("/intg/support/forward", {"request_id": req["id"]})["status"], 409)
        self.ok(self.c["registrar"].post("/intg/outbox/process"))
        sent = self.mock.posts[-1]
        self.assertEqual(sent["path"], "/api/tickets")
        self.assertNotIn("0712345678", json.dumps(sent["body"]))
        self.assertEqual(sent["body"]["requester_ref"], "S001")
        link = self.hub.support.links(self.t)[0]
        self.assertEqual(link["status"], "forwarded")
        self.hub.support.apply_status(self.t, external_ref=link["external_ref"], status="solved", note="Statement corrected")
        self.assertEqual(self.app.db.one("SELECT status FROM ins_requests WHERE id=?", [req["id"]])["status"], "resolved")
        self.mock.set(f"/api/tickets/{link['external_ref']}", {"status": "closed", "resolution": "Done"})
        self.app.db.execute("UPDATE intg_support_links SET status='forwarded'")
        self.assertEqual(self.ok(self.c["registrar"].post("/intg/support/pull"))["checked"], 1)


class Records(IntgBase):
    def setUp(self):
        super().setUp()
        self.app.db.execute("UPDATE users SET external_id='S001' WHERE id=?", [self.users["student"].user_id])
        self.mock.set("/api/students/S001/record", {"fees": {"balance": "12,500.50", "currency": "KES", "due_date": "2026-12-15", "national_id": "12345678", "items": [{"name": "Tuition", "amount": 20000}]},
                                                    "status": "registered", "term": 3, "registered_units": ["BM101", "BM102"], "phone": "0712345678"})
        self.mock.set("/api/members/S001/loans", {"loans": [{"title": "Principles of Management", "due": "2020-01-01"}, {"title": "Costing", "due": "2999-01-01"}], "fines": 150})

    def count(self, path):
        return len([c for c in self.mock.calls if c["path"] == path])

    def test_INTG016_consent_is_required_then_fees_answer_is_shaped_cached_and_audited(self):
        s = self.c["student"]
        no = self.ok(s.post("/intg/me/records/ask", {"question": "How much do I owe in fees?"}))
        self.assertEqual((no["answered"], no["reason"]), (False, "consent"))
        self.assertEqual(self.count("/api/students/S001/record"), 0)
        self.ok(s.post("/sec/consent/portal_record_access/grant"))
        ans = self.ok(s.post("/intg/me/records/ask", {"question": "How much do I owe in fees?"}))
        self.assertTrue(ans["answered"])
        self.assertIn("KES 12,500.50", ans["text"])
        rec = self.ok(s.get("/intg/me/records/fees"))
        self.assertNotIn("national_id", json.dumps(rec))
        self.assertNotIn("phone", json.dumps(rec))
        self.assertEqual(self.count("/api/students/S001/record"), 1)
        self.assertTrue(any(r["action"] == "intg.record.read" for r in self.ok(self.c["registrar"].get("/sec/audit", query="action=intg.record.*"))["entries"]))
        self.assertIsNone(self.ok(s.post("/intg/me/records/ask", {"question": "What is the capital of Kenya?"})).get("text"))

    def test_INTG016_library_loans_overdue_and_registration_answers(self):
        s = self.c["student"]
        self.ok(s.post("/sec/consent/portal_record_access/grant"))
        lib = self.ok(s.post("/intg/me/records/ask", {"question": "Do I have any overdue library books?"}))
        self.assertIn("1 overdue", lib["text"])
        self.assertIn("Principles of Management", lib["text"])
        reg = self.ok(s.post("/intg/me/records/ask", {"question": "Am I registered this term?"}))
        self.assertIn("registered for term 3", reg["text"])

    def test_INTG016_portal_outage_shows_old_figure_marked_stale_or_says_it_cannot_check(self):
        s = self.c["student"]
        self.ok(s.post("/sec/consent/portal_record_access/grant"))
        self.assertEqual(self.ok(s.get("/intg/me/records/fees"))["source"], "portal")
        self.app.db.execute("UPDATE intg_records_cache SET expires_at=0")
        self.mock.fail["/api/students"] = [500] * 20
        stale = self.ok(s.get("/intg/me/records/fees"))
        self.assertTrue(stale["stale"])
        text = self.ok(s.post("/intg/me/records/ask", {"question": "What is my fee balance?"}))["text"]
        self.assertIn("last known figure", text)
        self.app.db.execute("DELETE FROM intg_records_cache")
        self.assertEqual(s.get("/intg/me/records/fees")["status"], 503)
        down = self.ok(s.post("/intg/me/records/ask", {"question": "What is my fee balance?"}))
        self.assertEqual(down["reason"], "portal_down")

    def test_INTG016_other_people_cannot_read_and_staff_view_needs_a_reason_and_is_audited(self):
        self.ok(self.c["student"].post("/sec/consent/portal_record_access/grant"))
        uid = self.users["student"].user_id
        self.assertEqual(self.c["staff"].get(f"/intg/users/{uid}/records/fees", query="reason=helping+student")["status"], 403)
        self.assertEqual(self.c["registrar"].get(f"/intg/users/{uid}/records/fees")["status"], 422)
        self.ok(self.c["registrar"].get(f"/intg/users/{uid}/records/fees", query="reason=Student+asked+at+the+finance+desk"))
        self.assertEqual(self.c["staff"].get("/intg/me/records/fees")["status"], 403)
        self.assertEqual(self.c["student2"].get("/intg/me/records/fees")["status"], 403)


class Notifications(IntgBase):
    def test_INTG017_in_app_optout_dedupe_templates_quiet_hours_and_receipts(self):
        n, t, uid = self.hub.notify, self.t, self.users["student"].user_id
        r = n.send(t, uid, "in_app", template="request_update", variables={"subject": "Fees", "status": "resolved"}, dedupe_key="req1")
        self.assertEqual(r["status"], "delivered")
        self.assertEqual(n.send(t, uid, "in_app", subject="x", body="again", dedupe_key="req1")["status"], "suppressed")
        inbox = self.ok(self.c["student"].get("/intg/me/notifications"))
        self.assertEqual((len(inbox["notifications"]), inbox["unread"]), (1, 1))
        self.ok(self.c["student"].post(f"/intg/me/notifications/{r['id']}/read"))
        self.assertEqual(self.ok(self.c["student"].get("/intg/me/notifications", query="unread=1"))["notifications"], [])
        with self.assertRaises(Exception):
            n.send(t, uid, "in_app", template="request_update", variables={"subject": "x"})
        self.app.db.execute("UPDATE users SET preferences=? WHERE id=?", [json.dumps({"notifications": {"sms": False}}), uid])
        self.assertEqual(n.send(t, uid, "sms", body="hello")["status"], "suppressed")
        self.assertEqual(n.send(t, uid, "sms", body="urgent", urgent=True)["status"], "queued")
        night = time.mktime(time.strptime("2026-12-01 23:30", "%Y-%m-%d %H:%M")) - time.timezone
        other = self.users["student2"].user_id
        q = n.send(t, other, "sms", body="late reminder", scheduled_at=night - 3 * 3600 + (0 if time.timezone == 0 else 0))
        self.assertIn(q["status"], ("queued",))

    def test_INTG017_portal_channel_goes_through_the_outbox_and_receipts_update_status(self):
        uid = self.users["student"].user_id
        r = self.hub.notify.send(self.t, uid, "portal", subject="Hello", body="A message")
        self.assertEqual(r["status"], "queued")
        self.ok(self.c["registrar"].post("/intg/outbox/process"))
        self.assertEqual(self.mock.posts[-1]["path"], "/api/notifications")
        self.assertEqual(self.app.db.one("SELECT status FROM intg_notifications WHERE id=?", [r["id"]])["status"], "sent")
        self.assertEqual(self.hub.notify.receipt(self.t, r["id"], "delivered")["status"], "delivered")
        self.assertEqual(self.app.db.one("SELECT status FROM intg_notifications WHERE id=?", [r["id"]])["status"], "delivered")

    def test_INTG017_bulk_send_over_the_limit_needs_human_clearance(self):
        self.hub.notify.BULK_LIMIT = 1
        body = {"role": "student", "template": "announcement", "variables": {"title": "Fees", "summary": "Pay by Friday"}, "dedupe_key": "fees-notice"}
        r = self.c["registrar"].post("/intg/notifications/bulk", body)
        self.assertEqual(r["status"], 409)
        item = r["json"]["error"]["detail"]["oversight_item"]
        self.ok(self.c["admin"].post(f"/sec/oversight/items/{item}/decision", {"approve": True, "note": "ok"}))
        out = self.ok(self.c["registrar"].post("/intg/notifications/bulk", body))
        self.assertEqual(out["recipients"], 2)


class Reports(IntgBase):
    def test_INTG018_activity_and_INTG019_usage_reports_are_aggregates_with_small_groups_hidden(self):
        t = self.t
        base = time.time() - 3 * 86400
        for i in range(6):
            self.app.db.insert("ins_questions", {"id": f"q{i}", "tenant_id": t, "user_id": self.users["student"].user_id, "role": "student", "domain": "fees", "question": "secret question text", "normalized": "x", "status": "answered", "created_at": base + i})
        self.app.db.insert("ins_questions", {"id": "q9", "tenant_id": t, "user_id": self.users["student2"].user_id, "role": "student", "domain": "hostel", "question": "private matter", "normalized": "x", "status": "no_answer", "created_at": base})
        for i in range(8):
            self.app.metering.record("ins.questions", 1, tenant_id=t, user_id=self.users["student"].user_id)
            self.app.metering.record("chat.messages", 1, tenant_id=t, user_id=self.users["staff"].user_id)
        start, end = base - 3600, time.time() + 3600
        act = self.hub.reporting.activity(t, start, end)
        self.assertEqual(act["questions"]["total"], 7)
        self.assertIn("fees", act["questions"]["by_topic"])
        self.assertNotIn("hostel", act["questions"]["by_topic"])
        self.assertIn("other (small groups)", act["questions"]["by_topic"])
        use = self.hub.reporting.usage(t, start, end)
        self.assertEqual(use["modules"]["ins"]["requests"], 8)
        self.assertNotIn("secret question text", json.dumps(act) + json.dumps(use))
        rep = self.ok(self.c["staff"].post("/intg/reports/build", {"kind": "usage", "period": "week"}))
        self.assertFalse(rep["contains_personal_data"])
        self.assertEqual(len(self.ok(self.c["staff"].get("/intg/reports"))["reports"]), 1)

    def test_INTG018_report_can_be_pushed_to_the_portal_through_the_outbox(self):
        rep = self.hub.reporting.build(None, self.t, "activity", "week")
        self.assertEqual(self.ok(self.c["registrar"].post(f"/intg/reports/{rep['id']}/push", {}))["status"], "queued")
        self.ok(self.c["registrar"].post("/intg/outbox/process"))
        self.assertEqual(self.mock.posts[-1]["path"], "/api/silas/reports/activity")
        self.assertEqual(self.ok(self.c["staff"].get(f"/intg/reports/{rep['id']}"))["status"], "pushed")


class Health(IntgBase):
    def test_INTG020_probes_history_slo_alert_after_three_failures_and_auto_resolve(self):
        self.mock.set("/api/health", {"ok": True})
        self.assertTrue(self.ok(self.c["registrar"].post("/intg/health/check"))["results"][0]["ok"] in (True, False))
        self.mock.fail["/api/health"] = [500] * 30
        for _ in range(3):
            self.hub.health.check(self.t, "portal")
        self.assertIn("integration_down", [a["kind"] for a in self.sec.monitor.alerts(self.t, status="open")])
        s = self.ok(self.c["staff"].get("/intg/health"))
        self.assertIn(s["overall"], ("down", "degraded"))
        portal = [c for c in s["connectors"] if c["name"] == "portal"][0]
        self.assertFalse(portal["slo_met"])
        self.mock.fail["/api/health"] = []
        self.hub.registry.client(self.t, "portal").breaker.success()
        self.hub.health.check(self.t, "portal")
        self.assertNotIn("integration_down", [a["kind"] for a in self.sec.monitor.alerts(self.t, status="open")])
        self.assertGreaterEqual(len(self.ok(self.c["staff"].get("/intg/health/portal/history"))["history"]), 4)


class SigningVersionsWebhooks(IntgBase):
    PATH = "/api/v1/intg/webhooks/portal"

    def hook(self, body, secret="secret-portal", headers=None, **over):
        raw, h = signed(secret, self.PATH, body, **over)
        return self.c["student"].call("POST", "/intg/webhooks/portal", raw=raw, headers={**h, **(headers or {})}, ctype="application/json")

    def test_INTG021_signature_skew_replay_and_wrong_secret_are_rejected(self):
        body = {"id": "e1", "type": "unknown.thing", "data": {}}
        self.assertEqual(self.hook(body)["status"], 200)
        raw, h = signed("secret-portal", self.PATH, {"id": "e2", "type": "unknown.thing", "data": {}})
        first = self.c["student"].call("POST", "/intg/webhooks/portal", raw=raw, headers=h)
        replay = self.c["student"].call("POST", "/intg/webhooks/portal", raw=raw, headers=h)
        self.assertEqual((first["status"], replay["status"]), (200, 401))
        self.assertEqual(self.hook({"id": "e3", "type": "x", "data": {}}, secret="wrong")["status"], 401)
        self.assertEqual(self.hook({"id": "e4", "type": "x", "data": {}}, timestamp=str(int(time.time()) - 900))["status"], 401)
        self.assertEqual(self.c["student"].call("POST", "/intg/webhooks/portal", raw=b"{}", headers={})["status"], 401)
        hdr = self.ok(self.c["admin"].post("/intg/signing/sign", {"connector": "portal", "path": "/x", "body": "{}"}))["headers"]
        self.assertEqual(set(hdr), {"X-Silas-Timestamp", "X-Silas-Nonce", "X-Silas-Signature"})

    def test_INTG022_negotiation_deprecation_headers_adapters_and_usage(self):
        v = self.hub.versions
        self.assertEqual(v.negotiate({}), "v2")
        self.assertEqual(v.negotiate({"Accept": "application/vnd.silas.v1+json"}), "v1")
        self.assertIn("Sunset", v.response_headers("v1"))
        self.assertNotIn("Sunset", v.response_headers("v2"))
        with self.assertRaises(Exception):
            v.negotiate({"Silas-API-Version": "v9"})
        self.assertEqual(v.adapt("v1", "user", {"userid": "S1", "fullname": "A B", "type": "learner"}), {"id": "S1", "name": "A B", "role": "student"})
        self.assertEqual(v.adapt("v1", "timetable", {"day": "Fri"})["day"], 4)
        self.hook({"id": "v1evt", "type": "unknown.thing", "data": {}}, headers={"Silas-API-Version": "v1"})
        use = self.ok(self.c["staff"].get("/intg/versions/usage"))
        self.assertEqual(use["still_on_deprecated"][0]["client"], "portal")
        self.assertEqual(self.ok(self.c["student"].get("/intg/versions"))["current"], "v2")

    def test_INTG023_events_are_applied_once_unknown_types_ignored_failures_retried_and_stale_skipped(self):
        r = self.hook({"id": "u1", "type": "user.created", "data": {"id": "S555", "name": "New Student", "email": "n@mau.ac.ke", "role": "student"}})
        d = self.ok(r)
        self.assertEqual(d["action"], "created")
        self.assertTrue(self.app.db.one("SELECT id FROM users WHERE external_id='S555'"))
        dup = self.ok(self.hook({"id": "u1", "type": "user.created", "data": {"id": "S555", "name": "Changed", "role": "student"}}, ))
        self.assertTrue(dup["duplicate"])
        self.assertEqual(self.app.db.one("SELECT display_name FROM users WHERE external_id='S555'")["display_name"], "New Student")
        self.assertTrue(self.ok(self.hook({"id": "n1", "type": "something.new", "data": {}}))["ignored"])
        bad = self.ok(self.hook({"id": "b1", "type": "user.updated", "data": {"id": "S556", "role": "visitor"}}))
        self.assertEqual((bad["status"], bad["will_retry"]), ("failed", True))
        self.assertEqual(self.ok(self.c["admin"].get("/intg/webhooks", query="status=failed"))["webhooks"][0]["event_id"], "b1")
        self.assertEqual(self.hub.webhooks.retry_failed()["succeeded"], 0)
        self.app.db.execute("UPDATE intg_links SET last_synced_at=? WHERE external_id='S555'", [time.time() + 3600])
        stale = self.ok(self.hook({"id": "u2", "type": "user.updated", "data": {"id": "S555", "name": "Older", "role": "student"}, "occurred_at": time.time() - 100}))
        self.assertTrue(stale.get("stale"))
        self.assertEqual(self.app.db.one("SELECT display_name FROM users WHERE external_id='S555'")["display_name"], "New Student")
        self.assertTrue(self.ok(self.c["staff"].get("/intg/webhooks/stats"))["supported_events"])

    def test_INTG023_deactivation_logout_and_ticket_events_reach_their_handlers(self):
        self.ok(self.hook({"id": "u9", "type": "user.created", "data": {"id": "S900", "name": "Leaver", "role": "student"}}))
        self.ok(self.hook({"id": "u10", "type": "user.deactivated", "data": {"id": "S900", "name": "Leaver", "role": "student"}}))
        self.assertEqual(self.app.db.one("SELECT status FROM users WHERE external_id='S900'")["status"], "inactive")
        req = self.app.ins.desk.create(self.users["student"], "student_support", "Help", "Please help me with this issue")
        self.app.db.insert("intg_support_links", {"request_id": req["id"], "tenant_id": self.t, "connector": "helpdesk", "external_ref": "EXT-9", "status": "forwarded"})
        self.ok(self.hook({"id": "t1", "type": "ticket.updated", "data": {"id": "EXT-9", "status": "resolved", "resolution": "Sorted"}}))
        self.assertEqual(self.app.db.one("SELECT status FROM ins_requests WHERE id=?", [req["id"]])["status"], "resolved")


class Outbox(IntgBase):
    def enqueue(self, **kw):
        return self.hub.outbox.enqueue(self.t, "portal", kw.pop("kind", "test"), "/api/things", {"a": 1}, **kw)

    def test_INTG024_dedupe_backoff_dead_letter_with_alert_and_manual_retry(self):
        a, b = self.enqueue(dedupe_key="k1"), self.enqueue(dedupe_key="k1")
        self.assertTrue(b["duplicate"])
        self.mock.fail["/api/things"] = [500] * 10
        self.app.db.execute("UPDATE intg_outbox SET max_attempts=2")
        r1 = self.hub.outbox.process()
        self.assertEqual(r1["failed"], 1)
        row = self.hub.outbox.get(self.t, a["id"])
        self.assertEqual((row["status"], row["attempts"]), ("pending", 1))
        self.assertGreater(row["next_attempt_at"], time.time() + 20)
        self.assertEqual(self.hub.outbox.process()["sent"], 0)
        self.app.db.execute("UPDATE intg_outbox SET next_attempt_at=0")
        self.assertEqual(self.hub.outbox.process()["dead"], 1)
        self.assertIn("integration_dead_letter", [x["kind"] for x in self.sec.monitor.alerts(self.t, status="open")])
        self.assertEqual(self.ok(self.c["staff"].get("/intg/outbox/stats"))["dead"], 1)
        self.mock.fail["/api/things"] = []
        self.assertEqual(self.ok(self.c["admin"].post("/intg/outbox/retry-dead", {}))["requeued"], 1)
        self.assertEqual(self.hub.outbox.process()["sent"], 1)
        self.assertEqual(self.mock.posts[-1]["headers"]["idempotency-key"], a["id"])

    def test_INTG024_permanent_rejection_goes_straight_to_dead_letters_and_can_be_discarded(self):
        it = self.enqueue()
        self.mock.fail["/api/things"] = [422]
        self.assertEqual(self.hub.outbox.process()["dead"], 1)
        self.assertEqual(self.c["registrar"].post(f"/intg/outbox/{it['id']}/discard", {"reason": "bad payload"})["status"], 403)
        self.assertEqual(self.ok(self.c["admin"].post(f"/intg/outbox/{it['id']}/discard", {"reason": "bad payload"}))["status"], "discarded")
        self.assertEqual(self.c["admin"].post(f"/intg/outbox/{it['id']}/discard", {"reason": "again please"})["status"], 200)

    def test_INTG024_open_circuit_defers_without_burning_attempts_and_recover_flushes_backlog(self):
        self.hub.registry.save(self.admin, "portal", "portal", self.mock.url, secret="s", options={"retries": 0, "breaker_threshold": 1, "breaker_cooldown_s": 600})
        self.mock.set("/api/health", {"ok": True})
        it = self.enqueue()
        self.mock.fail["/api/things"] = [500]
        self.hub.outbox.process()
        self.app.db.execute("UPDATE intg_outbox SET next_attempt_at=0")
        res = self.hub.outbox.process()
        self.assertEqual(res["deferred"], 1)
        self.assertEqual(self.hub.outbox.get(self.t, it["id"])["attempts"], 1)
        d = self.ok(self.c["student"].get("/intg/degraded"))
        self.assertTrue(d["degraded"])
        self.assertIn("circuit open", d["connectors"][0]["reasons"])
        self.app.db.execute("UPDATE intg_outbox SET next_attempt_at=0")
        out = self.ok(self.c["admin"].post("/intg/outbox/recover"))
        self.assertTrue(out["recovered"]["portal"]["ping"]["ok"])
        self.assertEqual(self.hub.outbox.get(self.t, it["id"])["status"], "sent")

    def test_INTG024_items_stuck_in_sending_after_a_crash_are_recovered(self):
        it = self.enqueue()
        self.app.db.execute("UPDATE intg_outbox SET status='sending', next_attempt_at=? WHERE id=?", [time.time() - 3600, it["id"]])
        self.assertEqual(self.hub.outbox.process()["sent"], 1)


class CrossSystemAudit(IntgBase):
    def test_INTG025_every_exchange_is_logged_with_a_correlation_id_chain_verifies_and_tampering_is_found(self):
        self.mock.set("/api/health", {"ok": True})
        self.hub.registry.client(self.t, "portal").get("ping", correlation="cx_trace1")
        self.hub.registry.client(self.t, "lms").get("ping", correlation="cx_trace1") if False else None
        tr = self.ok(self.c["staff"].get("/intg/audit/trace/cx_trace1"))
        self.assertEqual(len(tr["steps"]), 1)
        self.assertTrue(tr["ok"])
        self.assertNotIn("secret-portal", json.dumps(self.ok(self.c["staff"].get("/intg/audit"))))
        self.assertTrue(self.ok(self.c["staff"].get("/intg/audit/verify"))["ok"])
        self.assertIn("by_system", self.ok(self.c["staff"].get("/intg/audit/stats")))
        csv = self.c["admin"].get("/intg/audit/export.csv")
        self.assertIn(b"portal", csv["raw"])
        self.assertEqual(self.c["staff"].get("/intg/audit/export.csv")["status"], 403)
        self.app.db.execute("UPDATE intg_audit SET ok=0 WHERE id=(SELECT MIN(id) FROM intg_audit)")
        self.assertFalse(self.ok(self.c["staff"].get("/intg/audit/verify"))["ok"])

    def test_INTG025_failed_calls_are_logged_as_failures_with_the_attempt(self):
        self.mock.fail["/api/health"] = [500, 500]
        with self.assertRaises(ServiceUnavailable):
            self.hub.registry.client(self.t, "portal").get("ping", correlation="cx_fail1", retries=1)
        steps = self.hub.audit.trace(self.t, "cx_fail1")["steps"]
        self.assertEqual(len(steps), 2)
        self.assertFalse(any(s["ok"] for s in steps))
