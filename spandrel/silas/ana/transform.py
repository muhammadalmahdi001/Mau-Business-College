"""ANA026 Data Transformation Assistance.

A declarative, ordered pipeline of transformation steps applied to a dataset, producing a new dataset *version* with full lineage.  Each step validates its inputs against the current schema,
reports what changed (rows in/out, cells modified) and is deterministic, so the same pipeline on the same data always gives the same result (ANA030).  Steps: select, drop, rename, filter, derive
(safe expression language), cast, trim, case, replace, map_values, fillna, dedupe, sort, sample (seeded), bin, rank, standardise (z), minmax, log, clip, date_parts, split, concat_cols, group_agg,
pivot, melt, join (inner/left/right/outer), union.  ``suggest`` inspects a dataset and proposes the cleaning steps its quality findings call for; ``preview`` shows the effect without saving.
"""
from __future__ import annotations

import ast
import datetime as dt
import math
import operator
import random
import re
from collections import Counter, defaultdict
from typing import Callable

from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, coerce_column, parse_date, parse_number, safe_float

MAX_STEPS = 60
STEP_TYPES = ("select", "drop", "rename", "filter", "derive", "cast", "trim", "case", "replace", "map_values", "fillna", "dedupe", "sort", "sample", "bin", "rank", "standardise", "minmax", "log", "clip",
              "date_parts", "split", "concat_cols", "group_agg", "pivot", "melt", "join", "union", "drop_missing", "limit")


# ============================================================================================================ safe expression language
_BIN = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow}
_CMP = {ast.Eq: operator.eq, ast.NotEq: operator.ne, ast.Lt: operator.lt, ast.LtE: operator.le, ast.Gt: operator.gt, ast.GtE: operator.ge}
FUNCS: dict[str, Callable] = {
    "abs": abs, "round": lambda x, n=0: None if x is None else round(x, int(n)), "min": min, "max": max, "sqrt": lambda x: None if x is None or x < 0 else math.sqrt(x), "log": lambda x: None if x is None or x <= 0 else math.log(x),
    "log10": lambda x: None if x is None or x <= 0 else math.log10(x), "exp": lambda x: None if x is None else math.exp(x), "floor": lambda x: None if x is None else math.floor(x), "ceil": lambda x: None if x is None else math.ceil(x),
    "len": lambda x: None if x is None else len(str(x)), "upper": lambda x: None if x is None else str(x).upper(), "lower": lambda x: None if x is None else str(x).lower(), "strip": lambda x: None if x is None else str(x).strip(),
    "str": lambda x: None if x is None else str(x), "int": lambda x: None if x is None else int(x), "float": lambda x: None if x is None else float(x), "isnull": lambda x: x is None, "coalesce": lambda *a: next((v for v in a if v is not None), None),
    "year": lambda d: None if d is None else d.year, "month": lambda d: None if d is None else d.month, "day": lambda d: None if d is None else d.day, "weekday": lambda d: None if d is None else d.weekday(),
    "days_between": lambda a, b: None if a is None or b is None else (b - a).days if not isinstance(a, dt.datetime) else (b - a).days, "startswith": lambda s, p: None if s is None else str(s).startswith(p),
    "contains": lambda s, p: None if s is None else p in str(s), "left": lambda s, n: None if s is None else str(s)[:int(n)], "right": lambda s, n: None if s is None else str(s)[-int(n):], "between": lambda x, a, b: None if x is None else a <= x <= b,
    "iif": lambda c, a, b: a if c else b,
}


