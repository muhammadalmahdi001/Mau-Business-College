# SILAS REST API (v1)

Base path `/api/v1`. All routes except those marked *public* require `Authorization: Bearer <token>` (obtain via `POST /auth/portal` with a MAU portal SSO assertion) or the `X-MAU-Portal-Assertion` header. Responses: `{"data": ..., "meta": {request_id, elapsed_ms}}`; errors: `{"error": {code, message, detail, request_id}}`. Streaming endpoints use Server-Sent Events. Each service can run standalone; the gateway routes by path prefix.

## platform service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| GET | `/health/live` | **public** | - | - |  |
| GET | `/health/ready` | **public** | - | - |  |
| POST | `/auth/portal` | **public** | - | - |  |
| GET | `/me` | bearer | - | - | Current user, role, permissions and feature flags |
| GET | `/me/data` | bearer | - | - | What SILAS holds about you, by area, with retention |
| GET | `/me/data/export` | bearer | - | - | Download everything SILAS holds about you as one ZIP (JSON files, manifest with checksums, README) |
| POST | `/me/data/erase/plan` | bearer | - | - | Show exactly what erasing your data would delete, anonymise or keep (changes nothing) |
| POST | `/me/data/erase` | bearer | - | - | Erase your data after typing the confirmation phrase |
| PUT | `/me/preferences` | bearer | - | - |  |
| GET | `/features` | bearer | - | - |  |
| PUT | `/admin/features/<name>` | bearer | platform.admin | SIL019 |  |
| GET | `/admin/config` | bearer | platform.admin | SIL003 |  |
| PUT | `/admin/config/<key>` | bearer | platform.admin | SIL003, SIL018 |  |
| GET | `/admin/config/<key>/history` | bearer | platform.admin | SIL018 |  |
| POST | `/admin/config/<key>/rollback` | bearer | platform.admin | SIL018 |  |
| GET | `/admin/audit` | bearer | audit.read | SIL025 |  |
| GET | `/admin/audit/verify` | bearer | audit.read | SIL025 |  |
| GET | `/admin/events` | bearer | platform.read | SIL014 |  |
| GET | `/admin/jobs` | bearer | platform.read | SIL013, SIL015 |  |
| GET | `/admin/jobs/<job_id>` | bearer | platform.read | SIL013 |  |
| GET | `/admin/scheduler` | bearer | platform.read | SIL016 |  |
| PUT | `/admin/scheduler/<name>` | bearer | platform.admin | SIL016 |  |
| GET | `/admin/services` | bearer | platform.read | SIL004, SIL005 |  |
| GET | `/admin/dependencies` | bearer | platform.read | SIL012 |  |
| GET | `/admin/health` | bearer | platform.read | SIL006 |  |
| GET | `/admin/diagnostics` | bearer | platform.admin | SIL021 |  |
| GET | `/admin/lifecycle` | bearer | platform.read | SIL002, SIL023 |  |
| POST | `/admin/lifecycle/recover` | bearer | platform.admin | SIL023 |  |
| GET | `/admin/usage` | bearer | platform.read | SIL020 |  |
| GET | `/admin/maintenance` | bearer | - | SIL024 |  |
| PUT | `/admin/maintenance` | bearer | platform.admin | SIL024 |  |
| DELETE | `/admin/maintenance` | bearer | platform.admin | SIL024 |  |
| GET | `/admin/exceptions` | bearer | platform.read | SIL022 |  |
| PATCH | `/admin/exceptions/<fingerprint>` | bearer | platform.admin | SIL022 |  |
| GET | `/admin/tenants` | bearer | platform.admin | SIL011 |  |
| GET | `/admin/users` | bearer | platform.read | SIL011 |  |
| POST | `/sessions` | bearer | - | SIL009 |  |
| GET | `/sessions` | bearer | - | SIL009 |  |
| DELETE | `/sessions/<sid>` | bearer | - | SIL009 |  |
| GET | `/admin/routes` | bearer | platform.read | - |  |

## models service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| POST | `/models/chat` | bearer | models.use | MOD001, MOD014, MOD015, MOD016 |  |
| POST | `/models/embed` | bearer | models.use | KNO014, MOD001 |  |
| GET | `/models/available` | bearer | models.use | MOD017 |  |
| GET | `/models` | bearer | models.admin | MOD009, MOD013 |  |
| GET | `/models/capabilities` | bearer | models.use | MOD013 |  |
| POST | `/models` | bearer | models.admin | MOD009, MOD011 |  |
| PATCH | `/models/<mid>` | bearer | models.admin | MOD011 |  |
| POST | `/models/<mid>/enable` | bearer | models.admin | MOD009 |  |
| POST | `/models/<mid>/disable` | bearer | models.admin | MOD009 |  |
| POST | `/models/<mid>/versions` | bearer | models.admin | MOD012 |  |
| POST | `/models/rollback` | bearer | models.admin | MOD012 |  |
| GET | `/models/providers` | bearer | models.admin | MOD009, MOD011 |  |
| POST | `/models/providers` | bearer | models.admin | MOD009, MOD028, MOD029 |  |
| PATCH | `/models/providers/<pid>` | bearer | models.admin | MOD011, MOD026 |  |
| POST | `/models/providers/<pid>/discover` | bearer | models.admin | MOD010 |  |
| GET | `/models/providers/<pid>/health` | bearer | models.admin | MOD017 |  |
| POST | `/models/providers/<pid>/keys` | bearer | models.admin | MOD028, MOD029 |  |
| GET | `/models/keys` | bearer | models.admin | MOD028, MOD029 |  |
| DELETE | `/models/providers/<pid>/keys` | bearer | models.admin | MOD028 |  |
| POST | `/models/compare` | bearer | models.use | MOD030 |  |
| POST | `/models/<mid>/benchmark` | bearer | models.admin | MOD018 |  |
| POST | `/models/<mid>/integration-test` | bearer | models.admin | MOD035 |  |
| GET | `/models/<mid>/stats` | bearer | models.admin | MOD019, MOD021 |  |
| GET | `/models/cost` | bearer | platform.read | MOD020 |  |
| GET | `/models/huggingface/cache` | bearer | models.admin | MOD007 |  |
| POST | `/models/huggingface/download` | bearer | models.admin | MOD007 |  |
| POST | `/models/huggingface/bootstrap` | bearer | models.admin | MOD007, MOD009 |  |

## chat service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| POST | `/chat/messages` | bearer | chat.use | INT001, INT002, INT003, INT017, INT019, INT020, INT027, INT029, INT030 |  |
| POST | `/chat/stream` | bearer | chat.use | INT016 |  |
| POST | `/chat/analyze` | bearer | chat.use | INT021, INT022, INT023, INT024, INT026 |  |
| POST | `/chat/structured` | bearer | chat.use | INT028 |  |
| POST | `/chat/translate` | bearer | chat.use | INT027 |  |
| GET | `/chat/personas` | bearer | chat.use | INT001 |  |
| GET | `/chat/conversations` | bearer | chat.use | INT011, INT015 |  |
| POST | `/chat/conversations` | bearer | chat.use | INT015 |  |
| GET | `/chat/conversations/<cid>` | bearer | chat.use | INT011, INT009 |  |
| PATCH | `/chat/conversations/<cid>` | bearer | chat.use | INT011 |  |
| DELETE | `/chat/conversations/<cid>` | bearer | chat.use | INT011 |  |
| POST | `/chat/conversations/<cid>/regenerate` | bearer | chat.use | INT017 |  |
| POST | `/chat/conversations/<cid>/branch` | bearer | chat.use | INT010 |  |
| GET | `/chat/conversations/<cid>/branches` | bearer | chat.use | INT010 |  |
| GET | `/chat/search` | bearer | chat.use | INT012, INT009 |  |
| GET | `/chat/conversations/<cid>/export` | bearer | chat.use | INT013 |  |
| POST | `/chat/conversations/<cid>/shares` | bearer | chat.use | INT014 |  |
| GET | `/chat/conversations/<cid>/shares` | bearer | chat.use | INT014 |  |
| DELETE | `/chat/conversations/<cid>/shares/<gid>` | bearer | chat.use | INT014 |  |
| POST | `/chat/messages/<mid>/feedback` | bearer | chat.use | INT018 |  |
| GET | `/chat/feedback/summary` | bearer | chat.moderate | INT018 |  |
| GET | `/chat/memory` | bearer | chat.use | INT006, INT007 |  |
| PUT | `/chat/memory` | bearer | chat.use | INT006, INT007 |  |
| DELETE | `/chat/memory/<mid>` | bearer | chat.use | INT006 |  |
| DELETE | `/chat/memory` | bearer | chat.use | INT006 |  |
| GET | `/chat/memory/export` | bearer | chat.use | INT006 |  |
| GET | `/chat/sessions/<sid>/memory` | bearer | chat.use | INT005 |  |
| PUT | `/chat/sessions/<sid>/memory` | bearer | chat.use | INT005 |  |
| POST | `/chat/conversations/<cid>/summarize` | bearer | chat.use | INT008 |  |

## knowledge service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| GET | `/knowledge/sources` | bearer | knowledge.read | KNO001, KNO002 |  |
| POST | `/knowledge/sources` | bearer | knowledge.write | KNO002, KNO026 |  |
| PUT | `/knowledge/sources/<sid>/status` | bearer | knowledge.admin | KNO002 |  |
| GET | `/knowledge/documents` | bearer | knowledge.read | KNO003 |  |
| POST | `/knowledge/documents` | bearer | knowledge.write | KNO003, KNO004, KNO005, KNO006, KNO007, KNO008, KNO009, KNO010, KNO011, KNO012, KNO013, KNO014, KNO028, KNO033 |  |
| GET | `/knowledge/documents/<did>` | bearer | knowledge.read | KNO003 |  |
| GET | `/knowledge/documents/<did>/text` | bearer | knowledge.read | KNO003 |  |
| DELETE | `/knowledge/documents/<did>` | bearer | knowledge.admin | KNO003 |  |
| GET | `/knowledge/documents/<did>/versions` | bearer | knowledge.read | KNO023 |  |
| GET | `/knowledge/documents/<did>/diff` | bearer | knowledge.read | KNO023 |  |
| POST | `/knowledge/documents/<did>/rollback` | bearer | knowledge.write | KNO023 |  |
| POST | `/knowledge/documents/<did>/approval` | bearer | knowledge.write | KNO025 |  |
| GET | `/knowledge/approvals` | bearer | knowledge.approve | KNO025 |  |
| POST | `/knowledge/approvals/<rid>` | bearer | knowledge.approve | KNO025 |  |
| PUT | `/knowledge/documents/<did>/expiry` | bearer | knowledge.write | KNO024 |  |
| POST | `/knowledge/search` | bearer | knowledge.read | KNO016, KNO017, KNO018, KNO019 |  |
| POST | `/knowledge/ask` | bearer | knowledge.read | KNO020, KNO021, KNO022 |  |
| POST | `/knowledge/citations/verify` | bearer | knowledge.read | KNO022 |  |
| GET | `/knowledge/messages/<mid>/citations` | bearer | knowledge.read | KNO021 |  |
| POST | `/knowledge/evaluate` | bearer | knowledge.admin | KNO020 |  |
| POST | `/knowledge/conflicts/detect` | bearer | knowledge.write | KNO027 |  |
| GET | `/knowledge/conflicts` | bearer | knowledge.write | KNO027 |  |
| POST | `/knowledge/conflicts/<cid>/resolve` | bearer | knowledge.approve | KNO027 |  |
| GET | `/knowledge/duplicates` | bearer | knowledge.write | KNO028 |  |
| GET | `/knowledge/gaps` | bearer | knowledge.write | KNO029 |  |
| PUT | `/knowledge/gaps/<gid>` | bearer | knowledge.write | KNO029 |  |
| POST | `/knowledge/reindex` | bearer | knowledge.admin | KNO030 |  |
| GET | `/knowledge/stale` | bearer | knowledge.write | KNO031, KNO024 |  |
| GET | `/knowledge/analytics` | bearer | knowledge.write | KNO032 |  |
| POST | `/knowledge/backups` | bearer | knowledge.admin | KNO034 |  |
| GET | `/knowledge/backups` | bearer | knowledge.admin | KNO034 |  |
| POST | `/knowledge/backups/<bid>/restore` | bearer | knowledge.admin | KNO035 |  |
| GET | `/knowledge/vector-store` | bearer | knowledge.admin | KNO015 |  |
| GET | `/knowledge/capabilities` | bearer | knowledge.read | KNO004 |  |

