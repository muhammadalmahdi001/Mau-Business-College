# Batch L4 — the trainer's board and tools

The whiteboard is now a **board studio**: an unbounded board of editable objects (not a flat picture), with the tools a trainer needs to teach and write comfortably.
Replaces `frontend/js/room/board.js` (the old 314-line canvas). The old routes in `f14-whiteboard.js` still work (older clients, export of legacy ops); the new studio uses `/api/v1/sessions/:sid/l4/...`.

Size: about 11,000 lines of JavaScript (frontend board 6,100 incl. 3,900 in pure libraries; backend 1,900; tests 2,000+), plus `frontend/css/board.css`, about 170 Kiswahili entries and the docs.

## What a teacher can do now

| Need | How |
|---|---|
| Write without a mouse | Pen with pressure and a steadiness setting, palm rejection (a resting hand is ignored while a pen is used), stylus eraser end, two-finger pan and pinch zoom |
| Speak and it is written | Microphone button (Ctrl+Shift+M). Words become lines of text; "comma", "full stop", "new line", "bullet point …", "heading …", "formula x squared plus two x equals five" (typeset as x² + 2x = 5), "draw a circle / a cube / a graph", "undo that", "next page", "start a timer for 5 minutes", "colour red". English and Kiswahili. Everything spoken is also kept as a timed lesson transcript |
| Hand-draw a figure, then make it exact | Draw a cube, select it, press **Make accurate**: the board reads the sketch (corners, edges), names it (cube or cuboid, prism, pyramid, triangle, rectangle, circle …), pre-fills the proportions, and asks for the real dimensions. Choosing the *Length* box colours the length edges on your board. **Draw it on the board** replaces the sketch with the exact drawing at the same place and size, with measurements, hidden edges dashed, and optionally the volume and area working written underneath |
| Draw from dimensions without a sketch | Diagrams gallery: cube, cuboid, triangular and regular prisms, pyramids, tetrahedron, frustum, cylinder, cone, sphere, hemisphere; triangle (SSS, SAS, ASA, AAS, RHS and the ambiguous SSA case with both triangles), square, rectangle, parallelogram, rhombus, trapezium, regular polygons, circle, sector, ellipse, angle. Oblique, isometric, front/top/side and a three-view engineering drawing (elevation, plan, end view) |
| Straight lines and clean shapes | Hold the pen still for half a second: the stroke becomes a line, box, oval or triangle. Put a ruler on the board and draw along its edge. Shapes tool (14 shapes, shift for square/circle/45°). "Tidy shapes" cleans up a selection |
| Maths | Graph any function (typed the way you say it), roots marked, best-fit line through plotted points, analysis (roots, y-intercept, lowest and highest point); formulas (fractions, roots, powers, sums, integrals, chemistry); tables (paste from a spreadsheet); charts (bar, pie, line) and poll results as a chart; ruler, protractor, set square; measure tool; dimension lines in the board's scale |
| Science / TVET | 40+ symbols: circuit parts, logic gates, flowchart shapes, laboratory glass, workshop and plumbing parts; connectors that follow the shapes when moved; mind maps with auto layout; code blocks |
| Teach the class | Laser pointer, spotlight (everyone else dims), follow-the-trainer view, live drag preview, server-synchronised timer with bell, fair random picker, group maker that avoids earlier pairings and can write the groups as a table, learners ask for a turn and get timed drawing rights, learner sticky notes approved by the trainer |
| Keep and reuse | Pages (copy, reorder, paper: squares, graph paper, lined, dots, isometric dots, dark board), board scale in cm/mm/in, private trainer notes per page, library of saved diagrams and pages, replay (scrub back through the lesson), saved copies before every clear or delete, PDF / SVG / PNG export, undo and redo for everyone |

## Services (one feature code each)

