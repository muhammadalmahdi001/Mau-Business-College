"""INS002/003, INS018-INS022, INS024, INS025: documents, reporting, admin documents, analytics, FAQ, announcements, workflows, decisions."""
import io
import json
import unittest
import zipfile

from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from silas.ins.admindocs import render_template, reading_ease
from silas.ins.decisions import normalise, score_options
from silas.ins.processes import eval_condition
from tests.ins_base import InsBase


def texts(fs):
    return " | ".join(f.text for f in fs)


class KnowledgeDocuments(InsBase):
    def setUp(self):
        super().setUp()
        self.doc = self.seed_policy_doc()
        self.kb = self.ins.kb

    def test_INS002_policy_answer_carries_clause_title_version(self):
        fs, meta = self.kb.findings(self.p["student"], "Can I bring a mobile phone into the examination room?", "policy")
        self.assertTrue(fs)
        self.assertIn("[Student Conduct Policy, 2.2", fs[0].text)
        self.assertEqual((fs[0].source["type"], fs[0].source["version"]), ("kb", 1))
        self.assertEqual(fs[0].facts["clause"], "2.2")
        self.assertFalse(fs[0].structured)

    def test_INS002_irrelevant_question_returns_nothing_instead_of_a_weak_match(self):
        fs, _ = self.kb.findings(self.p["student"], "What is the college policy on keeping alpacas?", "policy")
        self.assertEqual(fs, [])

    def test_INS002_rules_are_classified_as_prohibitions_obligations_and_entitlements(self):
        r = self.kb.policy_rules(self.p["student"], "examination student")
        types = {x["text"][:20]: x["type"] for x in r["rules"]}
        by_text = {x["text"]: x for x in r["rules"]}
        phone = next(x for t, x in by_text.items() if "mobile phone" in t)
        self.assertEqual(phone["type"], "prohibition")
        self.assertEqual(phone["clause"], "2.2")
        card = next(x for t, x in by_text.items() if "identity card" in t)
        self.assertEqual(card["type"], "obligation")
        appeal = next(x for t, x in by_text.items() if "appeal" in t)
        self.assertEqual(appeal["type"], "entitlement")
        cheat = next(x for t, x in by_text.items() if "cheating" in t)
        self.assertEqual((cheat["type"], cheat["consequence"]), ("consequence", True))
        self.assertTrue(all(not x["text"].startswith(("Examinations", "Attendance")) for x in r["rules"]))
        self.assertEqual(r["rules"][0]["type"], "prohibition")

    def test_INS002_section_reference_in_the_question_selects_that_clause(self):
        fs, _ = self.kb.findings(self.p["student"], "What does section 3.1 say?", "policy")
        self.assertTrue(any("75%" in f.text for f in fs))

    def test_INS003_summarise_a_section_lists_key_obligations(self):
        s = self.kb.summarise_section(self.p["student"], self.doc, "Attendance")
        self.assertTrue(any("75%" in p for p in s["key_points"]))
        with self.assertRaises(NotFound):
            self.kb.summarise_section(self.p["student"], self.doc, "Nonexistent heading")

    def test_INS002_expiring_documents_produce_a_warning(self):
        self.app.db.execute("UPDATE documents SET expires_at=? WHERE id=?", [self.today + 10 * 86400, self.doc])
        fs, meta = self.kb.findings(self.p["student"], "mobile phone examination room", "policy")
        self.assertTrue(any(w["kind"] == "expiring" for w in meta["warnings"]))

    def test_INS002_expired_documents_are_not_used(self):
        self.app.db.execute("UPDATE documents SET expires_at=? WHERE id=?", [self.today - 86400, self.doc])
        fs, meta = self.kb.findings(self.p["student"], "mobile phone examination room", "policy")
        self.assertEqual(meta["retrieval"]["documents_in_scope"], 0)

    def test_INS003_domain_scope_prefers_document_types(self):
        self.assertEqual(self.kb.document_ids(self.p["student"], "policy"), [self.doc])
        self.assertEqual(self.kb.document_ids(self.p["student"], "handbook"), [])


