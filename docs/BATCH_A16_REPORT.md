# Batch A16 — support tickets, competency-based assessment, virtual lab

**32 rows marked blue** (474 → 506 verified): SUP002, 003, 004, 006, 007, 012, 015; CBA001, 002, 003, 006, 007, 008, 009, 011, 012, 013, 016, 018, 020, 026, 027, 028, 035; SIM003, 004, 005, 006, 007, 008, 015, 030.
Short of the 50–100 target: support tickets and practical assessment needed real building rather than tracing, and I only mark rows I traced end to end. Nothing was compiled against Prisma or run live (no `node_modules`/database here). Backend suite: **514 pass / 11 fail** (A15: 495 / 11); the 11 are the same files that cannot load `zod`, `express`, `jsonwebtoken` or `@prisma/client` here. New tests: `lms-a16-support-cba` (19, pass).

## Services
| Area | Pure rules (tested) | Database service |
|---|---|---|
| Support tickets | `support-rules.ts` | `support-service.ts` → `routes/support.ts` |
| Practical / competency assessment | `cba-rules.ts` | `cba-service.ts` → `routes/exam-accommodations.ts` |
| Virtual lab progress and reports | `integration/sim-rules.ts` | `integration/sim-service.ts` → `routes/integration-vbl.ts` |

## Bugs fixed
- Support: category was only a subject prefix; no first-reply time, resolution note or resolver; no reply thread; any status could jump to any other; ICT admins and QA officers could be assigned tickets they could not open; the staff screen could not change priority or assignee.
- Practical checklists: scoring never set `Submission.competencyResult` and never recorded a competency; re-scoring overwrote the earlier result; criteria could be rewritten after candidates were assessed; a checklist with no mandatory criterion made everyone competent; duplicate criterion names accepted.
- Reviewer's pending-evidence list showed file names only.
- AI role-play sessions: any trainer could read and score any student's session; the review queue listed every student; a session could be ended twice, moving its end time; re-scores were not audited.
- Lab webhook accepted any `outcome` string.

## New screens
Student: ticket conversation (reply, reopen, resolution note); practical results with what is left to demonstrate; competency history and printable evidence portfolio (Competency Passport); Lab progress with attempts. Trainer: checklist competency link, feedback, evidence per criterion, reassessment; unit lab report. Admin: ticket centre with replies, internal notes, priority, assignee, resolution, response-time summary.

## Migration 20261021090000_a16_support_cba (unapplied, additive)
`HelpdeskTicket`: category (backfilled from subject prefix), courseId, firstResponseAt/ById, resolutionNote, resolvedById, indexes. New `TicketMessage`, `TicketEvent`, `PracticalChecklistAttempt` (existing results copied in as attempt 1). `PracticalChecklist`: competencyId, instructions. `PracticalChecklistResult`: feedback, attemptCount.

## Not reached / noted
- Not reached: SUP001, SUP022, SUP032, CBA005 (no simulated-workplace assignment type found), CBA019, SIM001 (API only: `/integration/v1/lab-catalogue`, no screen), SIM010–012, 014, 018, 019, 021, 022, 024–027.
- SIM026: the Lab's `simulation.completed` event is written only to the audit log, so it is not queryable; completion in the new views comes from approved results.
- Lab activity classification (started/completed) relies on the Lab's `.started` / `.completed` suffix convention; not checkable here.
- `/integration/v1/me/lab-results` returns the Lab's feedback and review note for results still pending approval.
- Anyone assigned a ticket but without a desk role sees only that ticket; ICT admins also see technical tickets.
