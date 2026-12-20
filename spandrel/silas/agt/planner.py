"""AGT006 Agent Task Planning and AGT007 Task Decomposition.

*Decomposition* (always available, deterministic) turns a goal written as a list, a sequence ("first ..., then ..., finally ...") or a fan-out ("for each of A, B, C ...") into sub-tasks,
infers which ones can run in parallel and which depend on earlier results, and suggests a tool for each from what the agent is allowed to use.

*Planning* builds on it: ``plan`` returns an executable plan - steps with dependencies, parallel groups, a critical-path length and a cost/time estimate - and checks it (unique ids, existing
tools, acyclic).  With a model enabled the model proposes the plan; the proposal is accepted only if it validates, otherwise the deterministic plan is returned with a warning.  A plan can be
converted into a workflow definition, which gives it versioning, approvals and scheduling.
"""
from __future__ import annotations

import re

from ..core.security import Principal
from ..errors import NoModelAvailable, ValidationError
from ..ext.common import tokens
from ..models.normalize import extract_json
from .common import validate_schema

NUMBERED = re.compile(r"(?m)^\s*(?:\d{1,2}[.)]|[-*•])\s+(.+)$")
SEQ_SPLIT = re.compile(r"(?i)(?:^|[,;.]\s*|\s)(?:and\s+)?(?:first|then|next|after that|afterwards|finally|lastly|and then|thereafter)\b(?!-)[,:]?\s*")
FANOUT = re.compile(r"(?i)\bfor\s+each\s+of(?:\s+the\s+following)?[:\s]+(.+?)(?:[,;]?\s+(?:do|then|and)\b|$)")
PARALLEL_MARK = re.compile(r"(?i)\b(in parallel|independently|at the same time|simultaneously|separately|also)\b")
DEPENDS_MARK = re.compile(r"(?i)\b(using (?:that|those|the result|the results|it)|based on (?:that|those|the)|from (?:that|those|the) (?:result|search|answer)|with (?:that|those)|the above|previous)\b")
TOOL_RULES = [
    (r"\b(calculate|compute|total|sum|percentage|percent|average|multiply|divide|how much is)\b", "calc.evaluate"),
    (r"\b(verify|fact[- ]check|is it true|confirm that|check (?:the )?claim)\b", "web.verify"),
    (r"\b(https?://\S+|open the page|read the page|read (?:the )?article)\b", "web.read"),
    (r"\b(search the web|google|look up online|find online|latest news|current (?:news|rate|price)|on the internet|web search)\b", "web.search"),
    (r"\b(policy|policies|handbook|fee structure|fees|regulation|calendar|syllabus|procedure|guideline|institutional|college document)\b", "kb.search"),
    (r"\b(assign|notify|send (?:a )?task|ask .* to review|hand over to)\b", "task.assign"),
    (r"\b(remember|note down|keep in mind)\b", "memory.remember"),
    (r"\b(recall|what did i say|previously stored)\b", "memory.recall"),
    (r"\b(extract (?:the )?(?:figures|numbers|amounts)|find (?:the )?(?:figures|amounts))\b", "text.extract_figures"),
    (r"\b(today'?s date|what day|current date|current time)\b", "datetime.now"),
]
LLM_VERBS = re.compile(r"(?i)\b(summari[sz]e|write|draft|explain|compare|analy[sz]e|recommend|decide|compose|rewrite|translate|evaluate|prepare|produce)\b")
PLAN_SCHEMA = {"type": "object", "required": ["steps"], "properties": {"steps": {"type": "array", "minItems": 1, "maxItems": 12, "items": {"type": "object", "required": ["id", "title"],
               "properties": {"id": {"type": "string", "pattern": r"^[a-z][a-z0-9_]{0,19}$"}, "title": {"type": "string", "maxLength": 200}, "tool": {"type": "string"},
                              "depends_on": {"type": "array", "items": {"type": "string"}}, "expected_output": {"type": "string", "maxLength": 200}}}}}}


