"""REST surface of the ANA microservice (ANA001-ANA030).  Mounted under /api/v1/ana/...

Every analysis route takes the dataset in the path, the analysis parameters in the JSON body and three optional envelope fields: ``version`` (default: current version), ``label`` (a name for the stored
run) and ``sample`` ({"n": rows, "seed": int}) for a reproducible row sample.  Responses carry ``run_id`` and ``result_hash`` so the analysis can be verified and re-run (ANA030).
"""
from __future__ import annotations

import base64
import binascii
import datetime as dt

from ..errors import ValidationError
from .framework import Response, Router

R = Router()
ENVELOPE = ("version", "label", "sample", "save")


def S(req):
    return req.environ["silas.app"].ana


def P(req):
    return req.principal


def _download(data: bytes, mime: str, name: str) -> Response:
    return Response(200, raw=data, content_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'})


def _int(req, name, default, lo=0, hi=10**9):
    try:
        return max(lo, min(hi, int(req.q(name, str(default)))))
    except ValueError:
        raise ValidationError(f"{name} must be an integer")


def _split(body: dict) -> tuple[dict, dict]:
    env = {k: body[k] for k in ENVELOPE if k in body}
    params = {k: v for k, v in body.items() if k not in ("version", "label", "save")}
    return env, params


def _run(req, ctx, kind: str, dataset_id: str | None, extra: dict | None = None) -> dict:
    env, params = _split(ctx.body or {})
    if extra:
        params.update(extra)
    out = S(req).engine.run(P(req), kind, dataset_id, params, version=env.get("version"), label=env.get("label"), save=env.get("save", True))
    return {"run_id": out.get("run_id"), "kind": out["kind"], "feature": out["feature"], "result": out["result"], "result_hash": out["result_hash"], "dataset": out["dataset"], "duration_ms": out["duration_ms"], "deterministic": out["deterministic"]}


def analysis(path: str, kind: str, feature: str, code: str, summary: str, *, method: str = "POST"):
    """Registers ``POST /ana/datasets/<id>/<path>`` that runs the analysis ``kind`` on the dataset."""
    def handler(req, ctx):
        return _run(req, ctx, kind, req.params["did"])
    handler.__name__ = f"run_{kind}_{path.strip('/').replace('/', '_').replace('-', '_')}"
    R.add(method, f"/ana/datasets/<did>{path}", permission="ana.use", feature=feature, codes=[code], summary=summary)(handler)
    return handler


def _upload(req) -> tuple[str, bytes, dict]:
    ct = req.headers.get("content-type", "")
    if "multipart/form-data" in ct:
        fields, files = req.multipart()
        if "file" not in files:
            raise ValidationError("multipart field 'file' required")
        fn, data, _mime = files["file"]
        return fn or "upload.csv", data, dict(fields)
    b = req.json() or {}
    fn = b.get("filename") or "upload.csv"
    if "content_base64" in b:
        try:
            data = base64.b64decode(b["content_base64"], validate=True)
        except (binascii.Error, ValueError):
            raise ValidationError("content_base64 is not valid base64")
    elif "text" in b:
        data = str(b["text"]).encode("utf-8")
    else:
        raise ValidationError("send multipart 'file', or JSON {filename, content_base64 | text}")
    return fn, data, b


def _opts(fields: dict) -> dict:
    o = {}
    if fields.get("sheet"):
        o["sheet"] = str(fields["sheet"])
    if fields.get("delimiter"):
        d = {"tab": "\t", "comma": ",", "semicolon": ";", "pipe": "|"}.get(str(fields["delimiter"]).lower(), str(fields["delimiter"]))
        if len(d) != 1:
            raise ValidationError("delimiter must be one character (or tab, comma, semicolon, pipe)")
        o["delimiter"] = d
    if "header" in fields and fields["header"] not in (None, ""):
        h = fields["header"]
        o["header"] = h if isinstance(h, (bool, int)) else (False if str(h).lower() in ("false", "no", "0", "none") else True if str(h).lower() in ("true", "yes", "auto") else int(h))
    if "dayfirst" in fields:
        o["dayfirst"] = str(fields["dayfirst"]).lower() not in ("false", "0", "no")
    if "drop_summary" in fields:
        o["drop_summary"] = str(fields["drop_summary"]).lower() not in ("false", "0", "no")
    if fields.get("path"):
        o["path"] = str(fields["path"])
    if fields.get("explode"):
        o["explode"] = str(fields["explode"])
    return o


# ======================================================================================= ANA001-ANA004 datasets and ingestion
@R.add("POST", "/ana/datasets", permission="ana.use", feature="ana.engine", codes=["ANA001", "ANA002", "ANA003", "ANA004"], summary="Upload a CSV, Excel (.xlsx) or JSON/JSON-lines file as a new dataset")
def ds_upload(req, ctx):
    fn, data, f = _upload(req)
    tags = f.get("tags")
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",") if t.strip()]
    out = S(req).engine.upload(P(req), fn, data, name=f.get("name"), fmt=f.get("format"), description=f.get("description", ""), classification=f.get("classification", "internal"), tags=tags, **_opts(f))
    return Response(201, {"data": out})


