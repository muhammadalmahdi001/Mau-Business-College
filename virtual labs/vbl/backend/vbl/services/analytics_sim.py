"""Batch 27 - BI014 attachment analytics, BI015 scenario analytics, BI017 simulation performance analytics.

Read-only aggregations over the institution registers (placements, logbooks, attendance, scenario templates and runs). Staff-level: they need
`assessment.read_all`, like the other institution analytics. Student-identifying output is limited to student ids; nothing here exposes free text.
"""

import statistics
from ..errors import NotFound
from ..security import require, require_institution


def _pct(n, d):
    return round(100 * n / d, 1) if d else None


def _stats(vals):
    if not vals:
        return {
            "n": 0,
            "min": None,
            "max": None,
            "mean": None,
            "median": None,
            "p25": None,
            "p75": None,
        }
    v = sorted(vals)
    q = statistics.quantiles(v, n=4, method="inclusive") if len(v) > 1 else [v[0]] * 3
    return {
        "n": len(v),
        "min": v[0],
        "max": v[-1],
        "mean": round(sum(v) / len(v), 2),
        "median": statistics.median(v),
        "p25": q[0],
        "p75": q[2],
    }


def _count(items, key):
    out = {}
    for i in items:
        k = key(i)
        out[k] = out.get(k, 0) + 1
    return dict(sorted(out.items(), key=lambda kv: str(kv[0])))


def _ratings(r):
    """Supervisor ratings are stored either as [{criterion, rating}] or as {criterion: rating}; yields the numbers."""
    vals = (
        [i.get("rating") for i in r if isinstance(i, dict)]
        if isinstance(r, list)
        else list(r.values())
        if isinstance(r, dict)
        else []
    )
    return [x for x in vals if isinstance(x, (int, float)) and not isinstance(x, bool)]


