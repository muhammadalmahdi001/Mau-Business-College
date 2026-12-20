"""EDU032 Academic Feedback Generation.

Rubric-based feedback in which every judgement must be backed by a verbatim quotation from the learner's own text; quotations that do not occur in the submission are
discarded and the criterion is flagged (so the model cannot "invent" evidence).  The numeric score is computed by the platform from per-criterion levels and weights.
Writing-quality indicators (readability, passive voice, hedging, citation density, structure) are deterministic.  A MinHash signature of each submission is stored, never the text,
so trainers can be alerted to unusually high overlap between learners' work on the same assignment without the platform retaining submissions.
"""
from __future__ import annotations
import hashlib
import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError
from .common import EduLLM, readability, sentences, shingles, tokenize, words

FEEDBACK_SCHEMA = {"type": "object", "required": ["criteria", "overall"], "properties": {"criteria": {"type": "array", "items": {"type": "object", "required": ["name", "level", "evidence", "strength", "improvement"], "properties": {
    "name": {"type": "string"}, "level": {"type": "integer", "minimum": 0}, "evidence": {"type": "string"}, "strength": {"type": "string"}, "improvement": {"type": "string"}}}},
    "overall": {"type": "string", "minLength": 20, "maxLength": 900}, "next_steps": {"type": "array", "items": {"type": "string"}}}}
PASSIVE = re.compile(r"\b(?:is|are|was|were|be|been|being)\s+(?:\w+ly\s+)?(\w+ed|\w+en)\b", re.I)
HEDGES = ("maybe", "perhaps", "might", "possibly", "somewhat", "kind of", "sort of", "i think", "i believe", "seems to", "probably")
CITE = re.compile(r"\([A-Z][A-Za-z'\-]+(?:\s(?:&|and)\s[A-Z][A-Za-z'\-]+|\set al\.?)?,?\s(?:\d{4}[a-z]?|n\.d\.)\)|\[\d{1,3}\]")
MINHASH_N = 64
_MASK = (1 << 61) - 1


def minhash(text: str, k: int = 4) -> list[int]:
    sh = shingles(text, k)
    if not sh:
        return []
    sig = []
    for i in range(MINHASH_N):
        a, b = (0x9E3779B97F4A7C15 * (i + 1)) & _MASK, (0xC2B2AE3D27D4EB4F * (i + 7)) & _MASK
        sig.append(min(((a * x + b) & _MASK) for x in sh))
    return sig