@R.add("POST", "/ana/datasets/records", permission="ana.use", feature="ana.json", codes=["ANA004"], summary="Create a dataset from JSON records or header+rows")
def ds_records(req, ctx):
    b = ctx.body
    if not b.get("name"):
        raise ValidationError("name is required")
    return Response(201, {"data": S(req).engine.from_records(P(req), b["name"], b.get("records"), header=b.get("header"), rows=b.get("rows"), description=b.get("description", ""), classification=b.get("classification", "internal"))})


@R.add("GET", "/ana/datasets", permission="ana.use", feature="ana.engine", codes=["ANA001"])
def ds_list(req, ctx):
    return S(req).store.list(P(req), q=req.q("q"), limit=_int(req, "limit", 100, 1, 500))


@R.add("GET", "/ana/datasets/<did>", permission="ana.use", feature="ana.engine", codes=["ANA001"])
def ds_get(req, ctx):
    st = S(req).store
    return {**st.meta(P(req), req.params["did"]), **{k: v for k, v in st.version_info(P(req), req.params["did"]).items() if k != "dataset"}}


@R.add("PATCH", "/ana/datasets/<did>", permission="ana.use", feature="ana.engine", codes=["ANA001"])
def ds_update(req, ctx):
    return S(req).store.update(P(req), req.params["did"], **ctx.body)


@R.add("DELETE", "/ana/datasets/<did>", permission="ana.use", feature="ana.engine", codes=["ANA001"])
def ds_delete(req, ctx):
    return S(req).store.delete(P(req), req.params["did"])


@R.add("GET", "/ana/datasets/<did>/preview", permission="ana.use", feature="ana.engine", codes=["ANA001", "ANA002", "ANA003", "ANA004"])
def ds_preview(req, ctx):
    return S(req).engine.preview(P(req), req.params["did"], version=_int(req, "version", 0) or None, offset=_int(req, "offset", 0), limit=_int(req, "limit", 50, 1, 500))


@R.add("GET", "/ana/datasets/<did>/versions", permission="ana.use", feature="ana.engine", codes=["ANA001", "ANA026", "ANA030"])
def ds_versions(req, ctx):
    return S(req).store.versions(P(req), req.params["did"])


@R.add("GET", "/ana/datasets/<did>/versions/<v>", permission="ana.use", feature="ana.engine", codes=["ANA001", "ANA030"])
def ds_version(req, ctx):
    try:
        v = int(req.params["v"])
    except ValueError:
        raise ValidationError("version must be an integer")
    return S(req).store.version_info(P(req), req.params["did"], v)


@R.add("GET", "/ana/datasets/<did>/export.csv", permission="ana.use", feature="ana.engine", codes=["ANA001"])
def ds_export(req, ctx):
    text, name = S(req).engine.export_csv(P(req), req.params["did"], _int(req, "version", 0) or None)
    return _download(text.encode("utf-8"), "text/csv; charset=utf-8", name)


@R.add("GET", "/ana/datasets/<did>/shares", permission="ana.use", feature="ana.engine", codes=["ANA001"])
def ds_shares(req, ctx):
    return S(req).store.shares(P(req), req.params["did"])


@R.add("POST", "/ana/datasets/<did>/shares", permission="ana.use", feature="ana.engine", schema={"user_id": (str, True, {"max": 80}), "role": (str, True, {"choices": ["viewer", "editor"]})}, codes=["ANA001"])
def ds_share(req, ctx):
    return S(req).store.share(P(req), req.params["did"], ctx.body["user_id"], ctx.body["role"])


@R.add("DELETE", "/ana/datasets/<did>/shares/<uid>", permission="ana.use", feature="ana.engine", codes=["ANA001"])
def ds_unshare(req, ctx):
    return S(req).store.unshare(P(req), req.params["did"], req.params["uid"])


@R.add("GET", "/ana/datasets/<did>/plan", permission="ana.use", feature="ana.engine", codes=["ANA001"], summary="The analyses that would run on this dataset, and why")
def ds_plan(req, ctx):
    return S(req).engine.plan(P(req), req.params["did"], goal=req.q("goal"), date_col=req.q("date_column"))


