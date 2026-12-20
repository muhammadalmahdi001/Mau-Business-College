import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
const asr = actor("A1", "internal_assessor");
const co = actor("C1", "programme_coordinator");
const stu = actor("L1", "student");
const ver = actor("V1", "internal_verifier");
const qa = actor("Q1", "qa_officer");

test("POE-ASSR-003: workload relief moves only unstarted work to qualified, conflict-free assessors with room", () => {
  const assessors = [
    { id: "A", capacity: 2, qualificationIds: ["Q"] },
    { id: "B", capacity: 5, qualificationIds: ["Q"] },
    { id: "C", capacity: 5, qualificationIds: ["X"] },
  ];
  const it = (portfolioId: string, started = false) => ({
    portfolioId,
    learnerId: "L" + portfolioId,
    assessorId: "A",
    qualificationId: "Q",
    started,
  });
  const items = [it("p1"), it("p2", true), it("p3")];
  const r = call("POE-ASSR-003", { assessors, items }, co);
  assert.deepEqual(r.moves, [{ portfolioId: "p1", from: "A", to: "B" }]);
  assert.deepEqual(
    r.loads.map((l: any) => [l.assessorId, l.open, l.status]),
    [
      ["A", 2, "balanced"],
      ["B", 1, "spare_capacity"],
      ["C", 0, "spare_capacity"],
    ],
  );
  assert.deepEqual(r.stillOverloaded, []);
  const stuck = call(
    "POE-ASSR-003",
    { assessors, items: [it("p1", true), it("p2", true), it("p3", true)] },
    co,
  );
  assert.deepEqual([stuck.moves, stuck.stillOverloaded], [[], ["A"]]);
  const conflict = call(
    "POE-ASSR-003",
    {
      assessors: [assessors[0], { ...assessors[1], conflictLearnerIds: ["Lp1"] }, assessors[2]],
      items,
    },
    co,
  );
  assert.deepEqual(conflict.moves, [{ portfolioId: "p3", from: "A", to: "B" }]);
});

test("POE-ASSR-005: evidence-by-evidence review needs reasons for return/reject and reports the worst stage", () => {
  const ids = ["e1", "e2", "e3"];
  const r = call(
    "POE-ASSR-005",
    {
      evidenceIds: ids,
      decisions: [
        { evidenceId: "e1", decision: "accept" },
        { evidenceId: "e2", decision: "return", reason: "Photo is blurry, retake it" },
      ],
    },
    asr,
  );
  assert.deepEqual(
    [r.complete, r.outstanding, r.counts, r.stage],
    [false, ["e3"], { accept: 1, return: 1, reject: 0 }, "in_progress"],
  );
  const rej = call(
    "POE-ASSR-005",
    {
      evidenceIds: ids,
      decisions: [
        { evidenceId: "e1", decision: "accept" },
        { evidenceId: "e2", decision: "accept" },
        { evidenceId: "e3", decision: "reject", reason: "bad" },
      ],
    },
    asr,
  );
  assert.deepEqual([rej.stage, rej.complete, rej.problems.length], ["has_rejections", false, 1]);
  assert.deepEqual(
    call(
      "POE-ASSR-005",
      { evidenceIds: ["e1"], decisions: [{ evidenceId: "e1", decision: "accept" }] },
      asr,
    ),
    {
      complete: true,
      outstanding: [],
      counts: { accept: 1, return: 0, reject: 0 },
      problems: [],
      stage: "all_accepted",
    },
  );
  assert.equal(
    call(
      "POE-ASSR-005",
      {
        evidenceIds: ["e1"],
        decisions: [
          { evidenceId: "e1", decision: "return", reason: "Please add the missing label" },
        ],
      },
      asr,
    ).stage,
    "has_returns",
  );
  assert.equal(
    call(
      "POE-ASSR-005",
      {
        evidenceIds: ["e1"],
        decisions: [
          { evidenceId: "e1", decision: "accept" },
          { evidenceId: "e1", decision: "accept" },
          { evidenceId: "zz", decision: "accept" },
        ],
      },
      asr,
    ).problems.length,
    2,
  );
});

test("POE-ASSR-007: criterion judgements need accepted evidence for met and a rationale otherwise", () => {
  const criteria = [
    { id: "c1", required: true },
    { id: "c2", required: true },
    { id: "c3", required: false },
  ];
  const evidenceStatus = { e1: "accepted", e2: "submitted" };
  const r = call(
    "POE-ASSR-007",
    {
      criteria,
      judgements: [
        { criterionId: "c1", judgement: "met", evidenceIds: ["e1"] },
        { criterionId: "c2", judgement: "met", evidenceIds: ["e2"] },
      ],
      evidenceStatus,
    },
    asr,
  );
  assert.deepEqual(
    [r.unitRecommendation, r.met, r.problems.length, r.unjudged],
    ["incomplete", 2, 1, []],
  );
  assert.equal(
    call(
      "POE-ASSR-007",
      {
        criteria,
        judgements: [
          { criterionId: "c1", judgement: "met", evidenceIds: ["e1"] },
          { criterionId: "c2", judgement: "met", evidenceIds: ["e1"] },
        ],
        evidenceStatus,
      },
      asr,
    ).unitRecommendation,
    "all_criteria_met",
  );
  const nm = call(
    "POE-ASSR-007",
    {
      criteria,
      judgements: [
        { criterionId: "c1", judgement: "met", evidenceIds: ["e1"] },
        {
          criterionId: "c2",
          judgement: "not_met",
          evidenceIds: [],
          rationale: "Did not isolate supply before work",
        },
      ],
      evidenceStatus,
    },
    asr,
  );
  assert.deepEqual(
    [nm.unitRecommendation, nm.notMet, nm.problems],
    ["not_all_criteria_met", 1, []],
  );
  assert.deepEqual(
    call(
      "POE-ASSR-007",
      {
        criteria,
        judgements: [{ criterionId: "c1", judgement: "met", evidenceIds: ["e1", "zz"] }],
        evidenceStatus,
      },
      asr,
    ).unjudged,
    ["c2"],
  );
  assert.match(
    call(
      "POE-ASSR-007",
      {
        criteria,
        judgements: [
          {
            criterionId: "c1",
            judgement: "insufficient_evidence",
            evidenceIds: [],
            rationale: "short",
          },
          { criterionId: "q", judgement: "met", evidenceIds: [] },
        ],
        evidenceStatus,
      },
      asr,
    ).problems.join("|"),
    /explain the 'insufficient evidence' judgement.*not a criterion|not a criterion.*explain/,
  );
});

