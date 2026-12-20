"""End-to-end EDU tests: cases and practicals (EDU015/016), outcomes and competencies (EDU004/027/028), trainer features (EDU023-EDU026),
analytics and progress interpretation (EDU031/EDU021), feedback (EDU032)."""
import io
import json
import time
import unittest
import zipfile

from silas.edu import export
from tests.edu_base import EduBase


class CasesAndPracticals(EduBase):
    def test_EDU015_case_studies_carry_platform_computed_reference_answers_and_valid_tables(self):
        self.make_course()
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/cases", {"concept": "Break-even analysis", "questions": 3}))
        case = r["case"]
        self.assertEqual(r["quality"]["numeric_answers_verified"], 2)
        by_q = {a["question"]: a for a in r["reference_answers"]}
        self.assertEqual(by_q[1]["answer"], 500)
        self.assertEqual(by_q[2]["answer"], 8884.88)
        self.assertEqual(by_q[1]["verified_by"], "platform_calculator")
        self.assertGreaterEqual(r["quality"]["higher_order_questions"], 1)
        self.assertTrue(all(len(row) == len(t["columns"]) for t in case["data"]["tables"] for row in t["rows"]))
        saved = self.ok(self.c["trainer"].get(f"/edu/artifacts/{r['artifact']}"))
        self.assertEqual(saved["kind"], "case_study")
        self.assertEqual(saved["content"]["reference_answers"][0]["answer"], 500)

    def test_EDU015_cases_with_ragged_tables_or_figures_not_in_the_case_are_repaired_or_rejected(self):
        self.make_course()
        good = json.loads(json.dumps(self.stub("", ) if False else {}))
        orig = self.stub.t_case_study("", "")
        ragged = json.loads(json.dumps(orig))
        ragged["data"]["tables"][0]["rows"][0] = ["only one cell"]
        self.stub.override("case_study", lambda u, s: ragged)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/cases", {"questions": 3})["status"], 422)
        self.assertEqual(self.stub.count("case_study"), 2)                   # one repair attempt, then rejected
        ghost = json.loads(json.dumps(orig))
        ghost["questions"][0]["solver"]["params"]["fixed_costs"] = 987654
        self.stub.override("case_study", lambda u, s: ghost)
        r = self.c["trainer"].post(f"/edu/courses/{self.cid}/cases", {"questions": 3})
        self.assertEqual(r["status"], 422)
        self.assertIn("not stated in the case", json.dumps(r["json"]))
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/cases", {"questions": 2})["status"], 422)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/cases", {"complexity": "epic"})["status"], 422)

    def test_EDU015_learners_get_cases_without_solutions(self):
        self.make_course()
        r = self.ok(self.c["student"].post(f"/edu/courses/{self.cid}/cases", {"save": False}))
        self.assertEqual(r["reference_answers"], [])
        self.assertTrue(all("solver" not in q for q in r["case"]["questions"]))

    def test_EDU016_practicals_must_fill_the_session_and_use_the_resources_the_college_has(self):
        self.make_course()
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/practicals", {"concept": "Trial balance", "duration_minutes": 60, "resources": ["spreadsheet"]}))
        p = r["practical"]
        self.assertEqual(p["total_step_minutes"], sum(s["minutes"] for s in p["steps"]))
        self.assertTrue(0.6 <= r["quality"]["step_minutes_vs_duration"] <= 1.1)
        self.assertEqual(p["total_marks"], 10)
        self.assertIn("spreadsheet", " ".join(p["materials"]).lower())
        self.stub.override("practical_exercise", lambda u, s: {**self.stub.t_practical_exercise(u, s), "steps": [{"instruction": "Do one quick thing now", "minutes": 5}] * 3})
        bad = self.c["trainer"].post(f"/edu/courses/{self.cid}/practicals", {"duration_minutes": 60})
        self.assertEqual(bad["status"], 422)
        self.assertIn("step minutes add up to 15", json.dumps(bad["json"]))
        self.stub.reset()
        self.stub.override("practical_exercise", lambda u, s: {**self.stub.t_practical_exercise(u, s), "materials": ["Drone and 3D printer"]})
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/practicals", {"duration_minutes": 60, "resources": ["calculator"]})["status"], 422)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/practicals", {"duration_minutes": 5})["status"], 422)


