# Security Integration Report

## Preserved (verified byte-identical and by the original suites)
Every original file of both products is unchanged, so each subsystem's own RBAC, tenant isolation, authentication, MFA, lockout, session controls, rate limiting, encryption, evidence integrity, CSP and audit logging are exactly as shipped. The original VBL suite (305 tests + route sweep) and VTL suite (521 tests) pass inside the integrated tree.

## Added controls and the tests that exercise them (`tests/security`, `tests/integration`)
| Control | Evidence |
|---|---|
| No second password store; credentials go to VBL only | unified login test; direct VBL login still works |
| Default-deny role mapping, no equivalence escalation (institution_admin -> VTL **trainer**, only platform_admin -> VTL admin; qa/employer_supervisor -> no VTL access) | role mapping, default-deny, role-escalation tests |
| VTL validates every assertion itself (signature, issuer, audience, expiry, alg, unknown role) | `VTL verifies SSO assertions` (7 negative cases incl. `alg=none`) |
| Token refusal: missing, malformed, forged, expired | unauthorized-access, expired-token tests |
| Suspended identities lose access **immediately** (identity row re-read on every request, not cached) | role-escalation test; found and fixed during testing |
| Cross-student isolation (own records only; 403 on peeking) | cross-student test |
| Cross-institution isolation (events, identities, reads, event publishing) | cross-institution test |
| Event authenticity: per-source HMAC secrets, timestamp window, signature replay rejection, tamper and wrong-source rejection | signature security test |
| Idempotency and conflict detection | duplicate / event_id conflict tests |
| Authority rules (labs cannot issue official grades; portal-only timetable; evidence hash immutability) | exchange tests |
| Rate limiting (login per IP and per account, API, ingest) | rate-limit test (429 + Retry-After) |
| Hash-chained append-only audit; DB triggers block UPDATE/DELETE; tampering detected by `verify()` | audit tests |
| CSP: gateway pages `default-src 'none'`; VBL and VTL CSPs untouched; shell injected as same-origin external script/CSS only | security-headers test |
| Production refuses to start without 32+ char secrets and an https public URL; no secrets in the ZIP; dev secrets are random per process | unit config test; `.env.example` has empty values |
| VTL built-in dev accounts unusable in production (random `VTL_DEV_PASSWORD`) | production dry run: direct VTL dev login returned 401 |
| Request hygiene: body size cap, JSON errors without stack traces, path traversal on static files | request-hygiene test |

## Residual risks (honest list)
1. **Tokens live in `sessionStorage`** (VBL and VTL's own design). An XSS bug in either frontend could read them. Mitigated by both CSPs (`script-src 'self'`) which were not weakened.
2. **VTL tokens are stateless.** Logout revocation is enforced at the gateway; a client that reaches VTL directly (bypassing the gateway) could use a revoked token until expiry (default 8 h). Keep VTL on an internal network only (compose does).
3. **Principal cache (15 s).** If a VBL session is ended directly at VBL, the integration API may still accept that token for up to 15 s. Suspension/role changes in the identity map apply immediately.
4. **Secrets at rest:** subscriber secrets and per-institution VBL webhook secrets are stored in `integration.db` in plaintext. Protect the file (permissions, volume encryption) or move to a secret manager.
5. **Rate limiters are in memory and per process.** Run one gateway instance, or add a shared limiter before scaling out.
6. **Single credential authority.** Compromise of VBL credentials grants both labs until the portal becomes the IdP.
7. **Header trust:** `X-Forwarded-For` is only honoured when `MAU_TRUST_PROXY=1`; the nginx sample overwrites it.
8. The shell script runs inside both apps; it is same-origin, small, makes only `/api/v1/integration` calls, and can be disabled with `MAU_SHELL_INJECT=0`.
9. Not exercised: TLS, nginx, Docker hardening (no daemon/nginx in the build environment).
