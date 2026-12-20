# S.I.L.A.S. feature implementation register

Generated 2026-12-04T04:28:47Z - 455 feature codes across 16 modules.

Status: **GREEN** implemented+tested - **YELLOW** implemented with limitation / stub-verified - **BLACK** coded but cannot run here (see BLACK register) - **RED** not implemented.

| Module | GREEN | YELLOW | BLACK | RED |
|---|---|---|---|---|
| SIL | 24 | 1 | 0 | 0 |
| MOD | 26 | 8 | 1 | 0 |
| INT | 18 | 12 | 0 | 0 |
| KNO | 25 | 8 | 2 | 0 |
| EDU | 11 | 24 | 0 | 0 |
| RES | 26 | 4 | 0 | 0 |
| DOC | 19 | 6 | 0 | 0 |
| ANA | 30 | 0 | 0 | 0 |
| WEB | 22 | 3 | 0 | 0 |
| AGT | 23 | 2 | 0 | 0 |
| INS | 17 | 8 | 0 | 0 |
| SEC | 23 | 7 | 0 | 0 |
| ADM | 25 | 5 | 0 | 0 |
| INTG | 7 | 18 | 0 | 0 |
| UX | 0 | 0 | 0 | 20 |
| OPS | 17 | 12 | 1 | 0 |

**Batch 1 core modules (SIL, MOD, INT, KNO):** {'features': 125, 'GREEN': 93, 'YELLOW': 29, 'BLACK': 3, 'RED': 0, 'ui_pending': 29, 'release_complete': 66}

**Batch 2 module (EDU):** {'features': 35, 'GREEN': 11, 'YELLOW': 24, 'BLACK': 0, 'RED': 0, 'ui_pending': 32, 'release_complete': 3}

**Batch 3 modules (DOC, RES):** {'features': 55, 'GREEN': 45, 'YELLOW': 10, 'BLACK': 0, 'RED': 0, 'ui_pending': 55, 'release_complete': 0}

**Batch 4 module (ANA):** {'features': 30, 'GREEN': 30, 'YELLOW': 0, 'BLACK': 0, 'RED': 0, 'ui_pending': 30, 'release_complete': 0}

## Delivered features

