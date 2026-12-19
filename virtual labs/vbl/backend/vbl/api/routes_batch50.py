"""Batch 50 - routes for live-session attendance (IN007), library lending (IN008), scheduled roster sync (IN002), LMS grade read-back (IN001),
stored-file encryption (IN006) and backup restore copies (SXSEC008). Handlers hold no rules: each calls one service as the signed-in person."""

import os

from ..errors import Conflict
from ..security import require
from .routes import API, Raw, Resp, route
from .routes_ops import INT, STR

OPT, OPTI = (str, False), (int, False)
BOOL, OPTB = (bool, True), (bool, False)
ATT, LEND, SISS, LMSG = (
    "Live attendance",
    "Library lending",
    "Roster schedule",
    "LMS grades",
)


# ================================================================================================ IN007: live-session attendance
@route(
    "POST",
    f"{API}/videos/{{video_id}}/attendance/check-in",
    "Check in to a live session (students). Opens 15 minutes before the start; repeating it is a heartbeat",
    ATT,
)
def b50_checkin(c):
    return c.v.attendance.check_in(c.actor, c.params["video_id"])


@route(
    "POST",
    f"{API}/videos/{{video_id}}/attendance/mark",
    "Record or correct a student's attendance (staff)",
    ATT,
    body={"student_id": STR, "present": BOOL, "note": OPT},
)
def b50_mark(c):
    return c.v.attendance.mark(
        c.actor,
        c.params["video_id"],
        c.body["student_id"],
        c.body["present"],
        c.body.get("note"),
    )


@route(
    "GET",
    f"{API}/videos/{{video_id}}/attendance",
    "Who attended a live session: present, absent, late (staff)",
    ATT,
)
def b50_att_report(c):
    return c.v.attendance.report(c.actor, c.params["video_id"])


@route(
    "GET",
    f"{API}/videos/{{video_id}}/attendance.csv",
    "The attendance list as CSV (staff)",
    ATT,
    response="csv",
)
def b50_att_csv(c):
    return Raw(
        c.v.attendance.report_csv(c.actor, c.params["video_id"]).encode(),
        "text/csv; charset=utf-8",
        {"Content-Disposition": "attachment; filename=attendance.csv"},
    )


@route("GET", f"{API}/me/attendance", "Your attendance at live sessions", ATT)
def b50_att_mine(c):
    return {"items": c.v.attendance.mine(c.actor)}


# ================================================================================================ IN008: library lending
@route(
    "POST",
    f"{API}/library/items/{{item_id}}/copies",
    "Add physical copies of a book, standard or report (staff)",
    LEND,
    body={"count": OPTI},
)
def b50_copies(c):
    return Resp(
        {
            "items": c.v.lending.add_copies(
                c.actor, c.params["item_id"], c.body.get("count", 1)
            )
        },
        201,
    )


@route(
    "GET",
    f"{API}/library/items/{{item_id}}/availability",
    "Copies on the shelf, on loan, reserved for holds, and the earliest due date",
    LEND,
)
def b50_avail(c):
    return c.v.lending.availability(c.actor, c.params["item_id"])


@route(
    "POST",
    f"{API}/library/items/{{item_id}}/checkout",
    "Lend a copy to a student (staff); days 1-60, default 14",
    LEND,
    body={"student_id": STR, "days": OPTI},
)
def b50_checkout(c):
    return Resp(
        c.v.lending.checkout(
            c.actor, c.params["item_id"], c.body["student_id"], c.body.get("days")
        ),
        201,
    )


@route(
    "POST",
    f"{API}/library/loans/{{loan_id}}/return",
    "Take a copy back (staff); the next student waiting is served",
    LEND,
)
def b50_return(c):
    return c.v.lending.return_copy(c.actor, c.params["loan_id"])


@route(
    "POST",
    f"{API}/library/loans/{{loan_id}}/renew",
    "Renew a loan (the borrower or staff); twice at most, never when overdue or another student is waiting",
    LEND,
    body={"days": OPTI},
)
def b50_renew(c):
    return c.v.lending.renew(c.actor, c.params["loan_id"], c.body.get("days"))


@route(
    "GET",
    f"{API}/library/loans",
    "Open loans: staff see the institution's (student_id, overdue=true); a student sees their own",
    LEND,
    query=("student_id", "overdue"),
)
def b50_loans(c):
    return {
        "items": c.v.lending.loans(
            c.actor, c.query.get("student_id"), c.query.get("overdue") == "true"
        )
    }


