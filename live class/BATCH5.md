# Batch 5 — 119 new features, each its own service

Legend: 🟩 built · 🟨 partial (limit stated) · ⬛ black box: code complete, needs a browser test (what to test is stated) · ▫ planned, not built (listed at the end).

Every feature is one file under `src/services/b5/<group>/` with its own code `B5-nnn`, its own routes and its own entry in the catalogue (`/api/v1/b3/catalog`), so the existing console shows it with no extra wiring. None is a create/read/update/delete screen: each one computes, enforces or acts on real data from the live-class tables. The 22 autonomous services are registered with the automation engine (visible on the Autopilot page) and run by themselves.

**Counts:** 109 built, 8 partial, 2 black box. All 119 are named by a targeted test in `tools/tests5/` (independent recomputation from raw rows or a behaviour check), and every action is also called by the generic smoke. `npm run smoke5` → 180 checks, 0 failed. Batches 3 and 4 still pass (smoke3 has one failure that also fails on the original batch-4 zip: `recording not blocked when disk ok: 507`, caused by the sandbox disk, not by this batch).

Nothing here is marked VERIFIED: nothing was run in a real browser, against the real college portal, or under real classroom load.


## Learner analytics II (14)

- 🟩 **B5-001** Attendance confidence interval: Wilson 95% bounds per student
- 🟩 **B5-002** Absence runs: current and longest consecutive absences per student
- 🟩 **B5-003** Early dropout detector: no attendance in the first K classes
- 🟩 **B5-004** Session-position decay: attendance by class number with trend slope
- 🟩 **B5-005** Lateness histogram: minutes after planned start, bucketed
- 🟩 **B5-006** Early-leaver profile: how often and how early each student leaves
- 🟩 **B5-007** Quiz outliers: students more than N standard deviations from the cohort
- 🟩 **B5-008** Attendance p-chart: classes outside 3-sigma control limits
- 🟩 **B5-009** Rescue priority index: ranked, explainable outreach list
- 🟩 **B5-010** Attendance stickiness: P(attend next | attended) vs P(attend next | missed)
- 🟩 **B5-011** Excused-absence share outliers
- 🟩 **B5-012** Late streaks: consecutive late arrivals per student
- 🟩 **B5-013** Quiz participation gap: attended the class, skipped the quiz
- 🟩 **B5-014** Interaction rate: public interactions per attended hour

## In-class tools II (live) (15)

- 🟩 **B5-015** Live quorum monitor: active students vs roster against a threshold
- 🟩 **B5-016** Join-rate curve: cumulative joins by minutes after start
- 🟩 **B5-017** Poll cadence advisor: time since the last check for understanding
- 🟩 **B5-018** Raised-hand backlog age: who has waited longest
- 🟩 **B5-019** Screen-share ledger: who shared, when and for how long
- 🟩 **B5-020** Question answer latency: median and 90th percentile time to answer
- 🟩 **B5-021** Staff-to-student ratio with co-host recommendation
- 🟩 **B5-022** Admission cut-off advisor: late-join limit from historical arrival times
- 🟩 **B5-023** Drop-off timeline: disconnects per 5-minute slice
- 🟩 **B5-024** Silent students now: present for N minutes with zero interactions
- 🟩 **B5-025** Capacity headroom: seats left and time to full at the current join rate
- 🟩 **B5-026** Waiting-room wait times: admitted waits and who is still waiting
- 🟩 **B5-027** Chat slow mode: enforced minimum gap between student messages
- ⬛ **B5-028** Pace pulse: anonymous-to-peers one-tap feedback to the lead — TEST: TEST IN BROWSER: the four-button student strip (frontend/js/live/b5-028-pulse.js) must render in a live class, post a pulse once per 60 s, and show the thank-you state. Server routes are smoke-tested.
- 🟩 **B5-029** Session timeline: merged event log of everything that happened

## Autopilot III (runs by itself) (18)

