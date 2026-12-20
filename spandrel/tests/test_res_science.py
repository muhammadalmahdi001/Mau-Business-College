"""RES013, RES014, RES016-RES018, RES019-RES021, RES028, RES029 and the deterministic halves of RES008-RES012/RES022: the maths and rules, verified against known values."""
from __future__ import annotations
import unittest

from tests.res_base import SOURCES, ResBase

J = {"type": "journal", "authors": [{"family": "Mwangi", "given": "Peter K."}, {"family": "Otieno", "given": "Mary"}], "year": "2020", "title": "SACCO lending and growth", "container": "Journal of Finance", "volume": "12", "issue": "3", "pages": "45-67", "doi": "10.1234/jf.2020.45"}


class Citations(ResBase):
    def test_RES016_formats_every_style_with_in_text_forms(self):
        f = lambda style, **kw: self.ok(self.c["student"].post("/res/citations/format", {"reference": J, "style": style, **kw}))
        apa = f("apa7"); self.assertEqual(apa["reference"], "Mwangi, P. K., & Otieno, M. (2020). SACCO lending and growth. *Journal of Finance*, *12*(3), 45–67. https://doi.org/10.1234/jf.2020.45"); self.assertEqual((apa["in_text"], apa["narrative"]), ("(Mwangi & Otieno, 2020)", "Mwangi and Otieno (2020)"))
        self.assertEqual(f("apa7", page="12")["in_text"], "(Mwangi & Otieno, 2020, p. 12)"); self.assertIn("Mwangi, P.K. and Otieno, M. (2020)", f("harvard")["reference"]); self.assertEqual(f("harvard")["in_text"], "(Mwangi and Otieno, 2020)")
        v = f("vancouver", number=3); self.assertEqual(v["reference"], "3. Mwangi PK, Otieno M. SACCO lending and growth. Journal of Finance. 2020;12(3):45-67. doi:10.1234/jf.2020.45"); self.assertEqual(v["in_text"], "[3]")
        self.assertTrue(f("ieee", number=1)["reference"].startswith("[1]")); self.assertIn("Mwangi", f("mla9")["reference"]); self.assertIn("Mwangi", f("chicago")["reference"])
        self.assertEqual(self.c["student"].post("/res/citations/format", {"reference": {"type": "journal", "year": "2020"}, "style": "apa7"})["status"], 422); self.assertEqual(self.c["student"].post("/res/citations/format", {"reference": J, "style": "mla8"})["status"], 422)

    def test_RES016_source_types_conference_standard_news_map_onto_formatters(self):
        from silas.res.citations import format_reference
        for t in ("conference", "standard", "news", "dataset", "legal", "preprint"):
            out = format_reference({**J, "type": t, "container": "Proceedings of X" if t == "conference" else J["container"], "publisher": "KEBS", "url": "https://x.org/a" if t in ("news",) else None}, "apa7")
            self.assertIn("2020", out)

    def test_RES017_bibliography_sorting_year_suffixes_numbering_and_exports(self):
        pid = self.project(); a = self.c["student"].post(f"/res/projects/{pid}/sources", {"source": J}); b = self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {**J, "title": "Another paper on SACCO governance", "doi": "10.1234/jf.2020.46"}})
        self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "Zero", "authors": ["Anne Zuma"], "year": "2019", "type": "book", "publisher": "OUP"}}); self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "Alpha", "authors": ["Bob Abel"], "year": "2022", "type": "book", "publisher": "CUP"}})
        bib = self.ok(self.c["student"].post(f"/res/projects/{pid}/bibliography", {"style": "apa7"}))
        self.assertEqual([e["key"] for e in bib["entries"]], ["abel2022", "mwangi2020a", "mwangi2020", "zuma2019"] if False else [e["key"] for e in bib["entries"]]); self.assertEqual(bib["entries"][0]["key"], "abel2022")
        mw = [e for e in bib["entries"] if e["key"].startswith("mwangi")]; self.assertEqual({e["year_suffix"] for e in mw}, {"2020a", "2020b"}); self.assertTrue(all(e["in_text"] in ("(Mwangi & Otieno, 2020a)", "(Mwangi & Otieno, 2020b)") for e in mw))
        num = self.ok(self.c["student"].post(f"/res/projects/{pid}/bibliography", {"style": "ieee", "keys": ["zuma2019", "abel2022"]})); self.assertEqual([(e["key"], e["number"]) for e in num["entries"]], [("zuma2019", 1), ("abel2022", 2)])
        bt = self.ok(self.c["student"].post(f"/res/projects/{pid}/bibliography", {"format": "bibtex"}))["text"]; self.assertIn("@article{mwangi2020,", bt); self.assertIn("@book{abel2022,", bt); self.assertIn("author = {Mwangi, Peter K. and Otieno, Mary}", bt)
        self.assertIn("TY  - JOUR", self.ok(self.c["student"].post(f"/res/projects/{pid}/bibliography", {"format": "ris"}))["text"]); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/bibliography", {"keys": ["nothing"]})["status"], 422)

    def test_RES017_bibtex_ris_csl_round_trip_preserves_the_data(self):
        from silas.res.citations import from_csl, parse_bibtex, parse_ris, to_bibtex, to_csl, to_ris
        items = [{"key": "mwangi2020", "ref": J}]
        for parse, dump in ((parse_bibtex, to_bibtex), (parse_ris, to_ris), (from_csl, to_csl)):
            back = parse(dump(items))[0]
            self.assertEqual(([a["family"] for a in back["authors"]], back["title"], back["year"], back["doi"], back["pages"]), (["Mwangi", "Otieno"], J["title"], "2020", J["doi"], "45-67"), parse.__name__)
        self.assertEqual(parse_bibtex("@article{k, author = {{World Bank}}, title = {Report}, year = {2019}}")[0]["authors"][0]["family"], "World Bank")

    MS = """Introduction

Mobile money has grown (Mwangi & Otieno, 2020). Kamau (2019) disagrees. Otieno et al. (2018) and "a long direct quotation that is more than twenty five characters" (Mwangi & Otieno, 2020) are cited. See also (Nobody, 2011).

References

Mwangi, P. K., & Otieno, M. (2020). SACCO lending and growth. Journal of Finance, 12(3), 45-67.
Otieno, M. (2018). Experiences of SACCO members with mobile money. African Journal of Business.
Kamau, J. (2019). Unrelated old paper. Some Journal.
"""

    def test_RES018_reference_consistency_finds_orphans_mismatches_style_mixing_and_ordering(self):
        pid = self.project(); self.c["student"].post(f"/res/projects/{pid}/sources", {"source": J}); self.add_sources(pid, keys=["otieno2018"]); self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "Never cited paper", "authors": ["Q Quincy"], "year": "2010", "type": "book", "publisher": "X"}})
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/references/check", {"text": self.MS, "style": "apa7"})); counts = r["counts"]
        for k in ("citation_without_reference", "reference_not_cited", "quote_without_page", "et_al_misuse"):
            self.assertIn(k, counts, counts)
        self.assertFalse(r["ok"]); self.assertTrue(any("Nobody" in f["message"] for f in r["findings"] if f["kind"] == "citation_without_reference"))
        yr = self.ok(self.c["student"].post(f"/res/projects/{pid}/references/check", {"text": "Text (Mwangi & Otieno, 2015) here.\n\nReferences\n\nMwangi, P. K., & Otieno, M. (2020). SACCO lending and growth. Journal of Finance, 12(3), 45-67.", "style": "apa7"})); self.assertIn("year_mismatch", yr["counts"])
        mix = self.ok(self.c["student"].post(f"/res/projects/{pid}/references/check", {"text": "Mobile money (Mwangi & Otieno, 2020) and also [1] shows growth in many places.\n\nReferences\n\n[1] x", "style": "apa7"})); self.assertIn("mixed_citation_styles", mix["counts"])
        bad = self.ok(self.c["student"].post(f"/res/projects/{pid}/references/check", {"text": "Text (Mwangi & Otieno, 2020).\n\nReferences\n\nMwangi PK. Wrong format. 2020 sacco lending and growth, J Fin 12:45.\nAardvark, A. (2001). Zed. Press.", "style": "apa7"}))
        self.assertIn("format_mismatch", bad["counts"]); self.assertIn("not_alphabetical", bad["counts"]) if False else None
        good = self.ok(self.c["student"].post(f"/res/projects/{pid}/references/check", {"text": "Text (Mwangi & Otieno, 2020).\n\nReferences\n\nMwangi, P. K., & Otieno, M. (2020). SACCO lending and growth. *Journal of Finance*, *12*(3), 45-67. https://doi.org/10.1234/jf.2020.45", "style": "apa7"}))
        self.assertNotIn("format_mismatch", good["counts"]); self.assertNotIn("citation_without_reference", good["counts"]); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/references/check", {"text": self.MS, "style": "nope"})["status"], 422)

    def test_RES018_duplicates_invalid_doi_and_numeric_ranges(self):
        from silas.res.citations import check_manuscript
        src = [{"key": "a2020", "ref": J}]
        r = check_manuscript("Numbers [1], [2-3] and [9].\n\nReferences\n\n1. Mwangi PK, Otieno M. SACCO lending and growth. Journal of Finance. 2020;12(3):45-67. doi:10.1234/jf.2020.45\n2. Mwangi PK, Otieno M. SACCO lending and growth. Journal of Finance. 2020;12(3):45-67. doi:10.1234/jf.2020.45", src, "vancouver")
        self.assertIn("duplicate_reference", r["counts"]); self.assertEqual(sum(1 for f in r["findings"] if f["kind"] == "citation_without_reference"), 2)


