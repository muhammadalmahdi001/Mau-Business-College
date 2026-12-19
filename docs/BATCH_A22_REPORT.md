# Batch A22 report

**Blue rows: 661 -> 680 (+19).** Below the 60-80 target. Not compiled, not run against a database. Tests: 124 pass in the A22/A21/A20/integration/iam/api-shape groups; `release-preflight` passes.

Rows marked: APL001 QA017 DEV006 INTG042 PRV004 GOV004 GOV018 GOV009 SRCH003 SRCH004 SRCH013 SRCH021 SRCH022 TRN006 TRN007 TRN010 TRN011 TRN016 TRN026. The six TRN rows rest on ownership-gate and endpoint-existence checks, not on exercising each feature; they are the weakest of the batch.

## Built
- APL001: reviewer-conflict rule; appeals role-gate alignment (finance on UI, QA/inspector read on API).
- QA017: course-evaluation read roles aligned between page and API.
- DEV006: admin form + routes + `integration.lab` setting for the Lab URL; scheduler no longer depends on the env var.
- PRV004/GOV004/GOV018: classifier gaps (licence numbers, user agent, statutory ids) + schema-wide test.
- GOV009: single source for retention cut-offs; endpoint reports a switched-off scheduler.
- SRCH013/003: trainer scope on KB chunk search; access-filtered lesson hits in global search; restricted library hits labelled.
- New `scripts/check-ui-api.py` (UI endpoint vs OpenAPI check; 0 mismatches).

## Not done
REG*, PRV001/006, GOV007, FDB020, TRN005/023/033/034/035/041, PORT*, CER*, GAM*, STU*, AI*, INT*, UX*, TST*. See NEXT_BATCH.md.
## Migrations
None.
