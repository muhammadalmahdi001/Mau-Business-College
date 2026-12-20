import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
import { hmacHex } from "../src/backend/core/hash";
const trn = actor("T1", "trainer");
const asr = actor("A1", "internal_assessor");
const ver = actor("V1", "internal_verifier");
const stu = actor("L1", "student");
const sys = actor("S1", "system_admin", "trainer", "programme_coordinator", "internal_assessor");
const H = (c: string) => c.repeat(64);

test("POE-EVID-014: reports are checked against the brief; lateness is reported, never penalised", () => {
  const base = {
    report: {
      title: "Market study",
      learnerId: "L1",
      kind: "project",
      wordCount: 2100,
      sections: ["Introduction", "Method", "Findings"],
      submittedAt: "2026-10-05",
      deadline: "2026-10-01",
      declarationSigned: true,
      supervisorName: "Mr Otieno",
    },
    requirements: {
      minWords: 2000,
      maxWords: 3000,
      requiredSections: ["introduction", "method", "findings"],
      needsSupervisor: true,
    },
  };
  const r = call("POE-EVID-014", base, stu);
  assert.deepEqual(
    [r.accepted, r.lateByDays, r.draftEvidence.kind, r.draftEvidence.tags],
    [true, 4, "project_report", ["written", "project", "late"]],
  );
  const bad = call(
    "POE-EVID-014",
    {
      report: {
        ...base.report,
        wordCount: 100,
        sections: ["Method"],
        declarationSigned: false,
        supervisorName: " ",
      },
      requirements: base.requirements,
    },
    stu,
  );
  assert.deepEqual(
    [bad.accepted, bad.missingSections, bad.problems.length],
    [false, ["introduction", "findings"], 4],
  );
  assert.match(
    call(
      "POE-EVID-014",
      { report: { ...base.report, wordCount: 4000 }, requirements: base.requirements },
      stu,
    ).problems[0],
    /exceeds the maximum/,
  );
  assert.equal(
    call(
      "POE-EVID-014",
      { report: { ...base.report, deadline: undefined }, requirements: base.requirements },
      stu,
    ).lateByDays,
    0,
  );
  throws(
    () =>
      call(
        "POE-EVID-014",
        { report: { ...base.report, title: "x" }, requirements: base.requirements },
        stu,
      ),
    /title/,
  );
});

test("POE-EVID-015: scripts need matching pages, seal and invigilator; blind marking hides the name and yields a stable keyed code", () => {
  const s = {
    candidateNo: "MBC-2026-014",
    learnerId: "L1",
    paperCode: "BM-P1",
    sittingDate: "2026-10-02",
    pagesDeclared: 12,
    pagesScanned: 12,
    invigilator: "Ms Wairimu",
    sealNo: "S-884",
    scanSha256: H("a"),
  };
  const secret = "a-long-enough-secret-key";
  const ok = call(
    "POE-EVID-015",
    { script: s, blindMarking: true, nameVisibleOnScan: false, codeSecret: secret },
    trn,
  );
  assert.equal(ok.valid, true);
  assert.match(ok.markingCode, /^BM-[0-9A-F]{10}$/);
  assert.equal(
    ok.markingCode,
    "BM-" + hmacHex(secret, "MBC-2026-014|BM-P1|2026-10-02").slice(0, 10).toUpperCase(),
  );
  assert.notEqual(
    call(
      "POE-EVID-015",
      {
        script: { ...s, candidateNo: "MBC-2026-015" },
        blindMarking: true,
        nameVisibleOnScan: false,
        codeSecret: secret,
      },
      trn,
    ).markingCode,
    ok.markingCode,
  );
  assert.equal(
    call(
      "POE-EVID-015",
      { script: s, blindMarking: false, nameVisibleOnScan: true, codeSecret: secret },
      trn,
    ).markingCode,
    null,
  );
  const bad = call(
    "POE-EVID-015",
    {
      script: {
        ...s,
        pagesScanned: 11,
        invigilator: "",
        sealNo: undefined,
        scanSha256: "x",
        candidateNo: "a b",
      },
      blindMarking: true,
      nameVisibleOnScan: true,
      codeSecret: secret,
    },
    trn,
  );
  assert.equal(bad.problems.length, 6);
  assert.match(bad.problems.join("|"), /12 page\(s\) declared at sitting but 11 scanned/);
  throws(
    () =>
      call(
        "POE-EVID-015",
        { script: s, blindMarking: true, nameVisibleOnScan: false, codeSecret: "short" },
        trn,
      ),
    /secret/,
  );
});