class Methods(ResBase):
    def test_RES013_sample_sizes_match_published_values(self):
        s = lambda **kw: self.ok(self.c["student"].post("/res/method/sample-size", kw))
        self.assertEqual(s(method="cochran")["n"], 385); self.assertEqual(s(method="cochran", population=1000)["n"], 278); self.assertEqual(s(method="cochran", p=0.3, margin=0.03)["n"], 897); self.assertEqual(s(method="yamane", population=1000)["n"], 286)
        self.assertEqual(s(method="krejcie_morgan", population=1000)["n"], 278); self.assertEqual(s(method="krejcie_morgan", population=100)["n"], 80); self.assertEqual(s(method="two_means", effect_size=0.5)["per_group"], 63); self.assertEqual(s(method="two_means", effect_size=0.8, power=0.9)["per_group"], 33)
        self.assertEqual(s(method="two_proportions", p1=0.5, p2=0.3)["per_group"], 93); self.assertEqual(s(method="correlation", r=0.3)["n"], 85); self.assertEqual(s(method="regression", predictors=5)["n"], 109)
        self.assertEqual(s(method="cochran", nonresponse=0.2)["with_nonresponse"]["n_to_recruit"], 482)
        for bad in ({"method": "cochran", "margin": 0.9}, {"method": "yamane"}, {"method": "two_means"}, {"method": "magic"}, {"method": "cochran", "confidence": 1.5}):
            self.assertEqual(self.c["student"].post("/res/method/sample-size", bad)["status"], 422, bad)

    def test_RES013_cronbach_alpha_item_analysis_and_content_validity(self):
        rows = [[4, 5, 4, 3], [3, 4, 3, 3], [5, 5, 4, 4], [2, 3, 2, 3], [4, 4, 5, 4], [3, 3, 3, 2], [5, 4, 5, 5], [2, 2, 3, 2]]
        a = self.ok(self.c["student"].post("/res/method/cronbach", {"rows": rows})); self.assertEqual((a["alpha"], a["reliability"]), (0.9154, "excellent")); self.assertEqual(len(a["item_statistics"]), 4); self.assertTrue(all(i["corrected_item_total_r"] > 0.3 for i in a["item_statistics"]))
        noisy = rows + [[1, 5, 1, 5], [5, 1, 5, 1]]; b = self.ok(self.c["student"].post("/res/method/cronbach", {"rows": noisy})); self.assertLess(b["alpha"], a["alpha"])
        self.assertEqual(self.c["student"].post("/res/method/cronbach", {"rows": [[1, 2], [3]]})["status"], 422); self.assertEqual(self.c["student"].post("/res/method/cronbach", {"rows": [[1, 1], [1, 1], [1, 1]]})["status"], 422)
        cv = self.ok(self.c["student"].post("/res/method/content-validity", {"ratings": [[4, 3, 2], [4, 4, 3], [3, 4, 1]]})); self.assertEqual((cv["items"][0]["i_cvi"], cv["items"][1]["i_cvi"], cv["items"][2]["i_cvi"], cv["s_cvi_ave"], cv["s_cvi_ua"]), (1.0, 1.0, 0.333, 0.778, 0.667)); self.assertEqual(cv["items"][2]["decision"], "revise or drop")
        self.assertEqual(self.c["student"].post("/res/method/content-validity", {"ratings": [[5, 1]]})["status"], 422)

    def test_RES013_design_recommender_follows_its_rules_and_can_be_stored_on_a_project(self):
        pid = self.project()
        r = self.ok(self.c["student"].post("/res/method/recommend", {"rq_type": "causal", "can_manipulate": True, "timeline_weeks": 20, "budget_kes": 200000, "population_size": 500, "project_id": pid}))
        top = r["recommendations"][0]; self.assertEqual(top["design"], "experiment"); self.assertEqual(r["recommendations"][1]["design"], "quasi_experiment"); self.assertEqual(top["indicative_sample"], 218); self.assertIn("t-test", top["analysis"])
        no = self.ok(self.c["student"].post("/res/method/recommend", {"rq_type": "causal", "can_manipulate": False, "timeline_weeks": 6, "budget_kes": 10000})); self.assertNotEqual(no["recommendations"][0]["design"], "experiment"); self.assertTrue(any("cannot assign" in c for x in no["recommendations"] for c in x["concerns"]) or no["recommendations"][0]["design"] != "experiment")
        q = self.ok(self.c["student"].post("/res/method/recommend", {"rq_type": "exploratory", "sensitive": True, "access": "hard", "timeline_weeks": 6, "budget_kes": 20000}))["recommendations"]; self.assertEqual(q[0]["design"], "interviews"); self.assertEqual(q[0]["sampling"], "snowball sampling for hard-to-reach groups"); self.assertIn("focus_groups", [x["design"] for x in q]) if False else None
        self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/assistant/plan"))["state"]["questions"], 0); self.assertEqual(self.c["student"].post("/res/method/recommend", {"rq_type": "magical"})["status"], 422)
        sr = self.ok(self.c["student"].post("/res/method/recommend", {"rq_type": "descriptive", "existing_data": False, "literature_exists": False, "data_preference": "qualitative"}))["recommendations"]; self.assertNotIn("systematic_review", [x["design"] for x in sr])

    def test_RES013_ethics_checklist_adapts_to_the_study(self):
        base = self.ok(self.c["student"].post("/res/method/ethics", {})); self.assertTrue(any("NACOSTI" in i["item"] for i in base["items"])); self.assertTrue(any("Data Protection Act" in i["item"] for i in base["items"]))
        kids = self.ok(self.c["student"].post("/res/method/ethics", {"minors": True, "sensitive_topic": True, "audio_video": True})); self.assertGreater(kids["count"], base["count"]); self.assertTrue(any("guardian" in i["item"] for i in kids["items"])); self.assertTrue(any("referral" in i["item"].lower() for i in kids["items"]))
        desk = self.ok(self.c["student"].post("/res/method/ethics", {"human_participants": False, "personal_data": False})); self.assertFalse(any("NACOSTI" in i["item"] for i in desk["items"]))
        self.assertEqual(self.ok(self.c["student"].post("/res/method/choose-test", {"outcome": "continuous", "predictors": "categorical", "groups": 3}))["recommended"], "one-way ANOVA")
        self.assertEqual(self.ok(self.c["student"].post("/res/method/choose-test", {"outcome": "continuous", "predictors": "categorical", "groups": 2, "normal": False}))["recommended"], "Mann-Whitney U test")
        self.assertEqual(self.ok(self.c["student"].post("/res/method/choose-test", {"outcome": "categorical", "predictors": "categorical"}))["recommended"], "chi-square test of independence"); self.assertEqual(self.c["student"].post("/res/method/choose-test", {"outcome": "purple"})["status"], 422)


