# DOC — Document intelligence (batch 3, 25 features, `doc` microservice)

> **SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL.** Documents belong to portal users (SSO identity), are shared with portal roles, and every operation is permission-checked,
> audited and written to a tamper-evident processing history. **Generation uses Hugging Face models that are downloaded once and run offline** through `ModelService` (see `docs/HUGGINGFACE.md` and
> `models.manifest.json → doc_res_recommended`); everything else in DOC is deterministic and needs no model.

Service: `python -m silas.services.runner serve --service doc --port 8815` (compose: `doc`). Routes: `/api/v1/doc/...` (82 routes, `silas/api/routes_doc.py`). Tables: migration 7 (`doc_*`, 14 tables).
Run `python -m silas.cli migrate` **before** starting several services on a new database.

| Code | Feature | Module file | Notes |
|---|---|---|---|
| DOC001 | Universal Document Reader | `store.py` | DOCX/XLSX/PPTX/PDF/HTML/MD/TXT/CSV/JSON (+images via OCR); active-content scan (macros, JS, remote templates) blocks high-risk files; content-addressed storage; versions with snapshots; paginated/page/section reads |
| DOC002 | Summarization | `generate.py` | extractive (TextRank, quotes the source) or abstractive (map-reduce for long documents); unsupported numbers/names trigger one repair round; cached by text hash |
| DOC003 | Question answering | `generate.py` | BM25 over section-aware chunks; answer must cite passages with verbatim quotes; refuses when nothing relevant |
| DOC004 | Comparison | `generate.py` | paragraph alignment, figure/date changes, section diff, version-to-version; optional narration checked for invented figures |
| DOC005 | Translation | `generate.py` | numbers, dates, amounts, e-mails, IDs protected with placeholders and verified after translation |
| DOC006 | Rewriting | `generate.py` | 8 modes; word diff, figure/name preservation report, readability before/after |
| DOC007 | Classification | `classify.py` | sensitivity (IDs, KRA PINs, grades, salaries, medical…) can only *raise* classification; learned Naive Bayes (leave-one-out accuracy); optional zero-shot with verbatim evidence |
| DOC008 | Information extraction | `extract.py` | 8 built-in templates (invoice, receipt, fee structure, CV, contract, memo, LPO, timetable) + tenant templates; normalised values with evidence offsets; line-item tables |
| DOC009 | Table extraction | `tables.py` | pipe and whitespace-aligned tables, captions, types, totals verification, CSV/JSON/**real .xlsx** export |
| DOC010 | Structure recognition | `structure.py` | headings, outline/TOC, numbering gaps, lists, captions, running headers/footers, clause tree |
| DOC011 | Entity extraction | `entities.py` | people, organisations (gazetteer + acronyms), 47 counties/towns, KRA PIN, phones, money, dates, course codes; cross-document search; co-occurrence |
| DOC012 | Quality analysis | `checks.py` | readability, passive, repeated words, misspellings, internal typos, UK/US mix, placeholders, duplicate paragraphs, score |
| DOC013 | Consistency checking | `checks.py` | table totals, arithmetic, weekday/date errors, conflicting amounts, terminology, name variants, broken cross-references, acronyms |
| DOC014 | Completeness checking | `checks.py` | 9 built-in checklists + custom; placeholders, thin sections, empty tables, signature lines |
| DOC015 | Metadata analysis | `metadata.py` | Office/PDF properties, comments, tracked changes, hidden sheets/slides/text, anomalies, privacy flags |
| DOC016 | Conversion integration | `convert.py` | md/html/txt/docx/pdf/pptx/xlsx/csv/json; LibreOffice/Pandoc external engines when installed |
| DOC017 | Search | `search.py` | BM25, phrases, `+/-`, `type: class: lang: in: owner: before: after:`; snippets with offsets; facets; optional semantic re-rank |
| DOC018 | Collections | `search.py` | sharing through collections applies only to the owner's own, non-restricted documents |
| DOC019 | Annotation | `annotate.py` | anchored comments/questions/tasks/issues, threads; **re-anchoring across versions** (exact/fuzzy/orphaned) |
| DOC020 | Highlighting | `annotate.py` | manual + 7 automatic strategies; private to author; safe HTML/Markdown rendering |
| DOC021 | Document chat | `chat.py` | persistent chat, follow-up rewriting, access re-checked each turn |
| DOC022 | Multi-document reasoning | `chat.py` | conflicting amounts across documents, timeline, attribute matrix, synthesis |
| DOC023 | Knowledge linking | `links.py` | related documents (TF-IDF + shared entities), KNO matches, explicit links, graph, publish to KNO through its approval workflow |
| DOC024 | Access control | `acl.py` | owner/user/role/tenant/collection grants; restricted ⇒ users only; confidential ⇒ no tenant-wide; admins see metadata, not content |
| DOC025 | Processing history | `history.py` | hash-chained, verifiable, per-document log with model and token usage |

**Permissions:** `doc.use` (all roles), `doc.admin` (admin). **Optional packages:** `python-docx`, `openpyxl`, `python-pptx`, `pypdf`, `reportlab`, `pytesseract`.
**Honest limits** are listed per feature in `register/FEATURE_REGISTER.md` (e.g. rule-based NLP accuracy on real MAU documents is unmeasured; YELLOW features need real-model verification).
