"""RES023-RES027, RES030, RES015/RES025 plumbing: workspace, collaboration, timeline, version control, archive and export, end to end through the REST API."""
from __future__ import annotations
import io
import json
import time
import unittest
import zipfile

from tests.doc_base import FEES
from tests.res_base import SOURCES, ResBase


class Workspace(ResBase):
    def test_RES024_projects_are_private_sources_get_stable_cite_keys_and_duplicates_are_refused(self):
        pid = self.project()
        self.assertEqual(self.c["s2"].get(f"/res/projects/{pid}")["status"], 404)
        srcs = self.add_sources(pid, keys=["mwangi2021", "otieno2018"])
        self.assertEqual((srcs["mwangi2021"]["cite_key"], srcs["otieno2018"]["cite_key"]), ("mwangi2021", "otieno2018"))
        dup = self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {**SOURCES["mwangi2021"][0], "title": "MOBILE MONEY AND SACCO LENDING IN KENYA"}})
        self.assertEqual((dup["status"], dup["json"]["error"]["detail"]["cite_key"]), (409, "mwangi2021"))
        same_doi = self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "A totally different title", "authors": ["X Y"], "year": "2020", "doi": "10.1234/jfe.2021.11"}})
        self.assertEqual(same_doi["status"], 409)
        clash = self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "Another paper by the same author", "authors": ["Peter Mwangi"], "year": "2021", "type": "journal", "container": "J"}})
        self.assertEqual(clash["json"]["data"]["cite_key"], "mwangi2021a")
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "", "authors": []}})["status"], 422)
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/sources", {"source": {"title": "x y z", "type": "carrier-pigeon"}})["status"], 422)
        got = self.ok(self.c["student"].get(f"/res/projects/{pid}/sources/mwangi2021")); self.assertEqual(got["authors"][0]["family"], "Mwangi")
        self.assertEqual(len(self.ok(self.c["student"].get(f"/res/projects/{pid}/sources", query="q=otieno"))), 2)
        self.ok(self.c["student"].put(f"/res/projects/{pid}/sources/mwangi2021/tags", {"tags": ["Core", "survey", "bad tag!"]}))
        self.assertEqual([s["cite_key"] for s in self.ok(self.c["student"].get(f"/res/projects/{pid}/sources", query="tag=core"))], ["mwangi2021"])

    def test_RES024_import_bibtex_ris_csl_and_from_documents_and_knowledge(self):
        pid = self.project()
        bib = "@article{a, author={Mwangi, Peter and Otieno, Mary}, title={SACCO lending}, journal={J Fin}, year={2020}, volume={3}, pages={1--9}, doi={10.1234/x.1}}\n@book{b, author={Kamau, John}, title={Savings Groups}, publisher={Oxford}, year={2018}}"
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/import", {"content": bib, "format": "bibtex"})); self.assertEqual([a["cite_key"] for a in r["added"]], ["mwangi2020", "kamau2018"])
        r2 = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/import", {"content": bib, "format": "bibtex"})); self.assertEqual((len(r2["added"]), len(r2["skipped"])), (0, 2))
        ris = "TY  - JOUR\nAU  - Njeri, Grace\nTI  - Training and savings\nT2  - East African Review\nPY  - 2015\nER  - \n"
        self.assertEqual(len(self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/import", {"content": ris, "format": "ris"}))["added"]), 1)
        d = self.up(text=FEES, filename="fees.txt")
        s = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/from-document", {"document_id": d["id"]}), 201); self.assertEqual(s["doc_file_id"], d["id"]); self.assertGreater(s["chars"], 500)
        self.assertEqual(self.c["s2"].post(f"/res/projects/{pid}/sources/from-document", {"document_id": d["id"]})["status"], 404)
        self.seed_knowledge()
        kid = self.c["student"].get("/knowledge/documents")["json"]["data"]
        kid = (kid if isinstance(kid, list) else kid["items"])[0]["id"]
        k = self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/from-knowledge", {"kno_document_id": kid}), 201); self.assertEqual(k["kno_document_id"], kid)

    def test_RES024_notes_wiki_links_tags_backlinks_and_search(self):
        pid = self.project(); self.add_sources(pid, keys=["mwangi2021"])
        n1 = self.ok(self.c["student"].post(f"/res/projects/{pid}/notes", {"title": "Idea", "body": "Compare with [[mwangi2021]] and the [[Plan]] #survey #kenya"}), 201)
        self.assertEqual(n1["tags"], ["kenya", "survey"]); self.assertEqual([(l["text"], l["resolved"], l["kind"]) for l in n1["links"]], [("mwangi2021", True, "source"), ("Plan", False, None)])
        self.ok(self.c["student"].post(f"/res/projects/{pid}/notes", {"title": "Plan", "body": "Steps"}), 201)
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/notes", {"title": "plan", "body": "x"})["status"], 409)
        plan = self.ok(self.c["student"].get(f"/res/projects/{pid}/notes/{self.ok(self.c['student'].get(f'/res/projects/{pid}/notes', query='q=Steps'))[0]['id']}")); self.assertEqual([b["title"] for b in plan["backlinks"]], ["Idea"])
        r = self.ok(self.c["student"].get(f"/res/projects/{pid}/search", query="q=stratified+random+sampling")); self.assertEqual(r["results"][0]["kind"], "source")
        self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/search", query="q=steps"))["results"][0]["kind"], "note")

    def test_RES024_overview_readiness_and_activity_feed(self):
        pid, _ = self.rich_project()
        o = self.ok(self.c["student"].get(f"/res/projects/{pid}/overview"))
        self.assertEqual((o["counts"]["sources"], o["sources_analysed"]), (5, 5)); self.assertTrue(next(r for r in o["readiness"] if r["check"] == "has_sources")["done"]); self.assertFalse(next(r for r in o["readiness"] if r["check"] == "has_research_questions")["done"])
        act = self.ok(self.c["student"].get(f"/res/projects/{pid}/activity", query="action=source")); self.assertTrue(all(a["action"].startswith("source") for a in act))
        self.ok(self.c["student"].call("PATCH", f"/res/projects/{pid}", {"settings": {"citation_style": "harvard"}}))
        self.assertEqual(self.c["student"].call("PATCH", f"/res/projects/{pid}", {"settings": {"citation_style": "bogus"}})["status"], 422)

    def test_RES024_confidential_documents_cannot_enter_a_shared_project(self):
        pid = self.project(); d = self.up(text="Salary payslip. Net pay: 50,000", filename="pay.txt", classification="confidential")
        self.ok(self.c["student"].post(f"/res/projects/{pid}/sources/from-document", {"document_id": d["id"]}), 201)
        self.assertEqual(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "viewer"})["status"], 422)
        pid2 = self.project(title="Second shared project"); self.ok(self.c["student"].put(f"/res/projects/{pid2}/members/{self.s2.user_id}", {"role": "viewer"}))
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid2}/sources/from-document", {"document_id": d["id"]})["status"], 422)


