"""ANA007 Descriptive Statistics: per-column summaries by dtype, grouped summaries, frequency tables, cross-tabulations, correlation matrices and distribution shape.

Numeric: n, missing, mean (with t-based CI), SD, SE, quartiles, IQR, range, skewness, excess kurtosis, CV, trimmed mean, geometric mean (positive data), mode(s), Jarque-Bera
normality and a plain-language shape note.  Categorical: counts, percentages, entropy and dominance.  Dates: span, frequency detection and gaps.  Every number is computed from the
dataset; nothing is estimated by a model.
"""
from __future__ import annotations

import datetime as dt
import math
import statistics
from collections import Counter

from ..ai.dist import t_ppf
from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, safe_float


def describe_numeric(values: list, *, conf: float = 0.95) -> dict:
    x = [float(v) for v in values if safe_float(v) is not None]
    n_all = len(values)
    out: dict = {"kind": "numeric", "count": len(x), "missing": n_all - len(x), "missing_pct": round(100 * (n_all - len(x)) / n_all, 2) if n_all else 0.0}
    if not x:
        return out
    s = sorted(x)
    m = nm.mean(x)
    sd = nm.stdev(x) if len(x) > 1 else float("nan")
    q1, q3 = nm.quantile(s, 0.25), nm.quantile(s, 0.75)
    out.update({"sum": math.fsum(x), "mean": m, "median": nm.quantile(s, 0.5), "min": s[0], "max": s[-1], "range": s[-1] - s[0], "q1": q1, "q3": q3, "iqr": q3 - q1,
                "p05": nm.quantile(s, 0.05), "p95": nm.quantile(s, 0.95), "sd": sd, "variance": nm.variance(x) if len(x) > 1 else float("nan"), "distinct": len(set(x))})
    if len(x) > 1 and sd == sd:
        se = sd / math.sqrt(len(x))
        tc = t_ppf(1 - (1 - conf) / 2, len(x) - 1)
        out.update({"se": se, "ci_mean": [m - tc * se, m + tc * se], "ci_level": conf})
    if m:
        out["cv"] = sd / abs(m) if sd == sd else None
    k = int(0.1 * len(s))
    if len(s) >= 10:
        out["trimmed_mean_10"] = nm.mean(s[k:len(s) - k])
    if all(v > 0 for v in x):
        out["geometric_mean"] = math.exp(nm.mean([math.log(v) for v in x]))
        out["harmonic_mean"] = len(x) / math.fsum(1 / v for v in x)
    out["skewness"], out["excess_kurtosis"] = nm.skewness(x), nm.excess_kurtosis(x)
    out["mad"] = nm.mad(x)
    modes = nm.mode_values(x)
    if modes:
        out["modes"] = modes[:5]
    jb = nm.jarque_bera(x)
    if jb:
        out["normality"] = {"test": "Jarque-Bera", "statistic": jb["statistic"], "p": jb["p"], "normal_at_5pct": jb["p"] >= 0.05}
    out["shape"] = shape_note(out)
    out["zeros"] = sum(1 for v in x if v == 0)
    out["negatives"] = sum(1 for v in x if v < 0)
    out["histogram"] = nm.histogram(x)
    return out


def shape_note(d: dict) -> str:
    sk, ku = d.get("skewness"), d.get("excess_kurtosis")
    parts = []
    if d.get("distinct") == 1:
        return "constant: every value is the same"
    if sk is not None:
        a = abs(sk)
        side = "right (a few large values pull the mean above the median)" if sk > 0 else "left (a few small values pull the mean below the median)"
        parts.append("roughly symmetric" if a < 0.5 else (f"moderately skewed to the {side}" if a < 1 else f"strongly skewed to the {side}"))
    if ku is not None:
        parts.append("heavy tails (more extreme values than a normal curve)" if ku > 1 else "light tails (flatter than a normal curve)" if ku < -1 else "tails close to normal")
    if d.get("mean") is not None and d.get("median") is not None and d.get("sd") and d["sd"] == d["sd"] and abs(d["mean"] - d["median"]) > 0.5 * d["sd"]:
        parts.append("mean and median differ by more than half a standard deviation - prefer the median for a typical value")
    return "; ".join(parts) or "too few values to describe the shape"


