"""ANA008 Data Quality Assessment, ANA009 Missing Data Detection and ANA010 Outlier Detection.

Quality is scored on six transparent dimensions (completeness, uniqueness, validity, consistency, timeliness, plausibility); each finding names the column, the rule and example rows so a
data owner can fix it.  Missingness analysis reports patterns, co-occurrence, hidden missing codes (``999``, ``-1``, ``0`` in impossible places, blank strings) and whether missingness
depends on other variables (a pragmatic MCAR/MAR screen, not a formal test).  Outliers are detected with Tukey fences, robust z (MAD), Grubbs, Hampel and multivariate Mahalanobis, and every
flag says which rule fired - the tool never deletes data.
"""
from __future__ import annotations

import datetime as dt
import math
import re
from collections import Counter, defaultdict

from ..ai.dist import t_ppf, chi2_sf
from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, safe_float

SENTINELS = (-999, -99, -9, 99, 999, 9999, 99999, -1, 0)
EMAIL_RX = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
KE_PHONE_RX = re.compile(r"^(?:\+?254|0)?[17]\d{8}$")
PLAUSIBLE = {  # name pattern -> (low, high, why)
    r"\bage\b": (0, 110, "human age in years"),
    r"(percent|pct|%|rate)\b|(^|_)(score|mark|marks|grade)(_|$)": (None, None, ""),
    r"\b(gpa)\b": (0, 4.5, "grade-point average"),
    r"(attendance)": (0, 100, "attendance percentage"),
    r"(year|yr)$": (1900, 2100, "calendar year"),
}


def _is_sentinel_candidate(vals: list[float]) -> list[dict]:
    out = []
    c = Counter(vals)
    n = len(vals)
    for s in SENTINELS:
        k = c.get(float(s), 0)
        if k >= max(3, 0.01 * n):
            others = [v for v in vals if v != s]
            if not others:
                continue
            lo, hi = min(others), max(others)
            if (s in (-999, -99, -9) and lo > s + 1) or (s in (99, 999, 9999, 99999) and hi < s - 0.5 * abs(s) * 0.5 and hi < s):
                out.append({"value": s, "count": k, "pct": round(100 * k / n, 2), "reason": f"{s} appears {k} times but the other values range from {lo:g} to {hi:g} - it may be a code for 'missing'"})
    return out


