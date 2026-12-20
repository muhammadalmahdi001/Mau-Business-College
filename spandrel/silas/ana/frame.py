"""Column-oriented table used by every ANA feature (pure Python, no third-party packages).

A ``Frame`` holds named columns of typed Python values (``None`` = missing).  Type inference understands the formats MAU staff actually paste into
spreadsheets: ``KES 12,500``, ``(1,200)`` accounting negatives, ``12%``, ``1.2e3``, day-first dates (``03/04/2026`` is 3 April), ``15 Mar 2026``,
``2026-03-15 14:30`` and the usual missing tokens (``NA``, ``n/a``, ``-``, ``null``).  The frame serialises to compact JSON (dates as ISO strings with a
dtype tag) so datasets can be stored, versioned and hashed deterministically (ANA030).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import re
import zlib
from collections import Counter, defaultdict
from typing import Any, Callable, Iterable, Sequence

from ..errors import ValidationError

MISSING_TOKENS = frozenset({"", "na", "n/a", "n.a.", "nan", "null", "none", "nil", "-", "--", "?", "#n/a", "#null!", "missing", "not available", "undefined"})
TRUE_TOKENS = frozenset({"true", "yes", "y", "t"})
FALSE_TOKENS = frozenset({"false", "no", "n", "f"})
MAX_CELLS = 5_000_000
MAX_COLUMNS = 400
CURRENCY_RX = re.compile(r"^(?:kes\.?|ksh\.?|kshs\.?|usd|us\$|eur|gbp|tzs|ugx|\$|€|£)\s*", re.I)
FLOATISH_RX = re.compile(r"\d\.|\.\d|\d[eE][+-]?\d")
NUM_RX = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")
MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
DATE_PATTERNS = [
    (re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})$"), "ymd"),
    (re.compile(r"^(\d{4})/(\d{1,2})/(\d{1,2})$"), "ymd"),
    (re.compile(r"^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$"), "dmy_or_mdy"),
    (re.compile(r"^(\d{1,2})[ \-]([A-Za-z]{3,9})[ \-,]+(\d{4})$"), "d_mon_y"),
    (re.compile(r"^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$"), "mon_d_y"),
]
DATETIME_RX = re.compile(r"^(.*?)[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(am|pm)?(?:Z|[+-]\d{2}:?\d{2})?$", re.I)
ID_HINT = re.compile(r"(^|[_\s])(id|code|reg|regno|reg_no|admission|adm|no|number|ref|reference|phone|mobile|msisdn|account|acc)([_\s]|$)", re.I)


def is_missing(v: Any) -> bool:
    return v is None or (isinstance(v, float) and math.isnan(v)) or (isinstance(v, str) and v.strip().lower() in MISSING_TOKENS)


def parse_number(s: str) -> tuple[float | None, str | None]:
    """Parses a numeric cell.  Returns (value, unit) where unit is 'percent', 'currency' or None."""
    t = s.strip()
    if not t:
        return None, None
    unit = None
    neg = False
    if t.startswith("(") and t.endswith(")"):
        neg, t = True, t[1:-1].strip()
    if t.endswith("-") and len(t) > 1 and t[:-1].replace(",", "").replace(".", "").isdigit():
        neg, t = True, t[:-1]
    m = CURRENCY_RX.match(t)
    if m:
        unit, t = "currency", t[m.end():].strip()
        if t.startswith("-"):
            neg, t = True, t[1:].strip()
    if t.endswith("%"):
        unit, t = "percent", t[:-1].strip()
    if "," in t:
        if not re.match(r"^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$", t):
            return None, None
        t = t.replace(",", "")
    t = t.replace(" ", "") if re.match(r"^[+-]?\d{1,3}( \d{3})+(\.\d+)?$", t) else t
    if not NUM_RX.match(t):
        return None, None
    try:
        v = float(t)
    except ValueError:
        return None, None
    if math.isinf(v):
        return None, None
    return (-v if neg else v), unit


def parse_date(s: str, dayfirst: bool = True) -> tuple[dt.date | None, bool]:
    """Returns (date, ambiguous).  Ambiguous means the day/month order could not be proven from this value."""
    t = s.strip()
    for rx, kind in DATE_PATTERNS:
        m = rx.match(t)
        if not m:
            continue
        try:
            if kind == "ymd":
                return dt.date(int(m[1]), int(m[2]), int(m[3])), False
            if kind == "dmy_or_mdy":
                a, b, y = int(m[1]), int(m[2]), int(m[3])
                if a > 12 and b <= 12:
                    return dt.date(y, b, a), False
                if b > 12 and a <= 12:
                    return dt.date(y, a, b), False
                if a == b:
                    return dt.date(y, a, b), False
                d, mo = (a, b) if dayfirst else (b, a)
                return dt.date(y, mo, d), True
            if kind == "d_mon_y":
                mon = MONTHS.get(m[2][:3].lower())
                return (dt.date(int(m[3]), mon, int(m[1])), False) if mon else (None, False)
            if kind == "mon_d_y":
                mon = MONTHS.get(m[1][:3].lower())
                return (dt.date(int(m[3]), mon, int(m[2])), False) if mon else (None, False)
        except ValueError:
            return None, False
    return None, False


def parse_datetime(s: str, dayfirst: bool = True) -> tuple[dt.datetime | None, bool]:
    t = s.strip()
    m = DATETIME_RX.match(t)
    if not m:
        return None, False
    d, amb = parse_date(m[1].strip(), dayfirst)
    if d is None:
        return None, False
    hh, mm, ss = int(m[2]), int(m[3]), int(m[4] or 0)
    if m[5]:
        if not 1 <= hh <= 12:
            return None, False
        hh = hh % 12 + (12 if m[5].lower() == "pm" else 0)
    if hh > 23 or mm > 59 or ss > 59:
        return None, False
    return dt.datetime(d.year, d.month, d.day, hh, mm, ss), amb


def normalise_names(names: Sequence[Any]) -> list[str]:
    out, seen = [], Counter()
    for i, n in enumerate(names):
        s = re.sub(r"\s+", " ", str(n if n is not None else "")).strip()
        if not s or s.lower() in MISSING_TOKENS:
            s = f"column_{i + 1}"
        base = s
        seen[base.lower()] += 1
        if seen[base.lower()] > 1:
            s = f"{base}_{seen[base.lower()]}"
        out.append(s)
    return out


def safe_float(v) -> float | None:
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return None if (isinstance(v, float) and (math.isnan(v) or math.isinf(v))) else float(v)
    return None


class Frame:
    """Named, typed columns.  ``cols[i]`` is the list of values for ``names[i]``."""

    def __init__(self, names: Sequence[str], cols: Sequence[list], dtypes: Sequence[str] | None = None, units: dict | None = None, notes: list | None = None):
        if len(names) != len(cols):
            raise ValidationError("column names and data do not match")
        n = {len(c) for c in cols}
        if len(n) > 1:
            raise ValidationError("columns have different lengths")
        if len(names) > MAX_COLUMNS:
            raise ValidationError(f"datasets are limited to {MAX_COLUMNS} columns")
        if cols and len(cols[0]) * len(cols) > MAX_CELLS:
            raise ValidationError(f"datasets are limited to {MAX_CELLS:,} cells")
        self.names = list(names)
        self.cols = [list(c) for c in cols]
        self.dtypes = list(dtypes) if dtypes else [infer_dtype(c, nm)[0] for nm, c in zip(self.names, self.cols)]
        self.units = dict(units or {})
        self.notes = list(notes or [])

    # ------------------------------------------------------------------ construction
    @classmethod
    def from_rows(cls, header: Sequence[Any], rows: Iterable[Sequence[Any]], *, infer: bool = True, dayfirst: bool = True) -> "Frame":
        names = normalise_names(header)
        w = len(names)
        cols: list[list] = [[] for _ in names]
        for r in rows:
            r = list(r)
            if len(r) < w:
                r += [None] * (w - len(r))
            for j in range(w):
                cols[j].append(r[j])
        return cls.from_raw_columns(names, cols, infer=infer, dayfirst=dayfirst)

    @classmethod
    def from_raw_columns(cls, names: Sequence[str], cols: Sequence[list], *, infer: bool = True, dayfirst: bool = True) -> "Frame":
        out_cols, dtypes, units, notes = [], [], {}, []
        for nm, c in zip(names, cols):
            if not infer:
                out_cols.append(c)
                dtypes.append(infer_dtype(c, nm)[0])
                continue
            vals, dtype, unit, note = coerce_column(nm, c, dayfirst)
            out_cols.append(vals)
            dtypes.append(dtype)
            if unit:
                units[nm] = unit
            if note:
                notes.append(note)
        return cls(names, out_cols, dtypes, units, notes)

    @classmethod
    def from_records(cls, records: Sequence[dict], columns: Sequence[str] | None = None) -> "Frame":
        if columns is None:
            columns = []
            seen = set()
            for r in records:
                for k in r:
                    if k not in seen:
                        seen.add(k); columns.append(k)
        names = normalise_names(columns)
        cols = [[r.get(k) for r in records] for k in columns]
        return cls.from_raw_columns(names, cols)

    # ------------------------------------------------------------------ shape and access
    @property
    def nrows(self) -> int:
        return len(self.cols[0]) if self.cols else 0

    @property
    def ncols(self) -> int:
        return len(self.names)

    def index(self, name: str) -> int:
        try:
            return self.names.index(name)
        except ValueError:
            lowered = {n.lower(): i for i, n in enumerate(self.names)}
            if name.lower() in lowered:
                return lowered[name.lower()]
            raise ValidationError(f"unknown column '{name}'", detail={"columns": self.names[:60]})

    def has(self, name: str) -> bool:
        return name in self.names or name.lower() in {n.lower() for n in self.names}

    def col(self, name: str) -> list:
        return self.cols[self.index(name)]

    def dtype(self, name: str) -> str:
        return self.dtypes[self.index(name)]

    def numeric(self, name: str) -> list[float]:
        """Non-missing numeric values of a column (raises for non-numeric columns)."""
        i = self.index(name)
        if self.dtypes[i] not in ("int", "float"):
            raise ValidationError(f"column '{self.names[i]}' is {self.dtypes[i]}, not numeric")
        return [float(v) for v in self.cols[i] if safe_float(v) is not None]

    def numeric_pairs(self, a: str, b: str) -> tuple[list[float], list[float]]:
        ia, ib = self.index(a), self.index(b)
        for i in (ia, ib):
            if self.dtypes[i] not in ("int", "float"):
                raise ValidationError(f"column '{self.names[i]}' is {self.dtypes[i]}, not numeric")
        xs, ys = [], []
        for u, v in zip(self.cols[ia], self.cols[ib]):
            fu, fv = safe_float(u), safe_float(v)
            if fu is not None and fv is not None:
                xs.append(fu); ys.append(fv)
        return xs, ys

    def numeric_columns(self) -> list[str]:
        return [n for n, d in zip(self.names, self.dtypes) if d in ("int", "float")]

    def categorical_columns(self, max_levels: int = 60) -> list[str]:
        return [n for n, d, c in zip(self.names, self.dtypes, self.cols) if d in ("category", "bool") or (d == "text" and len({v for v in c if v is not None}) <= max_levels)]

    def date_columns(self) -> list[str]:
        return [n for n, d in zip(self.names, self.dtypes) if d in ("date", "datetime")]

    def row(self, i: int) -> dict:
        return {n: c[i] for n, c in zip(self.names, self.cols)}

    def rows(self) -> Iterable[list]:
        for i in range(self.nrows):
            yield [c[i] for c in self.cols]

    def records(self, limit: int | None = None) -> list[dict]:
        n = self.nrows if limit is None else min(limit, self.nrows)
        return [self.row(i) for i in range(n)]

    # ------------------------------------------------------------------ transforms (all return new frames)
    def take(self, idx: Sequence[int]) -> "Frame":
        return Frame(self.names, [[c[i] for i in idx] for c in self.cols], self.dtypes, self.units, self.notes)

    def head(self, n: int = 10) -> "Frame":
        return self.take(range(min(n, self.nrows)))

    def select(self, names: Sequence[str]) -> "Frame":
        ix = [self.index(n) for n in names]
        return Frame([self.names[i] for i in ix], [self.cols[i] for i in ix], [self.dtypes[i] for i in ix], {self.names[i]: self.units[self.names[i]] for i in ix if self.names[i] in self.units}, self.notes)

    def drop(self, names: Sequence[str]) -> "Frame":
        drop = {self.index(n) for n in names}
        keep = [i for i in range(self.ncols) if i not in drop]
        return Frame([self.names[i] for i in keep], [self.cols[i] for i in keep], [self.dtypes[i] for i in keep], {self.names[i]: self.units[self.names[i]] for i in keep if self.names[i] in self.units}, self.notes)

    def with_column(self, name: str, values: list, dtype: str | None = None) -> "Frame":
        if len(values) != self.nrows:
            raise ValidationError("new column has the wrong length")
        dtype = dtype or infer_dtype(values, name)[0]
        if name in self.names:
            i = self.names.index(name)
            cols, dts = list(self.cols), list(self.dtypes)
            cols[i], dts[i] = values, dtype
            return Frame(self.names, cols, dts, self.units, self.notes)
        return Frame(self.names + [name], self.cols + [values], self.dtypes + [dtype], self.units, self.notes)

    def rename(self, mapping: dict) -> "Frame":
        for k in mapping:
            self.index(k)
        names = [mapping.get(n, mapping.get(n.lower(), n)) for n in self.names]
        if len({n.lower() for n in names}) != len(names):
            raise ValidationError("renaming would create duplicate column names")
        return Frame(names, self.cols, self.dtypes, {mapping.get(k, k): v for k, v in self.units.items()}, self.notes)

    def filter(self, pred: Callable[[dict], bool]) -> "Frame":
        return self.take([i for i in range(self.nrows) if pred(self.row(i))])

    def sort(self, keys: Sequence[tuple[str, bool]]) -> "Frame":
        """keys: (column, descending).  Missing values always sort last."""
        order = list(range(self.nrows))
        for name, desc in reversed(list(keys)):
            col = self.col(name)
            present = [i for i in order if col[i] is not None]
            absent = [i for i in order if col[i] is None]
            present.sort(key=lambda i: _sort_key(col[i]), reverse=desc)
            order = present + absent
        return self.take(order)

    def group_indices(self, by: Sequence[str]) -> dict[tuple, list[int]]:
        cols = [self.col(b) for b in by]
        out: dict[tuple, list[int]] = {}
        for i in range(self.nrows):
            out.setdefault(tuple(c[i] for c in cols), []).append(i)
        return out

    def copy(self) -> "Frame":
        return Frame(self.names, self.cols, self.dtypes, self.units, self.notes)

    # ------------------------------------------------------------------ serialisation and fingerprint
    def to_json_obj(self) -> dict:
        return {"names": self.names, "dtypes": self.dtypes, "units": self.units, "notes": self.notes, "cols": [[_enc(v, d) for v in c] for c, d in zip(self.cols, self.dtypes)]}

    @classmethod
    def from_json_obj(cls, o: dict) -> "Frame":
        dts = o["dtypes"]
        return cls(o["names"], [[_dec(v, d) for v in c] for c, d in zip(o["cols"], dts)], dts, o.get("units"), o.get("notes"))

    def dumps(self) -> bytes:
        return zlib.compress(json.dumps(self.to_json_obj(), separators=(",", ":"), ensure_ascii=False).encode(), 6)

    @classmethod
    def loads(cls, data: bytes) -> "Frame":
        return cls.from_json_obj(json.loads(zlib.decompress(data).decode()))

    def fingerprint(self) -> str:
        """Deterministic content hash (names, dtypes and every value, in order) - the basis of reproducibility checks (ANA030)."""
        h = hashlib.sha256()
        h.update(json.dumps([self.names, self.dtypes], ensure_ascii=False).encode())
        for c, d in zip(self.cols, self.dtypes):
            h.update(b"|")
            for v in c:
                h.update(repr(_enc(v, d)).encode())
                h.update(b",")
        return h.hexdigest()

    def to_csv(self) -> str:
        import csv, io
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(self.names)
        for r in self.rows():
            w.writerow(["" if v is None else (v.isoformat(sep=" ") if isinstance(v, dt.datetime) else v.isoformat() if isinstance(v, dt.date) else v) for v in r])
        return buf.getvalue()

    def preview(self, n: int = 20) -> dict:
        return {"columns": self.names, "dtypes": self.dtypes, "rows": [[_enc(v, d) for v, d in zip(r, self.dtypes)] for r in self.head(n).rows()], "n_rows": self.nrows, "n_columns": self.ncols}


def _sort_key(v):
    if isinstance(v, str):
        return (1, v.lower())
    if isinstance(v, bool):
        return (0, int(v))
    if isinstance(v, (dt.date, dt.datetime)):
        return (0, v.toordinal() + (v.hour * 3600 + v.minute * 60 + v.second) / 86400 if isinstance(v, dt.datetime) else v.toordinal())
    return (0, v)


def _enc(v, d):
    if v is None:
        return None
    if isinstance(v, dt.datetime):
        return v.isoformat(sep=" ")
    if isinstance(v, dt.date):
        return v.isoformat()
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    return v


def _dec(v, d):
    if v is None:
        return None
    if d == "date":
        return dt.date.fromisoformat(v)
    if d == "datetime":
        return dt.datetime.fromisoformat(v)
    return v


def infer_dtype(values: Sequence[Any], name: str = "") -> tuple[str, str | None]:
    """Infers a dtype for already-typed values."""
    present = [v for v in values if v is not None and not (isinstance(v, float) and math.isnan(v))]
    if not present:
        return "text", None
    if all(isinstance(v, bool) for v in present):
        return "bool", None
    if all(isinstance(v, dt.datetime) for v in present):
        return "datetime", None
    if all(isinstance(v, dt.date) and not isinstance(v, dt.datetime) for v in present):
        return "date", None
    if all(isinstance(v, int) and not isinstance(v, bool) for v in present):
        return ("id" if ID_HINT.search(name) and len(set(present)) == len(present) and len(present) > 1 else "int"), None
    if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in present):
        return "float", None
    strs = [str(v) for v in present]
    distinct = len(set(strs))
    if ID_HINT.search(name) and sum(1 for t in strs if any(ch.isdigit() for ch in t)) / len(strs) > 0.8 and distinct > 1:
        return "id", None                                   # codes such as B13/00123/25 are identifiers whether or not they repeat across rows
    if distinct <= max(50, 0) and distinct / len(strs) <= 0.5:
        return "category", None
    if distinct == len(strs) and len(strs) > 2 and ID_HINT.search(name):
        return "id", None
    return "text", None


def coerce_column(name: str, raw: Sequence[Any], dayfirst: bool = True) -> tuple[list, str, str | None, str | None]:
    """Turns raw cells (strings or already-typed) into a typed column.  Returns (values, dtype, unit, note)."""
    n = len(raw)
    cells = [None if is_missing(v) else (v.strip() if isinstance(v, str) else v) for v in raw]
    present_idx = [i for i, v in enumerate(cells) if v is not None]
    if not present_idx:
        return cells, "text", None, None
    note = None
    # already typed (e.g. from JSON or XLSX)
    typed = [cells[i] for i in present_idx]
    if all(not isinstance(v, str) for v in typed):
        out = [None if v is None else (bool(v) if isinstance(v, bool) else v) for v in cells]
        dtype, _ = infer_dtype(out, name)
        if dtype in ("int", "float", "id"):
            out = [None if v is None else (float(v) if dtype == "float" else int(v)) for v in out]
        return out, dtype, None, None
    strs = [str(v) if not isinstance(v, str) else v for v in typed]
    low = [s.lower() for s in strs]
    if all(s in TRUE_TOKENS or s in FALSE_TOKENS for s in low) and len(set(low)) <= 2 and not all(s in ("y", "n", "t", "f") and False for s in low):
        if len(set(low)) == 2 or low[0] in ("true", "false", "yes", "no"):
            out = [None] * n
            for i, s in zip(present_idx, low):
                out[i] = s in TRUE_TOKENS
            return out, "bool", None, None
    parsed = [parse_number(s) for s in strs]
    ok = sum(1 for v, _ in parsed if v is not None)
    if ok / len(strs) >= 0.95 and ok >= 1:
        units = Counter(u for v, u in parsed if v is not None and u)
        unit = units.most_common(1)[0][0] if units else None
        vals = [v for v, _ in parsed]
        bad = [strs[k] for k, (v, _) in enumerate(parsed) if v is None]
        is_int = all(v is None or (float(v).is_integer() and abs(v) < 1e15 and not FLOATISH_RX.search(strs[k])) for k, v in enumerate(vals)) and unit != "percent"
        out = [None] * n
        for i, v in zip(present_idx, vals):
            out[i] = None if v is None else (int(v) if is_int else float(v))
        if bad:
            note = f"column '{name}': {len(bad)} non-numeric value(s) treated as missing (e.g. {bad[0]!r})"
        dtype = "int" if is_int else "float"
        if is_int and ID_HINT.search(name) and len({v for v in vals if v is not None}) == ok and ok > 1:
            if any(len(s) > 1 and s.startswith("0") for s in strs):
                return [None if i not in set(present_idx) else strs[present_idx.index(i)] for i in range(n)], "id", None, None
            dtype = "id"
        return out, dtype, unit, note
    pdt = [parse_datetime(s, dayfirst) for s in strs]
    if sum(1 for v, _ in pdt if v is not None) / len(strs) >= 0.95:
        out = [None] * n
        for i, (v, _) in zip(present_idx, pdt):
            out[i] = v
        if any(a for v, a in pdt if v is not None):
            note = f"column '{name}': some dates could be day/month or month/day; read as {'day-first' if dayfirst else 'month-first'}"
        return out, "datetime", None, note
    pd_ = [parse_date(s, dayfirst) for s in strs]
    if sum(1 for v, _ in pd_ if v is not None) / len(strs) >= 0.95:
        out = [None] * n
        for i, (v, _) in zip(present_idx, pd_):
            out[i] = v
        amb = sum(1 for v, a in pd_ if v is not None and a)
        if amb:
            note = f"column '{name}': {amb} date(s) are ambiguous between day/month and month/day; read as {'day-first' if dayfirst else 'month-first'}"
        return out, "date", None, note
    out = [None] * n
    for i, s in zip(present_idx, strs):
        out[i] = s
    dtype, _ = infer_dtype(out, name)
    return out, dtype, None, None