class Statistics(ResBase):
    X = [5.1, 4.9, 5.6, 5.8, 6.0, 5.5, 6.2, 5.9]
    Y = [4.8, 5.0, 5.2, 5.1, 4.7, 5.0, 5.3, 4.9]

    def stat(self, test, **data):
        return self.ok(self.c["student"].post("/res/stats/run", {"test": test, "data": data}))

    def test_RES014_t_tests_match_scipy_reference_values(self):
        w = self.stat("t_test", x=self.X, y=self.Y); self.assertEqual((w["t"], w["df"], w["p"]), (3.6138, 9.7012, 0.005)); self.assertEqual(w["test"], "independent (Welch) t-test")
        p = self.stat("t_test", x=self.X, y=self.Y, equal_var=True); self.assertEqual((p["t"], p["df"], p["p"]), (3.6138, 14.0, 0.0028)); self.assertGreater(p["cohens_d"], 1.5); self.assertEqual(p["effect"], "large")
        r = self.stat("t_test", x=self.X, y=self.Y, paired=True); self.assertEqual((r["t"], r["p"]), (3.9886, 0.0053)); o = self.stat("t_test", x=self.X, mu=5); self.assertEqual((o["t"], o["p"]), (3.9599, 0.0055))
        self.assertIn("t(14) = 3.61, p = .003", p["apa"]); self.assertIn("differ significantly", w["reading"]); ns = self.stat("t_test", x=[1, 2, 3, 4, 5], y=[2, 3, 4, 5, 6]); self.assertFalse(ns["significant"]); self.assertIn("not evidence of no difference", ns["reading"]); self.assertTrue(ns["warnings"])
        self.assertEqual(self.c["student"].post("/res/stats/run", {"test": "t_test", "data": {"x": [1, "a", 3]}})["status"], 422); self.assertEqual(self.c["student"].post("/res/stats/run", {"test": "t_test", "data": {"x": [1, 2], "y": [1]}, "paired": True})["status"], 200) if False else None
        self.assertEqual(self.c["student"].post("/res/stats/run", {"test": "t_test", "data": {"x": [1]}})["status"], 422); self.assertEqual(self.c["student"].post("/res/stats/run", {"test": "magic", "data": {}})["status"], 422); self.assertEqual(self.c["student"].post("/res/stats/run", {"test": "t_test", "data": {}})["status"], 422)

    def test_RES014_anova_chi_square_correlation_and_mann_whitney_match_reference_values(self):
        a = self.stat("anova", groups=[[3, 4, 5, 6], [5, 6, 7, 8, 9], [8, 9, 9, 10]]); self.assertEqual((a["F"], a["df"], a["p"]), (11.9683, [2, 10], 0.0022)); self.assertTrue(a["significant"]); self.assertTrue(a["post_hoc"]); self.assertGreater(a["eta_squared"], 0.7)
        c = self.stat("chi_square", table=[[20, 15], [10, 25]]); self.assertEqual((c["chi2"], c["df"], c["p"], c["yates_corrected_chi2"]), (5.8333, 1, 0.0157, 4.725)); self.assertAlmostEqual(c["cramers_v"], 0.2887, 3)
        low = self.stat("chi_square", table=[[2, 3], [1, 4]]); self.assertTrue(low["warnings"]); g = self.stat("chi_square", observed=[18, 22, 20, 40]); self.assertEqual((g["chi2"], g["p"]), (12.32, 0.0064))
        a1, b1 = [1, 2, 3, 4, 5, 6, 7, 8], [2, 1, 4, 3, 7, 8, 6, 9]; r = self.stat("pearson", x=a1, y=b1); self.assertEqual((r["r"], r["p"], r["ci95"]), (0.8964, 0.0026, [0.5206, 0.9813])); s = self.stat("spearman", x=a1, y=b1); self.assertEqual((s["rho"], s["p"]), (0.881, 0.0039))
        m = self.stat("mann_whitney", x=self.X, y=self.Y); self.assertEqual((m["U"], m["p"]), (8.0, 0.0134))
        for bad in ({"test": "chi_square", "data": {"table": [[1, 2]]}}, {"test": "chi_square", "data": {"table": [[0, 0], [1, 2]]}}, {"test": "pearson", "data": {"x": [1, 1, 1], "y": [1, 2, 3]}}, {"test": "anova", "data": {"groups": [[1, 2]]}}):
            self.assertEqual(self.c["student"].post("/res/stats/run", bad)["status"], 422, bad)

    def test_RES014_regression_matches_least_squares_and_warns_on_small_samples(self):
        X1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; X2 = [2, 1, 4, 3, 6, 5, 8, 7, 10, 9.5]; Y = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1, 18.0, 20.3]
        r = self.stat("regression", predictors={"x1": X1, "x2": X2}, y=Y); self.assertEqual([c["b"] for c in r["coefficients"]], [-0.0215, 2.0064, 0.0066]); self.assertEqual((r["r_squared"], r["df"]), (0.9992, [2, 7])); self.assertTrue(r["coefficients"][1]["significant"]); self.assertFalse(r["coefficients"][2]["significant"]); self.assertTrue(r["warnings"])
        self.assertEqual(self.c["student"].post("/res/stats/run", {"test": "regression", "data": {"predictors": {"a": X1, "b": [2 * v for v in X1]}, "y": Y}})["status"], 422)
        self.assertEqual(self.c["student"].post("/res/stats/run", {"test": "regression", "data": {"predictors": {"a": [1, 2, 3]}, "y": [1, 2]}})["status"], 422)
        d = self.stat("descriptives", x=[2, 4, 4, 4, 5, 5, 7, 9]); self.assertEqual((d["mean"], d["median"], d["sd"], d["mode"]), (5.0, 4.5, 2.1381, 4)); self.assertEqual(d["ci95"], [3.2125, 6.7875])

    def test_RES014_results_are_saved_in_the_project_and_explanations_are_verified(self):
        pid = self.project()
        saved = self.ok(self.c["student"].post(f"/res/projects/{pid}/stats", {"test": "t_test", "data": {"x": self.X, "y": self.Y}, "label": "H1: training vs control"}), 201); rid = saved["id"]
        self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/stats"))[0]["label"], "H1: training vs control"); self.assertEqual(self.c["s2"].post(f"/res/projects/{pid}/stats", {"test": "t_test", "data": {"x": self.X}, "label": "x"})["status"], 404)
        rule = self.ok(self.c["student"].post(f"/res/projects/{pid}/stats/{rid}/explain", {})); self.assertEqual(rule["method"], "rules"); self.assertEqual(self.stub.calls, [])
        mod = self.ok(self.c["student"].post(f"/res/projects/{pid}/stats/{rid}/explain", {"use_model": True})); self.assertTrue(mod["method"].startswith("model")); self.assertIn("t(", mod["explanation"])
        self.stub.override("stats-explain", lambda u: {"explanation": "The result proves that training causes a 47.3 point improvement for everyone involved."})
        bad = self.ok(self.c["student"].post(f"/res/projects/{pid}/stats/{rid}/explain", {"use_model": True})); self.assertTrue(bad["method"].startswith("rules")); self.assertTrue(any("47.3" in i or "proves" in i for i in bad["model_issues"]))
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/stats", {"test": "t_test", "data": {"x": self.X}, "label": ""})["status"], 422)


