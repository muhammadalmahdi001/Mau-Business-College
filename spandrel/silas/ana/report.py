"""ANA017 Analytical Report Generation.

Assembles stored analysis runs (ANA001-ANA029) into a structured report: title block, executive summary, data description, data quality, one section per analysis with its charts and tables, methods,
limitations and an appendix listing every run (kind, parameters, result hash, dataset fingerprint) so each number can be traced and re-run (ANA030).  Text is written from the computed results by rules - there is
no free-text generation to hallucinate a figure - and an optional model polish is accepted only if it adds no number that is not in the results.

Output formats: self-contained HTML (inline SVG charts, accessible headings and table captions, print stylesheet), Markdown, DOCX and PDF (via the platform's existing writers; charts appear as their text
descriptions in DOCX/PDF, and in full in HTML).  A 'findings table' and 'methods' are always included so a reader can see what was done.
"""
from __future__ import annotations

import datetime as dt
import html
import re

from ..errors import ValidationError
from . import charts, explain
from .common import AnaLLM, grounded, unsupported_numbers

KINDS_WITH_SECTIONS = {"describe", "quality", "missing", "outliers", "patterns", "trend", "compare_groups", "compare_proportions", "compare_periods", "forecast", "correlation", "academic", "inst_retention", "inst_enrolment",
                       "inst_scorecard", "inst_capacity", "fin_variance", "fin_fee_ledger", "fin_ratios", "fin_cash", "stat_test", "insights", "recommendations", "chart", "nlq", "explain_change", "kpi", "auto", "document"}


def fnum(v, nd: int = 4) -> str:
    if v is None:
        return "n/a"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, int):
        return f"{v:,}"
    if isinstance(v, float):
        if v != v:
            return "n/a"
        return f"{v:,.{nd}g}" if abs(v) < 1e5 else f"{v:,.0f}"
    return str(v)


def table(header: list[str], rows: list[list], caption: str | None = None) -> tuple:
    return ("table", {"header": [str(h) for h in header], "rows": [[fnum(c) if not isinstance(c, str) else c for c in r] for r in rows], "caption": caption})


