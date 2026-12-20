"""ANA015 Data Visualization Recommendations and ANA016 Automatic Chart Generation.

``recommend`` inspects the dataset and proposes charts with the reason for each choice and a ready-to-render ``spec``; ``build`` turns a spec into aggregated chart data computed from
the dataset; ``render_svg`` draws that data as a standalone, accessible SVG (title, description, text alternative, colour-blind-safe palette, no external fonts or scripts).  Supported
types: bar, hbar, grouped_bar, stacked_bar, line, area, scatter, histogram, box, pie (<= 6 slices), heatmap.  The renderer is pure Python so charts can be generated on any node and embedded
in reports (ANA017) and the portal without a browser.
"""
from __future__ import annotations

import datetime as dt
import math
from collections import Counter, defaultdict
from html import escape

from ..errors import ValidationError
from . import numeric as nm
from . import timeseries as ts
from .frame import Frame, safe_float

CHART_TYPES = ("bar", "hbar", "grouped_bar", "stacked_bar", "line", "area", "scatter", "histogram", "box", "pie", "heatmap")
PALETTE = ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#CC79A7", "#56B4E9", "#F0E442", "#999999"]      # Okabe-Ito colour-blind-safe
AGGS = ("sum", "mean", "median", "min", "max", "count")


# ============================================================================================================ ANA015
def recommend(fr: Frame, *, goal: str | None = None, max_items: int = 12) -> dict:
    """Ranked chart recommendations.  ``goal`` may be distribution, comparison, trend, relationship, composition or None (all)."""
    if goal not in (None, "distribution", "comparison", "trend", "relationship", "composition"):
        raise ValidationError("goal must be distribution, comparison, trend, relationship or composition")
    nums, cats, dates = fr.numeric_columns(), [c for c in fr.categorical_columns(40)], fr.date_columns()
    recs: list[dict] = []

    def add(g, ctype, title, why, spec, score, cautions=None):
        if goal and goal != g:
            return
        recs.append({"goal": g, "chart": ctype, "title": title, "why": why, "spec": {"type": ctype, "title": title, **spec}, "score": score, "cautions": cautions or []})
    for c in nums[:12]:
        x = fr.numeric(c)
        if len(x) < 8:
            continue
        sk = nm.skewness(x) or 0
        add("distribution", "histogram", f"Distribution of {c}", "a histogram shows the shape, spread and any gaps or outliers of a single numeric measure", {"x": c}, 0.85 - 0.01 * nums.index(c),
            ["strong right skew: consider plotting on a log scale or reporting the median"] if sk > 1.5 else [])
    for c in cats[:6]:
        k = len({v for v in fr.col(c) if v is not None})
        if 2 <= k <= 6 and goal in (None, "composition"):
            pass
        if k >= 2:
            ctype = "bar" if k <= 12 else "hbar"
            add("comparison", ctype, f"Number of rows by {c}", "a bar chart of counts is the clearest way to compare category sizes" + (" (the top 15 are shown)" if k > 15 else ""),
                {"x": c, "agg": "count", "top_n": 15, "sort": "desc"}, 0.7, ["many categories: only the largest are drawn"] if k > 15 else [])
        if 2 <= k <= 5:
            add("composition", "pie", f"Share of rows by {c}", "with five or fewer parts a pie shows how a whole divides; for more parts or precise comparison use bars", {"x": c, "agg": "count"}, 0.45, ["pie charts are hard to compare precisely; label every slice with its percentage"])
    for c in cats[:5]:
        for n in nums[:5]:
            k = len({v for v in fr.col(c) if v is not None})
            if 2 <= k <= 30:
                add("comparison", "bar" if k <= 10 else "hbar", f"Average {n} by {c}", "comparing a numeric measure across categories: bars of the mean, with the spread shown in the box plot", {"x": c, "y": n, "agg": "mean", "sort": "desc", "top_n": 20}, 0.75)
                if k <= 12:
                    add("distribution", "box", f"{n} by {c}", "a box plot per group shows medians, spread and outliers - more honest than bars of means", {"x": c, "y": n}, 0.72)
    for d in dates[:2]:
        for n in nums[:6]:
            s = None
            try:
                s = ts.series_from_frame(fr, d, n, period="month", how="sum")
            except ValidationError:
                continue
            if s["n_periods"] >= 6:
                add("trend", "line", f"{n} over time (monthly total)", "a line chart is the standard way to show change over time; points are joined because the x-axis is ordered", {"x": d, "y": n, "agg": "sum", "period": "month"}, 0.9,
                    [f"{s['gaps_filled']} month(s) have no rows and are drawn as zero"] if s["gaps_filled"] else [])
        if nums and goal in (None, "trend"):
            add("trend", "line", f"Number of rows per month ({d})", "activity over time", {"x": d, "agg": "count", "period": "month"}, 0.6)
    pairs = []
    for i, a in enumerate(nums[:10]):
        for b in nums[i + 1:10]:
            x, y = fr.numeric_pairs(a, b)
            if len(x) >= 10:
                r = nm.pearson_r(x, y)
                if r is not None:
                    pairs.append((abs(r), a, b, r))
    for ar, a, b, r in sorted(pairs, reverse=True)[:4]:
        add("relationship", "scatter", f"{b} against {a}", f"two numeric measures: a scatter plot shows the relationship (r = {r:.2f}); a fitted line is added", {"x": a, "y": b, "fit": True}, 0.55 + 0.35 * ar)
    if len(nums) >= 3:
        add("relationship", "heatmap", "Correlation heatmap", "with three or more numeric columns a heatmap summarises every pairwise correlation at once", {"columns": nums[:15]}, 0.6)
    if len(cats) >= 2:
        a, b = cats[0], cats[1]
        ka, kb = len({v for v in fr.col(a) if v is not None}), len({v for v in fr.col(b) if v is not None})
        if ka <= 12 and kb <= 8:
            add("composition", "stacked_bar", f"{a} split by {b}", "stacked bars show both the total per category and how each total is divided", {"x": a, "group": b, "agg": "count"}, 0.5)
            add("comparison", "grouped_bar", f"{a} by {b} (side by side)", "grouped bars make the parts easy to compare with one another", {"x": a, "group": b, "agg": "count"}, 0.5)
    recs.sort(key=lambda r: -r["score"])
    seen, out = set(), []
    for r in recs:
        key = (r["chart"], r["title"])
        if key not in seen:
            seen.add(key)
            out.append(r)
    guidance = ["Start the bar-chart axis at zero; truncating it exaggerates differences.", "Use at most one message per chart and put it in the title.", "Avoid dual-axis charts; they invite false correlations.",
                "Label units (KES, %, students) on the axis."]
    return {"recommendations": out[:max_items], "dataset": {"rows": fr.nrows, "numeric": len(nums), "categorical": len(cats), "dates": len(dates)}, "guidance": guidance}


