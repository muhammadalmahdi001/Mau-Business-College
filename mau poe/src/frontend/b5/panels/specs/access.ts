import { area, bool, json, list, num, panel, sel, text, date } from "../../kit/dsl";
const G = "Accessibility";
const SAMPLE_HTML =
  '<main><h1>Submit evidence</h1><form><label for="t">Title</label><input id="t" name="t"><img src="p.png"><button>Send</button></form></main>';
export const ACCESS = [
  panel(
    "POE-ACC-001",
    G,
    "Keyboard navigation audit",
    "Parses a page and reports controls a keyboard cannot reach, positive tabindex, missing focus order and click-only handlers.",
    [area("html", "Page HTML", { required: true, default: SAMPLE_HTML })],
  ),
  panel(
    "POE-ACC-002",
    G,
    "Screen-reader audit",
    "Checks names, roles and heading structure and lists the headings a screen reader would find.",
    [area("html", "Page HTML", { required: true, default: SAMPLE_HTML })],
  ),
  panel(
    "POE-ACC-004",
    G,
    "Alternative text audit",
    "Finds images without alt text, filename-like alt text, and evidence images with no description.",
    [area("html", "Page HTML", { default: SAMPLE_HTML })],
  ),
  panel(
    "POE-ACC-005",
    G,
    "Caption quality",
    "Checks WebVTT cue timing, line length, reading speed and coverage of the media duration.",
    [
      area("vtt", "WebVTT", {
        required: true,
        default:
          "WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nHello and welcome to the workshop.\n\n00:00:03.500 --> 00:00:07.000\nToday we measure and cut timber safely.",
      }),
      num("mediaDurationSec", "Media length (s)", { default: 8 }),
      num("maxWordsPerMinute", "Max words per minute", { default: 180 }),
    ],
  ),
  panel(
    "POE-ACC-008",
    G,
    "Low-bandwidth upload plan",
    "Chunk size and parallelism for a connection speed, with advice for metered or unstable networks.",
    [
      num("measuredKbps", "Measured speed (kbps)", { required: true, default: 256 }),
      num("fileBytes", "File size (bytes)", { required: true, default: 20_000_000 }),
      num("connectionDrops24h", "Drops in 24 h", { default: 4 }),
      bool("metered", "Metered connection", { default: true }),
    ],
  ),
  panel(
    "POE-ACC-015",
    G,
    "Hide small groups in reports",
    "Suppresses cells below a minimum size so accommodation details cannot identify a person.",
    [
      json("rows", "Rows", [
        { programme: "PRG1", accommodation: "extra_time" },
        { programme: "PRG1", accommodation: "extra_time" },
        { programme: "PRG2", accommodation: "screen_reader" },
      ]),
      text("viewerRole", "Viewer role", { required: true, default: "programme_coordinator" }),
      num("suppressBelow", "Suppress groups below", { default: 5 }),
      list("groupBy", "Group by", { default: "programme" }),
    ],
  ),
];
void sel;
void date;