def section_for(kind: str, result: dict, params: dict) -> list[tuple]:
    """Report blocks for one run.  Returns [(block_kind, value)]; block kinds: h2, h3, p, li, table, svg, note."""
    B: list[tuple] = []
    if kind == "describe":
        B += [("h2", "Descriptive statistics"), ("p", f"The dataset has {result['rows']:,} rows and {result['columns']} columns.")]
        num = [v for v in result["variables"] if v["kind"] == "numeric" and v["count"]]
        if num:
            B.append(table(["Column", "n", "Missing %", "Mean", "Median", "SD", "Min", "Max", "Shape"], [[v["column"], v["count"], v["missing_pct"], v.get("mean"), v.get("median"), v.get("sd"), v.get("min"), v.get("max"), v.get("shape", "")[:60]] for v in num], "Numeric columns"))
        cat = [v for v in result["variables"] if v["kind"] in ("categorical", "boolean") and v["count"]]
        if cat:
            B.append(table(["Column", "n", "Distinct", "Most common", "Share %"], [[v["column"], v["count"], v["distinct"], v.get("mode"), v.get("mode_pct")] for v in cat], "Categorical columns"))
    elif kind == "quality":
        B += [("h2", "Data quality"), ("p", result["summary"]), table(["Dimension", "Score"], [[k, round(v, 1)] for k, v in result["dimensions"].items()], "Quality by dimension")]
        if result["findings"]:
            B.append(table(["Severity", "Column", "Rule", "Detail"], [[f["severity"], f["column"] or "dataset", f["rule"], f["detail"]] for f in result["findings"][:15]], "Main findings"))
    elif kind == "missing":
        B += [("h2", "Missing data"), ("p", f"{result['complete_rows_pct']}% of rows are complete. {result['mechanism_assessment']}.")]
        cols = [c for c in result["columns"] if c["missing"]][:12]
        if cols:
            B.append(table(["Column", "Missing", "%"], [[c["column"], c["missing"], c["pct"]] for c in cols], "Columns with missing values"))
    elif kind == "outliers":
        B += [("h2", "Outliers"), ("p", result["policy"])]
        B.append(table(["Column", "n", "IQR rule", "MAD rule", "Grubbs"], [[c["column"], c["n"], c.get("methods", {}).get("iqr", {}).get("count", "-"), c.get("methods", {}).get("mad", {}).get("count", "-"), c.get("methods", {}).get("grubbs", {}).get("count", "-")] for c in result["columns"]], "Flagged values per column"))
    elif kind == "trend":
        B += [("h2", f"Trend: {params.get('value_col', '')}"), ("p", result["conclusion"])]
        s = result["series"]
        B.append(("chart", {"type": "line", "labels": s["labels"], "series": [{"name": "value", "values": s["values"]}] + ([{"name": "fitted", "values": result["linear"]["fitted"]}] if result.get("linear") else []), "title": f"{params.get('value_col', 'value')} over time", "y_label": params.get("value_col", ""), "x_label": "", "notes": []}))
        B.append(table(["Statistic", "Value"], [["Mann-Kendall p", result["mann_kendall"]["p"]], ["Kendall tau", result["mann_kendall"]["tau"]], ["Change per period", (result.get("linear") or {}).get("slope_per_period")], ["First to last change %", result["overall_change"].get("pct")]], "Trend statistics"))
    elif kind in ("compare_groups", "compare_proportions"):
        B += [("h2", f"Comparison of {params.get('value') or params.get('outcome')} by {params.get('by')}"), ("p", result["conclusion"])]
        if kind == "compare_groups":
            B.append(table(["Group", "n", "Mean", "SD", "Median"], [[g["group"], g["n"], g["mean"], g["sd"], g["median"]] for g in result["groups"]], "Group summaries"))
            B.append(("p", f"Test used: {result['test']['name']} - {result['test']['why']}."))
        else:
            B.append(table(["Group", "n", "Rate %", "95% CI"], [[g["group"], g["n"], round(100 * g["rate"], 1), f"{100 * g['ci95_wilson'][0]:.1f}-{100 * g['ci95_wilson'][1]:.1f}"] for g in result["groups"]], "Rates by group"))
    elif kind == "compare_periods":
        B += [("h2", "Period comparison"), ("p", result["conclusion"])]
    elif kind == "forecast":
        B += [("h2", f"Forecast: {params.get('value_col') or 'rows'}"), ("p", f"Recommended method: {result['recommended']} ({result['recommendation_reason']})."), table(["Period", "Forecast", "Lower", "Upper"], [[f["period"], round(f["point"], 2), round(f["lower"], 2), round(f["upper"], 2)] for f in result["forecast"]], f"{int(100 * result['level'])}% prediction intervals")]
        h = result.get("history", {})
        if h:
            B.append(("chart", {"type": "line", "labels": h["labels"][-36:] + [f["period"] for f in result["forecast"]], "series": [{"name": "history", "values": h["values"][-36:] + [None] * len(result["forecast"])}, {"name": "forecast", "values": [None] * len(h["values"][-36:]) + [f["point"] for f in result["forecast"]]}],
                                "title": "History and forecast", "y_label": params.get("value_col") or "rows", "x_label": "", "notes": []}))
        for w in result.get("warnings", []):
            B.append(("note", w))
    elif kind == "correlation":
        B += [("h2", "Correlations"), table(["A", "B", "r", "n", "p", "Strength"], [[p["a"], p["b"], round(p["r"], 3), p["n"], p["p"], p["strength"]] for p in result["pairs"][:15]], "Strongest correlations"), ("note", result["note"])]
    elif kind == "academic":
        o = result["overall"]
        B += [("h2", "Academic performance"), ("p", result["headline"]), table(["Grade", "Count", "%"], [[g["grade"], g["count"], g["pct"]] for g in result["grade_distribution"]], "Grade distribution")]
        if result.get("units"):
            B.append(table(["Unit", "n", "Mean", "Pass rate %", "Difficulty"], [[u["unit"], u["n"], u["mean"], round(100 * u["pass_rate"], 1), u["difficulty_label"]] for u in result["units"][:12]], "Units, hardest first"))
        B.append(("p", f"{result['at_risk']['count']} students are flagged at risk ({result['at_risk']['high']} high). {result['at_risk']['note']}."))
    elif kind in ("inst_retention", "inst_enrolment"):
        B += [("h2", "Retention" if kind == "inst_retention" else "Enrolment"), ("p", result.get("headline", ""))]
    elif kind == "inst_scorecard":
        B += [("h2", "Institutional scorecard"), ("p", result["headline"]), table(["KPI", "Value", "Target", "Status", "Attainment %"], [[k["name"], k["value"], k["target"], k["status"], k["attainment_pct"]] for k in result["kpis"]], "KPIs against targets")]
    elif kind == "fin_variance":
        B += [("h2", "Budget variance"), ("p", result["headline"]), table(["Line", "Budget", "Actual", "Variance", "%", "Direction"], [[l["line"], l["budget"], l["actual"], l["variance"], l["variance_pct"], l["direction"]] for l in result["lines"][:15]], "Variance by line")]
    elif kind == "fin_fee_ledger":
        B += [("h2", "Fee collection"), ("p", result["reading"]), table(["Bucket", "Amount", "Students"], [[a["bucket"], a["amount"], a["students"]] for a in result["ageing"]], "Arrears ageing")]
    elif kind == "fin_ratios":
        B += [("h2", "Financial ratios"), table(["Group", "Ratio", "Value", "Reading"], [[r["group"], r["ratio"], r["value"], r["reading"] or ""] for r in result["ratios"]], "Ratios"), ("note", result["disclaimer"])]
    elif kind == "fin_cash":
        B += [("h2", "Project appraisal"), ("p", result["decision_note"]), table(["Measure", "Value"], [["NPV", result["npv"]], ["IRR", result["irr"]], ["Payback (periods)", result["payback_periods"]]], "Appraisal measures")]
    elif kind == "stat_test":
        res = result.get("result", {})
        B += [("h2", f"Statistical test: {result.get('test')}"), ("p", f"Test run on {result.get('dataset_rows')} rows.")]
        B.append(table(["Field", "Value"], [[k, v] for k, v in res.items() if isinstance(v, (int, float, str)) and not isinstance(v, bool)][:14], "Test output"))
    elif kind == "insights":
        B += [("h2", "Key insights")] + [("li", f"**{i['headline']}** (importance {i['importance']}, confidence {i['confidence']}). {i['caveat'] or ''}") for i in result["insights"]]
    elif kind == "recommendations":
        B += [("h2", "Recommendations")]
        for r in result["recommendations"]:
            B += [("h3", f"{r['title']} - evidence grade {r['evidence_grade']['grade']} ({r['stance']})"), ("p", r["action"]), ("p", f"Why: {r['insight']}. Owner: {r['owner']}. Review by {r['measure']['review']}.")]
        B.append(("note", result["disclaimer"]))
    elif kind == "chart":
        B += [("h2", result["data"].get("title") or "Chart"), ("chart_svg", {"svg": result["svg"], "description": result["description"]})]
    elif kind == "nlq":
        B += [("h2", "Question and answer"), ("p", f"Q: {result['question']}"), ("p", f"A: {result['answer']}"), ("note", f"Query used: {result['sql']}")]
    elif kind == "explain_change":
        B += [("h2", "Why the figure changed"), ("p", result["explanation"]), table(["Segment", "Change"], [[s["segment"], s.get("change", s.get("total_effect"))] for s in result["segments"][:12]], "Contribution by segment")]
    elif kind == "kpi":
        B += [("h2", f"KPI: {result['name']}"), ("p", f"Value {fnum(result['value'])}" + (f", target {fnum(result.get('target'))} ({result.get('status')})" if result.get("target") is not None else ""))]
    elif kind == "auto":
        B += [("h2", "Overview"), ("p", result["headline"])]
        for name, r in result["results"].items():
            sub = section_for({"chart_recommend": "chart_recommend"}.get(name, name), r, {}) if name in KINDS_WITH_SECTIONS else []
            B += sub
    return B


