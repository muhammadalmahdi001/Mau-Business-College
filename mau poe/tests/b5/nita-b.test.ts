import { test } from "node:test";
import { STAFF, assert, once } from "./harness";
const run = once;

test("POE-NITA-024: work-process logs must contain every mandatory step in order, with plausible durations and no overlaps", async () => {
  const steps = [
    { id: "s1", label: "Mark out", order: 1, mandatory: true },
    { id: "s2", label: "Cut", order: 2, mandatory: true, minSec: 300 },
    { id: "s3", label: "Finish", order: 3, mandatory: false },
  ];
  const ok = await run<any>("POE-NITA-024", {
    steps,
    log: [
      { stepId: "s1", startedAt: "2026-10-20T08:00:00Z", endedAt: "2026-10-20T08:10:00Z" },
      { stepId: "s2", startedAt: "2026-10-20T08:10:00Z", endedAt: "2026-10-20T08:40:00Z" },
    ],
    finalProductEvidenceId: "E1",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.totalMinutes, 40);
  const bad = await run<any>("POE-NITA-024", {
    steps,
    log: [
      { stepId: "s2", startedAt: "2026-10-20T08:00:00Z", endedAt: "2026-10-20T08:01:00Z" },
      { stepId: "s1", startedAt: "2026-10-20T08:00:30Z", endedAt: "2026-10-20T08:10:00Z" },
    ],
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.implausible.some((x: any) => x.stepId === "s2"));
  assert.ok(bad.outOfOrder.length >= 1);
  assert.ok(bad.overlaps.length >= 1);
  assert.deepEqual((await run<any>("POE-NITA-024", { steps, log: [] })).missing.sort(), [
    "s1",
    "s2",
  ]);
});

test('POE-NITA-026: every task criterion needs a rating, "not yet" needs a real comment, "not observed" cannot claim competence, and the same comment pasted three times is flagged', async () => {
  const r = await run<any>("POE-NITA-026", {
    taskCriterionIds: ["c1", "c2", "c3", "c4"],
    minCommentWords: 4,
    observations: [
      { criterionId: "c1", rating: "competent" },
      { criterionId: "c2", rating: "not_yet", comment: "weak" },
      { criterionId: "c3", rating: "not_observed", comment: "candidate performed well throughout" },
    ],
  });
  assert.deepEqual(r.unrated, ["c4"]);
  assert.deepEqual(r.needsComment, ["c2"]);
  assert.deepEqual(r.contradictions, ["c3"]);
  assert.equal(r.complete, false);
  assert.deepEqual(r.summary, { competent: 1, notYet: 1, notObserved: 1 });
  const same = "did not isolate the supply first";
  const dup = await run<any>("POE-NITA-026", {
    taskCriterionIds: ["a", "b", "c"],
    minCommentWords: 3,
    observations: ["a", "b", "c"].map((c) => ({
      criterionId: c,
      rating: "not_yet",
      comment: same,
    })),
  });
  assert.deepEqual(dup.duplicatedComments, ["a", "b", "c"]);
  const ok = await run<any>("POE-NITA-026", {
    taskCriterionIds: ["a"],
    observations: [{ criterionId: "a", rating: "competent" }],
  });
  assert.equal(ok.complete, true);
});

test("POE-NITA-031: a certificate reference is normalised, must match the issuer pattern and cannot belong to two candidates", async () => {
  const base = {
    candidateId: "C1",
    issuedOn: "2026-09-01",
    issuer: "NITA",
    sourceDocumentId: "D1",
    pattern: "^NITA-\\d{6}$",
    existing: [{ reference: "NITA-111111", candidateId: "C9" }],
  };
  const ok = await run<any>("POE-NITA-031", { ...base, reference: " nita-222222 " });
  assert.equal(ok.recorded, true);
  assert.equal(ok.normalised, "NITA-222222");
  assert.equal((await run<any>("POE-NITA-031", { ...base, reference: "XYZ" })).recorded, false);
  const dup = await run<any>("POE-NITA-031", { ...base, reference: "NITA-111111" });
  assert.equal(dup.recorded, false);
  assert.ok(dup.problems.length >= 1);
});

test("POE-NITA-032: only authorised verification methods count; unconfirmed, silent or old verifications never show as verified", async () => {
  const rec = (o: any) => ({
    reference: "NITA-1",
    method: "issuer_letter",
    verifiedBy: "U1",
    verifiedOn: "2026-10-01",
    outcome: "confirmed",
    ...o,
  });
  const base = { authorisedMethods: ["issuer_letter"], reference: "NITA-1", asOf: "2026-10-22" };
  assert.equal(
    (await run<any>("POE-NITA-032", { ...base, records: [rec({})] })).status,
    "verified",
  );
  assert.equal(
    (await run<any>("POE-NITA-032", { ...base, records: [rec({ method: "issuer_email" })] }))
      .status,
    "unverified",
  );
  assert.equal(
    (await run<any>("POE-NITA-032", { ...base, records: [rec({ outcome: "not_confirmed" })] }))
      .status,
    "not_confirmed",
  );
  assert.equal(
    (
      await run<any>("POE-NITA-032", {
        ...base,
        records: [rec({ verifiedOn: "2024-01-01" })],
        staleAfterDays: 365,
      })
    ).status,
    "stale",
  );
  assert.equal((await run<any>("POE-NITA-032", { ...base, records: [] })).status, "unverified");
});

test("POE-NITA-033: a replacement request lists missing attachments for its reason and only allows valid status moves", async () => {
  const r = await run<any>("POE-NITA-033", {
    reason: "lost",
    attached: [],
    status: "draft",
    originalCertificateRef: "NITA-1",
  });
  assert.equal(r.complete, false);
  assert.ok(r.missing.length >= 1);
  const jump = await run<any>("POE-NITA-033", {
    reason: "lost",
    attached: r.missing,
    status: "draft",
    to: "issued",
    originalCertificateRef: "NITA-1",
  });
  assert.ok(!jump.moved);
  assert.ok(jump.problems.length >= 1);
});

test("POE-NITA-035: equipment that is out of service, poorly conditioned or past calibration does not count towards the requirement", async () => {
  const inv = [
    {
      id: "e1",
      type: "welder",
      condition: "good",
      calibrationDue: "2027-01-01",
      photoEvidenceId: "P1",
    },
    { id: "e2", type: "welder", condition: "out_of_service", photoEvidenceId: "P2" },
    {
      id: "e3",
      type: "welder",
      condition: "good",
      calibrationDue: "2026-01-01",
      photoEvidenceId: "P3",
    },
    { id: "e4", type: "lathe", condition: "good" },
  ];
  const r = await run<any>("POE-NITA-035", {
    required: [
      { type: "welder", qty: 2, needsCalibration: true },
      { type: "lathe", qty: 1 },
    ],
    inventory: inv,
    testDate: "2026-11-10",
  });
  const w = r.byType.find((x: any) => x.type === "welder");
  assert.equal(w.usable, 1);
  assert.equal(w.shortBy, 1);
  assert.equal(r.ok, false);
  assert.ok(r.unevidenced.includes("e4"));
});

test("POE-NITA-036: inspection findings are scored, overdue ones are listed and a critical finding forces reinspection", async () => {
  const f = [
    {
      id: "f1",
      area: "Safety",
      severity: "critical",
      description: "No guards",
      raisedOn: "2026-09-01",
    },
    {
      id: "f2",
      area: "Records",
      severity: "minor",
      description: "Register incomplete",
      raisedOn: "2026-10-15",
    },
    {
      id: "f3",
      area: "Tools",
      severity: "major",
      description: "Worn",
      raisedOn: "2026-08-01",
      closedOn: "2026-08-20",
    },
  ];
  const r = await run<any>("POE-NITA-036", {
    findings: f,
    asOf: "2026-10-22",
    closeWithinDays: { minor: 30, major: 14, critical: 7 },
  });
  assert.equal(r.open, 2);
  assert.ok(r.overdue.some((x: any) => x.id === "f1" && x.daysOverdue > 0));
  assert.equal(r.reinspectionRequired, true);
  assert.ok(r.score < 100);
});

test("POE-NITA-037: examiner and supervisor reports are reconciled: disagreements, one-sided ratings and unreported incidents are surfaced", async () => {
  const r = await run<any>("POE-NITA-037", {
    sessionId: "S1",
    sessionDate: "2026-10-20",
    maxDaysLate: 2,
    reports: [
      {
        by: "examiner",
        authorId: "X1",
        submittedAt: "2026-10-20T15:00:00Z",
        ratings: { c1: "competent", c2: "competent" },
      },
      {
        by: "supervisor",
        authorId: "S1",
        submittedAt: "2026-10-29T15:00:00Z",
        ratings: { c1: "not_yet", c3: "competent" },
        incidents: ["spill"],
      },
    ],
  });
  assert.deepEqual(
    r.disagreements.map((d: any) => d.criterionId),
    ["c1"],
  );
  assert.ok(r.onlyOneSide.includes("c2") && r.onlyOneSide.includes("c3"));
  assert.ok(r.incidentsMissingFromExaminer.length === 1);
  assert.equal(r.late.length, 1);
  assert.equal(r.complete, false);
});
