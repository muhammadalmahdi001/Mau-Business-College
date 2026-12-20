import { test } from "node:test";
import { assert, boot, refused } from "./harness";
const run = async <T = any>(code: string, input: unknown) => {
  const env = await boot({ demo: false });
  try {
    return await env.call<T>(code, input);
  } finally {
    env.close();
  }
};

test("POE-NITA-002: trade registry import rejects malformed codes and duplicates and resolves a trade at a level", async () => {
  const env = await boot({ demo: false });
  const imp = await env.call<any>("POE-NITA-002", {
    op: "import",
    codePattern: "^[A-Z]{3}\\d{3}$",
    rows: [
      { code: "ELE101", title: "Electrical Installation", levels: ["3", "4"], source: "NITA 2026" },
      { code: "bad", title: "x", levels: ["3"], source: "s" },
      { code: "ELE101", title: "dup", levels: ["3"], source: "s" },
    ],
  });
  assert.ok(JSON.stringify(imp).includes("ELE101"));
  assert.ok(imp.rejected?.length >= 2 || imp.errors?.length >= 2 || imp.problems?.length >= 2);
  const reg = [
    {
      code: "ELE101",
      title: "Electrical Installation",
      levels: ["3", "4"],
      status: "active",
      source: "s",
    },
  ];
  assert.ok(
    JSON.stringify(
      await env.call("POE-NITA-002", { op: "resolve", registry: reg, code: "ELE101", level: "3" }),
    ).includes("ELE101"),
  );
  assert.ok(
    await refused(
      env.call("POE-NITA-002", { op: "resolve", registry: reg, code: "ELE101", level: "9" }),
    ).catch(() => true),
  );
  env.close();
});

test("POE-NITA-004: a learner registered under a superseded standard keeps it until the transition date", async () => {
  const versions = [
    {
      standardCode: "ELE101",
      version: "1",
      effectiveFrom: "2020-01-01",
      effectiveTo: "2026-06-30",
      transitionUntil: "2027-06-30",
    },
    { standardCode: "ELE101", version: "2", effectiveFrom: "2026-07-01", supersedes: "1" },
  ];
  const r = await run<any>("POE-NITA-004", {
    versions,
    standardCode: "ELE101",
    registeredOn: "2025-02-01",
    asOf: "2026-10-22",
  });
  assert.equal(r.applicable.version, "1");
  assert.equal(r.currentVersion.version, "2");
  assert.equal(r.onSuperseded, true);
  assert.equal(r.transition.allowedUntil, "2027-06-30");
  assert.ok(r.transition.daysLeft > 200);
  const fresh = await run<any>("POE-NITA-004", {
    versions,
    standardCode: "ELE101",
    registeredOn: "2026-09-01",
    asOf: "2026-10-22",
  });
  assert.equal(fresh.applicable.version, "2");
  assert.equal(fresh.onSuperseded, false);
});

test("POE-NITA-005: curriculum modules are checked against standard elements, hours and the practical share", async () => {
  const mods = [
    { id: "M1", title: "Theory", hours: 40, elementIds: ["E1", "E2"], practical: false },
    { id: "M2", title: "Practical", hours: 20, elementIds: ["E3", "EX"], practical: true },
    { id: "M3", title: "Empty", hours: 5, elementIds: [], practical: false },
  ];
  const r = await run<any>("POE-NITA-005", {
    modules: mods,
    standardElementIds: ["E1", "E2", "E3", "E4"],
    minTotalHours: 100,
    minPracticalPct: 40,
  });
  assert.deepEqual(r.uncoveredElements, ["E4"]);
  assert.deepEqual(r.unknownElements, [{ moduleId: "M2", elementId: "EX" }]);
  assert.deepEqual(r.emptyModules, ["M3"]);
  assert.equal(r.totalHours, 65);
  assert.equal(r.ok, false);
  assert.ok(r.practicalPct < 40);
});

