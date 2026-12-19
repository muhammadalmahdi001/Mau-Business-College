# Batch 4 — what was built and how to extend it

Batch 4 adds **112 features**, each one service file owning one code `B4-nnn` (99 built, 13 partial with a stated limit). None is a create/read/update/delete screen: each computes, decides, enforces, schedules or transforms something no earlier service did. Nothing is marked VERIFIED.

## Conventions (same rules as BATCH3.md)
- One file = one feature = one code; the loader now enforces this for `b3/` and `b4/`. Folders: `src/services/b4/<NN-group>/b4-nnn-name.js`.
- Shared helper (not a feature): `src/lib/b4.js` — `svc()` builds the service object, `get/act/tbl/kv/F` build the console UI actions, `lib(ctx)` gives read-only data helpers (cohort students, quiz %, per-session interactions, Levenshtein…).
- Autonomous services use `autoUi` + `ctx.kit.auto(...)` (visible, pausable, configurable in the automation monitor), notify with a `dedupeKey` so reruns never double-send, and alert with `ctx.kit.alert({key, ttlMs})`.
- Frontend wiring: the Smart-tools console (`#/tools`) renders every service from its `ui` descriptor, so each B4 feature is reachable by the right roles with no extra page. Four also ship browser modules in `frontend/js/live/` (late-joiner catch-up, room-health strip, exit-ticket form) plus `frontend/js/embed.js` (portal handshake).
- Dev aid: `LC_B4_ONLY=60-learners,61-live` loads only those b4 folders.

## Shared files touched (and why)
- `src/core/loader.js`: one-code rule and `LC_B4_ONLY` for `b4/`.
- `src/services/b3/00-core/b3-001-ui-catalog.js`: group labels for the new groups.
- `frontend/js/app.js`: calls `embedInit()` before routing (no effect unless the page is inside an iframe and LC_ORIGINS is set).
- `tools/register.js`: Batch 4 section, planned-not-built list, `batch4` in `registry/features.json`.

## Portal integration (main portal is TS/TSX/JSX/JS)
`integration/portal-sdk/` holds a dependency-free JS module and custom element, TypeScript types, a TS server helper, and React wrappers in **TSX and JSX**. Flow: portal server calls `POST /api/v1/b4/embed/token` with the integration key (B4-101) → portal page mounts the iframe (B4-102) → frame announces `measur.ready` → SDK posts the token → the live class accepts it only from origins in `LC_ORIGINS`. Admin/auditor roles are refused (MFA). **Status: Partial.** JS and TS syntax-checked; TSX/JSX and the whole flow were never run inside a real portal or a browser.

## Tests
`npm run smoke4` boots one server and (1) runs every B4 automation once, (2) calls every read-only B4 action as each role that can see it and fails on any 5xx (309 calls), (3) runs targeted tests in `tools/tests4/` (**149 checks**, many recompute results independently from raw tables, e.g. Pearson r, flip counts, SM-2 intervals, EWMA, contact hours, peak concurrency, rescoring). Autonomous services are tested for idempotency (two runs, one alert/notification).
Regression: `npm run smoke3` = 318 pass, 1 fail — the same single failure as in the batch 3 zip ("recording not blocked when disk ok: 507", environment disk check in this sandbox). `tools/smoke.js` (batch 1) crashes at line 31 in the original batch 3 zip too; not touched.
Not tested: browser behaviour of the live modules, the embed handshake in a real iframe, 18 features have only the generic smoke (see ringed vs plain boxes in REGISTER.html).

## Feature index

### learners (19)
- B4-001 [built] Attendance–quiz correlation: Pearson r of attendance rate vs quiz average per cohort  
  `src/services/b4/60-learners/b4-001-attendance-quiz-correlation.js`
- B4-002 [built] Engagement quadrants: attendance × quiz position against cohort medians  
  `src/services/b4/60-learners/b4-002-engagement-quadrants.js`
- B4-003 [built] Attendance volatility: attend/absent flip rate per student  
  `src/services/b4/60-learners/b4-003-attendance-volatility.js`
- B4-004 [built] Weekday × time-band attendance heat map  
  `src/services/b4/60-learners/b4-004-weekday-hour-heatmap.js`
