"""The registry of analyses: every ANA computation as a named, parameter-checked, *pure* function of (dataset, params).

The engine (store + audit + metering) and the reproducibility bundle (ANA030) both call through this table, so an analysis run through the API and the same analysis replayed from an exported bundle on another machine
execute exactly the same code on exactly the same data.  Runners are deterministic unless flagged otherwise (``deterministic=False`` for model-assisted ones); sampling is seeded.  Parameter errors raise
``ValidationError`` with the name of the offending parameter.
"""
from __future__ import annotations

import datetime as dt
import random
from dataclasses import dataclass
from typing import Any, Callable

from ..errors import ValidationError
from . import academic, bi, charts, compare, datadoc, describe, finance, forecast, formulas, insights as ins, institution, nlq, patterns, quality, recommend, sqlq, stat_tests, timeseries, transform, trends
from .frame import Frame

ENGINE_VERSION = "ana-4.0.0"


@dataclass
class Runner:
    kind: str
    feature: str
    fn: Callable[[Frame | None, dict, dict], dict]
    deterministic: bool = True
    needs_dataset: bool = True
    max_rows: int = 500_000
    summary: str = ""


REGISTRY: dict[str, Runner] = {}


def runner(kind: str, feature: str, *, deterministic: bool = True, needs_dataset: bool = True, max_rows: int = 500_000, summary: str = ""):
    def deco(fn):
        REGISTRY[kind] = Runner(kind, feature, fn, deterministic, needs_dataset, max_rows, summary or (fn.__doc__ or "").strip().split("\n")[0])
        return fn
    return deco


def need(params: dict, *keys: str) -> None:
    for k in keys:
        if params.get(k) in (None, "", []):
            raise ValidationError(f"parameter '{k}' is required")


def d(s) -> dt.date:
    try:
        return dt.date.fromisoformat(str(s)[:10])
    except ValueError:
        raise ValidationError(f"'{s}' is not a date (use YYYY-MM-DD)")


def span(v, name) -> tuple[dt.date, dt.date]:
    if not isinstance(v, (list, tuple)) or len(v) != 2:
        raise ValidationError(f"{name} must be [start, end] as YYYY-MM-DD")
    a, b = d(v[0]), d(v[1])
    if a > b:
        raise ValidationError(f"{name}: start is after end")
    return a, b


def sample_frame(fr: Frame, spec: dict | None) -> Frame:
    """Deterministic row sample requested by the caller (recorded with the run so it can be reproduced)."""
    if not spec:
        return fr
    n = int(spec.get("n", 0))
    if n < 1:
        raise ValidationError("sample.n must be at least 1")
    if n >= fr.nrows:
        return fr
    rnd = random.Random(int(spec.get("seed", 12345)))
    return fr.take(sorted(rnd.sample(range(fr.nrows), n)))


# ------------------------------------------------------------------------------------------------------------ ANA007 / ANA008-010
@runner("describe", "ANA007")
def _describe(fr, p, ctx):
    """Descriptive statistics for every column (or the chosen ones)."""
    return describe.describe_frame(fr, p.get("columns"))


@runner("group_describe", "ANA007")
def _gdesc(fr, p, ctx):
    need(p, "value", "by")
    return describe.group_describe(fr, p["value"], list(p["by"]) if isinstance(p["by"], list) else [p["by"]], stats=p.get("stats"))


@runner("frequency", "ANA007")
def _freq(fr, p, ctx):
    need(p, "column")
    return describe.frequency_table(fr, p["column"], top=int(p.get("top", 50)), bins=p.get("bins"))


@runner("crosstab", "ANA007")
def _xtab(fr, p, ctx):
    need(p, "a", "b")
    return describe.crosstab(fr, p["a"], p["b"], normalize=p.get("normalize"))


@runner("correlation", "ANA007")
def _corr(fr, p, ctx):
    return describe.correlation_matrix(fr, p.get("columns"), method=p.get("method", "pearson"))


@runner("quality", "ANA008")
def _quality(fr, p, ctx):
    ref = d(p["today"]) if p.get("today") else None
    return quality.assess_quality(fr, key=p.get("key"), expected_ranges={k: tuple(v) for k, v in (p.get("expected_ranges") or {}).items()}, today=ref)


@runner("missing", "ANA009")
def _missing(fr, p, ctx):
    return quality.missing_analysis(fr)


