"""EDU001 AI Academic Tutor and EDU002 Subject-Specific Tutoring.

A tutoring *session* keeps pedagogical state (hint level, pending check question, streak) in the database, so the tutor behaves like a
teacher rather than a Q&A box:

  learner message -> safety screen -> integrity verdict -> turn classification
      -> (pending check question?) evaluate the answer (numeric answers are verified by ``calc``, never by the model)
            -> record evidence in the learner model (BKT / SM-2) -> hint ladder or advance
      -> otherwise explain at the learner's level, grounded in course material, and pose the next check question

Subject profiles (accounting, finance, economics, business mathematics/statistics, management, marketing, entrepreneurship, HR, ICT, business law,
communication) carry their own pedagogy, misconception library and verified solvers.
"""
from __future__ import annotations
import re
from dataclasses import dataclass

from ..chat.safety import SafetyFilter
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from .integrity import IntegrityVerdict
from ..errors import Forbidden, NotFound, ValidationError
from . import calc
from .common import EduLLM, Grounder, content_terms, readability, stems, trim

MODES = ("guided", "socratic", "direct", "practice")
LEVEL_FOR = lambda p: "novice" if p is None or p < 0.35 else "intermediate" if p < 0.7 else "advanced"
TARGET_GRADE = {"novice": 8, "intermediate": 10, "advanced": 12}

