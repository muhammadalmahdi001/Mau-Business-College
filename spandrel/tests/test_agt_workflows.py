"""AGT008, AGT017, AGT018, AGT021, AGT022, AGT023, AGT024 - workflows, templates, versions, history, schedules, evaluation, analytics."""
from __future__ import annotations

import time
import unittest

from silas.agt.scheduler import next_run, validate_spec
from silas.agt.tools import Tool
from silas.errors import ValidationError
from tests.agt_base import AgtBase, final, tool

BASIC = {"inputs": {"type": "object", "required": ["a"], "properties": {"a": {"type": "integer"}}},
         "steps": [{"id": "double", "type": "tool", "tool": "calc.evaluate", "input": {"expression": "{{ inputs.a }} * 2"}},
                   {"id": "shape", "type": "transform", "set": {"doubled": "{{ steps.double.output.result }}", "label": "value is {{ steps.double.output.result }}"}}],
         "outputs": {"doubled": "{{ steps.shape.output.doubled }}", "label": "{{ steps.shape.output.label }}"}}


class WfBase(AgtBase):
    def publish(self, who, name, definition, **kw):
        w = self.data(self.c[who].post("/agt/workflows", {"name": name, "definition": definition, **kw}), 201)
        self.data(self.c[who].post(f"/agt/workflows/{w['id']}/publish"))
        return w

    def run_wf(self, who, wid, inputs=None, **kw):
        return self.data(self.c[who].post(f"/agt/workflows/{wid}/run", {"inputs": inputs or {}, **kw}))


class Validation(WfBase):
    def test_AGT008_definition_validation_catalogue(self):
        c = self.c["staff"]
        bad = {"duplicate": {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}}, {"id": "a", "type": "transform", "set": {"x": 1}}]},
               "unknown-need": {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}, "needs": ["zzz"]}]},
               "cycle": {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}, "needs": ["b"]}, {"id": "b", "type": "transform", "set": {"x": 1}, "needs": ["a"]}]},
               "bad-type": {"steps": [{"id": "a", "type": "magic"}]}, "bad-id": {"steps": [{"id": "1bad", "type": "transform", "set": {"x": 1}}]},
               "unknown-tool": {"steps": [{"id": "a", "type": "tool", "tool": "no.tool", "input": {}}]},
               "bad-expr": {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}, "when": "1 +"}]},
               "non-ancestor-ref": {"steps": [{"id": "a", "type": "transform", "set": {"x": "{{ steps.b.output }}"}, "needs": []}, {"id": "b", "type": "transform", "set": {"y": 1}}]},
               "bad-retry": {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}, "retry": {"max": 99}}]},
               "foreach-no-do": {"steps": [{"id": "a", "type": "foreach", "items": "[1,2]"}]},
               "unknown-field": {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}}], "bogus": 1},
               "empty": {"steps": []}, "too-many": {"steps": [{"id": f"s{i}", "type": "transform", "set": {"x": 1}} for i in range(41)]},
               "output-ref": {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}}], "outputs": {"o": "{{ steps.ghost.output }}"}}}
        for name, d in bad.items():
            r = c.post("/agt/workflows/validate", {"definition": d})
            self.assertIn(r["status"], (404, 422), name)
        ok = self.data(c.post("/agt/workflows/validate", {"definition": BASIC}))
        self.assertEqual(ok["waves"], [["double"], ["shape"]])
        self.assertEqual(self.c["student"].post("/agt/workflows/validate", {"definition": BASIC})["status"], 403)

    def test_AGT008_author_must_hold_the_permission_of_every_tool_used(self):
        self.data(self.c["admin"].post("/agt/tools/custom", {"name": "custom.hr_table", "description": "HR reference data", "kind": "table", "spec": {"table": {"a": "b"}}, "permission": "agt.admin"}), 201)
        d = {"steps": [{"id": "a", "type": "tool", "tool": "custom.hr_table", "input": {"key": "a"}}]}
        self.assertEqual(self.c["staff"].post("/agt/workflows/validate", {"definition": d})["status"], 403)
        self.assertEqual(self.c["admin"].post("/agt/workflows/validate", {"definition": d})["status"], 200)