## edu service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| GET | `/edu/courses` | bearer | edu.use | EDU003 |  |
| POST | `/edu/courses` | bearer | edu.teach | EDU003 |  |
| POST | `/edu/curriculum/import` | bearer | edu.teach | EDU003, EDU020 |  |
| GET | `/edu/courses/<cid>` | bearer | edu.use | EDU003 |  |
| PUT | `/edu/courses/<cid>/documents` | bearer | edu.teach | EDU003 |  |
| POST | `/edu/courses/<cid>/enrolments` | bearer | edu.teach | EDU003 |  |
| GET | `/edu/courses/<cid>/members` | bearer | edu.teach | EDU003 |  |
| GET | `/edu/courses/<cid>/context` | bearer | edu.use | EDU003 |  |
| POST | `/edu/objectives/recognize` | bearer | edu.use | EDU005 |  |
| POST | `/edu/objectives/check` | bearer | edu.use | EDU005 |  |
| GET | `/edu/subjects` | bearer | edu.use | EDU002 |  |
| POST | `/edu/tutor/sessions` | bearer | edu.use | EDU001, EDU002, EDU003 |  |
| GET | `/edu/tutor/sessions` | bearer | edu.use | EDU001 |  |
| GET | `/edu/tutor/sessions/<sid>` | bearer | edu.use | EDU001 |  |
| POST | `/edu/tutor/sessions/<sid>/messages` | bearer | edu.use | EDU001, EDU002, EDU006, EDU007, EDU008, EDU017 |  |
| POST | `/edu/tutor/sessions/<sid>/end` | bearer | edu.use | EDU001 |  |
| POST | `/edu/explain` | bearer | edu.use | EDU006 |  |
| PUT | `/edu/me/preferences` | bearer | edu.use | EDU006 |  |
| POST | `/edu/explain/steps` | bearer | edu.use | EDU007, EDU002 |  |
| POST | `/edu/simplify` | bearer | edu.use | EDU018 |  |
| POST | `/edu/terms` | bearer | edu.use | EDU019 |  |
| GET | `/edu/glossary` | bearer | edu.use | EDU019 |  |
| POST | `/edu/glossary` | bearer | edu.teach | EDU019 |  |
| POST | `/edu/courses/<cid>/items/generate` | bearer | edu.use | EDU012, EDU013, EDU014 |  |
| POST | `/edu/courses/<cid>/items` | bearer | edu.teach | EDU013, EDU014 |  |
| GET | `/edu/courses/<cid>/items` | bearer | edu.use | EDU012 |  |
| PUT | `/edu/items/<iid>/status` | bearer | edu.teach | EDU012 |  |
| GET | `/edu/courses/<cid>/practice` | bearer | edu.use | EDU012, EDU009 |  |
| POST | `/edu/items/<iid>/answer` | bearer | edu.use | EDU012, EDU017, EDU008 |  |
| POST | `/edu/explain-answer` | bearer | edu.use | EDU017 |  |
| GET | `/edu/courses/<cid>/items/analysis` | bearer | edu.teach | EDU013 |  |
| POST | `/edu/courses/<cid>/cases` | bearer | edu.use | EDU015 |  |
| POST | `/edu/courses/<cid>/practicals` | bearer | edu.use | EDU016 |  |
| POST | `/edu/courses/<cid>/evidence` | bearer | edu.use | EDU008, EDU009 |  |
| GET | `/edu/courses/<cid>/mastery` | bearer | edu.use | EDU008, EDU021 |  |
| GET | `/edu/courses/<cid>/difficulties` | bearer | edu.use | EDU008 |  |
| GET | `/edu/courses/<cid>/recommendations` | bearer | edu.use | EDU009 |  |
| POST | `/edu/courses/<cid>/plans` | bearer | edu.use | EDU010 |  |
| GET | `/edu/plans` | bearer | edu.use | EDU010 |  |
| GET | `/edu/plans/<pid>` | bearer | edu.use | EDU010 |  |
| POST | `/edu/plans/<pid>/sessions/<sid>` | bearer | edu.use | EDU010 |  |
| POST | `/edu/plans/<pid>/replan` | bearer | edu.use | EDU010 |  |
| POST | `/edu/courses/<cid>/revision` | bearer | edu.use | EDU011 |  |
| GET | `/edu/courses/<cid>/progress` | bearer | edu.use | EDU021 |  |
| GET | `/edu/courses/<cid>/map` | bearer | edu.use | EDU020 |  |
| GET | `/edu/courses/<cid>/map/dot` | bearer | edu.use | EDU020 |  |
| GET | `/edu/courses/<cid>/path` | bearer | edu.use | EDU020, EDU009 |  |
| POST | `/edu/courses/<cid>/concepts` | bearer | edu.teach | EDU020 |  |
| POST | `/edu/courses/<cid>/concepts/edges` | bearer | edu.teach | EDU020 |  |
| POST | `/edu/courses/<cid>/map/propose` | bearer | edu.teach | EDU020 |  |
| GET | `/edu/courses/<cid>/map/validate` | bearer | edu.teach | EDU020 |  |
| POST | `/edu/courses/<cid>/outcomes/map` | bearer | edu.teach | EDU027 |  |
| POST | `/edu/courses/<cid>/competency/evidence` | bearer | edu.teach | EDU004 |  |
| GET | `/edu/courses/<cid>/competency/status` | bearer | edu.use | EDU004 |  |
| GET | `/edu/courses/<cid>/competency/<comp>/guidance` | bearer | edu.use | EDU004 |  |
| GET | `/edu/courses/<cid>/competency/gaps` | bearer | edu.use | EDU028 |  |
| GET | `/edu/courses/<cid>/competency/cohort` | bearer | edu.teach | EDU028 |  |
| POST | `/edu/resources` | bearer | edu.teach | EDU022 |  |
| POST | `/edu/resources/<rid>/rate` | bearer | edu.use | EDU022 |  |
| POST | `/edu/resources/recommend` | bearer | edu.use | EDU022 |  |
| POST | `/edu/references/format` | bearer | edu.use | EDU030 |  |
| POST | `/edu/references/parse` | bearer | edu.use | EDU030 |  |
| POST | `/edu/references/check` | bearer | edu.use | EDU030 |  |
| POST | `/edu/references/cite` | bearer | edu.use | EDU030 |  |
| POST | `/edu/references/library` | bearer | edu.use | EDU030 |  |
| GET | `/edu/references/library` | bearer | edu.use | EDU030 |  |
| DELETE | `/edu/references/library/<rid>` | bearer | edu.use | EDU030 |  |
| GET | `/edu/references/library/export` | bearer | edu.use | EDU030 |  |
| GET | `/edu/references/doi` | bearer | edu.use | EDU030 |  |
| POST | `/edu/courses/<cid>/lessons/outline` | bearer | edu.teach | EDU025 |  |
| POST | `/edu/courses/<cid>/lessons/plan` | bearer | edu.teach | EDU024 |  |
| POST | `/edu/courses/<cid>/materials` | bearer | edu.teach | EDU026 |  |
| POST | `/edu/courses/<cid>/assistant` | bearer | edu.teach | EDU023 |  |
| GET | `/edu/artifacts` | bearer | edu.use | EDU011, EDU015, EDU016, EDU024, EDU025, EDU026 |  |
| GET | `/edu/artifacts/<aid>` | bearer | edu.use | EDU026 |  |
| GET | `/edu/artifacts/<aid>/versions` | bearer | edu.use | EDU026 |  |
| PUT | `/edu/artifacts/<aid>` | bearer | edu.use | EDU026 |  |
| POST | `/edu/artifacts/<aid>/publish` | bearer | edu.teach | EDU026 |  |
| GET | `/edu/artifacts/<aid>/export` | bearer | edu.use | EDU026 |  |
| GET | `/edu/courses/<cid>/analytics/me` | bearer | edu.use | EDU031 |  |
| GET | `/edu/courses/<cid>/analytics/cohort` | bearer | edu.analytics | EDU031 |  |
| POST | `/edu/courses/<cid>/integrity/windows` | bearer | edu.teach | EDU029, EDU001 |  |
| GET | `/edu/courses/<cid>/integrity/windows` | bearer | edu.use | EDU029 |  |
| DELETE | `/edu/integrity/windows/<wid>` | bearer | edu.teach | EDU029 |  |
| GET | `/edu/courses/<cid>/integrity/events` | bearer | edu.teach | EDU029 |  |
| POST | `/edu/ask` | bearer | edu.use | EDU029, EDU003 |  |
| POST | `/edu/rubrics` | bearer | edu.teach | EDU032 |  |
| GET | `/edu/rubrics` | bearer | edu.use | EDU032 |  |
| GET | `/edu/rubrics/<rid>` | bearer | edu.use | EDU032 |  |
| POST | `/edu/feedback` | bearer | edu.use | EDU032 |  |
| GET | `/edu/feedback` | bearer | edu.use | EDU032 |  |
| GET | `/edu/feedback/<fid>` | bearer | edu.use | EDU032 |  |
| POST | `/edu/feedback/<fid>/release` | bearer | edu.teach | EDU032 |  |
| POST | `/edu/language/detect` | bearer | edu.use | EDU033 |  |
| POST | `/edu/language/translate` | bearer | edu.use | EDU033 |  |
| POST | `/edu/language/explain` | bearer | edu.use | EDU033, EDU006 |  |
| POST | `/edu/language/glossary` | bearer | edu.teach | EDU033 |  |
| GET | `/edu/language/glossary` | bearer | edu.use | EDU033 |  |
| PUT | `/edu/accessibility/preferences` | bearer | edu.use | EDU034 |  |
| GET | `/edu/accessibility/preferences` | bearer | edu.use | EDU034 |  |
| POST | `/edu/accessibility/adapt` | bearer | edu.use | EDU034 |  |
| POST | `/edu/accessibility/speech` | bearer | edu.use | EDU034 |  |
| POST | `/edu/accessibility/alt-text` | bearer | edu.use | EDU034 |  |
| POST | `/edu/summarize` | bearer | edu.use | EDU035 |  |

## doc service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| POST | `/doc/documents` | bearer | doc.use | DOC001, DOC010 |  |
| POST | `/doc/documents/import-knowledge` | bearer | doc.use | DOC001, DOC023 |  |
| GET | `/doc/documents` | bearer | doc.use | DOC001, DOC024 |  |
| GET | `/doc/documents/<did>` | bearer | doc.use | DOC001 |  |
| GET | `/doc/documents/<did>/read` | bearer | doc.use | DOC001 |  |
| GET | `/doc/documents/<did>/original` | bearer | doc.use | DOC001 |  |
| GET | `/doc/documents/<did>/versions` | bearer | doc.use | DOC001, DOC004 |  |
| DELETE | `/doc/documents/<did>` | bearer | doc.use | DOC001, DOC024 |  |
| GET | `/doc/documents/<did>/structure` | bearer | doc.use | DOC010 |  |
| GET | `/doc/documents/<did>/tables` | bearer | doc.use | DOC009 |  |
| GET | `/doc/documents/<did>/tables/export` | bearer | doc.use | DOC009 |  |
| POST | `/doc/documents/<did>/summary` | bearer | doc.use | DOC002 |  |
| POST | `/doc/documents/<did>/ask` | bearer | doc.use | DOC003 |  |
| POST | `/doc/compare` | bearer | doc.use | DOC004 |  |
| POST | `/doc/documents/<did>/translate` | bearer | doc.use | DOC005 |  |
| POST | `/doc/rewrite` | bearer | doc.use | DOC006 |  |
| POST | `/doc/documents/<did>/classify` | bearer | doc.use | DOC007 |  |
| PUT | `/doc/documents/<did>/label` | bearer | doc.use | DOC007 |  |
| POST | `/doc/classifier/train` | bearer | doc.use | DOC007 |  |
| GET | `/doc/classifier` | bearer | doc.use | DOC007 |  |
| GET | `/doc/templates` | bearer | doc.use | DOC008 |  |
| POST | `/doc/templates` | bearer | doc.use | DOC008 |  |
| POST | `/doc/documents/<did>/extract` | bearer | doc.use | DOC008 |  |
| POST | `/doc/extract/batch` | bearer | doc.use | DOC008 |  |
| POST | `/doc/documents/<did>/entities` | bearer | doc.use | DOC011 |  |
| GET | `/doc/entities` | bearer | doc.use | DOC011, DOC017 |  |
| GET | `/doc/documents/<did>/entities/relations` | bearer | doc.use | DOC011 |  |
| GET | `/doc/documents/<did>/quality` | bearer | doc.use | DOC012 |  |
| GET | `/doc/documents/<did>/consistency` | bearer | doc.use | DOC013 |  |
| GET | `/doc/checklists` | bearer | doc.use | DOC014 |  |
| POST | `/doc/checklists` | bearer | doc.use | DOC014 |  |
| POST | `/doc/documents/<did>/completeness` | bearer | doc.use | DOC014 |  |
| GET | `/doc/documents/<did>/metadata` | bearer | doc.use | DOC015 |  |
| GET | `/doc/convert/engines` | bearer | doc.use | DOC016 |  |
| GET | `/doc/documents/<did>/convert` | bearer | doc.use | DOC016 |  |
| POST | `/doc/convert` | bearer | doc.use | DOC016 |  |
| GET | `/doc/search` | bearer | doc.use | DOC017 |  |
| GET | `/doc/documents/<did>/similar` | bearer | doc.use | DOC017, DOC023 |  |
| GET | `/doc/collections` | bearer | doc.use | DOC018 |  |
| POST | `/doc/collections` | bearer | doc.use | DOC018 |  |
| GET | `/doc/collections/<cid>` | bearer | doc.use | DOC018 |  |
| DELETE | `/doc/collections/<cid>` | bearer | doc.use | DOC018 |  |
| POST | `/doc/collections/<cid>/documents` | bearer | doc.use | DOC018 |  |
| DELETE | `/doc/collections/<cid>/documents/<did>` | bearer | doc.use | DOC018 |  |
| PUT | `/doc/collections/<cid>/members/<uid>` | bearer | doc.use | DOC018, DOC024 |  |
| DELETE | `/doc/collections/<cid>/members/<uid>` | bearer | doc.use | DOC018, DOC024 |  |
| GET | `/doc/collections/<cid>/digest` | bearer | doc.use | DOC018 |  |
| GET | `/doc/documents/<did>/annotations` | bearer | doc.use | DOC019 |  |
| POST | `/doc/documents/<did>/annotations` | bearer | doc.use | DOC019 |  |
| PATCH | `/doc/annotations/<aid>` | bearer | doc.use | DOC019 |  |
| DELETE | `/doc/annotations/<aid>` | bearer | doc.use | DOC019 |  |
| GET | `/doc/documents/<did>/annotations/export` | bearer | doc.use | DOC019 |  |
| GET | `/doc/documents/<did>/highlights` | bearer | doc.use | DOC020 |  |
| POST | `/doc/documents/<did>/highlights` | bearer | doc.use | DOC020 |  |
| POST | `/doc/documents/<did>/highlights/auto` | bearer | doc.use | DOC020 |  |
| GET | `/doc/documents/<did>/highlights/render` | bearer | doc.use | DOC020 |  |
| DELETE | `/doc/highlights/<hid>` | bearer | doc.use | DOC020 |  |
| POST | `/doc/chats` | bearer | doc.use | DOC021 |  |
| GET | `/doc/chats` | bearer | doc.use | DOC021 |  |
| GET | `/doc/chats/<cid>` | bearer | doc.use | DOC021 |  |
| POST | `/doc/chats/<cid>/messages` | bearer | doc.use | DOC021 |  |
| DELETE | `/doc/chats/<cid>` | bearer | doc.use | DOC021 |  |
| GET | `/doc/documents/<did>/suggested-questions` | bearer | doc.use | DOC021 |  |
| POST | `/doc/reason` | bearer | doc.use | DOC022 |  |
| GET | `/doc/documents/<did>/links` | bearer | doc.use | DOC023 |  |
| POST | `/doc/documents/<did>/links` | bearer | doc.use | DOC023 |  |
| DELETE | `/doc/links/<lid>` | bearer | doc.use | DOC023 |  |
| GET | `/doc/documents/<did>/related` | bearer | doc.use | DOC023 |  |
| POST | `/doc/documents/<did>/links/auto` | bearer | doc.use | DOC023 |  |
| GET | `/doc/documents/<did>/knowledge-matches` | bearer | doc.use | DOC023 |  |
| GET | `/doc/documents/<did>/graph` | bearer | doc.use | DOC023 |  |
| POST | `/doc/documents/<did>/publish-knowledge` | bearer | doc.use | DOC023 |  |
| GET | `/doc/documents/<did>/access` | bearer | doc.use | DOC024 |  |
| GET | `/doc/documents/<did>/access/effective` | bearer | doc.use | DOC024 |  |
| POST | `/doc/documents/<did>/share` | bearer | doc.use | DOC024 |  |
| DELETE | `/doc/documents/<did>/share` | bearer | doc.use | DOC024 |  |
| PUT | `/doc/documents/<did>/classification` | bearer | doc.use | DOC024 |  |
| GET | `/doc/admin/overview` | bearer | doc.admin | DOC024 |  |
| GET | `/doc/documents/<did>/history` | bearer | doc.use | DOC025 |  |
| GET | `/doc/documents/<did>/history/verify` | bearer | doc.use | DOC025 |  |
| GET | `/doc/documents/<did>/history/summary` | bearer | doc.use | DOC025 |  |
| GET | `/doc/activity` | bearer | doc.use | DOC025 |  |