analysis("/analyse", "auto", "ana.engine", "ANA001", "Run the general analysis: plan, execute and summarise")


@R.add("GET", "/ana/kinds", permission="ana.use", feature="ana.engine", codes=["ANA001"], summary="Every analysis the engine can run")
def kinds(req, ctx):
    return S(req).engine.kinds()


@R.add("POST", "/ana/datasets/<did>/run", permission="ana.use", feature="ana.engine", schema={"kind": (str, True, {"max": 60}), "params": (dict, False, {"default": {}}), "version": (int, False), "label": (str, False, {"max": 160}), "sample": (dict, False)}, codes=["ANA001", "ANA030"])
def run_generic(req, ctx):
    b = ctx.body
    params = dict(b["params"])
    if b.get("sample"):
        params["sample"] = b["sample"]
    out = S(req).engine.run(P(req), b["kind"], req.params["did"], params, version=b.get("version"), label=b.get("label"))
    return {k: out.get(k) for k in ("run_id", "kind", "feature", "result", "result_hash", "dataset", "duration_ms", "deterministic")}


@R.add("POST", "/ana/datasets/<did>/jobs", permission="ana.use", feature="ana.engine", schema={"kind": (str, True, {"max": 60}), "params": (dict, False, {"default": {}}), "version": (int, False), "label": (str, False, {"max": 160})}, codes=["ANA001"], summary="Queue a long analysis as a background job")
def job_submit(req, ctx):
    b = ctx.body
    return Response(202, {"data": S(req).engine.submit(P(req), b["kind"], req.params["did"], b["params"], version=b.get("version"), label=b.get("label"))})


@R.add("GET", "/ana/jobs/<jid>", permission="ana.use", feature="ana.engine", codes=["ANA001"])
def job_status(req, ctx):
    return S(req).engine.job_status(P(req), req.params["jid"])


@R.add("GET", "/ana/status", permission="ana.use", feature="ana.engine", codes=["ANA001", "ANA014", "ANA018"], summary="Engine, model-assist and Hugging Face availability")
def ana_status(req, ctx):
    return S(req).engine.status()


# ======================================================================================= ANA005 database query assistance
analysis("/sql", "sql", "ana.sql", "ANA005", "Run a read-only SELECT against the dataset (sandboxed SQLite)")
analysis("/sql/check", "sql_check", "ana.sql", "ANA005", "Lint, explain and plan a query without returning rows")


@R.add("POST", "/ana/datasets/<did>/sql/draft", permission="ana.use", feature="ana.sql", schema={"question": (str, True, {"min": 3, "max": 600})}, codes=["ANA005", "ANA018"], summary="Draft SQL for a question (validated plan compiled to SQL)")
def sql_draft(req, ctx):
    from ..ana import nlq
    fr, info = S(req).store.frame(P(req), req.params["did"])
    plan = nlq.validate_plan(nlq.parse_question(ctx.body["question"], fr), fr)
    from ..ana.sqlq import SqlSandbox
    sb = SqlSandbox()
    try:
        t = sb.load(info["name"], fr)
        sql, params = nlq.compile_sql(plan, t, fr)
        return {"plan": plan, "sql": sql, "parameters": params, "explained": __import__("silas.ana.sqlq", fromlist=["x"]).explain_in_words(sql)["summary"], "note": "run it with POST /sql (parameters are bound, not pasted into the SQL)"}
    finally:
        sb.close()


# ======================================================================================= ANA006 statistics, ANA007 descriptive
analysis("/stats/test", "stat_test", "ana.stats", "ANA006", "Run a statistical test on dataset columns (auto selects when test='auto')")


@R.add("GET", "/ana/stats/sample-size", permission="ana.use", feature="ana.stats", codes=["ANA006"], summary="Sample size for a planned test")
def stats_sample_size(req, ctx):
    from ..ana import stat_tests
    method = req.q("method", "cochran")
    kw = {}
    for k in ("population", "margin", "confidence", "proportion", "effect_size", "power", "alpha", "n_predictors", "r"):
        v = req.q(k)
        if v is not None:
            try:
                kw[k] = float(v) if k not in ("population", "n_predictors") else int(float(v))
            except ValueError:
                raise ValidationError(f"{k} must be a number")
    return stat_tests.sample_size(method, **kw)


