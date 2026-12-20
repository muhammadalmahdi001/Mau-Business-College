# Batch 10 - SEC, INTG, AGT and INS screens, and "report this answer"

## New screens (all hand-built against the real backend response shapes)
- **Security and privacy** (`/security`, security officer): Overview (what needs attention, scan now) - Alerts (acknowledge, resolve, false alarm, each with a note) - Incidents (open, detail drawer with playbook and timeline, status moves, notification decision and 72-hour clock, closing needs root cause and lessons) - Access review (conflicting duties, idle administrators, assignments that can be ended) - Retention and holds (rules start switched off, switch-on shows how many rows it would affect, "run now" needs the rule name typed, legal holds, erasure approvals with a typed phrase to carry out) - Consent (coverage per purpose, edit wording) - Policies (draft, publish by a second person, acceptance by role) - AI providers (region, retention, training, agreement, highest data class).
- **My privacy** (`/privacy`, everyone): policies waiting for acceptance, consents (only switchable where the lawful basis is consent), history, prompt history with the record of staff views and delete-all, erasure request, my access.
- **Connections** (`/connections`, INTG): connections and health (test, history, add/edit with write-only secret), data syncs (preview before apply, large-change confirmation, reset), sending and receiving (outbox retry/discard/retry-all, webhooks and replay, send a notice), tamper-checked record.
- **Agents** (`/agents`, AGT): agents (run with a goal, switch on/off), runs (live follow, stop, carry on, try again, step list), approvals (approve or decline with a reason, badge count), schedules, usage.
- **Help desk** (`/desk`, INS): my requests (open, reply, withdraw, rate), desk queue (filters, take it, status changes, outcome note required to resolve), insights (response times, unanswered questions, topic coverage, stale sources, office load), trainer tasks.
- **Report this answer** in the Assistant: a "Report" button on each answer that sends it to the moderation queue with a reason.

## Checked
- TypeScript compiles clean and the production build succeeds.
- All screens and tabs opened in a headless browser as registrar, student and admin: no page errors, no failed API calls.
- Write actions clicked through in the browser and confirmed against the backend: acknowledge an alert, move an incident, open an incident, create a desk request, take it, resolve it with an outcome, request erasure, change a consent, check all connections, save a policy draft. Re-run with `python scripts/browser_smoke.py spandrel.token`.
- The click-through found and fixed two real bugs: resolving a request failed because the backend requires an outcome (the screen now asks for one), and two screens read the signed-in user from the wrong field.

## Not done (be clear about this)
- The "report this answer" dialog was built and type-checked but not clicked through: opening it needs a saved conversation, and that needs a configured model.
- Not covered by any screen yet: agent builder (create/version agents, workflows, teams, evals), INTG role map/signing/support links/reports, INS records and approvals, FAQ, announcements, cases, decisions, imports, exams/fees/library calculators.
- Write actions not exercised in the browser: retention run, erasure carry-out, provider save, connector save/test against a live portal, sync apply, outbox retry/discard, agent run and approvals (needs a model), policy publish by a second person, schedule actions.
- Not tested with the staff role in the browser, or with real data volumes.
- Backend gap carried over from batch 8 (about 3,350 real lines) and the BLACK items (PostgreSQL, Docker, two nodes) were not touched.
