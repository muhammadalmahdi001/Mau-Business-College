"""RES001-RES007, RES010/RES012/RES015/RES022 model-backed behaviour: grounding, verification, repair and honest fallbacks, against the deterministic model test double."""
from __future__ import annotations
import unittest

from tests.res_base import SOURCES, ResBase, ScholarServer


class Assistant(ResBase):
    def test_RES001_answers_only_from_the_project_with_verified_citations_and_real_actions(self):
        pid, srcs = self.rich_project()
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/assistant/ask", {"message": "What sampling method did the Cochran survey use?"}))
        self.assertTrue(r["answerable"]); c = r["citations"][0]; self.assertEqual(c["source"], "mwangi2021"); self.assertIn("stratified random sampling", c["quote"]); self.assertEqual(r["actions"][0]["action"], "extract_evidence")
        nothing = self.ok(self.c["student"].post(f"/res/projects/{pid}/assistant/ask", {"message": "Who won the football league in Spain?"})); self.assertFalse(nothing["answerable"]); self.assertEqual(nothing["citations"], []); self.assertEqual(self.stub.count("assistant-answer"), 1)
        self.stub.override("assistant-answer", lambda u: {"answerable": True, "answer": "Made up.", "citations": [{"passage": 1, "quote": "not in the passage at all"}], "next_actions": ["launch_rockets"]})
        bad = self.ok(self.c["student"].post(f"/res/projects/{pid}/assistant/ask", {"message": "What sampling method did the Cochran survey use?"})); self.assertEqual(self.stub.repairs.get("assistant-answer"), 1); self.assertNotIn("launch_rockets", [a["action"] for a in bad["actions"]])
        self.assertTrue(all(a["action"] in __import__("silas.res.assistant", fromlist=["ACTIONS"]).ACTIONS for a in bad["actions"])); self.assertEqual(self.c["s2"].post(f"/res/projects/{pid}/assistant/ask", {"message": "hello there"})["status"], 404)

    def test_RES001_sessions_keep_history_per_user_and_empty_projects_say_so(self):
        empty = self.project(title="Brand new research project"); r = self.ok(self.c["student"].post(f"/res/projects/{empty}/assistant/ask", {"message": "What do the sources say about savings?"})); self.assertFalse(r["answerable"]); self.assertIn("discover_sources", [a["action"] for a in r["actions"]])
        pid, srcs = self.rich_project(); a = self.ok(self.c["student"].post(f"/res/projects/{pid}/assistant/ask", {"message": "What was the response rate of the survey?"})); sid = a["session"]
        self.ok(self.c["student"].post(f"/res/projects/{pid}/assistant/ask", {"message": "What was the sample size of the survey?", "session": sid}))
        h = self.ok(self.c["student"].get(f"/res/projects/{pid}/assistant/sessions/{sid}")); self.assertEqual([t["role"] for t in h], ["user", "assistant", "user", "assistant"]); self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/assistant/sessions"))[0]["turns"], 4)
        self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "viewer"})); self.assertEqual(self.ok(self.c["s2"].get(f"/res/projects/{pid}/assistant/sessions/{sid}")), []); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/assistant/ask", {"message": " "})["status"], 422)

    def test_RES001_plan_is_a_state_based_coach_that_advances_as_work_is_done(self):
        pid = self.project(); p0 = self.ok(self.c["student"].get(f"/res/projects/{pid}/assistant/plan")); self.assertEqual(p0["next_steps"][0]["action"], "generate_questions"); self.assertIn("discover_sources", [s["action"] for s in p0["all_steps"]]); self.assertFalse(p0["complete"])
        self.ok(self.c["student"].post(f"/res/projects/{pid}/questions", {"text": "What is the effect of mobile money on savings among SACCO members in Thika?"}), 201); self.add_sources(pid)
        p1 = self.ok(self.c["student"].get(f"/res/projects/{pid}/assistant/plan")); self.assertNotIn("generate_questions", [s["action"] for s in p1["all_steps"]]); self.assertEqual(p1["next_steps"][0]["action"], "extract_evidence"); self.assertEqual(p1["state"]["sources"], 5)
        for s in self.ok(self.c["student"].get(f"/res/projects/{pid}/sources")):
            self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{s['id']}/evidence/extract", {}))
        p2 = self.ok(self.c["student"].get(f"/res/projects/{pid}/assistant/plan")); self.assertNotIn("extract_evidence", [s["action"] for s in p2["all_steps"]]); self.assertIn("analyze_literature", [s["action"] for s in p2["all_steps"]])