analysis("/describe", "describe", "ana.describe", "ANA007", "Descriptive statistics for every column")
analysis("/describe/groups", "group_describe", "ana.describe", "ANA007", "Summary of a numeric column within groups")
analysis("/describe/frequency", "frequency", "ana.describe", "ANA007", "Frequency table (categorical or binned numeric)")
analysis("/describe/crosstab", "crosstab", "ana.describe", "ANA007", "Cross-tabulation with chi-square association")
analysis("/describe/correlation", "correlation", "ana.describe", "ANA007", "Correlation matrix with p-values and Bonferroni adjustment")
analysis("/quality", "quality", "ana.quality", "ANA008", "Data quality assessment with six scored dimensions")
analysis("/missing", "missing", "ana.missing", "ANA009", "Missing data patterns, hidden missing codes and mechanism screen")
analysis("/outliers", "outliers", "ana.outliers", "ANA010", "Outlier detection (IQR, MAD, z, Grubbs, Mahalanobis)")
analysis("/patterns", "patterns", "ana.patterns", "ANA011", "Data pattern recognition: associations, dependencies, concentration, clusters")
analysis("/clusters", "clusters", "ana.patterns", "ANA011", "k-means clusters with silhouette-chosen k")
analysis("/trend", "trend", "ana.trends", "ANA012", "Trend analysis: Mann-Kendall, linear trend, growth, change points, seasonality")
analysis("/compare/groups", "compare_groups", "ana.compare", "ANA013", "Compare a numeric outcome across groups with the right test and effect size")
analysis("/compare/proportions", "compare_proportions", "ana.compare", "ANA013", "Compare rates across groups")
analysis("/compare/periods", "compare_periods", "ana.compare", "ANA013", "Compare two periods")
analysis("/compare/benchmark", "benchmark", "ana.compare", "ANA013", "Position of one entity among its peers")
analysis("/forecast", "forecast", "ana.forecast", "ANA014", "Forecast with backtested method selection and prediction intervals")
analysis("/charts/recommend", "chart_recommend", "ana.chart_recommend", "ANA015", "Chart recommendations with reasons and ready-to-render specs")
analysis("/charts", "chart", "ana.charts", "ANA016", "Build a chart (data + accessible SVG)")


@R.add("POST", "/ana/datasets/<did>/charts/svg", permission="ana.use", feature="ana.charts", codes=["ANA016"], summary="Chart as a raw image/svg+xml response")
def chart_svg(req, ctx):
    out = _run(req, ctx, "chart", req.params["did"])
    return Response(200, raw=out["result"]["svg"].encode("utf-8"), content_type="image/svg+xml; charset=utf-8", headers={"X-Run-Id": out["run_id"] or "", "X-Result-Hash": out["result_hash"]})


@R.add("GET", "/ana/forecast/models", permission="ana.use", feature="ana.forecast", codes=["ANA014"], summary="Forecast methods and the optional Hugging Face time-series model")
def forecast_models(req, ctx):
    from ..ana import forecast
    return {"classical": ["naive", "seasonal_naive", "drift", "moving_average", "linear_trend", "ses", "holt", "holt_damped", "holt_winters_add", "holt_winters_add_damped", "holt_winters_mul"],
            "huggingface": forecast.HFTimeSeriesForecaster.availability(hub=getattr(req.environ["silas.app"], "hf_hub", None)), "selection": "rolling-origin backtest (MASE); a model is recommended only if it wins on this data"}


# ======================================================================================= ANA018 natural language queries
analysis("/nlq", "nlq", "ana.nlq", "ANA018", "Ask a question in plain English; get the plan, SQL, answer and a chart spec")


# ======================================================================================= ANA019 business intelligence
@R.add("POST", "/ana/kpis", permission="ana.use", feature="ana.bi", schema={"spec": (dict, True), "dataset_id": (str, False, {"max": 80})}, codes=["ANA019"], summary="Define a KPI")
def kpi_create(req, ctx):
    return Response(201, {"data": S(req).engine.kpi_create(P(req), ctx.body["spec"], dataset_id=ctx.body.get("dataset_id"))})


@R.add("GET", "/ana/kpis", permission="ana.use", feature="ana.bi", codes=["ANA019"])
def kpi_list(req, ctx):
    return S(req).engine.kpi_list(P(req), req.q("dataset_id"))


@R.add("GET", "/ana/kpis/<kid>", permission="ana.use", feature="ana.bi", codes=["ANA019"])
def kpi_get(req, ctx):
    return S(req).engine.kpi_get(P(req), req.params["kid"])


@R.add("DELETE", "/ana/kpis/<kid>", permission="ana.use", feature="ana.bi", codes=["ANA019"])
def kpi_delete(req, ctx):
    return S(req).engine.kpi_delete(P(req), req.params["kid"])