# ============================================================================================================ ANA016 data builder
def _agg(vals: list[float], how: str) -> float | None:
    if how == "count":
        return float(len(vals))
    return ts.agg(vals, how) if vals else None


def build(fr: Frame, spec: dict) -> dict:
    t = spec.get("type")
    if t not in CHART_TYPES:
        raise ValidationError(f"chart type must be one of {CHART_TYPES}")
    how = spec.get("agg", "sum" if spec.get("y") else "count")
    if how not in AGGS:
        raise ValidationError(f"agg must be one of {AGGS}")
    data: dict = {"type": t, "title": spec.get("title") or "", "x_label": spec.get("x_label") or spec.get("x") or "", "y_label": spec.get("y_label") or "", "notes": []}
    if t == "histogram":
        x = fr.numeric(spec["x"])
        if not x:
            raise ValidationError("no numeric values to plot")
        h = nm.histogram(x, spec.get("bins"))
        data.update({"edges": h["edges"], "counts": h["counts"], "y_label": spec.get("y_label") or "Frequency", "n": len(x), "mean": nm.mean(x), "median": nm.median(x)})
    elif t == "box":
        y, xg = spec["y"], spec.get("x")
        groups = defaultdict(list)
        if xg:
            for g, v in zip(fr.col(xg), fr.col(y)):
                if g is not None and safe_float(v) is not None:
                    groups[str(g)].append(float(v))
        else:
            groups[y] = fr.numeric(y)
        boxes = []
        for g, v in sorted(groups.items()):
            if len(v) < 5:
                data["notes"].append(f"group '{g}' has fewer than 5 values and is not drawn")
                continue
            s = sorted(v)
            q1, q3 = nm.quantile(s, .25), nm.quantile(s, .75)
            iqr = q3 - q1
            lo = min((val for val in s if val >= q1 - 1.5 * iqr), default=s[0])
            hi = max((val for val in s if val <= q3 + 1.5 * iqr), default=s[-1])
            boxes.append({"label": g, "q1": q1, "median": nm.quantile(s, .5), "q3": q3, "whisker_low": lo, "whisker_high": hi, "outliers": [val for val in s if val < lo or val > hi][:40], "n": len(v)})
        if not boxes:
            raise ValidationError("no group has enough values for a box plot")
        data.update({"boxes": boxes, "y_label": spec.get("y_label") or y})
    elif t == "scatter":
        x, y = fr.numeric_pairs(spec["x"], spec["y"])
        if len(x) < 3:
            raise ValidationError("need at least 3 complete pairs")
        pts = list(zip(x, y))
        if len(pts) > 3000:
            step = len(pts) / 3000
            pts = [pts[int(i * step)] for i in range(3000)]
            data["notes"].append(f"{len(x)} points; a systematic sample of 3000 is drawn")
        data.update({"points": pts, "y_label": spec.get("y_label") or spec["y"], "n": len(x), "r": nm.pearson_r(x, y)})
        if spec.get("fit"):
            f = nm.ols_simple(x, y)
            if f:
                data["fit"] = {"intercept": f["intercept"], "slope": f["slope"], "r2": f["r2"]}
    elif t == "heatmap":
        cols = spec.get("columns") or fr.numeric_columns()[:15]
        if len(cols) < 2:
            raise ValidationError("a heatmap needs at least two numeric columns")
        from .describe import correlation_matrix
        cm = correlation_matrix(fr, cols)
        data.update({"labels": cols, "matrix": cm["matrix"], "y_label": "", "value_label": "Pearson r"})
    elif t in ("line", "area"):
        if spec.get("x") in fr.date_columns():
            s = ts.series_from_frame(fr, spec["x"], spec.get("y"), period=spec.get("period", "month"), how=how if spec.get("y") else "count", fill_gaps=True)
            series = [{"name": spec.get("y") or "rows", "values": s["values"]}]
            if spec.get("group"):
                series = []
                gv = [g for g, _ in Counter(fr.col(spec["group"])).most_common(6) if g is not None]
                for g in gv:
                    ss = ts.series_from_frame(fr, spec["x"], spec.get("y"), period=spec.get("period", "month"), how=how if spec.get("y") else "count", group_value=(spec["group"], g))
                    full = {k: v for k, v in zip(ss["keys"], ss["values"])}
                    series.append({"name": str(g), "values": [full.get(k, 0.0 if how in ("sum", "count") else None) for k in s["keys"]]})
            data.update({"labels": s["labels"], "series": series, "y_label": spec.get("y_label") or (spec.get("y") or "rows") + f" ({how} per {spec.get('period', 'month')})"})
            if s["gaps_filled"]:
                data["notes"].append(f"{s['gaps_filled']} period(s) without data")
        else:
            xi = fr.index(spec["x"])
            labels = [str(v) for v in fr.cols[xi]]
            ys = spec.get("y")
            if not ys:
                raise ValidationError("a line chart needs y")
            data.update({"labels": labels[:500], "series": [{"name": ys, "values": [safe_float(v) for v in fr.col(ys)][:500]}], "y_label": spec.get("y_label") or ys})
    else:                                                  # bar family and pie
        xg = spec["x"]
        yv = spec.get("y")
        if how != "count" and not yv:
            raise ValidationError(f"agg '{how}' needs a y column")
        gcol = spec.get("group")
        cats = defaultdict(lambda: defaultdict(list))
        xi, yi = fr.index(xg), fr.index(yv) if yv else None
        gi = fr.index(gcol) if gcol else None
        for r in range(fr.nrows):
            c = fr.cols[xi][r]
            if c is None:
                continue
            if yi is not None:
                v = safe_float(fr.cols[yi][r])
                if v is None:
                    continue
            else:
                v = 1.0
            cats[c][fr.cols[gi][r] if gi is not None else None].append(v)
        def total(c):
            return _agg([v for vs in cats[c].values() for v in vs], how) or 0.0
        order = sorted(cats, key=lambda c: (-total(c), str(c))) if spec.get("sort", "desc") == "desc" else sorted(cats, key=lambda c: (total(c), str(c))) if spec.get("sort") == "asc" else sorted(cats, key=lambda c: str(c))
        top = int(spec.get("top_n", 20))
        if len(order) > top:
            data["notes"].append(f"{len(order) - top} smaller categories are not shown")
            order = order[:top]
        if t == "pie":
            vals = [(str(c), total(c)) for c in order]
            if len(vals) > 6:
                raise ValidationError("pie charts are limited to 6 slices; use a bar chart")
            if any(v < 0 for _, v in vals):
                raise ValidationError("pie charts cannot show negative values")
            data.update({"slices": vals, "total": sum(v for _, v in vals)})
        elif gcol:
            gl = sorted({g for c in order for g in cats[c]}, key=str)
            if len(gl) > 8:
                raise ValidationError("grouped charts are limited to 8 groups")
            data.update({"labels": [str(c) for c in order], "series": [{"name": str(g), "values": [_agg(cats[c].get(g, []), how) or 0.0 for c in order]} for g in gl]})
        else:
            data.update({"labels": [str(c) for c in order], "series": [{"name": yv or "count", "values": [total(c) for c in order]}]})
        data["y_label"] = spec.get("y_label") or (f"{how} of {yv}" if yv else "Number of rows")
    data["description"] = describe(data)
    return data