class Expr:
    """Compiles a restricted Python expression over column names.  Column names with spaces are written ``col("Fee Paid")``.  No attribute access, imports, comprehensions or calls except FUNCS."""

    def __init__(self, src: str, columns: list[str]):
        if len(src) > 600:
            raise ValidationError("expression is too long")
        try:
            self.tree = ast.parse(src.strip(), mode="eval").body
        except SyntaxError as exc:
            raise ValidationError(f"cannot read the expression: {exc.msg}") from exc
        self.cols = columns
        self.lower = {c.lower(): c for c in columns}
        self.used: set[str] = set()
        self._check(self.tree)

    def _name(self, n: str) -> str:
        if n in self.cols:
            return n
        if n.lower() in self.lower:
            return self.lower[n.lower()]
        raise ValidationError(f"unknown column '{n}' in expression", detail={"columns": self.cols[:50]})

    def _check(self, n):
        if isinstance(n, ast.Constant):
            if not isinstance(n.value, (int, float, str, bool, type(None))):
                raise ValidationError("unsupported constant")
        elif isinstance(n, ast.Name):
            if n.id in ("True", "False", "None"):
                return
            self.used.add(self._name(n.id))
        elif isinstance(n, ast.BinOp) and type(n.op) in _BIN:
            self._check(n.left); self._check(n.right)
        elif isinstance(n, ast.UnaryOp) and isinstance(n.op, (ast.USub, ast.UAdd, ast.Not)):
            self._check(n.operand)
        elif isinstance(n, ast.BoolOp):
            for v in n.values:
                self._check(v)
        elif isinstance(n, ast.Compare) and all(type(o) in _CMP or isinstance(o, (ast.In, ast.NotIn)) for o in n.ops):
            self._check(n.left)
            for c in n.comparators:
                self._check(c)
        elif isinstance(n, ast.IfExp):
            self._check(n.test); self._check(n.body); self._check(n.orelse)
        elif isinstance(n, ast.Tuple) or isinstance(n, ast.List):
            for e in n.elts:
                self._check(e)
        elif isinstance(n, ast.Call) and isinstance(n.func, ast.Name):
            if n.func.id == "col":
                if len(n.args) != 1 or not isinstance(n.args[0], ast.Constant) or not isinstance(n.args[0].value, str):
                    raise ValidationError("col() takes one quoted column name")
                self.used.add(self._name(n.args[0].value))
            elif n.func.id in FUNCS:
                for a in n.args:
                    self._check(a)
                if n.keywords:
                    raise ValidationError("keyword arguments are not supported")
            else:
                raise ValidationError(f"function '{n.func.id}' is not available", detail={"functions": sorted(FUNCS) + ["col"]})
        else:
            raise ValidationError(f"unsupported syntax in expression ({type(n).__name__})")

    def eval(self, row: dict):
        return self._ev(self.tree, row)

    def _ev(self, n, row):
        if isinstance(n, ast.Constant):
            return n.value
        if isinstance(n, ast.Name):
            if n.id in ("True", "False", "None"):
                return {"True": True, "False": False, "None": None}[n.id]
            return row[self._name(n.id)]
        if isinstance(n, ast.BinOp):
            a, b = self._ev(n.left, row), self._ev(n.right, row)
            if a is None or b is None:
                return None
            try:
                if isinstance(n.op, ast.Add) and isinstance(a, str) and isinstance(b, str):
                    return a + b
                if isinstance(n.op, ast.Sub) and isinstance(a, (dt.date, dt.datetime)) and isinstance(b, (dt.date, dt.datetime)):
                    return (a - b).days
                if isinstance(n.op, ast.Pow) and abs(b) > 100:
                    return None
                return _BIN[type(n.op)](a, b)
            except (ZeroDivisionError, OverflowError, TypeError, ValueError):
                return None
        if isinstance(n, ast.UnaryOp):
            v = self._ev(n.operand, row)
            if isinstance(n.op, ast.Not):
                return None if v is None else not v
            if v is None:
                return None
            return -v if isinstance(n.op, ast.USub) else +v
        if isinstance(n, ast.BoolOp):
            vals = [self._ev(v, row) for v in n.values]
            if isinstance(n.op, ast.And):
                return False if any(v is False or v == 0 and v is not None and not isinstance(v, str) for v in vals if v is not None) else (None if any(v is None for v in vals) else all(vals))
            return True if any(v for v in vals if v is not None) else (None if any(v is None for v in vals) else False)
        if isinstance(n, ast.Compare):
            left = self._ev(n.left, row)
            for op, c in zip(n.ops, n.comparators):
                right = self._ev(c, row)
                if isinstance(op, (ast.In, ast.NotIn)):
                    if left is None:
                        return None
                    ok = left in right if isinstance(right, (list, tuple)) else str(left) in str(right)
                    ok = ok if isinstance(op, ast.In) else not ok
                else:
                    if left is None or right is None:
                        return None
                    try:
                        ok = _CMP[type(op)](left, right)
                    except TypeError:
                        return None
                if not ok:
                    return False
                left = right
            return True
        if isinstance(n, ast.IfExp):
            t = self._ev(n.test, row)
            return self._ev(n.body, row) if t else self._ev(n.orelse, row)
        if isinstance(n, (ast.Tuple, ast.List)):
            return [self._ev(e, row) for e in n.elts]
        if isinstance(n, ast.Call):
            if n.func.id == "col":
                return row[self._name(n.args[0].value)]
            args = [self._ev(a, row) for a in n.args]
            if n.func.id in ("min", "max"):
                args = [a for a in args if a is not None]
                return FUNCS[n.func.id](args) if args else None
            try:
                return FUNCS[n.func.id](*args)
            except (TypeError, ValueError, OverflowError, AttributeError):
                return None
        raise ValidationError("unsupported expression")