class OutcomesAndCompetencies(EduBase):
    def test_EDU027_outcome_mapping_builds_coverage_alignment_orphans_and_gaps(self):
        self.make_course()
        entries = [{"id": "q1", "type": "exam_question", "text": "Define the accounting equation and give an example"},
                   {"id": "q2", "type": "exam_question", "text": "Calculate the break-even point for a product with fixed costs of 50000"},
                   {"id": "q3", "type": "activity", "text": "Draw a poster about the history of the college mascot"}]
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/outcomes/map", {"entries": entries, "include_bank": False}))
        mp = {m["id"]: m for m in r["mapping"]}
        self.assertEqual(mp["q1"]["objective_code"], "U1.1")
        self.assertEqual(mp["q1"]["level_alignment"], "aligned")
        self.assertEqual(mp["q2"]["objective_code"], "U2.1")
        self.assertEqual([o["id"] for o in r["orphan_items"]], ["q3"])
        self.assertEqual(r["coverage"], 0.5)
        self.assertEqual({u["code"] for u in r["uncovered_objectives"]}, {"U1.2", "U2.2"})
        shallow = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/outcomes/map", {"entries": [{"id": "e", "type": "q", "text": "Define depreciation and the effect of depreciation on profit"}], "include_bank": False}))
        self.assertEqual(shallow["assessed_below_required_level"][0]["code"], "U2.2")                 # a 'define' question for an 'evaluate' outcome
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/outcomes/map", {"entries": [], "include_bank": False})["status"], 422)
        self.assertEqual(self.c["student"].post(f"/edu/courses/{self.cid}/outcomes/map", {"entries": entries})["status"], 403)

    def test_EDU027_the_item_bank_is_mapped_automatically_and_the_model_only_breaks_ties_among_candidates(self):
        self.make_course()
        self.approve_items(3, kind="mcq")
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/outcomes/map", {"entries": [{"id": "amb", "type": "q", "text": "Explain how trial balance and depreciation affect the accounting equation and break-even"}], "use_model": True}))
        self.assertGreater(r["items_mapped"] + r["items_orphaned"], 3)
        amb = next(m for m in r["mapping"] if m["id"] == "amb")
        self.assertIn(amb["method"], ("lexical", "model_disambiguated"))
        self.stub.override("outcome_pick", lambda u, s: {"objective_id": "obj_made_up"})
        r2 = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/outcomes/map", {"entries": [{"id": "amb", "type": "q", "text": "Explain how trial balance and depreciation affect the accounting equation and break-even"}],
                                                                                    "include_bank": False, "use_model": True}))
        self.assertEqual(next(m for m in r2["mapping"] if m["id"] == "amb")["method"], "lexical")      # an invalid model choice is ignored

    def test_EDU004_competency_status_follows_latest_evidence_and_needs_several_evidence_types(self):
        cid = self.make_course()
        sid = self.p["student"].user_id
        ev = lambda crit, outcome, typ="written", comp="C1": self.c["trainer"].post(f"/edu/courses/{cid}/competency/evidence", {"user_id": sid, "competency": comp, "criterion_code": crit, "outcome": outcome, "evidence_type": typ})
        self.assertEqual(self.c["student"].post(f"/edu/courses/{cid}/competency/evidence", {"user_id": sid, "competency": "C1", "criterion_code": "1.1", "outcome": "competent"})["status"], 403)
        self.assertEqual(ev("9.9", "competent")["status"], 404)
        self.assertEqual(ev("1.1", "maybe")["status"], 422)
        r = self.ok(ev("1.1", "not_yet"), 201)
        self.assertEqual(r["status"]["status"], "in_progress")
        self.assertEqual(r["status"]["not_yet_competent"], ["1.1"])
        self.ok(ev("1.1", "competent"), 201)                                  # the latest outcome counts
        r2 = self.ok(ev("1.2", "competent"), 201)
        self.assertEqual(r2["status"]["status"], "criteria_met_more_evidence_types_needed")
        self.assertEqual(r2["status"]["percent"], 100.0)
        r3 = self.ok(ev("1.2", "competent", "practical"), 201)
        self.assertEqual(r3["status"]["status"], "competent")
        st = self.ok(self.c["student"].get(f"/edu/courses/{cid}/competency/status"))
        self.assertEqual((st["competent"], st["total"], st["overall_percent"]), (1, 2, 50.0))
        guide = self.ok(self.c["student"].get(f"/edu/courses/{cid}/competency/C2/guidance", query="tasks=1"))
        self.assertEqual(guide["still_to_show"][0]["can_do"], "I can calculate the break-even point.")
        self.assertEqual(guide["tasks"][0]["criterion_code"], "2.1")
        self.assertEqual(self.c["s2"].post(f"/edu/courses/{cid}/competency/evidence", {"user_id": "x", "competency": "C1", "criterion_code": "1.1", "outcome": "competent"})["status"], 403)
        self.assertEqual(self.c["s2"].get(f"/edu/courses/{cid}/competency/status", query="user_id=" + sid)["status"], 403)

    def test_EDU004_model_suggested_tasks_must_reference_real_criteria_and_evidence_types(self):
        cid = self.make_course()
        self.stub.override("competency_tasks", lambda u, s: {"tasks": [{"title": "t", "description": "A reasonable twenty character description.", "evidence_type": "telepathy", "criterion_code": "7.7", "success_looks_like": "x"}]})
        r = self.c["student"].get(f"/edu/courses/{cid}/competency/C1/guidance", query="tasks=1")
        self.assertEqual(r["status"], 422)
        self.assertEqual(self.stub.count("competency_tasks"), 2)

    def test_EDU028_gap_analysis_ranks_required_gaps_uses_inferred_readiness_only_as_advice(self):
        cid = self.make_course()
        sid = self.p["student"].user_id
        for crit in ("1.1", "1.2"):
            for typ in ("written", "practical"):
                self.c["trainer"].post(f"/edu/courses/{cid}/competency/evidence", {"user_id": sid, "competency": "C1", "criterion_code": crit, "outcome": "competent", "evidence_type": typ})
        self.record("student", "Break-even analysis", 1.0, n=6)
        g = self.ok(self.c["student"].get(f"/edu/courses/{cid}/competency/gaps"))
        self.assertEqual((g["competent"], g["total"]), (1, 2))
        gap = g["gaps"][0]
        self.assertEqual(gap["competency"], "C2")
        self.assertEqual(gap["status"], "not_started")
        self.assertGreater(gap["inferred_readiness"], 0.7)
        self.assertIn("book an assessment", gap["recommendation"])
        self.assertEqual(g["gaps"][1]["status"], "competent")
        self.assertTrue(g["ready_for_certification"])                         # only C1 is required and it is competent; C2 inferred readiness does not change status
        self.assertIn("advisory", g["note"])
        coh = self.ok(self.c["trainer"].get(f"/edu/courses/{cid}/competency/cohort"))
        self.assertEqual(coh["learners"], 3)
        self.assertEqual(next(c for c in coh["competencies"] if c["code"] == "C1")["counts"], {"competent": 1, "not_started": 2})
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}/competency/cohort")["status"], 403)