test("POE-ASSR-008: review checklist applies by evidence kind; no/n-a need notes and critical items cannot be n/a", () => {
  const template = [
    { id: "t1", label: "Authentic" },
    { id: "t2", label: "Photo clear", appliesToKinds: ["photo"] },
    { id: "t3", label: "Safe practice", critical: true },
  ];
  const r = call(
    "POE-ASSR-008",
    {
      template,
      evidenceKind: "document",
      answers: [
        { itemId: "t1", answer: "yes" },
        { itemId: "t3", answer: "na", note: "Not relevant here" },
        { itemId: "t2", answer: "yes" },
        { itemId: "t9", answer: "yes" },
      ],
    },
    asr,
  );
  assert.deepEqual([r.applicable, r.problems.length, r.complete], [["t1", "t3"], 3, false]);
  const gaps = call(
    "POE-ASSR-008",
    { template, evidenceKind: "document", answers: [{ itemId: "t1", answer: "no" }] },
    asr,
  );
  assert.deepEqual(
    [gaps.failing, gaps.outstanding, gaps.problems.length, gaps.criticalFailing],
    [["t1"], ["t3"], 1, []],
  );
  const crit = call(
    "POE-ASSR-008",
    {
      template,
      evidenceKind: "photo",
      answers: [
        { itemId: "t1", answer: "yes" },
        { itemId: "t2", answer: "yes" },
        { itemId: "t3", answer: "no", note: "No guard fitted" },
      ],
    },
    asr,
  );
  assert.deepEqual(
    [crit.criticalFailing, crit.complete, crit.applicable.length],
    [["t3"], true, 3],
  );
});

test("POE-ASSR-010: returns need coded reasons and give a working-day deadline that skips weekends and holidays", () => {
  const base = {
    evidence: { id: "E", status: "submitted", version: 2 },
    reasonCodes: ["BLURRY"],
    allowedReasonCodes: ["BLURRY", "INCOMPLETE"],
    instruction: "Retake the photo with the labels in view",
    returnedOn: "2026-10-08",
    correctionWorkingDays: 3,
    returnsSoFar: 0,
    maxReturns: 3,
  };
  const r = call("POE-ASSR-010", base, asr);
  assert.deepEqual(
    [r.allowed, r.dueOn, r.record.returnNo, r.escalateToCoordinator],
    [true, "2026-10-13", 1, false],
  );
  assert.equal(
    call("POE-ASSR-010", { ...base, holidays: ["2026-10-12"] }, asr).dueOn,
    "2026-10-14",
  );
  const bad = call(
    "POE-ASSR-010",
    {
      ...base,
      evidence: { ...base.evidence, status: "accepted" },
      reasonCodes: ["NOPE"],
      instruction: "fix",
      returnsSoFar: 3,
    },
    asr,
  );
  assert.deepEqual(
    [bad.allowed, bad.problems.length, bad.escalateToCoordinator, bad.dueOn, bad.record],
    [false, 4, true, null, null],
  );
  assert.match(
    call("POE-ASSR-010", { ...base, reasonCodes: [] }, asr).problems[0],
    /at least one reason code/,
  );
  throws(() => call("POE-ASSR-010", { ...base, correctionWorkingDays: 0 }, asr), /1 to 30/);
});

test("POE-ASSR-011: rejection needs a controlled reason, explanation, appeal notice, and a second reviewer for critical evidence", () => {
  const base = {
    evidence: { id: "E", status: "submitted", criticalToUnit: false, learnerId: "L1" },
    reasonCode: "NOT_LEARNERS_WORK",
    allowedReasonCodes: ["NOT_LEARNERS_WORK", "IRRELEVANT"],
    explanation: "The document metadata shows a different author and date.",
    appealRightsNoticeGiven: true,
  };
  const r = call("POE-ASSR-011", base, asr);
  assert.deepEqual(
    [
      r.accepted,
      r.record.rejectedBy,
      r.record.secondReviewer,
      r.record.at,
      r.record.learnerMayAppeal,
    ],
    [true, "A1", null, "2026-10-22T09:00:00.000Z", true],
  );
  assert.match(
    call("POE-ASSR-011", { ...base, evidence: { ...base.evidence, criticalToUnit: true } }, asr)
      .problems[0],
    /needs a second reviewer/,
  );
  assert.match(
    call(
      "POE-ASSR-011",
      { ...base, evidence: { ...base.evidence, criticalToUnit: true }, secondReviewerId: "A1" },
      asr,
    ).problems[0],
    /different person/,
  );
  assert.equal(
    call(
      "POE-ASSR-011",
      { ...base, evidence: { ...base.evidence, criticalToUnit: true }, secondReviewerId: "V1" },
      asr,
    ).accepted,
    true,
  );
  const bad = call(
    "POE-ASSR-011",
    {
      ...base,
      evidence: { ...base.evidence, status: "accepted" },
      reasonCode: "x",
      explanation: "no",
      appealRightsNoticeGiven: false,
    },
    asr,
  );
  assert.deepEqual([bad.accepted, bad.problems.length, bad.record], [false, 4, null]);
  throws(
    () => call("POE-ASSR-011", { ...base, evidence: { ...base.evidence, learnerId: "A1" } }, asr),
    /their own evidence/,
  );
});