# ============================================================================================================ steps
def _need(step: dict, *keys):
    for k in keys:
        if step.get(k) in (None, "", []):
            raise ValidationError(f"step '{step.get('type')}' needs '{k}'")


def _cols(fr: Frame, names) -> list[str]:
    if isinstance(names, str):
        names = [names]
    return [fr.names[fr.index(n)] for n in names]


def apply_step(fr: Frame, step: dict, resolver: Callable[[str], Frame] | None = None) -> tuple[Frame, dict]:
    t = step.get("type")
    if t not in STEP_TYPES:
        raise ValidationError(f"unknown step type '{t}'", detail={"types": list(STEP_TYPES)})
    n0, c0 = fr.nrows, fr.ncols
    info: dict = {"step": t}
    out = fr
    if t == "select":
        _need(step, "columns")
        out = fr.select(_cols(fr, step["columns"]))
    elif t == "drop":
        _need(step, "columns")
        out = fr.drop(_cols(fr, step["columns"]))
    elif t == "rename":
        _need(step, "mapping")
        out = fr.rename(step["mapping"])
    elif t in ("filter", "derive"):
        _need(step, "expr")
        e = Expr(step["expr"], fr.names)
        if t == "filter":
            keep = [i for i in range(fr.nrows) if e.eval(fr.row(i)) is True]
            out = fr.take(keep)
            info["removed"] = fr.nrows - len(keep)
        else:
            _need(step, "name")
            vals = [e.eval(fr.row(i)) for i in range(fr.nrows)]
            out = fr.with_column(step["name"], vals)
            info.update({"column": step["name"], "new_dtype": out.dtype(step["name"]), "nulls_created": sum(1 for v in vals if v is None) - (sum(1 for c in e.used for v in fr.col(c) if v is None) and 0)})
    elif t == "cast":
        _need(step, "column", "to")
        c = fr.names[fr.index(step["column"])]
        i = fr.index(c)
        raw = fr.cols[i]
        to = step["to"]
        if to in ("int", "float"):
            vals, bad = [], 0
            for v in raw:
                if v is None:
                    vals.append(None); continue
                x, _ = parse_number(v) if isinstance(v, str) else (safe_float(v) if not isinstance(v, bool) else float(v), None)
                if x is None:
                    bad += 1
                    vals.append(None)
                else:
                    vals.append(int(round(x)) if to == "int" else float(x))
            out = fr.with_column(c, vals, to)
            info["failed_to_parse"] = bad
        elif to in ("date", "datetime"):
            dayfirst = step.get("dayfirst", True)
            vals, bad = [], 0
            for v in raw:
                if v is None or isinstance(v, (dt.date, dt.datetime)):
                    vals.append(v); continue
                d, _ = parse_date(str(v), dayfirst)
                if d is None:
                    bad += 1
                vals.append(d)
            out = fr.with_column(c, vals, "date")
            info["failed_to_parse"] = bad
        elif to == "text":
            out = fr.with_column(c, [None if v is None else (v.isoformat() if hasattr(v, "isoformat") else str(v)) for v in raw], "text")
        elif to == "category":
            out = fr.with_column(c, [None if v is None else str(v) for v in raw], "category")
        elif to == "bool":
            out = fr.with_column(c, [None if v is None else (str(v).strip().lower() in ("1", "true", "yes", "y", "t")) for v in raw], "bool")
        else:
            raise ValidationError("to must be int, float, date, datetime, text, category or bool")
    elif t in ("trim", "case", "replace", "map_values", "split", "concat_cols"):
        out, info = _text_step(fr, step, t)
    elif t == "fillna":
        _need(step, "column", "strategy")
        from .quality import impute
        out, info2 = impute(fr, step["column"], step["strategy"], group_by=step.get("group_by"), add_flag=bool(step.get("flag", False)))
        info.update(info2)
    elif t == "drop_missing":
        cols = _cols(fr, step["columns"]) if step.get("columns") else fr.names
        mode = step.get("how", "any")
        ix = [fr.index(c) for c in cols]
        keep = [i for i in range(fr.nrows) if (all(fr.cols[j][i] is not None for j in ix) if mode == "any" else any(fr.cols[j][i] is not None for j in ix))]
        out = fr.take(keep)
        info["removed"] = fr.nrows - len(keep)
    elif t == "dedupe":
        cols = _cols(fr, step["columns"]) if step.get("columns") else fr.names
        keep_which = step.get("keep", "first")
        ix = [fr.index(c) for c in cols]
        seen: dict = {}
        for i in range(fr.nrows):
            k = tuple(fr.cols[j][i] for j in ix)
            if k not in seen or keep_which == "last":
                seen[k] = i
        keep = sorted(seen.values())
        out = fr.take(keep)
        info["removed"] = fr.nrows - len(keep)
    elif t == "sort":
        _need(step, "by")
        keys = [(b["column"], b.get("desc", False)) if isinstance(b, dict) else (b, False) for b in step["by"]] if isinstance(step["by"], list) else [(step["by"], bool(step.get("desc", False)))]
        out = fr.sort(keys)
    elif t == "limit":
        out = fr.head(int(step.get("n", 100)))
    elif t == "sample":
        k = int(step.get("n") or round(float(step.get("fraction", 0.1)) * fr.nrows))
        k = max(1, min(k, fr.nrows))
        rnd = random.Random(int(step.get("seed", 12345)))
        idx = sorted(rnd.sample(range(fr.nrows), k))
        out = fr.take(idx)
        info["seed"] = int(step.get("seed", 12345))
    elif t in ("bin", "rank", "standardise", "minmax", "log", "clip"):
        out, info = _numeric_step(fr, step, t)
    elif t == "date_parts":
        _need(step, "column")
        c = fr.names[fr.index(step["column"])]
        if fr.dtype(c) not in ("date", "datetime"):
            raise ValidationError(f"'{c}' is not a date column")
        parts = step.get("parts") or ["year", "month", "quarter", "weekday"]
        out = fr
        for p in parts:
            fn = {"year": lambda d: d.year, "month": lambda d: d.month, "day": lambda d: d.day, "quarter": lambda d: (d.month - 1) // 3 + 1, "weekday": lambda d: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d.weekday()],
                  "week": lambda d: d.isocalendar()[1], "year_month": lambda d: f"{d.year}-{d.month:02d}", "academic_term": lambda d: f"{d.year}-T{1 if d.month <= 4 else 2 if d.month <= 8 else 3}"}.get(p)
            if fn is None:
                raise ValidationError(f"unknown date part '{p}'")
            out = out.with_column(f"{c}_{p}", [None if v is None else fn(v) for v in fr.col(c)])
    elif t == "group_agg":
        out, info = _group_step(fr, step)
    elif t == "pivot":
        out, info = _pivot_step(fr, step)
    elif t == "melt":
        _need(step, "id_columns", "value_columns")
        ids, vals = _cols(fr, step["id_columns"]), _cols(fr, step["value_columns"])
        var, val = step.get("var_name", "variable"), step.get("value_name", "value")
        rows = []
        for i in range(fr.nrows):
            for v in vals:
                rows.append([fr.col(c)[i] for c in ids] + [v, fr.col(v)[i]])
        out = Frame.from_raw_columns(ids + [var, val], [list(c) for c in zip(*rows)] if rows else [[] for _ in ids + [var, val]], infer=False)
    elif t == "join":
        _need(step, "right", "on")
        if resolver is None:
            raise ValidationError("this step needs access to other datasets")
        right = resolver(step["right"])
        out, info = _join(fr, right, step)
    elif t == "union":
        _need(step, "other")
        if resolver is None:
            raise ValidationError("this step needs access to other datasets")
        other = resolver(step["other"])
        out = _union(fr, other)
    info.update({"rows_in": n0, "rows_out": out.nrows, "columns_in": c0, "columns_out": out.ncols})
    return out, info