def build_report(title: str, runs: list[dict], *, dataset: dict | None = None, author: str = "", summary_override: str | None = None, include_methods: bool = True, include_appendix: bool = True,
                 audience: str = "management") -> dict:
    """``runs``: [{run_id, kind, params, result, result_hash, created_at}]. Returns {blocks, summary, ...} to render in any format."""
    if not runs:
        raise ValidationError("select at least one analysis run for the report")
    blocks: list[tuple] = [("title", title)]
    meta_line = f"Prepared {dt.date.today().isoformat()}" + (f" by {author}" if author else "") + (f" - dataset: {dataset['name']} (version {dataset['version']}, {dataset['rows']:,} rows)" if dataset else "")
    blocks.append(("p", meta_line))
    findings = []
    for r in runs:
        res = r["result"]
        k = r["kind"]
        if k == "quality":
            findings.append(f"Data quality: {res['overall_score']:.0f}/100 (grade {res['grade']})")
        elif k == "trend":
            findings.append(res["conclusion"])
        elif k in ("compare_groups", "compare_proportions"):
            findings.append(res["conclusion"])
        elif k == "academic":
            findings.append(res["headline"])
        elif k == "fin_variance":
            findings.append(res["headline"])
        elif k == "fin_fee_ledger":
            findings.append(res["reading"])
        elif k == "insights" and res["insights"]:
            findings += [i["headline"] for i in res["insights"][:3]]
        elif k == "forecast":
            f = res["forecast"][-1]
            findings.append(f"Forecast for {f['period']}: {fnum(f['point'])} (95% interval {fnum(f['lower'])} to {fnum(f['upper'])}), using {res['recommended']}")
        elif k == "inst_scorecard":
            findings.append(res["headline"])
        elif k == "auto" and res.get("headline"):
            findings.append(res["headline"])
        elif k in ("inst_retention", "inst_enrolment") and res.get("headline"):
            findings.append(res["headline"])
        elif k == "compare_periods":
            findings.append(res["conclusion"])
    summary = summary_override or ("; ".join(findings[:6]) + "." if findings else "This report collects the analyses listed below.")
    blocks += [("h1", "Summary"), ("p", summary)]
    if findings:
        blocks.append(("h2", "Key findings"))
        blocks += [("li", f) for f in findings[:10]]
    blocks.append(("h1", "Analysis"))
    for r in runs:
        blocks += section_for(r["kind"], r["result"], r["params"])
    if include_methods:
        blocks.append(("h1", "Methods"))
        blocks.append(("p", "All figures were computed from the dataset named above by the SILAS analysis engine. Tests are two-sided at the 5% level unless stated. P-values are not adjusted for multiple comparisons unless a table says so. Correlations and group differences describe association, not cause."))
        kinds = sorted({r["kind"] for r in runs})
        blocks.append(("p", "Analyses run: " + ", ".join(kinds) + "."))
    blocks.append(("h1", "Limitations"))
    lim = ["Results describe this dataset only and are as good as its data quality score.", "Observational comparisons cannot show that one factor caused another.", "Forecasts assume recent patterns continue; they cannot anticipate policy changes or shocks."]
    q = next((r["result"] for r in runs if r["kind"] == "quality"), None)
    if q and q["overall_score"] < 80:
        lim.insert(0, f"Data quality is {q['overall_score']:.0f}/100: treat small differences with caution.")
    blocks += [("li", l) for l in lim]
    if include_appendix:
        blocks.append(("h1", "Appendix: analyses behind this report"))
        blocks.append(table(["Run", "Analysis", "Result fingerprint", "Dataset fingerprint"], [[r.get("run_id", ""), r["kind"], (r.get("result_hash") or "")[:16], ((dataset or {}).get("fingerprint") or "")[:16]] for r in runs], "Every figure can be reproduced from these runs"))
    return {"blocks": blocks, "summary": summary, "sections": len(runs)}


