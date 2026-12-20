"""EDU009 Adaptive Learning Recommendations, EDU010 AI Study Plan Generator, EDU011 Revision Material Generator.

* Recommendations are computed from the learner model (BKT mastery, SM-2 due dates, the prerequisite graph and the difficulty findings of EDU008);
  every recommendation carries the reason and evidence that produced it.
* The study plan is a constraint-based scheduler (availability per weekday, exam date, session length, prerequisite order, spaced reviews, final mock window,
  feasibility trimming).  The model is not involved in scheduling, so plans are reproducible and verifiable.
* Revision material is model-generated from course sources, verified against them, and prioritised by what the learner has not yet mastered.
"""
from __future__ import annotations
import datetime as dt
import math
from collections import defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import clamp, jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError
from .common import EduLLM, Grounder, jaccard, shingles
from .knowledgemap import ConceptGraph

DAY = 86400.0
WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


class AdaptiveService:
    def __init__(self, app, curriculum, mastery, artifacts):
        self.app, self.db, self.cur, self.mastery, self.artifacts = app, app.db, curriculum, mastery, artifacts
        self.llm, self.grounder = EduLLM(app), Grounder(app)

    # ------------------------------------------------------------------ shared data
    def _state(self, p: Principal, course_id: str, user_id: str | None = None):
        uid = user_id or p.user_id
        concepts = {c["id"]: c for c in self.cur.concepts(course_id)}
        edges = [(e["src"], e["dst"]) for e in self.db.query("SELECT src,dst FROM edu_concept_edges WHERE course_id=? AND kind='prerequisite'", [course_id])]
        graph = ConceptGraph(list(concepts), edges)
        mast = {r["concept_id"]: r for r in self.db.query("SELECT * FROM edu_mastery WHERE user_id=? AND course_id=?", [uid, course_id])}
        return concepts, graph, mast

    # ------------------------------------------------------------------ EDU009
    def recommend(self, p: Principal, course_id: str, *, limit: int = 6, minutes_available: int | None = None) -> dict:
        self.cur.require_member(p, course_id)
        concepts, graph, mast = self._state(p, course_id)
        if not concepts:
            raise ValidationError("this course has no concepts yet; import a curriculum or build the knowledge map first")
        t = now()
        diff = self.mastery.identify_difficulties(p, course_id)
        problems = defaultdict(list)
        for f in diff["findings"]:
            problems[f["concept_id"]].append(f)
        n_items = {r["concept_id"]: r["n"] for r in self.db.query("SELECT concept_id, COUNT(*) n FROM edu_items WHERE course_id=? AND status='approved' GROUP BY concept_id", [course_id])}
        recs = []
        for cid, c in concepts.items():
            m = mast.get(cid)
            pk = m["p_known"] if m else None
            ready = all((mast.get(a) and mast[a]["p_known"] >= 0.6) for a in graph.ancestors(cid))
            weak_pre = [a for a in graph.ancestors(cid) if mast.get(a) and mast[a]["p_known"] < 0.5]
            imp = c["importance"]
            if m and m["due_at"] and m["due_at"] <= t and pk >= 0.5:
                overdue = (t - m["due_at"]) / DAY
                recs.append((0.6 + min(0.3, overdue * 0.03) + 0.1 * imp, "review", cid, f"spaced review due ({overdue:.0f} days overdue)" if overdue >= 1 else "spaced review due now", 10))
            for f in problems.get(cid, []):
                if f["type"] == "prerequisite_gap" and weak_pre:
                    a = max(weak_pre, key=lambda x: graph.importance()[x])
                    recs.append((0.95 + 0.05 * imp, "remediate", a, f"root cause of difficulty with '{c['name']}': {f['evidence']}", 25))
                elif f["type"] in ("struggling", "stuck", "recurring_misconception", "recent_decline"):
                    recs.append((0.7 + 0.2 * f["severity"] * imp + 0.1, "remediate", cid, f["evidence"], 20))
                elif f["type"] == "forgetting_risk":
                    recs.append((0.55, "review", cid, f["evidence"], 10))
            if m is None and ready:
                depth = graph.depth().get(cid, 0)
                recs.append((0.45 + 0.3 * imp - 0.02 * depth, "learn", cid, "all prerequisites mastered - ready to start" if graph.ancestors(cid) else "foundation concept, no prerequisites", 30))
            elif m and 0.3 <= pk < 0.8 and not problems.get(cid):
                recs.append((0.4 + 0.3 * (0.8 - pk) + 0.1 * imp, "practice", cid, f"{round(pk * 100)}% mastered - practice to consolidate", 20))
            elif m and pk >= 0.8 and ready and imp >= 0.6 and m["streak"] >= 3:
                recs.append((0.2, "challenge", cid, "mastered - try a higher-level (analysis/evaluation) task", 20))
        best: dict[tuple, tuple] = {}
        for sc, typ, cid, reason, mins in recs:
            key = (typ, cid)
            if key not in best or sc > best[key][0]:
                best[key] = (sc, typ, cid, reason, mins)
        ranked = sorted(best.values(), key=lambda r: -r[0])
        out, spent, seen = [], 0, set()
        for sc, typ, cid, reason, mins in ranked:
            if cid in seen and typ != "review":
                continue
            if minutes_available is not None and spent + mins > minutes_available:
                continue
            seen.add(cid)
            spent += mins
            out.append({"action": typ, "concept_id": cid, "concept": concepts[cid]["name"], "priority": round(sc, 3), "reason": reason, "estimated_minutes": mins,
                        "p_known": round(mast[cid]["p_known"], 3) if cid in mast else None, "practice_items_available": n_items.get(cid, 0),
                        "how": {"review": "retrieval practice: answer 3-5 questions without notes", "remediate": "ask the tutor to re-teach with worked examples, then attempt easier questions", "learn": "start a tutor session or read the linked material, then answer a check question",
                                "practice": "do an adaptive practice set", "challenge": "attempt an application or case question"}[typ]})
            if len(out) >= limit:
                break
        return {"course_id": course_id, "recommendations": out, "total_minutes": spent, "overall_mastery": self.mastery.profile(p, course_id)["overall_mastery"], "evidence": {"difficulty_findings": len(diff["findings"]), "concepts": len(concepts)}}

    # ------------------------------------------------------------------ EDU010
    @staticmethod
    def _date(v, default: dt.date | None = None) -> dt.date:
        if v is None:
            if default is None:
                raise ValidationError("date required")
            return default
        try:
            return dt.date.fromisoformat(str(v)[:10])
        except ValueError as exc:
            raise ValidationError(f"invalid date '{v}' (use YYYY-MM-DD)") from exc

    def build_plan(self, p: Principal, course_id: str, *, start: str | None = None, end: str | None = None, exam_date: str | None = None, availability: dict | None = None,
                   minutes_per_day: int = 60, session_minutes: int = 40, exclude_dates: list[str] | None = None, concept_ids: list[str] | None = None, title: str | None = None, save: bool = True,
                   _history: list | None = None) -> dict:
        c = self.cur.require_member(p, course_id)
        concepts, graph, mast = self._state(p, course_id)
        if not concepts:
            raise ValidationError("this course has no concepts yet; import a curriculum first")
        today = dt.date.today()
        start_d = self._date(start, today)
        end_d = self._date(exam_date or end, None) if (exam_date or end) else start_d + dt.timedelta(days=28)
        if end_d <= start_d:
            raise ValidationError("the end/exam date must be after the start date")
        if (end_d - start_d).days > 200:
            raise ValidationError("plans are limited to 200 days")
        if not 10 <= session_minutes <= 120:
            raise ValidationError("session_minutes must be between 10 and 120")
        avail_cfg = {k.lower()[:3]: int(v) for k, v in (availability or {}).items()}
        bad = [k for k in avail_cfg if k not in WEEKDAYS]
        if bad:
            raise ValidationError(f"unknown weekdays {bad}; use mon..sun")
        excluded = {self._date(x) for x in (exclude_dates or [])}
        days = [start_d + dt.timedelta(days=i) for i in range((end_d - start_d).days + (0 if exam_date else 1))]
        days = [d for d in days if d not in excluded]
        cap = {d: (avail_cfg.get(WEEKDAYS[d.weekday()], minutes_per_day if not avail_cfg else 0)) for d in days}
        days = [d for d in days if cap[d] > 0]
        if len(days) < 3:
            raise ValidationError("fewer than 3 usable study days; widen the date range or availability")
        n_mock = max(1, math.ceil(len(days) * 0.15))
        study_days, mock_days = days[:-n_mock], days[-n_mock:]
        scope = [x for x in (concept_ids or list(concepts)) if x in concepts]
        if concept_ids and len(scope) != len(concept_ids):
            raise NotFound("one or more concept_ids are not in this course")
        gain = {cid: concepts[cid]["importance"] * (1 - (mast[cid]["p_known"] if cid in mast else 0.0)) for cid in scope}
        work = {}
        for cid in scope:
            pk = mast[cid]["p_known"] if cid in mast else 0.0
            if pk >= 0.9:
                continue
            work[cid] = int(clamp(round((60 * (0.5 + concepts[cid]["importance"]) * (1 - pk) + 20) / 5) * 5, 20, 180))
        order = [x for x in graph.topological() if x in work]
        # feasibility: drop least valuable concepts until the study window can hold study + reviews (reviews ~ 15 min x 3 per concept)
        study_capacity = sum(cap[d] for d in study_days)
        def need(ids): return sum(work[i] + 15 for i in ids)
        dropped, keep = [], list(order)
        while keep and need(keep) > study_capacity:
            worst = min(keep, key=lambda i: gain[i] / (work[i] + 15))
            keep.remove(worst)
            dropped.append(worst)
        remaining = dict(cap)
        sched: dict[dt.date, list[dict]] = {d: [] for d in days}
        first_day: dict[str, dt.date] = {}
        counter = defaultdict(int)

        def put(d: dt.date, cid: str | None, activity: str, minutes: int, label: str | None = None):
            counter[d] += 1
            sched[d].append({"id": f"{d.isoformat()}:{counter[d]}", "concept_id": cid, "concept": label or (concepts[cid]["name"] if cid else "Mixed revision"), "activity": activity, "minutes": minutes, "done": False})
            remaining[d] -= minutes
        di = 0
        # keep ~20% of each day's capacity for reviews so spaced repetition always has room
        review_reserve = {d: int(cap[d] * 0.2) for d in study_days}
        for cid in keep:
            left = work[cid]
            while left > 0 and di < len(study_days):
                d = study_days[di]
                room = remaining[d] - review_reserve[d]
                if room < 10:
                    di += 1
                    continue
                chunk = min(left, session_minutes, room)
                if chunk < 10 and left > chunk:
                    di += 1
                    continue
                first_day.setdefault(cid, d)
                activity = "learn" if left == work[cid] else "practice"
                put(d, cid, activity, chunk)
                left -= chunk
            if left > 0 and cid not in dropped:
                dropped.append(cid)
        for cid in list(dropped):
            first_day.pop(cid, None)
        unscheduled_reviews = 0
        for cid, d0 in first_day.items():
            for off in (1, 3, 7, 14):
                target = d0 + dt.timedelta(days=off)
                cand = [d for d in study_days if d >= target and remaining[d] >= 15]
                if cand:
                    put(cand[0], cid, "review", 15)
                else:
                    unscheduled_reviews += 1
        weakest = sorted(keep or scope, key=lambda i: -gain[i])
        for i, d in enumerate(mock_days):
            budget = remaining[d]
            if i == len(mock_days) - 1 and len(mock_days) > 1:
                put(d, None, "light_review", min(budget, 30), "Light review and rest before the exam")
                continue
            if i == 0 and remaining[d] >= 30:
                put(d, None, "mock_exam", min(remaining[d], 60), "Timed mixed practice paper")
            for cid in weakest[(i * 2) % max(1, len(weakest)):][:2] or weakest[:2]:
                if remaining[d] >= 15:
                    put(d, cid, "mock_practice", min(remaining[d], 30))
            if i != 0 and remaining[d] >= 45:
                put(d, None, "mock_exam", min(remaining[d], 60), "Timed mixed practice paper")
        plan_days = [{"date": d.isoformat(), "weekday": WEEKDAYS[d.weekday()], "available_minutes": cap[d], "planned_minutes": cap[d] - remaining[d], "sessions": sched[d]} for d in days if sched[d]]
        planned = sum(x["planned_minutes"] for x in plan_days)
        warnings = []
        if dropped:
            warnings.append(f"{len(dropped)} concept(s) could not fit before {end_d.isoformat()} and were left out; add study time or move the date: " + ", ".join(concepts[i]["name"] for i in dropped[:6]))
        if unscheduled_reviews:
            warnings.append(f"{unscheduled_reviews} spaced review(s) fell after the plan window")
        if exam_date and (end_d - start_d).days < 7:
            warnings.append("less than a week to the exam: prioritise the highest-importance concepts")
        plan = {"course": {"id": c["id"], "code": c["code"], "title": c["title"]}, "start": start_d.isoformat(), "end": end_d.isoformat(), "exam_date": exam_date, "days": plan_days,
                "summary": {"study_days": len(study_days), "mock_days": len(mock_days), "planned_minutes": planned, "capacity_minutes": sum(cap.values()), "utilisation": round(planned / max(1, sum(cap.values())), 3),
                            "concepts_scheduled": len(first_day), "concepts_dropped": len(dropped), "concepts_skipped_mastered": len(scope) - len(work), "session_minutes": session_minutes},
                "dropped": [concepts[i]["name"] for i in dropped], "warnings": warnings, "history": _history or [],
                "method": "constraint scheduler: prerequisite order + importance*(1-mastery) workload + spaced reviews (+1,+3,+7,+14 d) + final mock window"}
        if save:
            pid, t = new_id("pln"), now()
            self.db.insert("edu_plans", {"id": pid, "tenant_id": p.tenant_id, "user_id": p.user_id, "course_id": course_id, "title": title or f"Study plan: {c['title']}", "constraints": jdumps({
                "start": start, "end": end, "exam_date": exam_date, "availability": availability, "minutes_per_day": minutes_per_day, "session_minutes": session_minutes, "exclude_dates": exclude_dates, "concept_ids": concept_ids}),
                "plan": jdumps(plan), "status": "active", "created_at": t, "updated_at": t})
            plan["id"] = pid
        return plan

    def _plan_row(self, p: Principal, pid: str) -> dict:
        r = self.db.one("SELECT * FROM edu_plans WHERE id=? AND user_id=? AND tenant_id=?", [pid, p.user_id, p.tenant_id])
        if not r:
            raise NotFound("study plan not found")
        r["constraints"], r["plan"] = jloads(r["constraints"], {}), jloads(r["plan"], {})
        return r

    def get_plan(self, p: Principal, pid: str) -> dict:
        r = self._plan_row(p, pid)
        pl = r["plan"]
        done = sum(1 for d in pl["days"] for s in d["sessions"] if s["done"])
        total = sum(len(d["sessions"]) for d in pl["days"])
        mins = sum(s["minutes"] for d in pl["days"] for s in d["sessions"] if s["done"])
        return {**pl, "id": pid, "status": r["status"], "progress": {"sessions_done": done, "sessions_total": total, "minutes_done": mins, "percent": round(100 * done / total, 1) if total else 0}}

    def list_plans(self, p: Principal, course_id: str | None = None) -> list[dict]:
        sql, prm = "SELECT id,course_id,title,status,created_at,updated_at FROM edu_plans WHERE user_id=? AND tenant_id=?", [p.user_id, p.tenant_id]
        if course_id:
            sql, prm = sql + " AND course_id=?", prm + [course_id]
        return self.db.query(sql + " ORDER BY created_at DESC", prm)

    def complete_session(self, p: Principal, pid: str, session_id: str, *, done: bool = True) -> dict:
        r = self._plan_row(p, pid)
        pl = r["plan"]
        for d in pl["days"]:
            for s in d["sessions"]:
                if s["id"] == session_id:
                    s["done"] = bool(done)
                    self.db.update("edu_plans", {"plan": jdumps(pl), "updated_at": now()}, "id=?", [pid])
                    return self.get_plan(p, pid)
        raise NotFound("session not found in this plan")

    def replan(self, p: Principal, pid: str) -> dict:
        """Rebuilds the remainder of the plan from today using current mastery; completed sessions are kept in `history`."""
        r = self._plan_row(p, pid)
        pl, cons = r["plan"], r["constraints"]
        history = pl.get("history", []) + [{"date": d["date"], **s} for d in pl["days"] for s in d["sessions"] if s["done"]]
        today = dt.date.today()
        end = cons.get("exam_date") or cons.get("end") or pl["end"]
        if self._date(end) <= today:
            raise ValidationError("the plan's end date has passed; create a new plan")
        new = self.build_plan(p, r["course_id"], start=today.isoformat(), end=cons.get("end"), exam_date=cons.get("exam_date"), availability=cons.get("availability"), minutes_per_day=cons.get("minutes_per_day", 60),
                              session_minutes=cons.get("session_minutes", 40), exclude_dates=cons.get("exclude_dates"), concept_ids=cons.get("concept_ids"), title=r["title"], save=False, _history=history)
        self.db.update("edu_plans", {"plan": jdumps(new), "updated_at": now()}, "id=?", [pid])
        return self.get_plan(p, pid)

    # ------------------------------------------------------------------ EDU011
    REV_SCHEMAS = {
        "notes": {"type": "object", "required": ["title", "sections"], "properties": {"title": {"type": "string"}, "sections": {"type": "array", "items": {"type": "object", "required": ["heading", "points"], "properties": {
            "heading": {"type": "string"}, "points": {"type": "array", "items": {"type": "string"}}, "formula": {"type": "string"}, "exam_tip": {"type": "string"}}}}}},
        "flashcards": {"type": "object", "required": ["cards"], "properties": {"cards": {"type": "array", "items": {"type": "object", "required": ["front", "back"], "properties": {"front": {"type": "string", "minLength": 3, "maxLength": 200},
            "back": {"type": "string", "minLength": 2, "maxLength": 500}, "concept": {"type": "string"}}}}}},
        "cheatsheet": {"type": "object", "required": ["title", "blocks"], "properties": {"title": {"type": "string"}, "blocks": {"type": "array", "items": {"type": "object", "required": ["label", "content"], "properties": {
            "label": {"type": "string"}, "content": {"type": "string"}}}}}},
        "mnemonics": {"type": "object", "required": ["items"], "properties": {"items": {"type": "array", "items": {"type": "object", "required": ["to_remember", "mnemonic", "explanation"], "properties": {
            "to_remember": {"type": "array", "items": {"type": "string"}}, "mnemonic": {"type": "string"}, "explanation": {"type": "string"}}}}}}}

    def revision_pack(self, p: Principal, course_id: str, *, kind: str = "notes", concept: str | None = None, unit_id: str | None = None, weak_only: bool = False, count: int = 12,
                      language: str | None = None, document_ids: list[str] | None = None, save: bool = True) -> dict:
        if kind not in self.REV_SCHEMAS:
            raise ValidationError("kind must be one of " + ", ".join(self.REV_SCHEMAS))
        c = self.cur.require_member(p, course_id)
        concepts, graph, mast = self._state(p, course_id)
        scope: list[dict] = []
        if concept:
            cc = next((x for x in concepts.values() if x["id"] == concept or x["name"].lower() == concept.lower()), None)
            if not cc:
                raise NotFound("concept not found in this course")
            scope = [cc]
        elif unit_id:
            scope = [x for x in concepts.values() if x["unit_id"] == unit_id]
        elif weak_only or not concepts:
            ranked = sorted(concepts.values(), key=lambda x: (mast[x["id"]]["p_known"] if x["id"] in mast else 0.0) - 0.2 * x["importance"])
            scope = [x for x in ranked if (mast[x["id"]]["p_known"] if x["id"] in mast else 0.0) < 0.8][:6]
        else:
            scope = list(concepts.values())[:8]
        topic = ", ".join(x["name"] for x in scope[:6]) or c["title"]
        g = self.grounder.retrieve(p, topic, course_id=course_id, document_ids=document_ids, top_k=6, budget_tokens=2400)
        if not g.grounded:
            raise ValidationError("no course material found for this topic; ask your trainer to link documents to the course")
        ctx = "SOURCE passages (use ONLY these; cite [n]):\n" + "\n".join(f"[{x.marker}] {x.text[:1100]}" for x in g.passages)
        prior = [m["misconception"] for m in self.db.query("SELECT misconception FROM edu_attempts WHERE user_id=? AND course_id=? AND misconception IS NOT NULL GROUP BY misconception LIMIT 3", [p.user_id, course_id])]
        ins = {"notes": f"Write concise exam-revision notes on: {topic}. Group by concept; each point is one fact or step the learner must remember; include formulas and one exam tip per section.",
               "flashcards": f"Write {count} flashcards on: {topic}. Front = a prompt that forces recall (term, question or scenario); back = the shortest complete answer.",
               "cheatsheet": f"Build a one-page cheat sheet on: {topic}: definitions, formulas, step sequences, common traps.",
               "mnemonics": f"Create up to {min(count, 6)} mnemonics for lists/sequences in: {topic}. State what each letter/word stands for."}[kind]
        if prior:
            ins += " Give extra attention to avoiding these learner misconceptions: " + "; ".join(prior) + "."

        def validate(d):
            issues = []
            if kind == "flashcards":
                cards = d.get("cards", [])
                if len(cards) < min(3, count):
                    issues.append("too few flashcards")
                fronts = [x["front"].lower() for x in cards]
                if len(set(fronts)) != len(fronts):
                    issues.append("duplicate flashcard fronts")
                if any(x["front"].strip().lower() == x["back"].strip().lower() for x in cards):
                    issues.append("a card's back repeats its front")
            if kind == "notes" and not d.get("sections"):
                issues.append("no sections")
            return issues
        res = self.llm.structured(p, f"revision_{kind}", ins, self.REV_SCHEMAS[kind], context=ctx, temperature=0.3, max_tokens=2400, validators=[validate], language=language, classification=g.classification)
        d = res.data
        flat = "\n".join(str(v) for v in _walk_strings(d))
        ver = self.grounder.verify(flat, g)
        lex = self.grounder.lexical_support(flat, g)
        quality = {"source_support": ver, "lexical_support": lex, "grounded_confidence": g.confidence, "concepts": [x["name"] for x in scope]}
        if (lex and lex["supported_share"] is not None and lex["supported_share"] < 0.5) or (ver and ver["support_rate"] is not None and ver["support_rate"] < 0.35):
            quality["warning"] = "low support from course sources: review before sharing"
        if kind == "flashcards":
            seen: list[set] = []
            keep = []
            for card in d["cards"]:
                sh = shingles(card["front"])
                if any(jaccard(sh, s) > 0.8 for s in seen):
                    continue
                seen.append(sh); keep.append(card)
            d["cards"] = keep[:count]
        out = {"kind": kind, "course_id": course_id, "content": d, "quality": quality, "grounding": g.to_dict(), "model": res.model}
        if save:
            out["artifact"] = self.artifacts.save(p, f"revision_{kind}", d.get("title") or f"{kind.title()}: {topic[:60]}", d, course_id=course_id, grounding=g.to_dict(), quality=quality, model=res.model)["id"]
        return out


def _walk_strings(o):
    if isinstance(o, str):
        yield o
    elif isinstance(o, dict):
        for v in o.values():
            yield from _walk_strings(v)
    elif isinstance(o, list):
        for v in o:
            yield from _walk_strings(v)