def _text_step(fr: Frame, step: dict, t: str):
    info = {"step": t}
    cols = _cols(fr, step["columns"]) if step.get("columns") else [c for c, d in zip(fr.names, fr.dtypes) if d in ("text", "category", "id")]
    out = fr
    if t == "concat_cols":
        _need(step, "columns", "name")
        sep = step.get("sep", " ")
        vals = [sep.join(str(fr.col(c)[i]) for c in cols if fr.col(c)[i] is not None) or None for i in range(fr.nrows)]
        return fr.with_column(step["name"], vals, "text"), info
    if t == "split":
        _need(step, "column", "sep")
        c = fr.names[fr.index(step["column"])]
        parts = int(step.get("parts", 2))
        names = step.get("names") or [f"{c}_{k + 1}" for k in range(parts)]
        if len(names) != parts:
            raise ValidationError("names must match parts")
        cols_new = [[] for _ in range(parts)]
        for v in fr.col(c):
            bits = (str(v).split(step["sep"], parts - 1) if v is not None else [])
            bits += [None] * (parts - len(bits))
            for k in range(parts):
                cols_new[k].append(bits[k].strip() if isinstance(bits[k], str) and bits[k].strip() != "" else None)
        out = fr
        for nm_, cv in zip(names, cols_new):
            out = out.with_column(nm_, cv)
        return out, info
    if t == "replace":
        _need(step, "find")
        n = 0
        for c in cols:
            vals = []
            for v in fr.col(c):
                if isinstance(v, str):
                    nv = re.sub(step["find"], step.get("with", ""), v) if step.get("regex") else v.replace(step["find"], step.get("with", ""))
                    n += nv != v
                    vals.append(nv)
                else:
                    vals.append(v)
            out = out.with_column(c, vals)
        info["cells_changed"] = n
        return out, info
    if t == "map_values":
        _need(step, "column", "mapping")
        c = fr.names[fr.index(step["column"])]
        mp = {str(k).lower() if step.get("ignore_case", True) else str(k): v for k, v in step["mapping"].items()}
        n = 0
        vals = []
        for v in fr.col(c):
            key = str(v).lower() if step.get("ignore_case", True) and v is not None else str(v)
            if v is not None and key in mp:
                vals.append(mp[key]); n += 1
            else:
                vals.append(step["default"] if "default" in step and v is not None else v)
        info["cells_changed"] = n
        return fr.with_column(c, vals), info
    n = 0
    for c in cols:
        vals = []
        for v in fr.col(c):
            if isinstance(v, str):
                nv = re.sub(r"\s+", " ", v).strip() if t == "trim" else {"upper": v.upper(), "lower": v.lower(), "title": v.title(), "sentence": v[:1].upper() + v[1:].lower()}[step.get("mode", "title")]
                n += nv != v
                vals.append(nv)
            else:
                vals.append(v)
        out = out.with_column(c, vals, "category" if out.dtype(c) == "category" else None)
    info["cells_changed"] = n
    if t == "case" and step.get("mode", "title") not in ("upper", "lower", "title", "sentence"):
        raise ValidationError("mode must be upper, lower, title or sentence")
    return out, info