def polish_summary(app, p, summary: str, runs: list[dict]) -> dict:
    """Optional model re-wording of the executive summary; rejected if it adds numbers that are not in the results."""
    try:
        res = AnaLLM(app).text(p, "report-summary", "Rewrite this executive summary for a college manager in 3-5 clear sentences. Keep every number exactly as written and add none.\n\n" + summary, temperature=0.2, max_tokens=300)
    except Exception as exc:
        return {"summary": summary, "source": "rules", "note": f"model unavailable ({type(exc).__name__})"}
    text = res.data if isinstance(res.data, str) else ""
    ok, why = grounded(text, {"s": summary, "r": [r["result"] for r in runs]}, min_words=10)
    if not ok:
        return {"summary": summary, "source": "rules", "note": f"model rewrite rejected ({why})"}
    return {"summary": text.strip(), "source": "model+rules", "model": res.model}


# ============================================================================================================ renderers
def to_html(report: dict, *, title: str, lang: str = "en") -> str:
    css = ("body{font-family:Georgia,serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#222;line-height:1.5}h1{border-bottom:2px solid #0072B2;padding-bottom:.2rem;margin-top:2rem}h2{margin-top:1.6rem}"
           "table{border-collapse:collapse;width:100%;margin:.8rem 0;font-size:.9rem}caption{text-align:left;font-weight:bold;padding:.3rem 0}th,td{border:1px solid #ccc;padding:.3rem .5rem;text-align:left;vertical-align:top}"
           "th{background:#eef4fa}.note{color:#555;font-size:.9rem;border-left:3px solid #E69F00;padding-left:.6rem;margin:.6rem 0}figure{margin:1rem 0}figcaption{font-size:.85rem;color:#555}@media print{body{max-width:none}h1{page-break-before:auto}}")
    out = [f'<!DOCTYPE html><html lang="{lang}"><head><meta charset="utf-8"><title>{html.escape(title)}</title><style>{css}</style></head><body><main>']
    li_open = False
    for kind, val in report["blocks"]:
        if kind != "li" and li_open:
            out.append("</ul>")
            li_open = False
        if kind == "title":
            out.append(f"<h1 style='border:none'>{html.escape(val)}</h1>")
        elif kind in ("h1", "h2", "h3"):
            out.append(f"<{kind}>{html.escape(val)}</{kind}>")
        elif kind == "p":
            out.append(f"<p>{_inline(val)}</p>")
        elif kind == "note":
            out.append(f'<p class="note">{_inline(val)}</p>')
        elif kind == "li":
            if not li_open:
                out.append("<ul>")
                li_open = True
            out.append(f"<li>{_inline(val)}</li>")
        elif kind == "table":
            cap = f"<caption>{html.escape(val['caption'])}</caption>" if val.get("caption") else ""
            out.append(f"<table>{cap}<thead><tr>" + "".join(f'<th scope="col">{html.escape(h)}</th>' for h in val["header"]) + "</tr></thead><tbody>" + "".join("<tr>" + "".join(f"<td>{html.escape(str(c))}</td>" for c in r) + "</tr>" for r in val["rows"]) + "</tbody></table>")
        elif kind == "chart":
            d = {**val, "type": val.get("type", "line"), "description": ""}
            d["description"] = charts.describe(d)
            out.append(f"<figure>{charts.render_svg(d)}<figcaption>{html.escape(d['description'])}</figcaption></figure>")
        elif kind == "chart_svg":
            out.append(f"<figure>{val['svg']}<figcaption>{html.escape(val['description'])}</figcaption></figure>")
    if li_open:
        out.append("</ul>")
    out.append("</main></body></html>")
    return "".join(out)