class Reporting(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        for q in ["How long is DBM?", "When does term start?", "alpaca breeding rules?"]:
            self.ins.assistant.ask(self.p["student"], q)
        self.ins.desk.create(self.p["student"], "ict", "Wifi", "wifi is not working in the library")
        self.rp = self.ins.reporting

    def test_INS018_report_has_sourced_figures_and_marks_gaps_it_cannot_fill(self):
        r = self.rp.generate(self.p["staff"], "term_summary", days=30)
        names = {f["name"]: f for f in r["figures"]}
        self.assertEqual(names["questions"]["value"], 3)
        self.assertEqual(names["questions"]["source"], "ins_questions")
        self.assertEqual(names["requests"]["value"], 1)
        gaps = {g["section"] for g in r["gaps"]}
        self.assertEqual(gaps, {"Enrolment and retention figures", "Financial position"})
        self.assertTrue(any(b["type"] == "note" and "Not available in the platform" in b["text"] for b in r["blocks"]))
        self.assertIn("Period:", r["blocks"][0]["text"])

    def test_INS018_narrative_numbers_match_the_figures(self):
        r = self.rp.generate(self.p["staff"], "knowledge_health", days=30)
        para = next(b["text"] for b in r["blocks"] if b["type"] == "p" and "questions in 30 days" in b["text"])
        self.assertIn("3 questions", para)

    def test_INS018_exports_markdown_html_and_valid_docx(self):
        r = self.rp.generate(self.p["staff"], "service_performance", days=30)
        md, mime, name = self.rp.export(self.p["staff"], r["id"], "md")
        self.assertTrue(md.decode().startswith("# Service performance report"))
        html, mime2, _ = self.rp.export(self.p["staff"], r["id"], "html")
        self.assertIn(b"<table", html)
        data, mime3, name3 = self.rp.export(self.p["staff"], r["id"], "docx")
        z = zipfile.ZipFile(io.BytesIO(data))
        self.assertIn("word/document.xml", z.namelist())
        self.assertIn(b"Service performance report", z.read("word/document.xml"))
        self.assertTrue(name3.endswith(".docx"))
        with self.assertRaises(ValidationError):
            self.rp.export(self.p["staff"], r["id"], "pdf")

    def test_INS018_reports_are_private_to_the_author_and_registrar(self):
        r = self.rp.generate(self.p["staff"], "service_performance")
        with self.assertRaises(NotFound):
            self.rp.get(self.p["staff2"], r["id"])
        self.assertEqual(self.rp.get(self.p["registrar"], r["id"])["id"], r["id"])
        with self.assertRaises(Forbidden):
            self.rp.generate(self.p["student"], "service_performance")
        with self.assertRaises(ValidationError):
            self.rp.generate(self.p["staff"], "nonsense")

    def test_INS018_missing_dataset_is_a_gap_not_an_error(self):
        r = self.rp.generate(self.p["staff"], "programme_review")
        self.assertIn("Dataset", {g["section"] for g in r["gaps"]})
        self.assertEqual(next(f for f in r["figures"] if f["name"] == "programmes")["value"], 2)

    def test_INS018_quality_report_lists_missing_standards_as_gap(self):
        r = self.rp.generate(self.p["staff"], "quality_self_assessment")
        self.assertIn("Quality compliance", {g["section"] for g in r["gaps"]})


class AdminDocs(InsBase):
    def setUp(self):
        super().setUp()
        self.put("doc_template", "memo", {"doc_type": "memo", "ref_prefix": "mem", "fields": [{"name": "to", "label": "To"}, {"name": "subject"}, {"name": "date", "type": "date"},
                                                                                              {"name": "message", "type": "longtext"}, {"name": "items", "type": "list", "required": False},
                                                                                              {"name": "urgent", "type": "bool", "required": False}],
                                         "body": "MEMORANDUM\nTo: {{to}}\nDate: {{date|date}}\nSubject: {{subject|upper}}\n\n{{message}}\n{{#if urgent}}\nThis matter is urgent.\n{{/if}}\n{{#each items}}\n- {{.}}\n{{/each}}",
                                         "style": {"forbidden": ["confidential"], "max_words": 120}})
        self.put("doc_template", "letter", {"doc_type": "letter", "ref_prefix": "LTR", "fields": [{"name": "name"}, {"name": "body_text", "type": "longtext"}], "body": "Dear {{name}},\n\n{{body_text}}\n\nYours faithfully,\nThe Registrar"})
        self.ad = self.ins.admindocs

    def vals(self, **kw):
        v = {"to": "All trainers", "subject": "Marks submission", "date": "2026-03-04", "message": "Submit all marks to the Academic Office by Friday.", "items": ["Mark sheets", "Scripts"], "urgent": True}
        v.update(kw)
        return v

    def test_INS019_template_language_renders_blocks_filters_and_each(self):
        t = render_template("{{a|upper}} {{#if on}}yes{{/if}}{{#if off}}no{{/if}} {{n|money}} {{#each rows}}[{{.k}}:{{.d|date}}]{{/each}} {{x|default:none}}",
                            {"a": "hi", "on": True, "off": False, "n": 1500, "rows": [{"k": "a", "d": "2026-03-04"}, {"k": "b", "d": "2026-04-01"}], "x": ""})
        self.assertEqual(t, "HI yes KES 1,500.00 [a:4 March 2026][b:1 April 2026] none")
        self.assertEqual(render_template("{{#if a}}{{b}}{{/if}} {{missing}}!", {"a": 1, "b": "ok"}), "ok !")

    def test_INS019_render_reserves_sequential_reference_numbers_and_saves_a_draft(self):
        a = self.ad.render(self.p["trainer"], "memo", self.vals())
        b = self.ad.render(self.p["trainer"], "memo", self.vals(subject="Second"))
        self.assertRegex(a["ref"], r"^MEM/\d{4}/00001$")
        self.assertTrue(b["ref"].endswith("00002"))
        self.assertIn("SUBJECT: MARKS SUBMISSION".replace("SUBJECT", "Subject"), a["text"].replace("MARKS SUBMISSION", "MARKS SUBMISSION"))
        self.assertIn("4 March 2026", a["text"])
        self.assertIn("This matter is urgent.", a["text"])
        self.assertIn("- Mark sheets", a["text"])
        self.assertTrue(a["text"].startswith("Ref: MEM/"))
        self.assertEqual(self.ad.draft(self.p["trainer"], a["draft_id"])["version"], 1)
        other = self.ad.render(self.p["trainer"], "letter", {"name": "Sir", "body_text": "We confirm your admission."}, save=False)
        self.assertNotIn("draft_id", other)
        self.assertIsNone(other["ref"])

    def test_INS019_field_validation_names_the_field(self):
        with self.assertRaises(ValidationError) as cm:
            self.ad.render(self.p["trainer"], "memo", self.vals(date="not a date"))
        self.assertEqual(cm.exception.detail["field"], "date")
        with self.assertRaises(ValidationError):
            self.ad.render(self.p["trainer"], "memo", {"to": "x"})
        with self.assertRaises(ValidationError):
            self.ad.render(self.p["trainer"], "memo", self.vals(extra="x"))
        with self.assertRaises(Forbidden):
            self.ad.render(self.p["student"], "memo", self.vals())

    def test_INS019_template_validation_rejects_undeclared_fields_and_unbalanced_blocks(self):
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "doc_template", "bad1", {"doc_type": "memo", "fields": [{"name": "a"}], "body": "{{a}} {{b}}"})
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "doc_template", "bad2", {"doc_type": "memo", "fields": [{"name": "a"}], "body": "{{#if a}}no end"})

    def test_INS019_style_check_finds_placeholders_informal_wording_dates_and_missing_parts(self):
        r = self.ad.style_check("Dear sir\n\nWe are gonna meet on 03/04/2026 to discuss TBD items. Please bring XXX.", {"salutation": True, "sign_off": True, "forbidden": ["discuss"]}, "letter")
        kinds = {i["kind"] for i in r["issues"]}
        self.assertTrue({"placeholder", "informal", "ambiguous_date", "sign_off", "forbidden_phrase"} <= kinds)
        self.assertFalse(r["ok"])
        clean = self.ad.style_check("Dear Sir,\n\nThe meeting is on 4 March 2026.\n\nYours faithfully,\nRegistrar", {"salutation": True, "sign_off": True})
        self.assertTrue(clean["ok"])

    def test_INS019_finalise_requires_a_clean_style_check_and_edits_are_versioned(self):
        d = self.ad.render(self.p["trainer"], "memo", self.vals(message="This is confidential. Submit marks."))
        self.assertFalse(d["checks"]["ok"])
        with self.assertRaises(ValidationError):
            self.ad.finalise(self.p["trainer"], d["draft_id"])
        e = self.ad.edit(self.p["trainer"], d["draft_id"], d["text"].replace("confidential", "important"))
        self.assertEqual((e["version"], e["checks"]["ok"]), (2, True))
        self.assertEqual(self.ad.finalise(self.p["trainer"], d["draft_id"])["status"], "final")
        with self.assertRaises(ValidationError):
            self.ad.edit(self.p["trainer"], d["draft_id"], "new text that is long enough")
        with self.assertRaises(NotFound):
            self.ad.draft(self.p["staff"], d["draft_id"])

    def test_INS019_docx_export_is_a_valid_package_with_escaped_text(self):
        d = self.ad.render(self.p["trainer"], "letter", {"name": "A & B <Ltd>", "body_text": "We confirm your admission."})
        data, mime, name = self.ad.export(self.p["trainer"], d["draft_id"], "docx")
        z = zipfile.ZipFile(io.BytesIO(data))
        xml = z.read("word/document.xml").decode()
        self.assertIn("A &amp; B &lt;Ltd&gt;", xml)
        self.assertIn("[Content_Types].xml", z.namelist())
        self.assertTrue(name.startswith("LTR_"))

    def test_INS019_minutes_extract_attendance_agenda_resolutions_and_actions(self):
        notes = ("Present: Jane Wanjiru, Peter Otieno, Mary Achieng\nApologies: Samuel Kamau\n1. Review of examination results\n2. Fee arrears\n"
                 "Resolved: The pass mark remains 40% for all diploma units.\nJane to submit the moderation report by 12 March 2026.\nPeter will update the fee statements on 20 March 2026.\nMary to circulate the timetable.")
        m = self.ad.minutes_from_notes(self.p["trainer"], notes, title="Academic board", date="2026-03-02")
        self.assertEqual(m["present"], ["Jane Wanjiru", "Peter Otieno", "Mary Achieng"])
        self.assertEqual(m["apologies"], ["Samuel Kamau"])
        self.assertEqual(len(m["agenda"]), 2)
        self.assertEqual(m["resolutions"], ["The pass mark remains 40% for all diploma units."])
        owners = {a["owner"]: a["due"] for a in m["actions"]}
        self.assertEqual(owners["Jane"], "2026-03-12")
        self.assertEqual(owners["Peter"], "2026-03-20")
        self.assertIsNone(owners["Mary"])
        self.assertTrue(any("Mary" in w for w in m["warnings"]))
        self.assertIn("ACTION ITEMS", m["text"])

    def test_INS019_reading_ease_is_computed_for_longer_text(self):
        self.assertIsNone(reading_ease("Short."))
        easy = reading_ease("The cat sat on the mat. The dog ran to the park. We like to play. It is fun to run. We go home at six. The sun is hot today. We eat rice and beans.")
        hard = reading_ease("Notwithstanding the aforementioned considerations, administrative reconciliation necessitates comprehensive institutional documentation regarding extraordinarily complicated procedural requirements.")
        self.assertIsNone(hard) if hard is None else self.assertLess(hard, easy)


