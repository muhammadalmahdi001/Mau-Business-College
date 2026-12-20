# INS - institutional intelligence (batch 6)

The `ins` microservice (`/api/v1/ins/...`, 25 features INS001-INS025) answers questions about the college and runs its routine processes. Everything it says with a number, a date, a deadline or a
rule comes from **approved institutional records** (set up by the registrar) or **approved knowledge-base documents** - never from model memory.

## How an answer is made
1. **Safety** - crisis wording gets a human referral (never stored as text); requests for another person's records are refused; personal identifiers are removed before the question is logged.
2. **FAQ** - a close match to a published, current FAQ answers at once (and counts as deflection).
3. **Routing** - rule-based, explainable: weighted phrases per domain plus entities (course codes, programmes, money, dates, grades, terms). `POST /ins/route` (staff) shows the evidence.
4. **Structured answers** - the domain service answers from records (calendar, programmes, fees, exams ...).
5. **Documents** - policy and handbook questions, and anything records could not answer, come from approved documents with clause, version and warnings (expiring, superseded, conflicting).
6. **Composition** - assembled only from those findings. An optional model re-wording (`rephrase=true`) is rejected if it adds any number, date, amount or contact not in the findings.
7. **Abstention** - if nothing reliable exists the assistant says so and names the office, with contact details from the office records.

## Institutional records (the data behind the assistants)
Kinds: `calendar_event programme course admission_requirement registration_rule exam_rule exam_slot assessment_scheme grading_scale fee_item fee_policy office service playbook library_resource library_rule
ict_article ict_tree ict_incident qa_standard qa_evidence doc_template glossary process`. `GET /ins/record-kinds` lists each with an example.

Lifecycle: `draft -> pending -> approved (live) -> retired`. Editing a live record creates a new draft version; the old one stays live until the new one is approved. The author cannot approve
(unless an administrator and `ins.allow_self_approval`). Effective dates, version history, diff and rollback are built in.

**Loading data in bulk:** `GET /ins/import/template/<kind>` gives a CSV header and example row; `POST /ins/import/<kind>/plan` validates every row and shows create / update (with the changed fields) /
unchanged / error before anything is written; `POST /ins/import/<kind>/apply` writes drafts (or submits them). Imported data is never live until approved.
**Go-live check:** `GET /ins/readiness` lists blockers, warnings and a score across all features (missing calendar, fee items for unknown programmes, no emergency contacts ...).

## Permissions
`ins.use` everyone - `ins.trainer` trainers and above - `ins.manage` staff, registrar, admin (maintain records, FAQs, announcements, decision briefs) - `ins.approve` registrar, admin - `ins.desk` staff and above (work
the service desk) - `ins.analytics` staff and above - `ins.admin` admin.

## Configuration (config keys, per tenant)
`ins.emergency_contacts` (list of `{name, phone}`; **required before launch**), `ins.sla_hours`, `ins.max_open_requests_per_user`, `ins.auto_close_resolved_days`, `ins.min_group_size`,
`ins.faq_match_threshold`, `ins.question_retention_days`, `ins.decision_requires_second_person`, `ins.max_open_cases_per_process`, `ins.moderation_percent`, `ins.moderation_minimum`, `ins.allow_self_approval`.

## Portal integration (see also PORTAL_INTEGRATION.md)
INS reads **no student record** in this batch. A student can save a small declared profile (`/ins/profile`: programme, student type, completed units) and supply their own figures to the calculators.
When the portal integration (INTG module) arrives, the live record replaces the declared profile in `registration`, `fees` and `library` only; the rules, calculators and approvals do not change.
Background jobs (`ins.maintenance` every 10 minutes, `ins.nightly`) run through the existing job scheduler.

## Hugging Face models
INS needs **no model** to function. The only model use is the optional re-wording of verified findings (`rephrase=true`), which uses whatever chat model is registered (docs/HUGGINGFACE.md) and is
validated against the findings. Retrieval over documents uses the knowledge base's embeddings when available and falls back to keyword search when not.

## Privacy
Questions are stored scrubbed; crisis questions are never stored as text; analytics hide groups smaller than `ins.min_group_size`; confidential requests are visible only to the assignee, registrars and
administrators. Everything INS holds about a person is in `GET /me/data` (summary), `GET /me/data/export` (ZIP) and `POST /me/data/erase` (see docs/PRIVACY.md).