def _clean(t: str) -> str:
    return re.sub(r"\s+", " ", t).strip(" ,;:.-—")


def split_goal(goal: str) -> tuple[list[str], str]:
    """Returns (sub-task texts, how they were found: 'list' | 'fanout' | 'sequence' | 'single')."""
    g = goal.strip()
    items = [m.group(1).strip() for m in NUMBERED.finditer(g)]
    if len(items) >= 2:
        return [_clean(i) for i in items if _clean(i)], "list"
    m = re.search(r"(?i)\bfor\s+each(?:\s+of(?:\s+the\s+following)?)?[:\s]+(.+)$", g, re.S)
    if m:
        prefix = _clean(g[: m.start()])
        parts = [x for x in (_clean(y) for y in re.split(r",|\band\b|;", m.group(1))) if x]
        if len(parts) >= 2:
            targets, action = [], prefix
            for i, part in enumerate(parts):
                words = part.split()
                if i < len(parts) - 1:
                    targets.append(part)
                    continue
                k = 0
                while k < len(words) and (words[k][:1].isupper() or words[k][:1].isdigit()):
                    k += 1
                targets.append(" ".join(words[:k]) or part)
                if k < len(words):
                    action = _clean(" ".join(words[k:])) if not prefix else prefix + " " + _clean(" ".join(words[k:]))
            base = action or "Handle"
            return [f"{base} (for {t})" for t in targets], "fanout"
    parts = [p for p in (_clean(x) for x in SEQ_SPLIT.split(g)) if len(p) > 3]
    if len(parts) >= 2:
        return parts, "sequence"
    semi = [p for p in (_clean(x) for x in re.split(r";|\.\s+(?=[A-Z])", g)) if len(p) > 3]
    if len(semi) >= 2:
        return semi, "sequence"
    return [_clean(g)], "single"


def suggest_tool(text: str, allowed: set[str] | None) -> tuple[str, str | None]:
    """(kind, tool): kind is 'tool' when a tool fits and is allowed, 'agent' for reasoning/writing work, else 'manual'."""
    low = text.lower()
    for rx, tool in TOOL_RULES:
        if re.search(rx, low) and (allowed is None or tool in allowed):
            return "tool", tool
    if LLM_VERBS.search(low) or len(low.split()) > 6:
        return "agent", None
    return "agent", None


def decompose(goal: str, *, allowed_tools: set[str] | None = None, max_steps: int = 10) -> dict:
    if not isinstance(goal, str) or not 5 <= len(goal.strip()) <= 4000:
        raise ValidationError("goal must be 5-4000 characters")
    texts, how = split_goal(goal)
    if len(texts) > max_steps:
        texts = texts[:max_steps]
    subtasks, prev = [], None
    for i, t in enumerate(texts, 1):
        kind, tool = suggest_tool(t, allowed_tools)
        parallel = how == "fanout" or bool(PARALLEL_MARK.search(t))
        dep = []
        if i > 1 and not parallel:
            if how == "sequence" or (how == "list" and DEPENDS_MARK.search(t)):
                dep = [f"t{i - 1}"]
        subtasks.append({"id": f"t{i}", "title": t, "kind": kind, "tool": tool, "depends_on": dep, "dependency_reason": ("explicit reference to earlier result" if DEPENDS_MARK.search(t) else "sequence" if dep else "independent")})
        prev = f"t{i}"
    return {"goal": goal.strip(), "pattern": how, "subtasks": subtasks, "count": len(subtasks)}


def levels(steps: list[dict]) -> list[list[str]]:
    deps = {s["id"]: set(s.get("depends_on") or []) for s in steps}
    done, out = set(), []
    while len(done) < len(deps):
        wave = sorted(k for k, d in deps.items() if k not in done and d <= done)
        if not wave:
            raise ValidationError("the plan contains a dependency cycle", detail={"steps": sorted(set(deps) - done)})
        out.append(wave)
        done |= set(wave)
    return out


