"""ANA013 Comparative Analysis.

* ``compare_groups``    - a numeric outcome across two or more groups: descriptives per group, the appropriate test chosen by the data (Welch t, Mann-Whitney, ANOVA / Welch ANOVA, Kruskal-Wallis),
                          effect sizes (Cohen's d, Hedges g, eta squared, epsilon squared), Tukey-style pairwise comparisons (Holm-adjusted) and assumption checks.
* ``compare_proportions`` - a yes/no outcome across groups (z test / chi-square, risk difference, risk ratio, odds ratio with CI).
* ``compare_periods``   - the same measure in two periods (or two filtered subsets) with change, percent change and a test when row-level data exist.
* ``benchmark``         - one entity against the distribution of its peers (percentile rank, z, position).
All p-values are two-sided; the report states which test was used and why.
"""
from __future__ import annotations

import math
from itertools import combinations
from collections import defaultdict

from ..ai.dist import chi2_sf, f_sf, norm_cdf, norm_ppf, t_ppf, t_sf2
from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, safe_float


def welch_t(a: list[float], b: list[float]) -> dict:
    na, nb = len(a), len(b)
    ma, mb, va, vb = nm.mean(a), nm.mean(b), nm.variance(a), nm.variance(b)
    se2 = va / na + vb / nb
    if se2 == 0:
        return {"statistic": 0.0 if ma == mb else float("inf"), "df": na + nb - 2, "p": 1.0 if ma == mb else 0.0, "diff": ma - mb, "ci95": [ma - mb, ma - mb]}
    t = (ma - mb) / math.sqrt(se2)
    df = se2 ** 2 / ((va / na) ** 2 / (na - 1) + (vb / nb) ** 2 / (nb - 1))
    tc = t_ppf(0.975, df)
    se = math.sqrt(se2)
    return {"statistic": t, "df": df, "p": t_sf2(t, df), "diff": ma - mb, "ci95": [ma - mb - tc * se, ma - mb + tc * se]}


def cohens_d(a: list[float], b: list[float]) -> dict:
    na, nb = len(a), len(b)
    sp = math.sqrt(((na - 1) * nm.variance(a) + (nb - 1) * nm.variance(b)) / (na + nb - 2)) if na + nb > 2 else 0
    d = (nm.mean(a) - nm.mean(b)) / sp if sp else 0.0
    g = d * (1 - 3 / (4 * (na + nb) - 9)) if na + nb > 3 else d
    ad = abs(d)
    return {"d": d, "hedges_g": g, "magnitude": "negligible" if ad < 0.2 else "small" if ad < 0.5 else "medium" if ad < 0.8 else "large"}


def mann_whitney(a: list[float], b: list[float]) -> dict:
    na, nb = len(a), len(b)
    r = nm.ranks(a + b)
    ra = sum(r[:na])
    u1 = ra - na * (na + 1) / 2
    u = min(u1, na * nb - u1)
    from collections import Counter
    n = na + nb
    ties = sum(t ** 3 - t for t in Counter(a + b).values())
    sigma = math.sqrt(na * nb / 12 * ((n + 1) - ties / (n * (n - 1)))) if n > 1 else 0
    z = (u1 - na * nb / 2 + (0.5 if u1 < na * nb / 2 else -0.5)) / sigma if sigma else 0.0
    return {"U": u, "z": z, "p": 2 * (1 - norm_cdf(abs(z))), "rank_biserial": 1 - 2 * u / (na * nb), "prob_superiority": u1 / (na * nb)}


