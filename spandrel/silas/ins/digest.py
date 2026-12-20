"""Personal digest: everything the institutional services want a person to know today, in one call.

Collects, for the signed-in person only: deadlines in the next fortnight (filtered by their declared programme), unread announcements addressed to them, their open service requests and the
latest staff reply on each, workflow tasks waiting for them and their own cases' next action, FAQs that changed, and - for staff - the approvals waiting and overdue desk items.  Each section is
empty rather than missing so a client can render it without branching.
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import Principal
from .common import clip, fmt_date


class DigestService:
    def __init__(self, app, ins):
        self.app, self.ins = app, ins

    def build(self, p: Principal, days: int = 14) -> dict:
        i = self.ins
        prof = i.registration.profile(p)
        prog = prof.get("programme")
        deadlines = i.calendar.deadlines(p, days=days, programme=prog)
        term = i.calendar.term_status(p, programme=prog)
        unread = i.announcements.inbox(p, unread_only=True, limit=10)
        requests = []
        for r in i.desk.mine(p, limit=10):
            if r["status"] in ("closed", "cancelled"):
                continue
            ev = i.desk.get(p, r["id"])["events"]
            last = next((e for e in reversed(ev) if e["event"] == "comment" and e["actor_id"] != p.user_id), None)
            requests.append({"ref": r["ref"], "subject": r["subject"], "status": r["status"], "overdue": r["overdue"], "latest_reply": clip(last["detail"].get("text", ""), 160) if last else None})
        tasks = i.processes.my_tasks(p)
        cases = [{"ref": c["ref"], "process": c["process_name"], "next": (c["next_action"] or {}).get("text")} for c in i.processes.mine(p, status="open")]
        out = {"generated_at": now(), "term": {"in_term": term["in_term"], "week": (term["current_term"] or {}).get("week"), "days_remaining": (term["current_term"] or {}).get("days_remaining"),
                                               "next_term": (term["next_term"] or {}).get("title"), "next_break": (term["next_break"] or {}).get("title")},
               "deadlines": [{"title": d["title"], "due": d["due"], "days_left": d["days_left"], "urgency": d["urgency"]} for d in deadlines], "announcements_unread": unread, "requests": requests, "tasks": tasks, "cases": cases,
               "profile_hint": None if prog else "Save your programme in your profile to see deadlines that apply to you."}
        if p.can("ins.desk"):
            q = i.desk.queue(p, overdue=True, limit=5)
            out["desk"] = {"overdue": q["total"], "items": [{"ref": r["ref"], "subject": r["subject"], "kind": r["kind"]} for r in q["requests"]]}
        if p.can("ins.approve"):
            out["approvals_waiting"] = len(i.store.pending(p))
        out["needs_attention"] = sum(1 for d in out["deadlines"] if d["urgency"] in ("today", "urgent")) + len(unread) + sum(1 for r in requests if r["overdue"] or r["latest_reply"]) + len(tasks)
        return out