def describe(d: dict) -> str:
    """Text alternative for screen readers and reports - states the extremes so the chart is usable without sight."""
    t = d["type"]
    if t == "histogram":
        i = max(range(len(d["counts"])), key=lambda k: d["counts"][k])
        return f"Histogram of {d['x_label']} for {d['n']} values; mean {d['mean']:.4g}, median {d['median']:.4g}; the tallest bar covers {d['edges'][i]:.4g} to {d['edges'][i + 1]:.4g} with {d['counts'][i]} values."
    if t == "box":
        return "Box plot: " + "; ".join(f"{b['label']}: median {b['median']:.4g}, middle half {b['q1']:.4g} to {b['q3']:.4g}, {len(b['outliers'])} outlier(s)" for b in d["boxes"][:8])
    if t == "scatter":
        return f"Scatter plot of {d['y_label']} against {d['x_label']} for {d['n']} points" + (f"; correlation r = {d['r']:.2f}" if d.get("r") is not None else "") + "."
    if t == "heatmap":
        return f"Heatmap of correlations among {len(d['labels'])} variables."
    if t == "pie":
        return "Pie chart: " + "; ".join(f"{n} {100 * v / d['total']:.1f}%" for n, v in d["slices"]) + "."
    s = d["series"]
    parts = []
    for ser in s[:4]:
        vals = [(l, v) for l, v in zip(d["labels"], ser["values"]) if v is not None]
        if vals:
            hi, lo = max(vals, key=lambda p: p[1]), min(vals, key=lambda p: p[1])
            parts.append(f"{ser['name']}: highest {hi[1]:.4g} at {hi[0]}, lowest {lo[1]:.4g} at {lo[0]}")
    return f"{d['type'].replace('_', ' ').title()} chart with {len(d['labels'])} categories or periods. " + "; ".join(parts) + "."


