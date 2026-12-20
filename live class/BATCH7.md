# Batch 7 — MEASUR Live Class

**107 new features, each its own service file** (src/services/b7/…), each with its own routes and catalogue entry (so each is reachable from the console), none a create/read/update/delete screen.

| Box | Meaning | Count |
|---|---|---|
| green | built, and a test written for that exact feature code passed in `npm run smoke7` | 90 |
| yellow | partial | 0 |
| BLACK | code complete; the only thing left is a test that needs a browser, a phone or an outside service I did not have | 17 |
| blank | planned, not built | 11 items listed in REGISTER.html |

Open **REGISTER.html** for the boxes (hover a box for the feature, its limit and its test result).

## How it was verified
- `npm run smoke7`: **385 checks, 0 failed** on this build. Every feature code has at least one check that compares the service with a value worked out separately in the test (a hand-built quiz with known answers, an ffprobe reading of an ffmpeg-made recording, the RFC 7677 SCRAM test vector, a ZIP opened by the system `unzip`, a Word file opened by LibreOffice, a fake SMS/push/PostgreSQL server that checks what it receives, and so on).
- A generic pass also calls every read-only console action as an administrator: 203 called, 0 server errors.
- Earlier suites on this tree: smoke4 149/0, smoke5 180/0, smoke6 150/0, smoke3 319/1. Two failures are **old and unchanged**: `tools/smoke.js` crashes at line 31, and smoke3 “recording not blocked when disk ok” returns 507 on this machine. The same two happen on the untouched batch 6 zip.

## Problems found in existing code while testing (fixed)
1. **src/core/store.js — flush dropped tables nobody touched in that run.** A restart followed by a save before anyone used, for example, the users table would have written a database file without it. Found by the restart rehearsal drill (B7-014). Now untouched tables are kept.
2. The register tool wrote batch 6 over the batch 5 entry in registry/features.json. Fixed (batch5 and batch6 are separate; batch 7 added).

## Changes to existing files
- src/core/loader.js (loads b7, `LC_B7_ONLY` dev switch), src/core/store.js (above), src/services/p01-quiz-engine.js (one line: approved extra-time factor, B7-035), src/services/b3/00-core/b3-001-ui-catalog.js (group names).
- frontend/index.html (theme stylesheet link), frontend/app.css (black badge), frontend/js/smartkit.js (black badge text).
- tools/register.js, package.json (`smoke7`), registry/features.batch6.json (snapshot used by B7-097).
- New: src/lib/b7.js (shared helpers, not a feature), 10 browser modules in frontend/js/live/, frontend/sw.js + sw-push.js + sw-offline.js, tools/smoke7.js, tools/tests7/, tools/results7.json.

## New settings (all optional; see .env.example)
LC_ALLOW_DRILLS, LC_PORTAL_WEBHOOK_SECRET, LC_TRUSTED_PROXIES, LC_PUBLIC_URL, LC_SMS_USERNAME/KEY/SENDER, LC_SFU_URL/KEY/SECRET, LC_PG_URL, LC_SSO_ISSUER.

## What was left out on purpose
- A planned pre-class reminder ladder (code B7-043) was deleted before release: the notification timer already sends reminders at 60 and 10 minutes, so it would have sent everything twice.
- Several register-code links I first attached were from memory and wrong; I checked each against the audit workbook and kept only 22 links to 17 audit slots (all slots that were already partial; **no audit slot changed status**).

## BLACK boxes — what you must test (17)
- **B7-026** Embed theme tokens: college colours checked for contrast and served as CSS variables to the embedded classroom
  TEST IN BROWSER: open the classroom in the portal frame and confirm the colours change after saving (frontend/index.html now links /api/v1/b7/embed-theme.css). Contrast maths and the CSS output are tested on the server.
- **B7-029** OIDC discovery and signing-key cache: provider keys fetched, cached and refreshed on key rotation
  TEST WITH A REAL PROVIDER: set LC_SSO_ISSUER to the provider’s issuer URL, run “Refresh now”, then sign in once. The cache logic is tested against a local fake provider.
- **B7-058** Unmuted-but-idle and noisy microphone monitor, fed by level reports from each browser
  TEST IN A BROWSER with two students: unmute one and stay silent; after the idle time they should appear in “Idle or noisy microphones”. The browser module (frontend/js/live/b7-058-audio-level.js) has never been run; the server side is tested by posting levels directly.
