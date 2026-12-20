# Batch 4 report - ANA: analytical intelligence (30 features, `ana` microservice)

**SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL** (gateway prefix `/api/v1/ana/*`, same SSO and permissions as every other module; see `docs/PORTAL_INTEGRATION.md`).
**Hugging Face models are downloaded once and run offline** (`python scripts/download_models.py`, `--only ana_timeseries` for the optional Chronos forecaster, `HF_HUB_OFFLINE=1`; see `docs/HUGGINGFACE.md`).
In ANA a model never computes a figure: it is used only for optional question planning, wording and column-description drafts, and every model text is checked against the computed numbers before it is shown.

## What was delivered

All 30 ANA features of the catalogue are implemented, routed (103 routes), covered by tests and registered GREEN. Each runs inside the `ana` service (port 8817, own process, own prefix, `ana.use` permission) and
goes through one engine: access control -> analysis registry (48 analyses) -> result hash -> stored run.

| Code | Feature | Where |
|---|---|---|
| ANA001 | General Data Analysis Engine | `runners.py` (`auto` + plan), `engine.py`, `store.py` |
| ANA002 / 003 / 004 | CSV / Excel / JSON analysis | `ingest.py`, `frame.py` |
| ANA005 | Database Query Assistance | `sqlq.py` (read-only sandboxed SQLite, linter, explainer, plan) |
| ANA006 | Statistical Analysis Integration | `stat_tests.py` (uses `silas/res/stats.py`) |
| ANA007 | Descriptive Statistics | `describe.py`, `numeric.py` |
| ANA008 / 009 / 010 | Data Quality / Missing Data / Outliers | `quality.py` |
| ANA011 | Pattern Recognition | `patterns.py` |
| ANA012 | Trend Analysis | `trends.py`, `timeseries.py` |
| ANA013 | Comparative Analysis | `compare.py` |
| ANA014 | Forecasting Integration | `forecast.py` (11 classical methods + optional Hugging Face Chronos) |
| ANA015 / 016 | Visualization Recommendations / Chart Generation | `charts.py` (pure-Python accessible SVG) |
| ANA017 | Analytical Report Generation | `report.py` (HTML, PDF, DOCX, Markdown) |
| ANA018 | Natural Language Data Queries | `nlq.py` |
| ANA019 | Business Intelligence Assistant | `bi.py` |
| ANA020 | Financial Data Interpretation | `finance.py` |
| ANA021 | Academic Performance Analysis | `academic.py` |
| ANA022 | Institutional Performance Analysis | `institution.py` |
| ANA023 | Statistical Explanation Engine | `explain.py` |
| ANA024 | Formula Generation Assistance | `formulas.py` (built-in formula engine verifies every formula) |
| ANA025 | Spreadsheet Intelligence | `spreadsheet.py` |
| ANA026 | Data Transformation Assistance | `transform.py` (34 steps, restricted expression language) |
| ANA027 | Dataset Documentation | `datadoc.py` |
| ANA028 | Insight Extraction | `insights.py` |
| ANA029 | Evidence-Based Recommendations | `recommend.py` |
| ANA030 | Analysis Reproducibility | `repro.py` (result hashes, replay, self-verifying bundle) |

Not CRUD, not skeletons: every feature computes something from the data (statistics, tests, forecasts, decompositions, formula evaluation, audits) and returns its evidence; see `docs/ANA_MODULE.md`.

## Size (measured with `wc -l`)

* `silas/ana/*.py` (32 modules): **10,169 lines**; with `silas/api/routes_ana.py` and `silas/register/batch4.py`: **10,813 lines** of source.
* Tests: 8 new test modules + `ana_base.py`: **2,911 lines, 249 tests**. The whole project suite is **751 tests, all passing** (502 from batches 1-3, 4 skipped as before).
* Many lines are long (the codebase style is dense); line counts are reported as measured, not as a quality measure.

## How it was tested

* Unit tests per feature, API tests through the real router/gateway/auth stack, access-control tests, and **planted-structure tests**: fixture datasets carry known effects (a campus effect, an attendance relation, a fee trend with a December peak, impossible marks, hidden missing codes,
  a typed-over spreadsheet cell...) and the tests assert the analyses *find them* and do not invent others in pure noise.
* **Numerical cross-checks against SciPy** (test-only dependency): skewness, kurtosis, quantiles, Pearson/Spearman and their p-values, OLS slope/intercept/p/R², one-way ANOVA, Kruskal-Wallis, Welch t, Mann-Whitney, Jarque-Bera, Kendall tau.
* **Live HTTP end-to-end**: migration 9 applied to a fresh database, `python -m silas.services.runner serve --service ana` started as its own process, an admin token created with the CLI, then over real HTTP: upload -> general analysis -> trend -> forecast -> natural-language query -> SVG chart -> verify run -> PDF report -> download -> reproducibility bundle -> SQL injection attempt (refused, 422) -> status. All passed.
  Separate-process isolation: unauthenticated requests get 401; `doc` routes are 404 on the `ana` process and `ana` routes are 404 on the `doc` process.