## res service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| POST | `/res/projects` | bearer | res.use | RES024 |  |
| GET | `/res/projects` | bearer | res.use | RES024 |  |
| GET | `/res/projects/<pid>` | bearer | res.use | RES024 |  |
| PATCH | `/res/projects/<pid>` | bearer | res.use | RES024 |  |
| GET | `/res/projects/<pid>/overview` | bearer | res.use | RES024 |  |
| GET | `/res/projects/<pid>/activity` | bearer | res.use | RES024, RES026 |  |
| GET | `/res/projects/<pid>/search` | bearer | res.use | RES024 |  |
| POST | `/res/projects/<pid>/sources` | bearer | res.use | RES024 |  |
| POST | `/res/projects/<pid>/sources/import` | bearer | res.use | RES024, RES017 |  |
| POST | `/res/projects/<pid>/sources/from-document` | bearer | res.use | RES024 |  |
| POST | `/res/projects/<pid>/sources/from-knowledge` | bearer | res.use | RES024 |  |
| GET | `/res/projects/<pid>/sources` | bearer | res.use | RES024 |  |
| GET | `/res/projects/<pid>/sources/<sid>` | bearer | res.use | RES024 |  |
| PUT | `/res/projects/<pid>/sources/<sid>/tags` | bearer | res.use | RES024 |  |
| DELETE | `/res/projects/<pid>/sources/<sid>` | bearer | res.use | RES024 |  |
| POST | `/res/projects/<pid>/notes` | bearer | res.use | RES024 |  |
| GET | `/res/projects/<pid>/notes` | bearer | res.use | RES024 |  |
| GET | `/res/projects/<pid>/notes/<nid>` | bearer | res.use | RES024 |  |
| PATCH | `/res/projects/<pid>/notes/<nid>` | bearer | res.use | RES024, RES026 |  |
| DELETE | `/res/projects/<pid>/notes/<nid>` | bearer | res.use | RES024 |  |
| GET | `/res/projects/<pid>/members` | bearer | res.use | RES026 |  |
| PUT | `/res/projects/<pid>/members/<uid>` | bearer | res.use | RES026 |  |
| DELETE | `/res/projects/<pid>/members/<uid>` | bearer | res.use | RES026 |  |
| POST | `/res/projects/<pid>/comments` | bearer | res.use | RES026 |  |
| GET | `/res/projects/<pid>/comments` | bearer | res.use | RES026 |  |
| PATCH | `/res/projects/<pid>/comments/<cid>` | bearer | res.use | RES026 |  |
| POST | `/res/projects/<pid>/reviews` | bearer | res.use | RES026 |  |
| POST | `/res/projects/<pid>/reviews/<rid>` | bearer | res.use | RES026 |  |
| GET | `/res/projects/<pid>/reviews` | bearer | res.use | RES026 |  |
| GET | `/res/notifications` | bearer | res.use | RES026 |  |
| POST | `/res/notifications/read` | bearer | res.use | RES026 |  |
| POST | `/res/projects/<pid>/assistant/ask` | bearer | res.use | RES001 |  |
| GET | `/res/projects/<pid>/assistant/plan` | bearer | res.use | RES001 |  |
| GET | `/res/projects/<pid>/assistant/sessions` | bearer | res.use | RES001 |  |
| GET | `/res/projects/<pid>/assistant/sessions/<sid>` | bearer | res.use | RES001 |  |
| POST | `/res/topics/discover` | bearer | res.use | RES002 |  |
| POST | `/res/questions/evaluate` | bearer | res.use | RES003 |  |
| POST | `/res/questions/generate` | bearer | res.use | RES003 |  |
| GET | `/res/projects/<pid>/questions` | bearer | res.use | RES003 |  |
| POST | `/res/projects/<pid>/questions` | bearer | res.use | RES003 |  |
| PUT | `/res/projects/<pid>/questions/<qid>/status` | bearer | res.use | RES003 |  |
| GET | `/res/proposal/sections` | bearer | res.use | RES004 |  |
| POST | `/res/projects/<pid>/proposal/sections/<sec>/draft` | bearer | res.use | RES004 |  |
| PUT | `/res/projects/<pid>/proposal/sections/<sec>` | bearer | res.use | RES004 |  |
| GET | `/res/projects/<pid>/proposal/sections` | bearer | res.use | RES004 |  |
| POST | `/res/proposal/alignment` | bearer | res.use | RES004 |  |
| POST | `/res/proposal/budget` | bearer | res.use | RES004 |  |
| GET | `/res/projects/<pid>/proposal/workplan` | bearer | res.use | RES004, RES023 |  |
| POST | `/res/projects/<pid>/proposal/assemble` | bearer | res.use | RES004, RES027 |  |
| GET | `/res/projects/<pid>/proposal/check` | bearer | res.use | RES004 |  |
| POST | `/res/projects/<pid>/literature/analyze/<sid>` | bearer | res.use | RES005 |  |
| POST | `/res/projects/<pid>/literature/analyze-all` | bearer | res.use | RES005 |  |
| POST | `/res/projects/<pid>/literature/themes` | bearer | res.use | RES005 |  |
| GET | `/res/projects/<pid>/literature/trends` | bearer | res.use | RES005 |  |
| GET | `/res/projects/<pid>/review/outline` | bearer | res.use | RES006 |  |
| GET | `/res/projects/<pid>/review/matrix` | bearer | res.use | RES006 |  |
| POST | `/res/projects/<pid>/review/draft` | bearer | res.use | RES006 |  |
| POST | `/res/projects/<pid>/review/check` | bearer | res.use | RES006 |  |
| POST | `/res/discover/expand` | bearer | res.use | RES007 |  |
| POST | `/res/discover` | bearer | res.use | RES007 |  |
| POST | `/res/projects/<pid>/discover/add` | bearer | res.use | RES007, RES024 |  |
| POST | `/res/projects/<pid>/sources/<sid>/classify` | bearer | res.use | RES008 |  |
| POST | `/res/classify` | bearer | res.use | RES008 |  |
| POST | `/res/projects/<pid>/sources/<sid>/assess` | bearer | res.use | RES009 |  |
| POST | `/res/projects/<pid>/sources/assess-all` | bearer | res.use | RES009 |  |
| POST | `/res/reliability/assess-text` | bearer | res.use | RES009 |  |
| GET | `/res/reliability/watchlist` | bearer | res.use | RES009 |  |
| POST | `/res/reliability/watchlist` | bearer | res.admin | RES009 |  |
| DELETE | `/res/reliability/watchlist/<wid>` | bearer | res.admin | RES009 |  |
| POST | `/res/projects/<pid>/sources/<sid>/evidence/extract` | bearer | res.use | RES010 |  |
| GET | `/res/projects/<pid>/evidence` | bearer | res.use | RES010 |  |
| POST | `/res/projects/<pid>/evidence` | bearer | res.use | RES010 |  |
| PUT | `/res/projects/<pid>/evidence/<eid>/tags` | bearer | res.use | RES010 |  |
| DELETE | `/res/projects/<pid>/evidence/<eid>` | bearer | res.use | RES010 |  |
| POST | `/res/projects/<pid>/compare` | bearer | res.use | RES011 |  |
| POST | `/res/projects/<pid>/gaps` | bearer | res.use | RES012 |  |
| POST | `/res/projects/<pid>/contradictions/detect` | bearer | res.use | RES022 |  |
| GET | `/res/projects/<pid>/contradictions` | bearer | res.use | RES022 |  |
| PATCH | `/res/projects/<pid>/contradictions/<cid>` | bearer | res.use | RES022 |  |
| POST | `/res/method/recommend` | bearer | res.use | RES013 |  |
| POST | `/res/method/sample-size` | bearer | res.use | RES013 |  |
| POST | `/res/method/cronbach` | bearer | res.use | RES013 |  |
| POST | `/res/method/content-validity` | bearer | res.use | RES013 |  |
| POST | `/res/method/ethics` | bearer | res.use | RES013 |  |
| POST | `/res/method/choose-test` | bearer | res.use | RES013, RES014 |  |
| POST | `/res/stats/run` | bearer | res.use | RES014 |  |
| POST | `/res/projects/<pid>/stats` | bearer | res.use | RES014 |  |
| GET | `/res/projects/<pid>/stats` | bearer | res.use | RES014 |  |
| POST | `/res/projects/<pid>/stats/<rid>/explain` | bearer | res.use | RES014 |  |
| POST | `/res/projects/<pid>/report/generate` | bearer | res.use | RES015 |  |
| GET | `/res/projects/<pid>/export` | bearer | res.use | RES025 |  |
| GET | `/res/projects/<pid>/exports` | bearer | res.use | RES025 |  |
| POST | `/res/citations/format` | bearer | res.use | RES016 |  |
| POST | `/res/projects/<pid>/bibliography` | bearer | res.use | RES017 |  |
| POST | `/res/projects/<pid>/references/check` | bearer | res.use | RES018 |  |
| POST | `/res/analyze/document` | bearer | res.use | RES019 |  |
| POST | `/res/analyze/argument` | bearer | res.use | RES020 |  |
| POST | `/res/factcheck` | bearer | res.use | RES021 |  |
| POST | `/res/projects/<pid>/tasks` | bearer | res.use | RES023 |  |
| GET | `/res/projects/<pid>/tasks` | bearer | res.use | RES023 |  |
| PATCH | `/res/projects/<pid>/tasks/<tid>` | bearer | res.use | RES023 |  |
| DELETE | `/res/projects/<pid>/tasks/<tid>` | bearer | res.use | RES023 |  |
| PUT | `/res/projects/<pid>/calendar` | bearer | res.use | RES023 |  |
| GET | `/res/projects/<pid>/schedule` | bearer | res.use | RES023 |  |
| GET | `/res/projects/<pid>/progress` | bearer | res.use | RES023 |  |
| POST | `/res/projects/<pid>/what-if` | bearer | res.use | RES023 |  |
| POST | `/res/projects/<pid>/baselines` | bearer | res.use | RES023 |  |
| GET | `/res/projects/<pid>/variance` | bearer | res.use | RES023 |  |
| GET | `/res/projects/<pid>/gantt` | bearer | res.use | RES023 |  |
| GET | `/res/projects/<pid>/timeline.ics` | bearer | res.use | RES023 |  |
| POST | `/res/projects/<pid>/reminders` | bearer | res.use | RES023 |  |
| GET | `/res/holidays/<year>` | bearer | res.use | RES023 |  |
| POST | `/res/projects/<pid>/documents` | bearer | res.use | RES027 |  |
| GET | `/res/projects/<pid>/documents` | bearer | res.use | RES027 |  |
| GET | `/res/documents/<did>` | bearer | res.use | RES027 |  |
| POST | `/res/documents/<did>/commits` | bearer | res.use | RES027 |  |
| GET | `/res/documents/<did>/history` | bearer | res.use | RES027 |  |
| GET | `/res/documents/<did>/diff` | bearer | res.use | RES027 |  |
| GET | `/res/documents/<did>/branches` | bearer | res.use | RES027 |  |
| POST | `/res/documents/<did>/branches` | bearer | res.use | RES027 |  |
| POST | `/res/documents/<did>/merge` | bearer | res.use | RES027 |  |
| POST | `/res/documents/<did>/tags` | bearer | res.use | RES027 |  |
| POST | `/res/documents/<did>/revert` | bearer | res.use | RES027 |  |
| GET | `/res/documents/<did>/blame` | bearer | res.use | RES027 |  |
| GET | `/res/appraisal/checklists` | bearer | res.use | RES028 |  |
| POST | `/res/projects/<pid>/sources/<sid>/appraise` | bearer | res.use | RES028 |  |
| PUT | `/res/projects/<pid>/sources/<sid>/appraisal/<item>` | bearer | res.use | RES028 |  |
| GET | `/res/projects/<pid>/appraisals` | bearer | res.use | RES028 |  |
| GET | `/res/projects/<pid>/certainty` | bearer | res.use | RES028 |  |
| POST | `/res/appraisal/prisma` | bearer | res.use | RES028 |  |
| POST | `/res/projects/<pid>/integrity/similarity` | bearer | res.use | RES029 |  |
| POST | `/res/integrity/statistics` | bearer | res.use | RES029 |  |
| POST | `/res/integrity/grim` | bearer | res.use | RES029 |  |
| POST | `/res/integrity/digits` | bearer | res.use | RES029 |  |
| POST | `/res/projects/<pid>/integrity/references` | bearer | res.use | RES029 |  |
| GET | `/res/projects/<pid>/integrity/declaration` | bearer | res.use | RES029 |  |
| POST | `/res/projects/<pid>/integrity/report` | bearer | res.use | RES029 |  |
| POST | `/res/projects/<pid>/archive` | bearer | res.use | RES030 |  |
| GET | `/res/archives` | bearer | res.use | RES030 |  |
| GET | `/res/archives/search` | bearer | res.use | RES030 |  |
| GET | `/res/archives/<aid>` | bearer | res.use | RES030 |  |
| GET | `/res/archives/<aid>/verify` | bearer | res.use | RES030 |  |
| GET | `/res/archives/<aid>/download` | bearer | res.use | RES030 |  |
| POST | `/res/archives/<aid>/publish` | bearer | res.archive.publish | RES030 |  |
| POST | `/res/archives/<aid>/unpublish` | bearer | res.archive.publish | RES030 |  |
| PUT | `/res/archives/<aid>/hold` | bearer | res.admin | RES030 |  |
| POST | `/res/archives/purge` | bearer | res.admin | RES030 |  |
| POST | `/res/archives/<aid>/restore` | bearer | res.use | RES030 |  |

