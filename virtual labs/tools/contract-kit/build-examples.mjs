#!/usr/bin/env node
// Regenerates tools/contract-kit/examples/{valid,invalid}/*.json from the contracts. Run after a contract changes:
//   node tools/contract-kit/build-examples.mjs
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "examples"),
  AT = "2026-02-02T08:00:00Z",
  SHA = "a".repeat(64);
const env = (type, data, source = "portal") => ({
  event_id: `example-${type.replace(".", "-")}-0001`,
  type,
  version: "v1",
  source,
  occurred_at: AT,
  institution_code: "DEMO",
  data,
});
export const VALID = {
  "identity.provisioned": env("identity.provisioned", {
    unified_id: "mp_0001",
    role: "student",
    portal_user_id: "P-1001",
    account_status: "active",
  }),
  "student.provisioned": env("student.provisioned", {
    unified_id: "mp_0001",
    portal_student_id: "P-1001",
    registration_number: "REG/2026/001",
    cohort_id: "COH-2026-A",
    programme_id: "PROG-ICT",
    account_status: "active",
  }),
  "trainer.provisioned": env("trainer.provisioned", {
    unified_id: "mp_0002",
    portal_staff_id: "S-2001",
    role: "trainer",
    account_status: "active",
  }),
  "programme.reference": env("programme.reference", {
    code: "PROG-ICT",
    title: "ICT Technician",
    cohort_codes: ["COH-2026-A"],
  }),
  "unit.reference": env("unit.reference", {
    code: "ICT-U01",
    title: "Install network cabling",
    programme_code: "PROG-ICT",
    labs: ["vtl"],
    lab_features: ["NET-101"],
  }),
  "cohort.reference": env("cohort.reference", {
    code: "COH-2026-A",
    title: "January 2026 intake",
    programme_code: "PROG-ICT",
    starts_on: "2026-01-12",
  }),
  "competency.reference": env("competency.reference", {
    competency_ref: {
      code: "ICT-C-001",
      title: "Terminate a cable",
      unit_code: "ICT-U01",
      programme_code: "PROG-ICT",
    },
    source_system: "vtl",
    source_code: "NET-C-12",
  }),
  "assessment.result": env("assessment.result", {
    unified_id: "mp_0001",
    source_assessment_id: "GRADE-1001",
    result_kind: "summative",
    unit_ref: "ICT-U01",
    score: 72,
    max_score: 100,
    outcome: "pass",
    decided_at: AT,
    official: true,
  }),
  "evidence.reference": env(
    "evidence.reference",
    {
      unified_id: "mp_0001",
      source_evidence_id: "EV-1",
      version: 1,
      sha256: SHA,
      submitted_at: AT,
      decision: "pending",
    },
    "vbl",
  ),
  "attendance.record": env("attendance.record", {
    unified_id: "mp_0001",
    session_ref: "SESSION-1",
    status: "present",
    recorded_at: AT,
    unit_ref: "ICT-U01",
  }),
  "notification.created": env("notification.created", {
    dedupe_key: "grade-1001",
    unified_id: "mp_0001",
    title: "Result published",
    body: "Your result is ready.",
    severity: "info",
    link: "/platform/",
  }),
  "timetable.event": env("timetable.event", {
    timetable_id: "TT-1",
    title: "Practical session",
    starts_at: AT,
    ends_at: "2026-02-02T10:00:00Z",
    cohort_id: "COH-2026-A",
    unit_ref: "ICT-U01",
    location: "Lab 2",
    lab: "vtl",
    status: "scheduled",
  }),
  "service.health": env("service.health", { service: "vtl", status: "up" }, "gateway"),
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const withData = (base, f) => {
  const e = clone(base);
  f(e);
  return e;
};
export const INVALID = {
  "official-grade-from-a-lab": withData(VALID["assessment.result"], (e) => {
    e.source = "vbl";
  }),
  "portal-result-not-official": withData(VALID["assessment.result"], (e) => {
    e.data.official = false;
  }),
  "practice-with-competency-outcome": withData(VALID["assessment.result"], (e) => {
    e.source = "vbl";
    e.data.official = false;
    e.data.result_kind = "practice";
    e.data.outcome = "competent";
  }),
  "competency-decision-without-assessor": withData(VALID["assessment.result"], (e) => {
    e.source = "vbl";
    e.data.official = false;
    e.data.result_kind = "competency_decision";
    e.data.outcome = "competent";
    delete e.data.decided_at;
  }),
  "score-above-maximum": withData(VALID["assessment.result"], (e) => {
    e.data.score = 120;
  }),
  "evidence-short-hash": withData(VALID["evidence.reference"], (e) => {
    e.data.sha256 = "abc123";
  }),
  "evidence-from-portal": withData(VALID["evidence.reference"], (e) => {
    e.source = "portal";
  }),
  "timetable-ends-before-start": withData(VALID["timetable.event"], (e) => {
    e.data.ends_at = "2026-02-02T07:00:00Z";
  }),
  "unknown-event-type": withData(VALID["identity.provisioned"], (e) => {
    e.type = "identity.deleted";
  }),
  "extra-property": withData(VALID["unit.reference"], (e) => {
    e.data.surprise = true;
  }),
  "wrong-contract-version": withData(VALID["unit.reference"], (e) => {
    e.version = "v2";
  }),
  "missing-institution": withData(VALID["unit.reference"], (e) => {
    delete e.institution_code;
  }),
};
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, "valid"), { recursive: true });
  mkdirSync(join(OUT, "invalid"), { recursive: true });
  for (const [k, v] of Object.entries(VALID))
    writeFileSync(join(OUT, "valid", `${k}.json`), JSON.stringify(v, null, 2) + "\n");
  for (const [k, v] of Object.entries(INVALID))
    writeFileSync(join(OUT, "invalid", `${k}.json`), JSON.stringify(v, null, 2) + "\n");
  console.log(
    `wrote ${Object.keys(VALID).length} valid and ${Object.keys(INVALID).length} invalid examples to ${OUT}`,
  );
}
