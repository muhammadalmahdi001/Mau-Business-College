"""Batch 48: AI001-AI026, the role-play personas. No model is involved anywhere.

ONE seeded rule engine drives every persona; a persona is data (who they are, their tone, what would satisfy them, what irritates them, the facts
of their situation). The student types a message; the engine recognises what it does (greeting, empathy, question, a remedy such as refund or
payment, a concrete commitment, a threat) by word patterns, moves the persona's mood, and answers from a template that only quotes the session's own
facts (names, amounts, days) generated from the seed. The same (persona, seed, messages) always gives the same replies.

A session ends when the persona is satisfied (RESOLVED), runs out of patience (WALKED_OUT), after MAX_TURNS, or when the student closes it.
The practice score (0-100, six dimensions) is formative: it counts what the student did, cannot judge whether a remedy was commercially wise, and
NEVER reaches competency evidence or a decision (AI048). AI006: any session can be started as ASSESSED, which gives staff an observation sheet of
the transcript and the checks; the assessor still records any judgement through the normal assessment routes.
AI026 (scenario director) is `director_plan`: a seeded list of suggested events a trainer may use; it creates nothing.
Money is integer minor units. Nothing here posts to a ledger.
"""

import random
import re
import secrets

from ..audit import record
from ..db import now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require_institution
from . import ai_model

MAX_TURNS = 10
MAX_TEXT = 1000
NAMES = (
    "Achieng",
    "Wanjiru",
    "Otieno",
    "Kamau",
    "Mwangi",
    "Naliaka",
    "Barasa",
    "Chebet",
    "Mutua",
    "Akinyi",
    "Kiprono",
    "Njeri",
)
ITEMS = (
    "office chairs",
    "printer toner cartons",
    "ream packs of A4 paper",
    "steel shelving units",
    "desk lamps",
    "network cables",
)
TONES = {
    "warm": (3, 2),
    "brisk": (2, 3),
    "formal": (2, 2),
    "tough": (1, 4),
}  # tone -> (mood gained for good moves, mood lost for bad moves)

INTENTS = (  # first match wins within a group; a message can carry several intents
    (
        "threat",
        r"\b(sue|lawyer|stupid|idiot|shut up|useless|incompetent|not my problem)\b",
    ),
    (
        "greet",
        r"\b(hello|hi|good (morning|afternoon|evening)|welcome|thank you for (calling|coming|your time))\b",
    ),
    (
        "empathy",
        r"\b(sorry|apolog\w*|understand|appreciate|thank\w*|frustrat\w*|inconvenience)\b",
    ),
    ("refund", r"\b(refund\w*|credit note|money back|reimburs\w*)\b"),
    ("replace", r"\b(replac\w*|exchange|resend|re-?deliver\w*|make good|repair)\b"),
    (
        "discount",
        r"\b(discount\w*|reduc\w*|lower the price|price cut|special price|rebate)\b",
    ),
    ("payment", r"\b(pay\w*|instal+ments?|settle\w*|transfer\w*|cheque|remit\w*)\b"),
    (
        "info",
        r"\b(explain\w*|polic(y|ies)|procedure|terms|evidence|document\w*|records?|report\w*|figures?|statement|schedule|plan)\b",
    ),
    (
        "commit",
        r"(\bby (monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|end of|next)\b|\bwithin \d+|\bin \d+ (hour|day|week)s?\b|\bon the \d{1,2}(st|nd|rd|th)\b|\bon \d{1,2}[/-]\d{1,2}\b|\bbefore \w+)",
    ),
)
INTENT_RE = [(k, re.compile(p, re.I)) for k, p in INTENTS]
OVERPROMISE = re.compile(
    r"\b(guarantee\w*|promise\w*|100\s*%|definitely|no problem at all|whatever you want|anything you (want|need))\b",
    re.I,
)
FILLER = re.compile(r"^\W*(ok|okay|yes|no|hmm|fine|k|sure)\W*$", re.I)

