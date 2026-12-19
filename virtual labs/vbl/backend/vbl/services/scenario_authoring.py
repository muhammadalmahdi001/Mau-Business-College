"""Batch 27 - SX013 scenario authoring support: pure analysis and preview of a scenario definition, with no database access.

`analyse` goes beyond registers.validate_template (structure only) to tell an author what the scenario will actually do: every path through it
(capped), the lowest and highest score a student can reach, loops, choices that never differ, and variables that are used but never defined.
`preview` shows what a given seed produces - the drawn variables and the events of the first stage - using exactly the same random streams as a real
run, so a preview is what the student with that seed will see (tests compare the two).
"""

import random

MAX_PATHS = 2000


def draw(variables, seed):
    """Identical to InstRegisters._draw."""
    rng, out = random.Random(seed), {}
    for n in sorted(variables or {}):
        sp = variables[n]
        out[n] = (
            rng.choice(sp["choices"])
            if sp.get("choices")
            else rng.randint(sp["min"], sp["max"])
        )
    return out


def _targets(stage):
    return [c["goto"] for c in stage.get("choices", []) if c.get("goto")] + [
        n["goto"] for n in stage.get("next", []) if n.get("goto")
    ]


def analyse(definition, problems=()):
    """Returns {problems, warnings, stages, paths, score_min, score_max, shortest, longest, has_loop}. `problems` are blockers (from validate_template);
    warnings are advice. Paths are enumerated depth-first over choice and next edges; scoring uses each choice's `score` (0 when absent)."""
    stages = definition.get("stages") or []
    warnings = list(definition.get("_warnings", []))
    by = {s.get("id"): s for s in stages if isinstance(s, dict)}
    if problems or not stages:
        return {
            "problems": list(problems),
            "warnings": warnings,
            "stages": len(stages),
            "paths": 0,
            "score_min": None,
            "score_max": None,
            "shortest": None,
            "longest": None,
            "has_loop": False,
        }
    var_names = set((definition.get("variables") or {}).keys())
    used = set()
    for s in stages:
        for e in s.get("events", []):
            if e.get("when"):
                used.add(e["when"]["var"])
        for n in s.get("next", []):
            if n.get("if"):
                used.add(n["if"]["var"])
        for c in s.get("choices", []):
            for fx in c.get("effects", []):
                used.add(fx["var"])
    for v in sorted(used - var_names):
        warnings.append(
            f"variable {v!r} is used but not defined, so conditions on it can never be true"
        )
    for v in sorted(var_names - used):
        warnings.append(f"variable {v!r} is defined but never used")
    for s in stages:
        ch = s.get("choices", [])
        if (
            len(ch) > 1
            and len({c.get("score", 0) for c in ch}) == 1
            and len({c.get("goto") for c in ch}) == 1
        ):
            warnings.append(
                f"{s['id']}: all choices score and lead the same way, so the decision does not matter"
            )
        if ch and any("score" not in c for c in ch):
            warnings.append(f"{s['id']}: some choices have no score (counted as 0)")
        if not s.get("end") and not s.get("time_limit_minutes"):
            pass
    paths, loop = [], False
    stack = [(stages[0]["id"], 0, 1, (stages[0]["id"],))]
    truncated = False
    while stack:
        sid, score, length, seen = stack.pop()
        s = by[sid]
        if s.get("end"):
            paths.append((score, length))
            if len(paths) >= MAX_PATHS:
                truncated = True
                break
            continue
        outs = [
            (c["goto"], c.get("score", 0))
            for c in s.get("choices", [])
            if c.get("goto")
        ] + [(n["goto"], 0) for n in s.get("next", []) if n.get("goto")]
        for g, sc in outs:
            if g in seen:
                loop = True
                continue
            stack.append((g, score + sc, length + 1, seen + (g,)))
    if loop:
        warnings.append(
            "the scenario contains a loop; a student could revisit a stage (the analysis counts loop-free paths only)"
        )
    if truncated:
        warnings.append(
            f"more than {MAX_PATHS} paths; score range is for the first {MAX_PATHS} found"
        )
    if not paths:
        warnings.append("no loop-free path reaches an end stage")
    return {
        "problems": [],
        "warnings": warnings,
        "stages": len(stages),
        "paths": len(paths),
        "score_min": min((p[0] for p in paths), default=None),
        "score_max": max((p[0] for p in paths), default=None),
        "shortest": min((p[1] for p in paths), default=None),
        "longest": max((p[1] for p in paths), default=None),
        "has_loop": loop,
    }


def preview(definition, seed):
    """What a run started with `seed` begins with: variables, first stage, and its events (same RNG streams as InstRegisters._enter)."""
    if not isinstance(seed, int) or isinstance(seed, bool):
        raise ValueError("seed must be an integer")
    variables = draw(definition.get("variables"), seed)
    first = definition["stages"][0]
    rng = random.Random(f"{seed}:{first['id']}")
    events = []
    for ev in first.get("events", []):
        roll = rng.random() * 100
        c = ev.get("when")
        ok = True
        if c:
            v = variables.get(c["var"])
            from .registers import OPS

            ok = (
                (v == c["value"])
                if c["op"] == "EQ"
                else (isinstance(v, (int, float)) and OPS[c["op"]](v, c["value"]))
            )
        if ok and (ev.get("probability") is None or roll < ev["probability"]):
            events.append(ev["text"])
    return {
        "seed": seed,
        "variables": variables,
        "first_stage": first["id"],
        "events": events,
    }
