"""ANA022 Institutional Performance Analysis.

College-level measures built from the records the registry and finance office hold:

* ``scorecard``   - KPIs against targets with RAG status (green >= target, amber within the tolerance, red beyond), attainment percentage and a weighted composite index.
* ``retention``   - cohort retention matrix from a student-by-term roll (who enrolled in which term, who is still present later), first-to-second-term retention, attrition by term and the list of students lost.
* ``enrolment``   - head-count by term and group, growth, new vs returning students, concentration and seasonality of intakes.
* ``capacity``    - utilisation of classrooms, labs or programme places (enrolled vs capacity) with over/under-utilisation flags.
* ``portfolio``   - programme-level comparison on several metrics with standardised scores, a quadrant classification and Pareto concentration.
Every figure is computed from the dataset; thresholds are parameters echoed in the result.
"""
from __future__ import annotations

import math
from collections import Counter, defaultdict

from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, safe_float

AGGS = ("sum", "mean", "median", "min", "max", "count", "distinct", "rate")


def kpi_value(fr: Frame, spec: dict) -> float | None:
    """Computes one KPI from a dataset.  spec: {column, agg, where: [{column, op, value}], numerator/denominator for ratios}."""
    rows = list(range(fr.nrows))
    for w in spec.get("where") or []:
        ci = fr.index(w["column"])
        op, val = w.get("op", "="), w["value"]
        rows = [i for i in rows if _cmp(fr.cols[ci][i], op, val)]
    agg = spec.get("agg", "sum")
    if agg not in AGGS:
        raise ValidationError(f"agg must be one of {AGGS}")
    if agg == "count":
        return float(len(rows))
    col = spec.get("column")
    if not col:
        raise ValidationError("a KPI needs a column")
    ci = fr.index(col)
    vals = [fr.cols[ci][i] for i in rows if fr.cols[ci][i] is not None]
    if agg == "distinct":
        return float(len(set(vals)))
    if agg == "rate":
        if not vals:
            return None
        target = spec.get("success", True)
        return sum(1 for v in vals if v == target or (isinstance(v, str) and str(v).lower() == str(target).lower())) / len(vals)
    nums = [float(v) for v in vals if safe_float(v) is not None]
    if not nums:
        return None
    return {"sum": math.fsum(nums), "mean": nm.mean(nums), "median": nm.median(nums), "min": min(nums), "max": max(nums)}[agg]


def _cmp(v, op, target) -> bool:
    if v is None:
        return op in ("is_null",)
    try:
        if op == "=":
            return v == target or (isinstance(v, str) and isinstance(target, str) and v.lower() == target.lower())
        if op in ("!=", "<>"):
            return not _cmp(v, "=", target)
        if op == "in":
            return v in target or str(v).lower() in [str(t).lower() for t in target]
        if op == "contains":
            return str(target).lower() in str(v).lower()
        return {"<": v < target, ">": v > target, "<=": v <= target, ">=": v >= target}[op]
    except (TypeError, KeyError):
        return False


def rag(value: float | None, target: float | None, direction: str = "higher", tolerance: float = 0.1) -> tuple[str, float | None]:
    if value is None or target is None:
        return "grey", None
    if direction not in ("higher", "lower"):
        raise ValidationError("direction must be higher or lower")
    if direction == "higher":
        att = value / target if target else None
        status = "green" if value >= target else "amber" if target and value >= target * (1 - tolerance) else "red"
    else:
        att = target / value if value else None
        status = "green" if value <= target else "amber" if target and value <= target * (1 + tolerance) else "red"
    return status, att