class SimulationAnalytics:
    def _staff_inst(self, actor):
        require(actor, "assessment.read_all")
        return require_institution(actor)

    def attachment_analytics(self, actor):
        """BI014: how industrial attachment is going across the institution."""
        self._staff_inst(actor)
        import datetime as dt

        R = self.registers
        pl, logs, lb, tasks = (
            R.list(actor, "placement"),
            R.list(actor, "attendance_log"),
            R.list(actor, "logbook_entry"),
            R.list(actor, "placement_task"),
        )
        inc, fb, sa, emp = (
            R.list(actor, "placement_incident"),
            R.list(actor, "employer_feedback"),
            R.list(actor, "supervisor_assessment"),
            R.list(actor, "employer"),
        )
        durations = [
            (
                dt.date.fromisoformat(p["data"]["end_date"])
                - dt.date.fromisoformat(p["data"]["start_date"])
            ).days
            + 1
            for p in pl
            if p["status"] != "CANCELLED"
        ]
        done, cancelled = (
            sum(1 for p in pl if p["status"] == "COMPLETED"),
            sum(1 for p in pl if p["status"] == "CANCELLED"),
        )
        hours = [l["data"]["hours"] for l in logs]
        ver = [l["data"]["hours"] for l in logs if l["status"] == "VERIFIED"]
        names = {e["id"]: e["data"]["name"] for e in emp}
        per_emp = _count(
            [p for p in pl if p["status"] != "CANCELLED"],
            lambda p: names.get(p["data"]["employer"], "unknown"),
        )
        decided_tasks = sum(1 for t in tasks if t["status"] in ("VERIFIED", "REJECTED"))
        ratings = [x for a in sa for x in _ratings(a["data"]["ratings"])]
        submitted_lb = sum(1 for e in lb if e["status"] in ("SUBMITTED", "SIGNED_OFF"))
        return {
            "placements": {
                "total": len(pl),
                "by_status": _count(pl, lambda p: p["status"]),
                "completion_rate_pct": _pct(done, done + cancelled),
                "avg_duration_days": round(sum(durations) / len(durations), 1)
                if durations
                else None,
                "avg_hours_per_week": round(
                    statistics.mean(
                        [
                            p["data"]["hours_per_week"]
                            for p in pl
                            if p["data"].get("hours_per_week")
                        ]
                    ),
                    1,
                )
                if any(p["data"].get("hours_per_week") for p in pl)
                else None,
                "students": len(
                    {p["data"]["student"] for p in pl if p["status"] != "CANCELLED"}
                ),
            },
            "employers": {
                "registered": len(emp),
                "by_status": _count(emp, lambda e: e["status"]),
                "placements_per_employer": per_emp,
            },
            "attendance": {
                "logs": len(logs),
                "total_hours": round(sum(hours), 1),
                "verified_hours": round(sum(ver), 1),
                "verified_pct": _pct(len(ver), len(logs)),
            },
            "logbooks": {
                "entries": len(lb),
                "by_status": _count(lb, lambda e: e["status"]),
                "signed_off_pct": _pct(
                    sum(1 for e in lb if e["status"] == "SIGNED_OFF"), submitted_lb
                ),
            },
            "tasks": {
                "total": len(tasks),
                "by_status": _count(tasks, lambda t: t["status"]),
                "verified_pct_of_decided": _pct(
                    sum(1 for t in tasks if t["status"] == "VERIFIED"), decided_tasks
                ),
            },
            "incidents": {
                "total": len(inc),
                "by_severity": _count(inc, lambda i: i["data"]["severity"]),
                "open": sum(1 for i in inc if i["status"] != "RESOLVED"),
                "open_high": sum(
                    1
                    for i in inc
                    if i["status"] != "RESOLVED" and i["data"]["severity"] == "HIGH"
                ),
            },
            "employer_feedback": {
                "n": len(fb),
                "avg_rating": round(sum(f["data"]["rating"] for f in fb) / len(fb), 2)
                if fb
                else None,
                "distribution": _count(fb, lambda f: f["data"]["rating"]),
            },
            "supervisor_assessments": {
                "n": len(sa),
                "avg_rating": round(sum(ratings) / len(ratings), 2)
                if ratings
                else None,
            },
        }

    def scenario_analytics(self, actor):
        """BI015: how each scenario is used and how it performs."""
        self._staff_inst(actor)
        R = self.registers
        tpls, runs = R.list(actor, "scenario_template"), R.list(actor, "scenario_run")
        by_tpl = {}
        for r in runs:
            by_tpl.setdefault(r["data"]["template"], []).append(r)
        rows = []
        for t in tpls:
            rs = by_tpl.get(t["id"], [])
            comp = [r for r in rs if r["status"] == "COMPLETED"]
            steps = [h for r in comp for h in r["data"].get("history", [])]
            rows.append(
                {
                    "template_id": t["id"],
                    "title": t["data"]["title"],
                    "version": t["data"]["version_no"],
                    "status": t["status"],
                    "domain": t["data"]["domain"],
                    "difficulty": t["data"]["difficulty"],
                    "runs": len(rs),
                    "completed": len(comp),
                    "abandoned": sum(1 for r in rs if r["status"] == "ABANDONED"),
                    "active": sum(1 for r in rs if r["status"] == "ACTIVE"),
                    "completion_rate_pct": _pct(
                        len(comp),
                        len(comp) + sum(1 for r in rs if r["status"] == "ABANDONED"),
                    ),
                    "avg_score": round(
                        sum(r["data"]["score"] for r in comp) / len(comp), 2
                    )
                    if comp
                    else None,
                    "late_stage_pct": _pct(
                        sum(1 for h in steps if h.get("late")), len(steps)
                    ),
                    "students": len({r["data"]["student"] for r in rs}),
                }
            )
        rows.sort(key=lambda x: (-x["runs"], x["title"], x["version"]))
        dom = {}
        for x in rows:
            d = dom.setdefault(x["domain"], {"templates": 0, "runs": 0, "completed": 0})
            d["templates"] += 1
            d["runs"] += x["runs"]
            d["completed"] += x["completed"]
        return {
            "templates": {
                "total": len(tpls),
                "by_status": _count(tpls, lambda t: t["status"]),
                "by_domain": _count(tpls, lambda t: t["data"]["domain"]),
                "by_difficulty": _count(tpls, lambda t: t["data"]["difficulty"]),
            },
            "runs": {
                "total": len(runs),
                "by_status": _count(runs, lambda r: r["status"]),
                "students": len({r["data"]["student"] for r in runs}),
            },
            "by_domain": dom,
            "per_template": rows,
            "never_run_published": [
                x["template_id"]
                for x in rows
                if x["status"] == "PUBLISHED" and x["runs"] == 0
            ],
        }

    def simulation_performance(self, actor, programme_id=None):
        """BI017: how students perform in completed scenario runs: score spread, by difficulty, per-student, and improvement across attempts."""
        inst = self._staff_inst(actor)
        R = self.registers
        members = None
        if programme_id:
            if not self.db.one(
                "SELECT 1 FROM programmes WHERE id=? AND institution_id=?",
                (programme_id, inst),
            ):
                raise NotFound("programme")
            members = {
                m["user_id"]
                for m in self.db.all(
                    "SELECT m.user_id FROM cohort_members m JOIN cohorts c ON c.id=m.cohort_id WHERE c.programme_id=?",
                    (programme_id,),
                )
            }
        diff = {
            t["id"]: t["data"]["difficulty"] for t in R.list(actor, "scenario_template")
        }
        runs = [
            r
            for r in R.list(actor, "scenario_run", "COMPLETED")
            if members is None or r["data"]["student"] in members
        ]
        scores = [r["data"]["score"] for r in runs]
        by_student = {}
        for r in runs:
            by_student.setdefault(r["data"]["student"], []).append(r["data"]["score"])
        per = sorted(
            (
                {
                    "student_id": s,
                    "runs": len(v),
                    "best": max(v),
                    "avg": round(sum(v) / len(v), 2),
                }
                for s, v in by_student.items()
            ),
            key=lambda x: (-x["avg"], x["student_id"]),
        )
        for i, p in enumerate(per):
            p["percentile"] = (
                round(100 * (len(per) - 1 - i) / (len(per) - 1), 1)
                if len(per) > 1
                else 100.0
            )
        improvement = []
        for r in runs:
            prev = r["data"].get("previous_attempts") or []
            if prev:
                improvement.append(
                    {
                        "run_id": r["id"],
                        "student_id": r["data"]["student"],
                        "first_attempt_score": prev[0]["score"],
                        "final_score": r["data"]["score"],
                        "attempts": len(prev) + 1,
                        "change": r["data"]["score"] - prev[0]["score"],
                    }
                )
        return {
            "completed_runs": len(runs),
            "students": len(by_student),
            "score": _stats(scores),
            "by_difficulty": {
                d: _stats(
                    [
                        r["data"]["score"]
                        for r in runs
                        if diff.get(r["data"]["template"]) == d
                    ]
                )
                for d in ("EASY", "MEDIUM", "HARD")
            },
            "students_ranked": per,
            "top": per[:5],
            "needs_support": [
                p
                for p in per
                if p["avg"] < (statistics.median(scores) if scores else 0)
            ][-5:],
            "improvement": {
                "retried_runs": len(improvement),
                "improved": sum(1 for i in improvement if i["change"] > 0),
                "avg_change": round(
                    sum(i["change"] for i in improvement) / len(improvement), 2
                )
                if improvement
                else None,
                "detail": improvement,
            },
        }
