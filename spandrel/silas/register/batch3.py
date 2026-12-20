"""Batch-3 implementation status: the DOC module (DOC001-DOC025, ``doc`` microservice) and the RES module (RES001-RES030, ``res`` microservice).

Status vocabulary as in batch1.py (GREEN | YELLOW | BLACK | RED).  YELLOW = the feature's *output quality* depends on a language model: orchestration, prompts, JSON-schema validation, verification
(quote/citation/number checks), repair loops and every deterministic check are tested end to end with a deterministic model test double, but fluency/accuracy of real Hugging Face model output has not
been observed.  GREEN = deterministic (any model step is optional and verified).  Pattern-based NLP (entities, argument evaluation, fact checking, quality checks) is GREEN as software but its accuracy on
real MAU documents has not been measured - see the per-feature limitation text.
"""
D = "silas/doc/"
Rs = "silas/res/"
RD = "silas/api/routes_doc.py"
RR = "silas/api/routes_res.py"
MODEL_Q = "orchestration, validation and verification (quotes, citations, numbers) tested end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE)"
HEUR = "rule-based; accuracy on real MAU documents has not been measured, so treat results as signals for a reviewer"
HF = ["BLK-HF-INFERENCE"]

# code: (service, status, files, limitation, missing_dependencies, ui_required)
B3 = {
 "DOC001": ("doc", "GREEN", [D + "store.py", D + "structure.py", RD], "OCR of images/scanned PDFs needs Tesseract (BLK-OCR, inherited from KNO); everything else is tested with real DOCX, XLSX and PDF files", [], True),
 "DOC002": ("doc", "YELLOW", [D + "generate.py", RD], "extractive summaries are deterministic (GREEN); abstractive: " + MODEL_Q, HF, True),
 "DOC003": ("doc", "YELLOW", [D + "generate.py", RD], "retrieval (BM25 over section-aware chunks) is deterministic; answer quality: " + MODEL_Q, HF, True),
 "DOC004": ("doc", "GREEN", [D + "generate.py", RD], "the diff, figure changes and section changes are deterministic; the optional narrative needs a model and is checked for invented figures", [], True),
 "DOC005": ("doc", "YELLOW", [D + "generate.py", RD], "placeholder protection and number preservation are deterministic; translation quality (esp. Kiswahili) must be verified with the real model", HF, True),
 "DOC006": ("doc", "YELLOW", [D + "generate.py", RD], "preservation checks and diffs are deterministic; rewrite quality: " + MODEL_Q, HF, True),
 "DOC007": ("doc", "GREEN", [D + "classify.py", RD], "sensitivity rules and the Naive Bayes classifier are deterministic and cross-validated; the optional zero-shot label needs a model and requires a verbatim evidence quote", [], True),
 "DOC008": ("doc", "GREEN", [D + "extract.py", RD], "label/regex/table extraction is deterministic; the optional model fill is accepted only with a verbatim quote. Templates cover common MAU forms; layouts outside them need a custom template", [], True),
 "DOC009": ("doc", "GREEN", [D + "tables.py", RD], "tables inside scanned PDFs need OCR (BLK-OCR); whitespace-aligned detection is heuristic for irregular layouts", [], True),
 "DOC010": ("doc", "GREEN", [D + "structure.py", RD], HEUR, [], True),
 "DOC011": ("doc", "GREEN", [D + "entities.py", RD], "person/organisation/location recognition is rule- and gazetteer-based (" + HEUR + "); the optional model pass only adds entities found verbatim in the text", [], True),
 "DOC012": ("doc", "GREEN", [D + "checks.py", RD], "no dictionary spell-check is bundled: misspellings come from a common-error list and document-internal typo detection; " + HEUR, [], True),
 "DOC013": ("doc", "GREEN", [D + "checks.py", RD], "arithmetic, totals, dates and weekdays are exact; conflicting-amount detection is heuristic (labelled as such)", [], True),
 "DOC014": ("doc", "GREEN", [D + "checks.py", RD], "built-in checklists for common college documents plus tenant-defined checklists; matching is keyword-based", [], True),
 "DOC015": ("doc", "GREEN", [D + "metadata.py", RD], "reads Office and PDF properties and hidden content; metadata scrubbing is advised but not performed", [], True),
 "DOC016": ("doc", "GREEN", [D + "convert.py", RD], "the internal engine rebuilds documents from recognised structure (complex layouts are simplified); LibreOffice/Pandoc external engines are used when installed (BLK-LIBREOFFICE)", [], True),
 "DOC017": ("doc", "GREEN", [D + "search.py", RD], "keyword (BM25) search is complete; semantic re-ranking needs an embedding model and reports honestly when none is installed (BLK-HF-EMBED)", [], True),
 "DOC018": ("doc", "GREEN", [D + "search.py", RD], "", [], True),
 "DOC019": ("doc", "GREEN", [D + "annotate.py", RD], "re-anchoring after edits is exact or fuzzy (score reported); heavily rewritten passages become 'orphaned' by design", [], True),
 "DOC020": ("doc", "GREEN", [D + "annotate.py", RD], "", [], True),
 "DOC021": ("doc", "YELLOW", [D + "chat.py", RD], "retrieval, access re-checking and citation verification are deterministic; answer and follow-up rewriting quality: " + MODEL_Q, HF, True),
 "DOC022": ("doc", "YELLOW", [D + "chat.py", RD], "conflicting-amount detection, timelines and the attribute matrix are deterministic; synthesis quality: " + MODEL_Q, HF, True),
 "DOC023": ("doc", "GREEN", [D + "links.py", RD], "similarity is TF-IDF plus shared entities (no embeddings); publishing to KNO goes through KNO's approval workflow", [], True),
 "DOC024": ("doc", "GREEN", [D + "acl.py", RD], "", [], True),
 "DOC025": ("doc", "GREEN", [D + "history.py", RD], "tamper evidence is a hash chain inside the same database; it detects edits but cannot prevent a database administrator from rewriting the whole chain (export the head hash externally if that matters)", [], True),
 "RES001": ("res", "YELLOW", [Rs + "assistant.py", RR], "the coach (next steps) is deterministic; answers are grounded and quote-verified: " + MODEL_Q, HF, True),
 "RES002": ("res", "GREEN", [Rs + "topics.py", RR], "clustering and scoring are deterministic and fall back to a seed bank on small corpora; the optional model title is accepted only if it uses the cluster's terms", [], True),
 "RES003": ("res", "GREEN", [Rs + "topics.py", RR], "template generation and the FINER-style evaluation are deterministic; optional model questions are filtered by the same evaluation", [], True),
 "RES004": ("res", "YELLOW", [Rs + "proposal.py", RR], "alignment, budget, work plan, assembly and checks are deterministic; section drafting: " + MODEL_Q, HF, True),
 "RES005": ("res", "GREEN", [Rs + "literature.py", RR], "profiles are built from located sentences by rules; " + HEUR, [], True),
 "RES006": ("res", "YELLOW", [Rs + "literature.py", RR], "outlines, matrix and draft checking are deterministic; drafting: " + MODEL_Q, HF, True),
 "RES007": ("res", "YELLOW", [Rs + "sources.py", RR], "internal search, expansion, de-duplication and ranking are complete and tested; external Crossref/OpenAlex search is tested against a local HTTP double and is off until an administrator enables it and allows egress (BLK-SCHOLAR-API)", ["BLK-SCHOLAR-API"], True),
 "RES008": ("res", "GREEN", [Rs + "sources.py", RR], HEUR, [], True),
 "RES009": ("res", "GREEN", [Rs + "sources.py", RR], "transparent indicator-based screen with explicit confidence and caveats; retraction/publisher lists are tenant-maintained (no external retraction feed)", [], True),
 "RES010": ("res", "GREEN", [Rs + "evidence.py", RR], "every item is a verified span of the source text; extraction rules are heuristic; the optional model adds items only if found verbatim", [], True),
 "RES011": ("res", "GREEN", [Rs + "evidence.py", RR], "", [], True),
 "RES012": ("res", "GREEN", [Rs + "evidence.py", RR], "coverage matrices and explicit future-research statements are deterministic; optional model gap statements may cite only project sources", [], True),
 "RES013": ("res", "GREEN", [Rs + "method.py", RR], "formulas verified against published values; the design recommender is a transparent rule base, not a substitute for supervisor advice", [], True),
 "RES014": ("res", "GREEN", [Rs + "stats.py", RR], "all tests cross-validated against SciPy during development; Fisher's exact and Kruskal-Wallis are not implemented (the tool recommends them when assumptions fail); optional model explanation is verified against the result", [], True),
 "RES015": ("res", "GREEN", [Rs + "report.py", RR], "assembles only what the project contains and marks scaffolds with TO DO; the optional model discussion is used only if it passes verification", [], True),
 "RES016": ("res", "GREEN", [Rs + "citations.py", RR], "APA 7, Harvard, MLA 9, IEEE, Chicago and Vancouver for the common source types; edge cases (e.g. multi-volume works) are not covered", [], True),
 "RES017": ("res", "GREEN", [Rs + "citations.py", RR], "", [], True),
 "RES018": ("res", "GREEN", [Rs + "citations.py", RR], "reference-list parsing is heuristic for free-text entries; style matching is by similarity to the formatted form", [], True),
 "RES019": ("res", "GREEN", [Rs + "analysis.py", RR], HEUR, [], True),
 "RES020": ("res", "GREEN", [Rs + "analysis.py", RR], "pattern-based screening of argument structure; fallacy cues are prompts to re-read, not rulings", [], True),
 "RES021": ("res", "GREEN", [Rs + "analysis.py", RR], "verdicts are relative to the evidence available (project, documents, knowledge base); 'unverifiable' means nothing was found; optional model verdicts need a verbatim quotation", [], True),
 "RES022": ("res", "GREEN", [Rs + "evidence.py", RR], "numeric and direction contradictions are rule-based; optional model adjudication can only downgrade with a stated reason", [], True),
 "RES023": ("res", "GREEN", [Rs + "timeline.py", RR], "Kenyan public holidays are computed (including Easter and Sunday observance); gazetted one-off holidays must be added as days off", [], True),
 "RES024": ("res", "GREEN", [Rs + "workspace.py", RR], "", [], True),
 "RES025": ("res", "GREEN", [Rs + "report.py", RR], "", [], True),
 "RES026": ("res", "GREEN", [Rs + "workspace.py", RR], "notifications are stored for the portal to display; e-mail/SMS delivery belongs to the notification module (batch 8)", [], True),
 "RES027": ("res", "GREEN", [Rs + "vcs.py", RR], "text documents only; merges are line-based", [], True),
 "RES028": ("res", "GREEN", [Rs + "appraisal.py", RR], "automatic answers are keyword-evidence suggestions that the appraiser can override; GRADE-style certainty is simplified", [], True),
 "RES029": ("res", "GREEN", [Rs + "integrity.py", RR], "similarity covers the project, the user's documents and the knowledge base (not the open web); Crossref DOI lookup needs egress (BLK-SCHOLAR-API); all outputs are signals, not findings of misconduct", [], True),
 "RES030": ("res", "GREEN", [Rs + "archive.py", RR], "snapshots are stored in the database (compressed); very large archives should be exported to object storage", [], True),
}

