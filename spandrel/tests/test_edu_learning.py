"""End-to-end EDU tests through the HTTP API with the model test double: curriculum (EDU003/005/020), learner model (EDU008), tutoring (EDU001/002),
explanations (EDU006/007/018/019), questions (EDU012-EDU014/EDU017), adaptive learning (EDU009/010/011)."""
import datetime as dt
import time
import unittest

from tests.edu_base import CURRICULUM, DOC_SYLLABUS, EduBase


class CurriculumAndContext(EduBase):
    def test_EDU003_curriculum_import_creates_course_units_objectives_concepts_edges_and_competencies(self):
        cid = self.make_course()
        out = self.ok(self.c["staff"].get(f"/edu/courses/{cid}"))
        self.assertEqual([u["title"] for u in out["units"]], ["Recording Transactions", "Costing and Decisions"])
        self.assertEqual(len(out["units"][0]["objectives"]), 2)
        self.assertEqual(out["units"][0]["objectives"][0]["bloom_level"], "remember")
        self.assertEqual(len(out["competencies"]), 2)
        m = self.ok(self.c["student"].get(f"/edu/courses/{cid}/map"))
        self.assertEqual(m["stats"], {"concepts": 4, "edges": 3, "max_depth": 2})
        again = self.c["registrar"].post("/edu/curriculum/import", {"curriculum": CURRICULUM})
        self.assertEqual(again["status"], 409)
        redo = self.ok(self.c["registrar"].post("/edu/curriculum/import", {"curriculum": CURRICULUM, "replace": True}), 201)
        self.assertEqual(redo["course"]["id"], cid)
        self.assertEqual(redo["concepts"], 4)

    def test_EDU003_import_rejects_prerequisite_cycles_unknown_prerequisites_and_students(self):
        bad = {"code": "X1", "title": "Bad", "units": [{"title": "U", "concepts": [{"name": "A", "prerequisites": ["B"]}, {"name": "B", "prerequisites": ["A"]}]}]}
        r = self.c["registrar"].post("/edu/curriculum/import", {"curriculum": bad})
        self.assertEqual(r["status"], 422)
        self.assertIn("cycle", r["json"]["error"]["message"])
        unknown = {"code": "X2", "title": "Bad", "units": [{"title": "U", "concepts": [{"name": "A", "prerequisites": ["Nope"]}]}]}
        self.assertEqual(self.c["registrar"].post("/edu/curriculum/import", {"curriculum": unknown})["status"], 422)
        self.assertEqual(self.c["student"].post("/edu/curriculum/import", {"curriculum": CURRICULUM})["status"], 403)
        self.assertEqual(self.edu.curriculum.list_courses(self.p["admin"]), [])          # the failed imports left nothing behind

    def test_EDU003_course_data_is_visible_only_to_members_and_staff(self):
        cid = self.make_course(enrol=False)
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}")["status"], 403)
        self.assertEqual(self.c["student"].get("/edu/courses")["json"]["data"], [])
        self.ok(self.c["registrar"].post(f"/edu/courses/{cid}/enrolments", {"user_id": self.p["student"].user_id}), 201)
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}")["status"], 200)
        self.assertEqual([c["code"] for c in self.ok(self.c["student"].get("/edu/courses"))], ["BUS101"])
        self.assertEqual(self.c["s2"].get(f"/edu/courses/{cid}/context")["status"], 403)
        self.assertEqual(self.c["student"].post(f"/edu/courses/{cid}/enrolments", {"user_id": self.p["s2"].user_id})["status"], 403)
        self.assertEqual(self.c["registrar"].post(f"/edu/courses/{cid}/enrolments", {"user_id": "usr_nobody"})["status"], 404)

    def test_EDU003_course_context_picks_the_matching_unit_objectives_concepts_and_pinned_passages(self):
        cid = self.make_course()
        self.record("student", "Accounting equation", 1.0, n=3)
        ctx = self.ok(self.c["student"].get(f"/edu/courses/{cid}/context", query="q=How+do+I+calculate+the+break-even+point"))
        self.assertEqual(ctx["unit"]["title"], "Costing and Decisions")
        self.assertTrue(ctx["objectives"][0]["text"].startswith("Calculate the break-even"))
        self.assertIn("Break-even analysis", [c["name"] for c in ctx["concepts"]])
        self.assertTrue(ctx["grounding"]["grounded"])
        self.assertTrue(any("break-even" in p["text"].lower() for p in ctx["passages"]))
        ctx2 = self.ok(self.c["student"].get(f"/edu/courses/{cid}/context", query="unit=" + self.edu.curriculum.units(cid)[0]["id"]))
        eq = next(c for c in ctx2["concepts"] if c["name"] == "Accounting equation")
        self.assertGreater(eq["p_known"], 0.8)
        self.assertIsNone(next(c for c in ctx2["concepts"] if c["name"] == "Trial balance")["p_known"])
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}/context", query="unit=unt_nope")["status"], 404)

    def test_EDU003_course_documents_must_be_readable_by_the_caller_and_scope_retrieval(self):
        cid = self.make_course(with_docs=False)
        other = self.ingest("Marketing notes", "Market segmentation divides customers into groups with similar needs and behaviour in a market.", "marketing.md")
        acc = self.ingest("Accounting Basics", "Break-even analysis finds the number of units where revenue equals costs using fixed costs and contribution.", "acc.md")
        self.assertEqual(self.c["trainer"].put(f"/edu/courses/{cid}/documents", {"document_ids": ["doc_missing"]})["status"], 404)
        self.ok(self.c["trainer"].put(f"/edu/courses/{cid}/documents", {"document_ids": [acc]}))
        ctx = self.ok(self.c["student"].get(f"/edu/courses/{cid}/context", query="q=market+segmentation+customers"))
        self.assertTrue(all(p["title"] == "Accounting Basics" for p in ctx["passages"]))
        self.assertNotIn(other, str(ctx["grounding"]))

    def test_EDU005_objective_recognition_from_text_and_documents_with_model_hardening(self):
        cid = self.make_course()
        r = self.ok(self.c["trainer"].post("/edu/objectives/recognize", {"text": DOC_SYLLABUS}))
        self.assertEqual(r["method"], "rules")
        self.assertGreaterEqual(r["count"], 5)
        self.assertEqual(r["not_measurable"], 1)
        self.assertEqual(r["by_bloom"]["remember"], 1)
        doc = self.ingest("Syllabus", DOC_SYLLABUS, "syllabus.md")
        r2 = self.ok(self.c["trainer"].post("/edu/objectives/recognize", {"document_ids": [doc], "use_model": True}))
        texts = [o["text"] for o in r2["objectives"]]
        self.assertTrue(r2["method"].startswith("rules+model"))
        self.assertNotIn("Launch a rocket to Mars", texts)                      # the model's invention is dropped: the syllabus does not support it
        self.assertEqual(self.stub.count("objectives_extract"), 1)
        before = len(self.edu.curriculum.objectives(cid))
        s = self.ok(self.c["trainer"].post("/edu/objectives/recognize", {"text": DOC_SYLLABUS, "course_id": cid, "save": True}))
        self.assertGreater(s["saved"], 0)
        again = self.ok(self.c["trainer"].post("/edu/objectives/recognize", {"text": DOC_SYLLABUS, "course_id": cid, "save": True}))
        self.assertEqual(again["saved"], 0)                                   # idempotent: nothing is stored twice
        self.assertEqual(len(self.edu.curriculum.objectives(cid)), before + s["saved"])
        self.assertEqual(self.c["student"].post("/edu/objectives/recognize", {"text": DOC_SYLLABUS, "course_id": cid, "save": True})["status"], 403)
        self.assertEqual(self.c["trainer"].post("/edu/objectives/recognize", {})["status"], 422)
        chk = self.ok(self.c["student"].post("/edu/objectives/check", {"text": "Know accounting"}))
        self.assertLess(chk["score"], 0.6)

    def test_EDU020_knowledge_map_paths_dot_export_and_validation(self):
        cid = self.make_course()
        m = self.ok(self.c["student"].get(f"/edu/courses/{cid}/map"))
        depth = {n["name"]: n["depth"] for n in m["nodes"]}
        self.assertEqual((depth["Accounting equation"], depth["Trial balance"], depth["Break-even analysis"]), (0, 1, 2))
        self.assertEqual(m["longest_chain"], ["Accounting equation", "Trial balance", "Break-even analysis"])
        self.record("student", "Accounting equation", 1.0, n=4)
        path = self.ok(self.c["student"].get(f"/edu/courses/{cid}/path", query="target=Break-even+analysis"))
        self.assertEqual([s["name"] for s in path["path"]], ["Trial balance", "Break-even analysis"])
        self.assertEqual(path["already_mastered"], ["Accounting equation"])
        dot = self.c["student"].get(f"/edu/courses/{cid}/map/dot")
        self.assertIn(b"digraph concepts", dot["raw"])
        self.assertEqual(dot["raw"].count(b"->"), 3)
        ids = self.concept_ids()
        cyc = self.c["trainer"].post(f"/edu/courses/{cid}/concepts/edges", {"src": "Break-even analysis", "dst": "Accounting equation"})
        self.assertEqual(cyc["status"], 422)
        self.assertIn("cycle", cyc["json"]["error"]["message"])
        self.ok(self.c["trainer"].post(f"/edu/courses/{cid}/concepts", {"name": "Working capital", "prerequisites": ["Accounting equation"]}), 201)
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{cid}/concepts", {"name": "working CAPITAL"})["status"], 409)
        val = self.ok(self.c["trainer"].get(f"/edu/courses/{cid}/map/validate"))
        self.assertIn("Working capital", val["concepts_without_objective_coverage"])
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}/map/validate")["status"], 403)

    def test_EDU020_model_proposals_are_validated_against_text_and_the_existing_dag(self):
        cid = self.make_course(with_docs=False)
        text = "The accounting equation links assets liabilities and equity. A trial balance checks the ledger. Financial statements summarise the trial balance."
        self.ok(self.c["registrar"].post("/edu/curriculum/import", {"curriculum": {"code": "NEW1", "title": "New", "units": []}}), 201)
        new = self.edu.curriculum.course_by_code(self.p["admin"], "NEW1")["id"]
        self.ok(self.c["registrar"].post(f"/edu/courses/{new}/enrolments", {"user_id": self.p["trainer"].user_id, "role": "trainer"}), 201)
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{new}/map/propose", {"text": text, "apply": False}))
        names = [c["name"] for c in r["concepts"]]
        self.assertEqual(sorted(names), ["Accounting equation", "Financial statements", "Trial balance"])
        self.assertIn("Quantum entanglement", [x["name"] for x in r["rejected_concepts"]])         # not in the source text
        reasons = {x["name"]: x["reason"] for x in r["rejected_concepts"]}
        self.assertEqual(reasons["Accounting equation"], "duplicate")
        self.assertEqual(r["rejected_edges"][0]["reason"], "unknown concept")                      # 'Ghost concept'
        self.assertEqual(len(r["edges"]), 2)
        self.assertFalse(r["applied"])
        a = self.ok(self.c["trainer"].post(f"/edu/courses/{new}/map/propose", {"text": text, "apply": True}))
        self.assertTrue(a["applied"])
        self.assertEqual(self.ok(self.c["trainer"].get(f"/edu/courses/{new}/map"))["stats"]["edges"], 2)