def anova(groups: dict, welch: bool = False) -> dict:
    g = {k: v for k, v in groups.items() if len(v) >= 2}
    k = len(g)
    n = sum(len(v) for v in g.values())
    if k < 2:
        raise ValidationError("need at least two groups with two or more values")
    gm = nm.mean([x for v in g.values() for x in v])
    ssb = math.fsum(len(v) * (nm.mean(v) - gm) ** 2 for v in g.values())
    means = {kk: nm.mean(v) for kk, v in g.items()}                           # computed once per group (recomputing per value made this quadratic)
    ssw = math.fsum((x - means[kk]) ** 2 for kk, v in g.items() for x in v)
    df1, df2 = k - 1, n - k
    f = (ssb / df1) / (ssw / df2) if ssw else float("inf")
    out = {"F": f, "df1": df1, "df2": df2, "p": f_sf(f, df1, df2) if ssw else 0.0, "eta2": ssb / (ssb + ssw) if ssb + ssw else 0.0, "omega2": max(0.0, (ssb - df1 * (ssw / df2)) / (ssb + ssw + ssw / df2)) if ssw else None}
    if welch:
        w = {kk: len(v) / nm.variance(v) for kk, v in g.items() if nm.variance(v) > 0}
        if len(w) == k:
            sw = sum(w.values())
            mw = sum(w[kk] * nm.mean(g[kk]) for kk in g) / sw
            a = sum(w[kk] * (nm.mean(g[kk]) - mw) ** 2 for kk in g) / (k - 1)
            lam = sum((1 - w[kk] / sw) ** 2 / (len(g[kk]) - 1) for kk in g)
            fw = a / (1 + 2 * (k - 2) / (k ** 2 - 1) * lam)
            d2 = (k ** 2 - 1) / (3 * lam)
            out.update({"F_welch": fw, "df2_welch": d2, "p_welch": f_sf(fw, k - 1, d2)})
    return out


def kruskal_wallis(groups: dict) -> dict:
    g = {k: v for k, v in groups.items() if len(v) >= 2}
    allv = [x for v in g.values() for x in v]
    n = len(allv)
    r = nm.ranks(allv)
    pos, h = 0, 0.0
    for v in g.values():
        rs = r[pos:pos + len(v)]
        h += sum(rs) ** 2 / len(v)
        pos += len(v)
    h = 12 / (n * (n + 1)) * h - 3 * (n + 1)
    from collections import Counter
    ties = sum(t ** 3 - t for t in Counter(allv).values())
    c = 1 - ties / (n ** 3 - n) if n > 1 else 1
    h = h / c if c else h
    df = len(g) - 1
    return {"H": h, "df": df, "p": chi2_sf(h, df), "epsilon2": h / ((n ** 2 - 1) / (n + 1)) if n > 1 else None}


def levene(groups: dict) -> dict | None:
    g = [v for v in groups.values() if len(v) >= 2]
    if len(g) < 2:
        return None
    meds = [nm.median(v) for v in g]                                          # one median per group (not one per value)
    z = {i: [abs(x - meds[i]) for x in v] for i, v in enumerate(g)}          # Brown-Forsythe variant (median-centred)
    a = anova(z)
    return {"statistic": a["F"], "p": a["p"], "equal_variances_at_5pct": a["p"] >= 0.05}


def _holm(ps: list[float]) -> list[float]:
    m = len(ps)
    order = sorted(range(m), key=lambda i: ps[i])
    adj = [0.0] * m
    prev = 0.0
    for rank, i in enumerate(order):
        prev = max(prev, min(1.0, (m - rank) * ps[i]))
        adj[i] = prev
    return adj


