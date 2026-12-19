"""Batch 50 - closing the file-exchange gaps in the integrations that stayed partial.

IN007 LiveAttendance   who joined a live session (self check-in inside the session window, or marked by staff), minutes seen, late flag, report.
IN008 LibraryLending   physical copies of a catalogue item, loans with a due date, renewals, returns, holds queue, overdue list.
IN002 SisSchedule      scheduled roster sync from a drop folder (`VBL_SIS_DROP_DIR/<institution id>/roster.csv`) and a policy for rows absent from the file.
IN001 LmsGrades        read a grades CSV exported by the LMS back in, match students, and reconcile it with the Lab's own competency percentage.
Nothing here reaches out to a network. An LMS grade never changes a competency status: assessors decide, the Lab only reports the difference.
"""

import csv, hashlib, io, os, re
from datetime import datetime, timedelta, timezone

from ..audit import record
from ..db import dumps, loads, new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import Actor, require, require_institution
from .integrations_offline import _safe, _text

UTC = timezone.utc


def _iso(dt):
    return dt.astimezone(UTC).isoformat(timespec="microseconds")


def _parse(s):
    """A stored moment or a session start ('YYYY-MM-DDTHH:MM[:SS][zone]'); no zone means UTC."""
    d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=UTC)


class _Clocked:
    """The clock is a method so tests can move time; the real one is UTC now."""

    def __init__(self, v):
        self.v, self.db = v, v.db
        self.clock = lambda: datetime.now(UTC)

    def _staff(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("signed-in staff only")
        require(actor, "company.manage")
        return require_institution(actor)

    def _student(self, actor, what):
        inst = require_institution(actor)
        if actor.kind != "human" or actor.role != "student":
            raise Forbidden(f"{what} is for students")
        return inst


# ============================================================================================ IN007 live-session attendance
OPENS_BEFORE_MIN, CLOSES_AFTER_H, LATE_AFTER_MIN = 15, 12, 10


class LiveAttendance(_Clocked):
    def _live(self, inst, video_id, published_only=False):
        r = self.db.one(
            "SELECT * FROM video_resources WHERE id=? AND institution_id=?",
            (video_id, inst),
        )
        if not r or (published_only and r["status"] != "PUBLISHED"):
            raise NotFound("live session")
        if r["kind"] != "LIVE":
            raise Conflict("attendance is kept for live sessions only")
        return r

    def check_in(self, actor, video_id):
        """A student's own check-in. Repeating it is a heartbeat: it moves `last_seen` and the minutes. Allowed from 15 minutes before the start to 12 hours after."""
        inst = self._student(actor, "check-in")
        v = self._live(inst, video_id, published_only=True)
        t, start = self.clock(), _parse(v["starts_at"])
        if t < start - timedelta(minutes=OPENS_BEFORE_MIN):
            raise Conflict(
                f"check-in opens {OPENS_BEFORE_MIN} minutes before the session starts"
            )
        if t > start + timedelta(hours=CLOSES_AFTER_H):
            raise Conflict(
                "this session has ended; ask your trainer to record your attendance"
            )
        old = self.db.one(
            "SELECT * FROM live_attendance WHERE video_id=? AND student_id=?",
            (video_id, actor.user_id),
        )
        if old and old["source"] == "STAFF" and not old["present"]:
            raise Conflict(
                "your trainer recorded you as absent; ask them to correct it"
            )
        first = _parse(old["first_seen"]) if old else t
        minutes = min(CLOSES_AFTER_H * 60, int((t - first).total_seconds() // 60))
        with self.db.tx():
            self.db.run(
                "INSERT INTO live_attendance(video_id,student_id,institution_id,first_seen,last_seen,minutes,present,source,marked_by,note,updated_at) VALUES (?,?,?,?,?,?,1,'SELF',NULL,NULL,?) "
                "ON CONFLICT(video_id,student_id) DO UPDATE SET last_seen=excluded.last_seen,minutes=excluded.minutes,present=1,updated_at=excluded.updated_at",
                (video_id, actor.user_id, inst, _iso(first), _iso(t), minutes, _iso(t)),
            )
            if not old:
                record(self.db, actor, "attendance.check_in", "video", video_id, {})
        return self._row(
            self.db.one(
                "SELECT * FROM live_attendance WHERE video_id=? AND student_id=?",
                (video_id, actor.user_id),
            ),
            start,
        )

    def mark(self, actor, video_id, student_id, present, note=None):
        """Staff record or correct attendance (also after the session closed). A staff entry wins over a self check-in."""
        inst = self._staff(actor)
        v = self._live(inst, video_id)
        if not isinstance(present, bool):
            raise ValidationFailed("present must be true or false")
        note = _text(note, "note", 300, required=False)
        if not self.db.one(
            "SELECT 1 x FROM users WHERE id=? AND institution_id=? AND role='student'",
            (student_id, inst),
        ):
            raise NotFound("student")
        t, start = self.clock(), _parse(v["starts_at"])
        old = self.db.one(
            "SELECT * FROM live_attendance WHERE video_id=? AND student_id=?",
            (video_id, student_id),
        )
        with self.db.tx():
            self.db.run(
                "INSERT INTO live_attendance(video_id,student_id,institution_id,first_seen,last_seen,minutes,present,source,marked_by,note,updated_at) VALUES (?,?,?,?,?,?,?,'STAFF',?,?,?) "
                "ON CONFLICT(video_id,student_id) DO UPDATE SET present=excluded.present,source='STAFF',marked_by=excluded.marked_by,note=excluded.note,updated_at=excluded.updated_at",
                (
                    video_id,
                    student_id,
                    inst,
                    _iso(start),
                    _iso(start),
                    old["minutes"] if old else 0,
                    int(present),
                    actor.user_id,
                    note,
                    _iso(t),
                ),
            )
            record(
                self.db,
                actor,
                "attendance.mark",
                "video",
                video_id,
                {"student": student_id, "present": present},
            )
        return self._row(
            self.db.one(
                "SELECT * FROM live_attendance WHERE video_id=? AND student_id=?",
                (video_id, student_id),
            ),
            start,
        )

    @staticmethod
    def _row(r, start):
        late = (
            bool(r["present"])
            and r["source"] == "SELF"
            and _parse(r["first_seen"]) > start + timedelta(minutes=LATE_AFTER_MIN)
        )
        return {
            "video_id": r["video_id"],
            "student_id": r["student_id"],
            "present": bool(r["present"]),
            "source": r["source"],
            "first_seen": r["first_seen"],
            "last_seen": r["last_seen"],
            "minutes": r["minutes"],
            "late": late,
            "note": r["note"],
        }

    def report(self, actor, video_id):
        inst = self._staff(actor)
        require(actor, "assessment.read_all")
        v = self._live(inst, video_id)
        start = _parse(v["starts_at"])
        rows = [
            self._row(r, start)
            for r in self.db.all(
                "SELECT * FROM live_attendance WHERE video_id=? AND institution_id=? ORDER BY first_seen,student_id",
                (video_id, inst),
            )
        ]
        names = {
            u["id"]: u
            for u in self.db.all(
                "SELECT id,name,email FROM users WHERE institution_id=? AND role='student'",
                (inst,),
            )
        }
        for r in rows:
            u = names.get(r["student_id"], {})
            r["name"], r["email"] = u.get("name"), u.get("email")
        return {
            "video_id": video_id,
            "title": v["title"],
            "starts_at": v["starts_at"],
            "present": sum(1 for r in rows if r["present"]),
            "absent": sum(1 for r in rows if not r["present"]),
            "late": sum(1 for r in rows if r["late"]),
            "items": rows,
        }

    def report_csv(self, actor, video_id):
        rep = self.report(actor, video_id)
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(
            [
                "student_email",
                "student_name",
                "present",
                "late",
                "minutes",
                "source",
                "first_seen",
            ]
        )
        for r in rep["items"]:
            w.writerow(
                [
                    _safe(r["email"]),
                    _safe(r["name"]),
                    int(r["present"]),
                    int(r["late"]),
                    r["minutes"],
                    r["source"],
                    r["first_seen"],
                ]
            )
        record(
            self.db,
            actor,
            "attendance.export",
            "video",
            video_id,
            {"rows": len(rep["items"])},
        )
        return buf.getvalue()

    def mine(self, actor):
        inst = require_institution(actor)
        out = []
        for r in self.db.all(
            "SELECT a.*,v.title,v.starts_at FROM live_attendance a JOIN video_resources v ON v.id=a.video_id WHERE a.student_id=? AND a.institution_id=? ORDER BY v.starts_at DESC",
            (actor.user_id, inst),
        ):
            x = self._row(r, _parse(r["starts_at"]))
            x["title"] = r["title"]
            x["starts_at"] = r["starts_at"]
            out.append(x)
        return out


# ============================================================================================ IN008 library lending
LENDABLE = ("BOOK", "STANDARD", "REPORT")
MAX_OPEN_LOANS, MAX_RENEWALS, DEFAULT_DAYS = 5, 2, 14


class LibraryLending(_Clocked):
    def _item(self, inst, item_id):
        r = self.db.one(
            "SELECT * FROM library_items WHERE id=? AND institution_id=? AND status='ACTIVE'",
            (item_id, inst),
        )
        if not r:
            raise NotFound("catalogue item")
        return r

    def _days(self, days):
        if days is None:
            return DEFAULT_DAYS
        if not isinstance(days, int) or isinstance(days, bool) or not 1 <= days <= 60:
            raise ValidationFailed("days must be a whole number from 1 to 60")
        return days

    def _free(self, item_id):
        """Copies on the shelf that no one is holding for. A READY hold keeps one copy back."""
        avail = self.db.one(
            "SELECT COUNT(*) n FROM library_copies WHERE item_id=? AND status='AVAILABLE'",
            (item_id,),
        )["n"]
        ready = self.db.one(
            "SELECT COUNT(*) n FROM library_holds WHERE item_id=? AND status='READY'",
            (item_id,),
        )["n"]
        return avail, ready, max(0, avail - ready)

    def add_copies(self, actor, item_id, count=1):
        inst = self._staff(actor)
        it = self._item(inst, item_id)
        if it["kind"] not in LENDABLE:
            raise Conflict(
                "only books, standards and reports have physical copies; articles and links are read online"
            )
        if (
            not isinstance(count, int)
            or isinstance(count, bool)
            or not 1 <= count <= 50
        ):
            raise ValidationFailed("count must be from 1 to 50")
        out = []
        with self.db.tx():
            n = self.db.one(
                "SELECT COUNT(*) n FROM library_copies WHERE item_id=?", (item_id,)
            )["n"]
            for i in range(count):
                no = f"C{n + i + 1}"
                out.append(
                    {
                        "id": self.db.insert(
                            "library_copies",
                            institution_id=inst,
                            item_id=item_id,
                            copy_no=no,
                            status="AVAILABLE",
                            created_by=actor.user_id,
                            created_at=now(),
                        ),
                        "copy_no": no,
                    }
                )
            record(
                self.db,
                actor,
                "library.add_copies",
                "library_item",
                item_id,
                {"count": count},
            )
        self._promote(inst, item_id)  # a waiting student may now be served
        return out

    def availability(self, actor, item_id):
        inst = require_institution(actor)
        self._item(inst, item_id)
        avail, ready, free = self._free(item_id)
        total = self.db.one(
            "SELECT COUNT(*) n FROM library_copies WHERE item_id=? AND status<>'WITHDRAWN'",
            (item_id,),
        )["n"]
        waiting = self.db.one(
            "SELECT COUNT(*) n FROM library_holds WHERE item_id=? AND status='WAITING'",
            (item_id,),
        )["n"]
        nxt = self.db.one(
            "SELECT MIN(due_at) d FROM library_loans WHERE item_id=? AND returned_at IS NULL",
            (item_id,),
        )["d"]
        return {
            "item_id": item_id,
            "copies": total,
            "on_shelf": avail,
            "reserved_for_holds": ready,
            "can_borrow_now": free,
            "on_loan": total - avail,
            "holds_waiting": waiting,
            "earliest_due": nxt,
        }

    def _promote(self, inst, item_id):
        """Hands free copies to the students who have waited longest (WAITING -> READY)."""
        avail = self.db.one(
            "SELECT COUNT(*) n FROM library_copies WHERE item_id=? AND status='AVAILABLE'",
            (item_id,),
        )["n"]
        ready = self.db.one(
            "SELECT COUNT(*) n FROM library_holds WHERE item_id=? AND status='READY'",
            (item_id,),
        )["n"]
        promoted = []
        for h in self.db.all(
            "SELECT id,student_id FROM library_holds WHERE item_id=? AND status='WAITING' ORDER BY placed_at,id",
            (item_id,),
        ):
            if avail - ready <= 0:
                break
            self.db.run(
                "UPDATE library_holds SET status='READY',updated_at=? WHERE id=?",
                (_iso(self.clock()), h["id"]),
            )
            ready += 1
            promoted.append(h["student_id"])
        return promoted

    def checkout(self, actor, item_id, student_id, days=None):
        inst = self._staff(actor)
        it = self._item(inst, item_id)
        days = self._days(days)
        if not self.db.one(
            "SELECT 1 x FROM users WHERE id=? AND institution_id=? AND role='student' AND active=1",
            (student_id, inst),
        ):
            raise NotFound("student")
        t = self.clock()
        open_ = self.db.all(
            "SELECT item_id,due_at FROM library_loans WHERE institution_id=? AND student_id=? AND returned_at IS NULL",
            (inst, student_id),
        )
        if len(open_) >= MAX_OPEN_LOANS:
            raise Conflict(f"a student may hold at most {MAX_OPEN_LOANS} items")
        if any(_parse(o["due_at"]) < t for o in open_):
            raise Conflict("the student has an overdue item; it must be returned first")
        if any(o["item_id"] == item_id for o in open_):
            raise Conflict("the student already has a copy of this item")
        if self.v.fines.blocked(inst, student_id):
            raise Conflict(
                "the student owes library fines at or above the borrowing limit; settle or waive them first"
            )
        hold = self.db.one(
            "SELECT id,status FROM library_holds WHERE item_id=? AND student_id=? AND status IN ('WAITING','READY')",
            (item_id, student_id),
        )
        avail, ready, free = self._free(item_id)
        if not (hold and hold["status"] == "READY") and free <= 0:
            raise Conflict("no copy is free right now; the student can place a hold")
        copy = self.db.one(
            "SELECT id,copy_no FROM library_copies WHERE item_id=? AND status='AVAILABLE' ORDER BY copy_no LIMIT 1",
            (item_id,),
        )
        due = t + timedelta(days=days)
        with self.db.tx():
            self.db.run(
                "UPDATE library_copies SET status='ON_LOAN' WHERE id=?", (copy["id"],)
            )
            lid = self.db.insert(
                "library_loans",
                institution_id=inst,
                copy_id=copy["id"],
                item_id=item_id,
                student_id=student_id,
                loaned_at=_iso(t),
                due_at=_iso(due),
                loaned_by=actor.user_id,
            )
            if hold:
                self.db.run(
                    "UPDATE library_holds SET status='FULFILLED',updated_at=? WHERE id=?",
                    (_iso(t), hold["id"]),
                )
            record(
                self.db,
                actor,
                "library.checkout",
                "library_item",
                item_id,
                {
                    "loan": lid,
                    "student": student_id,
                    "copy": copy["copy_no"],
                    "due": _iso(due),
                },
            )
        return {
            "loan_id": lid,
            "item_id": item_id,
            "title": it["title"],
            "copy_no": copy["copy_no"],
            "student_id": student_id,
            "due_at": _iso(due),
        }

    def return_copy(self, actor, loan_id):
        inst = self._staff(actor)
        ln = self.db.one(
            "SELECT * FROM library_loans WHERE id=? AND institution_id=?",
            (loan_id, inst),
        )
        if not ln:
            raise NotFound("loan")
        if ln["returned_at"]:
            raise Conflict("this loan was already returned")
        t = self.clock()
        late = (
            max(0, (t - _parse(ln["due_at"])).days) if t > _parse(ln["due_at"]) else 0
        )
        with self.db.tx():
            self.db.run(
                "UPDATE library_loans SET returned_at=?,returned_by=? WHERE id=?",
                (_iso(t), actor.user_id, loan_id),
            )
            self.db.run(
                "UPDATE library_copies SET status='AVAILABLE' WHERE id=?",
                (ln["copy_id"],),
            )
            promoted = self._promote(inst, ln["item_id"])
            fine = self.v.fines.assess(inst, ln, t, actor)
            record(
                self.db,
                actor,
                "library.return",
                "library_item",
                ln["item_id"],
                {"loan": loan_id, "days_late": late},
            )
        return {
            "loan_id": loan_id,
            "returned_at": _iso(t),
            "days_late": late,
            "hold_ready_for": promoted,
            "fine": fine,
        }

    def renew(self, actor, loan_id, days=None):
        inst = require_institution(actor)
        ln = self.db.one(
            "SELECT * FROM library_loans WHERE id=? AND institution_id=?",
            (loan_id, inst),
        )
        if (
            not ln
            or (actor.role == "student" and ln["student_id"] != actor.user_id)
            or (actor.role != "student" and not actor.can("company.manage"))
        ):
            raise NotFound("loan")
        if ln["returned_at"]:
            raise Conflict("this loan was already returned")
        days, t = self._days(days), self.clock()
        if _parse(ln["due_at"]) < t:
            raise Conflict("an overdue item cannot be renewed; return it")
        if ln["renewals"] >= MAX_RENEWALS:
            raise Conflict(f"an item can be renewed {MAX_RENEWALS} times")
        if self.db.one(
            "SELECT 1 x FROM library_holds WHERE item_id=? AND status IN ('WAITING','READY') AND student_id<>?",
            (ln["item_id"], ln["student_id"]),
        ):
            raise Conflict("another student is waiting for this item")
        due = _parse(ln["due_at"]) + timedelta(days=days)
        with self.db.tx():
            self.db.run(
                "UPDATE library_loans SET due_at=?,renewals=renewals+1 WHERE id=?",
                (_iso(due), loan_id),
            )
            record(
                self.db,
                actor,
                "library.renew",
                "library_item",
                ln["item_id"],
                {"loan": loan_id, "due": _iso(due)},
            )
        return {"loan_id": loan_id, "due_at": _iso(due), "renewals": ln["renewals"] + 1}

    def place_hold(self, actor, item_id):
        inst = self._student(actor, "a hold")
        self._item(inst, item_id)
        if not self.db.one(
            "SELECT 1 x FROM library_copies WHERE item_id=? AND status<>'WITHDRAWN'",
            (item_id,),
        ):
            raise Conflict("the library has no copies of this item")
        if self.db.one(
            "SELECT 1 x FROM library_loans WHERE item_id=? AND student_id=? AND returned_at IS NULL",
            (item_id, actor.user_id),
        ):
            raise Conflict("you already have a copy of this item")
        if self._free(item_id)[2] > 0:
            raise Conflict("a copy is on the shelf; ask the library to lend it to you")
        t = _iso(self.clock())
        try:
            with self.db.tx():
                hid = self.db.insert(
                    "library_holds",
                    institution_id=inst,
                    item_id=item_id,
                    student_id=actor.user_id,
                    placed_at=t,
                    status="WAITING",
                    updated_at=t,
                )
                record(
                    self.db,
                    actor,
                    "library.hold",
                    "library_item",
                    item_id,
                    {"hold": hid},
                )
        except Exception as exc:  # noqa: BLE001 - the partial unique index is the guard
            if "UNIQUE" in str(exc):
                raise Conflict("you already have a hold on this item")
            raise
        ahead = self.db.one(
            "SELECT COUNT(*) n FROM library_holds WHERE item_id=? AND status IN ('WAITING','READY') AND (placed_at<? OR (placed_at=? AND id<?))",
            (item_id, t, t, hid),
        )["n"]
        return {
            "hold_id": hid,
            "item_id": item_id,
            "status": "WAITING",
            "queue_position": ahead + 1,
        }

    def cancel_hold(self, actor, hold_id):
        inst = require_institution(actor)
        h = self.db.one(
            "SELECT * FROM library_holds WHERE id=? AND institution_id=?",
            (hold_id, inst),
        )
        if (
            not h
            or (actor.role == "student" and h["student_id"] != actor.user_id)
            or (actor.role != "student" and not actor.can("company.manage"))
        ):
            raise NotFound("hold")
        if h["status"] not in ("WAITING", "READY"):
            raise Conflict("this hold is no longer open")
        with self.db.tx():
            self.db.run(
                "UPDATE library_holds SET status='CANCELLED',updated_at=? WHERE id=?",
                (_iso(self.clock()), hold_id),
            )
            promoted = self._promote(
                inst, h["item_id"]
            )  # a cancelled READY hold frees its copy for the next in line
            record(
                self.db,
                actor,
                "library.hold_cancel",
                "library_item",
                h["item_id"],
                {"hold": hold_id},
            )
        return {"hold_id": hold_id, "status": "CANCELLED", "next_ready": promoted}

    def loans(self, actor, student_id=None, overdue=False):
        inst = require_institution(actor)
        staff = actor.role != "student" and actor.can("company.manage")
        if not staff:
            student_id = actor.user_id
        q, a = (
            "SELECT l.*,i.title,c.copy_no FROM library_loans l JOIN library_items i ON i.id=l.item_id JOIN library_copies c ON c.id=l.copy_id WHERE l.institution_id=? AND l.returned_at IS NULL",
            [inst],
        )
        if student_id:
            q, a = q + " AND l.student_id=?", a + [student_id]
        t, out = self.clock(), []
        for r in self.db.all(q + " ORDER BY l.due_at", tuple(a)):
            od = _parse(r["due_at"]) < t
            if overdue and not od:
                continue
            out.append(
                {
                    "loan_id": r["id"],
                    "item_id": r["item_id"],
                    "title": r["title"],
                    "copy_no": r["copy_no"],
                    "student_id": r["student_id"],
                    "loaned_at": r["loaned_at"],
                    "due_at": r["due_at"],
                    "renewals": r["renewals"],
                    "overdue": od,
                    "days_overdue": (t - _parse(r["due_at"])).days if od else 0,
                }
            )
        return out

    def my_holds(self, actor):
        inst = require_institution(actor)
        return self.db.all(
            "SELECT h.id hold_id,h.item_id,i.title,h.status,h.placed_at FROM library_holds h JOIN library_items i ON i.id=h.item_id WHERE h.institution_id=? AND h.student_id=? AND h.status IN ('WAITING','READY') ORDER BY h.placed_at",
            (inst, actor.user_id),
        )


# ============================================================================================ IN002 scheduled roster sync
BULK_WITHDRAW_SHARE = 30  # percent of ACTIVE roster entries a single file may withdraw before an administrator has to confirm
BULK_WITHDRAW_MIN = 10


class SisSchedule(_Clocked):
    def _admin(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("the roster is managed by signed-in administrators")
        require(actor, "user.manage")
        return require_institution(actor)

    @staticmethod
    def drop_root():
        return os.environ.get("VBL_SIS_DROP_DIR") or None

    def drop_path(self, inst):
        root = self.drop_root()
        if not root:
            raise Conflict(
                "VBL_SIS_DROP_DIR is not set on the server, so there is no folder to read the roster from"
            )
        return os.path.join(os.path.realpath(root), inst, "roster.csv")

    def configure(self, actor, enabled, absent_policy="REPORT"):
        inst = self._admin(actor)
        if not isinstance(enabled, bool):
            raise ValidationFailed("enabled must be true or false")
        if absent_policy not in ("REPORT", "WITHDRAW"):
            raise ValidationFailed(
                "absent_policy must be REPORT (list them) or WITHDRAW (mark them WITHDRAWN)"
            )
        with self.db.tx():
            self.db.run(
                "INSERT INTO sis_schedule(institution_id,enabled,absent_policy,enabled_by,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(institution_id) DO UPDATE SET "
                "enabled=excluded.enabled,absent_policy=excluded.absent_policy,enabled_by=excluded.enabled_by,updated_at=excluded.updated_at",
                (inst, int(enabled), absent_policy, actor.user_id, _iso(self.clock())),
            )
            record(
                self.db,
                actor,
                "sis.schedule",
                "institution",
                inst,
                {"enabled": enabled, "absent_policy": absent_policy},
            )
        return self.status(actor)

    def status(self, actor):
        inst = self._admin(actor)
        r = self.db.one("SELECT * FROM sis_schedule WHERE institution_id=?", (inst,))
        root = self.drop_root()
        base = {
            "configured_folder": bool(root),
            "file": os.path.join("<VBL_SIS_DROP_DIR>", inst, "roster.csv"),
        }
        if not r:
            return {
                **base,
                "enabled": False,
                "absent_policy": "REPORT",
                "last_run_at": None,
                "last_status": None,
                "last_detail": None,
            }
        return {
            **base,
            "enabled": bool(r["enabled"]),
            "absent_policy": r["absent_policy"],
            "last_run_at": r["last_run_at"],
            "last_status": r["last_status"],
            "last_detail": r["last_detail"],
        }

    def run(self, actor, csv_text=None, confirm_bulk=False):
        """Validate and apply a roster now: the given text, or the drop folder's file. Same rules as a manual import; the schedule's policy decides what happens to absent rows."""
        inst = self._admin(actor)
        sch = self.db.one(
            "SELECT * FROM sis_schedule WHERE institution_id=?", (inst,)
        ) or {"absent_policy": "REPORT", "last_hash": None, "last_status": None}
        if csv_text is None:
            path = self.drop_path(inst)
            if not os.path.isfile(path):
                raise NotFound("roster file in the drop folder")
            if os.path.getsize(path) > 2_000_000:
                raise ValidationFailed("roster file larger than 2 MB")
            with open(path, "rb") as f:
                csv_text = f.read().decode("utf-8-sig")
        h = hashlib.sha256(csv_text.encode()).hexdigest()
        if sch["last_hash"] == h and sch["last_status"] in ("APPLIED", "UNCHANGED"):
            return self._done(
                inst,
                h,
                "UNCHANGED",
                "the file has not changed since the last applied run",
                {},
            )
        val = self.v.sis.validate(actor, csv_text)
        if val["error_count"]:
            return self._done(
                inst,
                h,
                "REJECTED",
                f"{val['error_count']} row(s) have errors; nothing was applied",
                {"errors": val["errors"], "sync_id": val["sync_id"]},
            )
        sync = self.db.one("SELECT rows FROM sis_syncs WHERE id=?", (val["sync_id"],))
        in_file = {r["admission_no"] for r in loads(sync["rows"])}
        absent = [
            r["admission_no"]
            for r in self.db.all(
                "SELECT admission_no FROM sis_records WHERE institution_id=? AND status='ACTIVE' ORDER BY admission_no",
                (inst,),
            )
            if r["admission_no"] not in in_file
        ]
        active = self.db.one(
            "SELECT COUNT(*) n FROM sis_records WHERE institution_id=? AND status='ACTIVE'",
            (inst,),
        )["n"]
        if (
            sch["absent_policy"] == "WITHDRAW"
            and len(absent) >= BULK_WITHDRAW_MIN
            and len(absent) * 100 > active * BULK_WITHDRAW_SHARE
            and not confirm_bulk
        ):
            return self._done(
                inst,
                h,
                "HELD",
                f"the file would withdraw {len(absent)} of {active} active entries (a truncated file?); nothing was applied. Run again with confirm_bulk=true if this is right",
                {
                    "would_withdraw": len(absent),
                    "active": active,
                    "sync_id": val["sync_id"],
                },
            )
        res = self.v.sis.apply(actor, val["sync_id"])
        withdrawn = []
        if sch["absent_policy"] == "WITHDRAW" and absent:
            with self.db.tx():
                for a in absent:
                    self.db.run(
                        "UPDATE sis_records SET status='WITHDRAWN',updated_at=? WHERE institution_id=? AND admission_no=?",
                        (_iso(self.clock()), inst, a),
                    )
                record(
                    self.db,
                    actor,
                    "sis.absent_withdrawn",
                    "institution",
                    inst,
                    {"count": len(absent)},
                )
            withdrawn = absent
        return self._done(
            inst,
            h,
            "APPLIED",
            f"{res['applied']} row(s) applied; {len(absent)} active entr{'y' if len(absent) == 1 else 'ies'} absent from the file"
            + (" and marked WITHDRAWN" if withdrawn else " (reported only)"),
            {**res, "absent_admission_nos": absent, "withdrawn": withdrawn},
        )

    def _done(self, inst, h, status, detail, extra):
        t = _iso(self.clock())
        self.db.run(
            "INSERT INTO sis_schedule(institution_id,enabled,absent_policy,enabled_by,last_run_at,last_hash,last_status,last_detail,updated_at) VALUES (?,0,'REPORT','',?,?,?,?,?) ON CONFLICT(institution_id) DO UPDATE SET "
            "last_run_at=excluded.last_run_at,last_hash=excluded.last_hash,last_status=excluded.last_status,last_detail=excluded.last_detail",
            (inst, t, h, status, detail, t),
        )
        return {"status": status, "detail": detail, **extra}

    def run_due(self):
        """For the worker: every institution with the schedule on and a file in its folder. Runs as the administrator who switched it on, if still an active administrator."""
        out = []
        for s in self.db.all("SELECT * FROM sis_schedule WHERE enabled=1"):
            u = self.db.one(
                "SELECT id FROM users WHERE id=? AND institution_id=? AND role='institution_admin' AND active=1",
                (s["enabled_by"], s["institution_id"]),
            )
            if not u:
                out.append(
                    {
                        "institution_id": s["institution_id"],
                        "status": "SKIPPED",
                        "detail": "the administrator who enabled the schedule is no longer active",
                    }
                )
                continue
            actor = Actor(
                user_id=u["id"],
                institution_id=s["institution_id"],
                role="institution_admin",
            )
            try:
                if not os.path.isfile(self.drop_path(s["institution_id"])):
                    continue
                out.append({"institution_id": s["institution_id"], **self.run(actor)})
            except Exception as exc:  # noqa: BLE001 - one institution's bad file must not stop the others
                out.append(
                    {
                        "institution_id": s["institution_id"],
                        "status": "ERROR",
                        "detail": str(exc)[:300],
                    }
                )
        return out


# ============================================================================================ IN001 LMS grades read back
GRADE_COLS = (
    "percent_achieved",
    "percent achieved",
    "grade",
    "final score",
    "current score",
    "course total (percentage)",
    "course total (percent)",
    "total (percentage)",
)
ID_COLS = {
    "generic": ("student_email", "admission_no"),
    "moodle": ("email address", "id number"),
    "canvas": ("sis login id", "sis user id"),
}
TOLERANCE = (
    5  # percentage points: LMS grades are often rounded, or weighted differently
)


class LmsGrades(_Clocked):
    def _unit_link(self, actor, unit_id):
        inst = self._staff(actor)
        require(actor, "assessment.read_all")
        if not self.db.one(
            "SELECT 1 x FROM lms_links WHERE institution_id=? AND unit_id=?",
            (inst, unit_id),
        ):
            raise Conflict("link the unit to an LMS course first")
        return inst

    @staticmethod
    def _pct(raw):
        s = (raw or "").strip().replace("%", "").replace(",", ".")
        if not re.match(r"^\d{1,3}(\.\d{1,3})?$", s) or float(s) > 100:
            raise ValueError
        return float(s)

    def import_grades(
        self, actor, unit_id, csv_text, layout="generic", grade_column=None
    ):
        """All or nothing: one bad grade cell refuses the file. Students that cannot be matched are listed and skipped."""
        inst = self._unit_link(actor, unit_id)
        if layout not in ID_COLS:
            raise ValidationFailed("layout must be one of " + ", ".join(ID_COLS))
        if (
            not isinstance(csv_text, str)
            or not csv_text.strip()
            or len(csv_text) > 2_000_000
        ):
            raise ValidationFailed("csv text required (at most 2 MB)")
        rdr = csv.DictReader(io.StringIO(csv_text.lstrip("﻿")))
        cols = {(h or "").strip().lower(): h for h in (rdr.fieldnames or []) if h}
        mail_c, adm_c = (cols.get(k) for k in ID_COLS[layout])
        if not mail_c and not adm_c:
            raise ValidationFailed(
                "no student column found; expected " + " or ".join(ID_COLS[layout])
            )
        gcol = (
            cols.get((grade_column or "").strip().lower())
            if grade_column
            else next((cols[g] for g in GRADE_COLS if g in cols), None)
        )
        if not gcol:
            raise ValidationFailed(
                "no grade column found"
                + (
                    f" named {grade_column!r}"
                    if grade_column
                    else "; name it with grade_column"
                )
            )
        by_mail = {
            u["email"].lower(): u["id"]
            for u in self.db.all(
                "SELECT id,email FROM users WHERE institution_id=? AND role='student' AND active=1",
                (inst,),
            )
        }
        by_adm = {
            r["admission_no"].lower(): r["user_id"]
            for r in self.db.all(
                "SELECT admission_no,user_id FROM sis_records WHERE institution_id=? AND user_id IS NOT NULL",
                (inst,),
            )
        }
        found, errors, unmatched, seen = {}, [], [], set()
        for i, raw in enumerate(rdr, start=2):
            if i > 5001:
                raise ValidationFailed("at most 5000 rows per file")
            mail = (raw.get(mail_c) or "").strip().lower() if mail_c else ""
            adm = (raw.get(adm_c) or "").strip().lower() if adm_c else ""
            cell = raw.get(gcol)
            if not mail and not adm:
                continue
            uid = by_mail.get(mail) or by_adm.get(adm)
            if not (cell or "").strip():
                continue  # an ungraded student is not an error
            try:
                pct = self._pct(cell)
            except ValueError:
                errors.append(
                    {
                        "line": i,
                        "problem": f"grade {str(cell)[:20]!r} is not a percentage from 0 to 100",
                    }
                )
                continue
            if not uid:
                unmatched.append({"line": i, "student": mail or adm})
                continue
            if uid in seen:
                errors.append({"line": i, "problem": "the same student appears twice"})
                continue
            seen.add(uid)
            found[uid] = pct
        if errors:
            raise ValidationFailed(
                "the file has errors; nothing was imported: "
                + "; ".join(f"line {e['line']}: {e['problem']}" for e in errors[:5])
            )
        h, t = hashlib.sha256(csv_text.encode()).hexdigest(), _iso(self.clock())
        with self.db.tx():
            for uid, pct in found.items():
                self.db.run(
                    "INSERT INTO lms_grades(institution_id,unit_id,student_id,lms_percent,source_hash,imported_by,imported_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(unit_id,student_id) DO UPDATE SET "
                    "lms_percent=excluded.lms_percent,source_hash=excluded.source_hash,imported_by=excluded.imported_by,imported_at=excluded.imported_at",
                    (inst, unit_id, uid, pct, h, actor.user_id, t),
                )
            record(
                self.db,
                actor,
                "lms.import_grades",
                "unit",
                unit_id,
                {"imported": len(found), "unmatched": len(unmatched), "layout": layout},
            )
        return {
            "unit_id": unit_id,
            "imported": len(found),
            "unmatched": unmatched[:50],
            "unmatched_count": len(unmatched),
        }

    def reconcile(self, actor, unit_id):
        inst = self._unit_link(actor, unit_id)
        comps = self.db.all(
            "SELECT id FROM competencies WHERE institution_id=? AND unit_id=?",
            (inst, unit_id),
        )
        if not comps:
            raise Conflict("the unit has no competencies")
        users = {
            u["id"]: u
            for u in self.db.all(
                "SELECT id,email,name FROM users WHERE institution_id=? AND role='student'",
                (inst,),
            )
        }
        items, counts = [], {"MATCH": 0, "LMS_HIGHER": 0, "LAB_HIGHER": 0}
        grades = {
            g["student_id"]: g
            for g in self.db.all(
                "SELECT * FROM lms_grades WHERE unit_id=? AND institution_id=?",
                (unit_id, inst),
            )
        }
        for sid, g in sorted(
            grades.items(), key=lambda kv: users.get(kv[0], {}).get("email", "")
        ):
            lab = (
                sum(
                    1
                    for c in comps
                    if self.v.competency._status(sid, c["id"]) == "COMPETENT"
                )
                * 100
                // len(comps)
            )
            diff = round(g["lms_percent"] - lab, 1)
            flag = (
                "MATCH"
                if abs(diff) <= TOLERANCE
                else ("LMS_HIGHER" if diff > 0 else "LAB_HIGHER")
            )
            counts[flag] += 1
            u = users.get(sid, {})
            items.append(
                {
                    "student_id": sid,
                    "email": u.get("email"),
                    "name": u.get("name"),
                    "lms_percent": g["lms_percent"],
                    "lab_percent": lab,
                    "difference": diff,
                    "flag": flag,
                    "imported_at": g["imported_at"],
                }
            )
        ids = [c["id"] for c in comps]
        q = ",".join("?" * len(ids))
        lab_students = {
            r["student_id"]
            for r in self.db.all(
                f"SELECT DISTINCT student_id FROM evidence WHERE institution_id=? AND competency_id IN ({q})",
                (inst, *ids),
            )
        }
        record(
            self.db,
            actor,
            "lms.reconcile",
            "unit",
            unit_id,
            {"rows": len(items), **counts},
        )
        return {
            "unit_id": unit_id,
            "tolerance_points": TOLERANCE,
            "counts": counts,
            "items": items,
            "lab_students_without_lms_grade": sorted(lab_students - set(grades)),
            "note": "An LMS grade never changes a competency status; assessors decide.",
        }


# ============================================================================================ AI026 scenario director: apply a plan
AREA_CATEGORY = {"payroll": "PAYROLL", "ledger": "AUDIT", "tax": "TAX_DEADLINE"}


class ScenarioDirector(_Clocked):
    """Turns the seeded plan of `PersonaService.director_plan` into real business-calendar events of one company, so the existing calendar, deadlines and
    calendar-to-task sync show them. The same seed gives the same plan, and applying a plan twice does not duplicate events."""

    def apply(self, actor, company_id, start_date, seed=None, events=4, days=30):
        if actor is None or actor.kind != "human":
            raise Forbidden("signed-in staff only")
        require(actor, "assessment.read_all")
        require(actor, "company.manage")
        try:
            start = datetime.strptime(start_date, "%Y-%m-%d").date()
        except (TypeError, ValueError):
            raise ValidationFailed("start_date must be YYYY-MM-DD")
        plan = self.v.personas.director_plan(actor, seed, events, days)
        ent = self.v.enterprise
        have = {
            (r["data"]["title"], r["data"]["date"])
            for r in ent.list(actor, company_id, "calendar_event")
        }
        created, skipped = [], []
        with self.db.tx():
            for e in plan["events"]:
                day = (start + timedelta(days=e["day"])).isoformat()
                title = f"[Scenario] {e['event']} ({e['persona']}, {e['difficulty'].lower()})"
                if (title, day) in have:
                    skipped.append({"date": day, "title": title})
                    continue
                r = ent.create(
                    actor,
                    company_id,
                    "calendar_event",
                    {
                        "title": title,
                        "date": day,
                        "category": AREA_CATEGORY.get(e["area"], "OTHER"),
                    },
                )
                created.append(
                    {
                        "id": r["id"] if isinstance(r, dict) else r,
                        "date": day,
                        "title": title,
                        "area": e["area"],
                        "persona": e["persona"],
                        "difficulty": e["difficulty"],
                    }
                )
            record(
                self.db,
                actor,
                "director.apply",
                "company",
                company_id,
                {
                    "seed": plan["seed"],
                    "created": len(created),
                    "skipped": len(skipped),
                },
            )
        return {
            "seed": plan["seed"],
            "start_date": start.isoformat(),
            "created": created,
            "skipped": skipped,
            "note": "Calendar events only. Nothing is posted to the ledger; a student can practise the persona through the role-play routes.",
        }
