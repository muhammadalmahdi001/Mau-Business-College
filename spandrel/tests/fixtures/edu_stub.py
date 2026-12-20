"""Test double for the model endpoint used by the EDU tests.

Like `stub_servers.default_responder` it is a deterministic text function and is NOT AI; production code never imports it.  It reads the `[edu-task:<name>]`
marker that `EduLLM` puts in every system prompt and returns schema-valid JSON derived from the prompt's own content (source passages, objectives, learner text),
so the real EDU code - prompts, JSON-schema validation, quality validators, repair loop, numeric verification, grounding checks - is exercised end to end.

Tests can override any task with `EduStub.override(task, fn)` where `fn(user_text, system_text) -> dict | str`, count calls per task via `EduStub.calls`, and
make a task return garbage for its first N calls with `EduStub.fail_first(task, n)` to exercise the repair path.
"""
from __future__ import annotations
import inspect
import json
import re

MARK = re.compile(r"\[edu-task:([a-z_0-9]+)\]")


def passages(text: str) -> list[tuple[int, str]]:
    text = re.split(r"\n\n(?:Learning objectives|Objectives|Lesson:|Course material)", text)[0]
    return [(int(m.group(1)), m.group(2).strip()) for m in re.finditer(r"^\[(\d+)\]\s*(.+?)(?=^\[\d+\]|\Z)", text, re.M | re.S)]


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.split()) >= 6]


def facts(text: str) -> list[tuple[int | None, str]]:
    out = []
    for mk, body in passages(text):
        out += [(mk, s) for s in sentences(body)]
    if not out:
        out = [(None, re.sub(r"^[-\w]+:\s*", "", l.strip("- ")).strip()) for l in text.splitlines() if l.startswith("- ") and len(l.split()) >= 5]
    return out


def clip(s: str, n: int = 70) -> str:
    s = s.strip().rstrip(".")
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0]


def reverse_words(s: str) -> str:
    return " ".join(reversed(clip(s).split()))