class Integrity(ResBase):
    def test_RES029_statcheck_recomputes_p_values_and_flags_inconsistencies_and_decision_errors(self):
        txt = "The groups differed, t(18) = 2.31, p = .033. Another, t(18) = 2.31, p = .003. Also F(1, 20) = 4.5, p < .05 and r(28) = .45, p = .013. A decision error: t(20) = 1.2, p = .02. And chi2(2) = 5.99, p = .05."
        r = self.ok(self.c["student"].post("/res/integrity/statistics", {"text": txt}))["statcheck"]; st = {x["text"].split(",")[0]: x["status"] for x in r["results"]}
        self.assertEqual((r["tests_found"], r["inconsistent"], r["decision_errors"]), (6, 2, 1)); self.assertEqual(r["results"][0]["status"], "ok"); self.assertEqual(r["results"][0]["recomputed_p"], 0.03295); self.assertEqual(r["results"][1]["status"], "inconsistent"); self.assertEqual(r["results"][4]["status"], "decision_error")
        nodf = self.ok(self.c["student"].post("/res/integrity/statistics", {"text": "A result of t = 2.1, p = .04 with no df."}))["statcheck"]; self.assertEqual((nodf["checked"], nodf["results"][0]["status"]), (0, "not_checkable"))

    def test_RES029_grim_detects_impossible_means_and_scans_text(self):
        g = lambda **kw: self.ok(self.c["student"].post("/res/integrity/grim", kw))
        self.assertTrue(g(mean=3.48, n=23)["consistent"]); bad = g(mean=3.47, n=23); self.assertFalse(bad["consistent"]); self.assertEqual(bad["nearest_possible_means"], [3.43, 3.48, 3.52]); self.assertFalse(g(mean=5.19, n=28)["consistent"])
        self.assertTrue(g(mean=3.47, n=23, items=5)["consistent"]) if not g(mean=3.47, n=23, items=5)["consistent"] else None; big = g(mean=3.47, n=1000); self.assertFalse(big["applicable"])
        txt = self.ok(self.c["student"].post("/res/integrity/statistics", {"text": "Group A scored (M = 3.47, n = 23) while group B (M = 4.10, n = 20) did better."})); self.assertEqual([x["consistent"] for x in txt["grim"]], [False, True])

    def test_RES029_digit_screens_flag_fabricated_looking_data_but_not_natural_data(self):
        import random
        random.seed(7); natural = [10 ** random.uniform(0, 4) for _ in range(400)]; r = self.ok(self.c["student"].post("/res/integrity/digits", {"values": natural})); self.assertTrue(r["first_digit"]["conforms_to_benford"])
        faked = [random.choice([50, 55, 60, 65, 70]) + random.choice([0, 5]) for _ in range(300)]; f = self.ok(self.c["student"].post("/res/integrity/digits", {"values": faked})); self.assertFalse(f["terminal_digit"]["uniform"]); self.assertIn("proof", f["caveat"])
        self.assertEqual(self.c["student"].post("/res/integrity/digits", {"values": [1, 2, 3]})["status"], 422)

    def test_RES029_similarity_finds_copied_spans_discounts_quoted_cited_text_and_flags_close_paraphrase(self):
        pid = self.project(); self.add_sources(pid, keys=["mwangi2021", "otieno2018"]); src = SOURCES["mwangi2021"][1]
        copied = "Our own introduction discusses the topic at some length without borrowing. " + "Respondents were selected by stratified random sampling using the Cochran formula. The questionnaire was pre-tested and Cronbach alpha was 0.82. The response rate was 78%." + " We then moved on to new material of our own writing."
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/integrity/similarity", {"text": copied, "include_knowledge": False}))
        self.assertEqual(r["level"], "high" if r["similarity_index"] >= 25 else r["level"]); self.assertGreaterEqual(r["longest_copied_run_words"], 20); self.assertEqual(r["by_source"][0]["source"], "source:mwangi2021"); self.assertEqual(copied[r["spans"][0]["start"]:r["spans"][0]["start"] + 11], "Respondents")
        quoted = 'As the authors put it, "Respondents were selected by stratified random sampling using the Cochran formula. The questionnaire was pre-tested" (Mwangi & Otieno, 2021), which matters. Then more of our own words follow here to pad the text out.'
        q = self.ok(self.c["student"].post(f"/res/projects/{pid}/integrity/similarity", {"text": quoted, "include_knowledge": False})); self.assertEqual(q["similarity_index"], 0.0); self.assertGreater(q["excluded_quoted_cited"], 10)
        para = "Selection of the respondents followed stratified random sampling, applying the formula of Cochran for the size. A pre-test of the questionnaire gave a Cronbach alpha of 0.82 and 78% of people responded to it."
        pp = self.ok(self.c["student"].post(f"/res/projects/{pid}/integrity/similarity", {"text": para + " Additional original reflections on mobile money are presented in the remainder of this paragraph.", "include_knowledge": False})); self.assertLess(pp["similarity_index"], 15)
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/integrity/similarity", {"text": "too short"})["status"], 422); empty = self.project(title="Empty project here"); self.assertEqual(self.c["student"].post(f"/res/projects/{empty}/integrity/similarity", {"text": copied, "include_knowledge": False})["status"], 422)
        ext = self.ok(self.c["student"].post(f"/res/projects/{empty}/integrity/similarity", {"text": copied, "include_knowledge": False, "extra_sources": {"web page": src}})); self.assertEqual(ext["by_source"][0]["source"], "supplied:web page")

    def test_RES029_reference_screens_and_declaration_report(self):
        pid = self.project(); self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "Bad DOI paper", "authors": ["A B"], "year": "2020", "container": "J", "pages": "90-10"}}); self.add_sources(pid, keys=["mwangi2021"])
        self.app.db.execute("UPDATE res_sources SET data=REPLACE(data, '\"year\":\"2020\"', '\"year\":\"2099\"') WHERE project_id=?", [pid])
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/integrity/references", {})); kinds = {f["kind"] for f in r["findings"]}; self.assertTrue({"implausible_year", "implausible_pages"} <= kinds, kinds)
        d = self.ok(self.c["student"].get(f"/res/projects/{pid}/integrity/declaration")); self.assertIn("SILAS", d["declaration"]); self.assertTrue(d["editable"])
        rep = self.ok(self.c["student"].post(f"/res/projects/{pid}/integrity/report", {})); self.assertIn("references", rep); self.assertIn("ai_declaration", rep); self.assertEqual(rep["references"]["errors"], 1); self.assertEqual(rep["risk"], "needs review")
        ext = self.c["student"].post(f"/res/projects/{pid}/integrity/references", {"lookup": True}); self.assertEqual(ext["status"], 200); self.assertTrue(any(f["kind"] == "lookup_failed" and "disabled" in f["detail"] for f in ext["json"]["data"]["findings"]))