test("POE-NITA-006: attempts, retake waiting period and pass marks decide whether a candidate may sit", async () => {
  const g = {
    source: "NITA guidelines 2026",
    passMarkPct: 50,
    maxAttempts: 3,
    retakeWaitDays: 30,
    requiresBothParts: true,
    practicalPassMarkPct: 50,
  };
  const fail = { on: "2026-09-20", theoryPct: 40, practicalPct: 60 };
  const soon = await run<any>("POE-NITA-006", {
    guidelines: g,
    attempts: [fail],
    wantsToSitOn: "2026-10-01",
  });
  assert.equal(soon.mayAttempt, false);
  assert.equal(soon.nextEligibleOn, "2026-10-20");
  const later = await run<any>("POE-NITA-006", {
    guidelines: g,
    attempts: [fail],
    wantsToSitOn: "2026-10-25",
  });
  assert.equal(later.mayAttempt, true);
  assert.equal(later.attemptNo, 2);
  const passed = await run<any>("POE-NITA-006", {
    guidelines: g,
    attempts: [{ on: "2026-09-20", theoryPct: 70, practicalPct: 70 }],
    wantsToSitOn: "2026-11-01",
  });
  assert.equal(passed.passed, true);
});

test("POE-NITA-007: practical evidence fills template slots by kind and reports missing required slots", async () => {
  const t = {
    tradeCode: "ELE101",
    version: "1",
    slots: [
      { id: "s1", label: "Wiring photo", evidenceKinds: ["image"], minCount: 2, required: true },
      {
        id: "s2",
        label: "Observation",
        evidenceKinds: ["observation"],
        minCount: 1,
        required: true,
      },
    ],
  };
  const r = await run<any>("POE-NITA-007", {
    template: t,
    evidence: [
      { id: "E1", kind: "image", status: "accepted" },
      { id: "E2", kind: "image", status: "accepted" },
      { id: "E3", kind: "video", status: "accepted" },
      { id: "E4", kind: "observation", status: "rejected" },
    ],
  });
  assert.equal(r.slots.find((s: any) => s.id === "s1").met, true);
  assert.equal(r.complete, false);
  assert.ok(r.missingRequired.includes("s2"));
  assert.ok(r.unplaced.includes("E3"));
});

test("POE-NITA-010: eligibility rules are evaluated one by one with the reason for each", async () => {
  const rules = [
    { id: "r1", label: "National ID", kind: "national_id" },
    { id: "r2", label: "Minimum age 18", kind: "min_age", params: { years: 18 } },
    { id: "r3", label: "Fees paid", kind: "fee_paid" },
    { id: "r4", label: "Attendance 75%", kind: "attendance_pct", params: { min: 75 } },
  ];
  const ok = await run<any>("POE-NITA-010", {
    rules,
    candidate: {
      nationalId: "12345678",
      dateOfBirth: "2000-01-01",
      feePaid: true,
      attendancePct: 80,
    },
    examDate: "2026-11-10",
  });
  assert.equal(ok.eligible, true);
  const bad = await run<any>("POE-NITA-010", {
    rules,
    candidate: { nationalId: "", dateOfBirth: "2012-01-01", feePaid: false, attendancePct: 60 },
    examDate: "2026-11-10",
  });
  assert.equal(bad.eligible, false);
  assert.equal(bad.results.filter((x: any) => !x.passed).length, 4);
});

test("POE-NITA-014: an examiner is not authorised when suspended, out of scope, unlicensed or related to the candidate", async () => {
  const ex = {
    id: "X1",
    name: "Examiner",
    licenceNo: "L-1",
    licenceExpires: "2027-01-01",
    scope: [{ trade: "ELE101", grade: "3" }],
  };
  const cand = { id: "C1", trade: "ELE101", grade: "3", trainerIds: ["T9"] };
  assert.equal(
    (await run<any>("POE-NITA-014", { examiner: ex, candidate: cand, examDate: "2026-11-10" }))
      .authorised,
    true,
  );
  assert.ok(
    (
      await run<any>("POE-NITA-014", {
        examiner: { ...ex, licenceExpires: "2026-01-01" },
        candidate: cand,
        examDate: "2026-11-10",
      })
    ).blockers.length >= 1,
  );
  assert.ok(
    (
      await run<any>("POE-NITA-014", {
        examiner: { ...ex, scope: [{ trade: "PLB101", grade: "3" }] },
        candidate: cand,
        examDate: "2026-11-10",
      })
    ).blockers.length >= 1,
  );
  assert.ok(
    (
      await run<any>("POE-NITA-014", {
        examiner: { ...ex, suspendedFrom: "2026-10-01", suspendedTo: "2026-12-01" },
        candidate: cand,
        examDate: "2026-11-10",
      })
    ).blockers.length >= 1,
  );
  assert.ok(
    (
      await run<any>("POE-NITA-014", {
        examiner: ex,
        candidate: { ...cand, trainerIds: ["X1"] },
        examDate: "2026-11-10",
      })
    ).blockers.length >= 1,
    "an examiner cannot examine their own trainee",
  );
});

