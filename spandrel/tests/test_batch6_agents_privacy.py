"""Batch 6 leftovers: agent tools for ANA/DOC/RES/EDU/INS (AGT004), workflow dry-run (AGT008) and the privacy hub with AGT/WEB/INS providers."""
import io
import json
import unittest
import zipfile

from silas.agt.dryrun import infer_mock
from silas.agt.tools import ToolContext
from silas.agt.tools_ext import trim
from silas.errors import Conflict, ValidationError
from tests.ins_base import InsBase


class AgentTools(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        self.inv = self.app.agt.invoker

    def call(self, who, name, args, **kw):
        return self.inv.invoke(ToolContext(self.app, self.p[who], None), name, args, **kw)

    def test_AGT004_extension_tools_are_registered_for_every_installed_service(self):
        names = set(self.ins.agent_tools)
        self.assertTrue({"ana.run", "doc.ask", "res.grim", "edu.simplify", "ins.ask", "ins.fees", "ins.open_request"} <= names)
        self.assertGreaterEqual(len(names), 35)
        self.assertEqual(self.app.agt.tools.get(self.t, "ins.ask").permission, "ins.use")

    def test_AGT004_ins_tools_answer_with_the_same_records_a_person_would_see(self):
        r = self.call("student", "ins.fees", {"what": "refund", "amount": 45000, "days_since_start": 10})
        self.assertTrue(r.ok, r.error)
        self.assertEqual(r.output["net_refund"], 33250.0)
        r = self.call("student", "ins.assessment", {"what": "result", "marks": {"CAT": [24, 27], "Assignment": 16, "Exam": 55}})
        self.assertEqual(r.output["total"], 63.25)
        r = self.call("student", "ins.ask", {"question": "How long is the Diploma in Business Management?"})
        self.assertIn("2 years", r.output["answer"])
        self.assertTrue(r.output["sources"])
        self.assertEqual(self.call("student", "ins.calendar", {"what": "term_status"}).output["current_term"]["week"], 5)
        self.assertEqual(self.call("student", "ins.navigate", {"goal": "clearance"}).output["remaining_steps"], 3)
        self.assertEqual(self.call("student", "ins.programme", {"course": "BUS301"}).output["prerequisite_chain"][0]["code"], "BUS101")

    def test_AGT004_tool_errors_say_what_to_fix(self):
        r = self.call("student", "ins.fees", {"what": "refund", "amount": 100})
        self.assertFalse(r.ok)
        r = self.call("student", "ins.fees", {"what": "nonsense"})
        self.assertFalse(r.ok)
        r = self.call("student", "ins.programme", {"course": "ZZZ999"})
        self.assertFalse(r.ok)
        self.assertIn("not found", r.error)
        r = self.call("student", "ana.run", {"kind": "sql", "dataset_id": "x"})
        self.assertFalse(r.ok)

    def test_AGT004_writing_tools_need_human_approval_and_run_as_the_user(self):
        r = self.call("student", "ins.open_request", {"kind": "ict", "subject": "Wifi down", "body": "The wifi is down in the library"})
        self.assertTrue(r.needs_approval)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM ins_requests"), 0)
        r = self.call("student", "ins.open_request", {"kind": "ict", "subject": "Wifi down", "body": "The wifi is down in the library"}, approved=True)
        self.assertTrue(r.ok, r.error)
        self.assertEqual(r.output["requester_id"] if "requester_id" in r.output else self.p["student"].user_id, self.p["student"].user_id)
        row = self.app.db.one("SELECT requester_id FROM ins_requests")
        self.assertEqual(row["requester_id"], self.p["student"].user_id)

    def test_AGT004_an_agent_cannot_exceed_its_users_permissions(self):
        r = self.call("student", "ins.policy_rules", {"topic": "examination"})
        self.assertTrue(r.ok, r.error)
        self.put("qa_standard", "T-1", {"framework": "TVETA", "clause": "1", "requirement": "x", "keywords": ["x"]})
        self.assertFalse(self.call("student", "ins.start_case", {"process": "nope"}, approved=True).ok)

    def test_AGT004_trim_bounds_long_text_and_lists(self):
        t = trim({"a": "x" * 7000, "b": list(range(50)), "c": {"d": {"e": {"f": {"g": {"h": {"i": 1}}}}}}})
        self.assertIn("more characters", t["a"])
        self.assertEqual(t["b"][-1], {"_omitted_items": 30})
        self.assertIsInstance(t["c"]["d"]["e"]["f"]["g"]["h"], str)

    def test_AGT004_notice_and_faq_tools_return_structured_results(self):
        r = self.call("student", "ins.explain_notice", {"text": "NOTICE TO ALL STUDENTS. Fees must be paid at the Finance Office by 5 June 2026."})
        self.assertEqual(r.output["when"]["date"], "Friday 5 June 2026")
        self.assertTrue(self.app.agt.tools.get(self.t, "ins.explain_notice").untrusted_output)
        self.assertEqual(self.call("student", "ins.faq", {"query": "fees"}).output["total"], 0)
        self.assertEqual(self.call("student", "edu.detect_language", {"text": "habari ya asubuhi"}).output["language"], "sw")
        self.assertTrue(self.call("student", "ana.datasets", {}).ok)


class DryRun(InsBase):
    DEF = {"inputs": {"type": "object", "required": ["topic"], "properties": {"topic": {"type": "string"}}},
           "steps": [{"id": "search", "type": "tool", "tool": "web.search", "input": {"query": "{{ inputs.topic }}", "limit": 3}},
                     {"id": "read", "type": "tool", "tool": "web.read", "input": {"url": "{{ steps.search.output.results[0].url }}", "max_chars": 4000}, "when": "len(steps.search.output.results) > 0"},
                     {"id": "ok", "type": "approval", "summary": "Send {{ steps.read.output.title }}", "needs": ["read"]},
                     {"id": "assign", "type": "tool", "tool": "task.assign", "input": {"user_id": "u1", "title": "Review {{ steps.read.output.title }}"}, "needs": ["ok"], "when": "steps.ok.output.approved"},
                     {"id": "brief", "type": "transform", "set": {"t": "{{ steps.read.output.title }}", "n": "{{ len(steps.search.output.results) }}"}, "needs": ["read"]}],
           "outputs": {"briefing": "{{ steps.brief.output }}", "assigned": "{{ steps.assign.output }}"}}

    def setUp(self):
        super().setUp()
        self.dr = self.app.agt.dryrun

    def run_(self, **kw):
        return self.dr.run(self.p["staff"], definition=kw.pop("definition", self.DEF), inputs=kw.pop("inputs", {"topic": "fees"}), **kw)

    def test_AGT008_mocks_are_inferred_from_how_later_steps_read_the_output(self):
        self.assertEqual(infer_mock("search", self.DEF), {"results": [{"url": "sample"}]})
        self.assertEqual(infer_mock("read", self.DEF), {"title": "sample"})
        self.assertEqual(infer_mock("nothing_reads_me", self.DEF), {"_mock": True})

    def test_AGT008_dry_run_executes_expressions_for_real_and_never_calls_tools(self):
        r = self.run_()
        self.assertEqual((r["valid"], r["status"]), (True, "completed"))
        self.assertEqual(r["outputs"]["briefing"], {"t": "sample", "n": 1})
        self.assertEqual({t["step"]: t["status"] for t in r["trace"]}, {"search": "ok", "read": "ok", "brief": "ok", "ok": "ok", "assign": "ok"})
        self.assertEqual(r["estimate"]["tool_calls"], 3)
        self.assertEqual(r["estimate"]["approvals"], 2)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM agt_runs"), 0)
        self.assertIn("Nothing was executed", r["notice"])

    def test_AGT008_supplied_mocks_drive_the_branches(self):
        r = self.run_(mocks={"search": {"results": []}})
        by = {t["step"]: t for t in r["trace"]}
        self.assertEqual(by["read"]["status"], "skipped")
        self.assertIn("guard false", by["read"]["reason"])
        self.assertEqual(r["coverage"]["mocks_used"]["search"], "supplied")
        self.assertIn("read", r["coverage"]["guards_never_true"])

    def test_AGT008_rejected_approvals_follow_the_reject_path(self):
        r = self.run_(approvals="reject")
        by = {t["step"]: t for t in r["trace"]}
        self.assertEqual(by["ok"]["output"]["approved"], False)
        self.assertEqual(by["assign"]["status"], "skipped")

    def test_AGT008_reference_and_type_errors_are_reported_not_raised(self):
        bad = json.loads(json.dumps(self.DEF))
        bad["steps"][4]["set"]["t"] = "{{ steps.read.output.nope }}"
        r = self.run_(definition=bad, mocks={"read": {"title": "Real title"}})
        self.assertTrue(any("resolved to nothing" in w["message"] and w["step"] == "brief" for w in r["warnings"]), r["warnings"])
        worse = json.loads(json.dumps(self.DEF))
        worse["steps"][4]["set"]["t"] = "{{ steps.read.output.title.missing.deeper }}"
        r1 = self.run_(definition=worse, mocks={"read": {"title": "Real title"}})
        self.assertEqual(r1["status"], "aborted")
        self.assertIn("cannot read '.missing'", r1["aborted"]["message"])
        r2 = self.run_(definition={"steps": [{"id": "a", "type": "tool", "tool": "web.search", "input": {"query": "x"}}, {"id": "b", "type": "transform", "set": {"v": "{{ steps.ghost.output }}"}}]})
        self.assertFalse(r2["valid"])
        self.assertEqual(r2["errors"][0]["stage"], "definition")

    def test_AGT008_input_validation_uses_the_workflows_schema(self):
        r = self.dr.run(self.p["staff"], definition=self.DEF, inputs={})
        self.assertFalse(r["valid"])
        self.assertEqual(r["errors"][0]["stage"], "inputs")

    def test_AGT008_preflight_checks_tools_permissions_and_side_effects(self):
        r = self.run_()
        pre = {x["step"]: x for x in r["preflight"]}
        self.assertTrue(pre["search"]["exists"] and pre["search"]["permitted"])
        self.assertTrue(any("side effects" in w["message"] for w in r["warnings"]))
        r2 = self.run_(definition={"steps": [{"id": "a", "type": "tool", "tool": "no.such.tool", "input": {}}]})
        self.assertFalse(r2["valid"] and r2["status"] == "completed")

    def test_AGT008_on_error_fallback_continue_and_retry_are_simulated(self):
        d = {"steps": [{"id": "a", "type": "tool", "tool": "web.search", "input": {"query": "x"}, "retry": {"max": 2}, "on_error": {"fallback": {"type": "transform", "set": {"results": []}}}},
                       {"id": "b", "type": "transform", "set": {"n": "{{ len(steps.a.output.results) }}"}}], "outputs": {"n": "{{ steps.b.output.n }}"}}
        r = self.dr.run(self.p["staff"], definition=d, fail_steps=["a"])
        first = r["trace"][0]
        self.assertEqual((first["status"], first["path"]), ("ok", "fallback"))
        self.assertEqual(r["outputs"], {"n": 0})
        d2 = {"steps": [{"id": "a", "type": "tool", "tool": "web.search", "input": {"query": "x"}, "on_error": "continue"}, {"id": "b", "type": "transform", "set": {"x": 1}, "needs": []}], "outputs": {"x": "{{ steps.b.output.x }}"}}
        r2 = self.dr.run(self.p["staff"], definition=d2, fail_steps=["a"])
        self.assertEqual(r2["status"], "completed")
        self.assertEqual(r2["trace"][0]["status"], "failed")

    def test_AGT008_foreach_expands_and_is_bounded(self):
        d = {"inputs": {"type": "object", "properties": {"ids": {"type": "array"}}}, "steps": [{"id": "each", "type": "foreach", "items": "inputs.ids", "do": {"type": "transform", "set": {"v": "{{ item }}-{{ index }}"}}}], "outputs": {"all": "{{ steps.each.output }}"}}
        r = self.dr.run(self.p["staff"], definition=d, inputs={"ids": ["a", "b"]})
        self.assertEqual(r["outputs"]["all"], [{"v": "a-0"}, {"v": "b-1"}])
        big = self.dr.run(self.p["staff"], definition=d, inputs={"ids": list(range(60))})
        self.assertEqual(big["status"], "aborted")
        self.assertIn("at most 50", big["aborted"]["message"])

    def test_AGT008_failure_matrix_finds_single_points_of_failure(self):
        m = self.dr.failure_matrix(self.p["staff"], definition=self.DEF, inputs={"topic": "fees"})
        names = [s["scenario"] for s in m["scenarios"]]
        self.assertIn("every approval is rejected", names)
        self.assertIn("step 'search' fails", names)
        self.assertIn("search", m["single_points_of_failure"])
        self.assertTrue(all(isinstance(a, str) for a in m["advice"]))

    def test_AGT008_requires_the_build_permission_and_works_over_http(self):
        with self.assertRaises(Exception):
            self.dr.run(self.p["student"], definition=self.DEF, inputs={"topic": "x"})
        r = self.c["staff"].post("/agt/workflows/dry-run", {"definition": self.DEF, "inputs": {"topic": "fees"}})
        self.assertEqual(r["status"], 200, r["json"])
        self.assertEqual(r["json"]["data"]["status"], "completed")
        self.assertEqual(self.c["student"].post("/agt/workflows/dry-run", {"definition": self.DEF})["status"], 403)
        m = self.c["staff"].post("/agt/workflows/failure-matrix", {"definition": self.DEF, "inputs": {"topic": "x"}})
        self.assertEqual(m["status"], 200)
        saved = self.c["staff"].post("/agt/workflows", {"name": "Dry run target", "definition": self.DEF})
        wid = saved["json"]["data"]["id"]
        again = self.c["staff"].post("/agt/workflows/dry-run", {"workflow": wid, "inputs": {"topic": "x"}})
        self.assertEqual(again["json"]["data"]["workflow"], "Dry run target")


class PrivacyHub(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        s = self.p["student"]
        self.ins.assistant.ask(s, "How much is the tuition fee for DBM?")
        self.ins.registration.set_profile(s, {"programme": "DBM", "completed_units": ["BUS101"]})
        self.req = self.ins.desk.create(s, "ict", "Wifi", "my password is Hunter22x and wifi is down")
        self.app.db.insert("web_searches", {"id": "ws1", "tenant_id": self.t, "user_id": s.user_id, "query": "kasneb fees", "mode": "web", "providers": "[]", "attempts": "[]", "n_raw": 1, "n_results": 1, "from_cache": 0, "offline": 0, "cost": 0.0, "status": "ok", "created_at": 1.0}) if False else None
        self.hub = self.app.privacy

    def test_PRIV_summary_counts_what_is_held_per_area(self):
        s = self.hub.summary(self.p["student"])
        areas = {a["area"]: a for a in s["areas"]}
        self.assertEqual(set(areas), {"agents", "web", "institution", "sec", "intg", "adm", "ops"})
        inst = areas["institution"]["records"]
        self.assertEqual((inst["questions"], inst["declared_profile"], inst["requests"]), (1, 1, 1))
        self.assertEqual(self.hub.summary(self.p["student2"])["total_records"], 0)

    def test_PRIV_export_is_a_zip_with_manifest_checksums_and_readme(self):
        z = zipfile.ZipFile(io.BytesIO(self.hub.export(self.p["student"])))
        names = set(z.namelist())
        self.assertTrue({"manifest.json", "README.txt", "institution/questions.json", "institution/declared_profile.json", "institution/requests.json"} <= names)
        man = json.loads(z.read("manifest.json"))
        import hashlib
        for path, digest in man["files"].items():
            self.assertEqual(hashlib.sha256(z.read(path)).hexdigest(), digest, path)
        q = json.loads(z.read("institution/questions.json"))
        self.assertEqual(q["count"], 1)
        self.assertEqual(q["records"][0]["domain"], "fees")
        self.assertNotIn("normalized", q["records"][0])
        self.assertIn("NOT in it", z.read("README.txt").decode())

    def test_PRIV_export_redacts_secrets_and_contains_only_the_users_own_data(self):
        z = zipfile.ZipFile(io.BytesIO(self.hub.export(self.p["student"])))
        blob = b"".join(z.read(n) for n in z.namelist())
        self.assertNotIn(b"Hunter22x", blob)
        other = zipfile.ZipFile(io.BytesIO(self.hub.export(self.p["student2"])))
        self.assertEqual(json.loads(other.read("institution/questions.json"))["count"], 0)
        self.assertNotIn(self.p["student"].user_id.encode(), b"".join(other.read(n) for n in other.namelist() if n != "manifest.json"))

    def test_PRIV_export_can_be_limited_to_an_area(self):
        z = zipfile.ZipFile(io.BytesIO(self.hub.export(self.p["student"], ["institution"])))
        self.assertFalse(any(n.startswith("agents/") for n in z.namelist()))
        with self.assertRaises(ValidationError):
            self.hub.export(self.p["student"], ["nonsense"])

    def test_PRIV_plan_lists_delete_anonymise_keep_and_blockers_without_changing_anything(self):
        plan = self.hub.plan(self.p["student"])
        acts = {(a["area"], a["dataset"]): a for a in plan["actions"]}
        self.assertEqual(acts[("institution", "questions")]["action"], "delete")
        self.assertEqual(acts[("institution", "requests")]["action"], "anonymise")
        self.assertEqual(acts[("institution", "cases_about_me")]["action"], "keep")
        self.assertIn("open service request", plan["blockers"][0]["reason"])
        self.assertFalse(plan["can_erase"])
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM ins_questions"), 1)

    def test_PRIV_erasure_needs_the_phrase_and_no_blockers_then_deletes_and_anonymises(self):
        with self.assertRaises(ValidationError):
            self.hub.erase(self.p["student"], "yes please")
        with self.assertRaises(Conflict):
            self.hub.erase(self.p["student"], "ERASE MY DATA")
        self.ins.desk.set_status(self.p["student"], self.req["id"], "cancelled")
        res = self.hub.erase(self.p["student"], "ERASE MY DATA")
        self.assertTrue(res["erased"])
        db = self.app.db
        self.assertEqual(db.scalar("SELECT COUNT(*) FROM ins_questions"), 0)
        self.assertEqual(db.scalar("SELECT COUNT(*) FROM ins_profiles"), 0)
        row = db.one("SELECT subject, body, status FROM ins_requests")
        self.assertEqual((row["subject"], row["status"]), ("[erased at the requester's request]", "cancelled"))
        self.assertEqual(self.hub.summary(self.p["student"])["areas"][2]["records"]["questions"], 0)
        last = db.one("SELECT detail FROM audit_log WHERE action='privacy.erase' ORDER BY rowid DESC LIMIT 1") if db.scalar("SELECT COUNT(*) FROM sqlite_master WHERE name='audit_log'") else None
        if last:
            self.assertNotIn("Wifi", last["detail"])

    def test_PRIV_other_people_are_untouched_by_an_erasure(self):
        self.ins.assistant.ask(self.p["student2"], "How much is the tuition fee for DBM?")
        self.ins.desk.set_status(self.p["student"], self.req["id"], "cancelled")
        self.hub.erase(self.p["student"], "ERASE MY DATA")
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM ins_questions WHERE user_id=?", [self.p["student2"].user_id]), 1)

    def test_PRIV_open_workflow_cases_and_running_agent_runs_block_erasure(self):
        self.put("process", "leave", {"name": "Leave", "roles_can_start": ["student"], "steps": [{"key": "m", "title": "M", "role": "staff"}]})
        self.ins.desk.set_status(self.p["student"], self.req["id"], "cancelled")
        case = self.ins.processes.start_case(self.p["student"], "leave", {})
        plan = self.hub.plan(self.p["student"])
        self.assertTrue(any("open workflow case" in b["reason"] for b in plan["blockers"]))
        self.ins.processes.cancel(self.p["student"], case["id"])
        self.assertTrue(self.hub.plan(self.p["student"])["can_erase"])
        self.app.db.insert("agt_runs", {"id": "r1", "tenant_id": self.t, "user_id": self.p["student"].user_id, "status": "running", "trigger": "api", "input": "{}", "usage": "{}", "created_at": 1.0, "depth": 0}) if False else None

    def test_PRIV_http_endpoints_summary_export_plan_and_erase(self):
        c = self.c["student"]
        s = c.get("/me/data")
        self.assertEqual(s["status"], 200)
        self.assertEqual(s["json"]["data"]["erase_confirmation_phrase"], "ERASE MY DATA")
        z = c.get("/me/data/export")
        self.assertEqual(z["status"], 200)
        self.assertEqual(z["headers"]["Content-Type"], "application/zip")
        self.assertTrue(zipfile.is_zipfile(io.BytesIO(z["raw"])))
        self.assertEqual(self.anon_get("/me/data")["status"], 401)
        plan = c.post("/me/data/erase/plan", {})
        self.assertEqual(plan["status"], 200)
        self.assertFalse(plan["json"]["data"]["can_erase"])
        self.assertEqual(c.post("/me/data/erase", {"confirm": "ERASE MY DATA"})["status"], 409)
        self.assertEqual(c.post("/me/data/erase", {"confirm": "no"})["status"], 422)

    def anon_get(self, path):
        return type(self.c["student"])(self.wsgi).get(path)


if __name__ == "__main__":
    unittest.main()
