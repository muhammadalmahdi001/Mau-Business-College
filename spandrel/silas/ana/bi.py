"""ANA019 Business Intelligence Assistant.

* KPI definitions (name, source column, aggregation, filters, unit, direction, target) evaluated on a dataset, with the previous period, change, sparkline and target status.
* ``dashboard`` - evaluates a set of KPI tiles and chart specs in one call (charts rendered by ANA016).
* ``drill``     - a KPI broken down by a dimension with each segment's share of the total, rank and variance to the overall figure.
* ``explain_change`` - why a KPI moved between two periods: for totals, the contribution of every segment to the change; for averages and rates, a Kitagawa decomposition into *rate* effects (segments performing
  differently) and *mix* effects (the segment composition shifting).  Contributions add up exactly to the observed change - a check is returned.
"""
from __future__ import annotations

import datetime as dt
import math
from collections import defaultdict

from ..errors import ValidationError
from . import charts, institution as inst, numeric as nm, timeseries as ts
from .frame import Frame, safe_float

UNITS = ("KES", "%", "count", "days", "score", "")


def validate_kpi(spec: dict) -> dict:
    if not spec.get("name"):
        raise ValidationError("a KPI needs a name")
    agg = spec.get("agg", "sum")
    if agg not in inst.AGGS:
        raise ValidationError(f"agg must be one of {inst.AGGS}")
    if agg != "count" and not spec.get("column"):
        raise ValidationError("a KPI needs a column (except count)")
    if spec.get("direction", "higher") not in ("higher", "lower"):
        raise ValidationError("direction must be higher or lower")
    return {k: spec[k] for k in ("name", "description", "column", "agg", "where", "unit", "direction", "target", "date_column", "success", "tolerance", "format") if k in spec}


def _slice(fr: Frame, date_col: str | None, start: dt.date | None, end: dt.date | None) -> Frame:
    if not date_col or (start is None and end is None):
        return fr
    di = fr.index(date_col)
    keep = []
    for i, d in enumerate(fr.cols[di]):
        if d is None:
            continue
        dd = d.date() if isinstance(d, dt.datetime) else d
        if (start is None or dd >= start) and (end is None or dd <= end):
            keep.append(i)
    return fr.take(keep)


def evaluate_kpi(fr: Frame, spec: dict, *, start: dt.date | None = None, end: dt.date | None = None, previous: tuple[dt.date, dt.date] | None = None, spark_period: str = "month") -> dict:
    spec = validate_kpi(spec)
    dc = spec.get("date_column")
    cur = _slice(fr, dc, start, end)
    v = inst.kpi_value(cur, spec)
    out = {"name": spec["name"], "value": v, "unit": spec.get("unit"), "rows": cur.nrows, "period": {"from": start.isoformat() if start else None, "to": end.isoformat() if end else None}}
    if previous and dc:
        pv = inst.kpi_value(_slice(fr, dc, previous[0], previous[1]), spec)
        out["previous"] = pv
        out["change"] = None if v is None or pv is None else v - pv
        out["change_pct"] = None if v is None or not pv else 100 * (v - pv) / abs(pv)
        d = spec.get("direction", "higher")
        if out["change"] not in (None, 0):
            out["movement"] = "improving" if (out["change"] > 0) == (d == "higher") else "worsening"
    if spec.get("target") is not None:
        out["status"], att = inst.rag(v, spec["target"], spec.get("direction", "higher"), float(spec.get("tolerance", 0.1)))
        out["target"], out["attainment_pct"] = spec["target"], None if att is None else 100 * att
    if dc and spec.get("agg") in ("sum", "mean", "count", "median", "min", "max") and cur.nrows:
        try:
            s = ts.series_from_frame(cur, dc, spec.get("column"), period=spark_period, how=spec["agg"] if spec.get("column") else "count")
            out["sparkline"] = {"labels": s["labels"][-24:], "values": s["values"][-24:]}
        except ValidationError:
            pass
    return out


def dashboard(fr: Frame, tiles: list[dict], **kw) -> dict:
    if not tiles:
        raise ValidationError("a dashboard needs at least one tile")
    if len(tiles) > 24:
        raise ValidationError("dashboards are limited to 24 tiles")
    out = []
    for t in tiles:
        kind = t.get("kind", "kpi")
        if kind == "kpi":
            out.append({"kind": "kpi", **evaluate_kpi(fr, t["kpi"], **{k: kw.get(k) for k in ("start", "end", "previous") if kw.get(k) is not None})})
        elif kind == "chart":
            c = charts.chart(fr, t["spec"])
            out.append({"kind": "chart", "title": c["data"].get("title"), "svg": c["svg"], "description": c["description"]})
        elif kind == "table":
            if not t.get("by"):
                raise ValidationError("a table tile needs 'by'")
            out.append({"kind": "table", **drill(fr, t["kpi"], t["by"], top=int(t.get("top", 10)))})
        else:
            raise ValidationError("tile kind must be kpi, chart or table")
    return {"tiles": out, "generated_from_rows": fr.nrows}