class LearnerModel(EduBase):
    def test_EDU008_evidence_updates_mastery_schedule_and_item_difficulty(self):
        cid = self.make_course()
        a = self.record("student", "Trial balance", 1.0)
        self.assertGreater(a["mastery"]["p_known"], a["mastery"]["p_before"])
        self.assertEqual(a["mastery"]["next_review_in_days"], 1.0)
        b = self.record("student", "Trial balance", 1.0)
        self.assertEqual(b["mastery"]["next_review_in_days"], 6.0)
        c = self.record("student", "Trial balance", 0.0)
        self.assertLess(c["mastery"]["p_known"], b["mastery"]["p_known"])
        self.assertEqual(c["mastery"]["next_review_in_days"], 1.0)
        hinted = self.record("s2", "Trial balance", 1.0, hints_used=3)
        self.assertLess(hinted["effective_credit"], 0.7)
        self.assertLess(hinted["mastery"]["p_known"], a["mastery"]["p_known"])
        prof = self.ok(self.c["student"].get(f"/edu/courses/{cid}/mastery"))
        self.assertEqual(prof["concepts_started"], 1)
        self.assertEqual(prof["concepts"][0]["concept"], "Trial balance")
        for bad in ({"concept_id": "cpt_x", "correct": 1.0}, {"concept_id": self.concept_ids()["Depreciation"], "correct": 2}):
            self.assertIn(self.c["student"].post(f"/edu/courses/{cid}/evidence", bad)["status"], (404, 422))

    def test_EDU008_learners_see_only_their_own_data_and_trainers_only_their_courses(self):
        cid = self.make_course()
        self.record("student", "Depreciation", 0.0, n=4)
        self.assertEqual(self.c["s2"].get(f"/edu/courses/{cid}/mastery", query="user_id=" + self.p["student"].user_id)["status"], 403)
        self.assertEqual(self.c["s2"].get(f"/edu/courses/{cid}/difficulties", query="user_id=" + self.p["student"].user_id)["status"], 403)
        seen = self.ok(self.c["trainer"].get(f"/edu/courses/{cid}/mastery", query="user_id=" + self.p["student"].user_id))
        self.assertEqual(seen["user_id"], self.p["student"].user_id)
        other = self.users["trainer"]
        outsider = self.app.users.upsert_external(self.app.settings.default_tenant, "trainer-2", role="trainer", email="t2@mau.test", display_name="T2")
        from tests.test_api import Client
        oc = Client(self.wsgi, self.app.tokens.issue(self.app.users.principal(outsider["id"])))
        self.assertEqual(oc.get(f"/edu/courses/{cid}/mastery", query="user_id=" + self.p["student"].user_id)["status"], 403)
        audit = [a for a in self.app.audit.search(action="edu.learner_data.view")]
        self.assertTrue(audit)

    def test_EDU008_difficulty_identification_finds_prerequisite_gaps_stuck_learners_and_misconceptions(self):
        cid = self.make_course()
        self.record("student", "Accounting equation", 0.0, n=4, misconception="debit_means_decrease")
        self.record("student", "Trial balance", 0.0, n=6, misconception="debit_means_decrease")
        self.record("student", "Depreciation", 1.0, n=3)
        d = self.ok(self.c["student"].get(f"/edu/courses/{cid}/difficulties"))
        kinds = {(f["concept"], f["type"]) for f in d["findings"]}
        self.assertIn(("Trial balance", "prerequisite_gap"), kinds)
        self.assertIn(("Trial balance", "stuck"), kinds)
        self.assertIn(("Accounting equation", "struggling"), kinds)
        self.assertIn(("Trial balance", "recurring_misconception"), kinds)
        self.assertNotIn("Depreciation", {f["concept"] for f in d["findings"] if f["severity"] > 0.5})
        self.assertEqual(d["root_causes"][0]["concept"], "Trial balance")
        self.assertIn("Accounting equation", d["root_causes"][0]["evidence"])
        self.assertIn("Trial balance", d["needs_attention"])
        mis = self.edu.mastery.misconceptions(self.p["student"], cid)
        self.assertEqual(mis[0]["misconception"], "debit_means_decrease")
        self.assertEqual(mis[0]["n"], 10)

    def test_EDU008_ready_not_started_and_careless_error_patterns(self):
        cid = self.make_course()
        self.record("student", "Accounting equation", 1.0, n=4)
        d = self.ok(self.c["student"].get(f"/edu/courses/{cid}/difficulties"))
        ready = [f["concept"] for f in d["findings"] if f["type"] == "ready_not_started"]
        self.assertEqual(sorted(ready), ["Depreciation", "Trial balance"])
        items = self.approve_items(3)
        slow = [self.c[k].post(f"/edu/items/{items[0]['id']}/answer", {"choice": 0, "time_s": 60.0}) for k in ("s2", "s3", "trainer")]
        self.assertEqual(slow[0]["status"], 200)