def _numeric_step(fr: Frame, step: dict, t: str):
    _need(step, "column")
    c = fr.names[fr.index(step["column"])]
    x = fr.col(c)
    if fr.dtype(c) not in ("int", "float"):
        raise ValidationError(f"'{c}' is not numeric")
    new = step.get("name") or f"{c}_{ {'bin': 'band', 'rank': 'rank', 'standardise': 'z', 'minmax': 'scaled', 'log': 'log', 'clip': 'clipped'}[t] }"
    info = {"step": t, "column": new}
    pres = [float(v) for v in x if v is not None]
    if not pres:
        raise ValidationError("the column has no values")
    if t == "bin":
        edges = step.get("edges")
        if edges:
            edges = sorted(float(e) for e in edges)
        else:
            k = int(step.get("bins", 5))
            if step.get("method", "equal_width") == "quantile":
                s = sorted(pres)
                edges = sorted({nm.quantile(s, q / k) for q in range(k + 1)})
            else:
                lo, hi = min(pres), max(pres)
                edges = [lo + (hi - lo) * q / k for q in range(k + 1)]
        labels = step.get("labels") or [f"[{edges[i]:g}, {edges[i + 1]:g}{']' if i == len(edges) - 2 else ')'}" for i in range(len(edges) - 1)]
        if len(labels) != len(edges) - 1:
            raise ValidationError(f"{len(edges) - 1} bins need {len(edges) - 1} labels")
        def lab(v):
            if v is None:
                return None
            for i in range(len(edges) - 1):
                if edges[i] <= v < edges[i + 1] or (i == len(edges) - 2 and v == edges[-1]):
                    return labels[i]
            return None
        vals = [lab(v) for v in x]
        info["edges"] = edges
        return fr.with_column(new, vals, "category"), info
    if t == "rank":
        idx = [i for i, v in enumerate(x) if v is not None]
        r = nm.ranks([float(x[i]) for i in idx])
        n = len(idx)
        vals = [None] * len(x)
        for i, rk in zip(idx, r):
            vals[i] = (n + 1 - rk) if step.get("descending", True) else rk
        if step.get("pct"):
            vals = [None if v is None else 100 * (n - v) / (n - 1) if n > 1 else 100.0 for v in vals]
        return fr.with_column(new, vals, "float"), info
    if t == "standardise":
        m, s = nm.mean(pres), nm.stdev(pres)
        if not s:
            raise ValidationError("the column is constant; cannot standardise")
        info.update({"mean": m, "sd": s})
        return fr.with_column(new, [None if v is None else (float(v) - m) / s for v in x], "float"), info
    if t == "minmax":
        lo, hi = min(pres), max(pres)
        if lo == hi:
            raise ValidationError("the column is constant; cannot rescale")
        info.update({"min": lo, "max": hi})
        return fr.with_column(new, [None if v is None else (float(v) - lo) / (hi - lo) for v in x], "float"), info
    if t == "log":
        off = float(step.get("offset", 0.0))
        if min(pres) + off <= 0:
            raise ValidationError("log needs positive values; set offset (e.g. 1) or filter first")
        return fr.with_column(new, [None if v is None else math.log(float(v) + off) for v in x], "float"), info
    lo = step.get("lower")
    hi = step.get("upper")
    if lo is None and hi is None:
        s = sorted(pres)
        lo, hi = nm.quantile(s, step.get("lower_pct", 0.01)), nm.quantile(s, step.get("upper_pct", 0.99))
    vals = [None if v is None else min(hi if hi is not None else v, max(lo if lo is not None else v, v)) for v in x]
    info.update({"lower": lo, "upper": hi, "values_clipped": sum(1 for a, b in zip(x, vals) if a is not None and a != b)})
    return fr.with_column(new, vals, "float" if fr.dtype(c) == "float" else None), info