# code, key, title, tone, wants (any of these remedies resolves it, together with a commitment), irritant, situation template, opening line
# Placeholders: {name} {item} {qty} {days} {amount} {ref}
P = [
    (
        "AI001",
        "customer",
        "AI Customer",
        "brisk",
        ("refund", "replace", "discount"),
        "delay",
        "ordered {qty} {item}, ref {ref}, which arrived {days} days late",
        "Hello, I am {name}. My order {ref} of {qty} {item} came {days} days late.",
    ),
    (
        "AI002",
        "supplier",
        "AI Supplier",
        "formal",
        ("payment", "info"),
        "vagueness",
        "invoice {ref} for {amount} is {days} days overdue",
        "Good day, {name} from the supplier. Invoice {ref} for {amount} is {days} days overdue.",
    ),
    (
        "AI003",
        "manager",
        "AI Manager",
        "brisk",
        ("info",),
        "excuses",
        "the monthly report was due {days} days ago",
        "{name} here. The monthly report was due {days} days ago. What happened?",
    ),
    (
        "AI004",
        "employee",
        "AI Employee",
        "warm",
        ("payment", "info"),
        "dismissal",
        "worked {days} extra days and has not been paid for them",
        "Hello, I am {name}. I worked {days} extra days and it is not on my pay slip.",
    ),
    (
        "AI005",
        "client",
        "AI Client",
        "formal",
        ("info", "discount"),
        "surprises",
        "wants to change the scope of job {ref} after quote {amount}",
        "I am {name}. I would like to change the scope of job {ref}, quoted at {amount}.",
    ),
    (
        "AI007",
        "company_manager",
        "AI Company Manager",
        "formal",
        ("info", "payment"),
        "vagueness",
        "asks why the company's costs rose and wants a plan within {days} days",
        "{name}, managing director. Costs rose this quarter. I need a plan within {days} days.",
    ),
    (
        "AI008",
        "finance_manager",
        "AI Finance Manager",
        "brisk",
        ("info", "payment"),
        "guessing",
        "needs the cash position and a payment plan for {amount} due in {days} days",
        "{name}, finance. I need the cash position and how we will cover {amount} due in {days} days.",
    ),
    (
        "AI009",
        "accountant",
        "AI Accountant",
        "warm",
        ("info", "replace"),
        "carelessness",
        "found that entry {ref} for {amount} may be posted to the wrong account",
        "Hi, {name} in accounts. Entry {ref} for {amount} looks posted to the wrong account.",
    ),
    (
        "AI010",
        "hr_manager",
        "AI HR Manager",
        "formal",
        ("info", "payment"),
        "informality",
        "has a leave and overtime query for {qty} staff and wants it answered in {days} days",
        "{name}, HR. I have an overtime query for {qty} staff and need an answer in {days} days.",
    ),
    (
        "AI011",
        "sales_rep",
        "AI Sales Representative",
        "brisk",
        ("discount", "info"),
        "delay",
        "needs approval to discount quote {ref} of {amount} to close a sale",
        "{name}, sales. A customer wants a discount on quote {ref} of {amount}. Can I give it?",
    ),
    (
        "AI012",
        "procurement_officer",
        "AI Procurement Officer",
        "formal",
        ("info", "payment"),
        "vagueness",
        "is comparing suppliers for {qty} {item} and needs a decision in {days} days",
        "{name}, procurement. We need to choose a supplier for {qty} {item} within {days} days.",
    ),
    (
        "AI013",
        "service_officer",
        "AI Customer Service Officer",
        "warm",
        ("info", "replace", "refund"),
        "dismissal",
        "has {qty} open complaints about {item} and needs direction",
        "{name}, customer service. I have {qty} complaints about {item}. How should I handle them?",
    ),
    (
        "AI014",
        "auditor",
        "AI Auditor",
        "tough",
        ("info",),
        "evasion",
        "asks for support for entry {ref} of {amount} within {days} days",
        "{name}, auditor. I need support for entry {ref} of {amount} within {days} days.",
    ),
    (
        "AI015",
        "consultant",
        "AI Business Consultant",
        "warm",
        ("info", "discount"),
        "vagueness",
        "reviews pricing for {item} and asks about your costs and margin",
        "{name}, consultant. Walk me through how you price {item}.",
    ),
    (
        "AI018",
        "employee_actor",
        "AI Employee Actor",
        "warm",
        ("empathy", "info"),
        "dismissal",
        "is unhappy about the rota and asks for {days} days' notice of changes",
        "{name} here. The rota changed again with no notice. Can we talk?",
    ),
    (
        "AI019",
        "client_actor",
        "AI Client Actor",
        "tough",
        ("info", "discount", "replace"),
        "delay",
        "disputes the quality of {qty} {item} delivered under {ref}",
        "{name}. The {item} under {ref} are not what we agreed.",
    ),
    (
        "AI020",
        "investor",
        "AI Investor Actor",
        "tough",
        ("info",),
        "guessing",
        "will consider {amount} if you show your figures and a plan within {days} days",
        "{name}, investor. Why should I put {amount} into this business?",
    ),
    (
        "AI021",
        "regulator",
        "AI Regulator Simulation",
        "formal",
        ("info",),
        "evasion",
        "requires records for filing {ref} within {days} days",
        "{name}, simulated regulator. Records for filing {ref} are required within {days} days.",
    ),
    (
        "AI022",
        "interviewer",
        "AI Interviewer",
        "formal",
        ("info",),
        "vagueness",
        "is interviewing you for an accounts assistant post",
        "Good morning, I am {name}. Tell me about your experience with records and reconciliations.",
    ),
    (
        "AI023",
        "meeting",
        "AI Meeting Participant",
        "brisk",
        ("info", "payment"),
        "rambling",
        "attends the meeting on {ref} and wants decisions and dates",
        "{name}. Before we close, what is decided on {ref} and by when?",
    ),
    (
        "AI024",
        "audience",
        "AI Presentation Audience",
        "formal",
        ("info",),
        "vagueness",
        "heard your proposal for {amount} and has questions about the figures",
        "{name} from the audience. How did you arrive at {amount}?",
    ),
    (
        "AI025",
        "complainant",
        "AI Customer Complaint Actor",
        "tough",
        ("refund", "replace", "discount"),
        "dismissal",
        "complains about {qty} {item}, ref {ref}, delivered {days} days late and damaged",
        "{name}. I am very unhappy. {qty} {item}, ref {ref}, came {days} days late and damaged.",
    ),
]
CAT = {
    p[0]: dict(
        code=p[0],
        key=p[1],
        title=p[2],
        tone=p[3],
        wants=p[4],
        irritant=p[5],
        situation=p[6],
        opening=p[7],
    )
    for p in P
}
BY_KEY = {v["key"]: v for v in CAT.values()}
ASSESSED_CODE = "AI006"