- 🟩 **B5-030** Quorum-lost alert: live class far below its roster after N minutes
- 🟩 **B5-031** Poll cadence nudge: lead reminded when no poll, quiz or answered question for N minutes
- 🟩 **B5-032** Trainer rescue digest: weekly list of the students most in need of contact
- 🟩 **B5-033** Attendance streak congratulations at set milestones
- 🟩 **B5-034** Returnee acknowledgement: lead told when a long-absent student comes back
- 🟩 **B5-035** Retention expiry warner: recordings about to be disposed
- 🟩 **B5-036** Material update notifier: students told when a published file gets a new version
- 🟩 **B5-037** Overrun clash alert: running over while the next class of the same lead is about to start
- 🟩 **B5-038** Series run-out watch: classes with history but no future sessions
- 🟩 **B5-039** Enrolled-inactivity sweep: enrolled students with zero attendance across recent classes
- 🟩 **B5-040** Class recap publisher: factual recap per finished class, roster notified
- 🟩 **B5-041** Cohort health snapshot: nightly stored attendance and quiz trend points
- 🟩 **B5-042** Trainer double-booking guard across the coming days
- 🟩 **B5-043** Expired invite sweeper: old expired invites removed in bounded batches
- 🟩 **B5-044** Stale-hand clearer: queue entries for absent students or older than N minutes
- 🟩 **B5-045** Stale screen-share releaser: shares with no active sharer are released
- 🟩 **B5-046** Attendance anomaly alert: ended class below the cohort 3-sigma lower limit
- 🟩 **B5-047** Poor-quality class alert: most of the room on a poor connection

## Trainer assistant (11)

- 🟩 **B5-048** Class prep checklist: what is ready and what is missing for the next class
- 🟩 **B5-049** Agenda time budget: planned agenda minutes vs class length
- 🟩 **B5-050** Outcome coverage tracker: declared outcomes vs outcomes ticked as covered
- 🟩 **B5-051** Private-message SLA: student messages still waiting for a staff reply
- 🟩 **B5-052** Class energy profile: student activity per 10-minute slice
- 🟩 **B5-053** Substitute handover pack: everything a stand-in needs, assembled from live data
- 🟩 **B5-054** Cohort standing: your cohorts against the college median
- 🟩 **B5-055** Question hotspots: questions and votes per agenda segment
- 🟩 **B5-056** Agenda carry-over: unfinished items from the last class of the series
- 🟩 **B5-057** Staff contribution split: lead vs co-trainers vs assessors
- 🟩 **B5-058** Feedback trend: are clarity, pace and tech ratings improving?

## Student assistant (10)

- 🟩 **B5-059** Attendance target planner: classes you still need to attend
- 🟩 **B5-060** My streaks: current and best run of attended classes
- 🟩 **B5-061** My punctuality: average minutes late and percentile among classmates
- 🟩 **B5-062** Next class card: when, who, what to prepare
- 🟩 **B5-063** My participation: my interactions vs the class median
- 🟩 **B5-064** Feedback owed: recent classes I have not rated
- 🟩 **B5-065** My replay log: watched, downloaded and still unwatched
- 🟩 **B5-066** Connection coach: advice from my own recent quality samples
- 🟩 **B5-067** My requests: disputes and corrections with status and age
- 🟩 **B5-068** My week in hours: attended last 7 days, scheduled next 7 days

## Data quality II (10)

- 🟩 **B5-069** Duplicate notification detector: same message sent twice to one person
- 🟩 **B5-070** Missing attendance rows: admitted students with no record
- 🟩 **B5-071** Recording length mismatch: recording vs actual class duration
- 🟩 **B5-072** Quiz attempt integrity scan
- 🟩 **B5-073** Chat timestamp anomalies: messages outside the class time window
- 🟩 **B5-074** Duplicate poll responses: more than one answer per person per poll
- 🟩 **B5-075** Feedback validator: out-of-range ratings and double submissions
- 🟩 **B5-076** Substitution consistency: substitute leads that do not add up
- 🟩 **B5-077** Policy sanity check: contradictory class policy values
- 🟩 **B5-078** Member vs attendance reconciler: present in the room, recorded absent

## Governance II (7)

- 🟩 **B5-079** Audit action summary: event types by actor role
- 🟩 **B5-080** Student data footprint: what is held about one person
- 🟩 **B5-081** Recording access report with enrolment and download-volume flags
- 🟩 **B5-082** Legal-hold gap check: holds that protect nothing
- 🟩 **B5-083** Retention overdue audit: data kept past its retention period
- 🟩 **B5-084** PII in metadata: e-mails and phone numbers in titles and file names
- 🟩 **B5-085** Dormant privileged accounts: active but silent for N days