class EduStub:
    def __init__(self):
        self.overrides: dict = {}
        self.calls: list[str] = []
        self.failing: dict[str, int] = {}
        self.last: dict[str, tuple[str, str]] = {}
        self.repairs: dict[str, int] = {}
        self.issues: dict[str, str] = {}

    def override(self, task, fn):
        self.overrides[task] = fn

    def fail_first(self, task, n=1):
        self.failing[task] = n

    def reset(self):
        self.__init__()

    def count(self, task):
        return sum(1 for c in self.calls if c == task)

    # ------------------------------------------------------------------------------------------------ entry point
    def __call__(self, messages: list[dict], model: str = "") -> str:
        system = next((m["content"] for m in messages if m["role"] == "system"), "")
        m = MARK.search(system)
        if not m:
            return "stub reply"
        task = m.group(1)
        user = next((x["content"] for x in reversed(messages) if x["role"] == "user"), "")
        if isinstance(user, list):
            user = " ".join(p.get("text", "") for p in user if isinstance(p, dict))
        self.calls.append(task)
        if user.startswith("That output has problems"):          # repair round: answer for the original request, remembering the issues reported
            self.repairs[task] = self.repairs.get(task, 0) + 1
            self.issues[task] = user
            user = self.last[task][0]
        else:
            self.last[task] = (user, system)
        if self.failing.get(task, 0) > 0:
            self.failing[task] -= 1
            return "this is not json at all"
        fn = self.overrides.get(task) or getattr(self, "t_" + re.sub(r"^(items|revision|material|summary|trainer_assist)_.*", r"\1", task), None)
        if fn is None:
            return "{}"
        out = fn(user, system) if len(inspect.signature(fn).parameters) == 2 else fn(user, system, task)
        return out if isinstance(out, str) else json.dumps(out)

    # ------------------------------------------------------------------------------------------------ handlers
    def t_items(self, user, system, task="items_mcq"):
        task = next(t for t in self.calls[::-1] if t.startswith("items_"))
        n = int(re.search(r"Write (\d+)", user).group(1))
        fs = facts(user) or [(None, "Working capital is current assets minus current liabilities in the balance sheet.")]
        qs = []
        for i in range(n):
            mk, f = fs[i % len(fs)]
            key = " ".join(f.split()[:5])
            if task == "items_mcq":
                others = [x for _, x in fs if x != f][:3]
                dist = [reverse_words(o) for o in others] + [reverse_words(f), "It has no effect on the statements", "It only applies to listed companies"]
                opts = [clip(f)] + [d for d in dist if d != clip(f)][:3]
                opts = list(dict.fromkeys(opts))[:4]
                qs.append({"stem": f"Regarding '{' '.join(f.split()[:3])}' and '{' '.join(f.split()[-3:]).rstrip('.')}', which statement is correct (item {i + 1})?", "options": opts, "correct": 0, "rationales": [f"Matches source: {clip(f, 50)}"] + ["Contradicts the source." for _ in opts[1:]],
                           "misconceptions": ["confuses the order of terms"], **({"source_marker": mk} if mk else {})})
            elif task == "items_short":
                ws = f.split()
                half = len(ws) // 2
                qs.append({"stem": f"Explain what the course material says about '{key}' (item {i + 1}).", "model_answer": f, "marking_points": [{"point": " ".join(ws[:half]), "marks": 1}, {"point": " ".join(ws[half:]), "marks": 1}], **({"source_marker": mk} if mk else {})})
            else:
                qs.append({"stem": f"A shop in Nakuru has fixed costs of KES {50000 + 1000 * i:,}, sells each unit at KES 250 and its variable cost is KES 150 per unit. Compute the break-even units (item {i + 1}).",
                           "solver": {"problem_type": "breakeven", "params": {"fixed_costs": 50000 + 1000 * i, "price": 250, "variable_cost": 150}}})
        return {"questions": qs}

    def t_explain(self, user, system):
        topic = re.search(r"Explain: (.+)", user).group(1).strip()
        ps = passages(user)
        base = ps[0][1] if ps else f"{topic} is a core idea in business studies."
        return {"explanation": f"{topic}: {clip(base, 300)}. Think of a small shop in Nakuru: each day the owner tracks money in and out. This is the idea in plain words.", "analogy": "Like a household budget.",
                "worked_example": "Example: sales of 100 and costs of 60 leave 40.", "common_mistakes": ["Mixing up the terms"], "key_terms": [topic.split()[0]], "check_question": {"question": f"In your own words, what is {topic}?", "answer": clip(base, 120)}}

    def t_step_by_step(self, user, system):
        return {"title": "Worked solution", "steps": [{"action": "List the given figures", "why": "Everything else depends on them", "work": "FC=50000, P=250, VC=150", "check": "units are consistent"},
                {"action": "Compute contribution per unit", "why": "Break-even needs contribution", "work": "250-150=100", "check": "positive"}, {"action": "Divide fixed costs by contribution", "why": "Units to cover fixed costs", "work": "50000/100=500"}],
                "solver": {"problem_type": "breakeven", "params": {"fixed_costs": 50000, "price": 250, "variable_cost": 150}}, "final_answer": "500 units", "pitfalls": ["Forgetting variable costs"]}

    def t_simplify(self, user, system):
        text = user.split("TEXT:\n", 1)[1]
        nums = re.findall(r"\d[\d,.]*%?", text)
        keep = re.findall(r"\b[A-Z]{2,6}\b", text)
        s = "Plain version. " + " ".join(f"The figure {n} matters." for n in nums[:3]) + " " + " ".join(f"{a} is kept." for a in keep[:3])
        return {"simplified": s.strip(), "glossary": [{"term": a, "meaning": "kept term"} for a in keep[:2]]}

    def t_terminology(self, user, system):
        terms = json.loads(re.search(r"term as used in [^:]+: (\[.*?\])\.", user).group(1))
        return {"terms": [{"term": t, "definition": f"{t} is a standard term in this subject [1]." if passages(user) else f"{t} is a standard term in this subject.", "simple_definition": f"Simple meaning of {t}.", "example": "A Kenyan shop example."} for t in terms] + [{"term": "unrequested", "definition": "extra extra extra"}]}

    def t_tutor_reply(self, user, system):
        q = re.search(r"Learner message: (.+)", user).group(1)
        task = re.search(r"Your task: (.+)", user).group(1)
        if "CORRECTLY" in task:
            return {"reply": "Yes, that is right because the contribution covers fixed costs. Next, a harder one.", "check": {"question": "What if fixed costs rise to KES 60,000?", "expected": "600 units", "numeric_answer": 600}}
        if "not right" in task:
            return {"reply": "Not quite - think about what each unit contributes after variable costs. Hint: start with price minus variable cost.", "check": None}
        if "Hint level 4" in task or "WANTS the answer" in task or "wants the answer" in task:
            return {"reply": "Full solution: contribution is 250-150=100, so units = 50000/100 = 500.", "solver": {"problem_type": "breakeven", "params": {"fixed_costs": 50000, "price": 250, "variable_cost": 150}},
                    "check": {"question": "Try fixed costs of 80,000.", "expected": "800", "numeric_answer": 800}}
        if "Pose ONE new practice question" in task or "break-even" in q.lower() or "break even" in q.lower():
            reply = "Break-even is where total revenue equals total costs. A shop has fixed costs of KES 50,000, price KES 250 and variable cost KES 150. The break-even is 500 units."
            return {"reply": reply, "solver": {"problem_type": "breakeven", "params": {"fixed_costs": 50000, "price": 250, "variable_cost": 150}},
                    "check": {"question": "What are the break-even units for fixed costs of KES 50,000, price 250, variable cost 150?", "expected": "500", "numeric_answer": 500}}
        ps = passages(user)
        body = clip(ps[0][1], 200) if ps else f"Here is a clear explanation about {clip(q, 50)}."
        return {"reply": f"{body}. Does that make sense so far?", "check": {"question": f"Explain {clip(q, 40)} in your own words.", "expected": body, "key_points": [clip(body, 40)]}}

    def t_tutor_judge(self, user, system):
        kps = json.loads(re.search(r"Key points: (\[.*\])", user).group(1))
        learner = user.split("Learner answer:\n", 1)[1].lower()
        matched = [k for k in kps if set(re.findall(r"\w+", k.lower())) <= set(re.findall(r"\w+", learner)) or k.lower() in learner]
        return {"score": 1.0 if kps and len(matched) == len(kps) else 0.0 if not matched else 0.5, "matched_points": matched, "missing_points": [k for k in kps if k not in matched], "feedback": "Judged against the key points."}

    def t_objectives_extract(self, user, system):
        return {"objectives": [{"text": "Calculate depreciation using the reducing balance method"}, {"text": "Launch a rocket to Mars"}, {"text": "Prepare a trial balance from ledger balances"}]}

    def t_concept_map(self, user, system):
        return {"concepts": [{"name": "Accounting equation", "description": "Assets equal liabilities plus equity", "prerequisites": []}, {"name": "Trial balance", "description": "List of ledger balances", "prerequisites": ["Accounting equation"]},
                             {"name": "Quantum entanglement", "description": "not in text", "prerequisites": []}, {"name": "Financial statements", "description": "Reports", "prerequisites": ["Trial balance", "Ghost concept"]},
                             {"name": "Accounting equation", "description": "dup", "prerequisites": ["Financial statements"]}]}

    def t_revision(self, user, system):
        task = next(t for t in self.calls[::-1] if t.startswith("revision_"))
        fs = facts(user) or [(1, "Working capital is current assets minus current liabilities.")]
        if task == "revision_notes":
            return {"title": "Revision notes", "sections": [{"heading": "Key ideas", "points": [clip(f, 120) for _, f in fs[:4]], "exam_tip": "Show your workings."}]}
        if task == "revision_flashcards":
            return {"cards": [{"front": f"What does the source say about {' '.join(f.split()[:3])}?", "back": clip(f, 120)} for _, f in fs[:8]]}
        if task == "revision_cheatsheet":
            return {"title": "Cheat sheet", "blocks": [{"label": f"Fact {i + 1}", "content": clip(f, 120)} for i, (_, f) in enumerate(fs[:4])]}
        return {"items": [{"to_remember": ["Assets", "Liabilities"], "mnemonic": "AL", "explanation": clip(fs[0][1], 100)}]}

    def t_case_study(self, user, system):
        return {"title": "Wanjiku's Mama Mboga Kiosk", "background": "Wanjiku runs a small vegetable kiosk in Nakuru. Her monthly fixed costs are KES 50,000 for rent and licences. She sells a bundle at KES 250 and each bundle costs her KES 150 to source. "
                "She wants to know how many bundles she must sell and whether to take a loan of KES 100,000 repaid over one year at 12% per year.", "organisation": "Mama Mboga Kiosk",
                "data": {"tables": [{"name": "Monthly costs", "columns": ["Item", "KES"], "rows": [["Rent and licences", 50000], ["Sourcing per bundle", 150]]}], "facts": ["Selling price per bundle is KES 250"]},
                "questions": [{"text": "Calculate the break-even number of bundles per month.", "bloom_level": "apply", "marks": 4, "solver": {"problem_type": "breakeven", "params": {"fixed_costs": 50000, "price": 250, "variable_cost": 150}}},
                              {"text": "Compute the monthly repayment on a loan of KES 100,000 at 12% per year over 1 year.", "bloom_level": "apply", "marks": 4, "solver": {"problem_type": "loan_payment", "params": {"principal": 100000, "annual_rate": 0.12, "years": 1}}},
                              {"text": "Evaluate whether the loan is sensible for the kiosk and justify your view.", "bloom_level": "evaluate", "marks": 6}],
                "teaching_notes": {"learning_points": ["Contribution margin"], "discussion_prompts": ["Why might volumes vary?"], "common_errors": ["Ignoring interest"]}}

    def t_practical_exercise(self, user, system):
        mins = int(re.search(r"(\d+) minutes", user).group(1))
        steps = [("Set up the spreadsheet with headings", 0.2), ("Enter the transaction data provided", 0.3), ("Prepare the trial balance and check it balances", 0.3), ("Present and explain your results to a partner", 0.2)]
        return {"title": "Trial balance practical", "objective": "Prepare a trial balance from ledger balances and explain any differences.", "duration_minutes": mins, "materials": ["Laptop with spreadsheet software", "Ledger extracts"],
                "steps": [{"instruction": t, "minutes": max(1, round(mins * s)), "expected_output": "A tidy sheet"} for t, s in steps], "deliverables": ["Completed trial balance"], "assessment_criteria": [{"criterion": "Accuracy of totals", "marks": 6}, {"criterion": "Presentation", "marks": 4}]}

    def t_grade_short(self, user, system):
        pts = json.loads(re.search(r"Marking points: (\[.*\])", user).group(1))
        learner = user.split("Learner answer:\n", 1)[1]
        low = learner.lower()
        out = []
        for p in pts:
            hit = set(re.findall(r"\w+", p.lower())) <= set(re.findall(r"\w+", low))
            out.append({"point": p, "earned": hit, "evidence": " ".join(learner.split()[:5]) if hit else ""})
        return {"awarded": out, "feedback": "Marked against the points."}

    def t_explain_answer(self, user, system):
        return {"verdict": "incorrect", "explanation": "The answer misses the key idea in the model answer, so it earns little credit.", "error_diagnosis": "Key idea missing", "next_step": "Review the definition."}

    def t_competency_tasks(self, user, system):
        codes = re.findall(r"^- ([\w.\-]+):", user, re.M)
        return {"tasks": [{"title": f"Task for {c}", "description": "Demonstrate this criterion in a supervised setting.", "evidence_type": "practical", "criterion_code": c, "success_looks_like": "Observed correctly twice"} for c in codes[:3]]}

    def t_outcome_pick(self, user, system):
        ids = re.findall(r"^(obj_\w+):", user, re.M)
        return {"objective_id": ids[-1], "reason": "closest"}

    def t_lesson_outline(self, user, system):
        names = json.loads(re.search(r"exactly these phase names in order: (\[.*?\])\.", user).group(1).replace("'", '"'))
        obj_ids = re.findall(r"^(obj_\w+):", user, re.M)
        return {"title": "Lesson outline", "phases": [{"name": n, "teacher_activity": f"Teacher leads the {n.lower()} stage with a short demonstration.", "learner_activity": f"Learners take part in the {n.lower()} stage in pairs.",
                                                     "objective_refs": obj_ids if i == 3 else [], "resources": ["Handout"] if i == 1 else [], "check_for_understanding": "Thumbs up/down"} for i, n in enumerate(names)]}

    def t_lesson_plan(self, user, system):
        return {"big_idea": "Cost behaviour determines how much must be sold to make a profit.", "differentiation": {"support": ["Provide a formula card"], "extension": ["Add a second product"]}, "board_plan": ["Left: definitions", "Centre: worked example"],
                "homework": "Complete practice questions 1-3.", "reflection_prompts": ["What was hardest?"]}

    def t_material(self, user, system):
        task = next(t for t in self.calls[::-1] if t.startswith("material_"))
        fs = facts(user) or [(1, "Working capital is current assets minus current liabilities in the balance sheet.")]
        if task == "material_handout":
            return {"title": "Handout", "intro": "Read this first.", "sections": [{"heading": "Key idea", "body": clip(fs[0][1], 200) + ". This is the core fact for the lesson.", "key_points": [clip(f, 80) for _, f in fs[:3]], "example": "A kiosk example."}], "summary": ["Remember the core fact."]}
        if task == "material_slides":
            n = int(re.search(r"Write a (\d+)-slide", user).group(1))
            return {"title": "Deck", "slides": [{"title": "Title slide" if i == 0 else f"Point {i}", "bullets": [] if i == 0 else [clip(fs[(i - 1) % len(fs)][1], 90)], "notes": "Explain this slide to the class in your own words."} for i in range(n)]}
        if task == "material_worksheet":
            return {"title": "Worksheet", "instructions": "Answer all questions.", "sections": [{"heading": "Recall", "questions": [{"text": f"State the fact: {clip(f, 50)}?", "answer": clip(f, 100), "marks": 2} for _, f in fs[:3]]}, {"heading": "Apply", "questions": [{"text": "Apply the idea to a kiosk with sales of 100 and costs of 60.", "answer": "Profit is 40", "marks": 3}]}]}
        if task == "material_rubric":
            return {"title": "Rubric", "levels": ["Beginning", "Developing", "Proficient", "Excellent"], "criteria": [{"name": "Accuracy", "weight": 60, "descriptors": ["Many errors", "Some errors", "Mostly accurate", "Fully accurate"]}, {"name": "Clarity", "weight": 40, "descriptors": ["Unclear", "Partly clear", "Clear", "Very clear"]}]}
        return {"title": "Lecture notes", "sections": [{"heading": "Overview", "paragraphs": [clip(fs[0][1], 200) + ".", "Link this to practice."], "discussion": "Where have you seen this?"}]}

    def t_trainer_assist(self, user, system):
        data = json.loads(user.split("CLASS DATA (the only facts you may use; never invent names or numbers):\n", 1)[1].split("\n\nAnswer the trainer", 1)[0])
        bits = []
        if data.get("weakest_concepts"):
            w = data["weakest_concepts"][0]
            bits.append(f"{w['concept']} is the weakest topic at {w['mastery_percent']}% mastery.")
        if data.get("at_risk"):
            bits.append(f"{data['at_risk'][0]['name']} shows {data['at_risk'][0]['risk']} risk.")
        bits.append(f"The class has {data['learners']} learners.")
        return {"answer": " ".join(bits) + " Focus on the weakest topic next lesson.", "actions": ["Reteach the weakest concept with a worked example", "Check in with learners at risk"]}

    def t_academic_feedback(self, user, system):
        sub = user.split("SUBMISSION:\n", 1)[1]
        crit = re.findall(r"^- (.+?) \(weight", user, re.M)
        words = sub.split()
        return {"criteria": [{"name": c, "level": 2 if i == 0 else 1, "evidence": " ".join(words[3:9]), "strength": "Clear attempt.", "improvement": "Add a worked example."} for i, c in enumerate(crit)],
                "overall": "A reasonable draft with clear structure; add evidence and examples to strengthen it.", "next_steps": ["Add two cited sources"]}

    def t_translate(self, user, system):
        text = user.split("\n\nTEXT:\n", 1)[1]
        return {"translation": "[sw] " + text}

    def t_translate_back(self, user, system):
        text = user.split("\n\nTEXT:\n", 1)[1]
        return {"translation": re.sub(r"^\[sw\] ", "", text)}

    def t_chunk_question(self, user, system):
        passage = user.split("Passage:\n", 1)[1].split("\n\nWrite ONE", 1)[0]
        s = sentences(passage)[0]
        return {"question": f"What does the passage say about {' '.join(s.split()[:3])}?", "answer": clip(s, 100)}

    def t_alt_text(self, user, system):
        return {"alt": "A bar chart of monthly sales", "long_description": "A bar chart showing monthly sales for six months with an upward trend.", "contains_text": "Sales", "image_kind": "chart"}

    def t_summary(self, user, system):
        task = next(t for t in self.calls[::-1] if t.startswith("summary_"))
        src = user.split("SOURCE:\n", 1)[1] if "SOURCE:\n" in user else user
        ss = sentences(src.replace("\n- ", ". "))[:5] or [clip(src, 100)]
        if task == "summary_map":
            return {"points": [clip(s, 100) for s in ss[:4]]}
        if task == "summary_tldr":
            return {"summary": " ".join(clip(s, 100) + "." for s in ss[:3])}
        if task == "summary_bullets":
            return {"bullets": [clip(s, 100) for s in ss[:5]]}
        if task == "summary_study_notes":
            return {"sections": [{"heading": "Notes", "points": [clip(s, 100) for s in ss[:5]]}]}
        if task == "summary_cornell":
            return {"cues": ["Key idea"] * min(3, len(ss)), "notes": [clip(s, 100) for s in ss[:3]], "summary": clip(ss[0], 100)}
        return {"points": [{"point": clip(s, 100), "why_it_matters": "Examinable"} for s in ss[:4]]}

    def t_academic_qa(self, user, system):
        q = re.search(r"Question: (.+)", user).group(1)
        ps = passages(user)
        if re.search(r"fixed costs?\s+\d+", q.lower()):
            return {"answer": "The break-even point is 500 units.", "citations": [], "answerable_from_sources": False, "solver": {"problem_type": "breakeven", "params": {"fixed_costs": 50000, "price": 250, "variable_cost": 150}}}
        if ps and "no source passages" not in user.lower():
            qw = set(re.findall(r"[a-z]{4,}", q.lower()))
            best = max(((len(qw & set(re.findall(r"[a-z]{4,}", s.lower()))), mk, s) for mk, body in ps for s in sentences(body)), default=(0, ps[0][0], ps[0][1]))
            return {"answer": f"{clip(best[2], 220)} [{best[1]}].", "citations": [best[1]], "answerable_from_sources": True, "followups": ["Can you give an example?"]}
        if "break-even" in q.lower() or "break even" in q.lower():
            return {"answer": "The break-even point is 500 units.", "citations": [], "answerable_from_sources": False, "solver": {"problem_type": "breakeven", "params": {"fixed_costs": 50000, "price": 250, "variable_cost": 150}}}
        return {"answer": "In general terms, this is standard textbook knowledge.", "citations": [], "answerable_from_sources": False}

    def t_progress_narrative(self, user, system):
        m = json.loads(user.split("METRICS:\n", 1)[1].replace("'", '"').replace("None", "null"))
        return {"summary": f"You made {m['attempts']} attempts and your mastery is {m['mastery_percent']} percent in this period.", "strengths": ["You are practising regularly."], "concerns": ["Some concepts still need work."], "next_steps": ["Do one practice set today."],
                "encouragement": "Keep going."}

    def t_reference_parse(self, user, system):
        return {"type": "book", "title": "Marketing management", "publisher": "Pearson", "year": "2016"}
