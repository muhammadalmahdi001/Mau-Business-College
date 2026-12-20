"""Batch-2 implementation status: the EDU module (EDU001-EDU035), served by the `edu` microservice.

Status vocabulary as in batch1.py (GREEN | YELLOW | BLACK | RED).  A feature whose *output quality* depends on a language model is YELLOW until it has been exercised with
the real Hugging Face model (BLK-HF-INFERENCE): the orchestration, prompts, JSON-schema validation, quality gates, repair loops and every deterministic check are tested end to end
with a deterministic model test double, but fluency/accuracy of real model output has not been observed.  Features that are fully deterministic are GREEN.
"""
S = "silas/edu/"
R = "silas/api/routes_edu.py"
MODEL_Q = "orchestration, validation and quality gates verified end to end with a deterministic model test double; output quality must be verified with the real Hugging Face model (BLK-HF-INFERENCE)"

# code: (service, status, files, limitation, missing_dependencies, ui_required)
B2 = {
 "EDU001": ("edu", "YELLOW", [S + "tutor.py", S + "integrity.py", S + "mastery.py", R], MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU002": ("edu", "YELLOW", [S + "tutor.py", S + "calc.py", R], "calculations are verified by the deterministic solver (GREEN); explanation quality: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU003": ("edu", "GREEN", [S + "curriculum.py", R], "", [], True),
 "EDU004": ("edu", "GREEN", [S + "outcomes.py", R], "optional task suggestions use a model (validated against real criteria)", [], False),
 "EDU005": ("edu", "GREEN", [S + "curriculum.py", R], "rule-based recognition is complete and tested; the optional model pass only adds objectives the text supports", [], False),
 "EDU006": ("edu", "YELLOW", [S + "explain.py", R], MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU007": ("edu", "YELLOW", [S + "explain.py", S + "calc.py", R], "final numeric answers verified by the solver; step quality: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU008": ("edu", "GREEN", [S + "mastery.py", R], "", [], False),
 "EDU009": ("edu", "GREEN", [S + "adaptive.py", S + "mastery.py", R], "", [], True),
 "EDU010": ("edu", "GREEN", [S + "adaptive.py", R], "", [], True),
 "EDU011": ("edu", "YELLOW", [S + "adaptive.py", S + "artifacts.py", R], MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU012": ("edu", "YELLOW", [S + "questions.py", S + "mastery.py", R], "selection logic is deterministic (GREEN); generation: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU013": ("edu", "YELLOW", [S + "questions.py", R], "validators, de-duplication and item analysis are deterministic; generation: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU014": ("edu", "YELLOW", [S + "questions.py", R], MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU015": ("edu", "YELLOW", [S + "cases.py", S + "calc.py", R], "reference answers are computed by the platform; case writing: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU016": ("edu", "YELLOW", [S + "cases.py", R], MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU017": ("edu", "YELLOW", [S + "questions.py", R], "MCQ and numeric explanations are deterministic (GREEN); free-text explanations: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU018": ("edu", "YELLOW", [S + "explain.py", R], MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU019": ("edu", "YELLOW", [S + "explain.py", R], MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU020": ("edu", "GREEN", [S + "knowledgemap.py", R], "graph analysis is deterministic; model-proposed concepts are validated against the text and the DAG", [], True),
 "EDU021": ("edu", "YELLOW", [S + "analytics.py", R], "metrics are deterministic; narrative: " + MODEL_Q + " (a labelled template narrative is used if the model cannot stay within the metrics)", ["BLK-HF-INFERENCE"], True),
 "EDU022": ("edu", "GREEN", [S + "resources.py", R], "", [], True),
 "EDU023": ("edu", "YELLOW", [S + "teaching.py", S + "analytics.py", R], "class data is deterministic; wording: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU024": ("edu", "YELLOW", [S + "teaching.py", R], "readiness, misconceptions and checks are data-driven; narrative extras: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU025": ("edu", "YELLOW", [S + "teaching.py", R], "timing is platform-allocated; activity text: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU026": ("edu", "YELLOW", [S + "teaching.py", S + "export.py", R], "DOCX/PPTX/HTML/MD export verified with python-docx, python-pptx and the platform's own extractors; content: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU027": ("edu", "GREEN", [S + "outcomes.py", R], "optional model tie-breaking is constrained to the candidate objectives", [], True),
 "EDU028": ("edu", "GREEN", [S + "outcomes.py", R], "", [], True),
 "EDU029": ("edu", "YELLOW", [S + "qa.py", S + "integrity.py", R], MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU030": ("edu", "YELLOW", [S + "references.py", R], "formatting/parsing/checking are deterministic; live DOI verification verified only against a Crossref-compatible local server (BLK-CROSSREF)", ["BLK-CROSSREF"], True),
 "EDU031": ("edu", "GREEN", [S + "analytics.py", R], "", [], True),
 "EDU032": ("edu", "YELLOW", [S + "feedback.py", R], "evidence quotes, scoring and overlap checks are deterministic; judgement quality: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
 "EDU033": ("edu", "YELLOW", [S + "language.py", R], "placeholder protection and number checks are deterministic; translation quality (esp. Kiswahili) must be verified with the real model", ["BLK-HF-INFERENCE"], True),
 "EDU034": ("edu", "YELLOW", [S + "accessibility.py", R], "dyslexia/screen-reader/SSML adaptations are deterministic; plain-language and alt text need real models; alt text needs a vision-capable model (BLK-EDU-VISION); audio synthesis is not performed", ["BLK-HF-INFERENCE", "BLK-EDU-VISION"], True),
 "EDU035": ("edu", "YELLOW", [S + "summarize.py", R], "extractive summaries are deterministic (GREEN); abstractive: " + MODEL_Q, ["BLK-HF-INFERENCE"], True),
}

BLACK_B2 = [
 {"id": "BLK-EDU-VISION", "features": ["EDU034"], "missing": "a registered vision-capable model (e.g. a Hugging Face vision-language model such as Qwen2-VL / SmolVLM) plus the hardware to run it",
  "implemented": "AccessibilityService.alt_text: capability check, image validation, schema-validated JSON (alt, long description, visible text), human-review flag; fails with 503 when no vision model is registered",
  "activate": ["python -m silas.cli hf-pull --manifest models.manifest.json   # include a vision-language repo", "POST /api/v1/models  with capabilities [chat, vision, json_mode]"],
  "verify": ["POST /api/v1/edu/accessibility/alt-text with a chart image and review the description", "python -m unittest tests.test_edu_support.Accessibility -v"]},
 {"id": "BLK-CROSSREF", "features": ["EDU030"], "missing": "outbound internet access to api.crossref.org (or a mirror)",
  "implemented": "verify_doi_online (HTTP lookup, 404 handling, timeout/offline handling) switched on by config edu.references.online_verify; endpoint configurable via edu.references.crossref_base",
  "activate": ["set config edu.references.online_verify=true"], "verify": ["GET /api/v1/edu/references/doi?doi=10.1038/nature12373 returns exists=true"]},
]