## ana service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| POST | `/ana/datasets` | bearer | ana.use | ANA001, ANA002, ANA003, ANA004 | Upload a CSV, Excel (.xlsx) or JSON/JSON-lines file as a new dataset |
| POST | `/ana/datasets/records` | bearer | ana.use | ANA004 | Create a dataset from JSON records or header+rows |
| GET | `/ana/datasets` | bearer | ana.use | ANA001 |  |
| GET | `/ana/datasets/<did>` | bearer | ana.use | ANA001 |  |
| PATCH | `/ana/datasets/<did>` | bearer | ana.use | ANA001 |  |
| DELETE | `/ana/datasets/<did>` | bearer | ana.use | ANA001 |  |
| GET | `/ana/datasets/<did>/preview` | bearer | ana.use | ANA001, ANA002, ANA003, ANA004 |  |
| GET | `/ana/datasets/<did>/versions` | bearer | ana.use | ANA001, ANA026, ANA030 |  |
| GET | `/ana/datasets/<did>/versions/<v>` | bearer | ana.use | ANA001, ANA030 |  |
| GET | `/ana/datasets/<did>/export.csv` | bearer | ana.use | ANA001 |  |
| GET | `/ana/datasets/<did>/shares` | bearer | ana.use | ANA001 |  |
| POST | `/ana/datasets/<did>/shares` | bearer | ana.use | ANA001 |  |
| DELETE | `/ana/datasets/<did>/shares/<uid>` | bearer | ana.use | ANA001 |  |
| GET | `/ana/datasets/<did>/plan` | bearer | ana.use | ANA001 | The analyses that would run on this dataset, and why |
| POST | `/ana/datasets/<did>/analyse` | bearer | ana.use | ANA001 | Run the general analysis: plan, execute and summarise |
| GET | `/ana/kinds` | bearer | ana.use | ANA001 | Every analysis the engine can run |
| POST | `/ana/datasets/<did>/run` | bearer | ana.use | ANA001, ANA030 |  |
| POST | `/ana/datasets/<did>/jobs` | bearer | ana.use | ANA001 | Queue a long analysis as a background job |
| GET | `/ana/jobs/<jid>` | bearer | ana.use | ANA001 |  |
| GET | `/ana/status` | bearer | ana.use | ANA001, ANA014, ANA018 | Engine, model-assist and Hugging Face availability |
| POST | `/ana/datasets/<did>/sql` | bearer | ana.use | ANA005 | Run a read-only SELECT against the dataset (sandboxed SQLite) |
| POST | `/ana/datasets/<did>/sql/check` | bearer | ana.use | ANA005 | Lint, explain and plan a query without returning rows |
| POST | `/ana/datasets/<did>/sql/draft` | bearer | ana.use | ANA005, ANA018 | Draft SQL for a question (validated plan compiled to SQL) |
| POST | `/ana/datasets/<did>/stats/test` | bearer | ana.use | ANA006 | Run a statistical test on dataset columns (auto selects when test='auto') |
| GET | `/ana/stats/sample-size` | bearer | ana.use | ANA006 | Sample size for a planned test |
| POST | `/ana/datasets/<did>/describe` | bearer | ana.use | ANA007 | Descriptive statistics for every column |
| POST | `/ana/datasets/<did>/describe/groups` | bearer | ana.use | ANA007 | Summary of a numeric column within groups |
| POST | `/ana/datasets/<did>/describe/frequency` | bearer | ana.use | ANA007 | Frequency table (categorical or binned numeric) |
| POST | `/ana/datasets/<did>/describe/crosstab` | bearer | ana.use | ANA007 | Cross-tabulation with chi-square association |
| POST | `/ana/datasets/<did>/describe/correlation` | bearer | ana.use | ANA007 | Correlation matrix with p-values and Bonferroni adjustment |
| POST | `/ana/datasets/<did>/quality` | bearer | ana.use | ANA008 | Data quality assessment with six scored dimensions |
| POST | `/ana/datasets/<did>/missing` | bearer | ana.use | ANA009 | Missing data patterns, hidden missing codes and mechanism screen |
| POST | `/ana/datasets/<did>/outliers` | bearer | ana.use | ANA010 | Outlier detection (IQR, MAD, z, Grubbs, Mahalanobis) |
| POST | `/ana/datasets/<did>/patterns` | bearer | ana.use | ANA011 | Data pattern recognition: associations, dependencies, concentration, clusters |
| POST | `/ana/datasets/<did>/clusters` | bearer | ana.use | ANA011 | k-means clusters with silhouette-chosen k |
| POST | `/ana/datasets/<did>/trend` | bearer | ana.use | ANA012 | Trend analysis: Mann-Kendall, linear trend, growth, change points, seasonality |
| POST | `/ana/datasets/<did>/compare/groups` | bearer | ana.use | ANA013 | Compare a numeric outcome across groups with the right test and effect size |
| POST | `/ana/datasets/<did>/compare/proportions` | bearer | ana.use | ANA013 | Compare rates across groups |
| POST | `/ana/datasets/<did>/compare/periods` | bearer | ana.use | ANA013 | Compare two periods |
| POST | `/ana/datasets/<did>/compare/benchmark` | bearer | ana.use | ANA013 | Position of one entity among its peers |
| POST | `/ana/datasets/<did>/forecast` | bearer | ana.use | ANA014 | Forecast with backtested method selection and prediction intervals |
| POST | `/ana/datasets/<did>/charts/recommend` | bearer | ana.use | ANA015 | Chart recommendations with reasons and ready-to-render specs |
| POST | `/ana/datasets/<did>/charts` | bearer | ana.use | ANA016 | Build a chart (data + accessible SVG) |
| POST | `/ana/datasets/<did>/charts/svg` | bearer | ana.use | ANA016 | Chart as a raw image/svg+xml response |
| GET | `/ana/forecast/models` | bearer | ana.use | ANA014 | Forecast methods and the optional Hugging Face time-series model |
| POST | `/ana/datasets/<did>/nlq` | bearer | ana.use | ANA018 | Ask a question in plain English; get the plan, SQL, answer and a chart spec |
| POST | `/ana/kpis` | bearer | ana.use | ANA019 | Define a KPI |
| GET | `/ana/kpis` | bearer | ana.use | ANA019 |  |
| GET | `/ana/kpis/<kid>` | bearer | ana.use | ANA019 |  |
| DELETE | `/ana/kpis/<kid>` | bearer | ana.use | ANA019 |  |
| POST | `/ana/kpis/<kid>/evaluate` | bearer | ana.use | ANA019 | Evaluate a saved KPI (value, previous period, target status, sparkline) |
| POST | `/ana/datasets/<did>/kpi` | bearer | ana.use | ANA019 | Evaluate an ad-hoc KPI definition |
| POST | `/ana/datasets/<did>/drill` | bearer | ana.use | ANA019 | Break a KPI down by a dimension |
| POST | `/ana/datasets/<did>/explain-change` | bearer | ana.use | ANA019 | Why a KPI changed between two periods (contributions or rate/mix decomposition) |
| POST | `/ana/datasets/<did>/dashboard` | bearer | ana.use | ANA019 | Evaluate a set of tiles once without saving a dashboard |
| POST | `/ana/dashboards` | bearer | ana.use | ANA019 |  |
| GET | `/ana/dashboards` | bearer | ana.use | ANA019 |  |
| GET | `/ana/dashboards/<dbid>` | bearer | ana.use | ANA019 |  |
| POST | `/ana/dashboards/<dbid>/render` | bearer | ana.use | ANA019 | Render a saved dashboard with live values |
| DELETE | `/ana/dashboards/<dbid>` | bearer | ana.use | ANA019 |  |
| POST | `/ana/datasets/<did>/finance/variance` | bearer | ana.use | ANA020 | Budget vs actual variance with favourable/adverse direction |
| POST | `/ana/datasets/<did>/finance/fee-ledger` | bearer | ana.use | ANA020 | Fee collection, arrears ageing and concentration |
| POST | `/ana/datasets/<did>/finance/lines` | bearer | ana.use | ANA020 | Map account names to standard statement lines |
| POST | `/ana/finance/ratios` | bearer | ana.use | ANA020 | Financial ratios from statement values |
| POST | `/ana/finance/cash-projection` | bearer | ana.use | ANA020 | NPV, IRR, payback and sensitivity of a cash-flow series |
| POST | `/ana/finance/amortisation` | bearer | ana.use | ANA020 | Loan amortisation schedule |
| POST | `/ana/finance/break-even` | bearer | ana.use | ANA020 | Break-even and margin of safety |
| POST | `/ana/datasets/<did>/academic` | bearer | ana.use | ANA021 | Academic performance analysis from long-format results |
| POST | `/ana/datasets/<did>/institution/scorecard` | bearer | ana.use | ANA022 | KPI scorecard with RAG status |
| POST | `/ana/datasets/<did>/institution/retention` | bearer | ana.use | ANA022 | Cohort retention matrix and attrition |
| POST | `/ana/datasets/<did>/institution/enrolment` | bearer | ana.use | ANA022 | Enrolment by term and group |
| POST | `/ana/datasets/<did>/institution/capacity` | bearer | ana.use | ANA022 | Capacity utilisation |
| POST | `/ana/datasets/<did>/institution/portfolio` | bearer | ana.use | ANA022 | Programme portfolio comparison |
| POST | `/ana/explain` | bearer | ana.use | ANA023 | Plain-language explanation of a statistical result |
| POST | `/ana/explain/narrate` | bearer | ana.use | ANA023 | Optional model re-wording, number-verified |
| GET | `/ana/glossary` | bearer | ana.use | ANA023 |  |
| POST | `/ana/runs/<rid>/explain` | bearer | ana.use | ANA023, ANA030 | Explain a stored run |
| POST | `/ana/datasets/<did>/formulas/generate` | bearer | ana.use | ANA024 | Generate an Excel formula for an intent and verify it on the data |
| POST | `/ana/datasets/<did>/formulas/verify` | bearer | ana.use | ANA024 | Check a formula (parse, functions, references, value) |
| POST | `/ana/formulas/evaluate` | bearer | ana.use | ANA024 | Evaluate a formula on supplied cells (A1 -> value) |
| POST | `/ana/spreadsheet/audit` | bearer | ana.use | ANA025 | Audit an .xlsx workbook: formulas, errors, hard-codes, broken ranges, hidden content |
| POST | `/ana/datasets/<did>/transform/preview` | bearer | ana.use | ANA026 | Preview a transformation pipeline without saving |
| POST | `/ana/datasets/<did>/transform/suggest` | bearer | ana.use | ANA026 | Suggested cleaning steps from the data |
| POST | `/ana/datasets/<did>/transform` | bearer | ana.use | ANA026 | Apply a pipeline; save as a new version or a new dataset with lineage |
| POST | `/ana/datasets/<did>/impute` | bearer | ana.use | ANA009, ANA026 | Impute a column (visible, flagged) |
| GET | `/ana/transform/steps` | bearer | ana.use | ANA026 | Step types and expression functions |
| GET | `/ana/datasets/<did>/documentation` | bearer | ana.use | ANA027 | Owner-supplied column descriptions and units |
| PUT | `/ana/datasets/<did>/documentation` | bearer | ana.use | ANA027 |  |
| POST | `/ana/datasets/<did>/document` | bearer | ana.use | ANA027 | Generate the data dictionary, README, schema and personal-data screen |
| GET | `/ana/datasets/<did>/readme.md` | bearer | ana.use | ANA027 |  |
| POST | `/ana/datasets/<did>/insights` | bearer | ana.use | ANA028 | Ranked insights with evidence, confidence and caveats |
| POST | `/ana/datasets/<did>/recommendations` | bearer | ana.use | ANA029 | Evidence-graded recommendations from the insights |
| POST | `/ana/reports` | bearer | ana.use | ANA017 | Build a report from stored runs |
| GET | `/ana/reports` | bearer | ana.use | ANA017 |  |
| GET | `/ana/reports/<rid>` | bearer | ana.use | ANA017 | Download a stored report |
| POST | `/ana/datasets/<did>/report` | bearer | ana.use | ANA017, ANA001 | One call: run the general analysis and return the report |
| GET | `/ana/runs` | bearer | ana.use | ANA030 |  |
| GET | `/ana/runs/<rid>` | bearer | ana.use | ANA030 |  |
| DELETE | `/ana/runs/<rid>` | bearer | ana.use | ANA030 |  |
| POST | `/ana/runs/<rid>/verify` | bearer | ana.use | ANA030 | Re-execute a run on its exact dataset version and compare result hashes |
| POST | `/ana/runs/compare` | bearer | ana.use | ANA030 |  |
| POST | `/ana/datasets/<did>/bundle` | bearer | ana.use | ANA030 | Download a self-verifying reproducibility bundle (ZIP) |
| POST | `/ana/bundles/verify` | bearer | ana.use | ANA030 | Check a bundle's manifest hashes |

## web service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| POST | `/web/providers` | bearer | web.admin | WEB017, WEB001 | Register a search provider (SearXNG, Brave, JSON API, local) |
| GET | `/web/providers` | bearer | web.use | WEB017 |  |
| GET | `/web/providers/<pid>` | bearer | web.admin | WEB017 |  |
| PATCH | `/web/providers/<pid>` | bearer | web.admin | WEB017 |  |
| DELETE | `/web/providers/<pid>` | bearer | web.admin | WEB017 |  |
| POST | `/web/providers/<pid>/test` | bearer | web.admin | WEB018, WEB001 |  |
| POST | `/web/providers/<pid>/reset` | bearer | web.admin | WEB018 |  |
| POST | `/web/search` | bearer | web.use | WEB002, WEB003, WEB004, WEB005, WEB014, WEB016, WEB018, WEB019, WEB023 |  |
| POST | `/web/query/optimize` | bearer | web.use | WEB014 |  |
| POST | `/web/pages/read` | bearer | web.use | WEB006, WEB010, WEB011, WEB012, WEB019, WEB021, WEB022 |  |
| GET | `/web/pages` | bearer | web.use | WEB006, WEB025 |  |
| DELETE | `/web/pages/<pid>` | bearer | web.use | WEB006 |  |
| POST | `/web/pages/summarize` | bearer | web.use | WEB007 |  |
| POST | `/web/urls/analyze` | bearer | web.use | WEB008, WEB021, WEB022 |  |
| POST | `/web/cite` | bearer | web.use | WEB009 |  |
| POST | `/web/cite/bibliography` | bearer | web.use | WEB009 |  |
| POST | `/web/dates/extract` | bearer | web.use | WEB010 |  |
| POST | `/web/assess/freshness` | bearer | web.use | WEB011 |  |
| POST | `/web/assess/reliability` | bearer | web.use | WEB012 |  |
| POST | `/web/compare` | bearer | web.use | WEB013 |  |
| POST | `/web/verify` | bearer | web.use | WEB020 |  |
| GET | `/web/verify` | bearer | web.use | WEB020 |  |
| POST | `/web/research` | bearer | web.use | WEB015 |  |
| GET | `/web/research` | bearer | web.use | WEB015 |  |
| GET | `/web/research/<rid>` | bearer | web.use | WEB015 |  |
| DELETE | `/web/research/<rid>` | bearer | web.use | WEB015 |  |
| GET | `/web/history` | bearer | web.use | WEB016 |  |
| GET | `/web/history/stats` | bearer | web.use | WEB016 |  |
| GET | `/web/history/export` | bearer | web.use | WEB016 |  |
| GET | `/web/history/<sid>` | bearer | web.use | WEB016 |  |
| POST | `/web/history/<sid>/rerun` | bearer | web.use | WEB016, WEB002 |  |
| DELETE | `/web/history/<sid>` | bearer | web.use | WEB016 |  |
| DELETE | `/web/history` | bearer | web.use | WEB016 |  |
| GET | `/web/domains` | bearer | web.use | WEB021 |  |
| PUT | `/web/domains/mode` | bearer | web.admin | WEB021 |  |
| POST | `/web/domains/rules` | bearer | web.admin | WEB021 |  |
| POST | `/web/domains/import` | bearer | web.admin | WEB021 |  |
| DELETE | `/web/domains/rules/<rid>` | bearer | web.admin | WEB021 |  |
| POST | `/web/domains/test` | bearer | web.use | WEB021 |  |
| GET | `/web/cache` | bearer | web.admin | WEB019 |  |
| DELETE | `/web/cache` | bearer | web.admin | WEB019 |  |
| POST | `/web/security/scan` | bearer | web.use | WEB022 |  |
| GET | `/web/usage/quota` | bearer | web.use | WEB023 |  |
| GET | `/web/usage/cost` | bearer | web.admin | WEB024 |  |
| GET | `/web/usage/alerts` | bearer | web.admin | WEB023, WEB024 |  |
| GET | `/web/usage/top-queries` | bearer | web.admin | WEB016, WEB023 |  |
| GET | `/web/offline/status` | bearer | web.use | WEB025 |  |
| PUT | `/web/offline/mode` | bearer | web.admin | WEB025 |  |
| POST | `/web/offline/search` | bearer | web.use | WEB025 |  |
| POST | `/web/offline/prefetch` | bearer | web.use | WEB025, WEB006 |  |
| GET | `/web/config` | bearer | web.admin | WEB017 |  |
| PUT | `/web/config` | bearer | web.admin | WEB017 |  |