def compare_groups(fr: Frame, value: str, by: str, *, groups: list | None = None, alpha: float = 0.05, paired_ids: str | None = None) -> dict:
    vi, gi = fr.index(value), fr.index(by)
    if fr.dtypes[vi] not in ("int", "float"):
        raise ValidationError(f"'{value}' must be numeric")
    raw = defaultdict(list)
    for g, v in zip(fr.cols[gi], fr.cols[vi]):
        if g is not None and safe_float(v) is not None:
            raw[g].append(float(v))
    if groups:
        want = [type(next(iter(raw), "")) (g) if False else g for g in groups]
        raw = {k: v for k, v in raw.items() if k in want or str(k) in map(str, want)}
    data = {str(k): v for k, v in raw.items()}
    if len(data) < 2:
        raise ValidationError("need at least two groups with data")
    if len(data) > 30:
        raise ValidationError("too many groups to compare (limit 30); filter or merge levels first")
    usable = {k: v for k, v in data.items() if len(v) >= 2}
    skipped = {k: len(v) for k, v in data.items() if len(v) < 2}
    if len(usable) < 2:
        raise ValidationError("fewer than two groups have at least two observations")
    desc = []
    for k, v in sorted(usable.items()):
        s = sorted(v)
        desc.append({"group": k, "n": len(v), "mean": nm.mean(v), "sd": nm.stdev(v), "median": nm.quantile(s, .5), "q1": nm.quantile(s, .25), "q3": nm.quantile(s, .75), "min": s[0], "max": s[-1],
                     "ci95": [nm.mean(v) - t_ppf(.975, len(v) - 1) * nm.stdev(v) / math.sqrt(len(v)), nm.mean(v) + t_ppf(.975, len(v) - 1) * nm.stdev(v) / math.sqrt(len(v))]})
    norm_bad = []
    for k, v in usable.items():
        jb = nm.jarque_bera(v)
        sk = nm.skewness(v)
        if (jb and jb["p"] < 0.05) or (sk is not None and abs(sk) > 1.5 and len(v) >= 8):
            norm_bad.append(k)
    small = [k for k, v in usable.items() if len(v) < 15]
    lev = levene(usable)
    nonparam = bool(norm_bad) and (len(small) > 0 or len(norm_bad) == len(usable))
    res: dict = {"value": value, "by": by, "groups": desc, "skipped_groups_with_fewer_than_2_values": skipped, "assumptions": {"non_normal_groups": norm_bad, "small_groups(<15)": small, "levene_brown_forsythe": lev}}
    names = sorted(usable)
    if len(names) == 2:
        a, b = usable[names[0]], usable[names[1]]
        if nonparam:
            t = mann_whitney(a, b)
            res["test"] = {"name": "Mann-Whitney U", "why": "groups are small and/or clearly non-normal, so ranks are compared instead of means", **t}
        else:
            t = welch_t(a, b)
            res["test"] = {"name": "Welch t-test", "why": "compares two means without assuming equal variances", **t}
        res["effect_size"] = cohens_d(a, b)
        p = res["test"]["p"]
        diff = nm.mean(a) - nm.mean(b)
        res["conclusion"] = (f"{names[0]} and {names[1]} differ significantly (p = {p:.3g}); {names[0]} averages {nm.mean(a):.4g} vs {nm.mean(b):.4g} ({diff:+.4g}, {res['effect_size']['magnitude']} effect, d = {res['effect_size']['d']:.2f})." if p < alpha else
                             f"No significant difference between {names[0]} and {names[1]} (p = {p:.3g}); the observed gap of {diff:+.4g} is compatible with chance (d = {res['effect_size']['d']:.2f}). With n = {len(a)} and {len(b)} the test can only detect large gaps.")
        pairs = []
    else:
        if nonparam:
            t = kruskal_wallis(usable)
            res["test"] = {"name": "Kruskal-Wallis H", "why": "groups are small and/or non-normal", **t}
            p = t["p"]
        else:
            use_welch = bool(lev and not lev["equal_variances_at_5pct"])
            t = anova(usable, welch=use_welch)
            res["test"] = {"name": "Welch ANOVA" if use_welch and "p_welch" in t else "One-way ANOVA", "why": "variances differ across groups" if use_welch else "compares several means; variances look similar", **t}
            p = t.get("p_welch", t["p"]) if use_welch else t["p"]
        pairs = []
        for a_, b_ in combinations(names, 2):
            x, y = usable[a_], usable[b_]
            pt = mann_whitney(x, y) if nonparam else welch_t(x, y)
            pairs.append({"a": a_, "b": b_, "mean_diff": nm.mean(x) - nm.mean(y), "p": pt["p"], "test": "Mann-Whitney" if nonparam else "Welch t", "d": cohens_d(x, y)["d"]})
        adj = _holm([q["p"] for q in pairs])
        for q, ap in zip(pairs, adj):
            q["p_holm"] = ap
            q["significant"] = ap < alpha
        res["pairwise"] = pairs
        hi = max(desc, key=lambda d: d["mean"])
        lo = min(desc, key=lambda d: d["mean"])
        sig = [q for q in pairs if q["significant"]]
        res["conclusion"] = (f"The groups differ significantly overall (p = {p:.3g}). Highest mean: {hi['group']} ({hi['mean']:.4g}); lowest: {lo['group']} ({lo['mean']:.4g}). {len(sig)} of {len(pairs)} pairs differ after Holm adjustment." if p < alpha else
                             f"No significant difference among the {len(names)} groups (p = {p:.3g}); the gap between the highest ({hi['group']}, {hi['mean']:.4g}) and lowest ({lo['group']}, {lo['mean']:.4g}) means is within chance variation.")
    res["alpha"] = alpha
    res["significant"] = p < alpha
    res["caveats"] = ["Group differences in observational data do not show that the grouping variable caused them."] + (["Some groups have fewer than 15 values; treat borderline p-values with caution."] if small else [])
    return res