@runner("outliers", "ANA010", max_rows=200_000)
def _outliers(fr, p, ctx):
    return quality.detect_outliers(fr, p.get("columns"), methods=p.get("methods"), iqr_k=float(p.get("iqr_k", 1.5)), z_threshold=float(p.get("z_threshold", 3.5)), multivariate=bool(p.get("multivariate", False)), group_by=p.get("group_by"))


@runner("patterns", "ANA011", max_rows=150_000)
def _patterns(fr, p, ctx):
    return patterns.recognise_patterns(fr, include=p.get("include"), limit=int(p.get("limit", 40)))


@runner("clusters", "ANA011", max_rows=150_000)
def _clusters(fr, p, ctx):
    return patterns.find_clusters(fr, p.get("columns"), k=p.get("k"), max_k=int(p.get("max_k", 6)))


# ------------------------------------------------------------------------------------------------------------ ANA012-014
@runner("trend", "ANA012")
def _trend(fr, p, ctx):
    need(p, "value_col")
    g = (p["group"]["column"], p["group"]["value"]) if p.get("group") else None
    return trends.analyse_trend(fr, date_col=p.get("date_col"), value_col=p["value_col"], period=p.get("period", "month"), how=p.get("how", "sum"), window=p.get("window"), group=g)


@runner("compare_groups", "ANA013")
def _cg(fr, p, ctx):
    need(p, "value", "by")
    return compare.compare_groups(fr, p["value"], p["by"], groups=p.get("groups"), alpha=float(p.get("alpha", 0.05)))


@runner("compare_proportions", "ANA013")
def _cp(fr, p, ctx):
    need(p, "outcome", "by")
    return compare.compare_proportions(fr, p["outcome"], p["by"], success=p.get("success", True), alpha=float(p.get("alpha", 0.05)))


@runner("compare_periods", "ANA013")
def _cper(fr, p, ctx):
    need(p, "value", "date_col", "period_a", "period_b")
    a, b = span(p["period_a"], "period_a"), span(p["period_b"], "period_b")
    return compare.compare_periods(fr, p["value"], p["date_col"], (a[0].isoformat(), a[1].isoformat()), (b[0].isoformat(), b[1].isoformat()), how=p.get("how", "sum"))


@runner("benchmark", "ANA013")
def _bench(fr, p, ctx):
    need(p, "value", "entity_col", "entity")
    return compare.benchmark(fr, p["value"], p["entity_col"], p["entity"], higher_is_better=bool(p.get("higher_is_better", True)), how=p.get("how", "mean"))


@runner("forecast", "ANA014")
def _forecast(fr, p, ctx):
    need(p, "date_col")
    hf = None
    if p.get("use_hf"):
        hub = ctx.get("hub")
        hf = forecast.HFTimeSeriesForecaster(hub=hub)
    g = (p["group"]["column"], p["group"]["value"]) if p.get("group") else None
    res = forecast.forecast_frame(fr, date_col=p["date_col"], value_col=p.get("value_col"), period=p.get("period", "month"), how=p.get("how", "sum" if p.get("value_col") else "count"), horizon=int(p.get("horizon", 6)),
                                  methods=p.get("methods"), level=float(p.get("level", 0.95)), hf=hf, group=g)
    return res


REGISTRY["forecast"].deterministic = True


# ------------------------------------------------------------------------------------------------------------ ANA015-016
@runner("chart_recommend", "ANA015")
def _crec(fr, p, ctx):
    return charts.recommend(fr, goal=p.get("goal"), max_items=int(p.get("max_items", 12)))


@runner("chart", "ANA016")
def _chart(fr, p, ctx):
    need(p, "spec")
    return charts.chart(fr, p["spec"], width=int(p.get("width", 720)), height=int(p.get("height", 420)))


# ------------------------------------------------------------------------------------------------------------ ANA006, ANA005, ANA018
@runner("stat_test", "ANA006")
def _stat(fr, p, ctx):
    need(p, "test")
    return stat_tests.run_test(fr, p["test"], p.get("params") or {k: v for k, v in p.items() if k != "test"})


