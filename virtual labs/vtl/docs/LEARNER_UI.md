# Learner interface (batch 1)

A learner-facing app for the Virtual Technology Lab, served by the existing VTL server at `/learner/`
(for example `http://localhost:8090/learner/`, or under `VTL_BASE_PATH` when the portal mounts VTL).
It is plain ES modules with no build step and no runtime dependencies, so it can be dropped into the
portal later or rebuilt in TSX without changing the API.

## Run it

```
cd vtl
npm start                         # then open /learner/ and sign in (dev password: vtl-dev)
npm test                          # 591 tests, including tests/b7-learner*.test.mjs
node tools/build-sw.mjs           # run after editing anything under web/learner (refreshes the offline cache list)
```

UI checks that need jsdom (not a project dependency):

```
mkdir /tmp/jsd && cd /tmp/jsd && npm init -y && npm i jsdom
JSDOM_FROM=/tmp/jsd/ node <vtl>/tools/learner-ui-smoke.mjs     # 101 checks, drives the real app against a live server
JSDOM_FROM=/tmp/jsd/ node <vtl>/tools/learner-ui-trainer.mjs   # 8 checks on the trainer screens
JSDOM_FROM=/tmp/jsd/ node <vtl>/tools/learner-ui-security.mjs  # 17 checks on the SVG sanitiser and Markdown renderer
```

## What a learner can do

Labs and practice
- Browse all student-facing features by lab, search, filter (tried, new, favourites, review due), sort, favourite.
- **Workbench** for every feature: schema-driven form (text, number, JSON, area, choice fields), validation, presets,
  autosaved drafts, Ctrl+Enter to run, result renderer (tables, key/value tiles, sanitised SVG, JSON tree),
  compare with the previous run, save result, save as portfolio evidence, lab report (print, Markdown, HTML),
  share link with inputs, add to collections, ask for help, notes, run history for the feature.
- **Lab terminal**: `run IPL-003 cidr=10.0.0.0/24 newPrefix=26`, tab completion, history, `again`, `set`, `hist`, `note`, `fav`.
- **Collections** (own ordered lists), **saved results** (full result copies, up to 40, compare two).

Learning
- 19 **learning tracks** with a primer, a practice prompt on every step, progress, and a printable practice certificate.
- **Quizzes**: 228 questions (12 per track, 8 drawn per attempt, shuffled on the server, answers never sent before submit),
  placement check, explanations, history.
- **Spaced review** (SM-2), **daily challenge**, **glossary** (167 terms + flashcards), **reference sheets** (21).
- **Tasks** from trainers, checked against real runs made after pressing Start, with reflection and feedback.

Progress and habits
- XP, levels, 33 achievements, streaks with **rest days** and a calendar, weekly goals, study timer, planner,
  skills map (radar), insights (heat-map, weekly runs, time of day), practice summary (printable), weekly digest.
- Journal (Markdown), portfolio (EVL-004/005/010), global search, command palette (Ctrl+K), keyboard shortcuts.

Everyone
- English and Kiswahili (menus, dashboard, common buttons), dark mode, compact density, text size 85 to 160%,
  high contrast, readable typeface, reduced motion, offline use (service worker + queued study time and favourites), installable (manifest).

Trainers and admins also get a Trainer section: task manager (create, close), submissions review (inspect the learner's
evidence runs, accept or ask for revision), and the help-request queue.

## Server additions (`core/learner/`, 67 routes under `/api/v1/learner/`)

| File | Responsibility |
|---|---|
| `routes.mjs` | The route table; derives stats once per request |
| `runlog.mjs` | Per-learner run log (inputs, outcome, timing), 600 latest runs |
| `progress.mjs` | Stats, XP, levels, streaks (with rest days), activity grid, all recomputed from evidence |
| `achievements.mjs` | 33 predicates over the stats |
| `curriculum.mjs`, `primers.mjs`, `trythis.mjs` | 19 tracks, 176 steps, primers, practice prompts |
| `quizzes.mjs`, `quizbank.mjs` | Quiz engine (seeded shuffle, one open attempt, server-side grading), question bank |
| `reviews.mjs` | SM-2 spaced review |
| `tasks.mjs` | Trainer tasks, evidence-based completion, review |
| `help.mjs` | Learner to trainer help threads |
| `challenge.mjs` | Deterministic daily challenge |
| `personal.mjs` | Profile, favourites, presets, notes, goals, plan, time, rest days, collections, snapshots |
| `notifications.mjs` | Inbox with de-duplication and mutable types |

`core/app.mjs` has three small edits: the learner route mount, the `/learner` redirect, and `recordRun()` after every run.

## Honest limits

- **Not tested in a real browser.** The interface is exercised end to end in jsdom (101 + 8 + 17 checks) and every API
  path has server tests, but layout, drag-and-drop, real file pickers, printing and the service worker in a real browser
  have not been looked at. The register marks these black accordingly.
- **Tracks are MAU study paths, not the official CDACC unit mapping.** The unit-to-feature traceability file has no
  mapped units in this build, and the interface says so on the tracks page.
- **Quiz questions and glossary definitions were written for this build** and should be reviewed by a subject trainer.
  Kenyan statutory points (for example the 72-hour breach notice) are stated as of the build date.
- **Kiswahili is a first pass** and needs review by a Swahili speaker. Lab content stays in English.
- Trainers see one shared help queue; there is no class or cohort assignment in this build, so there is no push to a
  particular trainer.
- The older `/` pages (`index.html`, topology, timetable, seating) are unchanged apart from a link to the learner app.

## Terminal routes

`#/terminal` is the real shell workbench (see TERMINAL.md). The command-style lab console is at `#/terminal/labs`.

## Lab consoles

The sidebar links to the two lab consoles, `/netlab/ui/` and `/ailab/ui/`, with relative URLs so they keep working under
`VTL_BASE_PATH`. Signing in on the portal signs in on both consoles; signing out on any of the three signs out of all.
Each console has a "VTL portal" link back to `/learner/`.
