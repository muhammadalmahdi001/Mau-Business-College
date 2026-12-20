"""Small, dependency-free numerical toolkit shared by the ANA modules (moments, quantiles, ranks, correlation, OLS, k-means, histogram binning).

Every function is deterministic.  Where an algorithm needs randomness (k-means seeding) a fixed seed is used so that analyses are reproducible (ANA030).
"""
from __future__ import annotations

import math
import random
from collections import Counter
from typing import Sequence

from ..ai.dist import chi2_sf, norm_cdf, norm_ppf, t_ppf, t_sf2
from ..errors import ValidationError


def mean(x: Sequence[float]) -> float:
    return math.fsum(x) / len(x)


def variance(x: Sequence[float], ddof: int = 1) -> float:
    n = len(x)
    if n - ddof <= 0:
        return float("nan")
    m = mean(x)
    return math.fsum((v - m) ** 2 for v in x) / (n - ddof)


def stdev(x: Sequence[float], ddof: int = 1) -> float:
    v = variance(x, ddof)
    return math.sqrt(v) if v == v else v


def quantile(sorted_x: Sequence[float], q: float) -> float:
    """Linear-interpolation quantile (NumPy 'linear' / Excel PERCENTILE.INC) on already sorted data."""
    n = len(sorted_x)
    if n == 0:
        raise ValidationError("no data")
    if n == 1:
        return float(sorted_x[0])
    pos = (n - 1) * q
    lo = int(math.floor(pos))
    hi = min(lo + 1, n - 1)
    return float(sorted_x[lo] + (sorted_x[hi] - sorted_x[lo]) * (pos - lo))


def median(x: Sequence[float]) -> float:
    return quantile(sorted(x), 0.5)


def mad(x: Sequence[float]) -> float:
    m = median(x)
    return median([abs(v - m) for v in x])


def skewness(x: Sequence[float]) -> float | None:
    """Adjusted Fisher-Pearson sample skewness (the Excel SKEW / SciPy bias=False definition)."""
    n = len(x)
    if n < 3:
        return None
    s = stdev(x)
    if not s:
        return None
    m = mean(x)
    return n / ((n - 1) * (n - 2)) * math.fsum(((v - m) / s) ** 3 for v in x)


def excess_kurtosis(x: Sequence[float]) -> float | None:
    """Sample excess kurtosis (the Excel KURT / SciPy bias=False definition)."""
    n = len(x)
    if n < 4:
        return None
    s = stdev(x)
    if not s:
        return None
    m = mean(x)
    g = math.fsum(((v - m) / s) ** 4 for v in x)
    return n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * g - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3))


def jarque_bera(x: Sequence[float]) -> dict | None:
    n = len(x)
    if n < 8:
        return None
    m = mean(x)
    m2 = math.fsum((v - m) ** 2 for v in x) / n
    if m2 == 0:
        return None
    s = math.fsum((v - m) ** 3 for v in x) / n / m2 ** 1.5
    k = math.fsum((v - m) ** 4 for v in x) / n / m2 ** 2
    jb = n / 6 * (s ** 2 + (k - 3) ** 2 / 4)
    return {"statistic": jb, "p": chi2_sf(jb, 2), "skew": s, "kurtosis": k - 3}


def ranks(x: Sequence[float]) -> list[float]:
    order = sorted(range(len(x)), key=lambda i: x[i])
    r = [0.0] * len(x)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and x[order[j + 1]] == x[order[i]]:
            j += 1
        avg = (i + j) / 2 + 1
        for k in range(i, j + 1):
            r[order[k]] = avg
        i = j + 1
    return r


def pearson_r(x: Sequence[float], y: Sequence[float]) -> float | None:
    n = len(x)
    if n < 3 or n != len(y):
        return None
    mx, my = mean(x), mean(y)
    sxx = math.fsum((a - mx) ** 2 for a in x)
    syy = math.fsum((b - my) ** 2 for b in y)
    if sxx == 0 or syy == 0:
        return None
    return math.fsum((a - mx) * (b - my) for a, b in zip(x, y)) / math.sqrt(sxx * syy)