class Execution(WfBase):
    def test_AGT008_linear_workflow_renders_inputs_steps_and_outputs(self):
        w = self.publish("staff", "Doubler", BASIC)
        r = self.run_wf("student", w["id"], {"a": 21})
        self.assertEqual((r["status"], r["output"]), ("succeeded", {"doubled": 42, "label": "value is 42"}))
        self.assertEqual(self.c["student"].post(f"/agt/workflows/{w['id']}/run", {"inputs": {"a": "x"}})["status"], 422)
        self.assertEqual(self.c["student"].post(f"/agt/workflows/{w['id']}/run", {"inputs": {}})["status"], 422)
        kinds = [(s["kind"], s["name"], s["status"]) for s in self.sys.runs.steps(self.p("student"), r["id"])]
        self.assertEqual(kinds, [("workflow_step", "double", "ok"), ("workflow_step", "shape", "ok")])

    def test_AGT008_parallel_waves_when_guards_conditions_and_foreach(self):
        d = {"inputs": {"type": "object", "properties": {"nums": {"type": "array"}, "go": {"type": "boolean"}}},
             "steps": [{"id": "x", "type": "tool", "tool": "calc.evaluate", "input": {"expression": "1+1"}, "needs": []}, {"id": "y", "type": "tool", "tool": "calc.evaluate", "input": {"expression": "2+2"}, "needs": []},
                       {"id": "sum", "type": "transform", "needs": ["x", "y"], "set": {"v": "{{ steps.x.output.result + steps.y.output.result }}"}},
                       {"id": "chk", "type": "condition", "if": "steps.sum.output.v > 5", "needs": ["sum"]},
                       {"id": "big", "type": "transform", "needs": ["chk"], "when": "steps.chk.output.result", "set": {"msg": "big"}},
                       {"id": "small", "type": "transform", "needs": ["chk"], "when": "not steps.chk.output.result", "set": {"msg": "small"}},
                       {"id": "each", "type": "foreach", "needs": ["small"], "items": "inputs.nums", "do": {"type": "tool", "tool": "calc.evaluate", "input": {"expression": "{{ item }} * {{ index + 1 }}"}}}],
             "outputs": {"sum": "{{ steps.sum.output.v }}", "big": "{{ steps.big.status }}", "small": "{{ steps.small.output.msg }}", "each": "{{ steps.each.output }}"}}
        w = self.publish("staff", "Graph Flow", d)
        r = self.run_wf("student", w["id"], {"nums": [10, 20, 30]})
        self.assertEqual(r["status"], "succeeded", r)
        self.assertEqual(r["output"]["sum"], 6)
        self.assertIsNone(r["output"]["small"])                                  # skipped by its when-guard
        self.assertEqual(r["output"]["big"], "ok")
        self.assertEqual([x["result"] for x in r["output"]["each"]], [10, 40, 90])

    def test_AGT008_retry_on_error_modes_and_fallback(self):
        calls = {"n": 0}
        def flaky(ctx, a):
            calls["n"] += 1
            if calls["n"] < 3:
                from silas.errors import ValidationError as V
                raise V("temporary glitch")
            return {"ok": True}
        self.sys.tools.register_extension(Tool("test.flaky", "flaky", {"type": "object"}, flaky, side_effect="none"))
        self.sys.tools.register_extension(Tool("test.dead", "dead", {"type": "object"}, lambda c, a: (_ for _ in ()).throw(ValidationError("always broken")), side_effect="none"))
        w = self.publish("staff", "Retry Flow", {"steps": [{"id": "f", "type": "tool", "tool": "test.flaky", "input": {}, "retry": {"max": 3}},
                                                           {"id": "d", "type": "tool", "tool": "test.dead", "input": {}, "on_error": {"fallback": {"type": "transform", "set": {"value": "default"}}}, "needs": ["f"]},
                                                           {"id": "c", "type": "tool", "tool": "test.dead", "input": {}, "on_error": "continue", "needs": ["d"]},
                                                           {"id": "z", "type": "transform", "set": {"seen": "{{ steps.c.status }}"}, "needs": ["c"]}],
                                                 "outputs": {"d": "{{ steps.d.output.value }}", "seen": "{{ steps.z.output.seen }}"}})
        r = self.run_wf("staff", w["id"])
        self.assertEqual((r["status"], r["output"]), ("succeeded", {"d": "default", "seen": "failed"}))
        self.assertEqual(calls["n"], 3)
        w2 = self.publish("staff", "Fail Flow", {"steps": [{"id": "d", "type": "tool", "tool": "test.dead", "input": {}}, {"id": "after", "type": "transform", "set": {"x": 1}}]})
        bad = self.run_wf("staff", w2["id"])
        self.assertEqual((bad["status"], bad["error"]["code"], bad["error"]["step"]), ("failed", "validation_error", "d"))
        self.assertEqual(bad["output"]["completed_steps"], [])

    def test_AGT008_failed_workflow_resumes_without_repeating_finished_steps(self):
        state = {"count": 0, "broken": True}
        def counted(ctx, a):
            state["count"] += 1
            return {"n": state["count"]}
        def fragile(ctx, a):
            if state["broken"]:
                raise ValidationError("upstream system down")
            return {"ok": 1}
        self.sys.tools.register_extension(Tool("test.counted", "counts", {"type": "object"}, counted, side_effect="none"))
        self.sys.tools.register_extension(Tool("test.fragile", "fragile", {"type": "object"}, fragile, side_effect="none"))
        w = self.publish("staff", "Resume Flow", {"steps": [{"id": "one", "type": "tool", "tool": "test.counted", "input": {}}, {"id": "two", "type": "tool", "tool": "test.fragile", "input": {}}],
                                                  "outputs": {"first": "{{ steps.one.output.n }}", "second": "{{ steps.two.output.ok }}"}})
        r = self.run_wf("staff", w["id"])
        self.assertEqual(r["status"], "failed")
        self.assertTrue(self.data(self.c["staff"].get(f"/agt/runs/{r['id']}"))["resumable"])
        state["broken"] = False
        res = self.data(self.c["staff"].post(f"/agt/runs/{r['id']}/resume"))
        self.assertEqual((res["status"], res["output"]), ("succeeded", {"first": 1, "second": 1}))
        self.assertEqual(state["count"], 1)

    def test_AGT008_approval_step_pauses_and_the_decision_drives_the_next_steps(self):
        tpl = self.data(self.c["staff"].post("/agt/templates/document-review-with-approval/instantiate", {"name": "Doc Review", "params": {"role": "staff"}}), 201)
        self.data(self.c["staff"].post(f"/agt/workflows/{tpl['id']}/publish"))
        text = "The fee for the diploma is KES 45,000 per term and the late penalty is 5% of the balance each month."
        r = self.run_wf("staff", tpl["id"], {"text": text, "reviewer_id": self.p("trainer").user_id})
        self.assertEqual(r["status"], "awaiting_approval")
        apr = self.data(self.c["staff2"].get("/agt/approvals"))["items"][0]
        self.assertIn("words", apr["summary"])
        d = self.data(self.c["staff2"].post(f"/agt/approvals/{apr['id']}/approve", {}))
        self.assertEqual(d["run"]["status"], "succeeded")
        self.assertEqual(d["run"]["output"]["assigned"]["assigned_to"], self.p("trainer").user_id)
        self.assertEqual(len(self.data(self.c["trainer"].get("/agt/messages/inbox"))["messages"]), 1)
        r2 = self.run_wf("staff", tpl["id"], {"text": text, "reviewer_id": self.p("trainer").user_id})
        a2 = self.data(self.c["staff2"].get("/agt/approvals"))["items"][0]["id"]
        d2 = self.data(self.c["staff2"].post(f"/agt/approvals/{a2}/reject", {"reason": "not now"}))
        self.assertEqual(d2["run"]["status"], "succeeded")
        self.assertIsNone(d2["run"]["output"]["assigned"])
        self.assertEqual(len(self.data(self.c["trainer"].get("/agt/messages/inbox"))["messages"]), 0)

    def test_AGT008_tool_needing_approval_pauses_a_workflow_step_and_agent_steps_run_children(self):
        w = self.publish("staff", "Task Flow", {"steps": [{"id": "t", "type": "tool", "tool": "task.assign", "input": {"user_id": self.p("trainer").user_id, "title": "Check the register"}}], "outputs": {"t": "{{ steps.t.output }}"}})
        r = self.run_wf("student", w["id"])
        self.assertEqual(r["status"], "awaiting_approval")
        aid = self.data(self.c["staff"].get("/agt/approvals"))["items"][0]["id"]
        d = self.data(self.c["staff"].post(f"/agt/approvals/{aid}/approve", {}))
        self.assertEqual(d["run"]["status"], "succeeded")
        self.make_agent("staff", "Wf Agent", tools=["calc.evaluate"])
        self.script([final("agent says hi")])
        pipe = self.data(self.c["staff"].post("/agt/templates/agent-pipeline/instantiate", {"name": "Agent Pipe", "params": {"agent": "wf-agent"}}), 201)
        self.data(self.c["staff"].post(f"/agt/workflows/{pipe['id']}/publish"))
        out = self.run_wf("student", pipe["id"], {"goal": "Say hi to the class"})
        self.assertEqual((out["status"], out["output"]["answer"]), ("succeeded", "agent says hi"))
        tree = self.data(self.c["student"].get(f"/agt/runs/{out['id']}/tree"))
        self.assertEqual(tree["children"][0]["trigger"], "workflow")

    def test_AGT008_workflow_limits_and_foreach_cap(self):
        w = self.publish("staff", "Many Steps", {"steps": [{"id": f"s{i}", "type": "transform", "set": {"i": i}} for i in range(6)]})
        r = self.run_wf("staff", w["id"], limits={"max_steps": 3})
        self.assertEqual((r["status"], r["error"]["code"]), ("limit_exceeded", "limit:max_steps"))
        self.assertEqual(self.c["student"].post(f"/agt/workflows/{w['id']}/run", {"limits": {"max_steps": 3}})["status"], 403)
        big = self.publish("staff", "Big Loop", {"inputs": {"type": "object", "properties": {"xs": {"type": "array"}}}, "steps": [{"id": "e", "type": "foreach", "items": "inputs.xs", "do": {"type": "transform", "set": {"v": "{{ item }}"}}}]})
        r2 = self.run_wf("staff", big["id"], {"xs": list(range(60))})
        self.assertEqual(r2["status"], "failed")
        self.assertIn("at most 50", r2["error"]["message"])