SAYS = {
    "greet": ("Hello.", "Good day.", "Right, let us begin."),
    "empathy_ok": (
        "Thank you, I appreciate that.",
        "That helps. Thank you.",
        "Good, at least you are listening.",
    ),
    "question_ok": (
        "Let me answer that: the facts are as I said, {facts}.",
        "To be clear: {facts}.",
        "As I said, {facts}.",
    ),
    "remedy_ok": (
        "That is something I can work with.",
        "Yes, that would address it.",
        "That is a reasonable offer.",
    ),
    "remedy_wrong": (
        "That is not what I asked for. What I need is closer to: {wants}.",
        "I do not think that solves it. I was expecting {wants}.",
        "Not quite. Think about {wants}.",
    ),
    "commit_ok": (
        "Good. Please confirm that date in writing.",
        "Agreed, I will hold you to that.",
        "Fine, that timeline works.",
    ),
    "commit_missing": (
        "I need a date or a time frame, not just words.",
        "When exactly will that happen?",
        "Give me a concrete time, please.",
    ),
    "threat": (
        "That tone does not help either of us.",
        "I will not be spoken to like that.",
        "Let us keep this professional.",
    ),
    "over": (
        "Be careful what you promise; can you really deliver that?",
        "That sounds too good to be true. How will you do it?",
    ),
    "filler": ("Could you say more than that?", "I need a proper answer, please."),
    "offtopic": (
        "I am not sure that answers my point. My issue is that {situation}.",
        "Let us go back to the matter: {situation}.",
    ),
    "irritant_delay": ("I have been waiting long enough.",),
    "irritant_vagueness": ("Please be specific.",),
    "irritant_excuses": ("I am not interested in excuses.",),
    "irritant_dismissal": ("Please do not brush this off.",),
    "irritant_surprises": ("I do not like surprises.",),
    "irritant_guessing": ("Do not guess; use figures.",),
    "irritant_carelessness": ("I would like care taken here.",),
    "irritant_informality": ("Please keep it professional.",),
    "irritant_evasion": ("That avoids my question.",),
    "irritant_rambling": ("Please be brief.",),
    "close_ok": (
        "Thank you. We are done, then.",
        "Good. I will note that and we can close.",
        "That settles it for me.",
    ),
    "close_bad": (
        "I am leaving this unresolved and will take it further.",
        "This conversation has not helped. I am ending it.",
    ),
    "walk": ("I am ending this conversation now.", "I have heard enough. Goodbye."),
}


