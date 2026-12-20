# Frontend register, batch L1

Honest register of the live-class frontend, written from the code that is in `frontend/`. Nothing here is copied from earlier registers.

**Colour key** (same as the backend register): 🟩 built · 🟨 partly built · ⬜ not built · ⬛ fully built but cannot be tested in this environment.

**Totals:** 144 features. 🟩 123 built · 🟨 3 partly built · ⬜ 10 not built · ⬛ 8 black.

"Checked" says how each feature was looked at: *Browser-tested* means a real headless Chromium drove it against the real backend; *Static check* means the code parses and every API call it makes matches a backend route, but nobody pressed the button; *Cannot test here* means it needs real devices, networks or accounts.

## Design system

| | ID | Feature | What it does | Checked | Files | Notes |
|---|---|---|---|---|---|---|
| 🟩 | FE-001 | Brand tokens | Workshop green, tape amber, graphite, sawdust mint, bench canvas and the four status colours as CSS variables, taken from the Portfolio of Evidence references. | Browser-tested | `css/tokens.css` | Colours checked against the supplied palette on screenshots. |
| 🟩 | FE-002 | Typography | Fraunces for big moments, Figtree for everything else, tabular figures, the 36/28/22/16/14 scale. Fonts are self-hosted, no external requests. | Browser-tested | `css/tokens.css`, `css/base.css`, `fonts/` |  |
| 🟩 | FE-003 | Dark theme | Same hues lightened; follows the device or is chosen by the person. | Browser-tested | `css/tokens.css`, `core/state.js` | Seen on screenshots (mobile, Swahili). |
| 🟩 | FE-004 | Larger text mode | One switch raises body and small text sizes everywhere. | Static check | `css/tokens.css`, `layout/shell.js` | Switch works; not visually reviewed on every page. |
| 🟩 | FE-005 | Amber focus ring | 3 px amber-edged ring on every focusable element, keyboard only. | Static check | `css/base.css` | Rule is global; not checked with a physical keyboard pass. |
| 🟩 | FE-006 | Button system | Primary, secondary, tertiary, destructive filled and outlined, icon, split, loading, disabled, 44 px minimum, verb + object labels. | Browser-tested | `ui/button.js`, `ui/menu.js`, `css/components.css` | Used by every flow in the browser tests. |
| 🟩 | FE-007 | Status chips | Icon, word and colour for every status; colour is never the only signal. | Browser-tested | `ui/chip.js`, `core/format.js` |  |
| 🟩 | FE-008 | Progress bars and meter | Accessible progress bars with value, label and detail line; microphone level meter. | Browser-tested | `ui/progress.js` |  |
| 🟩 | FE-009 | Form fields with error voice | Label above, hint below, error in words with an icon, first bad field focused. | Browser-tested | `ui/field.js` | Exercised by the class wizard, dialogs and login. |
| 🟩 | FE-010 | Segmented controls and choice cards | Pressed-state toggles and large choice cards for waiting room, presets and recording policy. | Browser-tested | `ui/field.js` |  |
| 🟩 | FE-011 | Sortable data table | Sort by column, plain-word empty state, row actions, caption for screen readers. | Browser-tested | `ui/table.js` |  |
| 🟩 | FE-012 | Tabs | Roving focus, arrow keys, Home/End, count badges. | Browser-tested | `ui/tabs.js` |  |
| 🟩 | FE-013 | Dialogs | Focus trap, Escape, focus restored; confirm, form and message dialogs replace browser pop-ups. | Browser-tested | `ui/modal.js` |  |
| 🟩 | FE-014 | Drawer, menus, split button | Slide-in drawer, keyboard menu, split button. | Browser-tested | `ui/drawer.js`, `ui/menu.js` |  |
| 🟩 | FE-015 | Toasts and live region | Messages that are also spoken to screen readers; errors announced assertively. | Browser-tested | `ui/toast.js`, `core/dom.js` | Announcement text not checked with a real screen reader. |
| 🟩 | FE-016 | Banners, empty and loading states | Four banner tones, empty states with a next step, skeleton loaders, retry box. | Browser-tested | `ui/banner.js`, `ui/empty.js` |  |
| 🟩 | FE-017 | Charts | Bar chart, sparkline, donut, legend and horizontal bars, drawn as SVG with text alternatives. | Browser-tested | `ui/charts.js` |  |
| 🟩 | FE-018 | Icon set | About 90 outline icons as path data, inheriting text colour. | Browser-tested | `core/icons.js` |  |
| 🟩 | FE-019 | Style guide page | Every component in every state, in the brand, at #/styleguide. | Browser-tested | `views/styleguide.js` |  |
| 🟩 | FE-020 | Responsive layout | Sidebar becomes a slide-in menu on narrow screens; room panel stacks under the stage. | Browser-tested | `css/layout.css`, `css/room.css` | Checked at 390 px wide and 1360 px wide. |
| ⬛ | FE-021 | Reduced motion | Animations and transitions switched off when the device asks. | Cannot test here | `css/base.css` | Rule written; the headless run did not emulate the preference. |
| ⬜ | FE-022 | Print styles | Clean printing of summaries, rosters and reports. | — | — | Only the server-made roll sheet prints well today. |
| ⬜ | FE-023 | High-contrast and forced-colours mode | Dedicated styles for Windows high contrast. | — | — |  |