## Communication III (8)

- ⬛ **B5-086** Announcement read receipts: who has seen each announcement — TEST: TEST IN BROWSER: the “Got it” banner (frontend/js/live/b5-086-ack.js) must appear in a live class for an unconfirmed announcement, disappear after the tap, and refresh when a new announcement is pushed. Server routes are smoke-tested.
- 🟩 **B5-087** Unread-announcement chaser: one reminder per student per unconfirmed announcement
- 🟨 **B5-088** Notification read latency by type — LIMIT: Read time is the moment the person pressed “mark all read” (or the list was opened), not when they actually looked at the message, so latencies are upper bounds; history starts when this service first ran.
- 🟨 **B5-089** Reminder lead-time optimiser: when reminders are read before class — LIMIT: Depends on the read times from B5-088, which are “marked read” times; it needs a few weeks of reminders with read marks before the recommendation means anything (the response says how many samples it used).
- 🟩 **B5-090** Calendar-link hygiene: never-used and stale feed tokens
- 🟨 **B5-091** Translation coverage: untranslated catalogue keys — LIMIT: A key counts as untranslated when its Kiswahili text equals the English text (the catalogue serves English as the fallback and does not expose which keys are missing), so loan words and proper nouns that are identical in both languages are listed as untranslated and must be judged by a person.
- 🟩 **B5-092** E-mail delivery backlog: queued too long, by notification type
- 🟩 **B5-093** Quiet-hours audit: night-time notifications by type

## Platform health III (8)

- 🟨 **B5-094** Portal circuit monitor: closed / open / half-open state from failure events — LIMIT: It tracks and reports the breaker state from portal-down events and the failure table; it does not itself short-circuit portal calls (that needs a wrapper around every adapter call, which was not done). History is in memory and resets on restart.
- 🟩 **B5-095** Table size report: bytes, rows and growth per store table
- 🟩 **B5-096** Event-loop lag watch with p95 alert
- 🟩 **B5-097** Active resources: open handles, timers and heap
- 🟩 **B5-098** Disk usage by area: what is taking the space
- 🟩 **B5-099** Job failure watch: dead or failed background jobs grouped by name
- 🟨 **B5-100** Rate-limit and failed-login pressure: top paths and sources — LIMIT: Counts come from in-memory event listeners started with the process, so they cover only the time since the last restart and are lost on restart.
- 🟨 **B5-101** Route error ledger: error counts and codes per route — LIMIT: Kept in memory since process start and reset on restart; only errors raised inside route handlers are counted — authorisation refusals and malformed URLs rejected before the handler are not.

## Portal integration III (4)

- 🟨 **B5-102** Incremental grade passback: only students whose numbers changed — LIMIT: The delta and checksum are computed and the committed snapshot is stored; actually sending the delta to the real college portal and its grade schema was not verified (only the local demo portal exists).
- 🟨 **B5-103** Attendance batch exporter: exactly-once batches of final attendance — LIMIT: Batch building, checksum and exactly-once marking are implemented and checked here; delivery to the real portal endpoint and its acceptance of this envelope format are unverified.
- 🟩 **B5-104** Portal id format audit: ids that do not look like portal ids
- 🟩 **B5-105** Cohort roster change log with mass-change alert

## Assessment tools III (8)

- 🟩 **B5-106** Partial-credit rescorer for multi-answer questions
- 🟩 **B5-107** Quiz difficulty band: too easy, right, too hard
- 🟩 **B5-108** Rapid-guess detector: fast completion with chance-level scores
- 🟩 **B5-109** Straight-lining detector: same option position on most questions
- 🟩 **B5-110** Retake candidates: below the pass mark, by quiz
- 🟩 **B5-111** Score curve simulator: preview a shift before deciding
- 🟩 **B5-112** Time-on-task percentiles per quiz with outliers
- 🟩 **B5-113** Poll vs quiz agreement: do live polls predict quiz scores?

## Reports & evidence III (6)