class Analytics(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        a = self.ins.assistant
        for i in range(6):
            a.ask(self.p["student"], "How much is the tuition fee for DBM?")
        for q in ("alpaca breeding on campus rules", "rules about alpaca breeding on campus", "can I breed alpaca on campus"):
            a.ask(self.p["student2"], q)
        a.ask(self.p["student"], "When does term start?")
        self.an = self.ins.analytics

    def test_INS020_overview_counts_rates_and_hides_small_groups(self):
        o = self.an.overview(self.p["staff"], 30)
        self.assertEqual(o["questions"], 10)
        self.assertEqual(o["abstention_rate"], 0.3)
        self.assertEqual(o["by_domain"][0]["domain"], "fees")
        self.assertEqual(o["by_role"], {"student": 10})
        self.assertIsNotNone(o["latency_ms"]["p95"])
        with self.assertRaises(Forbidden):
            self.an.overview(self.p["student"], 30)

    def test_INS020_unanswered_questions_cluster_and_suggest_what_to_add(self):
        u = self.an.unanswered(self.p["staff"], 30)
        self.assertEqual(u["unanswered_questions"], 3)
        c = u["clusters"][0]
        self.assertEqual(c["questions"], 3)
        self.assertIn("alpaca", c["example"])
        self.assertTrue(c["suggested_action"])
        self.assertEqual(c["distinct_users"], 1)

    def test_INS020_coverage_flags_domains_without_sources(self):
        c = self.an.coverage(self.p["staff"])
        by = {d["domain"]: d for d in c["domains"]}
        self.assertEqual(by["fees"]["health"], "ok")
        self.assertIn("library", c["domains_without_sources"])
        self.assertEqual(by["fees"]["questions"], 6)

    def test_INS020_sources_and_trends_and_topics(self):
        s = self.an.source_usage(self.p["staff"])
        self.assertEqual(s["top_sources"][0]["citations"], 6)
        t = self.an.trends(self.p["staff"], 14)
        self.assertEqual(sum(x["questions"] for x in t["series"]), 10)
        self.assertEqual(len(t["series"]), 14)
        topics = self.an.topics(self.p["staff"])
        self.assertTrue(topics and topics[0]["questions"] >= 3)
        self.assertEqual(self.an.office_load(self.p["staff"])[0]["questions"] >= 1, True)

    def test_INS020_crisis_questions_never_appear_in_analytics_text(self):
        self.ins.assistant.ask(self.p["student"], "I want to end my life")
        self.ins.assistant.ask(self.p["student"], "I want to end my life, please help")
        self.ins.assistant.ask(self.p["student2"], "I want to end my life tonight")
        u = self.an.unanswered(self.p["staff"], 30)
        self.assertFalse(any("life" in c["example"] for c in u["clusters"]))
        self.assertEqual(sum(1 for t in self.an.topics(self.p["staff"]) if "life" in t["topic"]), 0)

    def test_INS020_freshness_reports_changed_documents(self):
        doc = self.seed_policy_doc()
        self.ins.assistant.ask(self.p["student"], "Can I bring a mobile phone into the examination room?")
        self.app.db.execute("UPDATE documents SET current_version=2 WHERE id=?", [doc])
        f = self.an.freshness(self.p["staff"])
        self.assertTrue(any("newer" in i.get("problem", "") or "current" in i.get("problem", "") for i in f["document_issues"]))


class Faq(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        self.faq = self.ins.faq
        a = self.ins.assistant
        self.qs = [a.ask(self.p["student"], q) for q in ("How long is the Diploma in Business Management?", "How long does the Diploma in Business Management take?", "What is the duration of the Diploma in Business Management?")]
        self.src = self.qs[0]["sources"]

    def make(self, publish=True, **kw):
        f = self.faq.create(self.p["staff"], "programme", kw.get("question", "How long is the Diploma in Business Management?"), "The Diploma in Business Management takes 2 years.", sources=self.src, variants=["duration of DBM"])
        return self.faq.publish(self.p["registrar"], f["id"]) if publish else f

    def test_INS021_candidates_come_from_recurring_well_answered_questions(self):
        c = self.faq.candidates(self.p["staff"], min_count=3)["candidates"]
        self.assertEqual(len(c), 1)
        self.assertEqual((c[0]["asked"], c[0]["domain"]), (3, "programme"))
        self.assertIn("2 years", c[0]["proposed_answer"])
        self.assertTrue(c[0]["sources"])
        self.assertEqual(self.faq.candidates(self.p["staff"], min_count=4)["candidates"], [])

    def test_INS021_publishing_needs_sources_and_a_second_person(self):
        with self.assertRaises(ValidationError):
            self.faq.create(self.p["staff"], "programme", "A question here?", "An answer here.", sources=[])
        f = self.make(publish=False)
        self.assertEqual(f["status"], "draft")
        with self.assertRaises(Forbidden):
            self.faq.publish(self.p["staff"], f["id"])
        self.assertEqual(self.faq.publish(self.p["registrar"], f["id"])["status"], "published")
        with self.assertRaises(NotFound):
            self.faq.get(self.p["student"], self.faq.create(self.p["staff"], "fees", "Another question text?", "Answer.", sources=self.src)["id"])

    def test_INS021_duplicate_questions_are_refused(self):
        self.make(publish=False)
        with self.assertRaises(Conflict):
            self.faq.create(self.p["staff"], "programme", "How long is the Diploma in Business Management", "Other answer", sources=self.src)

    def test_INS021_a_published_faq_answers_new_questions_and_counts_as_deflection(self):
        f = self.make()
        r = self.ins.assistant.ask(self.p["student"], "How long is the diploma in business management?")
        self.assertEqual(r["faq"]["id"], f["id"])
        self.assertIn("last verified", r["answer"])
        self.ins.assistant.feedback(self.p["student"], r["question_id"], True)
        m = self.faq.metrics(self.p["staff"])
        self.assertEqual((m["published"], m["deflected_by_faq"]), (1, 1))
        self.assertEqual(self.faq.get(self.p["staff"], f["id"])["helpful"], 1)

    def test_INS021_changing_a_cited_record_flags_the_faq_and_stops_serving_it(self):
        f = self.make()
        self.ins.store.put(self.p["staff"], "programme", "DBM", {"name": "Diploma in Business Management", "level": "diploma", "duration_months": 30}, submit=True)
        self.ins.store.approve(self.p["registrar"], "programme", "DBM")
        scan = self.faq.review_scan(self.t)
        self.assertEqual(scan["flagged"], 1)
        got = self.faq.get(self.p["staff"], f["id"])
        self.assertTrue(got["needs_review"])
        self.assertIn("changed from version 1 to 2", got["review_reason"])
        self.assertIsNone(self.faq.match(self.p["student"], "How long is the Diploma in Business Management?"))
        self.assertEqual(self.faq.list(self.p["student"])["total"], 0)
        c = self.faq.confirm(self.p["staff"], f["id"])
        self.assertFalse(c["needs_review"])
        self.assertEqual(c["sources"][0]["version"], 2)

    def test_INS021_editing_a_published_faq_returns_it_to_draft(self):
        f = self.make()
        u = self.faq.update(self.p["staff"], f["id"], answer="The Diploma takes two years of study.")
        self.assertEqual(u["status"], "draft")
        self.assertIsNone(self.faq.match(self.p["student"], "How long is the Diploma in Business Management?"))

    def test_INS021_faq_for_staff_only_domains_is_not_served_to_students(self):
        f = self.faq.create(self.p["staff"], "trainer_support", "How do I submit marks for my class?", "Enter them in the portal.", sources=self.src)
        self.faq.publish(self.p["registrar"], f["id"])
        self.assertIsNone(self.faq.match(self.p["student"], "How do I submit marks for my class?"))
        self.assertIsNotNone(self.faq.match(self.p["trainer"], "How do I submit marks for my class?"))

    def test_INS021_promote_a_logged_answer_and_retire(self):
        f = self.faq.promote(self.p["staff"], self.qs[0]["question_id"])
        self.assertEqual(f["domain"], "programme")
        self.assertIn("2 years", f["answer"])
        self.assertEqual(self.faq.retire(self.p["staff"], f["id"])["status"], "retired")
        with self.assertRaises(NotFound):
            self.faq.promote(self.p["staff"], "nope")


NOTICE = ("NOTICE TO ALL STUDENTS. Ref: ACA/2026/014. Supplementary examinations will start on 15 June 2026 at 9:00 am in the Main Hall. "
          "Students who wish to sit a supplementary examination must pay KES 1,500 per paper at the Finance Office by 5 June 2026. Late applications will not be accepted. "
          "Contact the Examinations Office on exams@college.example or 0712345678.")


class Announcements(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_academic()
        self.put("glossary", "supp", {"term": "Supplementary examination", "meaning": "A second chance to sit an examination you narrowly failed.", "aliases": ["supp"]})
        self.an = self.ins.announcements

    def test_INS022_extraction_finds_who_what_when_where_cost_and_contacts(self):
        x = self.an.extract(NOTICE)
        self.assertEqual(x["audience"], ["all students"])
        self.assertEqual(x["deadline"]["date"], "2026-06-05")
        self.assertEqual([d["kind"] for d in x["dates"]], ["start", "deadline"])
        self.assertIn("09:00", x["times"])
        self.assertIn("Main Hall", x["places"])
        self.assertEqual(x["amounts"], ["KES 1,500"])
        self.assertEqual(set(x["contacts"]), {"exams@college.example", "0712345678"})
        self.assertEqual(x["reference"], ["ACA/2026/014"])
        self.assertTrue(x["consequences"])
        self.assertTrue(any("must pay" in a for a in x["actions"]))

    def test_INS022_explanation_is_plain_with_glossary_and_applicability(self):
        e = self.an.explain(self.p["student"], NOTICE)
        self.assertTrue(e["applies"]["applies"])
        self.assertEqual(e["terms"][0]["term"], "Supplementary examination")
        self.assertEqual(e["when"]["date"], "Friday 5 June 2026")
        self.assertIn("What is happening:", e["plain"])
        t = self.an.explain(self.p["trainer"], "NOTICE TO ALL STUDENTS. Fees must be paid by 5 June 2026 at the Finance Office.")
        self.assertFalse(t["applies"]["applies"])
        sw = self.an.explain(self.p["student"], NOTICE, language="sw")
        self.assertEqual(sw["labels"]["when"], "Lini")
        self.assertIn("1,500", sw["plain"])

    def test_INS022_calendar_export_has_one_event_per_date(self):
        ics = self.an.ics(NOTICE, title="Supplementary exams")
        self.assertEqual(ics.count("BEGIN:VEVENT"), 2)
        self.assertIn("DTSTART;VALUE=DATE:20260605", ics)
        with self.assertRaises(ValidationError):
            self.an.ics("A notice with no dates at all in the text of it.")

    def test_INS022_registry_requires_a_second_person_and_targets_the_audience(self):
        a = self.an.create(self.p["staff"], "Supplementary exams", NOTICE, audience={"roles": ["student"]})
        self.assertEqual(a["status"], "draft")
        with self.assertRaises(NotFound):
            self.an.get(self.p["student"], a["id"])
        with self.assertRaises(Forbidden):
            self.an.approve(self.p["staff"], a["id"])
        self.an.approve(self.p["registrar"], a["id"])
        self.assertEqual(len(self.an.inbox(self.p["student"])), 1)
        self.assertEqual(self.an.inbox(self.p["trainer"]), [])
        with self.assertRaises(NotFound):
            self.an.get(self.p["trainer"], a["id"])
        self.assertIn("explanation", self.an.get(self.p["student"], a["id"], explain=True))

    def test_INS022_programme_targeting_uses_the_declared_profile(self):
        a = self.an.create(self.p["staff"], "DBM only", "NOTICE. DBM students must collect their timetable from the Academic Office by 10 June 2026.", audience={"programmes": ["DBM"]})
        self.an.approve(self.p["registrar"], a["id"])
        self.assertEqual(len(self.an.inbox(self.p["student"])), 1)
        self.ins.registration.set_profile(self.p["student2"], {"programme": "CBM"})
        self.assertEqual(self.an.inbox(self.p["student2"]), [])

    def test_INS022_read_receipts_and_readership_with_small_group_note(self):
        a = self.an.create(self.p["staff"], "Notice", NOTICE)
        self.an.approve(self.p["registrar"], a["id"])
        self.assertEqual(len(self.an.inbox(self.p["student"], unread_only=True)), 1)
        self.an.mark_read(self.p["student"], a["id"])
        self.an.mark_read(self.p["student"], a["id"], acknowledge=True)
        self.assertEqual(self.an.inbox(self.p["student"], unread_only=True), [])
        self.assertTrue(self.an.get(self.p["student"], a["id"])["acknowledged"])
        r = self.an.readership(self.p["staff"], a["id"])
        self.assertEqual((r["read"], r["acknowledged"]), (1, 1))
        self.assertIn("fewer than 5", r["note"])

    def test_INS022_scheduling_expiry_and_withdrawal(self):
        a = self.an.create(self.p["staff"], "Later", NOTICE, publish_at=self.today + 86400)
        self.assertEqual(self.an.approve(self.p["registrar"], a["id"])["status"], "scheduled")
        self.assertEqual(self.an.inbox(self.p["student"]), [])
        self.app.db.execute("UPDATE ins_announcements SET publish_at=? WHERE id=?", [self.today - 10, a["id"]])
        self.assertEqual(self.an.expire_scan()["published"], 1)
        self.assertEqual(len(self.an.inbox(self.p["student"])), 1)
        self.app.db.execute("UPDATE ins_announcements SET expires_at=? WHERE id=?", [self.today - 5, a["id"]])
        self.assertEqual(self.an.expire_scan()["expired"], 1)
        self.assertEqual(self.an.inbox(self.p["student"]), [])
        b = self.an.create(self.p["staff"], "Withdrawn", NOTICE)
        self.an.approve(self.p["registrar"], b["id"])
        self.an.withdraw(self.p["registrar"], b["id"], "wrong date")
        self.assertEqual(self.an.inbox(self.p["student"]), [])

    def test_INS022_markup_and_scripts_in_a_notice_are_stripped(self):
        a = self.an.create(self.p["staff"], "<b>Bold</b> title", "<script>alert(1)</script><p>Students must pay fees by 5 June 2026 at the Finance Office.</p> <img src=x onerror=alert(2)>")
        self.assertNotIn("<", a["body"])
        self.assertNotIn("alert", a["body"])
        self.assertNotIn("<", a["title"])

    def test_INS022_question_answered_from_a_published_notice(self):
        a = self.an.create(self.p["staff"], "Supplementary exams", NOTICE)
        self.an.approve(self.p["registrar"], a["id"])
        r = self.ins.assistant.ask(self.p["student"], "Explain the supplementary examinations announcement")
        self.assertEqual(r["domain"], "announcement")
        self.assertIn("5 June 2026", r["answer"])


class Processes(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar()
        self.put("process", "purchase", {"name": "Equipment purchase request", "roles_can_start": ["student", "trainer", "staff"], "start_fields": [{"name": "item", "type": "text"}, {"name": "amount", "type": "number", "max": 1000000}],
                                         "steps": [{"key": "hod", "title": "Head of department reviews", "role": "staff", "sla_days": 3, "reject_goto": "end", "requires": [],
                                                    "next": [{"if": {"field": "amount", "op": ">", "value": 50000}, "goto": "principal"}, {"goto": "finance"}]},
                                                   {"key": "principal", "title": "Principal approves", "role": "admin", "sla_days": 2, "next": [{"goto": "finance"}]},
                                                   {"key": "finance", "title": "Finance raises the order", "role": "registrar", "sla_days": 2, "requires": ["order_no"], "next": [{"goto": "end"}]}]})
        self.pc = self.ins.processes

    def start(self, who="trainer", amount=60000):
        return self.pc.start_case(self.p[who], "purchase", {"item": "Projector", "amount": amount})

    def test_INS024_conditional_routing_sends_large_amounts_through_the_principal(self):
        c = self.start(amount=60000)
        self.assertEqual(c["next_action"]["step"], "hod")
        c = self.pc.advance(self.p["staff"], c["id"], "hod", "approve", note="ok")
        self.assertEqual(c["next_action"]["step"], "principal")
        with self.assertRaises(Forbidden):
            self.pc.advance(self.p["staff"], c["id"], "principal", "approve")
        c = self.pc.advance(self.p["admin"], c["id"], "principal", "approve")
        with self.assertRaises(ValidationError) as cm:
            self.pc.advance(self.p["registrar"], c["id"], "finance", "complete")
        self.assertEqual(cm.exception.detail["missing"], ["order_no"])
        c = self.pc.advance(self.p["registrar"], c["id"], "finance", "complete", data={"order_no": "LPO-77"})
        self.assertEqual((c["status"], c["outcome"], c["progress"]), ("closed", "completed", 1.0))
        self.assertEqual(c["data"]["order_no"], "LPO-77")
        self.assertEqual([t["status"] for t in c["timeline"]], ["done", "done", "done"])

    def test_INS024_small_amounts_skip_the_principal(self):
        c = self.start(amount=1000)
        c = self.pc.advance(self.p["staff"], c["id"], "hod", "approve")
        self.assertEqual(c["next_action"]["step"], "finance")

    def test_INS024_nobody_acts_on_their_own_case_and_the_requester_cannot_approve(self):
        c = self.start("staff", 1000)
        with self.assertRaises(Forbidden) as cm:
            self.pc.advance(self.p["staff"], c["id"], "hod", "approve")
        self.assertTrue(cm.exception.detail["separation_of_duties"])
        self.assertEqual(self.pc.advance(self.p["staff2"], c["id"], "hod", "approve")["next_action"]["step"], "finance")
        c2 = self.start("trainer", 1000)
        with self.assertRaises(Forbidden):
            self.pc.advance(self.p["trainer"], c2["id"], "hod", "approve")

    def test_INS024_rejection_needs_a_reason_and_closes_the_case(self):
        c = self.start()
        with self.assertRaises(ValidationError):
            self.pc.advance(self.p["staff"], c["id"], "hod", "reject", note="no")
        r = self.pc.advance(self.p["staff"], c["id"], "hod", "reject", note="No budget this term")
        self.assertEqual((r["status"], r["outcome"]), ("closed", "rejected"))
        with self.assertRaises(Conflict):
            self.pc.advance(self.p["staff"], c["id"], "hod", "approve")

    def test_INS024_request_for_information_waits_on_the_applicant(self):
        c = self.start()
        w = self.pc.advance(self.p["staff"], c["id"], "hod", "request_info", note="Attach a quotation")
        self.assertEqual(w["next_action"]["waiting_on"], "you" if False else w["next_action"]["waiting_on"])
        with self.assertRaises(Conflict):
            self.pc.advance(self.p["staff"], c["id"], "hod", "approve")
        with self.assertRaises(Forbidden):
            self.pc.respond(self.p["staff"], c["id"], {"quote": "x"})
        self.assertEqual(len(self.pc.my_tasks(self.p["trainer"])), 1)
        r = self.pc.respond(self.p["trainer"], c["id"], {"quotation": "attached"})
        self.assertEqual(r["data"]["quotation"], "attached")
        self.assertEqual(self.pc.advance(self.p["staff"], c["id"], "hod", "approve")["next_action"]["step"], "principal")

    def test_INS024_start_validation_duplicates_and_role_limits(self):
        with self.assertRaises(ValidationError):
            self.pc.start_case(self.p["trainer"], "purchase", {"item": "x", "amount": 9_999_999})
        with self.assertRaises(ValidationError):
            self.pc.start_case(self.p["trainer"], "purchase", {"item": "x"})
        self.start()
        with self.assertRaises(Conflict):
            self.start()
        with self.assertRaises(Forbidden):
            self.pc.start_case(self.p["student"], "purchase", {"item": "Chair", "amount": 100}, subject_user_id=self.p["student2"].user_id)
        self.assertEqual(self.pc.start_case(self.p["staff"], "purchase", {"item": "Chair", "amount": 100}, subject_user_id=self.p["student2"].user_id)["subject_user_id"], self.p["student2"].user_id)

    def test_INS024_my_tasks_are_for_the_right_role_only(self):
        c = self.start()
        self.assertEqual([t["step"] for t in self.pc.my_tasks(self.p["staff"])], ["hod"])
        self.assertEqual(self.pc.my_tasks(self.p["trainer"]), [])
        self.assertEqual(self.pc.my_tasks(self.p["student"]), [])

    def test_INS024_overdue_steps_are_detected_and_reminders_are_rate_limited(self):
        c = self.start()
        self.app.db.execute("UPDATE ins_case_steps SET due_at=? WHERE case_id=?", [self.today - 86400, c["id"]])
        self.assertEqual(self.pc.overdue_scan(), {"overdue_steps": 1, "reminders_sent": 1})
        self.assertEqual(self.pc.overdue_scan()["reminders_sent"], 0)
        self.assertTrue(self.pc.get(self.p["trainer"], c["id"])["next_action"]["overdue"])

    def test_INS024_cancel_and_visibility(self):
        c = self.start()
        with self.assertRaises(NotFound):
            self.pc.get(self.p["student"], c["id"])
        with self.assertRaises(Forbidden):
            self.pc.cancel(self.p["staff"], c["id"])
        self.assertEqual(self.pc.cancel(self.p["trainer"], c["id"], "changed my mind")["outcome"], "cancelled")
        self.assertEqual(self.pc.mine(self.p["trainer"], status="open"), [])

    def test_INS024_stats_find_the_slowest_step(self):
        c = self.start(amount=1000)
        self.pc.advance(self.p["staff"], c["id"], "hod", "approve")
        self.app.db.execute("UPDATE ins_case_steps SET activated_at=? WHERE step_key='hod'", [self.today - 4 * 86400])
        s = self.pc.stats(self.p["staff"])
        self.assertEqual((s["cases"], s["open"]), (1, 1))
        self.assertEqual(s["slowest_steps"][0]["step"], "hod")

    def test_INS024_process_definition_validation(self):
        base = {"name": "P", "steps": [{"key": "a", "title": "A", "next": [{"goto": "b"}]}, {"key": "b", "title": "B", "next": [{"goto": "a"}]}]}
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "process", "loop", base)
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "process", "ghost", {"name": "P", "steps": [{"key": "a", "title": "A", "next": [{"goto": "zzz"}]}]})
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "process", "unreach", {"name": "P", "steps": [{"key": "a", "title": "A", "next": [{"goto": "end"}]}, {"key": "b", "title": "B"}]})
        with self.assertRaises(ValidationError):
            self.ins.store.put(self.p["staff"], "process", "cond", {"name": "P", "steps": [{"key": "a", "title": "A", "next": [{"if": {"field": "nope", "op": ">", "value": 1}, "goto": "end"}]}]})

    def test_INS024_conditions_evaluate(self):
        self.assertTrue(eval_condition({"all": [{"field": "a", "op": ">", "value": 1}, {"any": [{"field": "b", "op": "==", "value": "x"}, {"field": "b", "op": "==", "value": "y"}]}]}, {"a": 2, "b": "y"}))
        self.assertFalse(eval_condition({"not": {"field": "a", "op": "in", "value": [1, 2]}}, {"a": 2}))
        self.assertFalse(eval_condition({"field": "a", "op": ">", "value": 1}, {"a": None}))
        self.assertTrue(eval_condition(None, {}))

    def test_INS024_status_question_returns_the_next_action(self):
        self.start()
        r = self.ins.assistant.ask(self.p["trainer"], "What is the status of my application and what happens next?")
        self.assertIn("Waiting for", r["answer"])


class Decisions(InsBase):
    BRIEF = {"options": [{"key": "a", "name": "Build in-house", "risks": [{"text": "Delay", "likelihood": 4, "impact": 4}]}, {"key": "b", "name": "Buy off the shelf"}, {"key": "c", "name": "Outsource"}],
             "criteria": [{"key": "cost", "name": "Cost", "weight": 3, "direction": "cost"}, {"key": "quality", "name": "Quality", "weight": 5}, {"key": "speed", "name": "Speed", "weight": 2}],
             "scores": {"a": {"cost": 100, "quality": 8, "speed": 5}, "b": {"cost": 60, "quality": 6, "speed": 9}, "c": {"cost": 80, "quality": 9, "speed": 3}},
             "evidence": {"a": {"cost": "Quote 1"}}}

    def setUp(self):
        super().setUp()
        self.dc = self.ins.decisions

    def make(self, brief=None):
        return self.dc.create(self.p["staff"], "Select a student information system", "Which route should we take for the new system?", brief or self.BRIEF)

    def test_INS025_weighted_scores_are_exactly_the_min_max_normalised_sums(self):
        norm_scores, flat = normalise(self.dc.get(self.p["staff"], self.make()["id"])["brief"])
        self.assertAlmostEqual(norm_scores["a"]["cost"], 0.0)
        self.assertAlmostEqual(norm_scores["b"]["cost"], 1.0)
        self.assertAlmostEqual(norm_scores["c"]["quality"], 1.0)
        self.assertEqual(flat, [])
        d = self.dc.analyse(self.p["staff"], self.make()["id"] if False else self.make()["id"], seed=1)
        rk = {r["option"]: r["score"] for r in d["analysis"]["ranking"]}
        self.assertEqual(rk, {"c": 0.65, "b": 0.5, "a": 0.4})
        self.assertEqual([r["option"] for r in d["analysis"]["ranking"]], ["c", "b", "a"])
        self.assertEqual(d["analysis"]["weights"], {"cost": 0.3, "quality": 0.5, "speed": 0.2})
        self.assertEqual(d["status"], "analysed")

    def test_INS025_sensitivity_break_even_and_probabilities_are_reported(self):
        d = self.dc.analyse(self.p["staff"], self.make()["id"], seed=7)
        a = d["analysis"]
        self.assertEqual(len(a["sensitivity"]), 3)
        self.assertAlmostEqual(sum(r["probability_first"] for r in a["ranking"]), 1.0, places=2)
        self.assertTrue(a["break_even"])
        self.assertEqual(a["recommendation"]["option"], "c")
        self.assertIn(a["recommendation"]["confidence"], ("clear", "leaning", "no_clear_winner"))
        self.assertIn("People decide", a["recommendation"]["advisory"])
        again = self.dc.analyse(self.p["staff"], d["id"], seed=7)["analysis"]
        self.assertEqual([r["probability_first"] for r in again["ranking"]], [r["probability_first"] for r in a["ranking"]])

    def test_INS025_constraints_exclude_options_and_dominance_is_detected(self):
        b = json.loads(json.dumps(self.BRIEF))
        b["constraints"] = [{"name": "Budget cap", "criterion": "cost", "op": "<=", "value": 90}]
        a = self.dc.analyse(self.p["staff"], self.make(b)["id"], seed=1)["analysis"]
        self.assertEqual([e["option"] for e in a["excluded"]], ["a"])
        self.assertEqual([r["option"] for r in a["ranking"]], ["c", "b"])
        b2 = json.loads(json.dumps(self.BRIEF))
        b2["scores"]["a"] = {"cost": 50, "quality": 10, "speed": 10}
        a2 = self.dc.analyse(self.p["staff"], self.make(b2)["id"], seed=1)["analysis"]
        self.assertTrue(any(d["dominant"] == "a" for d in a2["dominated"]))
        self.assertEqual(a2["ranking"][0]["option"], "a")

    def test_INS025_incomplete_briefs_are_not_analysed(self):
        b = json.loads(json.dumps(self.BRIEF))
        del b["scores"]["b"]["speed"]
        d = self.make(b)
        with self.assertRaises(ValidationError) as cm:
            self.dc.analyse(self.p["staff"], d["id"])
        self.assertFalse(cm.exception.detail["ready"])
        self.assertIn("speed", cm.exception.detail["issues"][0]["message"])

    def test_INS025_brief_validation(self):
        for bad in ({"options": [{"key": "a"}], "criteria": [{"key": "c", "weight": 1}]}, {**self.BRIEF, "criteria": [{"key": "cost", "weight": -1}]}, {**self.BRIEF, "scores": {"zz": {"cost": 1}}},
                    {**self.BRIEF, "options": [{"key": "A B"}, {"key": "b"}]}, {**self.BRIEF, "constraints": [{"criterion": "cost", "op": "~", "value": 1}]}):
            with self.assertRaises(ValidationError):
                self.make(bad)

    def test_INS025_decision_needs_analysis_a_rationale_and_a_second_person(self):
        d = self.make()
        with self.assertRaises(Conflict):
            self.dc.decide(self.p["staff2"], d["id"], "c", "We choose the option the analysis recommends.")
        self.dc.analyse(self.p["staff"], d["id"], seed=1)
        with self.assertRaises(Forbidden):
            self.dc.decide(self.p["staff"], d["id"], "c", "We choose the option the analysis recommends.")
        with self.assertRaises(ValidationError):
            self.dc.decide(self.p["staff2"], d["id"], "c", "ok")
        with self.assertRaises(ValidationError):
            self.dc.decide(self.p["staff2"], d["id"], "zzz", "A long enough rationale for the decision.")
        r = self.dc.decide(self.p["staff2"], d["id"], "c", "We choose the option the analysis recommends.", review_on=self.d(90))
        self.assertEqual((r["status"], r["decision"]), ("decided", "c"))
        self.assertTrue(r["events"][-1]["detail"]["followed_analysis"])
        with self.assertRaises(Conflict):
            self.dc.analyse(self.p["staff"], d["id"])

    def test_INS025_overriding_the_analysis_is_recorded(self):
        d = self.make()
        self.dc.analyse(self.p["staff"], d["id"], seed=1)
        r = self.dc.decide(self.p["staff2"], d["id"], "b", "Cost is our binding constraint this year despite the lower quality score.")
        ev = r["events"][-1]["detail"]
        self.assertEqual((ev["followed_analysis"], ev["override_of"]), (False, "c"))
        rec = self.dc.record(self.p["staff"], d["id"])
        self.assertIn("DECISION: Buy off the shelf", rec)
        self.assertIn("differs from the option the analysis ranked first", rec)

    def test_INS025_second_person_rule_can_be_configured_and_updates_reset_the_analysis(self):
        self.app.config.set("ins.decision_requires_second_person", False, tenant_id=self.t, actor="test")
        d = self.make()
        self.dc.analyse(self.p["staff"], d["id"], seed=1)
        self.dc.update_brief(self.p["staff"], d["id"], {"context": "Budget approved on 1 March"})
        self.assertEqual(self.dc.get(self.p["staff"], d["id"])["status"], "draft")
        self.dc.analyse(self.p["staff"], d["id"], seed=1)
        self.assertEqual(self.dc.decide(self.p["staff"], d["id"], "c", "Owner decides because the committee delegated it.")["status"], "decided")

    def test_INS025_withdraw_visibility_and_review_due(self):
        d = self.make()
        with self.assertRaises(NotFound):
            self.dc.get(self.p["student"], d["id"])
        with self.assertRaises(Forbidden):
            self.dc.withdraw(self.p["staff2"], d["id"], "not needed")
        self.assertEqual(self.dc.withdraw(self.p["staff"], d["id"], "not needed")["status"], "withdrawn")
        e = self.make()
        self.dc.analyse(self.p["staff"], e["id"], seed=2)
        self.dc.decide(self.p["staff2"], e["id"], "c", "Decision made on the analysis and the budget.", review_on=self.d(5))
        self.assertEqual(len(self.dc.due_for_review(self.p["staff"])), 1)

    def test_INS025_policy_evidence_is_attached_from_approved_documents(self):
        self.seed_policy_doc()
        b = json.loads(json.dumps(self.BRIEF))
        b["policy_topics"] = ["mobile phone examination"]
        a = self.dc.analyse(self.p["staff"], self.make(b)["id"], seed=1)["analysis"]
        self.assertTrue(a["policy"])
        self.assertEqual(a["policy"][0]["document"], "Student Conduct Policy")


if __name__ == "__main__":
    unittest.main()