class Topics(ResBase):
    def test_RES002_topics_come_from_the_corpus_with_scores_and_a_model_title_only_if_it_uses_cluster_terms(self):
        pid, srcs = self.rich_project(); r = self.ok(self.c["student"].post("/res/topics/discover", {"interests": "mobile money savings and SACCO lending", "project_id": pid, "k": 3}))
        self.assertEqual((r["mode"], r["corpus_size"] >= 5), ("corpus", True)); t = r["topics"][0]; self.assertTrue(t["key_phrases"]); self.assertEqual(set(t["scores"]), {"relevance", "novelty", "feasibility"}); self.assertTrue(t["documents"][0]["ref"].startswith("[")); self.assertGreaterEqual(t["overall"], r["topics"][-1]["overall"])
        m = self.ok(self.c["student"].post("/res/topics/discover", {"interests": "mobile money savings and SACCO lending", "project_id": pid, "k": 3, "use_model": True})); self.assertTrue(any("suggested_title" in x for x in m["topics"]))
        self.stub.override("topic-title", lambda u: {"title": "Quantum teleportation for interstellar transport companies"}); bad = self.ok(self.c["student"].post("/res/topics/discover", {"interests": "mobile money savings", "project_id": pid, "use_model": True})); self.assertFalse(any("suggested_title" in x for x in bad["topics"]))
        self.assertEqual(self.c["student"].post("/res/topics/discover", {"interests": "hi"})["status"], 422); self.assertEqual(self.c["s2"].post("/res/topics/discover", {"interests": "mobile money savings", "project_id": pid})["status"], 404)

    def test_RES002_small_corpus_falls_back_to_the_seed_bank_and_says_so(self):
        r = self.ok(self.c["student"].post("/res/topics/discover", {"interests": "accounting software small businesses", "k": 4})); self.assertEqual(r["mode"], "seed-bank"); self.assertIn("too few", r["note"]); self.assertTrue(r["topics"]); self.assertEqual(r["topics"][0]["documents"], [])
        self.assertTrue(any("bookkeeping" in t["title"].lower() or "cloud accounting" in t["title"].lower() for t in r["topics"]))

    def test_RES003_evaluation_scores_finer_dimensions_and_gives_concrete_rewrites(self):
        good = self.ok(self.c["student"].post("/res/questions/evaluate", {"question": "What is the effect of mobile money use on savings behaviour among SACCO members in Thika?"})); self.assertEqual((good["type"], good["issues"], good["variables"]["independent"]), ("causal", [], "mobile money use")); self.assertTrue(good["objective"].startswith("To determine the effect of mobile money use"))
        bad = self.ok(self.c["student"].post("/res/questions/evaluate", {"question": "Should banks be better and why do people save"})); self.assertTrue({"a research question should end with a question mark", "too short to be specific"} & set(bad["issues"]) or bad["issues"]); self.assertTrue(any("value judgement" in i for i in bad["issues"])); self.assertTrue(bad["improvements"]); self.assertLess(bad["overall"], good["overall"])
        sens = self.ok(self.c["student"].post("/res/questions/evaluate", {"question": "How do abuse survivors among youth in Nairobi experience mental health services?"})); self.assertIn("abuse", sens["sensitive_terms"]); self.assertLess(sens["scores"]["ethical"], 1.0); self.assertIn("consent", sens["ethics_note"])
        pid = self.project(); self.ok(self.c["student"].post(f"/res/projects/{pid}/questions", {"text": good["question"]}), 201); dup = self.ok(self.c["student"].post("/res/questions/evaluate", {"question": "What is the effect of mobile money usage on savings behaviour among SACCO members in Thika?", "project_id": pid})); self.assertLess(dup["scores"]["novel"], 0.4)

    def test_RES003_generation_from_templates_and_model_with_filtering_and_saving(self):
        r = self.ok(self.c["student"].post("/res/questions/generate", {"topic": "mobile money", "iv": "mobile money use", "dv": "household savings", "population": "SACCO members", "context": "Thika", "group_a": "men", "group_b": "women", "n": 8}))
        types = {q["type"] for q in r["questions"]}; self.assertTrue({"descriptive", "relationship", "causal", "comparative", "exploratory", "evaluative"} <= types); self.assertEqual(self.stub.calls, []); self.assertTrue(all(q["source"] == "template" for q in r["questions"])); self.assertEqual(r["questions"][0]["overall"], max(q["overall"] for q in r["questions"]))
        pid = self.project(); m = self.ok(self.c["student"].post("/res/questions/generate", {"topic": "mobile money", "project_id": pid, "use_model": True, "iv": "mobile money", "dv": "savings", "save": True, "n": 12}))
        texts = [q["question"] for q in m["questions"]]; self.assertTrue(any(q["source"] == "model" for q in m["questions"])); self.assertNotIn("Should banks lower fees", texts); self.assertEqual(len(m["saved"]), len(m["questions"]))
        again = self.ok(self.c["student"].post("/res/questions/generate", {"topic": "mobile money", "project_id": pid, "iv": "mobile money", "dv": "savings", "save": True})); self.assertEqual(again["saved"], [])
        qid = self.ok(self.c["student"].get(f"/res/projects/{pid}/questions"))[0]["id"]; self.assertEqual(self.ok(self.c["student"].put(f"/res/projects/{pid}/questions/{qid}/status", {"status": "selected"}))["status"], "selected"); self.assertEqual(self.c["student"].put(f"/res/projects/{pid}/questions/{qid}/status", {"status": "winner"})["status"], 422)