test("POE-ASSR-014: only the learner answers, only the asker closes, overdue open requests are flagged", () => {
  const req = {
    id: "CR1",
    evidenceId: "E",
    learnerId: "L1",
    askedBy: "A1",
    question: "Which tool did you use?",
    askedAt: "2026-10-20T08:00:00Z",
    dueAt: "2026-10-25T00:00:00Z",
    status: "open",
  };
  const open = call("POE-ASSR-014", { request: req, action: "check" }, asr);
  assert.deepEqual([open.overdue, open.hoursToDue, open.request.status], [false, 63, "open"]);
  const ans = call(
    "POE-ASSR-014",
    { request: req, action: "answer", text: "A torque wrench" },
    stu,
  );
  assert.deepEqual(
    [ans.request.status, ans.request.answer, ans.hoursToDue],
    ["answered", "A torque wrench", null],
  );
  assert.equal(
    call("POE-ASSR-014", { request: ans.request, action: "close" }, asr).request.status,
    "closed",
  );
  throws(
    () =>
      call(
        "POE-ASSR-014",
        { request: req, action: "answer", text: "hello there" },
        actor("L2", "student"),
      ),
    /only the learner/,
  );
  throws(
    () => call("POE-ASSR-014", { request: req, action: "close" }, asr),
    /only after it has been answered/,
  );
  throws(
    () =>
      call(
        "POE-ASSR-014",
        { request: ans.request, action: "close" },
        actor("A2", "internal_assessor"),
      ),
    /only the assessor who asked/,
  );
  throws(
    () => call("POE-ASSR-014", { request: ans.request, action: "answer", text: "again" }, stu),
    /can only be answered while open/,
  );
  const late = call(
    "POE-ASSR-014",
    { request: { ...req, dueAt: "2026-10-20T00:00:00Z" }, action: "check" },
    asr,
  );
  assert.deepEqual([late.overdue, late.hoursToDue], [true, -57]);
});

test("POE-ASSR-015: annotations must anchor inside the evidence (page, region or time range)", () => {
  const doc = { id: "E", kind: "document", status: "submitted", pageCount: 5 };
  const r = call(
    "POE-ASSR-015",
    {
      evidence: doc,
      text: "Label missing here",
      visibility: "learner_visible",
      anchor: { page: 3 },
      previousVersion: 2,
    },
    asr,
  );
  assert.deepEqual([r.record.version, r.record.authorId, r.record.anchor], [3, "A1", { page: 3 }]);
  throws(
    () =>
      call(
        "POE-ASSR-015",
        { evidence: doc, text: "x y z", visibility: "internal", anchor: { page: 9 } },
        asr,
      ),
    /beyond the 5-page/,
  );
  throws(
    () =>
      call(
        "POE-ASSR-015",
        { evidence: doc, text: "x y z", visibility: "internal", anchor: {} },
        asr,
      ),
    /page number/,
  );
  const img = { id: "E", kind: "image", status: "accepted" };
  assert.equal(
    call(
      "POE-ASSR-015",
      {
        evidence: img,
        text: "Check this",
        visibility: "internal",
        anchor: { region: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } },
      },
      asr,
    ).record.version,
    1,
  );
  throws(
    () =>
      call(
        "POE-ASSR-015",
        {
          evidence: img,
          text: "Check this",
          visibility: "internal",
          anchor: { region: { x: 0.8, y: 0.1, w: 0.5, h: 0.5 } },
        },
        asr,
      ),
    /inside the image/,
  );
  const vid = { id: "E", kind: "video", status: "submitted", durationSec: 60 };
  throws(
    () =>
      call(
        "POE-ASSR-015",
        {
          evidence: vid,
          text: "Check this",
          visibility: "internal",
          anchor: { startSec: 10, endSec: 5 },
        },
        asr,
      ),
    /after the start/,
  );
  throws(
    () =>
      call(
        "POE-ASSR-015",
        {
          evidence: vid,
          text: "Check this",
          visibility: "internal",
          anchor: { startSec: 10, endSec: 70 },
        },
        asr,
      ),
    /beyond the 60-second/,
  );
  throws(
    () =>
      call(
        "POE-ASSR-015",
        {
          evidence: { ...doc, status: "withdrawn" },
          text: "abc",
          visibility: "internal",
          anchor: { page: 1 },
        },
        asr,
      ),
    /cannot be annotated/,
  );
  throws(
    () =>
      call(
        "POE-ASSR-015",
        { evidence: doc, text: "ab", visibility: "internal", anchor: { page: 1 } },
        asr,
      ),
    /3 to 2000/,
  );
});

