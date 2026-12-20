"""AGT001-AGT004, AGT012-AGT014 - agent definitions, registration, configuration, versions, permissions, the tool registry and the tool gate."""
from __future__ import annotations

import unittest

from silas.agt import common
from silas.agt.tools import ToolContext
from silas.errors import Forbidden, ValidationError
from tests.agt_base import AgtBase, final, tool


class SafeExpressions(unittest.TestCase):
    def test_safe_eval_allows_maths_and_blocks_code(self):
        self.assertEqual(common.safe_eval("max([1,5,3]) + len('abc') * 2"), 11)
        self.assertEqual(common.safe_eval("a.b.c > 3 and 'x' in names", {"a": {"b": {"c": 5}}, "names": ["x"]}), True)
        self.assertEqual(common.safe_eval("round(sqrt(16) / 3, 2)"), 1.33)
        self.assertEqual(common.safe_eval("'  Hi '.strip().lower()"), "hi")
        for bad in ("__import__('os').system('x')", "().__class__", "open('f')", "2**9999", "a._b", "lambda: 1", "[i for i in range(3)]", "eval('1')", "a.__dict__", "x if", "1/0"):
            with self.assertRaises(ValidationError, msg=bad):
                common.safe_eval(bad, {"a": {}})
        with self.assertRaises(ValidationError):
            common.safe_eval("1+" * 400 + "1")                              # too complex

    def test_templates_keep_types_and_report_references(self):
        self.assertEqual(common.render("{{ items }}", {"items": [1, 2]}), [1, 2])
        self.assertEqual(common.render("Total {{ x * 2 }} for {{ who.name }}", {"x": 21, "who": {"name": "Amina"}}), "Total 42 for Amina")
        self.assertEqual(common.render({"a": ["{{ n }}"]}, {"n": 3}), {"a": [3]})
        self.assertEqual(common.referenced_names("{{ steps.a.output.x }} and {{ inputs.q }}"), {"steps", "steps.a", "inputs"})

    def test_schema_validator_and_limits(self):
        s = {"type": "object", "required": ["a"], "properties": {"a": {"type": "string", "maxLength": 3}, "b": {"type": "integer", "minimum": 1}}, "additionalProperties": False}
        self.assertEqual(common.validate_schema({"a": "xy"}, s), [])
        self.assertEqual(len(common.validate_schema({"a": "xyzw", "b": 0, "c": 1}, s)), 3)
        self.assertEqual(common.validate_schema({"a": True}, {"type": "object", "properties": {"a": {"type": "integer"}}}), ["$.a: expected integer, got bool"])
        self.assertEqual(common.clamp_limits({"max_steps": 5})["max_steps"], 5)
        for bad in ({"max_steps": 0}, {"max_steps": 10**6}, {"bogus": 1}, {"max_cost": 1e6}, {"max_steps": "x"}):
            with self.assertRaises(ValidationError):
                common.clamp_limits(bad)


class Framework(AgtBase):
    def test_AGT001_framework_is_installed_healthy_and_declares_its_service(self):
        self.assertTrue(all(hasattr(self.sys, n) for n in ("agents", "tools", "invoker", "engine", "workflows", "planner", "teams", "schedules", "evals", "analytics", "memory", "bus", "approvals", "runs")))
        from silas.core.service_descriptor import SERVICE_AGT
        self.assertEqual(len(SERVICE_AGT.features), 25)
        self.assertIn("web", SERVICE_AGT.depends_on)
        self.assertIn(self.app.health.run_one("agt")["status"], ("healthy", "degraded"))
        a = self.make_agent("staff", "Framework Agent", activate=False)
        self.assertEqual((a["status"], a["version"]), ("draft", 1))
        for state in ("active", "disabled", "active"):
            self.assertEqual(self.data(self.c["staff"].post("/agt/agents/framework-agent/status", {"status": state}))["status"], state)
        self.assertEqual(self.data(self.c["staff"].post("/agt/agents/framework-agent/status", {"status": "archived"}))["status"], "archived")
        self.assertGreater(len(self.data(self.c["student"].get("/agt/limits"))["defaults"]), 5)


