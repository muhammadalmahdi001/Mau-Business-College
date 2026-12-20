# Batch 2 report - EDU (academic intelligence), microservice `edu`

> **SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL** (same SSO, roles, tenancy and `/api/v1` surface as batch 1 - see `docs/PORTAL_INTEGRATION.md`).
> **HUGGING FACE MODELS WILL BE DOWNLOADED AND USED** - EDU generates only through `ModelService`, so the local Hugging Face adapter serves it (`docs/HUGGINGFACE.md`, `models.manifest.json` -> `edu_recommended`).

## Delivered
All 35 EDU codes (EDU001-EDU035), each with an HTTP route, a service implementation, database tables (migration 6) and automated tests. EDU runs as its own service
(`python -m silas.services.runner serve --service edu --port 8814`; compose service `edu`; verified to boot alone, require auth, and expose only `/edu/*`).
97 routes were added (platform now documents 230). Details: `docs/EDU_MODULE.md`, `register/FEATURE_REGISTER.md`.

| Status | Count | Codes |
|---|---|---|
| GREEN (deterministic, fully tested) | 11 | EDU003, 004, 005, 008, 009, 010, 020, 022, 027, 028, 031 |
| YELLOW (output quality depends on a model: orchestration tested with a deterministic model double, never yet with the real Hugging Face model) | 24 | the rest |
| BLACK / RED | 0 / 0 | - |
New BLACK dependencies: `BLK-EDU-VISION` (alt text needs a vision model), `BLK-CROSSREF` (live DOI lookup needs internet). See `register/BLACK_REGISTER.md`.

## Code volume (physical lines, counted by `wc -l`)
* `silas/edu/*.py` 6,780 + `silas/api/routes_edu.py` 606 = **7,386 lines of EDU source** (6,426 non-blank, non-comment). **This is below the 10,000-line target for source alone.**
* Tests: 2,413 lines (125 new tests); plus 70 lines of migration, 58 of register data, docs.
* Whole repository now: batch 1 (14.6k lines incl. tests) + batch 2 (~10k incl. tests).

## Verification performed in this environment
* Full suite: **356 tests, all pass** (231 from batch 1 + 125 new; 4 skipped by design). `python scripts/verify_register.py` -> 0 problems.
* DOCX/PPTX output opened with `python-docx` and `python-pptx` and re-read by SILAS's own KNO extractors.
* Migration 6 up/down/up verified; batch-1 tests that hard-coded migration/service counts were updated (documented below).
* The tests found and fixed real defects (SSML chunk overflow, over-lenient name check, impossible minute allocation, evidence-type counting, risk scores that rated 0%-accuracy learners "low", unreleased feedback visible to its subject, session-level integrity bypass, retrieval returning nothing for long queries, `detect_language` misuse).

## Not verified (be sceptical until done)
* **No real language model was used.** All model behaviour was exercised through `tests/fixtures/edu_stub.py`, a deterministic double. Prompt wording, tutoring quality, MCQ quality, Kiswahili translation and summarisation quality are unproven. Do the Hugging Face run (`docs/EDU_MODULE.md`, Testing) before staging.
* PostgreSQL (the SQL is portable and unique-index-on-expression `lower(term)` is valid there, but untested), real portal SSO, and any UI.
* Learner-model parameters are textbook defaults, not calibrated on MAU data.

## Changes to batch-1 files
`core/schema.py` (migration 6), `core/security.py` (`edu.use|teach|analytics`), `core/lifecycle.py` (`install_edu`), `core/service_descriptor.py`, `api/app.py`, `register/generate.py`, deployment compose/Dockerfile comments,
README, `models.manifest.json`; tests updated: migration list `[1..6]`, service set includes `edu`.

## Next (batch 3 per the plan): RES, DOC, ANA modules.
