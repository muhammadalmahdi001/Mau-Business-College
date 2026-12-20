"""ANA011 Data Pattern Recognition.

Finds structure a reviewer would otherwise have to hunt for: strong correlations, associations between categorical columns, numeric-by-category effects (eta squared), exact and
approximate functional dependencies, derived columns (``C = A + B``, ``C = A * k``, ``C = A - B``), bimodality, concentration (Pareto 80/20), calendar effects (weekday/month), natural
clusters (k-means with silhouette-chosen k) and constant or monotonic columns.  Each pattern has a type, the columns involved, a strength in [0, 1] and the evidence; the list is sorted by strength
so the most notable come first.  Patterns are leads for investigation, not causal claims.
"""
from __future__ import annotations

import datetime as dt
import math
from collections import Counter, defaultdict
from itertools import combinations

from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, safe_float

MAX_PAIR_COLS = 40


def _anova_p(groups: dict) -> float | None:
    from .compare import anova
    try:
        return anova({k: v for k, v in groups.items() if len(v) >= 2})["p"]
    except ValidationError:
        return None


def _pat(kind: str, cols: list[str], strength: float, text: str, **evidence) -> dict:
    return {"type": kind, "columns": cols, "strength": round(max(0.0, min(1.0, strength)), 4), "description": text, "evidence": evidence}


def correlated_pairs(fr: Frame, min_abs: float = 0.5) -> list[dict]:
    cols = fr.numeric_columns()[:MAX_PAIR_COLS]
    out = []
    for a, b in combinations(cols, 2):
        x, y = fr.numeric_pairs(a, b)
        if len(x) < 8:
            continue
        r = nm.pearson_r(x, y)
        if r is None or abs(r) < min_abs:
            continue
        rs = nm.spearman_r(x, y)
        p = nm.correlation_p(r, len(x))
        if p > 0.01:
            continue
        nonlin = rs is not None and abs(rs) - abs(r) > 0.15
        out.append(_pat("correlation", [a, b], abs(r), f"{a} and {b} move {'together' if r > 0 else 'in opposite directions'} (r = {r:.2f}, n = {len(x)}, p = {p:.2g})" + ("; the monotonic (Spearman) link is stronger than the linear one, so the relationship is curved" if nonlin else ""),
                       r=r, spearman=rs, n=len(x), p=p, direction="positive" if r > 0 else "negative"))
    return out


def categorical_associations(fr: Frame, min_v: float = 0.3) -> list[dict]:
    cols = [c for c in fr.categorical_columns(30) if len({v for v in fr.col(c) if v is not None}) >= 2][:MAX_PAIR_COLS]
    out = []
    for a, b in combinations(cols, 2):
        cv = nm.cramers_v(fr.col(a), fr.col(b))
        if cv and cv["cramers_v"] >= min_v and cv["p"] < 0.01:
            out.append(_pat("association", [a, b], cv["cramers_v"], f"{a} and {b} are associated (Cramer's V = {cv['cramers_v']:.2f}, chi-square p = {cv['p']:.2g}, n = {cv['n']})", **cv))
    return out


def numeric_by_category(fr: Frame, min_eta: float = 0.14) -> list[dict]:
    out = []
    cats = [c for c in fr.categorical_columns(25) if len({v for v in fr.col(c) if v is not None}) >= 2]
    for c in cats[:MAX_PAIR_COLS]:
        ci = fr.index(c)
        for n in fr.numeric_columns()[:MAX_PAIR_COLS]:
            ni = fr.index(n)
            groups = defaultdict(list)
            for g, v in zip(fr.cols[ci], fr.cols[ni]):
                if g is not None and safe_float(v) is not None:
                    groups[g].append(float(v))
            e = nm.eta_squared(groups)
            if e and e["eta2"] >= min_eta and (_anova_p(groups) or 1) < 0.001:
                means = {str(k): nm.mean(v) for k, v in groups.items() if len(v) >= 2}
                hi, lo = max(means, key=means.get), min(means, key=means.get)
                out.append(_pat("category_effect", [c, n], e["eta2"], f"{n} differs by {c}: {c}='{hi}' has the highest mean ({means[hi]:.4g}) and '{lo}' the lowest ({means[lo]:.4g}); {100 * e['eta2']:.0f}% of the variation in {n} lies between groups",
                                eta2=e["eta2"], group_means=dict(sorted(means.items(), key=lambda kv: -kv[1])[:12]), groups=e["groups"], n=e["n"]))
    return out


