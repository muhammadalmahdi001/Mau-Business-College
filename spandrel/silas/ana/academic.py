"""ANA021 Academic Performance Analysis.

Works on long-format results (one row per student x unit/assessment) with a column mapping, so it fits whatever the registrar exports: ``student``, ``score`` and optionally ``unit``, ``term``,
``cohort`` / ``programme`` / ``campus`` / ``gender``, ``credits``, ``attendance``, ``assessment`` (CAT / exam), ``lecturer``.  Grading follows a configurable scheme (default: A >= 70, B 60-69,
C 50-59, D 40-49, E < 40, pass mark 40; grade points 4-3-2-1-0).  Outputs are descriptive and inferential statistics computed from the data: grade distribution, pass rate with Wilson
interval, unit difficulty and discrimination (item-rest correlation), student weighted means / GPA / classification, risk flags with the reason for each flag, term-to-term progress,
cohort and gender comparisons with effect sizes, attendance-score relationship, assessment reliability (Cronbach alpha) and unit/lecturer outliers.  Group differences are never presented as causes.
"""
from __future__ import annotations

import math
from collections import Counter, defaultdict

from ..errors import ValidationError
from . import compare as cmp
from . import numeric as nm
from .frame import Frame, safe_float

DEFAULT_SCHEME = {"bands": [[70, "A", 4.0], [60, "B", 3.0], [50, "C", 2.0], [40, "D", 1.0]], "fail_grade": "E", "fail_points": 0.0, "pass_mark": 40.0,
                  "classification": [[70, "First Class"], [60, "Second Class Upper"], [50, "Second Class Lower"], [40, "Pass"]], "classification_fail": "Fail", "at_risk_mean": 45.0, "max_score": 100.0}


def scheme_from(cfg: dict | None) -> dict:
    s = {**DEFAULT_SCHEME, **(cfg or {})}
    bands = sorted([list(b) for b in s["bands"]], key=lambda b: -b[0])
    if not bands or any(len(b) != 3 for b in bands):
        raise ValidationError("each grade band needs [minimum score, letter, grade points]")
    s["bands"] = bands
    s["classification"] = sorted([list(c) for c in s["classification"]], key=lambda c: -c[0])
    return s


def grade_of(score: float, sc: dict) -> tuple[str, float]:
    for lo, letter, pts in sc["bands"]:
        if score >= lo:
            return letter, pts
    return sc["fail_grade"], sc["fail_points"]


def classify(mean: float, sc: dict) -> str:
    for lo, label in sc["classification"]:
        if mean >= lo:
            return label
    return sc["classification_fail"]


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, c - h), min(1.0, c + h)


def _map(fr: Frame, m: dict) -> dict:
    out = {}
    for key in ("student", "score", "unit", "term", "cohort", "programme", "campus", "gender", "credits", "attendance", "assessment", "lecturer"):
        if m.get(key):
            if not fr.has(m[key]):
                raise ValidationError(f"mapped column '{m[key]}' (for {key}) is not in the dataset", detail={"columns": fr.names[:60]})
            out[key] = fr.names[fr.index(m[key])]
    for req in ("student", "score"):
        if req not in out:
            raise ValidationError(f"mapping needs '{req}'")
    if fr.dtype(out["score"]) not in ("int", "float"):
        raise ValidationError(f"score column '{out['score']}' must be numeric")
    return out


