"""RES023 Research Timeline Management.

Task scheduling with a working calendar (Mon-Fri by default, Kenyan public holidays including Easter computed per year, plus project-specific days off), finish-to-start
dependencies, milestones, the critical path method (forward and backward pass, total slack, critical path, cycle detection), progress tracking against the plan, projected finish
with deadline-overrun risk, what-if slip analysis, saved baselines with variance, Gantt data, iCalendar export and reminders (upcoming and overdue work) delivered as
notifications and platform events.
"""
from __future__ import annotations
from datetime import date, datetime, timedelta, timezone

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from .common import Analyses, Projects

STATUSES = ("todo", "doing", "done", "blocked")
FIXED_HOLIDAYS = {(1, 1): "New Year's Day", (5, 1): "Labour Day", (6, 1): "Madaraka Day", (10, 10): "Huduma Day", (10, 20): "Mashujaa Day", (12, 12): "Jamhuri Day", (12, 25): "Christmas Day", (12, 26): "Boxing Day"}


def easter(year: int) -> date:
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    f, g = (b + 8) // 25, (b - (b + 8) // 25 + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(year, month, day + 1)


def kenya_holidays(year: int) -> dict[date, str]:
    out = {date(year, m, d): n for (m, d), n in FIXED_HOLIDAYS.items()}
    e = easter(year)
    out[e - timedelta(days=2)], out[e + timedelta(days=1)] = "Good Friday", "Easter Monday"
    for d0, n in list(out.items()):                       # a holiday on Sunday is observed on Monday (Public Holidays Act)
        if d0.weekday() == 6 and (d0 + timedelta(days=1)) not in out:
            out[d0 + timedelta(days=1)] = n + " (observed)"
    return out


class Calendar:
    def __init__(self, holidays: set[date] | None = None, workdays=(0, 1, 2, 3, 4), use_kenya: bool = True):
        self.workdays, self.use_kenya, self.extra, self._cache = set(workdays), use_kenya, holidays or set(), {}

    def is_off(self, d: date) -> bool:
        if d.weekday() not in self.workdays or d in self.extra:
            return True
        if self.use_kenya:
            if d.year not in self._cache:
                self._cache[d.year] = kenya_holidays(d.year)
            return d in self._cache[d.year]
        return False

    def next_work(self, d: date) -> date:
        while self.is_off(d):
            d += timedelta(days=1)
        return d

    def add_work(self, d: date, n: int) -> date:
        """The date n working days after d (d itself must be a working day)."""
        while n > 0:
            d += timedelta(days=1)
            if not self.is_off(d):
                n -= 1
        return d

    def prev_work(self, d: date) -> date:
        while self.is_off(d):
            d -= timedelta(days=1)
        return d

    def work_days_between(self, a: date, b: date) -> int:
        n, d = 0, a
        while d < b:
            d += timedelta(days=1)
            if not self.is_off(d):
                n += 1
        return n


def parse_day(s: str | None, field: str = "date") -> date | None:
    if s in (None, ""):
        return None
    try:
        return date.fromisoformat(s)
    except ValueError:
        raise ValidationError(f"{field} must be YYYY-MM-DD")


