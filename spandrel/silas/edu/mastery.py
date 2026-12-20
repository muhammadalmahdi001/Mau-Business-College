"""Learner model shared by every adaptive EDU feature.

* Bayesian Knowledge Tracing (per concept) - probability that the learner currently knows the concept; partial credit and hint use are
  incorporated, so the estimate moves sensibly for short-answer and tutoring evidence as well as MCQ.
* Item difficulty calibration - Elo-style update in logit space against the learner's estimated ability (feeds EDU012-EDU014 selection).
* SM-2 spaced repetition schedule per concept (feeds EDU009/EDU010/EDU011).
* EDU008 Learning Difficulty Identification - classifies *why* a learner is struggling (prerequisite gap, stuck, careless, forgetting, slow) from
  attempt history and the prerequisite graph, with evidence and a recommended action for each finding.
"""
from __future__ import annotations
import math
import statistics
from collections import defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import clamp, jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError

DAY = 86400.0
BKT_DEFAULT = {"init": 0.25, "transit": 0.15, "slip": 0.10, "guess": 0.20}
MASTERED = 0.8


def logit(x: float) -> float:
    x = clamp(x, 1e-4, 1 - 1e-4)
    return math.log(x / (1 - x))


def sigmoid(z: float) -> float:
    return 1 / (1 + math.exp(-z))


def bkt_update(p_known: float, correct: float, *, slip: float = 0.10, guess: float = 0.20, transit: float = 0.15) -> float:
    """One BKT step. `correct` in [0,1] (partial credit blends the posteriors for a right and a wrong answer)."""
    p = clamp(p_known, 1e-4, 1 - 1e-4)
    post_c = p * (1 - slip) / (p * (1 - slip) + (1 - p) * guess)
    post_w = p * slip / (p * slip + (1 - p) * (1 - guess))
    post = correct * post_c + (1 - correct) * post_w
    return clamp(post + (1 - post) * transit, 0.01, 0.99)


