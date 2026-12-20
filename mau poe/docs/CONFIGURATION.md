# Configuration reference (POE-DOC-009)

Generated from the source by `POE-DOC-009`. Do not edit by hand; run it again after a change. Every row is something the code actually reads.

## Environment variables (11)

| Name | Read in | Notes |
|---|---|---|
| `NODE_ENV` | src/backend/runtime/app.ts, src/backend/runtime/main.ts |  |
| `POE_ALLOW_DEV_ACTOR` | src/backend/runtime/main.ts |  |
| `POE_DATA_DIR` | src/backend/runtime/main.ts |  |
| `POE_DEMO_PASSWORD` | src/backend/runtime/main.ts |  |
| `POE_PG_BIN` | src/backend/core/pgtemp.ts |  |
| `POE_PKG_ROOT` | src/backend/core/pkgfiles.ts |  |
| `POE_PLAYWRIGHT_PATH` | src/backend/runtime/browser.ts |  |
| `POE_SECRET` | src/backend/runtime/main.ts |  |
| `POE_SEED_DEMO` | src/backend/runtime/main.ts |  |
| `POE_STATIC_DIR` | src/backend/runtime/main.ts |  |
| `PORT` | src/backend/runtime/main.ts |  |

## Runtime options (6)

| Name | Read in | Notes |
|---|---|---|
| `dataDir` | src/backend/runtime/types.ts | string \| null |
| `features` | src/backend/runtime/types.ts | Record<string, boolean> |
| `nodeEnv` | src/backend/runtime/types.ts | 'development' \| 'production' \| 'test' |
| `publicBaseUrl` | src/backend/runtime/types.ts | string |
| `timezone` | src/backend/runtime/types.ts | string |
| `tzOffsetMinutes` | src/backend/runtime/types.ts | number |

## Stored settings (6)

| Name | Read in | Notes |
|---|---|---|
| `config / a11y.institution` | src/backend/services/adm/POE-ADM-017.ts |  |
| `config / ai.policy` | src/backend/services/ref/POE-REF-013.ts |  |
| `config / notifications` | src/backend/services/adm/POE-ADM-012.ts |  |
| `config / permissions` | src/backend/services/adm/POE-ADM-013.ts, src/backend/services/sec/POE-SEC-002.ts |  |
| `config / quotas` | src/backend/runtime/limits.ts, src/backend/services/sto/POE-STO-005.ts |  |
| `config / retention` | src/backend/services/sto/POE-STO-015.ts |  |

## Integrations (7)

| Name | Read in | Notes |
|---|---|---|
| `audit` | src/backend/services/int/POE-INT-010.ts | configured as admin.config / integration:audit |
| `complaints` | src/backend/services/appeal/POE-APPEAL-014.ts | configured as admin.config / integration:complaints |
| `gradebook` | src/backend/services/dec/POE-DEC-013.ts, src/backend/services/int/POE-INT-005.ts | configured as admin.config / integration:gradebook |
| `host_tests` | src/backend/services/tst/POE-TST-026.ts | configured as admin.config / integration:host_tests |
| `notifications` | src/backend/runtime/host-notifier.ts, src/backend/services/int/POE-INT-007.ts | configured as admin.config / integration:notifications |
| `storage` | src/backend/services/int/POE-INT-006.ts | configured as admin.config / integration:storage |
| `vbl` | src/backend/services/int/POE-INT-009.ts, src/backend/services/vbl/POE-VBL-001.ts | configured as admin.config / integration:vbl |

## Feature flags (0)

None found.