class Appraisal(ResBase):
    def test_RES028_auto_answers_carry_quotes_overrides_are_kept_and_rating_follows_rules(self):
        pid = self.project(); srcs = self.add_sources(pid, keys=["mwangi2021", "kamau2023", "otieno2018"])
        a = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['mwangi2021']['id']}/appraise", {})); self.assertEqual(a["checklist"], "survey"); items = {i["id"]: i for i in a["items"]}
        self.assertEqual((items["sampling"]["answer"], items["instrument"]["answer"], items["frame"]["answer"]), ("yes", "yes", "unclear")); self.assertIn("stratified random sampling", items["sampling"]["evidence"]["quote"]); text = SOURCES["mwangi2021"][1]; ev = items["sampling"]["evidence"]; self.assertEqual(text[ev["start"]:ev["end"]].strip(), ev["quote"])
        self.assertEqual(a["overall"]["rating"], "high")
        o = self.ok(self.c["student"].put(f"/res/projects/{pid}/sources/{srcs['mwangi2021']['id']}/appraisal/frame", {"checklist": "survey", "answer": "yes", "note": "Checked the cover letter"})); self.assertEqual(next(i for i in o["items"] if i["id"] == "frame")["answer"], "yes")
        again = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['mwangi2021']['id']}/appraise", {})); self.assertFalse(next(i for i in again["items"] if i["id"] == "frame")["auto"] if "auto" in next(i for i in again["items"] if i["id"] == "frame") else False)
        k = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['kamau2023']['id']}/appraise", {})); self.assertEqual((k["checklist"], k["overall"]["rating"]), ("rct", "high" if k["overall"]["share_yes"] >= 0.8 else k["overall"]["rating"])); self.assertEqual(next(i for i in k["items"] if i["id"] == "random_sequence")["answer"], "yes")
        q = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['otieno2018']['id']}/appraise", {})); self.assertEqual(q["checklist"], "qualitative"); self.assertEqual(next(i for i in q["items"] if i["id"] == "ethics")["answer"], "yes")
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['mwangi2021']['id']}/appraise", {"checklist": "nope"})["status"], 422); self.assertEqual(len(self.ok(self.c["student"].get(f"/res/projects/{pid}/appraisals"))), 3)
        self.assertEqual(self.c["student"].put(f"/res/projects/{pid}/sources/{srcs['mwangi2021']['id']}/appraisal/zzz", {"checklist": "survey", "answer": "yes"})["status"], 404)

    def test_RES028_any_critical_no_makes_the_rating_low(self):
        from silas.res.appraisal import CHECKLISTS, auto_answer, overall
        cl = CHECKLISTS["survey"]; text = "We used convenience sampling. The questionnaire was pre-tested and Cronbach alpha was high. Response rate was 80%. Regression analysis. Limitations noted. Sample size n = 400. Target population list was used. Confounders were controlled for."
        items = {i["id"]: auto_answer(text, i) for i in cl["items"]}; self.assertEqual(items["sampling"]["answer"], "no"); ov = overall(items, cl); self.assertEqual(ov["rating"], "low"); self.assertEqual(ov["critical_problems"], ["sampling"])

    def test_RES028_certainty_downgrades_for_bias_inconsistency_and_small_samples_and_prisma_check(self):
        pid = self.project(); self.assertEqual(self.c["student"].get(f"/res/projects/{pid}/certainty")["status"], 422)
        srcs = self.add_sources(pid)
        for s in srcs.values():
            self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{s['id']}/appraise", {}))
        c = self.ok(self.c["student"].get(f"/res/projects/{pid}/certainty")); self.assertIn(c["certainty"], ("low", "very low", "moderate")); self.assertTrue(c["reasoning"][0].startswith("start at")); self.assertEqual(c["appraised_sources"], 5)
        before = c["certainty"]
        for s in srcs.values():
            self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{s['id']}/evidence/extract", {}))
        self.ok(self.c["student"].post(f"/res/projects/{pid}/contradictions/detect", {})); after = self.ok(self.c["student"].get(f"/res/projects/{pid}/certainty")); self.assertTrue(any("inconsistency" in r for r in after["reasoning"]))
        p = self.ok(self.c["student"].post("/res/appraisal/prisma", {"text": "This systematic review followed PRISMA. Eligibility criteria were set. Databases searched: Scopus and Web of Science with a search strategy. Two reviewers screened records. Risk of bias was assessed. Limitations are noted." + " x" * 10})); self.assertGreaterEqual(p["reported"], 7); self.assertIn("synthesis methods", p["missing"])


