# Batch 11 - records, FAQ, announcements and the agent builder

## New screens
- **Records and notices** (`/office`, staff, registrar, admin):
  - Official records: filter and search by kind, add a record from a per-kind example, new version of a record in use, send for approval, version history with "go back to this", retire. Warns which kinds have nothing in use.
  - Approvals: a second person approves or sends back with a reason; your own changes are marked and cannot be approved by you. Tab shows a count.
  - FAQ: stats, "asked often, not yet an FAQ" candidates, write one (must cite an official record), publish (registrar), "still correct" re-check, retire.
  - Announcements: write, audience by role, and a "Waiting for approval" list. Approve or withdraw; the author is told someone else must approve.
- **Announcements inbox** for everyone, as a new tab in Help desk: unread marker, read, "I have read this" confirmation.
- **Agent builder** (Agents, Build tab, anyone who may build): name, instructions, tools (with what each can change and "ask a person first"), who may run it, most sensitive data it may see, creativity, Check before saving, edit saves a new version, version list with go back.

## Backend change (one, with tests)
- New `GET /ins/announcements/pending` (permission `ins.manage`). Before this an approver had no way to find a draft announcement, so approval was impossible unless you had the id. Approvers see everyone's drafts, other managers see only their own. 4 new tests in `tests/test_ins_pending_announcements.py`; `docs/API.md` regenerated (1308 routes).

## Checked
- TypeScript compiles; production build succeeds.
- Browser click-through (`scripts/browser_smoke11.py`) with real roles, each result confirmed against the backend: staff adds a record and sends it for approval, registrar approves it, staff proposes a new version, FAQ drafted from a record, registrar publishes it, staff drafts a notice, registrar publishes it, student opens it and confirms, staff builds an agent, then edits it into version 2. Ten of ten pass, no page errors, no failed API calls.
- The earlier `scripts/browser_smoke.py` still passes.
- INS API, records and new announcement tests pass (59).
- The click-through found two real problems and both are fixed: the FAQ source picker hid records that had a newer version waiting for approval, and approvers could not list draft announcements (the backend change above).

## Not done
- Screens still missing: workflows, evals and teams in Agents; INS cases, decisions, processes, tasks, imports; INTG role map, reports and signing.
- Still not clicked through: retention run, erasure carry-out, provider save, connector save/test, sync apply, outbox retry/discard, policy publish by a second person, agent runs and approvals (need a configured model), "report this answer" (needs a saved conversation).
- The staff role is now covered for Records and notices and the agent builder, but not for the Security, Connections or Help desk queue screens.
- Backend gap carried over from batch 8 (about 3,350 real lines) and the BLACK items (PostgreSQL, Docker, two nodes) were not touched. I did not run the full backend suite, only the INS and announcement tests.
