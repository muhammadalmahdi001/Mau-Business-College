"""ANA006 Statistical Analysis Integration.

The ANA service does not re-implement inference: it applies the RES statistics engine (``silas.res.stats``, pure Python, cross-validated against SciPy) to dataset columns - picking the
columns, cleaning pairs, choosing the test (``choose_test``) and wrapping the result in the dataset's context (column names, sample sizes, missing rows dropped, units).  Linear regression
with several predictors, one-sample and paired t-tests, ANOVA, chi-square, correlations and Mann-Whitney are exposed; assumptions are surfaced with the result and the call is recorded for
reproducibility (ANA030).
"""
from __future__ import annotations

from collections import defaultdict

from ..errors import ValidationError
from ..res import stats as rs
from .frame import Frame, safe_float

TESTS = ("t_test", "paired_t", "one_sample_t", "mann_whitney", "anova", "chi_square", "pearson", "spearman", "regression", "normality", "auto")


def _groups(fr: Frame, value: str, by: str) -> dict:
    vi, gi = fr.index(value), fr.index(by)
    if fr.dtypes[vi] not in ("int", "float"):
        raise ValidationError(f"'{value}' must be numeric")
    out = defaultdict(list)
    for g, v in zip(fr.cols[gi], fr.cols[vi]):
        if g is not None and safe_float(v) is not None:
            out[str(g)].append(float(v))
    return dict(out)


def run_test(fr: Frame, test: str, p: dict) -> dict:
    """Runs one inferential test.  ``p`` carries the column names and options for the chosen test."""
    if test not in TESTS:
        raise ValidationError(f"unknown test '{test}'", detail={"tests": list(TESTS)})
    alpha = float(p.get("alpha", 0.05))
    if not 0 < alpha < 0.5:
        raise ValidationError("alpha must be between 0 and 0.5")
    info: dict = {"test": test, "alpha": alpha, "dataset_rows": fr.nrows}
    if test == "auto":
        return auto_test(fr, p)
    if test in ("t_test", "mann_whitney"):
        g = _groups(fr, p["value"], p["by"])
        levels = p.get("groups") or sorted(g)
        if len(levels) != 2:
            raise ValidationError(f"{test} needs exactly two groups; '{p['by']}' has {len(g)} ({sorted(g)[:8]}) - pass groups=[a, b] or use anova")
        a, b = g.get(str(levels[0])), g.get(str(levels[1]))
        if not a or not b:
            raise ValidationError("one of the groups has no numeric values")
        res = rs.t_test(a, b, equal_var=bool(p.get("equal_var", False)), alpha=alpha) if test == "t_test" else rs.mann_whitney(a, b, alpha=alpha)
        info.update({"groups": {str(levels[0]): len(a), str(levels[1]): len(b)}, "value": p["value"], "by": p["by"]})
    elif test == "paired_t":
        x, y = fr.numeric_pairs(p["a"], p["b"])
        res = rs.t_test(x, y, paired=True, alpha=alpha)
        info.update({"pairs_used": len(x), "pairs_dropped": fr.nrows - len(x), "a": p["a"], "b": p["b"]})
    elif test == "one_sample_t":
        x = fr.numeric(p["value"])
        if "mu" not in p:
            raise ValidationError("one_sample_t needs mu (the value to compare the mean with)")
        res = rs.t_test(x, mu=float(p["mu"]), alpha=alpha)
        info.update({"value": p["value"], "mu": float(p["mu"]), "n": len(x)})
    elif test == "anova":
        g = _groups(fr, p["value"], p["by"])
        g = {k: v for k, v in g.items() if len(v) >= 2}
        if len(g) < 3:
            raise ValidationError("ANOVA needs at least three groups with two or more values each (use a t-test for two groups)")
        res = rs.anova_oneway(g, alpha=alpha)
        info.update({"groups": {k: len(v) for k, v in g.items()}, "value": p["value"], "by": p["by"]})
    elif test == "chi_square":
        a, b = fr.index(p["a"]), fr.index(p["b"])
        pairs = [(x, y) for x, y in zip(fr.cols[a], fr.cols[b]) if x is not None and y is not None]
        ra, rb = sorted({x for x, _ in pairs}, key=str), sorted({y for _, y in pairs}, key=str)
        if len(ra) < 2 or len(rb) < 2:
            raise ValidationError("chi-square needs at least two levels in each column")
        if len(ra) > 30 or len(rb) > 30:
            raise ValidationError("chi-square is limited to 30 levels per column; merge sparse levels")
        table = [[sum(1 for x, y in pairs if x == i and y == j) for j in rb] for i in ra]
        res = rs.chi_square(table, alpha=alpha)
        info.update({"rows": [str(x) for x in ra], "cols": [str(x) for x in rb], "table": table, "n": len(pairs), "a": p["a"], "b": p["b"]})
    elif test in ("pearson", "spearman"):
        x, y = fr.numeric_pairs(p["x"], p["y"])
        res = (rs.pearson if test == "pearson" else rs.spearman)(x, y, alpha=alpha)
        info.update({"pairs_used": len(x), "pairs_dropped": fr.nrows - len(x), "x": p["x"], "y": p["y"]})
    elif test == "regression":
        preds = p.get("predictors") or []
        if not preds:
            raise ValidationError("regression needs predictors (a list of numeric columns)")
        cols = [fr.index(c) for c in preds] + [fr.index(p["y"])]
        for c in cols:
            if fr.dtypes[c] not in ("int", "float", "bool"):
                raise ValidationError(f"column '{fr.names[c]}' must be numeric (or yes/no) for regression")
        keep = [i for i in range(fr.nrows) if all(safe_float(fr.cols[c][i]) is not None or isinstance(fr.cols[c][i], bool) for c in cols)]
        if len(keep) < len(preds) + 5:
            raise ValidationError(f"only {len(keep)} complete rows for {len(preds)} predictor(s); need at least {len(preds) + 5}")
        data = {fr.names[c]: [float(fr.cols[c][i]) for i in keep] for c in cols[:-1]}
        res = rs.regression(data, [float(fr.cols[cols[-1]][i]) for i in keep], alpha=alpha)
        info.update({"y": p["y"], "predictors": preds, "rows_used": len(keep), "rows_dropped": fr.nrows - len(keep)})
        if len(preds) > 1:
            info["multicollinearity_note"] = "check predictor correlations (ANA011/ANA006 correlation matrix); highly correlated predictors make individual coefficients unstable"
    else:                                              # normality
        x = fr.numeric(p["value"])
        res = rs.descriptives(x)
        res["normality"] = _normality(x, alpha)
        info.update({"value": p["value"], "n": len(x)})
    return {**info, "result": res}


