// Pure helpers used by the learner interface: formatting, CSV, diffs, chart scales, XP rules.
import test from "node:test";
import assert from "node:assert/strict";
import {
  addDay,
  bytes,
  clock,
  dateOnly,
  duration,
  mondayOf,
  num,
  ordinal,
  pct,
  plural,
  relTime,
  titleCase,
  truncate,
  initials,
  labName,
  labShort,
} from "../web/learner/js/lib/format.mjs";
import {
  parseCsv,
  toCsv,
  debounce,
  deepEqual,
  groupBy,
  sortBy,
  escapeRegExp,
  clamp,
} from "../web/learner/js/lib/util.mjs";
import { diffLines, diffObjects, changedOnly, stats } from "../web/learner/js/lib/diff.mjs";
import { niceScale } from "../web/learner/js/lib/charts.mjs";
import { choicesOf, defaultText, defaultsOf, validateField } from "../web/learner/js/lib/form.mjs";
import { XP_RULES } from "../web/learner/js/lib/xp-rules.mjs";
import { XP } from "../core/learner/progress.mjs";

test("formatting: numbers, bytes, durations, clocks, ordinals", () => {
  assert.equal(num(1234567), "1,234,567");
  assert.equal(num("x"), "–");
  assert.equal(pct(12.345, 1), "12.3%");
  assert.equal(plural(1, "run"), "1 run");
  assert.equal(plural(2, "run"), "2 runs");
  assert.equal(plural(2, "index", "indices"), "2 indices");
  assert.equal(bytes(500), "500 B");
  assert.equal(bytes(1536), "1.5 KB");
  assert.equal(bytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(duration(250), "250 ms");
  assert.equal(duration(45000), "45s");
  assert.equal(duration(125000), "2m 05s");
  assert.equal(duration(3900000), "1h 05m");
  assert.equal(clock(65), "01:05");
  assert.equal(clock(3725), "1:02:05");
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal), [
    "1st",
    "2nd",
    "3rd",
    "4th",
    "11th",
    "12th",
    "13th",
    "21st",
    "22nd",
    "101st",
    "111th",
  ]);
  assert.equal(truncate("abcdefghij", 5), "abcd…");
  assert.equal(titleCase("subnet_mask-calc"), "Subnet Mask Calc");
  assert.equal(initials("Silas Omondi Onyango"), "SO");
  assert.equal(labName("IPLAB"), "Networking");
  assert.equal(labName("NEWLAB"), "NEWLAB");
  assert.equal(labShort("CYBLAB"), "CYB");
});

test("formatting: dates are calendar dates with no timezone drift", () => {
  assert.equal(dateOnly("2026-11-12"), "12 Nov 2026");
  assert.equal(dateOnly("2026-01-05T23:59:59Z"), "5 Jan 2026");
  assert.equal(addDay("2026-02-28", 1), "2026-03-01");
  assert.equal(addDay("2026-03-01", -1), "2026-02-28");
  assert.equal(addDay("2026-12-31", 1), "2027-01-01");
  assert.equal(mondayOf("2026-11-12"), "2026-11-09");
  assert.equal(mondayOf("2026-11-15"), "2026-11-09");
  assert.equal(mondayOf("2026-11-09"), "2026-11-09");
});

test("relative time reads naturally in both directions", () => {
  const now = Date.parse("2026-11-12T12:00:00Z");
  const at = (ms) => new Date(now + ms).toISOString();
  assert.equal(relTime(at(-10000), now), "just now");
  assert.equal(relTime(at(-5 * 60000), now), "5 minutes ago");
  assert.equal(relTime(at(-60 * 60000), now), "1 hour ago");
  assert.equal(relTime(at(-3 * 86400000), now), "3 days ago");
  assert.equal(relTime(at(2 * 3600000), now), "in 2 hours");
  assert.equal(relTime("not a date", now), "");
});