def _m(x):
    return f"{x // 100:,}.{x % 100:02d}"


def _facts(seed, key):
    r = random.Random(f"{seed}:persona:{key}")
    return {
        "name": r.choice(NAMES),
        "item": r.choice(ITEMS),
        "qty": r.randint(3, 40),
        "days": r.randint(2, 21),
        "amount": _m(r.randint(20, 900) * 1000),
        "ref": f"{key[:3].upper()}-{r.randint(1000, 9999)}",
        "hours": r.randint(4, 30),
    }


def _intents(text):
    return [k for k, rx in INTENT_RE if rx.search(text)] + (
        ["question"]
        if "?" in text
        or re.match(r"\s*(what|when|how|why|could you|can you|would you)\b", text, re.I)
        else []
    )


class PersonaService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    # ---- catalogue ---------------------------------------------------------------------------------------------
    def catalogue(self, actor):
        require_institution(actor)
        out = [
            {
                "code": p["code"],
                "key": p["key"],
                "title": p["title"],
                "tone": p["tone"],
                "likes": list(p["wants"]),
                "irritated_by": p["irritant"],
            }
            for p in CAT.values()
        ]
        out.append(
            {
                "code": ASSESSED_CODE,
                "key": "assessed",
                "title": "AI Roleplay Assessment",
                "tone": "any",
                "note": "Start any persona with assessed=true: staff then get an observation sheet. The assessor decides; the persona never does.",
            }
        )
        out.append(
            {
                "code": "AI026",
                "key": "director",
                "title": "AI Scenario Director",
                "tone": "n/a",
                "note": "POST /scenario-director/plan returns suggested events; it creates nothing.",
            }
        )
        return out

    # ---- sessions ----------------------------------------------------------------------------------------------
    def _human(self, actor):
        if actor.kind != "human":
            raise Forbidden("role-plays are practised by people")
        inst = require_institution(actor)
        if not self.v.settings.ai_enabled(inst):
            raise Forbidden("AI features are switched off for this institution")
        return inst

    def _session(self, actor, sid, write=False):
        inst = require_institution(actor)
        s = self.db.one(
            "SELECT * FROM persona_sessions WHERE id=? AND institution_id=?",
            (sid, inst),
        )
        if not s:
            raise NotFound("persona session")
        self.v.company._company(actor, s["company_id"], write=write)
        if actor.role == "student" and s["student_id"] != actor.user_id:
            raise NotFound("persona session")
        return s

    def _view(self, s, turns=None):
        p = CAT[s["persona_key_code"]]
        out = {
            "id": s["id"],
            "company_id": s["company_id"],
            "persona": p["key"],
            "code": p["code"],
            "title": p["title"],
            "tone": p["tone"],
            "status": s["status"],
            "turns_used": s["turns"],
            "turns_left": 0 if s["status"] != "OPEN" else MAX_TURNS - s["turns"],
            "mood": s["mood"],
            "assessed": bool(s["assessed"]),
            "situation": p["situation"].format(**_facts(s["seed"], p["key"])),
            "score": s["score"],
            "method": "rule-based, no model",
        }
        if turns is not None:
            out["transcript"] = turns
        if s["status"] != "OPEN":
            out["wanted"] = list(p["wants"])
        return out

    def start(self, actor, company_id, persona, seed=None, assessed=False):
        inst = self._human(actor)
        if self.v.secctl.withdrawn(actor.user_id, "ai_practice"):
            raise Forbidden(
                "you withdrew consent for AI practice; record consent again (purpose ai_practice) to use role-plays"
            )
        self.v.company._company(actor, company_id, write=True)
        p = BY_KEY.get(persona)
        if not p:
            raise ValidationFailed("unknown persona: " + ", ".join(sorted(BY_KEY)))
        if assessed and actor.role == "student":
            pass  # a student may be observed; only staff read the sheet
        if seed is None:
            seed = secrets.randbelow(2**31)
        if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 2**31:
            raise ValidationFailed("seed must be a whole number from 0 to 2147483647")
        f = _facts(seed, p["key"])
        with self.db.tx():
            sid = self.db.insert(
                "persona_sessions",
                institution_id=inst,
                company_id=company_id,
                student_id=actor.user_id,
                persona_key_code=p["code"],
                seed=seed,
                assessed=1 if assessed else 0,
                status="OPEN",
                mood=5,
                turns=0,
                flags="[]",
                created_at=now(),
            )
            self.db.insert(
                "persona_turns",
                session_id=sid,
                turn_no=0,
                speaker="PERSONA",
                text=p["opening"].format(**f),
                intents="[]",
                mood_after=5,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "persona.start",
                "persona_session",
                sid,
                {"persona": p["key"], "assessed": bool(assessed)},
            )
        return self.get(actor, sid)

    def say(self, actor, sid, text):
        s = self._session(actor, sid, write=True)
        if s["student_id"] != actor.user_id:
            raise NotFound("persona session")
        if s["status"] != "OPEN":
            raise Conflict(
                f"the conversation is {s['status'].lower().replace('_', ' ')}"
            )
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT:
            raise ValidationFailed(f"text required, at most {MAX_TEXT} characters")
        import json

        text = text.strip()
        p = CAT[s["persona_key_code"]]
        gain, loss = TONES[p["tone"]]
        f = _facts(s["seed"], p["key"])
        r = random.Random(f"{s['seed']}:say:{s['turns']}")
        pick = lambda k: r.choice(SAYS[k]).format(
            wants=" or ".join(p["wants"]),
            situation=p["situation"].format(**f),
            facts=p["situation"].format(**f),
        )
        seen = json.loads(
            s["flags"]
        )  # accumulated achievements: greet, empathy, question, remedy, commit, over, threat, offtopic
        rule_it = _intents(text)
        it, engine, over_model, unwise = rule_it, "rules", False, False
        if self.v.models.available(
            s["institution_id"]
        ):  # batch 52: a real model reads what the message DOES; the rules above remain the fallback
            earlier = [
                t["text"]
                for t in self.db.all(
                    "SELECT text FROM persona_turns WHERE session_id=? AND speaker='STUDENT' ORDER BY turn_no",
                    (sid,),
                )
            ]
            sem = ai_model.read_intents(self.v.models, actor, p, f, earlier, text)
            if sem:
                it = sorted(
                    set(sem["intents"]) | ({"threat"} if "threat" in rule_it else set())
                )
                over_model, unwise, engine = (
                    sem["over_promise"],
                    sem["unwise_remedy"],
                    "model:" + sem["model"],
                )
        mood, parts, status = s["mood"], [], "OPEN"
        good_remedy = [
            i
            for i in it
            if i in p["wants"] or (i == "empathy" and "empathy" in p["wants"])
        ]
        if (
            unwise
        ):  # an offer that would clearly lose the business money is not a good remedy
            good_remedy = []
        if "threat" in it:
            mood -= loss + 1
            parts.append(pick("threat"))
            seen.append("threat")
        elif FILLER.match(text):
            mood -= 1
            parts.append(pick("filler"))
            seen.append("filler")
        else:
            if "greet" in it:
                if "greet" not in seen:
                    parts.append(pick("greet"))
                seen.append("greet")
            if "empathy" in it:
                mood += gain if "empathy" not in seen else 0
                parts.append(pick("empathy_ok"))
                seen.append("empathy")
            if "question" in it:
                mood += 1 if "question" not in seen else 0
                parts.append(pick("question_ok"))
                seen.append("question")
            remedies = [
                i
                for i in it
                if i in ("refund", "replace", "discount", "payment", "info")
            ]
            if remedies:
                if good_remedy:
                    mood += gain
                    parts.append(pick("remedy_ok"))
                    seen.append("remedy")
                else:
                    mood -= 1
                    parts.append(pick("remedy_wrong"))
            if "commit" in it:
                if good_remedy or "remedy" in seen:
                    mood += gain
                    parts.append(pick("commit_ok"))
                    seen.append("commit")
                else:
                    mood += 0
                    parts.append(pick("remedy_wrong"))
            elif good_remedy and "commit" not in seen:
                parts.append(pick("commit_missing"))
            if OVERPROMISE.search(text) or over_model or unwise:
                mood -= 1
                parts.append(pick("over"))
                seen.append("over")
            if not it or (not parts):
                mood -= 1
                parts.append(pick("offtopic"))
                seen.append("offtopic")
        if p["irritant"] == "delay" and not good_remedy and s["turns"] >= 2:
            mood -= 1
            parts.append(r.choice(SAYS["irritant_delay"]))
        elif (
            p["irritant"] in ("vagueness", "guessing", "evasion")
            and len(text.split()) < 4
            and not FILLER.match(text)
        ):
            mood -= 1
            parts.append(r.choice(SAYS["irritant_" + p["irritant"]]))
        mood = max(0, min(10, mood))
        done = "remedy" in seen and "commit" in seen
        rn = s["turns"] + 1
        if done and mood >= 5:
            status = "RESOLVED"
            parts.append(pick("close_ok"))
        elif mood <= 0:
            status = "WALKED_OUT"
            parts.append(pick("walk"))
        elif rn >= MAX_TURNS:
            status = "UNRESOLVED"
            parts.append(pick("close_bad"))
        reply = " ".join(parts)[:900]
        score = (
            self._score(seen, text, s["turns"], status, p)[0]
            if status != "OPEN"
            else None
        )
        with self.db.tx():
            self.db.insert(
                "persona_turns",
                session_id=sid,
                turn_no=rn * 2 - 1,
                speaker="STUDENT",
                text=text,
                intents=json.dumps(it),
                mood_after=mood,
                created_at=now(),
            )
            self.db.insert(
                "persona_turns",
                session_id=sid,
                turn_no=rn * 2,
                speaker="PERSONA",
                text=reply,
                intents="[]",
                mood_after=mood,
                created_at=now(),
            )
            self.db.run(
                "UPDATE persona_sessions SET turns=?, mood=?, status=?, flags=?, score=?, closed_at=? WHERE id=?",
                (
                    rn,
                    mood,
                    status,
                    json.dumps(seen),
                    score,
                    now() if status != "OPEN" else None,
                    sid,
                ),
            )
            record(
                self.db,
                actor,
                "persona.say",
                "persona_session",
                sid,
                {"turn": rn, "intents": it, "status": status, "engine": engine},
            )
        return {**self.get(actor, sid), "persona_says": reply, "engine": engine}

    def _score(self, seen, text, turns, status, p):
        """Six dimensions of 0-100/6 each, from what the student did across the whole conversation. Formative only."""
        had = lambda k: k in seen
        engaged = had("remedy") or had(
            "question"
        )  # avoiding faults earns nothing from a student who did nothing
        dims = {
            "courtesy": (17 if had("greet") or had("empathy") else 4)
            - (8 if had("threat") else 0),
            "listening": 17 if had("question") else 5,
            "relevant remedy": 17 if had("remedy") else 3,
            "concrete commitment": 17 if had("commit") else 2,
            "no over-promising": (16 if not had("over") else 4) if engaged else 0,
            "stayed on topic": max(
                0, 16 - 4 * seen.count("offtopic") - 2 * seen.count("filler")
            )
            if engaged
            else 0,
        }
        dims = {k: max(0, v) for k, v in dims.items()}
        return min(100, sum(dims.values())), dims

    def close(self, actor, sid):
        s = self._session(actor, sid, write=True)
        if s["student_id"] != actor.user_id:
            raise NotFound("persona session")
        if s["status"] != "OPEN":
            raise Conflict("the conversation is already closed")
        import json

        p = CAT[s["persona_key_code"]]
        score = self._score(json.loads(s["flags"]), "", s["turns"], "ABANDONED", p)[0]
        with self.db.tx():
            self.db.run(
                "UPDATE persona_sessions SET status='ABANDONED', score=?, closed_at=? WHERE id=?",
                (score, now(), sid),
            )
            record(self.db, actor, "persona.close", "persona_session", sid, {})
        return self.get(actor, sid)

    def get(self, actor, sid):
        s = self._session(actor, sid)
        turns = self.db.all(
            "SELECT turn_no,speaker,text,mood_after,created_at FROM persona_turns WHERE session_id=? ORDER BY turn_no",
            (sid,),
        )
        return self._view(s, turns)

    def list(self, actor, company_id):
        inst = require_institution(actor)
        self.v.company._company(actor, company_id)
        q, a = (
            "SELECT * FROM persona_sessions WHERE institution_id=? AND company_id=?",
            [inst, company_id],
        )
        if actor.role == "student":
            q += " AND student_id=?"
            a.append(actor.user_id)
        return [
            self._view(s) for s in self.db.all(q + " ORDER BY created_at DESC, id", a)
        ]

    # ---- AI006 observation sheet (staff) ---------------------------------------------------------------------------
    def observation(self, actor, sid):
        from ..security import require

        require(actor, "assessment.read_all")
        s = self._session(actor, sid)
        if not s["assessed"]:
            raise Conflict("this conversation was not started as an assessed role-play")
        if s["status"] == "OPEN":
            raise Conflict("the role-play is still in progress")
        return self.observation_sheet(s)

    def observation_sheet(self, s):
        """The sheet for a closed assessed session row (no permission check: callers decide who may see it)."""
        import json

        sid = s["id"]
        p = CAT[s["persona_key_code"]]
        seen = json.loads(s["flags"])
        _, dims = self._score(seen, "", s["turns"], s["status"], p)
        checks = [
            (
                "Opened politely (greeting or empathy)",
                "greet" in seen or "empathy" in seen,
            ),
            ("Asked a question", "question" in seen),
            ("Offered a remedy the persona wanted", "remedy" in seen),
            ("Gave a concrete date or time frame", "commit" in seen),
            ("Did not over-promise", "over" not in seen),
            ("Stayed civil", "threat" not in seen),
        ]
        turns = self.db.all(
            "SELECT turn_no,speaker,text FROM persona_turns WHERE session_id=? ORDER BY turn_no",
            (sid,),
        )
        return {
            "session": self._view(s),
            "dimensions": dims,
            "checks": [{"check": c, "seen": ok} for c, ok in checks],
            "transcript": turns,
            "note": "Observation only. The persona and the score decide nothing; record any judgement through the assessment routes.",
        }

    # ---- AI026 scenario director -----------------------------------------------------------------------------------
    POOL = (
        ("A key delivery arrives late", "supplier", "inventory"),
        ("A customer disputes an invoice", "customer", "receivables"),
        ("An employee raises an unpaid overtime query", "employee", "payroll"),
        ("The auditor asks for support for a large entry", "auditor", "ledger"),
        ("An investor asks for a cash forecast", "investor", "treasury"),
        ("A regulator asks for records within days", "regulator", "tax"),
        ("A supplier raises prices", "supplier", "purchases"),
        ("A complaint about damaged goods", "complainant", "sales"),
    )

    def director_plan(self, actor, seed=None, events=4, days=30):
        from ..security import require

        require(actor, "assessment.read_all")
        require_institution(actor)
        if seed is None:
            seed = secrets.randbelow(2**31)
        if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 2**31:
            raise ValidationFailed("seed must be a whole number from 0 to 2147483647")
        for nm, val, lo, hi in (("events", events, 1, 8), ("days", days, 7, 120)):
            if not isinstance(val, int) or isinstance(val, bool) or not lo <= val <= hi:
                raise ValidationFailed(f"{nm} must be a whole number from {lo} to {hi}")
        r = random.Random(f"{seed}:director")
        pool = list(self.POOL)
        r.shuffle(pool)
        picks = sorted(r.sample(range(1, days + 1), events))
        plan = [
            {
                "day": d,
                "event": t,
                "persona": pk,
                "area": area,
                "difficulty": r.choice(("EASY", "MEDIUM", "HARD")),
            }
            for d, (t, pk, area) in zip(picks, pool)
        ]
        return {
            "seed": seed,
            "days": days,
            "events": plan,
            "method": "rule-based, no model",
            "note": "A suggestion for a trainer. Nothing is created or posted.",
        }