## agt service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| POST | `/agt/agents` | bearer | agt.build | AGT001, AGT002, AGT003 |  |
| POST | `/agt/agents/validate` | bearer | agt.build | AGT003 |  |
| GET | `/agt/agents` | bearer | agt.use | AGT002 |  |
| GET | `/agt/agents/<aid>` | bearer | agt.use | AGT002 |  |
| PATCH | `/agt/agents/<aid>` | bearer | agt.build | AGT003 |  |
| POST | `/agt/agents/<aid>/status` | bearer | agt.build | AGT002 |  |
| GET | `/agt/agents/<aid>/versions` | bearer | agt.build | AGT003 |  |
| GET | `/agt/agents/<aid>/versions/<v>` | bearer | agt.build | AGT003 |  |
| POST | `/agt/agents/<aid>/rollback` | bearer | agt.build | AGT003 |  |
| GET | `/agt/agents/<aid>/diff` | bearer | agt.build | AGT003 |  |
| GET | `/agt/agents/<aid>/permissions` | bearer | agt.use | AGT004 |  |
| POST | `/agt/agents/<aid>/run` | bearer | agt.use | AGT005, AGT020, AGT025 |  |
| GET | `/agt/tools` | bearer | agt.use | AGT012 |  |
| PUT | `/agt/tools/<name>/settings` | bearer | agt.admin | AGT012, AGT014 |  |
| POST | `/agt/tools/custom` | bearer | agt.admin | AGT012 |  |
| DELETE | `/agt/tools/custom/<name>` | bearer | agt.admin | AGT012 |  |
| POST | `/agt/tools/<name>/invoke` | bearer | agt.build | AGT013, AGT014 |  |
| GET | `/agt/runs` | bearer | agt.use | AGT024, AGT015 |  |
| GET | `/agt/runs/compare` | bearer | agt.use | AGT024 |  |
| GET | `/agt/runs/<rid>` | bearer | agt.use | AGT024 |  |
| GET | `/agt/runs/<rid>/steps` | bearer | agt.use | AGT015 |  |
| GET | `/agt/runs/<rid>/timeline` | bearer | agt.use | AGT015, AGT024 |  |
| GET | `/agt/runs/<rid>/tree` | bearer | agt.use | AGT009, AGT024 |  |
| GET | `/agt/runs/<rid>/export` | bearer | agt.use | AGT024 |  |
| POST | `/agt/runs/<rid>/cancel` | bearer | agt.use | AGT016, AGT020 |  |
| POST | `/agt/runs/<rid>/resume` | bearer | agt.use | AGT016 |  |
| POST | `/agt/runs/<rid>/retry` | bearer | agt.use | AGT016 |  |
| GET | `/agt/approvals` | bearer | agt.use | AGT019 |  |
| GET | `/agt/approvals/stats` | bearer | agt.admin | AGT019, AGT018 |  |
| GET | `/agt/approvals/<aid>` | bearer | agt.use | AGT019 |  |
| POST | `/agt/approvals/<aid>/approve` | bearer | agt.approve | AGT019 |  |
| POST | `/agt/approvals/<aid>/reject` | bearer | agt.approve | AGT019 |  |
| GET | `/agt/agents/<aid>/memory` | bearer | agt.use | AGT011 |  |
| POST | `/agt/agents/<aid>/memory` | bearer | agt.use | AGT011 |  |
| GET | `/agt/agents/<aid>/memory/recall` | bearer | agt.use | AGT011 |  |
| DELETE | `/agt/agents/<aid>/memory` | bearer | agt.use | AGT011 |  |
| POST | `/agt/agents/<aid>/memory/consolidate` | bearer | agt.use | AGT011 |  |
| DELETE | `/agt/memory/me` | bearer | agt.use | AGT011 |  |
| POST | `/agt/messages` | bearer | agt.use | AGT010 |  |
| GET | `/agt/messages/inbox` | bearer | agt.use | AGT010 |  |
| POST | `/agt/messages/ack` | bearer | agt.use | AGT010 |  |
| GET | `/agt/messages/threads/<tid>` | bearer | agt.use | AGT010, AGT009 |  |
| POST | `/agt/plans/decompose` | bearer | agt.use | AGT007 |  |
| POST | `/agt/plans` | bearer | agt.use | AGT006, AGT007 |  |
| POST | `/agt/plans/workflow` | bearer | agt.build | AGT006, AGT008 |  |
| POST | `/agt/workflows/validate` | bearer | agt.build | AGT008 |  |
| POST | `/agt/workflows` | bearer | agt.build | AGT008, AGT023 |  |
| POST | `/agt/workflows/dry-run` | bearer | agt.build | AGT008 |  |
| POST | `/agt/workflows/failure-matrix` | bearer | agt.build | AGT008 |  |
| GET | `/agt/workflows` | bearer | agt.use | AGT008 |  |
| GET | `/agt/workflows/<wid>` | bearer | agt.use | AGT008 |  |
| PATCH | `/agt/workflows/<wid>` | bearer | agt.build | AGT023 |  |
| DELETE | `/agt/workflows/<wid>` | bearer | agt.build | AGT008 |  |
| POST | `/agt/workflows/<wid>/publish` | bearer | agt.build | AGT023 |  |
| POST | `/agt/workflows/<wid>/unpublish` | bearer | agt.build | AGT023 |  |
| GET | `/agt/workflows/<wid>/versions` | bearer | agt.build | AGT023 |  |
| GET | `/agt/workflows/<wid>/versions/<v>` | bearer | agt.build | AGT023 |  |
| POST | `/agt/workflows/<wid>/rollback` | bearer | agt.build | AGT023 |  |
| GET | `/agt/workflows/<wid>/diff` | bearer | agt.build | AGT023 |  |
| POST | `/agt/workflows/<wid>/template` | bearer | agt.build | AGT022 |  |
| POST | `/agt/workflows/<wid>/run` | bearer | agt.use | AGT008, AGT020 |  |
| GET | `/agt/templates` | bearer | agt.use | AGT022 |  |
| POST | `/agt/templates/<slug>/instantiate` | bearer | agt.build | AGT022 |  |
| POST | `/agt/teams` | bearer | agt.build | AGT009 |  |
| GET | `/agt/teams` | bearer | agt.use | AGT009 |  |
| GET | `/agt/teams/<tid>` | bearer | agt.use | AGT009 |  |
| DELETE | `/agt/teams/<tid>` | bearer | agt.build | AGT009 |  |
| POST | `/agt/teams/<tid>/run` | bearer | agt.use | AGT009, AGT020 |  |
| POST | `/agt/schedules` | bearer | agt.build | AGT021 |  |
| GET | `/agt/schedules` | bearer | agt.build | AGT021 |  |
| POST | `/agt/schedules/tick` | bearer | agt.admin | AGT021 |  |
| GET | `/agt/schedules/<sid>` | bearer | agt.build | AGT021 |  |
| POST | `/agt/schedules/<sid>/enable` | bearer | agt.build | AGT021 |  |
| POST | `/agt/schedules/<sid>/disable` | bearer | agt.build | AGT021 |  |
| POST | `/agt/schedules/<sid>/run` | bearer | agt.build | AGT021 |  |
| GET | `/agt/schedules/<sid>/history` | bearer | agt.build | AGT021, AGT024 |  |
| DELETE | `/agt/schedules/<sid>` | bearer | agt.build | AGT021 |  |
| POST | `/agt/agents/<aid>/evals` | bearer | agt.build | AGT017 |  |
| GET | `/agt/agents/<aid>/evals` | bearer | agt.build | AGT017 |  |
| GET | `/agt/evals/<eid>` | bearer | agt.build | AGT017 |  |
| DELETE | `/agt/evals/<eid>` | bearer | agt.build | AGT017 |  |
| POST | `/agt/evals/<eid>/run` | bearer | agt.build | AGT017 |  |
| GET | `/agt/evals/<eid>/history` | bearer | agt.build | AGT017 |  |
| GET | `/agt/eval-runs/<rid>` | bearer | agt.build | AGT017 |  |
| GET | `/agt/analytics` | bearer | agt.use | AGT018 |  |
| GET | `/agt/analytics/agents` | bearer | agt.admin | AGT018 |  |
| GET | `/agt/limits` | bearer | agt.use | AGT020 |  |