def sig_similarity(a: list[int], b: list[int]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    return sum(1 for x, y in zip(a, b) if x == y) / len(a)


def writing_indicators(text: str) -> dict:
    sents = sentences(text)
    ws = words(text)
    low = text.lower()
    paras = [x for x in re.split(r"\n{2,}", text) if x.strip()]
    passive = sum(1 for s in sents if PASSIVE.search(s))
    first, last = (paras[0].lower() if paras else ""), (paras[-1].lower() if paras else "")
    long_sents = [s for s in sents if len(words(s)) > 35]
    return {"words": len(ws), "sentences": len(sents), "paragraphs": len(paras), "readability": readability(text), "passive_sentence_share": round(passive / len(sents), 3) if sents else 0.0,
            "hedging_phrases": sum(low.count(h) for h in HEDGES), "citations_detected": len(CITE.findall(text)), "very_long_sentences": len(long_sents),
            "has_introduction_cue": bool(re.search(r"\b(this (essay|report|paper|assignment)|aims? to|will (discuss|examine|explain))\b", first)),
            "has_conclusion_cue": bool(re.search(r"\b(in conclusion|to conclude|in summary|overall|therefore|finally)\b", last)),
            "repeated_words": [w for w, n in sorted(((w, tokenize(text).count(w)) for w in set(tokenize(text)) if len(w) > 6), key=lambda x: -x[1])[:3] if n >= 6]}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[\u2018\u2019]", "'", re.sub(r"[\u201c\u201d]", '"', s))).strip().lower()


class FeedbackService:
    def __init__(self, app, curriculum):
        self.app, self.db, self.cur = app, app.db, curriculum
        self.llm = EduLLM(app)

    # ------------------------------------------------------------------ rubrics
    def create_rubric(self, p: Principal, *, title: str, criteria: list[dict], course_id: str | None = None) -> dict:
        self.cur._staff(p)
        if course_id:
            self.cur.course(p, course_id)
        if not 1 <= len(criteria) <= 12:
            raise ValidationError("a rubric needs 1-12 criteria")
        norm = []
        for c in criteria:
            lv = c.get("levels") or []
            if len(lv) < 2:
                raise ValidationError(f"criterion '{c.get('name')}' needs at least 2 level descriptors (lowest first)")
            norm.append({"name": c["name"].strip(), "weight": float(c.get("weight", 100 / len(criteria))), "levels": [str(x) for x in lv]})
        total = sum(c["weight"] for c in norm)
        if abs(total - 100) > 0.5:
            raise ValidationError(f"criterion weights must sum to 100 (got {total:g})")
        rid = new_id("rbc")
        self.db.insert("edu_rubrics", {"id": rid, "tenant_id": p.tenant_id, "course_id": course_id, "title": title, "criteria": jdumps(norm), "created_by": p.user_id, "created_at": now()})
        return self.rubric(p, rid)

    def rubric(self, p: Principal, rid: str) -> dict:
        r = self.db.one("SELECT * FROM edu_rubrics WHERE id=? AND tenant_id=?", [rid, p.tenant_id])
        if not r:
            raise NotFound("rubric not found")
        r["criteria"] = jloads(r["criteria"], [])
        if r["course_id"]:
            self.cur.require_member(p, r["course_id"])
        return r

    def rubrics(self, p: Principal, course_id: str | None = None) -> list[dict]:
        sql, prm = "SELECT id,title,course_id,created_at FROM edu_rubrics WHERE tenant_id=?", [p.tenant_id]
        if course_id:
            sql, prm = sql + " AND course_id=?", prm + [course_id]
        return self.db.query(sql + " ORDER BY created_at DESC", prm)

    # ------------------------------------------------------------------ feedback
    def generate(self, p: Principal, *, text: str, rubric_id: str | None = None, criteria: list[dict] | None = None, task: str = "", user_id: str | None = None, language: str | None = None,
                 release: bool = False) -> dict:
        if len(words(text)) < 30:
            raise ValidationError("submission too short for meaningful feedback (30 words minimum)")
        if len(text) > 30000:
            raise ValidationError("submission too long (30,000 characters maximum)")
        target = user_id or p.user_id
        if target != p.user_id:
            self.cur._staff(p)
            if not self.db.one("SELECT 1 AS x FROM users WHERE id=? AND tenant_id=?", [target, p.tenant_id]):
                raise NotFound("learner not found")
        if rubric_id:
            rb = self.rubric(p, rubric_id)
            crit = rb["criteria"]
        elif criteria:
            crit = [{"name": c["name"], "weight": float(c.get("weight", 100 / len(criteria))), "levels": c["levels"]} for c in criteria]
            if any(len(c["levels"]) < 2 for c in crit):
                raise ValidationError("each criterion needs at least 2 levels")
        else:
            raise ValidationError("provide rubric_id or criteria")
        ind = writing_indicators(text)
        names = [c["name"] for c in crit]
        rub_text = "\n".join(f"- {c['name']} (weight {c['weight']:g}%): levels (0 = lowest) " + " | ".join(f"{i}: {d}" for i, d in enumerate(c["levels"])) for c in crit)
        norm_text = _norm(text)

        def validate(d):
            issues = []
            got = [c["name"] for c in d["criteria"]]
            if sorted(got) != sorted(names):
                issues.append("provide exactly one entry per rubric criterion: " + "; ".join(names))
            for c in d["criteria"]:
                crit_def = next((x for x in crit if x["name"] == c["name"]), None)
                if crit_def and not 0 <= c["level"] < len(crit_def["levels"]):
                    issues.append(f"level for '{c['name']}' must be 0..{len(crit_def['levels']) - 1}")
            return issues
        ins = (f"Give constructive feedback on this learner submission{' for the task: ' + task if task else ''} against the rubric. For EACH criterion choose the level that best fits, quote ONE short verbatim passage "
               "(under 25 words, copied exactly) from the submission as `evidence`, name a genuine strength and one specific improvement. Be kind and concrete; address the learner as 'you'.\n\nRUBRIC:\n" + rub_text + "\n\nSUBMISSION:\n" + text[:12000])
        res = self.llm.structured(p, "academic_feedback", ins, FEEDBACK_SCHEMA, temperature=0.2, max_tokens=1600, validators=[validate], language=language, classification="confidential")
        d = res.data
        verified, unverified = 0, []
        rows, earned = [], 0.0
        for c in d["criteria"]:
            cd = next(x for x in crit if x["name"] == c["name"])
            q = c["evidence"].strip().strip("\"'")
            ok = bool(q) and _norm(q) in norm_text
            if ok:
                verified += 1
            else:
                unverified.append(c["name"])
            frac = c["level"] / (len(cd["levels"]) - 1)
            earned += cd["weight"] * frac
            rows.append({"criterion": c["name"], "level": c["level"], "level_descriptor": cd["levels"][c["level"]], "weight": cd["weight"], "evidence_quote": q if ok else None, "evidence_verified": ok,
                         "strength": c["strength"], "improvement": c["improvement"]})
        if len(unverified) * 2 > len(rows):
            raise ValidationError("model feedback could not be tied to the submission's own words; try again or use a different model", detail={"unverified_criteria": unverified})
        sig = minhash(text)
        sha = hashlib.sha256(text.encode()).hexdigest()
        sim = self._similarity(p, rubric_id, target, sig) if rubric_id else {"checked": False}
        result = {"score_percent": round(earned, 1), "criteria": rows, "overall": d["overall"], "next_steps": d.get("next_steps", []), "indicators": ind, "evidence_verification": {"verified": verified, "total": len(rows), "unverified_criteria": unverified},
                  "model": res.model, "formative": target == p.user_id and p.role == "student", "created_by": p.user_id, "signature": sig, "similarity_checked": sim.get("checked", False)}
        fid = new_id("fbk")
        self.db.insert("edu_feedback", {"id": fid, "tenant_id": p.tenant_id, "user_id": target, "rubric_id": rubric_id, "submission_sha": sha, "result": jdumps(result), "released": int(release or target == p.user_id), "created_at": now()})
        if sim.get("flag"):
            self.app.audit.record("edu.feedback.similarity", actor=p.user_id, tenant_id=p.tenant_id, target=fid, detail={"rubric": rubric_id, "similarity": sim["max"]})
        out = self.view(p, fid)
        if p.role != "student":
            out["similarity"] = sim
        return out

    def _similarity(self, p: Principal, rubric_id: str, uid: str, sig: list[int], threshold: float = 0.5) -> dict:
        best = (0.0, None)
        for r in self.db.query("SELECT id, user_id, result FROM edu_feedback WHERE rubric_id=? AND user_id<>? AND tenant_id=?", [rubric_id, uid, p.tenant_id]):
            other = jloads(r["result"], {}).get("signature") or []
            s = sig_similarity(sig, other)
            if s > best[0]:
                best = (s, r["id"])
        return {"checked": True, "max": round(best[0], 3), "flag": best[0] >= threshold, "compared_with_feedback": best[1] if best[0] >= threshold else None, "threshold": threshold,
                "method": "MinHash (4-word shingles, 64 hashes); an indicator for a human to review, not proof of copying"}

    def view(self, p: Principal, fid: str) -> dict:
        r = self.db.one("SELECT * FROM edu_feedback WHERE id=? AND tenant_id=?", [fid, p.tenant_id])
        if not r:
            raise NotFound("feedback not found")
        staff = p.role != "student"
        if r["user_id"] != p.user_id and not staff:
            raise NotFound("feedback not found")
        res = jloads(r["result"], {})
        if not r["released"] and not staff and res.get("created_by") != p.user_id:      # feedback a trainer drafted for a learner is hidden until released
            raise NotFound("feedback not found")
        res.pop("signature", None)
        res.pop("created_by", None)
        if not staff:
            res.pop("similarity_checked", None)
        return {"id": r["id"], "user_id": r["user_id"], "rubric_id": r["rubric_id"], "released": bool(r["released"]), "created_at": r["created_at"], **res}

    def release(self, p: Principal, fid: str) -> dict:
        self.cur._staff(p)
        if not self.db.execute("UPDATE edu_feedback SET released=1 WHERE id=? AND tenant_id=?", [fid, p.tenant_id]):
            raise NotFound("feedback not found")
        return self.view(p, fid)

    def history(self, p: Principal, limit: int = 20) -> list[dict]:
        rows = self.db.query("SELECT id, rubric_id, released, created_at, result FROM edu_feedback WHERE user_id=? AND tenant_id=? ORDER BY created_at DESC LIMIT ?", [p.user_id, p.tenant_id, limit])
        return [{"id": r["id"], "rubric_id": r["rubric_id"], "released": bool(r["released"]), "created_at": r["created_at"], "score_percent": jloads(r["result"], {}).get("score_percent")} for r in rows]