test("POE-EVID-018: marked-script arithmetic, feedback gaps, half-mark steps and second-mark tolerance", () => {
  const qs = [
    { id: "Q1", max: 10, awarded: 8, comment: "Missed the tax step" },
    { id: "Q2", max: 10, awarded: 10 },
    { id: "Q3", max: 5, awarded: 2 },
  ];
  const r = call(
    "POE-EVID-018",
    { questions: qs, recordedTotal: 20, secondMarkTotal: 19, tolerancePct: 5, passMarkPct: 50 },
    asr,
  );
  assert.deepEqual(
    [r.awarded, r.max, r.pct, r.totalMatchesRecord, r.feedbackGaps, r.moderation, r.indicative],
    [
      20,
      25,
      80,
      true,
      ["Q3"],
      { differencePct: 4, withinTolerance: true },
      "at_or_above_pass_mark",
    ],
  );
  assert.equal(
    call("POE-EVID-018", { questions: qs, secondMarkTotal: 15 }, asr).moderation.withinTolerance,
    false,
  );
  const bad = call(
    "POE-EVID-018",
    {
      questions: [
        { id: "Q1", max: 10, awarded: 11 },
        { id: "Q2", max: 10, awarded: 3.3 },
        { id: "Q3", max: 0, awarded: 0 },
      ],
      recordedTotal: 99,
      passMarkPct: 90,
    },
    asr,
  );
  assert.equal(bad.problems.length, 4);
  assert.equal(bad.totalMatchesRecord, false);
  assert.equal(bad.indicative, "below_pass_mark");
  assert.equal(call("POE-EVID-018", { questions: qs }, asr).indicative, "no_pass_mark");
  throws(() => call("POE-EVID-018", { questions: [] }, asr), /at least one question/);
});

test("POE-EVID-019: only approved, learner-matching, consistent VBL activity becomes simulated draft evidence", () => {
  const act = {
    id: "A1",
    kind: "ledger",
    learnerId: "L1",
    startedAt: "2026-10-01T09:00:00Z",
    completedAt: "2026-10-01T10:00:00Z",
    durationMin: 45,
  };
  const approvedKinds = [{ kind: "ledger", minDurationMin: 30, requiresAssessorReview: true }];
  const ok = call("POE-EVID-019", { activity: act, expectedLearnerId: "L1", approvedKinds }, trn);
  assert.deepEqual(ok.evidence, {
    externalId: "vbl:A1:L1",
    kind: "vbl_activity",
    source: "vbl",
    simulated: true,
    tags: ["vbl", "ledger", "simulated"],
    needsAssessorReview: true,
  });
  assert.match(
    call(
      "POE-EVID-019",
      { activity: { ...act, kind: "game" }, expectedLearnerId: "L1", approvedKinds },
      trn,
    ).problems[0],
    /not approved/,
  );
  assert.match(
    call("POE-EVID-019", { activity: act, expectedLearnerId: "L2", approvedKinds }, trn)
      .problems[0],
    /different learner/,
  );
  assert.match(
    call(
      "POE-EVID-019",
      { activity: { ...act, durationMin: 20 }, expectedLearnerId: "L1", approvedKinds },
      trn,
    ).problems[0],
    /at least 30 min/,
  );
  assert.match(
    call(
      "POE-EVID-019",
      { activity: { ...act, durationMin: 120 }, expectedLearnerId: "L1", approvedKinds },
      trn,
    ).problems[0],
    /exceeds elapsed time/,
  );
  assert.match(
    call(
      "POE-EVID-019",
      {
        activity: { ...act, completedAt: "2026-10-01T08:00:00Z" },
        expectedLearnerId: "L1",
        approvedKinds,
      },
      trn,
    ).problems[0],
    /before it started/,
  );
  assert.equal(
    call(
      "POE-EVID-019",
      { activity: { ...act, startedAt: "x" }, expectedLearnerId: "L1", approvedKinds },
      trn,
    ).evidence,
    null,
  );
});

