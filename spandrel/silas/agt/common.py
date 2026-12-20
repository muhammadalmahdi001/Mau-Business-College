"""Shared building blocks for the AGT module: limits, statuses, a JSON-Schema subset validator, a *safe* expression evaluator and the template language used by workflows.

Nothing here executes arbitrary code: expressions are parsed with ``ast`` and only a whitelist of node types, names and string methods is interpreted.
"""
from __future__ import annotations

import ast
import json
import math
import operator
import re
from typing import Any

from ..errors import Conflict, Forbidden, RateLimited, ValidationError

PERMISSION_NAMES = {"agt.use", "agt.build", "agt.approve", "agt.admin", "knowledge.read", "knowledge.write", "web.use", "web.admin", "edu.use", "doc.use", "res.use", "ana.use", "chat.use"}
RUN_STATUSES = ("queued", "running", "awaiting_approval", "succeeded", "failed", "cancelled", "timed_out", "limit_exceeded")
TERMINAL = {"succeeded", "failed", "cancelled", "timed_out", "limit_exceeded"}
DEFAULT_LIMITS = {"max_steps": 12, "max_tool_calls": 20, "max_tokens": 24000, "max_seconds": 120.0, "max_cost": 0.0, "max_depth": 3, "max_children": 6, "max_messages": 50,
                  "max_tool_output_chars": 6000, "max_output_chars": 12000}
CEILINGS = {"max_steps": 60, "max_tool_calls": 100, "max_tokens": 200000, "max_seconds": 900.0, "max_cost": 50.0, "max_depth": 5, "max_children": 20, "max_messages": 200,
            "max_tool_output_chars": 20000, "max_output_chars": 50000}


class LimitExceeded(RateLimited):
    code = "limit_exceeded"

    def __init__(self, which: str, used, limit):
        super().__init__(f"agent execution limit reached: {which} ({used} of {limit})", detail={"limit": which, "used": used, "max": limit})
        self.which = which


class ApprovalPending(Conflict):
    code = "approval_pending"


class RunCancelled(Conflict):
    code = "run_cancelled"


def clamp_limits(requested: dict | None, ceilings: dict | None = None) -> dict:
    """Merges requested limits over the defaults and refuses anything above the (tenant-configurable) ceiling."""
    ceil = {**CEILINGS, **(ceilings or {})}
    out = dict(DEFAULT_LIMITS)
    for k, v in (requested or {}).items():
        if k not in DEFAULT_LIMITS:
            raise ValidationError(f"unknown limit '{k}'", detail={"allowed": sorted(DEFAULT_LIMITS)})
        if isinstance(v, bool) or not isinstance(v, (int, float)) or v < 0:
            raise ValidationError(f"limit '{k}' must be a non-negative number")
        if k == "max_cost":
            if v > ceil[k]:
                raise ValidationError(f"limit 'max_cost' exceeds the allowed ceiling of {ceil[k]}", detail={"ceiling": ceil[k]})
        elif v == 0 or v > ceil[k]:
            raise ValidationError(f"limit '{k}' must be between 1 and the allowed ceiling of {ceil[k]}", detail={"ceiling": ceil[k]})
        out[k] = v
    return out


# --------------------------------------------------------------------------- JSON-Schema subset
_TYPES = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "array": list, "object": dict, "null": type(None)}