def functional_dependencies(fr: Frame, tolerance: float = 0.02) -> list[dict]:
    """Detects A -> B where each value of A maps to one value of B (exactly, or in at least 1-tolerance of rows)."""
    n = fr.nrows
    out = []
    cols = [c for c, d in zip(fr.names, fr.dtypes) if d in ("category", "int", "bool")][:MAX_PAIR_COLS]      # identifiers and free text trivially determine each other
    for a in cols:
        ca = fr.col(a)
        da = len({v for v in ca if v is not None})
        if da < 2 or da > 0.9 * n:
            continue                                                   # a unique key trivially determines everything
        for b in cols:
            if a == b:
                continue
            cb = fr.col(b)
            db = len({v for v in cb if v is not None})
            if db < 2 or db >= da * 1.0 and db > 0.9 * n:
                continue
            m: dict = defaultdict(Counter)
            for x, y in zip(ca, cb):
                if x is not None and y is not None:
                    m[x][y] += 1
            tot = sum(sum(c.values()) for c in m.values())
            agree = sum(max(c.values()) for c in m.values())
            if tot < 10:
                continue
            frac = agree / tot
            if frac >= 1 - tolerance and da < db * 1.0 + 1e9 and len(m) < tot * 0.8:
                viol = {k: dict(c) for k, c in m.items() if len(c) > 1}
                out.append(_pat("dependency", [a, b], frac, f"each {a} has a single {b}" + ("" if frac == 1 else f" in {100 * frac:.1f}% of rows (exceptions: {len(viol)} {a} value(s) map to several {b})"),
                                exact=frac == 1, violations=dict(list(viol.items())[:5]), determinant_levels=len(m)))
    return out


def derived_columns(fr: Frame, tol: float = 1e-6) -> list[dict]:
    """Columns that are an exact (or near-exact) function of two others: sum, difference, product, ratio; or a constant multiple/offset of one."""
    cols = fr.numeric_columns()[:25]
    data = {c: fr.col(c) for c in cols}
    out = []

    def close(a, b):
        return abs(a - b) <= tol * max(1.0, abs(a), abs(b)) + 1e-9

    for c in cols:
        for a, b in combinations([k for k in cols if k != c], 2):
            for op, fn in (("+", lambda x, y: x + y), ("-", lambda x, y: x - y), ("*", lambda x, y: x * y)):
                ok = tot = 0
                for vc, va, vb in zip(data[c], data[a], data[b]):
                    if vc is None or va is None or vb is None:
                        continue
                    tot += 1
                    ok += close(float(vc), fn(float(va), float(vb)))
                if tot >= 8 and ok / tot >= 0.98:
                    out.append(_pat("derived", [c, a, b], ok / tot, f"{c} = {a} {op} {b} in {100 * ok / tot:.1f}% of {tot} rows" + ("" if ok == tot else f" ({tot - ok} row(s) break the rule)"), formula=f"{c} = {a} {op} {b}", rows_checked=tot,
                                    exceptions=[i + 2 for i, (vc, va, vb) in enumerate(zip(data[c], data[a], data[b])) if None not in (vc, va, vb) and not close(float(vc), fn(float(va), float(vb)))][:10]))
        for a in [k for k in cols if k != c]:
            x, y = fr.numeric_pairs(a, c)
            if len(x) < 8 or len({round(v, 9) for v in x}) < 3:
                continue
            fit = nm.ols_simple(x, y)
            if fit and fit["r2"] is not None and fit["r2"] > 1 - 1e-9 and abs(fit["slope"]) > 1e-12:
                k = fit["slope"]
                out.append(_pat("derived", [c, a], 1.0, f"{c} = {k:.6g} x {a}" + (f" {fit['intercept']:+.6g}" if abs(fit["intercept"]) > 1e-9 else "") + " exactly (the columns carry the same information)", formula=f"{c} = {k:.8g}*{a} + {fit['intercept']:.8g}", rows_checked=len(x)))
    seen, uniq = set(), []
    for p in out:                                                       # keep one direction of linear relations
        key = (p["evidence"]["formula"] if len(p["columns"]) == 2 else p["description"])
        sig = frozenset(p["columns"]) if len(p["columns"]) == 2 else (p["columns"][0], frozenset(p["columns"][1:]), p["description"].split()[3])
        if sig in seen:
            continue
        seen.add(sig)
        uniq.append(p)
    return uniq


