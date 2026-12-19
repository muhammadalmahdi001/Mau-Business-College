"""Batch 41 - FE-DASH-02 / SC004 / EO016: one read of what is due. Reads only; it creates and changes nothing.

`upcoming` gathers, for one company, the open tasks, open action items, unfinished project tasks, pending milestones and the calendar
(events and period ends) that fall due inside a window, and separates what is already overdue. `mine` does that for every active company the
signed-in person owns or belongs to, and adds their active scenario runs with their deadlines. Each company is read through the same
enterprise service as the register screens, so permission, tenant isolation and visibility rules are the register engine's, not repeated here.
"""

import datetime as dt
from ..errors import ValidationFailed, VBLError
from ..security import require_institution

# kind -> (title field, open statuses)
SOURCES = {
    "task": ("title", ("OPEN", "IN_PROGRESS")),
    "action_item": ("description", ("OPEN",)),
    "project_task": ("title", ("TODO", "IN_PROGRESS")),
    "milestone": ("title", ("PENDING",)),
}


def _day(v, name):
    try:
        return dt.date.fromisoformat(v).isoformat()
    except (TypeError, ValueError):
        raise ValidationFailed(f"{name} must be a date such as 2026-03-31")


REVIEW_SLA_DAYS = int(
    __import__("os").environ.get("VBL_REVIEW_SLA_DAYS", "7")
)  # batch 49: days an assessor has to decide an attempt


