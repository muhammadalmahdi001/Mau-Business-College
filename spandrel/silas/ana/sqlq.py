"""ANA005 Database Query Assistance.

Runs analyst SQL against datasets safely: every dataset becomes a table in a throw-away in-memory SQLite database, queries must be a single read-only SELECT/WITH statement, SQLite's
authorizer denies everything except reading the loaded tables and a list of pure functions, a progress handler enforces a time budget and a row cap bounds the output.  Around the
executor sit the assistance features: schema description, a linter that explains common mistakes (SELECT *, missing LIMIT, cartesian joins, functions on indexed columns, NULL comparisons,
integer division), a plain-language explanation of what a query does, and model-drafted SQL that is accepted only if it prepares cleanly against the real schema and passes the same safety rules.
"""
from __future__ import annotations

import datetime as dt
import re
import sqlite3
import time

from ..errors import ValidationError
from .common import slug
from .frame import Frame

MAX_ROWS = 5000
TIME_BUDGET_S = 8.0
ALLOWED_FUNCS = {"abs", "avg", "count", "max", "min", "sum", "total", "round", "length", "lower", "upper", "trim", "ltrim", "rtrim", "substr", "substring", "replace", "coalesce", "ifnull", "nullif", "iif",
                 "date", "datetime", "julianday", "strftime", "time", "typeof", "group_concat", "instr", "printf", "sqrt", "sign", "like", "glob", "row_number", "rank", "dense_rank", "lag", "lead", "ntile",
                 "first_value", "last_value", "exp", "ln", "log", "pow", "power", "floor", "ceil", "ceiling", "mod", "pi", "stdev", "median", "percent_rank", "cume_dist", "nth_value", "hex", "quote", "likely", "unlikely"}
FORBIDDEN_RX = re.compile(r"\b(attach|detach|pragma|insert|update|delete|drop|alter|create|replace\s+into|vacuum|reindex|analyze|load_extension|begin|commit|rollback|savepoint|release|truncate|grant|revoke)\b", re.I)


class _Agg:
    """Standard deviation aggregate (sample) registered as STDEV()."""

    def __init__(self):
        self.n, self.mean, self.m2 = 0, 0.0, 0.0

    def step(self, v):
        if v is None:
            return
        self.n += 1
        d = float(v) - self.mean
        self.mean += d / self.n
        self.m2 += d * (float(v) - self.mean)

    def finalize(self):
        return (self.m2 / (self.n - 1)) ** 0.5 if self.n > 1 else None


class _Median:
    def __init__(self):
        self.v = []

    def step(self, v):
        if v is not None:
            self.v.append(float(v))

    def finalize(self):
        if not self.v:
            return None
        s = sorted(self.v)
        n = len(s)
        return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def sqlite_type(dtype: str) -> str:
    return {"int": "INTEGER", "id": "TEXT", "float": "REAL", "bool": "INTEGER", "date": "TEXT", "datetime": "TEXT", "category": "TEXT", "text": "TEXT"}.get(dtype, "TEXT")


def col_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