class Registration(AgtBase):
    def test_AGT002_register_list_get_and_visibility(self):
        a = self.make_agent("staff", "Fee Helper", activate=False)
        self.assertEqual((a["status"], a["version"], a["slug"]), ("draft", 1, "fee-helper"))
        self.assertEqual(self.c["student"].get("/agt/agents/fee-helper")["status"], 404)           # drafts are invisible to others
        self.assertEqual(self.data(self.c["student"].get("/agt/agents"))["total"], 0)
        self.assertEqual(self.data(self.c["staff"].get("/agt/agents"))["total"], 1)
        self.data(self.c["staff"].post("/agt/agents/fee-helper/status", {"status": "active"}))
        seen = self.data(self.c["student"].get("/agt/agents/fee-helper"))
        self.assertTrue(seen["can_run"])
        self.assertNotIn("system_prompt", str(seen["config"]))                                       # non-owners never see the instructions
        self.assertIn("system_prompt", self.data(self.c["staff"].get("/agt/agents/fee-helper"))["config"])
        self.assertEqual(self.data(self.c["student"].get("/agt/agents", query="q=fee"))["total"], 1)
        self.assertEqual(self.c["student"].post("/agt/agents", {"name": "Nope Agent", "config": {}})["status"], 403)

    def test_AGT002_duplicate_slug_validation_and_archive(self):
        self.make_agent("staff", "Same Name")
        r = self.c["staff"].post("/agt/agents", {"name": "Same Name", "config": {"system_prompt": "x" * 30}})
        self.assertEqual(r["status"], 409)
        for bad in ({"name": "ab", "config": {}}, {"name": "Valid Name", "config": {"system_prompt": "short"}}):
            self.assertEqual(self.c["staff"].post("/agt/agents", bad)["status"], 422)
        self.data(self.c["staff"].post("/agt/agents/same-name/status", {"status": "archived"}))
        self.assertEqual(self.c["staff"].get("/agt/agents/same-name")["status"], 404)
        self.assertEqual(self.c["student"].post("/agt/agents/same-name/run", {"goal": "do something"})["status"], 404)

    def test_AGT003_configuration_validation_catalogue(self):
        c, base = self.c["staff"], {"system_prompt": "You are a careful assistant for the college.", "allowed_tools": ["calc.evaluate"]}
        ok = lambda cfg: c.post("/agt/agents/validate", {"config": {**base, **cfg}})["status"]
        self.assertEqual(ok({}), 200)
        self.assertEqual(ok({"bogus": 1}), 422)
        self.assertEqual(ok({"allowed_tools": ["no.such_tool"]}), 404)
        self.assertEqual(ok({"limits": {"max_steps": 9999}}), 422)
        self.assertEqual(ok({"permissions": {"run_roles": ["alien"]}}), 422)
        self.assertEqual(ok({"permissions": {"requires_approval_for": ["web.search"]}}), 422)         # approval for a tool it cannot use
        self.assertEqual(ok({"permissions": {"can_delegate_to": ["x"]}}), 422)                        # needs agent.delegate
        self.assertEqual(ok({"allowed_tools": ["agent.delegate"]}), 422)                              # delegate without targets
        self.assertEqual(ok({"model": {"temperature": 3}}), 422)
        self.assertEqual(ok({"output": {"format": "json"}}), 422)                                     # json output needs a schema
        self.assertEqual(ok({"output": {"format": "json", "schema": {"type": "object", "properties": {"a": {"type": "wat"}}}}}), 422)
        self.assertEqual(ok({"memory": {"allow_agent_scope": True}}), 403)                            # only admins
        v = self.data(c.post("/agt/agents/validate", {"config": {**base, "limits": {"max_steps": 5}}}))
        self.assertEqual(v["effective_limits"]["max_steps"], 5)
        self.assertEqual(v["effective_limits"]["max_tool_calls"], common.DEFAULT_LIMITS["max_tool_calls"])

    def test_AGT003_versions_diff_rollback_and_no_op_updates(self):
        c = self.c["staff"]
        self.make_agent("staff", "Versioned")
        same = self.data(c.call("PATCH", "/agt/agents/versioned", {"config": {"allowed_tools": ["calc.evaluate", "datetime.now"]}}))
        self.assertEqual(same["version"], 1)                                                         # identical configuration: no new version
        v2 = self.data(c.call("PATCH", "/agt/agents/versioned", {"config": {"allowed_tools": ["calc.evaluate"], "limits": {"max_steps": 4}}, "note": "tighten"}))
        self.assertEqual(v2["version"], 2)
        d = self.data(c.get("/agt/agents/versioned/diff", query="from=1&to=2"))
        paths = {x["path"] for x in d["changes"]}
        self.assertTrue({"allowed_tools", "limits.max_steps"} <= paths)
        self.assertEqual(next(x for x in d["changes"] if x["path"] == "allowed_tools")["removed"], ["datetime.now"])
        vs = self.data(c.get("/agt/agents/versioned/versions"))["versions"]
        self.assertEqual([v["version"] for v in vs], [2, 1])
        self.assertTrue(vs[0]["current"])
        back = self.data(c.post("/agt/agents/versioned/rollback", {"version": 1}))
        self.assertEqual(back["version"], 3)
        self.assertEqual(back["config"]["allowed_tools"], ["calc.evaluate", "datetime.now"])
        self.assertEqual(self.c["student"].get("/agt/agents/versioned/versions")["status"], 403)
        self.assertEqual(c.post("/agt/agents/versioned/rollback", {"version": 99})["status"], 404)

    def test_AGT003_only_owner_or_admin_can_change(self):
        self.make_agent("staff", "Owned Agent")
        r = self.c["staff2"].call("PATCH", "/agt/agents/owned-agent", {"description": "hijack"})
        self.assertEqual(r["status"], 403)
        self.assertEqual(self.c["staff2"].post("/agt/agents/owned-agent/status", {"status": "disabled"})["status"], 403)
        self.data(self.c["admin"].post("/agt/agents/owned-agent/status", {"status": "disabled"}))
        self.assertEqual(self.c["student"].post("/agt/agents/owned-agent/run", {"goal": "do something"})["status"], 404)