def cpm(tasks: list[dict], start: date, cal: Calendar, *, deadline: date | None = None, floor: dict[str, date] | None = None) -> dict:
    """tasks: [{"id","title","duration","depends_on":[ids],"milestone","fixed_start":date|None}].  Durations are in working days.  Returns per-task ES/EF/LS/LF, slack and the critical path."""
    by = {t["id"]: t for t in tasks}
    for t in tasks:
        for d in t["depends_on"]:
            if d not in by:
                raise ValidationError(f"task '{t['title']}' depends on an unknown task {d}")
    order, state = [], {}

    def visit(tid, trail):
        if state.get(tid) == 2:
            return
        if state.get(tid) == 1:
            cyc = trail[trail.index(tid):] + [tid]
            raise ValidationError("the dependencies form a cycle: " + " -> ".join(by[x]["title"] for x in cyc), detail={"cycle": cyc})
        state[tid] = 1
        for d in by[tid]["depends_on"]:
            visit(d, trail + [tid])
        state[tid] = 2
        order.append(tid)
    for t in tasks:
        visit(t["id"], [])
    es, ef = {}, {}
    for tid in order:
        t = by[tid]
        preds_finish = [ef[d] for d in t["depends_on"]]
        earliest = cal.next_work(start)
        if preds_finish:
            latest_pred = max(preds_finish)
            earliest = latest_pred if t["milestone"] else cal.next_work(latest_pred + timedelta(days=1))
        if t.get("fixed_start"):
            earliest = max(earliest, cal.next_work(t["fixed_start"]))
        if floor and tid in floor:
            earliest = max(earliest, cal.next_work(floor[tid]))
        es[tid] = earliest
        dur = 0 if t["milestone"] else max(1, int(round(t["duration"])))
        ef[tid] = earliest if dur <= 1 else cal.add_work(earliest, dur - 1)
    finish = max(ef.values()) if ef else start
    horizon = finish                                  # slack is measured against the plan's own finish; the deadline only feeds the risk report
    succ = {tid: [t["id"] for t in tasks if tid in t["depends_on"]] for tid in by}
    ls, lf = {}, {}
    for tid in reversed(order):
        t = by[tid]
        dur = 0 if t["milestone"] else max(1, int(round(t["duration"])))
        if succ[tid]:
            nxt = min(ls[s] for s in succ[tid])
            lf[tid] = nxt if by[succ[tid][0]]["milestone"] and all(by[s]["milestone"] for s in succ[tid]) else cal.prev_work(nxt - timedelta(days=1))
        else:
            lf[tid] = horizon
        ls[tid] = lf[tid] if dur <= 1 else _sub_work(lf[tid], dur - 1, cal)
    rows = []
    for t in tasks:
        tid = t["id"]
        slack = cal.work_days_between(ef[tid], lf[tid]) if lf[tid] >= ef[tid] else -cal.work_days_between(lf[tid], ef[tid])
        rows.append({"id": tid, "title": t["title"], "duration": 0 if t["milestone"] else max(1, int(round(t["duration"]))), "milestone": bool(t["milestone"]), "depends_on": t["depends_on"], "es": es[tid].isoformat(), "ef": ef[tid].isoformat(),
                     "ls": ls[tid].isoformat(), "lf": lf[tid].isoformat(), "slack_days": slack, "critical": slack <= 0})
    crit = [r["id"] for r in sorted(rows, key=lambda r: r["es"]) if r["critical"]]
    return {"start": cal.next_work(start).isoformat(), "finish": finish.isoformat(), "deadline": deadline.isoformat() if deadline else None, "tasks": rows, "critical_path": crit,
            "working_days": cal.work_days_between(cal.next_work(start), finish) + 1 if tasks else 0}


def _sub_work(d: date, n: int, cal: Calendar) -> date:
    while n > 0:
        d -= timedelta(days=1)
        if not cal.is_off(d):
            n -= 1
    return d


def ics_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def fold(line: str) -> str:
    raw = line.encode("utf-8")
    if len(raw) <= 75:
        return line
    out, cur = [], b""
    for ch in line:
        b = ch.encode("utf-8")
        if len(cur) + len(b) > (75 if not out else 74):
            out.append(cur.decode("utf-8")); cur = b
        else:
            cur += b
    out.append(cur.decode("utf-8"))
    return "\r\n ".join(out)


