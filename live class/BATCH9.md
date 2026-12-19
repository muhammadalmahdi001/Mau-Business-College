# MEASUR Live Class — Batch 9

135 new features (B9-001 to B9-135), each its own service file under `src/services/b9/`. Cumulative: includes batches 1–8.
Register: open `REGISTER.html` (green = built and passing its own test, yellow = partial, black = code complete but not tested, blank = not built).
Result: **132 green, 2 yellow (B9-129, B9-135), 1 black (B9-125)**. `node tools/smoke9.js` → 245 checks, 0 failed. Older suites re-run: smoke4–8 all pass; smoke3 has one failure that comes from this machine (disk 96% full → recording guard answers 507), not from the code.

## What is in it
| Folder | Group | Features | What it is |
|---|---|---|---|
| 311-proof | Proof drills | B9-093…119 (27) | Drills and scans that exercise the system and report pass/fail: camera-neutral attendance, biometric scan, secret exposure, CSRF, injection, evidence deletion, audit coverage, duplicate identity, six-class isolation, internet loss, device change, notification failure, storage failure, recorder failure, store recovery, audit-write failure, attendance recompute, recording lifecycle, recording access, retention disposal, migration rehearsal, privileged abuse, export verification, write-route authorisation matrix, acceptance-script generator, readiness gate |
| 312-capab | New capabilities | B9-120…135 (16) | Material access report, key custody register, penetration-finding tracker, media architecture decision, portability report, media provider settings with TURN credentials, authority-boundary audit, release manifest, signed recording upload tickets, A/V sync monitor, process topology plan, low-bandwidth budget, browser support matrix, device performance budget, accessibility self-audit, document annotations |
| 313-sched | Timetable | B9-001…012 | lunch guard, working hours, weekends, reschedule churn, numbering gaps, lead time, weekday balance, length standard, quiet days, cadence, trainer dependency, overrun league |
| 314-attend | Attendance | B9-013…024 | thin presence, overrides, perfect roll, excuse follow-through, first-class no-shows, never attended, weekday pattern, confidence band, flip rate, last seen, incident excusal proposals (files pending corrections), monthly mix |
| 315-assess | Assessment | B9-025…038 | guess-corrected score, blanks, time/score outliers, mean ladder, missed quizzes, z-scores, most-missed questions, unit pass rates, consistency, time tightness, late submissions, quiz lint, ceiling/floor, persistent bottom quartile |
| 316-live | Live and chat | B9-039…048 | question ratio, reply latency, chat peak, moderation load, poll response rate, polls left open (one-click close), feedback rate, feedback correlation, repeat messages, poll chat lift |
| 317-comms | Notifications | B9-049…056 | volume and bursts, unread backlog, mute coverage, same-title bursts, audience mix, noisy classes, template leaks, e-mail health |
| 318-report | Exports | B9-057…066 | cohort roll CSV, quiz items CSV, absence notices, answer sheet, teaching log, bulletin, quiz matrix, paper fallback register, late arrivals, unit attendance |
| 319-secure | Security reviews | B9-067…075 | failed-login hours, admin volume, off-hours admin, invite misuse, replay concentration, actor dominance, permission digest, concurrent seats, student doing staff things |
| 320-ops | Operations | B9-076…084 | oversized rows, duplicate identities, automation load, stale seats (with fix), KV footprint, runtime fingerprint, future-dated rows, ID format, table share |
| 321-student | Student self-service | B9-085…092 | week ahead, attendance by unit, catch-up list, weak questions, "can I still reach the target", feedback vs class, notification digest, lateness profile |
| frontend/js/live | Browser modules | b9-129, 132, 133, 134, 135 | A/V sync, support detection, performance measurement, accessibility scan, annotation overlay — all run in real Chromium in `tools/tests9/22-browser.js` |

## Defects the drills found, and what was done
Fixed in this batch (each now covered by a drill):
1. **Late failure report overwrote a finished recording** (`j04-recording-upload.js`): a `failure` report after a recording was complete flipped it to failed. Now refused with 409. (B9-107, B9-111)
2. **Voluntary leave wrote no ledger event** (`e03-reconnect.js`): admission was audited, departure was not (LC-282). Now writes `admission.departed`. (B9-100)
3. **Quiz creation left a row behind when the ledger write failed** (`p01-quiz-engine.js`): the action was not fail-closed. The row is now removed and the error re-raised. (B9-109) The same insert-then-audit pattern exists in other routes; B9-109 tests only quiz creation.

Found and **not fixed** (listed by the drill, honest findings):
- **B9-096** lists 18 older POST/PUT routes (batches 3–8) that read a request body without any validator, clamp or 400 check. Run the drill to see them. All B9 routes are validated.

## Things worth knowing
- Real Chromium is available here, so the five browser modules were tested in it. B9-129 (A/V sync) used a recorded video, not a live WebRTC call → yellow. B9-135 (annotations) draws on a plain element; PDF rendering is not part of the build → yellow.
- **B9-125 media provider settings is black**: validation, storage and the TURN credential maths are tested; the reachability test and a real TURN/SFU server need a network and a media server.
- Seven recording drills switch the disk-space guard off for their duration and restore it in `finally` (this machine is nearly full).
- The export watermark (B6-018) appends a `# exported-by=… fingerprint=…` line to text downloads; B9 text exports are covered by it.
- Cohorts C2026-ICT and C2026-BUS overlap (ST016–ST025 are in both). Tests that need an outsider pick one dynamically.
- B9-119 (readiness gate) never reports "ready" on automation alone: it needs an independent review recorded by an auditor (reviewer, scope, report SHA-256).
- LC slots moved by this batch are listed at the bottom of REGISTER.html.

## Run
`npm run smoke9` (all), `node tools/smoke9.js 20-proof` (one file), `node tools/register.js` (rebuild register). Dev aid: `LC_B9_ONLY=311-proof,313-sched`.
