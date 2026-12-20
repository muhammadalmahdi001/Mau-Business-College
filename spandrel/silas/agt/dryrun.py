"""Workflow dry-run: see what a workflow *would* do before it does anything.

A real run calls tools, may email or open requests, and may wait for a human.  The dry-run walks the same graph with the same expression engine (``render``/``safe_eval``) but never calls a tool,
never runs an agent and never writes: tool and agent steps return *mock outputs* - the ones the caller supplies, or a skeleton inferred from the way later steps read them
(``steps.search.output.results[0].url`` implies a ``results`` list whose first item has a ``url``).  Transform, condition, foreach and ``when`` guards are evaluated for real, so wrong references,
type errors and unreachable steps show up here instead of in production.

What the report contains
* ``valid`` / ``errors``       definition and input problems, found by the real validators
* ``preflight``                per tool: does it exist, is it enabled, may *this person* use it, does it need approval, what is its side effect, is the rendered input valid for the tool's schema
* ``trace``                    each step in order: skipped (and why), rendered input, mock output, approval that would be requested, retries, errors and the ``on_error`` path taken
* ``outputs``                  the rendered workflow outputs
* ``estimate``                 tool calls, external calls, approvals, agent runs, the worst-case time on the critical path and whether the run would exceed the default limits
* ``coverage``                 steps that ran or were skipped, and which ``when`` guards were never true

``failure_matrix`` re-runs the workflow once per tool or agent step with that step failing, and with every approval rejected, and tabulates what each failure does to the outputs.
"""
from __future__ import annotations

import copy
import re
from typing import Any

from ..core.security import Principal
from ..errors import Forbidden, NotFound, SilasError, ValidationError
from .common import DEFAULT_LIMITS, render, safe_eval, validate_schema
from .tools import ToolContext, redact_secrets
from .workflow import MAX_FOREACH

SAMPLE_STRING = "sample"
_PURE = re.compile(r"^\{\{\s*(.+?)\s*\}\}$", re.S)


def walk_steps(steps: list[dict]):
    """Yields (step_id, step) for every step including a foreach body and an on_error fallback, which inherit the id of the step that owns them."""
    for s in steps:
        yield s["id"], s
        if s.get("type") == "foreach" and isinstance(s.get("do"), dict):
            yield s["id"], s["do"]
        oe = s.get("on_error")
        if isinstance(oe, dict) and isinstance(oe.get("fallback"), dict):
            yield s["id"], oe["fallback"]


def empty_references(source: Any, rendered: Any, path: str = "") -> list[str]:
    """Template expressions that stood alone as a value and rendered to nothing - the usual sign of a misspelt or missing reference."""
    out: list[str] = []
    if isinstance(source, str):
        m = _PURE.match(source.strip())
        if m and rendered in (None, "") and re.search(r"\b(steps|inputs|vars|item)\b", m.group(1)):
            out.append(f"{path or 'value'}: {{{{ {m.group(1)} }}}}")
    elif isinstance(source, dict) and isinstance(rendered, dict):
        for k, v in source.items():
            out += empty_references(v, rendered.get(k), f"{path}.{k}" if path else str(k))
    elif isinstance(source, list) and isinstance(rendered, list):
        for i, v in enumerate(source[: len(rendered)]):
            out += empty_references(v, rendered[i], f"{path}[{i}]")
    return out
MAX_TRACE_TEXT = 400


class Declined(ValidationError):
    """A person would decline an approval in this scenario."""


def short(value: Any, n: int = MAX_TRACE_TEXT) -> Any:
    if isinstance(value, str):
        return redact_secrets(value)[:n] + ("…" if len(value) > n else "")
    if isinstance(value, dict):
        return {str(k): short(v, n) for k, v in list(value.items())[:25]}
    if isinstance(value, list):
        return [short(v, n) for v in value[:8]] + ([f"… {len(value) - 8} more"] if len(value) > 8 else [])
    return value


def _strings(value: Any):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from _strings(v)
    elif isinstance(value, list):
        for v in value:
            yield from _strings(v)