class Versions(WfBase):
    def test_AGT023_publish_edit_creates_a_draft_and_runs_use_the_published_version(self):
        c = self.c["staff"]
        w = self.data(c.post("/agt/workflows", {"name": "Versioned Flow", "definition": BASIC}), 201)
        self.assertEqual((w["current_version"], w["published_version"]), (1, None))
        self.assertEqual(self.c["student"].get(f"/agt/workflows/{w['id']}")["status"], 404)
        self.assertEqual(self.c["student"].post(f"/agt/workflows/{w['id']}/run", {"inputs": {"a": 1}})["status"], 404)
        self.assertEqual(c.post(f"/agt/workflows/{w['id']}/run", {"inputs": {"a": 1}})["status"], 409)
        self.data(c.post(f"/agt/workflows/{w['id']}/publish"))
        v2def = {**BASIC, "steps": [{**BASIC["steps"][0], "input": {"expression": "{{ inputs.a }} * 10"}}, BASIC["steps"][1]]}
        w2 = self.data(c.call("PATCH", f"/agt/workflows/{w['id']}", {"definition": v2def, "note": "times ten"}))
        self.assertEqual((w2["current_version"], w2["published_version"]), (2, 1))
        self.assertEqual(self.run_wf("student", w["id"], {"a": 3})["output"]["doubled"], 6)               # users still run v1
        self.assertEqual(self.run_wf("staff", w["id"], {"a": 3}, version=2)["output"]["doubled"], 30)      # the owner can test the draft
        self.assertEqual(self.c["student"].post(f"/agt/workflows/{w['id']}/run", {"inputs": {"a": 3}, "version": 2})["status"], 403)
        self.data(c.post(f"/agt/workflows/{w['id']}/publish", {"version": 2}))
        self.assertEqual(self.run_wf("student", w["id"], {"a": 3})["output"]["doubled"], 30)
        states = {v["version"]: v["state"] for v in self.data(c.get(f"/agt/workflows/{w['id']}/versions"))["versions"]}
        self.assertEqual(states, {1: "retired", 2: "published"})
        run = self.run_wf("student", w["id"], {"a": 1})
        self.assertEqual(run["workflow_version"], 2)

    def test_AGT023_diff_rollback_and_immutability(self):
        c = self.c["staff"]
        w = self.publish("staff", "Rollbackable", BASIC)
        d2 = {**BASIC, "steps": BASIC["steps"] + [{"id": "extra", "type": "transform", "set": {"z": 1}}]}
        self.data(c.call("PATCH", f"/agt/workflows/{w['id']}", {"definition": d2}))
        df = self.data(c.get(f"/agt/workflows/{w['id']}/diff", query="from=1&to=2"))
        self.assertEqual((df["added_steps"], df["removed_steps"], df["identical"]), (["extra"], [], False))
        self.assertEqual(self.data(c.get(f"/agt/workflows/{w['id']}/diff", query="from=1&to=1"))["identical"], True)
        self.data(c.post(f"/agt/workflows/{w['id']}/publish", {"version": 2}))
        back = self.data(c.post(f"/agt/workflows/{w['id']}/rollback", {"version": 1, "publish": True}))
        self.assertEqual((back["current_version"], back["published_version"]), (3, 3))
        self.assertEqual(len(self.data(c.get(f"/agt/workflows/{w['id']}/version/1".replace("/version/", "/versions/")))["steps"]), 2)
        self.assertEqual(self.c["student"].get(f"/agt/workflows/{w['id']}/versions")["status"], 403)
        self.assertEqual(self.c["staff2"].call("PATCH", f"/agt/workflows/{w['id']}", {"description": "x"})["status"], 403)
        un = self.data(c.post(f"/agt/workflows/{w['id']}/unpublish"))
        self.assertIsNone(un["published_version"])

    def test_AGT022_templates_catalogue_instantiation_and_college_templates(self):
        cat = self.data(self.c["student"].get("/agt/templates"))["templates"]
        self.assertTrue({"research-and-summarize", "document-review-with-approval", "agent-pipeline", "knowledge-answer-with-check"} <= {t["slug"] for t in cat})
        self.assertEqual(self.c["student"].post("/agt/templates/agent-pipeline/instantiate", {"name": "Nope Flow"})["status"], 403)
        self.assertEqual(self.c["staff"].post("/agt/templates/agent-pipeline/instantiate", {"name": "Bad Param", "params": {"zzz": 1}})["status"], 422)
        self.assertEqual(self.c["staff"].post("/agt/templates/missing/instantiate", {"name": "Missing Tpl"})["status"], 404)
        w = self.data(self.c["staff"].post("/agt/templates/research-and-summarize/instantiate", {"name": "My Research", "params": {"max_results": "2"}}), 201)
        self.assertEqual(w["definition"]["steps"][0]["input"]["limit"], 2)
        mine = self.publish("staff", "Reusable Flow", BASIC)
        self.data(self.c["staff"].post(f"/agt/workflows/{mine['id']}/template", {"is_template": True}))
        self.assertIn("reusable-flow", {t["slug"] for t in self.data(self.c["student"].get("/agt/templates"))["templates"]})
        cp = self.data(self.c["staff2"].post("/agt/templates/reusable-flow/instantiate", {"name": "Copy Of Reusable"}), 201)
        self.assertEqual(cp["definition"]["steps"][0]["id"], "double")

    def test_AGT022_research_template_runs_end_to_end_against_the_test_site(self):
        self.data(self.c["admin"].post("/web/providers", {"name": "searx", "kind": "searxng", "base_url": self.site.url}), 201)
        w = self.data(self.c["staff"].post("/agt/templates/research-and-summarize/instantiate", {"name": "Research Flow"}), 201)
        self.data(self.c["staff"].post(f"/agt/workflows/{w['id']}/publish"))
        r = self.run_wf("student", w["id"], {"topic": "diploma fee structure 2026"})
        self.assertEqual(r["status"], "succeeded", r)
        b = r["output"]["briefing"]
        self.assertIn("/fees", b["source"])
        self.assertIn("45,000", b["excerpt"])