def drill(fr: Frame, spec: dict, by: str, *, top: int = 20, start=None, end=None) -> dict:
    spec = validate_kpi(spec)
    cur = _slice(fr, spec.get("date_column"), start, end)
    bi = cur.index(by)
    groups = cur.group_indices([cur.names[bi]])
    overall = inst.kpi_value(cur, spec)
    rows = []
    for key, idx in groups.items():
        sub = cur.take(idx)
        val = inst.kpi_value(sub, spec)
        rows.append({"segment": key[0], "value": val, "rows": len(idx), "vs_overall": None if val is None or overall is None else val - overall})
    additive = spec.get("agg") in ("sum", "count", "distinct")
    tot = math.fsum(r["value"] or 0 for r in rows)
    for r in rows:
        r["share_pct"] = 100 * (r["value"] or 0) / tot if additive and tot else None
    rows.sort(key=lambda r: -(r["value"] if r["value"] is not None else -math.inf) if spec.get("direction", "higher") == "higher" else (r["value"] if r["value"] is not None else math.inf))
    for k, r in enumerate(rows, 1):
        r["rank"] = k
    out = {"kpi": spec["name"], "by": by, "overall": overall, "segments": rows[:top], "n_segments": len(rows), "additive": additive}
    if additive and rows:
        out["reading"] = f"{rows[0]['segment']} contributes the most ({rows[0]['share_pct']:.1f}% of the total)"
    return out


def explain_change(fr: Frame, spec: dict, *, date_col: str, period_a: tuple[dt.date, dt.date], period_b: tuple[dt.date, dt.date], by: str) -> dict:
    """Decomposes the change in a KPI between period A and period B across the segments of ``by``."""
    spec = validate_kpi({**spec, "date_column": date_col})
    agg = spec.get("agg", "sum")
    A, B = _slice(fr, date_col, *period_a), _slice(fr, date_col, *period_b)
    if A.nrows == 0 or B.nrows == 0:
        raise ValidationError("one of the periods has no rows")
    va, vb = inst.kpi_value(A, spec), inst.kpi_value(B, spec)
    if va is None or vb is None:
        raise ValidationError("the KPI cannot be computed in both periods")
    seg = sorted({v for v in A.col(by) + B.col(by) if v is not None}, key=str)
    sub_a = {s: A.filter(lambda r, s=s: r[A.names[A.index(by)]] == s) for s in seg}
    sub_b = {s: B.filter(lambda r, s=s: r[B.names[B.index(by)]] == s) for s in seg}
    delta = vb - va
    rows = []
    if agg in ("sum", "count", "distinct"):
        for s in seg:
            xa = inst.kpi_value(sub_a[s], spec) if sub_a[s].nrows else 0.0
            xb = inst.kpi_value(sub_b[s], spec) if sub_b[s].nrows else 0.0
            xa, xb = xa or 0.0, xb or 0.0
            rows.append({"segment": s, "period_a": xa, "period_b": xb, "change": xb - xa, "contribution_pct_of_change": 100 * (xb - xa) / delta if delta else None})
        check = math.fsum(r["change"] for r in rows)
        method = "additive: each segment's change in the total"
        mix = rate = None
    elif agg in ("mean", "rate"):
        na, nb = A.nrows, B.nrows
        mix = rate = 0.0
        for s in seg:
            wa, wb = len(sub_a[s].cols[0]) / na if sub_a[s].nrows else 0.0, len(sub_b[s].cols[0]) / nb if sub_b[s].nrows else 0.0
            ma = inst.kpi_value(sub_a[s], spec) if sub_a[s].nrows else None
            mb = inst.kpi_value(sub_b[s], spec) if sub_b[s].nrows else None
            ma_ = ma if ma is not None else (mb if mb is not None else 0.0)
            mb_ = mb if mb is not None else ma_
            r_eff = (wa + wb) / 2 * (mb_ - ma_)               # Kitagawa: rate effect at the average weight
            m_eff = (wb - wa) * ((ma_ + mb_) / 2)             # mix effect at the average rate
            rate += r_eff
            mix += m_eff
            rows.append({"segment": s, "share_a_pct": 100 * wa, "share_b_pct": 100 * wb, "value_a": ma, "value_b": mb, "rate_effect": r_eff, "mix_effect": m_eff, "total_effect": r_eff + m_eff,
                         "contribution_pct_of_change": 100 * (r_eff + m_eff) / delta if delta else None})
        check = rate + mix
        method = "Kitagawa decomposition: rate effect (segments changed) + mix effect (segment shares changed)"
    else:
        raise ValidationError("explain_change supports sum, count, distinct, mean and rate KPIs")
    rows.sort(key=lambda r: -abs(r.get("change", r.get("total_effect", 0)) or 0))
    top = rows[0] if rows else None
    key = "change" if "change" in (top or {}) else "total_effect"
    text = f"{spec['name']} moved from {va:,.4g} to {vb:,.4g} ({delta:+,.4g}"
    text += f", {100 * delta / abs(va):+.1f}%)" if va else ")"
    if top:
        text += f". The biggest single driver was {top['segment']} ({top[key]:+,.4g})"
    if mix is not None:
        text += f"; overall, {rate:+,.4g} came from segments performing differently and {mix:+,.4g} from the shift in segment mix"
    out = {"kpi": spec["name"], "by": by, "period_a": {"from": period_a[0].isoformat(), "to": period_a[1].isoformat(), "value": va, "rows": A.nrows}, "period_b": {"from": period_b[0].isoformat(), "to": period_b[1].isoformat(), "value": vb, "rows": B.nrows},
           "change": delta, "segments": rows, "method": method, "reconciles": abs(check - delta) <= 1e-6 * max(1.0, abs(delta)), "reconciliation": {"sum_of_parts": check, "observed_change": delta}, "explanation": text + "."}
    if mix is not None:
        out["rate_effect_total"], out["mix_effect_total"] = rate, mix
    return out