def analyse(fr: Frame, mapping: dict, *, scheme: dict | None = None, term_order: list | None = None) -> dict:
    sc = scheme_from(scheme)
    cm = _map(fr, mapping)
    recs = []
    sI = fr.index(cm["score"])
    mx = sc["max_score"]
    invalid = 0
    for i in range(fr.nrows):
        v = safe_float(fr.cols[sI][i])
        stu = fr.col(cm["student"])[i]
        if v is None or stu is None:
            continue
        if v < 0 or v > mx:
            invalid += 1
            continue
        r = {"student": stu, "score": v, "row": i + 2}
        for k in ("unit", "term", "cohort", "programme", "campus", "gender", "assessment", "lecturer"):
            r[k] = fr.col(cm[k])[i] if k in cm else None
        r["credits"] = safe_float(fr.col(cm["credits"])[i]) if "credits" in cm else None
        r["attendance"] = safe_float(fr.col(cm["attendance"])[i]) if "attendance" in cm else None
        recs.append(r)
    if len(recs) < 5:
        raise ValidationError("need at least 5 valid result rows")
    scores = [r["score"] for r in recs]
    grades = Counter(grade_of(r["score"], sc)[0] for r in recs)
    letters = [b[1] for b in sc["bands"]] + [sc["fail_grade"]]
    passed = sum(1 for s in scores if s >= sc["pass_mark"])
    lo, hi = wilson(passed, len(scores))
    d = {"scheme": {"bands": sc["bands"], "pass_mark": sc["pass_mark"], "max_score": mx}, "rows_used": len(recs), "rows_invalid_score": invalid, "students": len({r["student"] for r in recs}),
         "overall": {"mean": nm.mean(scores), "median": nm.median(scores), "sd": nm.stdev(scores) if len(scores) > 1 else None, "min": min(scores), "max": max(scores), "pass_rate": passed / len(scores), "pass_rate_ci95": [lo, hi],
                     "distinction_rate": sum(1 for s in scores if s >= sc["bands"][0][0]) / len(scores)},
         "grade_distribution": [{"grade": g, "count": grades.get(g, 0), "pct": round(100 * grades.get(g, 0) / len(recs), 2)} for g in letters]}
    d["histogram"] = nm.histogram(scores, 10)
    # ---- units
    if "unit" in cm:
        by_u = defaultdict(list)
        for r in recs:
            by_u[r["unit"]].append(r)
        # student mean excluding the unit (for item-rest discrimination)
        stu_all = defaultdict(list)
        for r in recs:
            stu_all[r["student"]].append(r["score"])
        units = []
        for u, rs in by_u.items():
            xs = [r["score"] for r in rs]
            p = sum(1 for x in xs if x >= sc["pass_mark"]) / len(xs)
            rest = []
            keep = []
            for r in rs:
                others = list(stu_all[r["student"]])
                others.remove(r["score"])
                if others:
                    rest.append(nm.mean(others)); keep.append(r["score"])
            disc = nm.pearson_r(keep, rest) if len(keep) >= 8 else None
            units.append({"unit": u, "n": len(xs), "mean": nm.mean(xs), "median": nm.median(xs), "sd": nm.stdev(xs) if len(xs) > 1 else None, "pass_rate": p, "fail_count": sum(1 for x in xs if x < sc["pass_mark"]),
                          "discrimination": disc, "difficulty_label": "very hard" if p < 0.5 else "hard" if p < 0.7 else "moderate" if p < 0.9 else "easy"})
        units.sort(key=lambda u: u["pass_rate"])
        d["units"] = units
        if len(units) >= 4:
            ms = [u["mean"] for u in units]
            mu, sd_ = nm.mean(ms), nm.stdev(ms)
            d["unit_outliers"] = [{"unit": u["unit"], "mean": u["mean"], "z": (u["mean"] - mu) / sd_, "reading": "much lower than other units - check difficulty, marking or teaching" if u["mean"] < mu else "much higher than other units - check assessment rigour"}
                                  for u in units if sd_ and abs((u["mean"] - mu) / sd_) >= 2 and u["n"] >= 5]
        weak = [u for u in units if u["discrimination"] is not None and u["discrimination"] < 0.1 and u["n"] >= 15]
        if weak:
            d["weak_discrimination"] = [{"unit": u["unit"], "r": u["discrimination"], "reading": "results barely track overall student ability; the assessment may be unreliable or off-syllabus"} for u in weak]
    # ---- students
    stu = defaultdict(list)
    for r in recs:
        stu[r["student"]].append(r)
    students = []
    for s, rs in stu.items():
        w = [(r["score"], r["credits"] or 1.0) for r in rs]
        wm = sum(a * b for a, b in w) / sum(b for _, b in w)
        pts = sum(grade_of(r["score"], sc)[1] * (r["credits"] or 1.0) for r in rs) / sum((r["credits"] or 1.0) for r in rs)
        fails = [r for r in rs if r["score"] < sc["pass_mark"]]
        students.append({"student": s, "units": len(rs), "weighted_mean": wm, "gpa": pts, "classification": classify(wm, sc), "failed_units": len(fails), "failed_unit_names": [r["unit"] for r in fails if r["unit"] is not None][:10]})
    d["classification_distribution"] = dict(Counter(s["classification"] for s in students))
    d["gpa"] = {"mean": nm.mean([s["gpa"] for s in students]), "median": nm.median([s["gpa"] for s in students])}
    students.sort(key=lambda s: s["weighted_mean"])
    d["students_summary"] = {"lowest": students[:10], "highest": students[-10:][::-1]}
    # ---- risk
    risk = []
    trend = _term_trends(recs, term_order) if "term" in cm else {}
    for s in students:
        reasons = []
        if s["weighted_mean"] < sc["at_risk_mean"]:
            reasons.append(f"weighted mean {s['weighted_mean']:.1f} is below {sc['at_risk_mean']:g}")
        if s["failed_units"] >= 2:
            reasons.append(f"failed {s['failed_units']} units")
        tr = trend.get(s["student"])
        if tr and tr["change"] is not None and tr["change"] <= -8:
            reasons.append(f"mean fell {abs(tr['change']):.1f} points from {tr['from']} to {tr['to']}")
        att = [r["attendance"] for r in stu[s["student"]] if r["attendance"] is not None]
        if att and nm.mean(att) < 60:
            reasons.append(f"attendance {nm.mean(att):.0f}%")
        if reasons:
            risk.append({"student": s["student"], "weighted_mean": s["weighted_mean"], "reasons": reasons, "level": "high" if len(reasons) >= 2 else "watch"})
    risk.sort(key=lambda r: (r["level"] != "high", r["weighted_mean"]))
    d["at_risk"] = {"count": len(risk), "high": sum(1 for r in risk if r["level"] == "high"), "students": risk[:100], "note": "flags are prompts for a conversation with the student, not a judgement"}
    if trend:
        ch = [t["change"] for t in trend.values() if t["change"] is not None]
        if ch:
            d["progress"] = {"students_compared": len(ch), "mean_change": nm.mean(ch), "improved": sum(1 for c in ch if c >= 5), "declined": sum(1 for c in ch if c <= -5), "stable": sum(1 for c in ch if -5 < c < 5)}
    # ---- group comparisons
    groups = {}
    for key in ("programme", "campus", "cohort", "gender", "assessment", "lecturer"):
        if key in cm:
            try:
                vals = Frame.from_raw_columns(["g", "score"], [[r[key] for r in recs], [r["score"] for r in recs]])
                c = cmp.compare_groups(vals, "score", "g")
                groups[key] = {"groups": [{k: g[k] for k in ("group", "n", "mean", "sd", "median")} for g in c["groups"]], "test": c["test"]["name"], "p": c["test"]["p"], "significant": c["significant"],
                               "effect_size": c.get("effect_size") or {"eta2": c["test"].get("eta2"), "epsilon2": c["test"].get("epsilon2")}, "conclusion": c["conclusion"]}
                if key == "gender":
                    groups[key]["caution"] = "a gender difference in marks is an observation, not an explanation; look at programme mix, attendance and assessment type before drawing conclusions"
            except ValidationError:
                continue
    d["group_comparisons"] = groups
    # ---- attendance and components
    if "attendance" in cm:
        pairs = [(r["attendance"], r["score"]) for r in recs if r["attendance"] is not None]
        if len(pairs) >= 10:
            x, y = [p[0] for p in pairs], [p[1] for p in pairs]
            r = nm.pearson_r(x, y)
            fit = nm.ols_simple(x, y)
            if r is not None and fit:
                d["attendance"] = {"n": len(pairs), "r": r, "p": nm.correlation_p(r, len(pairs)), "points_per_10pct_attendance": 10 * fit["slope"], "r2": fit["r2"],
                                   "reading": f"each extra 10 percentage points of attendance goes with {10 * fit['slope']:+.1f} marks on average (association, not proof of cause)"}
    if "assessment" in cm:
        d["components"] = _components(recs, cm)
    d["headline"] = _headline(d)
    return d