def _inline(s: str) -> str:
    return re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", html.escape(str(s)))


def to_blocks_plain(report: dict) -> list[tuple]:
    """Blocks in the model used by the shared DOCX/PDF/Markdown writers (charts become their text descriptions)."""
    out = []
    for kind, val in report["blocks"]:
        if kind == "note":
            out.append(("quote", val))
        elif kind == "chart":
            d = {**val, "type": val.get("type", "line"), "description": ""}
            out.append(("p", "Chart: " + charts.describe(d)))
        elif kind == "chart_svg":
            out.append(("p", "Chart: " + val["description"]))
        elif kind == "table":
            out.append(("table", {"header": val["header"], "rows": val["rows"]}))
        else:
            out.append((kind, val))
    return out


def render(report: dict, fmt: str, *, title: str) -> tuple[bytes, str, str]:
    """Returns (bytes, mime, extension)."""
    if fmt == "html":
        return to_html(report, title=title).encode("utf-8"), "text/html; charset=utf-8", "html"
    blocks = to_blocks_plain(report)
    if fmt == "md":
        from ..edu.export import to_markdown
        return to_markdown(blocks).encode("utf-8"), "text/markdown; charset=utf-8", "md"
    if fmt == "docx":
        from ..edu.export import to_docx
        return to_docx(blocks, title=title, author="SILAS"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"
    if fmt == "pdf":
        from ..doc.convert import to_pdf
        return to_pdf(blocks, title=title), "application/pdf", "pdf"
    raise ValidationError("format must be html, md, docx or pdf")