class Collaboration(ResBase):
    def test_RES026_roles_are_enforced_on_every_write(self):
        pid = self.project(); self.add_sources(pid, keys=["mwangi2021"])
        for who, role in (("s2", "viewer"),):
            self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": role}))
        self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.users['trainer'].user_id}", {"role": "commenter"}))
        self.assertEqual(self.c["s2"].get(f"/res/projects/{pid}/sources")["status"], 200)
        self.assertEqual(self.c["s2"].post(f"/res/projects/{pid}/notes", {"title": "x", "body": "y"})["status"], 403)
        self.assertEqual(self.c["s2"].post(f"/res/projects/{pid}/comments", {"target_kind": "project", "body": "hi"})["status"], 403)
        self.assertEqual(self.c["trainer"].post(f"/res/projects/{pid}/comments", {"target_kind": "project", "body": "hi"})["status"], 201)
        self.assertEqual(self.c["trainer"].post(f"/res/projects/{pid}/notes", {"title": "x", "body": "y"})["status"], 403)
        self.assertEqual(self.c["trainer"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "editor"})["status"], 403)
        self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "editor"}))
        self.assertEqual(self.c["s2"].post(f"/res/projects/{pid}/notes", {"title": "x", "body": "y"})["status"], 201)
        self.assertEqual(self.c["s2"].call("PATCH", f"/res/projects/{pid}", {"title": "Hijack"})["status"], 403)
        self.assertEqual(self.c["admin"].get(f"/res/projects/{pid}")["status"], 404)
        self.assertEqual(self.c["student"].put(f"/res/projects/{pid}/members/u_nobody", {"role": "viewer"})["status"], 404)
        self.ok(self.c["s2"].delete(f"/res/projects/{pid}/members/{self.s2.user_id}")); self.assertEqual(self.c["s2"].get(f"/res/projects/{pid}")["status"], 404)

    def test_RES026_comment_threads_mentions_and_notifications(self):
        pid = self.project(); src = self.add_sources(pid, keys=["mwangi2021"])["mwangi2021"]
        self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "commenter"}))
        c = self.ok(self.c["student"].post(f"/res/projects/{pid}/comments", {"target_kind": "source", "target_id": src["id"], "body": "Is the sample large enough, @Student Two?"}), 201)
        self.assertEqual(c["mentions"], [self.s2.user_id])
        n = self.ok(self.c["s2"].get("/res/notifications", query="unread=1")); self.assertEqual(n[0]["kind"], "comment")
        r = self.ok(self.c["s2"].post(f"/res/projects/{pid}/comments", {"target_kind": "source", "target_id": src["id"], "body": "Yes, n=384.", "parent_id": c["id"]}), 201)
        self.assertEqual(self.ok(self.c["student"].get("/res/notifications", query="unread=1"))[0]["kind"], "comment")
        th = self.ok(self.c["student"].get(f"/res/projects/{pid}/comments", query=f"target_kind=source&target_id={src['id']}")); self.assertEqual((len(th), len(th[0]["replies"])), (1, 1))
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/comments", {"target_kind": "source", "target_id": "rs_nope", "body": "x"})["status"], 404)
        self.assertEqual(self.c["s2"].call("PATCH", f"/res/projects/{pid}/comments/{c['id']}", {"resolved": True})["status"], 403)
        self.ok(self.c["student"].call("PATCH", f"/res/projects/{pid}/comments/{c['id']}", {"resolved": True}))
        self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/comments", query="unresolved=1")), [])
        self.assertEqual(self.ok(self.c["s2"].post("/res/notifications/read", {}))["marked"], 2); self.assertEqual(self.ok(self.c["s2"].get("/res/notifications", query="unread=1")), [])

    def test_RES026_review_requests_approve_or_request_changes(self):
        pid = self.project(); self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.users['trainer'].user_id}", {"role": "commenter"}))
        doc = self.ok(self.c["student"].post(f"/res/projects/{pid}/documents", {"title": "Draft", "content": "Intro text."}), 201)
        rq = self.ok(self.c["student"].post(f"/res/projects/{pid}/reviews", {"target_kind": "document", "target_id": doc["id"], "reviewer_id": self.users["trainer"].user_id, "message": "Please review"}), 201)
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/reviews", {"target_kind": "document", "target_id": doc["id"], "reviewer_id": self.users["student"].user_id})["status"], 422)
        self.assertEqual(self.ok(self.c["trainer"].get("/res/notifications"))[0]["kind"], "review.requested")
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/reviews/{rq['review_id']}", {"verdict": "approve"})["status"], 403)
        self.assertEqual(self.c["trainer"].post(f"/res/projects/{pid}/reviews/{rq['review_id']}", {"verdict": "changes_requested"})["status"], 422)
        self.ok(self.c["trainer"].post(f"/res/projects/{pid}/reviews/{rq['review_id']}", {"verdict": "changes_requested", "comment": "Add a methods section."}))
        self.assertEqual(self.c["trainer"].post(f"/res/projects/{pid}/reviews/{rq['review_id']}", {"verdict": "approve"})["status"], 409)
        self.assertEqual(self.ok(self.c["student"].get("/res/notifications"))[0]["kind"], "review.changes_requested")
        self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/reviews", query="status=changes_requested"))[0]["comment"], "Add a methods section.")

    def test_RES026_optimistic_locking_on_notes(self):
        pid = self.project(); self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "editor"}))
        n = self.ok(self.c["student"].post(f"/res/projects/{pid}/notes", {"title": "Shared", "body": "v1"}), 201)
        a = self.ok(self.c["s2"].call("PATCH", f"/res/projects/{pid}/notes/{n['id']}", {"body": "edit by s2", "expected_version": n["version"]}))
        stale = self.c["student"].call("PATCH", f"/res/projects/{pid}/notes/{n['id']}", {"body": "edit by student", "expected_version": n["version"]})
        self.assertEqual(stale["status"], 409); self.assertEqual(stale["json"]["error"]["detail"]["current"]["body"], "edit by s2")
        self.assertEqual(self.c["student"].call("PATCH", f"/res/projects/{pid}/notes/{n['id']}", {"body": "merged", "expected_version": a["version"]})["status"], 200)