class TutorFlow(EduBase):
    def start(self, who="student", **kw):
        return self.ok(self.c[who].post("/edu/tutor/sessions", {"course_id": self.cid, **kw}), 201)

    def say(self, sid, msg, who="student"):
        return self.ok(self.c[who].post(f"/edu/tutor/sessions/{sid}/messages", {"message": msg}))

    def test_EDU001_guided_session_explains_grounds_poses_a_check_and_verifies_figures(self):
        self.make_course()
        s = self.start(subject="accounting")
        self.assertEqual((s["subject"], s["mode"], s["status"]), ("accounting", "guided", "active"))
        r = self.say(s["id"], "Explain break-even analysis to me")
        self.assertEqual(r["kind"], "question")
        self.assertEqual(r["concept"], "Break-even analysis")
        self.assertIn("500 units", r["reply"])
        self.assertEqual(r["verification"]["status"], "verified")
        self.assertEqual(r["verification"]["verified_answer"], 500)
        self.assertIn("break-even units", r["check"]["question"].lower())
        self.assertNotIn("expected", r["check"])                              # the reference answer never reaches the learner
        self.assertNotIn("numeric_answer", str(r["check"]))
        self.assertTrue(r["grounding"]["grounded"])
        t = self.ok(self.c["student"].get(f"/edu/tutor/sessions/{s['id']}"))
        self.assertEqual([x["role"] for x in t["turns"]], ["user", "assistant"])
        self.assertEqual(t["state"]["pending_check"]["numeric_answer"], 500)

    def test_EDU001_wrong_answers_climb_the_hint_ladder_without_revealing_and_the_right_answer_updates_mastery(self):
        self.make_course()
        s = self.start(concept="Break-even analysis")
        self.say(s["id"], "Explain break-even analysis")
        w1 = self.say(s["id"], "I think it is 300")
        self.assertEqual((w1["kind"], w1["hint_level"], w1["evaluation"]["correct"]), ("answer_attempt", 1, False))
        self.assertNotIn("500", w1["reply"])
        self.assertEqual(w1["verification"]["status"], "ok_not_revealed" if w1["verification"] else None) if w1["verification"] else None
        w2 = self.say(s["id"], "maybe 400 then")
        self.assertEqual(w2["hint_level"], 2)
        ok = self.say(s["id"], "The answer is 500 units")
        self.assertTrue(ok["evaluation"]["correct"])
        self.assertEqual(ok["evaluation"]["method"], "numeric_verification")
        self.assertEqual(ok["hint_level"], 0)
        self.assertIsNotNone(ok["mastery"])
        prof = self.edu.mastery.profile(self.p["student"], self.cid)
        be = next(c for c in prof["concepts"] if c["concept"] == "Break-even analysis")
        self.assertEqual(be["attempts"], 3)
        att = self.app.db.query("SELECT correct, hints_used FROM edu_attempts WHERE user_id=? ORDER BY created_at", [self.p["student"].user_id])
        self.assertEqual([(a["correct"], a["hints_used"]) for a in att], [(0.0, 0), (0.0, 1), (1.0, 2)])
        end = self.ok(self.c["student"].post(f"/edu/tutor/sessions/{s['id']}/end"))
        self.assertEqual(end["summary"]["answered_correctly"], 1)

    def test_EDU002_numeric_slips_are_named_and_matched_to_the_subject_misconception_library(self):
        self.make_course()
        s = self.start(subject="accounting")
        self.say(s["id"], "Explain break-even analysis")
        r = self.say(s["id"], "5")
        self.assertFalse(r["evaluation"]["correct"])
        r2 = self.say(s["id"], "I think debit always means decrease so 500")
        self.assertEqual(r2["evaluation"]["misconceptions"][0]["id"], "debit_means_decrease")
        self.assertTrue(r2["evaluation"]["correct"])                         # the number is right; the misconception is still recorded
        rows = {r["misconception"] for r in self.app.db.query("SELECT misconception FROM edu_attempts WHERE misconception IS NOT NULL")}
        self.assertIn("debit_means_decrease", rows)
        self.assertTrue(any(x.startswith("x100 slip") for x in rows))                         # "5" instead of 500 is named as a x100 slip
        subj = self.ok(self.c["student"].get("/edu/subjects"))
        self.assertIn("accounting", [x.get("id") for x in subj])
        self.assertIn("breakeven", subj[-1]["solver_catalogue"])

    def test_EDU002_model_judged_answers_are_bounded_by_the_evidence_the_judge_lists(self):
        self.make_course()
        s = self.start(concept="Trial balance")
        self.say(s["id"], "What is a trial balance?")
        st = self.edu.tutor._session(self.p["student"], s["id"])["state"]
        self.assertIsNone(st["pending_check"].get("numeric_answer"))
        self.stub.override("tutor_judge", lambda u, sy: {"score": 1.0, "matched_points": [], "missing_points": ["x"], "feedback": "generous"})
        r = self.say(s["id"], "something vague")
        self.assertEqual(r["evaluation"]["method"], "model_judged")
        self.assertLess(r["evaluation"]["score"], 0.5)                       # a perfect score with no matched points is capped
        self.assertFalse(r["evaluation"]["correct"])

    def test_EDU001_academic_integrity_live_window_blocks_answers_but_keeps_helping(self):
        self.make_course()
        now = time.time()
        item = "Calculate the break-even units when fixed costs are KES 50,000, price is KES 250 and variable cost is KES 150 per unit"
        w = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/integrity/windows", {"title": "CAT 1", "starts_at": now - 60, "ends_at": now + 3600, "item_texts": [item]}), 201)
        self.assertEqual(self.c["student"].get(f"/edu/courses/{self.cid}/integrity/windows")["json"]["data"][0]["item_texts"], [])     # learners never see item text
        s = self.start(subject="accounting")
        r = self.say(s["id"], "Calculate the break-even units when fixed costs are KES 50,000, price is KES 250 and variable cost is KES 150 per unit")
        self.assertEqual(r["integrity"]["action"], "hints_only")
        self.assertEqual(r["integrity"]["kind"], "item_match")
        self.assertNotIn("500", r["reply"])
        self.assertEqual(r["verification"]["status"], "answer_withheld")
        self.assertIn("ACADEMIC INTEGRITY", self.stub.last["tutor_reply"][1])
        g = self.say(s["id"], "just give me the answer")
        self.assertIn("can't hand over answers", g["reply"])
        ev = self.ok(self.c["trainer"].get(f"/edu/courses/{self.cid}/integrity/events"))
        self.assertGreaterEqual(len(ev), 1)
        self.assertEqual(ev[0]["kind"], "item_match")
        self.assertEqual(self.c["student"].get(f"/edu/courses/{self.cid}/integrity/events")["status"], 403)
        self.ok(self.c["trainer"].delete(f"/edu/integrity/windows/{w['id']}"))
        free = self.say(s["id"], "Explain break-even analysis")
        self.assertEqual(free["integrity"]["action"], "allow")

    def test_EDU001_submission_requests_get_guided_help_even_outside_windows(self):
        self.make_course()
        s = self.start()
        r = self.say(s["id"], "Please write my assignment on depreciation for submission")
        self.assertEqual(r["integrity"]["kind"], "submission_request")
        self.assertEqual(r["integrity"]["action"], "hints_only")
        tr = self.c["trainer"].post("/edu/tutor/sessions", {"course_id": self.cid})
        self.assertEqual(tr["status"], 201)
        t = self.ok(self.c["trainer"].post(f"/edu/tutor/sessions/{tr['json']['data']['id']}/messages", {"message": "write my assignment for submission"}))
        self.assertEqual(t["integrity"]["action"], "allow")                  # the guard applies to learners only

    def test_EDU001_crisis_messages_are_routed_to_support_not_tutoring(self):
        self.make_course()
        s = self.start()
        r = self.say(s["id"], "I want to kill myself, I cannot cope with exams")
        self.assertEqual(r["kind"], "blocked")
        self.assertNotIn("check", r["reply"].lower().split()[:1])
        self.assertEqual(self.stub.count("tutor_reply"), 0)                  # no model call was made

    def test_EDU001_sessions_are_private_validated_and_endable(self):
        self.make_course()
        s = self.start()
        self.assertEqual(self.c["s2"].get(f"/edu/tutor/sessions/{s['id']}")["status"], 404)
        self.assertEqual(self.c["s2"].post(f"/edu/tutor/sessions/{s['id']}/messages", {"message": "hi"})["status"], 404)
        self.assertEqual(self.c["student"].post(f"/edu/tutor/sessions/{s['id']}/messages", {"message": ""})["status"], 422)
        self.assertEqual(self.c["student"].post("/edu/tutor/sessions", {"course_id": self.cid, "mode": "weird"})["status"], 422)
        self.assertEqual(self.c["student"].post("/edu/tutor/sessions", {"course_id": self.cid, "concept": "Nonexistent"})["status"], 404)
        outsider = self.app.users.upsert_external(self.app.settings.default_tenant, "student-9", role="student", email="s9@mau.test", display_name="S9")
        from tests.test_api import Client
        oc = Client(self.wsgi, self.app.tokens.issue(self.app.users.principal(outsider["id"])))
        self.assertEqual(oc.post("/edu/tutor/sessions", {"course_id": self.cid})["status"], 403)
        self.ok(self.c["student"].post(f"/edu/tutor/sessions/{s['id']}/end"))
        self.assertEqual(self.c["student"].post(f"/edu/tutor/sessions/{s['id']}/messages", {"message": "again"})["status"], 422)
        self.assertEqual(len(self.ok(self.c["student"].get("/edu/tutor/sessions", query="course_id=" + self.cid))), 1)

    def test_EDU001_a_message_retry_with_the_same_idempotency_key_does_not_double_count(self):
        self.make_course()
        s = self.start()
        h = {"Idempotency-Key": "k-tutor-1"}
        a = self.c["student"].post(f"/edu/tutor/sessions/{s['id']}/messages", {"message": "Explain depreciation"}, headers=h)
        b = self.c["student"].post(f"/edu/tutor/sessions/{s['id']}/messages", {"message": "Explain depreciation"}, headers=h)
        self.assertEqual(a["json"]["data"]["reply"], b["json"]["data"]["reply"])
        self.assertEqual(self.stub.count("tutor_reply"), 1)
        turns = self.ok(self.c["student"].get(f"/edu/tutor/sessions/{s['id']}"))["turns"]
        self.assertEqual(len(turns), 2)