SUBJECTS: dict[str, dict] = {
    "accounting": {"label": "Accounting", "keywords": "ledger journal debit credit trial balance depreciation accrual prepayment inventory financial statement balance sheet income statement bookkeeping reconciliation receivable payable".split(),
                   "pedagogy": "Teach with T-accounts and the accounting equation (Assets = Liabilities + Equity). Always state which accounts are debited and credited and why. Show running balances.",
                   "solvers": ["depreciation", "ratios", "vat", "markup_margin", "breakeven"],
                   "misconceptions": [
                       {"id": "debit_means_decrease", "pattern": r"(?i)debit(s)?\s+(always\s+)?(means?|is|are)?\s*(a\s+)?(decrease|reduce|minus)", "description": "Believes debit always means decrease", "remedy": "Debit increases assets and expenses but decreases liabilities, equity and income; the effect depends on the account type."},
                       {"id": "credit_is_good", "pattern": r"(?i)credit(s)?\s+(is|are|means?)\s+(good|positive|income|gain)", "description": "Equates credit with 'good/positive'", "remedy": "'Credit' is only the right-hand side of the ledger; credits increase liabilities, equity and income but reduce assets."},
                       {"id": "depreciation_cash", "pattern": r"(?i)depreciation\s+(is|means)\s+(a\s+)?(cash|payment|money paid|cost of buying)", "description": "Treats depreciation as a cash outflow", "remedy": "Depreciation allocates the cost of an asset over its useful life; it is a non-cash expense."},
                       {"id": "profit_is_cash", "pattern": r"(?i)(profit|income)\s+(is|=|equals|same as)\s+(the\s+)?cash", "description": "Confuses profit with cash", "remedy": "Profit is measured on an accrual basis; cash depends on timing of receipts and payments."}]},
    "finance": {"label": "Finance", "keywords": "npv irr discount rate cash flow capital budgeting wacc loan interest annuity bond dividend valuation payback present value future value investment risk return portfolio".split(),
                "pedagogy": "Always lay out the timeline of cash flows, state the discount rate and period convention, and show the formula before substituting numbers.",
                "solvers": ["npv", "irr", "loan_payment", "future_value", "present_value", "percent_change"],
                "misconceptions": [
                    {"id": "higher_irr_always", "pattern": r"(?i)(higher|bigger|larger)\s+irr\s+(is\s+)?(always\s+)?(better|wins)", "description": "Ranks mutually exclusive projects by IRR alone", "remedy": "For mutually exclusive projects of different scale/timing, NPV at the cost of capital is the sound criterion; IRR can mislead."},
                    {"id": "ignore_time_value", "pattern": r"(?i)(just|simply)\s+add\s+(up|the)\s+(cash\s*flows|returns)", "description": "Adds cash flows without discounting", "remedy": "Cash received later is worth less today; discount each flow before summing."},
                    {"id": "nominal_vs_effective", "pattern": r"(?i)(12%|nominal).{0,30}(same as|equals).{0,30}effective", "description": "Treats nominal and effective rates as equal", "remedy": "With compounding more often than annually, the effective annual rate exceeds the nominal rate."}]},
    "economics": {"label": "Economics", "keywords": "demand supply elasticity equilibrium inflation gdp monopoly opportunity cost marginal utility market fiscal monetary microeconomics macroeconomics scarcity".split(),
                  "pedagogy": "Use simple diagrams described in words, change one variable at a time (ceteris paribus), and distinguish movements along a curve from shifts of the curve.",
                  "solvers": ["percent_change"],
                  "misconceptions": [
                      {"id": "shift_vs_movement", "pattern": r"(?i)price\s+(change|increase|decrease|rise|fall)s?\s+(shift|moves?)\s+the\s+(demand|supply)\s+curve", "description": "Confuses movement along a curve with a shift of the curve", "remedy": "A change in the good's own price moves along the curve; non-price factors shift the curve."},
                      {"id": "inflation_prices_level", "pattern": r"(?i)inflation\s+(is|means)\s+(high\s+)?prices\b", "description": "Defines inflation as high prices rather than a rising price level", "remedy": "Inflation is the sustained rate of increase in the general price level."}]},
    "mathematics": {"label": "Business mathematics and statistics", "keywords": "mean median mode variance standard deviation probability regression correlation percentage ratio proportion equation index number sampling hypothesis".split(),
                    "pedagogy": "Show each calculation step with units, keep intermediate precision and round only at the end, and give a quick reasonableness check.",
                    "solvers": ["descriptive_statistics", "percent_change", "markup_margin"],
                    "misconceptions": [
                        {"id": "mean_always", "pattern": r"(?i)(always|just)\s+use\s+the\s+mean", "description": "Uses the mean regardless of outliers/skew", "remedy": "With skewed data or outliers the median is more representative."},
                        {"id": "correlation_causation", "pattern": r"(?i)correlation\s+(proves?|means?|shows?)\s+(causation|cause)", "description": "Infers causation from correlation", "remedy": "Correlation measures association only; causal claims need design and control."}]},
    "management": {"label": "Management", "keywords": "planning organising leading controlling swot strategy motivation leadership maslow herzberg mintzberg organisational structure delegation".split(),
                   "pedagogy": "Anchor each theory in a named framework and a short workplace example (e.g. a Nairobi SME), then contrast with a competing theory.", "solvers": [], "misconceptions": [
                       {"id": "manager_leader_same", "pattern": r"(?i)(manager|management)\s+(and|=|is the same as)\s+leader(ship)?\s+(are\s+)?(the same|identical)", "description": "Treats management and leadership as identical", "remedy": "Management emphasises planning/control of processes; leadership emphasises vision and influence; roles overlap but differ."}]},
    "marketing": {"label": "Marketing", "keywords": "marketing mix segmentation targeting positioning branding pricing promotion distribution consumer market research product lifecycle".split(),
                  "pedagogy": "Use a real or realistic product, apply the framework (4Ps/7Ps, STP) explicitly, and justify each decision with customer evidence.", "solvers": ["markup_margin"], "misconceptions": [
                      {"id": "marketing_is_advertising", "pattern": r"(?i)marketing\s+(is|means)\s+(just\s+|only\s+)?(advertising|selling|promotion)", "description": "Equates marketing with advertising", "remedy": "Advertising is one part of promotion, which is one of the 4Ps."}]},
    "entrepreneurship": {"label": "Entrepreneurship", "keywords": "business plan startup venture capital sacco msme market validation lean canvas pitch bootstrapping franchise innovation".split(),
                         "pedagogy": "Ground advice in Kenyan MSME realities (M-Pesa, SACCO financing, county licences) and push the learner to test assumptions with evidence.", "solvers": ["breakeven", "markup_margin", "loan_payment"], "misconceptions": []},
    "hr": {"label": "Human resource management", "keywords": "recruitment selection induction appraisal training employment contract payroll labour relations job analysis grievance performance management".split(),
           "pedagogy": "Relate each HR process to the employee life-cycle and the relevant Kenyan employment framework; separate legal requirements from good practice.", "solvers": [], "misconceptions": []},
    "ict": {"label": "ICT", "keywords": "database sql network spreadsheet software hardware algorithm programming cyber security cloud excel data information system".split(),
            "pedagogy": "Teach by doing: short runnable examples, expected output, and a debugging checklist. Name the exact function/command used.", "solvers": [], "misconceptions": [
                {"id": "data_info_same", "pattern": r"(?i)data\s+(and|is the same as|=)\s+information\s+(are\s+)?(the same|identical)", "description": "Treats data and information as the same", "remedy": "Data are raw facts; information is data processed into a meaningful context."}]},
    "law": {"label": "Business law", "keywords": "contract offer acceptance consideration tort negligence company act partnership agency liability statute legal capacity sale of goods".split(),
            "pedagogy": "State the rule, apply it to the facts (IRAC), and note that this is educational and not legal advice. Cite only statutes/cases present in the sources.", "solvers": [], "misconceptions": []},
    "communication": {"label": "Business communication", "keywords": "memo report minutes presentation negotiation email communication barrier feedback listening audience".split(),
                      "pedagogy": "Give a concise model text, then a checklist the learner can apply (audience, purpose, structure, tone, call to action).", "solvers": [], "misconceptions": []},
    "general": {"label": "General", "keywords": [], "pedagogy": "Explain clearly with one concrete example and check understanding.", "solvers": [], "misconceptions": []},
}

