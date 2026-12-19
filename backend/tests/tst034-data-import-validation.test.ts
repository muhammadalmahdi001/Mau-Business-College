import test from "node:test";
import assert from "node:assert/strict";
import * as I from "../src/lib/data-import-rules.js";
// A45 TST034 — data import validation: templates, header mapping, row checks, duplicates, who may import, error reports.
test("every entity template starts with its own column names", () => {
  for (const e of Object.keys(I.ENTITIES) as I.Entity[]) {
    const first = I.templateCsv(e).split("\n")[0];
    assert.equal(first, I.ENTITIES[e].columns.map((c) => c.name).join(","), e);
  }
});
test("headers are matched by alias and missing required columns are reported", () => {
  const m = I.autoMap("students", ["Admission No", "E-mail", "Given Name", "Surname", "Programme"]);
  assert.deepEqual(m.missingRequired, []);
  assert.equal(m.mapping.admissionNumber, "Admission No");
  const bad = I.autoMap("students", ["Admission No", "E-mail"]);
  assert.ok(bad.missingRequired.includes("lastName"));
  assert.ok(bad.missingRequired.includes("programmeSlug"));
  assert.deepEqual(I.autoMap("students", ["Admission No", "Nonsense"]).unmatchedHeaders, [
    "Nonsense",
  ]);
});
test("a mapping applies to rows", () => {
  const m = I.autoMap("students", [
    "Adm No",
    "e-mail",
    "first name",
    "last name",
    "programme",
  ]).mapping;
  const out = I.applyMapping(
    "students",
    [
      {
        "Adm No": "A1",
        "e-mail": "a@b.co",
        "first name": "Jo",
        "last name": "Ma",
        programme: "biz",
      },
    ],
    m,
  );
  assert.equal(out[0].admissionNumber, "A1");
  assert.equal(out[0].programmeSlug, "biz");
});
const ok = {
  admissionNumber: "A1",
  email: "a@b.co",
  firstName: "Jo",
  lastName: "Ma",
  programmeSlug: "biz",
  enrollmentYear: "2026",
  studyMode: "FULL_TIME",
};
test("a good student row has no problems", () => {
  assert.deepEqual(I.validateRow("students", ok, 2026), []);
});
test("bad rows say what is wrong", () => {
  assert.ok(
    I.validateRow("students", { ...ok, email: "nope" }, 2026).some((p) => /e-mail/.test(p)),
  );
  assert.ok(
    I.validateRow("students", { ...ok, enrollmentYear: "26" }, 2026).some((p) => /year/.test(p)),
  );
  assert.ok(I.validateRow("students", { ...ok, enrollmentYear: "1950" }, 2026).length);
  assert.ok(
    I.validateRow("students", { ...ok, studyMode: "NIGHT" }, 2026).some((p) => /studyMode/.test(p)),
  );
  assert.ok(
    I.validateRow("students", { ...ok, firstName: "" }, 2026).some((p) => /required/.test(p)),
  );
});
test("duplicates inside one file are found", () => {
  const d = I.duplicatesInFile("students", [
    ok,
    { ...ok, firstName: "Other" },
    { ...ok, admissionNumber: "A2", email: "z@y.co" },
  ]);
  assert.equal(d.size, 1);
  assert.ok(I.dedupeKeys("students", ok).length >= 1);
});
test("only the right roles may import each kind of data", () => {
  assert.ok(I.mayImport("REGISTRAR", "students"));
  assert.ok(!I.mayImport("STUDENT", "students"));
  assert.ok(!I.mayImport("TRAINER", "students"));
  assert.ok(I.mayImport("EXAMINATION_OFFICER", "questions"));
  assert.ok(!I.mayImport("REGISTRAR", "questions"));
});
test("the error report lists line, key and problems", () => {
  const rows = I.errorReportCsv([
    { line: 3, key: "A1", problems: ["email is not a valid e-mail", "year"] },
  ]);
  assert.ok(rows.length >= 2);
  assert.ok(JSON.stringify(rows).includes("A1"));
  assert.ok(JSON.stringify(rows).includes("3"));
});
