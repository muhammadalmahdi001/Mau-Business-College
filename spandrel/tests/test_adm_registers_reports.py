"""ADM027 implementation status register, ADM028 dependency register, ADM030 administration reports."""
import json
import os
import tempfile
import time
import unittest

from silas.adm.registers import DependencyRegister, StatusRegister, parse_version, satisfies
from silas.errors import NotFound, ValidationError
from tests.adm_base import DAY, AdmBase


REGISTER = {"summary": {"generated_at": "2026-11-30"}, "features": [
    {"code": "AAA001", "name": "Alpha", "module": "AAA", "module_name": "Alpha module", "service": "aaa", "implementation_status": "GREEN", "files": ["silas/adm/common.py"], "tests": ["tests/x.py::t"], "ui_required": False, "release_complete": True},
    {"code": "AAA002", "name": "Beta search", "module": "AAA", "module_name": "Alpha module", "service": "aaa", "implementation_status": "YELLOW", "files": ["silas/adm/gone.py"], "tests": [], "ui_required": True,
     "remaining_limitations": "needs the screen", "release_complete": False},
    {"code": "AAA003", "name": "Gamma", "module": "AAA", "service": "aaa", "implementation_status": "BLACK", "files": [], "missing_dependencies": ["torch"], "tests": ["t"]},
    {"code": "BBB001", "name": "Delta", "module": "BBB", "service": "bbb", "implementation_status": "RED", "planned_batch": 9, "files": []},
    {"code": "BBB002", "name": "Epsilon", "module": "BBB", "service": "bbb", "implementation_status": "GREEN", "files": ["silas/api/routes_adm.py"], "tests": ["t"], "release_complete": True}],
    "black_register": [{"id": "BLK-1", "missing": "torch and transformers and a GPU", "features": ["AAA003"]}, {"id": "BLK-2", "missing": "numpy installed", "features": []}]}


