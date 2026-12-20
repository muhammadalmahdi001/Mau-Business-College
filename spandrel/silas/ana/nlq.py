"""ANA018 Natural Language Data Queries.

"What is the average mark by campus?", "top 5 programmes by fees collected", "how many students in ICT where gender is female", "monthly enrolment trend", "is attendance related to marks?" - the
question is turned into a **query plan** (a small JSON structure), the plan is validated against the dataset's real columns, compiled to read-only SQL and executed by the ANA005 sandbox.  The
answer always shows the plan and the SQL so it can be checked.

Two planners cooperate: a deterministic parser (column matching by name/synonym/fuzzy token overlap, aggregation words, 'by', 'top N', 'where', years, months) and, when a Hugging Face model is
available, a model planner whose JSON is accepted only if it validates against the schema; otherwise the deterministic plan is used.  The model never writes SQL and never sees individual rows - only column names, types and the distinct values of
low-cardinality categorical columns that are not personal data - so the answer's numbers always come from executing the validated plan on the dataset.
"""
from __future__ import annotations

import datetime as dt
import re
from difflib import SequenceMatcher

from ..errors import ValidationError
from . import sqlq
from .common import AnaLLM
from .frame import Frame

AGG_WORDS = [("average", "avg"), ("mean", "avg"), ("median", "median"), ("total", "sum"), ("sum", "sum"), ("combined", "sum"), ("how many", "count"), ("number of", "count"), ("count", "count"), ("maximum", "max"), ("highest", "max"),
             ("largest", "max"), ("biggest", "max"), ("max", "max"), ("minimum", "min"), ("lowest", "min"), ("smallest", "min"), ("min", "min"), ("std", "stdev"), ("spread", "stdev")]
SYN = {"marks": ["score", "mark", "grade", "result"], "fees": ["fee", "amount", "paid", "payment", "balance"], "students": ["student", "reg", "admission", "learner"], "campus": ["branch", "site", "center", "centre"], "programme": ["program", "course", "department", "dept", "school"],
       "gender": ["sex"], "attendance": ["attend", "present"], "date": ["day", "time", "joined", "enrolled", "month"], "unit": ["subject", "module", "course"]}