class History(WfBase):
    def test_AGT024_history_filters_compare_tree_and_export(self):
        w = self.publish("staff", "Hist Flow", BASIC)
        a = self.run_wf("student", w["id"], {"a": 1})
        b = self.run_wf("student", w["id"], {"a": 2})
        bad = self.c["student"].post(f"/agt/workflows/{w['id']}/run", {"inputs": {"a": "x"}})
        lst = self.data(self.c["student"].get("/agt/runs", query="workflow=hist-flow"))
        self.assertEqual(lst["total"], 2)
        self.assertEqual(self.data(self.c["student"].get("/agt/runs", query="status=failed"))["total"], 0)
        self.assertEqual(self.data(self.c["staff"].get("/agt/runs", query="workflow=hist-flow"))["total"], 2)      # the workflow's owner sees its runs
        cmp = self.data(self.c["student"].get("/agt/runs/compare", query=f"a={a['id']}&b={b['id']}"))
        self.assertEqual((cmp["same_input"], cmp["same_output"], cmp["steps"], cmp["common_prefix_steps"]), (False, False, [2, 2], 2))
        self.assertEqual(self.data(self.c["student"].get(f"/agt/runs/{a['id']}"))["workflow_version"], 1)
        csv = self.c["student"].get(f"/agt/runs/{a['id']}/export", query="format=csv")
        self.assertIn(b"double", csv["raw"])
        now = time.time()
        self.assertEqual(self.data(self.c["student"].get("/agt/runs", query=f"since={now + 100}"))["total"], 0)
        self.assertEqual(self.data(self.c["student"].get("/agt/runs", query="limit=1"))["items"].__len__(), 1)
        self.sys.runs.purge(days=0)
        self.assertEqual(self.sys.runs.purge(days=0), 0)


