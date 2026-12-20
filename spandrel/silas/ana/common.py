"""Shared pieces for the ANA modules: the model wrapper (Hugging Face models through ``ModelService``), number-verification of model text, and small helpers."""
from __future__ import annotations

import math
import re

from ..ai.llm import TaskLLM

ANA_BASE = (
    "You are the analytics engine of SILAS, the AI platform of MAU BUSINESS COLLEGE (a Kenyan business college). You help students, trainers, finance staff and management understand "
    "data: student marks, fees, enrolment, budgets and survey results. You are given RESULTS computed by deterministic code from the user's dataset. Use only the numbers and facts in those "
    "RESULTS; never invent a number, column, group or trend, never round a figure into a different one, and say so when the results do not support a statement. Use KES for money and plain "
    "language a college manager can read. Do not claim causation from correlation."
)


def AnaLLM(app) -> TaskLLM:
    return TaskLLM(app, "ana", ANA_BASE)


NUM_RX = re.compile(r"(?<![\w.])[-+]?\d[\d,]*\.?\d*(?:[eE][-+]?\d+)?%?")


def numbers_in(text: str) -> list[float]:
    out = []
    for m in NUM_RX.finditer(text):
        t = m.group(0).rstrip("%").replace(",", "")
        try:
            out.append(float(t))
        except ValueError:
            continue
    return out


def collect_numbers(obj, acc: set | None = None, depth: int = 0) -> set:
    """All numbers anywhere in a result structure (and simple derivatives: rounded versions, percentages of fractions) - used to check model prose against computed facts."""
    acc = set() if acc is None else acc
    if depth > 12:
        return acc
    if isinstance(obj, bool) or obj is None:
        return acc
    if isinstance(obj, (int, float)):
        v = float(obj)
        if math.isfinite(v):
            acc.add(v)
            for nd in (0, 1, 2, 3, 4):
                acc.add(round(v, nd))
            acc.add(round(v * 100, 1)); acc.add(round(v * 100, 2)); acc.add(round(v * 100))
            acc.add(abs(v))
    elif isinstance(obj, dict):
        for v in obj.values():
            collect_numbers(v, acc, depth + 1)
    elif isinstance(obj, (list, tuple)):
        for v in obj[:500]:
            collect_numbers(v, acc, depth + 1)
    elif isinstance(obj, str):
        for n in numbers_in(obj):
            acc.add(n)
    return acc


def unsupported_numbers(text: str, facts: dict | list, *, tolerance: float = 0.006, ignore_small_ints: bool = True) -> list[float]:
    """Numbers in ``text`` that cannot be traced to ``facts`` (within rounding).  Small integers (list numbering, 'two groups') and years are ignored."""
    allowed = collect_numbers(facts)
    bad = []
    for n in numbers_in(text):
        if ignore_small_ints and float(n).is_integer() and (abs(n) <= 12 or 1900 <= abs(n) <= 2100):
            continue
        if any(abs(n - a) <= max(tolerance * max(abs(n), 1.0), 1e-9) or abs(abs(n) - abs(a)) <= tolerance * max(abs(n), 1.0) for a in allowed):
            continue
        bad.append(n)
    return bad


def slug(s: str, default: str = "data") -> str:
    t = re.sub(r"[^A-Za-z0-9]+", "_", s.strip()).strip("_").lower()
    if not t:
        return default
    return ("t_" + t) if t[0].isdigit() else t[:60]


def human(v, unit: str | None = None) -> str:
    if v is None:
        return "n/a"
    if isinstance(v, float) and not v.is_integer():
        s = f"{v:,.2f}" if abs(v) >= 100 else f"{v:.4g}"
    else:
        s = f"{int(v):,}"
    return f"KES {s}" if unit == "KES" else (s + "%" if unit == "%" else s)


def grounded(text: str, facts, *, min_words: int = 12, min_shared: int = 1) -> tuple[bool, str]:
    """Accepts model prose only if it is substantial AND repeats at least ``min_shared`` of the figures in the facts (so a fluent but empty answer is not accepted), and adds no figure that is not in the facts."""
    t = (text or "").strip()
    if len(t.split()) < min_words:
        return False, "too short to be a real explanation"
    bad = unsupported_numbers(t, facts)
    if bad:
        return False, f"it contained numbers not in the result ({bad[:5]})"
    allowed = collect_numbers(facts)
    fact_numbers = {n for n in allowed if n not in (0.0, 1.0)}
    if fact_numbers:
        shared = [n for n in numbers_in(t) if any(abs(n - a) <= 0.006 * max(abs(n), 1.0) for a in fact_numbers)]
        if len(shared) < min_shared:
            return False, "it did not use any of the computed figures"
    return True, ""
