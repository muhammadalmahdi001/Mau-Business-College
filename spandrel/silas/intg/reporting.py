"""INTG018 AI Activity Reporting, INTG019 AI Usage Reporting.

Reports the college's management (and, if configured, the portal) can read about how the assistant is used - **aggregates only**.  No question text, no names, no identifiers.  Any group smaller
than ``intg.report_min_group`` (default 5) is folded into "other" so a figure can never point at one person.

* activity: what the assistant *did* - questions handled by topic and outcome, hand-offs to staff, support requests opened, safety events (outputs flagged, content quarantined, tool calls denied)
* usage: what it *consumed* - requests per module per day, active people by role, programme coverage, peak hours, quota pressure

Reports are stored, can be compared with the previous period, exported, and pushed to the portal through the outbox.
"""
from __future__ import annotations

import datetime as dt
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError

EAT = dt.timezone(dt.timedelta(hours=3))


def period_bounds(period: str, ref: float | None = None) -> tuple[float, float]:
    d = dt.datetime.fromtimestamp(ref or now(), EAT).replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "day":
        end = d
        return (end - dt.timedelta(days=1)).timestamp(), end.timestamp()
    if period == "week":
        end = d - dt.timedelta(days=d.weekday())
        return (end - dt.timedelta(days=7)).timestamp(), end.timestamp()
    if period == "month":
        end = d.replace(day=1)
        start = (end - dt.timedelta(days=1)).replace(day=1)
        return start.timestamp(), end.timestamp()
    raise ValidationError("period must be day, week or month")


