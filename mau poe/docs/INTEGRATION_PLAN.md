# Main-repository integration plan and installation guide
## 0. Preconditions (do first)
Obtain the LMS repo; fill `GAP_MATRIX.md`; confirm stack (TS version, HTTP framework, test runner, PostgreSQL schema naming, file store, notification and audit services).
## 1. Install (Node >= 18)
Copy `src/backend/**` and `src/frontend/**` into the monorepo's matching packages (or keep as `@measur/poe-subsystem`). Remove `types/shims.d.ts`; install `@types/node`, `@types/react`. Run `npm run gen:index` if services are added, `npm run typecheck`, `npm test` (expect 401 passing).
## 2. Identity
Mount `poeRouter(resolveActor)` behind the existing auth middleware. `resolveActor` maps LMS user+roles to `{id, roles: Role[]}`. Do not add a second auth system.
## 3. Database
Follow `MIGRATION_AND_ROLLBACK.md` on staging. If the LMS already has portfolio/evidence tables, extend them rather than creating duplicates.
## 4. Adapters (the main missing work)
Implement `FileStore`, `GradebookPort`, `VblPort`, `Notifier`, `AuditSink`; create persistence routes that: load data -> call service -> persist result in ONE transaction -> write audit entry. Start with: lifecycle (CORE-012), evidence submit (EVID-037/SEC-014/EVID-038/040/043), mapping (MAP-013), submission (SUB-010).
## 5. UI
Mount `src/frontend/components` in learner/assessor/verifier pages; restyle; test with keyboard + screen reader.
## 6. Regulatory content
Enter standards via POE-ADM-015; have a qualified person verify (POE-TST-029) before enabling CDACC/NITA templates.
## 7. Final integration checklist (POE-DOC-024)
- [ ] Gap matrix completed from real repo  - [ ] Roles mapped  - [ ] Migration reviewed + applied on staging  - [ ] Adapters implemented  - [ ] Persisted endpoints transactional + audited
- [ ] 401 unit tests pass in host CI + host regression suite run (POE-TST-026)  - [ ] Integration tests written for persistence/upload/submission/gradebook/VBL/notifications
- [ ] Access-control tests at endpoint level (cross-learner, vertical escalation)  - [ ] Malware scanning + encryption confirmed by infra  - [ ] Accessibility audit
- [ ] Load tests before any concurrency claim  - [ ] Backup/restore drill (use POE-STO-019 to verify)  - [ ] Regulatory entries verified by humans  - [ ] Legal review of retention/privacy (Kenya Data Protection Act applicability to be confirmed by counsel)
## Existing features reused rather than duplicated (POE-DELIVERY item 9)
Unknown - repository not supplied. By design Batch 1 *reuses by interface*: identity (Actor), file storage, gradebook, notifications, VBL, audit. It re-implements none of them.