test("POE-EVID-020: simulation output needs an approved tool version and seed; reruns decide reproducibility; real-work criteria are never sole-evidenced", () => {
  const output = {
    simulatorId: "SIM1",
    toolVersion: "2.1",
    seed: 42,
    parameters: { b: 2, a: 1 },
    resultSha256: H("c"),
    ranAt: "2026-10-01T10:00:00Z",
    learnerId: "L1",
  };
  const approvedTools = [{ simulatorId: "SIM1", versions: ["2.0", "2.1"] }];
  const r = call(
    "POE-EVID-020",
    {
      output,
      approvedTools,
      rerunResultSha256: H("c"),
      criteriaClaimed: ["c1", "c2"],
      criteriaNeedingRealWork: ["c2"],
    },
    trn,
  );
  assert.deepEqual(
    [r.acceptable, r.reproducible, r.soleEvidenceFor, r.needsRealWorkFor, r.simulated],
    [true, "yes", ["c1"], ["c2"], true],
  );
  assert.equal(
    call(
      "POE-EVID-020",
      { output: { ...output, parameters: { a: 1, b: 2 } }, approvedTools, criteriaClaimed: [] },
      trn,
    ).parametersHash,
    r.parametersHash,
  );
  assert.equal(
    call("POE-EVID-020", { output, approvedTools, criteriaClaimed: [] }, trn).reproducible,
    "not_tested",
  );
  assert.match(
    call(
      "POE-EVID-020",
      { output, approvedTools, rerunResultSha256: H("d"), criteriaClaimed: [] },
      trn,
    ).problems[0],
    /different result/,
  );
  assert.match(
    call(
      "POE-EVID-020",
      { output: { ...output, toolVersion: "1.0" }, approvedTools, criteriaClaimed: [] },
      trn,
    ).problems[0],
    /version 1.0/,
  );
  assert.match(
    call(
      "POE-EVID-020",
      { output: { ...output, seed: undefined }, approvedTools, criteriaClaimed: [] },
      trn,
    ).problems[0],
    /no random seed/,
  );
  assert.match(
    call("POE-EVID-020", { output, approvedTools: [], criteriaClaimed: [] }, trn).problems[0],
    /not approved/,
  );
  throws(
    () =>
      call(
        "POE-EVID-020",
        { output: { ...output, resultSha256: "x" }, approvedTools, criteriaClaimed: [] },
        trn,
      ),
    /SHA-256/,
  );
});

test("POE-EVID-021: live sessions need a permitted mode, an assessor, learner presence and consent before recording counts", () => {
  const s = {
    id: "LS1",
    mode: "video",
    scheduledStart: "2026-10-01T09:00:00Z",
    scheduledEnd: "2026-10-01T10:00:00Z",
    actualStart: "2026-10-01T09:05:00Z",
    actualEnd: "2026-10-01T10:20:00Z",
    assessorPresent: true,
    recorded: true,
    recordingSha256: H("e"),
    participants: [
      { id: "L1", role: "learner", consented: true },
      { id: "A1", role: "assessor", consented: true },
    ],
  };
  const r = call("POE-EVID-021", { session: s, permittedModes: ["video", "in_person"] }, asr);
  assert.deepEqual(
    [r.acceptable, r.durationMin, r.overrunMin, r.startedLateMin, r.mayBeRecordedAsEvidence],
    [true, 75, 20, 5, true],
  );
  const bad = call(
    "POE-EVID-021",
    {
      session: {
        ...s,
        mode: "hybrid",
        assessorPresent: false,
        recordingSha256: undefined,
        participants: [{ id: "P9", role: "peer", consented: false }],
      },
      permittedModes: ["video"],
    },
    asr,
  );
  assert.equal(bad.problems.length, 5);
  assert.equal(bad.mayBeRecordedAsEvidence, false);
  assert.match(
    call(
      "POE-EVID-021",
      { session: { ...s, actualEnd: "2026-10-01T09:00:00Z" }, permittedModes: ["video"] },
      asr,
    ).problems[0],
    /ended before it started/,
  );
  throws(
    () =>
      call(
        "POE-EVID-021",
        { session: { ...s, actualStart: "bad" }, permittedModes: ["video"] },
        asr,
      ),
    /valid dates/,
  );
});