def scorecard(kpis: list[dict], *, fr: Frame | None = None) -> dict:
    """kpis: each {name, value | (column, agg, where), target, direction, tolerance, weight, unit}.  Values given inline are used as-is."""
    if not kpis:
        raise ValidationError("give at least one KPI")
    rows = []
    wsum, acc = 0.0, 0.0
    for k in kpis:
        name = k.get("name")
        if not name:
            raise ValidationError("every KPI needs a name")
        v = k.get("value")
        if v is None:
            if fr is None:
                raise ValidationError(f"KPI '{name}' has no value and no dataset was given")
            v = kpi_value(fr, k)
        status, att = rag(v, k.get("target"), k.get("direction", "higher"), float(k.get("tolerance", 0.1)))
        w = float(k.get("weight", 1.0))
        if att is not None:
            acc += w * min(att, 1.2)
            wsum += w
        rows.append({"name": name, "value": v, "target": k.get("target"), "unit": k.get("unit"), "direction": k.get("direction", "higher"), "status": status, "attainment_pct": None if att is None else 100 * att, "weight": w, "gap": None if v is None or k.get("target") is None else v - k["target"]})
    cnt = Counter(r["status"] for r in rows)
    comp = 100 * acc / wsum if wsum else None
    worst = sorted([r for r in rows if r["status"] == "red"], key=lambda r: (r["attainment_pct"] or 0))[:3]
    return {"kpis": rows, "counts": dict(cnt), "composite_index": comp, "composite_note": "weighted mean attainment, each KPI capped at 120% so one over-achiever cannot hide a failing area",
            "headline": f"{cnt.get('green', 0)} of {len(rows)} KPIs are on target, {cnt.get('amber', 0)} are close and {cnt.get('red', 0)} are off target" + (f". Furthest behind: {', '.join(r['name'] for r in worst)}." if worst else "."),
            "rule": "green = target met; amber = within the KPI's tolerance of the target; red = beyond it; grey = no target or no data"}


def _order_terms(terms, order):
    return sorted(terms, key=lambda t: (order.index(t) if order and t in order else 10 ** 6, str(t)))


def retention(fr: Frame, *, student: str, term: str, term_order: list | None = None, group: str | None = None, completed_flag: str | None = None) -> dict:
    si, ti = fr.index(student), fr.index(term)
    gi = fr.index(group) if group else None
    present = defaultdict(set)
    grp = {}
    for i in range(fr.nrows):
        s, t = fr.cols[si][i], fr.cols[ti][i]
        if s is None or t is None:
            continue
        present[s].add(t)
        if gi is not None and fr.cols[gi][i] is not None:
            grp.setdefault(s, fr.cols[gi][i])
    terms = _order_terms({t for ts in present.values() for t in ts}, term_order)
    if len(terms) < 2:
        raise ValidationError("retention needs at least two terms")
    pos = {t: k for k, t in enumerate(terms)}
    cohorts: dict = defaultdict(list)
    for s, ts in present.items():
        cohorts[min(ts, key=lambda t: pos[t])].append(s)
    matrix = []
    for c in terms:
        members = cohorts.get(c, [])
        if not members:
            continue
        row = {"cohort": c, "size": len(members), "retained": []}
        for t in terms:
            if pos[t] < pos[c]:
                row["retained"].append(None)
            else:
                row["retained"].append(round(100 * sum(1 for s in members if t in present[s]) / len(members), 1))
        matrix.append(row)
    # students who left: present in a term and never again, and not in the final term
    last = terms[-1]
    lost = []
    for s, ts in present.items():
        lt = max(ts, key=lambda t: pos[t])
        if lt != last:
            lost.append({"student": s, "last_term": lt, "group": grp.get(s)})
    attrition = []
    for k, t in enumerate(terms[:-1]):
        here = [s for s, ts in present.items() if t in ts]
        gone = [s for s in here if not any(pos[x] > k for x in present[s])]
        attrition.append({"term": t, "enrolled": len(here), "left_after": len(gone), "attrition_pct": 100 * len(gone) / len(here) if here else None})
    first = [r for r in matrix if r["cohort"] != last and len(r["retained"]) > pos[r["cohort"]] + 1]
    f2 = [r["retained"][pos[r["cohort"]] + 1] for r in first if r["retained"][pos[r["cohort"]] + 1] is not None]
    out = {"terms": terms, "matrix": matrix, "attrition_by_term": attrition, "students": len(present), "students_lost": len(lost), "lost_sample": lost[:50],
           "first_to_next_term_retention_pct": nm.mean(f2) if f2 else None,
           "note": "a student absent from the last term is counted as lost only if they appear in an earlier term; students who graduated should be excluded by filtering the roll first"}
    if completed_flag:
        ci = fr.index(completed_flag)
        done = {fr.cols[si][i] for i in range(fr.nrows) if fr.cols[ci][i] in (True, "yes", "Yes", "Y", 1)}
        out["lost_excluding_completers"] = sum(1 for l in lost if l["student"] not in done)
    if gi is not None:
        by = defaultdict(lambda: [0, 0])
        for s in present:
            g = grp.get(s)
            by[g][0] += 1
            by[g][1] += any(l["student"] == s for l in lost)
        out["lost_by_group"] = sorted([{"group": g, "students": n, "lost": l, "lost_pct": 100 * l / n} for g, (n, l) in by.items()], key=lambda x: -x["lost_pct"])
    worst = max(attrition, key=lambda a: a["attrition_pct"] or 0)
    out["headline"] = f"{len(lost)} of {len(present)} students ({100 * len(lost) / len(present):.1f}%) left before the last term; the heaviest loss is after {worst['term']} ({worst['attrition_pct']:.1f}% of those enrolled)."
    return out