## ins service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| POST | `/ins/ask` | bearer | ins.use | INS001 |  |
| POST | `/ins/answers/<qid>/feedback` | bearer | ins.use | INS001 |  |
| GET | `/ins/history` | bearer | ins.use | INS001 |  |
| DELETE | `/ins/history` | bearer | ins.use | INS001 |  |
| GET | `/ins/domains` | bearer | ins.use | INS001 |  |
| POST | `/ins/route` | bearer | ins.manage | INS001 |  |
| GET | `/ins/record-kinds` | bearer | ins.use | INS001 |  |
| GET | `/ins/records` | bearer | ins.use | INS001 |  |
| GET | `/ins/records/search` | bearer | ins.use | INS001 |  |
| GET | `/ins/records/pending` | bearer | ins.approve | INS001 |  |
| GET | `/ins/records/stats` | bearer | ins.manage | INS001 |  |
| GET | `/ins/records/review-due` | bearer | ins.manage | INS001 |  |
| GET | `/ins/records/export` | bearer | ins.manage | INS001 |  |
| POST | `/ins/records/<kind>/bulk` | bearer | ins.manage | INS001 |  |
| GET | `/ins/records/<kind>/<key>` | bearer | ins.use | INS001 |  |
| PUT | `/ins/records/<kind>/<key>` | bearer | ins.manage | INS001 |  |
| POST | `/ins/records/<kind>/<key>/submit` | bearer | ins.manage | INS001 |  |
| POST | `/ins/records/<kind>/<key>/approve` | bearer | ins.approve | INS001 |  |
| POST | `/ins/records/<kind>/<key>/reject` | bearer | ins.approve | INS001 |  |
| POST | `/ins/records/<kind>/<key>/retire` | bearer | ins.approve | INS001 |  |
| POST | `/ins/records/<kind>/<key>/rollback` | bearer | ins.manage | INS001 |  |
| DELETE | `/ins/records/<kind>/<key>` | bearer | ins.approve | INS001 |  |
| GET | `/ins/records/<kind>/<key>/versions` | bearer | ins.manage | INS001 |  |
| GET | `/ins/records/<kind>/<key>/diff` | bearer | ins.manage | INS001 |  |
| POST | `/ins/policy/ask` | bearer | ins.use | INS002 |  |
| POST | `/ins/handbook/ask` | bearer | ins.use | INS003 |  |
| POST | `/ins/policy/rules` | bearer | ins.use | INS002 |  |
| POST | `/ins/policy/summarise` | bearer | ins.use | INS002 |  |
| GET | `/ins/calendar/events` | bearer | ins.use | INS004 |  |
| GET | `/ins/calendar/upcoming` | bearer | ins.use | INS004 |  |
| GET | `/ins/calendar/term-status` | bearer | ins.use | INS004 |  |
| GET | `/ins/calendar/deadlines` | bearer | ins.use | INS004 |  |
| GET | `/ins/calendar/ics` | bearer | ins.use | INS004 |  |
| GET | `/ins/calendar/integrity` | bearer | ins.manage | INS004 |  |
| GET | `/ins/calendar/holiday` | bearer | ins.use | INS004 |  |
| GET | `/ins/programmes` | bearer | ins.use | INS005 |  |
| POST | `/ins/programmes/compare` | bearer | ins.use | INS005 |  |
| GET | `/ins/programmes/<code>` | bearer | ins.use | INS005 |  |
| GET | `/ins/programmes/<code>/structure` | bearer | ins.use | INS005 |  |
| GET | `/ins/courses` | bearer | ins.use | INS006 |  |
| GET | `/ins/courses/<code>` | bearer | ins.use | INS006 |  |
| GET | `/ins/courses/<code>/prerequisites` | bearer | ins.use | INS006 |  |
| GET | `/ins/catalogue/check` | bearer | ins.manage | INS005, INS006 |  |
| POST | `/ins/admissions/<code>/eligibility` | bearer | ins.use | INS007 |  |
| GET | `/ins/admissions/<code>/checklist` | bearer | ins.use | INS007 |  |
| GET | `/ins/admissions/<code>/intake` | bearer | ins.use | INS007 |  |
| GET | `/ins/registration/checklist` | bearer | ins.use | INS008 |  |
| POST | `/ins/registration/validate` | bearer | ins.use | INS008 |  |
| GET | `/ins/registration/status` | bearer | ins.use | INS008 |  |
| GET | `/ins/profile` | bearer | ins.use | INS008 |  |
| PUT | `/ins/profile` | bearer | ins.use | INS008 |  |
| DELETE | `/ins/profile` | bearer | ins.use | INS008 |  |
| GET | `/ins/exams/timetable` | bearer | ins.use | INS009 |  |
| POST | `/ins/exams/my-timetable` | bearer | ins.use | INS009 |  |
| POST | `/ins/exams/eligibility` | bearer | ins.use | INS009 |  |
| GET | `/ins/assessment/scheme` | bearer | ins.use | INS010 |  |
| POST | `/ins/assessment/result` | bearer | ins.use | INS010 |  |
| POST | `/ins/assessment/required-exam-mark` | bearer | ins.use | INS010 |  |
| POST | `/ins/assessment/gpa` | bearer | ins.use | INS010 |  |
| GET | `/ins/fees/schedule` | bearer | ins.use | INS011 |  |
| POST | `/ins/fees/instalments` | bearer | ins.use | INS011 |  |
| POST | `/ins/fees/refund` | bearer | ins.use | INS011 |  |
| POST | `/ins/fees/late-fee` | bearer | ins.use | INS011 |  |
| POST | `/ins/fees/balance` | bearer | ins.use | INS011 |  |
| GET | `/ins/fees/scholarships` | bearer | ins.use | INS011 |  |
| POST | `/ins/requests` | bearer | ins.use | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| GET | `/ins/requests` | bearer | ins.use | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| GET | `/ins/requests/<rid>` | bearer | ins.use | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| POST | `/ins/requests/<rid>/comments` | bearer | ins.use | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| POST | `/ins/requests/<rid>/status` | bearer | ins.use | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| POST | `/ins/requests/<rid>/rate` | bearer | ins.use | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| POST | `/ins/requests/<rid>/assign` | bearer | ins.desk | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| GET | `/ins/queue` | bearer | ins.desk | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| GET | `/ins/desk/metrics` | bearer | ins.analytics | INS012, INS013, INS014, INS015, INS016, INS017 |  |
| GET | `/ins/support/suggest` | bearer | ins.use | INS012, INS013, INS014, INS016 |  |
| POST | `/ins/support/triage` | bearer | ins.use | INS012 |  |
| POST | `/ins/trainer/moderation-sample` | bearer | ins.trainer | INS013 |  |
| POST | `/ins/trainer/scheme-of-work` | bearer | ins.trainer | INS013 |  |
| GET | `/ins/trainer/term-tasks` | bearer | ins.trainer | INS013 |  |
| GET | `/ins/registrar/services` | bearer | ins.use | INS014 |  |
| POST | `/ins/registrar/requests` | bearer | ins.use | INS014 |  |
| GET | `/ins/library/search` | bearer | ins.use | INS015 |  |
| GET | `/ins/library/reading-list/<code>` | bearer | ins.use | INS015 |  |
| GET | `/ins/library/citation/<key>` | bearer | ins.use | INS015 |  |
| POST | `/ins/library/due-date` | bearer | ins.use | INS015 |  |
| POST | `/ins/library/fine` | bearer | ins.use | INS015 |  |
| POST | `/ins/ict/diagnose` | bearer | ins.use | INS016 |  |
| GET | `/ins/ict/status` | bearer | ins.use | INS016 |  |
| POST | `/ins/ict/trees/<key>` | bearer | ins.use | INS016 |  |
| GET | `/ins/quality/frameworks` | bearer | ins.trainer | INS017 |  |
| GET | `/ins/quality/checklist` | bearer | ins.trainer | INS017 |  |
| POST | `/ins/quality/assess-text` | bearer | ins.trainer | INS017 |  |
| POST | `/ins/quality/assess-document` | bearer | ins.trainer | INS017 |  |
| POST | `/ins/quality/evidence` | bearer | ins.manage | INS017 |  |
| GET | `/ins/quality/compliance` | bearer | ins.trainer | INS017 |  |
| GET | `/ins/quality/audit-plan` | bearer | ins.manage | INS017 |  |
| GET | `/ins/reports/templates` | bearer | ins.analytics | INS018 |  |
| POST | `/ins/reports` | bearer | ins.analytics | INS018 |  |
| GET | `/ins/reports` | bearer | ins.analytics | INS018 |  |
| GET | `/ins/reports/<rid>` | bearer | ins.analytics | INS018 |  |
| GET | `/ins/reports/<rid>/export` | bearer | ins.analytics | INS018 |  |
| GET | `/ins/documents/templates` | bearer | ins.trainer | INS019 |  |
| POST | `/ins/documents/render` | bearer | ins.trainer | INS019 |  |
| POST | `/ins/documents/style-check` | bearer | ins.trainer | INS019 |  |
| POST | `/ins/documents/minutes` | bearer | ins.trainer | INS019 |  |
| GET | `/ins/documents/drafts` | bearer | ins.trainer | INS019 |  |
| GET | `/ins/documents/drafts/<did>` | bearer | ins.trainer | INS019 |  |
| PUT | `/ins/documents/drafts/<did>` | bearer | ins.trainer | INS019 |  |
| POST | `/ins/documents/drafts/<did>/finalise` | bearer | ins.trainer | INS019 |  |
| DELETE | `/ins/documents/drafts/<did>` | bearer | ins.trainer | INS019 |  |
| GET | `/ins/documents/drafts/<did>/export` | bearer | ins.trainer | INS019 |  |
| GET | `/ins/analytics/overview` | bearer | ins.analytics | INS020 |  |
| GET | `/ins/analytics/unanswered` | bearer | ins.analytics | INS020 |  |
| GET | `/ins/analytics/coverage` | bearer | ins.analytics | INS020 |  |
| GET | `/ins/analytics/sources` | bearer | ins.analytics | INS020 |  |
| GET | `/ins/analytics/freshness` | bearer | ins.analytics | INS020 |  |
| GET | `/ins/analytics/trends` | bearer | ins.analytics | INS020 |  |
| GET | `/ins/analytics/topics` | bearer | ins.analytics | INS020 |  |
| GET | `/ins/analytics/office-load` | bearer | ins.analytics | INS020 |  |
| GET | `/ins/faq` | bearer | ins.use | INS021 |  |
| GET | `/ins/faq/candidates` | bearer | ins.manage | INS021 |  |
| GET | `/ins/faq/metrics` | bearer | ins.analytics | INS021 |  |
| POST | `/ins/faq` | bearer | ins.manage | INS021 |  |
| POST | `/ins/faq/from-question` | bearer | ins.manage | INS021 |  |
| POST | `/ins/faq/review-scan` | bearer | ins.manage | INS021 |  |
| GET | `/ins/faq/<fid>` | bearer | ins.use | INS021 |  |
| PUT | `/ins/faq/<fid>` | bearer | ins.manage | INS021 |  |
| POST | `/ins/faq/<fid>/publish` | bearer | ins.approve | INS021 |  |
| POST | `/ins/faq/<fid>/confirm` | bearer | ins.manage | INS021 |  |
| POST | `/ins/faq/<fid>/retire` | bearer | ins.manage | INS021 |  |
| POST | `/ins/faq/<fid>/vote` | bearer | ins.use | INS021 |  |
| POST | `/ins/announcements/explain` | bearer | ins.use | INS022 |  |
| POST | `/ins/announcements/ics` | bearer | ins.use | INS022 |  |
| POST | `/ins/announcements` | bearer | ins.manage | INS022 |  |
| GET | `/ins/announcements` | bearer | ins.use | INS022 |  |
| GET | `/ins/announcements/pending` | bearer | ins.manage | INS022 |  |
| GET | `/ins/announcements/<aid>` | bearer | ins.use | INS022 |  |
| POST | `/ins/announcements/<aid>/approve` | bearer | ins.approve | INS022 |  |
| POST | `/ins/announcements/<aid>/withdraw` | bearer | ins.approve | INS022 |  |
| POST | `/ins/announcements/<aid>/read` | bearer | ins.use | INS022 |  |
| GET | `/ins/announcements/<aid>/readership` | bearer | ins.manage | INS022 |  |
| GET | `/ins/navigation/services` | bearer | ins.use | INS023 |  |
| GET | `/ins/navigation/find` | bearer | ins.use | INS023 |  |
| GET | `/ins/navigation/path` | bearer | ins.use | INS023 |  |
| GET | `/ins/navigation/offices` | bearer | ins.use | INS023 |  |
| GET | `/ins/navigation/offices/<name>/open` | bearer | ins.use | INS023 |  |
| GET | `/ins/navigation/check` | bearer | ins.manage | INS023 |  |
| GET | `/ins/processes` | bearer | ins.use | INS024 |  |
| POST | `/ins/cases` | bearer | ins.use | INS024 |  |
| GET | `/ins/cases` | bearer | ins.use | INS024 |  |
| GET | `/ins/cases/stats` | bearer | ins.analytics | INS024 |  |
| GET | `/ins/cases/<cid>` | bearer | ins.use | INS024 |  |
| POST | `/ins/cases/<cid>/steps/<step>` | bearer | ins.use | INS024 |  |
| POST | `/ins/cases/<cid>/respond` | bearer | ins.use | INS024 |  |
| POST | `/ins/cases/<cid>/cancel` | bearer | ins.use | INS024 |  |
| POST | `/ins/cases/<cid>/steps/<step>/assign` | bearer | ins.desk | INS024 |  |
| GET | `/ins/tasks` | bearer | ins.use | INS024 |  |
| POST | `/ins/decisions` | bearer | ins.manage | INS025 |  |
| GET | `/ins/decisions` | bearer | ins.manage | INS025 |  |
| GET | `/ins/decisions/review-due` | bearer | ins.manage | INS025 |  |
| GET | `/ins/decisions/<did>` | bearer | ins.manage | INS025 |  |
| PUT | `/ins/decisions/<did>/brief` | bearer | ins.manage | INS025 |  |
| POST | `/ins/decisions/<did>/analyse` | bearer | ins.manage | INS025 |  |
| POST | `/ins/decisions/<did>/decide` | bearer | ins.manage | INS025 |  |
| POST | `/ins/decisions/<did>/withdraw` | bearer | ins.manage | INS025 |  |
| GET | `/ins/decisions/<did>/record` | bearer | ins.manage | INS025 |  |
| GET | `/ins/import/kinds` | bearer | ins.manage | INS001 |  |
| GET | `/ins/import/template/<kind>` | bearer | ins.manage | INS001 |  |
| POST | `/ins/import/<kind>/plan` | bearer | ins.manage | INS001 |  |
| POST | `/ins/import/<kind>/apply` | bearer | ins.manage | INS001 |  |
| GET | `/ins/readiness` | bearer | ins.manage | INS001 |  |
| GET | `/ins/digest` | bearer | ins.use | INS001 |  |
| POST | `/ins/admin/maintenance` | bearer | ins.admin | INS001 |  |
| GET | `/ins/search` | bearer | ins.use | INS001, INS003 |  |
| POST | `/ins/questions/<qid>/escalate` | bearer | ins.use | INS012, INS018 |  |
| GET | `/ins/escalations/stats` | bearer | ins.analytics | INS012 |  |
| DELETE | `/ins/sessions/<sid>` | bearer | ins.use | INS001 |  |
| GET | `/ins/flood/blocked` | bearer | ins.admin | INS020 |  |
| DELETE | `/ins/flood/blocked/<uid>` | bearer | ins.admin | INS020 |  |
| GET | `/ins/starter` | bearer | ins.admin | INS001 |  |
| POST | `/ins/starter/seed` | bearer | ins.admin | INS001 |  |
| GET | `/ins/export/<kind>.csv` | bearer | ins.use | INS018 |  |
| GET | `/ins/exports` | bearer | ins.analytics | INS018 |  |

## sec service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| GET | `/sec/overview` | bearer | sec.officer | SEC016, SEC017, SEC029 |  |
| POST | `/sec/token` | **public** | - | SEC001 |  |
| POST | `/sec/tokens/revoke` | bearer | sec.use | SEC001 |  |
| POST | `/sec/users/<uid>/end-sessions` | bearer | sec.officer | SEC001 |  |
| POST | `/sec/users/<uid>/unlock` | bearer | sec.officer | SEC001 |  |
| GET | `/sec/auth/attempts` | bearer | sec.audit | SEC001 |  |
| GET | `/sec/auth/posture` | bearer | sec.officer | SEC001 |  |
| GET | `/sec/service-accounts` | bearer | sec.admin | SEC001 |  |
| POST | `/sec/service-accounts` | bearer | sec.admin | SEC001 |  |
| POST | `/sec/service-accounts/<sid>/rotate` | bearer | sec.admin | SEC001 |  |
| DELETE | `/sec/service-accounts/<sid>` | bearer | sec.admin | SEC001 |  |
| GET | `/sec/permissions` | bearer | sec.officer | SEC002, SEC003 |  |
| GET | `/sec/roles` | bearer | sec.officer | SEC002 |  |
| POST | `/sec/roles` | bearer | sec.officer | SEC002 |  |
| PUT | `/sec/roles/<name>` | bearer | sec.officer | SEC002 |  |
| DELETE | `/sec/roles/<name>` | bearer | sec.officer | SEC002 |  |
| POST | `/sec/assignments` | bearer | sec.officer | SEC003 |  |
| GET | `/sec/assignments` | bearer | sec.officer | SEC003 |  |
| DELETE | `/sec/assignments/<aid>` | bearer | sec.officer | SEC003 |  |
| GET | `/sec/users/<uid>/access` | bearer | sec.officer | SEC003 |  |
| GET | `/sec/users/<uid>/access/explain` | bearer | sec.officer | SEC003 |  |
| GET | `/sec/me/access` | bearer | sec.use | SEC003 |  |
| GET | `/sec/sod` | bearer | sec.officer | SEC003 |  |
| POST | `/sec/sod` | bearer | sec.officer | SEC003 |  |
| DELETE | `/sec/sod/<sid>` | bearer | sec.officer | SEC003 |  |
| GET | `/sec/sod/conflicts` | bearer | sec.officer | SEC003 |  |
| GET | `/sec/access-review` | bearer | sec.officer | SEC003 |  |
| GET | `/sec/isolation/visible` | bearer | sec.use | SEC004, SEC005 |  |
| GET | `/sec/isolation/coverage` | bearer | sec.officer | SEC004 |  |
| GET | `/sec/isolation/staff-exposure` | bearer | sec.officer | SEC005 |  |
| POST | `/sec/isolation/test` | bearer | sec.admin | SEC028 |  |
| GET | `/sec/classification` | bearer | sec.officer | SEC006 |  |
| PUT | `/sec/classification` | bearer | sec.officer | SEC006 |  |
| DELETE | `/sec/classification` | bearer | sec.officer | SEC006 |  |
| GET | `/sec/classification/catalogue` | bearer | sec.officer | SEC006 |  |
| GET | `/sec/classification/audit` | bearer | sec.officer | SEC006, SEC007 |  |
| POST | `/sec/classify` | bearer | sec.use | SEC006 |  |
| POST | `/sec/detect` | bearer | sec.use | SEC007 |  |
| POST | `/sec/redact` | bearer | sec.use | SEC008 |  |
| POST | `/sec/protect/prepare` | bearer | sec.use | SEC008 |  |
| GET | `/sec/data-map` | bearer | sec.officer | SEC008 |  |
| POST | `/sec/scan/injection` | bearer | sec.use | SEC009 |  |
| POST | `/sec/scan/document` | bearer | sec.use | SEC010 |  |
| POST | `/sec/isolate` | bearer | sec.use | SEC011 |  |
| GET | `/sec/quarantine` | bearer | sec.officer | SEC010, SEC011 |  |
| POST | `/sec/quarantine/<qid>` | bearer | sec.officer | SEC010, SEC011 |  |
| POST | `/sec/validate-output` | bearer | sec.use | SEC012 |  |
| GET | `/sec/tool-policies` | bearer | sec.officer | SEC013 |  |
| PUT | `/sec/tool-policies/<tool>` | bearer | sec.officer | SEC013 |  |
| DELETE | `/sec/tool-policies/<tool>` | bearer | sec.officer | SEC013 |  |
| POST | `/sec/tools/evaluate` | bearer | sec.use | SEC013 |  |
| GET | `/sec/tool-decisions` | bearer | sec.audit | SEC013 |  |
| GET | `/sec/keys` | bearer | sec.admin | SEC014 |  |
| POST | `/sec/keys/rotate` | bearer | sec.admin | SEC014 |  |
| POST | `/sec/keys/reencrypt` | bearer | sec.admin | SEC014 |  |
| GET | `/sec/keys/provider-audit` | bearer | sec.admin | SEC014 |  |
| GET | `/sec/secrets` | bearer | sec.admin | SEC015 |  |
| PUT | `/sec/secrets/<name>` | bearer | sec.admin | SEC015 |  |
| DELETE | `/sec/secrets/<name>` | bearer | sec.admin | SEC015 |  |
| GET | `/sec/secrets/due` | bearer | sec.admin | SEC015 |  |
| GET | `/sec/secrets/config-scan` | bearer | sec.admin | SEC015 |  |
| GET | `/sec/secrets/access-log` | bearer | sec.admin | SEC015 |  |
| GET | `/sec/audit` | bearer | sec.audit | SEC016 |  |
| GET | `/sec/audit/export.csv` | bearer | sec.audit | SEC016 |  |
| GET | `/sec/audit/verify` | bearer | sec.audit | SEC016 |  |
| GET | `/sec/audit/summary` | bearer | sec.audit | SEC016 |  |
| GET | `/sec/audit/coverage` | bearer | sec.audit | SEC016 |  |
| POST | `/sec/prompts/log` | bearer | sec.use | SEC026 |  |
| GET | `/sec/prompts` | bearer | sec.use | SEC026 |  |
| GET | `/sec/prompts/<pid>` | bearer | sec.use | SEC026 |  |
| GET | `/sec/prompts/<pid>/access` | bearer | sec.prompts.read | SEC026 |  |
| GET | `/sec/me/prompt-access` | bearer | sec.use | SEC026 |  |
| DELETE | `/sec/prompts` | bearer | sec.use | SEC026 |  |
| GET | `/sec/alerts` | bearer | sec.audit | SEC017 |  |
| POST | `/sec/alerts/<aid>` | bearer | sec.officer | SEC017 |  |
| POST | `/sec/monitor/scan` | bearer | sec.officer | SEC017 |  |
| GET | `/sec/monitor/dashboard` | bearer | sec.audit | SEC017 |  |
| GET | `/sec/retention/policies` | bearer | sec.officer | SEC018 |  |
| POST | `/sec/retention/policies` | bearer | sec.officer | SEC018 |  |
| POST | `/sec/retention/policies/<name>/enabled` | bearer | sec.officer | SEC018 |  |
| DELETE | `/sec/retention/policies/<name>` | bearer | sec.officer | SEC018 |  |
| POST | `/sec/retention/seed` | bearer | sec.officer | SEC018 |  |
| GET | `/sec/retention/plan` | bearer | sec.officer | SEC018 |  |
| POST | `/sec/retention/run` | bearer | sec.admin | SEC018 |  |
| GET | `/sec/holds` | bearer | sec.officer | SEC018, SEC019 |  |
| POST | `/sec/holds` | bearer | sec.officer | SEC018, SEC019 |  |
| DELETE | `/sec/holds/<hid>` | bearer | sec.officer | SEC018, SEC019 |  |
| POST | `/sec/deletions` | bearer | sec.use | SEC019 |  |
| GET | `/sec/deletions` | bearer | sec.use | SEC019 |  |
| GET | `/sec/deletions/<rid>` | bearer | sec.use | SEC019 |  |
| POST | `/sec/deletions/<rid>/decision` | bearer | sec.officer | SEC019 |  |
| POST | `/sec/deletions/<rid>/execute` | bearer | sec.officer | SEC019 |  |
| GET | `/sec/consent/purposes` | bearer | sec.use | SEC020 |  |
| PUT | `/sec/consent/purposes/<key>` | bearer | sec.officer | SEC020 |  |
| GET | `/sec/me/consents` | bearer | sec.use | SEC020 |  |
| POST | `/sec/consent/<key>/grant` | bearer | sec.use | SEC020 |  |
| POST | `/sec/consent/<key>/withdraw` | bearer | sec.use | SEC020 |  |
| GET | `/sec/consent/history` | bearer | sec.use | SEC020 |  |
| GET | `/sec/consent/coverage` | bearer | sec.officer | SEC020 |  |
| GET | `/sec/policies` | bearer | sec.use | SEC021 |  |
| POST | `/sec/policies` | bearer | sec.officer | SEC021 |  |
| GET | `/sec/policies/<key>` | bearer | sec.use | SEC021 |  |
| POST | `/sec/policies/<key>/versions` | bearer | sec.officer | SEC021 |  |
| POST | `/sec/policies/<key>/publish` | bearer | sec.officer | SEC021 |  |
| POST | `/sec/policies/<key>/accept` | bearer | sec.use | SEC021 |  |
| GET | `/sec/me/policies/pending` | bearer | sec.use | SEC021 |  |
| GET | `/sec/policies/<key>/acceptance` | bearer | sec.officer | SEC021 |  |
| GET | `/sec/providers` | bearer | sec.officer | SEC022 |  |
| PUT | `/sec/providers/<name>` | bearer | sec.admin | SEC022 |  |
| GET | `/sec/providers/audit` | bearer | sec.officer | SEC022 |  |
| POST | `/sec/providers/gate` | bearer | sec.use | SEC022 |  |
| POST | `/sec/incidents` | bearer | sec.use | SEC023 |  |
| GET | `/sec/incidents` | bearer | sec.use | SEC023 |  |
| GET | `/sec/incidents/stats` | bearer | sec.officer | SEC023 |  |
| GET | `/sec/incidents/<iid>` | bearer | sec.use | SEC023 |  |
| PATCH | `/sec/incidents/<iid>` | bearer | sec.officer | SEC023 |  |
| POST | `/sec/incidents/<iid>/transition` | bearer | sec.officer | SEC023 |  |
| POST | `/sec/incidents/<iid>/notification` | bearer | sec.officer | SEC023 |  |
| POST | `/sec/incidents/<iid>/comments` | bearer | sec.use | SEC023 |  |
| GET | `/sec/tests/suites` | bearer | sec.officer | SEC024 |  |
| POST | `/sec/tests/run` | bearer | sec.officer | SEC024 |  |
| POST | `/sec/tests/cases` | bearer | sec.officer | SEC024 |  |
| GET | `/sec/tests/history` | bearer | sec.officer | SEC024 |  |
| GET | `/sec/tests/regressions` | bearer | sec.officer | SEC024 |  |
| POST | `/sec/compliance/report` | bearer | sec.officer | SEC025 |  |
| GET | `/sec/compliance/reports` | bearer | sec.officer | SEC025 |  |
| GET | `/sec/compliance/reports/<rid>` | bearer | sec.officer | SEC025 |  |
| POST | `/sec/backups` | bearer | sec.admin | SEC027 |  |
| GET | `/sec/backups` | bearer | sec.admin | SEC027 |  |
| POST | `/sec/backups/<bid>/verify` | bearer | sec.admin | SEC027 |  |
| GET | `/sec/backups/<bid>/download` | bearer | sec.admin | SEC027 |  |
| POST | `/sec/backups/prune` | bearer | sec.admin | SEC027 |  |
| GET | `/sec/backups/audit-folder` | bearer | sec.admin | SEC027 |  |
| GET | `/sec/governance` | bearer | sec.officer | SEC029 |  |
| POST | `/sec/governance/assess` | bearer | sec.use | SEC029 |  |
| POST | `/sec/governance` | bearer | sec.officer | SEC029 |  |
| POST | `/sec/governance/seed` | bearer | sec.officer | SEC029 |  |
| GET | `/sec/governance/<key>` | bearer | sec.officer | SEC029 |  |
| POST | `/sec/governance/<key>/dpia` | bearer | sec.officer | SEC029 |  |
| POST | `/sec/governance/<key>/decision` | bearer | sec.officer | SEC029 |  |
| POST | `/sec/governance/<key>/retire` | bearer | sec.officer | SEC029 |  |
| GET | `/sec/oversight/rules` | bearer | sec.officer | SEC030 |  |
| PUT | `/sec/oversight/rules/<key>` | bearer | sec.admin | SEC030 |  |
| POST | `/sec/oversight/require` | bearer | sec.use | SEC030 |  |
| GET | `/sec/oversight/queue` | bearer | sec.use | SEC030 |  |
| POST | `/sec/oversight/items/<iid>/decision` | bearer | sec.use | SEC030 |  |
| GET | `/sec/oversight/stats` | bearer | sec.officer | SEC030 |  |