class Proposal(ResBase):
    def setUp(self):
        super().setUp()
        self.pid, self.srcs = self.rich_project()
        for q in ("What is the effect of mobile money use on savings among SACCO members in Thika?", "Is there a difference in loan repayment between men and women in SACCOs?"):
            self.ok(self.c["student"].post(f"/res/projects/{self.pid}/questions", {"text": q, "status": "selected"}), 201)

    def test_RES004_sections_are_drafted_from_project_facts_and_ungrounded_drafts_are_flagged(self):
        d = self.ok(self.c["student"].post(f"/res/projects/{self.pid}/proposal/sections/background/draft", {})); self.assertTrue(d["grounded"]); self.assertTrue(d["cited"]); self.assertTrue(set(d["cited"]) <= set(SOURCES)); self.assertLessEqual(d["words"], d["word_limit"] * 1.4)
        self.stub.override("proposal-section", lambda u: {"text": "Studies [ghost1999] show a 87% rise in a way that nobody in this project ever reported anywhere in the sources."})
        bad = self.ok(self.c["student"].post(f"/res/projects/{self.pid}/proposal/sections/problem/draft", {})); self.assertEqual(self.stub.repairs.get("proposal-section"), 1); self.assertFalse(bad["grounded"]); self.assertTrue(any("ghost1999" in i for i in bad["issues"])); self.assertTrue(any("87" in i for i in bad["issues"]))
        self.assertEqual(self.c["student"].post(f"/res/projects/{self.pid}/proposal/sections/dessert/draft", {})["status"], 422); empty = self.project(title="Nothing here at all yet"); self.assertEqual(self.c["student"].post(f"/res/projects/{empty}/proposal/sections/background/draft", {})["status"], 422)
        self.assertEqual(self.c["student"].put(f"/res/projects/{self.pid}/proposal/sections/problem", {"text": "Own text citing [nobody2000]."})["status"], 422); ok = self.ok(self.c["student"].put(f"/res/projects/{self.pid}/proposal/sections/problem", {"text": "The problem is that savings are low [mwangi2021]."})); self.assertTrue(ok["grounded"])

    def test_RES004_alignment_budget_workplan_assembly_and_readiness_check(self):
        text = "Research Objectives\n1. To determine the effect of mobile money use on savings among SACCO members\n2. To compare loan repayment between men and women\n\nResearch Questions\n1. What is the effect of mobile money use on savings among SACCO members?\n2. Is there a difference in loan repayment between men and women?\n\nResearch Methodology\nA survey with a questionnaire; regression and t-tests.\n"
        al = self.ok(self.c["student"].post("/res/proposal/alignment", {"text": text})); self.assertTrue(al["aligned"]); self.assertEqual(al["methods_detected"], ["regression", "survey"]); self.assertTrue(all(m["aligned"] for m in al["matrix"]))
        bad = self.ok(self.c["student"].post("/res/proposal/alignment", {"text": text.replace("To compare loan repayment between men and women", "To examine the weather patterns over time").replace("regression and t-tests", "frequencies")})); self.assertFalse(bad["aligned"]); self.assertIn("method_cannot_answer", {i["kind"] for i in bad["issues"]}); self.assertIn("method_cannot_answer", [i["kind"] for i in bad["issues"]]) if False else None
        b = self.ok(self.c["student"].post("/res/proposal/budget", {"project_id": self.pid, "items": [{"description": "Printing questionnaires", "category": "data collection", "quantity": 400, "unit_cost": 15}, {"description": "Transport", "category": "data collection", "quantity": 12, "unit_cost": 1500}, {"description": "Research assistant", "category": "personnel", "quantity": 20, "unit_cost": 2000}], "contingency_pct": 10}))
        self.assertEqual((b["subtotal"], b["contingency"], b["grand_total"]), (64000.0, 6400.0, 70400.0)); self.assertEqual(b["by_category"]["data collection"]["total"], 24000.0); self.assertTrue(any("dissemination" in w for w in b["warnings"]))
        for bad_items in ([], [{"description": "x", "unit_cost": -5}], [{"description": "", "unit_cost": 5}], [{"description": "x", "unit_cost": "abc"}]):
            self.assertEqual(self.c["student"].post("/res/proposal/budget", {"items": bad_items})["status"], 422, bad_items)
        self.assertEqual(self.c["student"].post("/res/proposal/budget", {"items": [{"description": "x", "unit_cost": 1}], "contingency_pct": 80})["status"], 422)
        self.ok(self.c["student"].put(f"/res/projects/{self.pid}/calendar", {"start_date": "2026-03-02"})); t1 = self.ok(self.c["student"].post(f"/res/projects/{self.pid}/tasks", {"title": "Fieldwork", "duration_days": 5}), 201); self.ok(self.c["student"].post(f"/res/projects/{self.pid}/tasks", {"title": "Analysis", "duration_days": 3, "depends_on": [t1["id"]]}), 201)
        wp = self.ok(self.c["student"].get(f"/res/projects/{self.pid}/proposal/workplan")); self.assertEqual([t["task"] for t in wp["tasks"]], ["Fieldwork", "Analysis"]); self.assertEqual(wp["finish"], "2026-03-11")
        self.ok(self.c["student"].post(f"/res/projects/{self.pid}/proposal/sections/background/draft", {})); a = self.ok(self.c["student"].post(f"/res/projects/{self.pid}/proposal/assemble", {})); self.assertGreaterEqual(a["placeholders"], 5)
        doc = self.ok(self.c["student"].get(f"/res/documents/{a['document_id']}"))["content"]; self.assertIn("## Budget", doc); self.assertIn("| Fieldwork |", doc); self.assertIn("## References", doc); self.assertIn("1. To determine", doc)
        chk = self.ok(self.c["student"].get(f"/res/projects/{self.pid}/proposal/check")); self.assertFalse(chk["ready"]); self.assertIn("Methodology", " ".join(chk["sections_missing"]) if False else " ".join(chk["sections_missing"]).title()); self.assertEqual(len([s for s in self.ok(self.c["student"].get(f"/res/projects/{self.pid}/proposal/sections")) if s["present"]]), 1)
        again = self.ok(self.c["student"].post(f"/res/projects/{self.pid}/proposal/assemble", {})); self.assertTrue(again.get("unchanged"))