@runner("sql", "ANA005")
def _sql(fr, p, ctx):
    need(p, "sql")
    sb = sqlq.SqlSandbox()
    try:
        t = sb.load(ctx.get("dataset_name") or "data", fr)
        extra = {}
        for spec in p.get("tables") or []:
            res = ctx.get("resolver")
            if res is None:
                raise ValidationError("additional tables need access to other datasets")
            extra[sb.load(spec.get("name") or spec["dataset_id"], res(spec["dataset_id"]))] = spec["dataset_id"]
        out = sb.run(p["sql"], p.get("params"), max_rows=int(p.get("max_rows", sqlq.MAX_ROWS)))
        out["tables"] = sb.schema()["tables"]
        out["lint"] = sqlq.lint(p["sql"], sb.tables)
        out["explained"] = sqlq.explain_in_words(p["sql"])["summary"]
        if p.get("explain_plan"):
            out["plan"] = sb.plan(p["sql"])
        return out
    finally:
        sb.close()


@runner("sql_check", "ANA005")
def _sqlc(fr, p, ctx):
    need(p, "sql")
    sb = sqlq.SqlSandbox()
    try:
        sb.load(ctx.get("dataset_name") or "data", fr)
        sql = sqlq.validate(p["sql"])
        return {"valid": True, "lint": sqlq.lint(sql, sb.tables), "explained": sqlq.explain_in_words(sql), "schema_check": sqlq.check_against_schema(sql, sb.tables), "plan": sb.plan(sql), "schema": sb.schema()}
    finally:
        sb.close()


@runner("nlq", "ANA018", deterministic=True)
def _nlq(fr, p, ctx):
    need(p, "question")
    use_model = bool(p.get("use_model", False)) and ctx.get("app") is not None and ctx.get("principal") is not None
    return nlq.ask(fr, p["question"], dataset_name=ctx.get("dataset_name") or "data", app=ctx.get("app"), p=ctx.get("principal"), use_model=use_model)


# ------------------------------------------------------------------------------------------------------------ ANA019-022
@runner("kpi", "ANA019")
def _kpi(fr, p, ctx):
    need(p, "kpi")
    prev = span(p["previous"], "previous") if p.get("previous") else None
    return bi.evaluate_kpi(fr, p["kpi"], start=d(p["start"]) if p.get("start") else None, end=d(p["end"]) if p.get("end") else None, previous=prev)


@runner("dashboard", "ANA019")
def _dash(fr, p, ctx):
    need(p, "tiles")
    kw = {}
    for k in ("start", "end"):
        if p.get(k):
            kw[k] = d(p[k])
    if p.get("previous"):
        kw["previous"] = span(p["previous"], "previous")
    return bi.dashboard(fr, p["tiles"], **kw)


@runner("drill", "ANA019")
def _drill(fr, p, ctx):
    need(p, "kpi", "by")
    return bi.drill(fr, p["kpi"], p["by"], top=int(p.get("top", 20)), start=d(p["start"]) if p.get("start") else None, end=d(p["end"]) if p.get("end") else None)


@runner("explain_change", "ANA019")
def _expl(fr, p, ctx):
    need(p, "kpi", "date_col", "period_a", "period_b", "by")
    return bi.explain_change(fr, p["kpi"], date_col=p["date_col"], period_a=span(p["period_a"], "period_a"), period_b=span(p["period_b"], "period_b"), by=p["by"])


@runner("fin_variance", "ANA020")
def _fvar(fr, p, ctx):
    need(p, "line", "budget", "actual")
    return finance.variance(fr, line=p["line"], budget=p["budget"], actual=p["actual"], kind=p.get("kind"), period=p.get("period"), material_pct=float(p.get("material_pct", 10)), material_abs=float(p.get("material_abs", 0)))


@runner("fin_fee_ledger", "ANA020")
def _ffee(fr, p, ctx):
    need(p, "student", "billed", "paid")
    return finance.fee_ledger(fr, student=p["student"], billed=p["billed"], paid=p["paid"], due_date=p.get("due_date"), as_at=d(p["as_at"]) if p.get("as_at") else None, group=p.get("group"))


@runner("fin_lines", "ANA020")
def _flines(fr, p, ctx):
    col = p.get("column") or fr.names[0]
    return {"lines": finance.detect_lines([str(v) for v in fr.col(col) if v is not None][:200])}


@runner("fin_ratios", "ANA020", needs_dataset=False)
def _fratio(fr, p, ctx):
    need(p, "values")
    return finance.ratios(p["values"], days=int(p.get("days", 365)))