## intg service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| GET | `/intg/connectors` | bearer | intg.read | INTG001, INTG002 |  |
| PUT | `/intg/connectors/<name>` | bearer | intg.admin | INTG001, INTG002 |  |
| GET | `/intg/connectors/<name>` | bearer | intg.read | INTG001, INTG002 |  |
| DELETE | `/intg/connectors/<name>` | bearer | intg.admin | INTG001, INTG002 |  |
| POST | `/intg/connectors/<name>/test` | bearer | intg.admin | INTG001, INTG002, INTG020 |  |
| POST | `/intg/signing/sign` | bearer | intg.admin | INTG021 |  |
| POST | `/intg/sso/login` | **public** | - | INTG003 |  |
| POST | `/intg/sso/logout` | bearer | intg.sync | INTG003 |  |
| GET | `/intg/sso/sessions` | bearer | intg.read | INTG003 |  |
| GET | `/intg/role-map` | bearer | intg.read | INTG003, INTG008 |  |
| PUT | `/intg/role-map/<portal_role>` | bearer | intg.admin | INTG003, INTG008 |  |
| POST | `/intg/sync/<name>/run` | bearer | intg.sync | INTG004, INTG005, INTG006, INTG007, INTG008, INTG009, INTG010, INTG011, INTG012, INTG013, INTG014 |  |
| POST | `/intg/sync/<name>/reset-cursor` | bearer | intg.admin | INTG004, INTG005, INTG006, INTG007, INTG008, INTG009, INTG010, INTG011, INTG012, INTG013, INTG014 |  |
| GET | `/intg/sync/runs` | bearer | intg.read | INTG004 |  |
| GET | `/intg/sync/status` | bearer | intg.read | INTG004 |  |
| GET | `/intg/role-changes` | bearer | intg.read | INTG008 |  |
| GET | `/intg/me/profile` | bearer | intg.use | INTG005, INTG006, INTG007 |  |
| GET | `/intg/profiles` | bearer | intg.read | INTG005, INTG006, INTG007 |  |
| GET | `/intg/profiles/stats` | bearer | intg.read | INTG005, INTG006, INTG007 |  |
| GET | `/intg/users/<uid>/profile` | bearer | intg.use | INTG005, INTG006, INTG007 |  |
| GET | `/intg/resources` | bearer | intg.use | INTG012 |  |
| GET | `/intg/me/timetable` | bearer | intg.use | INTG014 |  |
| GET | `/intg/me/next-class` | bearer | intg.use | INTG014 |  |
| GET | `/intg/timetable` | bearer | intg.use | INTG014 |  |
| GET | `/intg/timetable/conflicts` | bearer | intg.read | INTG014 |  |
| GET | `/intg/timetable/free-venues` | bearer | intg.read | INTG014 |  |
| GET | `/intg/timetable.ics` | bearer | intg.use | INTG014 |  |
| POST | `/intg/support/forward` | bearer | intg.sync | INTG015 |  |
| POST | `/intg/support/pull` | bearer | intg.sync | INTG015 |  |
| GET | `/intg/support/links` | bearer | intg.read | INTG015 |  |
| GET | `/intg/me/records/<kind>` | bearer | intg.use | INTG016 |  |
| GET | `/intg/users/<uid>/records/<kind>` | bearer | intg.sync | INTG016 |  |
| DELETE | `/intg/me/records/cache` | bearer | intg.use | INTG016 |  |
| POST | `/intg/me/records/ask` | bearer | intg.use | INTG016 |  |
| GET | `/intg/me/notifications` | bearer | intg.use | INTG017 |  |
| POST | `/intg/me/notifications/<nid>/read` | bearer | intg.use | INTG017 |  |
| POST | `/intg/notifications/send` | bearer | intg.sync | INTG017 |  |
| POST | `/intg/notifications/bulk` | bearer | intg.sync | INTG017 |  |
| GET | `/intg/notifications/stats` | bearer | intg.read | INTG017 |  |
| POST | `/intg/reports/build` | bearer | intg.read | INTG018, INTG019 |  |
| GET | `/intg/reports` | bearer | intg.read | INTG018, INTG019 |  |
| GET | `/intg/reports/<rid>` | bearer | intg.read | INTG018, INTG019 |  |
| POST | `/intg/reports/<rid>/push` | bearer | intg.sync | INTG018, INTG019 |  |
| GET | `/intg/health` | bearer | intg.read | INTG020 |  |
| POST | `/intg/health/check` | bearer | intg.sync | INTG020 |  |
| GET | `/intg/health/<name>/history` | bearer | intg.read | INTG020 |  |
| GET | `/intg/versions` | bearer | intg.use | INTG022 |  |
| GET | `/intg/versions/usage` | bearer | intg.read | INTG022 |  |
| POST | `/intg/webhooks/<connector>` | **public** | - | INTG023, INTG021 |  |
| GET | `/intg/webhooks` | bearer | intg.read | INTG023 |  |
| GET | `/intg/webhooks/stats` | bearer | intg.read | INTG023 |  |
| POST | `/intg/webhooks/<wid>/replay` | bearer | intg.admin | INTG023 |  |
| GET | `/intg/outbox` | bearer | intg.read | INTG024 |  |
| GET | `/intg/outbox/stats` | bearer | intg.read | INTG024 |  |
| GET | `/intg/degraded` | bearer | intg.use | INTG024 |  |
| POST | `/intg/outbox/process` | bearer | intg.sync | INTG024 |  |
| POST | `/intg/outbox/retry-dead` | bearer | intg.admin | INTG024 |  |
| POST | `/intg/outbox/recover` | bearer | intg.admin | INTG024 |  |
| GET | `/intg/outbox/<oid>` | bearer | intg.read | INTG024 |  |
| POST | `/intg/outbox/<oid>/retry` | bearer | intg.admin | INTG024 |  |
| POST | `/intg/outbox/<oid>/discard` | bearer | intg.admin | INTG024 |  |
| GET | `/intg/audit` | bearer | intg.read | INTG025 |  |
| GET | `/intg/audit/trace/<cid>` | bearer | intg.read | INTG025 |  |
| GET | `/intg/audit/verify` | bearer | intg.read | INTG025 |  |
| GET | `/intg/audit/stats` | bearer | intg.read | INTG025 |  |
| GET | `/intg/audit/export.csv` | bearer | intg.admin | INTG025 |  |

