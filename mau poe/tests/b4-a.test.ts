import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
const co = actor("C1", "programme_coordinator");
const reg = actor("R1", "registrar");
const stu = actor("L1", "student");
const trn = actor("T1", "trainer");

test("POE-CORE-001: creates a draft portfolio only for enrolled learners, once per programme unless multiples allowed", () => {
  const base = {
    learner: { id: "L1", registrationNo: "abc/123/2026", enrolmentStatus: "enrolled" },
    programme: {
      id: "PR1",
      qualificationId: "Q1",
      level: "5",
      curriculumVersion: "2025.1",
      unitIds: ["U1", "U2"],
      active: true,
    },
    existing: [] as any[],
  };
  const r = call("POE-CORE-001", base, co);
  assert.deepEqual(
    [r.portfolio.state, r.portfolio.registrationNo, r.portfolio.unitIds, r.sequenceForProgramme],
    ["draft", "ABC/123/2026", ["U1", "U2"], 1],
  );
  assert.match(r.portfolio.id, /^POE-2026-[0-9A-F]{8}$/);
  assert.equal(call("POE-CORE-001", base, co).portfolio.id, r.portfolio.id);
  const ex = [{ id: r.portfolio.id, learnerId: "L1", programmeId: "PR1", state: "active" }];
  throws(
    () => call("POE-CORE-001", { ...base, existing: ex }, co),
    /already has an open portfolio/,
  );
  const multi = call(
    "POE-CORE-001",
    { ...base, existing: ex, programme: { ...base.programme, allowMultiplePortfolios: true } },
    co,
  );
  assert.equal(multi.sequenceForProgramme, 2);
  assert.notEqual(multi.portfolio.id, r.portfolio.id);
  assert.equal(multi.warnings.length, 1);
  assert.equal(
    call("POE-CORE-001", { ...base, existing: [{ ...ex[0], state: "withdrawn" }] }, co)
      .sequenceForProgramme,
    2,
  );
  throws(
    () =>
      call(
        "POE-CORE-001",
        { ...base, learner: { ...base.learner, enrolmentStatus: "deferred" } },
        co,
      ),
    /only enrolled/,
  );
  throws(
    () => call("POE-CORE-001", { ...base, programme: { ...base.programme, unitIds: [] } }, co),
    /no competency units/,
  );
  throws(
    () =>
      call(
        "POE-CORE-001",
        { ...base, programme: { ...base.programme, unitIds: ["U1", "U1"] } },
        co,
      ),
    /more than once/,
  );
  throws(
    () => call("POE-CORE-001", { ...base, programme: { ...base.programme, active: false } }, co),
    /not active/,
  );
  throws(() => call("POE-CORE-001", base, stu), /role not permitted/);
});

test("POE-CORE-005: association changes need a registered, current pairing and are blocked once locked", () => {
  const registry = [
    {
      programmeId: "PR1",
      qualificationId: "Q1",
      curriculumVersions: ["1", "2"],
      validFrom: "2025-01-01",
      validTo: "2027-12-31",
    },
  ];
  const p = (state: string, v = "1") => ({
    id: "P",
    state,
    programmeId: "PR1",
    qualificationId: "Q1",
    curriculumVersion: v,
  });
  const t = (v: string) => ({ programmeId: "PR1", qualificationId: "Q1", curriculumVersion: v });
  assert.deepEqual(
    call(
      "POE-CORE-005",
      { portfolio: p("draft"), target: t("2"), registry, asOf: "2026-10-01" },
      co,
    ),
    {
      allowed: true,
      problems: [],
      changes: [{ field: "curriculumVersion", from: "1", to: "2" }],
      requiresReason: false,
    },
  );
  const active = call(
    "POE-CORE-005",
    { portfolio: p("active"), target: t("2"), registry, asOf: "2026-10-01" },
    co,
  );
  assert.deepEqual([active.allowed, active.requiresReason], [false, true]);
  assert.equal(
    call(
      "POE-CORE-005",
      {
        portfolio: p("active"),
        target: t("2"),
        registry,
        asOf: "2026-10-01",
        reason: "Curriculum revised for cohort 2026",
      },
      co,
    ).allowed,
    true,
  );
  assert.match(
    call(
      "POE-CORE-005",
      {
        portfolio: p("submitted"),
        target: t("2"),
        registry,
        asOf: "2026-10-01",
        reason: "x".repeat(20),
      },
      co,
    ).problems[0],
    /can no longer be changed/,
  );
  assert.match(
    call(
      "POE-CORE-005",
      { portfolio: p("draft"), target: t("9"), registry, asOf: "2026-10-01" },
      co,
    ).problems[0],
    /not registered for this programme/,
  );
  assert.match(
    call(
      "POE-CORE-005",
      { portfolio: p("draft"), target: t("2"), registry, asOf: "2028-01-01" },
      co,
    ).problems[0],
    /expired/,
  );
  assert.match(
    call(
      "POE-CORE-005",
      {
        portfolio: p("draft"),
        target: { programmeId: "X", qualificationId: "Q1", curriculumVersion: "1" },
        registry,
        asOf: "2026-10-01",
      },
      co,
    ).problems[0],
    /not registered together/,
  );
  assert.equal(
    call(
      "POE-CORE-005",
      { portfolio: p("submitted"), target: t("1"), registry, asOf: "2026-10-01" },
      co,
    ).allowed,
    true,
  );
});

