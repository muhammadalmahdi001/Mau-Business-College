"""Batch 31: AI029-AI035 as rule-based assistants. No model is involved, so nothing here can invent a fact: every sentence a summary shows is a
sentence of the source, every figure is counted from the data, and every output says how it was produced.

All of them only ADVISE. Nothing here decides an assessment, posts to a ledger, changes a score or sends anything. Each output is kept as a record
(`assist_outputs`) that staff can accept or reject; students see only their own. The institution's AI kill switch (AI060) applies to all of them.

AI031 classify_evidence  - which competencies a piece of text looks like evidence for (vocabulary overlap), top few, with the matched words.
AI032 summarise_evidence - extractive summary: whole sentences of the source, in source order, never rewritten.
AI033 rubric_check       - per rubric criterion: SEEN / PARTLY / NOT_SEEN from word overlap. It cannot judge whether the work is correct.
AI034 score_conversation - six 0-5 dimensions from a student's side of an AI conversation (courtesy, questions, figures, commitment, tone, length).
AI035 analyse_decisions  - a completed scenario run, stage by stage: what was chosen, what was possible, where the gap was. Completed runs only.
AI029 socratic_questions - questions about a stage or a finished run. Never states which option is best.
AI030 feedback_draft     - a DRAFT feedback note for an assessor, built from AI033 and AI032. The assessor edits it and records the real feedback.
"""

import re

from ..audit import record
from ..db import dumps, loads, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require, require_institution

from . import ai_model

METHOD = "rule-based, no model"
DISCLOSURE = "Produced by fixed rules, not by a person or a model. It is a suggestion; check it against the evidence."
STOP = set(
    "a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its may me more my no not of on or our "
    "she should so some than that the their them then there these they this to too us was we were what when which who will with would you your".split()
)
WORD = re.compile(r"[a-z][a-z0-9']{2,}")
NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")
HOSTILE = {
    "stupid",
    "idiot",
    "useless",
    "shut",
    "damn",
    "hate",
    "liar",
    "rubbish",
    "nonsense",
    "incompetent",
}
KINDS = (
    "CLASSIFY",
    "SUMMARY",
    "RUBRIC",
    "CONVERSATION",
    "DECISIONS",
    "SOCRATIC",
    "FEEDBACK",
    "SOCRATIC_REPLY",
)
MAX_TEXT = 20000


def tokens(text):
    out = []
    for w in WORD.findall((text or "").lower()):
        w = w.strip("'")
        for suf in ("ing", "ed", "es", "s"):
            if len(w) > len(suf) + 3 and w.endswith(suf):
                w = w[: -len(suf)]
                break
        if w not in STOP:
            out.append(w)
    return out


def sentences(text):
    parts = re.split(r"(?<=[.!?])\s+|\n+", text or "")
    return [p.strip() for p in parts if len(p.strip()) >= 8]


def _plain(content):
    """Evidence is plain text, or JSON captured from a scenario run; JSON is turned into short factual sentences (only values that are there)."""
    s = (content or "").strip()
    if not s.startswith("{"):
        return s
    try:
        d = loads(s)
    except Exception:
        return s
    if not isinstance(d, dict):
        return s
    out = []
    for k, v in d.items():
        if (
            isinstance(v, (str, int, float))
            and not isinstance(v, bool)
            and str(v).strip()
        ):
            out.append(f"{k.replace('_', ' ').capitalize()}: {v}.")
        elif isinstance(v, list):
            out.append(f"{k.replace('_', ' ').capitalize()}: {len(v)} item(s).")
    return "\n".join(out)