- B4-005 [built] Class size vs participation per attendee  
  `src/services/b4/60-learners/b4-005-class-size-participation.js`
- B4-006 [built] Comeback tracker: returned-after-absence and still-away students  
  `src/services/b4/60-learners/b4-006-comeback-tracker.js`
- B4-007 [built] Attendance momentum: recent EWMA vs long-run rate  
  `src/services/b4/60-learners/b4-007-attendance-momentum.js`
- B4-008 [built] Shared-absence groups: lift of joint absences between students  
  `src/services/b4/60-learners/b4-008-shared-absence-groups.js`
- B4-009 [built] Silent attenders: present in 3+ classes, zero interactions across all of them  
  `src/services/b4/60-learners/b4-009-silent-attender-detector.js`
- B4-010 [built] Cohort retention curve with half-life class  
  `src/services/b4/60-learners/b4-010-cohort-retention-curve.js`
- B4-011 [built] Overrun statistics: actual vs planned class length per class and lead  
  `src/services/b4/60-learners/b4-011-overrun-statistics.js`
- B4-012 [built] Learner timeline: per-class status, lateness, interactions and quiz with risk markers  
  `src/services/b4/60-learners/b4-012-learner-timeline.js`
- B4-013 [built] Peer benchmark: percentile ranks within the cohort  
  `src/services/b4/60-learners/b4-013-peer-benchmark.js`
- B4-014 [built] Quiz pacing profile: rushed / steady / slow across quizzes  
  `src/services/b4/60-learners/b4-014-quiz-pacing-profile.js`
- B4-015 [built] Lateness trend: least-squares slope of minutes late per class  
  `src/services/b4/60-learners/b4-015-lateness-trend.js`
- B4-016 [built] Holiday bridge-day effect on attendance  
  `src/services/b4/60-learners/b4-016-holiday-bridge-effect.js`
- B4-017 [built] Quiz score trend: regression slope across a student’s quizzes  
  `src/services/b4/60-learners/b4-017-quiz-score-trend.js`
- B4-018 [built] Trainer effect on attendance: lead-by-lead rate vs baseline  
  `src/services/b4/60-learners/b4-018-trainer-effect-on-attendance.js`
- B4-019 [built] Media quality → next-class attendance link  
  `src/services/b4/60-learners/b4-019-quality-attendance-link.js`

### live (15)
- B4-020 [built] Speaker-queue fairness: hand queue ordered by raise time penalised by prior participation  
  `src/services/b4/61-live/b4-020-speaker-queue-fairness.js`
- B4-021 [built] Late-joiner catch-up card: what happened before you joined  
  `src/services/b4/61-live/b4-021-late-joiner-catchup.js`
- B4-022 [built] Room health strip: 0–100 traffic light with reasons  
  `src/services/b4/61-live/b4-022-room-health-strip.js`
- B4-023 [built] Poll non-responders and response-rate gaps  
  `src/services/b4/61-live/b4-023-poll-nonresponders.js`
- B4-024 [built] Dead-air detector: no student interaction for N minutes → nudge to ask something  
  `src/services/b4/61-live/b4-024-dead-air-detector.js`
- B4-025 [built] Agenda fit projection: remaining agenda vs time left, with cut proposal  
  `src/services/b4/61-live/b4-025-agenda-fit-projection.js`
- B4-026 [built] Breakout balance check: size spread, singletons, ability stacking  
  `src/services/b4/61-live/b4-026-breakout-balance-check.js`
- B4-027 [built] Chat flood detector: per-student message burst in a sliding window → staff alert  
  `src/services/b4/61-live/b4-027-chat-flood-detector.js`
- B4-028 [built] Question triage: priority = votes + waiting minutes ÷ 2  
  `src/services/b4/61-live/b4-028-question-triage.js`
- B4-029 [PARTIAL] Multi-device resolver: find duplicate-device students and reset their connections  
  LIMIT: a reset closes all of the student’s connections; the student reconnects with whichever device they open first, so staff cannot choose which device survives  
  `src/services/b4/61-live/b4-029-multi-device-resolver.js`
- B4-030 [built] Reconnect-storm analyzer: unstable connections per student in 10-minute windows  
  `src/services/b4/61-live/b4-030-reconnect-storm-analyzer.js`