class SqlSandbox:
    """In-memory SQLite holding the datasets of one request.  Table names are slugs of the dataset names (collisions get a numeric suffix)."""

    def __init__(self):
        self.conn = sqlite3.connect(":memory:", check_same_thread=False)
        self.conn.create_aggregate("stdev", 1, _Agg)
        self.conn.create_aggregate("median", 1, _Median)
        self.tables: dict[str, dict] = {}
        self._deadline = None

    def load(self, name: str, fr: Frame) -> str:
        t = slug(name)
        base, k = t, 2
        while t in self.tables:
            t, k = f"{base}_{k}", k + 1
        cols = ", ".join(f"{col_ident(c)} {sqlite_type(d)}" for c, d in zip(fr.names, fr.dtypes))
        self.conn.execute(f"CREATE TABLE {col_ident(t)} ({cols})")
        ph = ",".join("?" * fr.ncols)
        conv = []
        for c, d in zip(fr.cols, fr.dtypes):
            if d in ("date", "datetime"):
                conv.append([None if v is None else (v.isoformat(sep=" ") if isinstance(v, dt.datetime) else v.isoformat()) for v in c])
            elif d == "bool":
                conv.append([None if v is None else int(v) for v in c])
            else:
                conv.append(c)
        self.conn.executemany(f"INSERT INTO {col_ident(t)} VALUES ({ph})", zip(*conv) if conv else [])
        self.tables[t] = {"source": name, "columns": [{"name": c, "dtype": d, "sql_type": sqlite_type(d)} for c, d in zip(fr.names, fr.dtypes)], "rows": fr.nrows}
        return t

    def schema(self) -> dict:
        return {"tables": self.tables, "dialect": "SQLite 3 (read-only)", "extra_functions": ["STDEV(x)", "MEDIAN(x)"], "date_format": "dates are ISO text: use date(col), strftime('%Y-%m', col)"}

    def _authorizer(self, action, a1, a2, db, source):
        if action == sqlite3.SQLITE_SELECT:
            return sqlite3.SQLITE_OK
        if action == sqlite3.SQLITE_READ:
            return sqlite3.SQLITE_OK if (a1 in self.tables or db is None) and not str(a1).startswith("sqlite_") else sqlite3.SQLITE_DENY
        if action == sqlite3.SQLITE_FUNCTION:
            return sqlite3.SQLITE_OK if (a2 or "").lower() in ALLOWED_FUNCS else sqlite3.SQLITE_DENY
        if action == getattr(sqlite3, "SQLITE_RECURSIVE", 33):
            return sqlite3.SQLITE_OK
        return sqlite3.SQLITE_DENY

    def _progress(self):
        return 1 if self._deadline and time.monotonic() > self._deadline else 0

    def run(self, sql: str, params: list | None = None, *, max_rows: int = MAX_ROWS, budget: float = TIME_BUDGET_S) -> dict:
        sql = validate(sql)
        self.conn.set_authorizer(self._authorizer)
        self.conn.set_progress_handler(self._progress, 20000)
        self._deadline = time.monotonic() + budget
        t0 = time.monotonic()
        try:
            cur = self.conn.execute(sql, params or [])
            rows = cur.fetchmany(max_rows + 1)
            cols = [d[0] for d in cur.description or []]
        except sqlite3.OperationalError as exc:
            msg = str(exc)
            if "interrupted" in msg:
                raise ValidationError(f"the query exceeded the {budget:g}s time budget; add filters or LIMIT") from exc
            if "not authorized" in msg or "prohibited" in msg:
                raise ValidationError("the query uses something that is not allowed (only reading the loaded tables with standard functions)") from exc
            raise ValidationError(f"SQL error: {msg}", detail={"hint": hint_for(msg, self.tables)}) from exc
        except (sqlite3.DatabaseError, sqlite3.Warning) as exc:
            raise ValidationError(f"SQL error: {exc}") from exc
        finally:
            self.conn.set_progress_handler(None, 0)
            self.conn.set_authorizer(None)
        truncated = len(rows) > max_rows
        rows = rows[:max_rows]
        return {"columns": cols, "rows": [list(r) for r in rows], "row_count": len(rows), "truncated": truncated, "elapsed_ms": round(1000 * (time.monotonic() - t0), 1), "sql": sql}

    def plan(self, sql: str) -> list[dict]:
        sql = validate(sql)
        self.conn.set_authorizer(self._authorizer)
        try:
            return [{"id": r[0], "parent": r[1], "detail": r[3]} for r in self.conn.execute("EXPLAIN QUERY PLAN " + sql)]
        except sqlite3.Error as exc:
            raise ValidationError(f"SQL error: {exc}", detail={"hint": hint_for(str(exc), self.tables)}) from exc
        finally:
            self.conn.set_authorizer(None)

    def close(self):
        self.conn.close()


def validate(sql: str) -> str:
    s = (sql or "").strip()
    if not s:
        raise ValidationError("empty query")
    if len(s) > 20000:
        raise ValidationError("query is too long")
    no_comments = re.sub(r"--[^\n]*|/\*.*?\*/", " ", s, flags=re.S)
    no_strings = re.sub(r"'(?:[^']|'')*'|\"(?:[^\"]|\"\")*\"", "''", no_comments)
    body = no_strings.strip().rstrip(";").strip()
    if ";" in body:
        raise ValidationError("only one statement is allowed")
    if not re.match(r"^(select|with)\b", body, re.I):
        raise ValidationError("only SELECT queries (optionally starting with WITH) are allowed")
    m = FORBIDDEN_RX.search(body)
    if m:
        raise ValidationError(f"'{m.group(0)}' is not allowed: this assistant is read-only")
    return s.rstrip().rstrip(";")


