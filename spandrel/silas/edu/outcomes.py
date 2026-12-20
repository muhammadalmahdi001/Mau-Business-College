"""EDU004 Competency-Based Learning Assistance, EDU027 Learning Outcome Mapping, EDU028 Competency Gap Analysis.

Competency model (CBET): a competency has elements; each element has performance criteria.  A criterion is *achieved* when its latest recorded assessment
outcome is 'competent'.  A competency is *competent* when every criterion is achieved and evidence of at least ``edu.competency.min_evidence_types``
different types (e.g. written, practical, observation) exists.  Formal status comes only from assessor-recorded evidence; AI-inferred readiness (from concept
mastery) is reported separately and never changes status.

Outcome mapping aligns assessment items, activities and materials with learning outcomes using lexical similarity plus Bloom-level comparison, optionally
resolving ambiguous cases with a model constrained to the candidate outcomes.
"""
from __future__ import annotations
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError
from .common import BLOOM_LEVELS, BLOOM_RANK, EduLLM, bloom_of, tfidf_cosine

EVIDENCE_TYPES = ("assessment", "written", "practical", "observation", "project", "portfolio", "oral", "work_placement")
TASK_SCHEMA = {"type": "object", "required": ["tasks"], "properties": {"tasks": {"type": "array", "items": {"type": "object", "required": ["title", "description", "evidence_type", "criterion_code", "success_looks_like"], "properties": {
    "title": {"type": "string"}, "description": {"type": "string", "minLength": 20}, "evidence_type": {"type": "string"}, "criterion_code": {"type": "string"}, "success_looks_like": {"type": "string"}, "minutes": {"type": "integer"}}}}}}
PICK_SCHEMA = {"type": "object", "required": ["objective_id"], "properties": {"objective_id": {"type": "string"}, "reason": {"type": "string"}}}


def can_do(text: str) -> str:
    """Rewrites a performance criterion as a learner-facing 'I can ...' statement."""
    t = text.strip().rstrip(".")
    lvl, verb, _ = bloom_of(t)
    if verb and t.lower().startswith(verb):
        return "I can " + t[0].lower() + t[1:] + "."
    return "I can show that " + t[0].lower() + t[1:] + "."


