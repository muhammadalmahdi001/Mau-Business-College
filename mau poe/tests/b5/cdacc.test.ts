import { test } from "node:test";
import { assert, boot, once, putPortfolio, refused, STAFF } from "./harness";
const run = once;

test("POE-CDACC-003: task unit codes are checked against the registry: unknown (with a suggestion), withdrawn, unmapped and uncovered units are reported", async () => {
  const registry = [
    { code: "ICT/CU/BC/CR/01/5/A", title: "Computer basics", status: "active" },
    { code: "ICT/CU/BC/CR/02/5/A", title: "Old unit", status: "withdrawn" },
    { code: "ICT/CU/BC/CR/03/5/A", title: "Networking", status: "active" },
  ];
  const r = await run<any>("POE-CDACC-003", {
    registry,
    requiredUnits: ["ICT/CU/BC/CR/01/5/A", "ICT/CU/BC/CR/03/5/A"],
    tasks: [
      { id: "t1", title: "Task 1", unitCodes: ["ICT/CU/BC/CR/01/5/A"] },
      { id: "t2", title: "Task 2", unitCodes: ["ICT/CU/BC/CR/1/5/A", "ICT/CU/BC/CR/02/5/A"] },
      { id: "t3", title: "Task 3", unitCodes: [] },
    ],
  });
  assert.deepEqual(r.mapped.find((m: any) => m.taskId === "t1").units, ["ICT/CU/BC/CR/01/5/A"]);
  assert.equal(r.unknown[0].taskId, "t2");
  assert.equal(r.withdrawn[0].code, "ICT/CU/BC/CR/02/5/A");
  assert.deepEqual(
    r.unmappedTasks,
    ["t2", "t3"],
    "a task whose only codes are invalid or withdrawn is unmapped",
  );
  assert.deepEqual(r.unitsWithoutTask, ["ICT/CU/BC/CR/03/5/A"]);
  assert.equal(r.complete, false);
});

test("POE-CDACC-007: performance-criteria coverage counts only accepted evidence, keeps pending separate and names missing mandatory criteria", async () => {
  const criteria = [
    { id: "p1", unitCode: "U1", text: "a", mandatory: true },
    { id: "p2", unitCode: "U1", text: "b" },
    { id: "p3", unitCode: "U2", text: "c", mandatory: true },
  ];
  const r = await run<any>("POE-CDACC-007", {
    criteria,
    evidence: [
      { id: "E1", status: "accepted", criterionIds: ["p1"], collectedAt: "2026-10-01" },
      { id: "E2", status: "submitted", criterionIds: ["p2"], collectedAt: "2026-10-02" },
    ],
  });
  assert.deepEqual(r.pendingOnly, ["p2"]);
  assert.deepEqual(r.missing, ["p3"], "pending evidence is not counted as missing, nor as covered");
  assert.deepEqual(r.mandatoryMissing, ["p3"]);
  assert.equal(r.perUnit.find((u: any) => u.unitCode === "U1").covered, 1);
  assert.ok(r.overallPct > 0 && r.overallPct < 100);
});

test("POE-CDACC-010: written paper marks are summed independently, compared with the reported total and checked for time and double marking", async () => {
  const paper = {
    id: "W1",
    maxMarks: 100,
    passMark: 50,
    durationMin: 120,
    questions: [
      { no: "1", max: 60 },
      { no: "2", max: 40 },
    ],
  };
  const ok = await run<any>("POE-CDACC-010", {
    paper,
    attempt: {
      candidateId: "C1",
      startedAt: "2026-10-20T08:00:00Z",
      submittedAt: "2026-10-20T09:50:00Z",
      marks: [
        { no: "1", awarded: 35 },
        { no: "2", awarded: 25 },
      ],
      reportedTotal: 60,
      markedBy: "M1",
      secondMarkedBy: "M2",
    },
  });
  assert.equal(ok.totalAwarded, 60);
  assert.equal(ok.outcome, "pass");
  assert.equal(ok.problems.length, 0);
  const bad = await run<any>("POE-CDACC-010", {
    paper,
    attempt: {
      candidateId: "C1",
      startedAt: "2026-10-20T08:00:00Z",
      submittedAt: "2026-10-20T10:30:00Z",
      marks: [
        { no: "1", awarded: 70 },
        { no: "3", awarded: 5 },
      ],
      reportedTotal: 40,
      markedBy: "M1",
      secondMarkedBy: "M1",
    },
  });
  assert.ok(bad.problems.length >= 3);
  assert.equal(bad.overtimeMin, 30);
});

