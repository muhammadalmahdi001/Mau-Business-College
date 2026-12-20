"""SIL017 AI Service Orchestration - DAG workflow engine with parallel waves, retries, timeouts and compensation (saga)."""
from __future__ import annotations
import time, traceback
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutTimeout
from dataclasses import dataclass, field
from typing import Any, Callable
from ..errors import ValidationError


@dataclass
class Step:
    name: str
    fn: Callable[[dict], Any]
    depends_on: list[str] = field(default_factory=list)
    retries: int = 0
    timeout_s: float | None = None
    compensate: Callable[[dict], None] | None = None
    optional: bool = False


@dataclass
class StepResult:
    name: str
    status: str = "pending"        # done | failed | skipped | compensated
    output: Any = None
    error: str | None = None
    attempts: int = 0
    duration_ms: float = 0


class Workflow:
    def __init__(self, name: str, steps: list[Step]):
        self.name, self.steps = name, {s.name: s for s in steps}
        if len(self.steps) != len(steps):
            raise ValidationError("duplicate step names")
        for s in steps:
            for d in s.depends_on:
                if d not in self.steps:
                    raise ValidationError(f"step {s.name} depends on unknown step {d}")
        self.waves = self._waves()

    def _waves(self) -> list[list[str]]:
        remaining, done, waves = set(self.steps), set(), []
        while remaining:
            ready = sorted(n for n in remaining if set(self.steps[n].depends_on) <= done)
            if not ready:
                raise ValidationError("workflow has a dependency cycle", detail={"remaining": sorted(remaining)})
            waves.append(ready)
            done |= set(ready)
            remaining -= set(ready)
        return waves


class Orchestrator:
    def __init__(self, max_parallel: int = 4, audit=None, events=None):
        self.pool = ThreadPoolExecutor(max_workers=max_parallel, thread_name_prefix="silas-orch")
        self.audit, self.events = audit, events

    def _run_step(self, step: Step, ctx: dict) -> StepResult:
        res = StepResult(step.name)
        t0 = time.perf_counter()
        for attempt in range(1, step.retries + 2):
            res.attempts = attempt
            try:
                if step.timeout_s:
                    fut = self.pool.submit(step.fn, ctx)
                    res.output = fut.result(timeout=step.timeout_s)
                else:
                    res.output = step.fn(ctx)
                res.status, res.error = "done", None
                break
            except FutTimeout:
                res.status, res.error = "failed", f"timeout after {step.timeout_s}s"
            except Exception as exc:
                res.status, res.error = "failed", f"{type(exc).__name__}: {exc}"
            time.sleep(min(0.05 * attempt, 0.5))
        res.duration_ms = round((time.perf_counter() - t0) * 1000, 2)
        return res

    def run(self, wf: Workflow, inputs: dict | None = None) -> dict:
        ctx: dict = {"inputs": inputs or {}, "results": {}}
        results: dict[str, StepResult] = {}
        failed_hard = False
        for wave in wf.waves:
            runnable = []
            for n in wave:
                s = wf.steps[n]
                dep_bad = any(results[d].status in ("failed", "skipped") and not wf.steps[d].optional for d in s.depends_on)
                if failed_hard or dep_bad:
                    results[n] = StepResult(n, "skipped")
                else:
                    runnable.append(s)
            if len(runnable) == 1:
                outs = [self._run_step(runnable[0], ctx)]
            else:
                futs = [self.pool.submit(self._run_step, s, ctx) for s in runnable]
                outs = [f.result() for f in futs]
            for r in outs:
                results[r.name] = r
                if r.status == "done":
                    ctx["results"][r.name] = r.output
                elif not wf.steps[r.name].optional:
                    failed_hard = True
        compensated = []
        if failed_hard:
            for n in reversed([x for w in wf.waves for x in w]):
                s, r = wf.steps[n], results[n]
                if r.status == "done" and s.compensate:
                    try:
                        s.compensate(ctx)
                        r.status = "compensated"
                        compensated.append(n)
                    except Exception as exc:
                        r.error = f"compensation failed: {exc}"
        ok = not failed_hard
        if self.audit:
            self.audit.record("workflow.run", target=wf.name, outcome="ok" if ok else "failed", detail={"compensated": compensated})
        if self.events:
            self.events.publish("workflow.finished", {"name": wf.name, "ok": ok})
        return {"workflow": wf.name, "ok": ok, "steps": {n: vars(r) for n, r in results.items()}, "outputs": ctx["results"], "compensated": compensated}