def infer_mock(step_id: str, defn: dict) -> Any:
    """A skeleton output for a step, built from every place the definition reads ``steps.<id>.output...``."""
    path_rx = re.compile(rf"steps\.{re.escape(step_id)}\.output((?:\.[A-Za-z_]\w*|\[\d+\])*)")
    len_rx = re.compile(rf"len\(\s*steps\.{re.escape(step_id)}\.output((?:\.[A-Za-z_]\w*|\[\d+\])*)\s*\)")
    num_rx = re.compile(rf"steps\.{re.escape(step_id)}\.output((?:\.[A-Za-z_]\w*|\[\d+\])*)\s*(?:>=|<=|>|<)\s*\d")
    texts = list(_strings(defn.get("steps"))) + list(_strings(defn.get("outputs")))
    leaves: dict[str, Any] = {}
    for t in texts:
        for m in path_rx.finditer(t):
            leaves.setdefault(m.group(1), SAMPLE_STRING)
        for m in len_rx.finditer(t):
            leaves[m.group(1)] = [SAMPLE_STRING]
        for m in num_rx.finditer(t):
            leaves[m.group(1)] = 1
    if not leaves:
        return {"_mock": True}
    root: Any = None
    for path, leaf in sorted(leaves.items(), key=lambda kv: len(kv[0])):
        root = _insert(root, re.findall(r"\.([A-Za-z_]\w*)|\[(\d+)\]", path), leaf)
    return root if root is not None else {"_mock": True}


def _insert(node: Any, parts: list[tuple[str, str]], leaf: Any) -> Any:
    if not parts:
        return leaf if not isinstance(node, (dict, list)) or not node else node
    key, idx = parts[0]
    if idx != "":
        i = int(idx)
        lst = node if isinstance(node, list) else []
        while len(lst) <= i:
            lst.append(None)
        lst[i] = _insert(lst[i], parts[1:], leaf)
        return lst
    d = node if isinstance(node, dict) else {}
    d[key] = _insert(d.get(key), parts[1:], leaf)
    return d