- **B7-059** Crosstalk detector: several students speaking at once for a sustained time
  TEST IN A BROWSER: with three students unmuted and talking together for 10 seconds the lead should get the alert. Depends on the level reports sent by B7-058’s browser module; the detection itself is tested with posted levels.
- **B7-060** Event catch-up buffer: a reconnecting browser fetches the events it missed
  TEST IN A BROWSER: join a class, switch the phone to flight mode for 20 seconds while the trainer posts chat and opens a poll, switch back; the missed items should appear without reload (frontend/js/live/b7-060-catchup.js has never run). The server buffer and visibility filtering are tested over HTTP.
- **B7-079** Web Push: class alerts delivered to phones and browsers with the app closed (VAPID, RFC 8291)
  TEST ON A REAL PHONE: sign in over HTTPS, tap “Enable class alerts”, close the browser, then cancel a class from the trainer account; the phone should show the alert. The encryption is verified by decrypting with a locally generated subscription; no real push service has been contacted, and the service worker (frontend/sw-push.js) has never run in a browser.
- **B7-080** SMS gateway (Africa’s Talking): verified numbers, daily caps and a send function for urgent alerts
  TEST WITH A LIVE ACCOUNT: set LC_SMS_USERNAME, LC_SMS_KEY and (optionally) LC_SMS_SENDER, verify your own number, and confirm the code arrives. Requests, headers, number checks, code expiry and caps are tested against a local fake of the provider; the real provider has not been contacted.
- **B7-090** Replay heat strip: which minutes of a recording students watched, and which they skipped
  TEST IN A BROWSER: play a replay for a minute, skip ahead, then open the heat strip; watched minutes should show higher counts. The browser module (frontend/js/live/b7-090-replay-watch.js) has never run; the server merge and counting are tested by posting ranges.
- **B7-100** Offline app shell: pages and scripts cached on the device, with an offline banner
  TEST IN A BROWSER: open the app once online, switch to flight mode, reload; the app should open and show “You are offline”. Then go online and confirm it updates. frontend/sw.js, sw-offline.js and the banner module have never run; the manifest route is tested on the server.
- **B7-101** Client error collector: browser JavaScript errors grouped by message and place
  TEST IN A BROWSER: in the console run setTimeout(()=>{throw new Error("test")}) and confirm the error appears in the admin list with count 1. The browser reporter (frontend/js/live/b7-101-error-reporter.js) has never run; the server grouping, limits and truncation are tested by posting errors.
- **B7-102** Web vitals collector: real-device loading, responsiveness and layout-shift measurements at p75
  TEST ON A PHONE: browse the app for a minute, switch away, then open the admin summary; LCP and TTFB rows should appear. The measuring module (frontend/js/live/b7-102-web-vitals.js) uses browser performance APIs and has never run; the aggregation and ratings are tested by posting values.
- **B7-103** Deploy version watcher: open pages are told to reload when a new version is deployed
  TEST IN A BROWSER: open the app, change any file under frontend/, wait up to 5 minutes (or switch tabs and back); a “New version available” bar should appear. The browser module (frontend/js/live/b7-103-version-watch.js) has never run; the version endpoint is tested on the server.
- **B7-104** WebSocket browser transport with automatic fallback, and a count of which transport people actually get
  TEST IN A BROWSER on the college network and on mobile data: join a class, then check the admin counts show “ws”, or “sse (fell back)” when a proxy blocks WebSocket. The client module (frontend/js/live/b7-104-ws-transport.js) replaces api.stream and has never run; the server gateway and the report counters are tested.
- **B7-105** PostgreSQL wire client: SCRAM-SHA-256 login and simple queries with no external package
  TEST AGAINST A REAL POSTGRESQL (version 12 or newer): set LC_PG_URL=postgres://user:pass@host:5432/db (add ?sslmode=require for TLS) and press “Test connection”. The SCRAM-SHA-256 proof and server signature are verified against the published RFC 7677 test vector; the socket, TLS and message framing have never talked to a real server.
- **B7-106** PostgreSQL replicator: changed rows of every table copied to PostgreSQL as JSON every few minutes
  TEST AGAINST A REAL POSTGRESQL: set LC_PG_URL, switch “Enabled” on, wait one interval, then run SELECT table_name, count(*) FROM lc_rows GROUP BY 1. Row hashing, change detection, batching and SQL quoting are tested with a fake client; the real database has never been written to.
