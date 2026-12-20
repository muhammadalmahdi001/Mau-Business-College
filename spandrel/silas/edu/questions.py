"""EDU012 Practice Question Generator, EDU013 Multiple-Choice Question Generation, EDU014 Short Answer Question Generation,
EDU017 Answer Explanation Engine.

Generated items are *drafts*: they pass structural validators (one correct option, distinct options, no leak, marks add up), are de-duplicated against
the course bank, are tied to a concept/objective with a Bloom level, and become learner-visible only after a trainer approves them.  Once learners attempt an
item, classical item analysis (difficulty index, discrimination, distractor functioning) flags weak items.  Numeric items are always graded by ``calc``.
"""
from __future__ import annotations
import statistics
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import clamp, jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from . import calc
from .common import BLOOM_LEVELS, EduLLM, Grounder, bloom_of, fingerprint, jaccard, seeded, shingles, stems, tfidf_cosine

MCQ_SCHEMA = {"type": "object", "required": ["questions"], "properties": {"questions": {"type": "array", "items": {"type": "object", "required": ["stem", "options", "correct", "rationales"], "properties": {
    "stem": {"type": "string", "minLength": 12, "maxLength": 700}, "options": {"type": "array", "items": {"type": "string", "minLength": 1, "maxLength": 300}}, "correct": {"type": "integer", "minimum": 0, "maximum": 5},
    "rationales": {"type": "array", "items": {"type": "string"}}, "misconceptions": {"type": "array", "items": {"type": "string"}}, "concept": {"type": "string"}, "bloom_level": {"type": "string"},
    "source_marker": {"type": "integer"}}}}}}
SHORT_SCHEMA = {"type": "object", "required": ["questions"], "properties": {"questions": {"type": "array", "items": {"type": "object", "required": ["stem", "model_answer", "marking_points"], "properties": {
    "stem": {"type": "string", "minLength": 12, "maxLength": 700}, "model_answer": {"type": "string", "minLength": 10, "maxLength": 1200}, "marking_points": {"type": "array", "items": {"type": "object",
    "required": ["point", "marks"], "properties": {"point": {"type": "string", "minLength": 3}, "marks": {"type": "number", "minimum": 0.5, "maximum": 10}, "alternatives": {"type": "array", "items": {"type": "string"}}}}},
    "concept": {"type": "string"}, "bloom_level": {"type": "string"}, "source_marker": {"type": "integer"}}}}}}
CALC_SCHEMA = {"type": "object", "required": ["questions"], "properties": {"questions": {"type": "array", "items": {"type": "object", "required": ["stem", "solver"], "properties": {
    "stem": {"type": "string", "minLength": 20}, "solver": {"type": "object", "required": ["problem_type", "params"], "properties": {"problem_type": {"type": "string"}, "params": {"type": "object"}}},
    "concept": {"type": "string"}, "bloom_level": {"type": "string"}}}}}}
GRADE_SCHEMA = {"type": "object", "required": ["awarded"], "properties": {"awarded": {"type": "array", "items": {"type": "object", "required": ["point", "earned"], "properties": {
    "point": {"type": "string"}, "earned": {"type": "boolean"}, "evidence": {"type": "string"}}}}, "misconception": {"type": "string"}, "feedback": {"type": "string", "maxLength": 500}}}
EXPLAIN_ANSWER_SCHEMA = {"type": "object", "required": ["verdict", "explanation"], "properties": {"verdict": {"type": "string", "enum": ["correct", "partially_correct", "incorrect"]},
    "explanation": {"type": "string", "minLength": 20, "maxLength": 2500}, "why_correct": {"type": "string"}, "error_diagnosis": {"type": "string"}, "next_step": {"type": "string"}}}

BAD_OPTIONS = ("all of the above", "none of the above", "both a and b", "a and b", "all the above", "none of these")