class TimelineService:
    def __init__(self, app, projects: Projects, analyses: Analyses, notifier):
        self.app, self.db, self.pr, self.an, self.notify = app, app.db, projects, analyses, notifier

    # ---------------------------------------------------------------- tasks
    def _pub(self, r: dict) -> dict:
        return {"id": r["id"], "title": r["title"], "description": r["description"], "assignee": r["assignee"], "status": r["status"], "duration_days": r["duration_days"], "depends_on": jloads(r["depends_on"], []),
                "start_date": r["start_date"], "due_date": r["due_date"], "milestone": bool(r["milestone"]), "progress": r["progress"]}

    def add_task(self, p: Principal, pid: str, title: str, *, duration_days: float = 1, depends_on: list[str] | None = None, assignee: str | None = None, milestone: bool = False, start_date: str | None = None,
                 due_date: str | None = None, description: str = "") -> dict:
        self.pr.writable(p, pid)
        if not title.strip():
            raise ValidationError("title is required")
        if duration_days < 0 or duration_days > 1000:
            raise ValidationError("duration_days must be between 0 and 1000")
        deps = list(dict.fromkeys(depends_on or []))
        for d in deps:
            if not self.db.one("SELECT 1 FROM res_tasks WHERE id=? AND project_id=?", [d, pid]):
                raise NotFound(f"dependency {d} not found in this project")
        if assignee and assignee not in self.pr.members(pid):
            raise ValidationError("the assignee must be a member of the project")
        parse_day(start_date, "start_date"); parse_day(due_date, "due_date")
        tid, ts = new_id("rt"), now()
        self.db.insert("res_tasks", {"id": tid, "project_id": pid, "tenant_id": p.tenant_id, "title": title.strip()[:200], "description": description, "assignee": assignee, "status": "todo", "duration_days": 0 if milestone else duration_days or 1,
                                     "depends_on": jdumps(deps), "start_date": start_date, "due_date": due_date, "milestone": int(milestone), "progress": 0.0, "created_at": ts, "updated_at": ts})
        if assignee:
            self.notify(p, pid, [assignee], "task.assigned", {"task_id": tid, "title": title})
        self.pr.log(p, pid, "task.added", tid, {"title": title[:80]})
        return self._pub(self.db.one("SELECT * FROM res_tasks WHERE id=?", [tid]))

    def update_task(self, p: Principal, pid: str, tid: str, **f) -> dict:
        self.pr.writable(p, pid)
        r = self.db.one("SELECT * FROM res_tasks WHERE id=? AND project_id=?", [tid, pid])
        if not r:
            raise NotFound("task not found")
        upd = {}
        if "status" in f and f["status"] is not None:
            if f["status"] not in STATUSES:
                raise ValidationError("status must be one of " + ", ".join(STATUSES))
            upd["status"] = f["status"]
            if f["status"] == "done":
                upd["progress"] = 1.0
            elif f["status"] == "todo" and "progress" not in f:
                upd["progress"] = 0.0
        if f.get("progress") is not None:
            if not 0 <= f["progress"] <= 1:
                raise ValidationError("progress must be between 0 and 1")
            upd["progress"] = float(f["progress"])
            if upd["progress"] >= 1.0:
                upd["status"] = "done"
            elif upd["progress"] > 0 and r["status"] == "todo" and "status" not in upd:
                upd["status"] = "doing"
        for k in ("title", "description", "start_date", "due_date"):
            if k in f and f[k] is not None:
                upd[k] = f[k]
                if k.endswith("date"):
                    parse_day(f[k], k)
        if f.get("duration_days") is not None:
            upd["duration_days"] = f["duration_days"]
        if "depends_on" in f and f["depends_on"] is not None:
            for d in f["depends_on"]:
                if d == tid or not self.db.one("SELECT 1 FROM res_tasks WHERE id=? AND project_id=?", [d, pid]):
                    raise ValidationError(f"invalid dependency {d}")
            upd["depends_on"] = jdumps(list(dict.fromkeys(f["depends_on"])))
        if "assignee" in f:
            if f["assignee"] and f["assignee"] not in self.pr.members(pid):
                raise ValidationError("the assignee must be a member of the project")
            upd["assignee"] = f["assignee"]
            if f["assignee"] and f["assignee"] != r["assignee"]:
                self.notify(p, pid, [f["assignee"]], "task.assigned", {"task_id": tid, "title": r["title"]})
        self.db.update("res_tasks", {**upd, "updated_at": now()}, "id=?", [tid])
        try:
            self._compute(p, pid)
        except ValidationError:
            self.db.update("res_tasks", {"depends_on": r["depends_on"]}, "id=?", [tid])           # a change that creates a cycle is rolled back
            raise
        self.pr.log(p, pid, "task.updated", tid, {k: v for k, v in upd.items() if k in ("status", "progress", "assignee")})
        return self._pub(self.db.one("SELECT * FROM res_tasks WHERE id=?", [tid]))

    def delete_task(self, p: Principal, pid: str, tid: str) -> dict:
        self.pr.writable(p, pid)
        r = self.db.one("SELECT * FROM res_tasks WHERE id=? AND project_id=?", [tid, pid])
        if not r:
            raise NotFound("task not found")
        for o in self.db.query("SELECT id, depends_on FROM res_tasks WHERE project_id=?", [pid]):
            deps = jloads(o["depends_on"], [])
            if tid in deps:
                self.db.update("res_tasks", {"depends_on": jdumps([d for d in deps if d != tid] + [d for d in jloads(r["depends_on"], []) if d not in deps])}, "id=?", [o["id"]])     # reconnect the chain
        self.db.execute("DELETE FROM res_tasks WHERE id=?", [tid])
        return {"deleted": True}

    def tasks(self, p: Principal, pid: str, *, status: str | None = None, assignee: str | None = None) -> list[dict]:
        self.pr.project(p, pid)
        rows = [self._pub(r) for r in self.db.query("SELECT * FROM res_tasks WHERE project_id=? ORDER BY created_at, rowid", [pid])]
        return [r for r in rows if (not status or r["status"] == status) and (not assignee or r["assignee"] == assignee)]

    # ---------------------------------------------------------------- scheduling
    def _calendar(self, pr: dict) -> Calendar:
        s = pr["settings"]
        extra = set()
        for d in s.get("days_off", []):
            try:
                extra.add(date.fromisoformat(d))
            except ValueError:
                pass
        return Calendar(extra, tuple(s.get("workdays", (0, 1, 2, 3, 4))), bool(s.get("kenya_holidays", True)))

    def set_calendar(self, p: Principal, pid: str, *, days_off: list[str] | None = None, workdays: list[int] | None = None, kenya_holidays: bool | None = None, start_date: str | None = None, deadline: str | None = None) -> dict:
        pr = self.pr.writable(p, pid, "owner")
        s = dict(pr["settings"])
        if days_off is not None:
            for d in days_off:
                parse_day(d, "days_off")
            s["days_off"] = sorted(set(days_off))
        if workdays is not None:
            if not workdays or any(not isinstance(x, int) or not 0 <= x <= 6 for x in workdays):
                raise ValidationError("workdays are integers 0 (Monday) to 6 (Sunday)")
            s["workdays"] = sorted(set(workdays))
        if kenya_holidays is not None:
            s["kenya_holidays"] = kenya_holidays
        for k, v in (("start_date", start_date), ("deadline", deadline)):
            if v is not None:
                parse_day(v, k)
                s[k] = v
        self.db.update("res_projects", {"settings": jdumps(s), "updated_at": now()}, "id=?", [pid])
        return {k: s.get(k) for k in ("days_off", "workdays", "kenya_holidays", "start_date", "deadline")}

    def _compute(self, p: Principal, pid: str, *, start: str | None = None, as_of: date | None = None) -> dict:
        pr = self.pr.project(p, pid)
        cal = self._calendar(pr)
        s = parse_day(start, "start") or parse_day(pr["settings"].get("start_date")) or date.today()
        deadline = parse_day(pr["settings"].get("deadline"))
        rows = self.db.query("SELECT * FROM res_tasks WHERE project_id=? ORDER BY created_at, rowid", [pid])
        tasks = [{"id": r["id"], "title": r["title"], "duration": r["duration_days"], "depends_on": jloads(r["depends_on"], []), "milestone": bool(r["milestone"]), "fixed_start": parse_day(r["start_date"]), "status": r["status"], "progress": r["progress"]} for r in rows]
        floor = None
        if as_of:                                                         # unfinished work cannot start in the past
            floor = {t["id"]: as_of for t in tasks if t["status"] != "done"}
        res = cpm(tasks, s, cal, deadline=deadline, floor=floor)
        meta = {t["id"]: t for t in tasks}
        for r in res["tasks"]:
            r["status"], r["progress"] = meta[r["id"]]["status"], meta[r["id"]]["progress"]
        return res

    def schedule(self, p: Principal, pid: str, *, start: str | None = None) -> dict:
        res = self._compute(p, pid, start=start)
        by = {r["id"]: r for r in self.db.query("SELECT id, assignee FROM res_tasks WHERE project_id=?", [pid])}
        for t in res["tasks"]:
            t["assignee"] = by[t["id"]]["assignee"]
        pr = self.pr.project(p, pid)
        dl = parse_day(pr["settings"].get("deadline"))
        res["deadline_ok"] = (date.fromisoformat(res["finish"]) <= dl) if dl else None
        if dl:
            res["days_to_deadline"] = (dl - date.fromisoformat(res["finish"])).days
        return res

    def progress(self, p: Principal, pid: str, *, as_of: str | None = None, start: str | None = None) -> dict:
        today = parse_day(as_of, "as_of") or date.today()
        plan = self._compute(p, pid, start=start)
        proj = self._compute(p, pid, start=start, as_of=today)
        if not plan["tasks"]:
            return {"as_of": today.isoformat(), "percent_complete": 0.0, "planned_percent": 0.0, "tasks": 0}
        cal = self._calendar(self.pr.project(p, pid))
        wt = {t["id"]: max(t["duration"], 0.5) for t in plan["tasks"]}
        total = sum(wt.values())
        done = sum(wt[t["id"]] * t["progress"] for t in proj["tasks"])
        planned = 0.0
        for t in plan["tasks"]:
            es, ef = date.fromisoformat(t["es"]), date.fromisoformat(t["ef"])
            if today > ef:
                planned += wt[t["id"]]
            elif today >= es:
                planned += wt[t["id"]] * (cal.work_days_between(es, today) + 1) / max(1, t["duration"])
        overdue = [{"id": t["id"], "title": t["title"], "due": t["ef"], "progress": t["progress"]} for t in plan["tasks"] if t["status"] != "done" and date.fromisoformat(t["ef"]) < today]
        pf, df = date.fromisoformat(proj["finish"]), date.fromisoformat(plan["finish"])
        pr = self.pr.project(p, pid)
        dl = parse_day(pr["settings"].get("deadline"))
        slip = cal.work_days_between(df, pf) if pf > df else 0
        out = {"as_of": today.isoformat(), "percent_complete": round(100 * done / total, 1), "planned_percent": round(100 * min(planned, total) / total, 1), "schedule_index": round((done / planned), 2) if planned else None,
               "overdue": overdue, "planned_finish": plan["finish"], "projected_finish": proj["finish"], "slip_working_days": slip, "deadline": dl.isoformat() if dl else None,
               "deadline_risk": ("overrun" if dl and pf > dl else "tight" if dl and (dl - pf).days < 5 else "ok") if dl else None,
               "blocked": [t["title"] for t in proj["tasks"] if t["status"] == "blocked"], "critical_path_titles": [t["title"] for t in proj["tasks"] if t["id"] in proj["critical_path"]]}
        return out

    def what_if(self, p: Principal, pid: str, task_id: str, delay_days: int, *, start: str | None = None) -> dict:
        if not 1 <= delay_days <= 365:
            raise ValidationError("delay_days must be between 1 and 365")
        pr = self.pr.project(p, pid)
        cal = self._calendar(pr)
        s = parse_day(start, "start") or parse_day(pr["settings"].get("start_date")) or date.today()
        rows = self.db.query("SELECT * FROM res_tasks WHERE project_id=?", [pid])
        base = [{"id": r["id"], "title": r["title"], "duration": r["duration_days"], "depends_on": jloads(r["depends_on"], []), "milestone": bool(r["milestone"]), "fixed_start": parse_day(r["start_date"])} for r in rows]
        if task_id not in {t["id"] for t in base}:
            raise NotFound("task not found")
        before = cpm(base, s, cal)
        after = cpm([{**t, "duration": t["duration"] + delay_days} if t["id"] == task_id and not t["milestone"] else t for t in base], s, cal)
        b = {t["id"]: t for t in before["tasks"]}
        moved = [{"id": t["id"], "title": t["title"], "from": b[t["id"]]["ef"], "to": t["ef"]} for t in after["tasks"] if t["ef"] != b[t["id"]]["ef"]]
        dl = parse_day(pr["settings"].get("deadline"))
        return {"task_id": task_id, "delay_days": delay_days, "finish_before": before["finish"], "finish_after": after["finish"], "project_slip_working_days": cal.work_days_between(date.fromisoformat(before["finish"]), date.fromisoformat(after["finish"])),
                "affected_tasks": moved, "was_critical": b[task_id]["critical"], "breaks_deadline": bool(dl and date.fromisoformat(after["finish"]) > dl)}

    def save_baseline(self, p: Principal, pid: str, label: str = "baseline", *, start: str | None = None) -> dict:
        self.pr.writable(p, pid, "owner")
        res = self._compute(p, pid, start=start)
        bid = new_id("rbl")
        self.db.insert("res_baselines", {"id": bid, "project_id": pid, "tenant_id": p.tenant_id, "label": label[:60], "schedule": jdumps({t["id"]: {"title": t["title"], "es": t["es"], "ef": t["ef"]} for t in res["tasks"]} | {"__finish": res["finish"]}), "created_by": p.user_id, "created_at": now()})
        return {"id": bid, "label": label, "finish": res["finish"], "tasks": len(res["tasks"])}

    def variance(self, p: Principal, pid: str, baseline_id: str | None = None, *, as_of: str | None = None) -> dict:
        self.pr.project(p, pid)
        r = self.db.one("SELECT * FROM res_baselines WHERE project_id=? AND (id=? OR ?1 IS NULL) ORDER BY created_at DESC LIMIT 1".replace("?1", "?"), [pid, baseline_id, baseline_id]) if baseline_id else self.db.one("SELECT * FROM res_baselines WHERE project_id=? ORDER BY created_at DESC LIMIT 1", [pid])
        if not r:
            raise NotFound("no baseline saved for this project")
        base = jloads(r["schedule"], {})
        cur = self._compute(p, pid, as_of=parse_day(as_of, "as_of") or date.today())
        cal = self._calendar(self.pr.project(p, pid))
        rows = []
        for t in cur["tasks"]:
            b = base.get(t["id"])
            if not b:
                rows.append({"id": t["id"], "title": t["title"], "change": "added"}); continue
            d_ef = date.fromisoformat(t["ef"]); b_ef = date.fromisoformat(b["ef"])
            var = cal.work_days_between(b_ef, d_ef) if d_ef > b_ef else -cal.work_days_between(d_ef, b_ef)
            rows.append({"id": t["id"], "title": t["title"], "baseline_finish": b["ef"], "current_finish": t["ef"], "variance_working_days": var})
        removed = [{"id": k, "title": v["title"]} for k, v in base.items() if not k.startswith("__") and k not in {t["id"] for t in cur["tasks"]}]
        return {"baseline": {"id": r["id"], "label": r["label"], "created_at": r["created_at"]}, "baseline_finish": base["__finish"], "current_finish": cur["finish"], "tasks": rows, "removed": removed,
                "finish_variance_working_days": cal.work_days_between(date.fromisoformat(base["__finish"]), date.fromisoformat(cur["finish"])) if cur["finish"] > base["__finish"] else -cal.work_days_between(date.fromisoformat(cur["finish"]), date.fromisoformat(base["__finish"]))}

    def gantt(self, p: Principal, pid: str, *, start: str | None = None) -> dict:
        s = self.schedule(p, pid, start=start)
        if not s["tasks"]:
            return {"bars": [], "start": None, "finish": None}
        t0 = date.fromisoformat(s["start"])
        bars = [{"id": t["id"], "title": t["title"], "start": t["es"], "end": t["ef"], "offset_days": (date.fromisoformat(t["es"]) - t0).days, "length_days": (date.fromisoformat(t["ef"]) - date.fromisoformat(t["es"])).days + 1,
                 "critical": t["critical"], "milestone": t["milestone"], "progress": t["progress"], "depends_on": t["depends_on"], "assignee": t.get("assignee")} for t in sorted(s["tasks"], key=lambda t: (t["es"], t["ef"]))]
        return {"start": s["start"], "finish": s["finish"], "bars": bars, "critical_path": s["critical_path"]}

    def ics(self, p: Principal, pid: str, *, start: str | None = None) -> str:
        pr = self.pr.project(p, pid)
        s = self.schedule(p, pid, start=start)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MAU Business College//SILAS Research//EN", "CALSCALE:GREGORIAN", f"X-WR-CALNAME:{ics_escape(pr['title'])}"]
        for t in s["tasks"]:
            d0, d1 = date.fromisoformat(t["es"]), date.fromisoformat(t["ef"]) + timedelta(days=1)
            lines += ["BEGIN:VEVENT", f"UID:{t['id']}@silas.mau", f"DTSTAMP:{stamp}", f"DTSTART;VALUE=DATE:{d0.strftime('%Y%m%d')}", f"DTEND;VALUE=DATE:{(d0 + timedelta(days=1) if t['milestone'] else d1).strftime('%Y%m%d')}",
                      f"SUMMARY:{ics_escape(('MILESTONE: ' if t['milestone'] else '') + t['title'])}", f"DESCRIPTION:{ics_escape('Critical path task' if t['critical'] else 'Slack: ' + str(t['slack_days']) + ' working days')}", f"STATUS:{'CONFIRMED' if t['status'] != 'done' else 'CONFIRMED'}",
                      "BEGIN:VALARM", "TRIGGER:-P1D", "ACTION:DISPLAY", f"DESCRIPTION:{ics_escape(t['title'])} starts tomorrow", "END:VALARM", "END:VEVENT"]
        lines.append("END:VCALENDAR")
        return "\r\n".join(fold(l) for l in lines) + "\r\n"

    def reminders(self, p: Principal, pid: str, *, days_ahead: int = 3, as_of: str | None = None, notify: bool = False, start: str | None = None) -> dict:
        self.pr.project(p, pid)
        today = parse_day(as_of, "as_of") or date.today()
        s = self._compute(p, pid, start=start)
        assign = {r["id"]: r["assignee"] for r in self.db.query("SELECT id, assignee FROM res_tasks WHERE project_id=?", [pid])}
        up, od = [], []
        for t in s["tasks"]:
            if t["status"] == "done":
                continue
            es, ef = date.fromisoformat(t["es"]), date.fromisoformat(t["ef"])
            if ef < today:
                od.append({"id": t["id"], "title": t["title"], "due": t["ef"], "days_overdue": (today - ef).days, "assignee": assign.get(t["id"])})
            elif es <= today + timedelta(days=days_ahead):
                up.append({"id": t["id"], "title": t["title"], "starts": t["es"], "due": t["ef"], "assignee": assign.get(t["id"])})
        sent = 0
        if notify:
            for item in od + up:
                if item["assignee"]:
                    kind = "task.overdue" if "days_overdue" in item else "task.upcoming"
                    sent += self.notify(p, pid, [item["assignee"]], kind, {"task_id": item["id"], "title": item["title"]})
            self.app.events.publish("res.reminders", {"project_id": pid, "overdue": len(od), "upcoming": len(up)}, tenant_id=p.tenant_id)
        return {"as_of": today.isoformat(), "upcoming": up, "overdue": od, "notifications_sent": sent}

    def holidays(self, year: int) -> list[dict]:
        if not 2000 <= year <= 2100:
            raise ValidationError("year must be between 2000 and 2100")
        return [{"date": d.isoformat(), "name": n} for d, n in sorted(kenya_holidays(year).items())]