- **B7-107** Media-server token minter: signed join tokens for a LiveKit-compatible SFU, permissions taken from role and class state
  TEST WITH A LIVEKIT SERVER: set LC_SFU_URL, LC_SFU_KEY and LC_SFU_SECRET (the same key pair LiveKit was started with), request a token as a student and as the lead, and join a room with the LiveKit sample client; the student token must not allow publishing while the class is paused. The JWT structure and signature are verified by recomputation in tests; no SFU has accepted one.
- **B7-108** Network-type report: how many students are on slow or data-saver connections, with a video-quality suggestion
  TEST ON ANDROID CHROME with data-saver on and on a 3G throttle: the student should appear under “data saver” / “slow”. The browser module (frontend/js/live/b7-108-network-type.js) reads navigator.connection, which Safari and Firefox do not expose; the server counting and suggestion are tested by posting reports.

## All 107 features

### Operations & automation (12)
- B7-001 [green] Restart-loop detector: boots recorded, a burst of restarts raises one alert
- B7-002 [green] Unclean-shutdown detector: crash or power loss recognised at next start, ledger tail re-verified
- B7-003 [green] Persistent route counters: per-route hourly request, error and latency totals that survive restarts
- B7-004 [green] Settings history and rollback: who changed which automation setting, with one-step restore
- B7-005 [green] Route baseline diff: API surface compared with the approved release, loosened access flagged
- B7-006 [green] UI contract verifier: every console action’s reply checked against the fields its screen draws
- B7-007 [green] Go-live readiness gate: environment, secrets, storage separation, portal and mail checked in one verdict
- B7-008 [green] Request deadline guard: slow handlers answered 503 instead of hanging, streams and uploads exempt
- B7-009 [green] Ledger session index: a class’s ledger events read by offset instead of scanning the whole file
- B7-010 [green] Log query: search the rotating server log by level, time window and text
- B7-011 [green] Admin daily brief: one 06:30 message with classes, yesterday’s attendance, alerts, failed jobs and recordings
- B7-012 [green] Telemetry rollup: hourly per-class quality summaries kept after raw samples are deleted

### Verification drills (10)
- B7-013 [green] Seat-race drill: 25 simultaneous joins against the 21-person limit
- B7-014 [green] Restart rehearsal: a copy of the data boots in a second process with the same services and an unbroken ledger
- B7-015 [green] Load-ramp drill: a full class of students sending real requests, latency and errors measured
- B7-016 [green] Event-stream fan-out drill: one broadcast must reach 20 open streams in time
- B7-017 [green] Ledger tamper drill: an edited, reordered or cut ledger copy must be detected
- B7-018 [green] Media-failure drill: three failures from one student must alert the lead and send the checklist
- B7-019 [green] Double-submit drill: one quiz attempt submitted twice at once is scored exactly once
- B7-020 [green] Authorization matrix probe: every GET route tried as anonymous, student and unrelated trainer against its declared requirement
- B7-021 [green] Idempotency drill: a retried request with the same key must not repeat its effect
- B7-022 [green] Hostile-input drill: bad JSON, oversize bodies, traversal and unknown routes refused and the server stays healthy

### Portal integration (9)
- B7-023 [green] Portal circuit breaker: failing portal calls cut off, last known answers served, probing resumes by itself
- B7-024 [green] Inbound portal webhook: HMAC-signed events verified, replay-proof and applied
- B7-025 [green] Roster sync reactor: de-enrolled students removed from upcoming classes, new students told what is next
- B7-026 [BLACK] Embed theme tokens: college colours checked for contrast and served as CSS variables to the embedded classroom
- B7-027 [green] Service-token expiry watch: integration tokens that expire soon or never get used
- B7-028 [green] Portal event schema validator: outbox events checked against the written event contract
- B7-029 [BLACK] OIDC discovery and signing-key cache: provider keys fetched, cached and refreshed on key rotation
- B7-030 [green] Attendance delivery auditor: approved attendance with no delivered portal event
- B7-031 [green] Cohort id remap: classes and stored snapshots moved to a renamed or merged portal cohort, with a dry run