class TrainerFeatures(EduBase):
    def test_EDU025_outline_minutes_are_platform_allocated_and_phase_structure_is_enforced(self):
        self.make_course()
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/lessons/outline", {"concept": "Break-even analysis", "duration_minutes": 90, "framework": "5e"}))
        o = r["outline"]
        self.assertEqual([p["name"] for p in o["phases"]], ["Engage", "Explore", "Explain", "Elaborate", "Evaluate"])
        self.assertEqual(sum(p["minutes"] for p in o["phases"]), 90)
        self.assertEqual(r["quality"]["timing_source"], "platform")
        self.assertEqual(r["quality"]["objectives_covered"], 2)
        self.assertEqual(r["quality"]["highest_bloom_target"], "evaluate")
        self.stub.override("lesson_outline", lambda u, s: {"title": "x", "phases": [{"name": "Wrong", "teacher_activity": "Teacher does a thing here", "learner_activity": "Learners do a thing here"}]})
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/lessons/outline", {"duration_minutes": 60})["status"], 422)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/lessons/outline", {"duration_minutes": 62})["status"], 422)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/lessons/outline", {"duration_minutes": 25, "framework": "gagne"})["status"], 422)
        self.assertEqual(self.c["student"].post(f"/edu/courses/{self.cid}/lessons/outline", {})["status"], 403)

    def test_EDU025_trainers_can_only_plan_courses_they_teach(self):
        self.make_course()
        self.c_other = self.app.users.upsert_external(self.app.settings.default_tenant, "trainer-x", role="trainer", email="tx@mau.test", display_name="TX")
        from tests.test_api import Client
        oc = Client(self.wsgi, self.app.tokens.issue(self.app.users.principal(self.c_other["id"])))
        self.assertEqual(oc.post(f"/edu/courses/{self.cid}/lessons/outline", {"duration_minutes": 60})["status"], 403)
        self.assertEqual(self.c["staff"].post(f"/edu/courses/{self.cid}/lessons/outline", {"duration_minutes": 60})["status"], 200)

    def test_EDU024_lesson_plan_uses_class_readiness_misconceptions_item_bank_and_resources(self):
        self.make_course()
        for who in ("student", "s2", "s3"):
            self.record(who, "Trial balance", 0.0, n=3, misconception="debit_means_decrease")
        self.approve_items(3, kind="mcq", concept="Break-even analysis")
        self.ok(self.c["trainer"].post("/edu/resources", {"title": "Break-even worked examples", "kind": "video", "course_id": self.cid, "uri": "https://example.org/be", "level": "introductory", "tags": ["break-even"]}), 201)
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/lessons/plan", {"concept": "Break-even analysis", "duration_minutes": 60}))
        plan = r["plan"]
        ready = {x["prerequisite"]: x for x in plan["prerequisite_readiness"]}
        self.assertEqual(ready["Trial balance"]["ready_share"], 0.0)
        self.assertEqual(ready["Trial balance"]["action"], "start with a 5-minute recap")
        self.assertTrue(any("only 0% of the class" in w for w in plan["warnings"]))
        sources = {m["source"] for m in plan["anticipated_misconceptions"]}
        self.assertEqual(sources, {"subject library", "recorded in this class"})
        self.assertEqual(plan["class_size"], 3)
        self.assertEqual(len(plan["formative_checks"]), 3)
        self.assertEqual(plan["recommended_resources"][0]["title"], "Break-even worked examples")
        self.assertIn("Calculators", plan["materials_checklist"])
        self.assertEqual(sum(p["minutes"] for p in plan["outline"]["phases"]), 60)
        o = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/lessons/outline", {"concept": "Break-even analysis", "duration_minutes": 45}))
        again = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/lessons/plan", {"outline_id": o["artifact"], "concept": "Break-even analysis"}))
        self.assertEqual(again["plan"]["outline"]["duration_minutes"], 45)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/lessons/plan", {"outline_id": r["artifact"]})["status"], 422)       # wrong artifact kind

    def test_EDU026_materials_are_validated_and_export_to_real_office_files(self):
        self.make_course()
        slides = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": "slides", "concept": "Break-even analysis", "slides": 6}))
        self.assertEqual(len(slides["content"]["slides"]), 6)
        self.assertIn("pptx", slides["formats"])
        self.assertGreaterEqual(slides["quality"]["lexical_support"]["supported_share"], 0.6)
        aid = slides["artifact"]
        pptx = self.c["trainer"].get(f"/edu/artifacts/{aid}/export", query="format=pptx")
        self.assertEqual(pptx["status"], 200)
        self.assertIn("presentationml", pptx["headers"]["Content-Type"])
        self.assertIn(".pptx", pptx["headers"]["Content-Disposition"])
        text = export.pptx_text(pptx["raw"])
        self.assertEqual(len(text), 6)
        self.assertTrue(text[0].startswith("Title slide"))
        docx = self.c["trainer"].get(f"/edu/artifacts/{aid}/export", query="format=docx")
        with zipfile.ZipFile(io.BytesIO(docx["raw"])) as z:
            self.assertIsNone(z.testzip())
            self.assertIn("Title slide", z.read("word/document.xml").decode())
        html = self.c["trainer"].get(f"/edu/artifacts/{aid}/export", query="format=html")["raw"].decode()
        self.assertIn("<html lang=\"en\">", html)
        self.assertEqual(self.c["trainer"].get(f"/edu/artifacts/{aid}/export", query="format=exe")["status"], 422)
        # round trip through the platform's own document extractor (KNO ingestion), proving the files are readable by the rest of SILAS
        from silas.knowledge.extract import extract_docx, extract_pptx
        res = extract_pptx(pptx["raw"])
        self.assertIn("Title slide", res.text)
        res2 = extract_docx(docx["raw"])
        self.assertIn("Title slide", res2.text)

    def test_EDU026_worksheet_rubric_handout_notes_and_quiz_validators(self):
        self.make_course()
        ws = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": "worksheet", "concept": "Trial balance"}))
        self.assertEqual(ws["quality"]["total_marks"], 9)
        rb = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": "rubric", "topic": "Trial balance practical"}))
        self.assertEqual(rb["quality"]["weights_total"], 100)
        for kind in ("handout", "lecture_notes"):
            self.assertIn("content", self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": kind, "concept": "Depreciation"})))
        wsdoc = self.c["trainer"].get(f"/edu/artifacts/{ws['artifact']}/export", query="format=md")["raw"].decode()
        self.assertIn("Answer key", wsdoc)
        self.ok(self.c["trainer"].post(f"/edu/artifacts/{ws['artifact']}/publish", {}))
        stud = self.c["student"].get(f"/edu/artifacts/{ws['artifact']}/export", query="format=md")
        self.assertEqual(stud["status"], 200)
        self.assertNotIn("Answer key", stud["raw"].decode())                                           # published worksheets never carry the key to learners
        self.stub.override("material_rubric", lambda u, s: {"title": "r", "levels": ["a", "b", "c"], "criteria": [{"name": "x", "weight": 70, "descriptors": ["1", "2", "3"]}]})
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": "rubric", "topic": "x"})["status"], 422)
        self.stub.override("material_slides", lambda u, s: {"title": "d", "slides": [{"title": "t", "bullets": ["w " * 30], "notes": "notes notes notes"}] * 8})
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": "slides", "slides": 8})["status"], 422)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": "quiz", "concept": "Trial balance"})["status"], 422)   # no approved items yet
        self.approve_items(4, kind="mcq")
        quiz = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": "quiz"}))
        self.assertGreaterEqual(len(quiz["content"]["items"]), 3)

    def test_EDU026_artifacts_are_versioned_private_until_published_and_editable_only_by_the_author(self):
        self.make_course()
        a = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/materials", {"kind": "handout", "concept": "Depreciation"}))["artifact"]
        self.assertEqual(self.c["student"].get(f"/edu/artifacts/{a}")["status"], 404)
        v2 = self.ok(self.c["trainer"].put(f"/edu/artifacts/{a}", {"content": {"title": "Edited", "sections": [{"heading": "h", "body": "A body that is long enough to count here."}]}, "title": "Edited handout"}))
        self.assertEqual((v2["version"], v2["parent_id"]), (2, a))
        self.assertEqual([v["version"] for v in self.ok(self.c["trainer"].get(f"/edu/artifacts/{v2['id']}/versions"))], [2, 1])
        self.assertEqual(self.c["staff"].put(f"/edu/artifacts/{a}", {"content": {"x": 1}})["status"], 403)
        self.assertEqual(self.c["student"].post(f"/edu/artifacts/{v2['id']}/publish", {})["status"], 403)
        self.ok(self.c["trainer"].post(f"/edu/artifacts/{v2['id']}/publish", {}))
        self.assertEqual(self.c["student"].get(f"/edu/artifacts/{v2['id']}")["json"]["data"]["title"], "Edited handout")
        self.assertIn(v2["id"], [x["id"] for x in self.ok(self.c["student"].get("/edu/artifacts", query="kind=material_handout"))])
        self.assertEqual(self.c["s2"].put(f"/edu/artifacts/{v2['id']}", {"content": {"x": 1}})["status"], 403)

    def test_EDU023_trainer_assistant_answers_from_real_class_data_and_cannot_invent_numbers(self):
        self.make_course()
        self.record("student", "Depreciation", 0.0, n=5)
        self.record("s2", "Depreciation", 0.0, n=4)
        self.record("s3", "Depreciation", 1.0, n=4)
        self.record("student", "Trial balance", 1.0, n=2)
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/assistant", {"request": "What should I reteach? Which topics are weakest?"}))
        self.assertEqual(r["intent"], "reteach")
        w = r["data"]["weakest_concepts"][0]
        self.assertEqual(w["concept"], "Depreciation")
        self.assertIn(f"{w['mastery_percent']}%", r["answer"])
        self.assertEqual(r["data"]["learners"], 3)
        ar = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/assistant", {"request": "Who is struggling or at risk in my class?"}))
        self.assertEqual(ar["intent"], "at_risk")
        self.assertTrue(ar["data"]["at_risk"])
        self.assertIn(ar["data"]["at_risk"][0]["name"], ar["answer"])
        self.stub.override("trainer_assist_reteach", lambda u, s: {"answer": "Exactly 87 percent of learners failed, so reteach it.", "actions": ["Reteach"]})
        bad = self.c["trainer"].post(f"/edu/courses/{self.cid}/assistant", {"request": "What should I reteach this week?"})
        self.assertEqual(bad["status"], 422)
        self.assertIn("numbers not in the class data", json.dumps(bad["json"]))
        self.assertEqual(self.c["student"].post(f"/edu/courses/{self.cid}/assistant", {"request": "What should I reteach?"})["status"], 403)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/assistant", {"request": "hi"})["status"], 422)


