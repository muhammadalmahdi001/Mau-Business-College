"""EDU029 Academic Question Answering.

Pipeline: safety screen -> academic-integrity guard -> question-type classification -> permission-filtered retrieval pinned to the course -> grounded generation with
mandatory citations -> verification (citation markers must exist; claims checked against passages by the KNO citation engine; numeric answers re-computed by ``calc``) ->
confidence label.  Questions the sources cannot answer are labelled as general knowledge (or declined when the tenant disables that) - never presented as college policy.
"""
from __future__ import annotations
import re

from ..core.security import Principal
from ..errors import Forbidden, ValidationError
from . import calc
from .common import EduLLM, Grounder, readability
from .curriculum import CurriculumService
from .integrity import IntegrityGuard
from .tutor import SUBJECTS, detect_subject, reveals_answer

QA_SCHEMA = {"type": "object", "required": ["answer", "citations"], "properties": {"answer": {"type": "string", "minLength": 3, "maxLength": 3500}, "citations": {"type": "array", "items": {"type": "integer"}},
    "steps": {"type": "array", "items": {"type": "string"}}, "solver": {"type": "object", "properties": {"problem_type": {"type": "string"}, "params": {"type": "object"}}},
    "answerable_from_sources": {"type": "boolean"}, "followups": {"type": "array", "items": {"type": "string"}}}}
QTYPES = [("computational", r"(?i)\b(calculate|compute|work out|how much|what is the (npv|irr|mean|payment|total|profit|break.?even)|find the (value|total|amount))\b|\d+\s*[%x*/+\-]\s*\d+"),
          ("policy", r"(?i)\b(policy|regulation|rule|deadline|fee|fees|requirement|handbook|exam (date|timetable)|graduation)\b"),
          ("definition", r"(?i)^\s*(what is|what are|define|meaning of|what does .* mean)\b"), ("comparison", r"(?i)\b(difference between|compare|contrast|versus|vs\.?|advantages and disadvantages)\b"),
          ("procedural", r"(?i)^\s*(how (do|can|to|should)|steps? (to|for)|explain how)\b"), ("evaluative", r"(?i)\b(evaluate|assess|discuss|justify|critically|to what extent)\b"),
]


def classify_question(q: str) -> str:
    for name, rx in QTYPES:
        if re.search(rx, q or ""):
            return name
    return "conceptual"