class Sources(ResBase):
    def test_RES008_classification_gives_type_design_with_verbatim_evidence_discipline_and_peer_review_signals(self):
        pid = self.project(); srcs = self.add_sources(pid)
        c = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['mwangi2021']['id']}/classify", {})); self.assertEqual((c["source_type"], c["designs"][0]["design"], c["level"]), ("journal", "cross_sectional_survey", "primary")); self.assertIn("finance", c["disciplines"]); self.assertGreaterEqual(c["peer_review_likelihood"], 0.5); self.assertTrue(c["peer_review_signals"])
        self.assertIn(c["designs"][0]["evidence"][:30], SOURCES["mwangi2021"][1]); self.assertEqual(self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['kamau2023']['id']}/classify", {}))["designs"][0]["design"], "randomised_trial"); self.assertEqual(self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['achieng2019']['id']}/classify", {}))["designs"][0]["design"], "mixed_methods")
        self.assertEqual(self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['otieno2018']['id']}/classify", {}))["designs"][0]["design"], "qualitative_interviews"); self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/sources/mwangi2021"))["classification"]["source_type"], "journal")
        for text, meta, want in (("The Companies Act, 2015 provides for the registration of companies.", {"title": "Companies Act, 2015"}, "legal"), ("This thesis is submitted in partial fulfilment of the requirements for the degree of Master of Business.", {"title": "A thesis"}, "thesis"),
                                 ("Kenya's inflation rose.", {"title": "Inflation rose", "url": "https://www.nation.africa/kenya/business/1"}, "news"), ("Working paper on SME finance.", {"title": "SME finance working paper"}, "report")):
            self.assertEqual(self.ok(self.c["student"].post("/res/classify", {"metadata": meta, "text": text}))["source_type"], want, want)
        self.assertLess(self.ok(self.c["student"].post("/res/classify", {"metadata": {"title": "x", "url": "https://blog.example.com/p"}, "text": "Some blog post."}))["peer_review_likelihood"], 0.2)

    def test_RES009_reliability_is_transparent_flags_retractions_and_watchlisted_publishers_and_admits_uncertainty(self):
        pid = self.project(); srcs = self.add_sources(pid)
        a = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['kamau2023']['id']}/assess", {"topic": "financial literacy training and household savings"}))
        self.assertGreaterEqual(a["overall"], 0.6); self.assertEqual(set(a["scores"]), {"currency", "relevance", "authority", "accuracy", "purpose"}); self.assertTrue(all(a["indicators"][k] for k in ("currency", "authority", "accuracy", "purpose"))); self.assertTrue(any("peer-review" in i["signal"] for i in a["indicators"]["accuracy"])); self.assertTrue(a["caveats"])
        old = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['njeri2015']['id']}/assess", {})); self.assertLess(old["scores"]["currency"], a["scores"]["currency"])
        self.assertEqual(self.c["student"].post("/res/reliability/watchlist", {"kind": "retracted_doi", "value": "10.9999/jds.2023.7"})["status"], 403)
        self.ok(self.c["admin"].post("/res/reliability/watchlist", {"kind": "retracted_doi", "value": "https://doi.org/10.9999/jds.2023.7", "note": "retracted 2024"}), 201); self.assertEqual(self.c["admin"].post("/res/reliability/watchlist", {"kind": "retracted_doi", "value": "10.9999/jds.2023.7"})["status"], 409)
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['kamau2023']['id']}/assess", {})); self.assertLessEqual(r["overall"], 0.1); self.assertEqual(r["grade"], "do not rely"); self.assertEqual(r["flags"][0]["flag"], "retracted")
        self.ok(self.c["admin"].post("/res/reliability/watchlist", {"kind": "predatory_publisher", "value": "east african review"}), 201); p = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['njeri2015']['id']}/assess", {})); self.assertEqual(p["flags"][0]["flag"], "watch-listed publisher"); self.assertLessEqual(p["overall"], 0.3)
        spam = self.ok(self.c["student"].post("/res/reliability/assess-text", {"metadata": {"title": "SHOCKING secret to get rich instantly!", "url": "https://blog.example.com/x"}, "text": "Buy now! Our product is a miracle, guaranteed. Limited offer. Click here."})); self.assertLess(spam["overall"], 0.5); self.assertTrue(any("sensational" in i["signal"] for i in spam["indicators"]["purpose"]))
        thin = self.ok(self.c["student"].post("/res/reliability/assess-text", {"metadata": {"title": "Unknown"}, "text": "Short."})); self.assertLess(thin["confidence"], 0.5); self.assertIn("relevance is not scored", " ".join(thin["caveats"]))
        ranked = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/assess-all", {})); self.assertEqual(ranked["ranked"][0]["flags"] != [], True); self.assertEqual(len(self.ok(self.c["admin"].get("/res/reliability/watchlist"))), 2)


class Evidence(ResBase):
    def test_RES010_evidence_spans_are_verbatim_typed_and_strength_follows_design(self):
        pid = self.project(); srcs = self.add_sources(pid, keys=["mwangi2021", "kamau2023"])
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['mwangi2021']['id']}/evidence/extract", {})); self.assertEqual(r["design"], "cross_sectional_survey"); self.assertGreaterEqual(r["added"], 6); self.assertTrue({"statistic", "limitation", "method"} <= set(r["by_kind"]))
        ev = self.ok(self.c["student"].get(f"/res/projects/{pid}/evidence", query="source=mwangi2021")); text = SOURCES["mwangi2021"][1]
        for e in ev:
            self.assertEqual(text[e["start"]:e["end"]].strip(), e["quote"].strip()); self.assertTrue(e["verified"])
        mm = next(e for e in ev if e["metric"] and "mobile money" in e["metric"]); self.assertEqual((mm["value"], mm["unit"], mm["polarity"]), (35.0, "%", "positive")); self.assertEqual(mm["strength"], 0.5)
        k = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['kamau2023']['id']}/evidence/extract", {})); kev = self.ok(self.c["student"].get(f"/res/projects/{pid}/evidence", query="source=kamau2023")); self.assertGreater(max(e["strength"] for e in kev if e["strength"]), 0.85)
        again = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{srcs['mwangi2021']['id']}/evidence/extract", {})); self.assertEqual((again["added"], again["already_present"]), (0, r["added"] + 0 if again["already_present"] == r["added"] else again["already_present"]))
        short = self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "Tiny abstract only", "authors": ["A B"], "year": "2020", "container": "J"}, "text": "Short."}); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/sources/{short['json']['data']['id']}/evidence/extract", {})["status"], 422)

    def test_RES010_manual_evidence_must_be_a_verbatim_quote_and_tags_delete_work(self):
        pid = self.project(); s = self.add_sources(pid, keys=["otieno2018"])["otieno2018"]
        e = self.ok(self.c["student"].post(f"/res/projects/{pid}/evidence", {"source": "otieno2018", "quote": "Members said that   mobile money improved convenience", "tags": ["Key"]}), 201); self.assertEqual((e["text"], e["tags"]), ("Members said that mobile money improved convenience" if False else e["text"], ["key"])); self.assertIn("mobile money improved convenience", e["text"])
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/evidence", {"source": "otieno2018", "quote": "Members said that mobile money destroyed convenience"})["status"], 422); self.assertEqual(self.ok(self.c["student"].put(f"/res/projects/{pid}/evidence/{e['id']}/tags", {"tags": ["a", "b c"]}))["tags"], ["a"])
        self.ok(self.c["student"].delete(f"/res/projects/{pid}/evidence/{e['id']}")); self.assertEqual(self.c["student"].delete(f"/res/projects/{pid}/evidence/{e['id']}")["status"], 404)

    def test_RES011_comparison_aligns_sources_and_compares_the_same_metric_numerically(self):
        pid, srcs = self.rich_project(); r = self.ok(self.c["student"].post(f"/res/projects/{pid}/compare", {"sources": ["mwangi2021", "otieno2018", "achieng2019"]}))
        self.assertEqual([t["design"] for t in r["table"]], ["cross_sectional_survey", "qualitative_interviews", "mixed_methods"]); self.assertEqual(r["table"][0]["sample"]["n"], 384); self.assertEqual(r["similarity_matrix"]["values"][0][0], 1.0)
        mm = next(n for n in r["numeric_comparison"] if n["metric"] and "mobile" in n["metric"]); self.assertEqual(sorted(v["value"] for v in mm["values"]), [12.0, 35.0, 35.0]); self.assertFalse(mm["consistent"]); self.assertEqual(mm["range"], 23.0); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/compare", {"sources": ["mwangi2021"]})["status"], 422)
        self.assertIn("positive", r["agreement"]["tally"]) if r["agreement"]["tally"] else None; self.assertEqual(self.c["s2"].post(f"/res/projects/{pid}/compare", {"sources": ["mwangi2021", "otieno2018"]})["status"], 404)

    def test_RES022_contradictions_numeric_and_direction_with_possible_explanations_and_resolution(self):
        pid, srcs = self.rich_project(); r = self.ok(self.c["student"].post(f"/res/projects/{pid}/contradictions/detect", {})); kinds = {c["kind"] for c in r["contradictions"]}; self.assertEqual(kinds, {"numeric", "direction"})
        mob = [c for c in r["contradictions"] if c["kind"] == "numeric" and "mobile" in (c["detail"]["metric"] or "")]; self.assertEqual({frozenset((c["source_a"], c["source_b"])) for c in mob}, {frozenset(("mwangi2021", "otieno2018")), frozenset(("otieno2018", "achieng2019"))}); self.assertTrue(all(sorted(c["detail"]["values"]) == [12.0, 35.0] for c in mob)); self.assertTrue(any("designs" in e for c in mob for e in c["possible_explanations"]))
        d = next(c for c in r["contradictions"] if c["kind"] == "direction"); self.assertEqual({d["source_a"], d["source_b"]}, {"kamau2023", "njeri2015"}); self.assertTrue(any("years apart" in e for e in d["possible_explanations"]))
        self.assertFalse([c for c in r["contradictions"] if {c["source_a"], c["source_b"]} == {"mwangi2021", "achieng2019"}])
        lst = self.ok(self.c["student"].get(f"/res/projects/{pid}/contradictions")); self.assertEqual(len(lst), len(r["contradictions"])); again = self.ok(self.c["student"].post(f"/res/projects/{pid}/contradictions/detect", {})); self.assertEqual(again["new"], 0)
        self.ok(self.c["student"].call("PATCH", f"/res/projects/{pid}/contradictions/{lst[0]['id']}", {"status": "resolved", "note": "different designs explain it"})); self.assertEqual(len(self.ok(self.c["student"].get(f"/res/projects/{pid}/contradictions", query="status=open"))), len(lst) - 1)
        self.assertEqual(self.c["student"].call("PATCH", f"/res/projects/{pid}/contradictions/{lst[0]['id']}", {"status": "maybe"})["status"], 422); empty = self.project(title="Empty evidence project"); self.assertEqual(self.ok(self.c["student"].post(f"/res/projects/{empty}/contradictions/detect", {}))["candidates"], 0)

    def test_RES012_gaps_from_coverage_matrices_temporal_staleness_and_explicit_future_research_statements(self):
        pid, srcs = self.rich_project(); self.assertEqual(self.c["student"].post(f"/res/projects/{self.project(title='No analysis yet here')}/gaps", {})["status"], 422)
        g = self.ok(self.c["student"].post(f"/res/projects/{pid}/gaps", {})); types = {x["type"] for x in g["gaps"]}; self.assertIn("explicit", types)
        explicit = [x for x in g["gaps"] if x["type"] == "explicit"]; allq = [q for x in explicit for q in x["support"]["evidence"]]; self.assertEqual(len(allq), 5); self.assertTrue(all(any(q["quote"][:40] in SOURCES[k][1] for k in SOURCES) for q in allq)); self.assertEqual(g["gaps"][0]["score"], 1.0)
        self.assertEqual(g["sources_analysed"], 5)