- B4-031 [built] Understanding gauge: correct share across graded polls with trend  
  `src/services/b4/61-live/b4-031-understanding-gauge.js`
- B4-032 [built] Present-at-risk spotlight: students here now who have been struggling to attend  
  `src/services/b4/61-live/b4-032-present-at-risk-spotlight.js`
- B4-033 [built] Expected arrivals: likelihood that absent-so-far students still join  
  `src/services/b4/61-live/b4-033-expected-arrivals.js`
- B4-034 [built] Exit-ticket confidence by outcome (1–5 self-rating, aggregated)  
  `src/services/b4/61-live/b4-034-exit-ticket-confidence.js`

### autopilot2 (20)
- B4-035 [built] Trainer daily briefing: today’s classes in time order, once per trainer per day  
  `src/services/b4/62-autopilot/b4-035-trainer-daily-briefing.js`
- B4-036 [built] Student evening agenda: tomorrow’s classes and material counts, once per student per day  
  `src/services/b4/62-autopilot/b4-036-student-evening-agenda.js`
- B4-037 [built] Feedback prompt nudge: attended-but-no-feedback students asked once after class  
  `src/services/b4/62-autopilot/b4-037-feedback-prompt-nudge.js`
- B4-038 [built] Low-turnout escalation: attendance far below roster and cohort norm → admin alert  
  `src/services/b4/62-autopilot/b4-038-low-turnout-escalation.js`
- B4-039 [built] Material chaser: no published materials N hours before class → lead reminded once  
  `src/services/b4/62-autopilot/b4-039-material-readiness-chaser.js`
- B4-040 [built] Recording stuck watchdog: still recording/finalizing after the class ended → alert  
  `src/services/b4/62-autopilot/b4-040-recording-stuck-watchdog.js`
- B4-041 [built] Invite expiry warner: unused invite about to expire → creator told once  
  `src/services/b4/62-autopilot/b4-041-invite-expiry-warner.js`
- B4-042 [built] Waiting-room escalator: waiters with no staff present → alert to staff and admins  
  `src/services/b4/62-autopilot/b4-042-waiting-room-escalator.js`
- B4-043 [built] Abandoned-quiz closer: open quizzes of ended classes closed after N minutes, recorded in the ledger  
  `src/services/b4/62-autopilot/b4-043-abandoned-quiz-closer.js`
- B4-044 [built] Abandoned-poll closer: open polls of ended classes closed through the normal close path  
  `src/services/b4/62-autopilot/b4-044-abandoned-poll-closer.js`
- B4-045 [built] Notes completion reminder: no outcomes ticked and no shared notes after class → lead reminded once  
  `src/services/b4/62-autopilot/b4-045-notes-completion-reminder.js`
- B4-046 [built] Correction aging escalator: pending attendance corrections older than N hours → admin alert  
  `src/services/b4/62-autopilot/b4-046-correction-aging-escalator.js`
- B4-047 [built] Dispute SLA timer: open attendance disputes past N hours → lead and admin alert  
  `src/services/b4/62-autopilot/b4-047-dispute-sla-timer.js`
- B4-048 [built] Incident SLA escalator: unresolved incidents past their severity time limit → alert  
  `src/services/b4/62-autopilot/b4-048-incident-sla-escalator.js`
- B4-049 [PARTIAL] Stuck-job reaper: jobs seen running longer than N minutes are re-queued  
  LIMIT: job rows carry no start time, so “running since” is the first scan that saw it; a very slow but live handler could be run twice (handlers should be idempotent)  
  `src/services/b4/62-autopilot/b4-049-stuck-job-reaper.js`
- B4-050 [built] Notification pruner: read notifications older than N days removed in bounded batches  
  `src/services/b4/62-autopilot/b4-050-notification-pruner.js`
- B4-051 [built] Ghost-member healer: members left “present” in ended classes are closed with the real end time  
  `src/services/b4/62-autopilot/b4-051-ghost-member-healer.js`
- B4-052 [built] Post-class lead summary: status counts and consecutive-absence names, once per class  
  `src/services/b4/62-autopilot/b4-052-post-class-lead-summary.js`