class Timeline(ResBase):
    def plan(self, pid):
        self.ok(self.c["student"].put(f"/res/projects/{pid}/calendar", {"start_date": "2026-03-02", "deadline": "2026-03-20"}))
        t = lambda title, d, dep=(), **kw: self.ok(self.c["student"].post(f"/res/projects/{pid}/tasks", {"title": title, "duration_days": d, "depends_on": list(dep), **kw}), 201)["id"]
        a = t("Literature review", 3); b = t("Instrument design", 2, [a]); c = t("Data collection", 5, [a]); d = t("Analysis", 1, [b, c]); m = t("Submit draft", 0, [d], milestone=True)
        return a, b, c, d, m

    def test_RES023_critical_path_slack_and_working_calendar(self):
        pid = self.project(); a, b, c, d, m = self.plan(pid)
        s = self.ok(self.c["student"].get(f"/res/projects/{pid}/schedule")); by = {t["title"]: t for t in s["tasks"]}
        self.assertEqual((by["Literature review"]["es"], by["Literature review"]["ef"], by["Data collection"]["ef"], by["Analysis"]["es"], s["finish"]), ("2026-03-02", "2026-03-04", "2026-03-11", "2026-03-12", "2026-03-12"))
        self.assertEqual((by["Instrument design"]["slack_days"], by["Instrument design"]["critical"], by["Data collection"]["critical"]), (3, False, True)); self.assertEqual(s["critical_path"], [a, c, d, m]); self.assertTrue(s["deadline_ok"]); self.assertEqual(s["days_to_deadline"], 8)
        e = self.ok(self.c["student"].post(f"/res/projects/{pid}/tasks", {"title": "Fieldwork over Easter", "duration_days": 3, "start_date": "2026-04-02"}), 201)
        s2 = self.ok(self.c["student"].get(f"/res/projects/{pid}/schedule")); f = next(t for t in s2["tasks"] if t["id"] == e["id"]); self.assertEqual((f["es"], f["ef"]), ("2026-04-02", "2026-04-08"))
        hol = {h["date"]: h["name"] for h in self.ok(self.c["student"].get("/res/holidays/2026"))}; self.assertEqual((hol["2026-04-03"], hol["2026-04-06"], hol["2026-06-01"]), ("Good Friday", "Easter Monday", "Madaraka Day"))
        self.ok(self.c["student"].put(f"/res/projects/{pid}/calendar", {"kenya_holidays": False})); f2 = next(t for t in self.ok(self.c["student"].get(f"/res/projects/{pid}/schedule"))["tasks"] if t["id"] == e["id"]); self.assertEqual(f2["ef"], "2026-04-06")

    def test_RES023_cycles_are_rejected_and_rolled_back_and_dependencies_validated(self):
        pid = self.project(); a, b, c, d, m = self.plan(pid)
        r = self.c["student"].call("PATCH", f"/res/projects/{pid}/tasks/{a}", {"depends_on": [d]}); self.assertEqual(r["status"], 422); self.assertIn("cycle", r["json"]["error"]["message"])
        self.assertEqual(next(t for t in self.ok(self.c["student"].get(f"/res/projects/{pid}/tasks")) if t["id"] == a)["depends_on"], [])
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/tasks", {"title": "x", "depends_on": ["rt_nope"]})["status"], 404)
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/tasks", {"title": "x", "start_date": "03/04/2026"})["status"], 422)
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/tasks", {"title": "x", "assignee": self.s2.user_id})["status"], 422)
        self.ok(self.c["student"].delete(f"/res/projects/{pid}/tasks/{b}")); self.assertIn(a, next(t for t in self.ok(self.c["student"].get(f"/res/projects/{pid}/tasks")) if t["id"] == d)["depends_on"])

    def test_RES023_progress_projected_finish_deadline_risk_and_what_if(self):
        pid = self.project(); a, b, c, d, m = self.plan(pid)
        self.ok(self.c["student"].call("PATCH", f"/res/projects/{pid}/tasks/{a}", {"status": "done"}))
        p = self.ok(self.c["student"].get(f"/res/projects/{pid}/progress", query="as_of=2026-03-09"))
        self.assertGreater(p["percent_complete"], 0); self.assertEqual(p["slip_working_days"], 2); self.assertEqual([o["title"] for o in p["overdue"]], ["Instrument design"]); self.assertEqual(p["deadline_risk"], "tight")
        late = self.ok(self.c["student"].get(f"/res/projects/{pid}/progress", query="as_of=2026-03-19")); self.assertEqual(late["deadline_risk"], "overrun"); self.assertGreater(late["slip_working_days"], 0)
        w = self.ok(self.c["student"].post(f"/res/projects/{pid}/what-if", {"task_id": c, "delay_days": 4}))
        self.assertEqual((w["was_critical"], w["project_slip_working_days"], w["finish_after"], w["breaks_deadline"]), (True, 4, "2026-03-18", False)); self.assertEqual({t["title"] for t in w["affected_tasks"]}, {"Data collection", "Analysis", "Submit draft"})
        w2 = self.ok(self.c["student"].post(f"/res/projects/{pid}/what-if", {"task_id": b, "delay_days": 2})); self.assertEqual((w2["was_critical"], w2["project_slip_working_days"], w2["affected_tasks"][0]["title"]), (False, 0, "Instrument design"))
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/what-if", {"task_id": "rt_x", "delay_days": 1})["status"], 404)

    def test_RES023_baseline_variance_gantt_ics_and_reminders(self):
        pid = self.project(); a, b, c, d, m = self.plan(pid)
        self.ok(self.c["student"].post(f"/res/projects/{pid}/baselines", {"label": "approved plan"}), 201)
        self.ok(self.c["student"].call("PATCH", f"/res/projects/{pid}/tasks/{c}", {"duration_days": 8}))
        v = self.ok(self.c["student"].get(f"/res/projects/{pid}/variance", query="as_of=2026-03-02")); self.assertEqual((v["finish_variance_working_days"], v["baseline"]["label"]), (3, "approved plan"))
        g = self.ok(self.c["student"].get(f"/res/projects/{pid}/gantt")); self.assertEqual(g["bars"][0]["offset_days"], 0); self.assertTrue(any(bar["milestone"] for bar in g["bars"]))
        ics = self.c["student"].get(f"/res/projects/{pid}/timeline.ics")["raw"].decode(); self.assertTrue(ics.startswith("BEGIN:VCALENDAR\r\n")); self.assertEqual(ics.count("BEGIN:VEVENT"), 5); self.assertIn("SUMMARY:MILESTONE: Submit draft", ics); self.assertIn("DTSTART;VALUE=DATE:20260302", ics)
        self.assertTrue(all(len(l.encode()) <= 75 for l in ics.split("\r\n")))
        self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "editor"})); self.ok(self.c["student"].call("PATCH", f"/res/projects/{pid}/tasks/{b}", {"assignee": self.s2.user_id}))
        self.ok(self.c["s2"].post("/res/notifications/read", {}))
        r = self.ok(self.c["student"].post(f"/res/projects/{pid}/reminders", {"as_of": "2026-03-10", "notify": True}))
        self.assertEqual([o["title"] for o in r["overdue"]], ["Literature review", "Instrument design"]); self.assertEqual(r["notifications_sent"], 1); self.assertEqual(self.ok(self.c["s2"].get("/res/notifications", query="unread=1"))[0]["kind"], "task.overdue")
        self.assertEqual(self.c["viewer"].get(f"/res/projects/{pid}/schedule")["status"], 404) if "viewer" in self.c else None

    def test_RES023_empty_project_and_progress_updates(self):
        pid = self.project()
        self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/schedule"))["tasks"], []); self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}/progress"))["percent_complete"], 0.0)
        t = self.ok(self.c["student"].post(f"/res/projects/{pid}/tasks", {"title": "Write", "duration_days": 2}), 201)
        u = self.ok(self.c["student"].call("PATCH", f"/res/projects/{pid}/tasks/{t['id']}", {"progress": 0.5})); self.assertEqual((u["status"], u["progress"]), ("doing", 0.5))
        u2 = self.ok(self.c["student"].call("PATCH", f"/res/projects/{pid}/tasks/{t['id']}", {"progress": 1})); self.assertEqual(u2["status"], "done")
        self.assertEqual(self.c["student"].call("PATCH", f"/res/projects/{pid}/tasks/{t['id']}", {"progress": 2})["status"], 422); self.assertEqual(self.c["student"].call("PATCH", f"/res/projects/{pid}/tasks/{t['id']}", {"status": "flying"})["status"], 422)


