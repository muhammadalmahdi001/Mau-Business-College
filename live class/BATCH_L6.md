# Batch L6: real screens for features that had none, or only an auto-generated form

## What was added (frontend only; no server change)

Administration (new tabs, each with sub-tabs): **Security watch**, **System health**, **Capacity**, **Data rights**,
**Messaging**, **Proof and drills**, **Timetable health**, **College portal**.
Staff: **Report library** (146 reports by audience), **Cohort insights** (charts), **Quiz tools**.
Students: **My progress**, **Practise** (spaced review), **Comfort settings** (staff also set quiz time warnings).

Writes that now have a hand-made screen: unlock account, switch off idle admin, role baseline propose/approve, alert webhook,
clock check, key owner/revoke, add-only lock, off-site copy, recovery drills, degraded limits, dangling/stale data fixes,
config rollback, portal-shape accept, webhook requeue, legal basis and transfers (two-person approval), monitoring gate,
consent mode, retention proposals, ledger floor/archive, recording archive/restore, exports (ask/approve/download once),
maintenance window, integration addresses, breach package, media settings, relay files, findings, release record,
audit-signing mode, bounce switch-off/on, bulk message to a segment, prep digest, weekly summary, SMS/WhatsApp set-up and phone
number, holiday add/remove, term, series shift, holiday shifts, portal breaker reset, SSO provider/mapping/verify, cohort remap.

## Counting (run `sh tools/l6-count.sh`)

Non-blank, non-comment lines, after the repo's Prettier settings:
- hand-written screens and helpers: **10,038**
- `tools/report-catalog.js`: 5,825 lines of data (146 reports: a plain title, a purpose, questions and columns). Generated from the
  server's own report definitions plus hand-written titles; counted separately and NOT included in the 10,038.

File list: `registers/L6_FILES.txt`.

## Checked

- `tools/ui/l6-screens.test.mjs` (13 tests): every sub-tab opens and every check loads against the real server with no error;
  saves are confirmed by reading the server afterwards (key owner, degraded limits, media settings, export request,
  monitoring gate, retention proposal, bounce on/off, holiday, theme, focus, quiz warnings).
- All 29 UI tests pass (needs jsdom and canvas, as before). `node tools/frontend-wiring.mjs`: 557 distinct API calls, all matched.
- Report library: 146 reports run; the 7 that need a quiz say so plainly when there is no quiz.

## Not done / next batch

- Kiswahili for the new sentences (English shows until added).
- `sessions/:sid/*` trainer in-class tools (about 190 routes) and the rest of the b11 group.
- Re-marking a quiz after a wrong answer key (needs question ids from the results screen).
- Restore-database screen (deliberately left out: needs a second person and a rehearsal first).
