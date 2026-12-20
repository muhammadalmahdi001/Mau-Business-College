# ANA - analytical intelligence module (batch 4)

**SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL.** ANA is the `ana` microservice (port 8817). Students, trainers, finance staff and management upload data (CSV, Excel, JSON) and get checked,
reproducible analysis back - statistics, trends, forecasts, charts, reports, plain-language answers, finance and academic analytics - through `/api/v1/ana/...` behind the same gateway, SSO and permissions as the other modules.

**Hugging Face models are downloaded once and run offline.** ANA never lets a model compute a figure. Models are used in four optional places (question planning, explanation wording, report-summary wording, column
descriptions) and one optional forecaster (Chronos). Pull them with `python scripts/download_models.py` (chat model) and `python scripts/download_models.py --only ana_timeseries` (Chronos), then run with `HF_HUB_OFFLINE=1`.
Model text is accepted only if it repeats figures from the computed result and adds none; otherwise the rule-written text is returned (see "How a model is allowed to help").

## Design in one page

```
upload (CSV / XLSX / JSON) --ingest--> typed Frame --store--> versioned dataset (zlib JSON blob + SHA-256 fingerprint)
                                                          |
   API route  -->  engine.run(kind, dataset, params) --> runners.REGISTRY[kind]  (pure function of data + params)
                         |                                      |
                 access control, audit,                 result  --> canonical JSON --> result hash --> ana_runs
                 metering, size guards                                   |
                                                 report (HTML/PDF/DOCX/MD) / bundle (ZIP + reproduce.py) / verify (replay)
```

* **One registry of analyses** (`silas/ana/runners.py`, 48 kinds). The API, the background jobs, the report builder and the reproducibility bundle all call the same functions, so a figure in a report can be re-created on
  another machine from `data.csv` + `runs.json` with `python reproduce.py`.
* **Everything is pure Python** (no NumPy/SciPy/pandas needed at run time). SciPy is used only in tests, to cross-check moments, correlations, regression, ANOVA, Kruskal-Wallis, Welch t, Mann-Whitney, Jarque-Bera and Kendall tau.
* **Datasets are immutable versions.** A transformation (ANA026) creates version N+1 with lineage (steps, source fingerprint, who, when); the original is untouched and every run names the version and fingerprint it used.
* **Access.** Owner / editor / viewer sharing like RES; confidential and restricted datasets cannot be shared; administrators can list metadata but not read rows; every denied access is audited and answered with 404 (no existence leak).

## Features and endpoints (generated from the router)