## Core app

| | ID | Feature | What it does | Checked | Files | Notes |
|---|---|---|---|---|---|---|
| 🟩 | FE-024 | Hash router | Path parameters, lazy-loaded views, role guards, scroll and heading focus on every page change. | Browser-tested | `core/router.js`, `app.js` |  |
| 🟩 | FE-025 | API client | Bearer token, one-time nonce and timestamp, idempotency key on writes, retry of reads, timeouts, plain-language errors. | Browser-tested | `core/api.js`, `api.js` | Every one of 286 distinct API calls matches a real backend route. |
| 🟩 | FE-026 | Plain-language errors | About 90 server error codes turned into sentences that say what happened and what to do. | Browser-tested | `core/errors.js` |  |
| 🟩 | FE-027 | Sign in | Portal ID and password, authenticator code step, college single sign-on button when configured. | Browser-tested | `views/login.js` | Password path tested for four roles. |
| ⬛ | FE-028 | Two-step sign-in code step | Asks for the six-digit code when the server says it is needed. | Cannot test here | `views/login.js` | Needs a real authenticator-enrolled account. |
| ⬛ | FE-029 | College single sign-on button | Shown when the server reports an identity provider. | Cannot test here | `views/login.js` | No identity provider in this environment. |
| 🟩 | FE-030 | Sign-out and lost-session handling | Sign out, and a clear message when the token expires mid-session. | Static check | `core/session.js`, `app.js` |  |
| 🟩 | FE-031 | Role-based navigation | Different left navigation for learner, trainer, administrator and auditor. | Browser-tested | `layout/shell.js` | All four roles signed in. |
| 🟩 | FE-032 | Top bar search | Search classes and pages; press / to focus. | Browser-tested | `layout/shell.js` |  |
| 🟩 | FE-033 | Notification bell and drawer | Unread count, drawer with latest items, marks as read. | Browser-tested | `layout/shell.js` |  |
| 🟩 | FE-034 | Quick menu (Ctrl K) | Keyboard-only jump to any page, class or action. | Browser-tested | `ui/palette.js` |  |
| 🟩 | FE-035 | Keyboard shortcuts | G then H/S/A/R/N/P go to pages, ? lists shortcuts, M/V/H/C inside a class. | Browser-tested | `core/shortcuts.js` |  |
| 🟩 | FE-036 | Offline banner | Banner when the device is offline. | Static check | `core/offline.js` | Event wiring only; no network cut in the test run. |
| 🟨 | FE-037 | Offline write queue | Holds a few writes until the connection returns. | Static check | `core/offline.js` | Written but no screen uses it yet. |
| 🟩 | FE-038 | Installable app and offline shell | Web manifest, icon and a service worker that keeps the app shell. | Browser-tested | `sw.js`, `manifest.webmanifest`, `icon.svg` | Worker became active; manifest and fonts served. Install prompt and offline reload not tried. |
| 🟨 | FE-039 | English and Kiswahili | Language switch with translations for navigation, sign-in, greeting, room controls and tab names. | Browser-tested | `core/i18n.js`, `locales/en.js`, `locales/sw.js` | Roughly a fifth of the text is translated; the rest is English. |
| 🟩 | FE-040 | Preferences | Theme, text size, language, class layout and email copies remembered on the device. | Browser-tested | `core/state.js`, `views/account.js` |  |
| 🟩 | FE-041 | Visible-tab polling | Polls pause when the tab is hidden and back off after errors. | Browser-tested | `core/poll.js` |  |
| 🟩 | FE-042 | Event stream with reconnect | Live events for the class with automatic reconnect and a visible banner. | Browser-tested | `core/api.js`, `views/classroom.js` |  |

