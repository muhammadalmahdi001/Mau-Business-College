"""Batch-4 implementation status: the ANA module (ANA001-ANA030, ``ana`` microservice) - analytical intelligence for MAU Business College.

Status vocabulary as in batch1.py/batch3.py.  Everything in ANA that produces a *figure* is deterministic Python (statistics, SQL on a sandboxed copy of the data, formulas evaluated by a built-in engine); the
Hugging Face models enter only in four optional, verified places - planning a natural-language question (ANA018), re-wording an explanation (ANA023), polishing a report summary (ANA017), drafting column descriptions
(ANA027) - and in one optional forecaster (Chronos, ANA014).  Model text is accepted only if every number in it can be traced to the computed result; otherwise the deterministic text is returned.  Those paths are
tested with a model test double (and the Chronos path with a fake forecaster); their behaviour with the real downloaded weights is in the BLACK register.
"""
A = "silas/ana/"
RA = "silas/api/routes_ana.py"
SC = "silas/ana/store.py"
EN = "silas/ana/engine.py"
RUN = "silas/ana/runners.py"
LLM_OPT = "an optional Hugging Face wording pass is accepted only if it repeats the computed figures and adds none (tested through the real model stack with a test double; the wording of a real downloaded model is covered by BLK-HF-ANA-TEXT)"
HFTS = ["BLK-HF-CHRONOS"]
HFTX = ["BLK-HF-ANA-TEXT"]
SMALLSAMPLE = "statistical power depends on sample size; the result states n and the test used so a reviewer can judge it"

# code: (service, status, files, limitation, missing_dependencies, ui_required)
B4 = {
 "ANA001": ("ana", "GREEN", [A + "runners.py", A + "engine.py", A + "store.py", RA], "datasets up to 40 MB / 500,000 rows (configurable); analyses above their row cap require a seeded sample; interactive use is synchronous and long runs can be queued as jobs", [], True),
 "ANA002": ("ana", "GREEN", [A + "ingest.py", A + "frame.py", RA], "delimiter, encoding, title rows, summary rows, decimal commas, KES/percent/accounting formats and day-first dates are detected and reported; ambiguous dates are flagged, not guessed silently", [], True),
 "ANA003": ("ana", "GREEN", [A + "ingest.py", RA], "native .xlsx reader (no openpyxl needed): sheets, merged cells, dates, formulas (cached values), hidden sheets, macros flagged and never run; legacy .xls and password-protected files are refused with instructions", [], True),
 "ANA004": ("ana", "GREEN", [A + "ingest.py", RA], "JSON and JSON-lines with record discovery, flattening, optional explosion of one nested array; nesting deeper than 24 levels is refused", [], True),
 "ANA005": ("ana", "GREEN", [A + "sqlq.py", RA], "queries run on an in-memory SQLite copy of the dataset (read-only, authorizer + time budget + row cap); it assists with SQL for these datasets and does not connect to the college's production databases", [], True),
 "ANA006": ("ana", "GREEN", [A + "stat_tests.py", RA], "uses the RES statistics engine (p-values reported to 4 decimals); automatic test selection is a convenience - assumptions are shown with each result", [], True),
 "ANA007": ("ana", "GREEN", [A + "describe.py", A + "numeric.py", RA], "moments and quantiles cross-checked against SciPy; Jarque-Bera normality is unreliable below 8 values and is skipped there", [], True),
 "ANA008": ("ana", "GREEN", [A + "quality.py", RA], "rule-based checks with stated thresholds; plausibility ranges are built in for age, GPA, attendance and years, others must be supplied; the score flags problems for a data owner and does not prove data is wrong", [], True),
 "ANA009": ("ana", "GREEN", [A + "quality.py", RA], "the MCAR/MAR screen shows association with other columns; it cannot prove data are missing at random; imputation is visible (flag column) and never applied silently", [], True),
 "ANA010": ("ana", "GREEN", [A + "quality.py", RA], "outliers are reported, never removed; Grubbs assumes approximate normality; fewer than 8 values are not assessed", [], True),
 "ANA011": ("ana", "GREEN", [A + "patterns.py", A + "numeric.py", RA], "patterns are statistical leads, not causes; with many columns some appear by chance (group and calendar effects require p < 0.01 / 0.001); k-means is seeded and reports weak structure honestly", [], True),
 "ANA012": ("ana", "GREEN", [A + "trends.py", A + "timeseries.py", RA], "Mann-Kendall tau cross-checked against SciPy; trends need at least 6 periods; change points are reported relative to the fitted trend when a trend exists", [], True),
 "ANA013": ("ana", "GREEN", [A + "compare.py", RA], "ANOVA, Kruskal-Wallis, Welch t and Mann-Whitney p-values cross-checked against SciPy; Holm-adjusted pairwise tests; group differences are not causes; " + SMALLSAMPLE, [], True),
 "ANA014": ("ana", "GREEN", [A + "forecast.py", A + "timeseries.py", RA], "eleven classical methods selected by rolling-origin backtest with seeded bootstrap intervals (needs at least 8 observations; below 24 intervals are optimistic); the optional Hugging Face Chronos forecaster raises a clear 503 until installed (BLK-HF-CHRONOS) and, when present, competes in the same backtest", HFTS, True),
 "ANA015": ("ana", "GREEN", [A + "charts.py", RA], "rule-based recommendations with reasons and cautions (truncated axes, pie limits, skew)", [], True),
 "ANA016": ("ana", "GREEN", [A + "charts.py", RA], "pure-Python accessible SVG (title, description, text alternative, colour-blind-safe palette); eleven chart types; no PNG output without a rasteriser", [], True),
 "ANA017": ("ana", "GREEN", [A + "report.py", EN, RA], "reports are assembled from stored runs by rules; HTML carries the charts, DOCX/PDF carry their text descriptions; " + LLM_OPT, HFTX, True),
 "ANA018": ("ana", "GREEN", [A + "nlq.py", A + "sqlq.py", RA], "a deterministic planner answers common question shapes; unsupported phrasings are refused with the column list rather than guessed; the optional model planner returns JSON only and is validated against the schema before use (BLK-HF-ANA-TEXT)", HFTX, True),
 "ANA019": ("ana", "GREEN", [A + "bi.py", A + "institution.py", EN, RA], "KPI definitions and dashboards are stored per user and respect dataset sharing; change explanations reconcile exactly (Kitagawa for averages and rates)", [], True),
 "ANA020": ("ana", "GREEN", [A + "finance.py", RA], "textbook formulas with stated thresholds; line-item detection is name-pattern based; not audit, tax or investment advice", [], True),
 "ANA021": ("ana", "GREEN", [A + "academic.py", RA], "the default MAU scale (A>=70, B 60-69, C 50-59, D 40-49, E<40) and classification bands are configurable per request; at-risk flags state their reasons and are prompts for a conversation", [], True),
 "ANA022": ("ana", "GREEN", [A + "institution.py", RA], "retention treats a student absent from the last term as lost unless the roll is filtered for graduates; targets must be supplied by the college", [], True),
 "ANA023": ("ana", "GREEN", [A + "explain.py", RA], "explanations are rule-written from the numbers; " + LLM_OPT, HFTX, True),
 "ANA024": ("ana", "GREEN", [A + "formulas.py", RA], "a built-in engine evaluates ~60 Excel functions to verify every generated formula; dynamic-array and LAMBDA functions are not supported; MAXIFS/IFS need Excel 2019+ (alternatives are offered)", [], True),
 "ANA025": ("ana", "GREEN", [A + "spreadsheet.py", RA], "audits .xlsx only; checks are structural (inconsistent formulas, hard-codes, short ranges, text numbers, circular references, volatile functions, hidden sheets, macros, external links)", [], True),
 "ANA026": ("ana", "GREEN", [A + "transform.py", EN, RA], "34 step types, each deterministic; expressions use a restricted language (no attribute access, imports or calls beyond a fixed list); results are new immutable versions with lineage", [], True),
 "ANA027": ("ana", "GREEN", [A + "datadoc.py", EN, RA], "meanings are owner-provided, name-inferred, or (optionally) model drafts labelled 'draft - verify'; the personal-data screen is a prompt for the data owner, not a legal determination; " + LLM_OPT, HFTX, True),
 "ANA028": ("ana", "GREEN", [A + "insights.py", RA], "headlines are rule-written from computed statistics; ranking is effect x certainty x coverage discounted by data quality", [], True),
 "ANA029": ("ana", "GREEN", [A + "recommend.py", RA], "recommendations are decision aids from one dataset; the A-D evidence grade follows an explicit rubric; every number in a recommendation is checked against its evidence", [], True),
 "ANA030": ("ana", "GREEN", [A + "repro.py", A + "runners.py", EN, RA], "deterministic analyses replay to an identical result hash (verified in tests and by the bundled reproduce.py); model-assisted prose is excluded from hash checks", [], True),
}

