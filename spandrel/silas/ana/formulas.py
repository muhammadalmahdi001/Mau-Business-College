"""ANA024 Formula Generation Assistance.

* A safe spreadsheet-formula engine: tokenizer, precedence parser and evaluator (no ``eval``) for the formulas college staff use - arithmetic, comparison, text join, cell and range
  references (A1, $B$2, A1:B9, Sheet-less), and ~45 functions (SUM/AVERAGE/COUNT/MIN/MAX, IF/IFS/IFERROR/AND/OR/NOT, SUMIF(S)/COUNTIF(S)/AVERAGEIF(S), VLOOKUP/HLOOKUP/INDEX/MATCH/XLOOKUP,
  ROUND/ROUNDUP/ROUNDDOWN/ABS/MOD/POWER/SQRT, LEFT/RIGHT/MID/LEN/UPPER/LOWER/TRIM/CONCAT/TEXT, DATE/YEAR/MONTH/DAY/TODAY-free DATEDIF, PMT/FV/PV/NPV/IRR, RANK, PERCENTILE, MEDIAN, STDEV).
* ``generate`` builds the formula for a structured intent (aggregate with conditions, percentage, rank, running total, grade bands, lookup, growth, loan payment ...) using the real column
  letters of the dataset, then **evaluates it on the data** and compares with the answer computed independently from the Frame - a formula is only returned as verified when both agree.
* ``assist`` lets a Hugging Face model draft a formula from a request; the draft must parse, use only known functions, stay inside the sheet and (when an expected value is supplied) reproduce it.
"""
from __future__ import annotations

import datetime as dt
import math
import re
from dataclasses import dataclass
from typing import Any

from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, safe_float
from .ingest import col_to_index, index_to_col

MAX_CELLS_EVAL = 400_000


