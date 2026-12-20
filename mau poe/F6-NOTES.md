# Batch F6: Portfolio built end to end, and the gaps between back end and screens

## Why "Portfolio" showed "We could not find that page"

The back end sent links such as `/portfolio/E1` (notices, the activity timeline) but the app had no
`/portfolio/:id` screen. The Portfolio tab stays highlighted for every `/portfolio/...` path, so it looked like the
button itself was broken. `/portfolio/:id` and the old `/portfolio?open=<id>` now open that evidence item.
A scan of every link target in the back end and the front end against the route table found no other dead target.

## Portfolio (the bottom-bar button)

`GET /portfolio/overview` (`portfolioOverview` in `bff/learner.ts`) feeds one hub page (`f6/PortfolioHub.tsx`):

| Part | What it shows |
|---|---|
| Summary | Status, criteria covered, programme, assessor, trainer, target date, waiting and returned counts |
| What to do next | One next step worked out from real data (add evidence, fix returned, sign, submit, wait, verified) |
| Evidence tab | The existing list, filters, search and grid/list views |
| Coverage tab | Each unit, each criterion, the evidence that counts for it, a link to add evidence where there is none |
| Status tab | What blocks submission, results so far, submission receipts, state history |

A learner with no portfolio gets an explanation instead of an error on every learner screen (`f6/LearnerGate.tsx`;
Profile and Notifications stay reachable). The back end still answers 404 for those calls; the gate asks `/portfolio/overview` first.

## Back end without a screen, now with one

| Back end | Screen |
|---|---|
| `POST /evidence/:id/criteria` | "Change criteria" dialog on the evidence page. Adds and removes. Repeats are harmless. A criterion a final decision relies on cannot be removed. Evidence detail now says `canTag`. |
| `GET /search` | The `/` palette searches the learner's evidence, criteria and feedback (debounced, server side). |
| `GET /verify/report` | Verifier › Report, with CSV download (`/report`). |
| `GET /workplace/dates` | "Key dates" card on the Workplace overview. |
| `GET /f5/coverage` | System administrator › Usage coverage (`/coverage`). |

Front end without a back end: none found.

## Bugs fixed

- The Content Security Policy blocked every `blob:` image, so evidence thumbnails, previews, video and audio were broken. `img-src` and `media-src` now allow `blob:`.
- The Actions bottom tab showed the raw key `tab.actions` for assessors, verifiers and trainers.
- Adding the same criterion twice failed with "already linked"; criteria set at upload could not be removed.

## Tests

`tests/f6/portfolio.test.ts` (4): overview from real data, learner isolation and the empty state, add/remove/repeat/other-learner for criteria, Kiswahili coverage and placeholders for every F6 string.
Two older tests fail in a sandbox with no PostgreSQL and no network and fail identically on F5: `POE-AUTO-018` (live health probes) and `POE-TST-020` (real PostgreSQL). `tests/b5/ui.test.ts` needs `npm run build:console` first (it serves `dist/`).

## Checked

Older suite on the final code: 2602 tests, 2600 pass, the 2 failures are the environmental ones above (the F6 tests were run separately; `npm test` only started listing them in F7). In Chromium: phone and
desktop width with no sideways scroll, arrow keys move between the portfolio tabs, the criteria dialog takes focus and closes on
Escape, and no unnamed buttons, links or inputs on the three tabs. A real screen reader (NVDA/TalkBack) was not run.
Persona navigation is gated by `CURRENT_BATCH` (now `F6`).