test("csv: quoting, embedded quotes, commas and newlines round-trip", () => {
  const rows = [
    ["name", "note"],
    ["Ann", 'said "hi", left'],
    ["Bob", "line1\nline2"],
    ["Cy", ""],
  ];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
  assert.equal(toCsv([["a,b", "c"]]), '"a,b",c');
  assert.equal(toCsv([[null, undefined, 5, { x: 1 }]]), ',,5,"{""x"":1}"');
  assert.deepEqual(parseCsv("a,b\r\n1,2\r\n"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("util helpers", () => {
  assert.equal(clamp(5, 1, 3), 3);
  assert.equal(escapeRegExp("a.b*c"), "a\\.b\\*c");
  assert.ok(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
  assert.ok(!deepEqual({ a: 1 }, { a: 1, b: undefined }));
  assert.deepEqual([...groupBy([1, 2, 3, 4], (x) => x % 2).get(0)], [2, 4]);
  assert.deepEqual(
    sortBy(
      [
        { n: 2, s: "b" },
        { n: 1, s: "z" },
        { n: 2, s: "a" },
      ],
      "n",
      "s",
    ).map((x) => x.s),
    ["z", "a", "b"],
  );
});

test("debounce waits, collapses calls and can be flushed", async () => {
  const seen = [];
  const d = debounce((x) => seen.push(x), 30);
  d(1);
  d(2);
  d(3);
  assert.deepEqual(seen, []);
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(seen, [3]);
  d(4);
  d.flush(5);
  assert.deepEqual(seen, [3, 5]);
});

test("object diff names changed, added and removed paths; identical values report nothing", () => {
  const d = diffObjects(
    { a: 1, b: { c: [1, 2] }, gone: true },
    { a: 2, b: { c: [1, 2, 3] }, fresh: "x" },
  );
  const by = Object.fromEntries(d.map((x) => [x.path, x.kind]));
  assert.equal(by.a, "changed");
  assert.equal(by["b.c[0]"], "same");
  assert.equal(by["b.c[2]"], "added");
  assert.equal(by.gone, "removed");
  assert.equal(by.fresh, "added");
  assert.deepEqual(
    changedOnly(d)
      .map((x) => x.path)
      .sort(),
    ["a", "b.c[2]", "fresh", "gone"],
  );
  assert.deepEqual(changedOnly(diffObjects({ x: [1, { y: 2 }] }, { x: [1, { y: 2 }] })), []);
});

test("line diff keeps common lines and reports additions and removals", () => {
  const d = diffLines("a\nb\nc\nd", "a\nc\nd\ne");
  assert.deepEqual(
    d.map((l) => `${l.op}${l.text}`),
    [" a", "-b", " c", " d", "+e"],
  );
  assert.deepEqual(stats(d), { added: 1, removed: 1, same: 3 });
  assert.deepEqual(
    diffLines("same", "same").map((l) => l.op),
    [" "],
  );
});

test("chart scale picks round tick steps", () => {
  assert.deepEqual(niceScale(0), { max: 1, step: 0.25 });
  assert.deepEqual(niceScale(7), { max: 8, step: 2 });
  // 43/4 = 10.75 → mantissa 1.075 → step 2×10 → max 60;  980/4 = 245 → mantissa 2.45 → step 5×100 → max 1000
  assert.deepEqual(niceScale(43), { max: 60, step: 20 });
  assert.deepEqual(niceScale(980), { max: 1000, step: 500 });
  for (const v of [1, 9, 43, 123, 980, 5400, 0.37]) {
    const s = niceScale(v);
    assert.ok(s.max >= v, `max covers ${v}`);
    assert.ok(s.max / s.step <= 8, `few ticks for ${v}`);
  }
});

test('form helpers: choices from "a | b" labels, defaults, number and JSON validation', () => {
  assert.deepEqual(choicesOf({ type: "text", name: "action", label: "submit | list | diff" }), [
    "submit",
    "list",
    "diff",
  ]);
  assert.equal(choicesOf({ type: "text", name: "x", label: "Some free text" }), null);
  assert.deepEqual(choicesOf({ type: "text", name: "x", options: ["a", "b"] }), ["a", "b"]);
  assert.equal(defaultText({ type: "json", default: { a: 1 } }), '{\n  "a": 1\n}');
  assert.equal(defaultText({ type: "number", default: 26 }), "26");
  assert.equal(defaultText({ type: "text" }), "");
  assert.deepEqual(
    defaultsOf([
      { name: "n", type: "number", default: 3 },
      { name: "t", type: "text", default: "hi" },
    ]),
    { n: "3", t: "hi" },
  );
  assert.equal(validateField({ type: "number", name: "n" }, "abc"), "n must be a number");
  assert.equal(validateField({ type: "number", name: "n" }, ""), null);
  assert.equal(validateField({ type: "number", name: "n" }, "1e3"), null);
  assert.match(validateField({ type: "json", name: "j" }, "{bad"), /Not valid JSON/);
  assert.equal(validateField({ type: "json", name: "j" }, '{"ok":1}'), null);
});

test("the XP rules on the help page agree with the server constants", () => {
  const text = XP_RULES.map(([a, b]) => `${a} ${b}`).join(" | ");
  assert.match(text, new RegExp(`\\+${XP.firstRun} XP`));
  assert.match(text, new RegExp(`\\+${XP.repeatDay} XP \\(max ${XP.repeatDayCap}`));
  assert.match(text, new RegExp(`\\+${XP.trackComplete} XP`));
  assert.match(text, new RegExp(`\\+${XP.taskAccepted} XP \\(\\+${XP.taskOnTimeBonus}`));
  assert.match(text, new RegExp(`\\+${XP.quizPass} XP \\(\\+${XP.quizPerfect}`));
  assert.match(text, new RegExp(`\\+${XP.review} XP \\(max ${XP.reviewDayCap}`));
});
