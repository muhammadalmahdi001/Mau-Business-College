# Batch F5: the remaining 279 features

F5 finishes the register. Every row that F1 to F4 left as "Remaining" now has a screen where a person can use it,
and each of those screens runs the real rule service behind the feature. `F1-FEATURE-STATUS.csv` has a new
column, **F5 status**, that says where each of the 279 is found ("Wired: Review workbench › Evidence review (assessor)").
`npx tsx tools/f5-status.ts` writes that column from the code, so it cannot drift.

## How it works

Each feature is one entry in a table (`src/backend/bff/f5/specs-*.ts`):

| Part | What it is |
|---|---|
| `code`, `screen`, `group` | The service it runs and where people find it. |
| `title`, `purpose` | Plain words for the card. |
| `personas` | Which roles see the card. The service still decides who may run it. |
| `fields` | The questions. A learner is never asked for an identifier: choices come from lists the server builds for that person. |
| `build` | Turns the answers into the service input, reading records already in the store (decisions, evidence, criteria, earlier tasks). |
| `summarise` | Optional. Turns the service answer into plain words. Without it, one is derived from the answer. |
| `save` | Optional. Writes a lasting record or applies the change (an assignment, a deadline extension, a portfolio, criteria). 61 features do. |
| `sample` | Values the tests use. |

`/f5/screen/:id` describes a screen for the signed-in person. `/f5/run/:code` checks the answers, runs the service as
that person, writes the run to a history (also when it is refused) and returns the answer. `/f5/hub` lists the
screens, `/f5/runs` the history, `/f5/records` the lasting records (role-scoped), `/f5/coverage` (administrators) what has been used.

**Screens** (15): Review workbench, Assignment and workload, Assessment planning, Evidence capture, Continuous
assessment, Portfolio administration, Curriculum and mapping, Decisions and results, Evidence quality, Verification and
moderation, Appeals support, Workplace learning, Recognition of prior learning, Virtual Business Lab link, Records and
compliance. Every role has **More tasks** (`/work`) in the menu, and the screen it uses most has its own entry.

## Backend that was missing and is now written

- Assigning, handing over and reassigning after a conflict really open the review, close the old one, set the portfolio's assessor and tell the assessor (`f5/assign.ts`).
- Conflict declarations are remembered and feed assignment, workload and handover, so a declared conflict stops an assignment.
- Deadline extensions and submission exceptions are kept and counted by the overdue view.
- Assessment tools have a life cycle (draft, validation, approved, retired) that needs three different people, and decisions can name the tool used.
- Creating a portfolio, transferring it to another programme, and closing or reopening it are applied (not only checked).
- A checked CSV import can add criteria; accommodations, translations, personal-data requests and privacy incidents have records.
- Notification preferences are kept per person and used by the next check.
- `/f5/records` lists what tasks saved. A learner sees only their own records and a short list of kinds meant for learners (a test found and fixed a first version that showed staff declarations to the learner they were about).
- `declarationSigned` in `learner.ts` is now exported so readiness checks can use it.

## What was tested

- `tests/f5/features.test.ts`: all 279 features run through the server with their sample values, as the first role that may use them. 269 succeed; 10 are refused in plain language because the demo data does not hold what the rule needs (a submitted portfolio, a verified one, an unseen evidence item, a finished export, an assigned independent reviewer): ASSR-009, QUAL-004, SUB-008, SUB-013, SUB-014, REF-009, MAP-020, CORE-018, STO-009, APPEAL-009. A refusal must be a 4xx with a reason; anything else fails the test. Also: one history row per run, role gating, and plain sentences for missing or wrong answers.
- `tests/f5/behaviour.test.ts` (14 tests): who sees which screen, learner list scoping, conflict blocks assignment, assignment opens a review, extension is counted, tool life cycle, portfolio creation, import, preferences, records by role, history by role, refusals are kept, coverage, menu entries.
- `tests/f5/ui.test.ts` (11 tests): narrowing of choices, what is sent, every kind of field renders, empty choice lists say so, the answer panel, routes, Kiswahili covers every English word.

Not run here: the browser tests (`tests/b5/ui.test.ts`, TST-021) need Playwright and a browser, TST-020 needs PostgreSQL,
and AUTO-018 fails when the sandbox disk is nearly full. None of them touch F5 code. **The new screens have not been
opened in a real browser.** Please do that before relying on them, in particular on a phone.

## Known gaps

- The names, purposes and field labels of the 279 tasks come from the server in English. The chrome around them (buttons, tabs, hub, history, records) is in English and Kiswahili.
- Some features are checks only (they tell you the answer and write nothing). That is deliberate where the service is a rule, not a record, but it means the result is not applied anywhere until a person acts on it.
- Sample values only prove a feature runs. They are not a substitute for a trainer, assessor or coordinator trying their own tasks.
- `POE-ASMT-005` and the other task-dependent features need tasks defined first (Assessment planning › Plans › Map tasks to criteria); the demo has none.
- Several lists (tools, plans, meetings) are filled by earlier tasks; on a fresh install they start empty.

## Adding a feature later

Add an entry to a `specs-*.ts` file, give it a screen and group from `screens.ts`, write a `sample`, run
`npx tsx --test tests/f5/features.test.ts` and then `npx tsx tools/f5-status.ts`.