AGG_FN = {"sum": lambda v: math.fsum(v), "mean": lambda v: nm.mean(v), "median": lambda v: nm.median(v), "min": min, "max": max, "count": len, "std": lambda v: nm.stdev(v) if len(v) > 1 else None,
          "first": lambda v: v[0], "last": lambda v: v[-1], "nunique": lambda v: len(set(v))}


def _group_step(fr: Frame, step: dict):
    _need(step, "by", "aggs")
    by = _cols(fr, step["by"])
    groups = fr.group_indices(by)
    names = list(by)
    cols_out = [[k[j] for k in groups] for j in range(len(by))]
    for spec in step["aggs"]:
        col, fn = spec.get("column"), spec.get("fn", "sum")
        if fn not in AGG_FN:
            raise ValidationError(f"unknown aggregate '{fn}'", detail={"aggregates": list(AGG_FN)})
        nm_ = spec.get("name") or (f"{col}_{fn}" if col else fn)
        vals = []
        for idx in groups.values():
            if fn == "count" and not col:
                vals.append(float(len(idx)))
                continue
            data = [fr.col(col)[i] for i in idx if fr.col(col)[i] is not None]
            if fn in ("sum", "mean", "median", "std") and fr.dtype(col) not in ("int", "float"):
                raise ValidationError(f"'{col}' is not numeric; {fn} needs numbers")
            vals.append(AGG_FN[fn](data) if data else (0 if fn in ("count", "nunique", "sum") else None))
        names.append(nm_)
        cols_out.append(vals)
    return Frame.from_raw_columns(names, cols_out, infer=False), {"step": "group_agg", "groups": len(groups)}


