# Batch L2: the learner experience

Batch L2 continues batch L1 (`measur-live-class-batchL1.zip`) and concentrates on what a **learner** sees and does,
mostly on a phone. L1's backend and screens are unchanged except for the small edits listed under "Existing files touched".

## What was added

**12 backend services** (`src/services/l2/`, feature codes L2-001 to L2-012, one code per file, loaded like the batch 3-12 services):
public limits, learner hub, learner preferences, personal notes (versioned), study sheet, quiz review, attendance progress,
achievements, class transcript, network test support, weekly review and goals, key dates.

**26 learner screens** (`frontend/js/views/learn/`): learning hub, planner (week/month/agenda, clash warnings, calendar file),
notes library and editor (autosave, offline, conflict choice, safe markdown, replay marks), quiz centre, quiz attempt
(timer on the server clock, navigator, flags, offline-safe, auto-send), quiz review, study sheet, flashcards (Leitner),
glossary, replay library and study player (transcript search, marks, speed, resume), my progress (attendance calendar,
"what if I miss a class", certificate), my week and goals, key dates, revision planner, study timer, achievements,
preferences, connection test, offline centre, fix-a-problem troubleshooter, getting started, find anything, my data
(backup and restore), accessibility statement.

**In the live room** (`frontend/js/room/`): captions overlay with size/background choices and searchable history (FE-140),
a "My notes" tab, and a phone dock with a chat/tools sheet and focus mode.

**27 pure logic modules** (`frontend/js/learn/lib/`) with no DOM, so they are unit-tested in Node.

**Also:** high-contrast, reduced-motion and forced-colours CSS (FE-023), print styles (FE-022), the persisted offline write
queue (FE-037), Kiswahili for every learner sentence (about 1,100 strings; FE-039 for the L2 screens), class reminders that
run while the app is open, a "?" shortcuts help.

## Size

| | real lines (no blanks, no comments) |
|---|---|
| Production code, as originally written | 6,590 |
| Kiswahili strings | 1,145 |
| Unit tests (17 files) | 2,023 |
| Browser tests | 221 |
| **As written, before formatting** | **9,979** |
| JavaScript and CSS of the new code after Prettier (`printWidth 110`, single quotes) | **17,600** |

The first four rows are how the code was first written (long one-line expressions). Formatting with Prettier wraps them
and is the honest "lines of code" figure for the JavaScript and CSS; the Kiswahili data and Python browser tests are on top.
The new files are Prettier-formatted already.

## How it was verified

- `node --test tools/unit/` : **241 tests pass** (L1's plus 17 new files). They run a real server for the backend and
  test every pure module directly, including the translation files (nothing missing, nothing stale, placeholders kept).
- `node tools/bootcheck.js` : boots, 1,488 registry codes (12 new), no wiring problems.
- `node tools/frontend-wiring.mjs` : **349 distinct API calls, all match a real backend route** (method and path).
- Real-browser checks with headless Chromium (`npm run e2e:l2:demo`, then `npm run e2e:l2`):
  - `learner_l2.py`: 42 checks. Opens every screen, sends a quiz, saves a note and reloads, applies high contrast,
    runs the connection test, walks the troubleshooter, switches to Kiswahili, builds and reads back a backup file,
    makes a revision plan, uses the phone dock.
  - `offline_l2.py`: 14 checks. Goes offline mid-note and mid-quiz; the work waits on the device and is sent on return.
    Also the planner's week/month/agenda views and the calendar file.
  - `responsive_l2.py`: 22 screens at 390 px wide: no sideways overflow, no tap targets under 30 px.

## Bugs that testing found, and fixed (so you know what the checks are for)

1. Weekly review returned an error for a learner in a class with no attendance record yet.
2. Kiswahili reverted to English after reload (the save was cut off by the reload and the older server copy won).
3. Study-timer "skip" counted focus time twice (8 minutes became 33).
4. Week bounds were wrong across a daylight-saving change (a week is not always 168 hours).
5. The revision planner put every recall on review days and listed a topic twice on one day.
6. The Find box ignored typing until its data had loaded.
7. The attendance calendar cells were stretched by the global button height.
8. The phone chat sheet hid the message box behind the bottom dock.
9. In-class notes read conflict details from the wrong field of the error.
10. Troubleshooting steps contained claims I could not verify in this system (queue position, clock and sign-in, replay credit);
    they were rewritten.

## Existing files touched (small, deliberate)

`app.js` (routes, learner start-up), `layout/shell.js` (learner navigation), `views/home.js` (learners get the hub),
`views/replays.js` (learners get the replay library), `views/classroom.js` (captions tab, My notes tab, phone dock),
`views/class-detail.js` (before/after-class card for learners), `room/controls.js` (a `data-role="hand"` hook),
`core/icons.js` (`registerIcons`), `app.css` (three imports), `package.json` (scripts), the frontend manifests.

## Decisions to confirm

- **Seat limit.** The backend hard limit is 21 (browser-to-browser mesh) and L1's screens had "21" typed in sentences.
  You have said the college wants up to 70 learners per class. I did **not** raise the limit: 70 on a mesh would not work.
  L2 adds `GET /api/v1/public/limits` and the screens read the real limit from it, so the number follows the server.
  Reaching 70 needs the larger-class path (an SFU, or the YouTube mode you chose), which is not in this batch.
- **Learner notes are private**, including from trainers. If you want trainers to be able to read them, say so; it is a one-line access change but a policy decision.
- **Study timer, flashcards and study log live on the device** (not the account). The backup file covers them.

## What is not done

See `NEXT_BATCH.md` (batch L3).
