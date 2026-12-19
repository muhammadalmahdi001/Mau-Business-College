// A11 — trainer authoring: file serving, file deletion guard, rubric rules (TRN008, TRN014). Pure-library tests.
import test from "node:test";
import assert from "node:assert/strict";
import { contentDisposition } from "../src/lib/content-disposition.js";
import { EMPTY_USAGE, isInUse, isRecordUsage, usageMessage } from "../src/lib/media-usage.js";
import { checkCriteria, rubricLockMessage } from "../src/lib/rubric-rules.js";

test("plain ASCII names keep the simple header", () => {
  assert.equal(contentDisposition("inline", "week1.pdf"), 'inline; filename="week1.pdf"');
});

test("an en dash or accents give an ASCII fallback plus filename* and nothing above U+00FF in the header", () => {
  const h = contentDisposition("attachment", "Lesson 1 – Intro (résumé).pdf");
  assert.ok(/^[\x20-\x7e]+$/.test(h), "header must be printable ASCII");
  assert.ok(
    h.includes("filename*=UTF-8''Lesson%201%20%E2%80%93%20Intro%20%28r%C3%A9sum%C3%A9%29.pdf"),
  );
  assert.ok(h.includes('filename="Lesson 1 _ Intro (r_sum_).pdf"'));
});

test("quotes, CR/LF and percent signs cannot break out of the header", () => {
  const h = contentDisposition("attachment", 'a"b\r\nSet-Cookie: x=1%.txt');
  assert.ok(!/[\r\n]/.test(h));
  assert.ok(!h.includes('a"b'));
});

test("an empty name still produces a usable header", () => {
  assert.equal(contentDisposition("attachment", "  "), 'attachment; filename="download"');
});

test("a free file has no usage message", () => {
  assert.equal(isInUse(EMPTY_USAGE), false);
  assert.equal(usageMessage(EMPTY_USAGE), null);
});

test("every kind of use blocks deletion and student work is named first", () => {
  for (const u of [
    { lessons: ["L1"] },
    { attachments: 1 },
    { submissions: 1 },
    { feedback: 1 },
    { evidence: 1 },
  ]) {
    assert.equal(isInUse({ ...EMPTY_USAGE, ...u }), true);
  }
  const msg = usageMessage({
    lessons: ["Intro"],
    attachments: 2,
    submissions: 3,
    feedback: 1,
    evidence: 1,
  })!;
  assert.ok(
    msg.startsWith(
      "Still used by 3 student submissions; 1 piece of competency evidence; 1 feedback note; 2 lesson attachments; lesson Intro",
    ),
  );
});

test("long lesson lists are shortened", () => {
  const msg = usageMessage({ ...EMPTY_USAGE, lessons: ["a", "b", "c", "d", "e", "f", "g"] })!;
  assert.ok(msg.includes("and 2 more"));
});

test("student work and evidence are record usage; lessons are not", () => {
  assert.equal(isRecordUsage({ ...EMPTY_USAGE, submissions: 1 }), true);
  assert.equal(isRecordUsage({ ...EMPTY_USAGE, evidence: 1 }), true);
  assert.equal(isRecordUsage({ ...EMPTY_USAGE, lessons: ["x"] }), false);
});

test("rubric marks add up with decimals (0.1 + 0.2 style sums)", () => {
  const r = checkCriteria(
    [
      { name: "A", maxMarks: 0.1 },
      { name: "B", maxMarks: 0.2 },
    ],
    0.3,
  );
  assert.equal(r.ok, true);
});

test("rubric total must match the assessment", () => {
  const r = checkCriteria(
    [
      { name: "A", maxMarks: 10 },
      { name: "B", maxMarks: 5 },
    ],
    20,
  );
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.message.includes("add up to 15"));
});

test("names are trimmed, required and unique ignoring case", () => {
  assert.equal(checkCriteria([{ name: "  ", maxMarks: 5 }], 5).ok, false);
  assert.equal(
    checkCriteria(
      [
        { name: "Clarity", maxMarks: 5 },
        { name: " clarity ", maxMarks: 5 },
      ],
      10,
    ).ok,
    false,
  );
  const ok = checkCriteria([{ name: "  Clear   writing ", maxMarks: 5 }], 5);
  assert.equal(ok.ok && ok.criteria[0].name, "Clear writing");
});