test("POE-EVID-024: several items together must meet volume, variety, directness and currency rules", () => {
  const e = (
    id: string,
    source: string,
    kind: string,
    direct: boolean,
    status = "accepted",
    collectedAt = "2026-09-20",
  ) => ({ id, source, kind, direct, status, collectedAt });
  const rule = {
    minItems: 3,
    minDistinctSources: 2,
    minDistinctKinds: 2,
    minDirect: 1,
    withinDays: 90,
  };
  const ok = call(
    "POE-EVID-024",
    {
      criterionId: "c",
      evidence: [
        e("1", "learner", "photo", true),
        e("2", "supervisor", "report", false),
        e("3", "learner", "photo", false, "submitted"),
      ],
      rule,
      asOf: "2026-10-01",
    },
    asr,
  );
  assert.deepEqual([ok.sufficient, ok.counted, ok.shortfalls], [true, ["1", "2", "3"], []]);
  const bad = call(
    "POE-EVID-024",
    {
      criterionId: "c",
      evidence: [
        e("1", "learner", "photo", false),
        e("2", "learner", "photo", false, "rejected"),
        e("3", "learner", "photo", false, "accepted", "2025-01-01"),
      ],
      rule,
      asOf: "2026-10-01",
    },
    asr,
  );
  assert.deepEqual(bad.excluded, [
    { id: "2", why: "status is rejected" },
    { id: "3", why: "older than 90 days" },
  ]);
  assert.equal(bad.shortfalls.length, 4);
});

test("POE-EVID-025: multi-criterion mappings need rationale, locators, and a justification above the cap", () => {
  const criteria = ["a", "b", "c", "d", "e", "f"].map((id, i) => ({
    id,
    unitId: i < 3 ? "U1" : "U2",
  }));
  const m = (criterionId: string, o: any = {}) => ({
    criterionId,
    locator: "p.3",
    rationale: "The photo shows the isolator being locked off",
    ...o,
  });
  const ok = call("POE-EVID-025", { evidenceId: "E", mappings: [m("a"), m("b")], criteria }, trn);
  assert.deepEqual([ok.valid, ok.unitsSpanned, ok.overclaimRisk], [true, ["U1"], "low"]);
  assert.equal(
    call("POE-EVID-025", { evidenceId: "E", mappings: [m("a"), m("d")], criteria }, trn)
      .overclaimRisk,
    "medium",
  );
  const many = [m("a"), m("b"), m("c"), m("d"), m("e")];
  const need = call("POE-EVID-025", { evidenceId: "E", mappings: many, criteria }, trn);
  assert.deepEqual([need.valid, need.needsJustification], [false, true]);
  assert.equal(
    call(
      "POE-EVID-025",
      {
        evidenceId: "E",
        mappings: many,
        criteria,
        justification: "A full installation video covering all five outcomes.",
      },
      trn,
    ).valid,
    true,
  );
  const bad = call(
    "POE-EVID-025",
    {
      evidenceId: "E",
      mappings: [m("a"), m("a", { locator: "" }), m("zz", { rationale: "short" })],
      criteria,
    },
    trn,
  );
  assert.equal(bad.problems.length, 4);
});

test("POE-EVID-027: creation date prefers camera metadata, ignores future dates, flags divergence and window breaches", () => {
  const base = { uploadedAt: "2026-10-10T10:00:00Z" };
  const r = call(
    "POE-EVID-027",
    {
      ...base,
      exifOriginalAt: "2026-10-01T08:00:00Z",
      claimedCreatedAt: "2026-10-01T09:00:00Z",
      fileModifiedAt: "2026-10-02T09:00:00Z",
    },
    trn,
  );
  assert.deepEqual(
    [r.basis, r.confidence, r.flags, r.resolved],
    ["exif", "high", [], "2026-10-01T08:00:00Z"],
  );
  const future = call(
    "POE-EVID-027",
    { ...base, exifOriginalAt: "2027-01-01T00:00:00Z", claimedCreatedAt: "2026-10-05T00:00:00Z" },
    trn,
  );
  assert.deepEqual(
    [future.basis, future.flags],
    ["claimed", ["exif date is after the upload time"]],
  );
  const wide = call(
    "POE-EVID-027",
    {
      ...base,
      exifOriginalAt: "2026-08-01T00:00:00Z",
      claimedCreatedAt: "2026-10-05T00:00:00Z",
      windowStart: "2026-09-01",
      windowEnd: "2026-12-01",
      submittedAt: "2026-07-01",
    },
    trn,
  );
  assert.equal(wide.flags.length, 3);
  assert.equal(wide.confidence, "low");
  assert.deepEqual(
    [call("POE-EVID-027", base, trn).resolved, call("POE-EVID-027", base, trn).basis],
    [null, "none"],
  );
  assert.equal(
    call("POE-EVID-027", { ...base, fileModifiedAt: "2026-10-09T00:00:00Z" }, trn).confidence,
    "low",
  );
  assert.match(
    call("POE-EVID-027", { ...base, claimedCreatedAt: "nonsense" }, trn).flags[0],
    /not a valid date/,
  );
});

