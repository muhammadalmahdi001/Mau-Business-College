"""ANA014 Forecasting Integration.

Classical methods implemented from first principles (naive, seasonal naive, drift, linear trend, simple exponential smoothing, Holt, damped Holt, additive/multiplicative Holt-Winters
in innovations state-space form), a rolling-origin backtest that scores every candidate (MAE, RMSE, MAPE, sMAPE, MASE) and prediction intervals obtained by seeded residual
bootstrap.  The model that wins the backtest is recommended; a method is never recommended just because it was run.

Hugging Face time-series models (e.g. Amazon Chronos) plug in through ``HFTimeSeriesForecaster``: weights are downloaded once (``models.manifest.json -> ana_recommended``), loaded with
``local_files_only=True`` and entered into the *same* backtest, so a foundation model only wins when it beats the classical baselines on this college's own data.
"""
from __future__ import annotations

import importlib.util
import math
import random
from dataclasses import dataclass, field
from typing import Callable, Sequence

from ..errors import DependencyMissing, ValidationError
from . import numeric as nm
from . import timeseries as ts
from .frame import Frame

SEED = 20260101
PATHS = 400
MAX_HORIZON = 120


# ============================================================================================================ error metrics
def metrics(actual: Sequence[float], pred: Sequence[float], scale: float | None = None) -> dict:
    pairs = [(a, p) for a, p in zip(actual, pred) if a is not None and p is not None]
    if not pairs:
        return {}
    err = [a - p for a, p in pairs]
    out = {"n": len(pairs), "mae": nm.mean([abs(e) for e in err]), "rmse": math.sqrt(nm.mean([e * e for e in err])), "bias": nm.mean(err)}
    nz = [(a, p) for a, p in pairs if a != 0]
    out["mape"] = 100 * nm.mean([abs((a - p) / a) for a, p in nz]) if len(nz) == len(pairs) and nz else None
    den = [(abs(a) + abs(p)) / 2 for a, p in pairs]
    out["smape"] = 100 * nm.mean([abs(a - p) / d for (a, p), d in zip(pairs, den) if d]) if any(den) else None
    out["mase"] = out["mae"] / scale if scale else None
    return out


def naive_scale(train: Sequence[float], m: int = 1) -> float | None:
    if len(train) <= m:
        return None
    d = [abs(train[i] - train[i - m]) for i in range(m, len(train))]
    s = nm.mean(d)
    return s if s > 0 else None


# ============================================================================================================ model base
class Model:
    name = "base"
    params: dict

    def fit(self, y: Sequence[float]) -> "Model":
        raise NotImplementedError

    def predict(self, h: int) -> list[float]:
        raise NotImplementedError

    def residuals(self) -> list[float]:
        return self._res

    def simulate(self, h: int, paths: int = PATHS, seed: int = SEED) -> list[list[float]]:
        """Default: point forecast plus cumulative bootstrapped residuals scaled by sqrt(step) growth."""
        rnd = random.Random(seed)
        res = self.residuals()
        if not res:
            return [self.predict(h)] * paths
        centered = [r - nm.mean(res) for r in res]
        pt = self.predict(h)
        return [[pt[k] + math.sqrt(k + 1) * rnd.choice(centered) for k in range(h)] for _ in range(paths)]


class Naive(Model):
    name = "naive"

    def fit(self, y):
        self.last = y[-1]
        self._res = [y[i] - y[i - 1] for i in range(1, len(y))]
        self.params = {}
        return self

    def predict(self, h):
        return [self.last] * h


class SeasonalNaive(Model):
    name = "seasonal_naive"

    def __init__(self, m):
        self.m = m

    def fit(self, y):
        if len(y) < self.m + 1:
            raise ValidationError("series shorter than one season")
        self.tail = list(y[-self.m:])
        self._res = [y[i] - y[i - self.m] for i in range(self.m, len(y))]
        self.params = {"m": self.m}
        return self

    def predict(self, h):
        return [self.tail[k % self.m] for k in range(h)]


class Drift(Model):
    name = "drift"

    def fit(self, y):
        n = len(y)
        self.last = y[-1]
        self.slope = (y[-1] - y[0]) / (n - 1) if n > 1 else 0.0
        self._res = [y[i] - (y[i - 1] + self.slope) for i in range(1, n)]
        self.params = {"slope": self.slope}
        return self

    def predict(self, h):
        return [self.last + self.slope * (k + 1) for k in range(h)]


