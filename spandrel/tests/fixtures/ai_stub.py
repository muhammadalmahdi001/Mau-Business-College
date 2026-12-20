"""Test double for the model endpoint used by the DOC and RES tests (batch 3).

Like ``edu_stub.EduStub`` it is a deterministic text function and is NOT AI; production code never imports it.  It reads the ``[doc-task:<name>]`` / ``[res-task:<name>]`` marker
that ``TaskLLM`` puts in every system prompt and returns schema-valid JSON derived from the prompt's own content (passages, text, evidence), so the real service code - prompts,
JSON-schema validation, repair loop, citation/quote verification, numeric preservation checks - is exercised end to end.

Per task a test may ``override(task, fn)`` with ``fn(user, system) -> dict | str``, make a task return garbage for its first N calls (``fail_first``) to exercise the repair path,
and inspect ``calls`` / ``last``.
"""
from __future__ import annotations
import inspect
import json
import re

MARK = re.compile(r"\[(doc|res|ana)-task:([a-z_0-9\-]+)\]")


def passages(text: str) -> list[tuple[int, str, str]]:
    """[(n, header, body)] from '[n] (header)\\nbody' or '[n] body' blocks."""
    out = []
    for m in re.finditer(r"^\[(\d+)\]\s*(\([^\n]*\)|\[[^\n]*\])?\s*\n?(.+?)(?=^\[\d+\]|\Z)", text, re.M | re.S):
        out.append((int(m.group(1)), (m.group(2) or "").strip("() "), m.group(3).strip()))
    return out


def ctx(user: str, label: str) -> str:
    """The context block after `label` without the trailing instruction paragraph (TaskLLM puts the instruction last)."""
    body = user.split(label, 1)[-1]
    return body.rsplit("\n\n", 1)[0] if "\n\n" in body else body


def pblock(user: str) -> str:
    """The PASSAGES block without the trailing question/instruction."""
    return re.split(r"\n\n(?:CONVERSATION|QUESTION|CLAIM):", user.split("PASSAGES:\n", 1)[-1])[0]


def sents(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.split()) >= 4]


def words(s: str) -> set[str]:
    return {w for w in re.findall(r"[a-z]{3,}", s.lower())} - {"the", "and", "for", "what", "which", "that", "this", "with", "from", "are", "does", "how", "who", "when", "where"}