class VersionControl(ResBase):
    BASE = "Title\nline one\nline two\nline three\nline four\n"

    def mkdoc(self, pid=None):
        pid = pid or self.project()
        return pid, self.ok(self.c["student"].post(f"/res/projects/{pid}/documents", {"title": "Proposal", "content": self.BASE, "kind": "proposal"}), 201)

    def test_RES027_commit_history_diff_revert_blame_and_optimistic_head(self):
        pid, d = self.mkdoc(); did, v1 = d["id"], d["head"]
        c2 = self.ok(self.c["student"].post(f"/res/documents/{did}/commits", {"content": self.BASE.replace("line two", "line 2 edited"), "message": "edit two", "expected_head": v1}), 201)
        stale = self.c["student"].post(f"/res/documents/{did}/commits", {"content": self.BASE + "more\n", "message": "stale", "expected_head": v1}); self.assertEqual((stale["status"], stale["json"]["error"]["detail"]["current_head"]), (409, c2["id"]))
        self.assertEqual(self.c["student"].post(f"/res/documents/{did}/commits", {"content": self.BASE.replace("line two", "line 2 edited"), "message": "same"})["status"], 422)
        h = self.ok(self.c["student"].get(f"/res/documents/{did}/history")); self.assertEqual([x["message"] for x in h], ["edit two", "Initial version"]); self.assertEqual(h[0]["stats"], {"added": 1, "removed": 1, "ratio": h[0]["stats"]["ratio"]})
        df = self.ok(self.c["student"].get(f"/res/documents/{did}/diff", query=f"a={v1}&b={c2['id']}&words=1")); self.assertIn("-line two", df["unified"]); self.assertIn("+line 2 edited", df["unified"]); self.assertTrue(any(w["op"] == "insert" for w in df["words"]))
        bl = self.ok(self.c["student"].get(f"/res/documents/{did}/blame")); self.assertEqual([(l["text"], l["message"]) for l in bl if l["line"] in (1, 3)], [("Title", "Initial version"), ("line 2 edited", "edit two")])
        rv = self.ok(self.c["student"].post(f"/res/documents/{did}/revert", {"version": v1}), 201); self.assertEqual(self.ok(self.c["student"].get(f"/res/documents/{did}"))["content"], self.BASE)
        self.assertEqual(self.c["s2"].get(f"/res/documents/{did}")["status"], 404); self.assertEqual(self.c["student"].post(f"/res/documents/{did}/commits", {"content": "x", "message": ""})["status"], 422)

    def test_RES027_branches_clean_three_way_merge_fast_forward_and_already_merged(self):
        pid, d = self.mkdoc(); did = d["id"]
        self.ok(self.c["student"].post(f"/res/documents/{did}/branches", {"name": "intro-edit"}), 201); self.assertEqual(self.c["student"].post(f"/res/documents/{did}/branches", {"name": "intro-edit"})["status"], 409)
        self.ok(self.c["student"].post(f"/res/documents/{did}/commits", {"content": self.BASE.replace("Title", "A Better Title"), "message": "title", "branch": "intro-edit"}), 201)
        ff = self.ok(self.c["student"].post(f"/res/documents/{did}/merge", {"source": "intro-edit"})); self.assertEqual(ff["status"], "fast_forward")
        self.assertEqual(self.ok(self.c["student"].post(f"/res/documents/{did}/merge", {"source": "intro-edit"}))["status"], "already_merged")
        self.ok(self.c["student"].post(f"/res/documents/{did}/branches", {"name": "method", "from_branch": "main"}), 201)
        self.ok(self.c["student"].post(f"/res/documents/{did}/commits", {"content": "A Better Title\nline one\nline two\nline three\nline FOUR by method\n", "message": "method", "branch": "method"}), 201)
        self.ok(self.c["student"].post(f"/res/documents/{did}/commits", {"content": "A Better Title\nline ONE on main\nline two\nline three\nline four\n", "message": "main edit"}), 201)
        m = self.ok(self.c["student"].post(f"/res/documents/{did}/merge", {"source": "method"})); self.assertEqual((m["status"], m["conflicts_resolved"]), ("merged", 0))
        self.assertEqual(self.ok(self.c["student"].get(f"/res/documents/{did}"))["content"], "A Better Title\nline ONE on main\nline two\nline three\nline FOUR by method\n")
        h = self.ok(self.c["student"].get(f"/res/documents/{did}/history")); self.assertTrue(h[0]["merge"]); br = {b["name"]: b for b in self.ok(self.c["student"].get(f"/res/documents/{did}/branches"))}; self.assertEqual(br["method"]["ahead_of_main"], 0)

    def test_RES027_conflicting_merge_is_not_committed_until_resolved(self):
        pid, d = self.mkdoc(); did = d["id"]
        self.ok(self.c["student"].post(f"/res/documents/{did}/branches", {"name": "other"}), 201)
        self.ok(self.c["student"].post(f"/res/documents/{did}/commits", {"content": self.BASE.replace("line two", "line two (main)"), "message": "m"}), 201)
        self.ok(self.c["student"].post(f"/res/documents/{did}/commits", {"content": self.BASE.replace("line two", "line two (other)"), "message": "o", "branch": "other"}), 201)
        head_before = self.ok(self.c["student"].get(f"/res/documents/{did}"))["version"]["id"]
        m = self.ok(self.c["student"].post(f"/res/documents/{did}/merge", {"source": "other"})); self.assertEqual((m["status"], m["conflicts"]), ("conflict", 1)); self.assertIn("<<<<<<< main", m["merged_text"]); self.assertIn(">>>>>>> other", m["merged_text"])
        self.assertEqual(self.ok(self.c["student"].get(f"/res/documents/{did}"))["version"]["id"], head_before)
        bad = self.c["student"].post(f"/res/documents/{did}/merge", {"source": "other", "resolution": m["merged_text"]}); self.assertEqual(bad["status"], 422)
        ok = self.ok(self.c["student"].post(f"/res/documents/{did}/merge", {"source": "other", "resolution": self.BASE.replace("line two", "line two (both)")})); self.assertEqual((ok["status"], ok["conflicts_resolved"]), ("merged", 1))
        self.assertEqual(self.c["student"].post(f"/res/documents/{did}/commits", {"content": "<<<<<<< x\na\n=======\nb\n>>>>>>> y\n", "message": "bad"})["status"], 422)

    def test_RES027_tags_permissions_and_archived_projects_are_read_only(self):
        pid, d = self.mkdoc(); did = d["id"]
        self.ok(self.c["student"].post(f"/res/documents/{did}/tags", {"name": "v1.0"}), 201); self.assertEqual(self.c["student"].post(f"/res/documents/{did}/tags", {"name": "v1.0"})["status"], 409)
        self.assertEqual(self.ok(self.c["student"].get(f"/res/documents/{did}"))["tags"]["v1.0"], d["head"])
        self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "viewer"}))
        self.assertEqual(self.c["s2"].get(f"/res/documents/{did}")["status"], 200); self.assertEqual(self.c["s2"].post(f"/res/documents/{did}/commits", {"content": "hack", "message": "x"})["status"], 403)
        self.ok(self.c["student"].post(f"/res/projects/{pid}/archive", {"force": True}), 201); self.assertEqual(self.c["student"].post(f"/res/documents/{did}/commits", {"content": "late edit", "message": "x"})["status"], 422)