test("POE-ID-001: official names are normalised and compared with the document without altering either", () => {
  const r = call(
    "POE-ID-001",
    {
      names: { surname: "o'brien", given: ["  mary   anne ", "wanjiru"] },
      document: { surname: "O'Brien", given: ["Wanjiru", "Mary Anne"] },
    },
    reg,
  );
  assert.deepEqual(
    [r.official.surname, r.official.given, r.official.display],
    ["O'Brien", ["Mary Anne", "Wanjiru"], "Mary Anne Wanjiru O'Brien"],
  );
  assert.deepEqual(
    [r.documentMatch, r.differences],
    ["equivalent", ["given names are in a different order"]],
  );
  const ex = call(
    "POE-ID-001",
    {
      names: { surname: "KAMAU", given: ["john"] },
      document: { surname: "Kamau", given: ["John"] },
    },
    reg,
  );
  assert.deepEqual([ex.documentMatch, ex.differences], ["equivalent", []]);
  assert.equal(
    call(
      "POE-ID-001",
      {
        names: { surname: "Kamau", given: ["John"] },
        document: { surname: "Kamau", given: ["John"] },
      },
      reg,
    ).documentMatch,
    "exact",
  );
  const order = call(
    "POE-ID-001",
    {
      names: { surname: "Kamau", given: ["John", "Peter"] },
      document: { surname: "Kamau", given: ["Peter", "John"] },
    },
    reg,
  );
  assert.deepEqual(
    [order.documentMatch, order.differences],
    ["equivalent", ["given names are in a different order"]],
  );
  assert.equal(
    call(
      "POE-ID-001",
      {
        names: { surname: "Kamau", given: ["John"] },
        document: { surname: "Kimani", given: ["John"] },
      },
      reg,
    ).documentMatch,
    "mismatch",
  );
  assert.equal(
    call("POE-ID-001", { names: { surname: "Kamau", given: ["John"] } }, reg).documentMatch,
    "no_document",
  );
  assert.equal(
    call("POE-ID-001", { names: { surname: "Mcdonald-smith", given: ["ann"] } }, reg).official
      .surname,
    "McDonald-Smith",
  );
  throws(
    () => call("POE-ID-001", { names: { surname: "K4mau", given: ["John"] } }, reg),
    /not valid in an official name/,
  );
  throws(
    () => call("POE-ID-001", { names: { surname: "Kamau", given: [" "] } }, reg),
    /given name/,
  );
});