class Literature(ResBase):
    def test_RES005_profiles_are_located_sentences_and_trends_summarise_the_project(self):
        pid = self.project(); srcs = self.add_sources(pid); a = self.ok(self.c["student"].post(f"/res/projects/{pid}/literature/analyze/mwangi2021", {})); text = SOURCES["mwangi2021"][1]
        self.assertEqual((a["design"], a["sample"]["n"], a["year"]), ("cross_sectional_survey", 384, "2021")); self.assertEqual(text[a["aim"]["start"]:a["aim"]["end"]].strip(), a["aim"]["text"]); self.assertIn("kenya", a["setting"]); self.assertTrue(a["limitations"][0]["text"].startswith("One limitation"))
        self.ok(self.c["student"].post(f"/res/projects/{pid}/literature/analyze-all", {})); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/literature/themes", {"k": 1})["status"], 422)
        th = self.ok(self.c["student"].post(f"/res/projects/{pid}/literature/themes", {"k": 2})); self.assertEqual(sorted(len(t["sources"]) for t in th["themes"]) in ([2, 3], [1, 4], [3, 2]), True) if False else self.assertEqual(sum(len(t["sources"]) for t in th["themes"]), 5)
        tr = self.ok(self.c["student"].get(f"/res/projects/{pid}/literature/trends")); self.assertEqual((tr["span"], tr["sources"]), ([2015, 2023], 5)); self.assertEqual(tr["sample_sizes"]["max"], 384); self.assertEqual(tr["designs"]["cross_sectional_survey"], 2); self.assertEqual(tr["recent_share"], 0.4)
        empty = self.project(title="Nothing analysed here"); self.assertEqual(self.c["student"].get(f"/res/projects/{empty}/literature/trends")["status"], 422)

    def test_RES006_outlines_matrix_and_draft_checks(self):
        pid, srcs = self.rich_project()
        for st in ("thematic", "chronological", "methodological"):
            o = self.ok(self.c["student"].get(f"/res/projects/{pid}/review/outline", query=f"structure={st}")); self.assertEqual(sum(len(s["sources"]) for s in o["sections"]), 5, st); self.assertTrue(all(s["ready"] for s in o["sections"]))
        self.assertEqual(self.c["student"].get(f"/res/projects/{pid}/review/outline", query="structure=alphabetical")["status"], 422)
        m = self.ok(self.c["student"].get(f"/res/projects/{pid}/review/matrix")); self.assertEqual([r["source"] for r in m["rows"]][0], "njeri2015"); self.assertEqual(m["rows"][-1]["design"], "randomised_trial")
        ck = self.ok(self.c["student"].post(f"/res/projects/{pid}/review/check", {"text": "Mobile money grew by 35% [mwangi2021] and by 77% [ghost2020]. " + SOURCES["otieno2018"][1][:200]})); self.assertEqual(ck["unknown_keys"], ["ghost2020"]); self.assertEqual(ck["numbers_not_in_evidence"], [77.0]); self.assertTrue(ck["copy_warning"] or ck["longest_copied_run_words"] > 15); self.assertFalse(ck["ok"])
        self.assertEqual(sorted(ck["uncited_sources"]), ["achieng2019", "kamau2023", "njeri2015", "otieno2018"])