def hint_for(msg: str, tables: dict) -> str:
    m = re.search(r"no such column: (\S+)", msg)
    if m:
        want = m.group(1).split(".")[-1].strip('"').lower()
        cols = [c["name"] for t in tables.values() for c in t["columns"]]
        close = [c for c in cols if want in c.lower() or c.lower() in want][:5]
        return f"unknown column {m.group(1)}; " + (f"did you mean {close}?" if close else f"available columns: {cols[:20]}")
    m = re.search(r"no such table: (\S+)", msg)
    if m:
        return f"unknown table {m.group(1)}; tables are {list(tables)}"
    if "syntax error" in msg:
        return "check commas, parentheses and keyword order (SELECT ... FROM ... WHERE ... GROUP BY ... ORDER BY ... LIMIT)"
    if "ambiguous column" in msg:
        return "qualify the column with its table name (table.column)"
    return ""


# ============================================================================================================ linting and explanation
def lint(sql: str, tables: dict | None = None) -> list[dict]:
    s = re.sub(r"--[^\n]*|/\*.*?\*/", " ", sql, flags=re.S)
    low = re.sub(r"'(?:[^']|'')*'", "''", s).lower()
    out = []

    def add(sev, rule, msg, fix=None):
        out.append({"severity": sev, "rule": rule, "message": msg, "suggestion": fix})
    if re.search(r"select\s+(distinct\s+)?\*", low):
        add("low", "select-star", "SELECT * returns every column; name the columns you need so the result stays stable and readable", "SELECT col1, col2 ...")
    if " limit " not in low and not re.search(r"\bcount\(|\bsum\(|\bavg\(|\bgroup by\b", low):
        add("low", "no-limit", "no LIMIT on a row-level query; results are capped at 5000 rows", "add LIMIT 100 while exploring")
    if re.search(r"\bfrom\s+\w+\s*,\s*\w+", low) and " where " not in low:
        add("high", "cartesian-join", "two tables are listed with a comma and no WHERE: every row is paired with every row", "use JOIN ... ON a.key = b.key")
    if re.search(r"\bjoin\b", low) and not re.search(r"\bon\b|\busing\b", low):
        add("high", "join-without-on", "JOIN without ON/USING produces a cartesian product", "add ON a.key = b.key")
    if re.search(r"[=<>!]+\s*null\b", low):
        add("high", "null-comparison", "comparing with = NULL never matches; NULL needs IS NULL / IS NOT NULL", "col IS NULL")
    if re.search(r"(where|and|or)\s+(lower|upper|date|strftime|substr|cast)\s*\(", low):
        add("low", "function-on-column", "a function on a column in WHERE prevents index use on large tables (harmless on small datasets)")
    if re.search(r"\bcount\(\s*\*\s*\)\s*/\s*count\(", low) or re.search(r"\b\w+\s*/\s*\w+\b", low) and "cast" not in low and "1.0" not in low and "* 1.0" not in low:
        if re.search(r"\bsum\([^)]*\)\s*/\s*sum\(|\bcount\([^)]*\)\s*/\s*count\(", low):
            add("medium", "integer-division", "dividing two integer aggregates truncates in SQLite (7/2 = 3); multiply by 1.0 first", "SUM(a) * 1.0 / SUM(b)")
    if "group by" in low:
        sel = re.search(r"select\s+(.*?)\s+from\s", low, re.S)
        grp = re.search(r"group by\s+(.*?)(having|order by|limit|$)", low, re.S)
        if sel and grp:
            gcols = {g.strip() for g in grp.group(1).split(",")}
            for item in [i.strip() for i in re.split(r",(?![^(]*\))", sel.group(1))]:
                core = re.sub(r"\s+as\s+\w+$", "", item)
                if core and not re.search(r"\b(count|sum|avg|min|max|total|median|stdev|group_concat)\s*\(", core) and core not in gcols and not core.isdigit() and core not in ("*",):
                    add("medium", "bare-column", f"'{core}' is selected but is neither aggregated nor in GROUP BY; SQLite returns an arbitrary row's value", "add it to GROUP BY or aggregate it")
                    break
    if tables:
        known = set(tables)
        for m in re.finditer(r"\b(?:from|join)\s+\"?(\w+)\"?", low):
            if m.group(1) not in known and m.group(1) not in ("select", "lateral"):
                add("high", "unknown-table", f"table '{m.group(1)}' is not loaded; available: {sorted(known)}")
    return out