def compare_proportions(fr: Frame, outcome: str, by: str, *, success=True, alpha: float = 0.05) -> dict:
    oi, gi = fr.index(outcome), fr.index(by)
    counts = defaultdict(lambda: [0, 0])
    for g, o in zip(fr.cols[gi], fr.cols[oi]):
        if g is None or o is None:
            continue
        ok = (o == success) or (isinstance(o, str) and isinstance(success, str) and o.lower() == success.lower()) or (o is True and success in (True, "true", "yes"))
        counts[g][0] += 1 if ok else 0
        counts[g][1] += 1
    if len(counts) < 2:
        raise ValidationError("need at least two groups")
    rows = []
    for g, (s, n) in sorted(counts.items(), key=lambda kv: str(kv[0])):
        p = s / n
        z = norm_ppf(0.975)
        den = 1 + z * z / n
        centre = (p + z * z / (2 * n)) / den
        half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den                  # Wilson interval
        rows.append({"group": str(g), "successes": s, "n": n, "rate": p, "ci95_wilson": [max(0.0, centre - half), min(1.0, centre + half)]})
    res = {"outcome": outcome, "success_value": success, "by": by, "groups": rows}
    tbl = [[r["successes"], r["n"] - r["successes"]] for r in rows]
    n_tot = sum(r["n"] for r in rows)
    col_t = [sum(t[j] for t in tbl) for j in (0, 1)]
    if 0 in col_t:
        res["test"] = {"name": "none", "why": "every observation has the same outcome"}
        return res
    chi = 0.0
    small = False
    for i, r in enumerate(rows):
        for j in (0, 1):
            e = r["n"] * col_t[j] / n_tot
            small |= e < 5
            chi += (tbl[i][j] - e) ** 2 / e
    df = len(rows) - 1
    res["test"] = {"name": "chi-square test of homogeneity", "chi2": chi, "df": df, "p": chi2_sf(chi, df), "cramers_v": math.sqrt(chi / n_tot)}
    if small:
        res["test"]["warning"] = "some expected counts are below 5; the chi-square approximation is unreliable (use Fisher's exact test for 2x2 tables)"
    if len(rows) == 2:
        a, b = rows
        diff = a["rate"] - b["rate"]
        se = math.sqrt(a["rate"] * (1 - a["rate"]) / a["n"] + b["rate"] * (1 - b["rate"]) / b["n"])
        res["risk_difference"] = {"value": diff, "ci95": [diff - 1.96 * se, diff + 1.96 * se]}
        if b["rate"] > 0:
            rr = a["rate"] / b["rate"]
            res["risk_ratio"] = {"value": rr}
        sa, fa, sb, fb = a["successes"], a["n"] - a["successes"], b["successes"], b["n"] - b["successes"]
        if min(sa, fa, sb, fb) > 0:
            orr = (sa * fb) / (fa * sb)
            se_l = math.sqrt(1 / sa + 1 / fa + 1 / sb + 1 / fb)
            res["odds_ratio"] = {"value": orr, "ci95": [math.exp(math.log(orr) - 1.96 * se_l), math.exp(math.log(orr) + 1.96 * se_l)]}
    sig = res["test"]["p"] < alpha
    top = max(rows, key=lambda r: r["rate"])
    low = min(rows, key=lambda r: r["rate"])
    res["conclusion"] = (f"Rates differ significantly across {by} (p = {res['test']['p']:.3g}): highest {top['group']} ({100 * top['rate']:.1f}%), lowest {low['group']} ({100 * low['rate']:.1f}%)." if sig else
                         f"No significant difference in rates across {by} (p = {res['test']['p']:.3g}); {top['group']} {100 * top['rate']:.1f}% vs {low['group']} {100 * low['rate']:.1f}% is within chance.")
    res["significant"] = sig
    return res