def _pivot_step(fr: Frame, step: dict):
    _need(step, "index", "columns")
    idx, cc = _cols(fr, step["index"]), fr.names[fr.index(step["columns"])]
    val, fn = step.get("values"), step.get("fn", "sum" if step.get("values") else "count")
    if fn not in AGG_FN:
        raise ValidationError(f"unknown aggregate '{fn}'")
    levels = sorted({v for v in fr.col(cc) if v is not None}, key=str)
    if len(levels) > 60:
        raise ValidationError(f"pivot would create {len(levels)} columns (limit 60)")
    groups = fr.group_indices(idx)
    cols_out = [[k[j] for k in groups] for j in range(len(idx))]
    names = list(idx)
    ci = fr.index(cc)
    for lv in levels:
        vals = []
        for rows in groups.values():
            sel = [i for i in rows if fr.cols[ci][i] == lv]
            if fn == "count" and not val:
                vals.append(float(len(sel)))
            else:
                d = [fr.col(val)[i] for i in sel if fr.col(val)[i] is not None]
                vals.append(AGG_FN[fn](d) if d else (0.0 if fn in ("sum", "count") else None))
        names.append(str(lv))
        cols_out.append(vals)
    return Frame.from_raw_columns(names, cols_out, infer=False), {"step": "pivot", "new_columns": [str(l) for l in levels]}


def _join(left: Frame, right: Frame, step: dict):
    on = step["on"]
    pairs = [(o, o) if isinstance(o, str) else (o[0], o[1]) for o in on] if isinstance(on, list) else [(on, on)]
    how = step.get("how", "left")
    if how not in ("inner", "left", "right", "outer"):
        raise ValidationError("how must be inner, left, right or outer")
    li = [left.index(a) for a, _ in pairs]
    ri = [right.index(b) for _, b in pairs]
    idx: dict = defaultdict(list)
    for j in range(right.nrows):
        k = tuple(right.cols[c][j] for c in ri)
        if None not in k:
            idx[k].append(j)
    suffix = step.get("suffix", "_right")
    rkeep = [c for c in range(right.ncols) if c not in ri]
    rn = [right.names[c] + (suffix if right.names[c] in left.names else "") for c in rkeep]
    rows_l, rows_r = [], []
    matched_r = set()
    for i in range(left.nrows):
        k = tuple(left.cols[c][i] for c in li)
        hits = idx.get(k, []) if None not in k else []
        if hits:
            for j in hits:
                rows_l.append(i); rows_r.append(j); matched_r.add(j)
        elif how in ("left", "outer"):
            rows_l.append(i); rows_r.append(None)
    if how in ("right", "outer"):
        for j in range(right.nrows):
            if j not in matched_r:
                rows_l.append(None); rows_r.append(j)
    if len(rows_l) > 2_000_000:
        raise ValidationError("the join is too large (many-to-many match); check the key columns")
    cols = []
    for c in range(left.ncols):
        col = []
        for a, b in zip(rows_l, rows_r):
            if a is not None:
                col.append(left.cols[c][a])
            else:
                kk = [x for x, (la, ra) in enumerate(zip(li, ri)) if la == c]
                col.append(right.cols[ri[kk[0]]][b] if kk and b is not None else None)
        cols.append(col)
    for c in rkeep:
        cols.append([None if b is None else right.cols[c][b] for b in rows_r])
    dts = left.dtypes + [right.dtypes[c] for c in rkeep]
    dups = max((len(v) for v in idx.values()), default=0)
    out = Frame(left.names + rn, cols, dts)
    info = {"step": "join", "how": how, "matched_left_rows": sum(1 for r in rows_r if r is not None), "unmatched_left_rows": sum(1 for a, b in zip(rows_l, rows_r) if a is not None and b is None)}
    if dups > 1:
        info["warning"] = f"the right dataset has up to {dups} rows per key, so left rows are repeated; check the grain before summing"
    return out, info