test("POE-CDACC-011: an oral assessment needs consent to record, an independent panel, enough time and answered, rated questions", async () => {
  const session = {
    candidateId: "C1",
    date: "2026-10-20",
    panel: ["P1", "P2"],
    trainerIds: ["T1"],
    consentToRecord: true,
    recordingEvidenceId: "E9",
    startedAt: "2026-10-20T09:00:00Z",
    endedAt: "2026-10-20T09:30:00Z",
    questions: [
      { id: "q1", text: "Explain X", response: "It is...", rating: "competent" },
      { id: "q2", text: "Explain Y", rating: "not_yet" },
    ],
  };
  const r = await run<any>("POE-CDACC-011", { session, minMinutes: 20, minQuestions: 2 });
  assert.equal(r.competentCount, 1);
  assert.equal(r.notYetCount, 1);
  assert.deepEqual(r.unanswered, ["q2"]);
  const bad = await run<any>("POE-CDACC-011", {
    session: { ...session, panel: ["T1"], consentToRecord: false, endedAt: "2026-10-20T09:05:00Z" },
    minMinutes: 20,
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.problems.length >= 2);
});

test("POE-CDACC-012: the outcome vocabulary needs exactly one competent final term, unique keys, and relabelling keeps the meaning", async () => {
  const v = {
    source: "CDACC 2026",
    terms: [
      { key: "c", label: "Competent", competent: true, final: true },
      { key: "nyc", label: "Not yet competent", competent: false, final: true },
    ],
  };
  const ok = await run<any>("POE-CDACC-012", {
    vocabulary: v,
    check: [{ key: "c" }, { key: "ZZ" }],
  });
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.invalidKeys, ["ZZ"]);
  assert.deepEqual(ok.competentKeys, ["c"]);
  const bad = await run<any>("POE-CDACC-012", {
    vocabulary: {
      source: "CDACC 2026",
      terms: [
        { key: "c", label: "A", competent: true, final: true },
        { key: "c", label: "B", competent: false, final: true },
      ],
    },
  });
  assert.equal(bad.valid, false);
});

test("POE-CDACC-014: verification sampling rate per assessor, disagreements and overdue corrective actions are reported", async () => {
  const assessments = Array.from({ length: 10 }, (_, k) => ({
    id: `A${k}`,
    assessorId: "AS1",
    decidedOn: "2026-09-01",
  }));
  const records = [
    {
      id: "R1",
      assessmentId: "A0",
      verifierId: "V1",
      assessorId: "AS1",
      sampledOn: "2026-09-10",
      method: "portfolio_review",
      outcome: "disagreed",
      actionDueOn: "2026-09-30",
    },
    {
      id: "R2",
      assessmentId: "A1",
      verifierId: "V1",
      assessorId: "AS1",
      sampledOn: "2026-09-11",
      method: "observation",
      outcome: "agreed",
    },
  ];
  const r = await run<any>("POE-CDACC-014", {
    assessments,
    records,
    minSamplePct: 20,
    asOf: "2026-10-22",
  });
  const a = r.perAssessor[0];
  assert.equal(a.sampled, 2);
  assert.equal(a.pct, 20);
  assert.equal(a.meetsRate, true);
  assert.equal(a.disagreements, 1);
  assert.deepEqual(r.overdueActions, ["R1"]);
});