test("POE-ASSR-016: feedback must be substantive, criterion-linked, actionable when not yet competent and respectful", () => {
  const text =
    "Your wiring layout follows the drawing and the labelling is clear. Next time test every circuit before closing the panel and record the readings on the test sheet.";
  const ok = call(
    "POE-ASSR-016",
    { text, kind: "formative", criterionRefs: ["1.1"], nextSteps: [] },
    asr,
  );
  assert.deepEqual(
    [ok.acceptable, ok.status, ok.wordCount, ok.wordsPerSentence],
    [true, "provisional", 28, 14],
  );
  assert.equal(
    call("POE-ASSR-016", { text, kind: "summative", criterionRefs: ["1.1"], nextSteps: [] }, asr)
      .status,
    "final",
  );
  const bad = call(
    "POE-ASSR-016",
    {
      text: "Lazy work.",
      kind: "summative",
      criterionRefs: [],
      nextSteps: [],
      outcomeIsCompetent: false,
    },
    asr,
  );
  assert.equal(bad.problems.length, 4);
  assert.equal(
    call(
      "POE-ASSR-016",
      {
        text: text + " Internal only note.",
        kind: "formative",
        criterionRefs: ["1.1"],
        nextSteps: [],
      },
      asr,
    ).problems.length,
    1,
  );
  assert.equal(
    call(
      "POE-ASSR-016",
      {
        text,
        kind: "summative",
        criterionRefs: ["1.1"],
        nextSteps: ["Re-test circuit 3 and submit the readings"],
        outcomeIsCompetent: false,
      },
      asr,
    ).acceptable,
    true,
  );
});

test("POE-ASSR-021: a not-yet-competent outcome must name gaps, give feedback and a dated, available reassessment", () => {
  const base = {
    outcome: "NYC",
    notYetValues: ["NYC"],
    gaps: [{ criterionId: "c1", description: "Did not label the circuit" }],
    feedback: "Your installation works but the circuit was not labelled.",
    reassessment: {
      plan: "Relabel and demonstrate again in the workshop",
      earliestOn: "2026-11-01",
      attemptNo: 1,
      maxAttempts: 3,
    },
    asOf: "2026-10-22",
  };
  assert.deepEqual(call("POE-ASSR-021", base, asr), {
    valid: true,
    problems: [],
    attemptsRemaining: 2,
    reassessmentOpensOn: "2026-11-01",
  });
  const bad = call(
    "POE-ASSR-021",
    {
      ...base,
      outcome: "C",
      gaps: [],
      feedback: "short",
      reassessment: { plan: "later", earliestOn: "2026-10-01", attemptNo: 3, maxAttempts: 3 },
    },
    asr,
  );
  assert.deepEqual(
    [bad.valid, bad.problems.length, bad.attemptsRemaining, bad.reassessmentOpensOn],
    [false, 6, 0, null],
  );
  assert.match(
    call("POE-ASSR-021", { ...base, gaps: [{ criterionId: "c1", description: "x" }] }, asr)
      .problems[0],
    /c1: describe the gap/,
  );
});

test("POE-ASSR-025: decision history is hash-chained; revisions must change the outcome and explain why", () => {
  const d = (o: any = {}) => ({
    portfolioId: "P",
    criterionId: "c1",
    outcome: "not_yet",
    decidedBy: "A1",
    rationale: "Evidence lacks labelling",
    kind: "initial",
    ...o,
  });
  const r1 = call("POE-ASSR-025", { history: [], next: d() }, asr);
  assert.deepEqual([r1.current.outcome, r1.revisions, r1.timeline.length], ["not_yet", 0, 1]);
  const rev = d({
    outcome: "competent",
    kind: "revision",
    reason: "Re-submitted photo shows the labels",
    decidedBy: "V1",
  });
  const r2 = call("POE-ASSR-025", { history: [r1.appended], next: rev }, ver);
  assert.deepEqual(
    [r2.current.outcome, r2.revisions, r2.changedBySamePerson, r2.appended.prevHash],
    ["competent", 1, false, r1.appended.hash],
  );
  assert.equal(
    call("POE-ASSR-025", { history: [r1.appended], next: { ...rev, decidedBy: "A1" } }, asr)
      .changedBySamePerson,
    true,
  );
  throws(
    () => call("POE-ASSR-025", { history: [], next: rev }, ver),
    /must be the initial decision/,
  );
  throws(
    () =>
      call("POE-ASSR-025", { history: [r1.appended], next: { ...rev, outcome: "not_yet" } }, ver),
    /must change the outcome/,
  );
  throws(
    () =>
      call("POE-ASSR-025", { history: [r1.appended], next: { ...rev, reason: "because" } }, ver),
    /20 characters/,
  );
  throws(
    () =>
      call("POE-ASSR-025", { history: [r1.appended], next: { ...rev, criterionId: "c2" } }, ver),
    /different criterion/,
  );
  throws(
    () =>
      call(
        "POE-ASSR-025",
        { history: [r1.appended], next: d({ kind: "initial", outcome: "x" }) },
        asr,
      ),
    /must be revisions/,
  );
  const forged = { ...r1.appended, payload: d({ outcome: "competent" }) };
  assert.equal(call("POE-ASSR-025", { history: [forged] }, asr).chainValid, false);
  throws(() => call("POE-ASSR-025", { history: [forged], next: rev }, ver), /history is corrupt/);
});

