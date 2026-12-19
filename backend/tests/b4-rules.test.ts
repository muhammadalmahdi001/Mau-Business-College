// B4 — pure-rule tests: the six B3 gaps (workflow config, grievance routing, board access, exec trends, exec staff performance, eligibility evaluateAll) and the B4 data protection rules. No database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSettings,
  checkSettings,
  enabledStages,
  firstOrder,
  nextOrder,
  strandedOnDisable,
} from "../src/lib/workflow-config-rules.js";
import { routeGrievance, mayHandle, leastLoaded } from "../src/lib/hr-grievance-routing-rules.js";
import {
  perReader,
  notOpened,
  coverage,
  untouchedItems,
} from "../src/lib/gov-board-access-rules.js";
import {
  monthlySeries,
  yearOnYear,
  targetLine,
  targetProblem,
  isMetric,
} from "../src/lib/exec-trends-rules.js";
import {
  departmentLines,
  ratingSpread,
  planProblem,
  moveProblem,
  themeLoad,
  SMALL,
} from "../src/lib/exec-staff-performance-rules.js";
import { evaluateAll, type Rule, type Context } from "../src/lib/adm-eligibility-rules.js";
import * as D from "../src/lib/b4-dpr-rules.js";
import {
  byDepartment,
  deptKey,
  suggestDepartment,
  tagProblem,
} from "../src/lib/b4-exec-department-rules.js";

// ---------- workflow config ----------
const stages = [{ order: 1 }, { order: 2 }, { order: 3 }];
test("workflow: settings parse defensively", () => {
  assert.deepEqual(parseSettings(null), { disabledStageOrders: [] });
  assert.deepEqual(parseSettings({ disabledStageOrders: [3, 1, 3, "x", 1.5] }), {
    disabledStageOrders: [1, 3],
  });
});
test("workflow: cannot disable unknown or all stages", () => {
  assert.match(checkSettings(stages, { disabledStageOrders: [9] }) ?? "", /does not exist/);
  assert.match(checkSettings(stages, { disabledStageOrders: [1, 2, 3] }) ?? "", /At least one/);
  assert.equal(checkSettings(stages, { disabledStageOrders: [2] }), null);
});
test("workflow: first and next skip disabled stages", () => {
  const s = { disabledStageOrders: [1, 3] };
  assert.equal(firstOrder(stages, s), 2);
  assert.equal(nextOrder(stages, s, 2), null);
  assert.equal(nextOrder(stages, { disabledStageOrders: [2] }, 1), 3);
  assert.deepEqual(
    enabledStages([{ order: 3 }, { order: 1 }], { disabledStageOrders: [] }).map((x) => x.order),
    [1, 3],
  );
});
test("workflow: stranded instances are counted", () =>
  assert.equal(strandedOnDisable([1, 2, 2, 3], { disabledStageOrders: [2] }), 2));

// ---------- grievance routing ----------
const hr = { id: "h", role: "HR_OFFICER" },
  staff = { id: "s", role: "TRAINER" },
  pr = { id: "p", role: "PRINCIPAL" },
  dp = { id: "d", role: "DEPUTY_PRINCIPAL" };
test("grievance: ordinary goes to HR; discrimination and safety to the Principal", () => {
  assert.deepEqual(routeGrievance(staff, null, "workload").handlerRoles, ["HR_OFFICER"]);
  assert.deepEqual(routeGrievance(staff, null, "discrimination").handlerRoles, ["PRINCIPAL"]);
  assert.deepEqual(routeGrievance(staff, null, "safety").handlerRoles, ["PRINCIPAL"]);
});
test("grievance: conflicts move it up the line", () => {
  const a = routeGrievance(staff, hr, "workload");
  assert.deepEqual(a.handlerRoles, ["PRINCIPAL"]);
  assert.equal(a.conflicts.length, 1);
  assert.ok(routeGrievance(staff, dp, "workload").handlerRoles.includes("PRINCIPAL"));
  const b = routeGrievance(staff, pr, "workload");
  assert.deepEqual(b.handlerRoles, ["SUPER_ADMIN"]);
});
test("grievance: nobody handles a case they are party to", () => {
  const r = routeGrievance(staff, null, "workload");
  assert.equal(mayHandle(r, "HR_OFFICER", "h", "s", null), true);
  assert.equal(mayHandle(r, "HR_OFFICER", "s", "s", null), false);
  assert.equal(mayHandle(r, "HR_OFFICER", "x", "s", "x"), false);
  assert.equal(mayHandle(r, "TRAINER", "t", "s", null), false);
});
test("grievance: least loaded handler, ties by id, exclusions honoured", () => {
  assert.equal(
    leastLoaded(
      [
        { id: "b", open: 2 },
        { id: "a", open: 2 },
        { id: "c", open: 5 },
      ],
      [],
    ),
    "a",
  );
  assert.equal(
    leastLoaded(
      [
        { id: "a", open: 0 },
        { id: "b", open: 1 },
      ],
      ["a"],
    ),
    "b",
  );
  assert.equal(leastLoaded([{ id: "a", open: 0 }], ["a"]), null);
});