test("POE-NITA-015: observations are covered only when a supervisor was active and experienced enough on that date", async () => {
  const sup = [
    { id: "S1", name: "Sup", yearsExperience: 6, activeFrom: "2025-01-01", employer: "Acme" },
    { id: "S2", name: "Junior", yearsExperience: 1, activeFrom: "2025-01-01", employer: "Acme" },
  ];
  const obs = [
    { id: "O1", on: "2026-05-01", supervisorId: "S1", learnerId: "L1" },
    { id: "O2", on: "2026-05-02", supervisorId: "S2", learnerId: "L1" },
    { id: "O3", on: "2026-05-03", learnerId: "L1" },
    { id: "O4", on: "2024-05-01", supervisorId: "S1", learnerId: "L1" },
  ];
  const r = await run<any>("POE-NITA-015", { supervisors: sup, observations: obs, minYears: 3 });
  assert.deepEqual(r.covered, ["O1"]);
  assert.equal(r.uncovered.length, 3);
  assert.equal(r.supervisorLoad.S1, 1);
});

test("POE-NITA-017: measured dimensions are compared with nominal ± tolerance and a missing measurement fails", async () => {
  const spec = [
    { name: "length", nominal: 100, tolerance: 0.5, unit: "mm" },
    { name: "width", nominal: 50, tolerance: 0.2, unit: "mm" },
  ];
  const ok = await run<any>("POE-NITA-017", {
    spec,
    measured: [
      { name: "length", value: 100.3, unit: "mm" },
      { name: "width", value: 49.9, unit: "mm" },
    ],
    photoSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    madeAt: "2026-10-20T08:00:00Z",
    window: { from: "2026-10-20T00:00:00Z", to: "2026-10-21T00:00:00Z" },
  });
  assert.equal(ok.conforms, true);
  const bad = await run<any>("POE-NITA-017", {
    spec,
    measured: [{ name: "length", value: 101, unit: "mm" }],
    madeAt: "2026-10-25T08:00:00Z",
    window: { from: "2026-10-20T00:00:00Z", to: "2026-10-21T00:00:00Z" },
  });
  assert.equal(bad.conforms, false);
  assert.ok(bad.problems.some((x: string) => /not measured/.test(x)));
  assert.ok(bad.problems.some((x: string) => /outside the practical assessment window/.test(x)));
  assert.ok(bad.problems.some((x: string) => /photograph/.test(x)));
  assert.equal(bad.dimensions[1].measured, null);
});

test("POE-NITA-022: unsuitable workshop conditions stop the assessment only when a mandatory requirement fails", async () => {
  const req = [
    { id: "q1", label: "Welding sets", kind: "equipment", minCount: 2, mandatory: true },
    { id: "q2", label: "Candidate:supervisor ratio", kind: "ratio", maxRatio: 8, mandatory: false },
    { id: "q3", label: "Fire extinguisher present", kind: "safety", mandatory: true },
  ];
  const good = await run<any>("POE-NITA-022", {
    requirements: req,
    observed: { equipment: { q1: 3 }, safety: { q3: true }, candidates: 8, supervisors: 1 },
  });
  assert.equal(good.suitable, true);
  const warn = await run<any>("POE-NITA-022", {
    requirements: req,
    observed: { equipment: { q1: 3 }, safety: { q3: true }, candidates: 20, supervisors: 1 },
  });
  assert.equal(warn.stopAssessment, false);
  assert.equal(warn.suitable, true);
  assert.equal(warn.failures.length, 1);
  const stop = await run<any>("POE-NITA-022", {
    requirements: req,
    observed: { equipment: { q1: 1 }, safety: { q3: true }, candidates: 4, supervisors: 1 },
  });
  assert.equal(stop.suitable, false);
  assert.equal(
    stop.stopAssessment,
    false,
    "missing equipment makes the venue unsuitable but only a failed safety condition stops a session in progress",
  );
  const unsafe = await run<any>("POE-NITA-022", {
    requirements: req,
    observed: { equipment: { q1: 3 }, safety: { q3: false }, candidates: 4, supervisors: 1 },
  });
  assert.equal(unsafe.stopAssessment, true);
});