def describe_categorical(values: list, *, top: int = 15) -> dict:
    present = [v for v in values if v is not None]
    c = Counter(present)
    n = len(present)
    levels = [{"value": k if not isinstance(k, (dt.date,)) else k.isoformat(), "count": v, "pct": round(100 * v / n, 2)} for k, v in c.most_common(top)]
    out = {"kind": "categorical", "count": n, "missing": len(values) - n, "missing_pct": round(100 * (len(values) - n) / len(values), 2) if values else 0.0, "distinct": len(c), "levels": levels,
           "other_levels": max(0, len(c) - top), "entropy_bits": nm.entropy(list(c.values())) if c else 0.0}
    if c:
        mv, mc = c.most_common(1)[0]
        out["mode"] = mv
        out["mode_pct"] = round(100 * mc / n, 2)
        out["dominant"] = mc / n >= 0.9
        out["rare_levels"] = [str(k) for k, v in c.items() if v / n < 0.01][:20]
        norm = nm.entropy(list(c.values())) / math.log2(len(c)) if len(c) > 1 else 0.0
        out["balance"] = round(norm, 4)
        # near-duplicate labels (case/space variants) are a classic data-entry fault
        groups: dict[str, set] = {}
        for k in c:
            groups.setdefault("".join(ch for ch in str(k).lower() if ch.isalnum()), set()).add(k)
        variants = [sorted(map(str, g)) for g in groups.values() if len(g) > 1]
        if variants:
            out["label_variants"] = variants[:10]
    return out


def describe_text(values: list) -> dict:
    present = [str(v) for v in values if v is not None]
    lens = [len(v) for v in present]
    out = {"kind": "text", "count": len(present), "missing": len(values) - len(present), "distinct": len(set(present))}
    if lens:
        out.update({"min_length": min(lens), "max_length": max(lens), "mean_length": nm.mean(lens), "with_leading_trailing_space": sum(1 for v in present if v != v.strip()),
                    "all_upper": sum(1 for v in present if v.isupper()), "all_lower": sum(1 for v in present if v.islower()), "contain_digits": sum(1 for v in present if any(ch.isdigit() for ch in v))})
    return out


def describe_dates(values: list) -> dict:
    present = sorted(v for v in values if v is not None)
    out = {"kind": "datetime" if present and isinstance(present[0], dt.datetime) else "date", "count": len(present), "missing": len(values) - len(present)}
    if not present:
        return out
    days = [v.toordinal() + (v.hour * 3600 + v.minute * 60 + v.second) / 86400 if isinstance(v, dt.datetime) else v.toordinal() for v in present]
    out.update({"min": present[0].isoformat(), "max": present[-1].isoformat(), "span_days": days[-1] - days[0], "distinct": len(set(days))})
    uniq = sorted(set(days))
    gaps = [b - a for a, b in zip(uniq, uniq[1:])]
    if gaps:
        med = statistics.median(gaps)
        out["median_gap_days"] = med
        out["frequency"] = frequency_name(med)
        out["largest_gap_days"] = max(gaps)
        out["regular"] = sum(1 for g in gaps if abs(g - med) <= max(1.0, 0.1 * med)) / len(gaps) >= 0.8
    wd = Counter(v.weekday() for v in present)
    out["weekday_counts"] = {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][k]: v for k, v in sorted(wd.items())}
    return out


def frequency_name(med_gap_days: float) -> str:
    if med_gap_days <= 0.05:
        return "intraday"
    if med_gap_days <= 1.5:
        return "daily"
    if 6 <= med_gap_days <= 8:
        return "weekly"
    if 13 <= med_gap_days <= 16:
        return "fortnightly"
    if 27 <= med_gap_days <= 32:
        return "monthly"
    if 85 <= med_gap_days <= 95:
        return "quarterly"
    if 175 <= med_gap_days <= 190:
        return "half-yearly"
    if 360 <= med_gap_days <= 370:
        return "yearly"
    return f"irregular (median gap {med_gap_days:g} days)"