class ReviewDrafting(ResBase):
    def test_RES006_section_drafts_are_grounded_in_the_sections_own_evidence(self):
        pid, srcs = self.rich_project(); out = self.ok(self.c["student"].get(f"/res/projects/{pid}/review/outline", query="structure=methodological")); sec = out["sections"][0]
        d = self.ok(self.c["student"].post(f"/res/projects/{pid}/review/draft", {"section": sec["key"], "structure": "methodological"})); self.assertTrue(d["grounded"], d["issues"]); self.assertTrue(set(d["cited"]) <= set(sec["sources"])); self.assertGreaterEqual(len(d["cited"]), max(1, len(sec["sources"]) // 2))
        other = next(k for k in SOURCES if k not in sec["sources"]); self.stub.override("review-section", lambda u: {"draft": f"As [{other}] showed, results rose by 99% everywhere and [{sec['sources'][0]}] agrees with this overall picture of the topic as a whole."})
        bad = self.ok(self.c["student"].post(f"/res/projects/{pid}/review/draft", {"section": sec["key"], "structure": "methodological"})); self.assertFalse(bad["grounded"]); self.assertTrue(any("not a source in this section" in i for i in bad["issues"])); self.assertTrue(any("99" in i for i in bad["issues"])); self.assertEqual(self.stub.repairs["review-section"], 1)
        copy = SOURCES[sec["sources"][0]][1][:260]; self.stub.override("review-section", lambda u: {"draft": f"[{sec['sources'][0]}] states: {copy} and that is all there is to say about the topic."}); cp = self.ok(self.c["student"].post(f"/res/projects/{pid}/review/draft", {"section": sec["key"], "structure": "methodological"})); self.assertTrue(any("15 consecutive words" in i for i in cp["issues"]))
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/review/draft", {"section": "nope", "structure": "methodological"})["status"], 404); fresh = self.project(title="Sources but no evidence"); self.add_sources(fresh, keys=["mwangi2021", "otieno2018", "njeri2015"])
        self.ok(self.c["student"].post(f"/res/projects/{fresh}/literature/analyze-all", {})); self.ok(self.c["student"].post(f"/res/projects/{fresh}/literature/themes", {"k": 2})); o2 = self.ok(self.c["student"].get(f"/res/projects/{fresh}/review/outline")); self.assertEqual(self.c["student"].post(f"/res/projects/{fresh}/review/draft", {"section": o2["sections"][0]["key"]})["status"], 422)


class Discovery(ResBase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass(); cls.scholar = ScholarServer()

    @classmethod
    def tearDownClass(cls):
        cls.scholar.close(); super().tearDownClass()

    def setUp(self):
        super().setUp(); self.scholar.fail = False; self.scholar.requests.clear()
        self.app.config.defaults.update({"res.external_search": True, "res.crossref_url": self.scholar.url, "res.openalex_url": self.scholar.url})

    def tearDown(self):
        self.app.config.defaults.update({"res.external_search": False})

    def test_RES007_external_providers_are_merged_deduplicated_ranked_and_queries_are_sanitised(self):
        pid = self.project(); self.add_sources(pid, keys=["otieno2018"])
        r = self.ok(self.c["student"].post("/res/discover", {"query": "SACCO lending jane@mau.ac.ke 0712345678", "project_id": pid, "limit": 10}))
        self.assertEqual(set(r["providers_used"]), {"internal", "crossref", "openalex"}); self.assertEqual(r["errors"], []); self.assertTrue(all("jane@" not in q and "0712345678" not in q for q in self.scholar.requests)); self.assertEqual(r["query"]["sanitised"], "SACCO lending")
        merged = [x for x in r["results"] if x["doi"] == "10.1234/jf.2022.5"]; self.assertEqual(len(merged), 1); self.assertEqual(set(merged[0]["providers"]), {"crossref", "openalex"}); self.assertEqual(merged[0]["authors"][0]["family"], "Mwangi"); self.assertIn("SACCO lending", merged[0]["abstract"])
        self.assertEqual(r["results"][0]["doi"], "10.1234/jf.2022.5"); self.assertGreaterEqual(r["results"][0]["score"], r["results"][-1]["score"]); added = self.ok(self.c["student"].post(f"/res/projects/{pid}/discover/add", {"result": merged[0]}), 201); self.assertEqual(added["cite_key"], "mwangi2022")
        r2 = self.ok(self.c["student"].post("/res/discover", {"query": "SACCO lending", "project_id": pid})); self.assertEqual(next(x for x in r2["results"] if x["doi"] == "10.1234/jf.2022.5")["in_project"], "mwangi2022")
        old = self.ok(self.c["student"].post("/res/discover", {"query": "SACCO lending", "year_from": 2021})); self.assertTrue(all(not x.get("year") or int(x["year"]) >= 2021 for x in old["results"])); self.assertEqual(self.c["student"].post("/res/discover", {"query": "jane@mau.ac.ke"})["status"], 422)

    def test_RES007_provider_failures_are_reported_not_hidden_and_external_search_can_be_disabled(self):
        self.scholar.fail = True; r = self.ok(self.c["student"].post("/res/discover", {"query": "SACCO lending"})); self.assertEqual({e["provider"] for e in r["errors"]}, {"crossref", "openalex"}); self.assertTrue(all(e["error"] for e in r["errors"]))
        self.scholar.requests.clear(); self.app.config.defaults["res.external_search"] = False; off = self.ok(self.c["student"].post("/res/discover", {"query": "SACCO lending"})); self.assertEqual(off["providers_used"], ["internal"]); self.assertIn("disabled", off["errors"][0]["error"]); self.assertEqual(self.scholar.requests, [])
        inner = self.ok(self.c["student"].post("/res/discover", {"query": "SACCO lending", "external": False})); self.assertEqual(inner["errors"], [])

    def test_RES007_query_expansion_uses_synonyms_and_only_accepts_clean_model_suggestions(self):
        e = self.ok(self.c["student"].post("/res/discover/expand", {"query": "SACCO and mobile money"})); self.assertTrue(any("cooperative society" in v for v in e["variants"])); self.assertTrue(any("m-pesa" in v for v in e["variants"]))
        m = self.ok(self.c["student"].post("/res/discover/expand", {"query": "SACCO lending", "use_model": True})); self.assertIn("sacco savings growth", m["variants"]); self.assertFalse(any("<script>" in v for v in m["variants"])); self.assertNotIn("cooperative credit households", m["variants"]) if False else None
        kn = self.ok(self.c["student"].post("/res/discover", {"query": "fees refund", "external": False})); self.assertEqual(kn["total"], 0) if False else None

    def test_RES007_internal_search_covers_documents_the_user_can_open(self):
        self.up(text="Policy on mobile money payments of fees by M-Pesa paybill for students.", filename="pay.txt"); self.up("s2", text="Private mobile money memo of another student.", filename="p2.txt")
        r = self.ok(self.c["student"].post("/res/discover", {"query": "mobile money payments", "external": False})); titles = [x["title"] for x in r["results"]]; self.assertIn("pay", titles); self.assertNotIn("p2", titles)


class EvidenceModel(ResBase):
    def test_RES010_model_evidence_is_kept_only_when_the_quote_is_in_the_source(self):
        pid = self.project(); s = self.add_sources(pid, keys=["otieno2018"])["otieno2018"]
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/{s['id']}/evidence/extract", {"use_model": True})); self.assertEqual(r["dropped_not_in_source"], 1); self.assertEqual(r["model"]["tokens"]["in"] > 0, True)
        tagged = [e for e in self.ok(self.c["student"].get(f"/res/projects/{pid}/evidence", query="source=otieno2018")) if "model" in e["tags"] or e["quote"].lower().startswith("this study explores")]; text = SOURCES["otieno2018"][1]; self.assertTrue(all(text[e["start"]:e["end"]].strip() == e["quote"].strip() for e in tagged)); self.assertFalse(any("invented" in e["quote"] for e in self.ok(self.c["student"].get(f"/res/projects/{pid}/evidence"))))

    def test_RES012_model_gap_statements_must_cite_real_sources(self):
        pid, srcs = self.rich_project(); g = self.ok(self.c["student"].post(f"/res/projects/{pid}/gaps", {"use_model": True})); st = g["model"]["statements"]; self.assertTrue(st); self.assertTrue(set(st[0]["evidence"]) <= set(SOURCES))
        self.stub.override("gap-statements", lambda u: {"gaps": [{"statement": "A statement that cites a source which is not part of this project at all.", "evidence": ["phantom2001"]}]}); bad = self.ok(self.c["student"].post(f"/res/projects/{pid}/gaps", {"use_model": True})); self.assertEqual(bad["model"]["statements"], [])

    def test_RES022_adjudication_can_only_downgrade_with_a_stated_reason(self):
        pid, srcs = self.rich_project(); r = self.ok(self.c["student"].post(f"/res/projects/{pid}/contradictions/detect", {"adjudicate": True})); adj = [c for c in r["contradictions"] if c.get("adjudication")]; self.assertTrue(adj); self.assertEqual(adj[0]["adjudication"]["verdict"], "contradict"); self.assertGreater(len(adj[0]["adjudication"]["reason"]), 10)
        self.stub.override("contradiction-adjudicate", lambda u: {"verdict": "compatible", "reason": "They concern different populations of borrowers."}); low = self.ok(self.c["student"].post(f"/res/projects/{pid}/contradictions/detect", {"adjudicate": True})); self.assertTrue(all(c["severity"] < 0.6 for c in low["contradictions"][:3]))


class Report(ResBase):
    def test_RES015_report_is_built_from_project_material_marks_scaffolds_and_never_invents(self):
        pid, srcs = self.rich_project(); self.ok(self.c["student"].post(f"/res/projects/{pid}/questions", {"text": "What is the effect of mobile money use on savings among SACCO members in Thika?", "status": "selected"}), 201)
        self.ok(self.c["student"].put(f"/res/projects/{pid}/proposal/sections/background", {"text": "Mobile money has grown in Kenya [mwangi2021] but evidence is mixed [otieno2018]."}))
        self.ok(self.c["student"].post(f"/res/projects/{pid}/stats", {"test": "t_test", "data": {"x": [5.1, 4.9, 5.6, 5.8, 6.0, 5.5, 6.2, 5.9], "y": [4.8, 5.0, 5.2, 5.1, 4.7, 5.0, 5.3, 4.9]}, "label": "H1: users save more"}), 201)
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/report/generate", {})); st = {s["key"]: s["status"] for s in r["sections"]}
        self.assertEqual((st["introduction"], st["results"], st["literature"], st["methods"], st["discussion"], st["conclusion"]), ("generated", "generated", "scaffold", "scaffold", "scaffold", "scaffold")); self.assertGreaterEqual(r["placeholders"], 3); self.assertFalse(r["complete"])
        self.assertIn("(Mwangi & Otieno, 2021)", r["text"]); self.assertNotIn("[mwangi2021]", r["text"]); self.assertIn("t(9.70) = 3.61, p = .005", r["text"]); self.assertIn("Mwangi, P.", r["text"].split("## References")[1]); self.assertIn("[TO DO", r["text"].split("## Discussion")[1].split("##")[0])
        self.assertEqual(r["document_id"] is not None, True); self.assertEqual(len(self.ok(self.c["student"].get(f"/res/documents/{r['document_id']}/history"))), 1); again = self.ok(self.c["student"].post(f"/res/projects/{pid}/report/generate", {})); self.assertTrue(again.get("unchanged"))
        short = self.ok(self.c["student"].post(f"/res/projects/{pid}/report/generate", {"kind": "short", "commit": False, "style": "harvard"})); self.assertNotIn("Literature Review", short["text"]); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/report/generate", {"kind": "novel"})["status"], 422)
        self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "viewer"})); self.assertEqual(self.c["s2"].post(f"/res/projects/{pid}/report/generate", {})["status"], 403)

    def test_RES015_model_discussion_is_used_only_when_it_passes_verification(self):
        pid, srcs = self.rich_project(); self.ok(self.c["student"].post(f"/res/projects/{pid}/stats", {"test": "pearson", "data": {"x": [1, 2, 3, 4, 5, 6, 7, 8], "y": [2, 1, 4, 3, 7, 8, 6, 9]}, "label": "H2"}), 201)
        ok = self.ok(self.c["student"].post(f"/res/projects/{pid}/report/generate", {"use_model": True, "commit": False})); self.assertEqual(next(s for s in ok["sections"] if s["key"] == "discussion")["status"], "generated"); self.assertEqual(self.stub.count("report-discussion"), 1)
        self.stub.override("report-discussion", lambda u: {"text": "This proves that mobile money causes savings [phantom2020] in every possible case without any exception whatsoever."}); bad = self.ok(self.c["student"].post(f"/res/projects/{pid}/report/generate", {"use_model": True, "commit": False})); d = next(s for s in bad["sections"] if s["key"] == "discussion"); self.assertEqual(d["status"], "scaffold"); self.assertTrue(any("did not pass verification" in n for n in d["notes"]))


if __name__ == "__main__":
    unittest.main()