### Assessment & learning (10)
- B7-032 [green] Question bank: finished-quiz questions pooled with measured difficulty and discrimination
- B7-033 [green] Blueprint quiz assembler: a draft quiz built from bank questions to an outcome and difficulty blueprint
- B7-034 [green] Guessing-corrected scores: formula scoring that removes the expected gain from blind guessing
- B7-035 [green] Quiz extra time: approved per-student time factor applied to every timed quiz the student starts
- B7-036 [green] Competency bands: Distinction / Credit / Pass / Refer from average quiz results with college-set thresholds
- B7-037 [green] Competency tracker: Competent / Not-yet-competent per outcome and student with unit status derived
- B7-038 [green] Peer-instruction gain: wrong-to-right movement between a first and a second poll on the same question
- B7-040 [green] Copy-ring detector: groups of three or more students linked by identical wrong answers
- B7-041 [green] Pass-mark calculator: the average still needed on remaining assessments to reach the pass mark
- B7-042 [green] Item position effect: slope of difficulty against question position (fatigue or time pressure)

### Analytics (7)
- B7-039 [green] Quiz time-of-day effect: average results by the part of the day the quiz was taken
- B7-061 [green] Attendance rule what-if: statuses recomputed with a different grace time or presence share, nothing changed
- B7-062 [green] Chat language mix: English, Swahili and mixed share of student messages
- B7-064 [green] Excuse-reason classifier: why students say they missed or were marked wrongly, by cause
- B7-065 [green] Feedback sentiment: written comments scored from an English/Swahili word list, most negative shown anonymously
- B7-066 [green] Reschedule attendance estimate: expected attendance at a proposed new slot against the current one
- B7-067 [green] Cost per attendee-hour: estimated data and storage cost of each class from measured bandwidth and stored recordings

### Student autopilot (4)
- B7-044 [green] Unread-material nudge: a reminder to students who have not opened the class materials
- B7-045 [green] Catch-up second reminder: absent students who still have not opened the replay
- B7-046 [green] Since your last visit: new materials, replays, request decisions and what is next, since the previous sign-in
- B7-048 [green] Review-due nudger: one daily nudge when spaced-review questions are waiting

### Reports & evidence (8)
- B7-047 [green] Student progress transcript: printable HTML of attendance, quiz results and band per cohort
- B7-072 [green] Class evidence ZIP: attendance, chat, polls, quiz results, material hashes and ledger events with a hash manifest
- B7-073 [green] Class minutes (Word): attendance, polls with results, and questions with answers as a .docx
- B7-074 [green] Attendance chart (SVG): per-class attendance percentage for a cohort, drawn on the server
- B7-075 [green] Anonymised research export: one-time pseudonyms, generalised values, small groups suppressed (k-anonymity)
- B7-076 [green] Signed attendance credential: Ed25519-signed statement of attendance anyone can verify, with revocation
- B7-077 [green] Subject data pack: everything held about one person gathered into a ZIP (right of access)
- B7-078 [green] Consent receipt: signed record of the recording notice a person accepted for a class

### Trainer autopilot & planning (9)
- B7-049 [green] Series auto-extender: weekly classes topped up so the timetable never runs dry
- B7-050 [green] Trainer leave and automatic cover: bookings blocked, substitutes proposed for classes already booked
- B7-051 [green] Preferred-slot recommender: free slots ranked by this cohort’s real attendance at that weekday and hour
- B7-052 [green] Late-start explainer: whether the lead opened late or waited to go live, from recorded state changes
- B7-053 [green] Audio-complaint detector: “cannot hear” in chat (English or Swahili) from several students alerts the lead
- B7-054 [green] Poll nudger: students who have not answered an open poll are prompted once
- B7-055 [green] Paused-class watchdog: alert when a class stays paused, end it if it is clearly abandoned
- B7-056 [green] Missed-class sweeper: classes nobody started are closed as not held, with make-up slots suggested
- B7-057 [green] Lead-drop failover: a present co-trainer becomes acting lead when the lead’s connection is gone

### In-class tools (4)
- B7-058 [BLACK] Unmuted-but-idle and noisy microphone monitor, fed by level reports from each browser
- B7-059 [BLACK] Crosstalk detector: several students speaking at once for a sustained time
- B7-060 [BLACK] Event catch-up buffer: a reconnecting browser fetches the events it missed
- B7-108 [BLACK] Network-type report: how many students are on slow or data-saver connections, with a video-quality suggestion

### Teaching & engagement (3)
- B7-063 [green] Similar-question suggester: earlier answered questions from the same unit shown before a new one is asked
- B7-070 [green] Scheduled material release: files hidden until the time the trainer chose, then published and announced
- B7-071 [green] Material reach: per file, how many students opened it, and who opened nothing