def validate_schema(value: Any, schema: dict, path: str = "$", *, depth: int = 0) -> list[str]:
    """Validates ``value`` against a JSON-Schema subset: type, enum, const, required, properties, additionalProperties, items, minItems/maxItems, minLength/maxLength, pattern, minimum/maximum."""
    errs: list[str] = []
    if depth > 12 or not isinstance(schema, dict):
        return errs
    t = schema.get("type")
    if t:
        types = t if isinstance(t, list) else [t]
        ok = False
        for tt in types:
            py = _TYPES.get(tt)
            if py is None:
                continue
            if tt in ("integer", "number") and isinstance(value, bool):
                continue
            if isinstance(value, py):
                ok = True
        if not ok:
            return [f"{path}: expected {'/'.join(types)}, got {type(value).__name__}"]
    if "enum" in schema and value not in schema["enum"]:
        errs.append(f"{path}: must be one of {schema['enum']}")
    if "const" in schema and value != schema["const"]:
        errs.append(f"{path}: must equal {schema['const']!r}")
    if isinstance(value, str):
        if "minLength" in schema and len(value) < schema["minLength"]:
            errs.append(f"{path}: shorter than {schema['minLength']}")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            errs.append(f"{path}: longer than {schema['maxLength']}")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errs.append(f"{path}: does not match pattern")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errs.append(f"{path}: below minimum {schema['minimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            errs.append(f"{path}: above maximum {schema['maximum']}")
    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            errs.append(f"{path}: needs at least {schema['minItems']} items")
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            errs.append(f"{path}: allows at most {schema['maxItems']} items")
        if "items" in schema:
            for i, v in enumerate(value[:200]):
                errs += validate_schema(v, schema["items"], f"{path}[{i}]", depth=depth + 1)
    if isinstance(value, dict):
        props = schema.get("properties", {})
        for r in schema.get("required", []):
            if r not in value:
                errs.append(f"{path}.{r}: required")
        for k, v in value.items():
            if k in props:
                errs += validate_schema(v, props[k], f"{path}.{k}", depth=depth + 1)
            elif schema.get("additionalProperties") is False:
                errs.append(f"{path}.{k}: not allowed")
    return errs[:20]


def check_schema_is_sane(schema: Any) -> list[str]:
    """Rejects schemas that are not valid objects of the supported subset (used when registering tools, workflows and agent output schemas)."""
    problems: list[str] = []

    def walk(s, path, depth=0):
        if depth > 8:
            problems.append(f"{path}: nested too deeply")
            return
        if not isinstance(s, dict):
            problems.append(f"{path}: schema must be an object")
            return
        t = s.get("type")
        if t is not None and not all(x in _TYPES for x in (t if isinstance(t, list) else [t])):
            problems.append(f"{path}: unknown type {t!r}")
        for k, v in (s.get("properties") or {}).items():
            walk(v, f"{path}.properties.{k}", depth + 1)
        if "items" in s:
            walk(s["items"], f"{path}.items", depth + 1)
        if "pattern" in s:
            try:
                re.compile(s["pattern"])
            except re.error:
                problems.append(f"{path}: invalid pattern")
        if "required" in s and not (isinstance(s["required"], list) and all(isinstance(x, str) for x in s["required"])):
            problems.append(f"{path}: required must be a list of names")
    walk(schema, "$")
    return problems


# --------------------------------------------------------------------------- safe expressions
_BIN = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow}
_CMP = {ast.Eq: operator.eq, ast.NotEq: operator.ne, ast.Lt: operator.lt, ast.LtE: operator.le, ast.Gt: operator.gt, ast.GtE: operator.ge, ast.In: lambda a, b: a in b,
        ast.NotIn: lambda a, b: a not in b, ast.Is: operator.is_, ast.IsNot: operator.is_not}
_FUNCS = {"len": len, "min": min, "max": max, "sum": sum, "abs": abs, "round": round, "int": int, "float": float, "str": str, "bool": bool, "any": any, "all": all, "sorted": sorted,
          "sqrt": math.sqrt, "floor": math.floor, "ceil": math.ceil, "log": math.log, "log10": math.log10, "exp": math.exp, "pow": math.pow, "isnan": math.isnan, "list": list,
          "range": lambda *a: list(range(*a))[:1000], "keys": lambda d: list(d.keys()), "values": lambda d: list(d.values()), "json": lambda v: json.dumps(v, default=str)}
_CONSTS = {"pi": math.pi, "e": math.e, "true": True, "false": False, "null": None, "None": None, "True": True, "False": False}
_STR_METHODS = {"lower", "upper", "strip", "lstrip", "rstrip", "startswith", "endswith", "split", "title", "replace", "count", "find", "join", "isdigit"}
MAX_NODES, MAX_POW, MAX_STR = 300, 64, 100_000


