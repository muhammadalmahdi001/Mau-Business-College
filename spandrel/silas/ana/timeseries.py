"""Shared time-series helpers for ANA012 (trend analysis) and ANA014 (forecasting): period aggregation, gap filling, seasonal decomposition, seasonal period inference."""
from __future__ import annotations

import calendar
import datetime as dt
import math
from collections import defaultdict
from typing import Sequence

from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, safe_float

PERIODS = ("day", "week", "month", "quarter", "year")
AGGS = ("sum", "mean", "median", "min", "max", "count", "last", "first")


def period_key(d: dt.date, period: str) -> tuple:
    if period == "day":
        return (d.year, d.month, d.day)
    if period == "week":
        iso = d.isocalendar()
        return (iso[0], iso[1])
    if period == "month":
        return (d.year, d.month)
    if period == "quarter":
        return (d.year, (d.month - 1) // 3 + 1)
    if period == "year":
        return (d.year,)
    raise ValidationError(f"period must be one of {PERIODS}")


def period_start(key: tuple, period: str) -> dt.date:
    if period == "day":
        return dt.date(*key)
    if period == "week":
        return dt.date.fromisocalendar(key[0], key[1], 1)
    if period == "month":
        return dt.date(key[0], key[1], 1)
    if period == "quarter":
        return dt.date(key[0], (key[1] - 1) * 3 + 1, 1)
    return dt.date(key[0], 1, 1)


def next_key(key: tuple, period: str) -> tuple:
    if period == "day":
        return period_key(dt.date(*key) + dt.timedelta(days=1), "day")
    if period == "week":
        return period_key(period_start(key, "week") + dt.timedelta(days=7), "week")
    if period == "month":
        return (key[0] + (key[1] == 12), key[1] % 12 + 1)
    if period == "quarter":
        return (key[0] + (key[1] == 4), key[1] % 4 + 1)
    return (key[0] + 1,)


def label(key: tuple, period: str) -> str:
    if period == "day":
        return dt.date(*key).isoformat()
    if period == "week":
        return f"{key[0]}-W{key[1]:02d}"
    if period == "month":
        return f"{key[0]}-{key[1]:02d}"
    if period == "quarter":
        return f"{key[0]}-Q{key[1]}"
    return str(key[0])


def season_length(period: str) -> int:
    return {"day": 7, "week": 52, "month": 12, "quarter": 4, "year": 1}[period]


def agg(values: list[float], how: str) -> float | None:
    if how == "count":
        return float(len(values))
    if not values:
        return None
    return {"sum": math.fsum(values), "mean": nm.mean(values), "median": nm.median(values), "min": min(values), "max": max(values), "last": values[-1], "first": values[0]}[how]


def series_from_frame(fr: Frame, date_col: str, value_col: str | None, *, period: str = "month", how: str = "sum", fill_gaps: bool = True, group_value: tuple[str, object] | None = None) -> dict:
    """Aggregates a dated table to a regular series.  ``value_col=None`` with how='count' counts rows per period."""
    di = fr.index(date_col)
    if fr.dtypes[di] not in ("date", "datetime"):
        raise ValidationError(f"'{date_col}' is not a date column")
    if how not in AGGS:
        raise ValidationError(f"how must be one of {AGGS}")
    vi = fr.index(value_col) if value_col else None
    if vi is not None and fr.dtypes[vi] not in ("int", "float", "bool"):
        raise ValidationError(f"'{value_col}' is not numeric")
    gi = fr.index(group_value[0]) if group_value else None
    buckets: dict[tuple, list[float]] = defaultdict(list)
    dropped = 0
    order = sorted(range(fr.nrows), key=lambda i: (fr.cols[di][i] is None, fr.cols[di][i] if fr.cols[di][i] is not None else dt.date.min))
    for i in order:
        d = fr.cols[di][i]
        if d is None:
            dropped += 1
            continue
        if gi is not None and fr.cols[gi][i] != group_value[1]:
            continue
        d = d.date() if isinstance(d, dt.datetime) else d
        v = 1.0 if vi is None else safe_float(fr.cols[vi][i]) if not isinstance(fr.cols[vi][i], bool) else float(fr.cols[vi][i])
        if vi is not None and v is None:
            buckets.setdefault(period_key(d, period), [])
            continue
        buckets[period_key(d, period)].append(1.0 if vi is None else v)
    if not buckets:
        raise ValidationError("no dated rows to aggregate")
    keys = sorted(buckets)
    all_keys = [keys[0]]
    gaps = 0
    if fill_gaps:
        k = keys[0]
        while k != keys[-1]:
            k = next_key(k, period)
            all_keys.append(k)
            if k not in buckets:
                gaps += 1
        if len(all_keys) > 20000:
            raise ValidationError("the date range is too long for this period; use a coarser period")
    else:
        all_keys = keys
    vals = []
    for k in all_keys:
        b = buckets.get(k)
        if how == "count":
            vals.append(float(len(b)) if b is not None else 0.0)
        elif b:
            vals.append(agg(b, how))
        else:                                                     # no usable rows this period: a total is genuinely 0, an average or extreme is unknown
            vals.append(0.0 if how == "sum" else None)
    return {"period": period, "how": how, "keys": all_keys, "labels": [label(k, period) for k in all_keys], "starts": [period_start(k, period) for k in all_keys], "values": vals,
            "gaps_filled": gaps, "rows_without_date": dropped, "n_periods": len(all_keys)}


def interpolate(values: Sequence[float | None]) -> tuple[list[float], int]:
    """Linear interpolation of interior gaps; edges carry the nearest value.  Returns (values, number_filled)."""
    v = list(values)
    idx = [i for i, x in enumerate(v) if x is not None]
    if not idx:
        raise ValidationError("the series has no values")
    filled = 0
    for i in range(len(v)):
        if v[i] is None:
            lo = max((j for j in idx if j < i), default=None)
            hi = min((j for j in idx if j > i), default=None)
            if lo is None:
                v[i] = v[hi]
            elif hi is None:
                v[i] = v[lo]
            else:
                v[i] = v[lo] + (v[hi] - v[lo]) * (i - lo) / (hi - lo)
            filled += 1
    return v, filled


def infer_season(values: Sequence[float], period: str) -> int | None:
    """Season length from the period type, confirmed by autocorrelation at that lag (returns None when not supported by the data)."""
    m = season_length(period)
    if m <= 1 or len(values) < 2 * m:
        return None
    fit = nm.ols_simple([float(i) for i in range(len(values))], list(values))
    resid = fit["residuals"] if fit else list(values)
    ac = autocorr(resid, m)
    return m if ac is not None and ac > 0.25 else None


def autocorr(x: Sequence[float], lag: int) -> float | None:
    n = len(x)
    if lag >= n - 2:
        return None
    mu = nm.mean(x)
    den = math.fsum((v - mu) ** 2 for v in x)
    if den == 0:
        return None
    return math.fsum((x[t] - mu) * (x[t + lag] - mu) for t in range(n - lag)) / den


def moving_average(x: Sequence[float], window: int, centered: bool = False) -> list[float | None]:
    out: list[float | None] = []
    for i in range(len(x)):
        if centered:
            lo, hi = i - window // 2, i - window // 2 + window
            out.append(nm.mean(x[lo:hi]) if lo >= 0 and hi <= len(x) else None)
        else:
            out.append(nm.mean(x[i - window + 1:i + 1]) if i >= window - 1 else None)
    return out


def decompose(x: Sequence[float], m: int, multiplicative: bool = False) -> dict:
    """Classical decomposition: trend (centered moving average), seasonal indices, residual."""
    n = len(x)
    if m < 2 or n < 2 * m:
        raise ValidationError("need at least two full seasons to decompose")
    if multiplicative and min(x) <= 0:
        multiplicative = False
    if m % 2 == 0:
        w = [0.5] + [1.0] * (m - 1) + [0.5]
        half = m // 2
        trend = [None] * n
        for i in range(half, n - half):
            trend[i] = sum(wt * x[i - half + k] for k, wt in enumerate(w)) / m
    else:
        half = m // 2
        trend = [None] * n
        for i in range(half, n - half):
            trend[i] = nm.mean(x[i - half:i + half + 1])
    detr = [None if t is None else (x[i] / t if multiplicative and t else x[i] - t) for i, t in enumerate(trend)]
    idx = []
    for s in range(m):
        vals = [detr[i] for i in range(s, n, m) if detr[i] is not None]
        idx.append(nm.mean(vals) if vals else (1.0 if multiplicative else 0.0))
    adj = (nm.mean(idx) if multiplicative else nm.mean(idx))
    idx = [v / adj if multiplicative and adj else v - adj if not multiplicative else v for v in idx]
    seasonal = [idx[i % m] for i in range(n)]
    resid = [None if trend[i] is None else (x[i] / (trend[i] * seasonal[i]) if multiplicative and trend[i] * seasonal[i] else x[i] - trend[i] - seasonal[i]) for i in range(n)]
    rs = [r for r in resid if r is not None]
    dts = [d for d, t in zip(detr, trend) if d is not None]
    strength = None
    if rs and len(dts) > 2:
        # Wang-Smith-Hyndman seasonal strength: 1 - Var(remainder) / Var(seasonal + remainder), computed on the detrended series
        sr = [d_ for d_ in dts]
        vsr = nm.variance(sr)
        strength = max(0.0, 1 - nm.variance(rs) / vsr) if vsr > 0 and not multiplicative else (max(0.0, 1 - nm.variance(rs) / nm.variance(dts)) if nm.variance(dts) > 0 else None)
    return {"trend": trend, "seasonal": seasonal, "residual": resid, "seasonal_indices": idx, "multiplicative": multiplicative, "seasonal_strength": strength, "season_length": m}