def enrolment(fr: Frame, *, student: str, term: str, group: str | None = None, term_order: list | None = None) -> dict:
    si, ti = fr.index(student), fr.index(term)
    gi = fr.index(group) if group else None
    by_term = defaultdict(set)
    by_tg = defaultdict(lambda: defaultdict(set))
    for i in range(fr.nrows):
        s, t = fr.cols[si][i], fr.cols[ti][i]
        if s is None or t is None:
            continue
        by_term[t].add(s)
        if gi is not None and fr.cols[gi][i] is not None:
            by_tg[t][fr.cols[gi][i]].add(s)
    terms = _order_terms(by_term, term_order)
    seen: set = set()
    rows = []
    prev = None
    for t in terms:
        cur = by_term[t]
        new = cur - seen
        rows.append({"term": t, "headcount": len(cur), "new": len(new), "returning": len(cur & seen), "change": None if prev is None else len(cur) - prev, "growth_pct": None if not prev else 100 * (len(cur) - prev) / prev})
        seen |= cur
        prev = len(cur)
    out = {"terms": rows, "total_distinct_students": len(seen)}
    if gi is not None:
        gs = sorted({g for t in by_tg.values() for g in t}, key=str)
        out["by_group"] = [{"term": t, **{str(g): len(by_tg[t].get(g, ())) for g in gs}} for t in terms]
        last = by_tg[terms[-1]]
        tot = sum(len(v) for v in last.values())
        out["latest_share"] = [{"group": str(g), "headcount": len(v), "pct": 100 * len(v) / tot} for g, v in sorted(last.items(), key=lambda kv: -len(kv[1]))] if tot else []
        if out["latest_share"]:
            k = len(out["latest_share"])
            hhi = sum((x["pct"] / 100) ** 2 for x in out["latest_share"])
            norm = (hhi - 1 / k) / (1 - 1 / k) if k > 1 else 1.0               # 0 = perfectly even across the groups present, 1 = a single group
            out["concentration_hhi"], out["concentration_normalised"] = hhi, norm
            out["concentration_reading"] = "one group dominates enrolment" if norm > 0.5 else "moderately concentrated" if norm > 0.2 else "well spread across groups"
    heads = [r["headcount"] for r in rows]
    if len(heads) >= 3:
        mk = nm.ols_simple([float(i) for i in range(len(heads))], [float(h) for h in heads])
        out["trend_students_per_term"] = mk["slope"] if mk else None
    out["headline"] = f"headcount moved from {heads[0]} to {heads[-1]} across {len(heads)} terms ({100 * (heads[-1] - heads[0]) / heads[0]:+.1f}%); the latest intake brought {rows[-1]['new']} new students." if heads and heads[0] else ""
    return out


