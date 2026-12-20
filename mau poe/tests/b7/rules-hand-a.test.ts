import test from "node:test";
import assert from "node:assert/strict";
import { call, actor } from "../helpers";

const ALL = actor(
  "qa",
  "qa_officer",
  "programme_coordinator",
  "internal_assessor",
  "internal_verifier",
  "centre_manager",
  "registrar",
  "trainer",
  "student",
  "attachment_supervisor" as never,
);
const c = (code: string, input: unknown) => call(code, input, ALL);

test('POE-CDACC-007: a criterion with only submitted evidence is "pending", one with none is "missing", and a missing mandatory criterion is called out first', () => {
  const r = c("POE-CDACC-007", {
    criteria: [
      { id: "c1", unitCode: "U1", text: "t", mandatory: true },
      { id: "c2", unitCode: "U1", text: "t", mandatory: true },
    ],
    evidence: [
      { id: "e1", status: "submitted", criterionIds: ["c1"], collectedAt: "2026-10-01" },
      { id: "e2", status: "rejected", criterionIds: ["c2"], collectedAt: "2026-10-01" },
    ],
  });
  assert.deepEqual(
    [r.pendingOnly, r.missing, r.mandatoryMissing, r.overallPct, r.next],
    [["c1"], ["c2"], ["c2"], 0, "c2"],
  );
});
test("POE-CDACC-010: written paper is refused for out-of-range marks, unknown or unmarked questions, wrong totals, overtime and a missing marker", () => {
  const r = c("POE-CDACC-010", {
    paper: {
      id: "P",
      maxMarks: 10,
      passMark: 5,
      durationMin: 60,
      questions: [
        { no: "1", max: 5 },
        { no: "2", max: 5 },
      ],
    },
    attempt: {
      candidateId: "L1",
      startedAt: "2026-10-01T09:00:00Z",
      submittedAt: "2026-10-01T11:00:00Z",
      marks: [
        { no: "1", awarded: 9 },
        { no: "3", awarded: 1 },
      ],
      reportedTotal: 99,
    },
  });
  for (const re of [
    /question 3 is not on the paper/,
    /question 1: 9 is outside 0-5/,
    /question 2 has no mark/,
    /60 minute\(s\) over/,
    /marker not recorded/,
    /reported total 99 differs/,
  ])
    assert.ok(
      r.problems.some((p: string) => re.test(p)),
      String(re),
    );
  assert.equal(r.outcome, "fail");
});
test("POE-CDACC-010: a borderline result needs a second marker who is a different person", () => {
  const base = {
    paper: {
      id: "P",
      maxMarks: 10,
      passMark: 5,
      durationMin: 60,
      questions: [{ no: "1", max: 10 }],
    },
    attempt: {
      candidateId: "L1",
      startedAt: "2026-10-01T09:00:00Z",
      submittedAt: "2026-10-01T09:30:00Z",
      marks: [{ no: "1", awarded: 6 }],
      markedBy: "A1",
    },
  };
  assert.equal(c("POE-CDACC-010", base).needsSecondMark, true);
  assert.ok(
    c("POE-CDACC-010", {
      ...base,
      attempt: { ...base.attempt, secondMarkedBy: "A1" },
    }).problems.includes("second marker must be a different person"),
  );
});
test("POE-CDACC-014: an assessor cannot verify their own decision, a disagreement needs reasons and a due date, and sampling before the decision is flagged", () => {
  const r = c("POE-CDACC-014", {
    assessments: [{ id: "a1", assessorId: "A1", decidedOn: "2026-10-01" }],
    records: [
      {
        id: "r1",
        assessmentId: "a1",
        verifierId: "A1",
        assessorId: "A1",
        sampledOn: "2026-09-30",
        method: "observation",
        outcome: "disagreed",
      },
    ],
    minSamplePct: 50,
    asOf: "2026-10-22",
  });
  for (const re of [
    /not independent/,
    /needs written reasons/,
    /sampled before the decision/,
    /no due date/,
  ])
    assert.ok(
      r.problems.some((p: string) => re.test(p)),
      String(re),
    );
  assert.deepEqual(r.openActions, ["r1"]);
});
test("POE-CDACC-014: a sampling rate below the minimum is reported as not meeting the rate", () => {
  const r = c("POE-CDACC-014", {
    assessments: [
      { id: "a1", assessorId: "A1", decidedOn: "2026-10-01" },
      { id: "a2", assessorId: "A1", decidedOn: "2026-10-01" },
    ],
    records: [],
    minSamplePct: 50,
    asOf: "2026-10-22",
  });
  assert.deepEqual([r.perAssessor[0].pct, r.perAssessor[0].meetsRate], [0, false]);
});
test("POE-CDACC-020: timetable reference and issuer are mandatory; venue, examiner and candidate double-bookings and out-of-window sessions are reported", () => {
  const s = [
    {
      id: "s1",
      unitCode: "U",
      start: "2026-10-05T09:00",
      end: "2026-10-05T11:00",
      venue: "V",
      examinerId: "X",
    },
    {
      id: "s2",
      unitCode: "U",
      start: "2026-10-05T10:00",
      end: "2026-10-05T12:00",
      venue: "V",
      examinerId: "X",
    },
  ];
  const r = c("POE-CDACC-020", {
    timetable: { reference: " ", issuedBy: "", sessions: s },
    candidateSessions: [
      { candidateId: "c1", sessionId: "s1" },
      { candidateId: "c1", sessionId: "s2" },
    ],
    window: { from: "2026-10-05T09:30", to: "2026-10-05T18:00" },
  });
  assert.equal(r.referenceOk, false);
  assert.equal(r.problems.length, 2);
  assert.deepEqual(r.clashes.map((x: any) => x.kind).sort(), ["candidate", "examiner", "venue"]);
  assert.deepEqual(r.outsideWindow, ["s1"]);
});
test("POE-CDACC-022: a gap without an action or due date is a problem, is ranked by urgency, and closes only when accepted evidence on that criterion arrives after it was raised", () => {
  const g = (id: string, criterionId: string, raisedOn: string) => ({
    id,
    criterionId,
    raisedOn,
    raisedBy: "T1",
    description: "d",
  });
  const r = c("POE-CDACC-022", {
    gaps: [g("g1", "c1", "2026-10-01"), g("g2", "c2", "2026-09-01")],
    evidence: [
      { id: "e1", status: "accepted", criterionIds: ["c2"], collectedAt: "2026-08-01" },
      { id: "e2", status: "submitted", criterionIds: ["c1"], collectedAt: "2026-10-05" },
    ],
    mandatoryCriteria: ["c1"],
    asOf: "2026-10-22",
  });
  assert.deepEqual(r.resolved, []); // e1 predates the gap, e2 is not accepted
  assert.deepEqual(
    r.problems.filter((p: string) => p.startsWith("g1")),
    ["g1: no planned action", "g1: no due date"],
  );
  assert.deepEqual(r.priority, ["g1", "g2"]); // neither is overdue, so the mandatory criterion outranks the older gap
});
test("POE-NITA-014: an examiner without a licence, outside their trade/grade scope or who trained the candidate is not authorised", () => {
  const r = c("POE-NITA-014", {
    examiner: { id: "E1", name: "X", scope: [{ trade: "Plumbing", grade: "II" }] },
    candidate: { id: "L1", trade: "Electrical", grade: "II", trainerIds: ["E1"] },
    examDate: "2026-10-22",
  });
  assert.equal(r.authorised, false);
  for (const re of [
    /no licence number/,
    /licence expiry not recorded/,
    /not authorised for Electrical grade II/,
    /trained this candidate/,
  ])
    assert.ok(
      r.blockers.some((b: string) => re.test(b)),
      String(re),
    );
});
test("POE-NITA-014: an expired licence and a suspension on the exam date both block", () => {
  const e = {
    id: "E1",
    name: "X",
    licenceNo: "L",
    licenceExpires: "2026-10-01",
    suspendedFrom: "2026-10-20",
    scope: [{ trade: "T", grade: "I" }],
  };
  const r = c("POE-NITA-014", {
    examiner: e,
    candidate: { id: "L1", trade: "T", grade: "I", trainerIds: [] },
    examDate: "2026-10-22",
  });
  assert.ok(
    r.blockers.some((b: string) => /licence expired/.test(b)) &&
      r.blockers.includes("suspended on the exam date"),
  );
});
test("POE-NITA-015: an observation is not covered without a named supervisor on record, in post, experienced enough and not the learner", () => {
  const sup = [
    { id: "S1", name: "s", yearsExperience: 1, activeFrom: "2026-01-01", employer: "Acme" },
    { id: "S2", name: "s2", yearsExperience: 5, activeFrom: "2026-11-01", employer: "Acme" },
  ];
  const r = c("POE-NITA-015", {
    supervisors: sup,
    observations: [
      { id: "o1", on: "2026-10-02", learnerId: "L1" },
      { id: "o2", on: "2026-10-02", learnerId: "L1", supervisorId: "S9" },
      { id: "o3", on: "2026-10-02", learnerId: "L1", supervisorId: "S1" },
      { id: "o4", on: "2026-10-02", learnerId: "L1", supervisorId: "S2" },
    ],
  });
  assert.deepEqual(r.covered, []);
  assert.deepEqual(
    r.uncovered.map((u: any) => u.reason),
    [
      "no supervisor named",
      "supervisor not on record",
      "supervisor has under 2 years of experience",
      "supervisor was not in post on that date",
    ],
  );
});
test('POE-NITA-032: "no reply" and an unauthorised channel never count as verification, and an issuer refusal is final', () => {
  const rec = (outcome: string, method = "issuer_email") => ({
    reference: "C1",
    method,
    verifiedBy: "v",
    verifiedOn: "2026-10-01",
    outcome,
  });
  const base = { authorisedMethods: ["issuer_portal_manual"], reference: "C1", asOf: "2026-10-22" };
  assert.deepEqual(
    [
      c("POE-NITA-032", { ...base, records: [] }).status,
      c("POE-NITA-032", { ...base, records: [rec("no_reply")] }).status,
      c("POE-NITA-032", { ...base, records: [rec("confirmed")] }).status,
    ],
    ["unverified", "unverified", "unverified"],
  );
  assert.equal(
    c("POE-NITA-032", {
      ...base,
      records: [rec("confirmed", "issuer_portal_manual"), rec("not_confirmed")],
    }).status,
    "not_confirmed",
  );
  assert.equal(
    c("POE-NITA-032", {
      ...base,
      records: [{ ...rec("confirmed", "issuer_portal_manual"), verifiedOn: "2024-01-01" }],
    }).status,
    "stale",
  );
});
test("POE-NITA-036: an open critical finding or three majors force re-inspection, overdue actions are listed, and closing before raising is invalid", () => {
  const f = (id: string, severity: string, raisedOn: string, closedOn?: string) => ({
    id,
    area: "a",
    severity,
    description: "d",
    raisedOn,
    closedOn,
  });
  const r = c("POE-NITA-036", {
    findings: [f("f1", "critical", "2026-09-01"), f("f2", "minor", "2026-10-10", "2026-10-01")],
    asOf: "2026-10-22",
    closeWithinDays: { minor: 30, major: 30, critical: 7 },
  });
  assert.equal(r.reinspectionRequired, true);
  assert.deepEqual(
    r.overdue.map((o: any) => o.id),
    ["f1"],
  );
  assert.deepEqual(r.invalid, ["f2: closed before it was raised"]);
});
