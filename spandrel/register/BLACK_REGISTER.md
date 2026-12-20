# BLACK dependency and verification register

## BLK-HF-INFERENCE  (MOD007, KNO014, KNO017, KNO020, INT008, INT019, INT020, INT027, INT028, MOD018, MOD032, MOD035)
- **Missing:** torch, transformers, sentence-transformers, accelerate (optional bitsandbytes), downloaded model weights, CPU/GPU
- **Already implemented:** HuggingFaceLocalAdapter (chat, streaming via TextIteratorStreamer, embeddings via sentence-transformers, cross-encoder rerank), LRU model cache, 4-bit option, chat templates, offline-only loading (local_files_only=True)
- **Activate:**
  - `pip install -r requirements-hf.txt`
  - `python -m silas.cli hf-pull --manifest models.manifest.json`
  - `export HF_HUB_OFFLINE=1  # after download`
- **Verify:**
  - SILAS_HF_LIVE_TESTS=1 SILAS_HF_CHAT_MODEL=<repo> python -m unittest tests.test_huggingface -v
  - POST /api/v1/models/<id>/integration-test for every registered model
  - POST /api/v1/models/<id>/benchmark for suites basic_qa, instruction_following, json_output, grounding
  - POST /api/v1/knowledge/evaluate with a labelled MAU question set

## BLK-HF-DOWNLOAD  (MOD007)
- **Missing:** huggingface_hub, internet access (or a pre-populated HF cache), HF token for gated models
- **Already implemented:** HuggingFaceHubManager.download (snapshot_download with ignore patterns), cache listing/verification, deletion, API job models.hf_download, scripts/download_models.py
- **Activate:**
  - `pip install huggingface_hub`
  - `export SILAS_HF_TOKEN=<token>  # gated models only`
  - `python scripts/download_models.py`
- **Verify:**
  - GET /api/v1/models/huggingface/cache shows complete=true
  - python -m unittest tests.test_huggingface (HubManagerTests)

## BLK-LIVE-PROVIDERS  (MOD002, MOD003, MOD004, MOD005, MOD006, MOD035)
- **Missing:** provider API keys / a running Ollama server / outbound internet
- **Already implemented:** OpenAI-compatible, Gemini, Anthropic, DeepSeek and Ollama adapters incl. streaming and embeddings (tested against a local protocol double)
- **Activate:**
  - `POST /api/v1/models/providers  (kind, base_url, api_key) then POST /models/providers/<id>/discover`
- **Verify:**
  - POST /api/v1/models/<id>/integration-test for each provider's model

## BLK-POSTGRES  (OPS006, OPS007, SIL001)
- **Missing:** PostgreSQL server + psycopg 3
- **Already implemented:** Database dialect translation (placeholders, AUTOINCREMENT, REAL, BLOB), migrations, pg_dump backup script
- **Activate:**
  - `pip install 'psycopg[binary]>=3.1'`
  - `export SILAS_DATABASE_URL=postgresql://silas:***@db/silas`
  - `python -m silas.cli migrate`
- **Verify:**
  - python -m unittest discover -s tests -t .   # with SILAS_TEST_DATABASE_URL pointing at a scratch database (see docs/TESTING.md)
  - python -m silas.cli migrate --target -1 then migrate (round-trip)

## BLK-PGVECTOR  (KNO015)
- **Missing:** PostgreSQL with the pgvector extension
- **Already implemented:** PgVectorStore (vector(N) column, HNSW cosine index, same filter clauses as the SQLite store)
- **Activate:**
  - `CREATE EXTENSION vector;`
  - `set config knowledge.vector_backend=pgvector and knowledge.embedding_dim=<model dim>`
  - `POST /api/v1/knowledge/reindex`
- **Verify:**
  - GET /api/v1/knowledge/vector-store reports backend=pgvector
  - POST /api/v1/knowledge/evaluate and compare recall with the SQLite backend

## BLK-REDIS  (SIL015)
- **Missing:** Redis server + redis-py
- **Already implemented:** RedisQueue (sorted-set scheduling, hash job state, retries, dead-letter)
- **Activate:**
  - `pip install redis`
  - `export SILAS_REDIS_URL=redis://redis:6379/0`
- **Verify:**
  - Run the DbQueue job tests with RedisQueue injected (tests/test_core_platform.py::EventsJobsScheduler)

## BLK-OCR  (KNO009, KNO010)
- **Missing:** Pillow, pytesseract, tesseract-ocr binary (+ language packs eng, swa), PyMuPDF for scanned PDFs
- **Already implemented:** ocr_image (grayscale/autocontrast/upscale, line grouping, confidence), image extractor, scanned-PDF per-page OCR
- **Activate:**
  - `apt install tesseract-ocr tesseract-ocr-eng tesseract-ocr-swa`
  - `pip install pillow pytesseract pymupdf`
