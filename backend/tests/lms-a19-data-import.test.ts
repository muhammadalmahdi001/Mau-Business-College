// A19 — import/export rules. Pure; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  autoMap,
  applyMapping,
  templateCsv,
  validateRow,
  duplicatesInFile,
  errorReportCsv,
  summarisePreview,
  mayImport,
  mayExport,
  exportKindsFor,
  anonymiseResults,
  pseudonym,
  ENTITIES,
} from "../src/lib/data-import-rules.js";

test("template has every column and an example row", () => {
  const [h, ex] = templateCsv("students").trim().split("\n");
  assert.equal(h.split(",").length, ENTITIES.students.columns.length);
  assert.ok(ex.includes("B13/08321/22"));
});
test("headers map by name or alias, ignoring case and punctuation; missing required are reported", () => {
  const m = autoMap("students", ["Adm No", "E-mail", "First Name", "Surname", "Notes"]);
  assert.equal(m.mapping.admissionNumber, "Adm No");
  assert.equal(m.mapping.lastName, "Surname");
  assert.deepEqual(m.missingRequired, ["programmeSlug"]);
  assert.deepEqual(m.unmatchedHeaders, ["Notes"]);
});
test("a manual mapping overrides auto-matching and an unknown header becomes unmapped", () => {
  const m = autoMap("students", ["a", "b"], { admissionNumber: "b", email: "zzz" });
  assert.equal(m.mapping.admissionNumber, "b");
  assert.equal(m.mapping.email, null);
});
test("applyMapping returns canonical, trimmed rows", () => {
  const out = applyMapping("staff", [{ Mail: " a@x.org ", F: "A" }], {
    email: "Mail",
    firstName: "F",
    lastName: null,
    role: null,
    department: null,
  });
  assert.equal(out[0].email, "a@x.org");
  assert.equal(out[0].lastName, "");
});
test("student validation", () => {
  const ok = {
    admissionNumber: "1",
    email: "a@x.org",
    firstName: "A",
    lastName: "B",
    programmeSlug: "p",
    enrollmentYear: "2026",
    studyMode: "full_time",
  };
  assert.deepEqual(validateRow("students", ok, 2026), []);
  assert.deepEqual(
    validateRow("students", { ...ok, email: "nope", enrollmentYear: "26", studyMode: "x" }, 2026)
      .length,
    3,
  );
  assert.ok(
    validateRow("students", { ...ok, firstName: "" }, 2026).includes("firstName is required"),
  );
});
test("question validation: mcq needs options and a matching answer", () => {
  const q = {
    unitCode: "U",
    type: "mcq",
    prompt: "P",
    options: "A|B",
    correctAnswer: "a",
    marks: "2",
    difficulty: "easy",
    topic: "",
  };
  assert.deepEqual(validateRow("questions", q), []);
  assert.ok(
    validateRow("questions", { ...q, correctAnswer: "C" }).some((m) => m.includes("match")),
  );
  assert.ok(
    validateRow("questions", { ...q, options: "A" }).some((m) => m.includes("two options")),
  );
  assert.deepEqual(
    validateRow("questions", { ...q, type: "true_false", options: "", correctAnswer: "True" }),
    [],
  );
  assert.ok(validateRow("questions", { ...q, marks: "1.5" }).length === 1);
});
test("duplicates in a file point at the first occurrence (file line numbers)", () => {
  const rows = ["1", "2", "1"].map((a, i) => ({
    admissionNumber: a,
    email: `${i}@x.org`,
    firstName: "",
    lastName: "",
    programmeSlug: "",
    enrollmentYear: "",
    studyMode: "",
  }));
  assert.deepEqual([...duplicatesInFile("students", rows)], [[4, 2]]);
});
test("error report lists one line per problem; preview counts rows once", () => {
  const issues = [{ line: 2, key: "A", problems: ["x", "y"] }];
  assert.equal(errorReportCsv(issues).length, 3);
  assert.deepEqual(summarisePreview(5, issues, new Map([[4, 2]]), new Set([5, 2])), {
    total: 5,
    ready: 2,
    invalid: 1,
    duplicateInFile: 1,
    duplicateExisting: 2,
  });
});
test("permission matrices", () => {
  assert.ok(mayImport("REGISTRAR", "students"));
  assert.ok(!mayImport("REGISTRAR", "results"));
  assert.ok(mayExport("HR_OFFICER", "staff"));
  assert.ok(!mayExport("HR_OFFICER", "students"));
  assert.deepEqual(exportKindsFor("AUDITOR"), ["audit"]);
});
test("anonymised analytics: stable pseudonyms, month only, small cohorts suppressed", () => {
  const d = new Date("2026-03-15T00:00:00Z");
  const big = Array.from({ length: 5 }, (_, i) => ({
    studentId: `s${i}`,
    unitCode: "BIG",
    percent: 55.55,
    at: d,
  }));
  const small = [{ studentId: "x", unitCode: "TINY", percent: 90, at: d }];
  const out = anonymiseResults([...big, ...small], "secret");
  assert.equal(out.rows.length, 5);
  assert.equal(out.suppressedRows, 1);
  assert.equal(out.rows[0].month, "2026-03");
  assert.equal(out.rows[0].student, pseudonym("s0", "secret"));
  assert.notEqual(pseudonym("s0", "secret"), pseudonym("s0", "other"));
  assert.ok(!JSON.stringify(out).includes('s0"'));
});