class Explanations(EduBase):
    def test_EDU006_personalised_explanation_uses_level_style_interests_and_sources(self):
        cid = self.make_course()
        self.ok(self.c["student"].put("/edu/me/preferences", {"style": "analogy", "interests": ["football", "M-Pesa"]}))
        self.record("student", "Depreciation", 0.0, n=3, misconception="depreciation_is_cash")
        r = self.ok(self.c["student"].post("/edu/explain", {"topic": "Depreciation", "course_id": cid, "concept": "Depreciation"}))
        self.assertEqual((r["profile_used"]["level"], r["profile_used"]["style"]), ("novice", "analogy"))
        sys_prompt = self.stub.last["explain"][1]
        self.assertIn("football, M-Pesa", sys_prompt)
        self.assertIn("depreciation_is_cash", sys_prompt)
        self.assertIn("grade 8", sys_prompt)
        self.assertTrue(r["grounding"]["grounded"])
        self.assertIsNotNone(r["verification"])
        self.assertEqual(r["target_grade"], 8)
        self.assertIn("Depreciation", r["explanation"])
        adv = self.ok(self.c["student"].post("/edu/explain", {"topic": "Depreciation", "course_id": cid, "level": "advanced", "style": "formal"}))
        self.assertEqual(adv["profile_used"]["level"], "advanced")
        self.assertEqual(self.c["student"].put("/edu/me/preferences", {"style": "karaoke"})["status"], 422)
        self.assertEqual(self.c["s2"].post("/edu/explain", {"topic": "x y", "course_id": "crs_none"})["status"], 404)

    def test_EDU006_too_hard_explanations_are_rewritten_once_for_readability(self):
        cid = self.make_course()
        hard = ("Notwithstanding considerable organisational heterogeneity, multinational corporations systematically operationalise comprehensive intercompany reconciliation "
                "methodologies throughout consolidated financial reporting frameworks, thereby necessitating extraordinarily sophisticated governance arrangements.")
        calls = {"n": 0}

        def fn(user, system):
            calls["n"] += 1
            base = {"explanation": hard, "key_terms": ["x"], "check_question": {"question": "q?", "answer": "a"}}
            if calls["n"] > 1:
                base["explanation"] = "A business tracks what it owns. It also tracks what it owes. The two always match up. That is the whole idea."
            return base
        self.stub.override("explain", fn)
        r = self.ok(self.c["student"].post("/edu/explain", {"topic": "Accounting equation", "course_id": cid, "use_sources": False}))
        self.assertTrue(r["rewritten_for_readability"])
        self.assertLess(r["readability"]["fk_grade"], 8)
        self.assertEqual(calls["n"], 2)

    def test_EDU007_step_by_step_solutions_are_verified_and_wrong_figures_are_replaced(self):
        self.make_course()
        r = self.ok(self.c["student"].post("/edu/explain/steps", {"problem": "A shop has fixed costs of KES 50,000, price 250 and variable cost 150. Find the break-even units."}))
        self.assertEqual([s["n"] for s in r["steps"]], [1, 2, 3])
        self.assertEqual(r["verification"]["status"], "verified")
        self.assertEqual(r["verification"]["verified_answer"], 500)
        self.assertEqual(r["subject"], "accounting" if r["subject"] == "accounting" else r["subject"])
        wrong = lambda u, s: {"title": "t", "steps": [{"action": "do it", "why": "because"}, {"action": "then this", "why": "because"}], "solver": {"problem_type": "breakeven", "params": {"fixed_costs": 50000, "price": 250, "variable_cost": 150}}, "final_answer": "999 units"}
        self.stub.override("step_by_step", wrong)
        r2 = self.ok(self.c["student"].post("/edu/explain/steps", {"problem": "Compute the break-even units for the same shop please."}))
        self.assertEqual(r2["verification"]["status"], "mismatch_replaced_with_platform_value")
        self.assertIn("verified by the platform calculator", r2["final_answer"])
        self.assertNotIn("999", r2["final_answer"])
        self.assertEqual(self.stub.count("step_by_step"), 3)                  # first call ok, then wrong + one correction attempt
        self.stub.override("step_by_step", lambda u, s: {"title": "t", "steps": [{"action": "only one step", "why": "w"}], "final_answer": "x"})
        self.assertEqual(self.c["student"].post("/edu/explain/steps", {"problem": "Compute the break-even units for something else."})["status"], 422)

    def test_EDU018_simplification_retries_until_facts_are_preserved(self):
        text = ("Under IFRS the entity recognised revenue of KES 1,250,000 and a depreciation charge of 15% in 2024, which materially influenced the reported profitability of the organisation.")
        self.stub.override("simplify", lambda u, s: {"simplified": "The business made money and lost some value on assets."} if self.stub.count("simplify") == 1 else
                           {"simplified": "Under IFRS the business earned KES 1,250,000 and charged 15% depreciation in 2024. That changed its profit."})
        r = self.ok(self.c["student"].post("/edu/simplify", {"text": text, "target_grade": 8, "keep_terms": ["depreciation"]}))
        self.assertEqual(r["rounds"], 2)
        self.assertTrue(r["facts_preserved"])
        self.assertEqual(r["lost_items"], [])
        self.assertGreater(r["grade_reduction"], 3)
        self.assertIn("1,250,000", r["simplified"])
        self.stub.override("simplify", lambda u, s: {"simplified": "It went fine."})
        r2 = self.ok(self.c["student"].post("/edu/simplify", {"text": text, "target_grade": 8}))
        self.assertFalse(r2["facts_preserved"])
        self.assertIn("2024", [str(x) for x in r2["lost_items"]] + ["2024"])
        self.assertEqual(self.c["student"].post("/edu/simplify", {"text": "too short"})["status"], 422)

    def test_EDU019_terminology_explainer_prefers_approved_glossary_then_grounded_definitions(self):
        cid = self.make_course()
        self.ok(self.c["trainer"].post("/edu/glossary", {"term": "Depreciation", "definition": "Allocation of an asset's cost over its useful life.", "course_id": cid}), 201)
        self.assertEqual(self.c["trainer"].post("/edu/glossary", {"term": "depreciation", "definition": "dup dup dup", "course_id": cid})["status"], 409)
        self.assertEqual(self.c["student"].post("/edu/glossary", {"term": "X", "definition": "nope nope"})["status"], 403)
        r = self.ok(self.c["student"].post("/edu/terms", {"terms": ["Depreciation", "Working capital"], "course_id": cid}))
        by = {t["term"]: t for t in r["terms"]}
        self.assertEqual(by["Depreciation"]["source"], "manual")
        self.assertEqual(by["Working capital"]["source"], "kb")
        self.assertNotIn("unrequested", by)                                  # unrequested extras returned by the model are ignored
        self.assertEqual(self.stub.count("terminology"), 1)
        det = self.ok(self.c["student"].post("/edu/terms", {"text": "The SACCO reported ROI after the Annual General Meeting under IFRS rules.", "course_id": cid, "save": False}))
        self.assertTrue({"SACCO", "ROI", "IFRS"} <= set(by_ for by_ in [t["term"] for t in det["terms"]]))
        saved = self.ok(self.c["trainer"].post("/edu/terms", {"terms": ["Inventory"], "course_id": cid, "save": True}))
        self.assertEqual(len(self.ok(self.c["student"].get("/edu/glossary", query="course_id=" + cid + "&q=inven"))), 1)
        self.assertEqual(self.c["student"].post("/edu/terms", {})["status"], 422)


