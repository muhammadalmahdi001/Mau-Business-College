"""Batch 31: IN001 LMS integration, file exchange only (the same approach as IN002): no LTI, no live connection to a learning management system.

A unit of the Lab is linked to a course of the LMS by the course's own id. For a linked unit the Lab writes a gradebook CSV that the LMS can import
(generic, Moodle-style or Canvas-style column headings): one row per student who has evidence or an assessment attempt in the unit, one column per
competency of the unit (NOT_STARTED / IN_PROGRESS / PENDING_ASSESSMENT / NOT_YET_COMPETENT / COMPETENT, exactly as the Lab's competency service reports it), and a percentage of competencies achieved.
Cells that begin with a formula character are defanged. Students are matched on the e-mail address the Lab holds and the admission number of the linked
student-information record (IN002) when there is one. Nothing is read back from the LMS.
"""

import csv
import io

from ..audit import record
from ..errors import Conflict, NotFound, ValidationFailed
from ..security import require, require_institution
from .integrations_offline import _safe, _text

LAYOUTS = {
    "generic": ("student_email", "student_name", "admission_no"),
    "moodle": ("Email address", "Full name", "ID number"),
    "canvas": ("SIS Login ID", "Student", "SIS User ID"),
}


class LmsService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    def _staff(self, actor):
        if actor is None or actor.kind != "human":
            raise ValidationFailed("the gradebook is managed by signed-in staff")
        require(actor, "cohort.manage")
        return require_institution(actor)

    def link_course(self, actor, unit_id, lms_course_id, lms_name=""):
        inst = self._staff(actor)
        cid, nm = (
            _text(lms_course_id, "lms_course_id", 100),
            _text(lms_name, "lms_name", 200, required=False) or "",
        )
        if not self.db.one(
            "SELECT 1 x FROM units WHERE id=? AND institution_id=?", (unit_id, inst)
        ):
            raise NotFound("unit")
        other = self.db.one(
            "SELECT unit_id FROM lms_links WHERE institution_id=? AND lms_course_id=? AND unit_id<>?",
            (inst, cid, unit_id),
        )
        if other:
            raise Conflict("that LMS course is already linked to another unit")
        with self.db.tx():
            self.db.run(
                "INSERT INTO lms_links(institution_id,unit_id,lms_course_id,lms_name,linked_by,created_at) VALUES(?,?,?,?,?,datetime('now')) "
                "ON CONFLICT(institution_id,unit_id) DO UPDATE SET lms_course_id=excluded.lms_course_id, lms_name=excluded.lms_name, linked_by=excluded.linked_by",
                (inst, unit_id, cid, nm, actor.user_id),
            )
            record(self.db, actor, "lms.link", "unit", unit_id, {"lms_course_id": cid})
        return {"unit_id": unit_id, "lms_course_id": cid, "lms_name": nm}

    def list_links(self, actor):
        inst = self._staff(actor)
        return self.db.all(
            "SELECT l.unit_id, u.code AS unit_code, l.lms_course_id, l.lms_name FROM lms_links l JOIN units u ON u.id=l.unit_id WHERE l.institution_id=? ORDER BY u.code",
            (inst,),
        )

    def unlink_course(self, actor, unit_id):
        inst = self._staff(actor)
        with self.db.tx():
            if not self.db.run(
                "DELETE FROM lms_links WHERE institution_id=? AND unit_id=?",
                (inst, unit_id),
            ).rowcount:
                raise NotFound("link")
            record(self.db, actor, "lms.unlink", "unit", unit_id, {})
        return {"unit_id": unit_id, "linked": False}

    def export_gradebook(self, actor, unit_id, layout="generic"):
        inst = self._staff(actor)
        require(actor, "assessment.read_all")
        if layout not in LAYOUTS:
            raise ValidationFailed("layout must be one of " + ", ".join(LAYOUTS))
        link = self.db.one(
            "SELECT * FROM lms_links WHERE institution_id=? AND unit_id=?",
            (inst, unit_id),
        )
        if not link:
            raise Conflict("link the unit to an LMS course first")
        comps = self.db.all(
            "SELECT id,code,title FROM competencies WHERE institution_id=? AND unit_id=? ORDER BY code",
            (inst, unit_id),
        )
        if not comps:
            raise Conflict("the unit has no competencies")
        ids = [c["id"] for c in comps]
        q = ",".join("?" * len(ids))
        sids = {
            r["student_id"]
            for r in self.db.all(
                f"SELECT DISTINCT student_id FROM evidence WHERE institution_id=? AND competency_id IN ({q})",
                (inst, *ids),
            )
        }
        sids |= {
            r["student_id"]
            for r in self.db.all(
                f"SELECT DISTINCT student_id FROM assessment_attempts WHERE institution_id=? AND competency_id IN ({q})",
                (inst, *ids),
            )
        }
        users = {
            u["id"]: u
            for u in self.db.all(
                "SELECT id,email,name FROM users WHERE institution_id=? AND role='student' AND active=1",
                (inst,),
            )
            if u["id"] in sids
        }
        adm = {
            r["user_id"]: r["admission_no"]
            for r in self.db.all(
                "SELECT user_id,admission_no FROM sis_records WHERE institution_id=? AND user_id IS NOT NULL",
                (inst,),
            )
        }
        h = LAYOUTS[layout]
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(
            [
                *h,
                *[
                    f"{c['code']} {c['title']}" if layout != "generic" else c["code"]
                    for c in comps
                ],
                "Percent achieved" if layout != "generic" else "percent_achieved",
            ]
        )
        rows = 0
        for u in sorted(users.values(), key=lambda x: (x["email"], x["id"])):
            st = [self.v.competency._status(u["id"], c["id"]) for c in comps]
            done = sum(1 for s in st if s == "COMPETENT")
            w.writerow(
                [
                    _safe(u["email"]),
                    _safe(u["name"]),
                    _safe(adm.get(u["id"], "")),
                    *st,
                    done * 100 // len(comps),
                ]
            )
            rows += 1
        record(
            self.db,
            actor,
            "lms.export_gradebook",
            "unit",
            unit_id,
            {"rows": rows, "layout": layout},
        )
        return buf.getvalue()