| Code | Feature | Endpoints |
|---|---|---|
| ANA001 | General Data Analysis Engine | `DELETE /api/v1/ana/datasets/<did>`<br>`DELETE /api/v1/ana/datasets/<did>/shares/<uid>`<br>`GET /api/v1/ana/datasets`<br>`GET /api/v1/ana/datasets/<did>`<br>`GET /api/v1/ana/datasets/<did>/export.csv`<br>`GET /api/v1/ana/datasets/<did>/plan`<br>`GET /api/v1/ana/datasets/<did>/preview`<br>`GET /api/v1/ana/datasets/<did>/shares`<br>`GET /api/v1/ana/datasets/<did>/versions`<br>`GET /api/v1/ana/datasets/<did>/versions/<v>`<br>`GET /api/v1/ana/jobs/<jid>`<br>`GET /api/v1/ana/kinds`<br>`GET /api/v1/ana/status`<br>`PATCH /api/v1/ana/datasets/<did>`<br>`POST /api/v1/ana/datasets`<br>`POST /api/v1/ana/datasets/<did>/analyse`<br>`POST /api/v1/ana/datasets/<did>/jobs`<br>`POST /api/v1/ana/datasets/<did>/report`<br>`POST /api/v1/ana/datasets/<did>/run`<br>`POST /api/v1/ana/datasets/<did>/shares` |
| ANA002 | CSV Analysis | `GET /api/v1/ana/datasets/<did>/preview`<br>`POST /api/v1/ana/datasets` |
| ANA003 | Excel Analysis | `GET /api/v1/ana/datasets/<did>/preview`<br>`POST /api/v1/ana/datasets` |
| ANA004 | JSON Analysis | `GET /api/v1/ana/datasets/<did>/preview`<br>`POST /api/v1/ana/datasets`<br>`POST /api/v1/ana/datasets/records` |
| ANA005 | Database Query Assistance | `POST /api/v1/ana/datasets/<did>/sql`<br>`POST /api/v1/ana/datasets/<did>/sql/check`<br>`POST /api/v1/ana/datasets/<did>/sql/draft` |
| ANA006 | Statistical Analysis Integration | `GET /api/v1/ana/stats/sample-size`<br>`POST /api/v1/ana/datasets/<did>/stats/test` |
| ANA007 | Descriptive Statistics | `POST /api/v1/ana/datasets/<did>/describe`<br>`POST /api/v1/ana/datasets/<did>/describe/correlation`<br>`POST /api/v1/ana/datasets/<did>/describe/crosstab`<br>`POST /api/v1/ana/datasets/<did>/describe/frequency`<br>`POST /api/v1/ana/datasets/<did>/describe/groups` |
| ANA008 | Data Quality Assessment | `POST /api/v1/ana/datasets/<did>/quality` |
| ANA009 | Missing Data Detection | `POST /api/v1/ana/datasets/<did>/impute`<br>`POST /api/v1/ana/datasets/<did>/missing` |
| ANA010 | Outlier Detection | `POST /api/v1/ana/datasets/<did>/outliers` |
| ANA011 | Data Pattern Recognition | `POST /api/v1/ana/datasets/<did>/clusters`<br>`POST /api/v1/ana/datasets/<did>/patterns` |
| ANA012 | Trend Analysis | `POST /api/v1/ana/datasets/<did>/trend` |
| ANA013 | Comparative Analysis | `POST /api/v1/ana/datasets/<did>/compare/benchmark`<br>`POST /api/v1/ana/datasets/<did>/compare/groups`<br>`POST /api/v1/ana/datasets/<did>/compare/periods`<br>`POST /api/v1/ana/datasets/<did>/compare/proportions` |
| ANA014 | Forecasting Integration | `GET /api/v1/ana/forecast/models`<br>`GET /api/v1/ana/status`<br>`POST /api/v1/ana/datasets/<did>/forecast` |
| ANA015 | Data Visualization Recommendations | `POST /api/v1/ana/datasets/<did>/charts/recommend` |
| ANA016 | Automatic Chart Generation | `POST /api/v1/ana/datasets/<did>/charts`<br>`POST /api/v1/ana/datasets/<did>/charts/svg` |
| ANA017 | Analytical Report Generation | `GET /api/v1/ana/reports`<br>`GET /api/v1/ana/reports/<rid>`<br>`POST /api/v1/ana/datasets/<did>/report`<br>`POST /api/v1/ana/reports` |
| ANA018 | Natural Language Data Queries | `GET /api/v1/ana/status`<br>`POST /api/v1/ana/datasets/<did>/nlq`<br>`POST /api/v1/ana/datasets/<did>/sql/draft` |
| ANA019 | Business Intelligence Assistant | `DELETE /api/v1/ana/dashboards/<dbid>`<br>`DELETE /api/v1/ana/kpis/<kid>`<br>`GET /api/v1/ana/dashboards`<br>`GET /api/v1/ana/dashboards/<dbid>`<br>`GET /api/v1/ana/kpis`<br>`GET /api/v1/ana/kpis/<kid>`<br>`POST /api/v1/ana/dashboards`<br>`POST /api/v1/ana/dashboards/<dbid>/render`<br>`POST /api/v1/ana/datasets/<did>/dashboard`<br>`POST /api/v1/ana/datasets/<did>/drill`<br>`POST /api/v1/ana/datasets/<did>/explain-change`<br>`POST /api/v1/ana/datasets/<did>/kpi`<br>`POST /api/v1/ana/kpis`<br>`POST /api/v1/ana/kpis/<kid>/evaluate` |
| ANA020 | Financial Data Interpretation | `POST /api/v1/ana/datasets/<did>/finance/fee-ledger`<br>`POST /api/v1/ana/datasets/<did>/finance/lines`<br>`POST /api/v1/ana/datasets/<did>/finance/variance`<br>`POST /api/v1/ana/finance/amortisation`<br>`POST /api/v1/ana/finance/break-even`<br>`POST /api/v1/ana/finance/cash-projection`<br>`POST /api/v1/ana/finance/ratios` |
| ANA021 | Academic Performance Analysis | `POST /api/v1/ana/datasets/<did>/academic` |
| ANA022 | Institutional Performance Analysis | `POST /api/v1/ana/datasets/<did>/institution/capacity`<br>`POST /api/v1/ana/datasets/<did>/institution/enrolment`<br>`POST /api/v1/ana/datasets/<did>/institution/portfolio`<br>`POST /api/v1/ana/datasets/<did>/institution/retention`<br>`POST /api/v1/ana/datasets/<did>/institution/scorecard` |
| ANA023 | Statistical Explanation Engine | `GET /api/v1/ana/glossary`<br>`POST /api/v1/ana/explain`<br>`POST /api/v1/ana/explain/narrate`<br>`POST /api/v1/ana/runs/<rid>/explain` |
| ANA024 | Formula Generation Assistance | `POST /api/v1/ana/datasets/<did>/formulas/generate`<br>`POST /api/v1/ana/datasets/<did>/formulas/verify`<br>`POST /api/v1/ana/formulas/evaluate` |
| ANA025 | Spreadsheet Intelligence | `POST /api/v1/ana/spreadsheet/audit` |
| ANA026 | Data Transformation Assistance | `GET /api/v1/ana/datasets/<did>/versions`<br>`GET /api/v1/ana/transform/steps`<br>`POST /api/v1/ana/datasets/<did>/impute`<br>`POST /api/v1/ana/datasets/<did>/transform`<br>`POST /api/v1/ana/datasets/<did>/transform/preview`<br>`POST /api/v1/ana/datasets/<did>/transform/suggest` |
| ANA027 | Dataset Documentation | `GET /api/v1/ana/datasets/<did>/documentation`<br>`GET /api/v1/ana/datasets/<did>/readme.md`<br>`POST /api/v1/ana/datasets/<did>/document`<br>`PUT /api/v1/ana/datasets/<did>/documentation` |
| ANA028 | Analytical Insight Extraction | `POST /api/v1/ana/datasets/<did>/insights` |
| ANA029 | Evidence-Based Recommendations | `POST /api/v1/ana/datasets/<did>/recommendations` |
| ANA030 | Analysis Reproducibility | `DELETE /api/v1/ana/runs/<rid>`<br>`GET /api/v1/ana/datasets/<did>/versions`<br>`GET /api/v1/ana/datasets/<did>/versions/<v>`<br>`GET /api/v1/ana/runs`<br>`GET /api/v1/ana/runs/<rid>`<br>`POST /api/v1/ana/bundles/verify`<br>`POST /api/v1/ana/datasets/<did>/bundle`<br>`POST /api/v1/ana/datasets/<did>/run`<br>`POST /api/v1/ana/runs/<rid>/explain`<br>`POST /api/v1/ana/runs/<rid>/verify`<br>`POST /api/v1/ana/runs/compare` |