| Code | What | Status |
|---|---|---|
| L4-001 | Board engine: validated operations, ownership, atomic apply, batch id (retry-safe), compaction, live broadcast, catch-up from a version | Built and tested |
| L4-002 | Pages: add, copy, rename, delete, reorder, paper, scale, snap grid, private notes | Built and tested |
| L4-003 | Pictures: content-sniffed upload, limits, served to the class only | Built and tested |
| L4-004 | Geometry: dimensions checked, measures and working, commit that replaces a sketch | Built and tested |
| L4-005 | Reading a sketch: strokes straightened, corners found, matched to solids and figures | Built and tested |
| L4-006 | Maths: spoken maths to formula, graph checks, function analysis, best fit | Built and tested |
| L4-007 | Dictation record: timed transcript, release to learners | Built and tested |
| L4-008 | Trainer library | Built and tested |
| L4-009 | Export: PDF and SVG | Built and tested; PDF opened with poppler |
| L4-010 | Timer: server-owned end time | Built and tested |
| L4-011 | Roster tools: fair picker, groups | Built and tested |
| L4-012 | Turns and sticky approval | Built and tested |
| L4-013 | Live pointers: laser, spotlight, follow view, drag preview | Built and tested |
| L4-014 | History and replay | Built and tested |
| L4-015 | Snapshots and restore | Built and tested |
| L4-016 | Personal board settings | Built and tested |
| L4-017 | Poll to chart | Built and tested |

## How it is checked

- `node --test tools/unit/*.test.js`: 330+ tests (all earlier tests still pass; new: `l4-board-engine`, `l4-board-tools`, `l4-libs`, `l4-i18n`).
- `npm run ui:board` (needs `jsdom` and `@napi-rs/canvas`; set `UI_NODE_MODULES` to the folder holding them): the **real board studio** runs in jsdom against a **real booted server**. 9 flows: sketch a cuboid → Make accurate → exact solid on the server; speaking onto the board (through a stand-in recogniser) incl. formulas and "undo that"; a learner sees live strokes, is refused, is given a turn and draws; shapes, hold-to-snap, ruler straight edge, eraser cutting a line, move, undo/redo; graph, formula, table, chart and symbol editors; timer and picker; pages following the trainer, sticky approval, spotlight, follow view, paper change; clear and restore.
- `node tools/frontend-wiring.mjs`: all 394 frontend API calls match a backend route.
- The geometry was also checked by eye: every solid and plane figure rendered to an image (hidden edges, labels, three-view), a PDF page rendered with poppler, and a full board painted through the board's own canvas painter.

## Black box (built, but not provable here)

- **Not run in a real browser.** The browser tests use jsdom and a software canvas. Real pen pressure, palm rejection, pinch zoom, stylus buttons, CSS layout on phones and tablets, and the look of the toolbar have not been seen on a device. Please try the board on the trainers' tablets.
- **Speech recognition** is the browser's (Chrome, Edge, Safari). The test uses a stand-in; the recogniser itself, microphone permission and Kiswahili recognition quality are the browser's.
- **Handwriting to text** uses the Handwriting Recognition API, which only some Chromium builds have. Where it is missing the teacher is told so and pointed to speaking or typing; nothing is faked.
- The timer bell uses the browser's audio and has not been heard.

## Limits and honest notes

- Oblique drawings follow the cabinet convention: depth is drawn at half length at 45°. Isometric and three-view are true to scale.
- Recognition is a guess ranked by how well the sketch matches; the teacher always confirms the shape and types the real numbers. It reads straight-edged solids, plane figures, circles/ovals, cylinders, cones and spheres; it does not read freehand curves such as sectors.
- Kiswahili: all toolbar labels, panel titles, buttons and the main messages (more than nine in ten labels, checked by a test). Some long help sentences and shape names in the gallery are still English.
- A page holds up to 3,000 objects and 40 pages; pictures up to 1.5 MB (the browser shrinks them first). PDF text uses the standard PDF fonts, so italic is not kept and unusual symbols come from the Symbol font.
- Changes by two people to the same object: the last change wins; an undo step for an object someone else deleted is skipped quietly.
- Learners' undo history is lost when the page is reloaded.