class LinearTrend(Model):
    name = "linear_trend"

    def fit(self, y):
        n = len(y)
        fit = nm.ols_simple([float(i) for i in range(n)], list(y))
        if not fit:
            raise ValidationError("cannot fit a trend line")
        self.fit_, self.n = fit, n
        self._res = fit["residuals"]
        self.params = {"intercept": fit["intercept"], "slope": fit["slope"]}
        return self

    def predict(self, h):
        return [self.fit_["intercept"] + self.fit_["slope"] * (self.n + k) for k in range(h)]

    def simulate(self, h, paths=PATHS, seed=SEED):
        rnd = random.Random(seed)
        centered = [r - nm.mean(self._res) for r in self._res]
        pt = self.predict(h)
        return [[pt[k] + rnd.choice(centered) for k in range(h)] for _ in range(paths)]


class MovingAverage(Model):
    name = "moving_average"

    def __init__(self, window=3):
        self.w = window

    def fit(self, y):
        w = min(self.w, len(y))
        self.level = nm.mean(y[-w:])
        self._res = [y[i] - nm.mean(y[i - w:i]) for i in range(w, len(y))]
        self.params = {"window": w}
        return self

    def predict(self, h):
        return [self.level] * h


# ---------------------------------------------------------------------------------------- exponential smoothing (innovations form)
class ETS(Model):
    """Additive-error exponential smoothing: trend in {None,'add','damped'}, seasonal in {None,'add','mul'}.  Parameters fitted by minimising one-step SSE."""

    def __init__(self, trend=None, seasonal=None, m=1):
        self.trend, self.seasonal, self.m = trend, seasonal, m
        self.name = "ets_" + ("A" if trend else "N") + ("d" if trend == "damped" else "") + "_" + {None: "N", "add": "A", "mul": "M"}[seasonal]

    # --- state initialisation
    def _init(self, y):
        m = self.m
        if self.seasonal:
            if len(y) < 2 * m:
                raise ValidationError("Holt-Winters needs at least two full seasons")
            b0 = (nm.mean(y[m:2 * m]) - nm.mean(y[:m])) / m if self.trend else 0.0
            l0 = nm.mean(y[:m]) - b0 * (m - 1) / 2                      # level at t=0 (the first-season mean sits at the season's midpoint)
            if self.seasonal == "add":
                s0 = [y[i] - (l0 + b0 * i) for i in range(m)]            # seasonal indices measured against the *detrended* first season
            else:
                if l0 == 0 or any((l0 + b0 * i) == 0 for i in range(m)):
                    raise ValidationError("multiplicative seasonality needs a non-zero level")
                s0 = [y[i] / (l0 + b0 * i) for i in range(m)]
        else:
            l0 = y[0]
            b0 = (y[min(len(y) - 1, 3)] - y[0]) / min(len(y) - 1, 3) if self.trend and len(y) > 1 else 0.0
            s0 = []
        return l0, b0, s0

    def _run(self, y, a, b, g, phi, collect=False):
        l, bt, s = self._init(y)
        s = list(s)
        m = self.m
        sse, res = 0.0, []
        for t, yt in enumerate(y):
            tr = phi * bt if self.trend else 0.0
            if self.seasonal == "add":
                f = l + tr + s[t % m]
            elif self.seasonal == "mul":
                f = (l + tr) * s[t % m]
            else:
                f = l + tr
            e = yt - f
            sse += e * e
            if collect:
                res.append(e)
            if self.seasonal == "add":
                l_new = l + tr + a * e
                bt = tr + b * e if self.trend else 0.0
                s[t % m] = s[t % m] + g * e
            elif self.seasonal == "mul":
                sv = s[t % m] or 1e-9
                l_new = l + tr + a * e / sv
                bt = tr + b * e / sv if self.trend else 0.0
                s[t % m] = s[t % m] + g * e / ((l + tr) or 1e-9)
            else:
                l_new = l + tr + a * e
                bt = tr + b * e if self.trend else 0.0
            l = l_new
        if collect:
            return sse, res, (l, bt, s)
        return sse

    def fit(self, y):
        y = list(y)
        if len(y) < 4:
            raise ValidationError("exponential smoothing needs at least 4 points")
        grid = [0.05, 0.2, 0.4, 0.6, 0.8, 0.95]
        phis = [0.8, 0.9, 0.98] if self.trend == "damped" else [1.0]
        best = None
        for a in grid:
            for b in (grid if self.trend else [0.0]):
                for g in (grid if self.seasonal else [0.0]):
                    if self.trend and b > a:
                        continue
                    for phi in phis:
                        sse = self._run(y, a, b, g, phi)
                        if best is None or sse < best[0]:
                            best = (sse, a, b, g, phi)
        sse, a, b, g, phi = best
        step = 0.1
        for _ in range(25):                                   # coordinate-descent refinement
            improved = False
            for i in range(4):
                for d in (step, -step):
                    cand = [a, b, g, phi]
                    cand[i] = cand[i] + d
                    if i == 3 and self.trend != "damped":
                        continue
                    if not (0.001 <= cand[0] <= 0.999 and 0.0 <= cand[1] <= 0.999 and 0.0 <= cand[2] <= 0.999 and 0.7 <= cand[3] <= 1.0):
                        continue
                    if not self.trend and i == 1 or not self.seasonal and i == 2:
                        continue
                    s2 = self._run(y, *cand)
                    if s2 < sse - 1e-12:
                        sse, (a, b, g, phi), improved = s2, cand, True
            if not improved:
                step /= 2
                if step < 0.005:
                    break
        sse, res, state = self._run(y, a, b, g, phi, collect=True)
        self.alpha, self.beta, self.gamma, self.phi = a, b, g, phi
        self.state, self._res, self.n = state, res, len(y)
        self.sse = sse
        self.params = {"alpha": round(a, 4), **({"beta": round(b, 4)} if self.trend else {}), **({"gamma": round(g, 4)} if self.seasonal else {}), **({"phi": round(phi, 4)} if self.trend == "damped" else {}), "sse": sse}
        return self

    def _forecast_from(self, state, h, errors=None):
        l, bt, s = state
        s = list(s)
        out, n0 = [], self.n
        for k in range(h):
            tr = self.phi * bt if self.trend else 0.0
            si = s[(n0 + k) % self.m] if self.seasonal else 0.0
            f = (l + tr) * si if self.seasonal == "mul" else l + tr + si
            e = errors[k] if errors is not None else 0.0
            y = f + e
            out.append(y)
            if errors is not None:
                if self.seasonal == "mul":
                    sv = si or 1e-9
                    l_new = l + tr + self.alpha * e / sv
                    bt = tr + self.beta * e / sv if self.trend else 0.0
                    s[(n0 + k) % self.m] = si + self.gamma * e / ((l + tr) or 1e-9)
                else:
                    l_new = l + tr + self.alpha * e
                    bt = tr + self.beta * e if self.trend else 0.0
                    if self.seasonal:
                        s[(n0 + k) % self.m] = si + self.gamma * e
                l = l_new
            else:
                l, bt = l + tr, tr
        return out

    def predict(self, h):
        return self._forecast_from(self.state, h)

    def simulate(self, h, paths=PATHS, seed=SEED):
        rnd = random.Random(seed)
        c = [r - nm.mean(self._res) for r in self._res]
        return [self._forecast_from(self.state, h, [rnd.choice(c) for _ in range(h)]) for _ in range(paths)]


