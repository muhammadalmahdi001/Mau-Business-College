"""ANA012 Trend Analysis: linear trend with uncertainty, Mann-Kendall with Sen's slope, growth rates (period-on-period, year-on-year, CAGR), change-point detection, volatility and
seasonality - every claim reported with the statistic behind it and the series the analyst can inspect."""
from __future__ import annotations

import math
from typing import Sequence

from ..ai.dist import norm_cdf
from ..errors import ValidationError
from . import numeric as nm
from . import timeseries as ts
from .frame import Frame

MIN_POINTS = 6


def mann_kendall(x: Sequence[float]) -> dict:
    """Mann-Kendall trend test with tie correction (two-sided, normal approximation with continuity correction) and Sen's slope."""
    n = len(x)
    if n < 4:
        raise ValidationError("Mann-Kendall needs at least 4 points")
    s = 0
    for i in range(n - 1):
        for j in range(i + 1, n):
            d = x[j] - x[i]
            s += (d > 0) - (d < 0)
    from collections import Counter
    ties = Counter(x)
    var = (n * (n - 1) * (2 * n + 5) - sum(t * (t - 1) * (2 * t + 5) for t in ties.values() if t > 1)) / 18
    z = 0.0 if s == 0 else (s - 1) / math.sqrt(var) if s > 0 else (s + 1) / math.sqrt(var)
    p = 2 * (1 - norm_cdf(abs(z)))
    slopes = sorted((x[j] - x[i]) / (j - i) for i in range(n - 1) for j in range(i + 1, n)) if n <= 400 else None
    sen = nm.quantile(slopes, 0.5) if slopes else None
    tau = s / (n * (n - 1) / 2)
    return {"S": s, "z": z, "p": p, "tau": tau, "sen_slope": sen, "trend": "increasing" if p < 0.05 and s > 0 else "decreasing" if p < 0.05 and s < 0 else "no significant monotonic trend"}


def change_points(x: Sequence[float], *, max_points: int = 3, min_seg: int = 3, penalty: float | None = None) -> list[dict]:
    """Binary segmentation for shifts in the mean.  A split is accepted when it lowers the residual sum of squares by more than a BIC-style penalty."""
    n = len(x)
    if n < 2 * min_seg:
        return []
    var = nm.variance(x) if n > 1 else 0
    pen = penalty if penalty is not None else 2 * var * math.log(n) if var else 0.0

    def sse(a, b):
        seg = x[a:b]
        m = nm.mean(seg)
        return math.fsum((v - m) ** 2 for v in seg)

    segments = [(0, n)]
    found = []
    while len(found) < max_points:
        best = None
        for a, b in segments:
            if b - a < 2 * min_seg:
                continue
            base = sse(a, b)
            for k in range(a + min_seg, b - min_seg + 1):
                gain = base - sse(a, k) - sse(k, b)
                if best is None or gain > best[0]:
                    best = (gain, a, b, k)
        if best is None or best[0] <= pen:
            break
        gain, a, b, k = best
        segments.remove((a, b))
        segments += [(a, k), (k, b)]
        found.append({"index": k, "gain": gain, "before_mean": nm.mean(x[a:k]), "after_mean": nm.mean(x[k:b])})
    found.sort(key=lambda c: c["index"])
    for c in found:
        c["shift"] = c["after_mean"] - c["before_mean"]
        c["shift_pct"] = 100 * c["shift"] / abs(c["before_mean"]) if c["before_mean"] else None
    return found


def growth_table(values: Sequence[float | None], labels: Sequence[str], m: int | None) -> list[dict]:
    rows = []
    for i, (v, lab) in enumerate(zip(values, labels)):
        prev = values[i - 1] if i else None
        yoy = values[i - m] if m and i >= m else None
        rows.append({"period": lab, "value": v, "change": None if v is None or prev is None else v - prev, "pct_change": None if v is None or not prev else 100 * (v - prev) / abs(prev),
                     "yoy_pct": None if v is None or not yoy else 100 * (v - yoy) / abs(yoy)})
    return rows


