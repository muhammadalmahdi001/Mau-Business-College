import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildEnvelope,
  checksum,
  describeContract,
  duplicateProblems,
  errorReportCsv,
  idempotencyKeyProblem,
  readCsv,
  readEnvelope,
  readProblem,
  rowProblems,
  writeProblem,
} from "../src/lib/sync-contract-rules";

const stu = {
  admissionNumber: "A1",
  studentNumber: "S1",
  fullName: "Amina",
  email: "a@x.org",
  programmeCode: "BUS",
  intake: "2026",
  studyMode: "FT",
  academicStatus: "ACTIVE",
};

test("envelope round-trips and checksum ignores key order", () => {
  const env = buildEnvelope("students", [stu], new Date("2026-10-25T00:00:00Z"));
  assert.equal(env.contract, "measur-sync");
  const back = readEnvelope("students", JSON.stringify(env));
  assert.deepEqual(back.errors, []);
  assert.equal(back.rows.length, 1);
  assert.equal(checksum([{ a: 1, b: 2 }]), checksum([{ b: 2, a: 1 }]));
});
test("tampered rows fail the checksum; wrong entity and wrong major version are reported", () => {
  const env = buildEnvelope("students", [stu], new Date());
  env.rows[0].fullName = "Someone else";
  assert.equal(readEnvelope("students", env).errors[0].field, "checksum");
  assert.ok(
    readEnvelope("staff", buildEnvelope("students", [stu], new Date())).errors.some(
      (e) => e.field === "entity",
    ),
  );
  assert.ok(
    readEnvelope("students", {
      ...buildEnvelope("students", [], new Date()),
      version: "2.0",
    }).errors.some((e) => e.field === "version"),
  );
  assert.equal(readEnvelope("students", "{not json").errors[0].field, "file");
});
test("csv header is case-insensitive, unknown columns and missing required column are reported", () => {
  const ok = readCsv("students", "AdmissionNumber,fullName\nA1,Amina\n");
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.rows[0].admissionNumber, "A1");
  const bad = readCsv("students", "name,fullName\nx,y\n");
  assert.ok(bad.errors.some((e) => e.field === "name"));
  assert.ok(bad.errors.some((e) => e.field === "admissionNumber" && /missing/i.test(e.message)));
  assert.equal(readCsv("staff", "").errors[0].field, "file");
});
test("row checks: status, email, enrolment grade rules", () => {
  assert.equal(rowProblems("students", stu, 1).length, 0);
  assert.equal(
    rowProblems("students", { ...stu, academicStatus: "GONE" }, 2)[0].field,
    "academicStatus",
  );
  assert.equal(rowProblems("students", { ...stu, email: "nope" }, 3)[0].field, "email");
  const en = {
    admissionNumber: "A1",
    unitCode: "U1",
    semester: "2026-1",
    status: "completed",
    finalGrade: null,
  };
  assert.equal(rowProblems("enrolments", en, 1)[0].field, "finalGrade");
  assert.equal(
    rowProblems("enrolments", { ...en, status: "in_progress", finalGrade: "A" }, 1)[0].field,
    "finalGrade",
  );
  assert.equal(
    rowProblems("enrolments", { ...en, status: "completed", finalGrade: "A" }, 1).length,
    0,
  );
  assert.equal(rowProblems("staff", { staffNumber: null, licenceExpiry: "soon" }, 4).length, 2);
});
test("duplicates are reported against the first row", () => {
  const d = duplicateProblems("students", [stu, { ...stu }, { ...stu, admissionNumber: "A2" }]);
  assert.equal(d.length, 1);
  assert.equal(d[0].row, 2);
  assert.match(d[0].message, /row 1/);
});
test("results and competencies can be exported but never imported", () => {
  assert.match(writeProblem("grades", "SUPER_ADMIN")!, /amendment/);
  assert.match(writeProblem("competency-results", "SUPER_ADMIN")!, /verifying evidence/);
  assert.equal(writeProblem("students", "REGISTRAR"), null);
  assert.ok(writeProblem("students", "TRAINER"));
  assert.equal(readProblem("staff", "REGISTRAR") !== null, true);
  assert.equal(readProblem("grades", "EXAMINATION_OFFICER"), null);
});
test("idempotency key shape", () => {
  assert.ok(idempotencyKeyProblem(undefined));
  assert.ok(idempotencyKeyProblem("short"));
  assert.ok(idempotencyKeyProblem("has spaces in it"));
  assert.equal(idempotencyKeyProblem("run-2026-10-25-a"), null);
});
test("error report is a CSV with formula guard and the contract describes every type", () => {
  const csv = errorReportCsv([{ row: 2, key: "A1", field: "email", message: "=bad" }]);
  assert.match(csv, /^row,key,field,message/);
  assert.match(csv, /'=bad/);
  const c = describeContract();
  assert.equal(c.entities.length, 5);
  assert.equal(
    c.entities.filter((e) => !e.importable).every((e) => "whyNotImportable" in e),
    true,
  );
});