class OutcomeService:
    def __init__(self, app, curriculum, mastery):
        self.app, self.db, self.cur, self.mastery = app, app.db, curriculum, mastery
        self.llm = EduLLM(app)

    # ------------------------------------------------------------------ competency structure helpers
    def _competency(self, course_id: str, ref: str) -> dict:
        r = self.db.one("SELECT * FROM edu_competencies WHERE course_id=? AND (id=? OR lower(code)=lower(?))", [course_id, ref, ref])
        if not r:
            raise NotFound(f"competency '{ref}' not found in this course")
        r["elements"] = jloads(r["elements"], [])
        return r

    @staticmethod
    def _criteria(comp: dict) -> list[dict]:
        return [{**cr, "element": el["code"], "element_title": el.get("title", "")} for el in comp["elements"] for cr in el["criteria"]]

    def _can_assess(self, p: Principal, course_id: str):
        self.cur._staff(p)
        if p.role == "trainer" and not self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=? AND role='trainer'", [course_id, p.user_id]):
            raise Forbidden("you do not teach this course")

    # ------------------------------------------------------------------ EDU004
    def record_evidence(self, p: Principal, course_id: str, *, user_id: str, competency: str, criterion_code: str, outcome: str, evidence_type: str = "assessment", note: str = "") -> dict:
        self._can_assess(p, course_id)
        if outcome not in ("competent", "not_yet"):
            raise ValidationError("outcome must be 'competent' or 'not_yet'")
        if evidence_type not in EVIDENCE_TYPES:
            raise ValidationError("evidence_type must be one of " + ", ".join(EVIDENCE_TYPES))
        if not self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=? AND role='learner'", [course_id, user_id]):
            raise NotFound("learner is not enrolled in this course")
        comp = self._competency(course_id, competency)
        crit = next((c for c in self._criteria(comp) if c["code"].lower() == criterion_code.lower()), None)
        if not crit:
            raise NotFound(f"criterion '{criterion_code}' not found in competency {comp['code']}")
        eid = new_id("evd")
        self.db.insert("edu_evidence", {"id": eid, "tenant_id": p.tenant_id, "user_id": user_id, "competency_id": comp["id"], "element_code": crit["element"], "criterion_code": crit["code"],
                                        "evidence_type": evidence_type, "outcome": outcome, "note": note[:1000], "assessor": p.user_id, "created_at": now()})
        self.app.audit.record("edu.competency.evidence", actor=p.user_id, tenant_id=p.tenant_id, target=user_id, detail={"competency": comp["code"], "criterion": crit["code"], "outcome": outcome})
        return {"evidence_id": eid, "status": self._status_for(comp, user_id)}

    def _status_for(self, comp: dict, user_id: str) -> dict:
        crits = self._criteria(comp)
        rows = self.db.query("SELECT * FROM edu_evidence WHERE user_id=? AND competency_id=? ORDER BY created_at", [user_id, comp["id"]])
        latest: dict[str, dict] = {}
        types_competent: set[str] = set()
        for r in rows:
            latest[r["criterion_code"]] = r
        for c in crits:
            r = latest.get(c["code"])
            if r and r["outcome"] == "competent":          # a criterion currently achieved contributes every type of competent evidence recorded for it
                types_competent |= {x["evidence_type"] for x in rows if x["criterion_code"] == c["code"] and x["outcome"] == "competent"}
        achieved = [c["code"] for c in crits if latest.get(c["code"]) and latest[c["code"]]["outcome"] == "competent"]
        not_yet = [c["code"] for c in crits if latest.get(c["code"]) and latest[c["code"]]["outcome"] == "not_yet"]
        missing = [c["code"] for c in crits if c["code"] not in latest]
        need_types = int(self.app.config.get("edu.competency.min_evidence_types", comp["tenant_id"], 2))
        all_done = len(achieved) == len(crits) and crits
        if all_done and len(types_competent) >= need_types:
            status = "competent"
        elif all_done:
            status = "criteria_met_more_evidence_types_needed"
        elif rows:
            status = "in_progress"
        else:
            status = "not_started"
        return {"competency": comp["code"], "title": comp["title"], "status": status, "criteria_total": len(crits), "achieved": achieved, "not_yet_competent": not_yet, "not_assessed": missing,
                "evidence_types": sorted(types_competent), "evidence_types_needed": max(0, need_types - len(types_competent)) if all_done else need_types,
                "percent": round(100 * len(achieved) / len(crits), 1) if crits else 0.0}

    def status(self, p: Principal, course_id: str, user_id: str | None = None) -> dict:
        uid = self.mastery.target_user(p, course_id, user_id)
        comps = self.cur.competencies(course_id)
        out = [self._status_for({**c, "tenant_id": p.tenant_id}, uid) for c in comps]
        done = sum(1 for s in out if s["status"] == "competent")
        return {"user_id": uid, "course_id": course_id, "competencies": out, "competent": done, "total": len(out), "overall_percent": round(100 * done / len(out), 1) if out else 0.0}

    def guidance(self, p: Principal, course_id: str, competency: str, *, user_id: str | None = None, suggest_tasks: bool = False, language: str | None = None) -> dict:
        """Learner-facing 'what do I still need to show' view, with can-do statements and (optionally) model-suggested evidence tasks tied to specific criteria."""
        uid = self.mastery.target_user(p, course_id, user_id)
        comp = {**self._competency(course_id, competency), "tenant_id": p.tenant_id}
        st = self._status_for(comp, uid)
        crits = {c["code"]: c for c in self._criteria(comp)}
        todo = [{"criterion": code, "element": crits[code]["element"], "can_do": can_do(crits[code]["text"]), "state": "needs re-assessment" if code in st["not_yet_competent"] else "not yet assessed"}
                for code in st["not_yet_competent"] + st["not_assessed"]]
        types_missing = [t for t in ("written", "practical", "observation") if t not in st["evidence_types"]][: max(1, st["evidence_types_needed"])] if st["status"] != "competent" else []
        out = {"competency": comp["code"], "title": comp["title"], "status": st["status"], "progress_percent": st["percent"], "still_to_show": todo, "suggested_evidence_types": types_missing,
               "achieved": [{"criterion": c, "can_do": can_do(crits[c]["text"])} for c in st["achieved"]], "tasks": []}
        if suggest_tasks and todo:
            focus = todo[:3]
            ins = ("Suggest one practical evidence-gathering task for EACH of these unmet performance criteria, achievable by a learner at a business college. State what success looks like in observable terms.\n"
                   + "\n".join(f"- {t['criterion']}: {crits[t['criterion']]['text']}" for t in focus))
            res = self.llm.structured(p, "competency_tasks", ins, TASK_SCHEMA, temperature=0.4, max_tokens=1200, language=language, validators=[
                lambda d: [f"unknown criterion_code {t['criterion_code']}" for t in d["tasks"] if t["criterion_code"] not in {f['criterion'] for f in focus}] +
                          [f"evidence_type {t['evidence_type']} invalid" for t in d["tasks"] if t["evidence_type"] not in EVIDENCE_TYPES]])
            out["tasks"] = res.data["tasks"]
            out["model"] = res.model
        return out

    # ------------------------------------------------------------------ EDU028
    def gap_analysis(self, p: Principal, course_id: str, *, user_id: str | None = None) -> dict:
        uid = self.mastery.target_user(p, course_id, user_id)
        comps = [{**c, "tenant_id": p.tenant_id} for c in self.cur.competencies(course_id)]
        if not comps:
            raise ValidationError("this course has no competencies defined")
        concepts = {c["id"]: c for c in self.cur.concepts(course_id)}
        mast = {r["concept_id"]: r["p_known"] for r in self.db.query("SELECT concept_id,p_known FROM edu_mastery WHERE user_id=? AND course_id=?", [uid, course_id])}
        gaps = []
        for comp in comps:
            st = self._status_for(comp, uid)
            crits = self._criteria(comp)
            inferred = None
            related = []
            if concepts and crits:
                names = list(concepts)
                sims = tfidf_cosine([concepts[i]["name"] + " " + (concepts[i]["description"] or "") for i in names], " ".join(c["text"] for c in crits) + " " + comp["title"])
                top = [(s, i) for s, i in sorted(zip(sims, names), reverse=True) if s > 0.08][:4]
                related = [{"concept": concepts[i]["name"], "p_known": round(mast[i], 3) if i in mast else None, "similarity": s} for s, i in top]
                known = [mast[i] for s, i in top if i in mast]
                inferred = round(sum(known) / len(known), 3) if known else None
            missing_n = len(st["not_yet_competent"]) + len(st["not_assessed"])
            priority = (2.0 if comp["required"] else 1.0) * (missing_n / max(1, len(crits)) + (0.3 if st["status"] == "criteria_met_more_evidence_types_needed" else 0))
            gap = {"competency": comp["code"], "title": comp["title"], "required": bool(comp["required"]), "status": st["status"], "percent": st["percent"], "missing_criteria": st["not_yet_competent"] + st["not_assessed"],
                   "re_assessment_needed": st["not_yet_competent"], "inferred_readiness": inferred, "related_concepts": related, "priority": round(priority, 3)}
            if st["status"] != "competent":
                if inferred is not None and inferred >= 0.7 and st["not_assessed"]:
                    gap["recommendation"] = "concept mastery looks strong: book an assessment for the unassessed criteria"
                elif inferred is not None and inferred < 0.5:
                    gap["recommendation"] = "strengthen underlying concepts first: " + ", ".join(r["concept"] for r in related if r["p_known"] is not None and r["p_known"] < 0.5) or "practise related concepts"
                elif st["not_yet_competent"]:
                    gap["recommendation"] = "prepare for re-assessment of: " + ", ".join(st["not_yet_competent"])
                else:
                    gap["recommendation"] = "gather evidence for the unassessed criteria with your trainer"
            gaps.append(gap)
        gaps.sort(key=lambda g: -g["priority"])
        open_gaps = [g for g in gaps if g["status"] != "competent"]
        return {"user_id": uid, "course_id": course_id, "competent": len(gaps) - len(open_gaps), "total": len(gaps), "required_open": sum(1 for g in open_gaps if g["required"]), "gaps": gaps,
                "ready_for_certification": not any(g["required"] for g in open_gaps), "note": "formal status is based on assessor-recorded evidence; 'inferred_readiness' is advisory only"}

    def cohort_gaps(self, p: Principal, course_id: str) -> dict:
        self._can_assess(p, course_id)
        learners = self.db.query("SELECT e.user_id, u.display_name FROM edu_enrolments e JOIN users u ON u.id=e.user_id WHERE e.course_id=? AND e.role='learner'", [course_id])
        comps = [{**c, "tenant_id": p.tenant_id} for c in self.cur.competencies(course_id)]
        matrix, by_comp = [], defaultdict(Counter)
        for l in learners:
            row = {"user_id": l["user_id"], "name": l["display_name"], "status": {}}
            for c in comps:
                s = self._status_for(c, l["user_id"])["status"]
                row["status"][c["code"]] = s
                by_comp[c["code"]][s] += 1
            matrix.append(row)
        n = len(learners)
        return {"learners": n, "competencies": [{"code": c["code"], "title": c["title"], "counts": dict(by_comp[c["code"]]), "percent_competent": round(100 * by_comp[c["code"]]["competent"] / n, 1) if n else 0.0} for c in comps],
                "matrix": matrix}

    # ------------------------------------------------------------------ EDU027
    def map_outcomes(self, p: Principal, course_id: str, *, entries: list[dict] | None = None, include_bank: bool = True, use_model: bool = False, threshold: float = 0.12) -> dict:
        """entries: [{'id','type','text'}] (e.g. assessment questions, lesson activities).  Returns mapping, coverage matrix and alignment gaps."""
        self.cur._staff(p) if p.role == "student" else None
        self.cur.require_member(p, course_id)
        objs = self.cur.objectives(course_id)
        if not objs:
            raise ValidationError("this course has no learning objectives; recognise or import objectives first (EDU005)")
        items = [{"id": e["id"], "type": e.get("type", "entry"), "text": e["text"]} for e in (entries or []) if e.get("text")]
        if include_bank:
            for r in self.db.query("SELECT id, kind, stem FROM edu_items WHERE course_id=? AND status IN ('approved','draft')", [course_id]):
                items.append({"id": r["id"], "type": "item:" + r["kind"], "text": r["stem"]})
        if not items:
            raise ValidationError("nothing to map: supply entries or generate/import questions first")
        mapping, cover = [], defaultdict(lambda: {"items": [], "bloom_levels": Counter()})
        orphans = []
        for it in items:
            sims = tfidf_cosine([o["text"] for o in objs], it["text"])
            ranked = sorted(zip(sims, objs), key=lambda x: -x[0])
            cands = [(s, o) for s, o in ranked[:3] if s >= threshold]
            if not cands:
                orphans.append({"id": it["id"], "type": it["type"], "text": it["text"][:140], "best_similarity": ranked[0][0] if ranked else 0})
                continue
            chosen, method = cands[0], "lexical"
            if use_model and len(cands) > 1 and cands[0][0] - cands[1][0] < 0.05:
                try:
                    res = self.llm.structured(p, "outcome_pick", "Which learning objective does this assessment/activity primarily address?\nItem: " + it["text"] + "\nObjectives:\n" + "\n".join(f"{o['id']}: {o['text']}" for _, o in cands),
                                              PICK_SCHEMA, temperature=0.0, max_tokens=150, validators=[lambda d: [] if d["objective_id"] in {o["id"] for _, o in cands} else ["objective_id must be one of the candidates"]])
                    chosen = next(c for c in cands if c[1]["id"] == res.data["objective_id"])
                    method = "model_disambiguated"
                except Exception:
                    pass
            s, o = chosen
            ib, _, _ = bloom_of(it["text"])
            ob = o.get("bloom_level")
            align = "unknown"
            if ib and ob:
                d = BLOOM_RANK[ib] - BLOOM_RANK[ob]
                align = "aligned" if d == 0 else ("below_objective_level" if d < 0 else "above_objective_level")
            mapping.append({"id": it["id"], "type": it["type"], "objective_id": o["id"], "objective_code": o["code"], "similarity": s, "item_bloom": ib, "objective_bloom": ob, "level_alignment": align, "method": method})
            cover[o["id"]]["items"].append(it["id"])
            if ib:
                cover[o["id"]]["bloom_levels"][ib] += 1
        matrix, uncovered, shallow = [], [], []
        for o in objs:
            c = cover.get(o["id"])
            n = len(c["items"]) if c else 0
            levels = dict(c["bloom_levels"]) if c else {}
            matrix.append({"objective_id": o["id"], "code": o["code"], "text": o["text"], "bloom_level": o.get("bloom_level"), "items": n, "bloom_levels_covered": levels})
            if n == 0:
                uncovered.append({"objective_id": o["id"], "code": o["code"], "text": o["text"]})
            elif o.get("bloom_level") and levels and max(BLOOM_RANK[l] for l in levels) < BLOOM_RANK[o["bloom_level"]]:
                shallow.append({"objective_id": o["id"], "code": o["code"], "needs": o["bloom_level"], "assessed_up_to": max(levels, key=lambda l: BLOOM_RANK[l])})
        covered = len(objs) - len(uncovered)
        aligned = sum(1 for m in mapping if m["level_alignment"] == "aligned")
        return {"course_id": course_id, "objectives": len(objs), "items_mapped": len(mapping), "items_orphaned": len(orphans), "coverage": round(covered / len(objs), 3),
                "level_alignment_rate": round(aligned / len(mapping), 3) if mapping else 0.0, "matrix": matrix, "uncovered_objectives": uncovered, "assessed_below_required_level": shallow,
                "orphan_items": orphans, "mapping": mapping}
