# Batch A40
72 features built, each with its own service: 52 blue (traced UI -> route -> service -> rules, rules unit-tested), 20 black (CAL022/023, PERF001/002/007/014-018/031/034/038, UX009/010/011/014/021/022/023: need a browser, k6, a live provider or infra).
Tests: backend/tests/lms-a40.test.ts (8 pass). Not run here: full tsc, DB migrations, browser. Checks: ops-configs 0 mismatches, prisma-fields 0, UI audits 0 (dialogs, terminology, guarded forms).
Fixes along the way: appeals eligibility now enforced on exam appeals; dialogs got aria/Esc/focus handling; "Sign-in" wording; Course.publishedAt; report retry and filter-error handling.