class Reporting:
    def __init__(self, app, hub):
        self.app, self.db, self.hub = app, app.db, hub

    def _min_group(self, tenant_id: str) -> int:
        return int(self.app.config.get("intg.report_min_group", tenant_id, 5))

    def _suppress(self, counts: dict, k: int) -> dict:
        big = {a: n for a, n in counts.items() if n >= k}
        small = sum(n for a, n in counts.items() if n < k)
        if small:
            big["other (small groups)"] = big.get("other (small groups)", 0) + small
        return dict(sorted(big.items(), key=lambda x: -x[1]))

    def activity(self, tenant_id: str, start: float, end: float) -> dict:
        k = self._min_group(tenant_id)
        q = self.db.query("SELECT domain, status, COUNT(*) n, COUNT(DISTINCT user_id) people FROM ins_questions WHERE tenant_id=? AND created_at>=? AND created_at<? GROUP BY domain, status", [tenant_id, start, end]) if "ins_questions" in self.db.tables() else []
        by_domain, by_status = Counter(), Counter()
        for r in q:
            by_domain[r["domain"]] += r["n"]
            by_status[r["status"]] += r["n"]
        total = sum(by_domain.values())
        audit = lambda pat: self.db.scalar("SELECT COUNT(*) FROM audit_log WHERE tenant_id=? AND action LIKE ? AND created_at>=? AND created_at<?", [tenant_id, pat, start, end], default=0)
        requests = self.db.query("SELECT kind, COUNT(*) n FROM ins_requests WHERE tenant_id=? AND created_at>=? AND created_at<? GROUP BY kind", [tenant_id, start, end]) if "ins_requests" in self.db.tables() else []
        answered = by_status.get("answered", 0) + by_status.get("answered_with_caveat", 0)
        return {"questions": {"total": total, "by_topic": self._suppress(dict(by_domain), k), "by_outcome": dict(by_status), "answer_rate": round(answered / total, 3) if total else None},
                "handoffs_to_staff": sum(r["n"] for r in requests), "requests_by_kind": self._suppress({r["kind"]: r["n"] for r in requests}, k),
                "safety": {"outputs_flagged": audit("sec.output.flagged"), "items_quarantined": audit("sec.quarantine.hold"), "tool_calls_denied": audit("sec.tool.denied"), "incidents_opened": audit("sec.incident.open")},
                "integration": {"portal_record_lookups": audit("intg.record.read"), "sync_runs": audit("intg.sync.%")}}

    def usage(self, tenant_id: str, start: float, end: float) -> dict:
        k = self._min_group(tenant_id)
        rows = self.db.query("SELECT metric, SUM(quantity) q, COUNT(*) n, COUNT(DISTINCT user_id) people FROM usage_meter WHERE tenant_id=? AND created_at>=? AND created_at<? GROUP BY metric", [tenant_id, start, end])
        modules: dict = defaultdict(lambda: {"requests": 0, "people": 0})
        for r in rows:
            mod = r["metric"].split(".")[0]
            modules[mod]["requests"] += r["n"]
            modules[mod]["people"] = max(modules[mod]["people"], r["people"])
        by_role = Counter()
        for r in self.db.query("SELECT u.role, COUNT(DISTINCT m.user_id) n FROM usage_meter m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=? AND m.created_at>=? AND m.created_at<? GROUP BY u.role", [tenant_id, start, end]):
            by_role[r["role"]] = r["n"]
        hours = Counter()
        daily: Counter = Counter()
        for r in self.db.query("SELECT created_at FROM usage_meter WHERE tenant_id=? AND created_at>=? AND created_at<?", [tenant_id, start, end]):
            d = dt.datetime.fromtimestamp(r["created_at"], EAT)
            hours[d.hour] += 1
            daily[d.strftime("%Y-%m-%d")] += 1
        prog = Counter()
        for r in self.db.query("SELECT p.data FROM intg_profiles p WHERE p.tenant_id=? AND p.kind='student' AND p.user_id IN (SELECT DISTINCT user_id FROM usage_meter WHERE tenant_id=? AND created_at>=? AND created_at<?)", [tenant_id, tenant_id, start, end]):
            prog[jloads(r["data"], {}).get("programme", "unknown")] += 1
        tokens = sum(r["q"] for r in rows if "token" in r["metric"])
        enrolled = self.db.scalar("SELECT COUNT(*) FROM intg_profiles WHERE tenant_id=? AND kind='student' AND status='active'", [tenant_id], default=0)
        active_students = by_role.get("student", 0)
        return {"modules": {m: v for m, v in sorted(modules.items(), key=lambda x: -x[1]["requests"])}, "active_people_by_role": self._suppress(dict(by_role), k), "students_by_programme": self._suppress(dict(prog), k),
                "daily_requests": dict(sorted(daily.items())), "peak_hours_eat": [h for h, _ in hours.most_common(3)], "tokens": int(tokens), "student_reach": {"active": active_students, "enrolled": enrolled, "percent": round(100 * active_students / enrolled, 1) if enrolled else None}}

    def build(self, p: Principal | None, tenant_id: str, kind: str, period: str = "week", *, ref: float | None = None, persist: bool = True) -> dict:
        if kind not in ("activity", "usage"):
            raise ValidationError("kind must be activity or usage")
        start, end = period_bounds(period, ref)
        payload = (self.activity if kind == "activity" else self.usage)(tenant_id, start, end)
        prev = (self.activity if kind == "activity" else self.usage)(tenant_id, *self._previous(period, start))
        key = "questions" if kind == "activity" else "tokens"
        cur_n = payload["questions"]["total"] if kind == "activity" else sum(m["requests"] for m in payload["modules"].values())
        prev_n = prev["questions"]["total"] if kind == "activity" else sum(m["requests"] for m in prev["modules"].values())
        payload["change_vs_previous"] = {"current": cur_n, "previous": prev_n, "percent": round(100 * (cur_n - prev_n) / prev_n, 1) if prev_n else None}
        rep = {"kind": kind, "period": period, "period_start": start, "period_end": end, "min_group": self._min_group(tenant_id), "data": payload, "contains_personal_data": False}
        if persist:
            rid = new_id("rpt")
            self.db.insert("intg_reports", {"id": rid, "tenant_id": tenant_id, "kind": kind, "period_start": start, "period_end": end, "payload": jdumps(rep), "created_at": now()})
            rep["id"] = rid
        return rep

    @staticmethod
    def _previous(period: str, start: float) -> tuple[float, float]:
        d = {"day": 1, "week": 7, "month": 30}[period] * 86400
        return start - d, start

    def get(self, tenant_id: str, rid: str) -> dict:
        r = self.db.one("SELECT * FROM intg_reports WHERE id=? AND tenant_id=?", [rid, tenant_id])
        if not r:
            raise NotFound("report not found")
        return {**jloads(r["payload"], {}), "id": rid, "status": r["status"], "pushed_at": r["pushed_at"]}

    def list(self, tenant_id: str, kind: str | None = None, limit: int = 30) -> list[dict]:
        return self.db.query("SELECT id, kind, period_start, period_end, status, created_at, pushed_at FROM intg_reports WHERE tenant_id=?" + (" AND kind=?" if kind else "") + " ORDER BY created_at DESC LIMIT ?", [tenant_id] + ([kind] if kind else []) + [limit])

    def push(self, p: Principal, rid: str, connector: str | None = None) -> dict:
        rep = self.get(p.tenant_id, rid)
        name = connector or self.hub.registry.by_kind(p.tenant_id, "portal").name
        item = self.hub.outbox.enqueue(p.tenant_id, name, "report", f"/api/silas/reports/{rep['kind']}", {"report_id": rid, **{k: rep[k] for k in ("kind", "period", "period_start", "period_end", "data")}}, dedupe_key=f"report:{rid}")
        self.db.execute("UPDATE intg_reports SET status='queued' WHERE id=?", [rid])
        self.hub.outbox.on("report", lambda t, it, resp: self.db.execute("UPDATE intg_reports SET status='pushed', pushed_at=? WHERE id=?", [now(), jloads(it["payload"], {}).get("report_id")]))
        return {"report_id": rid, "outbox_id": item["id"], "status": "queued"}

    def scheduled(self, tenant_id: str) -> dict:
        """Builds last week's reports once and, when configured, queues them for the portal."""
        start, _ = period_bounds("week")
        made = []
        for kind in ("activity", "usage"):
            if not self.db.one("SELECT 1 FROM intg_reports WHERE tenant_id=? AND kind=? AND period_start=?", [tenant_id, kind, start]):
                rep = self.build(None, tenant_id, kind, "week")
                made.append(rep["id"])
                if self.app.config.get("intg.report_push", tenant_id, False):
                    try:
                        self.push(Principal(user_id="system:intg", tenant_id=tenant_id, role="admin"), rep["id"])
                    except Exception:  # noqa: BLE001 - no portal connector: the report is still stored
                        pass
        return {"built": made}