class XlError(Exception):
    """An Excel error value such as #DIV/0!."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


# ============================================================================================================ tokenizer
TOKEN_RX = re.compile(r"""\s*(?:
    (?P<num>\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)|
    (?P<str>"(?:[^"]|"")*")|
    (?P<ref>\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)|
    (?P<colrange>\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3})|
    (?P<func>[A-Za-z_][A-Za-z0-9_.]*(?=\())|
    (?P<bool>TRUE|FALSE)\b|
    (?P<err>\#[A-Z/0!?]+[!?]?)|
    (?P<op><=|>=|<>|[-+*/^&=<>%(),:;])
)""", re.X | re.I)


def tokenize(src: str) -> list[tuple[str, str]]:
    out, pos = [], 0
    s = src.strip()
    if s.startswith("="):
        s = s[1:]
    while pos < len(s):
        m = TOKEN_RX.match(s, pos)
        if not m or m.end() == pos:
            raise ValidationError(f"cannot read the formula near '{s[pos:pos + 12]}'")
        pos = m.end()
        kind = m.lastgroup
        out.append((kind, m.group(kind)))
    return out


# ============================================================================================================ parser -> AST
class Parser:
    PREC = {"=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5}

    def __init__(self, src: str):
        self.t = tokenize(src)
        self.i = 0
        self.src = src

    def peek(self):
        return self.t[self.i] if self.i < len(self.t) else (None, None)

    def take(self):
        tok = self.peek()
        self.i += 1
        return tok

    def parse(self):
        node = self.expr(0)
        if self.i != len(self.t):
            raise ValidationError(f"unexpected '{self.peek()[1]}' in the formula")
        return node

    def expr(self, minp: int):
        left = self.unary()
        while True:
            k, v = self.peek()
            if k != "op" or v not in self.PREC or self.PREC[v] < minp:
                break
            self.take()
            p = self.PREC[v]
            right = self.expr(p + (0 if v == "^" else 1))
            left = ("bin", v, left, right)
        return left

    def unary(self):
        k, v = self.peek()
        if k == "op" and v in "+-":
            self.take()
            return ("neg" if v == "-" else "pos", self.unary())
        node = self.primary()
        while self.peek() == ("op", "%"):
            self.take()
            node = ("bin", "/", node, ("num", 100.0))
        return node

    def primary(self):
        k, v = self.take()
        if k == "num":
            return ("num", float(v))
        if k == "str":
            return ("str", v[1:-1].replace('""', '"'))
        if k == "bool":
            return ("bool", v.upper() == "TRUE")
        if k == "err":
            return ("err", v.upper())
        if k == "ref":
            return ("ref", v.replace("$", "").upper())
        if k == "colrange":
            return ("colrange", v.replace("$", "").upper())
        if k == "func":
            name = v.upper()
            if self.take() != ("op", "("):
                raise ValidationError("function call expected '('")
            args = []
            if self.peek() == ("op", ")"):
                self.take()
                return ("call", name, args)
            while True:
                if self.peek() in (("op", ","), ("op", ";")):
                    args.append(("empty",))
                else:
                    args.append(self.expr(0))
                k2, v2 = self.take()
                if (k2, v2) == ("op", ")"):
                    break
                if (k2, v2) not in (("op", ","), ("op", ";")):
                    raise ValidationError("expected ',' or ')' in the argument list")
            return ("call", name, args)
        if (k, v) == ("op", "("):
            node = self.expr(0)
            if self.take() != ("op", ")"):
                raise ValidationError("missing ')'")
            return node
        raise ValidationError("the formula is incomplete" if k is None else f"unexpected '{v}'")


def parse(src: str):
    return Parser(src).parse()


def references(node, acc: list | None = None) -> list[str]:
    acc = [] if acc is None else acc
    if isinstance(node, tuple):
        if node[0] in ("ref", "colrange"):
            acc.append(node[1])
        for c in node[1:]:
            if isinstance(c, (tuple, list)):
                for cc in (c if isinstance(c, list) else [c]):
                    references(cc, acc)
    return acc


def functions_used(node, acc: set | None = None) -> set[str]:
    acc = set() if acc is None else acc
    if isinstance(node, tuple):
        if node[0] == "call":
            acc.add(node[1])
            for a in node[2]:
                functions_used(a, acc)
        else:
            for c in node[1:]:
                if isinstance(c, tuple):
                    functions_used(c, acc)
    return acc


# ============================================================================================================ evaluator
class Grid:
    """A sheet: ``cells[(row, col)]`` 0-based; evaluates formulas stored as strings starting with '='."""

    def __init__(self, cells: dict[tuple[int, int], Any], nrows: int, ncols: int):
        self.cells, self.nrows, self.ncols = cells, nrows, ncols
        self._cache: dict = {}
        self._stack: set = set()

    @classmethod
    def from_frame(cls, fr: Frame, header: bool = True) -> "Grid":
        cells = {}
        r0 = 1 if header else 0
        if header:
            for j, n in enumerate(fr.names):
                cells[(0, j)] = n
        for j, c in enumerate(fr.cols):
            for i, v in enumerate(c):
                if v is not None:
                    cells[(i + r0, j)] = v
        return cls(cells, fr.nrows + r0, fr.ncols)

    def get(self, r: int, c: int):
        key = (r, c)
        v = self.cells.get(key)
        if isinstance(v, str) and v.startswith("="):
            if key in self._cache:
                if isinstance(self._cache[key], XlError):
                    raise self._cache[key]
                return self._cache[key]
            if key in self._stack:
                raise XlError("#CIRCULAR!")
            self._stack.add(key)
            try:
                try:
                    val = Evaluator(self).eval(parse(v))
                except XlError as e:
                    val = e
            finally:
                self._stack.discard(key)
            self._cache[key] = val
            if isinstance(val, XlError):
                raise val
            return val
        return v

    def rng(self, a: str, b: str) -> list[list]:
        r0, c0 = _split(a)
        r1, c1 = _split(b)
        r0, r1 = sorted((r0, r1))
        c0, c1 = sorted((c0, c1))
        if (r1 - r0 + 1) * (c1 - c0 + 1) > MAX_CELLS_EVAL:
            raise XlError("#VALUE!")
        return [[self.get(r, c) for c in range(c0, c1 + 1)] for r in range(r0, r1 + 1)]


def _split(ref: str) -> tuple[int, int]:
    m = re.match(r"^([A-Z]+)(\d+)$", ref)
    if not m:
        raise XlError("#REF!")
    return int(m[2]) - 1, col_to_index(m[1])


def _flat(args) -> list:
    out = []
    for a in args:
        if isinstance(a, list):
            for row in a:
                out += row if isinstance(row, list) else [row]
        else:
            out.append(a)
    return out


def _nums(args, strict_scalars=True) -> list[float]:
    out = []
    for a in args:
        if isinstance(a, list):
            for v in _flat([a]):
                if isinstance(v, bool) or v is None or isinstance(v, str):
                    continue
                if isinstance(v, (int, float)):
                    out.append(float(v))
        elif isinstance(a, bool):
            out.append(float(a))
        elif isinstance(a, (int, float)):
            out.append(float(a))
        elif isinstance(a, str) and strict_scalars:
            try:
                out.append(float(a))
            except ValueError:
                raise XlError("#VALUE!")
    return out


def _num(v) -> float:
    if isinstance(v, bool):
        return float(v)
    if v is None:
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, (dt.date, dt.datetime)):
        return float((v - dt.date(1899, 12, 30)).days) if not isinstance(v, dt.datetime) else (v - dt.datetime(1899, 12, 30)).total_seconds() / 86400
    if isinstance(v, str):
        try:
            return float(v.replace(",", ""))
        except ValueError:
            raise XlError("#VALUE!")
    raise XlError("#VALUE!")


def _text(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, (dt.date, dt.datetime)):
        return v.isoformat()
    return str(v)


def _crit(c):
    """Excel criterion -> predicate."""
    if isinstance(c, str):
        m = re.match(r"^(<=|>=|<>|<|>|=)?(.*)$", c, re.S)
        op, rest = m[1] or "=", m[2]
        try:
            val = float(rest)
            isnum = True
        except ValueError:
            val, isnum = rest, False

        def cmp(v):
            if isnum:
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    x = float(v)
                else:
                    return op == "<>"
                return {"=": x == val, "<>": x != val, "<": x < val, ">": x > val, "<=": x <= val, ">=": x >= val}[op]
            if "*" in rest or "?" in rest:
                rx = re.compile("^" + re.escape(rest).replace(r"\*", ".*").replace(r"\?", ".") + "$", re.I)
                hit = isinstance(v, str) and bool(rx.match(v))
                return hit if op == "=" else (not hit if op == "<>" else False)
            s = _text(v).lower() if v is not None else ""
            return (s == rest.lower()) if op == "=" else (s != rest.lower()) if op == "<>" else False
        return cmp
    x = float(c) if isinstance(c, (int, float)) and not isinstance(c, bool) else c
    return lambda v: (isinstance(v, (int, float)) and not isinstance(v, bool) and float(v) == x) or v == x


class Evaluator:
    def __init__(self, grid: Grid):
        self.g = grid
        self.funcs = {name[3:]: getattr(self, name) for name in dir(self) if name.startswith("fn_")}

    def eval(self, n):
        k = n[0]
        if k == "num":
            return n[1]
        if k == "str":
            return n[1]
        if k == "bool":
            return n[1]
        if k == "err":
            raise XlError(n[1])
        if k == "empty":
            return None
        if k == "ref":
            if ":" in n[1]:
                a, b = n[1].split(":")
                return self.g.rng(a, b)
            r, c = _split(n[1])
            v = self.g.get(r, c)
            return v
        if k == "colrange":
            a, b = n[1].split(":")
            c0, c1 = sorted((col_to_index(a), col_to_index(b)))
            return [[self.g.get(r, c) for c in range(c0, c1 + 1)] for r in range(self.g.nrows)]
        if k == "neg":
            return -_num(self.eval(n[1]))
        if k == "pos":
            return self.eval(n[1])
        if k == "bin":
            return self.binop(n[1], self.eval(n[2]), self.eval(n[3]))
        if k == "call":
            fn = self.funcs.get(n[1].replace(".", "_"))
            if fn is None:
                raise XlError("#NAME?")
            if n[1] in ("IF", "IFERROR", "IFS"):
                return fn(n[2])
            return fn(*[self.eval(a) for a in n[2]])
        raise XlError("#VALUE!")

    def binop(self, op, a, b):
        if isinstance(a, list) or isinstance(b, list):
            raise XlError("#VALUE!")
        if op == "&":
            return _text(a) + _text(b)
        if op in ("=", "<>", "<", ">", "<=", ">="):
            if isinstance(a, str) and isinstance(b, str):
                a, b = a.lower(), b.lower()
            elif isinstance(a, str) != isinstance(b, str) and a is not None and b is not None:
                return op == "<>"
            else:
                a = 0 if a is None and not isinstance(b, str) else ("" if a is None else a)
                b = 0 if b is None and not isinstance(a, str) else ("" if b is None else b)
                if isinstance(a, (dt.date, dt.datetime)) or isinstance(b, (dt.date, dt.datetime)):
                    a, b = _num(a), _num(b)
            return {"=": a == b, "<>": a != b, "<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b}[op]
        x, y = _num(a), _num(b)
        if op == "+":
            return x + y
        if op == "-":
            return x - y
        if op == "*":
            return x * y
        if op == "/":
            if y == 0:
                raise XlError("#DIV/0!")
            return x / y
        if op == "^":
            try:
                return x ** y
            except (OverflowError, ZeroDivisionError):
                raise XlError("#NUM!")
        raise XlError("#VALUE!")

    # ---------------- aggregates
    def fn_SUM(self, *a): return math.fsum(_nums(a))
    def fn_AVERAGE(self, *a):
        v = _nums(a)
        if not v: raise XlError("#DIV/0!")
        return math.fsum(v) / len(v)
    def fn_COUNT(self, *a): return float(len(_nums(a, strict_scalars=False)))
    def fn_COUNTA(self, *a): return float(sum(1 for v in _flat(a) if v is not None and v != ""))
    def fn_COUNTBLANK(self, *a): return float(sum(1 for v in _flat(a) if v is None or v == ""))
    def fn_MIN(self, *a):
        v = _nums(a); return min(v) if v else 0.0
    def fn_MAX(self, *a):
        v = _nums(a); return max(v) if v else 0.0
    def fn_MEDIAN(self, *a):
        v = _nums(a)
        if not v: raise XlError("#NUM!")
        return nm.median(v)
    def fn_STDEV(self, *a):
        v = _nums(a)
        if len(v) < 2: raise XlError("#DIV/0!")
        return nm.stdev(v)
    fn_STDEV_S = fn_STDEV
    def fn_VAR(self, *a):
        v = _nums(a)
        if len(v) < 2: raise XlError("#DIV/0!")
        return nm.variance(v)
    def fn_PERCENTILE(self, arr, k):
        v = sorted(_nums([arr])); k = _num(k)
        if not v or not 0 <= k <= 1: raise XlError("#NUM!")
        return nm.quantile(v, k)
    fn_PERCENTILE_INC = fn_PERCENTILE
    def fn_RANK(self, x, arr, order=0):
        v = _nums([arr]); x = _num(x)
        if x not in v: raise XlError("#N/A")
        return float(1 + (sum(1 for y in v if y > x) if not _num(order) else sum(1 for y in v if y < x)))
    fn_RANK_EQ = fn_RANK
    def fn_LARGE(self, arr, k):
        v = sorted(_nums([arr]), reverse=True); k = int(_num(k))
        if not 1 <= k <= len(v): raise XlError("#NUM!")
        return v[k - 1]
    def fn_SMALL(self, arr, k):
        v = sorted(_nums([arr])); k = int(_num(k))
        if not 1 <= k <= len(v): raise XlError("#NUM!")
        return v[k - 1]
    def fn_SUMPRODUCT(self, *arrs):
        flat = [_flat([a]) for a in arrs]
        if len({len(f) for f in flat}) != 1: raise XlError("#VALUE!")
        return math.fsum(math.prod(float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) else 0.0 for x in col) for col in zip(*flat))
    def fn_CORREL(self, a, b):
        x, y = _nums([a]), _nums([b])
        r = nm.pearson_r(x, y) if len(x) == len(y) else None
        if r is None: raise XlError("#DIV/0!")
        return r

    # ---------------- conditional aggregates
    def _mask(self, pairs):
        if len(pairs) % 2: raise XlError("#VALUE!")
        masks = []
        for i in range(0, len(pairs), 2):
            rng, crit = _flat([pairs[i]]), _crit(pairs[i + 1] if not isinstance(pairs[i + 1], list) else pairs[i + 1][0][0])
            masks.append([bool(crit(v)) for v in rng])
        if len({len(m) for m in masks}) != 1: raise XlError("#VALUE!")
        return [all(col) for col in zip(*masks)]
    def fn_COUNTIF(self, rng, crit): return float(sum(self._mask([rng, crit])))
    def fn_COUNTIFS(self, *p): return float(sum(self._mask(list(p))))
    def fn_SUMIF(self, rng, crit, sumr=None):
        vals = _flat([sumr if sumr is not None else rng]); m = self._mask([rng, crit])
        return math.fsum(float(v) for v, k in zip(vals, m) if k and isinstance(v, (int, float)) and not isinstance(v, bool))
    def fn_SUMIFS(self, sumr, *p):
        vals = _flat([sumr]); m = self._mask(list(p))
        return math.fsum(float(v) for v, k in zip(vals, m) if k and isinstance(v, (int, float)) and not isinstance(v, bool))
    def fn_AVERAGEIF(self, rng, crit, avg=None):
        vals = _flat([avg if avg is not None else rng]); m = self._mask([rng, crit])
        v = [float(x) for x, k in zip(vals, m) if k and isinstance(x, (int, float)) and not isinstance(x, bool)]
        if not v: raise XlError("#DIV/0!")
        return math.fsum(v) / len(v)
    def fn_AVERAGEIFS(self, avg, *p):
        vals = _flat([avg]); m = self._mask(list(p))
        v = [float(x) for x, k in zip(vals, m) if k and isinstance(x, (int, float)) and not isinstance(x, bool)]
        if not v: raise XlError("#DIV/0!")
        return math.fsum(v) / len(v)
    def fn_MAXIFS(self, mx, *p):
        vals = _flat([mx]); m = self._mask(list(p))
        v = [float(x) for x, k in zip(vals, m) if k and isinstance(x, (int, float))]
        return max(v) if v else 0.0
    def fn_MINIFS(self, mn, *p):
        vals = _flat([mn]); m = self._mask(list(p))
        v = [float(x) for x, k in zip(vals, m) if k and isinstance(x, (int, float))]
        return min(v) if v else 0.0

    # ---------------- logic (lazy)
    def fn_IF(self, args):
        if not 2 <= len(args) <= 3: raise XlError("#VALUE!")
        c = self.eval(args[0])
        if isinstance(c, str): raise XlError("#VALUE!")
        if c: return self.eval(args[1])
        return self.eval(args[2]) if len(args) == 3 else False
    def fn_IFERROR(self, args):
        try:
            return self.eval(args[0])
        except XlError:
            return self.eval(args[1])
    def fn_IFS(self, args):
        for i in range(0, len(args) - 1, 2):
            if self.eval(args[i]): return self.eval(args[i + 1])
        raise XlError("#N/A")
    def fn_AND(self, *a): return all(bool(v) for v in _flat(a) if v is not None)
    def fn_OR(self, *a): return any(bool(v) for v in _flat(a) if v is not None)
    def fn_NOT(self, a): return not a
    def fn_ISBLANK(self, a): return a is None
    def fn_ISNUMBER(self, a): return isinstance(a, (int, float)) and not isinstance(a, bool)
    def fn_ISTEXT(self, a): return isinstance(a, str)

    # ---------------- math
    def fn_ABS(self, a): return abs(_num(a))
    def fn_SQRT(self, a):
        a = _num(a)
        if a < 0: raise XlError("#NUM!")
        return math.sqrt(a)
    def fn_POWER(self, a, b): return self.binop("^", a, b)
    def fn_MOD(self, a, b):
        if _num(b) == 0: raise XlError("#DIV/0!")
        return _num(a) % _num(b)
    def fn_ROUND(self, a, n=0):
        n = int(_num(n)); x = _num(a); f = 10 ** n
        return math.copysign(math.floor(abs(x) * f + 0.5) / f, x)
    def fn_ROUNDUP(self, a, n=0):
        n = int(_num(n)); x = _num(a); f = 10 ** n
        return math.copysign(math.ceil(abs(x) * f - 1e-12) / f, x)
    def fn_ROUNDDOWN(self, a, n=0):
        n = int(_num(n)); x = _num(a); f = 10 ** n
        return math.copysign(math.floor(abs(x) * f + 1e-12) / f, x)
    def fn_INT(self, a): return float(math.floor(_num(a)))
    def fn_LN(self, a):
        if _num(a) <= 0: raise XlError("#NUM!")
        return math.log(_num(a))
    def fn_EXP(self, a): return math.exp(_num(a))

    # ---------------- text
    def fn_LEN(self, a): return float(len(_text(a)))
    def fn_UPPER(self, a): return _text(a).upper()
    def fn_LOWER(self, a): return _text(a).lower()
    def fn_PROPER(self, a): return _text(a).title()
    def fn_TRIM(self, a): return re.sub(r" +", " ", _text(a)).strip()
    def fn_LEFT(self, a, n=1): return _text(a)[:int(_num(n))]
    def fn_RIGHT(self, a, n=1):
        n = int(_num(n)); return _text(a)[-n:] if n else ""
    def fn_MID(self, a, s, n): return _text(a)[int(_num(s)) - 1:int(_num(s)) - 1 + int(_num(n))]
    def fn_CONCAT(self, *a): return "".join(_text(v) for v in _flat(a))
    fn_CONCATENATE = fn_CONCAT
    def fn_TEXTJOIN(self, sep, skip, *a): return _text(sep).join(_text(v) for v in _flat(a) if not (skip and (v is None or v == "")))
    def fn_FIND(self, f, t, s=1):
        i = _text(t).find(_text(f), int(_num(s)) - 1)
        if i < 0: raise XlError("#VALUE!")
        return float(i + 1)
    def fn_SUBSTITUTE(self, t, o, n): return _text(t).replace(_text(o), _text(n))
    def fn_TEXT(self, v, fmt):
        f = _text(fmt)
        x = _num(v)
        if f.endswith("%"):
            d = len(f.split(".")[1]) - 1 if "." in f else 0
            return f"{x * 100:.{d}f}%"
        if "." in f:
            return f"{x:,.{len(f.split('.')[1])}f}" if "," in f else f"{x:.{len(f.split('.')[1])}f}"
        return f"{x:,.0f}" if "," in f else f"{x:.0f}"
    def fn_VALUE(self, a): return _num(a)

    # ---------------- dates
    def fn_DATE(self, y, m, d):
        y, m, d = int(_num(y)), int(_num(m)), int(_num(d))
        y += (m - 1) // 12; m = (m - 1) % 12 + 1
        return dt.date(y, m, 1) + dt.timedelta(days=d - 1)
    def _d(self, v):
        if isinstance(v, dt.datetime): return v.date()
        if isinstance(v, dt.date): return v
        return dt.date(1899, 12, 30) + dt.timedelta(days=int(_num(v)))
    def fn_YEAR(self, a): return float(self._d(a).year)
    def fn_MONTH(self, a): return float(self._d(a).month)
    def fn_DAY(self, a): return float(self._d(a).day)
    def fn_WEEKDAY(self, a, t=1): return float((self._d(a).weekday() + 1) % 7 + 1 if _num(t) == 1 else self._d(a).weekday() + 1)
    def fn_EOMONTH(self, a, m):
        d = self._d(a); t = d.year * 12 + d.month - 1 + int(_num(m)); y, mo = divmod(t, 12)
        return (dt.date(y + (mo + 1) // 12, (mo + 1) % 12 + 1, 1) - dt.timedelta(days=1)) if False else dt.date(y + (mo + 1) // 12, (mo + 1) % 12 + 1, 1) - dt.timedelta(days=1)
    def fn_DATEDIF(self, a, b, unit):
        d1, d2, u = self._d(a), self._d(b), _text(unit).upper()
        if d2 < d1: raise XlError("#NUM!")
        if u == "D": return float((d2 - d1).days)
        months = (d2.year - d1.year) * 12 + d2.month - d1.month - (1 if d2.day < d1.day else 0)
        if u == "M": return float(months)
        if u == "Y": return float(months // 12)
        raise XlError("#NUM!")
    def fn_DAYS(self, e, s): return float((self._d(e) - self._d(s)).days)
    def fn_NETWORKDAYS(self, s, e):
        d1, d2 = self._d(s), self._d(e); sgn = 1
        if d2 < d1: d1, d2, sgn = d2, d1, -1
        return float(sgn * sum(1 for i in range((d2 - d1).days + 1) if (d1 + dt.timedelta(days=i)).weekday() < 5))

    # ---------------- lookup
    def fn_VLOOKUP(self, key, table, col, approx=True):
        rows, ci = table, int(_num(col)) - 1
        if not rows or not 0 <= ci < len(rows[0]): raise XlError("#REF!")
        if not approx or approx is False:
            for r in rows:
                if r[0] == key or (isinstance(r[0], str) and isinstance(key, str) and r[0].lower() == key.lower()) or (isinstance(r[0], (int, float)) and isinstance(key, (int, float)) and float(r[0]) == float(key)):
                    return r[ci]
            raise XlError("#N/A")
        best = None
        for r in rows:
            if isinstance(r[0], (int, float)) and isinstance(key, (int, float)) and r[0] <= key and (best is None or r[0] >= best[0]):
                best = r
        if best is None: raise XlError("#N/A")
        return best[ci]
    def fn_HLOOKUP(self, key, table, row, approx=True):
        t = [list(c) for c in zip(*table)]
        return self.fn_VLOOKUP(key, t, row, approx)
    def fn_INDEX(self, arr, r, c=None):
        r = int(_num(r)); c = int(_num(c)) if c is not None else None
        if len(arr) == 1 and c is None: c, r = r, 1
        elif c is None: c = 1
        if not (1 <= r <= len(arr) and 1 <= c <= len(arr[0])): raise XlError("#REF!")
        return arr[r - 1][c - 1]
    def fn_MATCH(self, key, arr, mtype=1):
        flat = _flat([arr]); mt = int(_num(mtype))
        if mt == 0:
            for i, v in enumerate(flat):
                if v == key or (isinstance(v, str) and isinstance(key, str) and v.lower() == key.lower()) or (isinstance(v, (int, float)) and isinstance(key, (int, float)) and float(v) == float(key)):
                    return float(i + 1)
            raise XlError("#N/A")
        best = None
        for i, v in enumerate(flat):
            if isinstance(v, (int, float)) and isinstance(key, (int, float)) and ((mt == 1 and v <= key) or (mt == -1 and v >= key)) and (best is None or (mt == 1 and v >= flat[best]) or (mt == -1 and v <= flat[best])):
                best = i
        if best is None: raise XlError("#N/A")
        return float(best + 1)
    def fn_XLOOKUP(self, key, look, ret, notfound=None):
        lf, rf = _flat([look]), _flat([ret])
        for i, v in enumerate(lf):
            if v == key or (isinstance(v, str) and isinstance(key, str) and v.lower() == key.lower()) or (isinstance(v, (int, float)) and isinstance(key, (int, float)) and float(v) == float(key)):
                return rf[i]
        if notfound is not None: return notfound
        raise XlError("#N/A")

    # ---------------- finance
    def fn_PMT(self, rate, nper, pv, fv=0, typ=0):
        r, n, pv, fv, typ = _num(rate), _num(nper), _num(pv), _num(fv), _num(typ)
        if n == 0: raise XlError("#NUM!")
        if r == 0: return -(pv + fv) / n
        f = (1 + r) ** n
        return -(r * (pv * f + fv)) / ((1 + r * typ) * (f - 1))
    def fn_FV(self, rate, nper, pmt, pv=0, typ=0):
        r, n, p, pv, typ = _num(rate), _num(nper), _num(pmt), _num(pv), _num(typ)
        if r == 0: return -(pv + p * n)
        f = (1 + r) ** n
        return -(pv * f + p * (1 + r * typ) * (f - 1) / r)
    def fn_PV(self, rate, nper, pmt, fv=0, typ=0):
        r, n, p, fv, typ = _num(rate), _num(nper), _num(pmt), _num(fv), _num(typ)
        if r == 0: return -(fv + p * n)
        f = (1 + r) ** n
        return -(fv + p * (1 + r * typ) * (f - 1) / r) / f
    def fn_NPV(self, rate, *vals):
        r = _num(rate); v = _nums(vals)
        return math.fsum(x / (1 + r) ** (i + 1) for i, x in enumerate(v))
    def fn_IRR(self, vals, guess=0.1):
        v = _nums([vals])
        if not (any(x > 0 for x in v) and any(x < 0 for x in v)): raise XlError("#NUM!")
        f = lambda r: sum(x / (1 + r) ** i for i, x in enumerate(v))
        lo, hi = -0.99, 10.0
        if f(lo) * f(hi) > 0: raise XlError("#NUM!")
        for _ in range(200):
            mid = (lo + hi) / 2
            if f(lo) * f(mid) <= 0: hi = mid
            else: lo = mid
        return (lo + hi) / 2


def evaluate(formula: str, grid: Grid):
    """Evaluates ``formula`` on ``grid``.  Returns {value} or {error}."""
    try:
        node = parse(formula)
        v = Evaluator(grid).eval(node)
        if isinstance(v, list):
            v = v[0][0] if v and v[0] else None
        return {"value": _jsonable(v)}
    except XlError as e:
        return {"error": e.code}
    except ValidationError as e:
        return {"error": "#PARSE!", "message": str(e)}
    except (ZeroDivisionError, OverflowError, ValueError):
        return {"error": "#NUM!"}


def _jsonable(v):
    if isinstance(v, (dt.date, dt.datetime)):
        return v.isoformat()
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    return v


def validate_formula(formula: str, *, nrows: int, ncols: int, allowed: set | None = None) -> dict:
    """Static checks: parses, only known functions, references inside the sheet."""
    node = parse(formula)
    used = functions_used(node)
    ev = Evaluator(Grid({}, 0, 0))
    unknown = sorted(f for f in used if f.replace(".", "_") not in ev.funcs)
    out_of = []
    for ref in references(node):
        for part in ref.split(":"):
            if re.match(r"^[A-Z]+\d+$", part):
                r, c = _split(part)
                if r >= nrows or c >= ncols:
                    out_of.append(part)
    return {"ok": not unknown and not out_of, "functions": sorted(used), "unknown_functions": unknown, "outside_sheet": out_of, "references": references(node)}


# ============================================================================================================ generation
def _letters(fr: Frame) -> dict[str, str]:
    return {n: index_to_col(i) for i, n in enumerate(fr.names)}


def _rng(letters, col, n):
    c = letters[col]
    return f"{c}2:{c}{n + 1}"


def _quote(v):
    return '"' + str(v).replace('"', '""') + '"' if isinstance(v, str) else (str(v).lower() if isinstance(v, bool) else repr(v) if not isinstance(v, float) else repr(v))


def _crit_expr(op: str, v) -> str:
    if isinstance(v, str):
        return f'"{"" if op == "=" else op}{v}"'.replace('""', '"') if op != "=" else f'"{v}"'
    return f'"{op}{v}"'


def generate(fr: Frame, intent: dict) -> dict:
    """Builds a formula for ``intent`` and verifies it by evaluating it on the data.

    intent: {"op": sum|average|count|min|max|median|stdev|countif..., "column": name, "where": [{"column", "op", "value"}], "percent_of": ..., ...}
    Supported ops: sum, average, count, min, max, median, stdev, percent_change, share_of_total, rank, running_total, grade, lookup, loan_payment, growth_rate (CAGR), weighted_average, flag.
    """
    op = intent.get("op")
    if not op:
        raise ValidationError("intent needs op")
    letters = _letters(fr)
    n = fr.nrows
    for key in ("column", "by", "key_column", "value_column", "weights", "numerator", "denominator"):
        if intent.get(key) is not None and intent[key] not in letters:
            if fr.has(intent[key]):
                intent[key] = fr.names[fr.index(intent[key])]
            else:
                raise ValidationError(f"unknown column '{intent[key]}'", detail={"columns": fr.names[:60]})
    where = intent.get("where") or []
    conds = []
    for w in where:
        if w["column"] not in letters:
            w = {**w, "column": fr.names[fr.index(w["column"])]}
        conds.append((w["column"], w.get("op", "="), w["value"]))
    grid = Grid.from_frame(fr)
    cell = intent.get("target_cell")
    notes: list[str] = []
    expected = None
    f = None
    col = intent.get("column")
    if op in ("sum", "average", "min", "max", "count", "median", "stdev"):
        if op != "count" and col is None:
            raise ValidationError(f"{op} needs a column")
        if op != "count" and fr.dtype(col) not in ("int", "float"):
            raise ValidationError(f"'{col}' is not numeric")
        crit_args = ", ".join(f"{_rng(letters, c, n)}, {_crit_expr(o, v)}" for c, o, v in conds)
        base = _rng(letters, col, n) if col else _rng(letters, fr.names[0], n)
        if conds:
            if op == "sum": f = f"=SUMIFS({base}, {crit_args})"
            elif op == "average": f = f"=AVERAGEIFS({base}, {crit_args})"
            elif op == "count": f = f"=COUNTIFS({crit_args})"
            elif op == "max": f = f"=MAXIFS({base}, {crit_args})"
            elif op == "min": f = f"=MINIFS({base}, {crit_args})"
            else:
                raise ValidationError(f"{op} with conditions needs an array formula; filter the data first (ANA026) or use sum/average/count/min/max")
        else:
            f = {"sum": f"=SUM({base})", "average": f"=AVERAGE({base})", "count": f"=COUNTA({base})" if col is None or fr.dtype(col) not in ("int", "float") else f"=COUNT({base})", "min": f"=MIN({base})", "max": f"=MAX({base})", "median": f"=MEDIAN({base})", "stdev": f"=STDEV({base})"}[op]
        vals = [i for i in range(n) if all(_match(fr.col(c)[i], o, v) for c, o, v in conds)]
        if op == "count":
            expected = float(len(vals)) if col is None else float(sum(1 for i in vals if fr.col(col)[i] is not None))
        else:
            xs = [float(fr.col(col)[i]) for i in vals if safe_float(fr.col(col)[i]) is not None]
            expected = None if not xs else {"sum": math.fsum(xs), "average": nm.mean(xs), "min": min(xs), "max": max(xs), "median": nm.median(xs), "stdev": nm.stdev(xs) if len(xs) > 1 else None}[op]
        if conds:
            notes.append("MAXIFS/MINIFS need Excel 2019 or later (or Microsoft 365)")
    elif op == "percent_change":
        a, b = intent["old_cell"], intent["new_cell"]
        f = f"=IFERROR(({b}-{a})/ABS({a}),\"n/a\")"
        notes.append("ABS keeps the sign right when the starting value is negative; \"n/a\" avoids #DIV/0! when it is zero")
        ra, rb = _read_cell(grid, a), _read_cell(grid, b)
        expected = (rb - ra) / abs(ra) if ra not in (None, 0) and rb is not None else "n/a"
    elif op == "share_of_total":
        row = int(intent.get("row", 2))
        c = letters[col]
        f = f"={c}{row}/SUM(${c}$2:${c}${n + 1})"
        expected = (fr.col(col)[row - 2] or 0) / math.fsum(fr.numeric(col)) if math.fsum(fr.numeric(col)) else None
        notes.append("fill down; the $ signs keep the total range fixed; format as %")
    elif op == "rank":
        row = int(intent.get("row", 2))
        c = letters[col]
        f = f"=RANK({c}{row}, ${c}$2:${c}${n + 1}, {1 if intent.get('ascending') else 0})"
        v = fr.col(col)[row - 2]
        xs = fr.numeric(col)
        expected = float(1 + (sum(1 for y in xs if y < v) if intent.get("ascending") else sum(1 for y in xs if y > v)))
    elif op == "running_total":
        row = int(intent.get("row", n + 1))
        c = letters[col]
        f = f"=SUM(${c}$2:{c}{row})"
        expected = math.fsum(float(v) for v in fr.col(col)[:row - 1] if v is not None)
    elif op == "grade":
        bands = intent.get("bands") or [[70, "A"], [60, "B"], [50, "C"], [40, "D"]]
        bands = sorted(bands, key=lambda b: -b[0])
        fallback = intent.get("fallback", "E")
        row = int(intent.get("row", 2))
        c = f"{letters[col]}{row}"
        parts = ", ".join(f"{c}>={b[0]}, {_quote(b[1])}" for b in bands)
        f = f"=IFS({parts}, TRUE, {_quote(fallback)})"
        v = fr.col(col)[row - 2]
        expected = next((b[1] for b in bands if v is not None and v >= b[0]), fallback)
        notes.append("IFS needs Excel 2019+; for older versions nest IF(...)")
        alt = "=" + "".join(f"IF({c}>={b[0]}, {_quote(b[1])}, " for b in bands) + _quote(fallback) + ")" * len(bands)
        intent["_alternative"] = alt
    elif op == "lookup":
        key_col, val_col = intent["key_column"], intent["value_column"]
        key = intent["key"]
        kc, vc = letters[key_col], letters[val_col]
        f = f"=INDEX({vc}2:{vc}{n + 1}, MATCH({_quote(key)}, {kc}2:{kc}{n + 1}, 0))"
        expected = next((fr.col(val_col)[i] for i in range(n) if fr.col(key_col)[i] == key or (isinstance(key, str) and str(fr.col(key_col)[i]).lower() == key.lower())), "#N/A")
        notes.append("INDEX/MATCH works in every Excel version and is not broken by inserting columns (unlike VLOOKUP's column number)")
    elif op == "loan_payment":
        rate, years, principal = float(intent["annual_rate"]), float(intent["years"]), float(intent["principal"])
        per = int(intent.get("payments_per_year", 12))
        f = f"=-PMT({rate}/{per}, {years}*{per}, {principal})"
        i = rate / per
        expected = principal * i / (1 - (1 + i) ** (-years * per)) if i else principal / (years * per)
        grid = Grid({}, 1, 1)
    elif op == "growth_rate":
        a, b, years = intent["start_cell"], intent["end_cell"], intent["years"]
        f = f"=({b}/{a})^(1/{years})-1"
        ra, rb = _read_cell(grid, a), _read_cell(grid, b)
        expected = (rb / ra) ** (1 / float(years)) - 1 if ra and rb and ra > 0 and rb > 0 else None
    elif op == "weighted_average":
        v, w = letters[col], letters[intent["weights"]]
        f = f"=SUMPRODUCT({v}2:{v}{n + 1}, {w}2:{w}{n + 1})/SUM({w}2:{w}{n + 1})"
        pairs = [(float(a), float(b)) for a, b in zip(fr.col(col), fr.col(intent["weights"])) if a is not None and b is not None]
        expected = sum(a * b for a, b in pairs) / sum(b for _, b in pairs) if pairs and sum(b for _, b in pairs) else None
    elif op == "flag":
        row = int(intent.get("row", 2))
        c = f"{letters[col]}{row}"
        thr = intent["threshold"]
        cmp_ = intent.get("comparison", "<")
        f = f"=IF({c}{cmp_}{thr}, {_quote(intent.get('yes', 'Review'))}, {_quote(intent.get('no', 'OK'))})"
        v = fr.col(col)[row - 2]
        expected = (intent.get("yes", "Review") if _match(v, cmp_, thr) else intent.get("no", "OK")) if v is not None else intent.get("no", "OK")
    else:
        raise ValidationError(f"unsupported op '{op}'", detail={"ops": ["sum", "average", "count", "min", "max", "median", "stdev", "percent_change", "share_of_total", "rank", "running_total", "grade", "lookup", "loan_payment", "growth_rate", "weighted_average", "flag"]})
    got = evaluate(f, grid)
    verified = "value" in got and _same(got["value"], expected)
    out = {"formula": f, "verified": verified, "evaluated": got.get("value", got.get("error")), "expected_from_data": expected, "notes": notes, "intent": {k: v for k, v in intent.items() if not k.startswith("_")},
           "columns": {k: v for k, v in letters.items()}, "how_verified": "evaluated by the built-in formula engine on this dataset and compared with the value computed independently from the table"}
    if "_alternative" in intent:
        out["alternative_formula"] = intent["_alternative"]
        out["alternative_value"] = evaluate(out["alternative_formula"], grid).get("value")
    if not verified:
        out["warning"] = "the formula result did not match the independent computation; do not use it until the difference is explained"
    return out


def _read_cell(grid: Grid, ref: str):
    r, c = _split(ref.replace("$", "").upper())
    return grid.get(r, c)


def _match(v, op, target) -> bool:
    if v is None:
        return False
    try:
        if op == "=":
            return v == target or (isinstance(v, str) and isinstance(target, str) and v.lower() == target.lower())
        if op in ("<>", "!="):
            return not _match(v, "=", target)
        a, b = v, target
        return {"<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b}[op]
    except TypeError:
        return False


def _same(a, b) -> bool:
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool):
        return abs(a - b) <= 1e-9 * max(1.0, abs(a), abs(b))
    if isinstance(a, str) and isinstance(b, str):
        return a == b
    return a == b


def verify_formula(fr: Frame, formula: str, expected=None) -> dict:
    """Checks a formula written by a person or a model against the dataset: parse, functions, references, evaluation, optional expected value."""
    grid = Grid.from_frame(fr)
    try:
        static = validate_formula(formula, nrows=fr.nrows + 1, ncols=fr.ncols)
    except ValidationError as exc:
        return {"valid": False, "stage": "parse", "message": str(exc)}
    if not static["ok"]:
        return {"valid": False, "stage": "static", **static}
    got = evaluate(formula, grid)
    res = {"valid": "value" in got, "static": static, "evaluated": got.get("value", got.get("error"))}
    if expected is not None and "value" in got:
        res["matches_expected"] = _same(got["value"], expected)
    return res