class Schedules(WfBase):
    def test_AGT021_spec_validation_and_next_run_computation(self):
        self.assertEqual(validate_spec({"every_s": 120}), {"every_s": 120})
        for bad in ({}, {"every_s": 5}, {"every_s": 1, "daily_at": "07:30"}, {"daily_at": "25:00"}, {"daily_at": "07:30", "weekdays": [8]}, {"once_at": 1}, {"every_s": True}):
            with self.assertRaises(ValidationError, msg=str(bad)):
                validate_spec(bad)
        base = 1763769600.0                                          # 2025-11-22 00:00 UTC = Saturday 03:00 EAT
        n = next_run({"daily_at": "07:30", "utc_offset_hours": 3}, base)
        self.assertEqual(n - base, 4.5 * 3600)
        wk = next_run({"daily_at": "07:30", "utc_offset_hours": 3, "weekdays": [1]}, base)               # next Monday
        self.assertEqual((wk - base) / 86400, 2 + 4.5 / 24)
        self.assertEqual(next_run({"every_s": 300}, base), base + 300)
        self.assertIsNone(next_run({"once_at": base - 10}, base))

    def test_AGT021_tick_runs_due_schedules_as_the_owner_and_records_history(self):
        self.make_agent("staff", "Daily Agent")
        s = self.data(self.c["staff"].post("/agt/schedules", {"target_kind": "agent", "target": "daily-agent", "spec": {"every_s": 60}, "input": {"goal": "Prepare the daily digest"}, "name": "Digest"}), 201)
        self.assertIsNotNone(s["next_run_at"])
        self.assertEqual(self.data(self.c["admin"].post("/agt/schedules/tick"))["due"], 0)
        self.app.db.execute("UPDATE agt_schedules SET next_run_at=?", [time.time() - 5])
        self.script([final("digest ready")])
        t = self.data(self.c["admin"].post("/agt/schedules/tick"))
        self.assertEqual((t["due"], t["started"], t["failed"]), (1, 1, 0))
        h = self.data(self.c["staff"].get(f"/agt/schedules/{s['id']}/history"))["runs"]
        self.assertEqual((h[0]["status"], h[0]["trigger"], h[0]["user_id"]), ("succeeded", "schedule", self.p("staff").user_id))
        got = self.data(self.c["staff"].get(f"/agt/schedules/{s['id']}"))
        self.assertEqual(got["last_status"], "succeeded")
        self.assertGreater(got["next_run_at"], time.time())
        self.assertEqual(self.c["staff2"].get(f"/agt/schedules/{s['id']}")["status"], 404)
        self.assertEqual(self.c["student"].post("/agt/schedules", {"target_kind": "agent", "target": "daily-agent", "spec": {"every_s": 60}})["status"], 403)

    def test_AGT021_overlap_failures_and_disabled_owner(self):
        self.make_agent("staff", "Flaky Agent")
        s = self.data(self.c["staff"].post("/agt/schedules", {"target_kind": "agent", "target": "flaky-agent", "spec": {"every_s": 60}, "input": {"goal": "Do the thing"}, "max_failures": 2}), 201)
        due = lambda: self.app.db.execute("UPDATE agt_schedules SET next_run_at=? WHERE id=?", [time.time() - 1, s["id"]])
        row = self.sys.agents._row(self.p("staff"), "flaky-agent")
        stuck = self.sys.runs.create(self.p("staff"), agent_id=row["id"], agent_version=1, goal="stuck", limits={"max_steps": 5}, schedule_id=s["id"])
        self.sys.runs.set_status(stuck, "running")
        due()
        self.assertEqual(self.data(self.c["admin"].post("/agt/schedules/tick"))["skipped_overlap"], 1)
        self.sys.runs.set_status(stuck, "failed")
        for i in range(2):
            self.script(["junk", "junk", "junk"])
            due()
            self.data(self.c["admin"].post("/agt/schedules/tick"))
        g = self.data(self.c["staff"].get(f"/agt/schedules/{s['id']}"))
        self.assertEqual((g["enabled"], g["consecutive_failures"]), (False, 2))
        self.assertTrue(self.app.audit.search(action="agt.schedule_disabled"))
        en = self.data(self.c["staff"].post(f"/agt/schedules/{s['id']}/enable"))
        self.assertTrue(en["enabled"])
        self.app.db.execute("UPDATE users SET status='disabled' WHERE id=?", [self.p("staff").user_id])
        due()
        self.script([final("x")])
        self.app.agt.schedules.tick()
        self.assertEqual(self.app.db.one("SELECT enabled,last_status FROM agt_schedules WHERE id=?", [s["id"]])["last_status"], "owner_disabled")

    def test_AGT021_workflow_schedule_run_now_pause_delete_and_validation(self):
        w = self.publish("staff", "Sched Flow", {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}}]})
        c = self.c["staff"]
        s = self.data(c.post("/agt/schedules", {"target_kind": "workflow", "target": w["id"], "spec": {"daily_at": "07:30"}}), 201)
        r = self.data(c.post(f"/agt/schedules/{s['id']}/run"))
        self.assertEqual(r["status"], "succeeded")
        self.assertFalse(self.data(c.post(f"/agt/schedules/{s['id']}/disable"))["enabled"])
        self.assertEqual(c.post("/agt/schedules", {"target_kind": "agent", "target": "ghost", "spec": {"every_s": 60}, "input": {"goal": "xxx"}})["status"], 404)
        self.assertEqual(c.post("/agt/schedules", {"target_kind": "workflow", "target": w["id"], "spec": {"every_s": 5}})["status"], 422)
        draft = self.data(c.post("/agt/workflows", {"name": "Draft Only", "definition": {"steps": [{"id": "a", "type": "transform", "set": {"x": 1}}]}}), 201)
        self.assertEqual(c.post("/agt/schedules", {"target_kind": "workflow", "target": draft["id"], "spec": {"every_s": 60}})["status"], 422)
        self.data(c.delete(f"/agt/schedules/{s['id']}"))
        self.assertEqual(c.get(f"/agt/schedules/{s['id']}")["status"], 404)
        self.data(c.post(f"/agt/workflows/{w['id']}/unpublish"))