- B4-053 [built] Stale-draft cleaner: draft sessions long past their planned start cancelled with a reason  
  `src/services/b4/62-autopilot/b4-053-stale-draft-cleaner.js`
- B4-054 [built] Attendance finalisation chaser: ended classes with non-final attendance after N hours → lead reminded  
  `src/services/b4/62-autopilot/b4-054-attendance-finalisation-chaser.js`

### support (5)
- B4-055 [built] Catch-up plan: missed classes with replay, materials and estimated minutes  
  `src/services/b4/63-support/b4-055-catch-up-plan.js`
- B4-056 [built] My weak outcomes: lowest tagged-outcome scores with classes to revisit  
  `src/services/b4/63-support/b4-056-personal-weak-outcomes.js`
- B4-057 [built] Personal retest set: questions I got wrong, with the correct answer  
  `src/services/b4/63-support/b4-057-retest-set-builder.js`
- B4-058 [built] Spaced review (SM-2): due questions and interval updates from self-grades  
  `src/services/b4/63-support/b4-058-spaced-review.js`
- B4-059 [built] Student weekly digest: attended/missed, quiz average and next week’s class count, once per ISO week  
  `src/services/b4/63-support/b4-059-student-weekly-digest.js`

### governance (8)
- B4-060 [built] Recording consent gate check: who in the room has not acknowledged the notice  
  `src/services/b4/64-governance/b4-060-consent-gate-check.js`
- B4-061 [built] Data-subject request SLA clock: days left per open request, warn and overdue alerts  
  `src/services/b4/64-governance/b4-061-dsr-sla-clock.js`
- B4-062 [built] Privileged-access grant review: unreviewed emergencies, stale requests, expired-but-open grants  
  `src/services/b4/64-governance/b4-062-access-grant-review.js`
- B4-063 [built] Role-conflict detector: staff enrolled in their own cohort, lead = assessor, duplicate staff roles  
  `src/services/b4/64-governance/b4-063-role-conflict-detector.js`
- B4-064 [built] Audit coverage checker: expected ledger events present for each ended class  
  `src/services/b4/64-governance/b4-064-audit-coverage-checker.js`
- B4-065 [built] Policy drift detector: classes deviating from default policy values  
  `src/services/b4/64-governance/b4-065-policy-drift-detector.js`
- B4-066 [PARTIAL] Transcript redactor: masked caption transcript with a count per PII type  
  LIMIT: pattern-based (same patterns as B3-091): spelled-out numbers and names are not caught, so a human must still read it before wide sharing  
  `src/services/b4/64-governance/b4-066-transcript-redactor.js`
- B4-067 [built] MFA coverage: accounts in MFA-required roles without a confirmed second factor  
  `src/services/b4/64-governance/b4-067-mfa-coverage.js`

### capacity (6)
- B4-068 [built] Peak concurrency planner: busiest moments across all classes from join/leave times  
  `src/services/b4/65-capacity/b4-068-peak-concurrency-planner.js`
- B4-069 [PARTIAL] Bandwidth budget for overlapping classes (full-mesh stream count × bitrate)  
  LIMIT: assumes every participant sends one stream to every other (full mesh) at the stated bitrate; real clients adapt bitrate and the roster is used as attendee count  
  `src/services/b4/65-capacity/b4-069-bandwidth-budget-overlap.js`
- B4-070 [built] Trainer fatigue index: hours, streak, evenings, back-to-back  
  `src/services/b4/65-capacity/b4-070-trainer-fatigue-index.js`
- B4-071 [built] Session density map: busiest and idle weekday-hours in the next four weeks  
  `src/services/b4/65-capacity/b4-071-session-density-map.js`
- B4-072 [built] Holiday collision scanner: upcoming classes on public holidays → one alert each  
  `src/services/b4/65-capacity/b4-072-holiday-collision-scanner.js`
- B4-073 [built] Cancellation analysis: reasons, notice given and busiest weekdays  
  `src/services/b4/65-capacity/b4-073-cancellation-analysis.js`

### quality (11)
- B4-074 [built] Duplicate-session detector: near-identical sessions created twice  
  `src/services/b4/66-quality/b4-074-duplicate-session-detector.js`
