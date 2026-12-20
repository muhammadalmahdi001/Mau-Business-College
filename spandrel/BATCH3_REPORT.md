# SILAS — Batch 3 report (DOC + RES)

**SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL.**
**This batch uses Hugging Face models that are downloaded once (`python -m silas.cli hf-pull`) and run offline through `ModelService`. See `models.manifest.json → doc_res_recommended`, `docs/HUGGINGFACE.md`.**

## What is in this zip
Built on `silas-batch2.zip` (nothing from batches 1–2 was removed; all 356 earlier tests still pass).

| Module | Features | Microservice | Routes | Tables |
|---|---|---|---|---|
| DOC document intelligence | DOC001–DOC025 (25) | `doc`, port 8815 | 82 | migration 7, 14 tables |
| RES research intelligence | RES001–RES030 (30) | `res`, port 8816 | 148 | migration 8, 25 tables |

55 features, each wired end to end: schema → service class → REST route (permission, feature flag, schema validation) → registered in the microservice → tests through the HTTP API. There are no CRUD-only features: every feature has logic that is
verified (see `docs/DOC_MODULE.md`, `docs/RES_MODULE.md`).

## Numbers (measured, not estimated)
* New Python source: **12,162 physical lines in 41 files** (shared AI layer `silas/ai`, `silas/doc`, `silas/res`, the two route modules, register). New tests: **2,058 lines in 13 files**. Many lines are long (batch-2 style); `prettier` does not format Python, and re-wrapping with `black` would raise the physical count but add no functionality, so I report the raw count.
* Test suite: **502 tests, all passing** (356 from batches 1–2 + 146 new; 4 skipped = optional-dependency tests as before). Register audit: **0 problems**.
* Feature status (`register/`): DOC 19 GREEN + 6 YELLOW, RES 26 GREEN + 4 YELLOW. No RED in DOC/RES.

## Scope note (please check)
The batch-2 report planned "RES, DOC, ANA" for batch 3, but the catalogue (`silas/register/catalogue.py`) assigns ANA to batch 4. I followed the catalogue: **ANA (30 features) is not in this batch** and remains RED in the register.

## What was verified how
* **Statistics** (`res/stats.py`): t-tests, Mann-Whitney, ANOVA, chi-square (± Yates), Pearson (with Fisher CI), Spearman, multiple regression, skewness/CI were cross-checked against SciPy to 4 decimals; the reference values are asserted in tests. Sample-size formulas match published values (385, 278, 286, 63 per group, 85, …). Cronbach's alpha equals NumPy. statcheck/GRIM verified on known cases.
* **Documents:** real DOCX, XLSX and PDF files are generated in tests, ingested, searched, converted (DOCX/PDF/PPTX/XLSX read back; LibreOffice external engine verified), and macros/PDF-JavaScript files are blocked.
* **Models:** the model-backed features run against a deterministic test double (`tests/fixtures/ai_stub.py`, not AI) that returns schema-valid output derived from the prompt. This exercises the real prompts, JSON-schema validation, repair loop and the verification layer (verbatim quotes, existing cite keys, numbers present in the evidence, figure preservation). **It does not tell you how good a real Hugging Face model's output is** — that is why those 10 features are YELLOW: DOC002, DOC003, DOC005, DOC006, DOC021, DOC022, RES001, RES004, RES006, RES007 (RES007's external part also needs egress).
* **External search:** Crossref/OpenAlex providers are exercised over real HTTP against a local double. Real internet access was not available here (BLK-SCHOLAR-API).
* **Microservices:** `doc` and `res` were started as separate processes: both require auth (401), and each returns 404 for the other's routes.

## Things you should know
* Run `python -m silas.cli migrate` before starting several services on a new database (parallel first-time migration races; I also made default-tenant creation race-safe).
* Pattern/rule-based NLP (entities, argument evaluation, fact checking, quality checks) is GREEN as software, but its accuracy on real MAU documents has not been measured — each register entry says so.
* `reportlab`, `python-docx`, `python-pptx`, `openpyxl` were added to `requirements-prod.txt` (PDF/Word/PowerPoint/Excel). A built-in PDF writer is used if ReportLab is missing.
* Notifications are stored (RES026) for the portal to display; e-mail/SMS delivery belongs to a later module. No UI is included (batch 7).
* Black register additions: BLK-SCHOLAR-API, BLK-LIBREOFFICE, BLK-HF-EMBED (with activation and verification steps).

## Run it
```
pip install -r requirements.txt            # tests use python-docx, openpyxl, reportlab, pypdf
python -m unittest discover -s tests -t .  # 502 tests
python scripts/verify_register.py
python -m silas.cli migrate
python -m silas.services.runner serve --service doc --port 8815
python -m silas.services.runner serve --service res --port 8816
```
