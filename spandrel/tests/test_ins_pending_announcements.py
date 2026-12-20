"""Approvers must be able to find announcements waiting for approval, and the author must not be able to approve their own."""
from tests.ins_base import InsBase

BODY = "Exams begin on Monday. Please check your timetable carefully."


class PendingAnnouncements(InsBase):
    def make(self, role="staff"):
        r = self.c[role].post("/ins/announcements", {"title": "Exam week", "body": BODY})
        self.assertEqual(r["status"], 201, r["json"])
        return r["json"]["data"]["id"]

    def pending(self, role):
        r = self.c[role].get("/ins/announcements/pending")
        self.assertEqual(r["status"], 200, r["json"])
        return r["json"]["data"]["pending"]

    def test_INS022_approver_sees_everyones_drafts_author_sees_own(self):
        aid = self.make("staff")
        self.assertEqual([p["id"] for p in self.pending("registrar")], [aid])
        self.assertFalse(self.pending("registrar")[0]["own"])
        self.assertEqual([p["id"] for p in self.pending("staff")], [aid])
        self.assertTrue(self.pending("staff")[0]["own"])

    def test_INS022_other_managers_do_not_see_someone_elses_draft(self):
        self.make("registrar")
        self.assertEqual(self.pending("staff"), [])

    def test_INS022_students_cannot_list_drafts(self):
        self.assertEqual(self.c["student"].get("/ins/announcements/pending")["status"], 403)

    def test_INS022_author_cannot_approve_own_and_published_leaves_the_list(self):
        aid = self.make("registrar")
        self.assertEqual(self.c["registrar"].post(f"/ins/announcements/{aid}/approve", {})["status"], 403)
        aid2 = self.make("staff")
        self.assertEqual(self.c["registrar"].post(f"/ins/announcements/{aid2}/approve", {})["status"], 200)
        self.assertNotIn(aid2, [p["id"] for p in self.pending("registrar")])