class WorkflowDryRun:
    def __init__(self, app, agt):
        self.app, self.agt = app, agt
        self.wf = agt.workflows

    # ------------------------------------------------------------------ definition resolution
    def _definition(self, p: Principal, workflow: str | None, definition: dict | None) -> tuple[dict, str | None]:
        if definition is not None:
            return definition, None
        if not workflow:
            raise ValidationError("give a workflow id or slug, or a definition")
        got = self.wf.get(p, workflow)
        if "definition" not in got:
            raise Forbidden("you may not see this workflow's steps; ask its owner to run the dry-run")
        return got["definition"], got["name"]

    # ------------------------------------------------------------------ preflight
    def preflight(self, p: Principal, norm: dict, rendered_args: dict[str, dict] | None = None) -> list[dict]:
        out, seen = [], set()
        reg = self.agt.tools
        for sid, s in walk_steps(norm["steps"]):
            if s.get("type") != "tool" or (sid, s["tool"]) in seen:
                continue
            seen.add((sid, s["tool"]))
            row = {"step": sid, "tool": s["tool"], "exists": True, "enabled": True, "permitted": True, "requires_approval": False, "side_effect": None, "problems": []}
            try:
                tool = reg.get(p.tenant_id, s["tool"])
                row["side_effect"], row["permission"] = tool.side_effect, tool.permission
                row["requires_approval"] = bool(self.agt.invoker.needs_approval(tool, None))
                if not p.can(tool.permission):
                    row["permitted"] = False
                    row["problems"].append(f"you lack the permission '{tool.permission}'")
                if rendered_args and sid in rendered_args:
                    problems = validate_schema(rendered_args[sid], tool.input_schema)
                    row["problems"] += [f"input: {x}" for x in problems[:4]]
            except NotFound as exc:
                row["exists"] = False
                row["problems"].append(exc.message)
            except Forbidden as exc:
                row["enabled"] = False
                row["problems"].append(exc.message)
            out.append(row)
        return out

    # ------------------------------------------------------------------ the simulation
    def run(self, p: Principal, *, workflow: str | None = None, definition: dict | None = None, inputs: dict | None = None, mocks: dict | None = None, approvals: str = "approve",
            fail_steps: list[str] | None = None, auto_mock: bool = True) -> dict:
        p.require("agt.build")
        if approvals not in ("approve", "reject"):
            raise ValidationError("approvals must be 'approve' or 'reject'")
        raw, name = self._definition(p, workflow, definition)
        try:
            norm = self.wf.normalise(p, raw, check_refs=True)
        except SilasError as exc:
            return {"valid": False, "workflow": name, "errors": [{"stage": "definition", "message": exc.message, "detail": exc.detail}], "trace": [], "outputs": None}
        inputs = inputs or {}
        problems = validate_schema(inputs, norm["inputs"])
        if problems:
            return {"valid": False, "workflow": name, "errors": [{"stage": "inputs", "message": x} for x in problems[:8]], "trace": [], "outputs": None}
        mocks = mocks or {}
        fail = set(fail_steps or [])
        known = {sid for sid, _ in walk_steps(norm["steps"])} | {s["tool"] for _, s in walk_steps(norm["steps"]) if s.get("type") == "tool"}
        unknown = sorted((set(mocks) | fail) - known)
        errors = [{"stage": "mocks", "message": f"mock or failure for unknown step or tool '{u}'"} for u in unknown]
        state: dict = {"outputs": {}, "status": {}, "vars": {}}
        trace: list[dict] = []
        counters = {"tool_calls": 0, "external_calls": 0, "writes": 0, "approvals": 0, "agent_runs": 0, "steps": 0}
        rendered: dict[str, dict] = {}
        ctx_agent = ToolContext(self.app, p, self.agt, None, None)
        steps = {s["id"]: s for s in norm["steps"]}
        waves = self.wf._topo({sid: s["needs"] for sid, s in steps.items()})
        mock_used: dict[str, str] = {}
        guards_never_true = {s["id"] for s in steps.values() if s.get("when")}
        aborted: dict | None = None
        critical = 0.0
        dangling: list[dict] = []

        def mock_for(s: dict) -> Any:
            for key in (s["id"], s.get("tool")):
                if key in mocks:
                    mock_used[s["id"]] = "supplied"
                    return copy.deepcopy(mocks[key])
            if s.get("type") == "agent":
                mock_used[s["id"]] = "inferred"
                return infer_mock(s["id"], norm) if auto_mock and infer_mock(s["id"], norm) != {"_mock": True} else {"answer": f"<output of agent {s.get('agent')}>"}
            if not auto_mock:
                raise ValidationError(f"no mock output supplied for step '{s['id']}'; pass mocks.{s['id']}")
            mock_used[s["id"]] = "inferred"
            return infer_mock(s["id"], norm)

        def do(s: dict, ctx: dict) -> Any:
            t = s["type"]
            if s["id"] in fail:
                raise ValidationError(f"injected failure in step '{s['id']}'")
            if t == "transform":
                res = render(s["set"], ctx)
                for ref in empty_references(s["set"], res):
                    dangling.append({"step": s["id"], "message": f"a reference resolved to nothing: {ref}"})
                return res
            if t == "condition":
                return {"result": bool(safe_eval(s["if"], ctx))}
            if t == "tool":
                args = render(s.get("input", {}), ctx)
                for ref in empty_references(s.get("input", {}), args):
                    dangling.append({"step": s["id"], "message": f"a reference resolved to nothing: {ref}"})
                rendered[s["id"]] = args if isinstance(args, dict) else {}
                tool = self.agt.invoker.check(ctx_agent, s["tool"], args)
                counters["tool_calls"] += 1
                counters["external_calls"] += tool.side_effect == "external"
                counters["writes"] += tool.side_effect == "write"
                if self.agt.invoker.needs_approval(tool, None) and not (s.get("approved_by") and state["outputs"].get(s["approved_by"], {}).get("output", {}).get("approved")):
                    counters["approvals"] += 1
                    trace_extra.append({"approval": "would pause for a person to approve", "role": str(self.app.config.get(f"agt.approval_role.{s['tool']}", p.tenant_id, self.app.config.get("agt.approval_role", p.tenant_id, "staff")))})
                    if approvals == "reject":
                        raise Declined("a person declined this action in this scenario")
                trace_extra.append({"timeout_s": tool.timeout_s})
                return mock_for(s)
            if t == "agent":
                goal = render(s["goal"], ctx)
                if not isinstance(goal, str) or len(goal.strip()) < 3:
                    raise ValidationError(f"step '{s['id']}': the goal rendered empty")
                counters["agent_runs"] += 1
                trace_extra.append({"goal": short(goal, 200)})
                return mock_for(s)
            if t == "approval":
                counters["approvals"] += 1
                summary = render(s["summary"], ctx)
                trace_extra.append({"approval": "would ask a person", "summary": short(str(summary), 200)})
                return {"approved": approvals == "approve", "status": "approved" if approvals == "approve" else "rejected", "decided_by": "(simulated)", "reason": None}
            if t == "foreach":
                items = safe_eval(s["items"], ctx)
                if not isinstance(items, list):
                    raise ValidationError(f"step '{s['id']}': 'items' must evaluate to a list")
                if len(items) > MAX_FOREACH:
                    raise ValidationError(f"step '{s['id']}': at most {MAX_FOREACH} items may be processed (got {len(items)})")
                return [do({**s["do"], "id": f"{s['id']}_{i}"}, {**ctx, "item": it, "index": i}) for i, it in enumerate(items)]
            raise ValidationError(f"unknown step type {t}")

        trace_extra: list[dict] = []
        for wave in waves:
            wave_time = 0.0
            for sid in wave:
                s = steps[sid]
                entry: dict = {"step": sid, "type": s["type"], "wave": waves.index(wave) + 1}
                blocked = [n for n in s["needs"] if state["status"].get(n) == "failed" and steps[n].get("on_error", "fail") != "continue"]
                ctx = self.wf._ctx(state, inputs)
                if blocked:
                    state["outputs"][sid] = {"output": None, "status": "skipped", "error": f"skipped: step '{blocked[0]}' failed"}
                    state["status"][sid] = "skipped"
                    trace.append({**entry, "status": "skipped", "reason": f"step '{blocked[0]}' failed"})
                    continue
                if s.get("when"):
                    try:
                        go = self.wf._truthy(s["when"], ctx)
                    except SilasError as exc:
                        trace.append({**entry, "status": "error", "error": f"the 'when' guard could not be evaluated: {exc.message}", "guard": s["when"]})
                        errors.append({"stage": "when", "step": sid, "message": exc.message})
                        state["outputs"][sid] = {"output": None, "status": "skipped", "error": exc.message}
                        state["status"][sid] = "skipped"
                        continue
                    if not go:
                        state["outputs"][sid] = {"output": None, "status": "skipped", "error": None}
                        state["status"][sid] = "skipped"
                        trace.append({**entry, "status": "skipped", "reason": f"guard false: {s['when']}"})
                        continue
                    guards_never_true.discard(sid)
                counters["steps"] += 1
                attempts = 1 + int((s.get("retry") or {}).get("max", 0))
                err = None
                out = None
                trace_extra.clear()
                for attempt in range(1, attempts + 1):
                    try:
                        out = do(s, ctx)
                        err = None
                        break
                    except Declined as exc:
                        err = exc
                        break
                    except SilasError as exc:
                        err = exc
                        trace_extra.append({"attempt_failed": attempt, "message": exc.message})
                    except (KeyError, IndexError, TypeError) as exc:
                        err = ValidationError(f"reference problem: {type(exc).__name__}: {exc}")
                        trace_extra.append({"attempt_failed": attempt, "message": str(err)})
                extra = {k: v for d in trace_extra for k, v in d.items()}
                if "timeout_s" in extra:
                    wave_time = max(wave_time, float(extra.pop("timeout_s")))
                oe = s.get("on_error", "fail")
                if err is None:
                    state["outputs"][sid] = {"output": out, "status": "ok", "error": None}
                    state["status"][sid] = "ok"
                    trace.append({**entry, "status": "ok", "input": short(rendered.get(sid)) if sid in rendered else None, "output": short(out), "mock": mock_used.get(sid), **extra})
                    continue
                if isinstance(oe, dict):
                    try:
                        fb = do({**oe["fallback"], "id": sid + "_fallback"}, ctx)
                        state["outputs"][sid] = {"output": fb, "status": "ok", "error": None}
                        state["status"][sid] = "ok"
                        trace.append({**entry, "status": "ok", "path": "fallback", "failed_with": err.message, "output": short(fb), **extra})
                        continue
                    except SilasError as exc:
                        err = exc
                state["outputs"][sid] = {"output": None, "status": "failed", "error": err.message}
                state["status"][sid] = "failed"
                trace.append({**entry, "status": "failed", "error": err.message, "on_error": oe if isinstance(oe, str) else "fallback", "retries": attempts - 1, **extra})
                if oe == "fail":
                    aborted = {"step": sid, "message": err.message}
                    break
            critical += wave_time
            if aborted:
                break
        outputs = None
        if not aborted:
            ctx = self.wf._ctx(state, inputs)
            outputs, out_errors = {}, []
            for k, v in norm.get("outputs", {}).items():
                try:
                    outputs[k] = short(render(v, ctx))
                except SilasError as exc:
                    out_errors.append({"stage": "outputs", "message": f"output '{k}': {exc.message}"})
            errors += out_errors
        pre = self.preflight(p, norm, rendered)
        warnings = list({(d["step"], d["message"]): d for d in dangling}.values())
        for row in pre:
            if row["problems"]:
                warnings.append({"step": row["step"], "message": f"tool '{row['tool']}': " + "; ".join(row["problems"])})
            elif row["side_effect"] in ("write", "external") and not row["requires_approval"]:
                warnings.append({"step": row["step"], "message": f"tool '{row['tool']}' has side effects ({row['side_effect']}) and does not need approval"})
        unread = [sid for sid in steps if steps[sid]["type"] in ("tool", "agent", "transform") and not any(f"steps.{sid}." in t for other in steps.values() if other["id"] != sid for t in _strings(other)) and not any(f"steps.{sid}." in t for t in _strings(norm.get("outputs")))]
        for sid in unread:
            if steps[sid]["type"] != "tool" or pre and next((r for r in pre if r["step"] == sid), {}).get("side_effect") in (None, "none", "read"):
                warnings.append({"step": sid, "message": f"the output of step '{sid}' is never used"})
        ran = [t for t in trace if t["status"] == "ok"]
        skipped = [t for t in trace if t["status"] == "skipped"]
        limits_hit = []
        if counters["steps"] > DEFAULT_LIMITS["max_steps"]:
            limits_hit.append(f"{counters['steps']} steps exceed the default limit of {DEFAULT_LIMITS['max_steps']}")
        if counters["tool_calls"] > DEFAULT_LIMITS["max_tool_calls"]:
            limits_hit.append(f"{counters['tool_calls']} tool calls exceed the default limit of {DEFAULT_LIMITS['max_tool_calls']}")
        if critical > DEFAULT_LIMITS["max_seconds"]:
            limits_hit.append(f"worst-case time {critical:g}s exceeds the default limit of {DEFAULT_LIMITS['max_seconds']:g}s")
        status = "aborted" if aborted else "completed_with_problems" if errors else "completed"
        return {"valid": not any(e["stage"] in ("definition", "inputs", "mocks") for e in errors), "workflow": name, "status": status, "aborted": aborted, "errors": errors, "warnings": warnings, "preflight": pre, "trace": trace, "outputs": outputs,
                "estimate": {**counters, "worst_case_seconds": round(critical, 1), "exceeds_default_limits": limits_hit, "waves": len(waves)},
                "coverage": {"steps_total": len(steps), "ran": len(ran), "skipped": len(skipped), "guards_never_true": sorted(guards_never_true), "mocks_used": mock_used},
                "notice": "Nothing was executed: tools and agents returned mock outputs. Inferred mocks contain whatever later steps read, so a misspelt field is only caught when you supply a real-shaped mock."}

    # ------------------------------------------------------------------ what happens when something fails
    def failure_matrix(self, p: Principal, *, workflow: str | None = None, definition: dict | None = None, inputs: dict | None = None, mocks: dict | None = None) -> dict:
        p.require("agt.build")
        base = self.run(p, workflow=workflow, definition=definition, inputs=inputs, mocks=mocks)
        if not base.get("valid"):
            return {"baseline": base, "scenarios": []}
        raw, _ = self._definition(p, workflow, definition)
        norm = self.wf.normalise(p, raw)
        scenarios = [{"scenario": "everything works", "approvals": "approve", "failing": None, "status": base["status"], "outputs": sorted((base["outputs"] or {}).keys())}]
        rej = self.run(p, workflow=workflow, definition=definition, inputs=inputs, mocks=mocks, approvals="reject")
        scenarios.append({"scenario": "every approval is rejected", "approvals": "reject", "failing": None, "status": rej["status"], "outputs": sorted((rej["outputs"] or {}).keys()), "stopped_at": (rej.get("aborted") or {}).get("step")})
        for sid, s in walk_steps(norm["steps"]):
            if s.get("type") not in ("tool", "agent") or s is not next(x for x in norm["steps"] if x["id"] == sid):
                continue
            r = self.run(p, workflow=workflow, definition=definition, inputs=inputs, mocks=mocks, fail_steps=[sid])
            skipped = [t["step"] for t in r["trace"] if t["status"] == "skipped"]
            scenarios.append({"scenario": f"step '{sid}' fails", "failing": sid, "on_error": s.get("on_error", "fail") if isinstance(s.get("on_error", "fail"), str) else "fallback", "status": r["status"],
                              "stopped_at": (r.get("aborted") or {}).get("step"), "steps_skipped": skipped, "outputs": sorted((r["outputs"] or {}).keys()), "lost_outputs": sorted(set(base["outputs"] or {}) - set(r["outputs"] or {}))})
        fragile = [x["failing"] for x in scenarios if x.get("failing") and x["status"] == "aborted"]
        return {"baseline_status": base["status"], "scenarios": scenarios, "single_points_of_failure": fragile,
                "advice": [f"step '{f}' has no fallback: if it fails the workflow stops; consider on_error 'continue' or a fallback" for f in fragile[:5]]}