test("POE-ASSR-026: conflict declarations must be signed, current and complete; declared relationships force recusal", () => {
  const dec = (o: any = {}) => ({
    assessorId: "A1",
    declaredOn: "2026-09-01",
    validUntil: "2027-09-01",
    signed: true,
    relationships: [
      { learnerId: "L1", kind: "none" },
      { learnerId: "L2", kind: "family", detail: "Cousin of the learner" },
    ],
    ...o,
  });
  const r = call(
    "POE-ASSR-026",
    { declaration: dec(), assignedLearnerIds: ["L1", "L2", "L3"], asOf: "2026-10-22" },
    asr,
  );
  assert.deepEqual([r.valid, r.undeclared, r.mustRecuse], [false, ["L3"], ["L2"]]);
  const ok = call(
    "POE-ASSR-026",
    {
      declaration: dec({
        relationships: [...dec().relationships, { learnerId: "L3", kind: "none" }],
      }),
      assignedLearnerIds: ["L1", "L2", "L3"],
      asOf: "2026-10-22",
    },
    asr,
  );
  assert.deepEqual([ok.valid, ok.mustRecuse], [true, ["L2"]]);
  const bad = call(
    "POE-ASSR-026",
    {
      declaration: dec({
        validUntil: "2026-10-01",
        signed: false,
        relationships: [
          { learnerId: "L2", kind: "friend", detail: "x" },
          { learnerId: "L2", kind: "none" },
        ],
      }),
      assignedLearnerIds: ["L2"],
      asOf: "2026-10-22",
    },
    asr,
  );
  assert.deepEqual([bad.expired, bad.problems.length], [true, 4]);
});

test("POE-ASSR-027: replacement must be active, qualified, conflict-free with capacity; prior decisions by the conflicted assessor need re-review", () => {
  const c = (id: string, o: any = {}) => ({
    id,
    qualificationIds: ["Q"],
    open: 2,
    capacity: 5,
    conflictLearnerIds: [],
    active: true,
    ...o,
  });
  const candidates = [
    c("A1"),
    c("B", { active: false }),
    c("C", { qualificationIds: ["X"] }),
    c("D", { conflictLearnerIds: ["L1"] }),
    c("E", { open: 5 }),
    c("F"),
    c("G", { open: 1 }),
  ];
  const r = call(
    "POE-ASSR-027",
    {
      portfolio: { id: "P", learnerId: "L1", qualificationId: "Q" },
      conflictedAssessorIds: ["A1"],
      candidates,
      decisionsAlreadyMadeBy: ["A1"],
    },
    co,
  );
  assert.deepEqual(
    [
      r.replacementId,
      r.ranked,
      r.rejected.map((x: any) => x.why),
      r.decisionsNeedIndependentReview,
      r.notes.length,
    ],
    [
      "G",
      [
        { id: "G", open: 1 },
        { id: "F", open: 2 },
      ],
      [
        "is the conflicted assessor",
        "not active",
        "not qualified for this qualification",
        "has a declared conflict with this learner",
        "at capacity",
      ],
      true,
      1,
    ],
  );
  const none = call(
    "POE-ASSR-027",
    {
      portfolio: { id: "P", learnerId: "L1", qualificationId: "Q" },
      conflictedAssessorIds: ["A1"],
      candidates: [c("E", { open: 5 })],
    },
    co,
  );
  assert.deepEqual(
    [none.replacementId, none.decisionsNeedIndependentReview, none.notes.length],
    [null, false, 1],
  );
  throws(
    () =>
      call(
        "POE-ASSR-027",
        {
          portfolio: { id: "P", learnerId: "L1", qualificationId: "Q" },
          conflictedAssessorIds: [],
          candidates,
        },
        co,
      ),
    /conflicted assessor/,
  );
});

test("POE-VER-002: verifier must be active, in scope, currently qualified and independent of the assessor employer", () => {
  const v = (o: any = {}) => ({
    id: "V1",
    active: true,
    qualifications: [
      { code: "IV-CERT", level: 6, issuedOn: "2024-01-01", expiresOn: "2026-12-01" },
    ],
    qualificationIdsInScope: ["Q1"],
    employerIds: ["E1"],
    ...o,
  });
  const req = { qualificationId: "Q1", minLevel: 6, requiredCodes: ["IV-CERT"] };
  assert.deepEqual(
    call(
      "POE-VER-002",
      { verifier: v(), requirement: req, assessorEmployerIds: ["E2"], asOf: "2026-10-22" },
      qa,
    ),
    { eligible: true, reasons: [], expiringWithinDays: [{ code: "IV-CERT", days: 40 }] },
  );
  const bad = call(
    "POE-VER-002",
    {
      verifier: v({ active: false, qualificationIdsInScope: [] }),
      requirement: { ...req, minLevel: 7 },
      assessorEmployerIds: ["E1"],
      asOf: "2026-10-22",
    },
    qa,
  );
  assert.equal(bad.reasons.length, 4);
  const lapsed = call(
    "POE-VER-002",
    {
      verifier: v({
        qualifications: [
          { code: "IV-CERT", level: 6, issuedOn: "2020-01-01", expiresOn: "2026-01-01" },
        ],
      }),
      requirement: req,
      asOf: "2026-10-22",
    },
    qa,
  );
  assert.deepEqual(lapsed.reasons, [
    "no current 'IV-CERT' qualification",
    "no current qualification at level 6 or above",
  ]);
  throws(
    () => call("POE-VER-002", { verifier: v(), requirement: req, asOf: "x" }, qa),
    /valid date/,
  );
});

