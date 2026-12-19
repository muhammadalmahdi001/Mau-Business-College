"""Batch 30: AI027 difficulty adaptation and AI028 hint engine. Rule-based: no model, and neither feature can change what a student is assessed on.

Hints (AI028): a student on an ACTIVE scenario run can ask for up to three hints per stage, each stronger than the last. A scenario author may write the
hints into the stage (`"hints": ["...", "...", "..."]`); where one is missing the engine writes a generic one from the stage itself. Hint 3 never reveals the
best choice; at most it rules out the lowest-scoring one. Every hint is recorded (who, which stage, which tier) so a trainer sees how much help was used.
Hints do not change the score and are not part of any competency decision.

Difficulty (AI027): from the student's last five scored results (completed scenario runs as a percentage of the scenario's score range, answered crises
x20) the engine PROPOSES EASY, MEDIUM or HARD. Only staff can record a level. Moving up needs at least three results averaging 80+ with none below 50 and
not heavy hint use; moving down happens at an average of 40 or less."""

from ..audit import record
from ..db import dumps, loads, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require, require_institution
from . import scenario_authoring

MAX_HINTS = 3
LEVELS = ("EASY", "MEDIUM", "HARD")
SEVERITY_FOR = {"EASY": "CALM", "MEDIUM": "NORMAL", "HARD": "HARSH"}
WINDOW = 5
FOCUS = {
    "ACCOUNTING": "what a reviewer would need to see in the books to accept each option",
    "SALES": "what each option does to the customer relationship and to the cash you collect",
    "PROCUREMENT": "what each option does to the supplier relationship, to cost and to control",
    "HR": "what the law and your HR process require before anyone is affected",
    "OPERATIONS": "what keeps the operation running safely and on time",
    "AUDIT": "what an auditor or inspector could verify afterwards",
    "GENERAL": "what you could show someone else afterwards to justify the choice",
}


