"""RES014 Research Data Interpretation: statistical tests in pure Python (no SciPy needed) with APA-style reporting and deterministic interpretation.

Tests: descriptives, one-sample / independent (Welch or pooled) / paired t-tests, Mann-Whitney U, one-way ANOVA, chi-square (independence and goodness of fit), Pearson and Spearman
correlation, simple and multiple linear regression, Jarque-Bera normality.  Every result carries effect sizes, confidence intervals, assumption warnings and a plain-language reading
that is generated from the numbers by rules.  An optional model explanation is accepted only if every number in it appears in the computed results.
"""
from __future__ import annotations
import math
import re
from collections import Counter

from ..ai.dist import chi2_sf, f_sf, norm_cdf, t_cdf, t_ppf, t_sf2
from ..errors import ValidationError

MAX_N = 100_000


def _nums(x, name="data", min_n=2) -> list[float]:
    if not isinstance(x, (list, tuple)):
        raise ValidationError(f"{name} must be a list of numbers")
    out = []
    for v in x:
        if isinstance(v, bool) or v is None or (isinstance(v, float) and math.isnan(v)):
            continue
        try:
            out.append(float(v))
        except (TypeError, ValueError):
            raise ValidationError(f"{name} contains a non-numeric value: {v!r}")
    if len(out) > MAX_N:
        raise ValidationError(f"{name} is limited to {MAX_N} values")
    if len(out) < min_n:
        raise ValidationError(f"{name} needs at least {min_n} numeric values (got {len(out)})")
    return out


def mean(x): return sum(x) / len(x)
def var(x): m = mean(x); return sum((v - m) ** 2 for v in x) / (len(x) - 1)
def sd(x): return math.sqrt(var(x))


def quantile(x: list[float], q: float) -> float:
    s = sorted(x)
    pos = (len(s) - 1) * q
    lo = int(math.floor(pos))
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


def fmt_p(p: float) -> str:
    return "p < .001" if p < 0.001 else "p = " + f"{p:.3f}".lstrip("0")


def r3(x): return None if x is None else round(float(x), 4)


def descriptives(x, *, ci: float = 0.95) -> dict:
    x = _nums(x)
    n, m, s = len(x), mean(x), sd(x)
    se = s / math.sqrt(n)
    tcrit = t_ppf(1 - (1 - ci) / 2, n - 1)
    m3 = sum((v - m) ** 3 for v in x) / n
    m4 = sum((v - m) ** 4 for v in x) / n
    m2 = sum((v - m) ** 2 for v in x) / n
    skew = m3 / m2 ** 1.5 if m2 else 0.0
    kurt = m4 / m2 ** 2 - 3 if m2 else 0.0
    jb = n / 6 * (skew ** 2 + kurt ** 2 / 4) if n > 7 else None
    mode = Counter(x).most_common(1)[0]
    return {"n": n, "mean": r3(m), "median": r3(quantile(x, .5)), "sd": r3(s), "se": r3(se), "min": min(x), "max": max(x), "q1": r3(quantile(x, .25)), "q3": r3(quantile(x, .75)), "iqr": r3(quantile(x, .75) - quantile(x, .25)),
            f"ci{int(ci * 100)}": [r3(m - tcrit * se), r3(m + tcrit * se)], "skewness": r3(skew), "excess_kurtosis": r3(kurt), "mode": mode[0] if mode[1] > 1 else None,
            "normality": ({"jarque_bera": r3(jb), "p": r3(chi2_sf(jb, 2)), "normal_at_.05": chi2_sf(jb, 2) >= 0.05} if jb is not None else {"note": "too few values for a normality check"})}


def cohen_label(d: float) -> str:
    a = abs(d)
    return "negligible" if a < 0.2 else "small" if a < 0.5 else "medium" if a < 0.8 else "large"