def describe_column(fr: Frame, name: str) -> dict:
    i = fr.index(name)
    d, col = fr.dtypes[i], fr.cols[i]
    if d in ("int", "float"):
        out = describe_numeric(col)
    elif d in ("category", "bool"):
        out = describe_categorical(col)
        if d == "bool":
            out["kind"] = "boolean"
            t = sum(1 for v in col if v is True)
            n = sum(1 for v in col if v is not None)
            out["true_rate"] = t / n if n else None
    elif d in ("date", "datetime"):
        out = describe_dates(col)
    elif d == "id":
        out = describe_categorical(col, top=5)
        out["kind"] = "identifier"
        out["unique"] = out["distinct"] == out["count"]
    else:
        out = describe_text(col)
    out.update({"column": fr.names[i], "dtype": d})
    if fr.names[i] in fr.units:
        out["unit"] = fr.units[fr.names[i]]
    return out


def describe_frame(fr: Frame, columns: list[str] | None = None) -> dict:
    cols = columns or fr.names
    return {"rows": fr.nrows, "columns": fr.ncols, "variables": [describe_column(fr, c) for c in cols],
            "dtype_counts": dict(Counter(fr.dtypes)), "numeric_columns": fr.numeric_columns(), "categorical_columns": fr.categorical_columns(), "date_columns": fr.date_columns()}


def group_describe(fr: Frame, value: str, by: list[str], *, stats: list[str] | None = None, max_groups: int = 200) -> dict:
    """Summary of a numeric column within each group of one or more categorical columns."""
    vi = fr.index(value)
    if fr.dtypes[vi] not in ("int", "float"):
        raise ValidationError(f"'{value}' must be numeric")
    groups = fr.group_indices(by)
    if len(groups) > max_groups:
        raise ValidationError(f"grouping by {by} gives {len(groups)} groups; the limit is {max_groups}")
    want = stats or ["count", "mean", "median", "sd", "min", "max", "sum"]
    rows = []
    for key, idx in sorted(groups.items(), key=lambda kv: tuple(str(k) for k in kv[0])):
        vals = [float(fr.cols[vi][i]) for i in idx if safe_float(fr.cols[vi][i]) is not None]
        d = describe_numeric(vals) if vals else {"count": 0}
        row = {b: (k.isoformat() if hasattr(k, "isoformat") else k) for b, k in zip(by, key)}
        row["rows"] = len(idx)
        for s in want:
            row[s] = d.get(s)
        rows.append(row)
    total = describe_numeric(fr.numeric(value))
    return {"value": value, "by": by, "groups": rows, "overall": {s: total.get(s) for s in want}, "n_groups": len(rows)}


def frequency_table(fr: Frame, name: str, *, top: int = 50, include_missing: bool = True, bins: int | None = None) -> dict:
    i = fr.index(name)
    col = fr.cols[i]
    if fr.dtypes[i] in ("int", "float") and bins:
        x = [float(v) for v in col if v is not None]
        h = nm.histogram(x, bins)
        n = len(x)
        rows, cum = [], 0
        for k, c in enumerate(h["counts"]):
            cum += c
            rows.append({"bin": f"[{h['edges'][k]:g}, {h['edges'][k + 1]:g}{']' if k == len(h['counts']) - 1 else ')'}", "count": c, "pct": round(100 * c / n, 2), "cum_pct": round(100 * cum / n, 2)})
        return {"column": name, "kind": "binned", "rows": rows, "n": n, "missing": len(col) - n}
    c = Counter(col)
    miss = c.pop(None, 0)
    n = sum(c.values())
    rows, cum = [], 0
    for k, v in c.most_common(top):
        cum += v
        rows.append({"value": k.isoformat() if hasattr(k, "isoformat") else k, "count": v, "pct": round(100 * v / n, 2) if n else 0, "cum_pct": round(100 * cum / n, 2) if n else 0})
    if include_missing and miss:
        rows.append({"value": None, "count": miss, "pct": None, "cum_pct": None, "note": "missing"})
    return {"column": name, "kind": "categorical", "rows": rows, "n": n, "missing": miss, "distinct": len(c), "truncated": len(c) > top}


