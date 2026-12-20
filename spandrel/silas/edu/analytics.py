"""EDU031 Student Learning Analytics and EDU021 Learning Progress Interpretation.

All metrics are computed from recorded evidence (attempts, tutor sessions, mastery) with documented formulas; the risk score is an explainable weighted sum whose factors are
returned to the caller.  Privacy: learners see only themselves; a course trainer sees named learners of that course; registrar/staff/admin see aggregates in which any group
smaller than ``edu.analytics.min_group`` (default 5) is suppressed.  Progress interpretation writes a narrative with the model but every number in it must exist in the metrics
it was given; if the model cannot comply, a deterministic template narrative (labelled) is returned instead.
"""
from __future__ import annotations
import datetime as dt
import re
import statistics
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import clamp, jloads
from ..errors import Forbidden, NotFound, ValidationError
from .common import EduLLM
from .mastery import BKT_DEFAULT, MASTERED, bkt_update

DAY = 86400.0
NARRATIVE_SCHEMA = {"type": "object", "required": ["summary", "strengths", "concerns", "next_steps"], "properties": {"summary": {"type": "string", "minLength": 20, "maxLength": 700},
    "strengths": {"type": "array", "items": {"type": "string"}}, "concerns": {"type": "array", "items": {"type": "string"}}, "next_steps": {"type": "array", "items": {"type": "string"}}, "encouragement": {"type": "string"}}}
RISK_WEIGHTS = {"inactivity": 0.25, "accuracy_decline": 0.2, "low_accuracy": 0.2, "overdue_reviews": 0.1, "hint_dependence": 0.1, "difficulty_findings": 0.15}