def distribution_patterns(fr: Frame) -> list[dict]:
    out = []
    for c in fr.numeric_columns():
        x = fr.numeric(c)
        if len(x) < 20 or len(set(x)) < 5:
            continue
        sk, ku = nm.skewness(x), nm.excess_kurtosis(x)
        n = len(x)
        if sk is not None and ku is not None:
            bc = (sk ** 2 + 1) / (ku + 3 * (n - 1) ** 2 / ((n - 2) * (n - 3)))      # Sarle's bimodality coefficient with sample correction
            if bc > 0.555 and len(set(x)) > 8:
                out.append(_pat("bimodal", [c], min(1.0, (bc - 0.555) / 0.445 + 0.3), f"{c} may have two peaks (bimodality coefficient {bc:.2f} > 0.555): the data may mix two populations", bimodality_coefficient=bc, histogram=nm.histogram(x)))
        if all(v >= 0 for v in x) and sum(x) > 0:
            s = sorted(x, reverse=True)
            k = max(1, int(round(0.2 * n)))
            share = sum(s[:k]) / sum(s)
            if share >= 0.7:
                out.append(_pat("concentration", [c], share, f"the top 20% of rows account for {100 * share:.0f}% of the total {c} (Pareto-style concentration)", top20_share=share, gini=_gini(x)))
        zero = sum(1 for v in x if v == 0) / n
        if zero > 0.4:
            out.append(_pat("zero_inflated", [c], zero, f"{100 * zero:.0f}% of {c} values are exactly zero: summary statistics describe two groups (zero and non-zero) at once", zero_share=zero))
    for c, d in zip(fr.names, fr.dtypes):
        col = fr.col(c)
        pres = [v for v in col if v is not None]
        if len(pres) >= 5 and len(set(pres)) == 1:
            out.append(_pat("constant", [c], 1.0, f"{c} has the same value in every row ({pres[0]!r}) and carries no information", value=pres[0]))
        if d in ("int", "float") and len(pres) >= 8:
            diffs = [b - a for a, b in zip(pres, pres[1:])]
            if all(df > 0 for df in diffs):
                step = Counter(round(df, 9) for df in diffs).most_common(1)[0]
                out.append(_pat("sequence", [c], 1.0, f"{c} increases strictly row by row" + (f" in steps of {step[0]:g}" if step[1] / len(diffs) > 0.9 else "") + " - it looks like an index or running total, not a measurement", common_step=step[0]))
    return out


def _gini(x: list[float]) -> float:
    s = sorted(x)
    n = len(s)
    tot = sum(s)
    if not tot:
        return 0.0
    return sum((2 * (i + 1) - n - 1) * v for i, v in enumerate(s)) / (n * tot)


def calendar_effects(fr: Frame, min_eta: float = 0.06) -> list[dict]:
    out = []
    for dc in fr.date_columns():
        di = fr.index(dc)
        for n in fr.numeric_columns()[:20]:
            ni = fr.index(n)
            for label, key in (("weekday", lambda d: d.weekday()), ("month", lambda d: d.month)):
                groups = defaultdict(list)
                for d, v in zip(fr.cols[di], fr.cols[ni]):
                    if d is not None and safe_float(v) is not None:
                        groups[key(d)].append(float(v))
                e = nm.eta_squared(groups)
                if e and e["n"] >= 40 and e["eta2"] >= min_eta and len([g for g in groups.values() if len(g) >= 3]) >= 3 and (_anova_p(groups) or 1) < 0.001:
                    means = {k: nm.mean(v) for k, v in groups.items() if len(v) >= 2}
                    names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] if label == "weekday" else ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
                    hi = max(means, key=means.get)
                    lo = min(means, key=means.get)
                    out.append(_pat("calendar", [dc, n], e["eta2"], f"{n} varies by {label}: highest on {names[hi - (0 if label == 'weekday' else 1)]} ({means[hi]:.4g}), lowest on {names[lo - (0 if label == 'weekday' else 1)]} ({means[lo]:.4g}); {100 * e['eta2']:.0f}% of the variation is explained by the {label}",
                                    effect=label, eta2=e["eta2"], means={names[k - (0 if label == 'weekday' else 1)]: v for k, v in sorted(means.items())}))
    return out


