# EDU - academic intelligence (batch 2, microservice `edu`)

> **SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL.** Every EDU capability is exposed under `/api/v1/edu/*` with the same SSO, roles and tenancy as the rest of the platform; the portal UI (UX module, batch 7) calls these endpoints.
> **HUGGING FACE MODELS WILL BE DOWNLOADED AND USED.** EDU never talks to a model directly: all generation goes through `ModelService` (routing, fallback, data-classification policy, metering), so the Hugging Face local adapter (`models/huggingface.py`) serves EDU exactly as it serves chat. Restricted/confidential material is only ever sent to models the tenant has marked as local.

## Design rules (apply to all 35 features)
1. **Models write, the platform checks.** Every model answer is requested as JSON under a schema, then passed through deterministic *quality gates*; one repair round is attempted; otherwise the request fails (`422`) - bad output is never silently stored.
2. **Numbers are never the model's job.** Calculations are verified by `edu/calc.py` (12 solvers: NPV, IRR, loan payment, TVM, break-even, depreciation, ratios, statistics...). Case studies, question banks, the tutor and Q&A compute their reference answers with it.
3. **Grounding.** Generation is pinned to the course's approved documents (KNO retrieval, permission-filtered) and checked against them (citation verification + stem-overlap support).
4. **Evidence over inference.** Feedback must quote the learner's own words (verbatim, verified); progress narratives may only use numbers present in the computed metrics; trainer-assistant answers only use class data.
5. **Privacy.** Learners see only their own data; trainers see named data for courses they teach; other staff get aggregates with groups under `edu.analytics.min_group` (5) suppressed; submissions are never stored (MinHash signatures only).
6. **Academic integrity.** Registered live assessment windows put matching learner requests into hints-only mode for the whole session (`edu.integrity.*`), and log events for staff.

## Files (`silas/edu/`)
| File | Features | Core idea |
|---|---|---|
| `curriculum.py` | EDU003, EDU005 | course/unit/objective/concept/competency model, JSON import, rule-based objective recognition + Bloom classification, course-aware context |
| `tutor.py`, `integrity.py` | EDU001, EDU002 | stateful tutoring (hint ladder, pending check question, BKT updates), subject profiles + misconception library, numeric verification, integrity guard |
| `mastery.py` | EDU008 (+ model for 009/010/021/031) | Bayesian Knowledge Tracing, Elo item calibration, SM-2 spaced repetition, difficulty diagnosis (prerequisite gap, stuck, careless, forgetting...) |
| `explain.py` | EDU006, 007, 018, 019 | personalised explanations (readability-gated), verified step-by-step solutions, fact-preserving simplification, glossary-first term explainer |
| `questions.py` | EDU012-014, 017 | MCQ/short/calculation generation with validators and de-duplication, ZPD practice sets, rubric grading, item analysis, answer explanation |
| `adaptive.py` | EDU009, 010, 011 | recommendations with reasons, constraint-based study-plan scheduler, revision packs |
| `cases.py` | EDU015, 016 | case studies with computed answers and consistency checks, practicals that fill the session |
| `knowledgemap.py` | EDU020 | concept DAG, layers, longest chain, learning paths, DOT export, validated model proposals |
| `outcomes.py` | EDU004, 027, 028 | CBET evidence tracking, outcome-to-assessment mapping, competency gap analysis |
| `resources.py`, `references.py` | EDU022, 030 | explainable resource ranking; APA7/Harvard/MLA9/IEEE/Chicago formatting, parsing, bibliography checks, optional DOI lookup |
| `teaching.py`, `export.py` | EDU023-026 | lesson outlines with platform-allocated timing, data-driven lesson plans, materials, DOCX/PPTX/HTML/MD writers, trainer assistant |
| `analytics.py` | EDU021, 031 | engagement/performance/risk analytics with explainable factors, cohort views with k-anonymity |
| `feedback.py` | EDU032 | rubric feedback with verified quotes, similarity indicators |
| `language.py`, `accessibility.py` | EDU033, 034 | glossary-locked translation, dyslexia/screen-reader/SSML/chunked adaptations, alt text |
| `summarize.py`, `qa.py` | EDU035, 029 | extractive + map-reduce summaries with faithfulness checks; grounded Q&A with confidence |

## Using it
```bash
python -m silas.cli migrate                       # applies migration 6 (edu_*)
python -m silas.services.runner serve --service edu --port 8814   # (or all services: serve --service all)
# import a curriculum, link documents, enrol learners (staff):
curl -X POST $API/edu/curriculum/import -d @curriculum.json
```
`tests/edu_base.py` contains a complete example curriculum (`CURRICULUM`).

## Testing
`python -m unittest tests.test_edu_core tests.test_edu_learning tests.test_edu_teaching tests.test_edu_support -v`
The model is replaced by `tests/fixtures/edu_stub.py`, a deterministic test double (not AI) that returns schema-valid JSON derived from the prompt, so prompts, validators, repair loops and verification logic run for real.
**Before staging:** run the same flows against the real Hugging Face model and benchmark it (`POST /models/<id>/benchmark`), especially tutoring, MCQ quality, and Kiswahili translation. See `register/BLACK_REGISTER.md`.

## Configuration (per tenant, `PUT /admin/config`)
`edu.integrity.enabled`, `edu.integrity.similarity_threshold` (0.55), `edu.competency.min_evidence_types` (2), `edu.analytics.min_group` (5), `edu.qa.allow_general` (true),
`edu.items.require_second_reviewer` (false), `edu.references.online_verify` (false), `edu.references.crossref_base`.
Feature flags: `edu.curriculum`, `edu.tutor`, `edu.explain`, `edu.questions`, `edu.planning`, `edu.teaching`, `edu.analytics`, `edu.language`, `edu.accessibility`, `edu.references`, `edu.summarize`, `edu.qa`, `edu.competency`.

## Known limits (honest)
* No UI (UX module). No audio synthesis (SSML is produced for a TTS engine). Alt text needs a vision model. Live DOI lookup needs internet.
* Data enters EDU from SILAS itself: the LMS/portal synchronisation of courses, enrolments and grades belongs to the INTG module (batch 7); until then use `/edu/curriculum/import` and `/edu/courses/<id>/enrolments`.
* Learner-model parameters (BKT slip/guess/transit, SM-2) are textbook defaults; calibrate them on real cohort data.