def compare_periods(fr: Frame, value: str, date_col: str, period_a: tuple[str, str], period_b: tuple[str, str], *, how: str = "sum") -> dict:
    import datetime as dt
    vi, di = fr.index(value), fr.index(date_col)

    def parse(s):
        return dt.date.fromisoformat(s)
    (a0, a1), (b0, b1) = ([parse(x) for x in period_a], [parse(x) for x in period_b])
    if a0 > a1 or b0 > b1:
        raise ValidationError("a period's start must not be after its end")

    def values(lo, hi):
        out = []
        for d, v in zip(fr.cols[di], fr.cols[vi]):
            if d is None or safe_float(v) is None:
                continue
            dd = d.date() if isinstance(d, dt.datetime) else d
            if lo <= dd <= hi:
                out.append(float(v))
        return out
    xa, xb = values(a0, a1), values(b0, b1)
    if not xa or not xb:
        raise ValidationError("one of the periods has no data", detail={"rows_a": len(xa), "rows_b": len(xb)})
    from . import timeseries as ts
    fa, fb = ts.agg(xa, how), ts.agg(xb, how)
    res = {"measure": value, "aggregation": how, "period_a": {"from": a0.isoformat(), "to": a1.isoformat(), "rows": len(xa), "value": fa}, "period_b": {"from": b0.isoformat(), "to": b1.isoformat(), "rows": len(xb), "value": fb},
           "change": fb - fa, "pct_change": 100 * (fb - fa) / abs(fa) if fa else None, "days_a": (a1 - a0).days + 1, "days_b": (b1 - b0).days + 1}
    if res["days_a"] != res["days_b"] and how in ("sum", "count"):
        res["per_day"] = {"a": fa / res["days_a"], "b": fb / res["days_b"], "pct_change": 100 * ((fb / res["days_b"]) / (fa / res["days_a"]) - 1) if fa else None}
        res["warning"] = "the periods have different lengths; compare the per-day figures"
    if len(xa) >= 3 and len(xb) >= 3:
        res["row_level_test"] = welch_t(xb, xa)
        res["row_level_test"]["name"] = "Welch t-test on the individual rows (period B minus period A)"
    cv = (nm.stdev(xa) / abs(nm.mean(xa))) if len(xa) > 1 and nm.mean(xa) else None
    res["conclusion"] = f"{value} ({how}) was {fa:,.4g} in the first period and {fb:,.4g} in the second: a change of {res['change']:+,.4g}" + (f" ({res['pct_change']:+.1f}%)." if res["pct_change"] is not None else ".")
    return res


def benchmark(fr: Frame, value: str, entity_col: str, entity, *, higher_is_better: bool = True, how: str = "mean") -> dict:
    """Position of one entity (campus, department, class) among its peers on a measure aggregated per entity."""
    vi, ei = fr.index(value), fr.index(entity_col)
    by = defaultdict(list)
    for e, v in zip(fr.cols[ei], fr.cols[vi]):
        if e is not None and safe_float(v) is not None:
            by[e].append(float(v))
    from . import timeseries as ts
    agg_ = {str(k): ts.agg(v, how) for k, v in by.items()}
    key = next((k for k in agg_ if k == str(entity) or k.lower() == str(entity).lower()), None)
    if key is None:
        raise ValidationError(f"'{entity}' not found in {entity_col}", detail={"entities": sorted(agg_)[:50]})
    if len(agg_) < 3:
        raise ValidationError("benchmarking needs at least three entities")
    vals = sorted(agg_.values(), reverse=higher_is_better)
    mine = agg_[key]
    rank = vals.index(mine) + 1
    peers = [v for k, v in agg_.items() if k != key]
    pm, ps = nm.mean(peers), nm.stdev(peers)
    z = (mine - pm) / ps if ps else None
    pct = 100 * sum(1 for v in peers if (v < mine if higher_is_better else v > mine)) / len(peers)
    return {"entity": key, "measure": value, "aggregation": how, "value": mine, "rank": rank, "of": len(agg_), "percentile": pct, "peer_mean": pm, "peer_median": nm.median(peers), "peer_sd": ps, "z_vs_peers": z,
            "gap_to_best": (max if higher_is_better else min)(agg_.values()) - mine, "table": [{"entity": k, "value": v, "n": len(by[next(o for o in by if str(o) == k)])} for k, v in sorted(agg_.items(), key=lambda kv: -kv[1] if higher_is_better else kv[1])][:100],
            "reading": f"{key} ranks {rank} of {len(agg_)} on {value} ({how}); it is {'above' if mine > pm else 'below' if mine < pm else 'at'} the peer average of {pm:.4g}" + (f" ({z:+.2f} SD)." if z is not None else ".")}