def explain_in_words(sql: str, tables: dict | None = None) -> dict:
    """Plain-language reading of a SELECT statement from its clauses (deterministic; no model)."""
    s = re.sub(r"\s+", " ", re.sub(r"--[^\n]*|/\*.*?\*/", " ", sql, flags=re.S)).strip().rstrip(";")
    low = s.lower()
    parts: list[str] = []
    m = re.search(r"\bselect\s+(distinct\s+)?(.*?)\s+from\b", s, re.I)
    sel = m.group(2) if m else ""
    items = [i.strip() for i in re.split(r",(?![^(]*\))", sel)] if sel else []
    descr = []
    for it in items[:12]:
        rounded = False
        rm = re.match(r"^round\s*\((.*),\s*\d+\s*\)(\s+(?:as\s+)?\w+)?$", it, re.I | re.S)
        if rm:
            it, rounded = rm.group(1).strip() + (rm.group(2) or ""), True
        mm = re.match(r"(count|sum|avg|min|max|total|median|stdev)\s*\((distinct\s+)?(.*?)\)(?:\s+(?:as\s+)?(\w+))?$", it, re.I)
        if mm:
            fn = {"count": "the number of", "sum": "the total of", "avg": "the average of", "min": "the smallest", "max": "the largest", "total": "the total of", "median": "the median of", "stdev": "the standard deviation of"}[mm.group(1).lower()]
            what = "rows" if mm.group(3).strip() == "*" else ("distinct " if mm.group(2) else "") + mm.group(3)
            descr.append(f"{fn} {what}" + (" (rounded)" if rounded else ""))
        elif it == "*":
            descr.append("every column")
        else:
            descr.append(re.sub(r"\s+as\s+\w+$", "", it, flags=re.I))
    if descr:
        parts.append("Shows " + (", ".join(descr[:-1]) + " and " + descr[-1] if len(descr) > 1 else descr[0]) + (" (duplicates removed)" if m and m.group(1) else ""))
    tb = re.findall(r"\b(?:from|join)\s+\"?(\w+)\"?", low)
    if tb:
        parts.append("from " + ", ".join(dict.fromkeys(tb)) + (" joined together" if len(set(tb)) > 1 else ""))
    w = re.search(r"\bwhere\s+(.*?)(?:\bgroup by\b|\border by\b|\blimit\b|\bhaving\b|$)", s, re.I)
    if w:
        parts.append("keeping only rows where " + w.group(1).strip())
    g = re.search(r"\bgroup by\s+(.*?)(?:\bhaving\b|\border by\b|\blimit\b|$)", s, re.I)
    if g:
        parts.append("one result per " + g.group(1).strip())
    h = re.search(r"\bhaving\s+(.*?)(?:\border by\b|\blimit\b|$)", s, re.I)
    if h:
        parts.append("then keeping groups where " + h.group(1).strip())
    o = re.search(r"\border by\s+(.*?)(?:\blimit\b|$)", s, re.I)
    if o:
        parts.append("sorted by " + o.group(1).strip().replace(" desc", " (largest first)").replace(" asc", " (smallest first)"))
    lm = re.search(r"\blimit\s+(\d+)", s, re.I)
    if lm:
        parts.append(f"showing at most {lm.group(1)} rows")
    return {"summary": ", ".join(parts) + "." if parts else "Could not describe this query.", "tables": list(dict.fromkeys(tb)), "has_aggregation": bool(re.search(r"\b(count|sum|avg|min|max|total)\s*\(", low)), "has_join": " join " in low, "has_window": " over (" in low or " over(" in low}


def check_against_schema(sql: str, tables: dict) -> dict:
    """Static check of table and column names in a query (works without running it)."""
    low = re.sub(r"'(?:[^']|'')*'", "''", sql)
    issues = []
    for m in re.finditer(r"\b(?:from|join)\s+\"?(\w+)\"?", low, re.I):
        if m.group(1).lower() not in tables:
            issues.append({"kind": "table", "name": m.group(1)})
    known_cols = {c["name"].lower() for t in tables.values() for c in t["columns"]}
    aliases = {a.lower() for a in re.findall(r"\bas\s+\"?(\w+)\"?", low, re.I)}
    for m in re.finditer(r"\b(\w+)\.(\w+)\b", low):
        t, c = m.group(1).lower(), m.group(2).lower()
        if t in tables and c not in {x["name"].lower() for x in tables[t]["columns"]}:
            issues.append({"kind": "column", "name": f"{t}.{c}"})
    return {"ok": not issues, "issues": issues, "known_columns": sorted(known_cols)[:80]}