class DeadlinesService:
    def __init__(self, db, enterprise, registers):
        self.db, self.ent, self.reg = db, enterprise, registers

    def upcoming(self, actor, cid, as_of, within_days=14):
        start = _day(as_of, "as_of")
        if (
            isinstance(within_days, bool)
            or not isinstance(within_days, int)
            or not 1 <= within_days <= 365
        ):
            raise ValidationFailed(
                "within_days must be a whole number of days, 1 to 365"
            )
        end = (
            dt.date.fromisoformat(start) + dt.timedelta(days=within_days)
        ).isoformat()
        items, undated = [], 0
        for kind, (title, open_statuses) in SOURCES.items():
            for st in open_statuses:
                for r in self.ent.list(actor, cid, kind, st):
                    due = r["data"].get("due_date")
                    if not due:
                        undated += kind == "task"
                        continue
                    if due <= end:
                        items.append(
                            {
                                "kind": kind,
                                "id": r["id"],
                                "title": r["data"].get(title),
                                "due": due,
                                "status": r["status"],
                                "overdue": due < start,
                            }
                        )
        for e in self.ent.calendar(actor, cid, start, end):
            items.append(
                {
                    "kind": "calendar",
                    "id": e["id"],
                    "title": e["title"],
                    "due": e["date"],
                    "status": e["type"],
                    "overdue": False,
                }
            )
        items.sort(key=lambda x: (x["due"], x["kind"], x["title"] or ""))
        return {
            "company_id": cid,
            "as_of": start,
            "through": end,
            "overdue": [x for x in items if x["overdue"]],
            "upcoming": [x for x in items if not x["overdue"]],
            "undated_open_tasks": undated,
        }

    def mine(self, actor, as_of, within_days=14):
        inst = require_institution(actor)
        start = _day(as_of, "as_of")
        rows = self.db.all(
            "SELECT id,name FROM companies WHERE institution_id=? AND status='ACTIVE' AND (owner_id=? OR id IN (SELECT company_id FROM company_members "
            "WHERE user_id=? AND status='ACTIVE')) ORDER BY name",
            (inst, actor.user_id, actor.user_id),
        )
        companies, skipped = [], 0
        for c in rows:
            try:
                u = self.upcoming(actor, c["id"], start, within_days)
            except VBLError:
                skipped += 1  # a company the person may no longer read is left out, not an error for the whole page
                continue
            companies.append(
                {
                    "company_id": c["id"],
                    "name": c["name"],
                    "overdue": u["overdue"],
                    "upcoming": u["upcoming"],
                }
            )
        end = (
            dt.date.fromisoformat(start) + dt.timedelta(days=within_days)
        ).isoformat()
        runs = []
        if actor.role == "student":
            for r in self.reg.student_workload(actor, actor.user_id):
                d = (r["deadline"] or "")[:10]
                if d and d <= end:
                    runs.append({**r, "overdue": d < start})
        n = sum(len(c["overdue"]) for c in companies) + sum(
            1 for r in runs if r["overdue"]
        )
        return {
            "as_of": start,
            "through": end,
            "companies": companies,
            "runs": runs,
            "overdue_count": n,
            "companies_skipped": skipped,
        }

    # ---- IN005 (batch 48): the signed-in person's own calendar feed ----------------------------------------------------------
    def mine_ics(self, actor, as_of, within_days=60):
        """RFC 5545 feed of everything `mine` lists (open company deadlines, scenario-run deadlines) plus the student's own approved or active
        placements as all-day spans. One-way export: it creates nothing and syncs nothing back. Dates only; no amounts, no evidence text."""
        import hashlib

        data = self.mine(actor, as_of, within_days)
        esc = lambda t: (
            str(t or "")
            .replace("\\", "\\\\")
            .replace(";", "\\;")
            .replace(",", "\\,")
            .replace("\n", "\\n")
        )
        stamp = data["as_of"].replace("-", "") + "T000000Z"
        out = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Virtual Business Lab//My deadlines//EN",
            "CALSCALE:GREGORIAN",
        ]

        def ev(uid, day, title, cat, end=None):
            uid = hashlib.sha256(uid.encode()).hexdigest()[:24]
            d = day.replace("-", "")
            lines = [
                "BEGIN:VEVENT",
                f"UID:{uid}@vbl",
                f"DTSTAMP:{stamp}",
                f"DTSTART;VALUE=DATE:{d}",
            ]
            if end:
                lines.append(
                    "DTEND;VALUE=DATE:"
                    + (dt.date.fromisoformat(end) + dt.timedelta(days=1))
                    .isoformat()
                    .replace("-", "")
                )
            out.extend(
                lines + [f"SUMMARY:{esc(title)}", f"CATEGORIES:{cat}", "END:VEVENT"]
            )

        for c in data["companies"]:
            for x in c["overdue"] + c["upcoming"]:
                ev(
                    f"{x['kind']}:{x['id']}",
                    x["due"],
                    f"{x['title'] or x['kind']} ({c['name']})"
                    + (" - OVERDUE" if x["overdue"] else ""),
                    x["kind"].upper(),
                )
        for r in data["runs"]:
            ev(
                f"run:{r['run']}",
                r["deadline"][:10],
                f"Scenario run deadline: {r['template']}"
                + (" - OVERDUE" if r["overdue"] else ""),
                "SCENARIO_RUN",
            )
        if actor.role == "student":
            for st in ("APPROVED", "ACTIVE"):
                for r in self.reg.list(
                    actor, "placement", st, {"student": actor.user_id}
                ):
                    d = r["data"]
                    if (
                        d["end_date"] >= data["as_of"]
                        and d["start_date"] <= data["through"]
                    ):
                        ev(
                            f"placement:{r['id']}",
                            d["start_date"],
                            "Industrial attachment",
                            "PLACEMENT",
                            d["end_date"],
                        )
        # batch 49: assessment dates. An attempt has no due date of its own, so the date is the institution's review window (REVIEW_SLA_DAYS after submission).
        # Students see when a decision is expected on their own open attempts; assessors see when each open attempt in their institution must be decided.
        if actor.role == "student" or actor.can("assessment.decide"):
            sql, args = (
                "SELECT a.id,a.status,a.submitted_at,c.title FROM assessment_attempts a JOIN competencies c ON c.id=a.competency_id WHERE a.institution_id=? AND a.status<>'DECIDED'",
                [actor.institution_id],
            )
            if actor.role == "student":
                sql, args = sql + " AND a.student_id=?", args + [actor.user_id]
            for a in self.db.all(
                sql + " ORDER BY a.submitted_at LIMIT 200", tuple(args)
            ):
                due = (
                    dt.date.fromisoformat(a["submitted_at"][:10])
                    + dt.timedelta(days=REVIEW_SLA_DAYS)
                ).isoformat()
                if due <= data["through"]:
                    late = due < data["as_of"]
                    what = (
                        "Assessment decision expected"
                        if actor.role == "student"
                        else "Assessment to decide"
                    )
                    ev(
                        f"attempt:{a['id']}",
                        due,
                        f"{what}: {a['title']}" + (" - OVERDUE" if late else ""),
                        "ASSESSMENT",
                    )
        out.append("END:VCALENDAR")
        return "\r\n".join(out) + "\r\n"