@route(
    "POST",
    f"{API}/library/items/{{item_id}}/holds",
    "Join the queue for an item whose copies are all out (students)",
    LEND,
)
def b50_hold(c):
    return Resp(c.v.lending.place_hold(c.actor, c.params["item_id"]), 201)


@route(
    "DELETE",
    f"{API}/library/holds/{{hold_id}}",
    "Cancel a hold (the student or staff)",
    LEND,
)
def b50_hold_cancel(c):
    return c.v.lending.cancel_hold(c.actor, c.params["hold_id"])


@route("GET", f"{API}/me/library", "Your open loans and holds", LEND)
def b50_mine(c):
    return {"loans": c.v.lending.loans(c.actor), "holds": c.v.lending.my_holds(c.actor)}


# ================================================================================================ IN002: scheduled roster sync
@route(
    "PUT",
    f"{API}/sis/schedule",
    "Switch the scheduled roster sync on or off and choose what happens to active entries absent from the file: REPORT or WITHDRAW (administrators)",
    SISS,
    body={"enabled": BOOL, "absent_policy": OPT},
)
def b50_sched_set(c):
    return c.v.sis_schedule.configure(
        c.actor, c.body["enabled"], c.body.get("absent_policy", "REPORT")
    )


@route(
    "GET",
    f"{API}/sis/schedule",
    "The schedule, the drop-folder file name and the last run (administrators)",
    SISS,
)
def b50_sched_get(c):
    return c.v.sis_schedule.status(c.actor)


@route(
    "POST",
    f"{API}/sis/schedule/run",
    "Run the roster sync now from the drop folder, or from csv if given. A file that would withdraw many entries is held until confirm_bulk=true (administrators)",
    SISS,
    body={"csv": OPT, "confirm_bulk": OPTB},
)
def b50_sched_run(c):
    return c.v.sis_schedule.run(
        c.actor, c.body.get("csv"), c.body.get("confirm_bulk") is True
    )


# ================================================================================================ IN001: LMS grades read back
@route(
    "POST",
    f"{API}/lms/units/{{unit_id}}/grades/import",
    "Read a grades CSV exported from the LMS (layout generic|moodle|canvas). All or nothing; unmatched students are listed (staff)",
    LMSG,
    body={"csv": STR, "layout": OPT, "grade_column": OPT},
)
def b50_grades_import(c):
    return Resp(
        c.v.lms_grades.import_grades(
            c.actor,
            c.params["unit_id"],
            c.body["csv"],
            c.body.get("layout", "generic"),
            c.body.get("grade_column"),
        ),
        201,
    )


@route(
    "GET",
    f"{API}/lms/units/{{unit_id}}/grades/reconcile",
    "LMS percentage against the Lab's competency percentage per student; an LMS grade never changes a competency (staff)",
    LMSG,
)
def b50_grades_reconcile(c):
    return c.v.lms_grades.reconcile(c.actor, c.params["unit_id"])


# ================================================================================================ IN006 / SXSEC008
@route(
    "POST",
    f"{API}/storage/encrypt-existing",
    "Re-store every plain stored file through the sealed backend (platform administrator; needs VBL_DATA_KEY or VBL_STORAGE_ENCRYPT=1)",
    "Storage",
)
def b50_encrypt_existing(c):
    return c.v.storage.encrypt_existing(c.actor)


@route(
    "POST",
    f"{API}/platform/backups/{{backup_id}}/restore-copy",
    "Write a readable, checked copy of a backup into VBL_BACKUP_DIR for a restore; the live database is not touched",
    "Platform",
)
def b50_restore_copy(c):
    require(
        c.actor, "platform.backup"
    )  # check who is asking BEFORE saying anything about how the server is configured
    d = os.environ.get("VBL_BACKUP_DIR")
    if not d:
        raise Conflict(
            "VBL_BACKUP_DIR is not set on the server, so no backup folder is configured"
        )
    return Resp(c.v.secctl.restore_copy(c.actor, c.params["backup_id"], d), 201)


# ================================================================================================ AI026: scenario director applies its plan
@route(
    "POST",
    f"{API}/scenario-director/apply",
    "Put the director's seeded plan on a company's business calendar (staff). The same seed gives the same plan; applying twice adds nothing",
    "Scenario director",
    body={
        "company_id": STR,
        "start_date": STR,
        "seed": OPTI,
        "events": OPTI,
        "days": OPTI,
    },
)
def b50_director_apply(c):
    return Resp(
        c.v.director.apply(
            c.actor,
            c.body["company_id"],
            c.body["start_date"],
            c.body.get("seed"),
            c.body.get("events", 4),
            c.body.get("days", 30),
        ),
        201,
    )