// ---------- board access ----------
const at = (h: number) => new Date(Date.UTC(2027, 0, 1, h));
const log = [
  { userId: "u1", action: "view", itemId: null, at: at(1) },
  { userId: "u1", action: "download", itemId: "d1", at: at(3) },
  { userId: "u1", action: "download", itemId: "d1", at: at(4) },
  { userId: "u2", action: "view", itemId: null, at: at(2) },
  { userId: "u3", action: "denied", itemId: "d2", at: at(5) },
];
test("board access: per-reader totals, distinct documents, latest time, sorted", () => {
  const r = perReader(log);
  assert.equal(r[0].userId, "u1");
  assert.equal(r[0].downloads, 2);
  assert.equal(r[0].documents, 1);
  assert.equal(r[0].lastAt?.getTime(), at(4).getTime());
  assert.equal(r.find((x) => x.userId === "u3")?.views, 0);
});
test("board access: not opened, coverage, untouched", () => {
  assert.deepEqual(notOpened(["u1", "u2", "u3", "u4"], log), ["u3", "u4"]);
  assert.equal(coverage(0, 0), 100);
  assert.equal(coverage(4, 3), 75);
  assert.deepEqual(untouchedItems(["d1", "d2"], log), ["d2"]);
});

// ---------- exec trends ----------
test("trends: monthly series fills gaps with zero", () => {
  const now = new Date(Date.UTC(2027, 5, 15));
  const s = monthlySeries(
    [
      new Date(Date.UTC(2027, 5, 1)),
      new Date(Date.UTC(2027, 5, 20)),
      new Date(Date.UTC(2027, 3, 2)),
    ],
    3,
    now,
  );
  assert.equal(s.length, 3);
  assert.deepEqual(
    s.map((x) => x.count),
    [1, 0, 2],
  );
});
test("trends: year on year handles a zero base", () => {
  const mk = (a: number, b: number) => [
    ...Array(12).fill({ month: "x", count: a }),
    ...Array(12).fill({ month: "y", count: b }),
  ];
  assert.deepEqual(yearOnYear(mk(10, 12)), { last12: 144, previous12: 120, changePct: 20 });
  assert.equal(yearOnYear(mk(0, 5)).changePct, null);
});
test("trends: target status", () => {
  const mid = new Date(Date.UTC(2027, 6, 2)); // about half way
  assert.equal(targetLine("applications", 1000, 1000, mid).status, "reached");
  assert.equal(targetLine("applications", 1000, 700, mid).status, "ahead");
  assert.equal(targetLine("applications", 1000, 480, mid).status, "on_track");
  assert.equal(targetLine("applications", 1000, 200, mid).status, "behind");
});
test("trends: target validation", () => {
  assert.equal(isMetric("offers"), true);
  assert.equal(isMetric("nope"), false);
  assert.ok(targetProblem({ metric: "nope", year: 2027, target: 1 }));
  assert.ok(targetProblem({ metric: "offers", year: 1999, target: 1 }));
  assert.ok(targetProblem({ metric: "offers", year: 2027, target: -1 }));
  assert.equal(targetProblem({ metric: "offers", year: 2027, target: 500 }), null);
});