class StatusRegisterTests(AdmBase):
    def setUp(self):
        super().setUp()
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, "register.json")
        with open(self.path, "w") as f:
            json.dump(REGISTER, f)
        self.app.config.set("adm.register_path", self.path, tenant_id=self.t)
        self.R = self.h.status

    def test_ADM027_summary_and_modules_are_computed_from_the_register_file(self):
        s = self.R.summary(self.t)
        self.assertEqual((s["total"], s["delivered"], s["not_started"]), (5, 3, 1))
        self.assertEqual(s["by_status"], {"GREEN": 2, "YELLOW": 1, "BLACK": 1, "RED": 1})
        self.assertEqual(s["release_complete"], 2)
        self.assertEqual(s["ui_pending"], 1)
        mods = {m["module"]: m for m in self.R.modules(self.t)}
        self.assertEqual((mods["AAA"]["total"], mods["AAA"]["state"]), (3, "in progress"))
        self.assertEqual(mods["BBB"]["delivered_share"], 0.5)

    def test_ADM027_search_filters_by_status_module_text_and_pages(self):
        self.assertEqual([f["code"] for f in self.R.search(self.t, status="GREEN")["features"]], ["AAA001", "BBB002"])
        self.assertEqual(self.R.search(self.t, module="bbb")["total"], 2)
        self.assertEqual(self.R.search(self.t, q="screen")["features"][0]["code"], "AAA002")
        self.assertEqual(self.R.search(self.t, ui_required=True)["total"], 1)
        self.assertEqual(len(self.R.search(self.t, limit=2, offset=3)["features"]), 2)
        with self.assertRaises(ValidationError):
            self.R.search(self.t, status="PURPLE")

    def test_ADM027_feature_detail_joins_live_routes_files_and_black_items(self):
        routes = [{"method": "GET", "path": "/x", "codes": ["AAA003"], "permission": "adm.use"}]
        f = self.R.feature(self.t, "aaa003", routes)
        self.assertEqual(f["route_count"], 1)
        self.assertEqual(f["black"], ["BLK-1"])
        self.assertEqual(self.R.feature(self.t, "AAA001")["files_present"], {"silas/adm/common.py": True})
        with self.assertRaises(NotFound):
            self.R.feature(self.t, "ZZZ999")

    def test_ADM027_blockers_gate_and_drift_say_exactly_what_is_wrong(self):
        b = self.R.blockers(self.t)
        self.assertEqual(b["release_blockers"], 2)
        self.assertEqual(b["not_started_by_module"], {"BBB": 1})
        self.assertEqual(b["black_dependencies"][0]["worst_status"], "BLACK")
        gate = self.R.release_gate(self.t, require_modules=["aaa"])
        self.assertFalse(gate["ready"])
        reasons = {r["code"]: r["reason"] for r in gate["reasons"]}
        self.assertEqual(reasons["AAA002"], "needs its screen")
        self.assertIn("torch", reasons["AAA003"])
        self.assertTrue(self.R.release_gate(self.t, require_modules=["nothing"])["ready"])
        drift = self.R.drift(self.t, [{"method": "GET", "path": "/y", "codes": ["QQQ001"]}])
        kinds = {(p["kind"], p["code"]) for p in drift["problems"]}
        self.assertIn(("file_missing", "AAA002"), kinds)
        self.assertIn(("no_test", "AAA002"), kinds)
        self.assertIn(("unknown_code", "QQQ001"), kinds)
        self.assertIn(("no_route", "BBB002"), kinds)
        self.assertFalse(drift["clean"])

    def test_ADM027_missing_register_file_is_reported_not_faked(self):
        self.app.config.set("adm.register_path", os.path.join(self.dir, "nothing.json"), tenant_id=self.t)
        with self.assertRaises(NotFound):
            self.R.summary(self.t)

    def test_ADM027_the_real_register_of_this_project_loads_and_has_no_drift_in_files(self):
        self.app.config.set("adm.register_path", "", tenant_id=self.t)
        s = self.R.summary(self.t)
        self.assertGreater(s["total"], 400)
        self.assertEqual(sum(s["by_status"].values()), s["total"])
        missing = [p for p in self.R.drift(self.t)["problems"] if p["kind"] == "file_missing"]
        self.assertEqual(missing, [])

    def test_ADM027_csv_export_is_audited(self):
        raw = self.R.export_csv(self.u["admin"], status="GREEN").decode("utf-8-sig")
        self.assertIn("AAA001", raw)
        self.assertNotIn("AAA002", raw)
        self.assertTrue(self.app.audit.search(tenant_id=self.t, action="adm.register.export"))