@R.add("POST", "/ana/kpis/<kid>/evaluate", permission="ana.use", feature="ana.bi", codes=["ANA019"], summary="Evaluate a saved KPI (value, previous period, target status, sparkline)")
def kpi_eval(req, ctx):
    b = ctx.body or {}
    out = S(req).engine.kpi_evaluate(P(req), req.params["kid"], b.get("dataset_id"), start=b.get("start"), end=b.get("end"), previous=b.get("previous"))
    return {k: out.get(k) for k in ("run_id", "result", "result_hash", "dataset")}


analysis("/kpi", "kpi", "ana.bi", "ANA019", "Evaluate an ad-hoc KPI definition")
analysis("/drill", "drill", "ana.bi", "ANA019", "Break a KPI down by a dimension")
analysis("/explain-change", "explain_change", "ana.bi", "ANA019", "Why a KPI changed between two periods (contributions or rate/mix decomposition)")
analysis("/dashboard", "dashboard", "ana.bi", "ANA019", "Evaluate a set of tiles once without saving a dashboard")


@R.add("POST", "/ana/dashboards", permission="ana.use", feature="ana.bi", schema={"dataset_id": (str, True, {"max": 80}), "name": (str, True, {"min": 2, "max": 160}), "tiles": (list, True, {"max_items": 24})}, codes=["ANA019"])
def dash_create(req, ctx):
    b = ctx.body
    return Response(201, {"data": S(req).engine.dashboard_create(P(req), b["dataset_id"], b["name"], b["tiles"])})


@R.add("GET", "/ana/dashboards", permission="ana.use", feature="ana.bi", codes=["ANA019"])
def dash_list(req, ctx):
    return S(req).engine.dashboard_list(P(req))


@R.add("GET", "/ana/dashboards/<dbid>", permission="ana.use", feature="ana.bi", codes=["ANA019"])
def dash_get(req, ctx):
    return S(req).engine.dashboard_get(P(req), req.params["dbid"])


@R.add("POST", "/ana/dashboards/<dbid>/render", permission="ana.use", feature="ana.bi", codes=["ANA019"], summary="Render a saved dashboard with live values")
def dash_render(req, ctx):
    b = ctx.body or {}
    return S(req).engine.dashboard_render(P(req), req.params["dbid"], start=b.get("start"), end=b.get("end"), previous=b.get("previous"))


@R.add("DELETE", "/ana/dashboards/<dbid>", permission="ana.use", feature="ana.bi", codes=["ANA019"])
def dash_delete(req, ctx):
    return S(req).engine.dashboard_delete(P(req), req.params["dbid"])


# ======================================================================================= ANA020 finance
analysis("/finance/variance", "fin_variance", "ana.finance", "ANA020", "Budget vs actual variance with favourable/adverse direction")
analysis("/finance/fee-ledger", "fin_fee_ledger", "ana.finance", "ANA020", "Fee collection, arrears ageing and concentration")
analysis("/finance/lines", "fin_lines", "ana.finance", "ANA020", "Map account names to standard statement lines")


def _pure(kind: str, path: str, summary: str):
    def handler(req, ctx):
        out = S(req).engine.run(P(req), kind, None, ctx.body or {}, save=bool((ctx.body or {}).get("save", False)))
        return {k: out.get(k) for k in ("run_id", "kind", "result", "result_hash")}
    handler.__name__ = f"pure_{kind}"
    R.add("POST", path, permission="ana.use", feature="ana.finance", codes=["ANA020"], summary=summary)(handler)


_pure("fin_ratios", "/ana/finance/ratios", "Financial ratios from statement values")
_pure("fin_cash", "/ana/finance/cash-projection", "NPV, IRR, payback and sensitivity of a cash-flow series")
_pure("fin_amortisation", "/ana/finance/amortisation", "Loan amortisation schedule")
_pure("fin_break_even", "/ana/finance/break-even", "Break-even and margin of safety")


# ======================================================================================= ANA021-ANA022
analysis("/academic", "academic", "ana.academic", "ANA021", "Academic performance analysis from long-format results")
analysis("/institution/scorecard", "inst_scorecard", "ana.institution", "ANA022", "KPI scorecard with RAG status")
analysis("/institution/retention", "inst_retention", "ana.institution", "ANA022", "Cohort retention matrix and attrition")
analysis("/institution/enrolment", "inst_enrolment", "ana.institution", "ANA022", "Enrolment by term and group")
analysis("/institution/capacity", "inst_capacity", "ana.institution", "ANA022", "Capacity utilisation")
analysis("/institution/portfolio", "inst_portfolio", "ana.institution", "ANA022", "Programme portfolio comparison")