def _term_trends(recs, order) -> dict:
    terms = sorted({r["term"] for r in recs if r["term"] is not None}, key=lambda t: (order.index(t) if order and t in order else 10 ** 6, str(t)))
    if len(terms) < 2:
        return {}
    out = {}
    by = defaultdict(lambda: defaultdict(list))
    for r in recs:
        if r["term"] is not None:
            by[r["student"]][r["term"]].append(r["score"])
    for s, tm in by.items():
        have = [t for t in terms if t in tm]
        if len(have) >= 2:
            a, b = have[0], have[-1]
            out[s] = {"from": a, "to": b, "change": nm.mean(tm[b]) - nm.mean(tm[a])}
    return out


def _components(recs, cm) -> dict:
    by = defaultdict(lambda: defaultdict(list))
    for r in recs:
        if r["assessment"] is not None:
            by[r["student"]][str(r["assessment"])].append(r["score"])
    comps = sorted({c for s in by.values() for c in s})
    if len(comps) < 2:
        return {"note": "only one assessment type present"}
    rows = [[nm.mean(s[c]) for c in comps] for s in by.values() if all(c in s for c in comps)]
    out = {"components": comps, "students_with_all": len(rows)}
    if len(rows) >= 10:
        from ..res.method import cronbach_alpha
        try:
            out["cronbach_alpha"] = cronbach_alpha(rows, labels=comps)
        except ValidationError:
            pass
        corr = {}
        for i, a in enumerate(comps):
            for b in comps[i + 1:]:
                corr[f"{a} vs {b}"] = nm.pearson_r([r[comps.index(a)] for r in rows], [r[comps.index(b)] for r in rows])
        out["correlations"] = corr
    return out


def _headline(d: dict) -> str:
    o = d["overall"]
    t = f"{d['students']} students, {d['rows_used']} results: mean {o['mean']:.1f}, pass rate {100 * o['pass_rate']:.1f}% (95% CI {100 * o['pass_rate_ci95'][0]:.0f}-{100 * o['pass_rate_ci95'][1]:.0f}%)."
    if d.get("units"):
        h = d["units"][0]
        t += f" Hardest unit by pass rate: {h['unit']} ({100 * h['pass_rate']:.0f}%)."
    if d["at_risk"]["count"]:
        t += f" {d['at_risk']['count']} student(s) flagged at risk ({d['at_risk']['high']} high)."
    return t