- **Verify:**
  - Upload a scanned PDF and a photo of a notice via POST /api/v1/knowledge/documents; check metadata.ocr_confidence and searchability

## BLK-PYMUPDF  (KNO005)
- **Missing:** PyMuPDF (fitz)
- **Already implemented:** PyMuPDF extraction path with page numbers, metadata, password detection
- **Activate:**
  - `pip install pymupdf`
- **Verify:**
  - Ingest a multi-page PDF and confirm extraction_method == 'pymupdf' and page numbers on chunks

## BLK-PORTAL  (INTG001, INTG003)
- **Missing:** A reachable MAU BUSINESS COLLEGE portal that issues SSO assertions
- **Already implemented:** PortalSSO (HS256 shared secret or RS256 public key; iss/aud/exp checks; role mapping), /auth/portal, X-MAU-Portal-Assertion header, user provisioning
- **Activate:**
  - `Portal issues JWT {iss:'mau-portal', aud:'silas', sub, role, name, email, exp<=5min}`
  - `set SILAS_PORTAL_SSO_SECRET (or SILAS_PORTAL_SSO_PUBLIC_KEY_PEM)`
- **Verify:**
  - Log in from the portal and call GET /api/v1/me
  - docs/PORTAL_INTEGRATION.md checklist

## BLK-INSTALL  (OPS003)
- **Missing:** Linux host with apt/pip access or a prepared wheelhouse
- **Already implemented:** scripts/install.sh, scripts/offline_bundle.sh
- **Activate:**
  - `bash scripts/install.sh`
- **Verify:**
  - bash scripts/install.sh --check

## BLK-DOCKER  (OPS019)
- **Missing:** Docker + docker compose
- **Already implemented:** deploy/Dockerfile, deploy/docker-compose.yml (gateway + 4 services + worker + postgres/pgvector + redis)
- **Activate:**
  - `docker compose -f deploy/docker-compose.yml up -d --build`
- **Verify:**
  - curl localhost:8800/api/v1/health/ready

## BLK-EDU-VISION  (EDU034)
- **Missing:** a registered vision-capable model (e.g. a Hugging Face vision-language model such as Qwen2-VL / SmolVLM) plus the hardware to run it
- **Already implemented:** AccessibilityService.alt_text: capability check, image validation, schema-validated JSON (alt, long description, visible text), human-review flag; fails with 503 when no vision model is registered
- **Activate:**
  - `python -m silas.cli hf-pull --manifest models.manifest.json   # include a vision-language repo`
  - `POST /api/v1/models  with capabilities [chat, vision, json_mode]`
- **Verify:**
  - POST /api/v1/edu/accessibility/alt-text with a chart image and review the description
  - python -m unittest tests.test_edu_support.Accessibility -v

## BLK-CROSSREF  (EDU030)
- **Missing:** outbound internet access to api.crossref.org (or a mirror)
- **Already implemented:** verify_doi_online (HTTP lookup, 404 handling, timeout/offline handling) switched on by config edu.references.online_verify; endpoint configurable via edu.references.crossref_base
- **Activate:**
  - `set config edu.references.online_verify=true`
- **Verify:**
  - GET /api/v1/edu/references/doi?doi=10.1038/nature12373 returns exists=true

## BLK-SCHOLAR-API  (RES007, RES029)
- **Missing:** outbound HTTPS access from the college network to api.crossref.org and api.openalex.org (or institutional mirrors) and an administrator's decision to allow research queries to leave the institution
- **Already implemented:** CrossrefProvider and OpenAlexProvider (normalised results, filters, timeouts, size limits, per-provider error reporting), query sanitisation (e-mail, phone, ID, URL removal), de-duplication and ranking, Crossref DOI cross-checking; all exercised over real HTTP against a local double of both APIs
- **Activate:**
  - `set config res.external_search=true`
  - `optionally set res.crossref_url / res.openalex_url to mirrors`
  - `allow egress to the provider hosts`
- **Verify:**
  - POST /api/v1/res/discover {"query": "sacco lending"} shows providers_used including crossref and openalex
  - python -m unittest tests.test_res_ai.Discovery -v

## BLK-LIBREOFFICE  (DOC016)
- **Missing:** LibreOffice (soffice) and/or Pandoc installed on the document-service host
- **Already implemented:** convert.run_external: isolated temp directory, no shell, timeout, size limits, per-engine target checks, clear errors; GET /doc/convert/engines reports availability (verified here with LibreOffice installed: DOCX -> PDF)
- **Activate:**
  - `apt-get install libreoffice-writer pandoc`
  - `GET /api/v1/doc/documents/<id>/convert?target=pdf&engine=libreoffice`