# ======================================================================================= ANA023 explanation
@R.add("POST", "/ana/explain", permission="ana.use", feature="ana.explain", schema={"kind": (str, True, {"max": 40}), "result": (dict, True), "alpha": (float, False, {"default": 0.05, "min": 0.001, "max": 0.2})}, codes=["ANA023"], summary="Plain-language explanation of a statistical result")
def explain_route(req, ctx):
    from ..ana import explain
    return explain.explain_result(ctx.body["kind"], ctx.body["result"], alpha=ctx.body["alpha"])


@R.add("POST", "/ana/explain/narrate", permission="ana.use", feature="ana.explain", schema={"kind": (str, True, {"max": 40}), "result": (dict, True), "audience": (str, False, {"default": "first-year student", "max": 60})}, codes=["ANA023"], summary="Optional model re-wording, number-verified")
def explain_narrate(req, ctx):
    from ..ana import explain
    return explain.narrate(req.environ["silas.app"], P(req), ctx.body["kind"], ctx.body["result"], audience=ctx.body["audience"])


@R.add("GET", "/ana/glossary", permission="ana.use", feature="ana.explain", codes=["ANA023"])
def glossary_route(req, ctx):
    from ..ana import explain
    return explain.glossary(req.q("term"))


@R.add("POST", "/ana/runs/<rid>/explain", permission="ana.use", feature="ana.explain", codes=["ANA023", "ANA030"], summary="Explain a stored run")
def explain_run(req, ctx):
    from ..ana import explain
    run = S(req).engine.get_run(P(req), req.params["rid"])
    kind = {"stat_test": {"t_test": "t_test", "mann_whitney": "mann_whitney", "anova": "anova", "chi_square": "chi_square", "pearson": "correlation", "spearman": "correlation", "regression": "regression", "normality": "normality"}.get(run["result"].get("test"), None),
            "compare_groups": "compare_groups", "compare_proportions": "proportions", "trend": "trend"}.get(run["kind"])
    if run["kind"] == "stat_test":
        kind = {"t_test": "t_test", "mann_whitney": "mann_whitney", "anova": "anova", "chi_square": "chi_square", "pearson": "correlation", "spearman": "correlation", "regression": "regression", "normality": "normality"}.get(run["result"].get("test"))
    if not kind:
        raise ValidationError(f"no explanation template for a '{run['kind']}' run")
    out = explain.explain_result(kind, run["result"])
    out["run_id"] = run["run_id"]
    return out


# ======================================================================================= ANA024 formulas, ANA025 spreadsheet
analysis("/formulas/generate", "formula_generate", "ana.formulas", "ANA024", "Generate an Excel formula for an intent and verify it on the data")
analysis("/formulas/verify", "formula_verify", "ana.formulas", "ANA024", "Check a formula (parse, functions, references, value)")


@R.add("POST", "/ana/formulas/evaluate", permission="ana.use", feature="ana.formulas", schema={"formula": (str, True, {"max": 2000}), "cells": (dict, False, {"default": {}})}, codes=["ANA024"], summary="Evaluate a formula on supplied cells (A1 -> value)")
def formula_eval(req, ctx):
    from ..ana import formulas
    cells = {}
    maxr = maxc = 0
    for ref, v in ctx.body["cells"].items():
        r, c = formulas._split(str(ref).upper())
        cells[(r, c)] = v
        maxr, maxc = max(maxr, r + 1), max(maxc, c + 1)
    grid = formulas.Grid(cells, maxr, maxc)
    static = formulas.validate_formula(ctx.body["formula"], nrows=max(maxr, 1) + 1000, ncols=max(maxc, 1) + 100)
    return {"formula": ctx.body["formula"], "static": static, **formulas.evaluate(ctx.body["formula"], grid)}


@R.add("POST", "/ana/spreadsheet/audit", permission="ana.use", feature="ana.spreadsheet", codes=["ANA025"], summary="Audit an .xlsx workbook: formulas, errors, hard-codes, broken ranges, hidden content", raw_body=True)
def sheet_audit(req, ctx):
    from ..ana import spreadsheet
    fn, data, _ = _upload(req)
    res = spreadsheet.audit_workbook(data)
    req.environ["silas.app"].audit.record("ana.spreadsheet_audited", actor=P(req).user_id, tenant_id=P(req).tenant_id, detail={"filename": fn, "risk": res["summary"]["risk"]})
    return {"filename": fn, **res}


# ======================================================================================= ANA026 transformation
analysis("/transform/preview", "transform_preview", "ana.transform", "ANA026", "Preview a transformation pipeline without saving")
analysis("/transform/suggest", "transform_suggest", "ana.transform", "ANA026", "Suggested cleaning steps from the data")


