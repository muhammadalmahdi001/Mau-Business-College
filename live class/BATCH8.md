# Batch 8 — 122 new features (B8-001 … B8-122)

Every feature is one service file with its own code, routes, catalogue entry and a known-answer test (tools/tests8). None is a create/read/update/delete screen. All 122 pass; group 19 runs in real Chromium.

## sched8 (14)
- **B8-001** Assessment-week guard: regular classes scheduled inside a cohort’s assessment week
- **B8-002** Cohort daily load limiter: cohorts with more planned class hours in one day than allowed
- **B8-003** Trainer weekly hours cap: planned teaching hours above the weekly cap
- **B8-004** Trainer rest-gap checker: back-to-back classes with too little rest
- **B8-005** Holiday shift proposer: classes on public holidays with the nearest free same-time slot
- **B8-006** Quiet-window respecter: classes overlapping weekly quiet windows such as Friday prayer
- **B8-007** Slot fairness index: which cohorts get the unpopular time slots
- **B8-008** Duration outlier detector: sessions much shorter or longer than their series
- **B8-009** Orphan class finder: upcoming classes nobody can run or attend
- **B8-010** Series gap detector: weeks missing from a weekly class series
- **B8-011** Series shift: move every future session of a class by N minutes, with a clash preview first
- **B8-012** Unit hours coverage: delivered and planned hours per unit against the required hours
- **B8-013** Late-notice monitor: schedule changes made too close to the class start
- **B8-014** Peak concurrency forecast: simultaneous classes and people per 15-minute bucket against capacity

## attend8 (14)
- **B8-015** Late-cause attribution: why each late student arrived late, by rule
- **B8-016** Early-exit classifier: dropped connection or deliberate leave
- **B8-017** Attendance heatmap: weekday × hour attendance rate for a cohort
- **B8-018** Attendance goal: consecutive classes needed to reach a target attendance rate
- **B8-019** Lateness notice builder: printable notices for chronically late students
- **B8-020** Excusal evidence checker: correction requests with no evidence or waiting too long
- **B8-021** Attendance confidence score: how trustworthy each attendance record is
- **B8-022** Account-sharing suspects: repeated second-device joins across classes
- **B8-023** Trainer-adjusted attendance baseline: attendance above or below what the cohort normally gives
- **B8-024** Arrival curve: when students actually arrive and when to open the waiting room
- **B8-025** Catch-up plan builder: what a student must do to recover missed classes
- **B8-026** Nudge uplift: attendance at the next class after an absence follow-up versus no follow-up
- **B8-027** Roll reconciler: students missing from, or extra in, a class’s attendance records
- **B8-028** Punctuality bands: on time, up to 5, up to 15 and over 15 minutes late

## assess8 (14)
- **B8-029** PROX ability estimates: item difficulty and student ability on one logit scale
- **B8-030** Multi-select scoring audit: how the mark changes under different scoring rules
- **B8-031** Answer-key re-mark: fix a wrong key and rescore every attempt exactly once
- **B8-032** Item retirement suggester: questions that do not separate strong from weak students
- **B8-033** Grade scale converter: quiz percentages to grades with a validated scale
- **B8-034** Percentile rank: where a score sits among classmates, with ties handled
- **B8-035** Rush-answer detector: very fast finishes with above-median scores
- **B8-036** Score trend and projection: where a student’s quiz scores are heading
- **B8-037** Growth index: personal improvement against the student’s own start
- **B8-038** Question exposure counter: questions reused in too many quizzes
- **B8-039** Blueprint conformity: does the quiz have the planned mix of easy, medium and hard items
- **B8-040** Retake eligibility: rule-based list of students allowed another attempt
- **B8-041** Stem similarity: near-duplicate questions in different quizzes
- **B8-042** Cut-score recommender: the pass mark that best matches the trainer’s competency judgements

## live8 (14)
- **B8-043** Parking-lot digest: unanswered questions carried to the next class
- **B8-044** Idle-class poll suggester: draft a bank question as a poll when nobody has interacted
- **B8-045** Fair breakout assigner: new groupings that avoid repeating earlier pairs
- **B8-046** Breakout auto-recall: rooms closed after the allowed time
- **B8-047** Chat rate governor: pause student chat during a flood, restore it when calm
- **B8-048** Hand-queue aging: students waiting too long with a raised hand
- **B8-049** Agenda drift forecast: projected finish time against the planned end
- **B8-050** End-of-class recap: one summary page per class, built automatically after it ends
- **B8-051** Late-joiner catch-up card: what happened before the student arrived
- **B8-052** Share dwell tracker: screen-sharing time per person
- **B8-053** Turnout milestones: low-turnout and full-house alerts during a live class
- **B8-054** Talk-pace analyser: words per minute of the lead, window by window
- **B8-055** Whiteboard auto-snapshot: changed boards saved every few minutes
- **B8-056** Live question de-duplication: repeat questions linked to the first and counted

## comms8 (14)
- **B8-057** Notification priority ranker: what to read first
- **B8-058** Daily cap guard: notification fatigue limit with critical messages exempt
- **B8-059** Language router: Swahili or English for each person, and strings rendered in it
- **B8-060** Delivery and read analytics: what people actually read, by notification type
- **B8-061** Audience segment preview: who a rule would reach before the message goes out
- **B8-062** Student readiness score: how prepared a student is for the next class
- **B8-063** Stale-notification expirer: reminders that no longer matter
- **B8-064** Send-time optimiser: when a cohort is most active
- **B8-065** Reminder coverage gap: students a class reminder never reached
- **B8-066** Bounce handler: stop sending e-mail to addresses that bounce
- **B8-067** Plain-language checker: is this announcement easy to read?
- **B8-068** Weekly student summary: one personal message each Sunday evening
- **B8-069** Trainer prep digest: tomorrow’s classes with what needs attention
- **B8-070** Quiet-hours escalation: critical notices re-surfaced after quiet hours