TUTOR_SCHEMA = {"type": "object", "required": ["reply"], "properties": {
    "reply": {"type": "string", "minLength": 5, "maxLength": 4000}, "concept": {"type": "string"},
    "check": {"type": "object", "properties": {"question": {"type": "string"}, "expected": {"type": "string"}, "key_points": {"type": "array", "items": {"type": "string"}}, "numeric_answer": {"type": "number"}}},
    "solver": {"type": "object", "properties": {"problem_type": {"type": "string"}, "params": {"type": "object"}}},
    "difficulty": {"type": "string", "enum": ["easier", "same", "harder"]}}}
JUDGE_SCHEMA = {"type": "object", "required": ["score", "matched_points"], "properties": {
    "score": {"type": "number", "minimum": 0, "maximum": 1}, "matched_points": {"type": "array", "items": {"type": "string"}}, "missing_points": {"type": "array", "items": {"type": "string"}},
    "misconception": {"type": "string"}, "feedback": {"type": "string", "maxLength": 600}}}

HINT_LADDER = {1: "Give ONE small nudge: point to the relevant idea or formula without applying it.", 2: "Give a partial step: set up the first step of the method, then ask the learner to continue.",
               3: "Work the next step fully, show the reasoning, and ask the learner to do only the final step.", 4: "Give the complete worked solution step by step, then ask a similar new check question."}

REQUEST_PATTERNS = {
    "hint_request": re.compile(r"(?i)\b(hint|clue|nudge|help me (start|get started)|give me a (tip|pointer)|where do i start|stuck)\b"),
    "confusion": re.compile(r"(?i)\b(i (do not|don't|dont) (understand|get it|follow)|confused|makes no sense|what do you mean|too (hard|difficult|fast)|lost me|unclear)\b"),
    "give_up": re.compile(r"(?i)\b(i give up|just (tell|give) me the answer|show me the answer|what is the answer|reveal the answer|solution please)\b"),
    "quiz_me": re.compile(r"(?i)\b(quiz me|test me|practice (question|problem)s?|give me a (question|problem|exercise)|ask me (a )?question)\b"),
    "summary": re.compile(r"(?i)\b(summar(y|ise|ize)|recap|what have we covered|sum up)\b"),
    "repeat_simpler": re.compile(r"(?i)\b(simpler|simple terms|explain (it )?again|another way|in plain english|easier way|eli5)\b"),
    "next": re.compile(r"(?i)^\s*(next|continue|go on|move on|ok(ay)?,? next)\W*$"),
}


def detect_subject(text: str, hint: str | None = None) -> tuple[str, float]:
    if hint and hint in SUBJECTS:
        return hint, 1.0
    st = set(stems(text))
    best, best_s = "general", 0.0
    for name, prof in SUBJECTS.items():
        kw = [stems(k)[0] if stems(k) else k for k in prof["keywords"]]
        hits = sum(1 for k in kw if k in st)
        s = hits / (1 + 0.15 * len(kw))
        if s > best_s:
            best, best_s = name, s
    return (best, round(min(1.0, best_s * 2.5), 3)) if best_s > 0.08 else ("general", 0.0)


def match_misconceptions(subject: str, text: str) -> list[dict]:
    out = []
    for m in SUBJECTS.get(subject, SUBJECTS["general"])["misconceptions"]:
        if re.search(m["pattern"], text or ""):
            out.append({"id": m["id"], "description": m["description"], "remedy": m["remedy"]})
    return out