def find_clusters(fr: Frame, columns: list[str] | None = None, *, k: int | None = None, max_k: int = 6, sample: int = 2000) -> dict:
    """k-means on standardised numeric columns; k chosen by the best silhouette between 2 and max_k unless supplied."""
    cols = columns or fr.numeric_columns()[:12]
    if len(cols) < 2:
        raise ValidationError("clustering needs at least two numeric columns")
    ixs = [fr.index(c) for c in cols]
    rows = [i for i in range(fr.nrows) if all(safe_float(fr.cols[j][i]) is not None for j in ixs)]
    if len(rows) < 20:
        raise ValidationError("clustering needs at least 20 complete rows")
    stats = []
    for j in ixs:
        v = [float(fr.cols[j][i]) for i in rows]
        stats.append((nm.mean(v), nm.stdev(v) or 1.0))
    pts_all = [[(float(fr.cols[j][i]) - stats[q][0]) / stats[q][1] for q, j in enumerate(ixs)] for i in rows]
    step = max(1, len(pts_all) // sample)
    pts = pts_all[::step]
    tried = {}
    cand = [k] if k else list(range(2, min(max_k, len(pts) // 5) + 1))
    best = None
    for kk in cand:
        res = nm.kmeans(pts, kk)
        sil = nm.silhouette(pts, res["labels"])
        tried[kk] = {"inertia": res["inertia"], "silhouette": sil}
        if best is None or (sil == sil and sil > best[1]):
            best = (kk, sil, res)
    kk, sil, res = best
    final = nm.refine_centroids(pts_all, res["centroids"]) if step > 1 else res       # fit on a sample, then extend to every row with a few cheap passes
    labels = final["labels"]
    sizes = Counter(labels)
    clusters = []
    for c in range(kk):
        members = [i for i, l in enumerate(labels) if l == c]
        prof = {}
        for q, name in enumerate(cols):
            raw = [float(fr.cols[ixs[q]][rows[i]]) for i in members]
            prof[name] = {"mean": nm.mean(raw), "z": (nm.mean(raw) - stats[q][0]) / stats[q][1]}
        top = sorted(prof.items(), key=lambda kv: -abs(kv[1]["z"]))[:3]
        clusters.append({"cluster": c + 1, "size": len(members), "share_pct": round(100 * len(members) / len(rows), 1), "profile": prof,
                         "label": "; ".join(f"{'high' if v['z'] > 0 else 'low'} {n}" for n, v in top if abs(v["z"]) >= 0.5) or "close to average on every column", "example_rows": [rows[i] + 2 for i in members[:5]]})
    quality = "strong" if sil > 0.7 else "reasonable" if sil > 0.5 else "weak" if sil > 0.25 else "no real cluster structure"
    return {"columns": cols, "k": kk, "silhouette": sil, "structure": quality, "tried": tried, "clusters": clusters, "rows_used": len(rows), "standardised": True,
            "note": "A low silhouette means the groups overlap heavily; do not present the clusters as natural segments." if sil < 0.35 else "Clusters are descriptive segments, not proven categories."}


def recognise_patterns(fr: Frame, *, include: list[str] | None = None, limit: int = 40) -> dict:
    if fr.nrows < 8:
        raise ValidationError("pattern recognition needs at least 8 rows")
    parts = {"correlation": correlated_pairs, "association": categorical_associations, "category_effect": numeric_by_category, "dependency": functional_dependencies,
             "derived": derived_columns, "distribution": distribution_patterns, "calendar": calendar_effects}
    want = include or list(parts)
    bad = [w for w in want if w not in parts and w != "cluster"]
    if bad:
        raise ValidationError(f"unknown pattern family {bad}", detail={"families": list(parts) + ["cluster"]})
    found: list[dict] = []
    for name in want:
        if name in parts:
            found += parts[name](fr)
    cl = None
    if "cluster" in want or include is None:
        try:
            cl = find_clusters(fr)
            if cl["silhouette"] == cl["silhouette"] and cl["silhouette"] > 0.5:
                found.append(_pat("cluster", cl["columns"], cl["silhouette"], f"the rows fall into {cl['k']} fairly distinct groups (silhouette {cl['silhouette']:.2f}): " + "; ".join(f"cluster {c['cluster']} ({c['share_pct']}%): {c['label']}" for c in cl["clusters"]), k=cl["k"]))
        except ValidationError:
            cl = None
    found.sort(key=lambda p: -p["strength"])
    counts = Counter(p["type"] for p in found)
    return {"patterns": found[:limit], "total_found": len(found), "by_type": dict(counts), "clusters": cl,
            "caveat": "Patterns are statistical leads. With many columns some will appear by chance; confirm important ones with a planned test (see statistical analysis) before acting."}