def validate_plan(steps: list[dict], *, allowed_tools: set[str] | None, known_tools: set[str] | None = None, max_steps: int = 12) -> tuple[list[str], list[str]]:
    problems, warnings = [], []
    if not steps:
        return ["the plan has no steps"], []
    if len(steps) > max_steps:
        problems.append(f"the plan has {len(steps)} steps; the limit is {max_steps}")
    ids = [s.get("id") for s in steps]
    if len(set(ids)) != len(ids):
        problems.append("step ids are not unique")
    for s in steps:
        for d in s.get("depends_on") or []:
            if d not in ids:
                problems.append(f"step {s.get('id')} depends on unknown step {d}")
            elif d == s.get("id"):
                problems.append(f"step {s.get('id')} depends on itself")
        t = s.get("tool")
        if t:
            if known_tools is not None and t not in known_tools:
                problems.append(f"step {s['id']} uses unknown tool '{t}'")
            elif allowed_tools is not None and t not in allowed_tools:
                problems.append(f"step {s['id']} uses '{t}', which this agent may not use")
    if not problems:
        try:
            levels(steps)
        except ValidationError as exc:
            problems.append(exc.message)
    if sum(1 for s in steps if s.get("tool") in ("task.assign",)) and not any(s.get("kind") == "approval" for s in steps):
        warnings.append("a step creates a task for another person; it will pause for approval when run")
    return problems, warnings


def estimate(steps: list[dict]) -> dict:
    lv = levels(steps)
    t_tool, t_agent = 4.0, 15.0
    by_id = {s["id"]: s for s in steps}
    wave_time = [max((t_agent if by_id[i].get("kind") == "agent" else t_tool) for i in w) for w in lv]
    return {"steps": len(steps), "tool_calls": sum(1 for s in steps if s.get("kind") == "tool"), "agent_runs": sum(1 for s in steps if s.get("kind") == "agent"), "waves": len(lv),
            "critical_path_steps": len(lv), "parallel_groups": [w for w in lv if len(w) > 1], "est_seconds": round(sum(wave_time), 1), "est_model_calls": sum(3 for s in steps if s.get("kind") == "agent")}