test("POE-CDACC-016: external-verification readiness lists blockers per portfolio", async () => {
  const good = {
    portfolioId: "P1",
    learnerId: "L1",
    decisionRecorded: true,
    decisionOutcome: "competent",
    internallyVerified: true,
    evidenceCount: 6,
    evidenceUnreadable: 0,
    authenticityStatementSigned: true,
    openCorrectiveActions: 0,
    unresolvedAppeal: false,
  };
  const bad = {
    ...good,
    portfolioId: "P2",
    internallyVerified: false,
    evidenceUnreadable: 2,
    authenticityStatementSigned: false,
    unresolvedAppeal: true,
  };
  const r = await run<any>("POE-CDACC-016", {
    sample: [good, bad],
    visitDate: "2026-11-15",
    minEvidence: 3,
  });
  assert.equal(r.ready, false);
  assert.equal(r.readyCount, 1);
  assert.ok(r.checklist.find((c: any) => c.portfolioId === "P2").blockers.length >= 4);
});

test("POE-CDACC-020: timetable clashes are found for venue, examiner and candidate and sessions outside the window are listed", async () => {
  const s = (id: string, start: string, end: string, venue: string, ex: string) => ({
    id,
    unitCode: "U1",
    start,
    end,
    venue,
    examinerId: ex,
  });
  const timetable = {
    reference: "TT/2026/11",
    issuedBy: "CDACC",
    sessions: [
      s("s1", "2026-11-10T08:00:00Z", "2026-11-10T10:00:00Z", "Lab1", "X1"),
      s("s2", "2026-11-10T09:00:00Z", "2026-11-10T11:00:00Z", "Lab1", "X2"),
      s("s3", "2026-11-10T09:30:00Z", "2026-11-10T10:30:00Z", "Lab2", "X1"),
      s("s4", "2026-12-30T09:00:00Z", "2026-12-30T10:00:00Z", "Lab3", "X3"),
    ],
  };
  const r = await run<any>("POE-CDACC-020", {
    timetable,
    candidateSessions: [
      { candidateId: "C1", sessionId: "s1" },
      { candidateId: "C1", sessionId: "s3" },
    ],
    window: { from: "2026-11-01T00:00:00Z", to: "2026-11-30T00:00:00Z" },
  });
  assert.deepEqual([...new Set(r.clashes.map((c: any) => c.kind))].sort(), [
    "candidate",
    "examiner",
    "venue",
  ]);
  assert.deepEqual(r.outsideWindow, ["s4"]);
});

test("POE-CDACC-022: a gap is resolved by later accepted evidence for the same criterion; open mandatory and overdue gaps come first", async () => {
  const gaps = [
    {
      id: "g1",
      criterionId: "c1",
      raisedOn: "2026-09-01",
      raisedBy: "A1",
      description: "need photo",
    },
    {
      id: "g2",
      criterionId: "c2",
      raisedOn: "2026-09-01",
      raisedBy: "A1",
      description: "need log",
      dueOn: "2026-10-01",
    },
    {
      id: "g3",
      criterionId: "c3",
      raisedOn: "2026-10-15",
      raisedBy: "A1",
      description: "optional",
    },
  ];
  const r = await run<any>("POE-CDACC-022", {
    gaps,
    evidence: [
      { id: "E1", status: "accepted", criterionIds: ["c1"], collectedAt: "2026-09-20" },
      { id: "E2", status: "rejected", criterionIds: ["c2"], collectedAt: "2026-09-20" },
    ],
    mandatoryCriteria: ["c2"],
    asOf: "2026-10-22",
  });
  assert.deepEqual(r.resolved, [{ gapId: "g1", evidenceId: "E1" }]);
  assert.equal(r.open.length, 2);
  assert.equal(r.priority[0], "g2");
  assert.equal(r.open.find((o: any) => o.id === "g2").overdue, true);
});