- 🟩 **B5-114** Weekly attendance grid with CSV download
- 🟩 **B5-115** Trainer hours statement: taught, substituted and cancelled
- 🟩 **B5-116** Feedback themes: audio, pace, examples, network… counted per class
- 🟩 **B5-117** Enrolment funnel: how many enrolled students reach each engagement level
- 🟩 **B5-118** Participant-hours per day: platform usage series
- 🟩 **B5-119** Dataset manifest: row counts and content hashes per table

## Black-box items: what you must test

- **B5-028** Pace pulse: anonymous-to-peers one-tap feedback to the lead: TEST IN BROWSER: the four-button student strip (frontend/js/live/b5-028-pulse.js) must render in a live class, post a pulse once per 60 s, and show the thank-you state. Server routes are smoke-tested.
- **B5-086** Announcement read receipts: who has seen each announcement: TEST IN BROWSER: the “Got it” banner (frontend/js/live/b5-086-ack.js) must appear in a live class for an unconfirmed announcement, disappear after the tap, and refresh when a new announcement is pushed. Server routes are smoke-tested.

## Partial items: what is missing

- **B5-088** Notification read latency by type: Read time is the moment the person pressed “mark all read” (or the list was opened), not when they actually looked at the message, so latencies are upper bounds; history starts when this service first ran.
- **B5-089** Reminder lead-time optimiser: when reminders are read before class: Depends on the read times from B5-088, which are “marked read” times; it needs a few weeks of reminders with read marks before the recommendation means anything (the response says how many samples it used).
- **B5-091** Translation coverage: untranslated catalogue keys: A key counts as untranslated when its Kiswahili text equals the English text (the catalogue serves English as the fallback and does not expose which keys are missing), so loan words and proper nouns that are identical in both languages are listed as untranslated and must be judged by a person.
- **B5-094** Portal circuit monitor: closed / open / half-open state from failure events: It tracks and reports the breaker state from portal-down events and the failure table; it does not itself short-circuit portal calls (that needs a wrapper around every adapter call, which was not done). History is in memory and resets on restart.
- **B5-100** Rate-limit and failed-login pressure: top paths and sources: Counts come from in-memory event listeners started with the process, so they cover only the time since the last restart and are lost on restart.
- **B5-101** Route error ledger: error counts and codes per route: Kept in memory since process start and reset on restart; only errors raised inside route handlers are counted — authorisation refusals and malformed URLs rejected before the handler are not.
- **B5-102** Incremental grade passback: only students whose numbers changed: The delta and checksum are computed and the committed snapshot is stored; actually sending the delta to the real college portal and its grade schema was not verified (only the local demo portal exists).
- **B5-103** Attendance batch exporter: exactly-once batches of final attendance: Batch building, checksum and exactly-once marking are implemented and checked here; delivery to the real portal endpoint and its acceptance of this envelope format are unverified.

## Planned, not built

- ▫ Muted-but-idle microphone monitor (no server-side speaking telemetry; needs client audio-level reporting)
- ▫ Portal circuit breaker that short-circuits adapter calls (B5-094 only monitors state)
- ▫ Delivery of passback and attendance batches to the real college portal (envelopes and checksums exist; real endpoint unverified)
- ▫ Browser end-to-end tests of the B4 and B5 live modules
- ▫ Running the portal SDK inside the real portal (TSX/JSX unverified)
- ▫ Persisting rate-limit and route-error counters across restarts (B5-100, B5-101 are in memory)

## Changes to shared code (everything else is new files)
- `src/core/loader.js`: loads `b5/` services; `LC_B5_ONLY=<folder,...>` loads only some groups while developing.
- `src/services/b3/00-core/b3-001-ui-catalog.js`: 12 new group labels; status `K` is shown as “black”.
- `src/lib/b5.js` (helpers), `tools/smoke5.js`, `tools/tests5/*`, `tools/register.js` (Batch 5 section, black boxes), `package.json` (`smoke5`, version 0.5.0).
- Four services watch existing routes through the route-hook list instead of editing them: B5-019 (screen share), B5-020 (answers), B5-027 (chat slow mode, the only one that can refuse a request), B5-088 (mark read), B5-090 (calendar feed), B5-101 (errors).

## Running
`npm start` as before. `npm run smoke5` runs the batch-5 suite; `node tools/register.js` rebuilds `REGISTER.html` and `registry/features.json`.