class TaskPlanner:
    def __init__(self, app, system):
        self.app, self.system = app, system

    def _allowed(self, p: Principal, agent_ident: str | None) -> tuple[set[str] | None, dict | None]:
        if not agent_ident:
            return None, None
        row, cfg = self.system.agents.resolve_for_run(p, agent_ident)
        return set(cfg["allowed_tools"]), {"slug": row["slug"], "name": row["name"]}

    def decompose(self, p: Principal, goal: str, *, agent: str | None = None, max_steps: int = 10) -> dict:
        allowed, ag = self._allowed(p, agent)
        d = decompose(goal, allowed_tools=allowed, max_steps=max_steps)
        d["agent"] = ag
        return d

    def plan(self, p: Principal, goal: str, *, agent: str | None = None, use_model: bool = False, max_steps: int = 10) -> dict:
        p.require("agt.use")
        allowed, ag = self._allowed(p, agent)
        known = {t["name"] for t in self.system.tools.list(p.tenant_id) if t["enabled"]}
        det = decompose(goal, allowed_tools=allowed, max_steps=max_steps)
        warnings: list[str] = []
        steps = [{"id": s["id"], "title": s["title"], "kind": s["kind"], "tool": s["tool"], "depends_on": s["depends_on"], "expected_output": "result of: " + s["title"][:80]} for s in det["subtasks"]]
        method = "rules"
        if use_model:
            try:
                proposed = self._model_plan(p, goal, allowed, known, max_steps)
                steps, method = proposed, "model"
            except NoModelAvailable:
                warnings.append("no model is enabled; the rule-based plan is shown")
            except ValidationError as exc:
                warnings.append("the model's plan was rejected (" + exc.message + "); the rule-based plan is shown")
        problems, w2 = validate_plan(steps, allowed_tools=allowed, known_tools=known, max_steps=max_steps)
        if problems:
            raise ValidationError("the plan is not valid: " + "; ".join(problems[:4]), detail={"problems": problems})
        warnings += w2
        lv = levels(steps)
        return {"goal": goal.strip(), "method": method, "pattern": det["pattern"], "steps": steps, "waves": lv, "estimate": estimate(steps), "warnings": warnings, "agent": ag}

    def _model_plan(self, p: Principal, goal: str, allowed: set[str] | None, known: set[str], max_steps: int) -> list[dict]:
        from ..ai.llm import TaskLLM
        tools = sorted(allowed if allowed is not None else known)
        llm = TaskLLM(self.app, "agt", "You are a planning assistant. Break the goal into at most %d concrete steps. Each step has a short id (like s1), a title, an optional tool from the list, and depends_on (ids of earlier "
                                       "steps whose results it needs). Steps that do not need each other should not depend on each other. Use only these tools: %s." % (max_steps, ", ".join(tools) or "(none)"))
        res = llm.structured(p, "plan", f"Goal: {goal}", schema=PLAN_SCHEMA, temperature=0.1, max_tokens=900)
        data = res.data
        problems = validate_schema(data, PLAN_SCHEMA)
        if problems:
            raise ValidationError("; ".join(problems[:2]))
        steps = []
        for s in data["steps"][:max_steps]:
            kind = "tool" if s.get("tool") else "agent"
            steps.append({"id": s["id"], "title": s["title"], "kind": kind, "tool": s.get("tool"), "depends_on": s.get("depends_on") or [], "expected_output": s.get("expected_output", "")})
        probs, _ = validate_plan(steps, allowed_tools=allowed, known_tools=known, max_steps=max_steps)
        if probs:
            raise ValidationError("; ".join(probs[:2]))
        return steps

    def to_workflow(self, p: Principal, plan: dict, *, agent: str | None = None, params: dict | None = None) -> dict:
        """Converts a plan into a workflow definition.  Tool steps take the step title as their main input; agent steps need an agent."""
        agent = agent or (plan.get("agent") or {}).get("slug")
        steps = []
        for s in plan["steps"]:
            base = {"id": s["id"], "needs": list(s.get("depends_on") or [])}
            prior = ""
            if s["depends_on"]:
                prior = " Context from earlier steps: " + " ".join("{{ json(steps.%s.output) }}" % d for d in s["depends_on"])
            if s["kind"] == "tool" and s.get("tool"):
                inp = self._tool_input(s["tool"], s["title"], (params or {}).get(s["id"]))
                steps.append({**base, "type": "tool", "tool": s["tool"], "input": inp, "on_error": "continue" if s["depends_on"] else "fail"})
            else:
                if not agent:
                    raise ValidationError(f"step {s['id']} needs an agent to do its work; pass 'agent'")
                steps.append({**base, "type": "agent", "agent": agent, "goal": s["title"] + prior})
        last = steps[-1]["id"]
        outputs = {sid["id"]: "{{ steps.%s.output }}" % sid["id"] for sid in steps}
        return {"inputs": {"type": "object", "properties": {}}, "steps": steps, "outputs": outputs, "description": "generated from a plan: " + plan["goal"][:120]}

    @staticmethod
    def _tool_input(tool: str, title: str, override: dict | None) -> dict:
        if override:
            return override
        t = title[:380]
        return {"calc.evaluate": {"expression": "0"}, "web.search": {"query": t}, "web.verify": {"claim": t if len(t) >= 8 else t + " (claim)"}, "web.read": {"url": (re.search(r"https?://\S+", t) or re.match("", "")).group(0) if re.search(r"https?://\S+", t) else "https://example.org"},
                "kb.search": {"query": t}, "memory.remember": {"value": t}, "memory.recall": {"query": t}, "text.extract_figures": {"text": t}, "datetime.now": {},
                "task.assign": {"user_id": "REPLACE_ME", "title": t[:150]}}.get(tool, {})