def validate_mcq(q: dict, *, min_opts: int = 3, max_opts: int = 5) -> list[str]:
    issues = []
    opts = [str(o).strip() for o in q.get("options", [])]
    if not (min_opts <= len(opts) <= max_opts):
        issues.append(f"needs {min_opts}-{max_opts} options")
        return issues
    if len({o.lower() for o in opts}) != len(opts):
        issues.append("options must be distinct")
    c = q.get("correct")
    if not isinstance(c, int) or not 0 <= c < len(opts):
        issues.append("`correct` must index an option")
        return issues
    if len(q.get("rationales", [])) != len(opts):
        issues.append("provide one rationale per option")
    if any(o.lower() in BAD_OPTIONS for o in opts):
        issues.append("avoid 'all/none of the above' options")
    stem = q.get("stem", "").lower()
    if any(len(o) > 12 and o.lower() in stem for o in opts):
        issues.append("an option is repeated verbatim in the stem")
    lens = [len(o) for o in opts]
    others = [l for i, l in enumerate(lens) if i != c]
    if others and lens[c] > 1.8 * statistics.mean(others) and lens[c] > 40:
        issues.append("correct option is much longer than the distractors (test-wise cue)")
    if "not" in stem.split() and "NOT" not in q.get("stem", ""):
        issues.append("negative stems must emphasise NOT in capitals")
    return issues


def validate_short(q: dict) -> list[str]:
    issues = []
    mp = q.get("marking_points", [])
    if not mp:
        issues.append("marking points required")
    total = sum(float(m.get("marks", 0)) for m in mp)
    if total <= 0 or total > 20:
        issues.append("total marks must be between 0.5 and 20")
    ans = q.get("model_answer", "").lower()
    ms = set(stems(ans))
    for m in mp:
        pt = set(stems(m.get("point", "")))
        if pt and len(pt & ms) / len(pt) < 0.3:
            issues.append(f"marking point not supported by the model answer: '{m['point'][:40]}'")
            break
    return issues