# ============================================================================================================ Hugging Face foundation model
HF_TS_REPO = "amazon/chronos-t5-small"


class HFTimeSeriesForecaster(Model):
    """Wraps a Hugging Face time-series foundation model (Chronos family) loaded offline.  Raises DependencyMissing (503) when the package or the cached weights are absent."""
    name = "hf_chronos"

    def __init__(self, repo: str = HF_TS_REPO, hub=None, samples: int = 100):
        self.repo, self.hub, self.samples = repo, hub, samples
        self.pipeline = None

    @staticmethod
    def availability(repo: str = HF_TS_REPO, hub=None) -> dict:
        has_pkg = importlib.util.find_spec("chronos") is not None and importlib.util.find_spec("torch") is not None
        cached = bool(hub and hub.is_cached(repo))
        return {"repo": repo, "package_installed": has_pkg, "weights_cached": cached, "available": has_pkg and cached,
                "activate": [] if has_pkg and cached else ["pip install chronos-forecasting torch", f"python scripts/download_models.py --only ana_timeseries   # downloads {repo} once", "export HF_HUB_OFFLINE=1"]}

    def _load(self):
        info = self.availability(self.repo, self.hub)
        if not info["available"]:
            raise DependencyMissing("chronos-forecasting (with torch and the amazon/chronos-t5-small weights)", "ANA014 Hugging Face forecasting", hint=" && ".join(info["activate"]))
        if self.pipeline is None:
            import torch
            from chronos import ChronosPipeline
            path = str(self.hub.resolve_snapshot(self.repo))
            self.pipeline = ChronosPipeline.from_pretrained(path, device_map="cpu", torch_dtype=torch.float32)
        return self.pipeline

    def fit(self, y):
        self._load()
        self.y = list(y)
        self._res = []
        self.params = {"repo": self.repo, "samples": self.samples}
        return self

    def _samples(self, h):
        import torch
        out = self._load().predict(torch.tensor(self.y), h, num_samples=self.samples)   # (1, samples, h)
        return out[0].numpy().tolist()

    def predict(self, h):
        s = self._samples(h)
        return [nm.median([row[k] for row in s]) for k in range(h)]

    def simulate(self, h, paths=PATHS, seed=SEED):
        return self._samples(h)