def t_test(x, y=None, *, mu: float = 0.0, paired: bool = False, equal_var: bool = False, alpha: float = 0.05) -> dict:
    x = _nums(x, "x")
    warn = []
    if y is None:
        n = len(x); m, s = mean(x), sd(x); se = s / math.sqrt(n); t = (m - mu) / se if se else float("inf"); df = n - 1
        diff, d, kind = m - mu, (m - mu) / s if s else 0.0, "one-sample"
        ci = [diff - t_ppf(1 - alpha / 2, df) * se, diff + t_ppf(1 - alpha / 2, df) * se]
        groups = {"x": {"n": n, "mean": r3(m), "sd": r3(s)}}
        small = n
    else:
        y = _nums(y, "y")
        if paired:
            if len(x) != len(y):
                raise ValidationError("paired samples need the same number of values")
            dd = [a - b for a, b in zip(x, y)]
            n = len(dd); md, sdd = mean(dd), sd(dd); se = sdd / math.sqrt(n); t = md / se if se else float("inf"); df = n - 1
            diff, d, kind = md, md / sdd if sdd else 0.0, "paired"
            ci = [md - t_ppf(1 - alpha / 2, df) * se, md + t_ppf(1 - alpha / 2, df) * se]
            groups = {"x": {"n": n, "mean": r3(mean(x)), "sd": r3(sd(x))}, "y": {"n": n, "mean": r3(mean(y)), "sd": r3(sd(y))}}
            small = n
        else:
            n1, n2, m1, m2, v1, v2 = len(x), len(y), mean(x), mean(y), var(x), var(y)
            if equal_var:
                sp2 = ((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2); se = math.sqrt(sp2 * (1 / n1 + 1 / n2)); df = n1 + n2 - 2; sp = math.sqrt(sp2)
            else:
                se = math.sqrt(v1 / n1 + v2 / n2)
                df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1)) if se else n1 + n2 - 2
                sp = math.sqrt(((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2))
            diff = m1 - m2
            t = diff / se if se else float("inf")
            d = diff / sp if sp else 0.0
            kind = "independent (pooled)" if equal_var else "independent (Welch)"
            ci = [diff - t_ppf(1 - alpha / 2, df) * se, diff + t_ppf(1 - alpha / 2, df) * se]
            groups = {"x": {"n": n1, "mean": r3(m1), "sd": r3(math.sqrt(v1))}, "y": {"n": n2, "mean": r3(m2), "sd": r3(math.sqrt(v2))}}
            small = min(n1, n2)
            if max(v1, v2) / max(min(v1, v2), 1e-12) > 4 and equal_var:
                warn.append("the group variances differ by more than 4x; use the Welch test (equal_var=false)")
    p = t_sf2(t, df) if math.isfinite(t) else 0.0
    if small < 15:
        warn.append(f"the smallest group has only {small} values; the t-test assumes roughly normal data, so interpret cautiously")
    g = d * (1 - 3 / (4 * df - 1)) if df > 1 else d
    sig = p < alpha
    return {"test": f"{kind} t-test", "t": r3(t), "df": r3(df), "p": r3(p), "mean_difference": r3(diff), "ci95": [r3(ci[0]), r3(ci[1])] if alpha == 0.05 else [r3(c) for c in ci], "cohens_d": r3(d), "hedges_g": r3(g),
            "effect": cohen_label(d), "significant": sig, "alpha": alpha, "groups": groups, "warnings": warn,
            "apa": f"t({df:.0f}) = {t:.2f}, {fmt_p(p)}, d = {d:.2f}" if abs(df - round(df)) < 1e-9 else f"t({df:.2f}) = {t:.2f}, {fmt_p(p)}, d = {d:.2f}",
            "reading": _read_t(kind, groups, diff, p, alpha, d, sig)}


def _read_t(kind, groups, diff, p, alpha, d, sig) -> str:
    if "y" in groups and "paired" not in kind:
        a, b = groups["x"], groups["y"]
        head = f"Group x (M = {a['mean']}, SD = {a['sd']}, n = {a['n']}) and group y (M = {b['mean']}, SD = {b['sd']}, n = {b['n']})"
    elif "y" in groups:
        head = f"Before/after (x M = {groups['x']['mean']}, y M = {groups['y']['mean']})"
    else:
        head = f"The sample mean (M = {groups['x']['mean']}, SD = {groups['x']['sd']}, n = {groups['x']['n']})"
    return head + (f" differ significantly (difference {diff:.2f}, {fmt_p(p)}) with a {cohen_label(d)} effect (d = {d:.2f})." if sig else f" do not differ significantly at the {alpha} level (difference {diff:.2f}, {fmt_p(p)}); the observed effect is {cohen_label(d)} (d = {d:.2f}). This is not evidence of no difference.")


def _ranks(x: list[float]) -> list[float]:
    order = sorted(range(len(x)), key=lambda i: x[i])
    r = [0.0] * len(x)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and x[order[j + 1]] == x[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return r


def mann_whitney(x, y, *, alpha: float = 0.05) -> dict:
    x, y = _nums(x, "x"), _nums(y, "y")
    n1, n2 = len(x), len(y)
    r = _ranks(x + y)
    u1 = sum(r[:n1]) - n1 * (n1 + 1) / 2
    u2 = n1 * n2 - u1
    u = min(u1, u2)
    ties = Counter(x + y)
    tcorr = sum(c ** 3 - c for c in ties.values()) / ((n1 + n2) * (n1 + n2 - 1))
    sigma = math.sqrt(n1 * n2 / 12 * ((n1 + n2 + 1) - tcorr))
    z = (u1 - n1 * n2 / 2 + (0.5 if u1 < n1 * n2 / 2 else -0.5 if u1 > n1 * n2 / 2 else 0)) / sigma if sigma else 0.0
    p = 2 * (1 - norm_cdf(abs(z)))
    rb = 1 - 2 * u1 / (n1 * n2) if False else (2 * u1 / (n1 * n2) - 1)
    warn = ["normal approximation used; with fewer than 8 values per group an exact test is preferable"] if min(n1, n2) < 8 else []
    return {"test": "Mann-Whitney U", "U": r3(u), "U1": r3(u1), "z": r3(z), "p": r3(p), "rank_biserial": r3(rb), "effect": cohen_label(abs(rb) * 1.0 if False else abs(rb)), "significant": p < alpha, "medians": {"x": r3(quantile(x, .5)), "y": r3(quantile(y, .5))},
            "n": {"x": n1, "y": n2}, "warnings": warn, "apa": f"U = {u:.1f}, z = {z:.2f}, {fmt_p(p)}, r_rb = {rb:.2f}",
            "reading": f"The distributions of x (median {quantile(x, .5):.2f}) and y (median {quantile(y, .5):.2f}) " + ("differ significantly" if p < alpha else "do not differ significantly") + f" ({fmt_p(p)})."}


def anova_oneway(groups: dict | list, *, alpha: float = 0.05) -> dict:
    gs = groups if isinstance(groups, dict) else {f"group{i + 1}": g for i, g in enumerate(groups)}
    if len(gs) < 2:
        raise ValidationError("ANOVA needs at least two groups")
    data = {k: _nums(v, k) for k, v in gs.items()}
    k, N = len(data), sum(len(v) for v in data.values())
    grand = sum(sum(v) for v in data.values()) / N
    ssb = sum(len(v) * (mean(v) - grand) ** 2 for v in data.values())
    ssw = sum(sum((x - mean(v)) ** 2 for x in v) for v in data.values())
    dfb, dfw = k - 1, N - k
    if dfw <= 0:
        raise ValidationError("not enough observations for the within-group variance")
    msb, msw = ssb / dfb, ssw / dfw
    f = msb / msw if msw else float("inf")
    p = f_sf(f, dfb, dfw) if math.isfinite(f) else 0.0
    eta2 = ssb / (ssb + ssw) if ssb + ssw else 0.0
    omega2 = max(0.0, (ssb - dfb * msw) / (ssb + ssw + msw)) if ssb + ssw + msw else 0.0
    vs = [var(v) for v in data.values()]
    warn = []
    if max(vs) / max(min(vs), 1e-12) > 4:
        warn.append("group variances differ by more than 4x; the F-test may be unreliable (consider Welch ANOVA or Kruskal-Wallis)")
    if min(len(v) for v in data.values()) < 5:
        warn.append("some groups have fewer than 5 values")
    pairs = []
    m = k * (k - 1) // 2
    names = list(data)
    for i in range(k):
        for j in range(i + 1, k):
            a, b = data[names[i]], data[names[j]]
            se = math.sqrt(msw * (1 / len(a) + 1 / len(b)))
            tt = (mean(a) - mean(b)) / se if se else 0.0
            pr = min(1.0, t_sf2(tt, dfw) * m)
            pairs.append({"a": names[i], "b": names[j], "mean_diff": r3(mean(a) - mean(b)), "t": r3(tt), "p_bonferroni": r3(pr), "significant": pr < alpha})
    eff = "small" if eta2 < 0.06 else "medium" if eta2 < 0.14 else "large"
    return {"test": "one-way ANOVA", "F": r3(f), "df": [dfb, dfw], "p": r3(p), "eta_squared": r3(eta2), "omega_squared": r3(omega2), "effect": eff if eta2 >= 0.01 else "negligible", "significant": p < alpha,
            "groups": {n: {"n": len(v), "mean": r3(mean(v)), "sd": r3(sd(v)) if len(v) > 1 else None} for n, v in data.items()}, "post_hoc": pairs if p < alpha else [], "warnings": warn,
            "apa": f"F({dfb}, {dfw}) = {f:.2f}, {fmt_p(p)}, eta2 = {eta2:.2f}", "reading": ("The group means differ significantly" if p < alpha else "The group means do not differ significantly") + f" ({fmt_p(p)}); group membership explains {eta2 * 100:.1f}% of the variance ({eff} effect)."
            + (" Pairwise differences (Bonferroni): " + "; ".join(f"{x['a']} vs {x['b']}" for x in pairs if x["significant"]) + "." if p < alpha and any(x["significant"] for x in pairs) else "")}


def chi_square(table: list[list[float]] | None = None, *, observed: list[float] | None = None, expected: list[float] | None = None, probs: list[float] | None = None, alpha: float = 0.05) -> dict:
    if table is not None:
        if len(table) < 2 or any(len(r) != len(table[0]) for r in table) or len(table[0]) < 2:
            raise ValidationError("a contingency table needs at least 2 rows and 2 columns of equal length")
        t = [[float(c) for c in r] for r in table]
        if any(c < 0 for r in t for c in r):
            raise ValidationError("counts cannot be negative")
        rs, cs, n = [sum(r) for r in t], [sum(c) for c in zip(*t)], sum(map(sum, t))
        if n == 0 or 0 in rs or 0 in cs:
            raise ValidationError("every row and column needs at least one observation")
        exp = [[rs[i] * cs[j] / n for j in range(len(cs))] for i in range(len(rs))]
        chi = sum((t[i][j] - exp[i][j]) ** 2 / exp[i][j] for i in range(len(rs)) for j in range(len(cs)))
        df = (len(rs) - 1) * (len(cs) - 1)
        yates = None
        if len(rs) == 2 and len(cs) == 2:
            yates = sum((max(0, abs(t[i][j] - exp[i][j]) - 0.5)) ** 2 / exp[i][j] for i in range(2) for j in range(2))
        p = chi2_sf(chi, df)
        v = math.sqrt(chi / (n * min(len(rs) - 1, len(cs) - 1)))
        low = sum(1 for r in exp for c in r if c < 5)
        warn = [f"{low} of {len(rs) * len(cs)} cells have an expected count below 5; the chi-square approximation may be unreliable (consider Fisher's exact test)"] if low else []
        return {"test": "chi-square test of independence", "chi2": r3(chi), "df": df, "p": r3(p), "cramers_v": r3(v), "effect": "small" if v < 0.3 else "medium" if v < 0.5 else "large", "significant": p < alpha, "n": n,
                "expected": [[r3(c) for c in r] for r in exp], "yates_corrected_chi2": r3(yates) if yates is not None else None, "yates_p": r3(chi2_sf(yates, 1)) if yates is not None else None, "warnings": warn,
                "apa": f"chi2({df}, N = {n:.0f}) = {chi:.2f}, {fmt_p(p)}, V = {v:.2f}", "reading": ("The two variables are associated" if p < alpha else "No significant association was found") + f" ({fmt_p(p)}); Cramer's V = {v:.2f}."}
    obs = _nums(observed or [], "observed")
    if any(o < 0 for o in obs):
        raise ValidationError("counts cannot be negative")
    n = sum(obs)
    if expected is not None:
        exp = _nums(expected, "expected")
    else:
        pr = _nums(probs, "probs") if probs else [1 / len(obs)] * len(obs)
        if abs(sum(pr) - 1) > 1e-6:
            raise ValidationError("probabilities must sum to 1")
        exp = [n * q for q in pr]
    if len(exp) != len(obs):
        raise ValidationError("observed and expected need the same length")
    if abs(sum(exp) - n) > 1e-6 * max(1, n):
        raise ValidationError("expected counts must add up to the observed total")
    chi = sum((o - e) ** 2 / e for o, e in zip(obs, exp))
    df = len(obs) - 1
    p = chi2_sf(chi, df)
    return {"test": "chi-square goodness of fit", "chi2": r3(chi), "df": df, "p": r3(p), "significant": p < alpha, "expected": [r3(e) for e in exp], "n": n, "warnings": ["some expected counts are below 5"] if any(e < 5 for e in exp) else [],
            "apa": f"chi2({df}, N = {n:.0f}) = {chi:.2f}, {fmt_p(p)}", "reading": ("The observed distribution differs significantly from the expected one" if p < alpha else "The observed distribution does not differ significantly from the expected one") + f" ({fmt_p(p)})."}


def pearson(x, y, *, alpha: float = 0.05) -> dict:
    x, y = _nums(x, "x", 3), _nums(y, "y", 3)
    if len(x) != len(y):
        raise ValidationError("x and y need the same number of values")
    n, mx, my = len(x), mean(x), mean(y)
    sxx, syy, sxy = sum((a - mx) ** 2 for a in x), sum((b - my) ** 2 for b in y), sum((a - mx) * (b - my) for a, b in zip(x, y))
    if sxx == 0 or syy == 0:
        raise ValidationError("a variable with no variation has no correlation")
    r = max(-1.0, min(1.0, sxy / math.sqrt(sxx * syy)))
    df = n - 2
    t = r * math.sqrt(df / (1 - r * r)) if abs(r) < 1 else float("inf")
    p = t_sf2(t, df) if math.isfinite(t) else 0.0
    ci = None
    if n > 3 and abs(r) < 1:
        z, se = math.atanh(r), 1 / math.sqrt(n - 3)
        zc = 1.959964 if alpha == 0.05 else abs(t_ppf(alpha / 2, 10 ** 6))
        ci = [r3(math.tanh(z - zc * se)), r3(math.tanh(z + zc * se))]
    a = abs(r)
    mag = "negligible" if a < 0.1 else "weak" if a < 0.3 else "moderate" if a < 0.5 else "strong"
    return {"test": "Pearson correlation", "r": r3(r), "r_squared": r3(r * r), "df": df, "t": r3(t), "p": r3(p), "ci95": ci, "effect": mag, "significant": p < alpha, "n": n,
            "warnings": ["small sample: correlations from fewer than 20 pairs are unstable"] if n < 20 else [], "apa": f"r({df}) = {r:.2f}, {fmt_p(p)}",
            "reading": f"There is a {mag} {'positive' if r > 0 else 'negative'} linear relationship (r = {r:.2f}, {fmt_p(p)}); x explains {r * r * 100:.1f}% of the variance in y. Correlation does not show that one causes the other."}


def spearman(x, y, *, alpha: float = 0.05) -> dict:
    x, y = _nums(x, "x", 3), _nums(y, "y", 3)
    if len(x) != len(y):
        raise ValidationError("x and y need the same number of values")
    res = pearson(_ranks(x), _ranks(y), alpha=alpha)
    res.update({"test": "Spearman rank correlation", "rho": res.pop("r")})
    res["apa"] = f"rho({res['df']}) = {res['rho']:.2f}, {fmt_p(res['p'])}"
    res["reading"] = res["reading"].replace("linear relationship", "monotonic relationship").replace("(r =", "(rho =")
    res.pop("r_squared", None); res.pop("ci95", None)
    return res


def _solve(a: list[list[float]], b: list[float]) -> list[float]:
    n = len(a)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for c in range(n):
        piv = max(range(c, n), key=lambda r: abs(m[r][c]))
        if abs(m[piv][c]) < 1e-12:
            raise ValidationError("the predictors are perfectly collinear (or constant); remove a redundant variable")
        m[c], m[piv] = m[piv], m[c]
        for r in range(n):
            if r != c:
                f = m[r][c] / m[c][c]
                m[r] = [x - f * y for x, y in zip(m[r], m[c])]
    return [m[i][n] / m[i][i] for i in range(n)]


def _inverse(a: list[list[float]]) -> list[list[float]]:
    n = len(a)
    cols = [_solve(a, [1.0 if i == j else 0.0 for i in range(n)]) for j in range(n)]
    return [[cols[j][i] for j in range(n)] for i in range(n)]


def regression(predictors: dict[str, list[float]] | list, y, *, alpha: float = 0.05) -> dict:
    preds = predictors if isinstance(predictors, dict) else {"x": predictors}
    y = _nums(y, "y", 3)
    names = list(preds)
    cols = [_nums(preds[k], k, 3) for k in names]
    n, k = len(y), len(cols)
    if any(len(c) != n for c in cols):
        raise ValidationError("every predictor needs the same number of values as y")
    if n <= k + 1:
        raise ValidationError(f"need more observations than predictors + 1 (have {n} observations, {k} predictors)")
    X = [[1.0] + [c[i] for c in cols] for i in range(n)]
    xtx = [[sum(X[r][i] * X[r][j] for r in range(n)) for j in range(k + 1)] for i in range(k + 1)]
    xty = [sum(X[r][i] * y[r] for r in range(n)) for i in range(k + 1)]
    beta = _solve(xtx, xty)
    fitted = [sum(b * v for b, v in zip(beta, row)) for row in X]
    res = [yi - fi for yi, fi in zip(y, fitted)]
    sse, my = sum(e * e for e in res), mean(y)
    sst = sum((v - my) ** 2 for v in y)
    df = n - k - 1
    mse = sse / df
    inv = _inverse(xtx)
    r2 = 1 - sse / sst if sst else 0.0
    adj = 1 - (1 - r2) * (n - 1) / df
    f = ((sst - sse) / k) / mse if mse else float("inf")
    coefs = []
    sds = [sd(c) for c in cols]
    for i, nm in enumerate(["(intercept)"] + names):
        se = math.sqrt(mse * inv[i][i])
        t = beta[i] / se if se else float("inf")
        p = t_sf2(t, df) if math.isfinite(t) else 0.0
        tc = t_ppf(1 - alpha / 2, df)
        coefs.append({"term": nm, "b": r3(beta[i]), "se": r3(se), "t": r3(t), "p": r3(p), "ci95": [r3(beta[i] - tc * se), r3(beta[i] + tc * se)], "beta_std": r3(beta[i] * sds[i - 1] / sd(y)) if i else None, "significant": p < alpha})
    pf = f_sf(f, k, df) if math.isfinite(f) else 0.0
    dw = sum((res[i] - res[i - 1]) ** 2 for i in range(1, n)) / sse if sse else None
    warn = []
    if n < 10 * k:
        warn.append(f"only {n} observations for {k} predictor(s); a common guideline is at least 10-15 per predictor")
    if dw is not None and (dw < 1.0 or dw > 3.0):
        warn.append(f"Durbin-Watson = {dw:.2f} suggests autocorrelated residuals")
    return {"test": "linear regression", "n": n, "r_squared": r3(r2), "adj_r_squared": r3(adj), "F": r3(f), "df": [k, df], "p": r3(pf), "residual_se": r3(math.sqrt(mse)), "durbin_watson": r3(dw), "coefficients": coefs,
            "significant": pf < alpha, "warnings": warn, "apa": f"F({k}, {df}) = {f:.2f}, {fmt_p(pf)}, R2 = {r2:.2f}",
            "reading": f"The model {'is' if pf < alpha else 'is not'} statistically significant ({fmt_p(pf)}) and explains {r2 * 100:.1f}% of the variance in the outcome (adjusted {adj * 100:.1f}%). " +
            " ".join(f"{c['term']}: each unit increase is associated with a {c['b']:+.3f} change in y ({fmt_p(c['p'])})." for c in coefs[1:] if c["significant"]) if True else ""}


TESTS = {"descriptives": lambda b: descriptives(b["x"]), "t_test": lambda b: t_test(b["x"], b.get("y"), mu=b.get("mu", 0), paired=bool(b.get("paired")), equal_var=bool(b.get("equal_var")), alpha=b.get("alpha", 0.05)),
         "mann_whitney": lambda b: mann_whitney(b["x"], b["y"], alpha=b.get("alpha", 0.05)), "anova": lambda b: anova_oneway(b["groups"], alpha=b.get("alpha", 0.05)),
         "chi_square": lambda b: chi_square(b.get("table"), observed=b.get("observed"), expected=b.get("expected"), probs=b.get("probs"), alpha=b.get("alpha", 0.05)),
         "pearson": lambda b: pearson(b["x"], b["y"], alpha=b.get("alpha", 0.05)), "spearman": lambda b: spearman(b["x"], b["y"], alpha=b.get("alpha", 0.05)),
         "regression": lambda b: regression(b["predictors"], b["y"], alpha=b.get("alpha", 0.05))}


def run_test(name: str, body: dict) -> dict:
    if name not in TESTS:
        raise ValidationError("test must be one of " + ", ".join(sorted(TESTS)))
    try:
        return TESTS[name](body)
    except KeyError as e:
        raise ValidationError(f"missing input {e.args[0]!r} for the {name} test")


def choose_test(*, outcome: str, predictors: str = "none", groups: int = 2, paired: bool = False, normal: bool | None = None, n_predictors: int = 1) -> dict:
    """outcome: continuous|ordinal|categorical; predictors: none|categorical|continuous|mixed."""
    if outcome not in ("continuous", "ordinal", "categorical"):
        raise ValidationError("outcome must be continuous, ordinal or categorical")
    if predictors not in ("none", "categorical", "continuous", "mixed"):
        raise ValidationError("predictors must be none, categorical, continuous or mixed")
    alt, why = [], []
    if outcome == "continuous" and predictors == "none":
        rec = "one-sample t-test (against a reference value)"; alt = ["Wilcoxon signed-rank test if not normal"]
    elif outcome == "continuous" and predictors == "categorical":
        if groups == 2:
            rec = "paired t-test" if paired else "Welch independent-samples t-test"
            alt = (["Wilcoxon signed-rank test"] if paired else ["Mann-Whitney U test"]) if normal is False else ["Mann-Whitney U test if the data are not normal"]
            if normal is False:
                rec, alt = alt[0], [rec]
        else:
            rec = "repeated-measures ANOVA" if paired else "one-way ANOVA"
            alt = ["Kruskal-Wallis test (non-normal data)", "Welch ANOVA (unequal variances)"] if not paired else ["Friedman test (non-normal data)"]
            if normal is False and not paired:
                rec, alt = "Kruskal-Wallis test", ["one-way ANOVA"]
    elif outcome == "continuous" and predictors == "continuous":
        rec = "Pearson correlation" if n_predictors == 1 else "multiple linear regression"
        alt = ["Spearman correlation (non-normal or ordinal data)"] if n_predictors == 1 else ["robust regression if outliers"]
        if n_predictors == 1 and normal is False:
            rec, alt = "Spearman correlation", ["Pearson correlation"]
    elif outcome == "continuous":
        rec, alt = "multiple linear regression with dummy-coded categorical predictors (or ANCOVA)", ["two-way ANOVA when all predictors are categorical"]
    elif outcome == "ordinal":
        rec = ("Wilcoxon signed-rank test" if paired else "Mann-Whitney U test") if predictors == "categorical" and groups == 2 else ("Kruskal-Wallis test" if predictors == "categorical" else "Spearman correlation")
        alt = ["ordinal logistic regression for several predictors"]
    else:
        if predictors == "categorical":
            rec, alt = ("McNemar test" if paired and groups == 2 else "chi-square test of independence"), ["Fisher's exact test when expected counts are below 5"]
        elif predictors == "none":
            rec, alt = "chi-square goodness-of-fit test", ["binomial test for two categories"]
        else:
            rec, alt = "logistic regression", ["point-biserial correlation for a single continuous predictor"]
    why.append(f"outcome is {outcome}; predictors are {predictors}" + (f"; {groups} groups" if predictors == "categorical" else "") + ("; paired/repeated measures" if paired else ""))
    return {"recommended": rec, "alternatives": alt, "because": why, "assumptions_to_check": _assumptions(rec)}


def _assumptions(rec: str) -> list[str]:
    r = rec.lower()
    out = []
    if "t-test" in r or "anova" in r:
        out += ["outcome roughly normal within groups (or n >= 30 per group)", "independent observations"]
        if "welch" not in r and "paired" not in r:
            out.append("similar variances across groups")
    if "regression" in r or "pearson" in r:
        out += ["linear relationship", "no extreme outliers", "residuals roughly normal with constant variance"]
    if "chi-square" in r:
        out.append("expected count of at least 5 in most cells; independent observations")
    if any(k in r for k in ("mann-whitney", "kruskal", "wilcoxon", "spearman")):
        out.append("independent observations; similar distribution shapes if comparing medians")
    return out


def numbers_in_result(obj) -> set[float]:
    out: set[float] = set()

    def walk(o):
        if isinstance(o, bool):
            return
        if isinstance(o, (int, float)) and math.isfinite(o):
            out.add(round(float(o), 2)); out.add(round(float(o), 1)); out.add(round(float(o), 3)); out.add(round(abs(float(o)), 2))
            if 0 <= o <= 1:
                out.add(round(o * 100, 1)); out.add(round(o * 100, 0))
        elif isinstance(o, dict):
            for v in o.values():
                walk(v)
        elif isinstance(o, (list, tuple)):
            for v in o:
                walk(v)
        elif isinstance(o, str):
            for m in re.findall(r"-?\d+(?:\.\d+)?", o):
                out.add(round(float(m), 2))
    walk(obj)
    return out


def unsupported_numbers(text: str, result: dict) -> list[float]:
    allowed = numbers_in_result(result)
    bad = []
    for m in re.finditer(r"(?<![\w.])-?\d+(?:\.\d+)?(?![\w])", text):
        v = round(float(m.group(0)), 2)
        if v in allowed or abs(v) in allowed or v in (0.05, 0.01, 0.001, 95.0, 1.0, 2.0) or (v == int(v) and 1900 <= v <= 2100):
            continue
        bad.append(v)
    return sorted(set(bad))