class ExprError(ValidationError):
    code = "bad_expression"


def safe_eval(expr: str, ctx: dict | None = None) -> Any:
    if not isinstance(expr, str) or not expr.strip():
        raise ExprError("expression is empty")
    if len(expr) > 2000:
        raise ExprError("expression is longer than 2000 characters")
    try:
        tree = ast.parse(expr.strip(), mode="eval")
    except SyntaxError as exc:
        raise ExprError(f"syntax error in expression: {exc.msg}", detail={"expression": expr[:200]}) from exc
    if sum(1 for _ in ast.walk(tree)) > MAX_NODES:
        raise ExprError("expression is too complex")
    return _ev(tree.body, ctx or {})


def _ev(n, ctx):
    if isinstance(n, ast.Constant):
        if isinstance(n.value, str) and len(n.value) > MAX_STR:
            raise ExprError("string literal too long")
        return n.value
    if isinstance(n, ast.Name):
        if n.id in ctx:
            return ctx[n.id]
        if n.id in _CONSTS:
            return _CONSTS[n.id]
        raise ExprError(f"unknown name '{n.id}'")
    if isinstance(n, ast.BoolOp):
        vals = [_ev(v, ctx) for v in n.values]
        return all(vals) if isinstance(n.op, ast.And) else any(vals)
    if isinstance(n, ast.UnaryOp):
        v = _ev(n.operand, ctx)
        if isinstance(n.op, ast.Not):
            return not v
        if isinstance(n.op, ast.USub):
            return -v
        if isinstance(n.op, ast.UAdd):
            return +v
        raise ExprError("unsupported unary operator")
    if isinstance(n, ast.BinOp):
        op = _BIN.get(type(n.op))
        if not op:
            raise ExprError("unsupported operator")
        a, b = _ev(n.left, ctx), _ev(n.right, ctx)
        if isinstance(n.op, ast.Pow) and (abs(b) > MAX_POW or abs(a) > 1e6):
            raise ExprError("exponent too large")
        if isinstance(n.op, ast.Mult) and (isinstance(a, (str, list)) or isinstance(b, (str, list))) and (len(a) if isinstance(a, (str, list)) else len(b)) * (b if isinstance(b, int) else a if isinstance(a, int) else 1) > MAX_STR:
            raise ExprError("result too large")
        try:
            return op(a, b)
        except ZeroDivisionError as exc:
            raise ExprError("division by zero") from exc
        except TypeError as exc:
            raise ExprError(f"cannot apply operator to these values: {exc}") from exc
    if isinstance(n, ast.Compare):
        left = _ev(n.left, ctx)
        for op, comp in zip(n.ops, n.comparators):
            right = _ev(comp, ctx)
            f = _CMP.get(type(op))
            if not f:
                raise ExprError("unsupported comparison")
            try:
                if not f(left, right):
                    return False
            except TypeError as exc:
                raise ExprError(f"cannot compare these values: {exc}") from exc
            left = right
        return True
    if isinstance(n, ast.IfExp):
        return _ev(n.body, ctx) if _ev(n.test, ctx) else _ev(n.orelse, ctx)
    if isinstance(n, (ast.List, ast.Tuple)):
        return [_ev(e, ctx) for e in n.elts]
    if isinstance(n, ast.Dict):
        return {_ev(k, ctx): _ev(v, ctx) for k, v in zip(n.keys, n.values) if k is not None}
    if isinstance(n, ast.Attribute):
        base = _ev(n.value, ctx)
        if n.attr.startswith("_"):
            raise ExprError("attribute access to names starting with '_' is not allowed")
        if base is None:
            return None                                   # a skipped or failed step has no output: reading from it yields nothing instead of an error
        if isinstance(base, dict):
            return base.get(n.attr)
        raise ExprError(f"cannot read '.{n.attr}' of a {type(base).__name__}")
    if isinstance(n, ast.Subscript):
        base, idx = _ev(n.value, ctx), _ev(n.slice, ctx) if not isinstance(n.slice, ast.Slice) else slice(*(_ev(x, ctx) if x else None for x in (n.slice.lower, n.slice.upper, n.slice.step)))
        try:
            return base[idx]
        except (KeyError, IndexError):
            return None
        except TypeError as exc:
            raise ExprError(f"cannot index this value: {exc}") from exc
    if isinstance(n, ast.Call):
        if isinstance(n.func, ast.Name) and n.func.id in _FUNCS:
            fn = _FUNCS[n.func.id]
        elif isinstance(n.func, ast.Attribute) and n.func.attr in _STR_METHODS:
            obj = _ev(n.func.value, ctx)
            if not isinstance(obj, str):
                raise ExprError(f"'.{n.func.attr}()' is only available on text")
            fn = getattr(obj, n.func.attr)
        else:
            raise ExprError("only whitelisted functions can be called")
        if n.keywords and not (isinstance(n.func, ast.Name) and n.func.id in ("round", "sorted", "sum", "min", "max")):
            raise ExprError("keyword arguments are not supported here")
        kw = {k.arg: _ev(k.value, ctx) for k in n.keywords}
        try:
            return fn(*[_ev(a, ctx) for a in n.args], **kw)
        except (TypeError, ValueError, OverflowError) as exc:
            raise ExprError(f"function call failed: {exc}") from exc
    if isinstance(n, ast.JoinedStr):
        raise ExprError("f-strings are not supported")
    raise ExprError(f"unsupported expression element: {type(n).__name__}")