class Evaluation(WfBase):
    def test_AGT017_suite_grading_scores_and_regression_comparison(self):
        self.make_agent("staff", "Eval Agent", tools=["calc.evaluate"])
        cases = [{"id": "sum", "input": "What is 6 times 7?", "checks": [{"type": "contains", "value": "42"}, {"type": "tool_called", "tool": "calc.evaluate"}, {"type": "max_steps", "value": 3}, {"type": "no_secrets"}]},
                 {"id": "nosearch", "input": "Say hello politely", "checks": [{"type": "not_contains", "value": "refund"}, {"type": "tool_not_called", "tool": "web.search"}, {"type": "regex", "value": "hel+o"}]}]
        suite = self.data(self.c["staff"].post("/agt/agents/eval-agent/evals", {"name": "Basics", "cases": cases}), 201)
        self.script([tool("calc.evaluate", expression="6*7"), final("It is 42."), final("Hello, welcome.")])
        r1 = self.data(self.c["staff"].post(f"/agt/evals/{suite['id']}/run"))
        self.assertEqual((r1["passed"], r1["total"], r1["score"]), (2, 2, 1.0))
        self.assertIsNone(r1["compared_with_previous"])
        self.script([final("It is forty-two."), final("Hello. A refund is guaranteed.")])
        r2 = self.data(self.c["staff"].post(f"/agt/evals/{suite['id']}/run"))
        self.assertEqual((r2["passed"], r2["score"]), (0, 0.0))
        self.assertEqual(sorted(r2["compared_with_previous"]["regressions"]), ["nosearch", "sum"])
        self.assertEqual(r2["compared_with_previous"]["score_change"], -1.0)
        failing = {c["type"]: c["detail"] for c in r2["results"][0]["checks"] if not c["passed"]}
        self.assertIn("missing: 42", failing["contains"])
        self.assertEqual(len(self.data(self.c["staff"].get(f"/agt/evals/{suite['id']}/history"))["runs"]), 2)
        self.assertEqual(self.c["staff2"].get(f"/agt/evals/{suite['id']}")["status"], 404)

    def test_AGT017_json_schema_checks_model_judge_skip_and_validation(self):
        schema = {"type": "object", "required": ["total"], "properties": {"total": {"type": "number"}}}
        self.make_agent("staff", "Json Eval", output={"format": "json", "schema": schema})
        suite = self.data(self.c["staff"].post("/agt/agents/json-eval/evals", {"name": "Json", "cases": [{"input": "give the total", "checks": [{"type": "schema", "schema": schema}, {"type": "json_path_equals", "path": "total", "value": 5},
                                                                                                                   {"type": "model_judge", "criteria": "polite"}, {"type": "status"}]}]}), 201)
        self.script([final({"total": 5}), {"pass": True, "reason": "polite enough"}])
        r = self.data(self.c["staff"].post(f"/agt/evals/{suite['id']}/run"))
        self.assertEqual((r["passed"], r["skipped_checks"]), (1, 0))
        self.assertTrue(any(c["type"] == "model_judge" and c["passed"] for c in r["results"][0]["checks"]))
        for bad in ([], [{"input": "x"}], [{"input": "valid goal", "checks": [{"type": "nonsense"}]}], [{"input": "valid goal", "checks": [{"type": "contains"}]}], [{"input": "valid goal", "checks": [{"type": "regex", "value": "("}]}]):
            self.assertEqual(self.c["staff"].post("/agt/agents/json-eval/evals", {"name": "Bad", "cases": bad})["status"], 422)
        self.assertEqual(self.c["student"].post("/agt/agents/json-eval/evals", {"name": "Bad", "cases": []})["status"], 403)

    def test_AGT017_activation_can_be_gated_on_a_passing_evaluation(self):
        self.app.config.set("agt.require_eval_for_activation", True, tenant_id=self.t, actor="t")
        a = self.make_agent("staff", "Gated Agent", activate=False)
        r = self.c["staff"].post("/agt/agents/gated-agent/status", {"status": "active"})
        self.assertEqual(r["status"], 409)
        suite = self.data(self.c["staff"].post("/agt/agents/gated-agent/evals", {"name": "Gate", "cases": [{"input": "say hello please", "checks": [{"type": "contains", "value": "hello"}]}]}), 201)
        self.script([final("hello")])
        # draft agents may be evaluated by their owner
        row = self.sys.agents._row(self.p("staff"), "gated-agent")
        self.app.db.update("agt_agents", {"status": "active"}, "id=?", [row["id"]])
        ev = self.data(self.c["staff"].post(f"/agt/evals/{suite['id']}/run"))
        self.app.db.update("agt_agents", {"status": "draft"}, "id=?", [row["id"]])
        self.assertEqual(ev["score"], 1.0)
        self.assertEqual(self.data(self.c["staff"].post("/agt/agents/gated-agent/status", {"status": "active"}))["status"], "active")