## Learner screens

| | ID | Feature | What it does | Checked | Files | Notes |
|---|---|---|---|---|---|---|
| 🟩 | FE-043 | Home for learners | Good morning, next classes with a join button, attendance standing, recent activity, catch-up list. | Browser-tested | `views/home.js` |  |
| 🟩 | FE-044 | Schedule (week and list) | Week grid and sortable list, status filter, move between weeks. | Browser-tested | `views/schedule.js` |  |
| 🟩 | FE-045 | Class page | When, status, seats, rules in plain words, outcomes, materials, why you cannot join, add to calendar. | Browser-tested | `views/class-detail.js` |  |
| 🟩 | FE-046 | Calendar file download | Downloads an .ics event for the class. | Static check | `views/class-detail.js` | File is generated in the browser; not opened in a calendar app. |
| 🟩 | FE-047 | Get ready page | Device test, browser check, pre-class checklist and what happens when you join. | Browser-tested | `views/ready.js` |  |
| 🟩 | FE-048 | Class summary | Outcomes covered, class numbers, recordings, action items, glossary, own attendance. | Browser-tested | `views/class-summary.js` |  |
| 🟩 | FE-049 | Feedback form | Three ratings and a comment after a class. | Browser-tested | `views/feedback.js` |  |
| 🟩 | FE-050 | Feedback and results page | Quiz scores and feedback status for classes the learner joined. | Browser-tested | `views/results.js` |  |
| 🟩 | FE-051 | My attendance | Totals, per-class result with provisional marker, time in class. | Browser-tested | `views/attendance.js` |  |
| 🟩 | FE-052 | Raise a concern about attendance | Sends a written concern to the trainer; shows the plain-word error if one is already open. | Browser-tested | `views/attendance.js` |  |
| 🟩 | FE-053 | Replays | List of recorded classes and a player. | Browser-tested | `views/replays.js` |  |
| 🟩 | FE-054 | Notifications page | All notifications, email copy switch, marks everything read. | Browser-tested | `views/notifications.js` |  |
| 🟩 | FE-055 | Profile and privacy | Display settings, language, two-step sign-in set-up, data requests, what data is kept and why. | Browser-tested | `views/account.js` | Data request tested; two-step set-up not tested. |
| ⬛ | FE-056 | Two-step sign-in set-up | Shows the key and checks the first code. | Cannot test here | `views/account.js` | Needs a real authenticator app to confirm. |
| 🟩 | FE-057 | Help and devices | Browser report, fixes in plain steps, device test, shortcuts. | Browser-tested | `views/help.js`, `room/device-test.js` |  |
| 🟩 | FE-058 | Join with an invitation code | Observers and guests paste a code and enter the class. | Static check | `views/join.js` | Route wiring checked; no invite redeemed in the browser. |

## Trainer screens