# ============================================================================================================ candidates and backtest
def candidates(n: int, m: int | None, include: Sequence[str] | None = None, hf: HFTimeSeriesForecaster | None = None) -> dict[str, Callable[[], Model]]:
    c: dict[str, Callable[[], Model]] = {"naive": Naive, "drift": Drift, "moving_average": lambda: MovingAverage(min(4, max(2, n // 6))), "linear_trend": LinearTrend,
                                         "ses": lambda: ETS(None, None, 1), "holt": lambda: ETS("add", None, 1), "holt_damped": lambda: ETS("damped", None, 1)}
    if m and m > 1 and n >= 2 * m:
        c["seasonal_naive"] = lambda: SeasonalNaive(m)
        c["holt_winters_add"] = lambda: ETS("add", "add", m)
        c["holt_winters_add_damped"] = lambda: ETS("damped", "add", m)
        c["holt_winters_mul"] = lambda: ETS("add", "mul", m)
    if hf is not None:
        c["hf_chronos"] = lambda: hf
    if include:
        unknown = [i for i in include if i not in c]
        if unknown:
            raise ValidationError(f"method(s) {unknown} are not available for this series", detail={"available": sorted(c)})
        c = {k: v for k, v in c.items() if k in include}
    return c


def backtest(y: Sequence[float], factories: dict[str, Callable[[], Model]], *, horizon: int, m: int | None, min_train: int | None = None, max_origins: int = 8) -> dict:
    n = len(y)
    mt = min_train or max(8, 2 * (m or 1) + 2)
    if n - horizon < mt:
        horizon = max(1, n - mt)
    origins = list(range(mt, n - horizon + 1))
    if not origins:
        return {"horizon": horizon, "origins": 0, "scores": {}, "note": "series too short for a backtest; results are unvalidated"}
    if len(origins) > max_origins:
        stepn = len(origins) / max_origins
        origins = sorted({origins[min(len(origins) - 1, int(round(i * stepn)))] for i in range(max_origins)} | {origins[-1]})
    scores: dict = {}
    for name, make in factories.items():
        acts, preds, scale_vals, failures = [], [], [], 0
        for o in origins:
            train, test = list(y[:o]), list(y[o:o + horizon])
            try:
                mdl = make().fit(train)
                p = mdl.predict(len(test))
            except (ValidationError, ZeroDivisionError, OverflowError, ValueError):
                failures += 1
                continue
            if any(v != v or abs(v) > 1e15 for v in p):
                failures += 1
                continue
            acts += test
            preds += p
            sc = naive_scale(train, m if m and m > 1 and len(train) > 2 * m else 1)
            if sc:
                scale_vals.append(sc)
        if not acts:
            scores[name] = {"failed": True, "failures": failures}
            continue
        sc = nm.mean(scale_vals) if scale_vals else None
        scores[name] = {**metrics(acts, preds, sc), "origins_used": len(origins) - failures, "failures": failures}
    return {"horizon": horizon, "origins": len(origins), "first_origin": origins[0], "scores": scores}


def choose(scores: dict, order: Sequence[str]) -> tuple[str | None, str]:
    valid = {k: v for k, v in scores.items() if not v.get("failed") and v.get("mase") is not None}
    key = "mase"
    if not valid:
        valid = {k: v for k, v in scores.items() if not v.get("failed") and v.get("rmse") is not None}
        key = "rmse"
    if not valid:
        return None, "no method could be scored"
    simple = {n: i for i, n in enumerate(order)}
    best = min(valid, key=lambda k: (round(valid[k][key], 6), simple.get(k, 99)))
    base = valid.get("naive") or valid.get("seasonal_naive")
    skill = None
    if base and base[key]:
        skill = 100 * (1 - valid[best][key] / base[key])
    why = f"lowest backtest {key.upper()} ({valid[best][key]:.4g})"
    if skill is not None and best not in ("naive", "seasonal_naive"):
        why += f"; {skill:.1f}% better than the {'seasonal ' if 'seasonal_naive' in valid and valid.get('seasonal_naive') is base else ''}naive baseline"
        if skill < 5:
            why += " - the gain is small, so a simple method is equally defensible"
    return best, why


def forecast_series(values: Sequence[float | None], *, horizon: int = 6, period: str | None = None, season: int | None = None, methods: Sequence[str] | None = None, level: float = 0.95,
                    hf: HFTimeSeriesForecaster | None = None, backtest_horizon: int | None = None) -> dict:
    if horizon < 1 or horizon > MAX_HORIZON:
        raise ValidationError(f"horizon must be between 1 and {MAX_HORIZON}")
    vals, filled = ts.interpolate(values)
    n = len(vals)
    if n < 8:
        raise ValidationError(f"forecasting needs at least 8 observations (have {n}); with fewer points any forecast is a guess")
    m = season if season is not None else (ts.infer_season(vals, period) if period else None)
    fac = candidates(n, m, methods, hf)
    bh = backtest_horizon or min(horizon, max(1, n // 4))
    bt = backtest(vals, fac, horizon=bh, m=m)
    order = ["naive", "seasonal_naive", "drift", "moving_average", "ses", "linear_trend", "holt", "holt_damped", "holt_winters_add", "holt_winters_add_damped", "holt_winters_mul", "hf_chronos"]
    if bt.get("scores"):
        best, why = choose(bt["scores"], order)
    else:
        best, why = ("seasonal_naive" if m and "seasonal_naive" in fac else "naive"), "series too short to backtest; using the safest baseline"
    chosen = fac[best]().fit(vals)
    point = chosen.predict(horizon)
    paths = chosen.simulate(horizon)
    lo_q, hi_q = (1 - level) / 2, 1 - (1 - level) / 2
    lo80, hi80 = 0.1, 0.9
    cols = list(zip(*paths))
    fc = [{"step": k + 1, "point": point[k], "lower": nm.quantile(sorted(cols[k]), lo_q), "upper": nm.quantile(sorted(cols[k]), hi_q),
           "lower80": nm.quantile(sorted(cols[k]), lo80), "upper80": nm.quantile(sorted(cols[k]), hi80)} for k in range(horizon)]
    others = {}
    for name, make in fac.items():
        if name == best:
            continue
        try:
            others[name] = [round(v, 6) for v in make().fit(vals).predict(horizon)]
        except (ValidationError, ZeroDivisionError, OverflowError, ValueError, DependencyMissing):
            continue
    warnings = []
    if filled:
        warnings.append(f"{filled} missing period(s) were filled by linear interpolation before fitting")
    if n < 24:
        warnings.append("fewer than 24 observations: prediction intervals are optimistic")
    if horizon > n // 2:
        warnings.append("the horizon is longer than half the history; treat the far end as speculative")
    if bt.get("origins", 0) < 3:
        warnings.append("few backtest origins; the method ranking is fragile")
    return {"n_observations": n, "season_length": m, "horizon": horizon, "level": level, "recommended": best, "recommendation_reason": why, "parameters": chosen.params,
            "forecast": fc, "backtest": bt, "alternatives": others, "fitted_residual_sd": nm.stdev(chosen.residuals()) if len(chosen.residuals()) > 1 else None, "warnings": warnings,
            "method_note": "Intervals come from a seeded residual bootstrap (deterministic). Forecasts assume the recent pattern continues; they cannot anticipate policy changes, fee reviews or shocks."}


def forecast_frame(fr: Frame, *, date_col: str, value_col: str | None, period: str = "month", how: str = "sum", horizon: int = 6, methods: Sequence[str] | None = None, level: float = 0.95,
                   hf: HFTimeSeriesForecaster | None = None, group: tuple[str, object] | None = None) -> dict:
    s = ts.series_from_frame(fr, date_col, value_col, period=period, how=how, group_value=group)
    res = forecast_series(s["values"], horizon=horizon, period=period, methods=methods, level=level, hf=hf)
    key = s["keys"][-1]
    labels = []
    for _ in range(horizon):
        key = ts.next_key(key, period)
        labels.append(ts.label(key, period))
    for f, lab in zip(res["forecast"], labels):
        f["period"] = lab
    res["history"] = {"labels": s["labels"], "values": s["values"]}
    res["aggregation"] = {"period": period, "how": how, "gaps_filled": s["gaps_filled"]}
    return res