def spearman_r(x: Sequence[float], y: Sequence[float]) -> float | None:
    return pearson_r(ranks(x), ranks(y))


def correlation_p(r: float, n: int) -> float:
    if n < 3 or abs(r) >= 1:
        return 0.0 if abs(r) >= 1 else 1.0
    t = r * math.sqrt((n - 2) / (1 - r * r))
    return t_sf2(t, n - 2)


def fisher_ci(r: float, n: int, conf: float = 0.95) -> tuple[float, float] | None:
    if n < 4 or abs(r) >= 1:
        return None
    z = math.atanh(r)
    se = 1 / math.sqrt(n - 3)
    zc = norm_ppf(1 - (1 - conf) / 2)
    return math.tanh(z - zc * se), math.tanh(z + zc * se)


def ols_simple(x: Sequence[float], y: Sequence[float]) -> dict | None:
    """Simple linear regression y = a + b x with standard errors, R^2 and the slope's p-value."""
    n = len(x)
    if n < 3:
        return None
    mx, my = mean(x), mean(y)
    sxx = math.fsum((a - mx) ** 2 for a in x)
    if sxx == 0:
        return None
    sxy = math.fsum((a - mx) * (b - my) for a, b in zip(x, y))
    b = sxy / sxx
    a = my - b * mx
    resid = [yy - (a + b * xx) for xx, yy in zip(x, y)]
    sse = math.fsum(r * r for r in resid)
    sst = math.fsum((yy - my) ** 2 for yy in y)
    df = n - 2
    s2 = sse / df
    se_b = math.sqrt(s2 / sxx)
    se_a = math.sqrt(s2 * (1 / n + mx ** 2 / sxx))
    t_b = b / se_b if se_b else float("inf")
    p = t_sf2(t_b, df) if se_b else 0.0
    tc = t_ppf(0.975, df)
    return {"intercept": a, "slope": b, "se_slope": se_b, "se_intercept": se_a, "r2": 1 - sse / sst if sst else None, "p_slope": p, "df": df, "rmse": math.sqrt(sse / n),
            "slope_ci95": (b - tc * se_b, b + tc * se_b), "residuals": resid, "n": n}


def freedman_diaconis_bins(x: Sequence[float]) -> int:
    n = len(x)
    if n < 2:
        return 1
    s = sorted(x)
    iqr = quantile(s, 0.75) - quantile(s, 0.25)
    rng = s[-1] - s[0]
    if rng == 0:
        return 1
    if iqr > 0:
        w = 2 * iqr / n ** (1 / 3)
        return max(1, min(60, int(math.ceil(rng / w))))
    return max(1, min(60, int(math.ceil(math.log2(n) + 1))))


def histogram(x: Sequence[float], bins: int | None = None) -> dict:
    if not x:
        return {"edges": [], "counts": []}
    lo, hi = min(x), max(x)
    k = bins or freedman_diaconis_bins(x)
    if lo == hi:
        return {"edges": [lo, hi], "counts": [len(x)], "bins": 1}
    w = (hi - lo) / k
    counts = [0] * k
    for v in x:
        counts[min(k - 1, int((v - lo) / w))] += 1
    return {"edges": [lo + i * w for i in range(k + 1)], "counts": counts, "bins": k}


def entropy(counts: Sequence[int]) -> float:
    n = sum(counts)
    return -sum((c / n) * math.log2(c / n) for c in counts if c) if n else 0.0


def zscores(x: Sequence[float]) -> list[float]:
    m, s = mean(x), stdev(x)
    return [0.0 if not s else (v - m) / s for v in x]