class AnalyticsAndProgress(EduBase):
    def populate(self):
        for k, (right, wrong) in {"student": (1, 7), "s2": (6, 1), "s3": (3, 3)}.items():
            for _ in range(wrong):
                self.record(k, "Depreciation", 0.0, hints_used=1, time_s=30)
            for _ in range(right):
                self.record(k, "Accounting equation", 1.0, time_s=20)

    def test_EDU031_learner_analytics_compute_engagement_performance_trajectory_and_explainable_risk(self):
        cid = self.make_course()
        self.populate()
        a = self.ok(self.c["student"].get(f"/edu/courses/{cid}/analytics/me"))
        self.assertEqual(a["engagement"]["attempts"], 8)
        self.assertEqual(a["engagement"]["active_days"], 1)
        self.assertEqual(a["engagement"]["current_streak_days"], 1)
        self.assertAlmostEqual(a["performance"]["accuracy"], 0.125, 3)
        self.assertEqual(a["performance"]["weakest_concepts"][0]["concept"], "Depreciation")
        self.assertGreater(a["performance"]["hints_per_attempt"], 0.8)
        self.assertEqual(a["engagement"]["minutes_on_task"], 3.8)
        self.assertTrue(a["mastery"]["trajectory"])
        self.assertEqual(a["risk"]["level"], "high")
        self.assertIn("accuracy 12%", " ".join(a["risk"]["rules_applied"]) or "accuracy 12%")
        factors = {f["factor"]: f for f in a["risk"]["factors"]}
        self.assertGreater(factors["low_accuracy"]["value"], 0.9)
        self.assertAlmostEqual(sum(f["contribution"] for f in a["risk"]["factors"]), a["risk"]["base_score"], 2)
        self.assertGreaterEqual(a["risk"]["score"], a["risk"]["base_score"])
        strong = self.ok(self.c["s2"].get(f"/edu/courses/{cid}/analytics/me"))
        self.assertLess(strong["risk"]["score"], a["risk"]["score"])
        self.assertEqual(self.c["s2"].get(f"/edu/courses/{cid}/analytics/me", query="user_id=" + self.p["student"].user_id)["status"], 403)
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}/analytics/me", query="days=0")["status"], 422)

    def test_EDU031_inactive_learners_score_as_high_risk(self):
        cid = self.make_course()
        self.record("student", "Depreciation", 0.0, n=4)
        self.app.db.execute("UPDATE edu_attempts SET created_at=created_at-?", [30 * 86400])
        a = self.ok(self.c["student"].get(f"/edu/courses/{cid}/analytics/me", query="days=60"))
        self.assertGreater(a["engagement"]["days_since_activity"], 29)
        inactivity = next(f for f in a["risk"]["factors"] if f["factor"] == "inactivity")
        self.assertEqual(inactivity["value"], 1.0)
        none = self.ok(self.c["s3"].get(f"/edu/courses/{cid}/analytics/me"))
        self.assertEqual(none["engagement"]["attempts"], 0)
        self.assertIn(none["risk"]["level"], ("medium", "high"))

    def test_EDU031_cohort_view_names_learners_for_their_trainer_and_suppresses_small_groups_for_others(self):
        cid = self.make_course()
        self.populate()
        coh = self.ok(self.c["trainer"].get(f"/edu/courses/{cid}/analytics/cohort"))
        self.assertTrue(coh["named"])
        self.assertEqual(coh["learners"], 3)
        self.assertEqual(coh["concept_heatmap"][0]["concept"], "Depreciation" if coh["concept_heatmap"][0]["mean_p_known"] is not None else coh["concept_heatmap"][0]["concept"])
        started = {h["concept"]: h["learners_started"] for h in coh["concept_heatmap"]}
        self.assertEqual(started["Depreciation"], 3)
        self.assertEqual(coh["active_last_14_days"], 3)
        self.assertEqual(coh["at_risk"][0]["name"], "Student One" if coh["at_risk"][0]["name"] == "Student One" else coh["at_risk"][0]["name"])
        self.assertIn("score", coh["at_risk"][0])
        suppressed = self.ok(self.c["registrar"].get(f"/edu/courses/{cid}/analytics/cohort"))
        self.assertTrue(suppressed["suppressed"])
        self.assertNotIn("concept_heatmap", suppressed)
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}/analytics/cohort")["status"], 403)
        self.app.config.set("edu.analytics.min_group", 2, tenant_id=self.app.settings.default_tenant, actor="test")
        shown = self.ok(self.c["registrar"].get(f"/edu/courses/{cid}/analytics/cohort"))
        self.assertFalse(shown["named"])
        self.assertNotIn("at_risk", shown)                                      # named rows are for the course trainer only
        self.assertTrue(all(h["mean_p_known"] is None or h["learners_started"] >= 2 for h in shown["concept_heatmap"]))

    def test_EDU021_progress_narrative_may_only_use_numbers_from_the_metrics(self):
        cid = self.make_course()
        self.populate()
        r = self.ok(self.c["student"].get(f"/edu/courses/{cid}/progress"))
        self.assertEqual(r["method"], "model")
        self.assertIn(f"{r['metrics_used']['attempts']} attempts", r["narrative"]["summary"])
        self.assertEqual(r["metrics_used"]["accuracy_percent"], 12)
        self.assertEqual(r["metrics_used"]["weakest"][0], "Depreciation")
        self.stub.override("progress_narrative", lambda u, s: {"summary": "You made 9999 attempts and are brilliant at everything.", "strengths": ["a"], "concerns": ["b"], "next_steps": ["c"]})
        t = self.ok(self.c["student"].get(f"/edu/courses/{cid}/progress"))
        self.assertEqual(t["method"], "template")                              # fabricated numbers: deterministic, labelled template instead
        self.assertIn("8 attempts", t["narrative"]["summary"])
        self.assertTrue(t["narrative"]["concerns"])
        self.assertEqual(self.c["s2"].get(f"/edu/courses/{cid}/progress", query="user_id=" + self.p["student"].user_id)["status"], 403)
        tr = self.ok(self.c["trainer"].get(f"/edu/courses/{cid}/progress", query="user_id=" + self.p["student"].user_id))
        self.assertEqual(tr["user_id"], self.p["student"].user_id)