class Archive(ResBase):
    def full(self):
        pid, srcs = self.rich_project()
        self.ok(self.c["student"].post(f"/res/projects/{pid}/questions", {"text": "What is the effect of mobile money use on savings among SACCO members in Thika?", "status": "selected"}), 201)
        self.ok(self.c["student"].post(f"/res/projects/{pid}/notes", {"title": "Insight", "body": "Mobile money matters for [[mwangi2021]]"}), 201)
        doc = self.ok(self.c["student"].post(f"/res/projects/{pid}/documents", {"title": "Final report", "content": "Report on mobile money and SACCO savings in Kenya.", "kind": "report"}), 201)
        self.ok(self.c["student"].post(f"/res/documents/{doc['id']}/commits", {"content": "Report on mobile money and SACCO savings in Kenya.\nSecond version.", "message": "v2"}), 201)
        return pid, srcs, doc

    def test_RES030_archive_snapshot_is_verifiable_makes_project_read_only_and_searchable(self):
        pid, srcs, doc = self.full()
        t = self.ok(self.c["student"].post(f"/res/projects/{pid}/tasks", {"title": "Open task"}), 201)
        self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/archive", {})["status"], 422)
        a = self.ok(self.c["student"].post(f"/res/projects/{pid}/archive", {"force": True, "retention_years": 7, "tags": ["Finance", "SACCO"]}), 201)
        self.assertEqual((a["counts"]["sources"], a["counts"]["documents"], a["counts"]["versions"]), (5, 1, 2)); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/archive", {"force": True})["status"], 409)
        self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{pid}"))["status"], "archived"); self.assertEqual(self.c["student"].post(f"/res/projects/{pid}/notes", {"title": "late", "body": "x"})["status"], 422)
        v = self.ok(self.c["student"].get(f"/res/archives/{a['id']}/verify")); self.assertTrue(v["ok"]); self.assertEqual(v["actual"], a["sha256"])
        r = self.ok(self.c["student"].get("/res/archives/search", query="q=mobile+money+savings")); self.assertEqual(r["results"][0]["id"], a["id"]); self.assertIn("savings", r["results"][0]["snippet"].lower())
        self.assertEqual(self.ok(self.c["s2"].get("/res/archives", query="scope=all")), []); self.assertEqual(self.c["s2"].get(f"/res/archives/{a['id']}")["status"], 404)
        dl = json.loads(self.c["student"].get(f"/res/archives/{a['id']}/download")["raw"]); self.assertEqual(len(dl["snapshot"]["sources"]), 5)
        self.app.db.execute("UPDATE res_archives SET sha256='0000' WHERE id=?", [a["id"]]); self.assertFalse(self.ok(self.c["student"].get(f"/res/archives/{a['id']}/verify"))["ok"])

    def test_RES030_publishing_needs_staff_blocks_confidential_and_shows_the_college_a_read_only_view(self):
        pid, srcs, doc = self.full(); a = self.ok(self.c["student"].post(f"/res/projects/{pid}/archive", {"force": True}), 201)
        self.assertEqual(self.c["student"].post(f"/res/archives/{a['id']}/publish", {})["status"], 403)
        self.assertEqual(self.c["staff"].post(f"/res/archives/{a['id']}/publish", {})["status"], 404)
        self.app.db.execute("UPDATE res_archives SET manifest=REPLACE(manifest, '\"members\":', '\"members\":') WHERE id=?", [a["id"]])
        man = json.loads(self.app.db.one("SELECT manifest FROM res_archives WHERE id=?", [a["id"]])["manifest"]); man["members"].append(self.users["staff"].user_id)
        self.app.db.execute("UPDATE res_archives SET manifest=? WHERE id=?", [json.dumps(man), a["id"]])
        p = self.ok(self.c["staff"].post(f"/res/archives/{a['id']}/publish", {})); self.assertEqual(p["state"], "published"); self.assertEqual(self.c["staff"].post(f"/res/archives/{a['id']}/publish", {})["status"], 409)
        got = self.ok(self.c["s2"].get(f"/res/archives/{a['id']}")); self.assertEqual(got["state"], "published"); self.assertEqual(self.ok(self.c["s2"].get("/res/archives", query="scope=college"))[0]["id"], a["id"])
        dl = json.loads(self.c["s2"].get(f"/res/archives/{a['id']}/download")["raw"]); self.assertTrue(all(len(s["text"]) <= 2000 for s in dl["snapshot"]["sources"]))
        self.ok(self.c["staff"].post(f"/res/archives/{a['id']}/unpublish", {})); self.assertEqual(self.c["s2"].get(f"/res/archives/{a['id']}")["status"], 404)
        pid2 = self.project(title="Confidential research project"); d = self.up(text="Salary payslip. Net pay: 1", filename="p.txt", classification="confidential"); self.ok(self.c["student"].post(f"/res/projects/{pid2}/sources/from-document", {"document_id": d["id"]}), 201)
        a2 = self.ok(self.c["student"].post(f"/res/projects/{pid2}/archive", {"force": True}), 201); man2 = json.loads(self.app.db.one("SELECT manifest FROM res_archives WHERE id=?", [a2["id"]])["manifest"]); man2["members"].append(self.users["staff"].user_id)
        self.app.db.execute("UPDATE res_archives SET manifest=? WHERE id=?", [json.dumps(man2), a2["id"]]); self.assertEqual(self.c["staff"].post(f"/res/archives/{a2['id']}/publish", {})["status"], 422)

    def test_RES030_restore_creates_a_new_project_with_history_and_provenance(self):
        pid, srcs, doc = self.full(); a = self.ok(self.c["student"].post(f"/res/projects/{pid}/archive", {"force": True}), 201)
        r = self.ok(self.c["student"].post(f"/res/archives/{a['id']}/restore", {"title": "Phase 2"}), 201); new = r["project_id"]; self.assertNotEqual(new, pid); self.assertEqual((r["sources"], r["documents"]), (5, 1))
        self.assertEqual(self.ok(self.c["student"].get(f"/res/projects/{new}"))["settings"]["restored_from"], a["id"]); self.assertEqual(len(self.ok(self.c["student"].get(f"/res/projects/{new}/sources"))), 5)
        self.assertEqual(len(self.ok(self.c["student"].get(f"/res/projects/{new}/evidence"))), len(self.ok(self.c["student"].get(f"/res/projects/{pid}/evidence"))))
        nd = self.ok(self.c["student"].get(f"/res/projects/{new}/documents"))[0]; self.assertEqual(len(self.ok(self.c["student"].get(f"/res/documents/{nd['id']}/history"))), 2)
        self.ok(self.c["student"].post(f"/res/projects/{new}/notes", {"title": "continue", "body": "x"}), 201)
        self.assertEqual(self.c["s2"].post(f"/res/archives/{a['id']}/restore", {})["status"], 404)

    def test_RES030_retention_legal_hold_and_purge_by_admin_only(self):
        pid, _, _ = self.full(); a = self.ok(self.c["student"].post(f"/res/projects/{pid}/archive", {"force": True, "retention_years": 1}), 201)
        pid2 = self.project(title="Held project"); a2 = self.ok(self.c["student"].post(f"/res/projects/{pid2}/archive", {"force": True, "retention_years": 1, "hold": True}), 201)
        far = time.time() + 2 * 365 * 86400
        self.assertEqual(self.c["student"].post("/res/archives/purge", {"as_of": far})["status"], 403)
        dry = self.ok(self.c["admin"].post("/res/archives/purge", {"as_of": far})); self.assertEqual((dry["dry_run"], dry["would_purge"], dry["on_legal_hold"]), (True, [a["id"]], [a2["id"]]))
        self.assertTrue(self.ok(self.c["student"].get(f"/res/archives/{a['id']}/verify"))["ok"])
        done = self.ok(self.c["admin"].post("/res/archives/purge", {"as_of": far, "dry_run": False})); self.assertEqual(done["purged"], [a["id"]]); self.assertEqual(self.c["student"].get(f"/res/archives/{a['id']}")["status"], 404)
        self.ok(self.c["admin"].put(f"/res/archives/{a2['id']}/hold", {"hold": False})); self.assertEqual(self.ok(self.c["admin"].post("/res/archives/purge", {"as_of": far, "dry_run": False}))["purged"], [a2["id"]])