@R.add("POST", "/ana/datasets/<did>/transform", permission="ana.use", feature="ana.transform", schema={"steps": (list, True, {"max_items": 60}), "save": (str, False, {"default": "version", "choices": ["preview", "version", "new_dataset"]}), "new_name": (str, False, {"max": 160}), "version": (int, False)}, codes=["ANA026"], summary="Apply a pipeline; save as a new version or a new dataset with lineage")
def transform_apply(req, ctx):
    b = ctx.body
    return S(req).engine.transform(P(req), req.params["did"], b["steps"], save=b["save"], new_name=b.get("new_name"), version=b.get("version"))


@R.add("POST", "/ana/datasets/<did>/impute", permission="ana.use", feature="ana.missing", schema={"column": (str, True, {"max": 200}), "strategy": (str, False, {"default": "median", "max": 60}), "group_by": (str, False, {"max": 200}), "flag": (bool, False, {"default": True}), "save": (str, False, {"default": "preview", "choices": ["preview", "version", "new_dataset"]})}, codes=["ANA009", "ANA026"], summary="Impute a column (visible, flagged)")
def impute_route(req, ctx):
    b = ctx.body
    step = {"type": "fillna", "column": b["column"], "strategy": b["strategy"], "group_by": b.get("group_by"), "flag": b["flag"]}
    return S(req).engine.transform(P(req), req.params["did"], [step], save=b["save"])


@R.add("GET", "/ana/transform/steps", permission="ana.use", feature="ana.transform", codes=["ANA026"], summary="Step types and expression functions")
def transform_steps(req, ctx):
    from ..ana import transform
    return {"steps": list(transform.STEP_TYPES), "expression_functions": sorted(transform.FUNCS) + ["col"], "aggregates": list(transform.AGG_FN), "example": [{"type": "trim"}, {"type": "derive", "name": "band", "expr": "'pass' if score >= 40 else 'fail'"}, {"type": "group_agg", "by": ["campus"], "aggs": [{"column": "score", "fn": "mean"}]}]}


# ======================================================================================= ANA027 documentation
@R.add("GET", "/ana/datasets/<did>/documentation", permission="ana.use", feature="ana.docs", codes=["ANA027"], summary="Owner-supplied column descriptions and units")
def doc_get(req, ctx):
    return S(req).engine.documentation(P(req), req.params["did"])


@R.add("PUT", "/ana/datasets/<did>/documentation", permission="ana.use", feature="ana.docs", schema={"descriptions": (dict, False), "units": (dict, False), "owner": (str, False, {"max": 160}), "purpose": (str, False, {"max": 1000}), "notes": (list, False, {"max_items": 50})}, codes=["ANA027"])
def doc_put(req, ctx):
    b = ctx.body
    return S(req).engine.set_documentation(P(req), req.params["did"], descriptions=b.get("descriptions"), units=b.get("units"), owner=b.get("owner"), purpose=b.get("purpose"), notes=b.get("notes"))


@R.add("POST", "/ana/datasets/<did>/document", permission="ana.use", feature="ana.docs", codes=["ANA027"], summary="Generate the data dictionary, README, schema and personal-data screen")
def doc_generate(req, ctx):
    b = ctx.body or {}
    return S(req).engine.document(P(req), req.params["did"], version=b.get("version"), draft_with_model=bool(b.get("draft_with_model", False)), allow_examples=bool(b.get("allow_examples", False)))


@R.add("GET", "/ana/datasets/<did>/readme.md", permission="ana.use", feature="ana.docs", codes=["ANA027"])
def doc_readme(req, ctx):
    out = S(req).engine.document(P(req), req.params["did"], save=False)
    return _download(out["readme_markdown"].encode("utf-8"), "text/markdown; charset=utf-8", "README.md")


# ======================================================================================= ANA028-ANA029
analysis("/insights", "insights", "ana.insights", "ANA028", "Ranked insights with evidence, confidence and caveats")
analysis("/recommendations", "recommendations", "ana.recommend", "ANA029", "Evidence-graded recommendations from the insights")


# ======================================================================================= ANA017 reports
@R.add("POST", "/ana/reports", permission="ana.use", feature="ana.reports", schema={"title": (str, True, {"min": 3, "max": 200}), "run_ids": (list, True, {"max_items": 40}), "format": (str, False, {"default": "html", "choices": ["html", "md", "docx", "pdf"]}),
                                                                                       "author": (str, False, {"max": 160}), "polish": (bool, False, {"default": False})}, codes=["ANA017"], summary="Build a report from stored runs")