# --------------------------------------------------------------------------- templates
_TPL = re.compile(r"\{\{\s*((?:(?!\}\}).)+?)\s*\}\}", re.S)


def render(value: Any, ctx: dict, *, depth: int = 0) -> Any:
    """Replaces ``{{ expression }}`` in strings (recursively in lists/dicts).  A string that is exactly one placeholder keeps the value's type; otherwise values are stringified."""
    if depth > 12:
        raise ExprError("template nesting too deep")
    if isinstance(value, str):
        m = _TPL.fullmatch(value.strip())
        if m:
            return safe_eval(m.group(1), ctx)

        def sub(mm):
            v = safe_eval(mm.group(1), ctx)
            return v if isinstance(v, str) else json.dumps(v, default=str) if isinstance(v, (dict, list)) else "" if v is None else str(v)
        out = _TPL.sub(sub, value)
        if len(out) > MAX_STR:
            raise ExprError("rendered text too long")
        return out
    if isinstance(value, list):
        return [render(v, ctx, depth=depth + 1) for v in value]
    if isinstance(value, dict):
        return {k: render(v, ctx, depth=depth + 1) for k, v in value.items()}
    return value


def referenced_names(value: Any) -> set[str]:
    """Root names used by the templates inside ``value`` (``steps.fetch.output.x`` -> {'steps'}) plus the step ids mentioned as ``steps.<id>``."""
    out: set[str] = set()

    def walk(v):
        if isinstance(v, str):
            for m in _TPL.finditer(v):
                for node in ast.walk(_parse_quiet(m.group(1))):
                    if isinstance(node, ast.Name):
                        out.add(node.id)
                for sid in re.findall(r"\bsteps\.([A-Za-z_][A-Za-z0-9_]*)", m.group(1)):
                    out.add("steps." + sid)
        elif isinstance(v, list):
            for x in v:
                walk(x)
        elif isinstance(v, dict):
            for x in v.values():
                walk(x)
    walk(value)
    return out


def _parse_quiet(expr: str):
    try:
        return ast.parse(expr.strip(), mode="eval")
    except SyntaxError:
        return ast.parse("0", mode="eval")


def truncate(text: str, limit: int) -> tuple[str, bool]:
    if len(text) <= limit:
        return text, False
    return text[:limit].rsplit(" ", 1)[0] + " …[truncated]", True


def to_text(v: Any, limit: int = 6000) -> str:
    s = v if isinstance(v, str) else json.dumps(v, default=str, ensure_ascii=False)
    return truncate(s, limit)[0]