def assess_quality(fr: Frame, *, key: list[str] | None = None, expected_ranges: dict | None = None, today: dt.date | None = None, max_examples: int = 5) -> dict:
    """Overall data quality report with a 0-100 score per dimension and an overall score."""
    n, m = fr.nrows, fr.ncols
    if n == 0:
        raise ValidationError("the dataset has no rows")
    findings: list[dict] = []

    def add(sev, dim, col, rule, detail, rows=None, count=None):
        findings.append({"severity": sev, "dimension": dim, "column": col, "rule": rule, "detail": detail, "count": count if count is not None else (len(rows) if rows else None), "example_rows": (rows or [])[:max_examples]})
    # ---- completeness
    cell_missing = 0
    col_complete = {}
    for name, c in zip(fr.names, fr.cols):
        miss = sum(1 for v in c if v is None)
        cell_missing += miss
        col_complete[name] = 1 - miss / n
        if miss == n:
            add("high", "completeness", name, "empty column", "every value is missing")
        elif miss / n > 0.4:
            add("high", "completeness", name, "mostly missing", f"{miss} of {n} values ({100 * miss / n:.1f}%) are missing", count=miss)
        elif miss / n > 0.05:
            add("medium", "completeness", name, "missing values", f"{miss} of {n} values ({100 * miss / n:.1f}%) are missing", count=miss)
    row_missing = [sum(1 for c in fr.cols if c[i] is None) for i in range(n)]
    empty_rows = [i + 2 for i, k in enumerate(row_missing) if k == m]
    if empty_rows:
        add("medium", "completeness", None, "empty rows", f"{len(empty_rows)} row(s) have no values at all", rows=empty_rows)
    completeness = 100 * (1 - cell_missing / (n * m))
    # ---- uniqueness
    full_dups = 0
    seen: dict[tuple, int] = {}
    dup_rows = []
    for i in range(n):
        t = tuple(c[i] for c in fr.cols)
        if all(v is None for v in t):
            continue
        if t in seen:
            full_dups += 1
            dup_rows.append(i + 2)
        else:
            seen[t] = i
    if full_dups:
        add("medium" if full_dups / n < 0.05 else "high", "uniqueness", None, "duplicate rows", f"{full_dups} row(s) are exact copies of an earlier row", rows=dup_rows, count=full_dups)
    key_dups = 0
    if key:
        kc = [fr.col(k) for k in key]
        c = Counter(tuple(col[i] for col in kc) for i in range(n) if all(col[i] is not None for col in kc))
        d = {k: v for k, v in c.items() if v > 1}
        key_dups = sum(v - 1 for v in d.values())
        if d:
            ex = [i + 2 for i in range(n) if tuple(col[i] for col in kc) in d]
            add("high", "uniqueness", ",".join(key), "duplicate key", f"{len(d)} key value(s) occur more than once ({key_dups} surplus rows), e.g. {list(d)[0]}", rows=ex, count=key_dups)
    else:
        for name, dtp, c in zip(fr.names, fr.dtypes, fr.cols):
            if dtp == "id":
                vals = [v for v in c if v is not None]
                dups = [v for v, k in Counter(vals).items() if k > 1]
                if dups and len(set(vals)) / max(1, len(vals)) >= 0.9:          # a mostly-unique identifier with a few repeats; repeated IDs in long-format data are normal
                    key_dups += sum(Counter(vals)[v] - 1 for v in dups)
                    add("high", "uniqueness", name, "duplicate identifier", f"{len(dups)} identifier value(s) repeat, e.g. {dups[0]!r}", rows=[i + 2 for i, v in enumerate(c) if v in dups[:3]], count=len(dups))
    uniqueness = 100 * (1 - (full_dups + key_dups) / n)
    # ---- validity
    invalid = 0
    checked = 0
    for name, dtp, c in zip(fr.names, fr.dtypes, fr.cols):
        low = name.lower()
        vals = [(i, v) for i, v in enumerate(c) if v is not None]
        if "email" in low and dtp in ("text", "category", "id"):
            bad = [i + 2 for i, v in vals if not EMAIL_RX.match(str(v).strip())]
            checked += len(vals); invalid += len(bad)
            if bad:
                add("medium", "validity", name, "invalid e-mail", f"{len(bad)} value(s) are not valid e-mail addresses", rows=bad)
        if re.search(r"phone|mobile|msisdn|tel", low) and dtp in ("text", "category", "id", "int"):
            bad = [i + 2 for i, v in vals if not KE_PHONE_RX.match(re.sub(r"[\s\-()]", "", str(v)))]
            checked += len(vals); invalid += len(bad)
            if bad:
                add("low", "validity", name, "unusual phone number", f"{len(bad)} value(s) do not look like Kenyan mobile numbers (07xx/01xx/+254)", rows=bad)
        if dtp in ("int", "float"):
            rng = (expected_ranges or {}).get(name)
            why = "expected range supplied by the analyst"
            if rng is None:
                for pat, (lo, hi, w) in PLAUSIBLE.items():
                    if lo is not None and re.search(pat, low):
                        rng, why = (lo, hi), w
                        break
            if rng:
                lo, hi = rng
                bad = [i + 2 for i, v in vals if (lo is not None and v < lo) or (hi is not None and v > hi)]
                checked += len(vals); invalid += len(bad)
                if bad:
                    add("high", "validity", name, "out of expected range", f"{len(bad)} value(s) fall outside [{lo}, {hi}] ({why})", rows=bad)
            if re.search(r"(fee|amount|price|salary|balance|cost|quantity|qty|count|enrol)", low) and not re.search(r"(variance|diff|change|net|profit|balance)", low):
                bad = [i + 2 for i, v in vals if v < 0]
                checked += len(vals); invalid += len(bad)
                if bad:
                    add("medium", "validity", name, "negative where a non-negative value is expected", f"{len(bad)} negative value(s)", rows=bad)
            s = _is_sentinel_candidate([float(v) for _, v in vals])
            for sc in s:
                add("medium", "validity", name, "possible missing-value code", sc["reason"], count=sc["count"])
                invalid += sc["count"]
    validity = 100 * (1 - invalid / checked) if checked else 100.0
    # ---- consistency
    inconsistent = 0
    cchecked = 0
    for name, dtp, c in zip(fr.names, fr.dtypes, fr.cols):
        if dtp in ("category", "text"):
            vals = [v for v in c if v is not None]
            if not vals:
                continue
            ws = [i + 2 for i, v in enumerate(c) if v is not None and v != v.strip()]
            if ws:
                add("low", "consistency", name, "stray whitespace", f"{len(ws)} value(s) have leading or trailing spaces", rows=ws)
                inconsistent += len(ws)
            cchecked += len(vals)
            if dtp == "category":
                groups = defaultdict(set)
                for v in set(vals):
                    groups["".join(ch for ch in v.lower() if ch.isalnum())].add(v)
                variants = [sorted(g) for g in groups.values() if len(g) > 1]
                if variants:
                    cnt = Counter(vals)
                    k = sum(cnt[v] for g in variants for v in g) - sum(max(cnt[v] for v in g) for g in variants)
                    inconsistent += k
                    add("medium", "consistency", name, "label variants", f"labels differ only by case/spacing/punctuation: {variants[:3]}", count=k)
        if dtp in ("int", "float"):
            vals = [v for v in c if v is not None]
            if vals and dtp == "float" and all(float(v).is_integer() for v in vals) and name in fr.units and fr.units[name] == "percent":
                pass
    for name, unit in fr.units.items():
        i = fr.names.index(name)
        c = [v for v in fr.cols[i] if v is not None]
        if unit == "percent" and c and (max(c) > 100 or min(c) < 0):
            add("medium", "validity", name, "percent outside 0-100", f"values range {min(c):g} to {max(c):g}", count=sum(1 for v in c if v > 100 or v < 0))
    # dates
    ref = today or dt.date.today()
    stale = 0
    dchecked = 0
    for name, dtp, c in zip(fr.names, fr.dtypes, fr.cols):
        if dtp in ("date", "datetime"):
            vals = [(i, v.date() if isinstance(v, dt.datetime) else v) for i, v in enumerate(c) if v is not None]
            fut = [i + 2 for i, v in vals if v > ref + dt.timedelta(days=366 * 2) or v.year < 1950]
            dchecked += len(vals)
            if fut:
                add("medium", "plausibility", name, "implausible dates", f"{len(fut)} date(s) are before 1950 or more than two years in the future", rows=fut)
                stale += len(fut)
            if re.search(r"(dob|birth)", name.lower()):
                fut2 = [i + 2 for i, v in vals if v > ref]
                if fut2:
                    add("high", "plausibility", name, "birth date in the future", f"{len(fut2)} date(s) of birth are after today", rows=fut2)
                    stale += len(fut2)
    if dchecked:
        newest = max((max(v for v in c if v is not None) for dtp, c in zip(fr.dtypes, fr.cols) if dtp in ("date", "datetime") and any(v is not None for v in c)), default=None)
        if newest is not None:
            nd = newest.date() if isinstance(newest, dt.datetime) else newest
            age = (ref - nd).days
            if age > 400:
                add("low", "timeliness", None, "data may be out of date", f"the most recent date in the dataset is {nd.isoformat()} ({age} days before {ref.isoformat()})")
    consistency = 100 * (1 - inconsistent / cchecked) if cchecked else 100.0
    timeliness = 100.0
    for f in findings:
        if f["dimension"] == "timeliness":
            timeliness = 70.0
    plaus_pen = sum(f["count"] or 1 for f in findings if f["dimension"] == "plausibility")
    plausibility = max(0.0, 100 * (1 - plaus_pen / max(1, dchecked or n)))
    dims = {"completeness": completeness, "uniqueness": uniqueness, "validity": validity, "consistency": consistency, "timeliness": timeliness, "plausibility": plausibility}
    weights = {"completeness": 0.25, "uniqueness": 0.15, "validity": 0.25, "consistency": 0.15, "timeliness": 0.05, "plausibility": 0.15}
    overall = sum(dims[k] * w for k, w in weights.items())
    sev_rank = {"high": 0, "medium": 1, "low": 2}
    findings.sort(key=lambda f: (sev_rank[f["severity"]], -(f["count"] or 0)))
    grade = "A" if overall >= 90 else "B" if overall >= 80 else "C" if overall >= 70 else "D" if overall >= 60 else "E"
    return {"overall_score": round(overall, 1), "grade": grade, "dimensions": {k: round(v, 1) for k, v in dims.items()}, "weights": weights, "rows": n, "columns": m, "findings": findings,
            "column_completeness": {k: round(100 * v, 2) for k, v in col_complete.items()},
            "summary": f"Quality score {overall:.0f}/100 (grade {grade}); {sum(1 for f in findings if f['severity'] == 'high')} high, {sum(1 for f in findings if f['severity'] == 'medium')} medium and {sum(1 for f in findings if f['severity'] == 'low')} low-severity finding(s).",
            "method": "Transparent rule checks; scores are the share of cells/rows passing each dimension's rules. They flag problems for a data owner to review - they do not prove the data is wrong."}