def classify_turn(text: str, state: dict) -> str:
    t = (text or "").strip()
    for kind in ("give_up", "hint_request", "confusion", "repeat_simpler", "quiz_me", "summary", "next"):
        if REQUEST_PATTERNS[kind].search(t):
            return kind
    if state.get("pending_check") and not t.endswith("?") or (state.get("pending_check") and len(t.split()) <= 25 and not re.match(r"(?i)^(what|why|how|when|who|can|could|explain|define)\b", t)):
        return "answer_attempt"
    return "question"


def reveals_answer(reply: str, answer: float, tol: float = 0.005) -> bool:
    for n in re.findall(r"(?<![\w.])\d[\d,]*(?:\.\d+)?", reply or ""):
        try:
            v = float(n.replace(",", ""))
        except ValueError:
            continue
        if abs(v - answer) <= max(0.011, abs(answer) * tol) and abs(answer) >= 1:
            return True
    return False


@dataclass
class TutorTurnResult:
    session_id: str
    reply: str
    kind: str
    evaluation: dict | None
    hint_level: int
    check: dict | None
    concept: str | None
    integrity: dict
    verification: dict | None
    mastery: dict | None
    model: str | None
    grounding: dict | None

    def to_dict(self) -> dict:
        return dict(self.__dict__)