- **Verify:**
  - GET /api/v1/doc/convert/engines
  - python -m unittest tests.test_doc_ai.Convert -v

## BLK-HF-EMBED  (DOC017)
- **Missing:** a registered embedding model (e.g. a Hugging Face sentence-transformers repo) for semantic re-ranking
- **Already implemented:** SearchService._semantic re-ranks BM25 candidates with cosine similarity of embeddings and reports 'unavailable' honestly when no embedding model is registered
- **Activate:**
  - `python -m silas.cli hf-pull --manifest models.manifest.json   # include an embedding repo`
  - `GET /api/v1/doc/search?q=...&semantic=1`
- **Verify:**
  - python -m unittest tests.test_doc_core.SearchAndCollections -v

## BLK-HF-CHRONOS  (ANA014)
- **Missing:** the chronos-forecasting and torch packages and the downloaded weights of amazon/chronos-t5-small (or another Chronos checkpoint) on the ANA node
- **Already implemented:** HFTimeSeriesForecaster: availability check, offline load from the local Hugging Face cache (local_files_only), probabilistic samples for intervals, entry into the same rolling-origin backtest as the classical methods; a clear 503 with install steps while absent; exercised with a fake forecaster in tests
- **Activate:**
  - `pip install chronos-forecasting torch`
  - `python scripts/download_models.py --only ana_timeseries`
  - `export HF_HUB_OFFLINE=1`
- **Verify:**
  - GET /api/v1/ana/forecast/models shows huggingface.available == true
  - POST /api/v1/ana/datasets/<id>/forecast {"use_hf": true, ...} returns hf_chronos in backtest.scores
  - python -m unittest tests.test_ana_time.Forecasting -v

## BLK-HF-ANA-TEXT  (ANA017, ANA018, ANA023, ANA027)
- **Missing:** an enabled chat model in the model registry (Hugging Face weights downloaded with scripts/download_models.py and served by the models service) - the quality of its wording and question planning has not been observed here
- **Already implemented:** AnaLLM wrapper through the platform's ModelService; model question planner (JSON schema, strict validation against the dataset's columns, never writes SQL or sees rows); number-verified explanation narration; report-summary polishing; column description drafts labelled 'draft - verify'; every path falls back to the deterministic text; all tested with a model test double including rejection of invented numbers
- **Activate:**
  - `python scripts/download_models.py --only chat_default`
  - `register the model in the models service (docs/HUGGINGFACE.md)`
- **Verify:**
  - POST /api/v1/ana/datasets/<id>/nlq {"question": "...", "use_model": true} reports planner == 'model' when the model plan validated
  - POST /api/v1/ana/explain/narrate returns source == 'model+rules' with numbers_verified
  - python -m unittest tests.test_ana_tools.Explanations -v

## BLK-WEB-PROVIDERS  (WEB001, WEB002)
- **Missing:** a SearXNG instance or a Brave Search API key and outbound internet access
- **Already implemented:** provider adapters and the whole search pipeline, tested against a local HTTP double
- **Activate:**
  - `POST /api/v1/web/providers with the college's endpoint and key`
- **Verify:**
  - POST /api/v1/web/providers/<id>/test returns ok
  - POST /api/v1/web/search returns ranked results from that provider

## BLK-HF-AGT  (AGT005, AGT006, AGT017)
- **Missing:** an enabled chat model in the model registry that follows the JSON action protocol reliably
- **Already implemented:** the agent loop, schema repair, limits and approvals, tested with a scripted model double
- **Activate:**
  - `register a chat model in the models service (docs/HUGGINGFACE.md)`
- **Verify:**
  - run the evaluation suites of each agent (POST /api/v1/agt/evals/<id>/run) and require the college's chosen pass rate before activation (agt.require_eval_for_activation)

## BLK-INS-PORTAL  (INS008, INS011, INS014, INS015)
- **Missing:** the portal integration that exposes a student's own record (registration status, fee ledger, library loans) to SILAS
- **Already implemented:** every rule, calculator, checklist and request flow; the person supplies their own figures; nothing reads student records
- **Activate:**
  - `INTG module (a later batch): connect the portal API with a service account limited to the signed-in student's own record`
- **Verify:**
  - a student's balance and loans are read only for that student
  - a request for another person's record is refused (already tested)

## BLK-INS-CONTACTS  (INS012)
- **Missing:** the college's real emergency and counselling contacts
- **Already implemented:** the crisis response, confidential requests and referral flow
- **Activate:**
  - `set config ins.emergency_contacts to a list of {name, phone}`
  - `add office records for the Student Support Office and Dean of Students`