# ============================================================================================================ ANA009
def missing_analysis(fr: Frame, *, max_patterns: int = 15) -> dict:
    n = fr.nrows
    if n == 0:
        raise ValidationError("the dataset has no rows")
    per_col = []
    flags = {name: [v is None for v in c] for name, c in zip(fr.names, fr.cols)}
    for name in fr.names:
        k = sum(flags[name])
        per_col.append({"column": name, "missing": k, "pct": round(100 * k / n, 2), "dtype": fr.dtype(name)})
    per_col.sort(key=lambda r: -r["missing"])
    patterns = Counter(tuple(i for i, nm_ in enumerate(fr.names) if flags[nm_][r]) for r in range(n))
    pat_rows = [{"missing_columns": [fr.names[i] for i in p], "rows": c, "pct": round(100 * c / n, 2)} for p, c in patterns.most_common(max_patterns)]
    complete = patterns.get((), 0)
    with_missing = [c for c in per_col if c["missing"]]
    # co-missingness (phi coefficient between missing indicators)
    co = []
    cols_m = [c["column"] for c in with_missing][:30]
    for i, a in enumerate(cols_m):
        for b in cols_m[i + 1:]:
            x, y = [1.0 if v else 0.0 for v in flags[a]], [1.0 if v else 0.0 for v in flags[b]]
            r = nm.pearson_r(x, y)
            if r is not None and abs(r) >= 0.3:
                co.append({"a": a, "b": b, "phi": round(r, 3), "interpretation": "tend to be missing together" if r > 0 else "one is usually present when the other is missing"})
    co.sort(key=lambda r: -abs(r["phi"]))
    # does missingness depend on other variables? (screen)
    drivers = []
    for c in with_missing:
        mi = flags[c["column"]]
        k = sum(mi)
        if k < 3 or k > n - 3:
            continue
        for other in fr.names:
            if other == c["column"]:
                continue
            oi = fr.index(other)
            dtp = fr.dtypes[oi]
            if dtp in ("int", "float"):
                a = [float(v) for v, m in zip(fr.cols[oi], mi) if m and v is not None]
                b = [float(v) for v, m in zip(fr.cols[oi], mi) if not m and v is not None]
                if len(a) >= 3 and len(b) >= 3:
                    sa, sb = nm.variance(a), nm.variance(b)
                    se = math.sqrt(sa / len(a) + sb / len(b))
                    if se > 0:
                        t = (nm.mean(a) - nm.mean(b)) / se
                        df = (sa / len(a) + sb / len(b)) ** 2 / ((sa / len(a)) ** 2 / (len(a) - 1) + (sb / len(b)) ** 2 / (len(b) - 1))
                        from ..ai.dist import t_sf2
                        p = t_sf2(t, df)
                        if p < 0.01:
                            drivers.append({"column": c["column"], "depends_on": other, "test": "Welch t-test on missing vs present", "p": p, "detail": f"mean of {other} is {nm.mean(a):.4g} where {c['column']} is missing vs {nm.mean(b):.4g} where it is present"})
            elif dtp in ("category", "bool") and len({v for v in fr.cols[oi] if v is not None}) <= 12:
                cv = nm.cramers_v(["miss" if m else "ok" for m in mi], fr.cols[oi])
                if cv and cv["p"] < 0.01 and cv["cramers_v"] >= 0.15:
                    drivers.append({"column": c["column"], "depends_on": other, "test": "chi-square of missingness against category", "p": cv["p"], "detail": f"missingness differs across levels of {other} (Cramer's V {cv['cramers_v']:.2f})"})
    drivers.sort(key=lambda d: d["p"])
    hidden = []
    for name, dtp, c in zip(fr.names, fr.dtypes, fr.cols):
        if dtp in ("int", "float"):
            vals = [float(v) for v in c if v is not None]
            for sc in _is_sentinel_candidate(vals):
                hidden.append({"column": name, **sc})
        elif dtp in ("category", "text"):
            cnt = Counter(str(v).strip().lower() for v in c if v is not None)
            for tok in ("unknown", "not stated", "not specified", "tbd", "pending", "xx", "xxx", "n.a", "other?", "x"):
                if cnt.get(tok):
                    hidden.append({"column": name, "value": tok, "count": cnt[tok], "reason": f"'{tok}' appears {cnt[tok]} times and probably stands for a missing value"})
    mechanism = "unclear"
    if not with_missing:
        mechanism = "no missing values"
    elif drivers:
        mechanism = "missingness appears related to other recorded variables (consistent with MAR, or MNAR if it relates to the variable itself) - do not simply delete rows"
    elif co and len(with_missing) > 1:
        mechanism = "missing values cluster together across columns (a structural cause such as an optional form section is likely)"
    else:
        mechanism = "no relationship with the other recorded variables was found (compatible with MCAR, which cannot be proven from the data)"
    recs = []
    for c in with_missing:
        pct = c["pct"]
        if pct > 60:
            recs.append({"column": c["column"], "action": "consider dropping the column or collecting it again", "reason": f"{pct}% missing"})
        elif pct > 20:
            recs.append({"column": c["column"], "action": "do not impute silently; report the missing share and run results with and without it (sensitivity analysis)", "reason": f"{pct}% missing"})
        elif c["dtype"] in ("int", "float"):
            recs.append({"column": c["column"], "action": "median imputation is acceptable for a quick look; prefer regression or multiple imputation for inference, and add a missing-indicator flag", "reason": f"{pct}% missing"})
        elif pct > 0:
            recs.append({"column": c["column"], "action": "recode the gap as an explicit 'Not recorded' category", "reason": f"{pct}% missing"})
    return {"rows": n, "complete_rows": complete, "complete_rows_pct": round(100 * complete / n, 2), "total_missing_cells": sum(c["missing"] for c in per_col),
            "columns": per_col, "patterns": pat_rows, "co_missing": co[:20], "dependence": drivers[:20], "hidden_missing_codes": hidden, "mechanism_assessment": mechanism, "recommendations": recs,
            "caveat": "The dependence screen shows whether missingness is associated with other columns; it cannot prove that data are missing completely at random."}