Other endpoints: `GET /ana/kinds`, `GET /ana/status`, `GET /ana/jobs/<id>`, `POST /ana/datasets/<id>/jobs` (queue any analysis as a background job), `GET /ana/datasets/<id>/versions[/<n>]`, `GET /ana/datasets/<id>/export.csv`.

Every analysis route is `POST /ana/datasets/<id>/<path>` with the parameters in the JSON body plus optional `version`, `label` and `sample` (`{"n": 5000, "seed": 1}`). The response carries `run_id` and `result_hash`.

## The analyses, briefly

| Area | What it does that is not obvious |
|---|---|
| Readers (ANA002-004) | Detects delimiter/encoding/title rows/summary rows/decimal commas; understands `KES 45,000`, `(1,200)`, `12%`, day-first dates and flags ambiguous ones; native `.xlsx` reader (merged cells, dates, formulas, hidden sheets, macros flagged not run); JSON record discovery + flattening + optional array explosion with a depth guard. |
| SQL assistance (ANA005) | Queries run on an in-memory SQLite copy of the dataset: single read-only SELECT/WITH, SQLite authorizer (reads only the loaded tables and a function allow-list), time budget (progress handler), row cap, bound parameters. Linter (cartesian joins, `= NULL`, bare columns...), plain-language explanation, query plan. |
| Statistics (ANA006-007, 013) | Test chosen from column types; assumptions and effect sizes reported; Holm-adjusted pairwise tests; group differences are never presented as causes. |
| Data quality (ANA008-010) | Six scored dimensions with named rows; hidden missing codes (-999, "unknown"); a missingness-dependence screen; visible flagged imputation; outliers by IQR/MAD/z/Grubbs/Mahalanobis and never deleted. |
| Patterns (ANA011) | Correlations, associations, effects, dependencies, derived columns (`C = A + B`), concentration, zero-inflation, clusters (seeded k-means, silhouette); small effects are not reported as patterns. |
| Time series (ANA012, 014) | Mann-Kendall + Sen slope, change points relative to trend, seasonality; eleven forecasting methods chosen by rolling-origin backtest (MASE) with seeded bootstrap intervals; optional Chronos. |
| Charts/reports (ANA015-017) | Rule-based chart recommendations with reasons; accessible SVG with a text alternative; reports built from stored runs with methods, limitations and a traceability appendix. |
| Natural language (ANA018) | Question -> validated plan -> bound SQL -> executed on the data; the plan and SQL are always shown. |
| BI/finance/academic/institution (ANA019-022) | Contribution and Kitagawa rate/mix decompositions that reconcile exactly; textbook ratios with stated thresholds; MAU grading scale (configurable); retention matrices; RAG scorecards. |
| Formulas/spreadsheets (ANA024-025) | A built-in formula engine (~60 functions) verifies every generated formula against the data; auditing finds inconsistent formulas, typed-over cells, ranges that stop short, text numbers, circular references. |
| Transform/document (ANA026-027) | 34 deterministic steps with a restricted expression language; data dictionary, README, table schema and a personal-data screen. |
| Insight/recommend/reproduce (ANA028-030) | Ranked insights; recommendations with an A-D evidence grade and number checks; result hashes, replay, diff, and a self-verifying ZIP bundle. |

