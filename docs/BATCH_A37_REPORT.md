# Batch A37 report

**Delivered: 79 register rows** (target 70–100): DATA 14, IAM 11, SEC 19, SUP 12, SIM 9, REG 14. Register: Built 1337, blue 1298, black 39 (A36: blue 1235, black 23). New code: 14 DATA, 11 IAM, 19 SEC, 13 SUP, 9 SIM and 14 REG services, each one feature — no generic CRUD — plus rules files, six routes, six admin tabs, six pages, 56 new Prisma models in one migration (+ OBSERVER enum migration).

## Blue (63)
DATA002/004/005/007/008/009/010/011/012/019/020/021/034/035 · IAM016/017/044 · SEC006/008/015/017/019/020/022/027/044/049/051/053/055/057/060 · SUP005/008/016/023/024/025/026/028/029/031/034/035 · SIM009/013/017/020/028 · REG002/003/004/005/006/007/011/012/023/026/027/028/029/030.

## Black (16, built, not testable here)
IAM005, IAM007, IAM028 (sign-in page steps need a browser) · IAM009 (OBSERVER migration + new page) · IAM010 (mail + accept page) · IAM019, IAM035 (live OpenID Connect provider) · IAM029 (a real integrated app) · SEC001 (TLS proxy) · SEC009 (browser CSP behaviour) · SEC038 (generated Prisma client) · SEC058 (load rig) · SIM002/016/023/029 (a running lab).

## Not marked
SUP009 — service and route done, but the learner "attach a file" control is not on `StudentSupport.tsx`. First item of A38.

## Bugs found and fixed along the way
- A new file overwrote the A32 `attendance-import-service.ts`; restored from the baseline zip and the new importer renamed `attendance-csv-import-service.ts` (caught by `relative-imports.test`; confirmed with `diff -rq` that only intended files differ).
- `export const A = …, B = …` lines were invisible to the import guard — split into one export per name.
- Two services used `$queryRawUnsafe`; replaced by typed counts / fixed tagged templates (`static-guards.test`).
- Six deliberately public endpoints were missing from the API guard's allow-list; added with reasons.
- `SupportArticle.status` does not exist (the field is `published`); caught by the prisma-field audit.
- The observer role's API prefix was wrong (`/registry-iam37/observer`), which would have locked observers out of their own pages.
- The FAQ clustering and stemmer were too crude ("fees" ≠ "fee"); both rewritten and tested.
- The login page never handled the A36 `202` MFA responses (noted as undone in A36): now handles code entry, forced set-up with recovery codes, the proof-of-work puzzle and single sign-on buttons.

## Verification
`sh scripts/run-checks.sh`: all test files pass (A37: data 9, iam 8, sec 14, sup 11, sim 9, reg 11 tests), 39 migrations consistent, 1029 ops-config actions with 0 mismatches, prisma-field audit 0 mismatches over 378 files. Services were syntax-checked and field-audited, not run against a database; nothing in this batch was exercised in a browser.