@runner("fin_cash", "ANA020", needs_dataset=False)
def _fcash(fr, p, ctx):
    need(p, "flows", "rate")
    return finance.cash_projection([float(x) for x in p["flows"]], float(p["rate"]))


@runner("fin_amortisation", "ANA020", needs_dataset=False)
def _famort(fr, p, ctx):
    need(p, "principal", "annual_rate", "periods")
    return finance.amortisation(float(p["principal"]), float(p["annual_rate"]), int(p["periods"]), per_year=int(p.get("per_year", 12)), start=d(p["start"]) if p.get("start") else None)


@runner("fin_break_even", "ANA020", needs_dataset=False)
def _fbe(fr, p, ctx):
    need(p, "fixed", "price", "variable")
    return finance.break_even(float(p["fixed"]), float(p["price"]), float(p["variable"]), target_profit=float(p.get("target_profit", 0)), expected_units=p.get("expected_units"))


@runner("academic", "ANA021")
def _acad(fr, p, ctx):
    need(p, "mapping")
    return academic.analyse(fr, p["mapping"], scheme=p.get("scheme"), term_order=p.get("term_order"))


@runner("inst_scorecard", "ANA022")
def _iscore(fr, p, ctx):
    need(p, "kpis")
    return institution.scorecard(p["kpis"], fr=fr)


@runner("inst_retention", "ANA022")
def _iret(fr, p, ctx):
    need(p, "student", "term")
    return institution.retention(fr, student=p["student"], term=p["term"], term_order=p.get("term_order"), group=p.get("group"), completed_flag=p.get("completed_flag"))


@runner("inst_enrolment", "ANA022")
def _ienr(fr, p, ctx):
    need(p, "student", "term")
    return institution.enrolment(fr, student=p["student"], term=p["term"], group=p.get("group"), term_order=p.get("term_order"))


@runner("inst_capacity", "ANA022")
def _icap(fr, p, ctx):
    need(p, "unit", "enrolled", "capacity")
    return institution.capacity(fr, unit=p["unit"], enrolled=p["enrolled"], capacity_col=p["capacity"], low=float(p.get("low", 0.5)), high=float(p.get("high", 1.0)))


@runner("inst_portfolio", "ANA022")
def _iport(fr, p, ctx):
    need(p, "programme", "metrics")
    return institution.portfolio(fr, programme=p["programme"], metrics=p["metrics"], size_metric=p.get("size_metric"))


# ------------------------------------------------------------------------------------------------------------ ANA023-029
@runner("explain", "ANA023", needs_dataset=False)
def _explain(fr, p, ctx):
    need(p, "kind", "result")
    from . import explain
    return explain.explain_result(p["kind"], p["result"], alpha=float(p.get("alpha", 0.05)))


@runner("formula_generate", "ANA024")
def _fgen(fr, p, ctx):
    need(p, "intent")
    return formulas.generate(fr, dict(p["intent"]))


@runner("formula_verify", "ANA024")
def _fver(fr, p, ctx):
    need(p, "formula")
    return formulas.verify_formula(fr, p["formula"], p.get("expected"))


@runner("transform_preview", "ANA026")
def _tprev(fr, p, ctx):
    need(p, "steps")
    res = transform.run_pipeline(fr, p["steps"], ctx.get("resolver"))
    return {"log": res["log"], "rows_in": res["rows_in"], "rows_out": res["rows_out"], "columns": res["columns_out"], "preview": res["frame"].preview(int(p.get("preview_rows", 20))), "fingerprint": res["frame"].fingerprint()}


@runner("transform_suggest", "ANA026")
def _tsug(fr, p, ctx):
    return transform.suggest(fr)


@runner("document", "ANA027")
def _doc(fr, p, ctx):
    return datadoc.document(ctx.get("dataset_name") or "Dataset", fr, descriptions=p.get("descriptions"), units=p.get("units"), owner=p.get("owner"), purpose=p.get("purpose"), lineage=ctx.get("lineage"), read_report=ctx.get("read_report"), notes=p.get("notes"), today=d(p["today"]) if p.get("today") else None)


@runner("insights", "ANA028", max_rows=150_000)
def _ins(fr, p, ctx):
    return ins.extract(fr, max_items=int(p.get("max_items", 15)), focus=p.get("focus"), date_col=p.get("date_col"), today=d(p["today"]) if p.get("today") else None)