class Permissions(AgtBase):
    def test_AGT004_builder_cannot_grant_tools_they_do_not_hold(self):
        # trainer lacks knowledge.write/web.admin style permissions; web.use is for everyone, so use a custom tool needing agt.admin
        self.data(self.c["admin"].post("/agt/tools/custom", {"name": "custom.admin_note", "description": "reference table only admins may read", "kind": "table", "spec": {"table": {"a": "b"}}, "permission": "agt.admin"}), 201)
        r = self.c["staff"].post("/agt/agents", {"name": "Escalator", "config": {"system_prompt": "You are a helpful agent for the college.", "allowed_tools": ["custom.admin_note"]}})
        self.assertEqual(r["status"], 403)
        self.assertIn("cannot grant", r["json"]["error"]["message"])
        self.data(self.c["admin"].post("/agt/agents", {"name": "Admin Helper", "config": {"system_prompt": "You are a helpful agent for the college.", "allowed_tools": ["custom.admin_note"]}}), 201)

    def test_AGT004_run_roles_and_explanation(self):
        self.make_agent("staff", "Staff Only", permissions={"run_roles": ["staff", "registrar"]}, tools=["calc.evaluate", "web.search"])
        self.assertFalse(self.data(self.c["student"].get("/agt/agents/staff-only"))["can_run"])
        r = self.c["student"].post("/agt/agents/staff-only/run", {"goal": "work out something"})
        self.assertEqual(r["status"], 403)
        self.assertIn("not available to the 'student' role", r["json"]["error"]["message"])
        self.script([final("ok")])
        self.assertEqual(self.run_agent("staff", "staff-only")["status"], "succeeded")
        ex = self.data(self.c["student"].get("/agt/agents/staff-only/permissions"))
        self.assertFalse(ex["can_run"])
        self.assertEqual({t["tool"] for t in ex["usable_tools"]}, {"calc.evaluate", "web.search"})

    def test_AGT004_user_without_tool_permission_is_blocked_even_when_agent_allows_it(self):
        self.data(self.c["admin"].post("/agt/tools/custom", {"name": "custom.fee_table", "description": "fee lookup for registrars", "kind": "table", "spec": {"table": {"diploma": "KES 45,000"}}, "permission": "knowledge.write"}), 201)
        self.data(self.c["admin"].post("/agt/agents", {"name": "Fee Lookup", "activate": True, "config": {"system_prompt": "You look up fees for the college using your table.", "allowed_tools": ["custom.fee_table"]}}), 201)
        ex = self.data(self.c["student"].get("/agt/agents/fee-lookup/permissions"))
        self.assertEqual(ex["usable_tools"], [])
        self.assertIn("lack the permission", ex["blocked_tools"][0]["reason"])
        self.script([tool("custom.fee_table", key="diploma"), final("I could not read it.")])
        r = self.run_agent("student", "fee-lookup", goal="What is the diploma fee?")
        steps = self.c["student"].get(f"/agt/runs/{r['id']}/steps")["json"]["data"]["steps"]
        denied = next(s for s in steps if s["kind"] == "tool")
        self.assertEqual(denied["status"], "error")
        self.assertIn("lack the permission", denied["error"])
        self.script([tool("custom.fee_table", key="diploma"), final("KES 45,000")])
        ok = self.run_agent("registrar", "fee-lookup", goal="What is the diploma fee?")
        self.assertEqual(ok["output"], "KES 45,000")
        self.assertIn("KES 45,000", self.prompt_text())