# ============================================================================================================ SVG renderer
def nice_ticks(lo: float, hi: float, target: int = 5) -> list[float]:
    if lo == hi:
        lo, hi = lo - 1, hi + 1
    raw = (hi - lo) / max(1, target)
    mag = 10 ** math.floor(math.log10(raw))
    for m in (1, 2, 2.5, 5, 10):
        if raw <= m * mag:
            step = m * mag
            break
    start = math.floor(lo / step) * step
    ticks, v = [], start
    while v <= hi + step * 0.5 and len(ticks) < 40:
        ticks.append(round(v, 10))
        v += step
    return ticks


def fmt(v: float) -> str:
    if v is None:
        return ""
    a = abs(v)
    if a >= 1e9:
        return f"{v / 1e9:.3g}B"
    if a >= 1e6:
        return f"{v / 1e6:.3g}M"
    if a >= 1e4:
        return f"{v / 1e3:.3g}k"
    if a != 0 and a < 0.01:
        return f"{v:.2g}"
    return f"{v:.4g}"


def _color(i: int) -> str:
    return PALETTE[i % len(PALETTE)]


def render_svg(d: dict, *, width: int = 720, height: int = 420) -> str:
    t = d["type"]
    W, H = width, height
    ml, mr, mt, mb = 64, 20, 46, 64
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-labelledby="t d" font-family="Helvetica, Arial, sans-serif" font-size="12">',
           f'<title id="t">{escape(d.get("title") or t)}</title><desc id="d">{escape(d.get("description", ""))}</desc>', f'<rect width="{W}" height="{H}" fill="#ffffff"/>']
    if d.get("title"):
        out.append(f'<text x="{W / 2}" y="24" text-anchor="middle" font-size="15" font-weight="bold" fill="#222">{escape(d["title"])}</text>')
    pw, ph = W - ml - mr, H - mt - mb

    def axes_y(lo, hi, label):
        ticks = nice_ticks(lo, hi)
        lo2, hi2 = min(ticks[0], lo), max(ticks[-1], hi)
        sy = lambda v: mt + ph - (v - lo2) / (hi2 - lo2) * ph if hi2 != lo2 else mt + ph / 2
        for tk in ticks:
            y = sy(tk)
            out.append(f'<line x1="{ml}" x2="{ml + pw}" y1="{y:.1f}" y2="{y:.1f}" stroke="#e5e5e5"/><text x="{ml - 6}" y="{y + 4:.1f}" text-anchor="end" fill="#444">{escape(fmt(tk))}</text>')
        out.append(f'<line x1="{ml}" x2="{ml}" y1="{mt}" y2="{mt + ph}" stroke="#888"/><line x1="{ml}" x2="{ml + pw}" y1="{mt + ph}" y2="{mt + ph}" stroke="#888"/>')
        if label:
            out.append(f'<text transform="translate(16 {mt + ph / 2}) rotate(-90)" text-anchor="middle" fill="#333">{escape(label)}</text>')
        return sy, lo2, hi2

    def legend(names):
        if len(names) < 2:
            return
        x = ml
        for i, n in enumerate(names):
            out.append(f'<rect x="{x}" y="{H - 16}" width="10" height="10" fill="{_color(i)}"/><text x="{x + 14}" y="{H - 7}" fill="#333">{escape(str(n))[:24]}</text>')
            x += 28 + 7 * min(24, len(str(n)))
    if t in ("bar", "grouped_bar", "stacked_bar", "hbar"):
        labels, series = d["labels"], d["series"]
        k = len(labels)
        if t == "hbar":
            ml2 = max(80, min(220, 7 * max(len(l) for l in labels) + 12))
            pw2 = W - ml2 - mr
            vmax = max([v for s in series for v in s["values"] if v is not None] + [0])
            vmin = min([v for s in series for v in s["values"] if v is not None] + [0])
            ticks = nice_ticks(vmin, vmax)
            lo2, hi2 = min(ticks[0], vmin), max(ticks[-1], vmax)
            sx = lambda v: ml2 + (v - lo2) / (hi2 - lo2) * pw2 if hi2 != lo2 else ml2
            for tk in ticks:
                out.append(f'<line x1="{sx(tk):.1f}" x2="{sx(tk):.1f}" y1="{mt}" y2="{mt + ph}" stroke="#e5e5e5"/><text x="{sx(tk):.1f}" y="{mt + ph + 16}" text-anchor="middle" fill="#444">{escape(fmt(tk))}</text>')
            bh = ph / max(1, k)
            for i, l in enumerate(labels):
                v = series[0]["values"][i] or 0
                x0, x1 = sx(min(0, v)), sx(max(0, v))
                out.append(f'<rect x="{x0:.1f}" y="{mt + i * bh + bh * 0.15:.1f}" width="{max(0.5, x1 - x0):.1f}" height="{bh * 0.7:.1f}" fill="{_color(0)}"><title>{escape(l)}: {fmt(v)}</title></rect>')
                out.append(f'<text x="{ml2 - 6}" y="{mt + i * bh + bh / 2 + 4:.1f}" text-anchor="end" fill="#333">{escape(l)[:34]}</text>')
            out.append(f'<text x="{ml2 + pw2 / 2}" y="{H - 8}" text-anchor="middle" fill="#333">{escape(d.get("y_label", ""))}</text>')
        else:
            stacked = t == "stacked_bar"
            vals_all = [v or 0 for s in series for v in s["values"]]
            if stacked:
                tot = [sum((s["values"][i] or 0) for s in series) for i in range(k)]
                vmax, vmin = max(tot + [0]), min(0, min(vals_all))
            else:
                vmax, vmin = max(vals_all + [0]), min(vals_all + [0])
            sy, lo2, hi2 = axes_y(vmin, vmax, d.get("y_label", ""))
            bw = pw / max(1, k)
            n = len(series)
            for i, l in enumerate(labels):
                base = 0.0
                for j, s in enumerate(series):
                    v = s["values"][i] or 0
                    if stacked:
                        y0, y1 = sy(base), sy(base + v)
                        x, w = ml + i * bw + bw * 0.15, bw * 0.7
                        base += v
                    else:
                        w = bw * 0.7 / n
                        x = ml + i * bw + bw * 0.15 + j * w
                        y0, y1 = sy(0), sy(v)
                    out.append(f'<rect x="{x:.1f}" y="{min(y0, y1):.1f}" width="{max(0.5, w):.1f}" height="{max(0.5, abs(y0 - y1)):.1f}" fill="{_color(j)}"><title>{escape(l)} - {escape(s["name"])}: {fmt(v)}</title></rect>')
                if k <= 12 or i % math.ceil(k / 12) == 0:
                    cx_ = ml + i * bw + bw / 2
                    rot = "" if len(l) < 9 else f' transform="rotate(-30 {cx_:.1f} {mt + ph + 16})"'
                    out.append(f'<text x="{cx_:.1f}" y="{mt + ph + 16}" text-anchor="{"middle" if not rot else "end"}" fill="#333"{rot}>{escape(l)[:18]}</text>')
            if d.get("x_label"):
                out.append(f'<text x="{ml + pw / 2}" y="{H - 24}" text-anchor="middle" fill="#333">{escape(d["x_label"])}</text>')
            legend([s["name"] for s in series] if n > 1 else [])
    elif t in ("line", "area"):
        labels, series = d["labels"], d["series"]
        vals_all = [v for s in series for v in s["values"] if v is not None]
        if not vals_all:
            raise ValidationError("no values to plot")
        sy, lo2, hi2 = axes_y(min(vals_all + ([0] if t == "area" else [])), max(vals_all), d.get("y_label", ""))
        k = len(labels)
        sx = lambda i: ml + (i / (k - 1) * pw if k > 1 else pw / 2)
        for j, s in enumerate(series):
            segs, cur = [], []
            for i, v in enumerate(s["values"]):
                if v is None:
                    if cur:
                        segs.append(cur); cur = []
                else:
                    cur.append((sx(i), sy(v)))
            if cur:
                segs.append(cur)
            for seg in segs:
                pts = " ".join(f"{x:.1f},{y:.1f}" for x, y in seg)
                if t == "area":
                    out.append(f'<polygon points="{seg[0][0]:.1f},{sy(0):.1f} {pts} {seg[-1][0]:.1f},{sy(0):.1f}" fill="{_color(j)}" fill-opacity="0.25"/>')
                out.append(f'<polyline points="{pts}" fill="none" stroke="{_color(j)}" stroke-width="2"/>')
                if k <= 40:
                    for x, y in seg:
                        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.5" fill="{_color(j)}"/>')
        step = max(1, math.ceil(k / 10))
        for i in range(0, k, step):
            out.append(f'<text x="{sx(i):.1f}" y="{mt + ph + 16}" text-anchor="middle" fill="#333">{escape(str(labels[i]))[:12]}</text>')
        legend([s["name"] for s in series] if len(series) > 1 else [])
    elif t == "scatter":
        pts = d["points"]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        xt, yt = nice_ticks(min(xs), max(xs)), nice_ticks(min(ys), max(ys))
        xlo, xhi, ylo, yhi = min(xt[0], min(xs)), max(xt[-1], max(xs)), min(yt[0], min(ys)), max(yt[-1], max(ys))
        sx = lambda v: ml + (v - xlo) / (xhi - xlo) * pw if xhi != xlo else ml + pw / 2
        sy = lambda v: mt + ph - (v - ylo) / (yhi - ylo) * ph if yhi != ylo else mt + ph / 2
        for tk in yt:
            out.append(f'<line x1="{ml}" x2="{ml + pw}" y1="{sy(tk):.1f}" y2="{sy(tk):.1f}" stroke="#e5e5e5"/><text x="{ml - 6}" y="{sy(tk) + 4:.1f}" text-anchor="end" fill="#444">{escape(fmt(tk))}</text>')
        for tk in xt:
            out.append(f'<line x1="{sx(tk):.1f}" x2="{sx(tk):.1f}" y1="{mt}" y2="{mt + ph}" stroke="#f0f0f0"/><text x="{sx(tk):.1f}" y="{mt + ph + 16}" text-anchor="middle" fill="#444">{escape(fmt(tk))}</text>')
        out.append(f'<line x1="{ml}" x2="{ml}" y1="{mt}" y2="{mt + ph}" stroke="#888"/><line x1="{ml}" x2="{ml + pw}" y1="{mt + ph}" y2="{mt + ph}" stroke="#888"/>')
        for x, y in pts:
            out.append(f'<circle cx="{sx(x):.1f}" cy="{sy(y):.1f}" r="3" fill="{_color(0)}" fill-opacity="0.55"/>')
        if d.get("fit"):
            f = d["fit"]
            out.append(f'<line x1="{sx(xlo):.1f}" y1="{sy(f["intercept"] + f["slope"] * xlo):.1f}" x2="{sx(xhi):.1f}" y2="{sy(f["intercept"] + f["slope"] * xhi):.1f}" stroke="{_color(3)}" stroke-width="2"/>')
            out.append(f'<text x="{ml + pw - 4}" y="{mt + 14}" text-anchor="end" fill="{_color(3)}">y = {f["intercept"]:.3g} + {f["slope"]:.3g}x   R² = {f["r2"]:.2f}</text>' if f.get("r2") is not None else "")
        out.append(f'<text x="{ml + pw / 2}" y="{H - 24}" text-anchor="middle" fill="#333">{escape(d.get("x_label", ""))}</text>')
        out.append(f'<text transform="translate(16 {mt + ph / 2}) rotate(-90)" text-anchor="middle" fill="#333">{escape(d.get("y_label", ""))}</text>')
    elif t == "histogram":
        e, c = d["edges"], d["counts"]
        sy, lo2, hi2 = axes_y(0, max(c), d.get("y_label", "Frequency"))
        xlo, xhi = e[0], e[-1]
        sx = lambda v: ml + (v - xlo) / (xhi - xlo) * pw if xhi != xlo else ml + pw / 2
        for i, cnt in enumerate(c):
            x0, x1 = (sx(e[i]), sx(e[i + 1])) if xhi != xlo else (ml + pw * 0.4, ml + pw * 0.6)
            out.append(f'<rect x="{x0 + 0.5:.1f}" y="{sy(cnt):.1f}" width="{max(0.5, x1 - x0 - 1):.1f}" height="{sy(0) - sy(cnt):.1f}" fill="{_color(0)}"><title>{fmt(e[i])} to {fmt(e[i + 1])}: {cnt}</title></rect>')
        for tk in nice_ticks(xlo, xhi):
            if xlo <= tk <= xhi:
                out.append(f'<text x="{sx(tk):.1f}" y="{mt + ph + 16}" text-anchor="middle" fill="#444">{escape(fmt(tk))}</text>')
        out.append(f'<line x1="{sx(d["mean"]):.1f}" x2="{sx(d["mean"]):.1f}" y1="{mt}" y2="{mt + ph}" stroke="{_color(3)}" stroke-dasharray="5 3"/><text x="{sx(d["mean"]) + 4:.1f}" y="{mt + 12}" fill="{_color(3)}">mean {fmt(d["mean"])}</text>')
        out.append(f'<text x="{ml + pw / 2}" y="{H - 24}" text-anchor="middle" fill="#333">{escape(d.get("x_label", ""))}</text>')
    elif t == "box":
        boxes = d["boxes"]
        allv = [b["whisker_low"] for b in boxes] + [b["whisker_high"] for b in boxes] + [o for b in boxes for o in b["outliers"]]
        sy, lo2, hi2 = axes_y(min(allv), max(allv), d.get("y_label", ""))
        bw = pw / len(boxes)
        for i, b in enumerate(boxes):
            cx, half = ml + i * bw + bw / 2, min(30, bw * 0.3)
            out.append(f'<line x1="{cx:.1f}" x2="{cx:.1f}" y1="{sy(b["whisker_low"]):.1f}" y2="{sy(b["whisker_high"]):.1f}" stroke="#555"/>')
            out.append(f'<rect x="{cx - half:.1f}" y="{sy(b["q3"]):.1f}" width="{2 * half:.1f}" height="{sy(b["q1"]) - sy(b["q3"]):.1f}" fill="{_color(i)}" fill-opacity="0.5" stroke="#333"><title>{escape(b["label"])}: median {fmt(b["median"])}, n = {b["n"]}</title></rect>')
            out.append(f'<line x1="{cx - half:.1f}" x2="{cx + half:.1f}" y1="{sy(b["median"]):.1f}" y2="{sy(b["median"]):.1f}" stroke="#111" stroke-width="2"/>')
            for o in b["outliers"]:
                out.append(f'<circle cx="{cx:.1f}" cy="{sy(o):.1f}" r="2.5" fill="none" stroke="#333"/>')
            out.append(f'<text x="{cx:.1f}" y="{mt + ph + 16}" text-anchor="middle" fill="#333">{escape(b["label"])[:16]}</text>')
    elif t == "pie":
        cx, cy, r = W / 2 - 80, mt + ph / 2, min(ph, pw) / 2 - 8
        total, ang = d["total"] or 1, -math.pi / 2
        for i, (n, v) in enumerate(d["slices"]):
            a2 = ang + 2 * math.pi * v / total
            large = 1 if a2 - ang > math.pi else 0
            if len(d["slices"]) == 1:
                out.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{_color(i)}"/>')
            else:
                out.append(f'<path d="M{cx:.1f},{cy:.1f} L{cx + r * math.cos(ang):.1f},{cy + r * math.sin(ang):.1f} A{r:.1f},{r:.1f} 0 {large} 1 {cx + r * math.cos(a2):.1f},{cy + r * math.sin(a2):.1f} Z" fill="{_color(i)}" stroke="#fff"><title>{escape(n)}: {100 * v / total:.1f}%</title></path>')
            out.append(f'<rect x="{cx + r + 30}" y="{mt + 20 + i * 22}" width="12" height="12" fill="{_color(i)}"/><text x="{cx + r + 48}" y="{mt + 30 + i * 22}" fill="#333">{escape(n)[:24]} - {100 * v / total:.1f}%</text>')
            ang = a2
    elif t == "heatmap":
        labels, m = d["labels"], d["matrix"]
        k = len(labels)
        cell = min(pw, ph) / k
        ox, oy = ml + 40, mt + 10
        for i in range(k):
            for j in range(k):
                v = m[i][j]
                if v is None:
                    fill = "#f5f5f5"
                else:
                    a = abs(v)
                    fill = f"rgb({int(255 - a * (255 - 0))},{int(255 - a * (255 - 114))},{int(255 - a * (255 - 178))})" if v >= 0 else f"rgb({int(255 - a * (255 - 213))},{int(255 - a * (255 - 94))},{int(255 - a * (255 - 0))})"
                out.append(f'<rect x="{ox + j * cell:.1f}" y="{oy + i * cell:.1f}" width="{cell:.1f}" height="{cell:.1f}" fill="{fill}" stroke="#fff"><title>{escape(labels[i])} / {escape(labels[j])}: {"n/a" if v is None else f"{v:.2f}"}</title></rect>')
                if cell > 26 and v is not None:
                    out.append(f'<text x="{ox + j * cell + cell / 2:.1f}" y="{oy + i * cell + cell / 2 + 4:.1f}" text-anchor="middle" font-size="10" fill="{"#fff" if abs(v) > 0.6 else "#222"}">{v:.2f}</text>')
            out.append(f'<text x="{ox - 4}" y="{oy + i * cell + cell / 2 + 4:.1f}" text-anchor="end" fill="#333" font-size="10">{escape(labels[i])[:14]}</text>')
            out.append(f'<text transform="translate({ox + i * cell + cell / 2:.1f} {oy + k * cell + 8}) rotate(60)" fill="#333" font-size="10">{escape(labels[i])[:14]}</text>')
    if d.get("notes"):
        out.append(f'<text x="{W - 6}" y="{H - 6}" text-anchor="end" fill="#777" font-size="10">{escape("; ".join(d["notes"]))[:110]}</text>')
    out.append("</svg>")
    return "".join(out)


def chart(fr: Frame, spec: dict, *, width: int = 720, height: int = 420) -> dict:
    data = build(fr, spec)
    return {"spec": spec, "data": data, "svg": render_svg(data, width=width, height=height), "description": data["description"]}