class CoachingService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    # ---- AI028 hints --------------------------------------------------------------------------------------------
    def _run(self, actor, run_id):
        reg = self.v.registers
        inst = require_institution(actor)
        r = reg._visible(actor, run_id, "scenario_run")
        d = r["data"]
        if (
            actor.role == "student"
            and actor.user_id != d["student"]
            and actor.user_id not in (d.get("team") or [])
        ):
            raise NotFound("record")
        tpl = reg._load(inst, d["template"])["data"]
        return r, d, tpl

    @staticmethod
    def _text(tpl, st, tier):
        authored = st.get("hints")
        if (
            isinstance(authored, list)
            and len(authored) >= tier
            and isinstance(authored[tier - 1], str)
            and authored[tier - 1].strip()
        ):
            return authored[tier - 1].strip(), "AUTHORED"
        ch = st.get("choices") or []
        if tier == 1:
            return (
                f"Re-read '{st['title']}'. Before you choose, think about {FOCUS.get(tpl.get('domain'), FOCUS['GENERAL'])}.",
                "GENERATED",
            )
        if not ch:
            return (
                "This stage asks for no decision. Read the events that applied to you and continue.",
                "GENERATED",
            )
        if tier == 2:
            return (
                f"There are {len(ch)} options. For each one ask: could you show evidence for it afterwards, and does it deal with the problem or hide it?",
                "GENERATED",
            )
        scores = [c.get("score", 0) for c in ch]
        if len(ch) < 3 or len(set(scores)) == 1:
            return (
                "The options here do not differ much in outcome. Choose the one you can best justify with records.",
                "GENERATED",
            )
        worst = min(ch, key=lambda c: (c.get("score", 0), c["id"]))
        return (
            f"Rule out '{worst['text']}': it is the weakest choice here.",
            "GENERATED",
        )

    def hint(self, actor, run_id, tier=None):
        """A student asks for the next hint on their run's current stage. Staff may preview any tier (nothing is recorded)."""
        r, d, tpl = self._run(actor, run_id)
        if actor.kind != "human":
            raise Forbidden("hints are for people")
        if r["status"] != "ACTIVE":
            raise Conflict("the run is not active")
        st = next(s for s in tpl["stages"] if s["id"] == d["stage"])
        if actor.role != "student":
            if tier is None:
                tier = 1
            if (
                not isinstance(tier, int)
                or isinstance(tier, bool)
                or not 1 <= tier <= MAX_HINTS
            ):
                raise ValidationFailed(f"tier must be 1 to {MAX_HINTS}")
            text, src = self._text(tpl, st, tier)
            return {
                "stage": st["id"],
                "tier": tier,
                "of": MAX_HINTS,
                "hint": text,
                "source": src,
                "recorded": False,
            }
        used = self.db.one(
            "SELECT COUNT(*) n FROM hint_uses WHERE run_id=? AND stage_id=?",
            (run_id, st["id"]),
        )["n"]
        if used >= MAX_HINTS:
            raise Conflict(f"you have used all {MAX_HINTS} hints for this stage")
        tier = used + 1
        text, src = self._text(tpl, st, tier)
        with self.db.tx():
            self.db.insert(
                "hint_uses",
                institution_id=actor.institution_id,
                run_id=run_id,
                student_id=d["student"],
                stage_id=st["id"],
                tier=tier,
                source=src,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "coach.hint",
                "scenario_run",
                run_id,
                {"stage": st["id"], "tier": tier, "source": src},
            )
        return {
            "stage": st["id"],
            "tier": tier,
            "of": MAX_HINTS,
            "hint": text,
            "source": src,
            "recorded": True,
            "remaining": MAX_HINTS - tier,
        }

    def hints_used(self, actor, run_id):
        r, d, _ = self._run(actor, run_id)
        rows = self.db.all(
            "SELECT stage_id,tier,source,created_at FROM hint_uses WHERE run_id=? ORDER BY created_at,tier",
            (run_id,),
        )
        return {
            "run_id": run_id,
            "total": len(rows),
            "by_stage": {
                s: sum(1 for x in rows if x["stage_id"] == s)
                for s in sorted({x["stage_id"] for x in rows})
            },
            "uses": rows,
        }

    # ---- AI027 difficulty ---------------------------------------------------------------------------------------
    def _student(self, actor, student_id):
        inst = require_institution(actor)
        if not (actor.can("assessment.read_all") or actor.user_id == student_id):
            raise NotFound("student")
        if not self.db.one(
            "SELECT 1 x FROM users WHERE id=? AND institution_id=? AND role='student'",
            (student_id, inst),
        ):
            raise NotFound("student")
        return inst

    def _results(self, inst, student_id, reg, sysactor):
        out, spans = [], {}
        for r in reg.list(
            sysactor, "scenario_run", "COMPLETED", {"student": student_id}
        ):
            tid = r["data"]["template"]
            if tid not in spans:
                a = scenario_authoring.analyse(reg._load(inst, tid)["data"])
                spans[tid] = (a["score_min"], a["score_max"])
            lo, hi = spans[tid]
            if lo is None or hi is None or hi <= lo:
                continue
            pct = max(
                0, min(100, round((r["data"].get("score", 0) - lo) * 100 / (hi - lo)))
            )
            out.append(
                {
                    "kind": "SCENARIO",
                    "ref": r["id"],
                    "percent": pct,
                    "at": r["updated_at"],
                }
            )
        for c in self.db.all(
            "SELECT id,score,responded_at FROM sim_crises WHERE institution_id=? AND responded_by=? AND status='RESOLVED'",
            (inst, student_id),
        ):
            out.append(
                {
                    "kind": "CRISIS",
                    "ref": c["id"],
                    "percent": c["score"] * 20,
                    "at": c["responded_at"],
                }
            )
        out.sort(key=lambda x: x["at"], reverse=True)
        return out[:WINDOW]

    def profile(self, actor, student_id):
        inst = self._student(actor, student_id)
        r = self.db.one(
            "SELECT level,set_by,reason,updated_at FROM difficulty_profiles WHERE institution_id=? AND student_id=?",
            (inst, student_id),
        )
        return r or {
            "level": "MEDIUM",
            "set_by": None,
            "reason": "default",
            "updated_at": None,
        }

    def recommend(self, actor, student_id):
        """A proposal. Nothing changes until staff record a level with set_difficulty."""
        inst = self._student(actor, student_id)
        res = self._results(
            inst, student_id, self.v.registers, self.v.registers._sys(actor)
        )
        cur = self.profile(actor, student_id)["level"]
        n = len(res)
        avg = round(sum(x["percent"] for x in res) / n) if n else None
        hints = self.db.one(
            "SELECT COUNT(*) n FROM hint_uses WHERE institution_id=? AND student_id=?",
            (inst, student_id),
        )["n"]
        reasons, rec = [], cur
        if n < 3:
            reasons.append(
                f"only {n} scored result(s); at least 3 are needed before a change is proposed"
            )
        elif avg >= 80 and min(x["percent"] for x in res) >= 50:
            if hints >= 3 * n:
                reasons.append(
                    f"average {avg}% would justify a step up, but hint use is heavy ({hints} hints over {n} results)"
                )
            elif cur != "HARD":
                rec = LEVELS[LEVELS.index(cur) + 1]
                reasons.append(
                    f"average {avg}% over the last {n} results with none below 50%"
                )
            else:
                reasons.append(f"average {avg}%; already at the highest level")
        elif avg <= 40:
            if cur != "EASY":
                rec = LEVELS[LEVELS.index(cur) - 1]
                reasons.append(f"average {avg}% over the last {n} results")
            else:
                reasons.append(
                    f"average {avg}%; already at the lowest level, consider extra support"
                )
        else:
            reasons.append(
                f"average {avg}% is in the range where the current level fits"
            )
        return {
            "student_id": student_id,
            "current": cur,
            "recommended": rec,
            "change": "HOLD"
            if rec == cur
            else ("UP" if LEVELS.index(rec) > LEVELS.index(cur) else "DOWN"),
            "average_percent": avg,
            "results": res,
            "hints_used": hints,
            "reasons": reasons,
            "suggested_world_severity": SEVERITY_FOR[rec],
            "note": "A proposal from fixed rules. A trainer decides.",
        }

    def set_difficulty(self, actor, student_id, level, reason):
        if actor is None or actor.kind != "human":
            raise Forbidden("a person records the level")
        require(actor, "cohort.manage")
        inst = self._student(actor, student_id)
        if level not in LEVELS:
            raise ValidationFailed("level must be one of " + ", ".join(LEVELS))
        if not isinstance(reason, str) or not reason.strip() or len(reason) > 500:
            raise ValidationFailed("a reason is required (at most 500 characters)")
        with self.db.tx():
            self.db.run(
                "INSERT INTO difficulty_profiles(institution_id,student_id,level,set_by,reason,updated_at) VALUES (?,?,?,?,?,?) "
                "ON CONFLICT(institution_id,student_id) DO UPDATE SET level=excluded.level,set_by=excluded.set_by,reason=excluded.reason,updated_at=excluded.updated_at",
                (inst, student_id, level, actor.user_id, reason.strip(), now()),
            )
            record(
                self.db,
                actor,
                "coach.set_difficulty",
                "user",
                student_id,
                {"level": level},
            )
        return self.profile(actor, student_id)
