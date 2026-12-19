"""Batch 20: read-only analytics. Education (AD001-004, QA004-006, BI008-011, AXA019) reads assessment/evidence tables;
finance (AC120-125, AC134) derives from the ledger's P&L / balance sheet. No writes, so nothing here can bypass a workflow."""

import datetime as dt
from ..errors import Forbidden, NotFound, ValidationFailed
from ..security import require, require_institution
from .accounting import _date
from .analytics_sim import SimulationAnalytics

CURRENT_ASSET_BELOW = "1500"


def _pct(a, b):
    return round(a * 100 / b, 1) if b else None


def _ratio(a, b):
    return round(a / b, 2) if b else None


class AnalyticsService(SimulationAnalytics):
    def __init__(self, db, company_service, accounting):
        self.db, self.companies, self.acct = db, company_service, accounting

    # ---- education ---------------------------------------------------------------------------------------
    def _staff(self, actor):
        require(actor, "assessment.read_all")
        return require_institution(actor)

    def _decisions(self, inst, where="", args=()):
        return self.db.all(
            "SELECT a.id attempt_id,a.student_id,a.competency_id,a.attempt_no,a.submitted_at,d.outcome,d.assessor_id,d.decided_at "
            "FROM assessment_attempts a JOIN assessment_decisions d ON d.attempt_id=a.id WHERE a.institution_id=?"
            + where,
            (inst, *args),
        )

    def student_dashboard(self, actor, student_id=None):
        """AD001."""
        sid = student_id or actor.user_id
        inst = require_institution(actor)
        if sid != actor.user_id:
            require(actor, "assessment.read_all")
        if not self.db.one(
            "SELECT id FROM users WHERE id=? AND institution_id=?", (sid, inst)
        ):
            raise NotFound("student")
        ev = self.db.one(
            "SELECT COUNT(*) n FROM evidence WHERE student_id=? AND institution_id=?",
            (sid, inst),
        )["n"]
        att = self.db.all(
            "SELECT status FROM assessment_attempts WHERE student_id=? AND institution_id=?",
            (sid, inst),
        )
        dec = [d for d in self._decisions(inst, " AND a.student_id=?", (sid,))]
        comp = sorted({d["competency_id"] for d in dec if d["outcome"] == "COMPETENT"})
        total = self.db.one(
            "SELECT COUNT(*) n FROM competencies WHERE institution_id=?", (inst,)
        )["n"]
        return {
            "evidence_items": ev,
            "attempts": len(att),
            "awaiting_review": sum(1 for a in att if a["status"] != "DECIDED"),
            "decided": len(dec),
            "competent_competencies": len(comp),
            "competencies_total": total,
            "progress_pct": _pct(len(comp), total),
            "not_yet_competent_decisions": sum(
                1 for d in dec if d["outcome"] != "COMPETENT"
            ),
        }

    def trainer_dashboard(self, actor):
        """AD002."""
        inst = self._staff(actor)
        att = self.db.all(
            "SELECT status FROM assessment_attempts WHERE institution_id=?", (inst,)
        )
        dec = self._decisions(inst)
        nyc = {}
        for d in dec:
            if d["outcome"] != "COMPETENT":
                nyc[d["student_id"]] = nyc.get(d["student_id"], 0) + 1
        return {
            "awaiting_review": sum(1 for a in att if a["status"] == "SUBMITTED"),
            "in_review": sum(1 for a in att if a["status"] == "IN_REVIEW"),
            "decided": len(dec),
            "competent_rate_pct": _pct(
                sum(1 for d in dec if d["outcome"] == "COMPETENT"), len(dec)
            ),
            "students_at_risk": sorted(s for s, n in nyc.items() if n >= 2),
            "active_students": self.db.one(
                "SELECT COUNT(*) n FROM users WHERE institution_id=? AND role='student' AND active=1",
                (inst,),
            )["n"],
        }

    def programme_dashboard(self, actor, programme_id):
        """AD003."""
        inst = self._staff(actor)
        p = self.db.one(
            "SELECT * FROM programmes WHERE id=? AND institution_id=?",
            (programme_id, inst),
        )
        if not p:
            raise NotFound("programme")
        comps = self.db.all(
            "SELECT c.id,c.code,c.title FROM competencies c JOIN units u ON u.id=c.unit_id WHERE u.programme_id=? ORDER BY c.code",
            (programme_id,),
        )
        ids = {c["id"] for c in comps}
        dec = [d for d in self._decisions(inst) if d["competency_id"] in ids]
        rows = []
        for c in comps:
            ds = [d for d in dec if d["competency_id"] == c["id"]]
            rows.append(
                {
                    **c,
                    "decisions": len(ds),
                    "competent": sum(1 for d in ds if d["outcome"] == "COMPETENT"),
                    "competent_rate_pct": _pct(
                        sum(1 for d in ds if d["outcome"] == "COMPETENT"), len(ds)
                    ),
                }
            )
        members = self.db.one(
            "SELECT COUNT(DISTINCT m.user_id) n FROM cohort_members m JOIN cohorts h ON h.id=m.cohort_id WHERE h.programme_id=?",
            (programme_id,),
        )["n"]
        return {
            "programme": p["code"],
            "students_enrolled": members,
            "competencies": rows,
            "units": self.db.one(
                "SELECT COUNT(*) n FROM units WHERE programme_id=?", (programme_id,)
            )["n"],
        }

    def practical_skills_analytics(self, actor, programme_id=None):
        """AD004: per competency - students attempted, competent, first-attempt success."""
        inst = self._staff(actor)
        q, a = (
            "SELECT c.id,c.code,c.title FROM competencies c JOIN units u ON u.id=c.unit_id WHERE c.institution_id=?",
            [inst],
        )
        if programme_id:
            q += " AND u.programme_id=?"
            a.append(programme_id)
        dec = self._decisions(inst)
        out = []
        for c in self.db.all(q + " ORDER BY c.code", a):
            ds = [d for d in dec if d["competency_id"] == c["id"]]
            first = [d for d in ds if d["attempt_no"] == 1]
            out.append(
                {
                    **c,
                    "students_attempted": len({d["student_id"] for d in ds}),
                    "students_competent": len(
                        {d["student_id"] for d in ds if d["outcome"] == "COMPETENT"}
                    ),
                    "first_attempt_success_pct": _pct(
                        sum(1 for d in first if d["outcome"] == "COMPETENT"), len(first)
                    ),
                }
            )
        return out

    def assessor_performance(self, actor):
        """QA004/BI013: decisions per assessor, competent rate and average turnaround (hours)."""
        inst = self._staff(actor)
        by = {}
        for d in self._decisions(inst):
            x = by.setdefault(
                d["assessor_id"], {"decisions": 0, "competent": 0, "hours": 0.0}
            )
            x["decisions"] += 1
            x["competent"] += d["outcome"] == "COMPETENT"
            x["hours"] += (
                dt.datetime.fromisoformat(d["decided_at"])
                - dt.datetime.fromisoformat(d["submitted_at"])
            ).total_seconds() / 3600
        return [
            {
                "assessor_id": k,
                "decisions": v["decisions"],
                "competent_rate_pct": _pct(v["competent"], v["decisions"]),
                "avg_turnaround_hours": round(v["hours"] / v["decisions"], 2),
            }
            for k, v in sorted(by.items())
        ]

    def consistency_analysis(self, actor, spread_pct=30):
        """QA005: competencies where assessors' competent rates differ by >= spread_pct points."""
        inst = self._staff(actor)
        per = {}
        for d in self._decisions(inst):
            per.setdefault(d["competency_id"], {}).setdefault(
                d["assessor_id"], []
            ).append(d["outcome"] == "COMPETENT")
        out = []
        for cid, m in per.items():
            if len(m) < 2:
                continue
            rates = {a: _pct(sum(v), len(v)) for a, v in m.items()}
            sp = max(rates.values()) - min(rates.values())
            out.append(
                {
                    "competency_id": cid,
                    "assessor_rates_pct": rates,
                    "spread_pct": sp,
                    "flagged": sp >= spread_pct,
                }
            )
        return sorted(out, key=lambda x: -x["spread_pct"])

    def coverage_analysis(self, actor, programme_id=None):
        """QA006: which competencies have a rubric, evidence and a competent decision."""
        inst = self._staff(actor)
        q, a = (
            "SELECT c.id,c.code,c.title FROM competencies c JOIN units u ON u.id=c.unit_id WHERE c.institution_id=?",
            [inst],
        )
        if programme_id:
            q += " AND u.programme_id=?"
            a.append(programme_id)
        comp_dec = {
            d["competency_id"]
            for d in self._decisions(inst)
            if d["outcome"] == "COMPETENT"
        }
        rows = []
        for c in self.db.all(q + " ORDER BY c.code", a):
            r = {
                **c,
                "has_rubric": bool(
                    self.db.one(
                        "SELECT 1 x FROM rubrics WHERE competency_id=?", (c["id"],)
                    )
                ),
                "has_evidence": bool(
                    self.db.one(
                        "SELECT 1 x FROM evidence WHERE competency_id=?", (c["id"],)
                    )
                ),
                "has_competent_decision": c["id"] in comp_dec,
            }
            r["gaps"] = [
                k
                for k in ("has_rubric", "has_evidence", "has_competent_decision")
                if not r[k]
            ]
            rows.append(r)
        return {
            "competencies": rows,
            "fully_covered": sum(1 for r in rows if not r["gaps"]),
            "total": len(rows),
        }

    def competency_heatmap(self, actor, cohort_id):
        """BI008: student x competency status matrix for a cohort."""
        inst = self._staff(actor)
        co = self.db.one(
            "SELECT * FROM cohorts WHERE id=? AND institution_id=?", (cohort_id, inst)
        )
        if not co:
            raise NotFound("cohort")
        comps = self.db.all(
            "SELECT c.id,c.code FROM competencies c JOIN units u ON u.id=c.unit_id WHERE u.programme_id=? ORDER BY c.code",
            (co["programme_id"],),
        )
        dec = self._decisions(inst)
        att = self.db.all(
            "SELECT student_id,competency_id FROM assessment_attempts WHERE institution_id=?",
            (inst,),
        )
        rank = {"NONE": 0, "IN_PROGRESS": 1, "NOT_YET": 2, "COMPETENT": 3}
        rows = []
        for m in self.db.all(
            "SELECT user_id FROM cohort_members WHERE cohort_id=? ORDER BY user_id",
            (cohort_id,),
        ):
            cells = {}
            for c in comps:
                s = "NONE"
                if any(
                    a["student_id"] == m["user_id"] and a["competency_id"] == c["id"]
                    for a in att
                ):
                    s = "IN_PROGRESS"
                for d in dec:
                    if (
                        d["student_id"] == m["user_id"]
                        and d["competency_id"] == c["id"]
                    ):
                        n = "COMPETENT" if d["outcome"] == "COMPETENT" else "NOT_YET"
                        s = (
                            max(s, n, key=rank.get)
                            if s in ("NONE", "IN_PROGRESS", "NOT_YET", "COMPETENT")
                            else s
                        )
                cells[c["code"]] = s
            rows.append({"student_id": m["user_id"], "cells": cells})
        return {"competencies": [c["code"] for c in comps], "students": rows}

    def evidence_analytics(self, actor):
        """BI009."""
        inst = self._staff(actor)
        ev = self.db.all(
            "SELECT source_type,current_version FROM evidence WHERE institution_id=?",
            (inst,),
        )
        by = {}
        for e in ev:
            by[e["source_type"]] = by.get(e["source_type"], 0) + 1
        return {
            "total": len(ev),
            "by_source_type": by,
            "avg_versions": round(sum(e["current_version"] for e in ev) / len(ev), 2)
            if ev
            else None,
            "competencies_with_evidence": self.db.one(
                "SELECT COUNT(DISTINCT competency_id) n FROM evidence WHERE institution_id=?",
                (inst,),
            )["n"],
        }

    def assessment_analytics(self, actor):
        """BI010/AXA019: outcomes, and attempts needed to reach competence."""
        inst = self._staff(actor)
        dec = self._decisions(inst)
        need = [d["attempt_no"] for d in dec if d["outcome"] == "COMPETENT"]
        return {
            "decisions": len(dec),
            "competent": len(need),
            "not_yet_competent": len(dec) - len(need),
            "competent_rate_pct": _pct(len(need), len(dec)),
            "avg_attempts_to_competence": round(sum(need) / len(need), 2)
            if need
            else None,
            "attempts_by_status": {
                r["status"]: r["n"]
                for r in self.db.all(
                    "SELECT status,COUNT(*) n FROM assessment_attempts WHERE institution_id=? GROUP BY status",
                    (inst,),
                )
            },
        }

    def cohort_analytics(self, actor, cohort_id):
        """BI011."""
        inst = self._staff(actor)
        if not self.db.one(
            "SELECT id FROM cohorts WHERE id=? AND institution_id=?", (cohort_id, inst)
        ):
            raise NotFound("cohort")
        ids = [
            m["user_id"]
            for m in self.db.all(
                "SELECT user_id FROM cohort_members WHERE cohort_id=?", (cohort_id,)
            )
        ]
        dec = [d for d in self._decisions(inst) if d["student_id"] in ids]
        per = {
            s: len(
                {
                    d["competency_id"]
                    for d in dec
                    if d["student_id"] == s and d["outcome"] == "COMPETENT"
                }
            )
            for s in ids
        }
        return {
            "members": len(ids),
            "decisions": len(dec),
            "competent_rate_pct": _pct(
                sum(1 for d in dec if d["outcome"] == "COMPETENT"), len(dec)
            ),
            "competencies_achieved_per_student": per,
            "avg_competencies_per_student": round(sum(per.values()) / len(ids), 2)
            if ids
            else None,
        }

    # ---- finance -----------------------------------------------------------------------------------------
    def _fin(self, actor, cid, f, t):
        f, t = _date(f, "from_date"), _date(t, "to_date")
        if t < f:
            raise ValidationFailed("to_date before from_date")
        pl, bs = (
            self.acct.profit_and_loss(actor, cid, f, t),
            self.acct.balance_sheet(actor, cid, t),
        )
        amt = lambda rows, code: sum(
            r["amount_minor"] for r in rows if r["code"] == code
        )
        ca = sum(
            r["amount_minor"] for r in bs["assets"] if r["code"] < CURRENT_ASSET_BELOW
        )
        inv = amt(bs["assets"], "1200")
        ar = sum(r["amount_minor"] for r in bs["assets"] if r["code"] == "1100")
        cogs = amt(pl["expenses"], "5000") + amt(pl["expenses"], "5200")
        ap = amt(bs["liabilities"], "2000")
        return dict(
            pl=pl,
            bs=bs,
            ca=ca,
            inv=inv,
            ar=ar,
            ap=ap,
            cogs=cogs,
            days=(dt.date.fromisoformat(t) - dt.date.fromisoformat(f)).days + 1,
        )

    def profitability_analysis(self, actor, cid, from_date, to_date):
        """AC122."""
        x = self._fin(actor, cid, from_date, to_date)
        rev, np_ = x["pl"]["total_revenue_minor"], x["pl"]["net_profit_minor"]
        return {
            "revenue_minor": rev,
            "gross_profit_minor": rev - x["cogs"],
            "net_profit_minor": np_,
            "gross_margin_pct": _pct(rev - x["cogs"], rev),
            "net_margin_pct": _pct(np_, rev),
            "return_on_assets_pct": _pct(np_, x["bs"]["total_assets_minor"]),
            "return_on_equity_pct": _pct(np_, x["bs"]["total_equity_minor"]),
        }

    def liquidity_analysis(self, actor, cid, as_at):
        """AC123: current assets = codes below 1500; all liabilities treated as current."""
        x = self._fin(actor, cid, as_at, as_at)
        cl = x["bs"]["total_liabilities_minor"]
        return {
            "current_assets_minor": x["ca"],
            "current_liabilities_minor": cl,
            "working_capital_minor": x["ca"] - cl,
            "current_ratio": _ratio(x["ca"], cl),
            "quick_ratio": _ratio(x["ca"] - x["inv"], cl),
            "debt_to_equity": _ratio(cl, x["bs"]["total_equity_minor"]),
        }

    def efficiency_analysis(self, actor, cid, from_date, to_date):
        """AC124: receivable/payable/inventory days and asset turnover over the period."""
        x = self._fin(actor, cid, from_date, to_date)
        rev = x["pl"]["total_revenue_minor"]
        d = lambda bal, base: round(bal * x["days"] / base, 1) if base else None
        return {
            "period_days": x["days"],
            "receivable_days": d(x["ar"], rev),
            "payable_days": d(x["ap"], x["cogs"]),
            "inventory_days": d(x["inv"], x["cogs"]),
            "asset_turnover": _ratio(rev, x["bs"]["total_assets_minor"]),
        }

    def ratio_analysis(self, actor, cid, from_date, to_date):
        """AC120: the three families together."""
        return {
            "profitability": self.profitability_analysis(
                actor, cid, from_date, to_date
            ),
            "liquidity": self.liquidity_analysis(actor, cid, to_date),
            "efficiency": self.efficiency_analysis(actor, cid, from_date, to_date),
        }

    def trend_analysis(self, actor, cid, from_date, to_date):
        """AC121: month-by-month revenue/expense/profit with change vs prior month."""
        f, t = (
            dt.date.fromisoformat(_date(from_date, "from_date")),
            dt.date.fromisoformat(_date(to_date, "to_date")),
        )
        if t < f:
            raise ValidationFailed("to_date before from_date")
        rows, cur = [], f.replace(day=1)
        while cur <= t:
            nxt = (cur.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
            pl = self.acct.profit_and_loss(
                actor,
                cid,
                max(cur, f).isoformat(),
                min(nxt - dt.timedelta(days=1), t).isoformat(),
            )
            rows.append(
                {
                    "month": cur.strftime("%Y-%m"),
                    "revenue_minor": pl["total_revenue_minor"],
                    "expenses_minor": pl["total_expenses_minor"],
                    "net_profit_minor": pl["net_profit_minor"],
                }
            )
            cur = nxt
        for i, r in enumerate(rows):
            p = rows[i - 1]["revenue_minor"] if i else None
            r["revenue_change_pct"] = (
                _pct(r["revenue_minor"] - p, abs(p)) if p else None
            )
        first, last = rows[0]["net_profit_minor"], rows[-1]["net_profit_minor"]
        return {
            "months": rows,
            "direction": "IMPROVING"
            if last > first
            else "DECLINING"
            if last < first
            else "FLAT",
        }

    def management_report(self, actor, cid, from_date, to_date):
        """AC125: headline figures, ratios, trend and rule-based commentary."""
        ratios, trend = (
            self.ratio_analysis(actor, cid, from_date, to_date),
            self.trend_analysis(actor, cid, from_date, to_date),
        )
        pl, lq = ratios["profitability"], ratios["liquidity"]
        notes = []
        if pl["net_profit_minor"] < 0:
            notes.append("The business made a net loss for the period.")
        if lq["current_ratio"] is not None and lq["current_ratio"] < 1:
            notes.append(
                "Current ratio is below 1: short-term obligations exceed liquid resources."
            )
        if pl["net_margin_pct"] is not None and pl["net_margin_pct"] < 5:
            notes.append("Net margin is under 5%.")
        if trend["direction"] == "DECLINING":
            notes.append("Monthly profit is trending down.")
        return {
            "period": {"from": from_date, "to": to_date},
            "revenue_minor": pl["revenue_minor"],
            "net_profit_minor": pl["net_profit_minor"],
            "ratios": ratios,
            "trend_direction": trend["direction"],
            "commentary": notes or ["No adverse indicators under the standard checks."],
        }

    def exception_detection(
        self,
        actor,
        cid,
        from_date,
        to_date,
        round_unit_minor=100_000,
        min_minor=500_000,
    ):
        """AC134: journals worth a second look - round-sum, weekend-dated, and same-day same-amount duplicates."""
        self.acct._co(actor, cid)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        js = self.db.all(
            "SELECT j.id,j.number,j.date,j.description,j.source_type,COALESCE(SUM(l.debit_minor),0) total FROM journals j JOIN journal_lines l ON l.journal_id=j.id "
            "WHERE j.company_id=? AND j.date>=? AND j.date<=? GROUP BY j.id ORDER BY j.number",
            (cid, f, t),
        )
        out, seen = [], {}
        for j in js:
            if j["total"] >= min_minor and j["total"] % round_unit_minor == 0:
                out.append(
                    {
                        "journal_id": j["id"],
                        "number": j["number"],
                        "rule": "ROUND_SUM",
                        "detail": f"total {j['total']}",
                    }
                )
            if dt.date.fromisoformat(j["date"]).weekday() >= 5:
                out.append(
                    {
                        "journal_id": j["id"],
                        "number": j["number"],
                        "rule": "WEEKEND_POSTING",
                        "detail": j["date"],
                    }
                )
            k = (j["date"], j["total"], j["source_type"])
            if k in seen:
                out.append(
                    {
                        "journal_id": j["id"],
                        "number": j["number"],
                        "rule": "POSSIBLE_DUPLICATE",
                        "detail": f"same date/amount as journal {seen[k]}",
                    }
                )
            seen.setdefault(k, j["number"])
        return out

    # ---- Batch 25: BI007 / BI012 / BI018 ------------------------------------------------------------------------------
    def student_skills_dashboard(self, actor, student_id=None):
        """BI007: per programme unit, each competency's status (NONE / IN_PROGRESS / NOT_YET / COMPETENT) with evidence and attempt counts."""
        inst = require_institution(actor)
        sid = student_id or actor.user_id
        if sid != actor.user_id:
            require(actor, "assessment.read_all")
        if not self.db.one(
            "SELECT id FROM users WHERE id=? AND institution_id=?", (sid, inst)
        ):
            raise NotFound("student")
        ev = {
            r["competency_id"]: r["n"]
            for r in self.db.all(
                "SELECT competency_id,COUNT(*) n FROM evidence WHERE student_id=? GROUP BY competency_id",
                (sid,),
            )
        }
        att = {
            r["competency_id"]: r["n"]
            for r in self.db.all(
                "SELECT competency_id,COUNT(*) n FROM assessment_attempts WHERE student_id=? GROUP BY competency_id",
                (sid,),
            )
        }
        dec = {}
        for d in self._decisions(inst, " AND a.student_id=?", (sid,)):
            dec[d["competency_id"]] = (
                "COMPETENT"
                if d["outcome"] == "COMPETENT"
                or dec.get(d["competency_id"]) == "COMPETENT"
                else "NOT_YET"
            )
        units, total, done = [], 0, 0
        for u in self.db.all(
            "SELECT id,code,name FROM units WHERE institution_id=? ORDER BY code",
            (inst,),
        ):
            rows = []
            for c in self.db.all(
                "SELECT id,code,title FROM competencies WHERE unit_id=? ORDER BY code",
                (u["id"],),
            ):
                st = dec.get(c["id"]) or ("IN_PROGRESS" if att.get(c["id"]) else "NONE")
                rows.append(
                    {
                        "code": c["code"],
                        "title": c["title"],
                        "status": st,
                        "evidence_items": ev.get(c["id"], 0),
                        "attempts": att.get(c["id"], 0),
                    }
                )
            if rows:
                n = sum(1 for r in rows if r["status"] == "COMPETENT")
                total, done = total + len(rows), done + n
                units.append(
                    {
                        "unit": u["code"],
                        "name": u["name"],
                        "competent": n,
                        "total": len(rows),
                        "progress_pct": _pct(n, len(rows)),
                        "competencies": rows,
                    }
                )
        return {
            "student_id": sid,
            "units": units,
            "competent": done,
            "total": total,
            "progress_pct": _pct(done, total),
            "next_up": [
                r["code"]
                for u in units
                for r in u["competencies"]
                if r["status"] in ("IN_PROGRESS", "NOT_YET")
            ][:5],
        }

    def trainer_analytics(self, actor):
        """BI012: per cohort, workload and quality for the people running it: attempts, decisions, competent rate, review turnaround, backlog age."""
        inst = self._staff(actor)
        today = dt.date.today()
        out = []
        for co in self.db.all(
            "SELECT id,name,programme_id FROM cohorts WHERE institution_id=? ORDER BY name",
            (inst,),
        ):
            ids = [
                m["user_id"]
                for m in self.db.all(
                    "SELECT user_id FROM cohort_members WHERE cohort_id=?", (co["id"],)
                )
            ]
            rows = []
            for i in ids:
                rows += self.db.all(
                    "SELECT a.status,a.submitted_at,d.outcome,d.decided_at FROM assessment_attempts a LEFT JOIN assessment_decisions d ON d.attempt_id=a.id "
                    "WHERE a.student_id=? AND a.institution_id=?",
                    (i, inst),
                )
            decided = [r for r in rows if r["outcome"]]
            days = [
                (
                    dt.datetime.fromisoformat(r["decided_at"])
                    - dt.datetime.fromisoformat(r["submitted_at"])
                ).total_seconds()
                / 86400
                for r in decided
            ]
            pending = [r for r in rows if not r["outcome"]]
            age = max(
                (
                    (today - dt.datetime.fromisoformat(r["submitted_at"]).date()).days
                    for r in pending
                ),
                default=0,
            )
            out.append(
                {
                    "cohort": co["name"],
                    "students": len(ids),
                    "attempts": len(rows),
                    "decided": len(decided),
                    "pending": len(pending),
                    "competent_rate_pct": _pct(
                        sum(1 for r in decided if r["outcome"] == "COMPETENT"),
                        len(decided),
                    ),
                    "avg_turnaround_days": round(sum(days) / len(days), 2)
                    if days
                    else None,
                    "oldest_pending_days": age,
                    "attempts_per_student": round(len(rows) / len(ids), 2)
                    if ids
                    else None,
                }
            )
        return {"cohorts": out, "total_pending": sum(c["pending"] for c in out)}

    def business_kpis(self, actor, cid, from_date, to_date):
        """BI018: headline KPIs for a student company with a red/amber/green status against fixed thresholds, plus the monthly trend."""
        r, trend = (
            self.ratio_analysis(actor, cid, from_date, to_date),
            self.trend_analysis(actor, cid, from_date, to_date),
        )
        pl, lq, ef = r["profitability"], r["liquidity"], r["efficiency"]

        def rag(v, green, amber):  # higher is better
            return (
                "N/A"
                if v is None
                else "GREEN"
                if v >= green
                else "AMBER"
                if v >= amber
                else "RED"
            )

        k = {
            "revenue_minor": pl["revenue_minor"],
            "net_profit_minor": pl["net_profit_minor"],
            "gross_margin_pct": pl["gross_margin_pct"],
            "net_margin_pct": pl["net_margin_pct"],
            "current_ratio": lq["current_ratio"],
            "working_capital_minor": lq["working_capital_minor"],
            "receivable_days": ef["receivable_days"],
            "payable_days": ef["payable_days"],
            "asset_turnover": ef["asset_turnover"],
        }
        status = {
            "gross_margin_pct": rag(pl["gross_margin_pct"], 30, 15),
            "net_margin_pct": rag(pl["net_margin_pct"], 10, 3),
            "current_ratio": rag(lq["current_ratio"], 1.5, 1.0),
            "receivable_days": "N/A"
            if ef["receivable_days"] is None
            else "GREEN"
            if ef["receivable_days"] <= 45
            else "AMBER"
            if ef["receivable_days"] <= 75
            else "RED",
        }
        return {
            "period": {"from": from_date, "to": to_date},
            "kpis": k,
            "status": status,
            "trend_direction": trend["direction"],
            "months": trend["months"],
            "red_flags": sorted(n for n, s in status.items() if s == "RED"),
        }