BLACK_B3 = [
 {"id": "BLK-SCHOLAR-API", "features": ["RES007", "RES029"], "missing": "outbound HTTPS access from the college network to api.crossref.org and api.openalex.org (or institutional mirrors) and an administrator's decision to allow research queries to leave the institution",
  "implemented": "CrossrefProvider and OpenAlexProvider (normalised results, filters, timeouts, size limits, per-provider error reporting), query sanitisation (e-mail, phone, ID, URL removal), de-duplication and ranking, Crossref DOI cross-checking; all exercised over real HTTP against a local double of both APIs",
  "activate": ["set config res.external_search=true", "optionally set res.crossref_url / res.openalex_url to mirrors", "allow egress to the provider hosts"], "verify": ["POST /api/v1/res/discover {\"query\": \"sacco lending\"} shows providers_used including crossref and openalex", "python -m unittest tests.test_res_ai.Discovery -v"]},
 {"id": "BLK-LIBREOFFICE", "features": ["DOC016"], "missing": "LibreOffice (soffice) and/or Pandoc installed on the document-service host",
  "implemented": "convert.run_external: isolated temp directory, no shell, timeout, size limits, per-engine target checks, clear errors; GET /doc/convert/engines reports availability (verified here with LibreOffice installed: DOCX -> PDF)",
  "activate": ["apt-get install libreoffice-writer pandoc", "GET /api/v1/doc/documents/<id>/convert?target=pdf&engine=libreoffice"], "verify": ["GET /api/v1/doc/convert/engines", "python -m unittest tests.test_doc_ai.Convert -v"]},
 {"id": "BLK-HF-EMBED", "features": ["DOC017"], "missing": "a registered embedding model (e.g. a Hugging Face sentence-transformers repo) for semantic re-ranking",
  "implemented": "SearchService._semantic re-ranks BM25 candidates with cosine similarity of embeddings and reports 'unavailable' honestly when no embedding model is registered",
  "activate": ["python -m silas.cli hf-pull --manifest models.manifest.json   # include an embedding repo", "GET /api/v1/doc/search?q=...&semantic=1"], "verify": ["python -m unittest tests.test_doc_core.SearchAndCollections -v"]},
]