## How a model is allowed to help

1. **The model never computes.** All figures come from the registry functions.
2. **Question planning (ANA018).** The model gets the column names, types and the distinct values of low-cardinality categorical columns that are not personal data (name/ID/contact/sensitive columns are excluded) - never rows. It returns a JSON plan that must validate against the platform schema *and* against the dataset's real columns; it never writes SQL. Invalid plans fall back to the rule planner.
3. **Wording (ANA017, 023).** Text is accepted only if it is substantial, repeats at least one computed figure and contains no figure that is not in the result (`silas/ana/common.py: grounded`).
4. **Column descriptions (ANA027).** Drafts are labelled `draft - verify` and never replace owner-provided text.
5. **Chronos (ANA014).** Loaded with `local_files_only`; it competes in the same backtest as the classical methods and is recommended only when it wins on the college's data. Until installed, `use_hf` returns a 503 that lists the install steps.

## Reproducibility (ANA030)

* `result_hash` = SHA-256 of the canonical result (sorted keys, floats to 9 significant digits, timings/timestamps dropped).
* Date-dependent analyses record `today` / `as_at` in their parameters so they replay on any day; sampling and k-means/bootstrap are seeded.
* `POST /ana/runs/<id>/verify` re-executes on the exact dataset version and compares hashes, listing differences and a likely cause if they differ.
* `POST /ana/datasets/<id>/bundle` returns a ZIP (`data.csv`, `runs.json`, `reproduce.py`, `README.md`, `MANIFEST.json`); `python reproduce.py` prints MATCH/DIFFER per run and exits non-zero on any difference.

## Limits (configurable)

`ana.max_upload_mb` 40, 5,000,000 cells, 400 columns, 500,000 rows (analyses with heavier algorithms are capped lower and ask for a seeded sample), 60 versions per dataset, 200 datasets per user, JSON nesting 24, SQL 8 s / 5,000 rows, 60 pipeline steps, 40 runs per report.

## Running and testing

```
python -m silas.cli migrate                         # applies migration 9 (ANA tables)
python -m silas.services.runner serve --service ana --port 8817   # or: docker compose up ana
python -m unittest tests.test_ana_ingest tests.test_ana_stats tests.test_ana_time tests.test_ana_viz \
                   tests.test_ana_domain tests.test_ana_tools tests.test_ana_insight_repro tests.test_ana_black
```