def _normality(x, alpha):
    from . import numeric as nm
    jb = nm.jarque_bera(x)
    return {"test": "Jarque-Bera", **(jb or {"note": "needs at least 8 values"}), "normal": bool(jb and jb["p"] >= alpha)}


def auto_test(fr: Frame, p: dict) -> dict:
    """Chooses the test from the column types using the RES test selector and runs it."""
    outcome, pred = p.get("outcome"), p.get("predictor")
    if not outcome:
        raise ValidationError("auto needs outcome (and optionally predictor)")
    oi = fr.index(outcome)
    odt = fr.dtypes[oi]
    if pred is None:
        if odt in ("int", "float"):
            return run_test(fr, "normality", {"value": outcome, **{k: p[k] for k in ("alpha",) if k in p}})
        raise ValidationError("choose a predictor column to test against")
    pi = fr.index(pred)
    pdt = fr.dtypes[pi]
    alpha = {"alpha": p.get("alpha", 0.05)}
    if odt in ("int", "float") and pdt in ("int", "float"):
        x, y = fr.numeric_pairs(pred, outcome)
        from . import numeric as nm
        normal = bool((nm.jarque_bera(x) or {"p": 0})["p"] >= 0.05 and (nm.jarque_bera(y) or {"p": 0})["p"] >= 0.05)
        choice = "pearson" if normal else "spearman"
        return {"selected": choice, "why": "both variables are numeric; " + ("both look normal, so Pearson r is appropriate" if normal else "at least one is non-normal or small, so Spearman rank correlation is safer"), **run_test(fr, choice, {"x": pred, "y": outcome, **alpha})}
    if odt in ("int", "float") and pdt in ("category", "bool", "text", "id"):
        g = _groups(fr, outcome, pred)
        g = {k: v for k, v in g.items() if len(v) >= 2}
        from . import numeric as nm
        small = any(len(v) < 15 for v in g.values())
        nonnormal = any((nm.jarque_bera(v) or {"p": 1})["p"] < 0.05 for v in g.values())
        if len(g) == 2:
            choice = "mann_whitney" if small and nonnormal else "t_test"
            return {"selected": choice, "why": "numeric outcome and two groups; " + ("small, non-normal groups -> rank test" if choice == "mann_whitney" else "Welch t-test"), **run_test(fr, choice, {"value": outcome, "by": pred, **alpha})}
        if len(g) >= 3:
            return {"selected": "anova", "why": "numeric outcome across three or more groups -> one-way ANOVA (use compare_groups for Kruskal-Wallis and post-hoc pairs)", **run_test(fr, "anova", {"value": outcome, "by": pred, **alpha})}
    if odt in ("category", "bool", "text", "id") and pdt in ("category", "bool", "text", "id"):
        return {"selected": "chi_square", "why": "both columns are categorical -> chi-square test of independence", **run_test(fr, "chi_square", {"a": pred, "b": outcome, **alpha})}
    raise ValidationError(f"no standard test for outcome '{outcome}' ({odt}) against '{pred}' ({pdt}); use a numeric outcome with a categorical or numeric predictor")


def sample_size(method: str, **kw) -> dict:
    """Required sample size via the RES method module (cochran, yamane, krejcie_morgan, two_means, two_proportions, correlation, regression)."""
    from ..res import method as rm
    return rm.sample_size(method, **kw)
