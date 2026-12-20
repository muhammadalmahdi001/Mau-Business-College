# S.I.L.A.S. — Systematic Information-Learning and Analysis Software
**Institutional AI platform for MAU BUSINESS COLLEGE — Batches 1–3: SIL · MOD · INT · KNO · EDU · DOC · RES**

> ## Two project decisions that shape every file in this repository
> 1. **SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL.** It is an independent platform (own backend, schema, model layer, knowledge base, permissions and API) that the portal consumes through a documented REST/SSE API (`/api/v1`) and **single sign-on** (`POST /auth/portal` or the `X-MAU-Portal-Assertion` header). It never depends on the LMS being online. See `docs/PORTAL_INTEGRATION.md`.
> 2. **HUGGING FACE MODELS WILL BE DOWNLOADED AND USED.** Hugging Face is a first-class provider: `models/huggingface.py` downloads models once (`scripts/download_models.py`, `silas hf-pull`), then runs them fully offline (`HF_HUB_OFFLINE=1`) via `transformers` (chat, streaming), `sentence-transformers` (embeddings) and a cross-encoder (reranking). Hosted HF Inference Providers/Endpoints/TGI are also supported. See `docs/HUGGINGFACE.md`.

## What is in this batch
**Batch 2 adds the `edu` microservice (module EDU, 35 features): see `docs/EDU_MODULE.md` and `BATCH2_REPORT.md`.**

**Batch 4 adds the `ana` microservice (ANA, 30 features): see `docs/ANA_MODULE.md` and `BATCH4_REPORT.md`. SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL; Hugging Face models are downloaded once and run offline.**

**Batch 3 adds the `doc` (DOC, 25 features) and `res` (RES, 30 features) microservices: see `docs/DOC_MODULE.md`, `docs/RES_MODULE.md` and `BATCH3_REPORT.md`. SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL and runs Hugging Face models downloaded once and executed offline.**

| Module | Codes | Microservice | Result |
|---|---|---|---|
| SIL Core platform | SIL001–025 | `platform` | lifecycle, config (versioned), registry, health, gateway, sessions, tenancy, jobs/queue/scheduler, events, orchestration, features, metering, exceptions, recovery, maintenance, hash-chained audit |
| MOD Model infrastructure | MOD001–035 | `models` | adapters (OpenAI-compatible, Gemini, Anthropic, DeepSeek, Ollama, **Hugging Face**, custom), registry/versions/discovery, routing, fallback, failover, load balancing, rate limits, key vault, benchmarking, comparison, integration testing |
| INT Conversation engine | INT001–030 | `chat` | multi-turn RAG chat, streaming, regeneration, branching, search, export, sharing, feedback, memory (session/user/institutional), intent/entity/language/ambiguity, safety, personalisation |
| DOC Document intelligence | DOC001–025 | `doc` | reader, summaries, Q&A, comparison, translation, rewriting, classification, extraction, tables, structure, entities, quality/consistency/completeness, metadata, conversion, search, collections, annotation, highlighting, chat, multi-document reasoning, knowledge links, access control, processing history |
| RES Research intelligence | RES001–030 | `res` | assistant, topics, questions, proposals, literature analysis/review, discovery, classification, reliability, evidence, comparison, gaps, methodology, statistics, reports, citations, bibliographies, reference checks, document/argument analysis, fact checking, contradictions, timeline, workspace, export, collaboration, version control, appraisal, integrity, archive |
| EDU Academic intelligence | EDU001–035 | `edu` | tutor, learner model, question banks, study plans, revision, cases/practicals, lesson planning, teaching materials (DOCX/PPTX), competency tracking, analytics, feedback, multilingual, accessibility, summarisation, academic Q&A, references |
| KNO Knowledge intelligence | KNO001–035 | `knowledge` | ingestion (DOCX/XLSX/PPTX/PDF/HTML/CSV/JSON/OCR), chunking, embeddings, vector store, hybrid search, RAG, citations + verification, approval workflow, versioning, conflicts, gaps, analytics, backup/restore |

Run `python scripts/verify_register.py` — the audit fails if the register disagrees with the code or tests. **Read `register/FEATURE_REGISTER.md` and `register/BLACK_REGISTER.md` first.**

## Honest status (see register for per-feature detail)
* **No user interface is included in batch 1.** The UI belongs to the `UX` module (batch 7). Batch 1 delivers the complete REST + SSE surface the portal UI will call. Features that imply a UI are flagged `ui_required` and are not counted `release_complete`.
* **No fake AI.** Every AI path calls a configured model or fails with `503 no_model_available`. The local protocol servers in `tests/fixtures/stub_servers.py` are *test doubles*, used only by tests, and never imported by product code.
* GREEN means tested in this environment. Anything needing Hugging Face weights, PyTorch, Tesseract, PostgreSQL/pgvector, Redis, Docker, live cloud keys or the live portal is **BLACK** or **YELLOW (stub-verified)** and listed with exact activation and verification steps.

## Quick start (development, no third-party packages except `cryptography`)
```bash
bash scripts/install.sh                       # venv, deps, .env, migrations   (add --hf for the ML stack, --prod for prod extras)
source .venv/bin/activate && set -a && source .env && set +a
python -m silas.cli create-admin              # prints an admin bearer token
python -m silas.services.runner serve --service all --port 8800
curl -H "Authorization: Bearer <token>" localhost:8800/api/v1/me
```
Download models and register them: `python scripts/download_models.py --register` (needs `requirements-hf.txt`).

Microservice topology (each module independently deployable): `python -m silas.services.runner serve --service models --port 8811` … and `gateway --upstream models=http://…`. Compose file: `deploy/docker-compose.yml`.

## Layout
```
silas/core        SIL  platform services          silas/models     MOD  model layer (+ huggingface.py)
silas/chat        INT  conversation engine        silas/knowledge  KNO  ingestion, search, RAG, governance
silas/api         WSGI framework + per-service routes   silas/services  service host + edge gateway proxy
silas/register    feature catalogue (455 codes), status data, generator      silas/cli.py  operator CLI
tests/            230+ automated tests            register/   generated register (json/csv/md) + BLACK register
docs/             architecture, portal, HF, API, testing, deployment, privacy      deploy/  Docker + env templates
```
Feature codes appear in module docstrings, migration records (`schema_migrations.features`), route metadata, test names, and the register.


## Batch 6
INS institutional intelligence (`/api/v1/ins`), agent tools for ANA/DOC/RES/EDU/INS, workflow dry-run and the personal-data hub. See BATCH6_REPORT.md and docs/INS_MODULE.md.