def mode_values(vals) -> list:
    c = Counter(vals)
    if not c:
        return []
    top = max(c.values())
    return [v for v, k in c.items() if k == top] if top > 1 else []


def matrix_inverse(a: list[list[float]]) -> list[list[float]]:
    n = len(a)
    m = [row[:] + [1.0 if i == j else 0.0 for j in range(n)] for i, row in enumerate(a)]
    for c in range(n):
        piv = max(range(c, n), key=lambda r: abs(m[r][c]))
        if abs(m[piv][c]) < 1e-12:
            raise ValidationError("matrix is singular (predictors are linearly dependent)")
        m[c], m[piv] = m[piv], m[c]
        d = m[c][c]
        m[c] = [v / d for v in m[c]]
        for r in range(n):
            if r != c and m[r][c]:
                f = m[r][c]
                m[r] = [rv - f * cv for rv, cv in zip(m[r], m[c])]
    return [row[n:] for row in m]


def covariance_matrix(cols: Sequence[Sequence[float]]) -> list[list[float]]:
    k, n = len(cols), len(cols[0])
    means = [mean(c) for c in cols]
    return [[math.fsum((cols[i][t] - means[i]) * (cols[j][t] - means[j]) for t in range(n)) / (n - 1) for j in range(k)] for i in range(k)]


def mahalanobis(cols: Sequence[Sequence[float]]) -> list[float]:
    """Squared Mahalanobis distance of every row from the centroid (columns are variables)."""
    n = len(cols[0])
    means = [mean(c) for c in cols]
    inv = matrix_inverse(covariance_matrix(cols))
    out = []
    for t in range(n):
        d = [cols[i][t] - means[i] for i in range(len(cols))]
        out.append(sum(d[i] * inv[i][j] * d[j] for i in range(len(d)) for j in range(len(d))))
    return out


def kmeans(points: Sequence[Sequence[float]], k: int, *, iters: int = 100, seed: int = 7, restarts: int = 5) -> dict:
    """Lloyd's algorithm with k-means++ seeding and several restarts (best inertia wins).  Deterministic for a given seed."""
    n, d = len(points), len(points[0])
    if k < 1 or k > n:
        raise ValidationError("k must be between 1 and the number of rows")
    best = None
    for rs in range(restarts):
        rnd = random.Random(seed + rs * 101)
        cents = [list(points[rnd.randrange(n)])]
        while len(cents) < k:
            d2 = [min(sum((p[j] - c[j]) ** 2 for j in range(d)) for c in cents) for p in points]
            tot = sum(d2)
            if tot == 0:
                cents.append(list(points[rnd.randrange(n)]))
                continue
            r, acc = rnd.random() * tot, 0.0
            for i, w in enumerate(d2):
                acc += w
                if acc >= r:
                    cents.append(list(points[i])); break
        labels = [0] * n
        for _ in range(iters):
            changed = False
            for i, p in enumerate(points):
                lab = min(range(k), key=lambda c: sum((p[j] - cents[c][j]) ** 2 for j in range(d)))
                if lab != labels[i]:
                    labels[i], changed = lab, True
            for c in range(k):
                members = [points[i] for i in range(n) if labels[i] == c]
                if members:
                    cents[c] = [mean([m[j] for m in members]) for j in range(d)]
            if not changed:
                break
        inertia = sum(sum((points[i][j] - cents[labels[i]][j]) ** 2 for j in range(d)) for i in range(n))
        if best is None or inertia < best["inertia"]:
            best = {"labels": labels[:], "centroids": [c[:] for c in cents], "inertia": inertia}
    return best


def assign_labels(points: Sequence[Sequence[float]], cents: Sequence[Sequence[float]]) -> list[int]:
    d = len(points[0])
    return [min(range(len(cents)), key=lambda c: sum((p[j] - cents[c][j]) ** 2 for j in range(d))) for p in points]


