# Code map (updated in batch B9)

Repo root: `backend/` (Express + Prisma + TypeScript, ESM) and `frontend/` (React + Vite). Older rules are in `CLAUDE.md`.

## Where things live
- Routers: `backend/src/routes/*.ts`, mounted in `backend/src/index.ts`. Use `ep(router, method, path, roles[], zodSchema|null, handler({actor,id,body,q,req,res}), status?)` from `routes/a33-route-kit.ts`. `id` is only `req.params.id`; other params via `req.params`. For text or CSV: `res.type(...).send(t); return undefined as never`.
- Services and rules: `backend/src/lib/`. One service per feature; pure rules in `-rules.ts` (no prisma). Helpers: `lib/gov-common.ts` (`audit`, `fail`, `notify`, `people`, `nameOf`), `lib/b6-util.ts` (`may`, `nextCode`, `clean`, date helpers), `lib/b6-org.ts` (`seatOf`, `canActAsManager` for employer users).
- Schema: `backend/prisma/schema.prisma`. B6 models come from `backend/prisma/fragments/b6-*.prisma` via `python3 scripts/b6-assemble.py` (migration `20270801110000_b6_portal_extension`; simple models only).
- Frontend: screens in `frontend/src/components/portal/<area>/`. Kits: `ui51` (`useGet`, `Loaded`, `Tabs`), `ui56` (`Field`, `Check`, `Figure`), `ui57` (`PageHeader`, `Banner`, `DataTable`, `ToneBadge`; Tone is ok|warn|danger|neutral), `b3shared` (`ActionButton`, `SelectField`, `NumberBox` string-valued), `b6shared/b6kit` (`useDo`, `Item`, `ReasonAction`, `Stat`, `FactorPicker`).
- Wiring: write `docs/b6-wiring/<area>.json`, run `python3 -I scripts/b6-wire.py` (edits index.ts, App.tsx, link files, role-access.ts, route test). Check that the path is not already used by an earlier batch (an existing path is silently skipped).
- Typecheck: backend `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit` (about 2.5 min); frontend `npx tsc --noEmit -p .`, `npx vitest run`, `npx vite build`. Then `node backend/scripts/gen-openapi.mjs` and `check-migrations.mjs`.

## Running it for real
- Engine-less Prisma 6.19 with `PRISMA_PG_ADAPTER=1`; PostgreSQL 16 on port 5439 (a container restart kills it: remove `postmaster.pid`, start as the postgres user). Seeds: `b4-seed.ts`, `b5-seed.ts`, `b6-seed.ts`. Logins `<role lower case>@b4.test`, password in `b4-seed.ts`. There is no HOD or LIBRARIAN user (the real role is DEPARTMENT_HEAD).
- Flows: `backend/scripts/b{4,5,6}-flows-*.ts` with `b4-lib.ts` (`check`, `call`, `report`; `as()` accepts a full email). Not idempotent: rebuild the database between runs. Env: `DATABASE_URL=postgresql://postgres@localhost:5439/mau JWT_SECRET=... PORT=4040 RETENTION_SWEEP_ENABLED=false`.
- Browser sweep: `VITE_API_PROXY=http://localhost:4040 npx vite preview --port 4173`, token in `localStorage["kvbdtc_token"]`. Font requests fail in the sandbox; ignore.

## Modules
- B2 to B5: see `docs/B5_BATCH_NOTES.md` and earlier notes.
- B7: `lib/b7-{tdr,ocp,rqc,prc,eqm,acv,evr}` (quality), `b7-{spl,cld,ccl,cst}` (counselling), `b7-{env,vxp,efb,vfu,aac}` (attachment), `b7-{car,alw,odm,tev,fap,tta,ttl}` (TVETA/CDACC). Routers `registry-b7-{qa,cnl,att,tvc}`. Schema fragments `backend/prisma/fragments/b7-*.prisma` + `b7-alter.sql`; rebuild with `scripts/b7-assemble.py`, then `backend/scripts/b7-reapply.sh`. Flows `backend/scripts/b7-flows-{qa,cnl,att,tvc,extra}.ts` with `b7-fixtures.ts`. Frontend `components/portal/b7{shared,qa,cnl,att,tvc}/`.
- B6: `lib/b6-{pref,srv,msg,ret,alu,emp}` (portal engines), `b6-{lbs,dpa,ven,rvw}` (data protection), `b6-{tls,pat,sec,ina,cmp}` (ICT/IAM), `b6-{obj,dln,ode}` (quality), `b6-{agr,lgr,out}` (attachment). Routers `registry-b6-{pref,srv,msg,ret,alu,emp,dpr,ict,qms,att}`.

- B9: `lib/b9-{request-rules,request-service}` (service requests for students/alumni, handled by FINANCE/REGISTRAR/COUNSELLOR/CAREER), `b9-staff-service` (needs + notices), `b9-career-service` (events, outcomes, small-cell-safe stats), `b9-audit-service` (controls, audits, evidence, findings, versioned reports), `b9-inspection-service` (time-boxed inspector scopes, access log). Routers `registry-b9-desk.ts`, `registry-b9-audit.ts`. Screens in `components/portal/b9/`. Proofs in `scripts/b9-e2e/` (`b9.py` helpers; `proof_*.py`), results in `docs/b9-proof/`.

## Known facts
- Library, finance, accounting and examination rows are maroon: do not build them.
- No DATA_PROTECTION role: DPR screens use ICT_ADMIN, QA_OFFICER, REGISTRAR, HR_OFFICER, PRINCIPAL, DEPUTY_PRINCIPAL, AUDITOR.
- `/admin/attachment-desk` is B5 (visits, incidents); B6 agreements live at `/admin/attachment-agreements-desk`.
- Backend identifiers stay measur/kvbdtc; the frontend shows MAU BUSINESS COLLEGE.
- No git in the sandbox. Use `python3 -I` for scripts.

## B7 runtime recipe
Export `DATABASE_URL=postgresql://postgres@localhost:5439/mau PRISMA_PG_ADAPTER=1 JWT_SECRET=<32+ chars> PORT=4040` before `npx tsx src/index.ts`; without them the API crashes with P2038. Backend typecheck for B7 only: `NODE_OPTIONS=--max-old-space-size=5000 npx tsc -p tsconfig.b7.json`.

## B9 runtime recipe
- Postgres tz is Africa/Nairobi: use `now() at time zone 'utc'` when back-dating columns by SQL.
- `scripts/b9-e2e/gen-prisma.sh` regenerates the engine-less client after any schema change. Kill leftover `tsx`/`vite` before `resetdb.sh` (open connections stop the DB drop).
- Whole-project backend tsc runs out of memory here; use a temporary tsconfig that includes only the files you touched.
- Run a proof: `bash scripts/b8-e2e/resetdb.sh; PROOF_NAME=b9 V=1 bash scripts/b8-e2e/withstack.sh "python3 scripts/b9-e2e/proof_b9a.py"`.