| | ID | Feature | What it does | Checked | Files | Notes |
|---|---|---|---|---|---|---|
| 🟩 | FE-059 | Home for trainers | Upcoming classes with open buttons, attendance waiting, open incidents, recent classes. | Browser-tested | `views/home.js` |  |
| 🟩 | FE-060 | Create a class (4 steps) | Details, time, rules, review, with validation, clash list in plain words and repeat classes. | Browser-tested | `views/class-create.js` | Created a weekly class end to end. |
| 🟩 | FE-061 | Instant class | Start a class now from the wizard. | Static check | `views/class-create.js` | Button wired; the test set-up used the same endpoint directly. |
| 🟩 | FE-062 | Reschedule a class | New time and reason; everyone is told. | Browser-tested | `views/class-detail.js` |  |
| 🟩 | FE-063 | Edit class details | Title, description and outcomes. | Browser-tested | `views/class-detail.js` |  |
| 🟩 | FE-064 | Cancel a class | Explains the consequence first, then asks for a reason. | Browser-tested | `views/class-detail.js` |  |
| 🟩 | FE-065 | Co-trainer and assessor | Pick staff from a list of trainers. | Static check | `views/class-detail.js` | Needs a second assigned trainer to see an effect. |
| 🟩 | FE-066 | Substitute trainer request | Sends a request for an administrator to approve. | Static check | `views/class-detail.js` |  |
| 🟩 | FE-067 | Repeat a class | Weekly or daily repeats; skipped clashes are counted. | Browser-tested | `views/class-detail.js` | Repeat created through the wizard. |
| 🟩 | FE-068 | Link to timetable | Attach a timetable reference and show whether it is confirmed. | Static check | `views/class-detail.js` |  |
| 🟩 | FE-069 | Invite an observer | Creates a one-time code and copies it. | Static check | `views/class-detail.js` |  |
| 🟩 | FE-070 | Attendance review | Pick a class, see results and flags, approve, download CSV. | Browser-tested | `views/attendance.js` |  |
| 🟩 | FE-071 | Propose a correction | Change a result with a written reason; an administrator approves. | Browser-tested | `views/attendance.js` |  |
| 🟩 | FE-072 | Manual attendance and timeline | Add someone after a technical failure; see joins and leaves. | Static check | `views/attendance.js` |  |
| 🟩 | FE-073 | Answer learner concerns | Upheld or not, with a note the learner reads. | Static check | `views/attendance.js` |  |
| 🟩 | FE-074 | Technical-failure candidates | Lists people who look excluded by a technical problem and proposes excusal. | Static check | `views/attendance.js` |  |
| 🟩 | FE-075 | Class downloads | PDF report, attendance CSV, roll sheet, minutes (Word), evidence pack, poll results. | Static check | `views/class-summary.js` | Buttons wired; files not opened. |
| 🟩 | FE-076 | Smart tools page | Every extra the backend offers, grouped and searchable, for a class or college-wide. | Browser-tested | `views/tools.js`, `smartkit.js` | Page loads; individual tools not exercised. |

## Administration and audit

| | ID | Feature | What it does | Checked | Files | Notes |
|---|---|---|---|---|---|---|
| 🟩 | FE-077 | Admin overview | Live numbers, service objectives, security alert banner, college portal link health. | Browser-tested | `views/admin/overview.js` |  |
| 🟩 | FE-078 | Platform settings | Seats (cannot exceed 21), upload size, reminders, file types, library sites, two-step roles, feature switches. | Browser-tested | `views/admin/config.js` | Page loads; save not pressed. |
| 🟩 | FE-079 | Access requests and approvals | Recording access requests with a second approver, review of use. | Browser-tested | `views/admin/access.js` |  |
| 🟩 | FE-080 | Attendance corrections approval | Approve or reject trainer corrections. | Static check | `views/admin/access.js` |  |
| 🟩 | FE-081 | Identity mappings and switching off accounts | List people, switch an account off after a clear warning. | Browser-tested | `views/admin/people.js` | List tested; switch-off not pressed. |
| 🟩 | FE-082 | Notification wording editor | Change the title and text of six notification types. | Static check | `views/admin/people.js` |  |
| 🟩 | FE-083 | Privacy requests | Answer, download the person's data. | Static check | `views/admin/compliance.js` |  |
| 🟩 | FE-084 | Legal holds | Place and release holds on a class. | Static check | `views/admin/compliance.js` |  |
| 🟩 | FE-085 | Retention, incidents and transfers | Run retention, record a privacy incident, record a cross-border transfer. | Static check | `views/admin/compliance.js` |  |
| 🟩 | FE-086 | Backups | Make and verify backups. | Static check | `views/admin/operations.js` |  |
| 🟩 | FE-087 | Failed jobs and integration conflicts | Retry jobs, reconcile with the college portal. | Static check | `views/admin/operations.js` |  |
| 🟩 | FE-088 | Evidence packs | Create a sealed pack with a purpose and see chain of custody. | Static check | `views/admin/operations.js` |  |
| 🟩 | FE-089 | Security alerts tab | Lists alerts with severity. | Browser-tested | `views/admin/overview.js` |  |
| 🟩 | FE-090 | Reports | Date and cohort filters, status and attendance bars, per-class table, recordings, CSV. | Browser-tested | `views/reports.js` |  |
| 🟩 | FE-091 | Audit ledger (auditor) | Verify chain, sign checkpoint, rotate key, browse events. | Browser-tested | `views/audit.js` | Page loads for the auditor; verify button not pressed. |
| 🟩 | FE-092 | Feature register page | Backend feature list with status, search and filter. | Browser-tested | `views/register.js` |  |
| ⬜ | FE-093 | Substitution approval screen | Approve a substitute request. | — | — | The backend has no list of pending substitutions to show. |
| ⬜ | FE-094 | Privacy incident list | See recorded incidents. | — | — | The backend only accepts new incidents. |
| ⬜ | FE-095 | Cohort roster editing | Add or remove learners from a cohort. | — | — | No backend endpoint. |

