# RES — Research intelligence (batch 3, 30 features, `res` microservice)

> **SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL.** Research projects belong to portal users, collaborators are portal users with roles (owner/editor/commenter/viewer),
> and every source, claim and statistic is traceable to text the user supplied. **Language-model steps use Hugging Face models downloaded once and run offline** (`models.manifest.json →
> doc_res_recommended`); each model output is validated against the project's own sources (cite keys must exist, quotes must be verbatim, numbers must come from the evidence, otherwise it is
> repaired or rejected). Statistics, citations, scheduling, version control, integrity screening and archiving are deterministic.

Service: `python -m silas.services.runner serve --service res --port 8816` (compose: `res`). Routes: `/api/v1/res/...` (148 routes, `silas/api/routes_res.py`). Tables: migration 8 (`res_*`, 25 tables).
Depends on `doc` (working documents, conversion) and `knowledge` (institutional sources) in-process, the same composition pattern as EDU→KNO.

| Code | Feature | File | Notes |
|---|---|---|---|
| RES001 | AI Research Assistant | `assistant.py` | answers only from project material with verified quotes; state-based coach (`/assistant/plan`); actions limited to real operations |
| RES002 | Topic discovery | `topics.py` | clusters project/doc/KB material; honest seed-bank fallback on small corpora |
| RES003 | Research questions | `topics.py` | templates + model; every question evaluated (form, variables, vague terms, FINER-style scores, objective) |
| RES004 | Proposal assistance | `proposal.py` | grounded section drafting; objectives↔questions↔methods alignment; budget; work plan; assembly; readiness check |
| RES005 | Literature analysis | `literature.py` | per-source profiles (aim, design, n, setting, limitations) as located sentences; themes; trends |
| RES006 | Literature review | `literature.py` | thematic/chronological/methodological outlines; matrix; grounded drafts (no foreign cite keys, invented numbers or >15 copied words) |
| RES007 | Source discovery | `sources.py` | internal + Crossref/OpenAlex (config-gated); sanitised queries; dedupe; ranking; honest provider errors |
| RES008 | Source classification | `sources.py` | type, discipline, level, study design with verbatim evidence, peer-review likelihood |
| RES009 | Reliability assessment | `sources.py` | CRAAP indicators with explicit confidence; retraction and publisher watch-lists (tenant-managed) |
| RES010 | Evidence extraction | `evidence.py` | verified spans; metric/value/unit; polarity; design-based strength |
| RES011 | Comparison engine | `evidence.py` | aligned table, numeric comparison per metric, similarity matrix, stance |
| RES012 | Gap identification | `evidence.py` | theme×design/context coverage, staleness, explicit future-research statements |
| RES013 | Methodology assistance | `method.py` | design recommender (rules shown), sample size (Cochran, Yamane, KM, power), Cronbach α, CVI, Kenyan ethics checklist |
| RES014 | Data interpretation | `stats.py` | t, Mann-Whitney, ANOVA, χ², Pearson/Spearman, regression, descriptives in pure Python, **cross-validated against SciPy** |
| RES015 | Report generation | `report.py` | IMRaD from project material; scaffolds marked; never invents |
| RES016–018 | Citations / bibliography / consistency | `citations.py` | APA7, Harvard, MLA9, IEEE, Chicago, Vancouver; BibTeX/RIS/CSL; year suffixes; manuscript reference checker |
| RES019 | Document analysis | `analysis.py` | IMRaD, abstract-vs-body numbers, stats reporting, figure/table references |
| RES020 | Argument evaluation | `analysis.py` | claims/premises/evidence/counters; fallacy cues with exact words |
| RES021 | Fact checking | `analysis.py` | supported / contradicted / disputed / unverifiable against project+documents+KB |
| RES022 | Contradictions | `evidence.py` | numeric and direction, with explanations (setting, time, design) |
| RES023 | Timeline | `timeline.py` | CPM with Kenyan calendar, slack, critical path, what-if, baselines, Gantt, ICS, reminders |
| RES024 | Workspace | `workspace.py` | projects, sources (BibTeX/RIS/CSL/DOC/KNO), notes with wiki-links, search, dashboard |
| RES025 | Export | `report.py` | reproducible zip with manifest and SHA-256 checksums |
| RES026 | Collaboration | `workspace.py` | roles, comments/mentions/notifications, reviews, optimistic locking |
| RES027 | Version control | `vcs.py` | commits, branches, three-way merge, conflicts, tags, revert, blame |
| RES028 | Quality assessment | `appraisal.py` | design-specific checklists with quotes, overrides, GRADE-style certainty, PRISMA check |
| RES029 | Integrity | `integrity.py` | similarity (quote/cite aware), statcheck, GRIM, Benford/terminal-digit screens, reference checks, AI declaration |
| RES030 | Knowledge archive | `archive.py` | hashed snapshots, retention + legal hold, search, restore, publish to college/KNO |

**Permissions:** `res.use` (all roles), `res.admin` (admin, registrar), `res.archive.publish` (trainer, staff, registrar, admin). **Config:** `res.external_search` (default `false`), `res.providers`, `res.crossref_url`, `res.openalex_url`.