class QAService:
    def __init__(self, app, curriculum: CurriculumService, integrity: IntegrityGuard):
        self.app, self.cur, self.integrity = app, curriculum, integrity
        self.llm, self.grounder = EduLLM(app), Grounder(app)

    def ask(self, p: Principal, question: str, *, course_id: str | None = None, language: str | None = None, allow_general: bool | None = None) -> dict:
        question = (question or "").strip()
        if len(question) < 5:
            raise ValidationError("please ask a complete question")
        if len(question) > 4000:
            raise ValidationError("question too long (4,000 characters maximum)")
        course = self.cur.require_member(p, course_id) if course_id else None
        chat = getattr(self.app, "chat", None)
        if chat:
            v = chat.safety.check_input(question)
            if v.action == "block" or "self_harm" in v.categories:
                text = v.policy_message if v.action == "block" and v.policy_message else " ".join(v.guidance) or "Please talk to someone you trust or the college counselling service."
                return {"answer": text, "blocked": True, "confidence": "n/a", "citations": [], "question_type": "blocked"}
        integ = self.integrity.check(p, course_id, question)
        qtype = classify_question(question)
        subj = detect_subject(question, course["subject"] if course else None)[0]
        general_ok = self.app.config.get("edu.qa.allow_general", p.tenant_id, True) if allow_general is None else allow_general
        g = self.grounder.retrieve(p, question, course_id=course_id, top_k=5, budget_tokens=2000)
        ctx = ("SOURCE passages (cite as [n]; if they do not contain the answer set answerable_from_sources=false):\n" + "\n".join(f"[{x.marker}] {x.text[:1100]}" for x in g.passages)) if g.grounded else "No source passages were found."
        extra = (self.integrity.guidance(integ) + " ") if integ.action != "allow" else ""
        sys = (f"Answer as a {SUBJECTS[subj]['label']} academic assistant. Question type: {qtype}. Cite sources [n] for every factual statement taken from them. "
               + ("If the sources do not cover it, answer from standard textbook knowledge, set answerable_from_sources=false and do not cite. " if general_ok else "If the sources do not cover it, say so and set answerable_from_sources=false; do not answer. ")
               + "For calculations give `solver` {problem_type, params} (types: " + ", ".join(sorted(calc.SOLVERS)) + ") and only state numbers consistent with it. Never state college policies, fees, dates or regulations unless a source says so. " + extra)
        valid_markers = {x.marker for x in g.passages}

        def validate(d):
            bad = [c for c in d["citations"] if c not in valid_markers]
            return [f"citation markers {bad} were not provided"] if bad else []
        res = self.llm.structured(p, "academic_qa", f"Question: {question}", QA_SCHEMA, context=ctx, system_extra=sys, temperature=0.2, max_tokens=1300, validators=[validate], language=language or (course["language"] if course else None),
                                  classification=g.classification, soft=True)
        d = res.data if isinstance(res.data, dict) and res.data.get("answer") else None
        if d is None:
            raise ValidationError("the model did not return a usable answer; try rephrasing")
        answer, grounded_ans = d["answer"], bool(d.get("answerable_from_sources", g.grounded)) and g.grounded
        if not grounded_ans and not general_ok:
            return {"answer": "I could not find this in the college material I can access, so I will not guess. Please ask your trainer or check the course documents.", "question_type": qtype, "confidence": "none",
                    "grounded": False, "citations": [], "integrity": integ.to_dict()}
        verification, solved = None, None
        if isinstance(d.get("solver"), dict) and d["solver"].get("problem_type"):
            try:
                solved = calc.solve(d["solver"]["problem_type"], d["solver"].get("params") or {})
            except Exception as exc:
                verification = {"status": "solver_rejected", "reason": getattr(exc, "message", str(exc))}
        if solved is not None:
            if integ.action != "allow" and reveals_answer(answer, solved["answer"]):
                answer = "This looks like assessed work, so I will not give the final figure. The method is: " + "; ".join(solved["steps"]) + ". Apply it to your own numbers and tell me where you get stuck."
                d["steps"] = []
                verification = {"status": "answer_withheld", "problem_type": solved["problem_type"]}
            elif integ.action == "allow":
                if reveals_answer(answer, solved["answer"]):
                    verification = {"status": "verified", "verified_answer": solved["answer"], "problem_type": solved["problem_type"], "method": solved["steps"]}
                else:
                    answer += f"\n\nVerified calculation: {solved['answer']:,.2f} ({solved['unit']}). Method: " + "; ".join(solved["steps"]) + "."
                    verification = {"status": "appended_verified_result", "verified_answer": solved["answer"], "problem_type": solved["problem_type"]}
        cite = None
        if grounded_ans and g.passages:
            cite = self.grounder.verify(answer, g)
        used = sorted({c for c in d["citations"] if c in valid_markers})
        if cite and cite["support_rate"] is not None and cite["support_rate"] < 0.3 and not solved:
            confidence = "low"
        elif grounded_ans and g.confidence >= 0.5 and used and (cite is None or (cite["support_rate"] or 0) >= 0.5):
            confidence = "high"
        elif grounded_ans or solved is not None:
            confidence = "medium"
        else:
            confidence = "low"
        if qtype == "policy" and not grounded_ans:
            answer = "I could not find an official source for this, so I cannot confirm it. Please check the student handbook or ask the registrar.\n\n(General note, not college policy:) " + answer if general_ok else answer
            confidence = "low"
        return {"answer": answer, "question_type": qtype, "subject": subj, "grounded": grounded_ans, "confidence": confidence, "citations": [s for s in g.sources if s.get("marker") in used] if g.sources and "marker" in (g.sources[0] if g.sources else {}) else g.sources if used else [],
                "used_markers": used, "steps": d.get("steps", []), "followups": d.get("followups", [])[:4], "verification": {"citations": cite, "calculation": verification}, "integrity": integ.to_dict(), "readability": readability(answer), "model": res.model,
                "disclaimer": None if grounded_ans else "Not from MAU course material: general academic knowledge, verify with your trainer."}