def analyse_trend(fr: Frame, *, date_col: str | None = None, value_col: str, period: str = "month", how: str = "sum", fill_gaps: bool = True, window: int | None = None,
                  group: tuple[str, object] | None = None) -> dict:
    """Trend analysis of ``value_col`` over time.  Without ``date_col`` the row order is the time axis."""
    if date_col:
        s = ts.series_from_frame(fr, date_col, value_col, period=period, how=how, fill_gaps=fill_gaps, group_value=group)
        raw, labels = s["values"], s["labels"]
        info = {"period": period, "aggregation": how, "gaps_filled": s["gaps_filled"], "rows_without_date": s["rows_without_date"]}
        m = ts.season_length(period)
    else:
        raw = [float(v) if v is not None else None for v in fr.col(value_col)]
        labels = [str(i + 1) for i in range(len(raw))]
        info = {"period": "row order"}
        m = None
    miss = sum(1 for v in raw if v is None)
    vals, filled = ts.interpolate(raw)
    n = len(vals)
    if n < MIN_POINTS:
        raise ValidationError(f"trend analysis needs at least {MIN_POINTS} points (have {n}); use a finer period")
    t = list(range(n))
    ols = nm.ols_simple([float(i) for i in t], vals)
    mk = mann_kendall(vals)
    first, last = vals[0], vals[-1]
    out: dict = {"series": {"labels": labels, "values": vals, "interpolated_points": filled, "missing_points": miss}, "info": info, "n_points": n}
    mean_v = nm.mean(vals)
    if ols:
        out["linear"] = {"slope_per_period": ols["slope"], "intercept": ols["intercept"], "r2": ols["r2"], "p": ols["p_slope"], "slope_ci95": list(ols["slope_ci95"]),
                         "pct_of_mean_per_period": 100 * ols["slope"] / abs(mean_v) if mean_v else None, "fitted": [ols["intercept"] + ols["slope"] * i for i in t]}
    out["mann_kendall"] = mk
    out["overall_change"] = {"first": first, "last": last, "absolute": last - first, "pct": 100 * (last - first) / abs(first) if first else None}
    if first > 0 and last > 0 and n > 1:
        per_year = {"day": 365.25, "week": 52.18, "month": 12, "quarter": 4, "year": 1}.get(period) if date_col else None
        cg = (last / first) ** (1 / (n - 1)) - 1
        out["compound_growth"] = {"per_period_pct": 100 * cg, "annualised_pct": 100 * ((1 + cg) ** per_year - 1) if per_year else None}
    w = window or (m if m and m <= n // 2 and m > 1 else max(3, n // 8))
    out["moving_average"] = {"window": w, "values": ts.moving_average(vals, w)}
    out["growth"] = growth_table(vals, labels, m if date_col and m and m > 1 and period != "week" else (12 if period == "month" else None))[-60:]
    detrended = bool(ols and ols["p_slope"] < 0.05)
    cps = change_points(ols["residuals"] if detrended else vals)
    out["change_points"] = [{**c, "at": labels[c["index"]], "relative_to_trend": detrended, "series_mean_before": nm.mean(vals[:c["index"]]), "series_mean_after": nm.mean(vals[c["index"]:])} for c in cps]
    diffs = [b - a for a, b in zip(vals, vals[1:])]
    out["volatility"] = {"sd_of_changes": nm.stdev(diffs) if len(diffs) > 1 else None, "cv": nm.stdev(vals) / abs(mean_v) if mean_v else None,
                         "largest_rise": {"period": labels[max(range(len(diffs)), key=lambda i: diffs[i]) + 1], "change": max(diffs)}, "largest_fall": {"period": labels[min(range(len(diffs)), key=lambda i: diffs[i]) + 1], "change": min(diffs)}}
    season = ts.infer_season(vals, period) if date_col else None
    if season:
        dec = ts.decompose(vals, season)
        out["seasonality"] = {"season_length": season, "strength": dec["seasonal_strength"], "indices": dec["seasonal_indices"],
                              "peak_position": max(range(season), key=lambda i: dec["seasonal_indices"][i]) + 1, "trough_position": min(range(season), key=lambda i: dec["seasonal_indices"][i]) + 1,
                              "autocorrelation_at_season": ts.autocorr(vals, season)}
    out["conclusion"] = _conclude(out, period if date_col else "row")
    out["caveats"] = ["A statistically significant trend describes the sampled period; it does not predict the future by itself (see forecasting).",
                      "Aggregation and interpolated periods change the series; check 'interpolated_points' before relying on small effects."]
    return out


def _conclude(o: dict, period: str) -> str:
    mk, lin = o["mann_kendall"], o.get("linear") or {}
    ch = o["overall_change"]
    unit = {"row": "row", "day": "day", "week": "week", "month": "month", "quarter": "quarter", "year": "year"}.get(period, period)
    if mk["p"] < 0.05:
        d = "rose" if mk["S"] > 0 else "fell"
        txt = f"The series {d} significantly over the period (Mann-Kendall p = {mk['p']:.3g}, tau = {mk['tau']:.2f})"
        if lin.get("slope_per_period") is not None:
            txt += f"; the fitted line changes by {lin['slope_per_period']:+.4g} per {unit}"
        txt += f". From the first to the last point it moved {ch['absolute']:+.4g}" + (f" ({ch['pct']:+.1f}%)." if ch.get("pct") is not None else ".")
    else:
        txt = f"There is no statistically significant monotonic trend (Mann-Kendall p = {mk['p']:.3g}). The last value differs from the first by {ch['absolute']:+.4g}, which is within what random variation could produce."
    if o.get("change_points"):
        c = o["change_points"][0]
        txt += (f" A shift away from the fitted trend is detected at {c['at']} (the level moves by {c['shift']:+.4g} relative to the trend)." if c.get("relative_to_trend")
                else f" A shift in the level is detected at {c['at']} (mean moves from {c['before_mean']:.4g} to {c['after_mean']:.4g}).")
    if o.get("seasonality") and (o["seasonality"].get("strength") or 0) > 0.4:
        txt += f" There is a clear repeating pattern every {o['seasonality']['season_length']} periods."
    return txt
