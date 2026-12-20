"""ANA028 Analytical Insight Extraction.

Runs the analysis suite over a dataset and distils the results into a short, ranked list of *insights*: each has a one-line headline, the evidence (the numbers it rests on), the columns involved, an
importance score, a confidence label and a caveat.  Nothing is generated freehand - headlines are written by rules from computed statistics - and every insight can be traced to the analysis that produced
it.  Importance combines how large the effect is, how certain it is (sample size, p-value) and how much of the data it concerns, then is discounted when the data quality is poor.  Near-duplicate insights about
the same columns are merged so the list is not padded.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import math
from collections import defaultdict

from ..errors import ValidationError
from . import compare as cmp
from . import describe as D
from . import numeric as nm
from . import patterns as P
from . import quality as Q
from . import trends as T
from .frame import Frame

TYPE_WEIGHT = {"quality": 0.9, "trend": 1.0, "group_difference": 1.0, "association": 0.85, "concentration": 0.9, "outliers": 0.7, "missing": 0.75, "distribution": 0.5, "dependency": 0.6, "derived": 0.4, "cluster": 0.7, "calendar": 0.8}


def _id(kind: str, cols: list[str], extra: str = "") -> str:
    return "ins_" + hashlib.sha1(f"{kind}|{','.join(sorted(cols))}|{extra}".encode()).hexdigest()[:10]


def _confidence(n: int | None, p: float | None, eff: float | None) -> str:
    score = 0
    if n is not None:
        score += 2 if n >= 200 else 1 if n >= 40 else 0
    if p is not None:
        score += 2 if p < 0.001 else 1 if p < 0.01 else 0.5 if p < 0.05 else 0
    if eff is not None and eff >= 0.3:
        score += 1
    return "high" if score >= 4 else "medium" if score >= 2 else "low"


def _importance(kind: str, effect: float, n: int, p: float | None, quality_factor: float, coverage: float = 1.0) -> float:
    sig = 1.0 if p is None else (1.0 if p < 0.01 else 0.75 if p < 0.05 else 0.3)
    size = min(1.0, math.log10(max(n, 1)) / 3)
    return round(100 * min(1.0, effect) * TYPE_WEIGHT.get(kind, 0.6) * sig * (0.5 + 0.5 * size) * quality_factor * (0.6 + 0.4 * coverage), 1)


def extract(fr: Frame, *, max_items: int = 15, focus: list[str] | None = None, date_col: str | None = None, quality: dict | None = None, today: dt.date | None = None) -> dict:
    if fr.nrows < 8:
        raise ValidationError("insight extraction needs at least 8 rows")
    q = quality or Q.assess_quality(fr, today=today)
    qf = max(0.4, q["overall_score"] / 100)
    ins: list[dict] = []

    def add(kind, cols, headline, detail, evidence, effect, n, p=None, action=None, caveat=None, coverage=1.0, extra_id=""):
        if focus and not set(cols) & set(focus):
            return
        ins.append({"id": _id(kind, cols, extra_id), "type": kind, "headline": headline, "detail": detail, "columns": cols, "evidence": evidence, "importance": _importance(kind, effect, n, p, qf, coverage),
                    "confidence": _confidence(n, p, effect), "action_hint": action, "caveat": caveat, "n": n, "p": p})
    # ---- quality
    if q["overall_score"] < 85:
        hi = [f for f in q["findings"] if f["severity"] == "high"][:3]
        add("quality", [], f"Data quality scores {q['overall_score']:.0f}/100 (grade {q['grade']}); results below should be read with care", "; ".join(f"{f['column'] or 'dataset'}: {f['rule']}" for f in hi) or q["summary"],
            {"overall_score": q["overall_score"], "dimensions": q["dimensions"], "high_findings": len([f for f in q["findings"] if f["severity"] == "high"])}, (100 - q["overall_score"]) / 60, fr.nrows,
            action="fix the highest-severity findings at source before relying on small differences", extra_id="overall")
    mis = Q.missing_analysis(fr)
    for c in mis["columns"][:3]:
        if c["pct"] >= 20:
            add("missing", [c["column"]], f"{c['pct']:.0f}% of {c['column']} is missing", mis["mechanism_assessment"], {"missing": c["missing"], "pct": c["pct"], "rows": fr.nrows}, min(1.0, c["pct"] / 60), fr.nrows,
                action="find out why it is blank (optional field? not collected?) before analysing it", caveat="averages of this column describe only the students who have a value")
    # ---- distributions and outliers
    for col in fr.numeric_columns()[:15]:
        x = fr.numeric(col)
        if len(x) < 20:
            continue
        s = D.describe_numeric(x)
        if s.get("skewness") and abs(s["skewness"]) > 1.5 and abs(s["mean"] - s["median"]) > 0.25 * (s["sd"] or 1):
            add("distribution", [col], f"{col} is strongly skewed: the typical value ({s['median']:.4g}) is far from the average ({s['mean']:.4g})", s["shape"], {"mean": s["mean"], "median": s["median"], "skewness": s["skewness"], "n": s["count"]},
                min(1.0, abs(s["skewness"]) / 4), s["count"], action="report medians and use rank-based tests for this measure")
        o = Q.detect_outliers(fr, [col], methods=["iqr", "mad"])["columns"][0]
        k = o.get("methods", {}).get("mad", {}).get("count", 0)
        if k and k / len(x) <= 0.1:
            add("outliers", [col], f"{k} unusual value(s) in {col} (robust z > 3.5)", f"examples: {o['methods']['mad']['values'][:4]}", {"count": k, "rows": o["methods"]["mad"]["rows"][:10], "n": len(x), "extreme_values": o.get("extreme_values", [])[:5]},
                min(1.0, 0.3 + k / max(1, len(x)) * 5), len(x), action="check these rows against source records before analysis")
    # ---- patterns (associations, effects, concentration, clusters, calendar)
    pat = P.recognise_patterns(fr, limit=60)
    for p in pat["patterns"]:
        t, cols, ev = p["type"], p["columns"], p["evidence"]
        if t == "correlation" and abs(ev["r"]) >= 0.4:
            add("association", cols, f"{cols[0]} and {cols[1]} are {'positively' if ev['r'] > 0 else 'negatively'} related (r = {ev['r']:.2f})", p["description"], {"r": ev["r"], "n": ev["n"], "p": ev["p"]}, abs(ev["r"]), ev["n"], ev["p"],
                action="check whether a third factor drives both before acting", caveat="correlation is not causation")
        elif t == "category_effect":
            add("group_difference", cols, f"{cols[1]} differs by {cols[0]} ({100 * ev['eta2']:.0f}% of its variation is between groups)", p["description"], {"eta2": ev["eta2"], "group_means": ev["group_means"], "n": ev["n"]}, min(1.0, ev["eta2"] * 3), ev["n"], 0.001 if ev["eta2"] > 0.1 else 0.03,
                action=f"look at why {cols[0]} groups differ before comparing them", caveat="observational difference, not proof of cause")
        elif t == "association":
            add("association", cols, f"{cols[0]} and {cols[1]} are associated (Cramer's V = {ev['cramers_v']:.2f})", p["description"], {k: ev[k] for k in ("cramers_v", "chi2", "p", "n")}, ev["cramers_v"], ev["n"], ev["p"])
        elif t == "concentration":
            add("concentration", cols, f"The top 20% of rows hold {100 * ev['top20_share']:.0f}% of {cols[0]}", p["description"], {"top20_share": ev["top20_share"], "gini": ev["gini"]}, ev["top20_share"], fr.nrows, None,
                action="prioritise the few accounts/units that carry most of the value")
        elif t == "cluster":
            add("cluster", cols, f"The data falls into {ev['k']} fairly distinct groups", p["description"], {"k": ev["k"], "silhouette": p["strength"]}, p["strength"], fr.nrows)
        elif t == "calendar":
            add("calendar", cols, f"{cols[1]} follows a {ev['effect']} pattern", p["description"], {"eta2": ev["eta2"], "means": ev["means"]}, min(1.0, ev["eta2"] * 4), fr.nrows, 0.01)
        elif t == "dependency" and ev.get("exact"):
            add("dependency", cols, f"{cols[1]} is fully determined by {cols[0]}", p["description"], {"determinant_levels": ev["determinant_levels"]}, 0.3, fr.nrows, action="you can drop one of the two columns or use it to validate the other")
        elif t == "derived":
            add("derived", cols, p["description"], p["description"], ev, 0.4, ev.get("rows_checked", fr.nrows), action="treat the derived column as a check on the inputs")
    # ---- trends
    dcols = [date_col] if date_col else fr.date_columns()[:1]
    for dc in dcols:
        for col in fr.numeric_columns()[:6]:
            try:
                tr = T.analyse_trend(fr, date_col=dc, value_col=col, period="month", how="sum" if col.lower().find("rate") < 0 and "mean" not in col.lower() else "mean")
            except ValidationError:
                continue
            mk = tr["mann_kendall"]
            if mk["p"] < 0.05:
                ch = tr["overall_change"]
                add("trend", [dc, col], f"{col} is {'rising' if mk['S'] > 0 else 'falling'} over time" + (f" ({ch['pct']:+.0f}% from first to last month)" if ch.get("pct") is not None else ""), tr["conclusion"],
                    {"tau": mk["tau"], "p": mk["p"], "overall_change": ch, "n_points": tr["n_points"]}, min(1.0, abs(mk["tau"])), tr["n_points"] * 10, mk["p"], action="check whether the pattern is seasonal or driven by one-off events", caveat="monthly totals depend on how many rows each month contains")
    # ---- rank, merge duplicates
    ins.sort(key=lambda i: -i["importance"])
    seen, out = set(), []
    for i in ins:
        key = (i["type"], tuple(sorted(i["columns"])))
        if key in seen:
            continue
        seen.add(key)
        out.append(i)
    out = out[:max_items]
    return {"insights": out, "total_considered": len(ins), "data_quality_score": q["overall_score"], "rows": fr.nrows,
            "method": "findings from the quality, missing-data, outlier, pattern, group-comparison and trend analyses are ranked by effect size x certainty x coverage, discounted by data quality; headlines are rule-written from the statistics"}