def crosstab(fr: Frame, a: str, b: str, *, normalize: str | None = None) -> dict:
    ca, cb = fr.col(a), fr.col(b)
    pairs = [(x, y) for x, y in zip(ca, cb) if x is not None and y is not None]
    ra = sorted({p[0] for p in pairs}, key=str)
    rb = sorted({p[1] for p in pairs}, key=str)
    if len(ra) > 60 or len(rb) > 60:
        raise ValidationError("cross-tabulation is limited to 60 levels per variable")
    cnt = Counter(pairs)
    table = [[cnt.get((x, y), 0) for y in rb] for x in ra]
    n = len(pairs)
    rowt = [sum(r) for r in table]
    colt = [sum(table[i][j] for i in range(len(ra))) for j in range(len(rb))]
    res = {"rows": [str(r) for r in ra], "cols": [str(c) for c in rb], "counts": table, "row_totals": rowt, "col_totals": colt, "n": n}
    if normalize == "row":
        res["pct"] = [[round(100 * v / rowt[i], 2) if rowt[i] else None for v in r] for i, r in enumerate(table)]
    elif normalize == "col":
        res["pct"] = [[round(100 * v / colt[j], 2) if colt[j] else None for j, v in enumerate(r)] for r in table]
    elif normalize == "all":
        res["pct"] = [[round(100 * v / n, 2) for v in r] for r in table]
    cv = nm.cramers_v(ca, cb)
    if cv:
        res["association"] = {**cv, "strength": "negligible" if cv["cramers_v"] < 0.1 else "weak" if cv["cramers_v"] < 0.3 else "moderate" if cv["cramers_v"] < 0.5 else "strong"}
        small = sum(1 for i in range(len(ra)) for j in range(len(rb)) if rowt[i] * colt[j] / n < 5)
        if small / (len(ra) * len(rb)) > 0.2:
            res["warning"] = "more than 20% of cells have an expected count below 5; the chi-square p-value is unreliable (merge sparse levels)"
    return res


def correlation_matrix(fr: Frame, columns: list[str] | None = None, *, method: str = "pearson", min_pairs: int = 5) -> dict:
    cols = columns or fr.numeric_columns()
    if len(cols) < 2:
        raise ValidationError("at least two numeric columns are needed")
    if len(cols) > 60:
        raise ValidationError("correlation matrices are limited to 60 columns")
    fn = nm.pearson_r if method == "pearson" else nm.spearman_r if method == "spearman" else None
    if fn is None:
        raise ValidationError("method must be pearson or spearman")
    matrix = [[None] * len(cols) for _ in cols]
    pairs = []
    for i, a in enumerate(cols):
        matrix[i][i] = 1.0
        for j in range(i + 1, len(cols)):
            x, y = fr.numeric_pairs(a, cols[j])
            r = fn(x, y) if len(x) >= min_pairs else None
            matrix[i][j] = matrix[j][i] = r
            if r is not None:
                p = nm.correlation_p(r, len(x))
                ci = nm.fisher_ci(r, len(x)) if method == "pearson" else None
                pairs.append({"a": a, "b": cols[j], "r": r, "n": len(x), "p": p, "ci95": list(ci) if ci else None,
                              "strength": "very strong" if abs(r) >= 0.8 else "strong" if abs(r) >= 0.6 else "moderate" if abs(r) >= 0.4 else "weak" if abs(r) >= 0.2 else "negligible"})
    pairs.sort(key=lambda p: -abs(p["r"]))
    m = max(1, len(pairs))
    for p in pairs:
        p["p_bonferroni"] = min(1.0, p["p"] * m)
    return {"method": method, "columns": cols, "matrix": matrix, "pairs": pairs, "n_pairs_tested": len(pairs),
            "note": "p-values are unadjusted; 'p_bonferroni' multiplies by the number of pairs tested. Correlation is not causation."}