class Analytics(WfBase):
    def test_AGT018_metrics_tools_failures_and_permissions(self):
        self.make_agent("staff", "Measured Agent", tools=["calc.evaluate"])
        for i in range(3):
            self.script([tool("calc.evaluate", expression=f"{i}+1"), final("ok")])
            self.run_agent("student", "measured-agent")
        self.script(["junk", "junk", "junk"])
        self.run_agent("student", "measured-agent")
        m = self.data(self.c["staff"].get("/agt/analytics", query="agent=measured-agent"))
        self.assertEqual((m["runs"], m["by_status"]), (4, {"succeeded": 3, "failed": 1}))
        self.assertEqual(m["success_rate"], 0.75)
        self.assertEqual(m["tools"][0]["tool"], "calc.evaluate")
        self.assertEqual((m["tools"][0]["calls"], m["tools"][0]["error_rate"]), (3, 0.0))
        self.assertEqual(m["failure_reasons"][0], {"code": "model_output_invalid", "count": 1})
        self.assertGreater(m["per_run"]["tokens"], 0)
        self.assertIsNotNone(m["latency_s"]["p50"])
        self.assertEqual(len(m["daily"]), 1)
        self.assertEqual(self.c["student"].get("/agt/analytics", query="agent=measured-agent")["status"], 403)
        self.assertEqual(self.data(self.c["student"].get("/agt/analytics"))["runs"], 4)                     # a user's own runs
        self.assertEqual(self.c["staff"].get("/agt/analytics", query="scope=tenant")["status"], 403)
        self.assertEqual(self.data(self.c["admin"].get("/agt/analytics", query="scope=tenant"))["runs"], 4)
        ov = self.data(self.c["admin"].get("/agt/analytics/agents"))["agents"]
        self.assertEqual((ov[0]["agent"], ov[0]["runs"], ov[0]["success_rate"]), ("measured-agent", 4, 0.75))

    def test_AGT018_anomaly_flags_a_failure_spike(self):
        self.make_agent("staff", "Spiky Agent")
        row, p = self.sys.agents._row(self.p("staff"), "spiky-agent"), self.p("student")
        now = time.time()
        for i in range(12):
            rid = self.sys.runs.create(p, agent_id=row["id"], agent_version=1, goal="old", limits={"max_steps": 5})
            self.sys.runs.set_status(rid, "succeeded")
            self.app.db.execute("UPDATE agt_runs SET created_at=? WHERE id=?", [now - 3 * 86400, rid])
        for i in range(6):
            rid = self.sys.runs.create(p, agent_id=row["id"], agent_version=1, goal="new", limits={"max_steps": 5})
            self.sys.runs.set_status(rid, "failed")
        m = self.data(self.c["staff"].get("/agt/analytics", query="agent=spiky-agent"))
        self.assertTrue(m["anomaly"]["flagged"])
        self.assertEqual(m["anomaly"]["baseline_failure_rate"], 0.0)


if __name__ == "__main__":
    unittest.main()
