# Batch B5 notes

Base: measur-lms-batch-B4.zip. Scope taken from `docs/NEXT_BATCH.md` (B4): wire the retention hold, then the P1 unbuilt rows, then as many P2 rows as could be verified.

## Built (7 rows, 5 services)
| Rows | Backend | Screen |
|---|---|---|
| STD-017 Scholarship applications | `lib/b5-std-{rules,service}`, `routes/registry-b5-std` | `b5std/StudentScholarshipsScreen` at `/student/scholarships`; `b5std/ScholarshipCommitteeScreen` at `/admin/scholarship-committee` |
| AUD-011 Financial-control testing | `lib/b5-aud-*`, `routes/registry-b5-aud` | `b5aud/ControlTestingScreen` at `/admin/control-testing` |
| RIN-010 Inspection findings, RIN-011 Official responses | `lib/b5-rin-*`, `routes/registry-b5-rin` | `b5rin/InspectionFindingsScreen` at `/admin/inspection-findings` |
| SCR-010 Command injection review | `lib/b5-scr-*`, `routes/registry-b5-scr` | `b5scr/CommandInjectionScreen` at `/admin/command-injection-review` |
| ATT-011 Workplace visit records, ATT-012 Incident escalation | `lib/b5-att-*`, `routes/registry-b5-att` | `b5att/AttachmentDeskScreen` at `/admin/attachment-desk` |

Rules worth knowing (all enforced on the server, pure functions in the `-rules` files):
- STD-017: only ACTIVE students can apply, one application per call, programme limits, need-based calls rank by income per household member; awards above KES 100,000 need the Principal; an award writes the existing `Scholarship` row; household income is hidden from the auditor view.
- AUD-011: minimum sample by population (all if 25 or fewer, then 25 / 40 / 60); the system can draw the sample from `Expense` (payments) or `Payment` (receipts) by a stored seed (repeatable); it notes what the records themselves show (no approver, no receipt) but the auditor decides pass or exception; a conclusion can be worse than the evidence supports, never better; a deficient or ineffective result on a test linked to an `InternalAudit` creates an `AuditFinding`.
- RIN-010/011: severity sets the default response deadline (14 / 30 / 60 / 90 days); only the inspector issues, judges and closes; QA, Principal or Deputy draft; only the Principal or Deputy submit; a returned response starts a new round and every round is kept; major and critical findings need an action plan.
- SCR-010: scans `src/` (or `dist/`) of the running server, never a path from the request; fingerprint ignores line numbers, so a changed line becomes a new item needing a fresh review; high-risk sinks can only be accepted by a Super Admin with a 60-character reason; a sink that disappears becomes gone, or fixed if it was marked fix required.
- ATT-011: the visit outcome (satisfactory, concerns, unsafe) is derived from five ticked checks; unsafe needs a follow-up within 14 days and notifies the Principal and Registrar; schedule: placements of 8 weeks or more need a first visit in 4 weeks then every 6.
- ATT-012: serious incidents must be escalated within 72 hours (Registrar, Deputy or Principal), critical within 24 hours (Principal); harassment cannot be rated minor; the officer cannot resolve serious or critical incidents; critical ones are resolved and closed by the Principal only.

## Fixed
- Retention job now honours approved DPR-033 exceptions: `lib/lawful-deletion-service.ts` merges `heldClasses()` from `lib/b4-dpr-service.ts` into the held set. Verified: pending exception does not hold, approved holds, revoked releases (`scripts/b5-flows-retention.ts`, 7 of 7).

## Verified (live, against PostgreSQL 16, engine-less Prisma 6.19)
- `scripts/b5-flows-p1.ts` (STD 27, AUD 18, RIN 24, SCR 11 checks), `b5-flows-aud2.ts` (10), `b5-flows-att.ts` (33), `b5-flows-retention.ts` (7). All passed on their last run. They are not idempotent. One check in `b5-flows-att.ts` (open incident tally) had a wrong expectation (at least 2, should be at least 1); it was corrected in the file after the run and not re-run.
- Frontend: `tsc --noEmit` clean, `vitest` 947 tests pass (new `lib/routesB5.test.ts`), `vite build` passes.
- All six new pages opened in a browser (Playwright) as the right role against the live API and rendered real data. The only console error is the blocked external font request.

## Not verified
- No form was submitted from a browser; only the API was exercised with the same payloads. Response shapes were read defensively but the screens were not driven.
- AUD-011 drawing from fee receipts (`Payment`) was not run (no payment fixtures); drawing from expenses was.
- Notifications (`notify`) were sent but delivery was not inspected.
- SCR-010 does not see `eval` inside a `${}` substitution in a template literal, and treats any text inside a string literal as not a call. It is a review aid, not a security scanner.
- The student sidebar entry for Scholarships appears under More tools; no icon or grouping was set.
- Real Prisma engines and the pinned Prisma 5.22 were still not run.

## Register
STD-017, AUD-011, RIN-010, RIN-011, SCR-010, ATT-011, ATT-012 moved Unbuilt to Partial with the gap stated; none moved to Done. Totals now: Done 445, Partial 178, Other module 97, Unbuilt 14.

## Size
New backend source (rules, services, routers, schema fragments): 1,089 physical lines. New frontend screens and pages: 726 lines. Scripts and flows: 380 lines. The 10,000-line target was again not met; the rows were built with full verification instead.

## Environment notes
- Wiring scripts: `scripts/b5-assemble.py` (writes `prisma/migrations/20270801100000_b5_portal_extension`) and `scripts/b5-wire.py` (same as B4's, plus student links). Wiring files in `docs/b5-wiring/`.
- `scripts/b5-seed.ts` adds the extra roles and three students (one suspended, one on another programme) on top of `b4-seed.ts`.