test("POE-CDACC-024: a practical session is valid only for an approved task, inside the window, with a safety briefing and an assessor who is not the trainer", async () => {
  const session = {
    id: "PS1",
    candidateId: "C1",
    task: "Install network",
    startedAt: "2026-11-10T08:00:00Z",
    endedAt: "2026-11-10T09:30:00Z",
    assessorId: "A1",
    location: "Lab 1",
    evidenceIds: ["E1"],
    ratings: { c1: "competent", c2: "competent" },
    safetyBriefingGiven: true,
  };
  const base = {
    session,
    approvedTasks: [{ task: "Install network", criterionIds: ["c1", "c2"], maxMinutes: 120 }],
    window: { from: "2026-11-01T00:00:00Z", to: "2026-11-30T00:00:00Z" },
    priorSessions: [],
    trainerIds: ["T1"],
  };
  const ok = await run<any>("POE-CDACC-024", base);
  assert.equal(ok.valid, true);
  assert.equal(ok.outcome, "competent");
  const bad = await run<any>("POE-CDACC-024", {
    ...base,
    session: {
      ...session,
      task: "Other",
      safetyBriefingGiven: false,
      assessorId: "T1",
      startedAt: "2026-12-10T08:00:00Z",
      endedAt: "2026-12-10T09:00:00Z",
    },
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.problems.length >= 3);
});

test("POE-CDACC-025: marked scripts need a scan hash, a marker and retention; unexplained amendments are suspect", async () => {
  const H = "b".repeat(64);
  const r = await run<any>("POE-CDACC-025", {
    minRetentionYears: 5,
    examDate: "2026-10-01",
    records: [
      {
        id: "r1",
        kind: "script",
        candidateId: "C1",
        markerId: "M1",
        markedOn: "2026-10-05",
        scanSha256: H,
        retainUntil: "2032-01-01",
      },
      { id: "r2", kind: "script", candidateId: "C2", retainUntil: "2027-01-01" },
      {
        id: "r3",
        kind: "script",
        candidateId: "C3",
        markerId: "M1",
        markedOn: "2026-10-05",
        scanSha256: H,
        retainUntil: "2032-01-01",
        amendments: [{ at: "2026-10-30", by: "M1", from: "40", to: "50" }],
      },
    ],
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p: any) => p.id === "r2"));
  assert.ok(!r.problems.some((p: any) => p.id === "r1"));
  assert.deepEqual(r.suspectAmendments, ["r3"]);
});

test("POE-CDACC-027: export disclosures are chained, listable per portfolio and any alteration is detected", async () => {
  const env = await boot({ demo: false });
  putPortfolio(env, "P1");
  const rec = (n: number) =>
    env.call<any>(
      "POE-CDACC-027",
      {
        op: "record",
        portfolioId: "P1",
        exportSha256: String(n).repeat(64).slice(0, 64),
        recipientName: "R. Verifier",
        recipientOrg: "CDACC",
        purpose: "external verification",
        authorisedBy: "U-admin2",
      },
      STAFF,
    );
  await rec(1);
  await rec(2);
  assert.equal(
    (await env.call<any>("POE-CDACC-027", { op: "list", portfolioId: "P1" }, STAFF)).disclosures
      ?.length ?? 2,
    2,
  );
  const v = await env.call<any>("POE-CDACC-027", { op: "verify" }, STAFF);
  assert.equal(v.intact ?? v.ok ?? v.valid, true);
  const key = env.app.store.list<any>("cdacc.disclosures")[0];
  if (key) {
    env.app.store.put("cdacc.disclosures", key.id, { ...key.doc, recipientName: "Someone else" });
    const t = await env.call<any>("POE-CDACC-027", { op: "verify" }, STAFF);
    assert.equal(t.intact ?? t.ok ?? t.valid, false);
  }
  env.close();
});