test("POE-EVID-033: evidence must cite the instruction version in force; unmet conditions need an approved explanation", () => {
  const instructions = [{ versionId: "v1", publishedAt: "2026-09-01", sha256: H("a") }];
  const base = {
    evidence: {
      id: "E",
      collectedAt: "2026-09-15",
      instructionVersionId: "v1",
      instructionSha256: H("a"),
    },
    instructions,
    requiredConditions: ["Direct supervision", "Live panel"],
    recordedConditions: ["direct supervision", "live panel"],
    deviations: [] as any[],
  };
  assert.deepEqual(call("POE-EVID-033", base, trn), {
    consistent: true,
    problems: [],
    unmetConditions: [],
    unapprovedDeviations: [],
  });
  const unmet = call("POE-EVID-033", { ...base, recordedConditions: ["direct supervision"] }, trn);
  assert.match(unmet.problems[0], /not met and not explained: Live panel/);
  const weak = call(
    "POE-EVID-033",
    {
      ...base,
      recordedConditions: [],
      deviations: [
        { condition: "live panel", reason: "short" },
        {
          condition: "direct supervision",
          reason: "Supervisor was absent due to illness",
          approvedBy: "C1",
        },
      ],
    },
    trn,
  );
  assert.deepEqual(weak.unapprovedDeviations, ["Live panel"]);
  assert.match(
    call(
      "POE-EVID-033",
      { ...base, evidence: { ...base.evidence, collectedAt: "2026-08-01" } },
      trn,
    ).problems[0],
    /predates/,
  );
  assert.match(
    call(
      "POE-EVID-033",
      { ...base, evidence: { ...base.evidence, instructionSha256: H("b") } },
      trn,
    ).problems[0],
    /hash differs/,
  );
  assert.match(
    call("POE-EVID-033", { ...base, evidence: { id: "E", collectedAt: "2026-09-15" } }, trn)
      .problems[0],
    /no instruction version/,
  );
  assert.match(
    call(
      "POE-EVID-033",
      { ...base, evidence: { ...base.evidence, instructionVersionId: "v9" } },
      trn,
    ).problems[0],
    /unknown/,
  );
});