## Classroom: entry

| | ID | Feature | What it does | Checked | Files | Notes |
|---|---|---|---|---|---|---|
| 🟩 | FE-096 | Access check and reasons | Tells the person in words why they cannot enter. | Browser-tested | `views/classroom.js` |  |
| 🟩 | FE-097 | Pre-join device test | Camera preview, microphone level, test sound, connection check, plain verdicts using the server rules. | Browser-tested | `room/device-test.js` | Fake devices only. |
| ⬛ | FE-098 | Real microphone and speaker verdicts | Level, noise and output checks on real hardware. | Cannot test here | `room/device-test.js` | Needs real devices. |
| 🟩 | FE-099 | Display name and recording notice | Name field; notice and tick box shown up front when recording is possible. | Browser-tested | `views/classroom.js` |  |
| 🟩 | FE-100 | Waiting room | Learner waits and is admitted live; trainer sees a list with Let in / Not now / Let everyone in. | Static check | `views/classroom.js`, `room/people.js` | Test class used an open door. |
| 🟩 | FE-101 | Waiting list for a full class | Position in line, admitted automatically when a seat frees. | Static check | `views/classroom.js` | Needs 21 people to see. |
| 🟩 | FE-102 | Reload and reconnect | Returning to a live class goes straight in; waiting people go back to the waiting room. | Static check | `views/classroom.js` |  |

## Classroom: stage and controls

| | ID | Feature | What it does | Checked | Files | Notes |
|---|---|---|---|---|---|---|
| 🟩 | FE-103 | Video grid with layouts | Gallery, speaker and tiles; pin, speaking highlight, names. | Browser-tested | `room/stage.js` | Two browsers saw each other. |
| 🟩 | FE-104 | Two-person audio and video | Peer connections through the class server; local tile and remote tile. | Browser-tested | `room/stage.js` | Fake camera and microphone. |
| ⬛ | FE-105 | Real-world media quality | Many people, real cameras, firewalls, weak mobile networks. | Cannot test here | `room/stage.js` | Needs real devices and networks. |
| 🟩 | FE-106 | Control bar | Microphone, camera, screen, hand, reactions, layout, audio only, leave. | Browser-tested | `room/controls.js` |  |
| 🟩 | FE-107 | Locked-by-trainer states | Buttons say when a trainer locked a microphone, camera or screen. | Static check | `room/controls.js` |  |
| ⬛ | FE-108 | Screen sharing | Share and stop; one sharer at a time. | Cannot test here | `room/controls.js`, `room/stage.js` | Headless browser cannot capture a screen. |
| 🟩 | FE-109 | Audio-only mode | One-button switch for weak connections. | Static check | `room/controls.js` |  |
| 🟩 | FE-110 | Lifecycle buttons for trainers | Start, pause, resume, mute everyone, end (with consequence dialog). | Browser-tested | `room/controls.js` | Start and end tested. |
| 🟩 | FE-111 | Connection quality indicator | Bars and a word in the header, refreshed every 20 seconds. | Browser-tested | `room/status.js` |  |
| 🟩 | FE-112 | End-of-class warnings | Countdown banner from the server's class.ending event. | Static check | `room/status.js` | Event not triggered in the test. |
| 🟩 | FE-113 | Exam and paused banners | Tells everyone when chat is off for an exam or the class is paused. | Static check | `room/status.js` |  |
| 🟩 | FE-114 | In-room shortcuts | M, V, H, C keys. | Static check | `views/classroom.js`, `core/shortcuts.js` |  |

## Classroom: tabs