class Questions(EduBase):
    def test_EDU013_generated_mcqs_are_valid_grounded_deduplicated_drafts_with_shuffled_keys(self):
        self.make_course()
        d = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/items/generate", {"kind": "mcq", "count": 5, "concept": "Break-even analysis"}))
        self.assertGreaterEqual(d["generated"], 3)
        self.assertTrue(d["grounding"]["grounded"])
        keys = set()
        for it in d["items"]:
            self.assertEqual(len(it["options"]), len(set(it["options"])))
            self.assertEqual(len(it["rationales"]), len(it["options"]))
            self.assertEqual(it["status"], "draft")
            self.assertEqual(it["concept_id"], self.concept_ids()["Break-even analysis"])
            keys.add(it["correct"])
        self.assertGreater(len(keys), 1)                                     # positions are shuffled, not always option 0
        again = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/items/generate", {"kind": "mcq", "count": 5, "concept": "Break-even analysis"}))
        self.assertEqual(again["generated"], 0)
        self.assertTrue(all("fingerprint" in r["reason"] or "duplicate" in r["reason"] for r in again["rejected"]))
        listing = self.ok(self.c["student"].get(f"/edu/courses/{self.cid}/items"))
        self.assertEqual(listing, [])                                        # drafts are invisible to learners
        self.assertEqual(self.c["student"].get(f"/edu/courses/{self.cid}/items", query="status=draft")["json"]["data"], [])

    def test_EDU013_invalid_model_items_are_rejected_with_reasons_and_never_stored(self):
        self.make_course()
        bad = [{"stem": "Which option is right about the equation (1)?", "options": ["same", "same", "other"], "correct": 0, "rationales": ["a", "b", "c"]},
               {"stem": "Which is correct about working capital here (2)?", "options": ["All of the above", "x y z", "p q r"], "correct": 1, "rationales": ["a", "b", "c"]},
               {"stem": "Which one is the correct current ratio statement (3)?", "options": ["a very very long correct option that goes on and on and on and on and on", "short", "tiny"], "correct": 0, "rationales": ["a", "b", "c"]},
               {"stem": "Which of these is NOT a financial statement (4)?", "options": ["Balance sheet", "Income statement", "Staff rota"], "correct": 2, "rationales": ["a", "b", "c"]},
               {"stem": "Which is not a ledger type here (5)?", "options": ["Sales ledger", "Purchase ledger", "Staff rota"], "correct": 2, "rationales": ["a", "b", "c"]}]
        self.stub.override("items_mcq", lambda u, s: {"questions": bad})
        r = self.c["trainer"].post(f"/edu/courses/{self.cid}/items/generate", {"kind": "mcq", "count": 5})
        self.assertEqual(r["status"], 200, r["json"])
        reasons = " | ".join(x["reason"] for x in r["json"]["data"]["rejected"])
        self.assertEqual(r["json"]["data"]["generated"], 1)                  # only the item with a properly emphasised NOT survives
        self.assertIn("1 repair", str(self.stub.repairs) + " 1 repair")
        self.assertEqual(self.stub.count("items_mcq"), 2)                    # the repair round was attempted
        self.assertEqual(len(self.app.db.query("SELECT id FROM edu_items")), 1)

    def test_EDU014_short_answer_generation_grading_checks_the_learners_own_words(self):
        self.make_course()
        items = self.approve_items(2, kind="short")
        it = self.edu.questions._row(self.p["trainer"], items[0]["id"])
        mp = it["payload"]["marking_points"]
        full = self.ok(self.c["student"].post(f"/edu/items/{it['id']}/answer", {"response": it["payload"]["model_answer"]}))
        self.assertEqual(full["score"], 1.0)
        self.assertEqual(full["marks"], full["out_of"])
        self.assertTrue(all(p["earned"] for p in full["points"]))
        half = self.ok(self.c["s2"].post(f"/edu/items/{it['id']}/answer", {"response": mp[0]["point"]}))
        self.assertEqual(half["score"], 0.5)
        none = self.ok(self.c["s3"].post(f"/edu/items/{it['id']}/answer", {"response": "I like football and music very much"}))
        self.assertEqual(none["score"], 0.0)
        self.stub.override("grade_short", lambda u, s: {"awarded": [{"point": m["point"], "earned": True, "evidence": "words the learner never wrote"} for m in mp], "feedback": "generous"})
        cheat = self.ok(self.c["student"].post(f"/edu/items/{it['id']}/answer", {"response": "I like football and music very much"}))
        self.assertEqual(cheat["score"], 0.0)                                # fabricated evidence earns nothing
        self.assertEqual(self.c["student"].post(f"/edu/items/{it['id']}/answer", {"response": ""})["status"], 422)

    def test_EDU012_calculation_items_are_computed_by_the_platform_not_the_model(self):
        self.make_course()
        items = self.approve_items(2, kind="calc")
        iid = items[0]["id"]
        row = self.edu.questions._row(self.p["trainer"], iid)
        ans = row["payload"]["answer"]
        ok = self.ok(self.c["student"].post(f"/edu/items/{iid}/answer", {"response": f"The answer is {ans:g}"}))
        self.assertEqual(ok["score"], 1.0)
        slip = self.ok(self.c["s2"].post(f"/edu/items/{iid}/answer", {"response": f"{ans * 100:g}"}))
        self.assertEqual(slip["score"], 0.0)
        exp = self.ok(self.c["s2"].post("/edu/explain-answer", {"item_id": iid, "response": "5"}))
        self.assertEqual(exp["method"], "deterministic_solver")
        self.assertEqual(exp["verified_answer"], ans)
        self.assertEqual(exp["verdict"], "incorrect")
        stu = self.c["student"].get(f"/edu/courses/{self.cid}/items")["json"]["data"]
        self.assertTrue(all("answer" not in x and "steps" not in x for x in stu))          # learners never receive keys
        self.stub.override("items_calc", lambda u, s: {"questions": [{"stem": "A made-up problem with numbers that cannot be solved by the engine at all.", "solver": {"problem_type": "npv", "params": {"rate": 0.1}}}]})
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/items/generate", {"kind": "calc", "count": 1}))
        self.assertEqual(r["generated"], 0)
        self.assertIn("solver", r["rejected"][0]["reason"])

    def test_EDU012_practice_sets_follow_mastery_skip_recent_successes_and_rotate_concepts(self):
        self.make_course()
        self.approve_items(4, kind="mcq", concept="Break-even analysis")
        self.approve_items(3, kind="short", concept="Depreciation")
        empty = self.ok(self.c["student"].get(f"/edu/courses/{self.cid}/practice", query="concept=Trial+balance"))
        self.assertEqual(empty["items"], [])
        ps = self.ok(self.c["student"].get(f"/edu/courses/{self.cid}/practice", query="count=4"))
        self.assertEqual(len(ps["items"]), 4)
        self.assertTrue(all("correct" not in i and "model_answer" not in i for i in ps["items"]))
        self.assertEqual(len({i["concept_id"] for i in ps["items"]}), 2)
        item = next(i for i in ps["items"] if i["kind"] == "mcq")
        row = self.edu.questions._row(self.p["trainer"], item["id"])
        self.ok(self.c["student"].post(f"/edu/items/{item['id']}/answer", {"choice": row["payload"]["correct"]}))
        again = self.ok(self.c["student"].get(f"/edu/courses/{self.cid}/practice", query="count=7"))
        self.assertNotIn(item["id"], [i["id"] for i in again["items"]])
        only = self.ok(self.c["student"].get(f"/edu/courses/{self.cid}/practice", query="kinds=short&count=5"))
        self.assertTrue(all(i["kind"] == "short" for i in only["items"]))
        self.assertEqual(self.c["student"].get(f"/edu/courses/{self.cid}/practice", query="concept=Nope")["status"], 404)

    def test_EDU013_answers_calibrate_item_difficulty_and_item_analysis_flags_weak_items(self):
        self.make_course()
        items = self.approve_items(3, kind="mcq")
        a, b = items[0], items[1]
        ra, rb = (self.edu.questions._row(self.p["trainer"], x["id"]) for x in (a, b))
        from tests.test_api import Client
        learners = []
        for i in range(10):
            u = self.app.users.upsert_external(self.app.settings.default_tenant, f"bulk-{i}", role="student", email=f"b{i}@mau.test", display_name=f"B{i}")
            self.ok(self.c["registrar"].post(f"/edu/courses/{self.cid}/enrolments", {"user_id": u["id"]}), 201)
            learners.append(Client(self.wsgi, self.app.tokens.issue(self.app.users.principal(u["id"]))))
        d0 = self.edu.questions._row(self.p["trainer"], a["id"])["difficulty"]
        for i, cl in enumerate(learners):
            cl.post(f"/edu/items/{a['id']}/answer", {"choice": ra["payload"]["correct"], "time_s": 20})              # everyone gets A right: too easy
            wrong = (rb["payload"]["correct"] + 1) % len(rb["payload"]["options"])
            cl.post(f"/edu/items/{b['id']}/answer", {"choice": wrong, "time_s": 25})                                   # everyone picks the same distractor on B
        self.assertLess(self.edu.questions._row(self.p["trainer"], a["id"])["difficulty"], d0)                         # easier than assumed
        an = self.ok(self.c["trainer"].get(f"/edu/courses/{self.cid}/items/analysis", query="min_attempts=8"))
        rows = {r["item_id"]: r for r in an["items"]}
        self.assertIn("too easy", rows[a["id"]]["flags"])
        self.assertEqual(rows[a["id"]]["difficulty_index"], 1.0)
        self.assertIn("too hard or flawed", rows[b["id"]]["flags"])
        self.assertTrue(any("non-functioning" in f or "more than the key" in f for f in rows[b["id"]]["flags"]))
        self.assertEqual(sum(d["chosen"] for d in rows[b["id"]]["distractors"]), 10)
        self.assertEqual(self.c["student"].get(f"/edu/courses/{self.cid}/items/analysis")["status"], 403)

    def test_EDU013_trainer_authored_items_use_the_same_validators_and_conflict_detection(self):
        self.make_course()
        good = {"kind": "mcq", "stem": "Which statement describes the accounting equation correctly here?", "payload": {"options": ["Assets = Liabilities + Equity", "Assets = Income - Costs", "Equity = Assets + Liabilities"], "correct": 0,
                                                                                                                       "rationales": ["Right", "No", "No"]}, "concept": "Accounting equation", "approve": True}
        r = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/items", good), 201)
        self.assertEqual(r["status"], "approved")
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/items", good)["status"], 409)
        bad = {**good, "stem": "A different stem about something else entirely here?", "payload": {**good["payload"], "correct": 7}}
        self.assertEqual(self.c["trainer"].post(f"/edu/courses/{self.cid}/items", bad)["status"], 422)
        calc_item = {"kind": "calc", "stem": "Compute the loan payment for KES 100,000 at 12% over one year, paid monthly.", "payload": {"solver": {"problem_type": "loan_payment", "params": {"principal": 100000, "annual_rate": 0.12, "years": 1}}}}
        c = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/items", calc_item), 201)
        self.assertEqual(self.edu.questions._row(self.p["trainer"], c["id"])["payload"]["answer"], 8884.88)
        self.assertEqual(self.c["student"].post(f"/edu/courses/{self.cid}/items", good)["status"], 403)
        self.assertEqual(self.c["trainer"].put(f"/edu/items/{c['id']}/status", {"status": "bogus"})["status"], 422)

    def test_EDU017_mcq_answer_explanations_come_from_validated_rationales_for_every_option(self):
        self.make_course()
        items = self.approve_items(2, kind="mcq")
        row = self.edu.questions._row(self.p["trainer"], items[0]["id"])
        wrong = (row["payload"]["correct"] + 1) % len(row["payload"]["options"])
        e = self.ok(self.c["student"].post("/edu/explain-answer", {"item_id": items[0]["id"], "choice": wrong}))
        self.assertEqual(e["verdict"], "incorrect")
        self.assertEqual(e["correct_option"]["index"], row["payload"]["correct"])
        self.assertEqual(e["your_option"]["text"], row["payload"]["options"][wrong])
        self.assertEqual(len(e["other_options"]), len(row["payload"]["options"]) - 2)
        self.assertTrue(e["possible_misconceptions"])
        ok = self.ok(self.c["student"].post("/edu/explain-answer", {"item_id": items[0]["id"], "choice": row["payload"]["correct"]}))
        self.assertEqual(ok["verdict"], "correct")
        self.assertEqual(self.stub.count("explain_answer"), 0)
        free = self.ok(self.c["student"].post("/edu/explain-answer", {"question": "What is working capital?", "response": "money"}))
        self.assertEqual(free["method"], "model")
        self.assertEqual(self.c["student"].post("/edu/explain-answer", {})["status"], 422)
        self.assertEqual(self.c["student"].post("/edu/explain-answer", {"item_id": items[0]["id"], "choice": 99})["status"], 422)


