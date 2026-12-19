"""Batch 28: VB100 team company, VB101 department communication, VB102 interdepartmental workflow.

A team company is an ordinary company with extra student members. Members are placed in departments; CompanyService._company treats an
ACTIVE member like the owner, so every existing service (accounting, trade, payroll ...) works for the whole team without change.
Messages and requests are always between departments of one company, never across companies or institutions."""

from ..audit import record
from ..db import now, dumps, loads
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require_institution

MAX_TEAM = 8
REQUEST_KINDS = {  # kind -> default target department name (None = the sender chooses)
    "PURCHASE_REQUEST": "Procurement",
    "PAYMENT_REQUEST": "Finance",
    "BUDGET_REQUEST": "Finance",
    "HIRING_REQUEST": "Human Resources",
    "LEAVE_APPROVAL": "Human Resources",
    "STOCK_REQUEST": "Operations",
    "SALES_SUPPORT": "Sales",
    "GENERAL": None,
}
OPEN, ACCEPTED, IN_PROGRESS, DONE, REJECTED, CANCELLED = (
    "OPEN",
    "ACCEPTED",
    "IN_PROGRESS",
    "DONE",
    "REJECTED",
    "CANCELLED",
)
FLOW = {
    OPEN: {ACCEPTED, REJECTED, CANCELLED},
    ACCEPTED: {IN_PROGRESS, DONE, REJECTED, CANCELLED},
    IN_PROGRESS: {DONE, REJECTED, CANCELLED},
}
TARGET_SIDE = {
    ACCEPTED,
    IN_PROGRESS,
    DONE,
    REJECTED,
}  # these moves belong to the receiving department
CLOSED = {DONE, REJECTED, CANCELLED}


def _text(v, label, n=2000):
    if not isinstance(v, str) or not v.strip():
        raise ValidationFailed(f"{label} is required")
    if len(v) > n:
        raise ValidationFailed(f"{label} is too long")
    return v.strip()