def _union(a: Frame, b: Frame) -> Frame:
    names = list(a.names) + [n for n in b.names if n not in a.names]
    cols, dts = [], []
    for n in names:
        ca = a.col(n) if n in a.names else [None] * a.nrows
        cb = b.col(n) if n in b.names else [None] * b.nrows
        cols.append(ca + cb)
        da = a.dtype(n) if n in a.names else None
        db = b.dtype(n) if n in b.names else None
        dts.append(da if da == db or db is None else db if da is None else "float" if {da, db} <= {"int", "float"} else "text")
    return Frame(names, cols, dts)


# ============================================================================================================ pipeline
def run_pipeline(fr: Frame, steps: list[dict], resolver: Callable[[str], Frame] | None = None, *, stop_on_error: bool = True) -> dict:
    if len(steps) > MAX_STEPS:
        raise ValidationError(f"pipelines are limited to {MAX_STEPS} steps")
    cur, log = fr, []
    for k, st in enumerate(steps):
        try:
            cur, info = apply_step(cur, st, resolver)
            info["index"] = k
            log.append(info)
        except ValidationError as exc:
            if stop_on_error:
                raise ValidationError(f"step {k + 1} ({st.get('type')}) failed: {exc.message if hasattr(exc, 'message') else exc}", detail={"step": k, "type": st.get("type")}) from exc
            log.append({"index": k, "step": st.get("type"), "error": str(exc)})
    return {"frame": cur, "log": log, "rows_in": fr.nrows, "rows_out": cur.nrows, "columns_out": cur.names}


def suggest(fr: Frame) -> dict:
    """Proposes cleaning steps from what the data shows (each suggestion carries its reason and a ready-to-run step)."""
    out = []
    from .quality import assess_quality, missing_analysis
    q = assess_quality(fr)
    ws = [c for c, d, col in zip(fr.names, fr.dtypes, fr.cols) if d in ("text", "category") and any(isinstance(v, str) and v != v.strip() for v in col)]
    if ws:
        out.append({"reason": f"stray whitespace in {ws}", "step": {"type": "trim", "columns": ws}})
    for f in q["findings"]:
        if f["rule"] == "label variants":
            out.append({"reason": f"labels in '{f['column']}' differ only by case or spacing", "step": {"type": "case", "columns": [f["column"]], "mode": "title"}})
        if f["rule"] == "duplicate rows":
            out.append({"reason": f"{f['count']} exact duplicate row(s)", "step": {"type": "dedupe"}})
        if f["rule"] == "duplicate key":
            out.append({"reason": f"duplicate key {f['column']}: decide which row to keep", "step": {"type": "dedupe", "columns": f["column"].split(","), "keep": "last"}})
        if f["rule"] == "empty column":
            out.append({"reason": f"'{f['column']}' is empty", "step": {"type": "drop", "columns": [f["column"]]}})
    m = missing_analysis(fr)
    for h in m["hidden_missing_codes"]:
        if "value" in h and isinstance(h["value"], (int, float)):
            out.append({"reason": h["reason"], "step": {"type": "derive", "name": h["column"], "expr": f"None if col('{h['column']}') == {h['value']} else col('{h['column']}')"}})
    for r in m["recommendations"]:
        if "median imputation" in r["action"]:
            out.append({"reason": f"{r['column']}: {r['reason']}", "step": {"type": "fillna", "column": r["column"], "strategy": "median", "flag": True}})
    for c, d, col in zip(fr.names, fr.dtypes, fr.cols):
        if d == "text" and col and any(v is not None for v in col):
            vals = [v for v in col if v is not None]
            if sum(1 for v in vals if parse_number(str(v))[0] is not None) / len(vals) > 0.6:
                out.append({"reason": f"'{c}' looks numeric but is stored as text", "step": {"type": "cast", "column": c, "to": "float"}})
    for c in fr.numeric_columns():
        x = fr.numeric(c)
        if len(x) > 20 and (nm.skewness(x) or 0) > 2 and min(x) >= 0:
            out.append({"reason": f"'{c}' is strongly right-skewed; a log scale may suit modelling", "step": {"type": "log", "column": c, "offset": 1}})
    return {"suggestions": out, "note": "Suggestions are starting points; review each reason before applying."}
