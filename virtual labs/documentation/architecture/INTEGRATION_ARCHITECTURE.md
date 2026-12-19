# Integration Architecture

**Scope.** One source tree and one public origin for the Virtual Business Lab (VBL, Python) and the Virtual Technology Lab (VTL, Node.js), ready to be dropped into the MAU main-portal mono-repo later. Both products are preserved byte-for-byte under `vbl/` and `vtl/` (see `documentation/feature-inventory/FILE_PRESERVATION_REPORT.md`). Everything new lives in `integration/`, `shared/`, `launcher/`, `deployment/`, `tests/`.

## 1. Topology

```
            https://vbl.mau.ac.ke   (one origin, one sign-in)
                         |  TLS (nginx, deployment/reverse-proxy)
                +--------v---------+
                |  GATEWAY :8080   |  integration/gateway   (Node, zero dependencies)
                |  routing - SSO - identity map - event bus - data exchange - audit - health
                +----+---------+---+
        original paths|         |/vtl , /api/v1/vtl
              +-------v--+   +--v--------+
              | VBL :8000|   | VTL :4100 |   independent processes, independent data stores
              | Python   |   | Node ESM  |   (VBL: SQLite file;  VTL: namespaced JSON store)
              +----------+   +-----------+
```

* The two runtimes are **never merged**: separate processes, languages, dependency sets, databases, test suites and registries.
* The gateway owns only its own SQLite file (`integration.db`): identity map, event log, deliveries, exchange *references*, audit chain. It never opens VBL's or VTL's storage.

## 2. Routing contract

| Public path | Goes to | Notes |
|---|---|---|
| `/`, `/platform/*` | gateway | platform home, unified sign-in, `shell.js/css` |
| `/app`, `/api/v1/*`, `/integration/v1/*`, `/lab` and every other original VBL path | VBL, unchanged | VBL's frontend uses absolute paths (`/app/...`, `/api/v1/...`), so VBL keeps the origin root. Zero edits to VBL. |
| `/vbl/*` , `/vbl` | VBL (prefix stripped) / redirect to `/app` | alias requested by the brief |
| `/api/v1/vbl/*` | VBL `/api/v1/*` | alias |
| `/vtl/*` | VTL (runs with `VTL_BASE_PATH=/vtl`, a setting VTL already supports) | includes the collaboration websocket |
| `/api/v1/vtl/*` | VTL `/vtl/api/v1/*` | alias |
| `/api/v1/integration/*` | gateway integration services | |
| `/health/{live,ready,services,vbl,vtl,integration}` | gateway | |

No VBL route starts with a gateway-owned prefix (checked programmatically, see `COLLISION_REPORT.md`).
Alternative layout, if a separate subdomain per lab is preferred later (`vtl.mau.ac.ke`): VTL already serves from `/` when `VTL_BASE_PATH` is unset, so only the nginx file changes. SSO then needs the VTL token delivered by redirect instead of shared `sessionStorage` (see Limitations).

## 3. One sign-in on one origin

1. Browser posts email/password (and MFA code when VBL asks) to `POST /api/v1/integration/auth/login`.
2. The gateway forwards the credentials to **VBL's own `/auth/login`**. VBL's hashing, lockout, MFA and session rules decide; the gateway adds no second password store (INT-013: no replacement of existing authentication).
3. On success the gateway reads `/auth/me`, finds or creates the immutable identity (`mp_<uuid>`), applies the **role-mapping contract** (default deny), signs a short-lived HS256 assertion (`iss=mau-gateway`, `aud=virtual-technology-lab`) and exchanges it at **VTL's own `/portal/sso/exchange`**. VTL validates signature, issuer, audience, expiry and role with its existing code (PTL-101).
4. The response carries both tokens. `platform.js` stores them where each frontend already looks (`sessionStorage` keys `vbl.token` and `vtl-token`), so on one origin both labs open already signed in. Neither frontend was modified.
5. Logout (`/auth/logout`) ends the VBL session and puts the VTL token on a gateway deny-list (VTL tokens are stateless).

When the main portal becomes the identity provider, step 2 is replaced by "portal issues the assertion" and both labs consume it through the connectors they already have (VBL `/integration/v1/sso`, VTL `/portal/sso/exchange`). See `MAIN_PORTAL_INTEGRATION_READINESS.md`.

## 4. Event and data exchange

`POST /api/v1/integration/events` accepts contract-validated events from the three authorities (`vbl`, `vtl`, `portal`) signed with per-source HMAC secrets. Properties: unique `event_id`, idempotent publish, conflict detection, replay window plus nonce rejection, durable append-only log, signed delivery to subscribers with exponential backoff and dead-letter queue. Accepted events are projected as **references** (results, evidence pointers with SHA-256, attendance, notifications, timetable, competency references). No evidence content is copied; no second evidence store exists.

Rules enforced in code (`integration/data-exchange/exchange.mjs`): labs cannot issue official grades; a practice/formative result cannot carry a competency outcome; a competency decision needs a different, active assessor; evidence versions are immutable and gap-free; only the portal may publish the timetable; identities must exist and belong to the event's institution.

## 5. Design decisions

| Decision | Reason |
|---|---|
| No message broker | Classroom/campus volumes; SQLite already gives durability. INT-023 asked not to add one if unnecessary. |
| `node:sqlite` for the integration store | Built into Node >= 22.5, so the gateway adds zero third-party dependencies. VTL itself still declares Node >= 20 and is untouched. |
| VBL keeps the origin root | Its frontend hard-codes absolute paths; rewriting them would modify VBL. |
| Nav shell injected by the gateway | Both CSPs forbid inline code; a same-origin external script/stylesheet is allowed, so no CSP was weakened and no frontend file changed. Disable with `MAU_SHELL_INJECT=0`. |
| VBL stays the credential authority for now | It is the only side with real user accounts, MFA and lockout; VTL's built-in accounts are development identities. |
| VBL/VTL native portal connectors remain authoritative for portal-to-lab traffic | VBL ships VBI001-VBI050, VTL ships PTL/AUT-104/212/EVL-015. The gateway bus is for **cross-lab** exchange and a neutral contract; it does not replace them. |

## 6. Directory map

`vbl/`, `vtl/` originals (unmodified) - `integration/` gateway, sso, authentication, identity-mapping, event-bus, data-exchange, audit, health, service-discovery, configuration, api-contracts - `shared/` schemas, utilities - `launcher/` - `deployment/` - `tests/` - `documentation/`.