### Security (7)
- B7-068 [green] Privilege-change monitor: new or changed staff, auditor and admin accounts reported
- B7-069 [green] Dormant-account sweeper: unenrolled students with no sign-in for months deactivated (off by default)
- B7-084 [green] CSP report collector: browser-reported policy violations grouped by rule and blocked address
- B7-085 [green] Upload quota: daily upload allowance per person for class materials
- B7-086 [green] Chat strike timeout: repeated removed messages mute a student in chat for 5, 10, then 20 minutes
- B7-087 [green] Token binding for privileged roles: a stolen admin or auditor token fails from another browser
- B7-088 [green] Trusted-proxy resolver: real client address from X-Forwarded-For, accepted only from listed proxies

### Communication (5)
- B7-079 [BLACK] Web Push: class alerts delivered to phones and browsers with the app closed (VAPID, RFC 8291)
- B7-080 [BLACK] SMS gateway (Africa’s Talking): verified numbers, daily caps and a send function for urgent alerts
- B7-081 [green] Escalation ladder: unread critical notices pushed to the phone, then sent by SMS
- B7-082 [green] Template change approval: proposed wording previewed with sample values and approved by a second administrator
- B7-083 [green] E-mail one-click unsubscribe: signed link in every e-mail that turns off optional e-mail without a login

### Recording & replay (5)
- B7-089 [green] Recording container inspector: real duration, tracks and seekability read from the WebM file itself
- B7-090 [BLACK] Replay heat strip: which minutes of a recording students watched, and which they skipped
- B7-091 [green] Replay event chapters: polls, quizzes and breaks placed on the recording timeline
- B7-092 [green] Clip maker: time ranges of a recording cut and joined with ffmpeg into a short clip
- B7-093 [green] PDF text-layer detector: scanned PDFs with no real text found among a class’s materials

### Developer documents (4)
- B7-094 [green] Postman collection export: every live route as a ready-to-import collection
- B7-095 [green] JavaScript client generator: one method per live route, generated from the code
- B7-096 [green] Webhook sample generator: example payloads and signatures for outbound and inbound portal events
- B7-097 [green] Register diff: new, changed and promoted features since the previous batch’s register

### Platform delivery (10)
- B7-098 [green] Response compression: gzip for pages, scripts, styles and JSON answers over 1 KB
- B7-099 [green] Static ETag and 304: unchanged pages and scripts answered with a few bytes instead of the whole file
- B7-100 [BLACK] Offline app shell: pages and scripts cached on the device, with an offline banner
- B7-101 [BLACK] Client error collector: browser JavaScript errors grouped by message and place
- B7-102 [BLACK] Web vitals collector: real-device loading, responsiveness and layout-shift measurements at p75
- B7-103 [BLACK] Deploy version watcher: open pages are told to reload when a new version is deployed
- B7-104 [BLACK] WebSocket browser transport with automatic fallback, and a count of which transport people actually get
- B7-105 [BLACK] PostgreSQL wire client: SCRAM-SHA-256 login and simple queries with no external package
- B7-106 [BLACK] PostgreSQL replicator: changed rows of every table copied to PostgreSQL as JSON every few minutes
- B7-107 [BLACK] Media-server token minter: signed join tokens for a LiveKit-compatible SFU, permissions taken from role and class state

## Not done (blank boxes)
- Browser end-to-end run of the 17 black-box items (listed below with what to test); no browser was available
- PostgreSQL as the primary store: B7-105/106 give a client and a one-way copy, but the application still reads and writes db.json
- A real LiveKit-style media server and the browser media client (B7-107 mints tokens only)
- Real identity-provider login redirect and code exchange (B7-029 caches provider keys only)
- OCR for scanned PDFs (B7-093 detects them only)
- Brotli compression and HTTP/2 (B7-098 is gzip only)
- Locking for more than one server process (the seat-race drill proves a single process)
- Many simultaneous classes under load with real media (B7-015 measures one class with real requests)
- Live captions from speech recognition, video redaction, PDF annotation, antivirus daemon, append-only file attribute (carried over from batch 6)
- Pre-existing failures not touched by this batch: tools/smoke.js crashes at line 31; smoke3 “recording not blocked when disk ok” returns 507 on this machine
- Dropped on purpose: a planned pre-class reminder ladder (it duplicated reminders the notification timer already sends at 60 and 10 minutes)