- B4-075 [built] Roster drift detector: attendees not enrolled, enrolled students never seen  
  `src/services/b4/66-quality/b4-075-roster-drift-detector.js`
- B4-076 [built] Attendance integrity checker: impossible or contradictory records  
  `src/services/b4/66-quality/b4-076-attendance-integrity-checker.js`
- B4-077 [built] Timestamp sanity scan: contradictory session times and statuses  
  `src/services/b4/66-quality/b4-077-timestamp-sanity-scan.js`
- B4-078 [built] Orphan reference scanner: rows pointing at missing sessions or users  
  `src/services/b4/66-quality/b4-078-orphan-reference-scanner.js`
- B4-079 [built] Display-name impersonation guard: names imitating the trainer or each other  
  `src/services/b4/66-quality/b4-079-display-name-impersonation-guard.js`
- B4-080 [built] Duplicate-student detector: same normalised name under different portal ids  
  `src/services/b4/66-quality/b4-080-duplicate-student-detector.js`
- B4-081 [built] Chat spam fingerprint: repeated normalised messages  
  `src/services/b4/66-quality/b4-081-chat-spam-fingerprint.js`
- B4-082 [built] Quiz key validator: answer key, options and points checked before opening  
  `src/services/b4/66-quality/b4-082-quiz-key-validator.js`
- B4-083 [built] Poll config linter: duplicate options, missing correct answer, one-option polls  
  `src/services/b4/66-quality/b4-083-poll-config-linter.js`
- B4-084 [built] Quiz time-limit fit: limit vs actual completion times  
  `src/services/b4/66-quality/b4-084-quiz-time-fit.js`

### comms2 (6)
- B4-085 [built] Audience resolver preview: real recipients of a broadcast, with mutes and e-mail opt-outs  
  `src/services/b4/67-comms/b4-085-audience-resolver-preview.js`
- B4-086 [built] Alert escalation ladder: unacknowledged critical alerts re-sent to admins at two time limits  
  `src/services/b4/67-comms/b4-086-alert-escalation-ladder.js`
- B4-087 [built] Notification fatigue meter: heavy receivers who leave most unread  
  `src/services/b4/67-comms/b4-087-notification-fatigue-meter.js`
- B4-088 [built] Notification template linter: placeholders, lengths, mandatory types  
  `src/services/b4/67-comms/b4-088-template-linter.js`
- B4-089 [PARTIAL] Announcement readability: Flesch reading ease and long-sentence check  
  LIMIT: Flesch formula and syllable counting are tuned for English; Swahili or mixed-language notices give unreliable scores  
  `src/services/b4/67-comms/b4-089-announcement-readability.js`
- B4-090 [built] Time-zone clarity checker: clock times in announcements with no zone  
  `src/services/b4/67-comms/b4-090-timezone-clarity-checker.js`

### platform2 (8)
- B4-091 [PARTIAL] SLO burn rate: 5-minute and 1-hour error-budget burn with alert when both exceed the fast-burn factor  
  LIMIT: samples live in memory (cleared on restart) and only server errors (5xx) count as failures  
  `src/services/b4/68-platform/b4-091-slo-burn-rate.js`
- B4-092 [PARTIAL] Memory trend watch: heap slope in MB/hour with leak alert  
  LIMIT: garbage collection makes short windows noisy; samples are in memory and reset on restart  
  `src/services/b4/68-platform/b4-092-memory-trend-watch.js`
- B4-093 [built] Store flush latency: measured flush time, file size and p95 with a slow-flush alert  
  `src/services/b4/68-platform/b4-093-db-flush-latency.js`
- B4-094 [built] Automation stall detector: enabled automations that missed N scheduled runs  
  `src/services/b4/68-platform/b4-094-automation-stall-detector.js`
- B4-095 [PARTIAL] Store growth projector: rows per table now, growth per hour and rows in 30 days  
  LIMIT: history starts at process start (not persisted), so projections need a few hours of uptime to mean anything  
  `src/services/b4/68-platform/b4-095-store-growth-projector.js`
- B4-096 [built] Correlation trace: all ledger events of one request/operation in order  
  `src/services/b4/68-platform/b4-096-correlation-trace.js`