// ---------- exec staff performance ----------
const ap = (department: string, rating: string, score: number) => ({ department, rating, score });
test("staff performance: small departments are hidden", () => {
  const rows = [
    ...Array(SMALL)
      .fill(0)
      .map((_, i) => ap("Eng", i % 2 ? "exceeds" : "meets", 70 + i)),
    ap("Tiny", "unsatisfactory", 20),
    ap("Tiny", "meets", 60),
  ];
  const lines = departmentLines(rows);
  const eng = lines.find((l) => l.department === "Eng")!,
    tiny = lines.find((l) => l.department === "Tiny")!;
  assert.equal(eng.hidden, false);
  assert.equal(eng.appraised, SMALL);
  assert.equal(typeof eng.meanScore, "number");
  assert.equal(tiny.hidden, true);
  assert.equal(tiny.meanScore, "hidden");
  assert.equal(tiny.weakPct, "hidden");
});
test("staff performance: rating spread masks small counts and small totals", () => {
  assert.equal(ratingSpread([ap("a", "meets", 1)]), null);
  const rows = [...Array(6).fill(ap("a", "meets", 60)), ap("a", "outstanding", 95)];
  const s = ratingSpread(rows)!;
  assert.equal(s.find((x) => x.rating === "meets")?.count, 6);
  assert.equal(s.find((x) => x.rating === "outstanding")?.count, `fewer than ${SMALL}`);
  assert.equal(s.find((x) => x.rating === "unsatisfactory")?.count, 0);
});
test("staff performance: plan validation and flow", () => {
  const now = new Date("2027-03-10T09:00:00Z");
  const ok = {
    title: "Assessment design workshop",
    theme: "assessment",
    source: "appraisal",
    due: new Date("2027-04-01"),
    now,
  };
  assert.equal(planProblem(ok), null);
  assert.ok(planProblem({ ...ok, title: "abc" }));
  assert.ok(planProblem({ ...ok, theme: "x" }));
  assert.ok(planProblem({ ...ok, source: "x" }));
  assert.ok(planProblem({ ...ok, due: new Date("2027-03-01") }));
  assert.equal(moveProblem("planned", "in_progress"), null);
  assert.match(moveProblem("done", "planned") ?? "", /cannot become/);
});
test("staff performance: theme load ranks open items", () => {
  const l = themeLoad([
    { theme: "digital", status: "planned" },
    { theme: "digital", status: "in_progress" },
    { theme: "leadership", status: "done" },
    { theme: "wellbeing", status: "planned" },
  ]);
  assert.equal(l[0].theme, "digital");
  assert.equal(l[0].open, 2);
  assert.equal(l.find((x) => x.theme === "leadership")?.done, 1);
});

// ---------- eligibility evaluateAll ----------
const rule = (
  id: string,
  kind: Rule["kind"],
  config: Record<string, unknown>,
  severity: Rule["severity"] = "fail",
): Rule => ({ id, kind, label: id, config, severity });
const ctx = (facts: Context["facts"]): Context => ({
  facts,
  appliedAt: new Date("2027-02-01"),
  now: new Date("2027-03-01"),
});
const facts = {
  dateOfBirth: new Date("2005-01-01"),
  priorQualificationLevel: 4,
  subjectGrades: { English: "B", Maths: "C+", Physics: "C" },
};
test("eligibility: all rules met passes", () => {
  const r = evaluateAll(
    [
      rule("age", "min_age", { years: 17 }),
      rule("lvl", "prior_qualification", { minLevel: 4 }),
      rule("win", "intake_window", { opensOn: "2027-01-01", closesOn: "2027-03-01" }),
    ],
    ctx(facts),
  );
  assert.equal(r.outcome, "pass");
  assert.equal(r.reasons.length, 3);
});
test("eligibility: one failing rule fails the whole, even beside a referral", () => {
  const r = evaluateAll(
    [
      rule("mean", "min_mean_grade", { minPoints: 11 }),
      rule("age", "min_age", { years: 30 }, "refer"),
    ],
    ctx(facts),
  );
  assert.equal(r.outcome, "fail");
  assert.equal(r.reasons[0].result, "fail");
  assert.equal(r.reasons[1].result, "refer");
});
test("eligibility: missing facts refer instead of failing silently", () => {
  assert.equal(
    evaluateAll([rule("age", "min_age", { years: 17 }, "refer")], ctx(null)).outcome,
    "refer",
  );
  assert.equal(
    evaluateAll(
      [
        rule(
          "c",
          "min_cluster_grade",
          { subjects: ["English", "Biology"], minGrade: "C" },
          "refer",
        ),
      ],
      ctx(facts),
    ).outcome,
    "refer",
  );
});
test("eligibility: window edges and no rules", () => {
  assert.equal(
    evaluateAll([rule("w", "intake_window", { closesOn: "2027-02-01" })], ctx(facts)).outcome,
    "pass",
  ); // closing day counts
  assert.equal(
    evaluateAll([rule("w", "intake_window", { opensOn: "2027-02-02" })], ctx(facts)).outcome,
    "fail",
  );
  assert.equal(evaluateAll([], ctx(facts)).outcome, "pass");
});