class TutorService:
    def __init__(self, app, curriculum, mastery, integrity):
        self.app, self.db, self.cur, self.mastery, self.integrity = app, app.db, curriculum, mastery, integrity
        self.llm, self.grounder = EduLLM(app), Grounder(app)

    # ------------------------------------------------------------------ sessions
    def start(self, p: Principal, *, course_id: str | None = None, concept: str | None = None, subject: str | None = None, mode: str = "guided", topic: str | None = None) -> dict:
        if mode not in MODES:
            raise ValidationError("mode must be one of " + ", ".join(MODES))
        course = self.cur.require_member(p, course_id) if course_id else None
        concept_id, cname = None, None
        if concept and course_id:
            r = self.db.one("SELECT id,name FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, concept, concept])
            if not r:
                raise NotFound("concept not found in this course")
            concept_id, cname = r["id"], r["name"]
        subj = subject or (course["subject"] if course and course["subject"] in SUBJECTS else None)
        subj, conf = detect_subject(" ".join(x for x in (topic, cname, course["title"] if course else "") if x), subj)
        sid, t = new_id("tut"), now()
        state = {"hint_level": 0, "pending_check": None, "streak": 0, "topic": topic or cname, "asked": 0, "correct": 0, "turns": 0}
        self.db.insert("edu_tutor_sessions", {"id": sid, "tenant_id": p.tenant_id, "user_id": p.user_id, "course_id": course_id, "concept_id": concept_id, "subject": subj, "mode": mode,
                                              "state": jdumps(state), "status": "active", "created_at": t, "updated_at": t})
        return self.get(p, sid)

    def _session(self, p: Principal, sid: str, *, for_update: bool = False) -> dict:
        r = self.db.one("SELECT * FROM edu_tutor_sessions WHERE id=? AND tenant_id=?", [sid, p.tenant_id])
        if not r or r["user_id"] != p.user_id:
            raise NotFound("tutoring session not found")
        r["state"] = jloads(r["state"], {})
        return r

    def get(self, p: Principal, sid: str, *, with_turns: bool = False) -> dict:
        s = self._session(p, sid)
        if with_turns:
            s["turns"] = [{**t, "meta": jloads(t["meta"], {})} for t in self.db.query("SELECT * FROM edu_tutor_turns WHERE session_id=? ORDER BY seq", [sid])]
        return s

    def list(self, p: Principal, *, course_id: str | None = None, limit: int = 30) -> list[dict]:
        sql, prm = "SELECT id,course_id,concept_id,subject,mode,status,created_at,updated_at FROM edu_tutor_sessions WHERE user_id=? AND tenant_id=?", [p.user_id, p.tenant_id]
        if course_id:
            sql, prm = sql + " AND course_id=?", prm + [course_id]
        return self.db.query(sql + " ORDER BY updated_at DESC LIMIT ?", prm + [limit])

    def end(self, p: Principal, sid: str) -> dict:
        s = self._session(p, sid)
        st = s["state"]
        self.db.update("edu_tutor_sessions", {"status": "ended", "updated_at": now()}, "id=?", [sid])
        return {"session_id": sid, "status": "ended", "summary": {"questions_asked": st.get("asked", 0), "answered_correctly": st.get("correct", 0), "turns": st.get("turns", 0)}}

    def _turn(self, sid: str, role: str, content: str, meta: dict | None = None) -> int:
        seq = (self.db.scalar("SELECT MAX(seq) FROM edu_tutor_turns WHERE session_id=?", [sid], default=0) or 0) + 1
        self.db.insert("edu_tutor_turns", {"id": new_id("trn"), "session_id": sid, "seq": seq, "role": role, "content": content, "meta": jdumps(meta or {}), "created_at": now()})
        return seq

    # ------------------------------------------------------------------ the turn
    def respond(self, p: Principal, sid: str, message: str, *, language: str | None = None) -> TutorTurnResult:
        if not message or not message.strip():
            raise ValidationError("message must not be empty")
        s = self._session(p, sid)
        if s["status"] != "active":
            raise ValidationError("this tutoring session has ended; start a new one")
        st = s["state"]
        course = self.cur.require_member(p, s["course_id"]) if s["course_id"] else None
        # 1. safety
        verdict = getattr(self.app, "chat", None) and self.app.chat.safety.check_input(message)
        self._turn(sid, "user", message)
        if verdict and (verdict.action == "block" or "self_harm" in verdict.categories):
            text = verdict.policy_message if verdict.action == "block" and verdict.policy_message else " ".join(verdict.guidance) or "Please talk to someone you trust or the college counselling service."
            self._turn(sid, "assistant", text, {"blocked": True, "categories": verdict.categories})
            return TutorTurnResult(sid, text, "blocked", None, st.get("hint_level", 0), None, None, {"action": "allow"}, None, None, None, None)
        # 2. integrity (a flagged live-assessment request keeps the whole session restricted until the window closes, so the next message cannot undo it)
        integ = self.integrity.check(p, s["course_id"], message)
        lock = st.get("integrity_lock")
        if lock:
            live = self.db.one("SELECT 1 AS x FROM edu_assessment_windows WHERE id=? AND starts_at<=? AND ends_at>=?", [lock["window_id"], now(), now()])
            if not live:
                st.pop("integrity_lock", None)
                lock = None
        if integ.action == "allow" and lock:
            integ = IntegrityVerdict(lock["action"], "carried over from earlier in this live assessment", lock["window_id"], 0.0, "session_lock")
        elif integ.action != "allow" and integ.window_id:
            st["integrity_lock"] = {"action": integ.action, "window_id": integ.window_id}
        # 3. classify
        kind = classify_turn(message, st)
        st["turns"] = st.get("turns", 0) + 1
        concept = self._resolve_concept(s, message)
        subj = s["subject"] if s["subject"] != "general" else detect_subject(message)[0]
        result = None
        evaluation = None
        mastery_info = None
        if kind == "answer_attempt" and st.get("pending_check"):
            evaluation, mastery_info = self._evaluate(p, s, st, message, concept, subj)
            result = self._after_evaluation(p, s, st, message, evaluation, concept, subj, integ, language, course)
        elif kind == "give_up" and st.get("pending_check") and integ.action == "allow":
            st["hint_level"] = 4
            result = self._generate(p, s, st, message, kind, concept, subj, integ, language, course, hint_level=4)
        elif kind == "give_up" and integ.action != "allow":
            result = ("I can't hand over answers to assessed work, but I can help you get there yourself. What have you tried so far, and which step is unclear?", None, None, None, None)
        else:
            if kind == "hint_request":
                st["hint_level"] = min(self._cap(integ), st.get("hint_level", 0) + 1)
            result = self._generate(p, s, st, message, kind, concept, subj, integ, language, course, hint_level=st.get("hint_level", 0))
        reply, check, verification, grounding, model = result
        if check:
            st["pending_check"] = check
            st["asked"] = st.get("asked", 0) + 1
            if not evaluation:
                st["hint_level"] = 0
        self._turn(sid, "assistant", reply, {"kind": kind, "hint_level": st.get("hint_level", 0), "concept": concept["name"] if concept else None, "integrity": integ.action})
        self.db.update("edu_tutor_sessions", {"state": jdumps(st), "updated_at": now(), "concept_id": concept["id"] if concept else s["concept_id"], "subject": subj}, "id=?", [sid])
        public_check = {"question": check["question"]} if check else None
        return TutorTurnResult(sid, reply, kind, evaluation, st.get("hint_level", 0), public_check, concept["name"] if concept else None, integ.to_dict(), verification, mastery_info, model, grounding)

    # ------------------------------------------------------------------ helpers
    @staticmethod
    def _cap(integ) -> int:
        return 4 if integ.action == "allow" else 2

    def _resolve_concept(self, s: dict, message: str) -> dict | None:
        if not s["course_id"]:
            return None
        concepts = self.cur.concepts(s["course_id"])
        if not concepts:
            return None
        current = next((c for c in concepts if c["id"] == s["concept_id"]), None)
        ms = set(stems(message))
        best, best_s = None, 0.0
        for c in concepts:
            cs = set(stems(c["name"])) | {x for a in c["aliases"] for x in stems(a)}
            if cs and cs <= ms:
                score = len(cs) / (1 + 0.1 * len(ms))
                if score > best_s:
                    best, best_s = c, score
        return best or current

    def _level(self, p: Principal, s: dict, concept: dict | None) -> tuple[str, float | None]:
        if concept:
            r = self.db.one("SELECT p_known FROM edu_mastery WHERE user_id=? AND concept_id=?", [p.user_id, concept["id"]])
            if r:
                return LEVEL_FOR(r["p_known"]), r["p_known"]
        return "intermediate" if not concept else "novice", None

    def _history_text(self, sid: str, n: int = 8) -> str:
        rows = self.db.query("SELECT role,content FROM edu_tutor_turns WHERE session_id=? ORDER BY seq DESC LIMIT ?", [sid, n])
        return "\n".join(f"{'Learner' if r['role'] == 'user' else 'Tutor'}: {trim(r['content'], 220)}" for r in reversed(rows))

    # ------------------------------------------------------------------ evaluation of a learner's answer
    def _evaluate(self, p: Principal, s: dict, st: dict, message: str, concept: dict | None, subj: str) -> tuple[dict, dict | None]:
        check = st["pending_check"]
        miscs = match_misconceptions(subj, message)
        if check.get("numeric_answer") is not None:
            got = calc.extract_final_number(message)
            v = calc.compare_numeric(float(check["numeric_answer"]), got)
            score, note = (1.0 if v.correct else 0.0), v.note
            ev = {"method": "numeric_verification", "score": score, "correct": v.correct, "expected_hidden": True, "learner_answer": got, "note": note or None,
                  "misconceptions": miscs, "feedback": None}
            tag = miscs[0]["id"] if miscs else (note[:60] if note else None)
        else:
            res = self.llm.structured(p, "tutor_judge", f"Question: {check['question']}\nReference answer: {check.get('expected', '')}\nKey points: {jdumps(check.get('key_points', []))}\n\nLearner answer:\n{message}\n\n"
                                      "Score the learner's answer 0..1 against the key points only (0.5 = about half the key points). List the key points matched (copy exact wording of the key point) "
                                      "and missing, and name a misconception if the answer shows one. Do not reward length.", JUDGE_SCHEMA, temperature=0.0, max_tokens=500,
                                      validators=[lambda d: [] if all(m in check.get("key_points", []) or not check.get("key_points") for m in d.get("matched_points", [])) else ["matched_points must be copied from the key points"]])
            d = res.data
            score = float(d["score"])
            kp = check.get("key_points") or []
            if kp:                              # score is bounded by the evidence the judge itself lists: prevents generous scoring without matched points
                score = min(score, (len([m for m in d["matched_points"] if m in kp]) + 0.25) / len(kp))
            ev = {"method": "model_judged", "score": round(score, 3), "correct": score >= 0.8, "matched_points": d["matched_points"], "missing_points": d.get("missing_points", []),
                  "misconceptions": miscs or ([{"id": "model_detected", "description": d["misconception"], "remedy": ""}] if d.get("misconception") else []), "feedback": d.get("feedback"), "model": res.model}
            tag = (miscs[0]["id"] if miscs else (d.get("misconception") or None))
        mastery_info = None
        if s["course_id"] and concept:
            try:
                mastery_info = self.mastery.record(p, course_id=s["course_id"], concept_id=concept["id"], correct=score, kind="tutor_check", response=message, hints_used=st.get("hint_level", 0),
                                                   misconception=tag).get("mastery")
            except Exception as exc:                           # evidence recording must never break the conversation
                self.app.exceptions.capture(exc, {"where": "edu.tutor.record"})
        return ev, mastery_info

    def _after_evaluation(self, p, s, st, message, ev, concept, subj, integ, language, course):
        if ev["correct"]:
            st["correct"] = st.get("correct", 0) + 1
            st["streak"] = st.get("streak", 0) + 1
            st["hint_level"] = 0
            st["pending_check"] = None
            return self._generate(p, s, st, message, "correct_answer", concept, subj, integ, language, course, hint_level=0, evaluation=ev)
        st["streak"] = 0
        st["hint_level"] = min(self._cap(integ), st.get("hint_level", 0) + 1)
        return self._generate(p, s, st, message, "wrong_answer", concept, subj, integ, language, course, hint_level=st["hint_level"], evaluation=ev)

    # ------------------------------------------------------------------ generation
    def _generate(self, p, s, st, message, kind, concept, subj, integ, language, course, *, hint_level: int, evaluation: dict | None = None):
        level, pk = self._level(p, s, concept)
        profile = SUBJECTS.get(subj, SUBJECTS["general"])
        cctx = None
        if s["course_id"]:
            cctx = self.cur.context(p, s["course_id"], query=message if kind in ("question", "quiz_me", "repeat_simpler", "confusion") else (st.get("topic") or message), retrieve=True, top_k=4)
        g_text = cctx["grounding"] and "\n".join(f"[{x['marker']}] {x['title']}: {x['text']}" for x in cctx["passages"]) or ""
        parts = []
        if cctx:
            parts.append(self.cur.prompt_block(cctx))
        if g_text:
            parts.append("SOURCE passages from the course material:\n" + g_text)
        hist = self._history_text(s["id"])
        if hist:
            parts.append("Conversation so far:\n" + hist)
        pending = st.get("pending_check")
        mode = s["mode"]
        directive = {"question": "Answer the learner's question.", "quiz_me": "Pose ONE new practice question suited to the learner's level (do not answer it).", "summary": "Summarise what has been covered in this session in 4-6 bullet points, then pose one retrieval question.",
                     "confusion": "The learner is confused. Re-explain from a different angle using a concrete everyday example, shorter sentences, and no new terminology.", "repeat_simpler": "Re-explain in simpler terms with a new example.",
                     "next": "Move on to the next sub-topic or a slightly harder question.", "hint_request": f"Hint level {hint_level}/4: {HINT_LADDER.get(hint_level, HINT_LADDER[1])}",
                     "give_up": f"The learner wants the answer. {HINT_LADDER[4]}",
                     "correct_answer": "The learner answered the check question CORRECTLY. Confirm briefly (one sentence saying why it is right), then pose a slightly harder follow-up check question.",
                     "wrong_answer": f"The learner's answer was not right. Do NOT reveal the answer. Hint level {hint_level}/4: {HINT_LADDER.get(hint_level, HINT_LADDER[1])} Keep the SAME check question pending unless level 4."}[kind]
        if evaluation:
            parts.append(f"Evaluation of the learner's answer: score {evaluation['score']}; matched: {evaluation.get('matched_points', [])}; missing: {evaluation.get('missing_points', [])}; "
                         f"misconceptions: {[m['description'] + ' -> ' + m['remedy'] for m in evaluation['misconceptions']]}; numeric note: {evaluation.get('note')}")
        if pending and kind in ("hint_request", "wrong_answer", "give_up"):
            parts.append(f"Pending check question: {pending['question']}" + (f"\n(Reference answer, never reveal before hint level 4: {pending.get('expected', '')})" if integ.action == "allow" else ""))
        style = {"guided": "Explain first, then check understanding with one question.", "socratic": "Teach mainly through short guiding questions; give the minimum explanation needed.",
                 "direct": "Give a concise direct answer, then optionally one check question.", "practice": "Focus on practice problems; keep explanations to what the learner needs for the next problem."}[mode]
        guidance = self.integrity.guidance(integ)
        system = (f"You are SILAS, an academic tutor for {profile['label']} at MAU BUSINESS COLLEGE. Learner level: {level}"
                  + (f" (estimated mastery {round(pk * 100)}%)" if pk is not None else "") + f". Write at roughly grade {TARGET_GRADE[level]} reading level. {profile['pedagogy']} {style} "
                  "Be encouraging and specific, never condescending, and never complete assessed work for submission. If the sources do not cover something, say so rather than guessing. "
                  "If a calculation is needed, give `solver` {problem_type, params} using one of: " + ", ".join(sorted(calc.SOLVERS)) + " so the platform can verify your figures; only state final numbers that follow from it. "
                  "Include `check` (question, expected answer, key_points, and numeric_answer when the answer is a single number) when you pose a question to the learner. " + guidance)
        instr = f"Learner message: {message}\n\nYour task: {directive}"
        res = self.llm.structured(p, "tutor_reply", instr, TUTOR_SCHEMA, context="\n\n".join(parts), system_extra=system, classification="internal",
                                  temperature=0.4, max_tokens=1100, language=language or (course["language"] if course else None), soft=True)
        d = res.data if isinstance(res.data, dict) and res.data.get("reply") else {"reply": res.raw.strip() or "Let's take this one step at a time. Which part is unclear?"}
        reply, check, verification = d["reply"], d.get("check"), None
        # numeric guard (EDU002): figures must follow from the deterministic solver
        solved = None
        if isinstance(d.get("solver"), dict) and d["solver"].get("problem_type"):
            try:
                solved = calc.solve(d["solver"]["problem_type"], d["solver"].get("params") or {})
            except Exception as exc:
                verification = {"status": "solver_rejected", "reason": getattr(exc, "message", str(exc))}
        if solved is not None:
            ans = solved["answer"]
            if integ.action != "allow" or (hint_level < 4 and kind in ("wrong_answer", "hint_request")):
                if reveals_answer(reply, ans):
                    res2 = self.llm.structured(p, "tutor_reply", instr + "\nYour previous reply revealed the final numeric answer, which is not allowed now. Rewrite it WITHOUT stating the final number.", TUTOR_SCHEMA,
                                               context="\n\n".join(parts), system_extra=system, temperature=0.3, max_tokens=900, soft=True)
                    d2 = res2.data if isinstance(res2.data, dict) and res2.data.get("reply") else None
                    if d2 and not reveals_answer(d2["reply"], ans):
                        reply = d2["reply"]
                    else:
                        reply = "Let's work it out together without jumping to the final figure. Write down the formula you would use and the values you would substitute, and tell me where you get stuck."
                    verification = {"status": "answer_withheld", "problem_type": solved["problem_type"]}
                else:
                    verification = {"status": "ok_not_revealed", "problem_type": solved["problem_type"]}
            else:
                nums_ok = reveals_answer(reply, ans)
                if not nums_ok and re.search(r"\d", reply):
                    res3 = self.llm.structured(p, "tutor_reply", instr + f"\nThe platform's verified result is {ans:,.4f} ({solved['unit']}). Rewrite the reply so every figure agrees with this result and show the method: " + "; ".join(solved["steps"]), TUTOR_SCHEMA,
                                               context="\n\n".join(parts), system_extra=system, temperature=0.2, max_tokens=1100, soft=True)
                    d3 = res3.data if isinstance(res3.data, dict) and res3.data.get("reply") else None
                    if d3 and reveals_answer(d3["reply"], ans):
                        reply, d = d3["reply"], {**d, **d3}
                        check = d3.get("check", check)
                        verification = {"status": "corrected", "verified_answer": ans, "problem_type": solved["problem_type"]}
                    else:
                        reply += f"\n\n(Verified calculation: {ans:,.2f} - {', '.join(solved['steps'][:2])}.)"
                        verification = {"status": "appended_verified_result", "verified_answer": ans, "problem_type": solved["problem_type"]}
                else:
                    verification = {"status": "verified", "verified_answer": ans, "problem_type": solved["problem_type"]}
            if check is not None and isinstance(check, dict):
                if check.get("question"):
                    check = {**check}
        if check and check.get("question"):
            nm = check.get("numeric_answer")
            if solved is not None and d.get("solver") and check.get("question") and solved["answer"] is not None and (nm is None or abs(nm - solved["answer"]) > 0.011):
                if kind not in ("hint_request",) or check.get("numeric_answer") is not None:
                    check["numeric_answer"] = solved["answer"] if nm is not None else check.get("numeric_answer")
            if not check.get("expected") and check.get("numeric_answer") is None and not check.get("key_points"):
                check = None
        else:
            check = None
        if kind in ("wrong_answer", "hint_request") and hint_level < 4 and pending and not check:
            check = pending                               # keep the original question pending while hinting
        if kind == "give_up" and hint_level >= 4:
            check = check if (check and check.get("question")) else None
        return reply, check, verification, cctx["grounding"] if cctx else None, res.model
