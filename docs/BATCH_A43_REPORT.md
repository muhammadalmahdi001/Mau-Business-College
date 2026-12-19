# Batch A43 report

Scope: 75 register rows (CNT 33, LIVE 22, MOB 20), each with its own service, 3 routers (241 endpoints), 37 models, 3 rules files, a generated staff console, a browser helper and banner component.
Marked: 62 blue, 12 black (LIVE007/008/009/013/031/033, MOB008/012/014/021/023/024), LIVE015 left Partial because the drawing canvas component is not built (API, op log and replay are).
Checks run: 52 new tests (46 rules, 6 wiring) pass; full backend suite 1475+ pass, remaining failures are older and listed in CODEMAP; A43 files type-check clean; migration applied on PostgreSQL 16 (37 tables); OpenAPI regenerated.
Not run: any service against a database (no Prisma engine), anything in a browser, any live provider.
Bugs fixed on the way: table markdown lost its separator row (alignment dropped); sanitiser stripped alignment styles; two A42 files I had overwritten by name were restored and mine renamed; media URLs pointed at a route that does not exist; A42 public routes were missing from the guard allow-list.
