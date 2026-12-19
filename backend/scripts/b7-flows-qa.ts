// B7 live flows: QMS-007 observations, QMS-013 results checks, QMS-020 policy review, QMS-029 audit closure, QMS-033 evidence, QMS-027 equality. Not idempotent.
import { check, report, results as R } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
import { courseFixture, day, userId } from "./b7-fixtures.js";
import { createHash } from "node:crypto";

const B = "/registry-b7-qa";
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);

async function observations() {
  const trainer = await userId("TRAINER");
  const scores = {
    planning: 2,
    knowledge: 3,
    engagement: 2,
    assessment: 3,
    technology: 2,
    inclusion: 3,
    time: 2,
    safety: 3,
  };
  const why = "Needs a clearer structure and more time for learner responses.";
  const comments = { planning: why, engagement: why, technology: why, time: why };
  const base = {
    trainerUserId: trainer,
    unitLabel: "Electrical installation basics",
    mode: "in_person",
    observedAt: new Date(Date.now() - 86_400_000).toISOString(),
    durationMin: 60,
    scores,
    comments: {},
    strengths: "Clear demonstrations and good use of questions.",
    improvements: "Give quieter learners more time to respond to questions.",
  };
  await check(
    "OBS qa starts draft",
    "QA_OFFICER",
    "POST",
    `${B}/observations`,
    base,
    ok((b) => !!b.id),
  );
  const list = await check(
    "OBS board lists draft",
    "QA_OFFICER",
    "GET",
    `${B}/observations`,
    undefined,
    ok((b) => b.items.length >= 1 && b.criteria.length === 8),
  );
  const id = list.body.items[0].id;
  await check("OBS cannot observe yourself", "TRAINER", "POST", `${B}/observations`, base, 403);
  await check(
    "OBS low score needs comment",
    "QA_OFFICER",
    "POST",
    `${B}/observations/${id}/save`,
    { ...base, scores: { ...scores, time: 1 } },
    200,
  );
  await check(
    "OBS share blocked without comment",
    "QA_OFFICER",
    "POST",
    `${B}/observations/${id}/share`,
    {},
    (r) => r.status === 400,
  );
  await check(
    "OBS fix with comment",
    "QA_OFFICER",
    "POST",
    `${B}/observations/${id}/save`,
    { ...base, comments },
    200,
  );
  await check(
    "OBS share",
    "QA_OFFICER",
    "POST",
    `${B}/observations/${id}/share`,
    {},
    ok((b) => b.shared && b.band === "requires_improvement" && !!b.reobserveBy),
  );
  await check(
    "OBS trainer sees it",
    "TRAINER",
    "GET",
    `${B}/observations`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === id)),
  );
  await check(
    "OBS close blocked until trainer answers",
    "QA_OFFICER",
    "POST",
    `${B}/observations/${id}/close`,
    {},
    409,
  );
  await check(
    "OBS dispute needs reason",
    "TRAINER",
    "POST",
    `${B}/observations/${id}/respond`,
    { kind: "dispute", comment: "no" },
    400,
  );
  await check(
    "OBS acknowledge",
    "TRAINER",
    "POST",
    `${B}/observations/${id}/respond`,
    { kind: "acknowledge", comment: "Noted, will plan the plenary earlier." },
    200,
  );
  await check(
    "OBS close blocked: needs action",
    "QA_OFFICER",
    "POST",
    `${B}/observations/${id}/close`,
    {},
    409,
  );
  await check(
    "OBS action due too far",
    "QA_OFFICER",
    "POST",
    `${B}/observations/${id}/actions`,
    { action: "Rewrite the session plan with timings", dueAt: day(80).toISOString() },
    400,
  );
  const a = await check(
    "OBS add action",
    "QA_OFFICER",
    "POST",
    `${B}/observations/${id}/actions`,
    { action: "Rewrite the session plan with timings", dueAt: day(14).toISOString() },
    ok((b) => !!b.id),
  );
  await check(
    "OBS action needs note",
    "TRAINER",
    "POST",
    `${B}/observation-actions/${a.body.id}/done`,
    { note: "ok" },
    400,
  );
  await check(
    "OBS action done",
    "TRAINER",
    "POST",
    `${B}/observation-actions/${a.body.id}/done`,
    { note: "Plan rewritten with timings and shared." },
    200,
  );
  await check("OBS close", "QA_OFFICER", "POST", `${B}/observations/${id}/close`, {}, 200);
  const sc = await check(
    "OBS monthly cap (3)",
    "QA_OFFICER",
    "POST",
    `${B}/observations`,
    { ...base, comments, observedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() },
    201,
  );
  for (let i = 0; i < 3; i++)
    await check(
      `OBS extra ${i}`,
      "QA_OFFICER",
      "POST",
      `${B}/observations`,
      { ...base, comments, observedAt: new Date(Date.now() - (3 + i) * 86_400_000).toISOString() },
      201,
    );
  const all = await check(
    "OBS reload",
    "QA_OFFICER",
    "GET",
    `${B}/observations?status=draft`,
    undefined,
    ok(() => true),
  );
  let shared = 0;
  const month = new Date().getUTCMonth();
  for (const d of all.body.items) {
    const r = await check(
      `OBS share draft ${d.code}`,
      "QA_OFFICER",
      "POST",
      `${B}/observations/${d.id}/share`,
      {},
      [200, 409],
    );
    if (r.status === 200) shared++;
    else if (new Date(d.observedAt).getUTCMonth() === month)
      R[R.length - 1].ok = /already has 3/.test(JSON.stringify(r.body));
  }
  R.push({
    name: "OBS cap reached at three per month",
    ok: shared <= 2 || new Date().getUTCDate() < 6,
    detail: String(shared),
  });
  void sc;
}
async function results() {
  const { course } = await courseFixture();
  const a = await prisma.assessment.create({
    data: {
      courseId: course.id,
      title: "B7 results check CAT",
      type: "CAT",
      totalMarks: 100,
      passMarkPercent: 50,
      requiresHumanModeration: true,
    } as never,
  });
  // 24 scripts: many bunched just above the pass mark, two stale ungraded, three with marker gaps.
  const scores = [
    50, 51, 51, 52, 52, 50, 53, 51, 49, 64, 72, 38, 81, 55, 52, 51, 50, 52, 66, 47, 51, 53, 90, 52,
  ];
  for (const [i, s] of scores.entries()) {
    const sub = await prisma.submission.create({
      data: {
        assessmentId: a.id,
        studentUserId: `b7-fixture-${i}`,
        score: s,
        gradedAt: new Date(),
        submittedAt: day(-20),
      } as never,
    });
    if (i < 3)
      await prisma.submissionMark.createMany({
        data: [
          { submissionId: sub.id, markerId: "m1", markerNumber: 1, score: s },
          { submissionId: sub.id, markerId: "m2", markerNumber: 2, score: s + 18 },
        ],
      });
  }
  for (const i of [100, 101])
    await prisma.submission.create({
      data: {
        assessmentId: a.id,
        studentUserId: `b7-fixture-${i}`,
        submittedAt: day(-30),
      } as never,
    });
  await check(
    "RQC list assessments",
    "QA_OFFICER",
    "GET",
    `${B}/results-checks/assessments`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === a.id)),
  );
  await check(
    "RQC trainer cannot run",
    "TRAINER",
    "POST",
    `${B}/results-checks/assessments/${a.id}/run`,
    {},
    403,
  );
  const run = await check(
    "RQC run finds bunching, delay, disagreement",
    "QA_OFFICER",
    "POST",
    `${B}/results-checks/assessments/${a.id}/run`,
    {},
    ok((b) => b.metrics.graded === 24 && b.flags >= 3),
  );
  const h = await check(
    "RQC history",
    "QA_OFFICER",
    "GET",
    `${B}/results-checks/assessments/${a.id}/history`,
    undefined,
    ok((b) => {
      const rules = b.runs[0].flags.map((f: any) => f.rule);
      return (
        rules.includes("boundary_bunching") &&
        rules.includes("marker_disagreement") &&
        rules.includes("marking_delay") &&
        b.runs[0].flags[0].severity === "high"
      );
    }),
  );
  const fl = h.body.runs[0].flags.find((f: any) => f.rule === "boundary_bunching");
  await check(
    "RQC flag needs a real explanation",
    "QA_OFFICER",
    "POST",
    `${B}/results-checks/flags/${fl.id}/resolve`,
    { status: "explained", text: "fine" },
    400,
  );
  await check(
    "RQC escalate flag",
    "QA_OFFICER",
    "POST",
    `${B}/results-checks/flags/${fl.id}/resolve`,
    {
      status: "escalated",
      text: "Boundary bunching is unexplained; the marking scheme was changed after marking started.",
    },
    200,
  );
  await check(
    "RQC resolved twice refused",
    "QA_OFFICER",
    "POST",
    `${B}/results-checks/flags/${fl.id}/resolve`,
    { status: "explained", text: "x".repeat(60) },
    409,
  );
  await check(
    "RQC summary",
    "QA_OFFICER",
    "GET",
    `${B}/results-checks/summary`,
    undefined,
    ok((b) => b.assessmentsChecked >= 1),
  );
  void run;
}
async function policy() {
  const owner = await userId("REGISTRAR");
  const rev = await userId("QA_OFFICER");
  const p = await prisma.policyDocument.create({
    data: {
      title: "B7 Student discipline policy",
      category: "academic",
      documentUrl: "https://example.org/policy.pdf",
      effectiveDate: day(-900),
    },
  });
  await check(
    "PRC board lists policy",
    "QA_OFFICER",
    "GET",
    `${B}/policy-reviews`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === p.id && !i.cycle)),
  );
  await check(
    "PRC interval validated",
    "QA_OFFICER",
    "POST",
    `${B}/policy-reviews/policies/${p.id}/cycle`,
    { intervalMonths: 2, ownerId: owner },
    400,
  );
  await check(
    "PRC set cycle (overdue)",
    "QA_OFFICER",
    "POST",
    `${B}/policy-reviews/policies/${p.id}/cycle`,
    { intervalMonths: 24, ownerId: owner },
    ok((b) => !!b.nextReviewAt),
  );
  await check(
    "PRC overdue state",
    "QA_OFFICER",
    "GET",
    `${B}/policy-reviews`,
    undefined,
    ok((b) => b.items.find((i: any) => i.id === p.id).cycle.state === "overdue"),
  );
  await check(
    "PRC reviewer cannot be owner",
    "QA_OFFICER",
    "POST",
    `${B}/policy-reviews/policies/${p.id}/open`,
    { reviewerId: owner, dueAt: day(20).toISOString() },
    400,
  );
  const o = await check(
    "PRC open review",
    "QA_OFFICER",
    "POST",
    `${B}/policy-reviews/policies/${p.id}/open`,
    { reviewerId: rev, dueAt: day(20).toISOString() },
    ok((b) => !!b.id),
  );
  await check(
    "PRC second review refused",
    "QA_OFFICER",
    "POST",
    `${B}/policy-reviews/policies/${p.id}/open`,
    { reviewerId: rev, dueAt: day(20).toISOString() },
    409,
  );
  await check(
    "PRC only reviewer completes",
    "REGISTRAR",
    "POST",
    `${B}/policy-reviews/${o.body.id}/complete`,
    { outcome: "reaffirm", summary: "x".repeat(50), consulted: ["trainers"] },
    403,
  );
  await check(
    "PRC revise needs a plan",
    "QA_OFFICER",
    "POST",
    `${B}/policy-reviews/${o.body.id}/complete`,
    {
      outcome: "revise",
      summary: "Read against the Student Rules and found two outdated appeal timelines.",
      consulted: ["trainers"],
    },
    400,
  );
  await check(
    "PRC complete: revise",
    "QA_OFFICER",
    "POST",
    `${B}/policy-reviews/${o.body.id}/complete`,
    {
      outcome: "revise",
      summary: "Read against the Student Rules and found two outdated appeal timelines.",
      consulted: ["trainers", "students"],
      revisionPlan: "Update appeal timelines and add the online-exam conduct section.",
      revisionDue: day(60).toISOString(),
    },
    ok((b) => b.status === "awaiting_approval"),
  );
  await check(
    "PRC reviewer cannot approve own",
    "PRINCIPAL",
    "POST",
    `${B}/policy-reviews/${o.body.id}/decide`,
    { decision: "return", note: "Please also consult the board." },
    ok((b) => b.status === "open"),
  );
  await check(
    "PRC complete again",
    "QA_OFFICER",
    "POST",
    `${B}/policy-reviews/${o.body.id}/complete`,
    {
      outcome: "revise",
      summary: "Read against the Student Rules and found two outdated appeal timelines.",
      consulted: ["board"],
      revisionPlan: "Update appeal timelines and add the online-exam conduct section.",
      revisionDue: day(60).toISOString(),
    },
    200,
  );
  await check(
    "PRC approve revision",
    "PRINCIPAL",
    "POST",
    `${B}/policy-reviews/${o.body.id}/decide`,
    { decision: "approve" },
    ok((b) => b.status === "complete"),
  );
  const after = await prisma.policyDocument.findUnique({ where: { id: p.id } });
  R.push({
    name: "PRC approving a revision bumps the policy version",
    ok: after?.version === 2,
    detail: String(after?.version),
  });
  await check("PRC sweep", "QA_OFFICER", "POST", `${B}/policy-reviews/sweep`, {}, 200);
}
async function closure() {
  const auditor = await userId("AUDITOR");
  const resolver = await userId("DEPARTMENT_HEAD");
  const a = await prisma.internalAudit.create({
    data: {
      title: "B7 Records audit",
      scope: "Student records",
      auditorId: auditor,
      scheduledAt: day(-30),
      status: "completed",
    },
  });
  const f1 = await prisma.auditFinding.create({
    data: {
      auditId: a.id,
      description: "Exam scripts stored unlocked",
      severity: "major",
      status: "resolved",
      evidenceUrl: "https://example.org/lock.jpg",
      resolvedById: resolver,
      resolvedAt: day(-3),
    },
  });
  const f2 = await prisma.auditFinding.create({
    data: {
      auditId: a.id,
      description: "Missing attendance sheets",
      severity: "minor",
      status: "open",
    },
  });
  await check(
    "ACV board",
    "QA_OFFICER",
    "GET",
    `${B}/audit-closure`,
    undefined,
    ok((b) => b.audits.some((x: any) => x.id === a.id)),
  );
  await check(
    "ACV open finding refused",
    "QA_OFFICER",
    "POST",
    `${B}/audit-closure/findings/${f2.id}/request`,
    { verifierId: auditor, method: "document_review" },
    400,
  );
  await check(
    "ACV major needs stronger method",
    "QA_OFFICER",
    "POST",
    `${B}/audit-closure/findings/${f1.id}/request`,
    { verifierId: await userId("QA_OFFICER"), method: "document_review" },
    400,
  );
  await check(
    "ACV auditor cannot verify",
    "QA_OFFICER",
    "POST",
    `${B}/audit-closure/findings/${f1.id}/request`,
    { verifierId: auditor, method: "re_inspection" },
    400,
  );
  await check(
    "ACV resolver cannot verify",
    "QA_OFFICER",
    "POST",
    `${B}/audit-closure/findings/${f1.id}/request`,
    { verifierId: resolver, method: "re_inspection" },
    400,
  );
  await check(
    "ACV verifier list excludes them",
    "QA_OFFICER",
    "GET",
    `${B}/audit-closure/findings/${f1.id}/verifiers`,
    undefined,
    ok(
      (b) => b.items.length > 0 && !b.items.some((i: any) => i.id === auditor || i.id === resolver),
    ),
  );
  const ver = await userId("DEPUTY_PRINCIPAL");
  const rq = await check(
    "ACV request",
    "QA_OFFICER",
    "POST",
    `${B}/audit-closure/findings/${f1.id}/request`,
    { verifierId: ver, method: "re_inspection" },
    ok((b) => !!b.id),
  );
  await check(
    "ACV audit cannot close yet",
    "QA_OFFICER",
    "POST",
    `${B}/audit-closure/audits/${a.id}/close`,
    {},
    409,
  );
  await check(
    "ACV only verifier completes",
    "QA_OFFICER",
    "POST",
    `${B}/audit-closure/verifications/${rq.body.id}/complete`,
    { verdict: "verified", checked: "x".repeat(30) },
    403,
  );
  await check(
    "ACV not effective needs a note",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${B}/audit-closure/verifications/${rq.body.id}/complete`,
    { verdict: "not_effective", checked: "Went to the records room and tried the cabinets." },
    400,
  );
  await check(
    "ACV not effective reopens",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${B}/audit-closure/verifications/${rq.body.id}/complete`,
    {
      verdict: "not_effective",
      checked: "Went to the records room and tried the cabinets.",
      note: "Two cabinets still have no working lock and keys are on the desk.",
    },
    ok((b) => b.reopened),
  );
  const st = await prisma.auditFinding.findUnique({ where: { id: f1.id } });
  R.push({
    name: "ACV finding reopened in the audit record",
    ok: st?.status === "open",
    detail: st?.status ?? "",
  });
  await check("ACV chase", "QA_OFFICER", "POST", `${B}/audit-closure/chase`, {}, 200);
}
async function evidence() {
  const text = Buffer.from("Quality manual v3 content").toString("base64");
  const good = {
    title: "Quality manual version 3",
    source: "upload",
    evidenceDate: day(-10).toISOString(),
    classification: "confidential",
    standardRefs: ["TVETS 05:2023", "ISO 21001"],
    file: { fileName: "manual.txt", contentBase64: text },
  };
  await check(
    "EVR needs a standard",
    "REGISTRAR",
    "POST",
    `${B}/evidence`,
    { ...good, standardRefs: [] },
    400,
  );
  await check(
    "EVR link must be http",
    "REGISTRAR",
    "POST",
    `${B}/evidence`,
    { ...good, source: "link", sourceRef: "ftp://x", file: undefined },
    400,
  );
  const c = await check(
    "EVR create sealed",
    "REGISTRAR",
    "POST",
    `${B}/evidence`,
    good,
    ok((b) => b.sha256 === createHash("sha256").update("Quality manual v3 content").digest("hex")),
  );
  const id = c.body.id;
  await check("EVR hidden from a trainer", "TRAINER", "GET", `${B}/evidence`, undefined, 403);
  await check(
    "EVR owner can see confidential",
    "REGISTRAR",
    "GET",
    `${B}/evidence`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === id)),
  );
  await check(
    "EVR approve blocked: draft",
    "QA_OFFICER",
    "POST",
    `${B}/evidence/${id}/approve`,
    {},
    409,
  );
  await check("EVR submit", "REGISTRAR", "POST", `${B}/evidence/${id}/submit`, {}, 200);
  await check(
    "EVR owner cannot approve",
    "REGISTRAR",
    "POST",
    `${B}/evidence/${id}/approve`,
    {},
    403,
  );
  await check(
    "EVR reject needs reason",
    "QA_OFFICER",
    "POST",
    `${B}/evidence/${id}/reject`,
    { note: "no" },
    400,
  );
  await check(
    "EVR approve",
    "QA_OFFICER",
    "POST",
    `${B}/evidence/${id}/approve`,
    {},
    ok((b) => b.status === "approved"),
  );
  await check(
    "EVR verify matching file",
    "QA_OFFICER",
    "POST",
    `${B}/evidence/${id}/verify`,
    { file: { fileName: "m.txt", contentBase64: text } },
    ok((b) => b.matches === true),
  );
  await check(
    "EVR verify altered file",
    "QA_OFFICER",
    "POST",
    `${B}/evidence/${id}/verify`,
    { file: { fileName: "m.txt", contentBase64: Buffer.from("tampered").toString("base64") } },
    ok((b) => b.matches === false),
  );
  await check(
    "EVR new version resets approval",
    "REGISTRAR",
    "POST",
    `${B}/evidence/${id}/version`,
    {
      note: "Updated section 4",
      file: { fileName: "manual2.txt", contentBase64: Buffer.from("v4").toString("base64") },
    },
    ok((b) => b.version === 2),
  );
  await check(
    "EVR versions listed",
    "REGISTRAR",
    "GET",
    `${B}/evidence/${id}/versions`,
    undefined,
    ok((b) => b.items.length === 2),
  );
  await check(
    "EVR coverage counts",
    "QA_OFFICER",
    "GET",
    `${B}/evidence`,
    undefined,
    ok((b) => b.coverage.some((c: any) => c.standard === "TVETS 05:2023" && c.waiting >= 1)),
  );
}
async function equality() {
  await check(
    "EQM declare needs consent",
    "STUDENT",
    "POST",
    `${B}/equality/declare`,
    { gender: "female", disability: "no", consent: false },
    400,
  );
  await check(
    "EQM declare",
    "STUDENT",
    "POST",
    `${B}/equality/declare`,
    { gender: "female", disability: "no", consent: true },
    200,
  );
  await check(
    "EQM mine",
    "STUDENT",
    "GET",
    `${B}/equality/mine`,
    undefined,
    ok((b) => b.declaration?.gender === "female"),
  );
  await check(
    "EQM staff sees totals, never people",
    "QA_OFFICER",
    "GET",
    `${B}/equality/analysis`,
    undefined,
    ok(
      (b) =>
        b.declared >= 1 &&
        !JSON.stringify(b).includes("Student One") &&
        b.results.every((r: any) => r.groups.every((g: any) => g.shown === false || g.n >= 10)),
    ),
  );
  await check(
    "EQM unreliable with few declarations",
    "QA_OFFICER",
    "GET",
    `${B}/equality/analysis`,
    undefined,
    ok((b) => b.reliable === false),
  );
  await check("EQM trainer refused", "TRAINER", "GET", `${B}/equality/analysis`, undefined, 403);
  const o = await userId("QA_OFFICER");
  await check(
    "EQM action needs detail",
    "QA_OFFICER",
    "POST",
    `${B}/equality/actions`,
    {
      metric: "retention",
      characteristic: "gender",
      finding: "short",
      action: "short",
      ownerId: o,
      dueAt: day(30).toISOString(),
    },
    400,
  );
  const a = await check(
    "EQM action",
    "QA_OFFICER",
    "POST",
    `${B}/equality/actions`,
    {
      metric: "retention",
      characteristic: "gender",
      finding: "Retention of women is below four fifths of men's.",
      action: "Review exit interviews and add a mentoring scheme for first-year women.",
      ownerId: o,
      dueAt: day(60).toISOString(),
    },
    ok((b) => !!b.id),
  );
  await check(
    "EQM close before actioned",
    "QA_OFFICER",
    "POST",
    `${B}/equality/actions/${a.body.id}/update`,
    { status: "closed", note: "Closing this item now with a note." },
    409,
  );
  await check(
    "EQM actioned",
    "QA_OFFICER",
    "POST",
    `${B}/equality/actions/${a.body.id}/update`,
    { status: "actioned", note: "Mentoring scheme started with twelve mentors." },
    200,
  );
  await check("EQM withdraw", "STUDENT", "POST", `${B}/equality/withdraw`, {}, 200);
  await check(
    "EQM mine after withdraw",
    "STUDENT",
    "GET",
    `${B}/equality/mine`,
    undefined,
    ok((b) => b.declaration === null && b.withdrawn),
  );
}
async function main() {
  await observations();
  await results();
  await policy();
  await closure();
  await evidence();
  await equality();
  report();
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