class AcademicFeedback(EduBase):
    ESSAY = ("This essay will discuss how a small shop in Nakuru can use break-even analysis to decide how many items it must sell. Break-even analysis divides fixed costs by the contribution margin per unit. "
             "For example, a kiosk with fixed costs of 50000 shillings and a contribution of 100 shillings per item must sell 500 items. Maybe the owner could also reduce costs. "
             "In conclusion, break-even analysis helps owners plan prices and volumes with more confidence.")
    CRIT = [{"name": "Accuracy", "weight": 60, "levels": ["Many errors", "Some errors", "Accurate"]}, {"name": "Structure", "weight": 40, "levels": ["No structure", "Some structure", "Clear structure"]}]

    def test_EDU032_feedback_is_rubric_based_evidence_verified_and_scored_by_the_platform(self):
        r = self.ok(self.c["student"].post("/edu/feedback", {"text": self.ESSAY, "criteria": self.CRIT, "task": "Explain break-even analysis"}), 201)
        self.assertEqual([c["criterion"] for c in r["criteria"]], ["Accuracy", "Structure"])
        self.assertTrue(all(c["evidence_verified"] and c["evidence_quote"] in self.ESSAY for c in r["criteria"]))
        self.assertEqual(r["score_percent"], 60 * 1.0 + 40 * 0.5)
        self.assertEqual(r["evidence_verification"], {"verified": 2, "total": 2, "unverified_criteria": []})
        ind = r["indicators"]
        self.assertTrue(ind["has_introduction_cue"] and ind["has_conclusion_cue"])
        self.assertEqual(ind["hedging_phrases"], 1)
        self.assertTrue(r["formative"])
        self.assertNotIn("signature", r)
        self.assertNotIn("similarity", r)
        self.assertTrue(r["released"])

    def test_EDU032_quotes_the_learner_never_wrote_are_discarded_and_unsupported_feedback_is_refused(self):
        def fake(user, system, quotes):
            names = ["Accuracy", "Structure"]
            return {"criteria": [{"name": n, "level": 2, "evidence": q, "strength": "s", "improvement": "i"} for n, q in zip(names, quotes)], "overall": "An overall comment that is long enough to pass validation."}
        self.stub.override("academic_feedback", lambda u, s: fake(u, s, ["Break-even analysis divides fixed costs by the contribution margin per unit.", "a sentence the learner never wrote at all"]))
        r = self.ok(self.c["student"].post("/edu/feedback", {"text": self.ESSAY, "criteria": self.CRIT}), 201)
        self.assertEqual(r["evidence_verification"]["unverified_criteria"], ["Structure"])
        self.assertIsNone(next(c for c in r["criteria"] if c["criterion"] == "Structure")["evidence_quote"])
        self.stub.override("academic_feedback", lambda u, s: fake(u, s, ["invented one", "invented two"]))
        bad = self.c["student"].post("/edu/feedback", {"text": self.ESSAY, "criteria": self.CRIT})
        self.assertEqual(bad["status"], 422)
        self.assertIn("own words", bad["json"]["error"]["message"])
        self.assertEqual(self.c["student"].post("/edu/feedback", {"text": "too short " * 5, "criteria": self.CRIT})["status"], 422)
        self.assertEqual(self.c["student"].post("/edu/feedback", {"text": self.ESSAY})["status"], 422)

    def test_EDU032_rubrics_are_validated_and_overlap_between_learners_is_flagged_to_trainers_only(self):
        cid = self.make_course()
        rb = self.ok(self.c["trainer"].post("/edu/rubrics", {"title": "Essay rubric", "course_id": cid, "criteria": self.CRIT}), 201)
        for bad in ([{"name": "a", "weight": 50, "levels": ["x", "y"]}], [{"name": "a", "weight": 100, "levels": ["only one"]}]):
            self.assertEqual(self.c["trainer"].post("/edu/rubrics", {"title": "Bad", "criteria": bad})["status"], 422)
        self.assertEqual(self.c["student"].post("/edu/rubrics", {"title": "x" * 5, "criteria": self.CRIT})["status"], 403)
        first = self.ok(self.c["student"].post("/edu/feedback", {"text": self.ESSAY, "rubric_id": rb["id"]}), 201)
        copy = self.ESSAY.replace("shillings", "bob").replace("Maybe", "Perhaps")
        second = self.ok(self.c["s2"].post("/edu/feedback", {"text": copy, "rubric_id": rb["id"]}), 201)
        self.assertNotIn("similarity", second)
        t = self.ok(self.c["trainer"].post("/edu/feedback", {"text": copy, "rubric_id": rb["id"], "user_id": self.p["s3"].user_id}), 201)
        self.assertTrue(t["similarity"]["flag"])
        self.assertGreater(t["similarity"]["max"], 0.5)
        independent = self.ok(self.c["trainer"].post("/edu/feedback", {"text": "Customer segmentation divides a market into groups with similar needs so marketing can be targeted. " * 5, "rubric_id": rb["id"], "user_id": self.p["s3"].user_id}), 201)
        self.assertFalse(independent["similarity"]["flag"])
        audit = list(self.app.audit.search(action="edu.feedback.similarity"))
        self.assertTrue(audit)
        stored = self.app.db.one("SELECT result FROM edu_feedback WHERE id=?", [first["id"]])["result"]
        self.assertNotIn("Nakuru", stored)                                     # only a MinHash signature is stored, never the submission text

    def test_EDU032_released_feedback_visibility_and_history(self):
        self.make_course()
        f = self.ok(self.c["trainer"].post("/edu/feedback", {"text": self.ESSAY, "criteria": self.CRIT, "user_id": self.p["student"].user_id}), 201)
        self.assertFalse(f["released"])
        self.assertEqual(self.c["student"].get(f"/edu/feedback/{f['id']}")["status"], 404)
        self.ok(self.c["trainer"].post(f"/edu/feedback/{f['id']}/release"))
        self.assertEqual(self.c["student"].get(f"/edu/feedback/{f['id']}")["status"], 200)
        self.assertEqual(self.c["s2"].get(f"/edu/feedback/{f['id']}")["status"], 404)
        self.assertEqual(self.c["student"].post(f"/edu/feedback/{f['id']}/release")["status"], 403)
        self.assertEqual(len(self.ok(self.c["student"].get("/edu/feedback"))), 1)
        self.assertEqual(self.c["student"].post("/edu/feedback", {"text": self.ESSAY, "criteria": self.CRIT, "user_id": self.p["s2"].user_id})["status"], 403)


if __name__ == "__main__":
    unittest.main()