class ToolRegistry(AgtBase):
    def test_AGT012_catalogue_lists_builtins_with_metadata(self):
        t = {x["name"]: x for x in self.data(self.c["student"].get("/agt/tools"))["tools"]}
        for n in ("calc.evaluate", "kb.search", "web.search", "web.read", "memory.remember", "agent.delegate", "task.assign", "workflow.run"):
            self.assertIn(n, t)
        self.assertTrue(t["task.assign"]["requires_approval"])
        self.assertEqual(t["web.search"]["side_effect"], "external")
        self.assertTrue(t["web.read"]["untrusted_output"])
        self.assertEqual(t["calc.evaluate"]["input_schema"]["required"], ["expression"])
        self.assertTrue(t["calc.evaluate"]["usable_by_you"])

    def test_AGT012_custom_table_tool_and_admin_settings(self):
        a = self.c["admin"]
        r = a.post("/agt/tools/custom", {"name": "custom.contacts", "description": "College department contact directory", "kind": "table",
                                          "spec": {"table": {"Registrar": "registrar@mau.test", "Finance": "finance@mau.test"}}}); self.assertEqual(r["status"], 201)
        for bad in ({"name": "badname", "kind": "table", "spec": {"table": {"a": "b"}}}, {"name": "custom.x1", "kind": "table", "spec": {}}, {"name": "custom.x2", "kind": "workflow", "spec": {"workflow": "nope"}},
                    {"name": "custom.x3", "kind": "table", "spec": {"table": {"a": "b"}}, "permission": "made.up"}):
            self.assertEqual(a.post("/agt/tools/custom", {"description": "d", **bad})["status"], 422, bad)
        self.assertEqual(a.post("/agt/tools/custom", {"name": "custom.contacts", "description": "d", "kind": "table", "spec": {"table": {"a": "b"}}})["status"], 409)
        self.assertEqual(self.c["staff"].post("/agt/tools/custom", {"name": "custom.s", "description": "d", "kind": "table", "spec": {"table": {"a": "b"}}})["status"], 403)
        res = self.data(self.c["staff"].post("/agt/tools/custom.contacts/invoke", {"input": {"key": "registrar"}}))
        self.assertEqual(res["output"]["value"], "registrar@mau.test")
        near = self.data(self.c["staff"].post("/agt/tools/custom.contacts/invoke", {"input": {"key": "fin"}}))
        self.assertEqual(near["output"]["similar_keys"], ["finance"])
        self.data(a.put("/agt/tools/custom.contacts/settings", {"enabled": False}))
        off = self.data(self.c["staff"].post("/agt/tools/custom.contacts/invoke", {"input": {"key": "registrar"}}))
        self.assertFalse(off["ok"])
        self.assertIn("disabled", off["error"])
        self.data(a.delete("/agt/tools/custom/custom.contacts"))

    def test_AGT012_extension_tools_must_be_namespaced_and_unique(self):
        from silas.agt.tools import Tool
        reg = self.sys.tools
        reg.register_extension(Tool("ana.describe", "Describe a dataset", {"type": "object"}, lambda c, a: {"ok": 1}, side_effect="none"))
        with self.assertRaises(ValidationError):
            reg.register_extension(Tool("noprefix", "x", {"type": "object"}, lambda c, a: 1))
        with self.assertRaises(ValidationError):
            reg.register_extension(Tool("calc.evaluate", "x", {"type": "object"}, lambda c, a: 1))
        self.assertIn("ana.describe", {t["name"] for t in reg.list(self.t)})