def report_build(req, ctx):
    b = ctx.body
    out = S(req).engine.build_report(P(req), b["title"], b["run_ids"], fmt=b["format"], author=b.get("author"), polish=b["polish"])
    return Response(201, {"data": {k: v for k, v in out.items() if k != "content"}})


@R.add("GET", "/ana/reports", permission="ana.use", feature="ana.reports", codes=["ANA017"])
def report_list(req, ctx):
    return S(req).engine.report_list(P(req), req.q("dataset_id"))


@R.add("GET", "/ana/reports/<rid>", permission="ana.use", feature="ana.reports", codes=["ANA017"], summary="Download a stored report")
def report_download(req, ctx):
    r = S(req).engine.report_get(P(req), req.params["rid"])
    mime = {"html": "text/html; charset=utf-8", "md": "text/markdown; charset=utf-8", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "pdf": "application/pdf"}[r["format"]]
    safe = "".join(ch if ch.isalnum() or ch in "-_ ." else "_" for ch in r["title"])[:80]
    return _download(bytes(r["content"]), mime, f"{safe}.{r['format']}")


@R.add("POST", "/ana/datasets/<did>/report", permission="ana.use", feature="ana.reports", schema={"title": (str, True, {"min": 3, "max": 200}), "kinds": (list, False), "format": (str, False, {"default": "html", "choices": ["html", "md", "docx", "pdf"]})}, codes=["ANA017", "ANA001"], summary="One call: run the general analysis and return the report")
def report_oneshot(req, ctx):
    b = ctx.body
    eng = S(req).engine
    did = req.params["did"]
    runs = []
    kinds_ = b.get("kinds") or ["quality", "describe", "insights", "recommendations"]
    for k in kinds_:
        try:
            runs.append(eng.run(P(req), k, did, {}, label=f"report: {b['title'][:40]}")["run_id"])
        except ValidationError:
            continue
    if not runs:
        raise ValidationError("none of the requested analyses could run on this dataset")
    out = eng.build_report(P(req), b["title"], runs, fmt=b["format"])
    return {"report_id": out["report_id"], "run_ids": runs, "summary": out["summary"], "format": out["format"], "download": f"/api/v1/ana/reports/{out['report_id']}"}


# ======================================================================================= ANA030 reproducibility
@R.add("GET", "/ana/runs", permission="ana.use", feature="ana.repro", codes=["ANA030"])
def runs_list(req, ctx):
    return S(req).engine.list_runs(P(req), dataset_id=req.q("dataset_id"), kind=req.q("kind"), limit=_int(req, "limit", 50, 1, 200))


@R.add("GET", "/ana/runs/<rid>", permission="ana.use", feature="ana.repro", codes=["ANA030"])
def runs_get(req, ctx):
    return S(req).engine.get_run(P(req), req.params["rid"])


@R.add("DELETE", "/ana/runs/<rid>", permission="ana.use", feature="ana.repro", codes=["ANA030"])
def runs_delete(req, ctx):
    return S(req).engine.delete_run(P(req), req.params["rid"])


@R.add("POST", "/ana/runs/<rid>/verify", permission="ana.use", feature="ana.repro", codes=["ANA030"], summary="Re-execute a run on its exact dataset version and compare result hashes")
def runs_verify(req, ctx):
    return S(req).engine.verify_run(P(req), req.params["rid"])


@R.add("POST", "/ana/runs/compare", permission="ana.use", feature="ana.repro", schema={"run_a": (str, True, {"max": 80}), "run_b": (str, True, {"max": 80})}, codes=["ANA030"])
def runs_compare(req, ctx):
    return S(req).engine.compare_runs(P(req), ctx.body["run_a"], ctx.body["run_b"])


@R.add("POST", "/ana/datasets/<did>/bundle", permission="ana.use", feature="ana.repro", schema={"run_ids": (list, True, {"max_items": 40}), "title": (str, False, {"default": "SILAS analysis bundle", "max": 200}), "note": (str, False, {"default": "", "max": 2000})}, codes=["ANA030"], summary="Download a self-verifying reproducibility bundle (ZIP)")
def bundle_export(req, ctx):
    b = ctx.body
    data = S(req).engine.export_bundle(P(req), req.params["did"], b["run_ids"], title=b["title"], note=b["note"])
    return _download(data, "application/zip", "silas-analysis-bundle.zip")


@R.add("POST", "/ana/bundles/verify", permission="ana.use", feature="ana.repro", codes=["ANA030"], summary="Check a bundle's manifest hashes", raw_body=True)
def bundle_verify(req, ctx):
    from ..ana import repro
    _, data, _ = _upload(req)
    return repro.verify_bundle(data)