| | ID | Feature | What it does | Checked | Files | Notes |
|---|---|---|---|---|---|---|
| 🟩 | FE-115 | People tab | Roster with count against 21, role, speaking, spotlight; waiting room block. | Browser-tested | `room/people.js` |  |
| 🟩 | FE-116 | Trainer actions on a person | Mute, allow speaking, allow screen share, spotlight, suspend, remove (with reasons). | Static check | `room/people.js` | Menu present; actions not pressed. |
| 🟩 | FE-117 | Chat | Public and private messages, announcements, pinned message, report, remove, topics of chat mode. | Browser-tested | `room/chat.js` | Both ways between two users. |
| 🟩 | FE-118 | Chat settings and export | Everyone / trainers only / off; download chat file. | Static check | `room/chat.js` |  |
| 🟩 | FE-119 | Hands queue | Raise and lower hand; trainer calls on the next person. | Browser-tested | `room/engage.js` |  |
| 🟩 | FE-120 | Questions | Ask, vote, answer with optional text. | Browser-tested | `room/engage.js` | Ask and see tested. |
| 🟩 | FE-121 | Pace signals | Go faster, slower, lost, break; trainer sees counts. | Static check | `room/engage.js` |  |
| 🟩 | FE-122 | Reactions | Seven reactions floating up the screen for everyone. | Browser-tested | `room/engage.js`, `room/controls.js` |  |
| 🟩 | FE-123 | Quick check | One question with answers sent in seconds. | Static check | `room/engage.js` |  |
| 🟩 | FE-124 | Polls | Create, open, answer, close, share results, results bars, Excel and CSV download. | Browser-tested | `room/polls.js` | Full cycle tested. |
| 🟩 | FE-125 | Quizzes | Builder, open, attempt with timer and autosave, auto-send at the deadline, results table. | Browser-tested | `room/quiz.js` | Full cycle tested except the timer running out. |
| 🟩 | FE-126 | Whiteboard | Pen, box, oval, arrow, text, colours, widths, pages, permission for learners, snapshot, clear, pointer, picture export. | Browser-tested | `room/board.js` | Drawing and permission tested. |
| 🟩 | FE-127 | Files and presenting | Upload, versions, who sees a file, open, show a PDF or image page by page to the class. | Browser-tested | `room/materials.js` | Upload tested; presenting pages not. |
| 🟩 | FE-128 | Plan: agenda and timer | Agenda with start and done, shared countdown timer, extend the class. | Browser-tested | `room/agenda.js` |  |
| 🟩 | FE-129 | Plan: outcomes and notes | Tick outcomes; shared notes with conflict message; private notes. | Static check | `room/agenda.js` |  |
| 🟨 | FE-130 | Breakout groups and pairs | Trainer makes groups or pairs and brings everyone back; learners see their room. | Static check | `room/agenda.js` | No separate audio room for each group; learners stay on the main stage. |
| 🟩 | FE-131 | Live attendance | Learner sees own time; trainer sees everyone so far. | Browser-tested | `room/attendance-panel.js` |  |
| 🟩 | FE-132 | Recorder | Records the stage in the browser, uploads chunks, finalises when stopped or the class ends. | Browser-tested | `room/recording.js` | Recording uploaded and played back. |
| ⬛ | FE-133 | Real recording quality | Mixed real voices and screen at class scale. | Cannot test here | `room/recording.js` | Needs real devices and a long class. |
| 🟩 | FE-134 | Replay player | Speed, bookmarks, chapters, transcript search, captions, resume, watch time in media seconds. | Browser-tested | `room/replay-player.js` | Video loaded; transcript and marks not tried. |
| 🟩 | FE-135 | Caption upload and correction | Upload .vtt, correct lines, mark as checked, make captions. | Static check | `room/replay-player.js` |  |
| 🟩 | FE-136 | Help tab | Report a problem, library links, end-of-class checklist, chat reports. | Browser-tested | `room/help-panel.js` | Report sent. |
| 🟩 | FE-137 | Settings tab | Media presets, mute everyone, screen permissions, save and restore room state. | Browser-tested | `room/settings.js` | Preset applied. |
| 🟩 | FE-138 | Insights tab | Talk time, engagement, participation, activity, question topics, fair random pick. | Browser-tested | `room/insights.js` | Loads; pick not pressed. |
| 🟩 | FE-139 | More tab | Loads every catalog feature and each feature's own browser module into the room. | Browser-tested | `room/smart.js`, `smartkit.js` | Tab loads; individual features not exercised. |
| ⬜ | FE-140 | Live captions while speaking | Captions during the class. | — | — |  |
| ⬜ | FE-141 | Separate breakout audio | Each group talks in its own audio room. | — | — |  |
| ⬜ | FE-142 | Drag-and-drop file upload | Drop files onto the Files tab. | — | — | Button upload only. |
| ⬜ | FE-143 | Operating-system push notifications | Notifications when the app is closed. | — | — |  |
| ⬜ | FE-144 | Automated frontend tests | Unit and browser test suite checked into the repo. | — | — | Requested for a later batch. |