def sm2_update(repetitions: int, ease: float, interval_days: float, quality: float) -> tuple[int, float, float]:
    """SuperMemo-2.  quality 0..5 (>=3 is a pass)."""
    q = clamp(quality, 0, 5)
    ease = max(1.3, ease + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
    if q < 3:
        return 0, ease, 1.0
    repetitions += 1
    if repetitions == 1:
        interval = 1.0
    elif repetitions == 2:
        interval = 6.0
    else:
        interval = round(interval_days * ease, 1)
    return repetitions, ease, interval


def expected_correct(p_known: float, difficulty: float, slip: float = 0.10, guess: float = 0.20) -> float:
    """Probability of a correct answer given the learner's p_known and item difficulty (0 easy..1 hard)."""
    ability = sigmoid(logit(p_known) - logit(difficulty))
    return guess + (1 - slip - guess) * ability


class MasteryService:
    def __init__(self, app, curriculum):
        self.app, self.db, self.cur = app, app.db, curriculum

    # ------------------------------------------------------------------ authz helper (shared)
    def target_user(self, p: Principal, course_id: str, user_id: str | None) -> str:
        c = self.cur.require_member(p, course_id)
        if not user_id or user_id == p.user_id:
            return p.user_id
        if p.role == "student":
            raise Forbidden("learners can only view their own learning data")
        if p.role == "trainer" and not self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=? AND role='trainer'", [course_id, p.user_id]):
            raise Forbidden("you do not teach this course")
        if not self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=?", [course_id, user_id]):
            raise NotFound("that user is not enrolled in this course")
        self.app.audit.record("edu.learner_data.view", actor=p.user_id, tenant_id=p.tenant_id, target=user_id, detail={"course_id": c["id"]})
        return user_id

    # ------------------------------------------------------------------ recording evidence
    def _params(self, concept: dict | None) -> dict:
        imp = float(concept["importance"]) if concept else 0.5
        return {**BKT_DEFAULT, "transit": 0.12 + 0.06 * (1 - imp)}

    def record(self, p: Principal, *, course_id: str, correct: float, item_id: str | None = None, concept_id: str | None = None, kind: str = "item", response: str | None = None,
               choice: str | None = None, time_s: float | None = None, hints_used: int = 0, misconception: str | None = None, user_id: str | None = None) -> dict:
        """Stores one piece of evidence and updates mastery (BKT), item difficulty (Elo) and the SM-2 schedule for the concept."""
        self.cur.require_member(p, course_id)
        uid = user_id or p.user_id
        if uid != p.user_id:
            self.target_user(p, course_id, uid)
        if not 0.0 <= float(correct) <= 1.0:
            raise ValidationError("correct must be between 0 and 1")
        item = None
        if item_id:
            item = self.db.one("SELECT * FROM edu_items WHERE id=? AND course_id=? AND tenant_id=?", [item_id, course_id, p.tenant_id])
            if not item:
                raise NotFound("item not found in this course")
            concept_id = concept_id or item["concept_id"]
        concept = None
        if concept_id:
            concept = self.db.one("SELECT * FROM edu_concepts WHERE id=? AND course_id=?", [concept_id, course_id])
            if not concept:
                raise NotFound("concept not found in this course")
        eff = float(correct) * (0.85 ** max(0, int(hints_used)))
        t = now()
        aid = new_id("att")
        self.db.insert("edu_attempts", {"id": aid, "tenant_id": p.tenant_id, "user_id": uid, "course_id": course_id, "item_id": item_id, "concept_id": concept_id, "kind": kind,
                                        "correct": float(correct), "response": (response or "")[:4000], "choice": choice, "time_s": time_s, "hints_used": int(hints_used),
                                        "misconception": misconception, "created_at": t})
        out: dict = {"attempt_id": aid, "effective_credit": round(eff, 3)}
        if concept_id:
            out["mastery"] = self._update_mastery(p.tenant_id, uid, course_id, concept, eff, t)
        if item:
            out["item"] = self._calibrate(item, out.get("mastery", {}).get("p_before", BKT_DEFAULT["init"]), float(correct))
        self.app.metering.record("edu.attempts", 1, tenant_id=p.tenant_id, user_id=uid, dimension=kind)
        return out

    def _update_mastery(self, tenant_id: str, uid: str, course_id: str, concept: dict, eff: float, t: float) -> dict:
        row = self.db.one("SELECT * FROM edu_mastery WHERE user_id=? AND concept_id=?", [uid, concept["id"]])
        prm = self._params(concept)
        before = row["p_known"] if row else prm["init"]
        # forgetting: confidence decays when a due review is long overdue
        if row and row["due_at"] and t > row["due_at"]:
            overdue_days = (t - row["due_at"]) / DAY
            before = clamp(before - min(0.25, 0.01 * overdue_days), 0.05, 0.99)
        after = bkt_update(before, eff, slip=prm["slip"], guess=prm["guess"], transit=prm["transit"])
        reps, ease, interval = sm2_update(row["repetitions"] if row else 0, row["ease"] if row else 2.5, row["interval_days"] if row else 0.0, eff * 5)
        streak = ((row["streak"] if row else 0) + 1) if eff >= 0.6 else 0
        data = {"p_known": after, "attempts": (row["attempts"] if row else 0) + 1, "correct": (row["correct"] if row else 0.0) + eff, "streak": streak, "repetitions": reps,
                "ease": ease, "interval_days": interval, "due_at": t + interval * DAY, "last_at": t}
        if row:
            self.db.update("edu_mastery", data, "user_id=? AND concept_id=?", [uid, concept["id"]])
        else:
            self.db.insert("edu_mastery", {"tenant_id": tenant_id, "user_id": uid, "concept_id": concept["id"], "course_id": course_id, **data})
        return {"concept_id": concept["id"], "concept": concept["name"], "p_before": round(before, 4), "p_known": round(after, 4), "delta": round(after - before, 4),
                "mastered": after >= MASTERED, "streak": streak, "next_review_in_days": interval, "due_at": data["due_at"]}

    def _calibrate(self, item: dict, p_known: float, correct: float) -> dict:
        n = self.db.scalar("SELECT COUNT(*) FROM edu_attempts WHERE item_id=?", [item["id"]], default=1)
        k = 0.5 / math.sqrt(max(1, n))
        exp = expected_correct(p_known, item["difficulty"])
        new = clamp(sigmoid(logit(item["difficulty"]) - k * (correct - exp) * 4), 0.02, 0.98)
        self.db.update("edu_items", {"difficulty": new}, "id=?", [item["id"]])
        return {"item_id": item["id"], "difficulty_before": round(item["difficulty"], 4), "difficulty_after": round(new, 4), "attempts": n}

    # ------------------------------------------------------------------ views
    def profile(self, p: Principal, course_id: str, user_id: str | None = None) -> dict:
        uid = self.target_user(p, course_id, user_id)
        concepts = {c["id"]: c for c in self.cur.concepts(course_id)}
        rows = {r["concept_id"]: r for r in self.db.query("SELECT * FROM edu_mastery WHERE user_id=? AND course_id=?", [uid, course_id])}
        t = now()
        items = []
        for cid, c in concepts.items():
            r = rows.get(cid)
            items.append({"concept_id": cid, "concept": c["name"], "unit_id": c["unit_id"], "importance": c["importance"], "p_known": round(r["p_known"], 4) if r else None, "attempts": r["attempts"] if r else 0,
                          "streak": r["streak"] if r else 0, "mastered": bool(r and r["p_known"] >= MASTERED), "due": bool(r and r["due_at"] and r["due_at"] <= t), "next_review_at": r["due_at"] if r else None})
        total_w = sum(c["importance"] for c in concepts.values()) or 1.0
        overall = sum((rows[c]["p_known"] if c in rows else 0.0) * concepts[c]["importance"] for c in concepts) / total_w
        started = [i for i in items if i["attempts"]]
        return {"user_id": uid, "course_id": course_id, "overall_mastery": round(overall, 4), "concepts_total": len(items), "concepts_started": len(started), "concepts_mastered": sum(i["mastered"] for i in items),
                "reviews_due": sum(i["due"] for i in items), "concepts": sorted(items, key=lambda i: (i["p_known"] is None, i["p_known"] or 0))}

    def due_reviews(self, p: Principal, course_id: str, limit: int = 10) -> list[dict]:
        t = now()
        return self.db.query("SELECT m.concept_id, c.name AS concept, m.p_known, m.due_at, m.interval_days FROM edu_mastery m JOIN edu_concepts c ON c.id=m.concept_id "
                             "WHERE m.user_id=? AND m.course_id=? AND m.due_at<=? ORDER BY m.due_at LIMIT ?", [p.user_id, course_id, t, limit])

    # ------------------------------------------------------------------ EDU008
    def identify_difficulties(self, p: Principal, course_id: str, user_id: str | None = None, *, window: int = 5) -> dict:
        uid = self.target_user(p, course_id, user_id)
        from .knowledgemap import ConceptGraph
        concepts = {c["id"]: c for c in self.cur.concepts(course_id)}
        edges = [(e["src"], e["dst"]) for e in self.db.query("SELECT src,dst FROM edu_concept_edges WHERE course_id=? AND kind='prerequisite'", [course_id])]
        graph = ConceptGraph(list(concepts), edges)
        mastery = {r["concept_id"]: r for r in self.db.query("SELECT * FROM edu_mastery WHERE user_id=? AND course_id=?", [uid, course_id])}
        att: dict[str, list[dict]] = defaultdict(list)
        for a in self.db.query("SELECT * FROM edu_attempts WHERE user_id=? AND course_id=? AND concept_id IS NOT NULL ORDER BY created_at", [uid, course_id]):
            att[a["concept_id"]].append(a)
        med_time: dict[str, float] = {}
        for r in self.db.query("SELECT item_id, time_s FROM edu_attempts WHERE course_id=? AND item_id IS NOT NULL AND time_s IS NOT NULL", [course_id]):
            med_time.setdefault(r["item_id"], []).append(r["time_s"])
        med_time = {k: statistics.median(v) for k, v in med_time.items() if len(v) >= 3}
        t = now()
        findings = []
        for cid, rows in att.items():
            c = concepts.get(cid)
            if not c:
                continue
            n = len(rows)
            acc = sum(r["correct"] for r in rows) / n
            recent = rows[-window:]
            racc = sum(r["correct"] for r in recent) / len(recent)
            hints = sum(r["hints_used"] for r in rows) / n
            tags = [r["misconception"] for r in rows if r["misconception"]]
            top_tag = max(set(tags), key=tags.count) if tags else None
            ratios_ = [r["time_s"] / med_time[r["item_id"]] for r in rows if r["item_id"] in med_time and r["time_s"]]
            speed = statistics.median(ratios_) if ratios_ else None
            m = mastery.get(cid)
            kinds: list[tuple[str, float, str, str]] = []   # (type, severity, evidence, action)
            weak_pre = [x for x in graph.ancestors(cid) if x in mastery and mastery[x]["p_known"] < 0.5]
            if n >= 3 and acc < 0.5:
                if weak_pre:
                    names = ", ".join(concepts[x]["name"] for x in sorted(weak_pre)[:3])
                    kinds.append(("prerequisite_gap", 0.9, f"accuracy {acc:.0%} over {n} attempts and weak prerequisites: {names}", f"revisit {names} before returning to '{c['name']}'"))
                else:
                    kinds.append(("struggling", 0.8, f"accuracy {acc:.0%} over {n} attempts", "re-teach with worked examples, then easier practice"))
            if n >= 6 and abs(racc - acc) <= 0.1 and acc < 0.65 and m and m["p_known"] < 0.6:
                kinds.append(("stuck", 0.85, f"{n} attempts with no improvement (recent {racc:.0%}, overall {acc:.0%})", "change the approach: a different explanation or a trainer conversation"))
            if top_tag and tags.count(top_tag) >= 2:
                kinds.append(("recurring_misconception", 0.75, f"'{top_tag}' recorded {tags.count(top_tag)} times", f"address the misconception directly: {top_tag}"))
            if n >= 4 and acc >= 0.6 and speed is not None and speed < 0.4 and (1 - racc) > 0.2:
                kinds.append(("careless_errors", 0.5, f"answers are much faster than peers (x{speed:.2f}) but {1 - racc:.0%} of recent answers are wrong", "slow down; add a self-check step before submitting"))
            if speed is not None and speed > 2.2 and acc >= 0.7:
                kinds.append(("slow_but_correct", 0.35, f"correct but about x{speed:.1f} slower than peers", "build fluency with timed, low-stakes drills"))
            if hints >= 1.5 and acc < 0.75:
                kinds.append(("hint_dependence", 0.6, f"uses {hints:.1f} hints per attempt on average", "fade hints gradually; ask learner to attempt first"))
            if m and m["due_at"] and t > m["due_at"] + 3 * DAY and m["p_known"] >= 0.5 and m["repetitions"] >= 2:
                kinds.append(("forgetting_risk", 0.55, f"review overdue by {(t - m['due_at']) / DAY:.0f} days", "schedule a short retrieval practice session now"))
            if racc + 0.3 < acc and len(recent) >= 3:
                kinds.append(("recent_decline", 0.65, f"recent accuracy {racc:.0%} is well below the overall {acc:.0%}", "check recent teaching/assessment changes and prerequisites"))
            for typ, sev, ev, act in kinds:
                findings.append({"concept_id": cid, "concept": c["name"], "type": typ, "severity": sev, "evidence": ev, "recommended_action": act, "attempts": n, "accuracy": round(acc, 3),
                                 "p_known": round(m["p_known"], 3) if m else None})
        started = set(att)
        for cid in concepts:
            if cid not in started and graph.ancestors(cid) and all((mastery.get(a) and mastery[a]["p_known"] >= 0.6) for a in graph.ancestors(cid)):
                findings.append({"concept_id": cid, "concept": concepts[cid]["name"], "type": "ready_not_started", "severity": 0.2, "evidence": "all prerequisites mastered", "recommended_action": "start this concept next",
                                 "attempts": 0, "accuracy": None, "p_known": None})
        findings.sort(key=lambda f: -f["severity"])
        by_type: dict[str, int] = defaultdict(int)
        for f in findings:
            by_type[f["type"]] += 1
        root = [f for f in findings if f["type"] == "prerequisite_gap"][:3]
        return {"user_id": uid, "course_id": course_id, "findings": findings, "by_type": dict(by_type), "needs_attention": [f["concept"] for f in findings if f["severity"] >= 0.7][:8],
                "root_causes": [{"concept": f["concept"], "evidence": f["evidence"]} for f in root], "evidence_attempts": sum(len(v) for v in att.values())}

    def misconceptions(self, p: Principal, course_id: str, user_id: str | None = None) -> list[dict]:
        uid = self.target_user(p, course_id, user_id)
        return self.db.query("SELECT misconception, COUNT(*) AS n, MAX(created_at) AS last_seen FROM edu_attempts WHERE user_id=? AND course_id=? AND misconception IS NOT NULL "
                             "GROUP BY misconception ORDER BY n DESC LIMIT 20", [uid, course_id])