class AIStub:
    def __init__(self):
        self.overrides, self.calls, self.failing, self.last, self.repairs = {}, [], {}, {}, {}

    def override(self, task, fn):
        self.overrides[task] = fn

    def fail_first(self, task, n=1):
        self.failing[task] = n

    def reset(self):
        self.__init__()

    def count(self, task):
        return sum(1 for c in self.calls if c == task)

    def __call__(self, messages: list[dict], model: str = "") -> str:
        system = next((m["content"] for m in messages if m["role"] == "system"), "")
        m = MARK.search(system)
        if not m:
            return "stub reply"
        task = m.group(2)
        user = next((x["content"] for x in reversed(messages) if x["role"] == "user"), "")
        if isinstance(user, list):
            user = " ".join(p.get("text", "") for p in user if isinstance(p, dict))
        self.calls.append(task)
        if user.startswith("That output has problems"):
            self.repairs[task] = self.repairs.get(task, 0) + 1
            user = self.last[task][0]
        else:
            self.last[task] = (user, system)
        if self.failing.get(task, 0) > 0:
            self.failing[task] -= 1
            return "this is not json at all"
        fn = self.overrides.get(task) or getattr(self, "t_" + task.replace("-", "_"), None)
        if fn is None:
            return "{}"
        out = fn(user, system) if len(inspect.signature(fn).parameters) == 2 else fn(user)
        return out if isinstance(out, str) else json.dumps(out)

    # ------------------------------------------------------------------------------------------ DOC handlers
    def t_summarize_map(self, user, system):
        body = user.split("DOCUMENT PART:\n", 1)[-1]
        return {"points": sents(body)[:3] or [body[:80] + " is stated here."]}

    def t_summarize(self, user, system):
        src = user.split("DOCUMENT:\n", 1)[-1] if "DOCUMENT:\n" in user else user.split("KEY POINTS FROM THE DOCUMENT:\n", 1)[-1]
        ss = sents(src.split("\n\nSummarise")[0])
        base = " ".join(ss[:2]) or src[:200]
        if "bullet-style" in user:
            base = "\n".join("- " + s for s in ss[:4])
        return {"summary": base, "key_points": ss[:3]}

    def t_summarize_repair(self, user, system):
        prev = user.split("PREVIOUS SUMMARY:\n", 1)[-1]
        return {"summary": " ".join(sents(prev)[:1]) or prev[:120], "key_points": []}

    def t_doc_qa(self, user, system):
        q = re.search(r"QUESTION: (.+)", user).group(1)
        qw = words(q)
        best, best_s = None, 0
        for n, hdr, body in passages(pblock(user)):
            for s in sents(body) or [body]:
                sc = len(qw & words(s))
                if sc > best_s:
                    best, best_s = (n, s), sc
        if not best or best_s == 0:
            return {"answerable": False, "answer": "The passages do not say.", "citations": []}
        return {"answerable": True, "answer": best[1], "citations": [{"passage": best[0], "quote": best[1]}]}

    def t_compare_narrate(self, user, system):
        refs = [int(x) for x in re.findall(r"^#(\d+) ", user, re.M)]
        return {"summary": f"There are {len(refs)} differences between the versions; see the listed changes.", "material_changes": [{"change": f"Change {r}", "diff_ref": r} for r in refs[:5]]}

    def t_translate(self, user, system):
        tgt = re.search(r"Translate to ([A-Za-z ]+?)(?: from|\.)", user).group(1)
        text = ctx(user, "TEXT:\n")
        return {"translation": f"[{tgt}] " + text}

    def t_rewrite(self, user, system):
        text = ctx(user, "TEXT:\n")
        if "Correct spelling" in user:
            text = re.sub(r"\b(\w+) \1\b", r"\1", text, flags=re.I).replace("recieve", "receive")
            return {"rewritten": text, "notes": ["fixed spelling"]}
        if "Shorten" in user:
            return {"rewritten": " ".join(sents(text)[:1]) or text, "notes": []}
        if "plain, simple" in user:
            return {"rewritten": text.replace("utilise", "use").replace("commence", "start"), "notes": []}
        return {"rewritten": text, "notes": []}

    def t_entities(self, user, system):
        return {"entities": []}

    def t_classify(self, user, system):
        labels = re.search(r"from: ([^.]+)\.", user).group(1).split(", ")
        doc = user.split("DOCUMENT:\n", 1)[-1]
        pick = next((l for l in labels if l.lower() in doc.lower()), labels[0])
        return {"label": pick, "confidence": 0.8, "evidence": doc.strip().split("\n")[0][:60]}

    def t_extract_fields(self, user, system):
        return {"fields": []}

    def t_chat_rewrite(self, user, system):
        q = re.search(r"LAST QUESTION: (.+)", user).group(1)
        convo = user.split("CONVERSATION:\n", 1)[-1].split("\n\nRewrite")[0]
        subject = re.findall(r"user: (.+)", convo)
        topic = " ".join(re.findall(r"[A-Za-z]{4,}", subject[-1])[-3:]) if subject else "the document"
        return {"question": f"{q.rstrip('?')} regarding {topic}?"}

    def t_doc_reason(self, user, system):
        q = re.search(r"QUESTION: (.+)", user).group(1)
        qw = words(q)
        ps = passages(pblock(user))
        picks, per = [], {}
        for n, hdr, body in ps:
            dn = int(re.search(r"document (\d+)", hdr).group(1)) if re.search(r"document (\d+)", hdr) else 1
            sc = len(qw & words(body))
            if sc:
                picks.append((n, body, dn))
                per.setdefault(dn, sents(body)[0] if sents(body) else body[:100])
        if not picks:
            return {"answer": "No information.", "agreement": "insufficient", "per_document": [], "citations": []}
        nums = {dn: set(re.findall(r"\d[\d,]*", t)) for dn, t in per.items()}
        agree = "agree" if len({frozenset(v) for v in nums.values()}) <= 1 else "conflict"
        return {"answer": " ".join(per.values())[:400], "agreement": agree, "per_document": [{"document": dn, "finding": t} for dn, t in per.items()], "citations": [{"passage": picks[0][0]}]}

    # ------------------------------------------------------------------------------------------ RES handlers
    def t_query_expand(self, user, system):
        return {"queries": ["cooperative credit households", "sacco savings growth", "bad query with <script> chars!"]}

    def t_topic_title(self, user, system):
        phrases = re.search(r"about: ([^.]+)\.", user).group(1)
        return {"title": f"Examining {phrases.split(',')[0].strip()} among small businesses in Kenya"}

    def t_rq_generate(self, user, system):
        topic = re.search(r"Topic: ([^.]+)\.", user).group(1)
        return {"questions": [{"question": f"To what extent does {topic} influence household savings among SACCO members in Thika?"}, {"question": f"How do SACCO members in Nakuru experience {topic}?"},
                              {"question": "Should banks lower fees"}]}

    def _facts(self, user):
        return re.findall(r"^\[([a-z][a-z0-9\-]*\d{4}[a-z]?)\] (.+)$", user, re.M)

    def t_proposal_section(self, user, system):
        facts = self._facts(user)
        if not facts:
            return {"text": "This section describes the study in plain words and explains why it is needed for the college community."}
        key, ev = facts[0]
        words_ = ev.split()[:9]
        return {"text": f"Prior work [{key}] reported that " + " ".join(words_).lower() + ", which motivates this study of the topic in the Kenyan setting and its practical use for the college."}

    def t_review_section(self, user, system):
        facts = self._facts(user)
        parts = [f"[{k}] noted " + " ".join(e.split()[:8]).lower() for k, e in facts]
        return {"draft": "Across the studies, " + "; ".join(parts) + ". Taken together these studies point to a consistent but contested picture of the topic."}

    def t_evidence_extract(self, user, system):
        src = user.split("SOURCE:\n", 1)[-1].rsplit("\n\n", 1)[0]
        ss = sents(src)
        pick = next((s for s in ss if "participants" in s.lower() or "workshop" in s.lower()), ss[0] if ss else src[:60])
        return {"items": [{"quote": pick, "kind": "finding"}, {"quote": "This sentence is invented and appears nowhere in the source text at all.", "kind": "claim"}]}

    def t_contradiction_adjudicate(self, user, system):
        return {"verdict": "contradict", "reason": "The two statements report clearly different results for the same measure."}

    def t_gap_statements(self, user, system):
        keys = re.findall(r"\[([a-z][a-z0-9\-]*\d{4}[a-z]?)\]", user)
        return {"gaps": [{"statement": "Little is known about this theme in rural counties, as several sources themselves point out.", "evidence": keys[:1]}]}

    def t_assistant_answer(self, user, system):
        q = re.search(r"QUESTION: (.+)", user).group(1)
        qw = words(q)
        best, bs = None, 0
        for n, hdr, body in passages(pblock(user)):
            for s in sents(body) or [body]:
                sc = len(qw & words(s))
                if sc > bs:
                    best, bs = (n, s), sc
        if not best:
            return {"answerable": False, "answer": "Not in the passages.", "citations": [], "next_actions": ["discover_sources"]}
        return {"answerable": True, "answer": best[1], "citations": [{"passage": best[0], "quote": best[1]}], "next_actions": ["extract_evidence"]}

    def t_stats_explain(self, user, system):
        res = json.loads(user.split("RESULT:\n", 1)[-1].split("\n\nExplain")[0])
        return {"explanation": f"The analysis gave {res.get('apa')}. The effect size was {res.get('effect')}. This describes association in this sample and a small sample limits how far it can be generalised."}

    def t_report_discussion(self, user, system):
        keys = re.findall(r"^\[([a-z][a-z0-9\-]*\d{4}[a-z]?)\]", user, re.M)
        k = keys[0] if keys else "none0000"
        return {"text": f"The results are broadly in line with earlier work [{k}], although the study design limits how strongly they can be interpreted. A larger sample would give more precise estimates and more cautious claims are therefore warranted."}

    def t_fact_check(self, user, system):
        claim = re.search(r"CLAIM: (.+)", user).group(1)
        qw = words(claim)
        for n, hdr, body in passages(pblock(user)):
            for s in sents(body) or [body]:
                if len(qw & words(s)) >= 3:
                    return {"verdict": "supported", "quote": s, "explanation": "The passage states this."}
        return {"verdict": "insufficient", "quote": "", "explanation": "Nothing relevant."}