def refine_centroids(points: Sequence[Sequence[float]], cents: Sequence[Sequence[float]], iters: int = 4) -> dict:
    """A few Lloyd iterations starting from given centroids (used to extend a clustering fitted on a sample to all rows)."""
    cents = [list(c) for c in cents]
    labels = assign_labels(points, cents)
    d = len(points[0])
    for _ in range(iters):
        for c in range(len(cents)):
            members = [points[i] for i, l in enumerate(labels) if l == c]
            if members:
                cents[c] = [mean([m[j] for m in members]) for j in range(d)]
        new = assign_labels(points, cents)
        if new == labels:
            break
        labels = new
    inertia = sum(sum((points[i][j] - cents[labels[i]][j]) ** 2 for j in range(d)) for i in range(len(points)))
    return {"labels": labels, "centroids": cents, "inertia": inertia}


def silhouette(points: Sequence[Sequence[float]], labels: Sequence[int]) -> float:
    n = len(points)
    ks = sorted(set(labels))
    if len(ks) < 2 or n > 1500:
        return float("nan")
    dist = lambda a, b: math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))
    s = 0.0
    for i in range(n):
        own = [dist(points[i], points[j]) for j in range(n) if labels[j] == labels[i] and j != i]
        a = mean(own) if own else 0.0
        b = min(mean([dist(points[i], points[j]) for j in range(n) if labels[j] == c]) for c in ks if c != labels[i])
        s += 0.0 if max(a, b) == 0 else (b - a) / max(a, b)
    return s / n


def cramers_v(a: Sequence, b: Sequence) -> dict | None:
    pairs = [(x, y) for x, y in zip(a, b) if x is not None and y is not None]
    if len(pairs) < 5:
        return None
    ra = sorted({p[0] for p in pairs}, key=str)
    rb = sorted({p[1] for p in pairs}, key=str)
    if len(ra) < 2 or len(rb) < 2 or len(ra) > 40 or len(rb) > 40:
        return None
    n = len(pairs)
    obs = Counter(pairs)
    rs = Counter(p[0] for p in pairs)
    cs = Counter(p[1] for p in pairs)
    chi = math.fsum((obs.get((x, y), 0) - rs[x] * cs[y] / n) ** 2 / (rs[x] * cs[y] / n) for x in ra for y in rb)
    df = (len(ra) - 1) * (len(rb) - 1)
    k = min(len(ra), len(rb)) - 1
    return {"chi2": chi, "df": df, "p": chi2_sf(chi, df), "cramers_v": math.sqrt(chi / (n * k)) if k else 0.0, "n": n}


def eta_squared(groups: dict) -> dict | None:
    """One-way ANOVA effect size of a categorical variable on a numeric one (groups: label -> values)."""
    g = {k: v for k, v in groups.items() if len(v) >= 2}
    if len(g) < 2:
        return None
    allv = [v for vs in g.values() for v in vs]
    gm = mean(allv)
    ssb = math.fsum(len(vs) * (mean(vs) - gm) ** 2 for vs in g.values())
    sst = math.fsum((v - gm) ** 2 for v in allv)
    if sst == 0:
        return None
    return {"eta2": ssb / sst, "groups": len(g), "n": len(allv)}


def round_sig(v, nd: int = 6):
    if v is None or isinstance(v, (int, str, bool)):
        return v
    if isinstance(v, float):
        if math.isnan(v) or math.isinf(v):
            return None
        return float(f"{v:.{nd}g}") if abs(v) >= 1e-4 or v == 0 else float(f"{v:.{nd}g}")
    return v


def clean(o, nd: int = 6):
    """Recursively makes a result JSON-safe (NaN/inf -> None, tuples -> lists, floats rounded to ``nd`` significant digits)."""
    if isinstance(o, dict):
        return {str(k): clean(v, nd) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v, nd) for v in o]
    if isinstance(o, float):
        return round_sig(o, nd)
    if hasattr(o, "isoformat"):
        return o.isoformat()
    return o