MONTHS = {m: i for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"], 1)}
STOP = {"the", "a", "an", "of", "in", "for", "per", "by", "is", "are", "what", "which", "show", "me", "give", "list", "and", "to", "with", "on", "at", "from", "each", "every", "all", "do", "does", "how", "much", "many", "was", "were", "has", "have"}
PLAN_SCHEMA = {"type": "object", "properties": {"intent": {"type": "string", "enum": ["aggregate", "top_n", "trend", "count", "distribution", "correlation", "list", "compare"]}, "measure": {"type": "string"},
               "agg": {"type": "string", "enum": ["avg", "sum", "count", "min", "max", "median", "stdev"]}, "by": {"type": "string"}, "date_column": {"type": "string"}, "period": {"type": "string", "enum": ["day", "month", "quarter", "year"]},
               "filters": {"type": "array", "items": {"type": "object", "properties": {"column": {"type": "string"}, "op": {"type": "string", "enum": ["=", "!=", ">", "<", ">=", "<="]}, "value": {}}, "required": ["column", "op", "value"]}},
               "limit": {"type": "integer"}, "order": {"type": "string", "enum": ["desc", "asc"]}, "second_measure": {"type": "string"}}, "required": ["intent"]}


def toks(s: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", s.lower()) if t]


def _stem(t: str) -> str:
    for suf in ("ies", "es", "s"):
        if t.endswith(suf) and len(t) > len(suf) + 2:
            return t[:-len(suf)] + ("y" if suf == "ies" else "")
    return t


def match_column(phrase: str, fr: Frame, *, kinds: tuple | None = None, exclude: set | None = None) -> tuple[str | None, float]:
    pt = {_stem(t) for t in toks(phrase)} - STOP
    if not pt:
        return None, 0.0
    best, score = None, 0.0
    for name, dt_ in zip(fr.names, fr.dtypes):
        if exclude and name in exclude:
            continue
        if kinds and dt_ not in kinds:
            continue
        nt = {_stem(t) for t in toks(name.replace("_", " "))}
        syn = set()
        for t in nt:
            for key, vals in SYN.items():
                if t == _stem(key) or t in [_stem(v) for v in vals]:
                    syn |= {_stem(key)} | {_stem(v) for v in vals}
        overlap = len(pt & (nt | syn)) / max(1, len(pt))
        ratio = max((SequenceMatcher(None, a, b).ratio() for a in pt for b in nt), default=0.0)
        s = max(overlap, 0.85 * ratio if ratio > 0.8 else 0.0)
        if " ".join(sorted(nt)) == " ".join(sorted(pt)):
            s = 1.0
        if s > score:
            best, score = name, s
    return (best, score) if score >= 0.5 else (None, score)


def schema_context(fr: Frame) -> str:
    """What the model is shown: column names, types, and the distinct values of low-cardinality categorical columns (so 'ICT' can be matched to Programme).  Never rows, and never the values of columns that look like
    names, identifiers, contacts or other personal data."""
    from .datadoc import infer_meaning
    out = []
    for n, d, c in zip(fr.names, fr.dtypes, fr.cols):
        vals = [v for v in c if v is not None]
        line = f"- {n} ({d})"
        _, tag = infer_meaning(n)
        if d in ("category", "bool") and vals and tag not in ("identifier", "personal", "contact", "sensitive"):
            line += " values: " + ", ".join(sorted({str(v) for v in vals})[:12])
        out.append(line)
    return "\n".join(out[:80])


def parse_question(q: str, fr: Frame) -> dict:
    """Deterministic planner."""
    text = " " + q.strip().lower().rstrip("?.! ") + " "
    plan: dict = {"filters": [], "limit": None, "order": None, "by": None, "measure": None, "agg": None, "period": None, "date_column": None, "second_measure": None, "notes": []}
    nums, cats, dates = fr.numeric_columns(), fr.categorical_columns(60) + [c for c, d in zip(fr.names, fr.dtypes) if d == "id"], fr.date_columns()
    # filters: "where X is/= Y", "in Y" (value lookup), years/months
    used_spans = []
    for m in re.finditer(r"\bwhere\s+(.+?)\s+(is not|is|=|equals|>=|<=|>|<|greater than|less than|more than|at least|at most)\s+([\w .'-]+?)(?=\s+(?:and|by|per|for|in|over|where)\b|$)", text):
        col, _ = match_column(m.group(1), fr)
        if col:
            op = {"is not": "!=", "is": "=", "=": "=", "equals": "=", ">": ">", "<": "<", ">=": ">=", "<=": "<=", "greater than": ">", "more than": ">", "less than": "<", "at least": ">=", "at most": "<="}[m.group(2)]
            raw = m.group(3).strip()
            plan["filters"].append({"column": col, "op": op, "value": _coerce(raw, fr, col)})
            used_spans.append(m.span())
    # category values mentioned directly: "in ICT", "for Thika campus"
    for col in fr.categorical_columns(60):
        ci = fr.index(col)
        levels = {str(v).lower(): v for v in set(fr.cols[ci]) if v is not None}
        for lv, orig in sorted(levels.items(), key=lambda kv: -len(kv[0])):
            if len(lv) >= 2 and re.search(r"(?<![\w])" + re.escape(lv) + r"(?![\w])", text) and not any(f["column"] == col for f in plan["filters"]) and lv not in ("yes", "no", "true", "false"):
                plan["filters"].append({"column": col, "op": "=", "value": orig})
                break
    if dates:
        dcol = dates[0]
        plan["date_column"] = dcol
        for m in re.finditer(r"\b(in|during|for)\s+(20\d\d)\b", text):
            y = int(m.group(2))
            plan["filters"].append({"column": dcol, "op": ">=", "value": f"{y}-01-01"})
            plan["filters"].append({"column": dcol, "op": "<=", "value": f"{y}-12-31"})
        for m in re.finditer(r"\b(in|during|for)\s+(" + "|".join(MONTHS) + r")(?:\s+(20\d\d))?\b", text):
            mo, y = MONTHS[m.group(2)], m.group(3)
            if y:
                plan["filters"] += [{"column": dcol, "op": ">=", "value": f"{y}-{mo:02d}-01"}, {"column": dcol, "op": "<", "value": f"{int(y) + (mo == 12)}-{mo % 12 + 1:02d}-01"}]
            else:
                plan["notes"].append(f"month {m.group(2)} without a year was ignored; add the year")
        pm = re.search(r"\b(daily|weekly|monthly|quarterly|yearly|annual|per (day|month|quarter|year)|by (day|month|quarter|year)|over time|trend)\b", text)
        if pm:
            w = pm.group(1)
            plan["period"] = ("day" if "day" in w or w == "daily" else "quarter" if "quarter" in w else "year" if "year" in w or w == "annual" else "month")
    # aggregation
    for w, a in AGG_WORDS:
        if re.search(r"\b" + re.escape(w) + r"\b", text):
            plan["agg"] = a
            break
    m = re.search(r"\btop\s+(\d+)\b|\b(\d+)\s+(?:highest|lowest|best|worst)\b|\b(highest|best|largest)\b|\b(lowest|worst|smallest)\b", text)
    if m:
        plan["limit"] = int(m.group(1) or m.group(2) or 10) if (m.group(1) or m.group(2)) else (10 if re.search(r"\b(top|\d+)\b", m.group(0)) else None)
        plan["order"] = "asc" if re.search(r"lowest|worst|smallest|bottom", text) else "desc"
    if re.search(r"\bbottom\s+(\d+)\b", text):
        plan["limit"], plan["order"] = int(re.search(r"\bbottom\s+(\d+)\b", text).group(1)), "asc"
    # by-column and measure
    by_m = re.search(r"\b(?:by|per|for each|across|grouped by|broken down by)\s+([a-z ]+?)(?=\s+(?:where|in|during|for|and|with|over|having)\b|$)", text)
    if by_m:
        phrase = by_m.group(1)
        for w, _ in AGG_WORDS:
            phrase = re.sub(r"\b" + re.escape(w) + r"\b", " ", phrase)
        col, sc = match_column(phrase, fr, kinds=("category", "bool", "text", "id", "int"))
        if col:
            plan["by"] = col
        else:
            mcol, msc = match_column(phrase, fr, kinds=("int", "float"))
            if mcol:                                      # "top 3 programmes by total fees paid": the phrase after 'by' is the measure
                plan["measure"] = mcol
                before = text[:by_m.start()]
                best, bs = None, 0.0
                for chunk in re.split(r"\bof\b|\bin\b|\bfor\b|,", before):
                    c2, s2 = match_column(chunk, fr, kinds=("category", "bool", "text", "id"))
                    if c2 and s2 > bs:
                        best, bs = c2, s2
                plan["by"] = best
    ex = {f["column"] for f in plan["filters"]}
    rest = text if plan["measure"] else re.sub(r"\b(by|per|for each|across)\s+[a-z ]+?(?=\s+(where|in|during|for|and|with|over)\b|$)", " ", text)
    for w, _ in AGG_WORDS:
        rest = re.sub(r"\b" + re.escape(w) + r"\b", " ", rest)
    rest = re.sub(r"\btop\s+\d+\b", " ", rest)
    # correlation / relationship
    if re.search(r"\b(correlat|related to|relationship between|associated with|linked to|depend)", text):
        found = []
        for chunk in re.split(r"\band\b|\bwith\b|\bto\b|\bbetween\b|\bvs\b|\bversus\b|\bagainst\b", rest):
            c, sc = match_column(chunk, fr, kinds=("int", "float"), exclude=set(found))
            if c:
                found.append(c)
        if len(found) >= 2:
            plan.update({"intent": "correlation", "measure": found[0], "second_measure": found[1], "agg": None})
            return plan
    measure, ms = plan["measure"], (1.0 if plan["measure"] else 0.0)
    for chunk in ([] if plan["measure"] else re.split(r"\bof\b|\bfor\b|\bin\b|\bwhere\b|,", rest)):
        c, sc = match_column(chunk, fr, kinds=("int", "float", "bool"), exclude=ex)
        if c and sc > ms:
            measure, ms = c, sc
    if measure is None:
        c, sc = match_column(rest, fr, kinds=("int", "float", "bool"), exclude=ex)
        measure = c
    plan["measure"] = measure
    if plan["agg"] is None and plan["measure"] is None:
        plan["agg"] = "count"
    if plan["agg"] is None:
        plan["agg"] = "sum" if re.search(r"\b(revenue|fees|collected|paid|owed|balance|income|expenditure|cost)\b", text) else "avg"
    if plan["agg"] != "count" and plan["measure"] is None:
        raise ValidationError("I could not tell which column you want to measure", detail={"numeric_columns": nums[:30], "hint": "name a column, e.g. 'average Score by Campus'"})
    # intent
    if plan["period"] and plan["date_column"]:
        plan["intent"] = "trend"
    elif re.search(r"\b(distribution|histogram|spread of|how are .* distributed)\b", text) and plan["measure"]:
        plan["intent"] = "distribution"
    elif plan["limit"] and plan["by"]:
        plan["intent"] = "top_n"
    elif plan["limit"] and not plan["by"] and re.search(r"\b(students?|rows?|records?|people)\b", text):
        plan["intent"], plan["by"] = "list", None
    elif plan["by"]:
        plan["intent"] = "aggregate"
    elif plan["agg"] == "count":
        plan["intent"] = "count"
    else:
        plan["intent"] = "aggregate"
    if plan["intent"] == "top_n" and plan["order"] is None:
        plan["order"] = "desc"
    return plan


def _coerce(raw: str, fr: Frame, col: str):
    d = fr.dtype(col)
    raw = raw.strip().strip("'\"")
    if d in ("int", "float"):
        try:
            v = float(raw.replace(",", ""))
            return int(v) if v.is_integer() else v
        except ValueError:
            return raw
    if d == "bool":
        return raw.lower() in ("yes", "true", "y", "1")
    for lv in {v for v in fr.col(col) if v is not None}:
        if str(lv).lower() == raw.lower():
            return lv
    return raw


def validate_plan(plan: dict, fr: Frame) -> dict:
    """Checks a (possibly model-written) plan against the dataset and normalises it."""
    p = {"intent": plan.get("intent"), "measure": plan.get("measure"), "agg": plan.get("agg"), "by": plan.get("by"), "date_column": plan.get("date_column"), "period": plan.get("period"),
         "filters": list(plan.get("filters") or []), "limit": plan.get("limit"), "order": plan.get("order"), "second_measure": plan.get("second_measure"), "notes": list(plan.get("notes") or [])}
    if p["intent"] not in ("aggregate", "top_n", "trend", "count", "distribution", "correlation", "list", "compare"):
        raise ValidationError("unknown intent")
    for k in ("measure", "by", "date_column", "second_measure"):
        if p[k]:
            if not fr.has(p[k]):
                raise ValidationError(f"the plan uses an unknown column '{p[k]}'", detail={"columns": fr.names[:60]})
            p[k] = fr.names[fr.index(p[k])]
    if p["agg"] not in (None, "avg", "sum", "count", "min", "max", "median", "stdev"):
        raise ValidationError("unknown aggregation")
    if p["agg"] in ("avg", "sum", "median", "stdev") and (not p["measure"] or fr.dtype(p["measure"]) not in ("int", "float", "bool")):
        raise ValidationError(f"'{p['measure']}' is not numeric, so {p['agg']} does not apply")
    clean = []
    for f in p["filters"]:
        if not fr.has(f["column"]):
            raise ValidationError(f"filter uses unknown column '{f['column']}'")
        if f.get("op") not in ("=", "!=", ">", "<", ">=", "<="):
            raise ValidationError("filter operator not allowed")
        clean.append({"column": fr.names[fr.index(f["column"])], "op": f["op"], "value": f["value"]})
    p["filters"] = clean
    if p["limit"] is not None:
        p["limit"] = max(1, min(int(p["limit"]), 1000))
    if p["period"] and p["period"] not in ("day", "month", "quarter", "year"):
        raise ValidationError("period must be day, month, quarter or year")
    if p["intent"] == "trend" and not (p["date_column"] and p["period"]):
        raise ValidationError("a trend needs a date column and a period")
    if p["intent"] == "correlation" and not (p["measure"] and p["second_measure"]):
        raise ValidationError("a correlation needs two numeric columns")
    return p


def q(name: str) -> str:
    return sqlq.col_ident(name)


def compile_sql(plan: dict, table: str, fr: Frame) -> tuple[str, list]:
    params: list = []
    where = []
    for f in plan["filters"]:
        v = f["value"]
        if isinstance(v, bool):
            v = int(v)
        where.append(f"{q(f['column'])} {f['op']} ?")
        params.append(v)
    w = (" WHERE " + " AND ".join(where)) if where else ""
    fn = {"avg": "AVG", "sum": "SUM", "min": "MIN", "max": "MAX", "median": "MEDIAN", "stdev": "STDEV", "count": "COUNT"}
    intent, m, agg, by = plan["intent"], plan.get("measure"), plan.get("agg"), plan.get("by")
    expr = f"COUNT(*)" if agg == "count" and not m else f"{fn[agg or 'avg']}({q(m)})" if m else "COUNT(*)"
    if agg in ("avg", "median", "stdev"):
        expr = f"ROUND({expr}, 4)"
    if intent == "count" or (intent == "aggregate" and not by):
        return f"SELECT {expr} AS value, COUNT(*) AS rows_used FROM {q(table)}{w}", params
    if intent in ("aggregate", "compare", "top_n"):
        order = "DESC" if plan.get("order") != "asc" else "ASC"
        lim = f" LIMIT {plan['limit']}" if plan.get("limit") else " LIMIT 200"
        return f"SELECT {q(by)} AS segment, {expr} AS value, COUNT(*) AS rows_used FROM {q(table)}{w} GROUP BY {q(by)} ORDER BY value {order}{lim}", params
    if intent == "trend":
        fmtp = {"day": "%Y-%m-%d", "month": "%Y-%m", "year": "%Y"}.get(plan["period"])
        pe = f"strftime('{fmtp}', {q(plan['date_column'])})" if fmtp else f"(strftime('%Y', {q(plan['date_column'])}) || '-Q' || ((CAST(strftime('%m', {q(plan['date_column'])}) AS INTEGER) + 2) / 3))"
        extra = f"{q(plan['date_column'])} IS NOT NULL"
        w2 = (w + f" AND {extra}") if w else f" WHERE {extra}"
        return f"SELECT {pe} AS period, {expr} AS value, COUNT(*) AS rows_used FROM {q(table)}{w2} GROUP BY period ORDER BY period", params
    if intent == "distribution":
        return f"SELECT {q(m)} AS value FROM {q(table)}{w + (' AND ' if w else ' WHERE ')}{q(m)} IS NOT NULL LIMIT 20000", params
    if intent == "correlation":
        w2 = (w + " AND " if w else " WHERE ") + f"{q(m)} IS NOT NULL AND {q(plan['second_measure'])} IS NOT NULL"
        return f"SELECT {q(m)} AS x, {q(plan['second_measure'])} AS y FROM {q(table)}{w2} LIMIT 50000", params
    if intent == "list":
        cols = [m] if m else fr.names[:6]
        order = "DESC" if plan.get("order") != "asc" else "ASC"
        return f"SELECT * FROM {q(table)}{w}" + (f" ORDER BY {q(m)} {order}" if m else "") + f" LIMIT {plan.get('limit') or 20}", params
    raise ValidationError("cannot build a query for this plan")


def ask(fr: Frame, question: str, *, dataset_name: str = "data", app=None, p=None, use_model: bool = True) -> dict:
    """Answer a natural-language question about a dataset.  Returns the plan, SQL, result, sentence answer and a chart spec."""
    if not question or len(question) > 600:
        raise ValidationError("question must be 1-600 characters")
    plan, planner, notes = None, "rules", []
    if use_model and app is not None and p is not None:
        try:
            res = AnaLLM(app).structured(p, "nlq-plan", f"QUESTION: {question}", PLAN_SCHEMA, context=f"COLUMNS:\n{schema_context(fr)}", system_extra="Plan a single query on the dataset. Use only the listed column names exactly. Never write SQL.", soft=True, temperature=0.0, max_tokens=500)
            if res.data:
                plan = validate_plan(res.data, fr)
                planner = "model"
        except Exception as exc:
            notes.append(f"model planner unavailable or invalid ({type(exc).__name__}); used the rule-based planner")
            plan = None
    if plan is None:
        plan = validate_plan(parse_question(question, fr), fr)
    sb = sqlq.SqlSandbox()
    try:
        table = sb.load(dataset_name, fr)
        sql, params = compile_sql(plan, table, fr)
        res = sb.run(sql, params)
    finally:
        sb.close()
    out = {"question": question, "planner": planner, "plan": plan, "sql": res["sql"], "parameters": params, "columns": res["columns"], "rows": res["rows"][:200], "row_count": res["row_count"], "notes": notes + plan.get("notes", [])}
    out.update(_answer(plan, res, fr))
    return out


def _answer(plan: dict, res: dict, fr: Frame) -> dict:
    rows, intent = res["rows"], plan["intent"]
    fil = ""
    if plan["filters"]:
        fil = " where " + " and ".join(f"{f['column']} {f['op']} {f['value']}" for f in plan["filters"])
    label = {"avg": "average", "sum": "total", "count": "number of rows", "min": "minimum", "max": "maximum", "median": "median", "stdev": "standard deviation", None: ""}[plan.get("agg")]
    meas = plan.get("measure") or "rows"
    if intent in ("count", "aggregate") and not plan.get("by"):
        v, n = rows[0] if rows else (None, 0)
        if n == 0:
            return {"answer": f"No rows match{fil or ' the question'}.", "chart": None}
        return {"answer": f"The {label}{' of ' + meas if plan.get('measure') else ''}{fil} is {v:,.4g} (based on {n:,} rows)." if isinstance(v, (int, float)) else f"The result is {v}.", "chart": None, "value": v, "rows_used": n}
    if intent in ("aggregate", "top_n", "compare"):
        if not rows:
            return {"answer": f"No rows match{fil}.", "chart": None}
        top = rows[0]
        chart = {"type": "bar" if len(rows) <= 12 else "hbar", "x": plan["by"], "y": plan["measure"], "agg": {"avg": "mean"}.get(plan["agg"], plan["agg"] or "count"), "sort": "asc" if plan.get("order") == "asc" else "desc", "top_n": min(len(rows), 20), "title": f"{label.title()} {meas} by {plan['by']}"}
        if plan.get("agg") == "stdev":
            chart = None
        return {"answer": f"{top[0]} is {'lowest' if plan.get('order') == 'asc' else 'highest'} on {label}{' ' + meas if plan.get('measure') else ''} ({top[1]:,.4g}){fil}; {len(rows)} {plan['by']} value(s) compared.", "chart": chart, "top": {"segment": top[0], "value": top[1]}}
    if intent == "trend":
        if len(rows) < 2:
            return {"answer": "Not enough periods to describe a trend.", "chart": None}
        first, last = rows[0], rows[-1]
        hi = max(rows, key=lambda r: r[1] or 0)
        return {"answer": f"{(label + ' ' + meas) if plan.get('measure') else 'The number of rows'} moved from {first[1]:,.4g} in {first[0]} to {last[1]:,.4g} in {last[0]}; the peak was {hi[1]:,.4g} in {hi[0]}.", "chart": {"type": "line", "x": plan["date_column"], "y": plan.get("measure"), "agg": {"avg": "mean"}.get(plan["agg"], plan["agg"]), "period": plan["period"], "title": f"{meas} by {plan['period']}"}}
    if intent == "distribution":
        from . import describe as D
        vals = [r[0] for r in rows]
        d = D.describe_numeric(vals)
        return {"answer": f"{meas}: mean {d['mean']:.4g}, median {d['median']:.4g}, SD {d.get('sd', float('nan')):.4g}, range {d['min']:.4g} to {d['max']:.4g}; {d['shape']}.", "chart": {"type": "histogram", "x": meas, "title": f"Distribution of {meas}"}, "summary": {k: d.get(k) for k in ("mean", "median", "sd", "min", "max", "skewness")}}
    if intent == "correlation":
        from . import numeric as nm
        xs, ys = [r[0] for r in rows], [r[1] for r in rows]
        r = nm.pearson_r(xs, ys)
        if r is None:
            return {"answer": "Not enough varied data to compute a correlation.", "chart": None}
        pv = nm.correlation_p(r, len(xs))
        s = "strong" if abs(r) >= 0.6 else "moderate" if abs(r) >= 0.4 else "weak" if abs(r) >= 0.2 else "negligible"
        return {"answer": f"{meas} and {plan['second_measure']} have a {s} {'positive' if r > 0 else 'negative'} correlation (r = {r:.2f}, p = {pv:.3g}, n = {len(xs):,}). Correlation does not show that one causes the other.", "chart": {"type": "scatter", "x": meas, "y": plan["second_measure"], "fit": True}, "r": r, "p": pv, "n": len(xs)}
    if intent == "list":
        return {"answer": f"Showing {len(rows)} row(s){fil}.", "chart": None}
    return {"answer": "", "chart": None}