def impute(fr: Frame, column: str, strategy: str = "median", *, group_by: str | None = None, add_flag: bool = True) -> tuple[Frame, dict]:
    """Applies a visible, reversible imputation (a flag column records which cells were filled).  Strategies: mean, median, mode, constant:<v>, forward_fill, group_median, group_mean."""
    i = fr.index(column)
    col = list(fr.cols[i])
    dtp = fr.dtypes[i]
    num = dtp in ("int", "float")
    known = ("mean", "median", "mode", "forward_fill", "group_median", "group_mean")
    if strategy not in known and not strategy.startswith("constant:"):
        raise ValidationError("unknown strategy (mean, median, mode, constant:<value>, forward_fill, group_median, group_mean)")
    if strategy in ("mean", "median", "group_median", "group_mean") and not num:
        raise ValidationError(f"{strategy} needs a numeric column; '{column}' is {dtp}")
    miss = [k for k, v in enumerate(col) if v is None]
    if not miss:
        return fr, {"column": column, "filled": 0, "strategy": strategy}
    present = [v for v in col if v is not None]
    if not present:
        raise ValidationError("the column has no values to impute from")
    fill = None
    if strategy in ("mean", "median") and not num:
        raise ValidationError(f"{strategy} needs a numeric column")
    if strategy == "mean":
        fill = nm.mean([float(v) for v in present])
    elif strategy == "median":
        fill = nm.median([float(v) for v in present])
    elif strategy == "mode":
        fill = Counter(present).most_common(1)[0][0]
    elif strategy.startswith("constant:"):
        raw = strategy.split(":", 1)[1]
        fill = float(raw) if num else raw
    elif strategy == "forward_fill":
        last = None
        for k in range(len(col)):
            if col[k] is None:
                col[k] = last
            else:
                last = col[k]
        filled = sum(1 for k in miss if col[k] is not None)
        out = fr.with_column(column, col, dtp)
        if add_flag:
            out = out.with_column(f"{column}_imputed", [k in set(miss) and col[k] is not None for k in range(len(col))], "bool")
        return out, {"column": column, "filled": filled, "still_missing": len(miss) - filled, "strategy": strategy}
    elif strategy in ("group_median", "group_mean"):
        if not group_by or not num:
            raise ValidationError("group strategies need group_by and a numeric column")
        gi = fr.index(group_by)
        by: dict = defaultdict(list)
        for g, v in zip(fr.cols[gi], col):
            if v is not None:
                by[g].append(float(v))
        fn = nm.median if strategy == "group_median" else nm.mean
        overall = fn([float(v) for v in present])
        for k in miss:
            vs = by.get(fr.cols[gi][k])
            col[k] = fn(vs) if vs else overall
        out = fr.with_column(column, col, "float")
        if add_flag:
            out = out.with_column(f"{column}_imputed", [k in set(miss) for k in range(len(col))], "bool")
        return out, {"column": column, "filled": len(miss), "strategy": strategy, "group_by": group_by}
    else:
        raise ValidationError("unknown strategy (mean, median, mode, constant:<value>, forward_fill, group_median, group_mean)")
    if dtp == "int" and isinstance(fill, float) and not float(fill).is_integer():
        dtp = "float"
    for k in miss:
        col[k] = fill
    out = fr.with_column(column, col, dtp)
    if add_flag:
        out = out.with_column(f"{column}_imputed", [k in set(miss) for k in range(len(col))], "bool")
    return out, {"column": column, "filled": len(miss), "strategy": strategy, "fill_value": fill, "warning": "imputation shrinks variance and can bias results; the flag column records every filled cell"}