class QuestionService:
    def __init__(self, app, curriculum, mastery):
        self.app, self.db, self.cur, self.mastery = app, app.db, curriculum, mastery
        self.llm, self.grounder = EduLLM(app), Grounder(app)

    # ------------------------------------------------------------------ authoring helpers
    def _trainer(self, p: Principal, course_id: str):
        self.cur._staff(p)
        c = self.cur.course(p, course_id)
        if p.role == "trainer" and not self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=? AND role='trainer'", [course_id, p.user_id]):
            raise Forbidden("you do not teach this course")
        return c

    def _scope(self, course_id: str, unit_id: str | None, concept: str | None) -> tuple[dict | None, dict | None, list[dict]]:
        unit = self.db.one("SELECT * FROM edu_units WHERE id=? AND course_id=?", [unit_id, course_id]) if unit_id else None
        if unit_id and not unit:
            raise NotFound("unit not found in this course")
        cpt = self.db.one("SELECT * FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept]) if concept else None
        if concept and not cpt:
            raise NotFound("concept not found in this course")
        objs = self.cur.objectives(course_id, unit["id"] if unit else (cpt["unit_id"] if cpt and cpt["unit_id"] else None))
        return unit, cpt, objs

    @staticmethod
    def _fp(kind: str, stem: str, payload: dict) -> str:
        """Calculation items that differ only in their numbers are different items, so they are keyed by their solver spec."""
        if kind == "calc":
            import hashlib
            return "calc:" + hashlib.sha256(jdumps(payload.get("solver", {})).encode()).hexdigest()[:20]
        return fingerprint(stem)

    def _dupes(self, tenant_id: str, course_id: str, stem: str, *, kind: str = "mcq", payload: dict | None = None) -> dict | None:
        fp = self._fp(kind, stem, payload or {})
        hit = self.db.one("SELECT id FROM edu_items WHERE tenant_id=? AND course_id=? AND fingerprint=?", [tenant_id, course_id, fp])
        if hit:
            return {"item_id": hit["id"], "reason": "identical wording fingerprint"}
        if kind == "calc":
            return None
        sh = shingles(stem)
        for r in self.db.query("SELECT id, stem FROM edu_items WHERE tenant_id=? AND course_id=? AND kind<>'calc' ORDER BY created_at DESC LIMIT 400", [tenant_id, course_id]):
            if jaccard(sh, shingles(r["stem"])) >= 0.6:
                return {"item_id": r["id"], "reason": "near-duplicate stem"}
        return None

    # ------------------------------------------------------------------ generation
    def generate(self, p: Principal, course_id: str, *, kind: str = "mcq", count: int = 5, unit_id: str | None = None, concept: str | None = None, bloom_level: str | None = None,
                 difficulty: str = "medium", document_ids: list[str] | None = None, language: str | None = None, save: bool = True) -> dict:
        if kind not in ("mcq", "short", "calc", "mixed"):
            raise ValidationError("kind must be mcq|short|calc|mixed")
        if not 1 <= count <= 15:
            raise ValidationError("count must be between 1 and 15")
        if bloom_level and bloom_level not in BLOOM_LEVELS:
            raise ValidationError("bloom_level must be one of " + ", ".join(BLOOM_LEVELS))
        c = self._trainer(p, course_id) if save else self.cur.require_member(p, course_id)
        unit, cpt, objs = self._scope(course_id, unit_id, concept)
        topic = (cpt["name"] if cpt else unit["title"] if unit else c["title"])
        g = self.grounder.retrieve(p, topic + " " + " ".join(o["text"] for o in objs[:3]), course_id=course_id, document_ids=document_ids, top_k=6, budget_tokens=2200)
        if not g.grounded and not objs:
            raise ValidationError("no course material or learning objectives found for this scope; link documents to the course or add objectives first")
        kinds = {"mixed": ["mcq", "short", "calc"]}.get(kind, [kind])
        per = [count // len(kinds) + (1 if i < count % len(kinds) else 0) for i in range(len(kinds))]
        ctx = ""
        if g.grounded:
            ctx += "SOURCE passages (questions must be answerable from these; give `source_marker`):\n" + "\n".join(f"[{x.marker}] {x.text[:1000]}" for x in g.passages) + "\n\n"
        if objs:
            ctx += "Learning objectives:\n" + "\n".join(f"- {o['text']}" for o in objs[:8]) + "\n\n"
        made, rejected, tokens = [], [], 0
        for k, n in zip(kinds, per):
            if n == 0:
                continue
            res_items = self._gen_kind(p, k, n, topic, ctx, c, bloom_level, difficulty, language, g)
            tokens += res_items["tokens"]
            for it in res_items["items"]:
                dup = self._dupes(p.tenant_id, course_id, it["stem"], kind=it["kind"], payload=it["payload"])
                in_batch = any((self._fp(m["kind"], m["stem"], m["payload"]) == self._fp(it["kind"], it["stem"], it["payload"])) or (it["kind"] != "calc" and m["kind"] != "calc" and jaccard(shingles(it["stem"]), shingles(m["stem"])) >= 0.6) for m in made)
                if dup or in_batch:
                    rejected.append({"stem": it["stem"][:100], "reason": dup["reason"] if dup else "duplicate within this batch"})
                    continue
                lvl, _, conf = bloom_of(it["stem"])
                it["bloom_level"] = it.get("bloom_level") if it.get("bloom_level") in BLOOM_LEVELS else (bloom_level or (lvl if conf >= 0.7 else None) or "understand")
                it["concept_id"] = (cpt["id"] if cpt else self._match_concept(course_id, it.get("concept") or it["stem"]))
                it["unit_id"] = unit["id"] if unit else (cpt["unit_id"] if cpt else None)
                if not it["unit_id"] and it["concept_id"]:
                    it["unit_id"] = (self.db.one("SELECT unit_id FROM edu_concepts WHERE id=?", [it["concept_id"]]) or {}).get("unit_id")
                it["objective_ids"] = self._match_objectives(objs, it["stem"])
                it["difficulty"] = {"easy": 0.3, "medium": 0.5, "hard": 0.7}.get(difficulty, 0.5)
                made.append(it)
            rejected += res_items["rejected"]
        if save:
            for it in made:
                it["id"] = self._save(p, course_id, it, g)
                it["status"] = "draft"
        return {"course_id": course_id, "scope": topic, "generated": len(made), "items": [self._public(it, staff=True) for it in made], "rejected": rejected, "grounding": g.to_dict(), "tokens": tokens, "saved_as_draft": save}

    def _gen_kind(self, p, k, n, topic, ctx, course, bloom_level, difficulty, language, g) -> dict:
        lvl = f"Target Bloom level: {bloom_level}. " if bloom_level else "Mix Bloom levels (remember..analyze). "
        base = f"Write {n} {difficulty}-difficulty assessment items on '{topic}' for {course['title']}. {lvl}Items must test one idea each, be unambiguous, and not be answerable by guessing from wording. "
        if k == "mcq":
            ins = base + "Multiple-choice: 4 options, exactly one correct, plausible distractors based on real misconceptions (name them in `misconceptions`), and a one-sentence rationale for EVERY option (why right/why wrong). Do not use 'all/none of the above'."
            schema, vals = MCQ_SCHEMA, [lambda d: [f"q{i}: {x}" for i, q in enumerate(d["questions"]) for x in validate_mcq(q)]]
        elif k == "short":
            ins = base + "Short-answer: each with a model answer (2-4 sentences) and marking points whose marks sum to the question total (1-6 marks), each point supported by the model answer."
            schema, vals = SHORT_SCHEMA, [lambda d: [f"q{i}: {x}" for i, q in enumerate(d["questions"]) for x in validate_short(q)]]
        else:
            ins = base + "Numerical problems with a business context and ALL data needed in the stem. Provide `solver` {problem_type, params} so the platform computes the answer; allowed types: " + ", ".join(sorted(calc.SOLVERS)) + "."
            schema, vals = CALC_SCHEMA, [lambda d: [f"q{i}: solver failed ({e})" for i, q in enumerate(d["questions"]) for e in self._solver_errors(q)]]
        res = self.llm.structured(p, f"items_{k}", ins, schema, context=ctx, temperature=0.5, max_tokens=2600, validators=vals, language=language, soft=True, classification=g.classification)
        items, rejected = [], []
        qs = res.data.get("questions", []) if isinstance(res.data, dict) else []
        qs = [q for q in qs if isinstance(q, dict)] if isinstance(qs, list) else []   # a malformed model item is dropped, never a server error
        for q in qs[: n + 2]:
            if k == "mcq":
                issues = validate_mcq(q)
                if issues:
                    rejected.append({"stem": q.get("stem", "")[:100], "reason": "; ".join(issues)}); continue
                order = list(range(len(q["options"])))
                seeded("mcq", q["stem"]).shuffle(order)
                payload = {"options": [q["options"][i] for i in order], "correct": order.index(q["correct"]), "rationales": [q["rationales"][i] for i in order], "misconceptions": q.get("misconceptions", [])}
            elif k == "short":
                issues = validate_short(q)
                if issues:
                    rejected.append({"stem": q.get("stem", "")[:100], "reason": "; ".join(issues)}); continue
                payload = {"model_answer": q["model_answer"], "marking_points": q["marking_points"], "max_marks": round(sum(float(m["marks"]) for m in q["marking_points"]), 2)}
            else:
                errs = self._solver_errors(q)
                if errs:
                    rejected.append({"stem": q.get("stem", "")[:100], "reason": "solver: " + errs[0]}); continue
                s = calc.solve(q["solver"]["problem_type"], q["solver"]["params"])
                payload = {"solver": q["solver"], "answer": s["answer"], "unit": s["unit"], "steps": s["steps"], "tolerance": 0.005}
            if g.grounded and q.get("source_marker") is not None and not any(x.marker == q["source_marker"] for x in g.passages):
                rejected.append({"stem": q["stem"][:100], "reason": "cites a source marker that was not provided"}); continue
            items.append({"kind": k, "stem": q["stem"].strip(), "payload": payload, "concept": q.get("concept"), "bloom_level": q.get("bloom_level"), "source_marker": q.get("source_marker")})
        return {"items": items[:n], "rejected": rejected, "tokens": res.tokens_in + res.tokens_out}

    @staticmethod
    def _solver_errors(q: dict) -> list[str]:
        try:
            calc.solve(q["solver"]["problem_type"], q["solver"]["params"])
            return []
        except Exception as exc:
            return [getattr(exc, "message", str(exc))]

    def _match_concept(self, course_id: str, text: str) -> str | None:
        cs = self.cur.concepts(course_id)
        if not cs:
            return None
        sims = tfidf_cosine([c["name"] + " " + (c["description"] or "") for c in cs], text)
        i = max(range(len(cs)), key=lambda j: sims[j])
        return cs[i]["id"] if sims[i] > 0.1 else None

    @staticmethod
    def _match_objectives(objs: list[dict], stem: str) -> list[str]:
        if not objs:
            return []
        sims = tfidf_cosine([o["text"] for o in objs], stem)
        ranked = sorted(zip(sims, objs), key=lambda x: -x[0])
        return [o["id"] for s, o in ranked[:2] if s > 0.12]

    def _save(self, p: Principal, course_id: str, it: dict, g) -> str:
        iid = new_id("itm")
        prov = {"model_generated": True, "sources": [s.get("document_id") or s.get("title") for s in g.sources][:6], "source_marker": it.get("source_marker"), "generated_by": p.user_id}
        self.db.insert("edu_items", {"id": iid, "tenant_id": p.tenant_id, "course_id": course_id, "unit_id": it.get("unit_id"), "concept_id": it.get("concept_id"), "objective_ids": jdumps(it.get("objective_ids", [])),
                                     "kind": it["kind"], "stem": it["stem"], "payload": jdumps(it["payload"]), "difficulty": it["difficulty"], "bloom_level": it["bloom_level"], "status": "draft",
                                     "fingerprint": self._fp(it["kind"], it["stem"], it["payload"]), "provenance": jdumps(prov), "created_by": p.user_id, "created_at": now()})
        return iid

    def add_item(self, p: Principal, course_id: str, *, kind: str, stem: str, payload: dict, concept: str | None = None, unit_id: str | None = None, difficulty: float = 0.5, bloom_level: str | None = None,
                 approve: bool = False) -> dict:
        """Trainer-authored item with the same validators as generated ones."""
        self._trainer(p, course_id)
        if kind == "mcq":
            issues = validate_mcq({"stem": stem, **payload})
        elif kind == "short":
            issues = validate_short({"stem": stem, **payload})
        elif kind == "calc":
            issues = self._solver_errors({"solver": payload.get("solver", {})})
            if not issues:
                s = calc.solve(payload["solver"]["problem_type"], payload["solver"]["params"])
                payload = {**payload, "answer": s["answer"], "unit": s["unit"], "steps": s["steps"], "tolerance": payload.get("tolerance", 0.005)}
        else:
            raise ValidationError("kind must be mcq|short|calc")
        if issues:
            raise ValidationError("item failed validation", detail={"issues": issues})
        if self._dupes(p.tenant_id, course_id, stem, kind=kind, payload=payload):
            raise Conflict("a very similar item already exists in this course")
        cid = self._match_concept(course_id, concept or stem) if not concept else (self.db.one("SELECT id FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept]) or {}).get("id")
        lvl = bloom_level or bloom_of(stem)[0] or "understand"
        iid = new_id("itm")
        self.db.insert("edu_items", {"id": iid, "tenant_id": p.tenant_id, "course_id": course_id, "unit_id": unit_id, "concept_id": cid, "objective_ids": "[]", "kind": kind, "stem": stem, "payload": jdumps(payload),
                                     "difficulty": difficulty, "bloom_level": lvl, "status": "approved" if approve else "draft", "fingerprint": self._fp(kind, stem, payload), "provenance": jdumps({"authored_by": p.user_id}),
                                     "created_by": p.user_id, "created_at": now()})
        return self.get_item(p, iid)

    # ------------------------------------------------------------------ reads
    def _row(self, p: Principal, iid: str) -> dict:
        r = self.db.one("SELECT * FROM edu_items WHERE id=? AND tenant_id=?", [iid, p.tenant_id])
        if not r:
            raise NotFound("item not found")
        r["payload"], r["objective_ids"], r["provenance"] = jloads(r["payload"], {}), jloads(r["objective_ids"], []), jloads(r["provenance"], {})
        return r

    @staticmethod
    def _public(it: dict, *, staff: bool) -> dict:
        pl = it["payload"]
        base = {k: it.get(k) for k in ("id", "kind", "stem", "bloom_level", "difficulty", "concept_id", "unit_id", "status")}
        if it["kind"] == "mcq":
            base["options"] = pl["options"]
            if staff:
                base.update({"correct": pl["correct"], "rationales": pl["rationales"], "misconceptions": pl.get("misconceptions", [])})
        elif it["kind"] == "short":
            base["max_marks"] = pl.get("max_marks")
            if staff:
                base.update({"model_answer": pl["model_answer"], "marking_points": pl["marking_points"]})
        else:
            base["unit"] = pl.get("unit")
            if staff:
                base.update({"answer": pl.get("answer"), "steps": pl.get("steps"), "solver": pl.get("solver")})
        return base

    def get_item(self, p: Principal, iid: str) -> dict:
        r = self._row(p, iid)
        staff = p.role != "student"
        if not staff:
            self.cur.require_member(p, r["course_id"])
            if r["status"] != "approved":
                raise NotFound("item not found")
        return self._public(r, staff=staff)

    def list_items(self, p: Principal, course_id: str, *, status: str | None = None, kind: str | None = None, concept_id: str | None = None, limit: int = 100) -> list[dict]:
        self.cur.require_member(p, course_id)
        sql, prm = "SELECT * FROM edu_items WHERE tenant_id=? AND course_id=?", [p.tenant_id, course_id]
        if p.role == "student":
            status = "approved"
        for col, v in (("status", status), ("kind", kind), ("concept_id", concept_id)):
            if v:
                sql, prm = sql + f" AND {col}=?", prm + [v]
        rows = self.db.query(sql + " ORDER BY created_at DESC LIMIT ?", prm + [limit])
        for r in rows:
            r["payload"], r["objective_ids"], r["provenance"] = jloads(r["payload"], {}), jloads(r["objective_ids"], []), jloads(r["provenance"], {})
        return [self._public(r, staff=p.role != "student") for r in rows]

    def set_status(self, p: Principal, iid: str, status: str) -> dict:
        if status not in ("draft", "approved", "retired"):
            raise ValidationError("status must be draft|approved|retired")
        r = self._row(p, iid)
        self._trainer(p, r["course_id"])
        if status == "approved" and r["provenance"].get("generated_by") == p.user_id and p.role == "trainer" and self.app.config.get("edu.items.require_second_reviewer", p.tenant_id, False):
            raise Forbidden("generated items need a second reviewer")
        self.db.update("edu_items", {"status": status}, "id=?", [iid])
        self.app.audit.record("edu.item.status", actor=p.user_id, tenant_id=p.tenant_id, target=iid, detail={"status": status})
        return self.get_item(p, iid)

    # ------------------------------------------------------------------ EDU012 practice sets
    def practice_set(self, p: Principal, course_id: str, *, count: int = 5, concept: str | None = None, unit_id: str | None = None, strategy: str = "adaptive", kinds: list[str] | None = None) -> dict:
        """Selects approved items near the learner's zone of proximal development; never repeats an item answered correctly in the last 7 days."""
        self.cur.require_member(p, course_id)
        rows = self.db.query("SELECT * FROM edu_items WHERE tenant_id=? AND course_id=? AND status='approved'", [p.tenant_id, course_id])
        if kinds:
            rows = [r for r in rows if r["kind"] in kinds]
        if concept:
            cpt = self.db.one("SELECT id FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept])
            if not cpt:
                raise NotFound("concept not found")
            rows = [r for r in rows if r["concept_id"] == cpt["id"]]
        if unit_id:
            rows = [r for r in rows if r["unit_id"] == unit_id]
        recent = {r["item_id"] for r in self.db.query("SELECT item_id FROM edu_attempts WHERE user_id=? AND item_id IS NOT NULL AND correct>=0.8 AND created_at>?", [p.user_id, now() - 7 * 86400])}
        rows = [r for r in rows if r["id"] not in recent]
        if not rows:
            return {"items": [], "note": "no approved items available; ask your trainer to publish practice questions or generate some as a trainer"}
        mast = {r["concept_id"]: r for r in self.db.query("SELECT * FROM edu_mastery WHERE user_id=? AND course_id=?", [p.user_id, course_id])}
        t = now()

        def score(r) -> float:
            m = mast.get(r["concept_id"])
            pk = m["p_known"] if m else 0.25
            if strategy == "random":
                return seeded(p.user_id, r["id"], int(t // 3600)).random()
            s = 1 - abs(r["difficulty"] - clamp(pk + 0.1, 0.15, 0.85))   # slightly above current ability: productive struggle
            if m and m["due_at"] and m["due_at"] <= t:
                s += 0.35                                          # due for spaced review
            if not m:
                s += 0.1
            return s
        chosen, seen_concepts = [], Counter()
        for r in sorted(rows, key=lambda r: -score(r)):
            if seen_concepts[r["concept_id"]] >= max(2, count // 2) and len(rows) > count:
                continue
            chosen.append(r); seen_concepts[r["concept_id"]] += 1
            if len(chosen) >= count:
                break
        for r in chosen:
            r["payload"] = jloads(r["payload"], {})
        return {"strategy": strategy, "items": [self._public(r, staff=False) for r in chosen], "count": len(chosen)}

    # ------------------------------------------------------------------ answering + grading
    def answer(self, p: Principal, iid: str, *, choice: int | None = None, response: str | None = None, time_s: float | None = None, hints_used: int = 0) -> dict:
        r = self._row(p, iid)
        self.cur.require_member(p, r["course_id"])
        if r["status"] != "approved" and p.role == "student":
            raise NotFound("item not found")
        pl = r["payload"]
        misc, details = None, {}
        if r["kind"] == "mcq":
            if choice is None or not 0 <= int(choice) < len(pl["options"]):
                raise ValidationError("choice must be the index of an option")
            score = 1.0 if int(choice) == pl["correct"] else 0.0
            if not score:
                ms = pl.get("misconceptions") or []
                misc = ms[0] if len(ms) == 1 else None
            details = {"correct": bool(score), "your_choice": int(choice), "rationale": pl["rationales"][int(choice)], "correct_option": pl["correct"]}
        elif r["kind"] == "calc":
            got = calc.extract_final_number(response or "")
            v = calc.compare_numeric(pl["answer"], got, rel_tol=pl.get("tolerance", 0.005))
            score, misc = (1.0 if v.correct else 0.0), (v.note or None)
            details = {"correct": v.correct, "your_answer": got, "note": v.note or None}
        else:
            if not response or not response.strip():
                raise ValidationError("response required")
            score, details, misc = self._grade_short(p, r, response)
        out = self.mastery.record(p, course_id=r["course_id"], item_id=iid, correct=score, kind="item", response=response, choice=str(choice) if choice is not None else None, time_s=time_s, hints_used=hints_used,
                                  misconception=misc)
        return {"item_id": iid, "score": round(score, 3), **details, "mastery": out.get("mastery"), "next_review_in_days": (out.get("mastery") or {}).get("next_review_in_days")}

    def _grade_short(self, p: Principal, r: dict, response: str) -> tuple[float, dict, str | None]:
        pl = r["payload"]
        mps = pl["marking_points"]
        rs = set(stems(response))
        lexical = {}
        for m in mps:
            for variant in [m["point"], *(m.get("alternatives") or [])]:
                pts = set(stems(variant))
                if pts and len(pts & rs) / len(pts) >= 0.75:
                    lexical[m["point"]] = True
        res = self.llm.structured(p, "grade_short", f"Question: {r['stem']}\nModel answer: {pl['model_answer']}\nMarking points: {jdumps([m['point'] for m in mps])}\n\nLearner answer:\n{response}\n\n"
                                  "For EACH marking point decide if the learner's answer earns it (accept correct paraphrases; do not reward unrelated text). Quote the learner's supporting words in `evidence` when earned.",
                                  GRADE_SCHEMA, temperature=0.0, max_tokens=700, soft=True)
        earned: dict[str, bool] = {}
        if isinstance(res.data, dict):
            for a in res.data.get("awarded", []):
                ev = (a.get("evidence") or "").strip()
                ok = bool(a.get("earned")) and (not ev or ev.lower()[:60] in response.lower() or bool(set(stems(ev)) & rs))   # evidence must come from the learner's own text
                earned[a["point"]] = ok
        total = pl.get("max_marks") or sum(float(m["marks"]) for m in mps)
        got, rows = 0.0, []
        for m in mps:
            e = earned.get(m["point"], False) if earned else lexical.get(m["point"], False)
            if m["point"] in lexical and earned and not e:
                e = False                              # model disagreed with lexical match: keep model judgement (conservative)
            rows.append({"point": m["point"], "marks": m["marks"], "earned": e})
            got += float(m["marks"]) if e else 0.0
        fb = res.data.get("feedback") if isinstance(res.data, dict) else None
        return clamp(got / total, 0, 1), {"marks": round(got, 2), "out_of": total, "points": rows, "feedback": fb, "method": "model_with_evidence_check" if earned else "lexical_only"}, (res.data.get("misconception") if isinstance(res.data, dict) else None)

    # ------------------------------------------------------------------ EDU017 answer explanation
    def explain_answer(self, p: Principal, *, item_id: str | None = None, choice: int | None = None, response: str | None = None, question: str | None = None, language: str | None = None) -> dict:
        if item_id:
            r = self._row(p, item_id)
            self.cur.require_member(p, r["course_id"])
            pl = r["payload"]
            if r["kind"] == "mcq":
                if choice is None or not 0 <= int(choice) < len(pl["options"]):
                    raise ValidationError("choice must be the index of an option")
                ok = int(choice) == pl["correct"]
                return {"item_id": item_id, "verdict": "correct" if ok else "incorrect", "explanation": pl["rationales"][pl["correct"]], "your_option": {"text": pl["options"][int(choice)], "why": pl["rationales"][int(choice)]},
                        "correct_option": {"index": pl["correct"], "text": pl["options"][pl["correct"]]}, "other_options": [{"text": o, "why": pl["rationales"][i]} for i, o in enumerate(pl["options"]) if i not in (pl["correct"], int(choice))],
                        "possible_misconceptions": pl.get("misconceptions", []) if not ok else [], "method": "item_rationales"}
            if r["kind"] == "calc":
                got = calc.extract_final_number(response or "")
                v = calc.compare_numeric(pl["answer"], got, rel_tol=pl.get("tolerance", 0.005))
                text = "Method: " + "; ".join(pl["steps"]) + f". Verified result: {pl['answer']:,.4f} ({pl['unit']})."
                diag = None if v.correct else (v.note or ("no numeric answer found in your response" if got is None else f"your answer {got:,.4f} differs from the verified result by {v.abs_error:,.4f}"))
                return {"item_id": item_id, "verdict": "correct" if v.correct else "incorrect", "explanation": text, "error_diagnosis": diag, "verified_answer": pl["answer"], "method": "deterministic_solver"}
            question = r["stem"]
            context = f"Model answer: {pl['model_answer']}\nMarking points: {jdumps([m['point'] for m in pl['marking_points']])}"
        else:
            if not question:
                raise ValidationError("provide item_id or question")
            context = ""
        res = self.llm.structured(p, "explain_answer", f"Question: {question}\n{context}\nLearner's answer: {response or '(none)'}\n\nExplain whether the answer is correct, why, diagnose any error precisely, and suggest the next step. "
                                  "Do not invent facts beyond the model answer/marking points when they are given.", EXPLAIN_ANSWER_SCHEMA, temperature=0.2, max_tokens=900, language=language)
        return {"item_id": item_id, **res.data, "method": "model", "model": res.model}

    # ------------------------------------------------------------------ item analysis
    def item_analysis(self, p: Principal, course_id: str, *, min_attempts: int = 8) -> dict:
        self._trainer(p, course_id)
        items = {r["id"]: r for r in self.db.query("SELECT * FROM edu_items WHERE course_id=?", [course_id])}
        att = defaultdict(list)
        for a in self.db.query("SELECT item_id,user_id,correct,choice,time_s FROM edu_attempts WHERE course_id=? AND item_id IS NOT NULL ORDER BY created_at", [course_id]):
            att[a["item_id"]].append(a)
        first: dict[tuple, dict] = {}
        for iid, rows in att.items():
            for a in rows:
                first.setdefault((iid, a["user_id"]), a)
        by_user = defaultdict(list)
        for (iid, uid), a in first.items():
            by_user[uid].append(a["correct"])
        totals = {u: sum(v) / len(v) for u, v in by_user.items() if len(v) >= 3}
        out = []
        for iid, it in items.items():
            rows = [a for (i, u), a in first.items() if i == iid]
            if len(rows) < min_attempts:
                continue
            pl = jloads(it["payload"], {})
            p_val = sum(a["correct"] for a in rows) / len(rows)
            disc = None
            ranked = sorted([(totals[u], first[(iid, u)]["correct"]) for (i, u) in first if i == iid and u in totals])
            if len(ranked) >= 8:
                k = max(2, round(len(ranked) * 0.27))
                disc = round(statistics.fmean(c for _, c in ranked[-k:]) - statistics.fmean(c for _, c in ranked[:k]), 3)
            flags = []
            if p_val > 0.92:
                flags.append("too easy")
            if p_val < 0.2:
                flags.append("too hard or flawed")
            if disc is not None and disc < 0.1:
                flags.append("poor discrimination")
            if disc is not None and disc < 0:
                flags.append("NEGATIVE discrimination: review the key")
            distractors = None
            if it["kind"] == "mcq":
                counts = Counter(a["choice"] for a in rows)
                distractors = [{"option": i, "chosen": counts.get(str(i), 0), "share": round(counts.get(str(i), 0) / len(rows), 3), "correct": i == pl["correct"]} for i in range(len(pl["options"]))]
                dead = [d["option"] for d in distractors if not d["correct"] and d["share"] < 0.05]
                if dead:
                    flags.append(f"non-functioning distractor(s): {dead}")
                wrong_top = max((d for d in distractors if not d["correct"]), key=lambda d: d["share"], default=None)
                if wrong_top and wrong_top["share"] > p_val and p_val < 0.5:
                    flags.append(f"option {wrong_top['option']} is chosen more than the key: check for ambiguity")
            out.append({"item_id": iid, "stem": it["stem"][:120], "kind": it["kind"], "n": len(rows), "difficulty_index": round(p_val, 3), "discrimination": disc, "distractors": distractors, "flags": flags,
                        "calibrated_difficulty": round(it["difficulty"], 3), "median_time_s": statistics.median([a["time_s"] for a in rows if a["time_s"]]) if any(a["time_s"] for a in rows) else None})
        return {"course_id": course_id, "items_analysed": len(out), "flagged": sum(1 for o in out if o["flags"]), "items": sorted(out, key=lambda o: (not o["flags"], o["difficulty_index"]))}