class ToolGate(AgtBase):
    def invoke(self, who, name, args, **kw):
        ctx = ToolContext(self.app, self.p(who), self.sys, None, kw.get("agent"))
        return self.sys.invoker.invoke(ctx, name, args)

    def test_AGT013_schema_validation_and_results(self):
        self.assertEqual(self.invoke("student", "calc.evaluate", {"expression": "2+3*4"}).output["result"], 14)
        for bad in ({}, {"expression": 5}, {"expression": "1", "extra": 1}, {"expression": "x" * 400}):
            r = self.invoke("student", "calc.evaluate", bad)
            self.assertFalse(r.ok, bad)
            self.assertEqual(r.error_code, "validation_error")
        r = self.invoke("student", "calc.evaluate", {"expression": "__import__('os')"})
        self.assertFalse(r.ok)
        self.assertEqual(self.invoke("student", "nope.tool", {}).error_code, "not_found")

    def test_AGT013_builtin_tools_behave(self):
        J = lambda n, a, who="student": self.invoke(who, n, a)
        self.assertEqual(J("json.get", {"data": {"a": [{"b": 7}]}, "path": "a.0.b"}).output["value"], 7)
        self.assertFalse(J("json.get", {"data": {"a": 1}, "path": "a.b.c"}).output["found"])
        st = J("text.stats", {"text": "Fees are KES 45,000 per term. Late payment attracts 5% penalty. Pay early."}).output
        self.assertEqual(st["sentences"] >= 2, True)
        fig = J("text.extract_figures", {"text": "Tuition is KES 45,000 per term and the penalty is 5% by 5 January 2026."}).output["figures"]
        self.assertTrue({"KES", "%", "date"} <= {f["unit"].split()[0] if f["unit"] else "" for f in fig} | {f["unit"] for f in fig})
        self.assertRegex(J("datetime.now", {"utc_offset_hours": 3}).output["iso"], r"\+03:00$")

    def test_AGT013_timeouts_and_crashes_are_contained(self):
        from silas.agt.tools import Tool
        reg = self.sys.tools
        import time as _t
        reg.register_extension(Tool("test.slow", "slow", {"type": "object"}, lambda c, a: _t.sleep(1.5), timeout_s=0.2, side_effect="none"))
        reg.register_extension(Tool("test.boom", "boom", {"type": "object"}, lambda c, a: 1 / 0, side_effect="none"))
        r = self.invoke("student", "test.slow", {}, agent=None) if False else None
        ctx = ToolContext(self.app, self.p("student"), self.sys, None, None)
        slow = self.sys.invoker.invoke(ctx, "test.slow", {})
        self.assertEqual(slow.error_code, "tool_timeout")
        boom = self.sys.invoker.invoke(ctx, "test.boom", {})
        self.assertEqual((boom.ok, boom.error_code), (False, "tool_error"))
        self.assertNotIn("division", boom.error)                                # internals are not leaked

    def test_AGT013_output_secrets_redacted_and_truncated(self):
        from silas.agt.tools import Tool, redact_secrets
        self.sys.tools.register_extension(Tool("test.leaky", "leaks", {"type": "object"}, lambda c, a: {"note": "password is hunter2hunter2 and key sk-abcdefghijklmnopqrstuv " + "x " * 5000}, side_effect="none"))
        r = self.sys.invoker.invoke(ToolContext(self.app, self.p("student"), self.sys, None, None), "test.leaky", {})
        self.assertNotIn("hunter2", r.text)
        self.assertNotIn("sk-abcdef", r.text)
        self.assertTrue(r.truncated)
        self.assertIn("[redacted", redact_secrets("bearer abcdefghijklmnopqrstuvwxyz0123"))

    def test_AGT014_allowlist_enforced_per_agent(self):
        agent = {"id": "a1", "slug": "x", "config": {"allowed_tools": ["calc.evaluate"], "permissions": {"requires_approval_for": []}}}
        ok = self.invoke("student", "calc.evaluate", {"expression": "1+1"}, agent=agent)
        self.assertTrue(ok.ok)
        no = self.invoke("student", "datetime.now", {}, agent=agent)
        self.assertEqual((no.ok, no.error_code), (False, "forbidden"))
        self.assertIn("not allowed to use", no.error)

    def test_AGT014_tenant_disable_and_approval_policy(self):
        a = self.c["admin"]
        self.data(a.put("/agt/tools/calc.evaluate/settings", {"enabled": False}))
        self.assertEqual(self.invoke("student", "calc.evaluate", {"expression": "1"}).error_code, "forbidden")
        self.data(a.put("/agt/tools/calc.evaluate/settings", {"enabled": True, "requires_approval": True}))
        r = self.invoke("student", "calc.evaluate", {"expression": "1"})
        self.assertTrue(r.needs_approval)
        self.data(a.put("/agt/tools/calc.evaluate/settings", {"requires_approval": False, "max_calls_per_run": 1}))
        self.assertTrue(self.invoke("student", "calc.evaluate", {"expression": "1"}).ok)
        self.assertEqual(self.c["staff"].put("/agt/tools/calc.evaluate/settings", {"enabled": False})["status"], 403)

    def test_AGT014_permission_gate_applies_to_the_calling_user(self):
        self.assertTrue(self.invoke("student", "web.search", {"query": "fees"}).error_code != "forbidden")
        self.app.config.set("web.user_daily_searches", 0, tenant_id=self.t, actor="t")                     # irrelevant here; the permission check precedes quotas
        from silas.core import security
        self.assertTrue(self.users["student"].can("agt.use"))
        self.assertFalse(self.users["student"].can("agt.build"))
        self.assertEqual(self.c["student"].post("/agt/tools/calc.evaluate/invoke", {"input": {"expression": "1"}})["status"], 403)


if __name__ == "__main__":
    unittest.main()