def capacity(fr: Frame, *, unit: str, enrolled: str, capacity_col: str, low: float = 0.5, high: float = 1.0) -> dict:
    ui, ei, ci = fr.index(unit), fr.index(enrolled), fr.index(capacity_col)
    rows = []
    for i in range(fr.nrows):
        u, e, c = fr.cols[ui][i], safe_float(fr.cols[ei][i]), safe_float(fr.cols[ci][i])
        if u is None or e is None or not c:
            continue
        rows.append({"unit": u, "enrolled": e, "capacity": c, "utilisation_pct": 100 * e / c, "status": "over capacity" if e / c > high else "under-used" if e / c < low else "healthy", "spare_places": c - e})
    if not rows:
        raise ValidationError("no rows with an enrolled count and a positive capacity")
    te, tc = sum(r["enrolled"] for r in rows), sum(r["capacity"] for r in rows)
    return {"units": sorted(rows, key=lambda r: -r["utilisation_pct"]), "overall_utilisation_pct": 100 * te / tc, "over_capacity": [r["unit"] for r in rows if r["status"] == "over capacity"], "under_used": [r["unit"] for r in rows if r["status"] == "under-used"],
            "spare_places_total": sum(max(0, r["spare_places"]) for r in rows), "shortfall_total": sum(max(0, -r["spare_places"]) for r in rows), "thresholds": {"under_used_below": low, "over_capacity_above": high},
            "reading": f"overall {100 * te / tc:.0f}% of {tc:,.0f} places are filled; {sum(1 for r in rows if r['status'] == 'over capacity')} unit(s) are over capacity while {sum(1 for r in rows if r['status'] == 'under-used')} are under-used - moving load between them is cheaper than adding space."}


def portfolio(fr: Frame, *, programme: str, metrics: list[dict], size_metric: str | None = None) -> dict:
    """Compares programmes on several metrics.  metrics: [{column, agg, name, direction, weight}] computed per programme; scores are standardised (z) and weighted into an index."""
    pi = fr.index(programme)
    groups = fr.group_indices([fr.names[pi]])
    table, cols = [], []
    for key, idx in groups.items():
        row = {"programme": key[0]}
        for m in metrics:
            sub = fr.take(idx)
            row[m.get("name") or f"{m['column']}_{m.get('agg', 'mean')}"] = kpi_value(sub, {**m})
        row["rows"] = len(idx)
        table.append(row)
    names = [m.get("name") or f"{m['column']}_{m.get('agg', 'mean')}" for m in metrics]
    if len(table) < 3:
        raise ValidationError("need at least three programmes to compare")
    z = {}
    for m, n in zip(metrics, names):
        vals = [r[n] for r in table if r[n] is not None]
        mu, sd = nm.mean(vals), nm.stdev(vals) if len(vals) > 1 else 0
        z[n] = {r["programme"]: (None if r[n] is None or not sd else (r[n] - mu) / sd * (1 if m.get("direction", "higher") == "higher" else -1)) for r in table}
    for r in table:
        ws = [(z[n][r["programme"]], float(m.get("weight", 1))) for m, n in zip(metrics, names) if z[n][r["programme"]] is not None]
        r["index"] = sum(a * b for a, b in ws) / sum(b for _, b in ws) if ws else None
    table.sort(key=lambda r: -(r["index"] if r["index"] is not None else -99))
    out = {"programmes": table, "metrics": names, "method": "each metric standardised across programmes (z-score, sign flipped for lower-is-better) and weight-averaged"}
    if size_metric and size_metric in names and len(names) >= 2:
        other = next(n for n in names if n != size_metric)
        sv = nm.median([r[size_metric] for r in table if r[size_metric] is not None])
        ov = nm.median([r[other] for r in table if r[other] is not None])
        out["quadrants"] = [{"programme": r["programme"], "quadrant": ("large & strong" if r[size_metric] >= sv and r[other] >= ov else "large & weak" if r[size_metric] >= sv else "small & strong" if r[other] >= ov else "small & weak")}
                            for r in table if r[size_metric] is not None and r[other] is not None]
        out["quadrant_axes"] = {"size": size_metric, "performance": other}
    if size_metric and size_metric in names:
        tot = sum(r[size_metric] or 0 for r in table)
        run, k = 0.0, 0
        for r in sorted(table, key=lambda r: -(r[size_metric] or 0)):
            run += r[size_metric] or 0
            k += 1
            if run >= 0.8 * tot:
                break
        out["pareto"] = {"programmes_for_80pct": k, "of": len(table), "reading": f"{k} of {len(table)} programmes account for 80% of {size_metric}"}
    return out