test("POE-VER-005: sample selection is reproducible, risk-first, and respects minimums and new-assessor rates", () => {
  const p = (id: string, assessorId: string, risk: string, prev = false) => ({
    id,
    assessorId,
    risk,
    previouslySampledThisCycle: prev,
  });
  const portfolios = [
    ...Array.from({ length: 10 }, (_, i) =>
      p("p" + String(i + 1).padStart(2, "0"), "A", i === 2 ? "high" : "low"),
    ),
    ...["n1", "n2", "n3", "n4"].map((id) => p(id, "N", "low")),
  ];
  const input = {
    portfolios,
    standardPct: 30,
    newAssessorPct: 50,
    newAssessorIds: ["N"],
    minPerAssessor: 2,
    seed: "cycle-2026-q4",
  };
  const r = call("POE-VER-005", input, ver);
  assert.deepEqual(r.perAssessor, [
    { assessorId: "A", population: 10, target: 3, selected: 3, forcedHighRisk: 1 },
    { assessorId: "N", population: 4, target: 2, selected: 2, forcedHighRisk: 0 },
  ]);
  assert.ok(r.selected.includes("p03"));
  assert.equal(r.selected.length, 5);
  assert.equal(r.algorithm, "risk-first-seeded-shuffle-v1");
  assert.deepEqual(call("POE-VER-005", input, ver).selected, r.selected);
  assert.ok(
    new Set(
      ["aaaa1", "bbbb2", "cccc3", "dddd4", "eeee5"].map((seed) =>
        call("POE-VER-005", { ...input, seed }, ver).selected.join(),
      ),
    ).size > 1,
  );
  const pref = [
    p("p1", "A", "low"),
    p("p2", "A", "low", true),
    p("p3", "A", "low", true),
    p("p4", "A", "medium", true),
    p("p5", "A", "medium"),
  ];
  assert.deepEqual(
    call(
      "POE-VER-005",
      {
        portfolios: pref,
        standardPct: 40,
        newAssessorPct: 100,
        newAssessorIds: [],
        minPerAssessor: 2,
        seed: "abcd",
      },
      ver,
    ).selected,
    ["p1", "p5"],
  );
  assert.equal(
    call("POE-VER-005", { ...input, portfolios: [p("x1", "Z", "low")], minPerAssessor: 3 }, ver)
      .perAssessor[0].target,
    1,
  );
  throws(() => call("POE-VER-005", { ...input, seed: "ab" }, ver), /seed/);
  throws(() => call("POE-VER-005", { ...input, standardPct: 120 }, ver), /between 0 and 100/);
});

test("POE-VER-007: sample coverage across assessors and units with minimal suggested additions", () => {
  const pool = [
    { id: "p1", assessorId: "A", unitCodes: ["U1"] },
    { id: "p2", assessorId: "A", unitCodes: ["U2"] },
    { id: "p3", assessorId: "B", unitCodes: ["U1", "U2"] },
    { id: "p4", assessorId: "C", unitCodes: ["U3"] },
  ];
  const r = call("POE-VER-007", { sample: ["p1"], pool, minPerAssessor: 1, minPerUnit: 1 }, ver);
  assert.deepEqual(
    [r.assessorsBelowMinimum, r.unitsBelowMinimum, r.suggestedAdditions, r.stillUncovered],
    [["B", "C"], ["U2", "U3"], ["p3", "p4"], { assessors: [], units: [] }],
  );
  assert.deepEqual(r.perAssessor, { A: 1, B: 1, C: 1 });
  const thin = call(
    "POE-VER-007",
    { sample: [], pool: [pool[0]], minPerAssessor: 2, minPerUnit: 1 },
    ver,
  );
  assert.deepEqual([thin.suggestedAdditions, thin.stillUncovered.assessors], [["p1"], ["A"]]);
  assert.deepEqual(
    call(
      "POE-VER-007",
      { sample: ["p1", "p2", "p3", "p4"], pool, minPerAssessor: 1, minPerUnit: 1 },
      ver,
    ).suggestedAdditions,
    [],
  );
});

test("POE-VER-013: corrective actions need active role-holding owners, SLA-bound dates, valid dependencies and not the verifier as owner", () => {
  const staff = [
    { id: "T1", roles: ["trainer"], active: true },
    { id: "C1", roles: ["programme_coordinator"], active: true },
    { id: "X", roles: ["trainer"], active: false },
    { id: "V1", roles: ["internal_verifier"], active: true },
  ];
  const a = (id: string, o: any = {}) => ({
    id,
    description: "Re-assess the affected criteria",
    ownerId: "T1",
    ownerRole: "trainer",
    dueOn: "2026-10-20",
    ...o,
  });
  const base = {
    finding: { id: "F1", severity: "major", raisedOn: "2026-10-01" },
    staff,
    slaDays: { minor: 60, major: 30, critical: 7 },
  };
  const ok = call(
    "POE-VER-013",
    {
      ...base,
      actions: [
        a("a2", {
          ownerId: "C1",
          ownerRole: "programme_coordinator",
          dueOn: "2026-10-25",
          dependsOn: ["a1"],
        }),
        a("a1"),
      ],
    },
    ver,
  );
  assert.deepEqual([ok.valid, ok.executionOrder, ok.latestDue], [true, ["a1", "a2"], "2026-10-25"]);
  const bad = call(
    "POE-VER-013",
    {
      ...base,
      actions: [
        a("b1", { ownerId: "X" }),
        a("b2", { ownerRole: "qa_officer" }),
        a("b3", { ownerId: "V1", ownerRole: "internal_verifier" }),
        a("b4", { ownerId: "nobody" }),
        a("b5", { dueOn: "2026-12-01", description: "short", dependsOn: ["zz"] }),
      ],
    },
    ver,
  );
  assert.equal(bad.problems.length, 7);
  const loop = call(
    "POE-VER-013",
    { ...base, actions: [a("l1", { dependsOn: ["l2"] }), a("l2", { dependsOn: ["l1"] })] },
    ver,
  );
  assert.deepEqual([loop.valid, loop.executionOrder], [false, []]);
  assert.match(loop.problems[0], /loop/);
  throws(
    () => call("POE-VER-013", { ...base, actions: [] }, ver),
    /at least one corrective action/,
  );
});