* The reproducibility bundle's `reproduce.py` was executed in a clean directory: MATCH for every deterministic run; after altering `data.csv` it reports DIFFER and exits 1.
* Model-assisted paths are tested through the **real ModelService / TaskLLM / HTTP stack with a model test double** (prompts, schema validation, repair, fallback, number verification); the Chronos adapter is tested with stand-in `chronos`/`torch` modules and a stand-in hub.

### Defects that testing found and that were fixed in this batch

| Found by | Defect | Effect if it had shipped |
|---|---|---|
| planted-trend test | Holt-Winters seasonal indices were initialised without removing the trend | seasonal forecasts ~150 KES-units off after a peak month; the backtest then chose a worse method |
| report test | duplicate `text-anchor` attribute on rotated chart labels | invalid SVG that strict XML parsers reject |
| spreadsheet test | mis-escaped regex in the "volatile functions" message | HTTP 500 whenever a workbook used `NOW()`/`RAND()` |
| imputation test | strategy validated only after the "nothing missing" shortcut | `mean` on a text column silently accepted |
| black-register test | the platform's JSON-schema checker does not support union types (`["string","null"]`) | the model question planner would never have worked |
| black-register test | model prose with *no* numbers was accepted as a "verified" narration | an empty or off-topic model answer could have been shown as an explanation |
| domain test | "Bank loan" classified as cash (pattern order) | wrong liquidity ratios |
| domain test | enrolment concentration index ignored the number of groups | two equal groups reported as "moderately concentrated" |
| ingest test | `Ksh.` currency prefix left a stray dot; repeated student numbers typed as categories; repeated IDs flagged as duplicate identifiers in long-format data | wrong types and false high-severity quality findings |
| 100,000-row benchmark | the variance test and ANOVA sums recomputed a mean per value (quadratic): 54 s | group comparison on large files effectively hung (now 0.3 s) |
| 100,000-row benchmark | k-means over all rows with restarts: 45 s | pattern recognition/insights very slow on large files (now ~9-11 s) |

## Measured performance (100,000 rows x 8 columns, one core, pure Python)

read CSV 1.8 s - describe 0.7 s - quality 0.4 s - missing 0.1 s - outliers 0.4-0.8 s - group comparison 0.3 s - trend 0.2 s - forecast 0.1 s - patterns 9 s - insights 11 s - general analysis (`auto`) 23 s.
Analyses with heavier algorithms are capped (150,000-200,000 rows) and ask for a seeded `sample`; long ones can be queued (`POST .../jobs`). Datasets above 500,000 rows are refused.

## Black register (code written, cannot run on a build machine)

* **BLK-HF-CHRONOS (ANA014)** - needs `chronos-forecasting`, `torch` and the downloaded `amazon/chronos-t5-small` weights. Until then `use_hf` returns a clear 503 with the install steps; the classical forecasters work. Verification steps are in `register/BLACK_REGISTER.md`.
* **BLK-HF-ANA-TEXT (ANA017, 018, 023, 027)** - needs an enabled chat model (downloaded Hugging Face weights served by the models service). The wording quality and question-planning accuracy of a real model have not been observed; the deterministic path is complete without it.

## Honest limits and what is NOT done

* **No UI.** Like earlier batches this is backend only (`ui_pending`: 30); `release_complete` is 0 for every ANA feature until the portal screens exist.
* **No real MAU files were seen.** Excel files in tests were built with openpyxl; the CSV/Excel readers are defensive (title rows, totals, decimal commas, merged cells) but real exports may expose cases not anticipated. Legacy `.xls` and password-protected files are refused with instructions.
* **ANA005 does not connect to the college's production databases**; it assists with SQL over uploaded datasets (sandboxed SQLite copy).
* **Pure-Python speed** is fine to ~100k rows (above); it is not a replacement for a data warehouse. NumPy/pandas would be faster but were deliberately not made mandatory.
* Statistical analysis assumes the data are what the user says they are; quality findings flag problems for a data owner and do not prove data wrong. Results are decision aids, not audit, tax or legal advice.
* The `ana.use` permission is granted to every role; per-programme data policies (who may analyse student-level data) are a college decision that still has to be configured.
* The model downloads (several GB for the chat model, ~190 MB for Chronos) were not performed here.

## Next batch (suggested)

Portal screens for ANA (upload, analyse, chart gallery, ask-your-data, report download, verify-this-number); then the next catalogue module. Open decision for the college: which roles may analyse student-level (personal) data, and the retention period for stored datasets and runs.
