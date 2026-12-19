import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a38-prv-rules.ts";
const now = new Date("2027-03-10T12:00:00Z"),
  DAY = 86_400_000;
test("PRV002 notices are built from the inventory and reject undocumented fields", () => {
  const inv = [
    {
      model: "Student",
      field: "fullName",
      purpose: "Identify you",
      legalBasis: "contract",
      required: true,
    },
    {
      model: "Student",
      field: "phone",
      purpose: "Reach you",
      legalBasis: "consent",
      required: false,
    },
  ];
  const n = R.noticeLines(inv, ["Student.fullName", "Student.phone", "Student.nope"]);
  assert.equal(n.lines.length, 2);
  assert.deepEqual(n.missing, ["Student.nope"]);
  assert.equal(n.lines[1].optional, true);
  assert.match(n.lines[0].because, /deliver your studies/);
  assert.equal(R.humanField("emergencyContactPhone"), "emergency contact phone");
  assert.match(R.noticeProblem("x", ["A.b"])!, /Name the form/);
  assert.match(R.noticeProblem("Application", ["bad"])!, /Model\.field/);
  assert.equal(R.noticeProblem("Application", ["Student.fullName"]), null);
});
test("PRV003 inventory coverage", () => {
  const c = R.inventoryCoverage(
    [
      { model: "A", field: "x", purpose: "p", legalBasis: "consent", required: true },
      { model: "B", field: "y", purpose: "p", legalBasis: "contract", required: false },
    ],
    [now, null],
    now,
  );
  assert.equal(c.fields, 2);
  assert.equal(c.models, 2);
  assert.equal(c.notReviewedInYear, 1);
  assert.equal(c.byBasis.consent, 1);
});
test("PRV008 sharing grants", () => {
  const ok = {
    recipientType: "employer",
    recipientRef: "hr@acme.co.ke",
    categories: ["grades"],
    purpose: "Job application",
    days: 30,
  };
  assert.equal(R.grantProblem(ok), null);
  assert.match(R.grantProblem({ ...ok, recipientType: "friend" })!, /Recipient/);
  assert.match(R.grantProblem({ ...ok, categories: ["secrets"] })!, /Choose from/);
  assert.match(R.grantProblem({ ...ok, days: 400 })!, /1 to 365/);
  assert.match(R.grantProblem({ ...ok, purpose: "x" })!, /what it is for/);
  const g = { status: "active", expiresAt: new Date(now.getTime() + DAY), revokedAt: null };
  assert.equal(R.grantActive(g, now), true);
  assert.equal(R.grantActive({ ...g, revokedAt: now }, now), false);
  assert.equal(R.grantActive({ ...g, expiresAt: new Date(now.getTime() - 1) }, now), false);
  assert.equal(
    R.grantAllows(
      { recipientRef: "HR@acme.co.ke", categories: ["grades"] },
      "hr@ACME.co.ke",
      "grades",
    ),
    true,
  );
  assert.equal(R.grantAllows({ recipientRef: "x", categories: ["grades"] }, "x", "fees"), false);
});
test("PRV013 deletion scope rules and flow", () => {
  assert.equal(R.deletionProblem(["ai_chats"], "I no longer use the assistant"), null);
  assert.match(R.deletionProblem([], "reason here")!, /Choose from/);
  assert.match(R.deletionProblem(["nuclear"], "reason here")!, /Choose from/);
  assert.match(R.deletionProblem(["ai_chats"], "no")!, /why/);
  assert.equal(R.DELETE_SCOPES.academic_record.auto, false);
  assert.equal(R.DELETE_SCOPES.ai_chats.auto, true);
  assert.equal(R.canMove("requested", "approved"), true);
  assert.equal(R.canMove("executed", "approved"), false);
  assert.equal(R.canMove("approved", "rejected"), false);
  assert.equal(R.deletionDue(new Date(now.getTime() - 10 * DAY), now), 20);
  assert.equal(R.deletionDue(new Date(now.getTime() - 40 * DAY), now), 0);
});
test("PRV017 consent withdrawal effects", () => {
  assert.deepEqual(R.withdrawalEffects("marketing"), ["stop_marketing", "clear_marketing_setting"]);
  assert.ok(R.withdrawalEffects("*").length >= 6);
  assert.deepEqual(R.withdrawalEffects("weird"), []);
  assert.ok(R.WITHDRAW_CATEGORIES.includes("ai"));
});
test("PRV019/020 incident severity and escalation clock", () => {
  assert.equal(
    R.regulatorDeadline(new Date("2027-03-10T00:00:00Z")).toISOString(),
    "2027-03-13T00:00:00.000Z",
  );
  assert.equal(R.escalationTier("low", 0, false), "log");
  assert.equal(R.escalationTier("low", 2, false), "officer");
  assert.equal(R.escalationTier("high", 0, false), "executive");
  assert.equal(R.escalationTier("low", 0, true), "regulator");
  assert.equal(R.escalationTier("medium", 150, false), "regulator");
  assert.equal(R.escalationTier("critical", 0, false), "regulator");
  assert.equal(R.hoursLeft(new Date(now.getTime() + 5 * 3_600_000), now), 5);
  assert.match(
    R.incidentProblem("hi", "A long enough description here", "high", now, now)!,
    /title/,
  );
  assert.match(R.incidentProblem("Wrong recipient", "short", "high", now, now)!, /Describe/);
  assert.match(
    R.incidentProblem("Wrong recipient", "A list went to the wrong class", "bad", now, now)!,
    /Severity/,
  );
  assert.match(
    R.incidentProblem(
      "Wrong recipient",
      "A list went to the wrong class",
      "high",
      new Date(now.getTime() + 5 * 3_600_000),
      now,
    )!,
    /future/,
  );
  assert.equal(
    R.incidentProblem("Wrong recipient", "A list went to the wrong class", "high", now, now),
    null,
  );
  assert.deepEqual(R.INCIDENT_FLOW.closed, []);
});
test("PRV018 processing record completeness and PRV021 reviews", () => {
  const p = {
    name: "Admissions",
    purpose: "Assess applications fairly",
    legalBasis: "contract",
    dataCategories: ["identity"],
    dataSubjects: ["applicants"],
    recipients: [],
    retention: "7 years",
  };
  assert.equal(R.processingProblem(p), null);
  assert.match(R.processingProblem({ ...p, legalBasis: "vibes" })!, /Lawful basis/);
  assert.match(R.processingProblem({ ...p, dataCategories: [] })!, /categories/);
  assert.equal(R.reviewOverdue(null, now), true);
  assert.equal(R.reviewOverdue(new Date(now.getTime() - 10 * DAY), now), false);
  assert.equal(R.reviewNeedsAssessment(true, "Collects health information for adjustments"), true);
  assert.equal(R.reviewNeedsAssessment(true, "Stores the favourite colour"), false);
  assert.equal(R.reviewNeedsAssessment(false, "health"), false);
  assert.ok(R.REVIEW_FLOW.requested.includes("approved"));
});
test("PRV022/023 AI disclosure and chat retention", () => {
  assert.equal(
    R.disclosureProblem({
      feature: "support.chatbot",
      provider: "in-house",
      dataSent: ["your questions"],
      retention: "180 days",
    }),
    null,
  );
  assert.match(
    R.disclosureProblem({ feature: "Bad", provider: "x1", dataSent: ["a"], retention: "1y" })!,
    /Feature keys/,
  );
  assert.match(
    R.disclosureProblem({ feature: "ai.x", provider: "x1", dataSent: [], retention: "1y" })!,
    /data/,
  );
  assert.equal(R.chatCutoff(now, 10).toISOString(), "2027-02-28T12:00:00.000Z");
  assert.match(R.chatRetentionProblem(3)!, /between/);
  assert.equal(R.chatRetentionProblem(180), null);
});
test("PRV026 guardian access", () => {
  const g = {
    scopes: ["grades"],
    relationship: "Mother",
    studentIsAdult: true,
    learnerConsented: true,
    guardianRole: "OBSERVER",
  };
  assert.equal(R.guardianProblem(g), null);
  assert.match(R.guardianProblem({ ...g, guardianRole: "STUDENT" })!, /observer/);
  assert.match(R.guardianProblem({ ...g, scopes: ["counselling"] })!, /never shared/);
  assert.match(R.guardianProblem({ ...g, learnerConsented: false })!, /agree/);
  assert.match(R.guardianProblem({ ...g, relationship: "" })!, /relationship/);
  const l = {
    scopes: ["grades", "medical"],
    verifiedAt: now,
    expiresAt: new Date(now.getTime() + DAY),
    revokedAt: null,
  };
  assert.equal(R.guardianMay(l, "grades", now), true);
  assert.equal(R.guardianMay(l, "fees", now), false);
  assert.equal(R.guardianMay(l, "medical", now), false);
  assert.equal(R.guardianMay({ ...l, verifiedAt: null }, "grades", now), false);
  assert.equal(R.guardianMay({ ...l, revokedAt: now }, "grades", now), false);
  assert.equal(
    R.guardianMay({ ...l, expiresAt: new Date(now.getTime() - 1) }, "grades", now),
    false,
  );
});
test("PRV027 examiner access and masking", () => {
  assert.equal(R.examinerProblem(["scripts", "marks"], 30), null);
  assert.match(R.examinerProblem(["x"], 30)!, /Categories/);
  assert.match(R.examinerProblem(["scripts"], 120)!, /1 to 90/);
  const r = { categories: ["scripts"], expiresAt: new Date(now.getTime() + DAY), revokedAt: null };
  assert.equal(R.examinerMay(r, "scripts", now), true);
  assert.equal(R.examinerMay(r, "marks", now), false);
  assert.equal(R.examinerMay({ ...r, revokedAt: now }, "scripts", now), false);
  assert.equal(R.maskName("Wanjiru K", true, 4), "Candidate 005");
  assert.equal(R.maskName("Wanjiru K", false, 4), "Wanjiru K");
});
test("PRV029 training status and PRV030 scoring", () => {
  const mods = [
    { code: "DPA-1", version: 2, requiredRoles: ["TRAINER"], dueDays: 30, active: true },
    { code: "ALL-1", version: 1, requiredRoles: ["*"], dueDays: 10, active: true },
    { code: "OFF", version: 1, requiredRoles: ["*"], dueDays: 5, active: false },
  ];
  const since = new Date(now.getTime() - 20 * DAY);
  const s = R.trainingStatus(mods, [{ moduleCode: "DPA-1", version: 1 }], "TRAINER", since, now);
  assert.equal(s.length, 2);
  assert.equal(s.find((x) => x.code === "DPA-1")!.done, false);
  assert.equal(s.find((x) => x.code === "ALL-1")!.overdue, true);
  assert.equal(
    R.trainingStatus(mods, [{ moduleCode: "DPA-1", version: 2 }], "TRAINER", since, now).find(
      (x) => x.code === "DPA-1",
    )!.done,
    true,
  );
  assert.equal(R.trainingStatus(mods, [], "REGISTRAR", since, now).length, 1);
  assert.match(R.trainingProblem("bad", "Title here", ["*"], 30)!, /capitals/);
  assert.equal(R.trainingProblem("DPA-1", "Data protection basics", ["*"], 30), null);
  assert.equal(
    R.privacyScore({
      inventoryReviewedPct: 100,
      deletionOnTimePct: 100,
      trainingCompletePct: 100,
      processorsDpaOkPct: 100,
      openIncidentsOverdue: 0,
      recordsReviewedPct: 100,
    }),
    100,
  );
  assert.equal(
    R.privacyScore({
      inventoryReviewedPct: 50,
      deletionOnTimePct: 50,
      trainingCompletePct: 50,
      processorsDpaOkPct: 50,
      openIncidentsOverdue: 2,
      recordsReviewedPct: 50,
    }),
    30,
  );
  assert.equal(R.scoreBand(90), "strong");
  assert.equal(R.scoreBand(30), "poor");
  assert.equal(R.pct(1, 0), 100);
  assert.equal(R.pct(1, 4), 25);
});
test("GOV001-003 assets and ownership conflicts", () => {
  assert.equal(
    R.assetProblem("Student", "learning", "restricted", "All enrolled learners' records"),
    null,
  );
  assert.match(R.assetProblem("S", "learning", "restricted", "All enrolled learners")!, /Name/);
  assert.match(R.assetProblem("Student", "zoo", "restricted", "All enrolled learners")!, /Domain/);
  assert.match(
    R.assetProblem("Student", "learning", "secret", "All enrolled learners")!,
    /Classification/,
  );
  assert.match(
    R.ownerConflict([{ userId: "u1", kind: "owner" }], "u1", "steward")!,
    /different people/,
  );
  assert.match(R.ownerConflict([{ userId: "u1", kind: "owner" }], "u2", "owner")!, /Transfer/);
  assert.match(R.ownerConflict([{ userId: "u1", kind: "steward" }], "u1", "steward")!, /Already/);
  assert.equal(R.ownerConflict([], "u1", "owner"), null);
});
test("GOV005 quality rules", () => {
  assert.equal(
    R.ruleProblem({
      code: "STU-NAME-1",
      entity: "student",
      field: "fullName",
      kind: "required",
      params: {},
    }),
    null,
  );
  assert.match(
    R.ruleProblem({ code: "x", entity: "student", field: "a", kind: "required", params: {} })!,
    /capitals/,
  );
  assert.match(
    R.ruleProblem({
      code: "STU-1",
      entity: "student",
      field: "a",
      kind: "regex",
      params: { pattern: "(" },
    })!,
    /pattern/,
  );
  assert.match(
    R.ruleProblem({ code: "STU-1", entity: "student", field: "a", kind: "range", params: {} })!,
    /min or a max/,
  );
  assert.match(
    R.ruleProblem({ code: "STU-1", entity: "student", kind: "required", params: {} })!,
    /field/,
  );
  assert.equal(R.ruleFails("required", {}, " "), true);
  assert.equal(R.ruleFails("required", {}, "x"), false);
  assert.equal(R.ruleFails("regex", { pattern: "^[A-Z]{3}\\d+$" }, "ABC12"), false);
  assert.equal(R.ruleFails("regex", { pattern: "^[A-Z]{3}\\d+$" }, "abc"), true);
  assert.equal(R.ruleFails("range", { min: 1, max: 5 }, 9), true);
  assert.equal(R.ruleFails("range", { min: 1 }, "x"), true);
  assert.equal(R.ruleFails("max_length", { max: 3 }, "abcd"), true);
  assert.equal(R.ruleFails("one_of", { values: ["a", "b"] }, "c"), true);
  assert.equal(R.ruleFails("one_of", { values: [1, 2] }, 2), false);
  assert.deepEqual(R.duplicates(["A@x", "a@x", "b", null, ""]), [{ value: "a@x", count: 2 }]);
});
test("GOV008 lineage reach and cycles", () => {
  const e = [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
    { from: "a", to: "d" },
  ];
  assert.deepEqual(R.reach(e, "a", "down").sort(), ["b", "c", "d"]);
  assert.deepEqual(R.reach(e, "c", "up").sort(), ["a", "b"]);
  assert.equal(R.wouldCycle(e, "c", "a"), true);
  assert.equal(R.wouldCycle(e, "a", "c"), false);
  assert.equal(R.wouldCycle(e, "a", "a"), true);
  assert.deepEqual(
    R.reach(
      [
        { from: "a", to: "b" },
        { from: "b", to: "a" },
      ],
      "a",
      "down",
    ),
    ["b"],
  );
});
test("GOV010-014 two-person workflows and approvals", () => {
  assert.match(R.twoPerson("u1", "u1")!, /second person/);
  assert.equal(R.twoPerson("u1", "u2"), null);
  assert.ok(R.ARCHIVE_FLOW.requested.includes("approved"));
  assert.equal(R.certificateNo(now, 7), "DSP-2027-0007");
  assert.match(R.exportProblem("x", "long enough purpose")!, /dataset/);
  assert.match(R.exportProblem("student", "short")!, /purpose/);
  assert.equal(R.expiryFrom(now, 24).toISOString(), "2027-03-11T12:00:00.000Z");
  assert.equal(
    R.sharingApprovalProblem(
      "CDACC",
      "results",
      "Register candidates for exams",
      "legal_obligation",
      undefined,
    ),
    null,
  );
  assert.match(
    R.sharingApprovalProblem("CDACC", "results", "Register candidates for exams", "contract", "")!,
    /agreement/,
  );
  assert.match(
    R.sharingApprovalProblem(
      "CDACC",
      "results",
      "Register candidates for exams",
      "because",
      undefined,
    )!,
    /Basis/,
  );
  assert.equal(R.holdProblem("student", "stu_123", "CASE-2027-04", "Court order received"), null);
  assert.match(R.holdProblem("Student", "stu_123", "CASE-1", "reason here")!, /lowercase/);
  assert.match(R.holdProblem("student", "s", "CASE-1", "reason here")!, /record id/);
});
test("GOV016 reconciliation and GOV020 governance actions", () => {
  assert.deepEqual(R.reconcile(["a", "b"], ["b", "c"]), { onlyLeft: ["a"], onlyRight: ["c"] });
  assert.equal(R.isGovernanceAction("DATA_OWNER_ASSIGNED"), true);
  assert.equal(R.isGovernanceAction("PRIVACY_ARCHIVED"), true);
  assert.equal(R.isGovernanceAction("LOGIN"), false);
});