test("zero, negative, non-finite and over-precise marks are refused", () => {
  for (const m of [0, -1, Number.NaN, Infinity, 1.234])
    assert.equal(checkCriteria([{ name: "A", maxMarks: m }], 5).ok, false);
});

test("at most 20 criteria", () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ name: `c${i}`, maxMarks: 1 }));
  assert.equal(checkCriteria(many, 21).ok, false);
});

test("a rubric locks once marking has started", () => {
  assert.equal(rubricLockMessage(0), null);
  assert.ok(rubricLockMessage(1)!.startsWith("1 submission has already been marked"));
  assert.ok(rubricLockMessage(4)!.startsWith("4 submissions have already been marked"));
});

// ---- TRN025 attendance
import { checkAttendance, sessionDay, unmarkable } from "../src/lib/attendance-rules.js";
import { checkCpd } from "../src/lib/cpd-rules.js";
const NOW = new Date("2026-10-19T10:00:00Z");

test("a session is the UTC calendar day whatever the time sent", () => {
  assert.equal(
    sessionDay(new Date("2026-10-19T08:41:00Z")).toISOString(),
    "2026-10-19T00:00:00.000Z",
  );
});
test("duplicate students, empty lists, future and very old days are refused", () => {
  const d = new Date("2026-10-19T00:00:00Z");
  assert.equal(
    checkAttendance(
      [
        { studentId: "a", present: true },
        { studentId: "a", present: false },
      ],
      d,
      NOW,
    ).ok,
    false,
  );
  assert.equal(checkAttendance([], d, NOW).ok, false);
  assert.equal(
    checkAttendance([{ studentId: "a", present: true }], new Date("2026-10-20T00:00:00Z"), NOW).ok,
    false,
  );
  assert.equal(
    checkAttendance([{ studentId: "a", present: true }], new Date("2025-01-01T00:00:00Z"), NOW).ok,
    false,
  );
  assert.equal(checkAttendance([{ studentId: "a", present: true }], d, NOW).ok, true);
});
test("today is allowed even late in the day", () => {
  assert.equal(
    checkAttendance([{ studentId: "a", present: true }], new Date("2026-10-19T23:30:00Z"), NOW).ok,
    true,
  );
});
test("withdrawn or unlisted students can't be marked", () => {
  assert.deepEqual(
    unmarkable(
      ["a", "b", "c"],
      [
        { studentId: "a", status: "in_progress" },
        { studentId: "b", status: "withdrawn" },
      ],
    ),
    ["b", "c"],
  );
});

// ---- TRN048 CPD
const base = {
  title: "Assessor workshop",
  hours: 3,
  completedAt: new Date("2026-09-01T00:00:00Z"),
};
test("CPD hours must be a whole number in range", () => {
  for (const h of [1.5, 0, -2, 1e9, Number.NaN])
    assert.equal(checkCpd({ ...base, hours: h }, NOW).ok, false);
  assert.equal(checkCpd(base, NOW).ok, true);
});
test("CPD evidence links must be http(s); javascript: is refused", () => {
  assert.equal(checkCpd({ ...base, evidenceUrl: "javascript:alert(1)" }, NOW).ok, false);
  const r = checkCpd({ ...base, evidenceUrl: " https://example.org/cert " }, NOW);
  assert.equal(r.ok && r.value.evidenceUrl, "https://example.org/cert");
});
test("CPD dates can't be in the future or over ten years old; titles are tidied", () => {
  assert.equal(checkCpd({ ...base, completedAt: new Date("2026-12-01T00:00:00Z") }, NOW).ok, false);
  assert.equal(checkCpd({ ...base, completedAt: new Date("2010-01-01T00:00:00Z") }, NOW).ok, false);
  const r = checkCpd({ ...base, title: "  Assessor   workshop " }, NOW);
  assert.equal(r.ok && r.value.title, "Assessor workshop");
});