test("POE-ID-002: links only on unambiguous evidence, else routes to a registrar", () => {
  const rec = (
    studentId: string,
    registrationNo: string,
    surname: string,
    given: string[],
    dateOfBirth?: string,
    status = "active",
  ) => ({ studentId, registrationNo, surname, given, dateOfBirth, status });
  const records = [
    rec("S1", "MBC/001/2025", "Otieno", ["Grace", "Akinyi"], "2004-03-02"),
    rec("S2", "MBC/002/2025", "Otieno", ["Grace", "Atieno"], "2004-03-02"),
    rec("S3", "MBC/003/2025", "Mutua", ["Peter"], "2001-01-01", "withdrawn"),
  ];
  const ok = call(
    "POE-ID-002",
    { candidate: { registrationNo: "mbc/001/2025", surname: "otieno", given: ["Grace"] }, records },
    reg,
  );
  assert.deepEqual([ok.decision, ok.studentId], ["linked", "S1"]);
  const mismatch = call(
    "POE-ID-002",
    {
      candidate: { registrationNo: "MBC/001/2025", surname: "Kariuki", given: ["Grace"] },
      records,
    },
    reg,
  );
  assert.equal(mismatch.decision, "needs_review");
  const ambiguous = call(
    "POE-ID-002",
    { candidate: { surname: "Otieno", given: ["Grace"], dateOfBirth: "2004-03-02" }, records },
    reg,
  );
  assert.equal(ambiguous.decision, "needs_review");
  assert.equal(ambiguous.studentId, null);
  const dobLink = call(
    "POE-ID-002",
    {
      candidate: { surname: "Otieno", given: ["Grace", "Atieno"], dateOfBirth: "2004-03-02" },
      records: records.slice(1),
    },
    reg,
  );
  assert.deepEqual([dobLink.decision, dobLink.studentId], ["linked", "S2"]);
  assert.equal(
    call(
      "POE-ID-002",
      {
        candidate: { registrationNo: "MBC/003/2025", surname: "Mutua", given: ["Peter"] },
        records,
      },
      reg,
    ).reason,
    "matched record is not active",
  );
  assert.equal(
    call("POE-ID-002", { candidate: { surname: "Zed", given: ["Q"] }, records }, reg).decision,
    "no_match",
  );
  assert.equal(
    call(
      "POE-ID-002",
      {
        candidate: { registrationNo: "DUP", surname: "A", given: ["B"] },
        records: [rec("X1", "DUP", "A", ["B"]), rec("X2", "DUP", "A", ["B"])],
      },
      reg,
    ).reason,
    "registration number appears on more than one record",
  );
});

test("POE-ID-004: qualification and course codes must be approved, in force and belong together", () => {
  const approved = [
    {
      qualificationCode: "Q-100",
      title: "Business Mgmt L5",
      courseCodes: ["BM1", "BM2"],
      validFrom: "2025-01-01",
      status: "approved",
    },
    {
      qualificationCode: "Q-200",
      title: "Old",
      courseCodes: ["O1"],
      validFrom: "2020-01-01",
      validTo: "2024-12-31",
      status: "approved",
    },
    {
      qualificationCode: "Q-300",
      title: "Draft",
      courseCodes: ["D1"],
      validFrom: "2025-01-01",
      status: "draft",
    },
  ];
  const ok = call(
    "POE-ID-004",
    {
      qualificationCode: "q-100",
      courseCodes: ["bm1", "BM2"],
      approved,
      asOf: "2026-10-01",
      codePattern: "^[A-Z0-9-]+$",
    },
    reg,
  );
  assert.deepEqual(
    [ok.valid, ok.resolved],
    [true, { qualificationCode: "Q-100", title: "Business Mgmt L5", courseCodes: ["BM1", "BM2"] }],
  );
  assert.match(
    call(
      "POE-ID-004",
      {
        qualificationCode: "Q-100",
        courseCodes: ["BM9", "BM1", "BM1"],
        approved,
        asOf: "2026-10-01",
      },
      reg,
    ).problems.join("|"),
    /does not belong.*listed twice|listed twice.*does not belong/,
  );
  assert.match(
    call(
      "POE-ID-004",
      { qualificationCode: "Q-200", courseCodes: ["O1"], approved, asOf: "2026-10-01" },
      reg,
    ).problems[0],
    /outside its validity dates/,
  );
  assert.match(
    call(
      "POE-ID-004",
      { qualificationCode: "Q-300", courseCodes: ["D1"], approved, asOf: "2026-10-01" },
      reg,
    ).problems[0],
    /is draft/,
  );
  assert.match(
    call(
      "POE-ID-004",
      { qualificationCode: "Q-999", courseCodes: ["A"], approved, asOf: "2026-10-01" },
      reg,
    ).problems[0],
    /not in the approved register/,
  );
  assert.match(
    call(
      "POE-ID-004",
      { qualificationCode: "Q-100", courseCodes: [], approved, asOf: "2026-10-01" },
      reg,
    ).problems[0],
    /at least one course code/,
  );
  assert.match(
    call(
      "POE-ID-004",
      {
        qualificationCode: "Q-100",
        courseCodes: ["BM1"],
        approved,
        asOf: "2026-10-01",
        codePattern: "^X",
      },
      reg,
    ).problems[0],
    /does not match the configured pattern/,
  );
});