# ============================================================================================================ ANA010
def grubbs_outliers(x: list[float], alpha: float = 0.05, max_iter: int = 10) -> list[int]:
    """Iterative two-sided Grubbs test; returns indices (into x) flagged, in order of removal.  Assumes approximate normality."""
    idx = list(range(len(x)))
    flagged = []
    for _ in range(max_iter):
        vals = [x[i] for i in idx]
        n = len(vals)
        if n < 7:
            break
        m, s = nm.mean(vals), nm.stdev(vals)
        if not s:
            break
        j = max(range(n), key=lambda k: abs(vals[k] - m))
        g = abs(vals[j] - m) / s
        t = t_ppf(1 - alpha / (2 * n), n - 2)
        gcrit = (n - 1) / math.sqrt(n) * math.sqrt(t * t / (n - 2 + t * t))
        if g > gcrit:
            flagged.append(idx[j])
            idx.pop(j)
        else:
            break
    return flagged


def detect_outliers(fr: Frame, columns: list[str] | None = None, *, methods: list[str] | None = None, iqr_k: float = 1.5, z_threshold: float = 3.5, multivariate: bool = False, group_by: str | None = None) -> dict:
    cols = columns or fr.numeric_columns()
    if not cols:
        raise ValidationError("no numeric columns to examine")
    use = methods or ["iqr", "mad", "grubbs"]
    bad = [m for m in use if m not in ("iqr", "mad", "zscore", "grubbs", "percentile")]
    if bad:
        raise ValidationError(f"unknown method(s) {bad}; choose iqr, mad, zscore, grubbs, percentile")
    report = []
    flagged_rows: dict[int, list] = defaultdict(list)
    for name in cols:
        ci = fr.index(name)
        if fr.dtypes[ci] not in ("int", "float"):
            raise ValidationError(f"column '{name}' is not numeric")
        rows = [i for i, v in enumerate(fr.cols[ci]) if v is not None]
        x = [float(fr.cols[ci][i]) for i in rows]
        entry: dict = {"column": fr.names[ci], "n": len(x), "methods": {}}
        if len(x) < 8:
            entry["note"] = "fewer than 8 values - outlier rules are unreliable"
            report.append(entry)
            continue
        s = sorted(x)
        q1, q3 = nm.quantile(s, 0.25), nm.quantile(s, 0.75)
        iqr = q3 - q1
        groups = {None: list(range(len(x)))}
        if group_by:
            gi = fr.index(group_by)
            groups = defaultdict(list)
            for k, r in enumerate(rows):
                groups[fr.cols[gi][r]].append(k)
        for m in use:
            hits: list[int] = []
            info: dict = {}
            for g, members in groups.items():
                gx = [x[k] for k in members]
                if len(gx) < 8 and g is not None:
                    continue
                gs = sorted(gx)
                if m == "iqr":
                    a, b = nm.quantile(gs, 0.25), nm.quantile(gs, 0.75)
                    lo, hi = a - iqr_k * (b - a), b + iqr_k * (b - a)
                    hits += [members[j] for j, v in enumerate(gx) if v < lo or v > hi]
                    info = {"fences": [lo, hi], "k": iqr_k} if g is None else info
                elif m == "mad":
                    med, md = nm.median(gx), nm.mad(gx)
                    if md == 0:
                        info = {"note": "MAD is zero (more than half the values are identical); rule skipped"}
                        continue
                    hits += [members[j] for j, v in enumerate(gx) if abs(0.6745 * (v - med) / md) > z_threshold]
                    info = {"threshold": z_threshold, "median": med, "mad": md} if g is None else info
                elif m == "zscore":
                    mu, sd = nm.mean(gx), nm.stdev(gx)
                    if sd:
                        hits += [members[j] for j, v in enumerate(gx) if abs((v - mu) / sd) > 3]
                    info = {"threshold": 3}
                elif m == "percentile":
                    lo, hi = nm.quantile(gs, 0.01), nm.quantile(gs, 0.99)
                    hits += [members[j] for j, v in enumerate(gx) if v < lo or v > hi]
                    info = {"bounds": [lo, hi]}
                elif m == "grubbs":
                    hits += [members[j] for j in grubbs_outliers(gx)]
                    info = {"alpha": 0.05}
            hits = sorted(set(hits))
            entry["methods"][m] = {"count": len(hits), "rows": [rows[k] + 2 for k in hits][:200], "values": [x[k] for k in hits][:200], **info}
            for k in hits:
                flagged_rows[rows[k]].append(f"{fr.names[ci]}:{m}")
        if "iqr" in use or True:
            far = sorted(v for v in x if v < q1 - 3 * iqr or v > q3 + 3 * iqr)
            entry["extreme_values"] = far[:20]
            entry["skew_warning"] = bool(abs(nm.skewness(x) or 0) > 1.5)
        entry["suggestion"] = ("distribution is strongly skewed: Tukey fences flag many legitimate large values; consider a log scale or median-based summaries" if entry["skew_warning"] else
                               "check flagged rows against source records before correcting or removing anything")
        report.append(entry)
    multi = None
    if multivariate and len(cols) >= 2:
        complete = [i for i in range(fr.nrows) if all(fr.cols[fr.index(c)][i] is not None for c in cols)]
        if len(complete) >= 3 * len(cols) + 5:
            data = [[float(fr.cols[fr.index(c)][i]) for i in complete] for c in cols]
            try:
                d2 = nm.mahalanobis(data)
                thr = _chi2_crit(0.999, len(cols))
                hits = [(complete[k], d2[k]) for k in range(len(complete)) if d2[k] > thr]
                multi = {"method": "Mahalanobis distance", "threshold_chi2_p001": thr, "columns": cols, "count": len(hits), "rows": [{"row": r + 2, "d2": d} for r, d in sorted(hits, key=lambda h: -h[1])[:100]]}
                for r, _ in hits:
                    flagged_rows[r].append("multivariate:mahalanobis")
            except ValidationError as exc:
                multi = {"method": "Mahalanobis distance", "error": str(exc)}
        else:
            multi = {"method": "Mahalanobis distance", "error": f"needs at least {3 * len(cols) + 5} complete rows (have {len(complete)})"}
    consensus = sorted(((r, f) for r, f in flagged_rows.items() if len({x.split(":")[1] for x in f}) >= 2), key=lambda t: -len(t[1]))
    return {"columns": report, "multivariate": multi, "flagged_row_count": len(flagged_rows), "consensus_rows": [{"row": r + 2, "flags": f} for r, f in consensus[:100]],
            "policy": "Outliers are reported, never removed automatically. Decide using the source record: error -> correct; genuine -> keep (and consider robust statistics)."}


def _chi2_crit(p: float, df: int) -> float:
    from ..ai.dist import chi2_ppf
    return chi2_ppf(p, df)