## report8 (14)
- **B8-071** Monthly register PDF: one cohort, one month, dates as columns
- **B8-072** Trainer timesheet: hours actually delivered in a month
- **B8-073** Term closing report: one printable HTML page per cohort
- **B8-074** Recording catalogue: what exists per class and which held classes have no recording
- **B8-075** Retention proof: recordings disposed, with ledger events and a manifest hash
- **B8-076** Outcome evidence index: declared outcomes mapped to the sessions, quizzes and files that evidence them
- **B8-077** Evidence completeness: which classes lack attendance, assessment, materials or recordings
- **B8-078** Class one-pager PDF: the numbers of one session on a single page
- **B8-079** Redacted chat transcript: shareable chat text with contact details masked
- **B8-080** Poll results workbook: option counts and, if not anonymous, who answered what
- **B8-081** Student attendance statement: PDF with a code that proves it is genuine
- **B8-082** Late-start report: classes opened late, by trainer, with the recorded reason
- **B8-083** Data dictionary: what each stored table contains, inferred from the data
- **B8-084** Audit pack: one ZIP of registers, closing figures and evidence tables with a hash manifest

## secure8 (14)
- **B8-085** Token multi-IP detector: one login token seen from several addresses
- **B8-086** Login IP churn: accounts signing in from many addresses in a day
- **B8-087** Default-credential auditor: accounts still on a well-known password
- **B8-088** Lockout ladder: progressive lockout after failed sign-ins
- **B8-089** Privilege baseline diff: role changes since the last two-admin approval
- **B8-090** Inactive admin sweeper: privileged accounts nobody uses
- **B8-091** Secret-in-chat scanner: passwords, keys and card numbers typed into class chat
- **B8-092** Replay download anomaly: bulk recording downloads by one account
- **B8-093** Consent refresh watch: acknowledgements given under an outdated notice
- **B8-094** Material type mismatch: saved files whose bytes do not match their extension
- **B8-095** Hash register re-verify: have any stored files changed since they were saved?
- **B8-096** Ledger growth anomaly: an hour with far more events than usual
- **B8-097** Cross-session probe detector: accounts trying many session IDs they cannot open
- **B8-098** Data export register: who exported or downloaded what, from the ledger

## ops8 (14)
- **B8-099** Disk-fill forecast: days until the data disk is full, from measured growth
- **B8-100** Table growth watcher: tables whose row count jumped over the last week
- **B8-101** Static asset integrity: has any served browser file been altered?
- **B8-102** Stuck-session healer: ends sessions left running long past their planned end
- **B8-103** Automation drift auditor: automations that stopped doing their job
- **B8-104** Memory trend monitor: is heap use climbing steadily?
- **B8-105** Config sanity linter: risky settings in the running configuration
- **B8-106** Boot self-test: does the system actually work right after start-up?
- **B8-107** Dangling reference repair: find rows whose parent is gone, and mark them
- **B8-108** Flag staleness audit: rollout flags nobody has changed for weeks
- **B8-109** Webhook retry planner: undelivered portal events, next attempts and a staggered requeue
- **B8-110** Portal payload drift: did the portal change what it sends?
- **B8-111** Event-stream census: who is connected, and what is leaking
- **B8-112** Write-latency probe: how long a durable write takes on this disk

## browser8 (10)
- **B8-113** Classroom keyboard shortcuts: mic, camera, hand and chat without the mouse
- **B8-114** Offline quiz queue: answers survive a dropped connection
- **B8-115** Connection badge: round-trip time to the server, always visible
- **B8-116** Focus layout: stage-only view that remembers your choice
- **B8-117** Theme and motion preferences: follow the device, with an override that travels with you
- **B8-118** Away detector: who has left the class tab (visibility only)
- **B8-119** Quiz timer announcer: time-left warnings for screen-reader users
- **B8-120** WebRTC self-test: can this browser make a peer connection at all?
- **B8-121** Bandwidth probe: measured download speed, not guessed from the network type
- **B8-122** Screen-reader announcer: batched “3 new chat messages” instead of constant interruptions

## Verified in a real browser this batch (Batch 7 black boxes → built)
B7-026, 058, 059, 060, 090, 100, 101, 102, 103, 104, 108 (tools/tests7/95-browser.js, 21 checks). Still black boxes (need outside services or a phone): B7-029, 079, 080, 105, 106, 107.

## Real defects the browser tests found and fixed
- Offline/theme/version modules were hidden from students because the service said `who: ['admin']`; now `student, trainer, admin` (actions stay admin-only).
- Opening the app offline logged the user out; the token is now kept on network errors and the profile and global catalogue are cached.
- Lockout (B8-088) hid repeated bad logins from the older login-burst alert; blocked attempts now still raise `auth.failed`.
- B8-085 flagged a token once and ignored later addresses; it now adds them to the flag.
- B8-114 `flush` returned nothing when a flush was already running.

## Honest limits
- B8-085 only sees an address change behind a proxy that sets X-Forwarded-For and `LC_TRUST_PROXY=1`.
- B8-088 locks per account, so an attacker can lock a victim out until an admin unlocks.
- B8-108 flag history starts at its first run.
- Old failures not caused by this batch: tools/smoke.js crashes at line 31; smoke6 B6-062 (2 checks) fails also with batch 8 switched off.

## Run
`npm run smoke8` (378 checks), `node tools/register.js` to rebuild REGISTER.html.