test("POE-VER-017: minutes need quorum with required roles, chair and minute-taker present, owned actions and signatures", () => {
  const at = (id: string, role: string, present = true, o: any = {}) => ({
    id,
    role,
    present,
    ...o,
  });
  const meeting = {
    date: "2026-10-20",
    chairId: "Q1",
    minuteTakerId: "V1",
    attendees: [
      at("Q1", "qa_officer"),
      at("V1", "internal_verifier"),
      at("A1", "internal_assessor"),
      at("E1", "external_verifier", false, { apologies: true }),
    ],
    quorum: { minPresent: 3, mustIncludeRoles: ["qa_officer"] },
    items: [
      { ref: "1", discussion: "Reviewed the sample results", outcome: "agreed" },
      {
        ref: "2",
        discussion: "Assessor A1 to resubmit",
        outcome: "action",
        actionOwnerId: "A1",
        actionDueOn: "2026-11-05",
      },
    ],
    signedBy: ["Q1", "V1"],
  };
  assert.deepEqual(call("POE-VER-017", { meeting }, qa), {
    quorumMet: true,
    problems: [],
    present: ["Q1", "V1", "A1"],
    apologies: ["E1"],
    actions: [{ ref: "2", ownerId: "A1", dueOn: "2026-11-05" }],
    fullySigned: true,
  });
  const bad = call(
    "POE-VER-017",
    {
      meeting: {
        ...meeting,
        attendees: [at("V1", "internal_verifier"), at("Q1", "qa_officer", false)],
        items: [{ ref: "1", discussion: "ok", outcome: "action" }],
        signedBy: ["V1"],
      },
    },
    qa,
  );
  assert.equal(bad.quorumMet, false);
  assert.equal(bad.problems.length, 6);
  throws(
    () => call("POE-VER-017", { meeting: { ...meeting, items: [] } }, qa),
    /at least one item/,
  );
});

test("POE-VER-021: verification history must follow a legitimate order and independence; status and age are derived", () => {
  const e = (day: string, kind: string, o: any = {}) => ({
    at: `2026-10-${day}T09:00:00Z`,
    portfolioId: "P",
    verifierId: "V1",
    assessorId: "A1",
    kind,
    ...o,
  });
  const full = call(
    "POE-VER-021",
    {
      events: [
        e("12", "confirmed"),
        e("01", "sampled"),
        e("10", "resolved"),
        e("03", "findings_recorded"),
        e("04", "escalated"),
      ],
      asOf: "2026-10-22",
    },
    ver,
  );
  assert.deepEqual(
    [
      full.status,
      full.violations,
      full.independentThroughout,
      full.daysOpen,
      full.timeline.map((t: any) => t.kind),
    ],
    [
      "confirmed",
      [],
      true,
      null,
      ["sampled", "findings_recorded", "escalated", "resolved", "confirmed"],
    ],
  );
  const open = call(
    "POE-VER-021",
    { events: [e("01", "sampled"), e("03", "findings_recorded")], asOf: "2026-10-22" },
    ver,
  );
  assert.deepEqual([open.status, open.daysOpen], ["in_verification", 20]);
  assert.equal(
    call(
      "POE-VER-021",
      {
        events: [e("01", "sampled"), e("03", "findings_recorded"), e("04", "escalated")],
        asOf: "2026-10-22",
      },
      ver,
    ).status,
    "escalated",
  );
  const skip = call(
    "POE-VER-021",
    { events: [e("01", "confirmed", { verifierId: "A1" })], asOf: "2026-10-22" },
    ver,
  );
  assert.deepEqual([skip.violations.length, skip.independentThroughout], [2, false]);
  assert.deepEqual(
    [
      call("POE-VER-021", { events: [], asOf: "2026-10-22" }, ver).status,
      call(
        "POE-VER-021",
        {
          events: [e("01", "sampled"), e("02", "findings_recorded"), e("03", "amended")],
          asOf: "2026-10-22",
        },
        ver,
      ).status,
    ],
    ["not_sampled", "amended"],
  );
});

test("POE-VER-025: revised decisions need an independent, qualified reviewer acting after the revision", () => {
  const base = {
    original: { decidedBy: "A1", outcome: "not_yet" },
    revision: {
      revisedBy: "A2",
      outcome: "competent",
      revisedAt: "2026-10-10T00:00:00Z",
      reason: "Learner supplied the missing labelled photo",
    },
    review: {
      reviewerId: "R9",
      qualifications: ["IV"],
      reviewedAt: "2026-10-12T00:00:00Z",
      result: "upheld",
      rationale: "Photo clearly shows the labelled circuit",
    },
    requiredQualification: "IV",
  };
  const rev = actor("R9", "internal_verifier");
  assert.deepEqual(call("POE-VER-025", base, rev), {
    valid: true,
    problems: [],
    finalOutcome: "competent",
    independent: true,
  });
  assert.equal(
    call("POE-VER-025", { ...base, review: { ...base.review, result: "overturned" } }, rev)
      .finalOutcome,
    "not_yet",
  );
  const bad = call(
    "POE-VER-025",
    {
      ...base,
      original: { decidedBy: "R9", outcome: "competent" },
      revision: { ...base.revision, revisedBy: "R9", reason: "short" },
      review: {
        ...base.review,
        qualifications: [],
        reviewedAt: "2026-10-01T00:00:00Z",
        rationale: "ok",
      },
    },
    rev,
  );
  assert.deepEqual(
    [bad.valid, bad.independent, bad.finalOutcome, bad.problems.length],
    [false, false, null, 7],
  );
  throws(
    () => call("POE-VER-025", base, actor("R8", "internal_verifier")),
    /recorded by the reviewer/,
  );
});