- B4-097 [built] Configuration validator: unsafe or inconsistent settings with severity  
  `src/services/b4/68-platform/b4-097-config-validator.js`
- B4-098 [PARTIAL] Default-credential audit: demo accounts live outside development  
  LIMIT: only checks the simulated portal’s known demo password; a real portal’s credential policy is outside this subsystem  
  `src/services/b4/68-platform/b4-098-default-credential-audit.js`

### integration2 (4)
- B4-099 [built] Portal ID reconciler: roster ids vs local accounts per cohort  
  `src/services/b4/69-integration/b4-099-portal-id-reconciler.js`
- B4-100 [PARTIAL] Grade passback payload: normalised quiz result and attendance per student with checksum  
  LIMIT: builds and checksums the payload only; delivery to the real portal and its grade schema are not verified  
  `src/services/b4/69-integration/b4-100-grade-passback-payload.js`
- B4-101 [PARTIAL] Portal embed token: server-to-server sign-in for embedded live classes  
  LIMIT: tested only against the local demo portal; privileged roles (admin, auditor) are refused and must sign in directly so their MFA is never bypassed  
  `src/services/b4/69-integration/b4-101-portal-embed-token.js`
- B4-102 [PARTIAL] Portal embedding: allowed frame origins and SDK file delivery  
  LIMIT: SDK files have been syntax-checked (JS, TS) but not compiled or run inside the real portal; the TSX/JSX wrappers are unverified in a browser  
  `src/services/b4/69-integration/b4-102-embed-frame-and-sdk.js`

### assessment2 (4)
- B4-103 [built] Outcome coverage matrix: outcomes with no assessed question, tags matching no outcome  
  `src/services/b4/70-assessment/b4-103-outcome-coverage-matrix.js`
- B4-104 [built] Assessment load balance: quizzes per week and back-to-back quizzes  
  `src/services/b4/70-assessment/b4-104-assessment-load-balance.js`
- B4-105 [built] Rescore simulator: scores with chosen or negatively discriminating questions removed  
  `src/services/b4/70-assessment/b4-105-rescore-simulator.js`
- B4-106 [built] Item reuse exposure: identical questions across quizzes  
  `src/services/b4/70-assessment/b4-106-item-reuse-exposure.js`

### reports2 (4)
- B4-107 [built] Accreditation evidence check: hours, attendance, assessment, recordings, feedback criteria  
  `src/services/b4/71-reports/b4-107-accreditation-evidence-check.js`
- B4-108 [built] Contact-hours ledger: attended vs scheduled hours per student  
  `src/services/b4/71-reports/b4-108-contact-hours-ledger.js`
- B4-109 [built] Correction audit report: approval rate and decision time per decider  
  `src/services/b4/71-reports/b4-109-correction-audit-report.js`
- B4-110 [built] Weekly snapshot diff: classes, attendance, quiz, feedback, incidents vs last week  
  `src/services/b4/71-reports/b4-110-weekly-snapshot-diff.js`

### access2 (2)
- B4-111 [built] Caption readability QC: length, lines and reading speed against subtitle norms  
  `src/services/b4/72-access/b4-111-caption-readability-qc.js`
- B4-112 [PARTIAL] Caption gap detector: uncaptioned stretches and coverage  
  LIMIT: a gap can be genuine silence or a break; the tool cannot tell speech from silence, so it only shows where captions are missing  
  `src/services/b4/72-access/b4-112-caption-gap-detector.js`

## Planned, not built (blank boxes in the register)
- Unread-announcement chaser (announcements carry no read tracking yet)
- Muted-but-unmuted-idle microphone monitor (no server-side speaking telemetry)
- Circuit breaker around the HTTP portal adapter
- Attendance-event batcher into the signed portal outbox
- ICS-feed token hygiene (tokens store no last-used time)
- Translation coverage report for the i18n catalogue
- Reminder lead-time optimiser (notifications store no read time)
- Screen-share time ledger (share history is not stored)
- Question answer-latency statistics (answers carry no timestamp)
- Partial-credit rescoring (needs multi-answer question data)
- Browser end-to-end tests of the B4 live modules and embed handshake
- Running the portal SDK inside the real portal (TSX/JSX unverified)