class Export(ResBase):
    def test_RES025_export_bundle_has_every_format_a_valid_manifest_and_matching_checksums(self):
        import hashlib, docx, openpyxl, pypdf
        pid, srcs = self.rich_project(); self.ok(self.c["student"].post(f"/res/projects/{pid}/documents", {"title": "Report", "content": "# Report\n\n## Introduction\n\nMobile money matters [mwangi2021].\n\n## References\n\nplaceholder", "kind": "report"}), 201)
        self.ok(self.c["student"].post(f"/res/projects/{pid}/tasks", {"title": "Write up", "duration_days": 2}), 201); self.ok(self.c["student"].post(f"/res/projects/{pid}/notes", {"title": "Idea", "body": "note body"}), 201)
        r = self.c["student"].get(f"/res/projects/{pid}/export"); self.assertEqual(r["status"], 200)
        z = zipfile.ZipFile(io.BytesIO(r["raw"])); names = set(z.namelist())
        self.assertTrue({"report.md", "report.html", "report.docx", "report.pdf", "references.bib", "references.ris", "references.csl.json", "sources.csv", "evidence.csv", "annotated_bibliography.md", "notes.md", "timeline.ics", "research_log.md", "manifest.json"} <= names)
        man = json.loads(z.read("manifest.json")); self.assertEqual(man["counts"]["sources"], 5)
        for n, info in man["files"].items():
            self.assertEqual(hashlib.sha256(z.read(n)).hexdigest(), info["sha256"], n)
        self.assertIn("Mobile money matters", docx.Document(io.BytesIO(z.read("report.docx"))).paragraphs[2].text + docx.Document(io.BytesIO(z.read("report.docx"))).paragraphs[3].text)
        self.assertIn("Report", pypdf.PdfReader(io.BytesIO(z.read("report.pdf"))).pages[0].extract_text())
        self.assertEqual(len([l for l in z.read("sources.csv").decode().splitlines()]), 6); self.assertIn("@article{mwangi2021", z.read("references.bib").decode())
        self.assertEqual(len(self.ok(self.c["student"].get(f"/res/projects/{pid}/exports"))), 1)
        only = zipfile.ZipFile(io.BytesIO(self.c["student"].get(f"/res/projects/{pid}/export", query="formats=md")["raw"])); self.assertIn("report.md", only.namelist()); self.assertNotIn("report.pdf", only.namelist())
        self.assertEqual(self.c["student"].get(f"/res/projects/{pid}/export", query="formats=exe")["status"], 422); self.assertEqual(self.c["s2"].get(f"/res/projects/{pid}/export")["status"], 404)

    def test_RES025_viewer_can_export_an_existing_report_but_cannot_generate_one(self):
        pid = self.project(); self.add_sources(pid, keys=["mwangi2021"]); self.ok(self.c["student"].put(f"/res/projects/{pid}/members/{self.s2.user_id}", {"role": "viewer"}))
        self.assertEqual(self.c["s2"].get(f"/res/projects/{pid}/export")["status"], 422)
        self.ok(self.c["student"].post(f"/res/projects/{pid}/documents", {"title": "R", "content": "# R\n\nText", "kind": "report"}), 201)
        self.assertEqual(self.c["s2"].get(f"/res/projects/{pid}/export")["status"], 200)


if __name__ == "__main__":
    unittest.main()