## adm service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| GET | `/adm/overview` | bearer | adm.use | ADM001 |  |
| GET | `/adm/usage` | bearer | adm.use | ADM012 |  |
| GET | `/adm/cost` | bearer | adm.use | ADM013 |  |
| GET | `/adm/performance` | bearer | adm.use | ADM014 |  |
| GET | `/adm/errors` | bearer | adm.use | ADM015 |  |
| PATCH | `/adm/errors/exceptions/<eid>` | bearer | adm.admin | ADM015 |  |
| GET | `/adm/health` | bearer | adm.use | ADM016 |  |
| GET | `/adm/audit` | bearer | adm.use | ADM017 |  |
| GET | `/adm/users` | bearer | adm.use | ADM003 |  |
| GET | `/adm/users/stats` | bearer | adm.use | ADM003 |  |
| GET | `/adm/users/dormant` | bearer | adm.use | ADM003 |  |
| POST | `/adm/users` | bearer | adm.admin | ADM003 |  |
| GET | `/adm/users/<uid>` | bearer | adm.use | ADM003 |  |
| GET | `/adm/users/<uid>/role-preview` | bearer | adm.use | ADM004 |  |
| PATCH | `/adm/users/<uid>` | bearer | adm.admin | ADM003, ADM004 |  |
| POST | `/adm/users/bulk` | bearer | adm.admin | ADM003 |  |
| POST | `/adm/users/<uid>/notes` | bearer | adm.admin | ADM003 |  |
| GET | `/adm/roles` | bearer | adm.use | ADM004 |  |
| GET | `/adm/roles/matrix` | bearer | adm.use | ADM004, ADM005 |  |
| GET | `/adm/roles/compare` | bearer | adm.use | ADM004 |  |
| GET | `/adm/permissions` | bearer | adm.use | ADM005 |  |
| GET | `/adm/permissions/high-risk` | bearer | adm.use | ADM005 |  |
| GET | `/adm/permissions/<perm>/holders` | bearer | adm.use | ADM005 |  |
| GET | `/adm/providers` | bearer | adm.use | ADM006 |  |
| PATCH | `/adm/providers/<pid>` | bearer | adm.admin | ADM006 |  |
| POST | `/adm/providers/<pid>/discover` | bearer | adm.admin | ADM006 |  |
| GET | `/adm/models` | bearer | adm.use | ADM007 |  |
| PATCH | `/adm/models/<mid>` | bearer | adm.admin | ADM007 |  |
| PUT | `/adm/models/<mid>/enabled` | bearer | adm.admin | ADM007 |  |
| GET | `/adm/models/by-name/<name>/versions` | bearer | adm.use | ADM007 |  |
| GET | `/adm/keys` | bearer | adm.admin | ADM008 |  |
| GET | `/adm/keys/expiring` | bearer | adm.admin | ADM008 |  |
| PUT | `/adm/keys/<pid>` | bearer | adm.admin | ADM008 |  |
| DELETE | `/adm/keys/<pid>` | bearer | adm.admin | ADM008 |  |
| GET | `/adm/modules` | bearer | adm.use | ADM009 |  |
| GET | `/adm/modules/<name>` | bearer | adm.use | ADM009, ADM010 |  |
| PUT | `/adm/modules/<name>/enabled` | bearer | adm.admin | ADM009, ADM010, ADM011 |  |
| POST | `/adm/features/<feature>/activate` | bearer | adm.admin | ADM010 |  |
| POST | `/adm/features/<feature>/deactivate` | bearer | adm.admin | ADM011 |  |
| GET | `/adm/features/history` | bearer | adm.use | ADM010, ADM011 |  |
| GET | `/adm/features/<feature>/dependents` | bearer | adm.use | ADM011 |  |
| GET | `/adm/knowledge` | bearer | adm.use | ADM018 |  |
| GET | `/adm/documents` | bearer | adm.use | ADM019 |  |
| POST | `/adm/documents/archive` | bearer | adm.admin | ADM019 |  |
| POST | `/adm/moderation/reports` | bearer | adm.report | ADM020 |  |
| GET | `/adm/moderation/mine/views` | bearer | adm.report | ADM020 |  |
| GET | `/adm/moderation/queue` | bearer | adm.moderate | ADM020 |  |
| GET | `/adm/moderation/stats` | bearer | adm.use | ADM020 |  |
| POST | `/adm/moderation/<mid>/view` | bearer | adm.moderate | ADM020 |  |
| POST | `/adm/moderation/<mid>/decision` | bearer | adm.moderate | ADM020 |  |
| GET | `/adm/feedback` | bearer | adm.use | ADM021 |  |
| GET | `/adm/feedback/queue` | bearer | adm.moderate | ADM021 |  |
| POST | `/adm/feedback/<fid>/review` | bearer | adm.moderate | ADM021 |  |
| GET | `/adm/evaluations` | bearer | adm.use | ADM022 |  |
| GET | `/adm/evaluations/suites` | bearer | adm.use | ADM022 |  |
| GET | `/adm/evaluations/suites/<name>` | bearer | adm.use | ADM022 |  |
| PUT | `/adm/evaluations/suites/<name>` | bearer | adm.moderate | ADM022 |  |
| DELETE | `/adm/evaluations/suites/<name>` | bearer | adm.moderate | ADM022 |  |
| POST | `/adm/evaluations/run` | bearer | adm.moderate | ADM022 |  |
| POST | `/adm/evaluations/compare` | bearer | adm.moderate | ADM022 |  |
| GET | `/adm/evaluations/history` | bearer | adm.use | ADM022 |  |
| GET | `/adm/evaluations/regressions` | bearer | adm.use | ADM022 |  |
| GET | `/adm/evaluations/gate` | bearer | adm.use | ADM022 |  |
| GET | `/adm/prompts` | bearer | adm.use | ADM023 |  |
| POST | `/adm/prompts` | bearer | adm.admin | ADM023 |  |
| GET | `/adm/prompts/<key>` | bearer | adm.use | ADM023 |  |
| POST | `/adm/prompts/<key>/versions` | bearer | adm.admin | ADM023 |  |
| POST | `/adm/prompts/<key>/approve` | bearer | adm.moderate | ADM023 |  |
| POST | `/adm/prompts/<key>/rollback` | bearer | adm.admin | ADM023 |  |
| GET | `/adm/prompts/<key>/diff` | bearer | adm.use | ADM023 |  |
| POST | `/adm/prompts/<key>/render` | bearer | adm.use | ADM023 |  |
| GET | `/adm/logs` | bearer | adm.use | ADM024 |  |
| GET | `/adm/logs/tail` | bearer | adm.use | ADM024 |  |
| GET | `/adm/logs/stats` | bearer | adm.use | ADM024 |  |
| GET | `/adm/logs/signatures` | bearer | adm.use | ADM024 |  |
| PUT | `/adm/logs/signatures` | bearer | adm.admin | ADM024 |  |
| GET | `/adm/logs/burst` | bearer | adm.use | ADM024 |  |
| GET | `/adm/logs/trace` | bearer | adm.use | ADM024 |  |
| GET | `/adm/logs/export` | bearer | adm.admin | ADM024 |  |
| GET | `/adm/backups` | bearer | adm.use | ADM025 |  |
| GET | `/adm/backups/status` | bearer | adm.use | ADM025 |  |
| GET | `/adm/backups/runs` | bearer | adm.use | ADM025 |  |
| POST | `/adm/backups/run` | bearer | adm.admin | ADM025 |  |
| POST | `/adm/backups/<bid>/verify` | bearer | adm.admin | ADM025 |  |
| POST | `/adm/backups/<bid>/drill` | bearer | adm.admin | ADM025 |  |
| GET | `/adm/backups/<bid>/runbook` | bearer | adm.admin | ADM025 |  |
| POST | `/adm/backups/retention` | bearer | adm.admin | ADM025 |  |
| GET | `/adm/maintenance/notice` | bearer | adm.report | ADM026 |  |
| GET | `/adm/maintenance` | bearer | adm.use | ADM026 |  |
| GET | `/adm/maintenance/stats` | bearer | adm.use | ADM026 |  |
| GET | `/adm/maintenance/preflight` | bearer | adm.use | ADM026 |  |
| GET | `/adm/maintenance/slots` | bearer | adm.use | ADM026 |  |
| POST | `/adm/maintenance` | bearer | adm.admin | ADM026 |  |
| POST | `/adm/maintenance/emergency` | bearer | adm.admin | ADM026 |  |
| GET | `/adm/maintenance/<mid>` | bearer | adm.use | ADM026 |  |
| GET | `/adm/maintenance/<mid>/preflight` | bearer | adm.use | ADM026 |  |
| POST | `/adm/maintenance/<mid>/start` | bearer | adm.admin | ADM026 |  |
| POST | `/adm/maintenance/<mid>/complete` | bearer | adm.admin | ADM026 |  |
| POST | `/adm/maintenance/<mid>/cancel` | bearer | adm.admin | ADM026 |  |
| POST | `/adm/maintenance/<mid>/extend` | bearer | adm.admin | ADM026 |  |
| GET | `/adm/register/summary` | bearer | adm.use | ADM027 |  |
| GET | `/adm/register/modules` | bearer | adm.use | ADM027 |  |
| GET | `/adm/register/features` | bearer | adm.use | ADM027 |  |
| GET | `/adm/register/features/<code>` | bearer | adm.use | ADM027 |  |
| GET | `/adm/register/blockers` | bearer | adm.use | ADM027 |  |
| GET | `/adm/register/gate` | bearer | adm.use | ADM027 |  |
| GET | `/adm/register/drift` | bearer | adm.use | ADM027 |  |
| GET | `/adm/register/export` | bearer | adm.use | ADM027 |  |
| GET | `/adm/dependencies` | bearer | adm.use | ADM028 |  |
| GET | `/adm/dependencies/packages` | bearer | adm.use | ADM028 |  |
| GET | `/adm/dependencies/degradations` | bearer | adm.use | ADM028 |  |
| GET | `/adm/dependencies/external` | bearer | adm.use | ADM028 |  |
| GET | `/adm/dependencies/black` | bearer | adm.use | ADM028 |  |
| GET | `/adm/dependencies/offline` | bearer | adm.use | ADM028 |  |
| GET | `/adm/config/settings` | bearer | adm.use | ADM002 |  |
| GET | `/adm/config/settings/problems` | bearer | adm.use | ADM002 |  |
| GET | `/adm/config/settings/recent` | bearer | adm.use | ADM002 |  |
| POST | `/adm/config/settings/preview` | bearer | adm.use | ADM002 |  |
| POST | `/adm/config/settings/batch` | bearer | adm.admin | ADM002 |  |
| GET | `/adm/config/settings/<key>` | bearer | adm.use | ADM002 |  |
| PUT | `/adm/config/settings/<key>` | bearer | adm.admin | ADM002 |  |
| POST | `/adm/config/settings/<key>/reset` | bearer | adm.admin | ADM002 |  |
| POST | `/adm/config/settings/<key>/rollback` | bearer | adm.admin | ADM002 |  |
| GET | `/adm/config/settings/<key>/diff` | bearer | adm.use | ADM002 |  |
| POST | `/adm/config/export` | bearer | adm.admin | ADM029 |  |
| GET | `/adm/config/exports` | bearer | adm.admin | ADM029 |  |
| POST | `/adm/config/check` | bearer | adm.admin | ADM029 |  |
| POST | `/adm/config/diff` | bearer | adm.admin | ADM029 |  |
| POST | `/adm/config/import/plan` | bearer | adm.admin | ADM029 |  |
| POST | `/adm/config/import/apply` | bearer | adm.admin | ADM029 |  |
| GET | `/adm/reports` | bearer | adm.use | ADM030 |  |
| POST | `/adm/reports` | bearer | adm.use | ADM030 |  |
| GET | `/adm/reports/compare` | bearer | adm.use | ADM030 |  |
| GET | `/adm/reports/trend` | bearer | adm.use | ADM030 |  |
| GET | `/adm/reports/<rid>` | bearer | adm.use | ADM030 |  |
| GET | `/adm/reports/<rid>/download` | bearer | adm.use | ADM030 |  |

## ops service

| Method | Path | Auth | Permission | Feature codes | Notes |
|---|---|---|---|---|---|
| GET | `/ops/overview` | bearer | ops.read | OPS009 |  |
| GET | `/ops/metrics` | bearer | ops.read | OPS009, OPS015 |  |
| GET | `/ops/performance` | bearer | ops.read | OPS010 |  |
| GET | `/ops/api` | bearer | ops.read | OPS015 |  |
| GET | `/ops/api/routes` | bearer | ops.read | OPS015 |  |
| GET | `/ops/resources` | bearer | ops.read | OPS017 |  |
| GET | `/ops/resources/history` | bearer | ops.read | OPS017 |  |
| POST | `/ops/resources/sample` | bearer | ops.admin | OPS017 |  |
| GET | `/ops/logs` | bearer | ops.read | OPS011 |  |
| GET | `/ops/logs/tail` | bearer | ops.read | OPS011 |  |
| GET | `/ops/logs/stats` | bearer | ops.read | OPS011 |  |
| GET | `/ops/logs/levels` | bearer | ops.read | OPS011 |  |
| PUT | `/ops/logs/levels` | bearer | ops.admin | OPS011 |  |
| GET | `/ops/logs/request/<rid>` | bearer | ops.read | OPS011 |  |
| GET | `/ops/logs/export` | bearer | ops.admin | OPS011 |  |
| POST | `/ops/logs/prune` | bearer | ops.admin | OPS011 |  |
| GET | `/ops/alerts` | bearer | ops.read | OPS009, OPS013, OPS014, OPS016 |  |
| GET | `/ops/alerts/summary` | bearer | ops.read | OPS009, OPS013, OPS014, OPS016 |  |
| POST | `/ops/alerts/evaluate` | bearer | ops.admin | OPS009, OPS013, OPS014, OPS016 |  |
| POST | `/ops/alerts/<aid>/acknowledge` | bearer | ops.admin | OPS013, OPS014 |  |
| GET | `/ops/scaling/nodes` | bearer | ops.read | OPS018 |  |
| GET | `/ops/scaling/state` | bearer | ops.read | OPS018 |  |
| POST | `/ops/scaling/capacity` | bearer | ops.read | OPS018 |  |
| POST | `/ops/scaling/drain` | bearer | ops.admin | OPS018 |  |
| DELETE | `/ops/scaling/nodes/<node>` | bearer | ops.admin | OPS018 |  |
| GET | `/ops/scaling/leases/<name>` | bearer | ops.read | OPS018 |  |
| GET | `/ops/dependencies/manifests` | bearer | ops.read | OPS002 |  |
| GET | `/ops/dependencies/lock` | bearer | ops.read | OPS002 |  |
| POST | `/ops/dependencies/lock` | bearer | ops.admin | OPS002 |  |
| GET | `/ops/dependencies/lock/verify` | bearer | ops.read | OPS002 |  |
| GET | `/ops/dependencies/tree/<package>` | bearer | ops.read | OPS002 |  |
| GET | `/ops/dependencies/connectivity` | bearer | ops.read | OPS004 |  |
| GET | `/ops/dependencies/wheelhouse` | bearer | ops.read | OPS004 |  |
| GET | `/ops/dependencies/offline` | bearer | ops.read | OPS004 |  |
| GET | `/ops/dependencies/health` | bearer | ops.read | OPS005 |  |
| GET | `/ops/migrations` | bearer | ops.read | OPS006 |  |
| GET | `/ops/migrations/plan` | bearer | ops.read | OPS006 |  |
| GET | `/ops/migrations/history` | bearer | ops.read | OPS006 |  |
| GET | `/ops/migrations/portability` | bearer | ops.read | OPS006 |  |
| POST | `/ops/migrations/rehearse` | bearer | ops.admin | OPS006 |  |
| POST | `/ops/migrations/apply` | bearer | ops.admin | OPS006 |  |
| POST | `/ops/migrations/rollback` | bearer | ops.admin | OPS006 |  |
| POST | `/ops/recovery/stage` | bearer | ops.admin | OPS008 |  |
| GET | `/ops/recovery/staging` | bearer | ops.read | OPS008 |  |
| POST | `/ops/recovery/staging/clear` | bearer | ops.admin | OPS008 |  |
| GET | `/ops/dr/scenarios` | bearer | ops.read | OPS026 |  |
| GET | `/ops/dr/scenarios/<key>` | bearer | ops.read | OPS026 |  |
| GET | `/ops/dr/plan` | bearer | ops.read | OPS026 |  |
| GET | `/ops/dr/readiness` | bearer | ops.read | OPS026 |  |
| GET | `/ops/dr/drills` | bearer | ops.read | OPS026 |  |
| POST | `/ops/dr/drills` | bearer | ops.admin | OPS026 |  |
| POST | `/ops/dr/drills/<did>/steps/<n>` | bearer | ops.admin | OPS026 |  |
| POST | `/ops/dr/drills/<did>/finish` | bearer | ops.admin | OPS026 |  |
| POST | `/ops/deployment/dockerfile` | bearer | ops.read | OPS019 |  |
| POST | `/ops/deployment/compose` | bearer | ops.read | OPS019 |  |
| POST | `/ops/deployment/environment` | bearer | ops.read | OPS020, OPS021 |  |
| POST | `/ops/deployment/env-template` | bearer | ops.read | OPS021 |  |
| GET | `/ops/deployment/live` | bearer | ops.read | OPS020, OPS021 |  |
| GET | `/ops/deployment/profiles` | bearer | ops.read | OPS020, OPS021 |  |
| POST | `/ops/deployment/compare` | bearer | ops.read | OPS020, OPS021 |  |
| GET | `/ops/deployment/guide` | bearer | ops.read | OPS025 |  |
| GET | `/ops/loadtests/scenarios` | bearer | ops.read | OPS024 |  |
| POST | `/ops/loadtests` | bearer | ops.admin | OPS024 |  |
| GET | `/ops/loadtests` | bearer | ops.read | OPS024 |  |
| GET | `/ops/loadtests/<lid>` | bearer | ops.read | OPS024 |  |
| POST | `/ops/readiness` | bearer | ops.read | OPS030 |  |
| GET | `/ops/readiness/history` | bearer | ops.read | OPS030 |  |
| GET | `/ops/readiness/compare` | bearer | ops.read | OPS030 |  |
| GET | `/ops/readiness/<aid>` | bearer | ops.read | OPS030 |  |
| GET | `/ops/readiness/<aid>/download` | bearer | ops.read | OPS030 |  |