class AssistService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    # ---- common ----------------------------------------------------------------------------------------------------------
    def _gate(self, actor):
        inst = require_institution(actor)
        if actor.kind != "human":
            raise Forbidden("assistants are for people")
        if not self.v.settings.ai_enabled(inst):
            raise Forbidden("AI features are switched off for this institution")
        return inst

    @staticmethod
    def _staff(actor):
        return actor.can("assessment.read_all")

    def _save(self, actor, kind, subject_type, subject_id, payload):
        inst = actor.institution_id
        with self.db.tx():
            oid = self.db.insert(
                "assist_outputs",
                institution_id=inst,
                kind=kind,
                subject_type=subject_type,
                subject_id=subject_id or "",
                requested_by=actor.user_id,
                payload=dumps(payload),
                status="PROPOSED",
                created_at=now(),
            )
            record(
                self.db,
                actor,
                f"assist.{kind.lower()}",
                "assist_output",
                oid,
                {"subject": subject_id},
            )
        return {
            **payload,
            "output_id": oid,
            "status": "PROPOSED",
            "method": METHOD,
            "disclosure": DISCLOSURE,
            "ai_generated": True,
        }

    def list_outputs(self, actor, kind=None, status=None, limit=100):
        inst = require_institution(actor)
        if kind is not None and kind not in KINDS:
            raise ValidationFailed("kind must be one of " + ", ".join(KINDS))
        if status is not None and status not in ("PROPOSED", "ACCEPTED", "REJECTED"):
            raise ValidationFailed("status must be PROPOSED, ACCEPTED or REJECTED")
        sql, a = "SELECT * FROM assist_outputs WHERE institution_id=?", [inst]
        if not self._staff(actor):
            sql, a = sql + " AND requested_by=?", a + [actor.user_id]
        if kind:
            sql, a = sql + " AND kind=?", a + [kind]
        if status:
            sql, a = sql + " AND status=?", a + [status]
        rows = self.db.all(
            sql + " ORDER BY created_at DESC, id LIMIT ?",
            tuple(a + [max(1, min(int(limit), 500))]),
        )
        for r in rows:
            r["payload"] = loads(r["payload"])
        return rows

    def decide(self, actor, output_id, accept, note=""):
        """Staff accept or reject an output. Accepting records that a person looked at it; it changes nothing else."""
        inst = require_institution(actor)
        if actor.role == "student" or not self._staff(actor):
            raise Forbidden("only staff can accept or reject an assistant's output")
        r = self.db.one(
            "SELECT * FROM assist_outputs WHERE id=? AND institution_id=?",
            (output_id, inst),
        )
        if not r:
            raise NotFound("output")
        if r["status"] != "PROPOSED":
            raise Conflict(f"already {r['status'].lower()}")
        if not isinstance(accept, bool):
            raise ValidationFailed("accept must be true or false")
        with self.db.tx():
            self.db.run(
                "UPDATE assist_outputs SET status=?, decided_by=?, decided_at=?, note=? WHERE id=?",
                (
                    "ACCEPTED" if accept else "REJECTED",
                    actor.user_id,
                    now(),
                    (note or "")[:500],
                    output_id,
                ),
            )
            record(
                self.db,
                actor,
                "assist.decide",
                "assist_output",
                output_id,
                {"accept": accept},
            )
        return {"output_id": output_id, "status": "ACCEPTED" if accept else "REJECTED"}

    # ---- AI031 ----------------------------------------------------------------------------------------------------------
    def classify_evidence(self, actor, text, top=3):
        inst = self._gate(actor)
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT:
            raise ValidationFailed(f"text required, at most {MAX_TEXT} characters")
        if not isinstance(top, int) or isinstance(top, bool) or not 1 <= top <= 10:
            raise ValidationFailed("top must be 1 to 10")
        have = set(tokens(text))
        out = []
        for c in self.db.all(
            "SELECT id,code,title,description,learning_outcome FROM competencies WHERE institution_id=?",
            (inst,),
        ):
            weight = {}
            for t in tokens(c["title"]):
                weight[t] = 3
            for t in tokens(
                (c["description"] or "") + " " + (c["learning_outcome"] or "")
            ):
                weight.setdefault(t, 1)
            rub = self.db.one(
                "SELECT criteria FROM rubrics WHERE competency_id=? ORDER BY version DESC LIMIT 1",
                (c["id"],),
            )
            for cr in loads(rub["criteria"]) if rub else []:
                for t in tokens(cr.get("description", "")):
                    weight.setdefault(t, 1)
            total = sum(weight.values())
            matched = sorted(t for t in weight if t in have)
            if total == 0 or len(matched) < 2:
                continue
            pct = sum(weight[t] for t in matched) * 100 // total
            out.append(
                {
                    "competency_id": c["id"],
                    "code": c["code"],
                    "title": c["title"],
                    "overlap_percent": pct,
                    "matched_terms": matched[:12],
                    "confidence": "HIGH"
                    if pct >= 40 and len(matched) >= 3
                    else "MEDIUM"
                    if pct >= 20
                    else "LOW",
                }
            )
        out.sort(key=lambda x: (-x["overlap_percent"], x["code"]))
        method = None
        if (
            self.v.models.available(inst) and out
        ):  # batch 52: a model re-reads the shortlist by meaning; it can only reorder or drop what the rules found
            short = out[:8]
            rr = ai_model.rerank_evidence(
                self.v.models,
                actor,
                text,
                [
                    {
                        "competency_id": x["competency_id"],
                        "code": x["code"],
                        "title": x["title"],
                        "description": (
                            self.db.one(
                                "SELECT description FROM competencies WHERE id=?",
                                (x["competency_id"],),
                            )
                            or {}
                        ).get("description"),
                    }
                    for x in short
                ],
            )
            if rr:
                order = {"HIGH": 0, "MEDIUM": 1, "LOW": 2, "NONE": 3}
                for x in short:
                    x["model_label"] = rr["labels"].get(x["competency_id"], "NONE")
                out = sorted(
                    [x for x in short if x["model_label"] != "NONE"],
                    key=lambda x: (
                        order[x["model_label"]],
                        -x["overlap_percent"],
                        x["code"],
                    ),
                )
                method = "model:" + rr["model"] + " over a rule shortlist"
        res = self._save(
            actor,
            "CLASSIFY",
            "text",
            "",
            {
                "suggestions": out[:top],
                "considered": self.db.one(
                    "SELECT COUNT(*) n FROM competencies WHERE institution_id=?",
                    (inst,),
                )["n"],
                "note": "Vocabulary overlap"
                + (", re-read by a model" if method else " only")
                + ". A person decides which competency the evidence is captured against.",
            },
        )
        if method:
            res["method"] = method
        return res

    # ---- AI032 ----------------------------------------------------------------------------------------------------------
    def summarise_evidence(self, actor, evidence_id, max_sentences=3):
        self._gate(actor)
        if (
            not isinstance(max_sentences, int)
            or isinstance(max_sentences, bool)
            or not 1 <= max_sentences <= 10
        ):
            raise ValidationFailed("max_sentences must be 1 to 10")
        ev = self.v.competency.get_evidence(
            actor, evidence_id
        )  # visibility is the evidence service's
        text = _plain(ev["versions"][-1]["content"])
        sents = sentences(text)
        if not sents:
            raise Conflict("the evidence has no text to summarise")
        freq = {}
        for t in tokens(text):
            freq[t] = freq.get(t, 0) + 1
        scored = []
        for i, s in enumerate(sents):
            tk = tokens(s)
            scored.append(
                (
                    sum(freq[t] for t in tk) * 100 // (len(tk) + 5)
                    + 30 * len(NUM.findall(s)),
                    -i,
                    i,
                )
            )
        keep = sorted(i for _, _, i in sorted(scored, reverse=True)[:max_sentences])
        picked = [sents[i] for i in keep]
        return self._save(
            actor,
            "SUMMARY",
            "evidence",
            evidence_id,
            {
                "summary": picked,
                "source_sentences": len(sents),
                "version": ev["versions"][-1]["version"],
                "verbatim": True,
                "note": "Each sentence is copied from the evidence in its original order; nothing is paraphrased.",
            },
        )

    # ---- AI033 ----------------------------------------------------------------------------------------------------------
    def _rubric_rows(self, actor, ev):
        text = _plain(ev["versions"][-1]["content"])
        have = set(tokens(text))
        rub = self.v.assessment.get_rubric(actor, ev["competency_id"])
        rows = []
        for cr in rub["criteria"]:
            tk = sorted(set(tokens(cr["description"])))
            hit = [t for t in tk if t in have]
            pct = len(hit) * 100 // len(tk) if tk else 0
            rows.append(
                {
                    "criterion": cr["id"],
                    "description": cr["description"],
                    "coverage_percent": pct,
                    "status": "SEEN"
                    if pct >= 60
                    else "PARTLY"
                    if pct >= 30
                    else "NOT_SEEN",
                    "matched_terms": hit,
                    "missing_terms": [t for t in tk if t not in have][:8],
                }
            )
        return rub, rows

    def rubric_check(self, actor, evidence_id):
        self._gate(actor)
        ev = self.v.competency.get_evidence(actor, evidence_id)
        rub, rows = self._rubric_rows(actor, ev)
        return self._save(
            actor,
            "RUBRIC",
            "evidence",
            evidence_id,
            {
                "rubric_id": rub["id"],
                "rubric_version": rub["version"],
                "criteria": rows,
                "formative": actor.role == "student",
                "note": "Checks which of the rubric's words appear in the evidence. It cannot tell whether the work is right; an assessor decides.",
            },
        )

    # ---- AI034 ----------------------------------------------------------------------------------------------------------
    def score_conversation(self, actor, conversation_id):
        self._gate(actor)
        conv = self.v.ai.get_conversation(
            actor, conversation_id
        )  # owner or audit reader
        mine = [t["content"] for t in conv["turns"] if t["speaker"] == "user"]
        if len(mine) < 2:
            raise Conflict("at least two messages from the student are needed")
        joined = " ".join(mine).lower()
        words = joined.split()
        q = joined.count("?")
        figs = len(NUM.findall(joined)) + len(re.findall(r"\b[a-z]{2,4}-\d+\b", joined))
        commit = sum(
            joined.count(p)
            for p in (
                "i will",
                "we will",
                "i'll",
                "we'll",
                "by friday",
                "by monday",
                "next step",
                "i agree",
                "we agree",
                "deadline",
                "confirm",
            )
        )
        courtesy = sum(
            1
            for p in (
                "please",
                "thank",
                "regards",
                "dear ",
                "hello",
                "good morning",
                "good afternoon",
                "kindly",
            )
            if p in joined
        )
        hostile = sum(1 for w in set(re.findall(r"[a-z]+", joined)) if w in HOSTILE)
        avg = len(words) // len(mine)
        dims = {
            "courtesy": min(5, courtesy * 2),
            "questions": 0 if q == 0 else 2 if q == 1 else 3 if q == 2 else 5,
            "figures": 0 if figs == 0 else 2 if figs == 1 else 3 if figs == 2 else 5,
            "commitment": min(5, commit * 2),
            "tone": max(0, 5 - 2 * hostile),
            "length": 5
            if 8 <= avg <= 80
            else 3
            if 4 <= avg < 8 or 80 < avg <= 150
            else 1,
        }
        total = sum(dims.values())
        sem = (
            ai_model.judge_conversation(self.v.models, actor, mine)
            if self.v.models.available(actor.institution_id)
            else None
        )  # batch 52: substance, read by a model
        return self._save(
            actor,
            "CONVERSATION",
            "conversation",
            conversation_id,
            {
                "messages_scored": len(mine),
                "dimensions": dims,
                "total": total,
                "max": 30,
                "percent": total * 100 // 30,
                "semantic_review": sem,
                "formative": True,
                "note": "Counts surface features of the student's own messages. It is practice feedback, not an assessment, and it never reaches competency evidence.",
            },
        )

    # ---- AI035 / AI029 / AI030 ------------------------------------------------------------------------------------------
    def _completed_run(self, actor, run_id, need_completed=True):
        r, d, tpl = self.v.coach._run(actor, run_id)
        if need_completed and r["status"] != "COMPLETED":
            raise Conflict("the run is not finished yet")
        return r, d, tpl

    def analyse_decisions(self, actor, run_id):
        self._gate(actor)
        r, d, tpl = self._completed_run(actor, run_id)
        stages = {s["id"]: s for s in tpl["stages"]}
        rows, got, best_total = [], 0, 0
        for h in d.get("history", []):
            st = stages.get(h["stage"])
            ch = (st or {}).get("choices") or []
            if not ch:
                continue
            chosen = next((c for c in ch if c["id"] == h["choice"]), None)
            scores = [c.get("score", 0) for c in ch]
            if not chosen:
                continue
            best, worst, s = max(scores), min(scores), chosen.get("score", 0)
            got, best_total = got + s, best_total + best
            rows.append(
                {
                    "stage": st["id"],
                    "title": st["title"],
                    "chosen": chosen["text"],
                    "score": s,
                    "best_possible": best,
                    "gap": best - s,
                    "late": bool(h.get("late")),
                    "rank": "BEST"
                    if s == best
                    else "WORST"
                    if s == worst and best != worst
                    else "MIDDLE",
                }
            )
        if not rows:
            raise Conflict("the run made no scored decisions")
        weakest = max(rows, key=lambda x: (x["gap"], x["stage"]))
        pay = {
            "decisions": rows,
            "score": got,
            "best_possible": best_total,
            "percent_of_best": max(0, got) * 100 // best_total
            if best_total > 0
            else 100,
            "best_choices": sum(1 for x in rows if x["rank"] == "BEST"),
            "late_decisions": sum(1 for x in rows if x["late"]),
            "weakest_stage": weakest["stage"] if weakest["gap"] > 0 else None,
            "pattern": "MOSTLY_BEST"
            if sum(1 for x in rows if x["rank"] == "BEST") * 2 > len(rows)
            else "MOSTLY_WEAKER"
            if sum(1 for x in rows if x["rank"] == "WORST") * 2 > len(rows)
            else "MIXED",
            "note": "Formative. Scores are the scenario author's; the analysis does not change them.",
        }
        return self._save(actor, "DECISIONS", "scenario_run", run_id, pay)

    def socratic_questions(self, actor, run_id):
        self._gate(actor)
        r, d, tpl = self._completed_run(actor, run_id, need_completed=False)
        stages = {s["id"]: s for s in tpl["stages"]}
        qs = []
        if r["status"] == "ACTIVE":
            st = stages[d["stage"]]
            qs.append(
                {
                    "stage": st["id"],
                    "question": f"In your own words, what is the problem '{st['title']}' is asking you to solve?",
                }
            )
            for c in sorted(
                st.get("choices") or [], key=lambda c: c["id"]
            ):  # alphabetical by id: the order says nothing about merit
                qs.append(
                    {
                        "stage": st["id"],
                        "question": f"What would you need to see in the records to defend '{c['text']}' to someone who disagreed?",
                    }
                )
            qs.append(
                {
                    "stage": st["id"],
                    "question": "Who is affected by this decision, and what would each of them ask you afterwards?",
                }
            )
        elif r["status"] == "COMPLETED":
            for h in d.get("history", []):
                st = stages.get(h["stage"]) or {}
                ch = next(
                    (c for c in st.get("choices") or [] if c["id"] == h["choice"]), None
                )
                if not ch:
                    continue
                qs.append(
                    {
                        "stage": st["id"],
                        "question": f"At '{st['title']}' you chose '{ch['text']}'. What did you expect to happen, and what actually did?",
                    }
                )
                qs.append(
                    {
                        "stage": st["id"],
                        "question": "What other option did you consider, and what made you set it aside?",
                    }
                )
        else:
            raise Conflict("the run is not active or completed")
        return self._save(
            actor,
            "SOCRATIC",
            "scenario_run",
            run_id,
            {
                "questions": qs,
                "note": "Questions only. None says which option is best.",
            },
        )

    def socratic_reply(self, actor, run_id, stage, question, answer):
        """AI029: the student answered one Socratic question; the tutor asks the next one about THEIR answer. A model writes it when one is set up
        (it must be a question and may not name a best option); otherwise a fixed set of probes is chosen by what the answer contains."""
        self._gate(actor)
        r, d, tpl = self._completed_run(actor, run_id, need_completed=False)
        st = next((x for x in tpl["stages"] if x["id"] == stage), None)
        if not st:
            raise NotFound("stage")
        if (
            not isinstance(answer, str)
            or not answer.strip()
            or len(answer) > 1000
            or not isinstance(question, str)
            or not 3 <= len(question) <= 400
        ):
            raise ValidationFailed(
                "question and an answer of at most 1000 characters are required"
            )
        sem = (
            ai_model.follow_up(self.v.models, actor, st["title"], question, answer)
            if self.v.models.available(actor.institution_id)
            else None
        )
        if sem:
            nxt, how = sem["question"], "model:" + sem["model"]
        else:
            a = answer.lower()
            probes = []
            if not NUM.search(a):
                probes.append("What figure or record would show whether that is true?")
            if not re.search(r"\b(because|since|so that|therefore|as a result)\b", a):
                probes.append("What is your reason for that, in one sentence?")
            if not re.search(
                r"\b(customer|supplier|staff|employee|owner|manager|bank|auditor|tax|client)s?\b",
                a,
            ):
                probes.append(
                    "Who else is affected by this, and how would they see it?"
                )
            if not re.search(r"\b(risk|if not|otherwise|worst|cost|lose|loss)\b", a):
                probes.append(
                    "What is the worst thing that could follow, and how would you notice it early?"
                )
            nxt, how = (
                (probes or ["What would make you change your mind about this?"])[0],
                "rules",
            )
        return self._save(
            actor,
            "SOCRATIC_REPLY",
            "scenario_run",
            run_id,
            {
                "stage": stage,
                "next_question": nxt,
                "produced_by": how,
                "note": "A question about your answer. It does not say which option is best.",
            },
        )

    def feedback_draft(self, actor, evidence_id):
        self._gate(actor)
        if not self._staff(actor) or actor.role == "student":
            raise Forbidden("feedback drafts are for assessors and trainers")
        ev = self.v.competency.get_evidence(actor, evidence_id)
        _, rows = self._rubric_rows(actor, ev)
        seen = [r for r in rows if r["status"] == "SEEN"]
        gaps = [r for r in rows if r["status"] != "SEEN"]
        lines = [
            f"Draft feedback on '{ev['title']}' (version {ev['versions'][-1]['version']})."
        ]
        lines.append(
            "Appears to address: "
            + (
                "; ".join(r["description"] for r in seen) + "."
                if seen
                else "none of the rubric criteria clearly."
            )
        )
        if gaps:
            lines.append(
                "Check these against the work: "
                + "; ".join(
                    f"{r['description']} ({r['status'].replace('_', ' ').lower()})"
                    for r in gaps
                )
                + "."
            )
        else:
            lines.append(
                "Every criterion's key words appear in the evidence; confirm the content is correct."
            )
        lines.append(
            "Suggested next step: add or point to the specific working that shows each item above."
        )
        return self._save(
            actor,
            "FEEDBACK",
            "evidence",
            evidence_id,
            {
                "draft": " ".join(lines),
                "seen": len(seen),
                "to_check": len(gaps),
                "status_of_text": "DRAFT",
                "note": "Not sent to anyone. The assessor edits it and records the real feedback through the assessment decision.",
            },
        )