BLACK_B4 = [
 {"id": "BLK-HF-CHRONOS", "features": ["ANA014"], "missing": "the chronos-forecasting and torch packages and the downloaded weights of amazon/chronos-t5-small (or another Chronos checkpoint) on the ANA node",
  "implemented": "HFTimeSeriesForecaster: availability check, offline load from the local Hugging Face cache (local_files_only), probabilistic samples for intervals, entry into the same rolling-origin backtest as the classical methods; a clear 503 with install steps while absent; exercised with a fake forecaster in tests",
  "activate": ["pip install chronos-forecasting torch", "python scripts/download_models.py --only ana_timeseries", "export HF_HUB_OFFLINE=1"],
  "verify": ["GET /api/v1/ana/forecast/models shows huggingface.available == true", "POST /api/v1/ana/datasets/<id>/forecast {\"use_hf\": true, ...} returns hf_chronos in backtest.scores", "python -m unittest tests.test_ana_time.Forecasting -v"]},
 {"id": "BLK-HF-ANA-TEXT", "features": ["ANA017", "ANA018", "ANA023", "ANA027"], "missing": "an enabled chat model in the model registry (Hugging Face weights downloaded with scripts/download_models.py and served by the models service) - the quality of its wording and question planning has not been observed here",
  "implemented": "AnaLLM wrapper through the platform's ModelService; model question planner (JSON schema, strict validation against the dataset's columns, never writes SQL or sees rows); number-verified explanation narration; report-summary polishing; column description drafts labelled 'draft - verify'; every path falls back to the deterministic text; all tested with a model test double including rejection of invented numbers",
  "activate": ["python scripts/download_models.py --only chat_default", "register the model in the models service (docs/HUGGINGFACE.md)"],
  "verify": ["POST /api/v1/ana/datasets/<id>/nlq {\"question\": \"...\", \"use_model\": true} reports planner == 'model' when the model plan validated", "POST /api/v1/ana/explain/narrate returns source == 'model+rules' with numbers_verified", "python -m unittest tests.test_ana_tools.Explanations -v"]},
]