class TeamService:
    def __init__(self, db, company):
        self.db, self.company = db, company

    # ---- access -------------------------------------------------------------------------------------------------
    def _co(self, actor, company_id, write=False):
        return self.company._company(actor, company_id, write=write)

    def _lead(self, actor, c):
        """The company owner (team lead) or staff who can manage companies."""
        return c["owner_id"] == actor.user_id or actor.can("company.manage")

    def _member(self, company_id, user_id):
        return self.db.one(
            "SELECT * FROM company_members WHERE company_id=? AND user_id=? AND status='ACTIVE'",
            (company_id, user_id),
        )

    def _dept(self, company_id, dept_id):
        d = self.db.one(
            "SELECT id,name FROM departments WHERE id=? AND company_id=?",
            (dept_id, company_id),
        )
        if not d:
            raise NotFound("department")
        return d

    def _my_dept(self, actor, c):
        m = self._member(c["id"], actor.user_id)
        if m and m["department_id"]:
            return m["department_id"]
        if c["owner_id"] == actor.user_id:
            r = self.db.one(
                "SELECT department_id FROM company_members WHERE company_id=? AND user_id=?",
                (c["id"], actor.user_id),
            )
            return r["department_id"] if r else None
        return None

    # ---- VB100 team company ---------------------------------------------------------------------------------------
    def add_member(self, actor, company_id, student_id, department_id=None, title=""):
        c = self._co(actor, company_id, write=True)
        if not self._lead(actor, c):
            raise Forbidden("only the team lead or staff can change the team")
        inst = require_institution(actor)
        u = self.db.one(
            "SELECT id,role,name FROM users WHERE id=? AND institution_id=?",
            (student_id, inst),
        )
        if not u:
            raise NotFound("user")
        if u["role"] != "student":
            raise ValidationFailed("only students can join a team company")
        if department_id:
            self._dept(company_id, department_id)
        with self.db.tx():
            n = self.db.one(
                "SELECT COUNT(*) n FROM company_members WHERE company_id=? AND status='ACTIVE'",
                (company_id,),
            )["n"]
            old = self.db.one(
                "SELECT id,status FROM company_members WHERE company_id=? AND user_id=?",
                (company_id, student_id),
            )
            if (old and old["status"] == "ACTIVE") or student_id == c["owner_id"]:
                raise Conflict("already a member of this company")
            if n >= MAX_TEAM:
                raise Conflict(
                    f"a team company is limited to {MAX_TEAM} members besides the lead"
                )
            if old:
                self.db.run(
                    "UPDATE company_members SET status='ACTIVE',department_id=?,title=?,removed_at=NULL,added_by=?,added_at=? WHERE id=?",
                    (
                        department_id,
                        (title or "").strip(),
                        actor.user_id,
                        now(),
                        old["id"],
                    ),
                )
                mid = old["id"]
            else:
                mid = self.db.insert(
                    "company_members",
                    institution_id=inst,
                    company_id=company_id,
                    user_id=student_id,
                    department_id=department_id,
                    title=(title or "").strip(),
                    status="ACTIVE",
                    added_by=actor.user_id,
                    added_at=now(),
                )
            record(
                self.db,
                actor,
                "team.member_add",
                "company",
                company_id,
                {"user_id": student_id, "department_id": department_id},
            )
            return mid

    def assign_member(self, actor, company_id, student_id, department_id, title=""):
        c = self._co(actor, company_id, write=True)
        if not self._lead(actor, c):
            raise Forbidden("only the team lead or staff can change the team")
        self._dept(company_id, department_id)
        with self.db.tx():
            m = self._member(company_id, student_id)
            if not m:
                raise NotFound("member")
            self.db.run(
                "UPDATE company_members SET department_id=?,title=? WHERE id=?",
                (department_id, (title or m["title"]).strip(), m["id"]),
            )
            record(
                self.db,
                actor,
                "team.member_assign",
                "company",
                company_id,
                {"user_id": student_id, "department_id": department_id},
            )

    def remove_member(self, actor, company_id, student_id):
        c = self._co(actor, company_id, write=True)
        if not (
            self._lead(actor, c) or student_id == actor.user_id
        ):  # a member may leave; only the lead removes others
            raise Forbidden("only the team lead or staff can remove a member")
        with self.db.tx():
            m = self._member(company_id, student_id)
            if not m:
                raise NotFound("member")
            self.db.run(
                "UPDATE company_members SET status='REMOVED',removed_at=? WHERE id=?",
                (now(), m["id"]),
            )
            record(
                self.db,
                actor,
                "team.member_remove",
                "company",
                company_id,
                {"user_id": student_id},
            )

    def list_members(self, actor, company_id):
        c = self._co(actor, company_id)
        rows = self.db.all(
            "SELECT m.user_id,u.name,m.department_id,d.name department,m.title,m.added_at FROM company_members m JOIN users u ON u.id=m.user_id "
            "LEFT JOIN departments d ON d.id=m.department_id WHERE m.company_id=? AND m.status='ACTIVE' ORDER BY u.name",
            (company_id,),
        )
        lead = self.db.one(
            "SELECT id user_id,name FROM users WHERE id=?", (c["owner_id"],)
        )
        return [
            {
                **lead,
                "department_id": None,
                "department": None,
                "title": "Team lead",
                "lead": True,
            }
        ] + [{**r, "lead": False} for r in rows]

    def team_overview(self, actor, company_id):
        c = self._co(actor, company_id)
        members = self.list_members(actor, company_id)
        depts = self.db.all(
            "SELECT id,name FROM departments WHERE company_id=? ORDER BY name",
            (company_id,),
        )
        cover = [
            {
                "department_id": d["id"],
                "department": d["name"],
                "members": [
                    m["name"] for m in members if m["department_id"] == d["id"]
                ],
            }
            for d in depts
        ]
        return {
            "company_id": company_id,
            "size": len(members),
            "capacity": MAX_TEAM + 1,
            "members": members,
            "departments": cover,
            "uncovered_departments": [
                x["department"] for x in cover if not x["members"]
            ],
            "unassigned_members": [
                m["name"] for m in members if not m["lead"] and not m["department_id"]
            ],
        }

    def my_teams(self, actor):
        return self.company.list_companies(actor)

    # ---- VB101 department communication ---------------------------------------------------------------------------
    def send_message(
        self,
        actor,
        company_id,
        subject,
        body,
        to_dept=None,
        from_dept=None,
        thread_id=None,
    ):
        c = self._co(actor, company_id, write=True)
        inst = require_institution(actor)
        mine = self._my_dept(actor, c)
        if from_dept and from_dept != mine and not self._lead(actor, c):
            raise Forbidden("you can only send on behalf of your own department")
        sender_dept = from_dept or mine
        if to_dept:
            self._dept(company_id, to_dept)
        if thread_id:
            t = self.db.one(
                "SELECT id FROM dept_messages WHERE id=? AND company_id=?",
                (thread_id, company_id),
            )
            if not t:
                raise NotFound("thread")
        with self.db.tx():
            mid = self.db.insert(
                "dept_messages",
                institution_id=inst,
                company_id=company_id,
                thread_id=thread_id or "",
                from_user=actor.user_id,
                from_dept=sender_dept,
                to_dept=to_dept,
                subject=_text(subject, "subject", 200),
                body=_text(body, "body", 5000),
                created_at=now(),
            )
            if not thread_id:
                self.db.run(
                    "UPDATE dept_messages SET thread_id=? WHERE id=?", (mid, mid)
                )
            self.db.run(
                "INSERT INTO dept_message_reads(message_id,user_id,read_at) VALUES(?,?,?)",
                (mid, actor.user_id, now()),
            )
            record(
                self.db,
                actor,
                "team.message",
                "company",
                company_id,
                {"message_id": mid, "to_dept": to_dept},
            )
            return mid

    def _visible(self, actor, c):
        """SQL fragment + args: lead and staff see every message; a member sees broadcasts, mail for their department, and what they sent."""
        if self._lead(actor, c) or actor.can("company.read_all"):
            return "1=1", ()
        mine = self._my_dept(actor, c)
        return "(m.to_dept IS NULL OR m.to_dept=? OR m.from_user=? OR m.from_dept=?)", (
            mine or "-",
            actor.user_id,
            mine or "-",
        )

    def inbox(self, actor, company_id, unread_only=False, limit=100):
        c = self._co(actor, company_id)
        cond, args = self._visible(actor, c)
        rows = self.db.all(
            f"SELECT m.*,u.name sender,fd.name from_department,td.name to_department,(r.read_at IS NOT NULL) read FROM dept_messages m JOIN users u ON u.id=m.from_user "
            "LEFT JOIN departments fd ON fd.id=m.from_dept LEFT JOIN departments td ON td.id=m.to_dept "
            f"LEFT JOIN dept_message_reads r ON r.message_id=m.id AND r.user_id=? WHERE m.company_id=? AND {cond} "
            "ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?",
            (actor.user_id, company_id, *args, min(int(limit), 500)),
        )
        return [r for r in rows if not (unread_only and r["read"])]

    def thread(self, actor, company_id, thread_id):
        msgs = [
            m
            for m in self.inbox(actor, company_id, limit=500)
            if m["thread_id"] == thread_id
        ]
        if not msgs:
            raise NotFound("thread")
        return sorted(msgs, key=lambda m: (m["created_at"], m["id"]))

    def mark_read(self, actor, company_id, message_id):
        self._co(actor, company_id)
        if not any(
            m["id"] == message_id for m in self.inbox(actor, company_id, limit=500)
        ):
            raise NotFound("message")
        self.db.run(
            "INSERT OR IGNORE INTO dept_message_reads(message_id,user_id,read_at) VALUES(?,?,?)",
            (message_id, actor.user_id, now()),
        )

    # ---- VB102 interdepartmental workflow -------------------------------------------------------------------------
    def create_request(
        self,
        actor,
        company_id,
        kind,
        title,
        detail="",
        to_dept=None,
        due_date=None,
        from_dept=None,
    ):
        c = self._co(actor, company_id, write=True)
        inst = require_institution(actor)
        if kind not in REQUEST_KINDS:
            raise ValidationFailed(
                "unknown request kind: " + ", ".join(sorted(REQUEST_KINDS))
            )
        frm = self._my_dept(actor, c)
        if (
            from_dept and from_dept != frm
        ):  # the lead (who sits in no department) may raise a request for a department
            if not self._lead(actor, c):
                raise Forbidden("you can only raise requests for your own department")
            frm = self._dept(company_id, from_dept)["id"]
        if not frm:
            raise ValidationFailed(
                "you must be placed in a department before raising a request"
            )
        if not to_dept and REQUEST_KINDS[kind]:
            d = self.db.one(
                "SELECT id FROM departments WHERE company_id=? AND name=?",
                (company_id, REQUEST_KINDS[kind]),
            )
            to_dept = d["id"] if d else None
        if not to_dept:
            raise ValidationFailed("to_dept is required for this request")
        self._dept(company_id, to_dept)
        if to_dept == frm:
            raise ValidationFailed("a request must go to a different department")
        if due_date is not None:
            try:
                import datetime as dt

                dt.date.fromisoformat(due_date)
            except Exception:
                raise ValidationFailed("due_date must be YYYY-MM-DD")
        with self.db.tx():
            rid = self.db.insert(
                "dept_requests",
                institution_id=inst,
                company_id=company_id,
                kind=kind,
                title=_text(title, "title", 200),
                detail=(detail or "")[:5000],
                from_dept=frm,
                to_dept=to_dept,
                status=OPEN,
                due_date=due_date,
                created_by=actor.user_id,
                created_at=now(),
                updated_at=now(),
            )
            self.db.insert(
                "dept_request_events",
                request_id=rid,
                actor_id=actor.user_id,
                from_status=None,
                to_status=OPEN,
                note="raised",
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "team.request_create",
                "dept_request",
                rid,
                {"company_id": company_id, "kind": kind, "to_dept": to_dept},
            )
            return rid

    def _request(self, actor, company_id, request_id):
        c = self._co(actor, company_id)
        r = self.db.one(
            "SELECT * FROM dept_requests WHERE id=? AND company_id=?",
            (request_id, company_id),
        )
        if not r:
            raise NotFound("request")
        mine = self._my_dept(actor, c)
        if not (
            self._lead(actor, c)
            or actor.can("company.read_all")
            or mine in (r["from_dept"], r["to_dept"])
            or r["created_by"] == actor.user_id
        ):
            raise NotFound("request")
        return c, r, mine

    def transition_request(
        self, actor, company_id, request_id, to_status, note="", assignee=None
    ):
        c, r, mine = self._request(actor, company_id, request_id)
        self._co(actor, company_id, write=True)
        if to_status not in FLOW.get(r["status"], set()):
            raise Conflict(f"cannot move a {r['status']} request to {to_status}")
        lead = self._lead(actor, c)
        if to_status in TARGET_SIDE and not (lead or mine == r["to_dept"]):
            raise Forbidden("only the receiving department can do this")
        if to_status == CANCELLED and not (lead or r["created_by"] == actor.user_id):
            raise Forbidden("only the person who raised the request can cancel it")
        if to_status == REJECTED:
            _text(note, "a reason")
        if assignee:
            m = self._member(company_id, assignee)
            if not (m or assignee == c["owner_id"]):
                raise ValidationFailed("assignee must be a member of this company")
        with self.db.tx():
            self.db.run(
                "UPDATE dept_requests SET status=?,updated_at=?,assignee=COALESCE(?,assignee),closed_at=? WHERE id=?",
                (
                    to_status,
                    now(),
                    assignee,
                    now() if to_status in CLOSED else None,
                    request_id,
                ),
            )
            self.db.insert(
                "dept_request_events",
                request_id=request_id,
                actor_id=actor.user_id,
                from_status=r["status"],
                to_status=to_status,
                note=(note or "")[:2000],
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "team.request_" + to_status.lower(),
                "dept_request",
                request_id,
                {"company_id": company_id},
            )

    def get_request(self, actor, company_id, request_id):
        c, r, _ = self._request(actor, company_id, request_id)
        return {
            **r,
            "history": self.db.all(
                "SELECT actor_id,from_status,to_status,note,created_at FROM dept_request_events WHERE request_id=? ORDER BY created_at, rowid",
                (request_id,),
            ),
        }

    def list_requests(self, actor, company_id, status=None, department_id=None):
        c = self._co(actor, company_id)
        rows = self.db.all(
            "SELECT r.*,fd.name from_department,td.name to_department FROM dept_requests r JOIN departments fd ON fd.id=r.from_dept JOIN departments td ON td.id=r.to_dept "
            "WHERE r.company_id=? ORDER BY r.created_at DESC, r.rowid DESC",
            (company_id,),
        )
        mine = self._my_dept(actor, c)
        if not (self._lead(actor, c) or actor.can("company.read_all")):
            rows = [
                r
                for r in rows
                if mine in (r["from_dept"], r["to_dept"])
                or r["created_by"] == actor.user_id
            ]
        if status:
            rows = [r for r in rows if r["status"] == status]
        if department_id:
            rows = [r for r in rows if department_id in (r["from_dept"], r["to_dept"])]
        return rows

    def workflow_report(self, actor, company_id, today=None):
        self._co(actor, company_id)
        import datetime as dt

        today = today or dt.date.today().isoformat()
        rows = self.list_requests(actor, company_id)
        flows = {}
        for r in rows:
            k = (r["from_department"], r["to_department"])
            f = flows.setdefault(
                k,
                {
                    "from": k[0],
                    "to": k[1],
                    "open": 0,
                    "done": 0,
                    "rejected": 0,
                    "cancelled": 0,
                },
            )
            f[
                {"DONE": "done", "REJECTED": "rejected", "CANCELLED": "cancelled"}.get(
                    r["status"], "open"
                )
            ] += 1
        overdue = [
            {
                "id": r["id"],
                "title": r["title"],
                "to_department": r["to_department"],
                "due_date": r["due_date"],
            }
            for r in rows
            if r["status"] not in CLOSED and r["due_date"] and r["due_date"] < today
        ]
        cycle = []
        for r in rows:
            if r["status"] == DONE and r["closed_at"]:
                a, b = (
                    dt.datetime.fromisoformat(r["created_at"].replace("Z", "+00:00")),
                    dt.datetime.fromisoformat(r["closed_at"].replace("Z", "+00:00")),
                )
                cycle.append((b - a).total_seconds() / 3600)
        return {
            "total": len(rows),
            "by_status": {
                s: sum(1 for r in rows if r["status"] == s)
                for s in (OPEN, ACCEPTED, IN_PROGRESS, DONE, REJECTED, CANCELLED)
            },
            "flows": sorted(flows.values(), key=lambda f: (f["from"], f["to"])),
            "overdue": overdue,
            "avg_cycle_hours": round(sum(cycle) / len(cycle), 2) if cycle else None,
        }

    # ---- IN005 calendar export (one-way iCalendar feed of request due dates) ---------------------------------------------
    def calendar_ics(self, actor, company_id):
        """RFC 5545 feed of the open requests the person can see that have a due date. One-way export: no calendar provider, no sync back."""
        import hashlib

        c = self._co(actor, company_id)
        esc = lambda s: (
            s.replace("\\", "\\\\")
            .replace(";", "\\;")
            .replace(",", "\\,")
            .replace("\n", "\\n")
        )
        out = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Virtual Business Lab//Team requests//EN",
            "CALSCALE:GREGORIAN",
        ]
        for r in self.list_requests(actor, company_id):
            if r["status"] in CLOSED or not r["due_date"]:
                continue
            d = r["due_date"].replace("-", "")
            out += [
                "BEGIN:VEVENT",
                f"UID:{r['id']}@vbl",
                "DTSTAMP:"
                + r["updated_at"][:19]
                .replace("-", "")
                .replace(":", "")
                .replace("T", "T")
                + "Z",
                f"DTSTART;VALUE=DATE:{d}",
                f"SUMMARY:{esc(r['title'])} ({esc(r['from_department'])} to {esc(r['to_department'])})",
                f"STATUS:{'CONFIRMED' if r['status'] != OPEN else 'TENTATIVE'}",
                "END:VEVENT",
            ]
        out.append("END:VCALENDAR")
        return "\r\n".join(out) + "\r\n"