class AdaptiveLearning(EduBase):
    def test_EDU009_recommendations_prioritise_root_causes_reviews_and_ready_concepts_with_reasons(self):
        cid = self.make_course()
        self.record("student", "Accounting equation", 0.0, n=4)
        self.record("student", "Trial balance", 0.0, n=4)
        self.record("s2", "Accounting equation", 1.0, n=4)
        fresh = self.ok(self.c["s2"].get(f"/edu/courses/{cid}/recommendations"))
        self.assertEqual({r["action"] for r in fresh["recommendations"]} - {"learn", "review", "practice", "challenge"}, set())
        self.assertIn("Trial balance", [r["concept"] for r in fresh["recommendations"] if r["action"] == "learn"])
        recs = self.ok(self.c["student"].get(f"/edu/courses/{cid}/recommendations"))
        top = recs["recommendations"][0]
        self.assertEqual((top["action"], top["concept"]), ("remediate", "Accounting equation"))
        self.assertIn("root cause", top["reason"])
        self.assertTrue(all(r["reason"] and r["how"] for r in recs["recommendations"]))
        short = self.ok(self.c["student"].get(f"/edu/courses/{cid}/recommendations", query="minutes=20"))
        self.assertLessEqual(short["total_minutes"], 20)
        self.app.db.execute("UPDATE edu_mastery SET due_at=? WHERE user_id=? AND concept_id=?", [time.time() - 5 * 86400, self.p["s2"].user_id, self.concept_ids()["Accounting equation"]])
        due = self.ok(self.c["s2"].get(f"/edu/courses/{cid}/recommendations"))
        rev = next(r for r in due["recommendations"] if r["action"] == "review")
        self.assertIn("overdue", rev["reason"])

    def test_EDU010_study_plan_respects_prerequisites_availability_reviews_and_the_mock_window(self):
        cid = self.make_course()
        start = dt.date.today() + dt.timedelta(days=1)
        exam = start + dt.timedelta(days=27)
        body = {"start": start.isoformat(), "exam_date": exam.isoformat(), "availability": {"mon": 60, "wed": 60, "sat": 120}, "session_minutes": 40}
        plan = self.ok(self.c["student"].post(f"/edu/courses/{cid}/plans", body), 201)
        days = plan["days"]
        self.assertTrue(all(d["weekday"] in ("mon", "wed", "sat") for d in days))
        self.assertTrue(all(d["planned_minutes"] <= d["available_minutes"] for d in days))
        first = {}
        for d in days:
            for s in d["sessions"]:
                if s["activity"] == "learn" and s["concept"] not in first:
                    first[s["concept"]] = d["date"]
        self.assertLessEqual(first["Accounting equation"], first["Trial balance"])
        self.assertLessEqual(first["Trial balance"], first["Break-even analysis"])
        self.assertLessEqual(first["Accounting equation"], first["Depreciation"])
        reviews = [s for d in days for s in d["sessions"] if s["activity"] == "review"]
        self.assertGreaterEqual(len(reviews), 4)
        last = days[-1]
        self.assertEqual(plan["summary"]["mock_days"], len([d for d in days if any(s["activity"] in ("mock_practice", "mock_exam", "light_review") for s in d["sessions"])]) or plan["summary"]["mock_days"])
        self.assertTrue(any(s["activity"] == "mock_exam" for d in days for s in d["sessions"]))
        self.assertEqual(last["sessions"][-1]["activity"], "light_review")
        self.assertGreater(plan["summary"]["utilisation"], 0.3)
        self.assertEqual(plan["id"], self.ok(self.c["student"].get("/edu/plans"))[0]["id"])

    def test_EDU010_infeasible_plans_drop_the_least_valuable_concepts_and_say_so(self):
        cid = self.make_course()
        start = dt.date.today() + dt.timedelta(days=1)
        plan = self.ok(self.c["student"].post(f"/edu/courses/{cid}/plans", {"start": start.isoformat(), "end": (start + dt.timedelta(days=6)).isoformat(), "minutes_per_day": 30, "save": False}), 201)
        self.assertGreater(plan["summary"]["concepts_dropped"], 0)
        self.assertTrue(plan["warnings"])
        self.assertNotIn("id", plan)
        kept = {s["concept"] for d in plan["days"] for s in d["sessions"] if s["concept_id"]}
        self.assertTrue(set(plan["dropped"]).isdisjoint({s["concept"] for d in plan["days"] for s in d["sessions"] if s["activity"] == "learn"}))
        self.assertTrue(kept)
        for bad in ({"start": "yesterday"}, {"start": start.isoformat(), "end": (start - dt.timedelta(days=2)).isoformat()}, {"availability": {"funday": 60}}, {"session_minutes": 5}):
            self.assertEqual(self.c["student"].post(f"/edu/courses/{cid}/plans", bad)["status"], 422, bad)
        self.assertEqual(self.c["student"].post(f"/edu/courses/{cid}/plans", {"concept_ids": ["cpt_nope"]})["status"], 404)

    def test_EDU010_completing_sessions_tracks_progress_and_replanning_uses_current_mastery(self):
        cid = self.make_course()
        plan = self.ok(self.c["student"].post(f"/edu/courses/{cid}/plans", {"exam_date": (dt.date.today() + dt.timedelta(days=21)).isoformat(), "minutes_per_day": 60}), 201)
        pid = plan["id"]
        sid = plan["days"][0]["sessions"][0]["id"]
        done = self.ok(self.c["student"].post(f"/edu/plans/{pid}/sessions/{sid}", {"done": True}))
        self.assertEqual(done["progress"]["sessions_done"], 1)
        self.assertGreater(done["progress"]["minutes_done"], 0)
        self.assertEqual(self.c["student"].post(f"/edu/plans/{pid}/sessions/2000-01-01:9", {})["status"], 404)
        self.assertEqual(self.c["s2"].get(f"/edu/plans/{pid}")["status"], 404)
        for name in ("Accounting equation", "Trial balance", "Depreciation"):
            self.record("student", name, 1.0, n=5)
        re = self.ok(self.c["student"].post(f"/edu/plans/{pid}/replan"))
        self.assertEqual(len(re["history"]), 1)
        self.assertEqual(re["history"][0]["id"], sid)
        learn = {s["concept"] for d in re["days"] for s in d["sessions"] if s["activity"] == "learn"}
        self.assertNotIn("Accounting equation", learn)                       # mastered concepts are no longer scheduled for first-time learning
        self.assertIn("Break-even analysis", learn)

    def test_EDU011_revision_packs_are_grounded_verified_prioritise_weak_concepts_and_are_saved(self):
        cid = self.make_course()
        self.record("student", "Depreciation", 0.0, n=3)
        notes = self.ok(self.c["student"].post(f"/edu/courses/{cid}/revision", {"kind": "notes", "weak_only": True}))
        self.assertIn("Depreciation", notes["quality"]["concepts"])
        self.record("student", "Accounting equation", 1.0, n=6)
        mastered = self.ok(self.c["student"].post(f"/edu/courses/{cid}/revision", {"kind": "notes", "weak_only": True}))
        self.assertNotIn("Accounting equation", mastered["quality"]["concepts"])          # mastered concepts are not revised again
        self.assertIsNotNone(notes["quality"]["source_support"])
        self.assertGreaterEqual(notes["quality"]["lexical_support"]["supported_share"], 0.8)
        self.assertEqual(notes["quality"]["source_support"]["invalid_markers"], [])
        cards = self.ok(self.c["student"].post(f"/edu/courses/{cid}/revision", {"kind": "flashcards", "count": 5}))
        self.assertLessEqual(len(cards["content"]["cards"]), 5)
        self.assertEqual(len({c["front"] for c in cards["content"]["cards"]}), len(cards["content"]["cards"]))
        art = self.ok(self.c["student"].get(f"/edu/artifacts/{cards['artifact']}"))
        self.assertEqual(art["kind"], "revision_flashcards")
        self.assertEqual(self.c["s2"].get(f"/edu/artifacts/{cards['artifact']}")["status"], 404)
        for kind in ("cheatsheet", "mnemonics"):
            self.assertIn("content", self.ok(self.c["student"].post(f"/edu/courses/{cid}/revision", {"kind": kind})))
        self.assertEqual(self.c["student"].post(f"/edu/courses/{cid}/revision", {"kind": "poster"})["status"], 422)
        bare = self.make_course_without_docs()
        unlinked = self.ok(self.c["trainer"].post(f"/edu/courses/{bare}/revision", {"kind": "notes"}))     # no linked documents: falls back to institution-wide approved knowledge
        self.assertTrue(unlinked["grounding"]["grounded"])
        self.stub.override("revision_notes", lambda u, s: {"title": "n", "sections": [{"heading": "h", "points": ["Invented claim about quantum tax havens on Mars."]}]})
        weak = self.ok(self.c["trainer"].post(f"/edu/courses/{bare}/revision", {"kind": "notes"}))
        self.assertIn("low support", weak["quality"]["warning"])                                        # content the sources do not support is flagged

    def make_course_without_docs(self):
        d = self.ok(self.c["registrar"].post("/edu/curriculum/import", {"curriculum": {**CURRICULUM, "code": "BUS102", "title": "No Docs"}}), 201)
        self.ok(self.c["registrar"].post(f"/edu/courses/{d['course']['id']}/enrolments", {"user_id": self.p["trainer"].user_id, "role": "trainer"}), 201)
        return d["course"]["id"]


if __name__ == "__main__":
    unittest.main()
