# NETLAB and AILAB frontends

Two complete browser frontends, plain ES modules, no build step, no third-party code.
They replace the small consoles that were in each service's `ui/` folder (kept in `previous-ui-backup/`).

## Install

This is the full repository with the new frontends already installed in `vtl/microservices/netlab/ui/` and `vtl/microservices/ailab/ui/`.
Besides those two folders, the portal sidebar and three docs were changed (see Integration below). The old consoles are in `vtl/previous-ui-backup/` if you need to roll back.
The services already serve those folders at `/netlab/ui/` and `/ailab/ui/`; nothing else changes.
Sign in by pasting a VTL access token (the same one the old consoles used).

## Size

10,026 lines in 61 files: NETLAB 5,462 (31 files), AILAB 4,564 (30 files).
By type: JavaScript 9,416, CSS 570, HTML 40. Blank lines are 841 of the total.
`kit.js` exists once per lab, because each lab serves its own folder and cannot import from the other.

## What is in NETLAB

Dashboard, lab library and lab detail, templates, projects (rename, duplicate, import, export, delete), progress by topic,
and a workspace with an SVG topology canvas (pan, zoom, drag, cable dialog, place devices, tidy layout, packet replay) and an inspector
for devices, interfaces, hosts, services and cables. Dock tabs: terminal with completion and config paste, send traffic with trace viewer
and result history, device tables and control plane, captures with display filter, configuration (unsaved-change diff and recipes),
analysis (health, addressing, config review, single points of failure, reachability, failure what-if, capacity, compliance),
documentation (inventory, cables, IP plan, VLAN plan, as-built), notes, lab brief with grading and hints, snapshots, faults, logs.
Also exams with a timer, subnetting practice, calculators, command explorer, command palette (Ctrl+K), keyboard help (?).
Trainer screens: class overview, learners (open their projects), scenario authoring with verify and publish, exam administration, compliance baseline, audit log.

## What is in AILAB

Overview with quota meters and job activity, datasets (upload, paste, generate, rows, profile, charts, suggested fixes, prepare, compare),
train studio (train, tune, AutoML, compare algorithms), explore (cluster, embed, anomalies, forecast, text, reinforcement learning,
neural network playground, language model), evaluate (explain, drift, fairness, batch scoring), jobs with live streaming and a viewer for every result type,
experiments (leaderboard, parameter importance, parallel coordinates, settings vs scores, compare), runs, model registry (versions, stages,
try-it form from the model schema, CSV batch scoring, monitoring, usage, routing, model card, lineage), model comparison, algorithm browser,
glossary, tools and notebook, service admin, command palette.

## Integration with the portal

- The sidebar of the learner portal now has two links, "Network lab console" and "AI lab console" (`web/learner/js/components/layout.mjs`). They use relative URLs, so they work under `VTL_BASE_PATH`.
- Both consoles sign in from the portal session (`sessionStorage['vtl-token']`, same origin), so no token is pasted. Signing out of any of the three signs out of all.
- Each console has a "VTL portal" link back to `/learner/`.
- Both consoles take their API and WebSocket paths from their own address, so they work through the core and under a path prefix.
- Docs updated: `docs/NETLAB.md`, `docs/AILAB.md`, `docs/LEARNER_UI.md`.

Outside the two `ui/` folders, only those four files changed.

## How it was checked

Both services were started locally and every screen was loaded in a simulated browser (jsdom) against real responses.
The core was then started in front of both services (with and without `VTL_BASE_PATH`) and the consoles were loaded through it using only a portal login.
Live job events (AILAB) and cable-change events (NETLAB) were confirmed over the core's WebSocket proxy. The repository's own suite passes: 591 tests, 0 failures.
Forms were submitted for training, tuning, AutoML, comparison, every Explore and Evaluate kind, scenario authoring and verification,
cabling, device placement, interface editing, grading, prediction, dataset creation and data fixes.
Real defects found this way were fixed (for example a dead train form and a dialog button handler).
Not tested: a real browser, screenshots or visual polish, the browser side of live WebSocket updates (the socket was tested directly, and the job page also polls every 4 seconds), and canvas drawing for the neural network playground.

## Problems found in the services (not changed)

1. NETLAB: running a DHCP request on a host with a static address, when no server answers, clears the prefix length but keeps the IP.
   The project then fails to load (`422 Invalid prefix length: null`) and every analysis fails. The frontend snapshots first, warns, and shows a recovery screen.
2. NETLAB: configuration preview returns 200 for lines that apply then rejects, so preview cannot catch syntax errors. Apply also keeps the lines that were valid.
3. AILAB: prediction confidence can be fractionally above 1 (1.0000000000000004). The frontend clamps it.
4. AILAB: the explain job rejects `lime` as a method; LIME comes back inside `local`.
5. Both services rate limit bursts (HTTP 429). The frontend explains this and retries batch scoring.