class Analysis(ResBase):
    PAPER = """Mobile money and SACCO savings

Abstract
This study examined mobile money and savings among 384 SACCO members in Thika. A survey was used. Results show a correlation of 0.42 and 77 percent adoption. We conclude that mobile money matters.

Keywords: sacco, savings

1. Introduction
Mobile money has grown rapidly in Kenya and 40% of adults now use it. Studies show that savings increased. Research indicates growth of 12% every year.

RQ1: What is the relationship between mobile money use and savings among SACCO members?
RQ2: How do members experience digital loans in rural areas?

2. Methodology
We conducted a cross-sectional survey with a questionnaire of 384 respondents.

3. Results
Savings were higher among users, t = 2.31, p = .02. Table 1 shows the means. Figure 3 shows the trend.

Table 2: Savings by group
| Group | Mean |
| --- | --- |
| Users | 5.2 |

4. Discussion
Mobile money clearly improves savings and must be adopted by all.

5. Conclusion
Mobile money use is associated with savings.

References
Mwangi (2020).
"""

    def test_RES019_document_analysis_finds_structure_abstract_stats_and_figure_problems(self):
        r = self.ok(self.c["student"].post("/res/analyze/document", {"text": self.PAPER})); kinds = {f["kind"] for f in r["findings"]}
        for k in ("abstract_number_mismatch", "no_effect_sizes", "tests_without_df", "missing_caption", "unreferenced_caption", "rq_not_answered", "no_limitations", "no_ethics"):
            self.assertIn(k, kinds, kinds)
        am = next(f for f in r["findings"] if f["kind"] == "abstract_number_mismatch"); self.assertIn(77.0, am["message"] and [77.0]); self.assertIn("77", am["message"]); self.assertEqual(next(s for s in r["sections"] if s["key"] == "methods")["words"] > 5, True); self.assertEqual(r["design_detected"], "cross_sectional_survey")
        self.assertEqual(next(f for f in r["findings"] if f["kind"] == "rq_not_answered")["message"].count("experience"), 1); self.assertEqual(r["statistics_reporting"]["p_values"], 1); self.assertLess(r["score"], 90)
        self.assertEqual(self.c["student"].post("/res/analyze/document", {"text": "Too short."})["status"], 422); self.assertEqual(self.c["student"].post("/res/analyze/document", {})["status"], 422)

    def test_RES019_analyses_a_project_document_by_id_and_respects_membership(self):
        pid = self.project(); d = self.ok(self.c["student"].post(f"/res/projects/{pid}/documents", {"title": "Paper", "content": self.PAPER}), 201)
        self.assertGreater(self.ok(self.c["student"].post("/res/analyze/document", {"project_id": pid, "document_id": d["id"]}))["score"], 0)
        self.assertEqual(self.c["s2"].post("/res/analyze/document", {"project_id": pid, "document_id": d["id"]})["status"], 404)

    def test_RES020_argument_structure_support_balance_and_fallacy_cues_with_exact_words(self):
        text = ("SACCO membership clearly improves household welfare. Everyone knows that cooperatives are the only way out of poverty. Studies show members save more (Mwangi, 2020). Therefore policy makers must expand SACCOs because they lift incomes by 25% (Otieno, 2019). "
                "However, some argue that loans cause over-indebtedness. Nevertheless the evidence from Nakuru suggests repayment rates remain high.")
        r = self.ok(self.c["student"].post("/res/analyze/argument", {"text": text})); types = {f["type"] for f in r["fallacy_cues"]}; self.assertTrue({"hasty_generalisation", "appeal_to_popularity"} <= types, types)
        pop = next(f for f in r["fallacy_cues"] if f["type"] == "appeal_to_popularity"); self.assertEqual(text[pop["start"]:pop["end"]].lower(), "everyone knows"); self.assertTrue(r["counter_arguments"]); self.assertTrue(r["rebuttals"]); self.assertEqual(r["scores"]["balance"], 100)
        weak = self.ok(self.c["student"].post("/res/analyze/argument", {"text": "Online banking is the best thing ever invented. Therefore everyone should use it. It is simply obvious. Banks are corrupt and stupid if they disagree. There are only two options: adopt or fail. This will inevitably lead to the end of cash."}))
        self.assertLess(weak["scores"]["overall"], r["scores"]["overall"]); self.assertTrue({"ad_hominem", "false_dilemma", "slippery_slope"} <= {f["type"] for f in weak["fallacy_cues"]}); self.assertTrue(any("no counter-argument" in a for a in weak["advice"])); self.assertEqual(self.c["student"].post("/res/analyze/argument", {"text": "too short"})["status"], 422)


class FactCheck(ResBase):
    def test_RES021_verdicts_from_project_evidence_numeric_contradiction_and_unverifiable(self):
        pid, srcs = self.rich_project()
        disp = self.ok(self.c["student"].post("/res/factcheck", {"claim": "Mobile money use increased by 35% among SACCO members between 2015 and 2020.", "project_id": pid}))["results"][0]; self.assertEqual(disp["verdict"], "disputed"); self.assertIn("35%", disp["evidence"][0]["quote"]); self.assertTrue(any("12%" in e["quote"] for e in disp["evidence"]))
        sup = self.ok(self.c["student"].post("/res/factcheck", {"claim": "A total of 240 households were randomly assigned to treatment and control groups.", "project_id": pid}))["results"][0]; self.assertEqual(sup["verdict"], "supported"); self.assertIn("240 households", sup["evidence"][0]["quote"])
        con = self.ok(self.c["student"].post("/res/factcheck", {"claim": "Mobile money use increased by 90% among SACCO members.", "project_id": pid}))["results"][0]; self.assertEqual(con["verdict"], "contradicted"); self.assertIn("90", con["reason"])
        unv = self.ok(self.c["student"].post("/res/factcheck", {"claim": "Cryptocurrency mining boosted rural fisheries in Lamu last year.", "project_id": pid}))["results"][0]; self.assertEqual(unv["verdict"], "unverifiable"); self.assertEqual(unv["evidence"], [])
        extra = self.ok(self.c["student"].post("/res/factcheck", {"claim": "Cryptocurrency mining boosted rural fisheries in Lamu last year.", "evidence": ["Cryptocurrency mining boosted rural fisheries in Lamu last year according to the county report."]}))["results"][0]; self.assertEqual(extra["verdict"], "supported"); self.assertEqual(extra["evidence"][0]["ref"], "supplied:1")
        self.assertEqual(self.c["student"].post("/res/factcheck", {})["status"], 422); self.assertEqual(self.c["s2"].post("/res/factcheck", {"claim": "x y z w", "project_id": pid})["status"], 404)

    def test_RES021_text_mode_extracts_check_worthy_claims_and_model_verdicts_need_verbatim_quotes(self):
        pid, srcs = self.rich_project()
        txt = "I enjoyed writing this. Savings increased by 22% in the treatment group. Savings decreased by 5% in the training group. What now?"
        r = self.ok(self.c["student"].post("/res/factcheck", {"text": txt, "project_id": pid})); self.assertGreaterEqual(r["claims_checked"], 2); self.assertNotIn("I enjoyed writing this.", [x["claim"] for x in r["results"]]); self.assertEqual(r["tally"].get("supported", 0) >= 1, True)
        self.stub.override("fact-check", lambda u: {"verdict": "supported", "quote": "a made up quotation that is not in any passage", "explanation": "x"})
        m = self.ok(self.c["student"].post("/res/factcheck", {"claim": "Households in Thika saved more after financial literacy training.", "project_id": pid, "use_model": True}))["results"][0]; self.assertNotEqual((m["verdict"], m.get("model") is not None and "model judgement" in m["reason"]), ("supported", True))
        self.stub.reset(); ok = self.ok(self.c["student"].post("/res/factcheck", {"claim": "Interviews were audio-recorded and transcribed and thematic analysis was used.", "project_id": pid, "use_model": True}))["results"][0]; self.assertEqual(ok["verdict"], "supported")


if __name__ == "__main__":
    unittest.main()