test("POE-QUAL-012: custody chain must be continuous, ordered and hash-stable", () => {
  const st = (
    step: number,
    from: string,
    to: string,
    at: string,
    action: string,
    sha = H("a"),
  ) => ({ step, from, to, at, action, sha256: sha });
  const chain = [
    st(1, "learner", "learner", "2026-09-01T08:00:00Z", "created"),
    st(2, "learner", "trainer", "2026-09-02T08:00:00Z", "transferred"),
    st(3, "trainer", "portfolio", "2026-09-03T08:00:00Z", "uploaded"),
  ];
  const ok = call("POE-QUAL-012", { evidenceId: "E", chain, expectedSha256: H("a") }, asr);
  assert.deepEqual(
    [ok.intact, ok.origin, ok.currentHolder, ok.handlers],
    [true, "learner", "portfolio", ["learner", "trainer", "portfolio"]],
  );
  const bad = call(
    "POE-QUAL-012",
    {
      evidenceId: "E",
      chain: [
        chain[0],
        st(2, "supervisor", "trainer", "2026-08-01T00:00:00Z", "transferred", H("b")),
        chain[2],
      ],
      expectedSha256: H("z"),
    },
    asr,
  );
  assert.equal(bad.intact, false);
  assert.deepEqual(bad.hashChanges, [2, 3]);
  assert.ok(
    bad.problems.some((p: string) => /handed over by 'supervisor'/.test(p)) &&
      bad.problems.some((p: string) => /dated before step 1/.test(p)) &&
      bad.problems.some((p: string) => /does not match the file now stored/.test(p)),
  );
  assert.equal(
    call(
      "POE-QUAL-012",
      {
        evidenceId: "E",
        chain: [chain[0], st(2, "learner", "learner", "2026-09-02T00:00:00Z", "copied", H("b"))],
      },
      asr,
    ).intact,
    true,
  );
  assert.deepEqual(call("POE-QUAL-012", { evidenceId: "E", chain: [] }, asr).problems, [
    "no provenance recorded",
  ]);
  assert.match(
    call(
      "POE-QUAL-012",
      { evidenceId: "E", chain: [st(1, "a", "b", "2026-09-01T00:00:00Z", "transferred")] },
      asr,
    ).problems[0],
    /first step must record/,
  );
});

test("POE-QUAL-025: quality history is append-only and hash-linked; tampering blocks further appends", () => {
  const d = (status: string, o: any = {}) => ({
    evidenceId: "E1",
    status,
    checkedBy: "A1",
    basis: "Checked against the mapped criteria",
    ...o,
  });
  const r1 = call("POE-QUAL-025", { history: [], next: d("passed_with_warnings") }, asr);
  assert.deepEqual([r1.entries, r1.current, r1.appended.seq], [1, "passed_with_warnings", 1]);
  const r2 = call("POE-QUAL-025", { history: [r1.appended], next: d("failed") }, asr);
  assert.deepEqual([r2.entries, r2.flips, r2.appended.prevHash], [2, 1, r1.appended.hash]);
  assert.equal(call("POE-QUAL-025", { history: [r1.appended, r2.appended] }, asr).chainValid, true);
  const forged = { ...r1.appended, payload: d("passed") };
  const t = call("POE-QUAL-025", { history: [forged, r2.appended] }, asr);
  assert.deepEqual([t.chainValid, t.brokenAt], [false, 1]);
  throws(
    () => call("POE-QUAL-025", { history: [forged], next: d("failed") }, asr),
    /history is corrupt/,
  );
  throws(
    () => call("POE-QUAL-025", { history: [], next: d("passed", { checkedBy: "someone" }) }, asr),
    /recorded by the person/,
  );
  throws(
    () =>
      call("POE-QUAL-025", { history: [], next: d("overridden", { overrideReason: "ok" }) }, asr),
    /override needs a reason/,
  );
  throws(
    () =>
      call(
        "POE-QUAL-025",
        { history: [r1.appended], next: d("passed", { evidenceId: "E2" }) },
        asr,
      ),
    /different evidence item/,
  );
  assert.equal(call("POE-QUAL-025", { history: [] }, asr).current, "unchecked");
});

test("POE-QUAL-029: signed source payloads verify by HMAC; no key means unverifiable, replays and stale times fail", () => {
  const key = "source-shared-key-0001";
  const issuedAt = "2026-10-22T08:58:00Z";
  const nonce = "n-1";
  const payload = '{"grade":"B"}';
  const sig = hmacHex(key, `EXT|${issuedAt}|${nonce}|${payload}`);
  const signed = { sourceId: "EXT", payload, issuedAt, nonce, signature: sig };
  const ok = call("POE-QUAL-029", { signed, keys: { EXT: key }, seenNonces: [] }, ver);
  assert.deepEqual([ok.status, ok.nonceToRecord], ["verified", "n-1"]);
  assert.deepEqual(
    call("POE-QUAL-029", { signed, keys: {}, seenNonces: [] }, ver).status,
    "unverifiable",
  );
  assert.match(
    call(
      "POE-QUAL-029",
      { signed: { ...signed, payload: '{"grade":"A"}' }, keys: { EXT: key }, seenNonces: [] },
      ver,
    ).reasons[0],
    /signature does not match/,
  );
  assert.match(
    call("POE-QUAL-029", { signed, keys: { EXT: key }, seenNonces: ["n-1"] }, ver).reasons[0],
    /replay/,
  );
  const stale = {
    ...signed,
    issuedAt: "2026-10-22T06:00:00Z",
    signature: hmacHex(key, `EXT|2026-10-22T06:00:00Z|n-1|${payload}`),
  };
  assert.match(
    call("POE-QUAL-029", { signed: stale, keys: { EXT: key }, seenNonces: [] }, ver).reasons[0],
    /limit is 10/,
  );
  throws(
    () => call("POE-QUAL-029", { signed, keys: { EXT: "short" }, seenNonces: [] }, ver),
    /too short/,
  );
});