class DependencyTests(AdmBase):
    def setUp(self):
        super().setUp()
        self.D = self.h.deps
        self.root = tempfile.mkdtemp()
        self.D.root = type(self.D.root)(self.root)

    def write(self, name, text):
        with open(os.path.join(self.root, name), "w") as f:
            f.write(text)

    def test_ADM028_version_comparison_handles_ranges_suffixes_and_compatible_release(self):
        self.assertEqual(parse_version("2.1.0rc1"), (2, 1, 0))
        self.assertEqual(satisfies("1.24.3", ">=1.24,<2.0"), (True, []))
        self.assertEqual(satisfies("2.0.1", ">=1.24,<2.0"), (False, ["<2.0"]))
        self.assertTrue(satisfies("3.1.9", "~=3.1")[0])
        self.assertFalse(satisfies("3.2.0", "~=3.1.0")[0])
        self.assertTrue(satisfies("1.0", "==1.0.0")[0])
        self.assertTrue(satisfies("9.9", "")[0])
        self.assertEqual(satisfies("1.0", "!=1.0"), (False, ["!=1.0"]))

    def test_ADM028_manifest_parses_extras_comments_markers_and_flags_unreadable_lines(self):
        self.write("requirements.txt", "# core\nnumpy>=1.24,<3  # math\npsycopg[binary]>=3.1\n-r other.txt\nbad line !!\n\nPyYAML==6.0.1 ; python_version>'3.8'\n")
        m = self.D.manifest()
        names = {e["name"]: e for e in m["entries"] if e.get("name")}
        self.assertEqual(names["numpy"]["spec"], ">=1.24,<3")
        self.assertEqual(names["numpy"]["note"], "math")
        self.assertEqual(names["psycopg"]["extras"], "[binary]")
        self.assertTrue(names["pyyaml"]["pinned"])
        self.assertEqual(sum(1 for e in m["entries"] if not e.get("name")), 1)
        self.assertEqual(m["missing_manifests"], ["requirements-prod.txt", "requirements-hf.txt"])

    def test_ADM028_package_check_distinguishes_ok_missing_and_wrong_version(self):
        self.write("requirements.txt", "unittest-xml-reporting-not-real-pkg>=1\nsetuptools>=0.1\npip<0.0.1\n")
        out = self.D.packages()
        status = {p["package"]: p["status"] for p in out["packages"]}
        self.assertEqual(status["unittest-xml-reporting-not-real-pkg"], "missing")
        self.assertIn(status["setuptools"], ("ok", "present_unversioned"))
        self.assertEqual(status["pip"], "wrong_version")
        self.assertFalse(out["core_ok"])
        self.assertEqual(sorted(out["core_problems"]), ["pip", "unittest-xml-reporting-not-real-pkg"])

    def test_ADM028_no_manifest_files_is_reported_as_a_gap(self):
        out = self.D.packages()
        self.assertEqual(out["packages"], [])
        self.assertEqual(len(out["missing_manifests"]), 3)

    def test_ADM028_degradations_name_services_and_the_fallback_when_optional_packages_are_missing(self):
        deg = self.D.degradations()
        for entry in deg["services"]:
            self.assertTrue(entry["missing"])
            self.assertTrue(entry["fallback"])
            self.assertTrue(entry["capabilities_at_risk"])
        saved = self.D._importable
        self.D._importable = lambda name: False
        try:
            all_missing = self.D.degradations()
        finally:
            self.D._importable = saved
        self.assertGreaterEqual(all_missing["affected"], deg["affected"])
        self.assertFalse(all_missing["healthy"])

    def test_ADM028_external_systems_report_database_provider_keys_and_tools(self):
        ext = self.D.external(self.t)
        names = {s["name"]: s for s in ext["systems"]}
        self.assertTrue(names["database"]["ok"])
        self.assertTrue(names["model provider: stub"]["ok"])
        self.app.model_keys.revoke(self.t, self.prov["id"])
        ext = self.D.external(self.t)
        self.assertIn("model provider: stub", ext["unhealthy"])
        self.assertEqual({t["name"] for t in ext["tools"]}, {"tesseract (OCR)", "libreoffice (conversion)", "pg_dump (PostgreSQL backups)", "git"})
        self.assertIn("exists", ext["storage"]["backups"])

    def test_ADM028_connectors_must_have_answered_recently_to_count_as_healthy(self):
        reg = self.app.intg.registry
        self.app.config.set("intg.allow_loopback", True, tenant_id=self.t)
        reg.save(self.u["admin"], "sis", "portal", self.stub.url, auth_type="none")
        self.assertIn("connector: sis", self.D.external(self.t)["unhealthy"])          # never reached
        reg.mark(self.t, "sis", True)
        self.assertNotIn("connector: sis", self.D.external(self.t)["unhealthy"])
        self.app.db.execute("UPDATE intg_connectors SET last_ok_at=? WHERE name='sis'", [time.time() - 8 * 3600])
        self.assertIn("connector: sis", self.D.external(self.t)["unhealthy"])          # answered, but not for eight hours
        reg.mark(self.t, "sis", False, "connection refused")
        detail = {s["name"]: s["detail"] for s in self.D.external(self.t)["systems"]}["connector: sis"]
        self.assertEqual(detail, "connection refused")

    def test_ADM028_black_items_are_matched_to_what_this_machine_can_run(self):
        self.write("requirements.txt", "numpy\n")
        reg = StatusRegister(self.app)
        path = os.path.join(self.root, "r.json")
        with open(path, "w") as f:
            json.dump(REGISTER, f)
        self.app.config.set("adm.register_path", path, tenant_id=self.t)
        out = self.D.black_status(self.t, reg)
        by = {i["id"]: i for i in out["items"]}
        self.assertEqual(by["BLK-1"]["needs"], ["torch", "transformers"])
        self.assertIn("BLK-2", [i["id"] for i in out["items"]])
        self.assertEqual(by["BLK-2"]["needs"], ["numpy"])

    def test_ADM028_offline_readiness_lists_what_is_missing(self):
        off = self.D.offline(self.t)
        self.assertFalse(off["ready"])
        self.assertTrue(any("weights present" in p for p in off["problems"]) or any("offline" in p.lower() for p in off["problems"]))

    def test_ADM028_overview_verdict_blocked_when_core_packages_missing(self):
        self.write("requirements.txt", "definitely-not-installed-package-xyz>=1\n")
        self.assertEqual(self.D.overview(self.t)["verdict"], "blocked")