| Code | Feature | Status | Limitation / note |
|---|---|---|---|
| SIL001 | SILAS Core Application Engine | GREEN |  |
| SIL002 | AI Application Lifecycle Manager | GREEN |  |
| SIL003 | Central AI Configuration Manager | GREEN |  |
| SIL004 | AI Service Registry | GREEN |  |
| SIL005 | AI Module Discovery Engine | GREEN |  |
| SIL006 | AI Service Health Monitoring | GREEN |  |
| SIL007 | AI Request Gateway | GREEN |  |
| SIL008 | AI Response Gateway | GREEN |  |
| SIL009 | AI Session Manager | GREEN |  |
| SIL010 | Conversation Context Manager | GREEN |  |
| SIL011 | Multi-tenant Institutional Architecture | GREEN |  |
| SIL012 | AI Service Dependency Manager | GREEN |  |
| SIL013 | AI Background Job Processor | GREEN |  |
| SIL014 | AI Event Processing Engine | GREEN |  |
| SIL015 | AI Message Queue Integration | YELLOW | Durable DB queue is tested; the Redis backend (RedisQueue) is complete but unverified without a Redis server (BLK-REDIS) |
| SIL016 | AI Task Scheduling Engine | GREEN |  |
| SIL017 | AI Service Orchestration | GREEN |  |
| SIL018 | AI Configuration Versioning | GREEN |  |
| SIL019 | AI Feature Availability Manager | GREEN |  |
| SIL020 | AI Usage Metering Engine | GREEN |  |
| SIL021 | AI System Diagnostics | GREEN |  |
| SIL022 | AI Exception Management | GREEN |  |
| SIL023 | AI Service Recovery | GREEN |  |
| SIL024 | AI Maintenance Mode | GREEN |  |
| SIL025 | AI Platform Audit Engine | GREEN |  |
| MOD001 | Universal LLM Adapter | GREEN |  |
| MOD002 | OpenAI-Compatible API Adapter | YELLOW | protocol-conformance verified against a local test double; live provider not yet exercised (BLK-LIVE-PROVIDERS) |
| MOD003 | Gemini API Adapter | YELLOW | protocol-conformance verified against a local test double; live provider not yet exercised (BLK-LIVE-PROVIDERS) |
| MOD004 | Anthropic API Adapter | YELLOW | protocol-conformance verified against a local test double; live provider not yet exercised (BLK-LIVE-PROVIDERS) |
| MOD005 | DeepSeek API Adapter | YELLOW | protocol-conformance verified against a local test double; live provider not yet exercised (BLK-LIVE-PROVIDERS) |
| MOD006 | Ollama Local Model Adapter | YELLOW | protocol-conformance verified against a local test double; live provider not yet exercised (BLK-LIVE-PROVIDERS); model pull() untested |
| MOD007 | Hugging Face Model Adapter | BLACK | Hub-cache management and bootstrap are tested; local transformers/sentence-transformers inference and downloads need the ML stack, model weights and internet (BLK-HF-INFERENCE, BLK-HF-DOWNLOAD) |
| MOD008 | Custom Institutional Model Adapter | GREEN |  |
| MOD009 | Model Registration | GREEN |  |
| MOD010 | Model Discovery | GREEN |  |
| MOD011 | Model Configuration | GREEN |  |
| MOD012 | Model Version Management | GREEN |  |
| MOD013 | Model Capability Registry | GREEN | Capabilities are inferred from model names when not declared; administrators can override |
| MOD014 | Model Selection Engine | GREEN |  |
| MOD015 | Intelligent Model Routing | GREEN |  |
| MOD016 | Model Fallback Management | GREEN |  |
| MOD017 | Model Availability Detection | GREEN |  |
| MOD018 | Model Performance Benchmarking | YELLOW | Benchmark harness verified with a test double; scores for real models not yet measured |
| MOD019 | Model Latency Monitoring | GREEN |  |
| MOD020 | Model Cost Monitoring | GREEN |  |
| MOD021 | Model Token Accounting | GREEN | Uses provider-reported usage; estimates are labelled when a provider reports none |
| MOD022 | Model Context Window Management | GREEN | Token counts are estimates (model-agnostic); exact tokenisation is provider-side |
| MOD023 | Model Streaming Response Handler | GREEN |  |
| MOD024 | Model Batch Processing | GREEN |  |
| MOD025 | Model Load Balancing | GREEN |  |
| MOD026 | Model Rate Limiting | GREEN |  |
| MOD027 | Model Provider Failover | GREEN |  |
| MOD028 | Model API Key Management | GREEN |  |
| MOD029 | Institutional API Key Configuration | GREEN |  |
| MOD030 | Model Provider Comparison Engine | GREEN |  |
| MOD031 | Model Capability-Based Selection | GREEN |  |
| MOD032 | Model-Specific Prompt Optimization | YELLOW | Family conventions are encoded from published chat-template behaviour; must be validated against each downloaded Hugging Face model |
| MOD033 | Model Output Normalization | GREEN |  |
| MOD034 | Model Response Validation | GREEN |  |
| MOD035 | Model Integration Testing | YELLOW | Harness verified with a test double; a live run against each real model is required (BLK-LIVE-PROVIDERS / BLK-HF-INFERENCE) |
| INT001 | Universal AI Chat Interface | GREEN |  |
| INT002 | Multi-turn Conversation Engine | GREEN |  |
| INT003 | Context-Aware Conversations | GREEN |  |
| INT004 | Conversation Memory | GREEN |  |
| INT005 | Session Memory | GREEN |  |
| INT006 | Long-Term User Memory | GREEN |  |
| INT007 | Institutional Context Memory | GREEN |  |
| INT008 | Conversation Summarization | YELLOW | orchestration verified with a deterministic test double; answer quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| INT009 | Conversation Retrieval | GREEN |  |
| INT010 | Conversation Branching | GREEN |  |
| INT011 | Conversation History | GREEN |  |
| INT012 | Conversation Search | GREEN | Lexical BM25 over messages; semantic conversation search is not part of batch 1 |
| INT013 | Conversation Export | GREEN |  |
| INT014 | Conversation Sharing Permissions | GREEN |  |
| INT015 | Multiple AI Conversation Sessions | GREEN |  |
| INT016 | AI Response Streaming | GREEN |  |
| INT017 | AI Response Regeneration | GREEN |  |
| INT018 | AI Response Feedback | GREEN |  |
| INT019 | AI Clarification Engine | YELLOW | orchestration verified with a deterministic test double; answer quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| INT020 | AI Follow-up Question Generation | YELLOW | orchestration verified with a deterministic test double; answer quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| INT021 | Intent Recognition | YELLOW | Rule/lexicon based; accuracy not yet benchmarked on real MAU queries |
| INT022 | Entity Recognition | YELLOW | Pattern + gazetteer based; no statistical NER |
| INT023 | Query Classification | YELLOW | Rule based; accuracy not yet benchmarked on real MAU queries |
| INT024 | Ambiguity Detection | YELLOW | Rule based; thresholds need tuning on real conversations |
| INT025 | Context Relevance Scoring | YELLOW | Lexical cosine + recency; not embedding based |
| INT026 | Conversation Language Detection | YELLOW | Stop-word/script detector for en, sw, fr, es, de, pt and 6 scripts; short or code-mixed text is low confidence |
| INT027 | Multilingual Response Generation | YELLOW | orchestration verified with a deterministic test double; answer quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| INT028 | Structured Response Generation | YELLOW | orchestration verified with a deterministic test double; answer quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| INT029 | Conversational Personalization | GREEN |  |
| INT030 | Conversation Safety Filtering | YELLOW | Pattern based screening; needs red-team evaluation and institution-specific policy tuning |
| KNO001 | Institutional Knowledge Base | GREEN |  |
| KNO002 | Knowledge Source Registration | GREEN |  |
| KNO003 | Institutional Document Repository | GREEN |  |
| KNO004 | Document Ingestion Engine | GREEN |  |
| KNO005 | PDF Knowledge Extraction | YELLOW | pypdf and built-in readers are tested; the preferred PyMuPDF path is unverified (BLK-PYMUPDF); no layout/table recovery for PDFs |
| KNO006 | Word Document Extraction | GREEN |  |
| KNO007 | Excel Data Extraction | GREEN | Cached values are read; formulas are not evaluated |
| KNO008 | PowerPoint Extraction | GREEN |  |
| KNO009 | Image-Based Document OCR | BLACK | Complete Tesseract integration (preprocessing, confidence, line grouping); needs Pillow, pytesseract and the tesseract binary (BLK-OCR) |
| KNO010 | Scanned Document Processing | BLACK | Per-page rasterise + OCR path for image-only PDFs; needs PyMuPDF and the OCR stack (BLK-OCR) |
| KNO011 | Document Classification | YELLOW | Weighted lexical classifier; reviewers can override type/category at ingest |
| KNO012 | Document Metadata Extraction | GREEN |  |
| KNO013 | Document Chunking Engine | GREEN | Token counts are estimates |
| KNO014 | Semantic Embedding Generation | YELLOW | Registered-model path verified with a test double; real Hugging Face embeddings need BLK-HF-INFERENCE. The built-in hashing embedder is lexical, not semantic, and is labelled as such |
| KNO015 | Vector Database Integration | YELLOW | Exact-cosine SQLite store is tested; PgVectorStore (pgvector HNSW) is complete but unverified (BLK-PGVECTOR) |
| KNO016 | Hybrid Search Engine | GREEN |  |
| KNO017 | Semantic Search | YELLOW | Mechanics tested; retrieval quality depends on the real embedding model (BLK-HF-INFERENCE) |
| KNO018 | Keyword Search | GREEN |  |
| KNO019 | Contextual Document Retrieval | GREEN |  |
| KNO020 | Retrieval-Augmented Generation | YELLOW | orchestration verified with a deterministic test double; answer quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| KNO021 | Source Citation Engine | GREEN |  |
| KNO022 | Citation Verification | YELLOW | Lexical/numeric entailment check (optional model second-opinion hook); cannot catch paraphrased contradictions |
| KNO023 | Knowledge Source Versioning | GREEN |  |
| KNO024 | Knowledge Expiration Management | GREEN |  |
| KNO025 | Knowledge Approval Workflow | GREEN |  |
| KNO026 | Institutional Knowledge Permissions | GREEN |  |
| KNO027 | Knowledge Conflict Detection | YELLOW | Detects conflicting numeric claims on the same topic only; textual contradictions are not detected |
| KNO028 | Duplicate Knowledge Detection | GREEN |  |
| KNO029 | Knowledge Gap Identification | GREEN |  |
| KNO030 | Knowledge Reindexing | GREEN |  |
| KNO031 | Knowledge Update Detection | GREEN | Compares supplied content; fetching remote sources is not part of batch 1 |
| KNO032 | Knowledge Access Analytics | GREEN |  |
| KNO033 | Knowledge Quality Assessment | GREEN |  |
| KNO034 | Knowledge Backup | GREEN |  |
| KNO035 | Knowledge Restoration | GREEN |  |
| EDU001 | AI Academic Tutor | YELLOW | orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU002 | Subject-Specific Tutoring | YELLOW | calculations are verified by the deterministic solver (GREEN); explanation quality: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU003 | Course-Aware AI Assistance | GREEN |  |
| EDU004 | Competency-Based Learning Assistance | GREEN | optional task suggestions use a model (validated against real criteria) |
| EDU005 | Learning Objective Recognition | GREEN | rule-based recognition is complete and tested; the optional model pass only adds objectives the text supports |
| EDU006 | Personalized Learning Explanations | YELLOW | orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU007 | Step-by-Step Concept Explanation | YELLOW | final numeric answers verified by the solver; step quality: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU008 | Learning Difficulty Identification | GREEN |  |
| EDU009 | Adaptive Learning Recommendations | GREEN |  |
| EDU010 | AI Study Plan Generator | GREEN |  |
| EDU011 | Revision Material Generator | YELLOW | orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU012 | Practice Question Generator | YELLOW | selection logic is deterministic (GREEN); generation: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU013 | Multiple-Choice Question Generation | YELLOW | validators, de-duplication and item analysis are deterministic; generation: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU014 | Short Answer Question Generation | YELLOW | orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU015 | Case Study Generation | YELLOW | reference answers are computed by the platform; case writing: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU016 | Practical Exercise Generation | YELLOW | orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU017 | Answer Explanation Engine | YELLOW | MCQ and numeric explanations are deterministic (GREEN); free-text explanations: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU018 | Concept Simplification | YELLOW | orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU019 | Academic Terminology Explainer | YELLOW | orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU020 | Subject Knowledge Mapping | GREEN | graph analysis is deterministic; model-proposed concepts are validated against the text and the DAG |
| EDU021 | Learning Progress Interpretation | YELLOW | metrics are deterministic; narrative: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) (a labelled template narrative is used if the model cannot stay within the metrics) |
| EDU022 | Academic Resource Recommendations | GREEN |  |
| EDU023 | Trainer Teaching Assistant | YELLOW | class data is deterministic; wording: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU024 | Lesson Preparation Assistant | YELLOW | readiness, misconceptions and checks are data-driven; narrative extras: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU025 | Lesson Outline Generator | YELLOW | timing is platform-allocated; activity text: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU026 | Teaching Material Generation | YELLOW | DOCX/PPTX/HTML/MD export verified with python-docx, python-pptx and the platform's own extractors; content: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU027 | Learning Outcome Mapping | GREEN | optional model tie-breaking is constrained to the candidate objectives |
| EDU028 | Competency Gap Analysis | GREEN |  |
| EDU029 | Academic Question Answering | YELLOW | orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU030 | Academic Reference Assistance | YELLOW | formatting/parsing/checking are deterministic; live DOI verification verified only against a Crossref-compatible local server (BLK-CROSSREF) |
| EDU031 | Student Learning Analytics | GREEN |  |
| EDU032 | Academic Feedback Generation | YELLOW | evidence quotes, scoring and overlap checks are deterministic; judgement quality: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| EDU033 | Multilingual Academic Assistance | YELLOW | placeholder protection and number checks are deterministic; translation quality (esp. Kiswahili) must be verified with the real model |
| EDU034 | Academic Accessibility Assistance | YELLOW | dyslexia/screen-reader/SSML adaptations are deterministic; plain-language and alt text need real models; alt text needs a vision-capable model (BLK-EDU-VISION); audio synthesis is not performed |
| EDU035 | Learning Content Summarization | YELLOW | extractive summaries are deterministic (GREEN); abstractive: orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| RES001 | AI Research Assistant | YELLOW | the coach (next steps) is deterministic; answers are grounded and quote-verified: orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| RES002 | Research Topic Discovery | GREEN | clustering and scoring are deterministic and fall back to a seed bank on small corpora; the optional model title is accepted only if it uses the cluster's terms |
| RES003 | Research Question Generation | GREEN | template generation and the FINER-style evaluation are deterministic; optional model questions are filtered by the same evaluation |
| RES004 | Research Proposal Assistance | YELLOW | alignment, budget, work plan, assembly and checks are deterministic; section drafting: orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| RES005 | Research Literature Analysis | GREEN | profiles are built from located sentences by rules; rule-based; accuracy on real MAU documents has not been measured, so treat results as signals for a reviewer |
| RES006 | Literature Review Assistance | YELLOW | outlines, matrix and draft checking are deterministic; drafting: orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| RES007 | Research Source Discovery | YELLOW | internal search, expansion, de-duplication and ranking are complete and tested; external Crossref/OpenAlex search is tested against a local HTTP double and is off until an administrator enables it and allows egress (BLK-SCHOLAR-API) |
| RES008 | Research Source Classification | GREEN | rule-based; accuracy on real MAU documents has not been measured, so treat results as signals for a reviewer |
| RES009 | Research Source Reliability Assessment | GREEN | transparent indicator-based screen with explicit confidence and caveats; retraction/publisher lists are tenant-maintained (no external retraction feed) |
| RES010 | Research Evidence Extraction | GREEN | every item is a verified span of the source text; extraction rules are heuristic; the optional model adds items only if found verbatim |
| RES011 | Research Comparison Engine | GREEN |  |
| RES012 | Research Gap Identification | GREEN | coverage matrices and explicit future-research statements are deterministic; optional model gap statements may cite only project sources |
| RES013 | Research Methodology Assistance | GREEN | formulas verified against published values; the design recommender is a transparent rule base, not a substitute for supervisor advice |
| RES014 | Research Data Interpretation | GREEN | all tests cross-validated against SciPy during development; Fisher's exact and Kruskal-Wallis are not implemented (the tool recommends them when assumptions fail); optional model explanation is verified against the result |
| RES015 | Research Report Generation | GREEN | assembles only what the project contains and marks scaffolds with TO DO; the optional model discussion is used only if it passes verification |
| RES016 | Research Citation Formatting | GREEN | APA 7, Harvard, MLA 9, IEEE, Chicago and Vancouver for the common source types; edge cases (e.g. multi-volume works) are not covered |
| RES017 | Bibliography Generation | GREEN |  |
| RES018 | Reference Consistency Checking | GREEN | reference-list parsing is heuristic for free-text entries; style matching is by similarity to the formatted form |
| RES019 | Research Document Analysis | GREEN | rule-based; accuracy on real MAU documents has not been measured, so treat results as signals for a reviewer |
| RES020 | Research Argument Evaluation | GREEN | pattern-based screening of argument structure; fallacy cues are prompts to re-read, not rulings |
| RES021 | Research Fact Checking | GREEN | verdicts are relative to the evidence available (project, documents, knowledge base); 'unverifiable' means nothing was found; optional model verdicts need a verbatim quotation |
| RES022 | Contradictory Evidence Detection | GREEN | numeric and direction contradictions are rule-based; optional model adjudication can only downgrade with a stated reason |
| RES023 | Research Timeline Management | GREEN | Kenyan public holidays are computed (including Easter and Sunday observance); gazetted one-off holidays must be added as days off |
| RES024 | Research Workspace | GREEN |  |
| RES025 | Research Export | GREEN |  |
| RES026 | Research Collaboration | GREEN | notifications are stored for the portal to display; e-mail/SMS delivery belongs to the notification module (batch 8) |
| RES027 | Research Version Control | GREEN | text documents only; merges are line-based |
| RES028 | Research Quality Assessment | GREEN | automatic answers are keyword-evidence suggestions that the appraiser can override; GRADE-style certainty is simplified |
| RES029 | Research Integrity Assistance | GREEN | similarity covers the project, the user's documents and the knowledge base (not the open web); Crossref DOI lookup needs egress (BLK-SCHOLAR-API); all outputs are signals, not findings of misconduct |
| RES030 | Research Knowledge Archive | GREEN | snapshots are stored in the database (compressed); very large archives should be exported to object storage |
| DOC001 | Universal Document Reader | GREEN | OCR of images/scanned PDFs needs Tesseract (BLK-OCR, inherited from KNO); everything else is tested with real DOCX, XLSX and PDF files |
| DOC002 | Document Summarization | YELLOW | extractive summaries are deterministic (GREEN); abstractive: orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| DOC003 | Document Question Answering | YELLOW | retrieval (BM25 over section-aware chunks) is deterministic; answer quality: orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| DOC004 | Document Comparison | GREEN | the diff, figure changes and section changes are deterministic; the optional narrative needs a model and is checked for invented figures |
| DOC005 | Document Translation | YELLOW | placeholder protection and number preservation are deterministic; translation quality (esp. Kiswahili) must be verified with the real model |
| DOC006 | Document Rewriting Assistance | YELLOW | preservation checks and diffs are deterministic; rewrite quality: orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| DOC007 | Document Classification | GREEN | sensitivity rules and the Naive Bayes classifier are deterministic and cross-validated; the optional zero-shot label needs a model and requires a verbatim evidence quote |
| DOC008 | Document Information Extraction | GREEN | label/regex/table extraction is deterministic; the optional model fill is accepted only with a verbatim quote. Templates cover common MAU forms; layouts outside them need a custom template |
| DOC009 | Document Table Extraction | GREEN | tables inside scanned PDFs need OCR (BLK-OCR); whitespace-aligned detection is heuristic for irregular layouts |
| DOC010 | Document Structure Recognition | GREEN | rule-based; accuracy on real MAU documents has not been measured, so treat results as signals for a reviewer |
| DOC011 | Document Entity Extraction | GREEN | person/organisation/location recognition is rule- and gazetteer-based (rule-based; accuracy on real MAU documents has not been measured, so treat results as signals for a reviewer); the optional model pass only adds entities found verbatim in the text |
| DOC012 | Document Quality Analysis | GREEN | no dictionary spell-check is bundled: misspellings come from a common-error list and document-internal typo detection; rule-based; accuracy on real MAU documents has not been measured, so treat results as signals for a reviewer |
| DOC013 | Document Consistency Checking | GREEN | arithmetic, totals, dates and weekdays are exact; conflicting-amount detection is heuristic (labelled as such) |
| DOC014 | Document Completeness Checking | GREEN | built-in checklists for common college documents plus tenant-defined checklists; matching is keyword-based |
| DOC015 | Document Metadata Analysis | GREEN | reads Office and PDF properties and hidden content; metadata scrubbing is advised but not performed |
| DOC016 | Document Conversion Integration | GREEN | the internal engine rebuilds documents from recognised structure (complex layouts are simplified); LibreOffice/Pandoc external engines are used when installed (BLK-LIBREOFFICE) |
| DOC017 | Document Search | GREEN | keyword (BM25) search is complete; semantic re-ranking needs an embedding model and reports honestly when none is installed (BLK-HF-EMBED) |
| DOC018 | Document Collections | GREEN |  |
| DOC019 | Document Annotation | GREEN | re-anchoring after edits is exact or fuzzy (score reported); heavily rewritten passages become 'orphaned' by design |
| DOC020 | Document Highlighting | GREEN |  |
| DOC021 | Document Chat | YELLOW | retrieval, access re-checking and citation verification are deterministic; answer and follow-up rewriting quality: orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| DOC022 | Multi-Document Reasoning | YELLOW | conflicting-amount detection, timelines and the attribute matrix are deterministic; synthesis quality: orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE) |
| DOC023 | Document Knowledge Linking | GREEN | similarity is TF-IDF plus shared entities (no embeddings); publishing to KNO goes through KNO's approval workflow |
| DOC024 | Document Access Control | GREEN |  |
| DOC025 | Document Processing History | GREEN | tamper evidence is a hash chain inside the same database; it detects edits but cannot prevent a database administrator from rewriting the whole chain (export the head hash externally if that matters) |
| ANA001 | General Data Analysis Engine | GREEN | datasets up to 40 MB / 500,000 rows (configurable); analyses above their row cap require a seeded sample; interactive use is synchronous and long runs can be queued as jobs |
| ANA002 | CSV Analysis | GREEN | delimiter, encoding, title rows, summary rows, decimal commas, KES/percent/accounting formats and day-first dates are detected and reported; ambiguous dates are flagged, not guessed silently |
| ANA003 | Excel Analysis | GREEN | native .xlsx reader (no openpyxl needed): sheets, merged cells, dates, formulas (cached values), hidden sheets, macros flagged and never run; legacy .xls and password-protected files are refused with instructions |
| ANA004 | JSON Analysis | GREEN | JSON and JSON-lines with record discovery, flattening, optional explosion of one nested array; nesting deeper than 24 levels is refused |
| ANA005 | Database Query Assistance | GREEN | queries run on an in-memory SQLite copy of the dataset (read-only, authorizer + time budget + row cap); it assists with SQL for these datasets and does not connect to the college's production databases |
| ANA006 | Statistical Analysis Integration | GREEN | uses the RES statistics engine (p-values reported to 4 decimals); automatic test selection is a convenience - assumptions are shown with each result |
| ANA007 | Descriptive Statistics | GREEN | moments and quantiles cross-checked against SciPy; Jarque-Bera normality is unreliable below 8 values and is skipped there |
| ANA008 | Data Quality Assessment | GREEN | rule-based checks with stated thresholds; plausibility ranges are built in for age, GPA, attendance and years, others must be supplied; the score flags problems for a data owner and does not prove data is wrong |
| ANA009 | Missing Data Detection | GREEN | the MCAR/MAR screen shows association with other columns; it cannot prove data are missing at random; imputation is visible (flag column) and never applied silently |
| ANA010 | Outlier Detection | GREEN | outliers are reported, never removed; Grubbs assumes approximate normality; fewer than 8 values are not assessed |
| ANA011 | Data Pattern Recognition | GREEN | patterns are statistical leads, not causes; with many columns some appear by chance (group and calendar effects require p < 0.01 / 0.001); k-means is seeded and reports weak structure honestly |
| ANA012 | Trend Analysis | GREEN | Mann-Kendall tau cross-checked against SciPy; trends need at least 6 periods; change points are reported relative to the fitted trend when a trend exists |
| ANA013 | Comparative Analysis | GREEN | ANOVA, Kruskal-Wallis, Welch t and Mann-Whitney p-values cross-checked against SciPy; Holm-adjusted pairwise tests; group differences are not causes; statistical power depends on sample size; the result states n and the test used so a reviewer can judge it |
| ANA014 | Forecasting Integration | GREEN | eleven classical methods selected by rolling-origin backtest with seeded bootstrap intervals (needs at least 8 observations; below 24 intervals are optimistic); the optional Hugging Face Chronos forecaster raises a clear 503 until installed (BLK-HF-CHRONOS) and, when present, competes in the same backtest |
| ANA015 | Data Visualization Recommendations | GREEN | rule-based recommendations with reasons and cautions (truncated axes, pie limits, skew) |
| ANA016 | Automatic Chart Generation | GREEN | pure-Python accessible SVG (title, description, text alternative, colour-blind-safe palette); eleven chart types; no PNG output without a rasteriser |
| ANA017 | Analytical Report Generation | GREEN | reports are assembled from stored runs by rules; HTML carries the charts, DOCX/PDF carry their text descriptions; an optional Hugging Face wording pass is accepted only if it repeats the computed figures and adds none (tested through the real model stack with a test double; the wording of a real downloaded model is covered by BLK-HF-ANA-TEXT) |
| ANA018 | Natural Language Data Queries | GREEN | a deterministic planner answers common question shapes; unsupported phrasings are refused with the column list rather than guessed; the optional model planner returns JSON only and is validated against the schema before use (BLK-HF-ANA-TEXT) |
| ANA019 | Business Intelligence Assistant | GREEN | KPI definitions and dashboards are stored per user and respect dataset sharing; change explanations reconcile exactly (Kitagawa for averages and rates) |
| ANA020 | Financial Data Interpretation | GREEN | textbook formulas with stated thresholds; line-item detection is name-pattern based; not audit, tax or investment advice |
| ANA021 | Academic Performance Analysis | GREEN | the default MAU scale (A>=70, B 60-69, C 50-59, D 40-49, E<40) and classification bands are configurable per request; at-risk flags state their reasons and are prompts for a conversation |
| ANA022 | Institutional Performance Analysis | GREEN | retention treats a student absent from the last term as lost unless the roll is filtered for graduates; targets must be supplied by the college |
| ANA023 | Statistical Explanation Engine | GREEN | explanations are rule-written from the numbers; an optional Hugging Face wording pass is accepted only if it repeats the computed figures and adds none (tested through the real model stack with a test double; the wording of a real downloaded model is covered by BLK-HF-ANA-TEXT) |
| ANA024 | Formula Generation Assistance | GREEN | a built-in engine evaluates ~60 Excel functions to verify every generated formula; dynamic-array and LAMBDA functions are not supported; MAXIFS/IFS need Excel 2019+ (alternatives are offered) |
| ANA025 | Spreadsheet Intelligence | GREEN | audits .xlsx only; checks are structural (inconsistent formulas, hard-codes, short ranges, text numbers, circular references, volatile functions, hidden sheets, macros, external links) |
| ANA026 | Data Transformation Assistance | GREEN | 34 step types, each deterministic; expressions use a restricted language (no attribute access, imports or calls beyond a fixed list); results are new immutable versions with lineage |
| ANA027 | Dataset Documentation | GREEN | meanings are owner-provided, name-inferred, or (optionally) model drafts labelled 'draft - verify'; the personal-data screen is a prompt for the data owner, not a legal determination; an optional Hugging Face wording pass is accepted only if it repeats the computed figures and adds none (tested through the real model stack with a test double; the wording of a real downloaded model is covered by BLK-HF-ANA-TEXT) |
| ANA028 | Analytical Insight Extraction | GREEN | headlines are rule-written from computed statistics; ranking is effect x certainty x coverage discounted by data quality |
| ANA029 | Evidence-Based Recommendations | GREEN | recommendations are decision aids from one dataset; the A-D evidence grade follows an explicit rubric; every number in a recommendation is checked against its evidence |
| ANA030 | Analysis Reproducibility | GREEN | deterministic analyses replay to an identical result hash (verified in tests and by the bundled reproduce.py); model-assisted prose is excluded from hash checks |
| WEB001 | External Search Provider Interface | GREEN | SearXNG, Brave, a configurable JSON API adapter and a local provider share one interface; adapters are tested against a local HTTP double |
| WEB002 | Web Search Integration | YELLOW | the pipeline is tested end to end over real HTTP against a local search double; results from real search engines need a configured provider and internet access |
| WEB003 | Search Result Processing | GREEN | tracking parameters, AMP/mobile copies, HTML in snippets and dates are normalised; malformed hits are dropped and counted |
| WEB004 | Search Result Ranking | GREEN | explainable score (relevance, rank fusion, authority prior, freshness, quality, penalties) with a per-domain diversity cap; weights are defaults, not learned |
| WEB005 | Search Result Deduplication | GREEN | exact, mirror and near-duplicate (same-site title/path, syndicated snippet fingerprint) merging; two different pages with identical titles on one site are kept apart |
| WEB006 | Website Content Extraction | GREEN | HTML main-content scoring, PDF (text layer only), RSS/Atom, JSON, text; script-rendered pages yield little text and say so; no JavaScript execution |
| WEB007 | Webpage Summarization | GREEN | extractive by default; an optional model re-wording is used only if every figure and name is found in the page |
| WEB008 | URL Content Analysis | GREEN | static URL checks (shorteners, IP hosts, look-alikes, punycode) plus fetch, security scan, reliability, freshness and a summary; high-risk addresses are not opened |
| WEB009 | External Source Citation | GREEN | APA 7, Harvard, MLA 9, IEEE and Chicago via the platform reference formatter; missing authors/dates are flagged, never invented |
| WEB010 | Source Publication Date Extraction | GREEN | JSON-LD, meta tags, time tags, URL path, text labels, HTTP headers; numeric dates are day-first and flagged ambiguous; future and pre-1990 dates are rejected |
| WEB011 | Information Freshness Assessment | GREEN | half-life model by topic volatility (deadline/news to theory); keyword-based volatility detection can misjudge unusual topics |
| WEB012 | External Source Reliability Assessment | YELLOW | an indicator built from observable signals (domain kind, author, date, sourcing, tone, HTTPS); it does not verify claims and cannot detect a well-written falsehood on a respectable domain; administrators can override trust per domain |
| WEB013 | Research Source Comparison | GREEN | extracts figures and dates and compares them across sources; matching is by shared context words, so unusual phrasing can be missed |
| WEB014 | Search Query Optimization | GREEN | removes e-mail, phone, KRA PIN, registration numbers and credentials before any external call; rewrites filler, adds operators and variants |
| WEB015 | Multi-Source Research | GREEN | plans, searches, reads, scores, compares and cites; the default answer is assembled from the sources' own sentences; budgets are enforced |
| WEB016 | Search History | GREEN | personal history with filter, re-run, export, delete and retention purge; administrators see aggregates only |
| WEB017 | Search Provider Configuration | GREEN | API keys encrypted at rest and never returned; per-provider priority, cost, quotas and data policy |
| WEB018 | Search Provider Failover | GREEN | priority failover, circuit breaker with exponential cool-down and half-open probe, parallel merge mode |
| WEB019 | External Content Cache | GREEN | tenant-scoped, size-capped, compressed; ETag revalidation; stale copies served when a site fails |
| WEB020 | External Information Verification | YELLOW | lexical claim checking with independence weighting; paraphrases that share few words with the claim are missed, and sources repeating one error agree with each other; 'supported' means sources say so, not that it is true |
| WEB021 | Domain Allowlisting | GREEN | allowlist or denylist mode, most-specific rule wins, deny wins ties; enforced on search results, page reads, redirects and research |
| WEB022 | External Content Security Filtering | GREEN | prompt-injection phrases (English/Swahili), hidden text, Unicode tag smuggling, active content and exfiltration links; known patterns only - a low score is not a guarantee |
| WEB023 | Search Quota Monitoring | GREEN | per-user, per-tenant and per-provider quotas enforced before the call; alerts at 80% and 100% |
| WEB024 | Search Cost Monitoring | GREEN | cost by provider/user/day, month-to-date, linear projection, budget alerts and optional hard stop for paid providers |
| WEB025 | Offline Research Fallback | GREEN | saved pages, cached pages, earlier results and the knowledge base answer when the internet is unavailable, each marked with its age |
| AGT001 | AI Agent Framework | GREEN | versioned agent definitions; no code execution - an agent is configuration plus a gated tool loop |
| AGT002 | Agent Registration | GREEN | register, activate, disable, archive; drafts are visible only to owner and administrators |
| AGT003 | Agent Configuration | GREEN | strict validation, immutable versions, diff and rollback |
| AGT004 | Agent Permissions | GREEN | builders can grant only permissions they hold; the calling user's permissions apply at run time; run roles per agent |
| AGT005 | Agent Execution Engine | YELLOW | the loop, gating, limits and recovery are tested with a scripted model double; how well a real downloaded model chooses actions is not verified |
| AGT006 | Agent Task Planning | YELLOW | rule-based plans are deterministic; a model-proposed plan is used only if it validates; plan quality with a real model is not verified |
| AGT007 | Task Decomposition | GREEN | decomposes numbered lists, sequences and fan-outs with dependency inference; free-form goals without structure stay a single task |
| AGT008 | Multi-Step Workflow Execution | GREEN | deterministic DAG with parallel waves, guards, retries, fallbacks, foreach (max 50), approvals and checkpointed resume |
| AGT009 | Multi-Agent Collaboration | GREEN | pipeline, parallel review, supervisor and debate strategies over child runs with a shared budget; approvals inside nested runs are refused, not silently granted |
| AGT010 | Agent Communication | GREEN | addressed, size-capped, injection-scanned messages; agents can send only from their own runs |
| AGT011 | Agent Memory | GREEN | user/agent/run scopes, lexical+importance+recency recall, secret and injection refusal, caps, TTL, consolidation, erasure; no embeddings |
| AGT012 | Agent Tool Registry | GREEN | built-in, table and workflow tools plus namespaced extensions; tenant enable/approval/limit settings |
| AGT013 | Tool Invocation Engine | GREEN | schema validation, timeouts, error containment, secret redaction and output size caps |
| AGT014 | Tool Permission Enforcement | GREEN | allow-list, user permission, budgets and approval policy are checked on every call, in a fixed order |
| AGT015 | Agent Execution Logging | GREEN | every model and tool step logged with tokens and latency; secrets redacted; system prompts never stored |
| AGT016 | Agent Failure Recovery | GREEN | model retries with backoff, tool retries, checkpoints, resume (finished steps are not repeated), retry as a new linked run, cancel |
| AGT017 | Agent Evaluation | GREEN | deterministic checks; an optional model judge is skipped and reported as skipped when no model is available |
| AGT018 | Agent Performance Analytics | GREEN | success rate, latency percentiles, tool error rates, failure reasons, approvals, daily series and a failure-spike flag |
| AGT019 | Human Approval Checkpoints | GREEN | separation of duties, role thresholds, expiry; the run continues as the requester, never with the approver's permissions |
| AGT020 | Agent Execution Limits | GREEN | steps, tool calls, tokens, cost, wall-clock, depth, children, messages, per-tool and concurrency/hourly quotas; ceilings set by administrators |
| AGT021 | Agent Scheduling | GREEN | interval, daily and one-off specs; overlap skipping, coalesced misses, auto-disable after repeated failures; runs as the owner's current role |
| AGT022 | Workflow Templates | GREEN | four built-in templates plus college templates with parameters |
| AGT023 | Workflow Versioning | GREEN | immutable published versions, draft editing, diff, rollback, runs pinned to a version |
| AGT024 | Workflow Execution History | GREEN | filtered history, step timelines, run trees, comparison and export |
| AGT025 | Agent Security Isolation | GREEN | defence in depth, not a sandbox: untrusted-output framing and screening, forbidden-call stop, inherited restrictions on delegation, scoped memory and messages |
| INS001 | Institutional AI Assistant | YELLOW | routing is rule-based with explainable evidence; answers are composed only from approved records and documents; an optional model re-wording is accepted only if it adds no number, date, amount or contact; routing keyword tables are English with a few Kiswahili terms and need tuning on real questions |
| INS002 | College Policy Assistant | YELLOW | answers carry document, clause and version, warn about expiring, superseded and conflicting sources, and list obligations/prohibitions/entitlements; quality depends on the documents ingested and on text extraction (scanned PDFs without a text layer give nothing) |
| INS003 | Student Handbook Assistant | YELLOW | same engine as INS002 scoped to handbook documents; falls back to all approved documents when no handbook is ingested |
| INS004 | Academic Calendar Assistant | GREEN | term, week, deadline, holiday and event questions from approved events; iCalendar export; integrity check; East Africa Time; natural-language windows cover today, tomorrow, this/next week, this/next month, dates, months |
| INS005 | Programme Information Assistant | GREEN | programme information, structure, comparison and a catalogue audit from approved records; nothing is inferred |
| INS006 | Course Information Assistant | GREEN | unit information, transitive prerequisite chains with cycle detection, dependants, catalogue audit |
| INS007 | Admission Information Assistant | GREEN | criterion-by-criterion KCSE eligibility with alternative routes and missing-information handling; guidance only, the Admissions office decides; other grade schemes are added in GRADE_SCHEMES |
| INS008 | Registration Assistance | GREEN | checklists with calendar deadlines and unit-registration validation (prerequisites, co-requisites, credit limits, core units); works from a declared profile, not the student record (BLK-INS-PORTAL for the live record) |
| INS009 | Examination Information Assistance | GREEN | rules, timetable lookup, clash detection and an eligibility self-check against approved rules; attendance and fee clearance are supplied by the person |
| INS010 | Assessment Information Assistance | GREEN | exact Decimal arithmetic for weighted results, best-of components, minimum exam mark, supplementary band, required exam mark, GPA and classification |
| INS011 | Fees Policy Assistance | GREEN | schedule totals, instalment plans that sum to the cent, refund bands, capped late fees, scholarships screening; figures come from approved fee items and policy; no student ledger (BLK-INS-PORTAL) |
| INS012 | Student Support Assistant | YELLOW | triage, confidential requests and a crisis response that is never stored as text; emergency contacts must be configured by the college (BLK-INS-CONTACTS); keyword triage can miss unusual wording and is never a substitute for a counsellor |
| INS013 | Trainer Support Assistant | GREEN | moderation sample calculator, scheme-of-work skeleton from outcomes and assessment scheme, term tasks from the calendar |
| INS014 | Registrar Support Assistant | GREEN | record-service requests with required details checked, fee quote and processing time from services; certificate verification against real records needs the portal (BLK-INS-PORTAL) |
| INS015 | Library Assistance | GREEN | catalogue search, reading lists, loan due dates and capped fines using college holidays, citation via the platform formatter; live circulation status needs the library system (BLK-INS-PORTAL) |
| INS016 | ICT Support Assistant | GREEN | articles, validated decision trees, known incidents with workarounds and a credential guard that redacts passwords and codes before anything is stored |
| INS017 | Quality Assurance Assistance | YELLOW | keyword and must-have-phrase gap analysis, evidence approved by a second person, compliance with expiry, audit plan; a gap analysis is not an audit finding and can be fooled by wording |
| INS018 | Institutional Reporting Assistance | GREEN | reports built from platform data with sourced figures and explicit gaps for data the platform does not hold; Markdown, HTML and Word export |
| INS019 | Administrative Document Assistance | GREEN | safe template language (no code execution), validated fields, sequential reference numbers, style checks, versioned drafts, minutes extraction, Word export |
| INS020 | Institutional Knowledge Analytics | YELLOW | usage, unanswered clusters, coverage, source usage, freshness, trends and office load with small-group suppression; clustering is token overlap (no embeddings) and merges or splits some topics imperfectly |
| INS021 | Institutional FAQ Intelligence | GREEN | candidates from recurring well-answered questions, second-person publishing, close-match deflection, and nightly source checks that withdraw an FAQ whose record or document changed |
| INS022 | Institutional Announcement Explanation | YELLOW | pattern extraction of audience, dates, deadlines, places, amounts, contacts and actions with glossary and applicability; registry with scheduling and read receipts; extraction is regex-based and can miss unusual phrasing; only headings are translated to Kiswahili |
| INS023 | Student Service Navigation | GREEN | service dependency graph with cycle and missing-step checks, ordered paths with fees and documents, office hours with college holidays |
| INS024 | Institutional Workflow Assistance | GREEN | validated process definitions with conditional routing, role enforcement, separation of duties, request-for-information, SLAs, overdue detection and statistics |
| INS025 | Institutional Decision Support | YELLOW | min-max weighted scoring, constraints, dominance, one-at-a-time sensitivity, break-even weights and a seeded Monte-Carlo; the result is only as good as the scores and weights entered; the decision itself is recorded by a second person |
| SEC001 | AI Authentication | GREEN | token revocation (per token and per person), lockout with growing pauses, scrypt-hashed service-account secrets shown once, IP allow-lists, expiry; MFA is not implemented |
| SEC002 | Role-Based Access Control | GREEN | custom roles inherit a base role with extra grants and denies; nobody can grant what they do not hold |
| SEC003 | Permission-Based AI Access | GREEN | per-person grants and denies with expiry, deny always wins, separation-of-duties rules, access review; applied to every request through the gateway |
| SEC004 | Student Data Isolation | GREEN | registry of owner columns per table with row and SQL-scope helpers and a coverage report; enforcement stays in each module's queries, this is the independent check |
| SEC005 | Staff Data Isolation | GREEN | staff-only tables registry and an exposure report showing which roles can read them |
| SEC006 | Institutional Data Classification | GREEN | built-in and per-tenant classification of tables, columns, record kinds and document types; sampling audit finds content more sensitive than its label |
| SEC007 | Sensitive Data Detection | YELLOW | validated patterns (Luhn cards, Kenyan IDs with context, KRA PIN, phones, M-Pesa codes, credentials) plus keyword evidence for Data Protection Act special categories; free-form personal facts are missed |
| SEC008 | Personal Data Protection | YELLOW | pseudonymise/restore, destination clearance, field minimisation, row masking; depends on SEC007 detection quality |
| SEC009 | Prompt Injection Detection | YELLOW | weighted rule scoring with Unicode folding, zero-width and base64/ROT13 decoding; trusted-source discount; a determined attacker can phrase around rules, so tool permissions (SEC013) remain the real limit |
| SEC010 | Malicious Document Detection | YELLOW | magic-byte and extension checks, Office macros/ActiveX/DDE/remote templates, PDF JavaScript/Launch, zip bombs and traversal, HTML/CSV active content; not an antivirus engine |
| SEC011 | Untrusted Content Isolation | GREEN | nonce-tagged boundaries that content cannot forge, role-marker and image-link neutralisation, quarantine with release/destroy |
| SEC012 | AI Output Safety Validation | YELLOW | secrets, foreign personal data, system-prompt leakage, active markup, exfiltration links and ungrounded figures; allow/warn/redact/block by institution mode |
| SEC013 | Unauthorized Tool Call Prevention | GREEN | per-tool policy (roles, argument rules, budget, taint, approval) wired into the agent engine's tool gate; decisions stored with an argument hash, never the arguments |
| SEC014 | API Key Encryption | GREEN | versioned data-encryption keys under the platform master key, rotation and re-encryption of vault secrets, provider-key audit; provider keys themselves still use the master key directly |
| SEC015 | Secrets Management | GREEN | encrypted vault, purpose-required reads, access log, rotation/expiry tracking, configuration scan for plaintext secrets; values are never returned by any route |
| SEC016 | AI Audit Logging | GREEN | search, verify chain, formula-safe CSV export, summaries and coverage over the hash-chained audit log; reading it is audited |
| SEC017 | AI Activity Monitoring | GREEN | de-duplicated alerts with lifecycle; usage spikes against a baseline, denial bursts, injection bursts, bulk exports, off-hours admin, login failures, broken audit chain |
| SEC018 | Data Retention Policies | GREEN | validated policies (never audit log, users or security tables), tenant condition, dry-run plan, legal holds; nothing runs until a policy is enabled |
| SEC019 | Data Deletion Workflows | GREEN | request, hold check, approval by a second person, execution through the privacy hub, certificate of counts; due dates and overdue alerts |
| SEC020 | Consent Management | GREEN | versioned purposes, append-only ledger, re-consent when wording changes, require() for other modules, coverage |
| SEC021 | AI Usage Policies | GREEN | versioned policies, second-person publishing, acceptance tracking and an enforcement gate |
| SEC022 | Model Provider Data Handling Controls | GREEN | per-provider data-handling record (region, retention, training, DPA, sub-processors, ceiling), classification gate and audit; the college must fill in each provider's real terms |
| SEC023 | AI Incident Management | GREEN | lifecycle, timeline, playbooks, 72-hour notification deadline, closing rules; whether to notify the Commissioner remains a human decision |
| SEC024 | Security Testing Framework | GREEN | built-in attack and benign corpora for each detector, custom cases, stored runs and regression comparison |
| SEC025 | Regulatory Compliance Reporting | YELLOW | 18 Data Protection Act 2019 controls scored from platform evidence; a self-assessment that supports a lawyer or DPO, not a certificate |
| SEC026 | Prompt and Response Access Controls | GREEN | prompts stored encrypted; owner reads freely; others need sec.prompts.read, a written reason and get a redacted view; every view logged and visible to the person |
| SEC027 | Backup Security | GREEN | chunked encrypted backups, checksum, verify by decrypt-and-open, admin-only download, prune, folder audit for plain copies; restore is a documented manual step |
| SEC028 | Tenant Isolation Testing | YELLOW | 18 probes run on a scratch in-memory instance through the real services; covers chat, INS, knowledge, security and privacy - not yet every module |
| SEC029 | AI Governance Register | GREEN | register with risk assessment, DPIA requirement, second-person approval and review dates |
| SEC030 | Human Oversight Controls | GREEN | oversight rules, review queue with SLA, reviewer must outrank and differ from the requester; modules call require()/is_cleared() - decisions, record approval, agent write tools, erasure and powerful role grants are now wired too (opt-in rules, batch 8) |
| ADM001 | SILAS Administration Dashboard | GREEN | one overview: people by role, AI in the last 24 hours, module switches, work awaiting decision, active maintenance and a ranked 'needs attention' list; every figure comes from the tables the services write |
| ADM002 | AI System Configuration | GREEN | typed schema for every runtime setting, effective value with source and author, dry-run preview, reason on every change, confirmation for security-sensitive keys, all-or-nothing batches, rollback, cross-setting consistency checks; secrets are refused |
| ADM003 | AI User Management | GREEN | search, detail with effective access and activity, create, update with reason, dry-run bulk changes, dormant accounts, notes; last administrator and self-lockout guarded; sessions and tokens end on demotion or suspension |
| ADM004 | AI Role Management | GREEN | role change preview (permissions gained and lost, privilege rise), role list including custom roles with head-count, role comparison; custom roles themselves are created in the security module |
| ADM005 | AI Permission Management | GREEN | permission catalogue with risk rating, who-can for any permission including grants beyond role, high-risk holder report |
| ADM006 | Model Provider Management | YELLOW | provider overview joins models, keys, calls, circuit state and data-handling record; update with last-provider guard; model discovery is tested against the stub server only |
| ADM007 | Model Configuration Dashboard | GREEN | models by task with price, limits and capability matrix, single-point-of-failure and missing-task warnings, guarded enable/disable, range-checked updates, version listing |
| ADM008 | API Key Administration | GREEN | key inventory with fingerprint, age, expiry and rotation flags; store (replaces the active key), revoke; key values are never returned or audited |
| ADM009 | AI Module Management | GREEN | every microservice with its switches, state (on, partial, off) and dependencies; switch a whole module with protected switches left on and reported |
| ADM010 | AI Feature Activation | GREEN | activation with reason, gradual roll-out percentage, prerequisite enforcement and history |
| ADM011 | AI Feature Deactivation | GREEN | deactivation with reason, dependents listed, optional cascade, protected switches refused; history of who switched what and why |
| ADM012 | AI Usage Dashboard | GREEN | requests, active people, conversations, by module and role, busiest hours and a gap-free daily series |
| ADM013 | AI Cost Dashboard | GREEN | spend by model and task, heaviest users share, budget use, month projection and days until the budget is exhausted |
| ADM014 | AI Performance Dashboard | GREEN | nearest-rank p50/p95/p99 per model, slowest calls, target check against the configured SLO |
| ADM015 | AI Error Dashboard | GREEN | model error rate, errors grouped by message, failed jobs, exceptions with acknowledge/resolve/ignore |
| ADM016 | AI Service Health Dashboard | GREEN | health of every registered service, late scheduled tasks, circuit states, overall verdict |
| ADM017 | AI Audit Dashboard | GREEN | audit volume by area and outcome, privileged and sensitive actions, denied share, hash-chain integrity check |
| ADM018 | AI Knowledge Management Dashboard | GREEN | documents by state, type and classification, waiting approvals, stale material, active chunks, sources, topics people asked about that nothing answered |
| ADM019 | AI Document Management | GREEN | filter and search, bulk archive with dry run and reason; chunks are deactivated with the document |
| ADM020 | AI Conversation Moderation | YELLOW | any person can report their own conversation; a moderator reads it only with a written reason, identifiers are masked by rule-based detectors (they miss what the rules do not describe), every reading is visible to the person; decisions are one-shot and separated from the reporter |
| ADM021 | AI Feedback Management | GREEN | satisfaction by model, tag and day; negative-feedback review queue with redaction; mark reviewed or actioned |
| ADM022 | AI Model Evaluation Dashboard | YELLOW | versioned suites of deterministic checks (contains, regex, JSON, length, language), runs recorded per model, comparison, regression detection and a release gate; no model-graded checks, so quality beyond what the checks describe is not measured |
| ADM023 | AI Prompt Management | GREEN | prompts with versions, variable extraction, safe rendering, second-person approval, rollback as a new draft, diff |
| ADM024 | AI System Logs | GREEN | one stream over audit, exceptions, failed jobs and model calls, health, integration failures and security alerts; redaction, error signatures with triage marks, burst detection and alert, trace by reference, tail, formula-safe CSV |
| ADM025 | AI Backup Administration | YELLOW | inventory including unregistered files, freshness against an objective, verified runs, restore drills, grandfather-father-son retention with protection of the newest good copy, specific restore runbook; restore and retention were exercised on SQLite only and copies are not sent off the machine |
| ADM026 | AI Maintenance Management | GREEN | planned windows with notice, overlap, length and blackout rules (configured and academic calendar), preflight checklist, automatic start and end through the platform switch without taking over someone else's, extension, cancellation, emergency window, quietest-slot finder from real usage; notices are in-app |
| ADM027 | AI Implementation Status Register | GREEN | the project's feature register queryable: totals, per-module progress, feature detail with live routes, blockers, release gate, drift checks (missing files, unknown codes, delivered features without a route) |
| ADM028 | AI Dependency Register | YELLOW | manifest versus installed packages with version-rule checks, effect of missing optional packages, external systems and tools, BLACK items matched to this machine, offline readiness; reads manifests, does not query a vulnerability or release database; the Redis ping is not exercised here |
| ADM029 | AI Configuration Export | GREEN | checksummed secret-free export of ten sections, tamper detection, diff against live, import plan, guarded apply of settings, switches, prompt drafts and test suites only |
| ADM030 | AI System Administration Reports | GREEN | weekly, monthly, quarterly, security and cost reports from the same code as the dashboards; rule-based findings ranked by severity, comparison with the previous report, trends, Markdown, Word, HTML and CSV, built on a schedule |
| INTG001 | MAU Portal API Integration | YELLOW | connector registry, bearer/API-key/basic/HMAC auth, retries with Retry-After, circuit breaker, SSRF guard, no redirects; endpoint names default to a conventional layout |
| INTG002 | LMS API Integration | YELLOW | same transport for the LMS; content, courses and resources endpoints are configurable |
| INTG003 | Single Sign-On Integration | YELLOW | HS256/RS256 assertions, rotation keys, jti replay protection, role map to SILAS and custom roles, sessions, back-channel logout; portal must send the documented claims |
| INTG004 | Institutional User Synchronization | YELLOW | incremental or full sync, dry run, checksums, mass-deactivation guard, never deletes people |
| INTG005 | Student Profile Synchronization | YELLOW | allow-listed academic fields only (IDs, phones and dates of birth are dropped), admission-number validation, feeds the INS declared profile |
| INTG006 | Trainer Profile Synchronization | YELLOW | trainer profile with units taught |
| INTG007 | Staff Profile Synchronization | YELLOW | staff profile |
| INTG008 | Student Role Synchronization | YELLOW | never grants admin, ceiling role, last-admin protection, lowering a role ends sessions, every change logged |
| INTG009 | Course Information Synchronization | YELLOW | courses arrive as drafts submitted for approval, never live; invalid rows reported |
| INTG010 | Programme Information Synchronization | YELLOW | programmes with duration and level normalisation, as approval drafts |
| INTG011 | Academic Content Integration | YELLOW | LMS lessons become knowledge documents after an injection scan; hostile content is quarantined; changes version the document |
| INTG012 | Learning Resource Integration | YELLOW | resource index with link validation and search |
| INTG013 | Academic Calendar Integration | YELLOW | calendar entries categorised and submitted for approval |
| INTG014 | Timetable Information Integration | YELLOW | timetable with venue/trainer/group clash detection, my timetable, next class, free rooms, iCalendar |
| INTG015 | Student Support Integration | YELLOW | requests forwarded through the outbox with identifiers masked; confidential requests never forwarded without an officer reason; status flows back by webhook or polling |
| INTG016 | Library Integration | YELLOW | own fees, library and registration only, with consent, minimised, cached two minutes, stale-marked fallback; answers 'how much do I owe' inside the assistant (closes BLK-INS-PORTAL once the portal contract is confirmed) |
| INTG017 | Institutional Notification Integration | GREEN | in-app and outbox channels, opt-outs, quiet hours for SMS, dedupe, templates, receipts, bulk above 100 needs human clearance |
| INTG018 | AI Activity Reporting | GREEN | aggregate activity report, small groups folded away, no text or identifiers; push to the portal through the outbox |
| INTG019 | AI Usage Reporting | GREEN | aggregate usage report by module, role, programme and hour; reach against enrolment |
| INTG020 | Integration Health Monitoring | GREEN | probes, uptime and latency percentiles, SLO flags, alert after three failures that resolves on recovery |
| INTG021 | API Authentication | YELLOW | service-account tokens (SEC001) and HMAC-signed requests with skew and replay checks; the portal must implement the signing scheme described in signing.py |
| INTG022 | API Version Management | GREEN | version registry, header/Accept negotiation, deprecation headers, v1 to v2 adapters, usage per client |
| INTG023 | Webhook Processing | YELLOW | signed, idempotent, routed, retried, dead-lettered, stale-event skipping, unknown types ignored; event names are the ones in webhooks.ROUTES |
| INTG024 | Integration Failure Recovery | GREEN | outbox with back-off, circuit-aware deferral, dead letters, retry/discard, crash recovery, degraded-mode report |
| INTG025 | Cross-System Audit Logging | GREEN | hash-chained cross-system log with correlation-id traces, verification and CSV export; no payload values |
| OPS001 | Environment Configuration | GREEN |  |
| OPS002 | Dependency Manifest Management | GREEN | the three manifests analysed (contradictions, unbounded constraints, duplicates, violated constraints); a lock of installed versions with a RECORD fingerprint per package; drift verification that tells upgrade, downgrade, removal and modification apart; dependency tree |
| OPS003 | Automated Installation Scripts | BLACK | Scripts are complete but need a Linux host with network (or a prepared wheelhouse) to run (BLK-INSTALL) |
| OPS004 | Offline Dependency Detection | YELLOW | DNS and TCP probes of the package index and model hub with online/partial/offline verdict, wheel-directory coverage against the manifests, offline readiness; direct dependencies only (transitive wheels are not checked) and probed against local servers in tests, not the real internet |
| OPS005 | Dependency Health Checking | YELLOW | every manifest package checked for version rule, its own declared requirements, import success, duplicate installs and licence family with copyleft listed for review; no vulnerability or end-of-life database is consulted |
| OPS006 | Database Migration System | YELLOW | migrations are now atomic per version; status with checksum drift and 'database ahead of code' detection, statement-level plan with destructive changes and rows lost, rehearsal on a copy, apply under a lease after a verified backup, typed-confirmation rollback, history that survives rollback; rehearsal and the PostgreSQL path were exercised on SQLite only |
| OPS007 | Database Backup | YELLOW | SQLite online backup tested; pg_dump script unverified (BLK-POSTGRES) |
| OPS008 | Database Recovery | YELLOW | verified backup decrypted into a staging file, checksum re-checked, integrity and foreign keys checked, row counts and newest records reported, migrations still to apply listed, exact promotion steps; never overwrites the live database; SQLite only |
| OPS009 | Application Monitoring | GREEN | every request counted and timed per route pattern at the gateway, request ids, availability error-budget burn over two windows, Prometheus exposition, alert rules with one open alert per condition, auto-resolve, acknowledgement and notification |
| OPS010 | Performance Monitoring | GREEN | latency histograms and p50/p95/p99 from fixed buckets, apdex, hourly trend with drift verdict, slowest routes, database round-trip probe |
| OPS011 | Centralized Logging | GREEN | logging captured into a bounded buffer (never blocks, never logs about itself), request-id correlation, secrets removed before storage, search/tail/stats/export, runtime level changes for silas.* loggers, pruning by age and count; no shipping to an external log service |
| OPS012 | Error Tracking | YELLOW | Fingerprinted exception capture with API; no external error-tracking integration |
| OPS013 | Background Worker Monitoring | GREEN | worker pool dead or stale heartbeat, dead and failing jobs with job kinds named, scheduled tasks overdue |
| OPS014 | Queue Monitoring | GREEN | queue depth and oldest-waiting age judged separately with severity by multiple of the limit |
| OPS015 | API Monitoring | GREEN | per-route table with error and slowness issues against configurable targets, comparison with the previous period (error rate up sharply, latency doubled), new routes, unused routes |
| OPS016 | AI Model Monitoring | GREEN | per-model failure rate and slowness from model calls, provider circuit breaker open |
| OPS017 | Resource Usage Monitoring | GREEN | process and host resource samples, disk-full forecast by least-squares fit, memory-growth detection, load and file-handle findings |
| OPS018 | Horizontal Scaling Support | YELLOW | node registry with heartbeats, scheduler lease with fencing tokens and leader-only scheduling, drain, shared-state audit that blocks scaling on SQLite, capacity plan with headroom and database connection budget; behaviour of several real processes against PostgreSQL was simulated with several node objects, not observed |
| OPS019 | Container Deployment | YELLOW | Dockerfile and compose files linted as data (pinning, root user, health checks, inline secrets, published ports, database volumes, services the release defines but no container runs); images were not built and containers not started here |
| OPS020 | Production Configuration | GREEN | development profile checked against the real Settings, comparison of two environments with secrets hidden |
| OPS021 | Development Configuration | GREEN | production environment validated against the real start-up rules, all problems reported together, unknown variables with did-you-mean, placeholders and weak secrets, template lint, live settings with secrets masked |
| OPS022 | Automated Test Framework | GREEN |  |
| OPS023 | Integration Test Framework | YELLOW | Protocol-stub integration tests run in CI; live tests are env-gated (SILAS_HF_LIVE_TESTS=1) |
| OPS024 | Load Test Framework | GREEN | read-only scenarios replayed by virtual users with ramp and think time, in-process or over HTTP to an allow-listed address; latency percentiles, error and rate-limit accounting, thresholds, regression against the previous run, stored results feed the capacity plan |
| OPS025 | Deployment Documentation | GREEN | deployment guide generated from the live installation: settings table from the real Settings class, services and ports, first install, upgrade, scaling, recovery and troubleshooting |
| OPS026 | Disaster Recovery Procedures | YELLOW | eight scenario procedures with detection, ordered role-assigned steps and targets, named contacts, a generated plan document, timed drills judged against the recovery-time and recovery-point targets, readiness score from facts; no procedure has been exercised in a real disaster |
| OPS027 | Health Check Endpoints | GREEN |  |
| OPS028 | Graceful Shutdown | YELLOW | Ordered bounded shutdown tested; SIGTERM handling in the runner is untested |
| OPS029 | Service Restart Management | YELLOW | Recovery cycle with restart budget; no OS-level supervisor integration |
| OPS030 | Production Readiness Assessment | GREEN | about forty automated checks in twelve areas with evidence and remediation, blockers that override the score, unknown never counted as pass, stored assessments with comparison and Markdown export |