// ---------- B4 data protection ----------
const now = new Date("2027-03-10T09:00:00Z");
const exIn = {
  recordClass: "applicant_files",
  scopeNote: "2021 intake files",
  reason: "Held for a pending fee dispute with a former applicant.",
  legalBasis: "legal_claim",
  reference: "HC-1",
  proposedUntil: new Date("2027-06-01"),
  reviewEveryDays: 60,
};
test("DPR-033: validation", () => {
  assert.equal(D.exceptionProblem(exIn, now), null);
  assert.match(D.exceptionProblem({ ...exIn, reference: "" }, now) ?? "", /reference/);
  assert.equal(
    D.exceptionProblem({ ...exIn, legalBasis: "public_interest_archive", reference: null }, now),
    null,
  );
  assert.match(
    D.exceptionProblem({ ...exIn, proposedUntil: new Date("2027-03-01") }, now) ?? "",
    /future/,
  );
  assert.match(
    D.exceptionProblem({ ...exIn, proposedUntil: new Date("2030-01-01") }, now) ?? "",
    /730/,
  );
  assert.ok(D.exceptionProblem({ ...exIn, reason: "short" }, now));
  assert.ok(D.exceptionProblem({ ...exIn, reviewEveryDays: 10 }, now));
});
test("DPR-033: states, transitions, holds, maker-checker", () => {
  const e = {
    status: "approved",
    proposedUntil: new Date("2027-06-01"),
    nextReviewAt: new Date("2027-04-01"),
    recordClass: "a",
  };
  assert.equal(D.exceptionState(e, now), "active");
  assert.equal(D.exceptionState({ ...e, nextReviewAt: new Date("2027-03-01") }, now), "review_due");
  assert.equal(D.exceptionState({ ...e, proposedUntil: new Date("2027-03-01") }, now), "lapsed");
  assert.equal(D.exceptionState({ ...e, status: "requested" }, now), "requested");
  assert.equal(D.canMove("requested", "approved"), true);
  assert.equal(D.canMove("rejected", "approved"), false);
  assert.equal(D.canMove("approved", "released"), true);
  assert.equal(D.holdsRecordClass([e], "a", now), true);
  assert.equal(
    D.holdsRecordClass([{ ...e, proposedUntil: new Date("2027-03-01") }], "a", now),
    false,
  );
  assert.equal(D.holdsRecordClass([e], "b", now), false);
  assert.equal(D.selfApproval("u", "u"), true);
  assert.equal(
    D.nextReview(now, 90, new Date("2027-04-01")).getTime(),
    new Date("2027-04-01").getTime(),
  );
});
const quiet = {
  encrypted: true,
  exfiltrated: false,
  sensitive: false,
  childrenInvolved: false,
  publiclyExposed: false,
  malicious: false,
  mitigated: false,
  recoverable: false,
};
test("DPR-042: scoring bands", () => {
  assert.equal(D.scoreAssessment(quiet, ["contact"], 5).recommendation, "no_notification");
  const mid = D.scoreAssessment({ ...quiet, encrypted: false, malicious: true }, ["contact"], 30); // 3+2+1
  assert.equal(mid.score, 6);
  assert.equal(mid.recommendation, "notify_odpc_only");
  const high = D.scoreAssessment(
    { ...quiet, encrypted: false, exfiltrated: true, malicious: true },
    ["identity"],
    500,
  ); // 3+3+3+2+2
  assert.equal(high.recommendation, "notify_subjects");
  assert.equal(
    D.scoreAssessment(
      { ...quiet, encrypted: false, exfiltrated: true, mitigated: true },
      ["contact"],
      2,
    ).score,
    3,
  );
  assert.equal(D.scoreAssessment(quiet, [], 10).recommendation, "need_more_information");
  assert.equal(D.scoreAssessment(quiet, ["contact"], 0).recommendation, "need_more_information");
  assert.ok(
    D.scoreAssessment({ ...quiet, mitigated: true, recoverable: true }, ["contact"], 1).score >= 0,
  );
});
test("DPR-042: decision rule, 72-hour clock, notice draft", () => {
  assert.ok(D.decisionProblem("maybe", "x".repeat(50), "notify_subjects"));
  assert.match(
    D.decisionProblem("no_notification", "too short a reason", "notify_subjects") ?? "",
    /40/,
  );
  assert.equal(D.decisionProblem("no_notification", "x".repeat(45), "notify_subjects"), null);
  assert.equal(
    D.decisionProblem("notify_subjects", "Notify the people affected.", "notify_odpc_only"),
    null,
  );
  const found = new Date("2027-03-08T09:00:00Z"),
    dl = D.odpcDeadline(found);
  assert.equal(dl.toISOString(), "2027-03-11T09:00:00.000Z");
  assert.equal(D.odpcClock(dl, null, new Date("2027-03-09T09:00:00Z")).state, "open");
  assert.equal(D.odpcClock(dl, null, new Date("2027-03-11T00:00:00Z")).state, "due_soon");
  assert.equal(D.odpcClock(dl, null, new Date("2027-03-12T00:00:00Z")).state, "overdue");
  assert.equal(D.odpcClock(dl, new Date("2027-03-10T00:00:00Z"), now).state, "met");
  assert.equal(D.odpcClock(dl, new Date("2027-03-12T00:00:00Z"), now).state, "overdue");
  assert.match(
    D.subjectNoticeDraft({
      title: "X",
      discoveredAt: found,
      dataCategories: ["contact"],
      contact: "the DPO",
    }),
    /2027-03-08/,
  );
});
test("DPR-049: checklists, completion rules, expiry bands", () => {
  const items = D.newItems("renewal");
  items.forEach((i) => (i.state = "pass"));
  assert.equal(D.checkSummary(items).complete, true);
  const done = { kind: "renewal" as const, outcome: "renew", newExpiresOn: new Date("2028-03-10") };
  assert.equal(D.completionProblem(items, done, now), null);
  const failed = D.newItems("renewal");
  failed.forEach((i) => (i.state = "pass"));
  failed[0].state = "fail";
  assert.match(D.completionProblem(failed, done, now) ?? "", /failed mandatory/);
  assert.match(
    D.completionProblem(failed, { ...done, outcome: "renew_with_conditions" }, now) ?? "",
    /conditions/,
  );
  assert.equal(
    D.completionProblem(
      failed,
      {
        ...done,
        outcome: "renew_with_conditions",
        conditions: "Update the sub-processor list within 30 days.",
      },
      now,
    ),
    null,
  );
  assert.match(
    D.completionProblem(items, { ...done, newExpiresOn: new Date("2031-01-01") }, now) ?? "",
    /three years/,
  );
  assert.match(D.completionProblem(D.newItems("renewal"), done, now) ?? "", /pending/);
  const t = D.newItems("termination");
  t.forEach((i) => (i.state = "pass"));
  assert.equal(D.completionProblem(t, { kind: "termination", outcome: "terminated" }, now), null);
  t[1].state = "fail";
  assert.match(
    D.completionProblem(t, { kind: "termination", outcome: "terminated" }, now) ?? "",
    /failed mandatory/,
  );
  assert.equal(D.expiryBand(null, now), "none");
  assert.equal(D.expiryBand(new Date("2027-03-01"), now), "expired");
  assert.equal(D.expiryBand(new Date("2027-04-01"), now), "within_30");
  assert.equal(D.expiryBand(new Date("2027-05-20"), now), "within_90");
  assert.equal(D.expiryBand(new Date("2028-01-01"), now), "ok");
  assert.equal(D.codeFor("RX", 2027, 7), "RX-2027-0007");
});

// ---------- DIR-007 department rules ----------
test("DIR-007: department key, tagging checks", () => {
  assert.equal(deptKey("  Business "), deptKey("business"));
  assert.equal(typeof tagProblem, "function");
  assert.equal(typeof suggestDepartment, "function");
  assert.equal(typeof byDepartment, "function");
});