test("POE-ID-005: linked units satisfy core, elective and credit structure", () => {
  const qualification = {
    code: "Q1",
    minElectives: 1,
    maxElectives: 2,
    creditsRequired: 30,
    units: [
      { unitId: "u1", code: "C1", type: "core", credits: 10 },
      { unitId: "u2", code: "C2", type: "core", credits: 10 },
      { unitId: "u3", code: "E1", type: "elective", credits: 10 },
      { unitId: "u4", code: "E2", type: "elective", credits: 5 },
      { unitId: "u5", code: "E3", type: "elective", credits: 5 },
    ],
  };
  const ok = call("POE-ID-005", { qualification, selectedUnitIds: ["u1", "u2", "u3"] }, co);
  assert.deepEqual([ok.valid, ok.electiveCount, ok.credits], [true, 1, 30]);
  const bad = call("POE-ID-005", { qualification, selectedUnitIds: ["u1", "u3", "u3", "zz"] }, co);
  assert.deepEqual([bad.valid, bad.missingCore, bad.unknown], [false, ["C2"], ["zz"]]);
  assert.ok(
    bad.problems.some((p: string) => /selected more than once/.test(p)) &&
      bad.problems.some((p: string) => /needs 30 credits; 20 linked/.test(p)),
  );
  assert.match(
    call("POE-ID-005", { qualification, selectedUnitIds: ["u1", "u2"] }, co).problems[0],
    /at least 1 elective/,
  );
  assert.match(
    call("POE-ID-005", { qualification, selectedUnitIds: ["u1", "u2", "u3", "u4", "u5"] }, co)
      .problems[0],
    /at most 2 elective/,
  );
});

test("POE-MAP-008: knowledge requirements show missing methods, evidence and duplicates per unit", () => {
  const items = [
    {
      id: "k1",
      unitId: "U1",
      text: "Explain double entry",
      assessedBy: ["written"],
      evidenceIds: ["e1"],
    },
    { id: "k2", unitId: "U1", text: "explain  DOUBLE entry", assessedBy: [], evidenceIds: [] },
    { id: "k3", unitId: "U2", text: "State tax duties", assessedBy: ["oral"], evidenceIds: [] },
  ];
  const r = call(
    "POE-MAP-008",
    { items, requiredMethodsByUnit: { U1: ["written", "oral"], U2: ["oral"] } },
    trn,
  );
  assert.deepEqual(r.withoutMethod, ["k2"]);
  assert.deepEqual(r.withoutEvidence, ["k2", "k3"]);
  assert.deepEqual(r.duplicates, ["k2"]);
  assert.deepEqual(r.perUnit[0], {
    unitId: "U1",
    total: 2,
    withMethod: 1,
    withEvidence: 1,
    evidencePct: 50,
    missingMethods: ["oral"],
  });
  assert.deepEqual(r.perUnit[1].missingMethods, []);
});

test("POE-MAP-009: only observed, supervised, competent and recent performances count toward practical skills", () => {
  const p = (evidenceId: string, date: string, o: any = {}) => ({
    evidenceId,
    date,
    observed: true,
    supervised: true,
    outcome: "competent",
    ...o,
  });
  const skills = [
    {
      id: "s1",
      unitId: "U",
      text: "weld",
      minPerformances: 2,
      critical: true,
      performances: [p("a", "2026-09-01"), p("b", "2026-09-10")],
    },
    {
      id: "s2",
      unitId: "U",
      text: "cut",
      minPerformances: 2,
      performances: [p("c", "2026-09-01"), p("d", "2026-09-02", { outcome: "not_yet" })],
    },
    {
      id: "s3",
      unitId: "U",
      text: "grind",
      minPerformances: 1,
      critical: true,
      performances: [p("e", "2026-09-01", { observed: false })],
    },
    { id: "s4", unitId: "U", text: "drill", minPerformances: 1, performances: [] },
    {
      id: "s5",
      unitId: "U",
      text: "file",
      minPerformances: 1,
      maxAgeDays: 30,
      performances: [p("f", "2026-06-01")],
    },
  ];
  const r = call("POE-MAP-009", { skills, asOf: "2026-10-01" }, trn);
  assert.deepEqual(
    r.skills.map((s: any) => s.status),
    ["achieved", "in_progress", "needs_observation", "not_started", "expired"],
  );
  assert.deepEqual(
    [r.skills[4].stale, r.skills[4].countedPerformances, r.skills[1].countedPerformances],
    [true, 0, 1],
  );
  assert.deepEqual([r.criticalNotAchieved, r.achievedPct], [["s3"], 20]);
});