@runner("recommendations", "ANA029", max_rows=150_000)
def _rec(fr, p, ctx):
    res = ins.extract(fr, max_items=int(p.get("max_items", 15)), focus=p.get("focus"), date_col=p.get("date_col"), today=d(p["today"]) if p.get("today") else None)
    out = recommend.from_insights(res["insights"], quality_score=res["data_quality_score"], context=p.get("context"), max_items=int(p.get("limit", 10)), today=d(p["today"]) if p.get("today") else None)
    out["insights_used"] = [{"id": i["id"], "headline": i["headline"], "importance": i["importance"], "confidence": i["confidence"]} for i in res["insights"]]
    return out


# ------------------------------------------------------------------------------------------------------------ ANA001
@runner("auto", "ANA001", max_rows=150_000)
def _auto(fr, p, ctx):
    """General analysis: choose and run the analyses the data shape calls for, recording the plan."""
    import time
    steps = plan(fr, goal=p.get("goal"), date_col=p.get("date_col"))
    results, log = {}, []
    for st in steps:
        t0 = time.monotonic()
        try:
            r = REGISTRY[st["kind"]].fn(fr, st["params"], ctx)
            results[st["name"]] = r
            log.append({**st, "status": "ok", "ms": round(1000 * (time.monotonic() - t0), 1)})
        except ValidationError as exc:
            log.append({**st, "status": "skipped", "reason": str(exc)})
        except Exception as exc:                                  # a failing step must not hide the others
            log.append({**st, "status": "failed", "reason": f"{type(exc).__name__}: {exc}"})
    head = []
    q = results.get("quality")
    if q:
        head.append(q["summary"])
    if "insights" in results and results["insights"]["insights"]:
        head.append("Top insight: " + results["insights"]["insights"][0]["headline"] + ".")
    return {"plan": log, "results": results, "headline": " ".join(head), "rows": fr.nrows, "columns": fr.ncols, "steps_ok": sum(1 for l in log if l["status"] == "ok"), "steps_skipped": sum(1 for l in log if l["status"] != "ok")}


def plan(fr: Frame, *, goal: str | None = None, date_col: str | None = None) -> list[dict]:
    """The analysis plan for a dataset (also served on its own so the user can see what would run and why)."""
    steps = [{"name": "describe", "kind": "describe", "params": {}, "why": "summarise every column"},
             {"name": "quality", "kind": "quality", "params": {}, "why": "check completeness, duplicates, validity and consistency before trusting any result"},
             {"name": "missing", "kind": "missing", "params": {}, "why": "see where data are missing and whether the gaps look random"}]
    nums, cats, dates = fr.numeric_columns(), fr.categorical_columns(30), fr.date_columns()
    if nums:
        steps.append({"name": "outliers", "kind": "outliers", "params": {"columns": nums[:12]}, "why": "find unusual values to verify"})
    if len(nums) >= 2:
        steps.append({"name": "correlation", "kind": "correlation", "params": {"columns": nums[:15]}, "why": "see which numeric columns move together"})
    dc = date_col or (dates[0] if dates else None)
    if dc and nums and goal in (None, "trend"):
        steps.append({"name": "trend", "kind": "trend", "params": {"date_col": dc, "value_col": nums[0], "period": "month", "how": "sum"}, "why": f"is {nums[0]} rising or falling over time"})
    if cats and nums and goal in (None, "comparison"):
        ordered = sorted(cats, key=lambda c: len({v for v in fr.col(c) if v is not None}))
        c = next((c for c in ordered if 2 <= len({v for v in fr.col(c) if v is not None}) <= 12), None)
        if c:
            steps.append({"name": "compare_groups", "kind": "compare_groups", "params": {"value": nums[0], "by": c}, "why": f"does {nums[0]} differ between {c} groups"})
    if fr.nrows >= 8:
        steps.append({"name": "patterns", "kind": "patterns", "params": {}, "why": "look for associations, dependencies, concentration and clusters"})
        steps.append({"name": "insights", "kind": "insights", "params": {"date_col": dc} if dc else {}, "why": "rank the most important findings"})
    steps.append({"name": "charts", "kind": "chart_recommend", "params": {"goal": goal}, "why": "suggest the charts that show these findings"})
    return steps