- **Verify:**
  - GET /api/v1/ins/readiness shows no blocker for INS012
  - send a test crisis message as a student and check the contacts shown

## BLK-INS-DATA  (INS004, INS005, INS006, INS007, INS008, INS009, INS010, INS011, INS023, INS024)
- **Missing:** the college's approved institutional data (calendar, programmes, units, fees, rules, services, processes)
- **Already implemented:** the record store with approval workflow, a CSV importer with dry-run diff, templates for every kind and a readiness audit
- **Activate:**
  - `export the spreadsheets, use GET /api/v1/ins/import/template/<kind>, POST /api/v1/ins/import/<kind>/apply, have a registrar approve`
- **Verify:**
  - GET /api/v1/ins/readiness reports ready_for_launch true

## BLK-HF-INS  (INS001)
- **Missing:** an enabled chat model in the model registry
- **Already implemented:** optional re-wording of verified findings (rephrase=true) with number/date/contact validation, tested with a rejected-rewrite case
- **Activate:**
  - `register a chat model in the models service (docs/HUGGINGFACE.md)`
- **Verify:**
  - POST /api/v1/ins/ask with rephrase=true returns rephrase.status used, not unavailable

## BLK-INTG-PORTAL-CONTRACT  (INTG001, INTG002, INTG003, INTG004, INTG005, INTG006, INTG007, INTG008, INTG009, INTG010, INTG011, INTG012, INTG013, INTG014, INTG015, INTG016, INTG021, INTG023)
- **Missing:** the real MAU/KVBDTC portal and LMS API: base URLs, credentials, and the exact field names and event types they use
- **Already implemented:** every sync, webhook, SSO and record call, written against a documented contract and tested against a mock portal that follows it (tests/mock_portal.py)
- **Activate:**
  - `PUT /api/v1/intg/connectors/<name> for portal, lms, library, helpdesk and notifier with the real base URL and secret`
  - `map differing field names in the engines' normalise/pick calls or via the API version adapters`
  - `run each sync with dry_run first and read the sample`
  - `set the portal's SSO secret (SILAS_PORTAL_SSO_SECRET) and signing secret`
- **Verify:**
  - GET /api/v1/intg/health shows each connector healthy
  - a dry run of the users sync lists the expected people
  - a student with consent can ask 'how much do I owe' and gets their own balance

## BLK-ADM-PG-RESTORE  (ADM025)
- **Missing:** a PostgreSQL server (and pg_dump/pg_restore) to rehearse restores on the production database type
- **Already implemented:** backup freshness, verification, retention and a restore runbook that branches on the database type; restore drills decrypt and open the backup in scratch space
- **Activate:**
  - `install PostgreSQL client tools on the server`
  - `set SILAS_DATABASE_URL to the PostgreSQL database`
  - `schedule scripts/backup_postgres.sh and register its output`
- **Verify:**
  - POST /api/v1/adm/backups/<id>/drill returns ok for a PostgreSQL backup
  - restore the backup into a scratch database following GET /api/v1/adm/backups/<id>/runbook and compare row counts

## BLK-OPS-PG  (OPS006, OPS008)
- **Missing:** a PostgreSQL server to run the migrations, a restore and the portability findings against the production database type
- **Already implemented:** migration plan, rehearsal (SQLite copy), apply, rollback, portability report; restore to a staging SQLite file; the PostgreSQL promotion steps are written
- **Activate:**
  - `set SILAS_DATABASE_URL to a PostgreSQL database`
  - `run POST /api/v1/ops/migrations/apply on an empty database`
- **Verify:**
  - GET /api/v1/ops/migrations returns state 'current' with no missing tables
  - work through GET /api/v1/ops/migrations/portability and fix any construct that fails

## BLK-OPS-DOCKER  (OPS019)
- **Missing:** a Docker daemon to build the image and start the compose stack
- **Already implemented:** static checks of the Dockerfile and compose file, including services the release defines that no container runs
- **Activate:**
  - `docker compose -f deploy/docker-compose.yml build`
  - `docker compose up -d`
- **Verify:**
  - every container becomes healthy
  - GET /api/v1/ops/readiness through the gateway

## BLK-OPS-MULTINODE  (OPS018)
- **Missing:** two or more SILAS processes sharing a PostgreSQL database
- **Already implemented:** node registry, scheduler lease with fencing tokens, leader-only scheduling, drain, shared-state audit
- **Activate:**
  - `run two containers with the same SILAS_DATABASE_URL and ops.leader_only_scheduler=true`
- **Verify:**
  - GET /api/v1/ops/scaling/nodes shows two alive nodes and exactly one leader
  - stop the leader and see the other take the lease within 30 seconds