test("POE-FOL-015: appendices are labelled consecutively, cited from the folio, and size-limited", () => {
  const a = (label: string, o: any = {}) => ({
    id: "x" + label,
    label,
    title: "Supporting " + label,
    sizeBytes: 1000,
    kind: "supplementary",
    ...o,
  });
  const ok = call(
    "POE-FOL-015",
    { appendices: [a("A"), a("B")], referencedLabels: ["A", "B", "A"] },
    stu,
  );
  assert.deepEqual([ok.valid, ok.nextLabel, ok.totalBytes], [true, "C", 2000]);
  const bad = call(
    "POE-FOL-015",
    {
      appendices: [a("A"), a("C"), a("c"), a("A", { title: "" })],
      referencedLabels: ["A", "D"],
      maxTotalBytes: 3000,
    },
    stu,
  );
  assert.deepEqual([bad.valid, bad.orphaned, bad.unresolvedReferences], [false, ["C", "c"], ["D"]]);
  assert.ok(
    bad.problems.some((p: string) => /not consecutive: expected B/.test(p)) &&
      bad.problems.some((p: string) => /used twice/.test(p)) &&
      bad.problems.some((p: string) => /not a capital letter/.test(p)) &&
      bad.problems.some((p: string) => /limit is 3000/.test(p)),
  );
  assert.equal(
    call(
      "POE-FOL-015",
      {
        appendices: Array.from({ length: 26 }, (_, i) => a(String.fromCharCode(65 + i))),
        referencedLabels: [],
      },
      stu,
    ).nextLabel,
    "AA",
  );
});

test("POE-FOL-018: preview is ordered, hides others' drafts, masks confidential items by role and warns on gaps", () => {
  const it = (ref: string, o: any = {}) => ({
    evidenceId: "e" + ref,
    folioRef: ref,
    title: "Item " + ref,
    status: "accepted",
    kind: "document",
    pages: 2,
    ...o,
  });
  const sections = [
    { id: "s2", title: "Unit 2", order: 2, items: [] },
    {
      id: "s1",
      title: "Unit 1",
      order: 1,
      items: [
        it("F010"),
        it("F002"),
        it("F003", { status: "draft" }),
        it("F004", { confidential: true }),
        it("F002"),
      ],
    },
  ];
  const learner = call(
    "POE-FOL-018",
    { portfolioTitle: "P", sections, viewerRole: "student", viewerIsOwner: true },
    stu,
  );
  assert.deepEqual(
    [learner.counts.hiddenDrafts, learner.counts.masked, learner.counts.items],
    [0, 0, 5],
  );
  const other = call(
    "POE-FOL-018",
    { portfolioTitle: "P", sections, viewerRole: "employer_rep", viewerIsOwner: false },
    actor("X", "employer_rep"),
  );
  assert.deepEqual(
    other.sections[0].items.map((i: any) => i.folioRef),
    ["F002", "F002", "F004", "F010"],
  );
  assert.deepEqual(
    [other.counts, other.sections[0].items[2].title],
    [{ items: 4, hiddenDrafts: 1, masked: 1, emptySections: 1 }, "Confidential item"],
  );
  assert.ok(
    other.warnings.includes("section 'Unit 2' has no evidence") &&
      other.warnings.includes("folio reference F002 appears more than once"),
  );
  assert.equal(
    call(
      "POE-FOL-018",
      { portfolioTitle: "P", sections, viewerRole: "internal_assessor", viewerIsOwner: false },
      asr,
    ).counts.masked,
    0,
  );
  assert.equal(other.estimatedPages, 8);
});
