# PoE subsystem architecture (Batch 1)

## Principle
Every feature is a **dedicated service**: one file `src/backend/services/<ns>/POE-<NS>-<NNN>.ts` exporting `defineService(meta, fn)`.
Services are **pure domain logic** (typed input in, decision/new-state out). They do not touch a database, file store, or network. The host LMS loads data, calls the service, and persists the result inside its own transaction. This keeps rules testable and keeps the main repository authoritative for storage, auth and UI conventions.

```
React TSX (src/frontend) --> PoeClient --> gateway (src/backend/http) --> defineService wrapper (RBAC) --> service fn (pure)
                                                  |                                                     
                                          host identity provider supplies Actor           host persistence adapters (NOT in Batch 1)
```

## Layers
| Layer | Path | Notes |
|---|---|---|
| Core | `src/backend/core` | types, `defineService` (server-side role check), errors, hashing, CSV parser, lifecycle table, ports (interfaces the host must implement) |
| Services | `src/backend/services/<ns>/` | 393 services in 30 namespaces (Batch 1: 159, Batch 2: 120, Batch 3: 114); `index.ts` is generated (`tools/gen-index.mjs`) so the registry cannot drift |
| Standards registry | `src/backend/standards` | data model only; no regulatory content is hard-coded |
| Gateway | `src/backend/http` | framework-agnostic handler + Express adapter; `POST /poe/services/:code` |
| Frontend | `src/frontend` | typed client, `useService` hook, 22 components, upload planner |
| Database | `db/migrations` | additive `poe` schema, append-only triggers, rollback script |
| Registry | `registry` | catalogue (759 codes), generated register (CSV/XLSX/HTML), overrides with reasons |

## Design rules enforced in code
* Role checks happen in `defineService` for every service (tested for all role-restricted services).
* Competence is only ever a **human, final** decision: `POE-QUAL-030`, `POE-ASSR-030`, `POE-VBL-017`, `POE-MAP-022`, `POE-DEC-020`.
* Regulators: no endpoint, form or registration identifier is invented (`POE-CDACC-030`, `POE-NITA-040`, `POE-ADM-015` + `POE-TST-029`).
* History is append-only: corrections create new records (`POE-VER-024`, `POE-DEC-012`, SQL triggers).
* Registry vs code separation: `src` (source), `registry` + `docs` (generated/documentation), nothing built is shipped.

## What a "service" is not
It is not a CRUD endpoint. Persistence/CRUD belongs to the host's existing data layer; the services contain the rules (state machines, sampling, hashing, eligibility, reconciliation, guards).