class AnalyticsService:
    def __init__(self, app, curriculum, mastery):
        self.app, self.db, self.cur, self.mastery = app, app.db, curriculum, mastery
        self.llm = EduLLM(app)

    # ------------------------------------------------------------------ per-learner analytics
    def learner(self, p: Principal, course_id: str, user_id: str | None = None, *, days: int = 30) -> dict:
        uid = self.mastery.target_user(p, course_id, user_id)
        if not 1 <= days <= 365:
            raise ValidationError("days must be between 1 and 365")
        t = now()
        since = t - days * DAY
        att = self.db.query("SELECT a.*, i.bloom_level, c.name AS concept FROM edu_attempts a LEFT JOIN edu_items i ON i.id=a.item_id LEFT JOIN edu_concepts c ON c.id=a.concept_id "
                            "WHERE a.user_id=? AND a.course_id=? AND a.created_at>=? ORDER BY a.created_at", [uid, course_id, since])
        sessions = self.db.query("SELECT COUNT(*) n FROM edu_tutor_sessions WHERE user_id=? AND course_id=? AND created_at>=?", [uid, course_id, since])[0]["n"]
        turns = self.db.query("SELECT COUNT(*) n FROM edu_tutor_turns tt JOIN edu_tutor_sessions s ON s.id=tt.session_id WHERE s.user_id=? AND s.course_id=? AND tt.role='user' AND tt.created_at>=?", [uid, course_id, since])[0]["n"]
        active_days = sorted({dt.datetime.fromtimestamp(a["created_at"], dt.timezone.utc).date() for a in att})
        streak = 0
        if active_days:
            cur = dt.datetime.fromtimestamp(t, dt.timezone.utc).date()
            have = set(active_days)
            while cur in have or (streak == 0 and cur - dt.timedelta(days=1) in have):
                if cur in have:
                    streak += 1
                cur -= dt.timedelta(days=1)
        acc_all = sum(a["correct"] for a in att) / len(att) if att else None
        half = len(att) // 2
        acc_first = sum(a["correct"] for a in att[:half]) / half if half else None
        acc_last = sum(a["correct"] for a in att[half:]) / (len(att) - half) if len(att) - half and half else None
        by_bloom: dict[str, list[float]] = defaultdict(list)
        by_concept: dict[str, list[float]] = defaultdict(list)
        for a in att:
            if a["bloom_level"]:
                by_bloom[a["bloom_level"]].append(a["correct"])
            if a["concept"]:
                by_concept[a["concept"]].append(a["correct"])
        time_total = sum(a["time_s"] or 0 for a in att)
        hint_rate = sum(a["hints_used"] for a in att) / len(att) if att else 0.0
        heat = Counter((dt.datetime.fromtimestamp(a["created_at"], dt.timezone.utc).strftime("%a"), dt.datetime.fromtimestamp(a["created_at"], dt.timezone.utc).hour // 6) for a in att)
        last = max((a["created_at"] for a in att), default=None)
        if last is None:
            last = self.db.scalar("SELECT MAX(created_at) FROM edu_attempts WHERE user_id=? AND course_id=?", [uid, course_id])
        weekly = []
        for w in range(max(1, min(12, days // 7))):
            lo, hi = t - (w + 1) * 7 * DAY, t - w * 7 * DAY
            rows = [a for a in att if lo <= a["created_at"] < hi]
            weekly.append({"week_start": dt.datetime.fromtimestamp(lo, dt.timezone.utc).date().isoformat(), "attempts": len(rows), "accuracy": round(sum(a["correct"] for a in rows) / len(rows), 3) if rows else None})
        weekly.reverse()
        traj = self._mastery_trajectory(att)
        prof = self.mastery.profile(p, course_id, uid)
        risk = self._risk(p, course_id, uid, last, acc_first, acc_last, acc_all, hint_rate, prof, len(att))
        return {"user_id": uid, "course_id": course_id, "window_days": days, "engagement": {"attempts": len(att), "active_days": len(active_days), "current_streak_days": streak, "tutor_sessions": sessions, "tutor_messages": turns,
                "minutes_on_task": round(time_total / 60, 1), "last_activity": last, "days_since_activity": round((t - last) / DAY, 1) if last else None},
                "performance": {"accuracy": round(acc_all, 3) if acc_all is not None else None, "accuracy_first_half": round(acc_first, 3) if acc_first is not None else None, "accuracy_second_half": round(acc_last, 3) if acc_last is not None else None,
                "trend": None if acc_first is None or acc_last is None else round(acc_last - acc_first, 3), "hints_per_attempt": round(hint_rate, 2),
                "accuracy_by_bloom": {k: {"n": len(v), "accuracy": round(sum(v) / len(v), 3)} for k, v in by_bloom.items()},
                "weakest_concepts": [{"concept": k, "n": len(v), "accuracy": round(sum(v) / len(v), 3)} for k, v in sorted(by_concept.items(), key=lambda kv: sum(kv[1]) / len(kv[1])) if len(v) >= 2][:5]},
                "mastery": {"overall": prof["overall_mastery"], "concepts_mastered": prof["concepts_mastered"], "concepts_total": prof["concepts_total"], "reviews_due": prof["reviews_due"], "trajectory": traj},
                "weekly": weekly, "activity_heatmap": [{"day": d, "block": ["00-06", "06-12", "12-18", "18-24"][b], "attempts": n} for (d, b), n in sorted(heat.items())], "risk": risk}

    @staticmethod
    def _mastery_trajectory(att: list[dict]) -> list[dict]:
        """Replays BKT over the attempts of each concept; returns the mean p_known at the end of each week of evidence."""
        state: dict[str, float] = {}
        points: dict[str, list[float]] = {}
        for a in att:
            if not a["concept_id"]:
                continue
            p0 = state.get(a["concept_id"], BKT_DEFAULT["init"])
            state[a["concept_id"]] = bkt_update(p0, a["correct"] * (0.85 ** a["hints_used"]))
            wk = dt.datetime.fromtimestamp(a["created_at"], dt.timezone.utc).strftime("%G-W%V")
            points.setdefault(wk, []).append(statistics.fmean(state.values()))
        return [{"week": wk, "mean_p_known": round(v[-1], 3)} for wk, v in sorted(points.items())]

    def _risk(self, p, course_id, uid, last, acc_first, acc_last, acc_all, hint_rate, prof, n_att: int = 0) -> dict:
        t = now()
        f: dict[str, tuple[float, str]] = {}
        idle = (t - last) / DAY if last else None
        f["inactivity"] = (1.0 if idle is None else clamp((idle - 3) / 11, 0, 1), "no recorded activity" if idle is None else f"{idle:.0f} days since last activity")
        if acc_first is not None and acc_last is not None:
            f["accuracy_decline"] = (clamp((acc_first - acc_last) / 0.3, 0, 1), f"accuracy moved from {acc_first:.0%} to {acc_last:.0%}")
        f["low_accuracy"] = (0.0 if acc_all is None else clamp((0.6 - acc_all) / 0.4, 0, 1), "no attempts" if acc_all is None else f"overall accuracy {acc_all:.0%}")
        f["overdue_reviews"] = (clamp(prof["reviews_due"] / max(3, prof["concepts_total"] * 0.3), 0, 1), f"{prof['reviews_due']} spaced reviews due")
        f["hint_dependence"] = (clamp((hint_rate - 0.5) / 1.5, 0, 1), f"{hint_rate:.1f} hints per attempt")
        try:
            sev = [x for x in self.mastery.identify_difficulties(p, course_id, uid)["findings"] if x["severity"] >= 0.7]
        except Exception:
            sev = []
        f["difficulty_findings"] = (clamp(len(sev) / 4, 0, 1), f"{len(sev)} serious difficulty finding(s)")
        total_w = sum(RISK_WEIGHTS[k] for k in f)
        score = sum(RISK_WEIGHTS[k] * v for k, (v, _) in f.items()) / total_w
        base = score
        rules = []
        if n_att == 0:
            score = max(score, 0.45)
            rules.append("no learning activity recorded for this course: at least medium")
        if acc_all is not None and n_att >= 4 and acc_all < 0.3:
            score = max(score, 0.55)
            rules.append(f"accuracy {acc_all:.0%} over {n_att} attempts: high")
        level = "high" if score >= 0.5 else "medium" if score >= 0.25 else "low"
        return {"score": round(score, 3), "base_score": round(base, 3), "level": level, "rules_applied": rules, "factors": sorted([{"factor": k, "weight": RISK_WEIGHTS[k], "value": round(v, 3), "contribution": round(RISK_WEIGHTS[k] * v / total_w, 3), "evidence": ev} for k, (v, ev) in f.items()],
                                                                       key=lambda x: -x["contribution"]), "method": "weighted sum of 6 documented factors; advisory, not a decision"}

    # ------------------------------------------------------------------ cohort analytics
    def _teaches(self, p: Principal, course_id: str) -> bool:
        return p.role in ("admin",) or bool(self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=? AND role='trainer'", [course_id, p.user_id]))

    def cohort(self, p: Principal, course_id: str, *, with_risk: bool = True) -> dict:
        self.cur._staff(p)
        self.cur.course(p, course_id)
        named = self._teaches(p, course_id)
        min_group = int(self.app.config.get("edu.analytics.min_group", p.tenant_id, 5))
        learners = self.db.query("SELECT e.user_id, u.display_name FROM edu_enrolments e JOIN users u ON u.id=e.user_id WHERE e.course_id=? AND e.role='learner'", [course_id])
        n = len(learners)
        if not named and n < min_group:
            return {"course_id": course_id, "learners": n, "suppressed": True, "reason": f"groups smaller than {min_group} are not shown to non-teaching roles"}
        concepts = {c["id"]: c for c in self.cur.concepts(course_id)}
        mrows = self.db.query("SELECT * FROM edu_mastery WHERE course_id=?", [course_id])
        by_concept: dict[str, list[float]] = defaultdict(list)
        by_user: dict[str, list[float]] = defaultdict(list)
        for m in mrows:
            by_concept[m["concept_id"]].append(m["p_known"])
            by_user[m["user_id"]].append(m["p_known"])
        heat = []
        for cid, c in concepts.items():
            v = by_concept.get(cid, [])
            if len(v) < (1 if named else min_group):
                heat.append({"concept": c["name"], "learners_started": len(v) if named else None, "mean_p_known": None, "share_below_50": None})
                continue
            heat.append({"concept": c["name"], "learners_started": len(v), "mean_p_known": round(statistics.fmean(v), 3), "share_below_50": round(sum(1 for x in v if x < 0.5) / len(v), 3)})
        heat.sort(key=lambda h: (h["mean_p_known"] is None, h["mean_p_known"] or 0))
        overall = {u: statistics.fmean(v) for u, v in by_user.items()}
        bins = [0, 0.2, 0.4, 0.6, 0.8, 1.0001]
        dist = []
        for lo, hi in zip(bins, bins[1:]):
            cnt = sum(1 for l in learners if lo <= overall.get(l["user_id"], 0.0) < hi)
            dist.append({"range": f"{round(lo * 100)}-{min(100, round(hi * 100))}%", "learners": cnt if (named or cnt >= min_group or cnt == 0) else None})
        t = now()
        recent = {r["user_id"]: r["n"] for r in self.db.query("SELECT user_id, COUNT(*) n FROM edu_attempts WHERE course_id=? AND created_at>=? GROUP BY user_id", [course_id, t - 14 * DAY])}
        active = sum(1 for l in learners if recent.get(l["user_id"]))
        miscs = self.db.query("SELECT misconception, COUNT(*) n, COUNT(DISTINCT user_id) learners FROM edu_attempts WHERE course_id=? AND misconception IS NOT NULL GROUP BY misconception ORDER BY n DESC LIMIT 8", [course_id])
        if not named:
            miscs = [m for m in miscs if m["learners"] >= min_group]
        out = {"course_id": course_id, "learners": n, "active_last_14_days": active, "engagement_rate": round(active / n, 3) if n else None, "mastery_distribution": dist, "concept_heatmap": heat,
               "class_mean_mastery": round(statistics.fmean(overall.values()), 3) if overall else None, "top_misconceptions": miscs, "named": named}
        if with_risk and named:
            rows = []
            for l in learners:
                try:
                    r = self._risk_light(p, course_id, l["user_id"])
                except Exception:
                    continue
                rows.append({"user_id": l["user_id"], "name": l["display_name"], **r})
            rows.sort(key=lambda r: -r["score"])
            out["at_risk"] = [r for r in rows if r["level"] != "low"][:20]
            out["risk_levels"] = dict(Counter(r["level"] for r in rows))
        return out

    def _risk_light(self, p, course_id, uid) -> dict:
        t = now()
        att = self.db.query("SELECT correct, hints_used, created_at FROM edu_attempts WHERE user_id=? AND course_id=? ORDER BY created_at", [uid, course_id])
        last = att[-1]["created_at"] if att else None
        half = len(att) // 2
        af = sum(a["correct"] for a in att[:half]) / half if half else None
        al = sum(a["correct"] for a in att[half:]) / (len(att) - half) if half and len(att) - half else None
        acc = sum(a["correct"] for a in att) / len(att) if att else None
        hint = sum(a["hints_used"] for a in att) / len(att) if att else 0.0
        due = self.db.scalar("SELECT COUNT(*) FROM edu_mastery WHERE user_id=? AND course_id=? AND due_at<=?", [uid, course_id, t], default=0)
        total = self.db.scalar("SELECT COUNT(*) FROM edu_concepts WHERE course_id=?", [course_id], default=1)
        prof = {"reviews_due": due, "concepts_total": total}
        r = self._risk(p, course_id, uid, last, af, al, acc, hint, prof, len(att))
        return {"score": r["score"], "level": r["level"], "top_factors": [f["evidence"] for f in r["factors"][:2]]}

    # ------------------------------------------------------------------ EDU021
    def interpret(self, p: Principal, course_id: str, user_id: str | None = None, *, language: str | None = None, days: int = 30) -> dict:
        data = self.learner(p, course_id, user_id, days=days)
        eng, perf, mas, risk = data["engagement"], data["performance"], data["mastery"], data["risk"]
        facts = {"attempts": eng["attempts"], "active_days": eng["active_days"], "streak_days": eng["current_streak_days"], "minutes_on_task": eng["minutes_on_task"], "accuracy_percent": round(100 * perf["accuracy"]) if perf["accuracy"] is not None else None,
                 "trend_points": round(100 * perf["trend"]) if perf["trend"] is not None else None, "mastery_percent": round(100 * mas["overall"]), "concepts_mastered": mas["concepts_mastered"], "concepts_total": mas["concepts_total"],
                 "reviews_due": mas["reviews_due"], "days_since_activity": round(eng["days_since_activity"]) if eng["days_since_activity"] is not None else None, "risk_level": risk["level"],
                 "weakest": [c["concept"] for c in perf["weakest_concepts"][:3]], "window_days": days}
        allowed = {float(v) for k, v in facts.items() if isinstance(v, (int, float))} | {float(abs(v)) for k, v in facts.items() if isinstance(v, (int, float))}
        allowed |= {float(x) for x in range(0, 11)} | {7.0, 14.0, 30.0}      # small counting words ('3 concepts', '2 steps') are harmless

        def validate(d):
            text = " ".join([d["summary"], *d["strengths"], *d["concerns"], *d["next_steps"], d.get("encouragement", "")])
            bad = []
            for m in re.findall(r"(?<![\w.])\d+(?:\.\d+)?", text):
                if float(m) not in allowed:
                    bad.append(m)
            return [f"number(s) not present in the supplied metrics: {sorted(set(bad))[:5]}"] if bad else []
        method = "model"
        try:
            res = self.llm.structured(p, "progress_narrative", "Write a short, kind, honest progress report addressed to the learner ('you') from ONLY these metrics. Do not invent any numbers, courses or events. "
                                      "Mention strengths first, then 1-3 concerns with specific, doable next steps.\nMETRICS:\n" + str(facts), NARRATIVE_SCHEMA, temperature=0.3, max_tokens=700, language=language,
                                      validators=[validate])
            n = res.data
            model = res.model
        except Exception as exc:                                  # model unavailable or could not stay within the metrics: deterministic template, clearly labelled
            if getattr(exc, "code", "") not in ("validation_error", "no_model_available", "service_unavailable", "provider_error"):
                raise
            method, model = "template", None
            strengths, concerns, steps = [], [], []
            if facts["accuracy_percent"] is not None and facts["accuracy_percent"] >= 70:
                strengths.append(f"Your accuracy is {facts['accuracy_percent']}% over {facts['attempts']} attempts.")
            if facts["streak_days"] >= 3:
                strengths.append(f"You have been active {facts['streak_days']} days in a row.")
            if facts["concepts_mastered"]:
                strengths.append(f"You have mastered {facts['concepts_mastered']} of {facts['concepts_total']} concepts.")
            if facts["weakest"]:
                concerns.append("The concepts that need most work are " + ", ".join(facts["weakest"]) + ".")
                steps.append("Start a tutor session on " + facts["weakest"][0] + ".")
            if facts["reviews_due"]:
                steps.append(f"Complete your {facts['reviews_due']} due spaced reviews.")
            if facts["days_since_activity"] and facts["days_since_activity"] > 5:
                concerns.append(f"It has been {facts['days_since_activity']} days since your last activity.")
            n = {"summary": f"In the last {days} days you made {facts['attempts']} attempts and your overall mastery is {facts['mastery_percent']}%.", "strengths": strengths or ["You have started building a learning record."],
                 "concerns": concerns, "next_steps": steps or ["Keep practising a little every day."], "encouragement": "Small, regular practice works best."}
        return {"user_id": data["user_id"], "course_id": course_id, "narrative": n, "metrics_used": facts, "risk": {"level": risk["level"], "top_factors": [f["evidence"] for f in risk["factors"][:3]]}, "method": method, "model": model,
                "note": "Computed from your recorded learning activity only."}