test("POE-VER-027: sampling results drive follow-up: any overturn or high error rate widens review with a deadline", () => {
  const r = (assessorId: string, outcome: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      portfolioId: `${assessorId}${outcome}${i}`,
      assessorId,
      outcome,
    }));
  const results = [
    ...r("A", "confirmed", 3),
    ...r("A", "amended", 1),
    ...r("B", "confirmed", 2),
    ...r("B", "overturned", 1),
    ...r("C", "confirmed", 2),
  ];
  const out = call(
    "POE-VER-027",
    { results, extendAtErrorPct: 20, fullReviewAtErrorPct: 40, asOf: "2026-10-22" },
    qa,
  );
  assert.deepEqual(
    out.perAssessor.map((a: any) => [a.assessorId, a.errorPct, a.action, a.followUpBy]),
    [
      ["A", 25, "extend_sample", "2026-11-05"],
      ["B", 33.3, "full_review", "2026-10-29"],
      ["C", 0, "none", null],
    ],
  );
  assert.equal(out.overallErrorPct, 22.2);
  assert.equal(
    call(
      "POE-VER-027",
      { results: [], extendAtErrorPct: 20, fullReviewAtErrorPct: 40, asOf: "2026-10-22" },
      qa,
    ).overallErrorPct,
    0,
  );
  throws(
    () =>
      call(
        "POE-VER-027",
        { results, extendAtErrorPct: 50, fullReviewAtErrorPct: 40, asOf: "2026-10-22" },
        qa,
      ),
    /below the full-review/,
  );
});

test("POE-VER-028: escalation rule sets are validated and applied by lowest priority number", () => {
  const rules = [
    { id: "r1", priority: 1, severity: ["critical"], escalateTo: "qa_officer" },
    { id: "r2", priority: 2, types: ["bias"], minAgeDays: 5, escalateTo: "programme_coordinator" },
    { id: "r3", priority: 3, minAgeDays: 14, escalateTo: "institution_admin" },
  ];
  const cases = [
    { id: "c1", severity: "critical", type: "x", ageDays: 0 },
    { id: "c2", severity: "major", type: "bias", ageDays: 6 },
    { id: "c3", severity: "minor", type: "other", ageDays: 20 },
    { id: "c4", severity: "minor", type: "other", ageDays: 1 },
  ];
  const r = call("POE-VER-028", { rules, cases }, qa);
  assert.deepEqual(
    [
      r.ruleProblems,
      r.assignments.map((a: any) => [a.caseId, a.ruleId, a.escalateTo]),
      r.unmatched,
    ],
    [
      [],
      [
        ["c1", "r1", "qa_officer"],
        ["c2", "r2", "programme_coordinator"],
        ["c3", "r3", "institution_admin"],
      ],
      ["c4"],
    ],
  );
  const bad = call(
    "POE-VER-028",
    {
      rules: [
        { id: "a", priority: 1, escalateTo: "qa_officer" },
        { id: "a", priority: 1, severity: ["minor"], escalateTo: "institution_admin" },
        { id: "b", priority: 2, severity: [], escalateTo: "qa_officer" },
        { id: "c", priority: 3, minAgeDays: -1, escalateTo: "qa_officer" },
      ],
      cases: [],
    },
    qa,
  );
  assert.equal(bad.ruleProblems.length, 5);
  assert.ok(
    bad.ruleProblems.some((p: string) => /would catch every case/.test(p)) &&
      bad.ruleProblems.some((p: string) => /used twice/.test(p)) &&
      bad.ruleProblems.some((p: string) => /share priority 1/.test(p)),
  );
});

test("POE-VER-029: recommendations stay separate from final outcomes; only authorised others finalise and departures need reasons", () => {
  const rec = {
    id: "R1",
    portfolioId: "P",
    outcome: "competent",
    byId: "V1",
    byRole: "internal_verifier",
    rationale: "Sample confirms all criteria are evidenced",
  };
  const auth = ["programme_coordinator", "qa_officer"];
  assert.deepEqual(call("POE-VER-029", { recommendation: rec, finalAuthorisedRoles: auth }, ver), {
    status: "recommendation_only",
    problems: [],
    finalIsAuthoritative: false,
  });
  const f = {
    outcome: "competent",
    byId: "C1",
    byRole: "programme_coordinator",
    recommendationId: "R1",
  };
  assert.deepEqual(
    call("POE-VER-029", { recommendation: rec, final: f, finalAuthorisedRoles: auth }, ver),
    { status: "final_matches_recommendation", problems: [], finalIsAuthoritative: true },
  );
  const dep = call(
    "POE-VER-029",
    { recommendation: rec, final: { ...f, outcome: "not_yet" }, finalAuthorisedRoles: auth },
    ver,
  );
  assert.deepEqual(
    [dep.status, dep.finalIsAuthoritative, dep.problems.length],
    ["final_differs_from_recommendation", false, 1],
  );
  assert.equal(
    call(
      "POE-VER-029",
      {
        recommendation: rec,
        final: {
          ...f,
          outcome: "not_yet",
          departureReason: "Additional evidence arrived after sampling",
        },
        finalAuthorisedRoles: auth,
      },
      ver,
    ).finalIsAuthoritative,
    true,
  );
  const bad = call(
    "POE-VER-029",
    {
      recommendation: rec,
      final: { ...f, byId: "V1", byRole: "internal_verifier", recommendationId: "R9" },
      finalAuthorisedRoles: auth,
    },
    ver,
  );
  assert.equal(bad.problems.length, 3);
  throws(
    () =>
      call(
        "POE-VER-029",
        { recommendation: { ...rec, rationale: "ok" }, finalAuthorisedRoles: auth },
        ver,
      ),
    /20 characters/,
  );
});