class Reports(AdmBase):
    def seed(self):
        for i in range(30):
            self.meter("student", n=1, age=i * 3600)
        for _ in range(25):
            self.call("student", cost=0.4, latency=900.0)
        for _ in range(5):
            self.call("student", ok=0, error="provider timeout after 30 s", cost=0.0)
        cid, mids = self.conversation("student")
        for u, r, tags in (("student", 1, ()), ("trainer", -1, ["wrong"]), ("staff", -1, ["wrong"]), ("registrar", -1, ["outdated"])):
            self.feedback(u, mids[1], r, tags)

    def test_ADM030_report_contains_metrics_findings_headline_and_is_stored(self):
        self.seed()
        r = self.h.reports.build(self.u["admin"], "weekly")
        self.assertEqual(r["metrics"]["requests"], 30)
        self.assertEqual(r["metrics"]["ai_calls"], 30)
        self.assertAlmostEqual(r["metrics"]["model_error_rate"], 5 / 30, places=3)
        self.assertEqual(r["metrics"]["cost"], 10.0)
        self.assertIn(r["headline"]["state"], ("needs attention", "watch", "steady"))
        areas = {f["area"] for f in r["findings"]}
        self.assertIn("backups", areas)                                  # no backup exists in the fixture
        self.assertIsNone(r["changes"])                                  # nothing to compare with yet
        self.assertEqual(self.h.reports.get(self.t, r["id"])["metrics"], r["metrics"])
        self.assertEqual(self.h.reports.list(self.t)[0]["id"], r["id"])
        sev = [f["severity"] for f in r["findings"]]
        self.assertEqual(sev, sorted(sev, key=lambda s: {"high": 0, "medium": 1, "low": 2}[s]))

    def test_ADM030_findings_follow_fixed_rules(self):
        self.seed()
        self.app.config.set("models.monthly_budget", 8.0, tenant_id=self.t)
        r = self.h.reports.build(self.u["admin"], "monthly")
        text = [(f["severity"], f["area"], f["finding"]) for f in r["findings"]]
        self.assertIn(("high", "cost", "The monthly AI budget has been used up"), text)
        self.assertEqual(r["metrics"]["feedback_total"], 4)                                  # below the 20-rating minimum, so no quality finding yet
        self.assertFalse(any(f["area"] == "quality" for f in r["findings"]))
        self.assertTrue(any(f["area"] == "models" and "Only one chat model" in f["finding"] for f in r["findings"]))
        self.assertFalse(any(f["area"] == "access" and "only one administrator" in f["finding"].lower() for f in r["findings"]))      # the fixture has two

    def test_ADM030_second_report_is_compared_with_the_first_and_direction_is_judged_per_metric(self):
        self.seed()
        first = self.h.reports.build(self.u["admin"], "weekly")
        for _ in range(10):
            self.call("student", cost=1.0)
        second = self.h.reports.build(self.u["admin"], "weekly")
        ch = second["changes"]
        self.assertEqual(ch["cost"]["previous"], 10.0)
        self.assertEqual(ch["cost"]["current"], 20.0)
        self.assertEqual((ch["cost"]["change_pct"], ch["cost"]["verdict"]), (100.0, "worse"))
        self.assertEqual(ch["ai_calls"]["verdict"], "neutral")
        self.assertEqual(ch["requests"]["verdict"], "same")
        self.assertTrue(any(f["finding"] == "Spend jumped compared with the last report" for f in second["findings"]))
        cmp = self.h.reports.compare(self.t, first["id"], second["id"])
        self.assertEqual(cmp["older"], first["id"])
        self.assertEqual(cmp["metrics"]["cost"]["change"], 10.0)
        with self.assertRaises(ValidationError):
            self.h.reports.compare(self.t, first["id"], self.h.reports.build(self.u["admin"], "monthly")["id"])

    def test_ADM030_security_report_includes_the_security_section_and_weekly_does_not(self):
        sec = self.h.reports.build(self.u["admin"], "security")
        self.assertIn("security", sec["sections"])
        self.assertTrue(sec["sections"]["security"]["audit_chain"]["ok"])
        self.assertNotIn("security", self.h.reports.build(self.u["admin"], "weekly")["sections"])
        with self.assertRaises(ValidationError):
            self.h.reports.build(self.u["admin"], "yearly")

    def test_ADM030_trend_reads_the_series_from_stored_reports(self):
        for n in range(4):
            for _ in range(5):
                self.call("student", cost=1.0 + n)
            self.h.reports.build(self.u["admin"], "weekly")
        t = self.h.reports.trend(self.t, "weekly", "cost")
        self.assertEqual(t["points"], 4)
        self.assertEqual(t["direction"], "rising")
        with self.assertRaises(ValidationError):
            self.h.reports.trend(self.t, "weekly", "vibes")

    def test_ADM030_rendering_to_markdown_word_html_and_csv(self):
        self.seed()
        r = self.h.reports.build(self.u["admin"], "weekly")
        md, ctype, name = self.h.reports.render(self.u["admin"], r["id"], "md")
        self.assertIn("Key figures", md.decode())
        self.assertTrue(name.endswith(".md"))
        docx, ctype, name = self.h.reports.render(self.u["admin"], r["id"], "docx")
        self.assertEqual(docx[:2], b"PK")
        self.assertIn("wordprocessingml", ctype)
        html, ctype, _ = self.h.reports.render(self.u["admin"], r["id"], "html")
        self.assertIn("<table", html.decode())
        csv, _, _ = self.h.reports.render(self.u["admin"], r["id"], "csv")
        self.assertIn("requests", csv.decode("utf-8-sig"))
        with self.assertRaises(ValidationError):
            self.h.reports.render(self.u["admin"], r["id"], "exe")
        with self.assertRaises(NotFound):
            self.h.reports.render(self.u["admin"], "rpt_nope", "md")

    def test_ADM030_reports_contain_no_message_text_or_personal_details(self):
        cid, mids = self.conversation("student", ("my number is 0712345678", "private answer text xyz"))
        self.feedback("student", mids[1], -1, ["wrong"], comment="comment with secret phrase zebra")
        r = self.h.reports.build(self.u["admin"], "weekly")
        blob = json.dumps(r)
        for needle in ("0712345678", "private answer text", "zebra", "student1@"):
            self.assertNotIn(needle, blob)

    def test_ADM030_due_reports_are_built_by_the_nightly_job_once_and_old_ones_are_pruned(self):
        self.assertEqual(self.h.reports.due(self.t), ["weekly", "monthly"])
        out = self.h.reports.nightly(self.t)
        self.assertEqual(len(out["built"]), 2)
        self.assertEqual(self.h.reports.due(self.t), [])
        self.assertEqual(self.h.reports.nightly(self.t)["built"], [])
        self.app.config.set("adm.reports_keep", 1, tenant_id=self.t)
        self.h.reports.build(self.u["admin"], "weekly")
        self.h.reports.build(self.u["admin"], "weekly")
        self.assertEqual(self.h.reports.nightly(self.t)["pruned"], 2)
        self.app.config.set("adm.reports_auto", False, tenant_id=self.t)
        self.assertEqual(self.h.reports.due(self.t), [])


if __name__ == "__main__":
    unittest.main()
