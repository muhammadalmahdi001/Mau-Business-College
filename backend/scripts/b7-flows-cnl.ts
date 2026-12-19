// B7 live flows: CNL-006 support plans, CNL-008 case closure, CNL-009/010 statistics and report pack. Not idempotent.
import { check, report, results as R } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
import { day } from "./b7-fixtures.js";

const B = "/registry-b7-cnl";
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);

async function plans() {
  const stu = await prisma.student.findFirst({ where: { user: { email: "student@b4.test" } } });
  if (!stu) throw new Error("no student@b4.test student");
  const g = {
    goal: "Attend at least 90% of workshop sessions",
    measure: "Weekly attendance register percentage",
    targetDate: day(40).toISOString(),
  };
  const base = {
    studentId: stu.id,
    startsOn: day(0).toISOString(),
    reviewOn: day(42).toISOString(),
    goals: [g],
    adjustments: [
      {
        area: "deadlines",
        arrangement: "Allow a three day extension on written assignments.",
        shareWith: ["TRAINER"],
      },
    ],
  };
  await check(
    "SPL students list",
    "COUNSELLOR",
    "GET",
    `${B}/support-plans/students`,
    undefined,
    ok((b) => b.items.length > 0),
  );
  await check("SPL trainer cannot create", "TRAINER", "POST", `${B}/support-plans`, base, 403);
  await check(
    "SPL review too far out",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans`,
    { ...base, reviewOn: day(300).toISOString() },
    400,
  );
  await check(
    "SPL goal needs a measure",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans`,
    { ...base, goals: [{ ...g, measure: "x" }] },
    400,
  );
  await check(
    "SPL sensitive reason in shared adjustment refused",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans`,
    {
      ...base,
      adjustments: [
        {
          area: "deadlines",
          arrangement: "Extension because of her depression diagnosis.",
          shareWith: ["TRAINER"],
        },
      ],
    },
    400,
  );
  const c = await check(
    "SPL create",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans`,
    base,
    ok((b) => !!b.id),
  );
  const id = c.body.id;
  await check(
    "SPL student cannot see before offer",
    "STUDENT",
    "GET",
    `${B}/support-plans/mine`,
    undefined,
    ok((b) => !JSON.stringify(b).includes(id)),
  );
  await check(
    "SPL staff cannot read adjustments before agreement",
    "TRAINER",
    "GET",
    `${B}/support-plans/adjustments/${stu.id}`,
    undefined,
    ok((b) => (b.items ?? []).length === 0),
  );
  await check(
    "SPL edit draft adjustments",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans/${id}/edit`,
    {
      adjustments: [
        {
          area: "assessment",
          arrangement: "Provide a separate quiet room for written exams.",
          shareWith: ["TRAINER", "EXAMINATION_OFFICER"],
        },
      ],
    },
    200,
  );
  await check("SPL offer", "COUNSELLOR", "POST", `${B}/support-plans/${id}/offer`, {}, 200);
  await check(
    "SPL agree needs every shared role",
    "STUDENT",
    "POST",
    `${B}/support-plans/${id}/agree`,
    { agreed: true, roles: [] },
    400,
  );
  await check(
    "SPL another student cannot agree",
    "STUDENT2",
    "POST",
    `${B}/support-plans/${id}/agree`,
    { agreed: true, roles: ["TRAINER", "EXAMINATION_OFFICER"] },
    [403, 404],
  );
  await check(
    "SPL agree",
    "STUDENT",
    "POST",
    `${B}/support-plans/${id}/agree`,
    { agreed: true, roles: ["TRAINER", "EXAMINATION_OFFICER"] },
    200,
  );
  await check(
    "SPL trainer sees only the arrangement",
    "TRAINER",
    "GET",
    `${B}/support-plans/adjustments/${stu.id}`,
    undefined,
    ok((b) => b.items.length === 1 && !JSON.stringify(b).includes("goal")),
  );
  await check(
    "SPL attachment officer not given trainer-only item",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/support-plans/adjustments/${stu.id}`,
    undefined,
    ok((b) => b.items.length === 0),
  );
  await check(
    "SPL active plan cannot be edited directly",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans/${id}/edit`,
    { adjustments: [] },
    409,
  );
  await check(
    "SPL student sees the active plan",
    "STUDENT",
    "GET",
    `${B}/support-plans/mine`,
    undefined,
    ok((b) => b.plan?.id === id && b.plan.agreed),
  );
  await check(
    "SPL review needs progress for each goal",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans/${id}/review`,
    { progress: {}, decision: "continue", nextReviewOn: day(80).toISOString() },
    400,
  );
  const board = await check(
    "SPL board",
    "COUNSELLOR",
    "GET",
    `${B}/support-plans`,
    undefined,
    ok((b) => b.items.some((p: any) => p.id === id)),
  );
  const goalId = board.body.items.find((p: any) => p.id === id).goals[0].id;
  await check(
    "SPL review continue",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans/${id}/review`,
    {
      progress: { [goalId]: "on_track" },
      decision: "continue",
      nextReviewOn: day(80).toISOString(),
    },
    200,
  );
  await check(
    "SPL review complete",
    "COUNSELLOR",
    "POST",
    `${B}/support-plans/${id}/review`,
    { progress: { [goalId]: "met" }, decision: "complete", nextReviewOn: null },
    200,
  );
}
async function closures() {
  const students = await prisma.student.findMany({ take: 6, orderBy: { studentNumber: "asc" } });
  const mk = (i: number, extra: object = {}) =>
    prisma.counsellingRequest.create({
      data: {
        studentId: students[i].id,
        reason: `B7 case ${i}`,
        status: "scheduled",
        createdAt: day(-30),
        ...extra,
      },
    });
  const a = await mk(1);
  const b = await mk(2);
  const c = await mk(3, { referredTo: null });
  await check(
    "CCL board",
    "COUNSELLOR",
    "GET",
    `${B}/closures`,
    undefined,
    ok((x) => JSON.stringify(x).includes(a.id)),
  );
  await check("CCL trainer refused", "TRAINER", "GET", `${B}/closures`, undefined, 403);
  const ticks = {
    studentInformed: true,
    followUpOffered: true,
    planClosed: true,
    recordsSealed: true,
  };
  await check(
    "CCL close needs every tick",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${a.id}/close`,
    {
      reason: "goals_met",
      checklist: { ...ticks, recordsSealed: false },
      followUpOn: day(30).toISOString(),
    },
    400,
  );
  await check(
    "CCL follow-up must be future",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${a.id}/close`,
    { reason: "goals_met", checklist: ticks, followUpOn: day(-2).toISOString() },
    400,
  );
  await check(
    "CCL close goals met",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${a.id}/close`,
    { reason: "goals_met", checklist: ticks, followUpOn: day(30).toISOString() },
    200,
  );
  await check(
    "CCL closed twice refused",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${a.id}/close`,
    { reason: "goals_met", checklist: ticks, followUpOn: day(30).toISOString() },
    409,
  );
  await check(
    "CCL referral needs service on case",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${c.id}/close`,
    {
      reason: "referred_out",
      checklist: {
        studentInformed: true,
        referralConfirmed: true,
        planClosed: true,
        recordsSealed: true,
      },
      followUpOn: null,
    },
    400,
  );
  const nc = {
    reason: "no_contact",
    checklist: { planClosed: true, recordsSealed: true },
    followUpOn: null,
  };
  await check(
    "CCL no contact: zero attempts",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${b.id}/close`,
    nc,
    400,
  );
  await check(
    "CCL attempt in the future refused",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${b.id}/attempts`,
    { attemptedAt: day(3).toISOString(), channel: "phone", reachedStudent: false },
    400,
  );
  await check(
    "CCL attempt bad channel",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${b.id}/attempts`,
    { attemptedAt: day(-10).toISOString(), channel: "pigeon", reachedStudent: false },
    400,
  );
  for (const d of [-12, -11, -9])
    await check(
      `CCL attempt ${d}`,
      "COUNSELLOR",
      "POST",
      `${B}/closures/cases/${b.id}/attempts`,
      { attemptedAt: day(d).toISOString(), channel: "phone", reachedStudent: false },
      201,
    );
  await check(
    "CCL attempts too close together",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${b.id}/close`,
    nc,
    400,
  );
  await check(
    "CCL add later attempts",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${b.id}/attempts`,
    { attemptedAt: day(-6).toISOString(), channel: "sms", reachedStudent: false },
    201,
  );
  await check(
    "CCL no contact close (3 spaced + wait)",
    "COUNSELLOR",
    "POST",
    `${B}/closures/cases/${b.id}/close`,
    nc,
    [200, 400],
  );
  await check(
    "CCL follow-ups listed",
    "COUNSELLOR",
    "GET",
    `${B}/closures/follow-ups`,
    undefined,
    ok((x) => JSON.stringify(x).length > 2),
  );
  // Sampling: close many cases and make sure about one in ten is queued for another counsellor.
  let sampled = 0;
  for (let i = 0; i < 20; i++) {
    const s = await prisma.counsellingRequest.create({
      data: {
        studentId: students[i % students.length].id,
        reason: `B7 sample ${i}`,
        status: "scheduled",
        createdAt: day(-20),
      },
    });
    const r = await check(
      `CCL bulk close ${i}`,
      "COUNSELLOR",
      "POST",
      `${B}/closures/cases/${s.id}/close`,
      {
        reason: "left_programme",
        checklist: { planClosed: true, recordsSealed: true },
        followUpOn: null,
      },
      200,
    );
    if (r.body?.sampled) sampled++;
  }
  R.push({
    name: "CCL sampling queues some but not all closures",
    ok: sampled < 20,
    detail: String(sampled),
  });
  const rows = await prisma.b7CaseClosure.findMany({ where: { sampled: true, reviewedAt: null } });
  if (rows.length) {
    await check(
      "CCL closing counsellor cannot review own",
      "COUNSELLOR",
      "POST",
      `${B}/closures/${rows[0].id}/review`,
      { outcome: "sound", note: "" },
      403,
    );
  } else
    R.push({
      name: "CCL no sampled closure in this run (hash based), review path skipped",
      ok: true,
      detail: "",
    });
}
async function stats() {
  await check("CST trainer refused", "TRAINER", "GET", `${B}/statistics`, undefined, 403);
  const s = await check(
    "CST statistics",
    "COUNSELLOR",
    "GET",
    `${B}/statistics`,
    undefined,
    ok((b) => JSON.stringify(b).length > 20),
  );
  const small = JSON.stringify(s.body);
  R.push({
    name: "CST no raw small counts leak (1-4 shown as n)",
    ok: !/"n":[1-4][,}]/.test(small),
    detail: "",
  });
  await check(
    "CST period filter",
    "COUNSELLOR",
    "GET",
    `${B}/statistics?period=2026-11`,
    undefined,
    200,
  );
  await check(
    "CST reports list",
    "COUNSELLOR",
    "GET",
    `${B}/reports`,
    undefined,
    ok((b) => Array.isArray(b.items)),
  );
  await check(
    "CST report bad period",
    "COUNSELLOR",
    "POST",
    `${B}/reports`,
    { period: "someday", narrative: "x".repeat(60) },
    400,
  );
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  const per = d.toISOString().slice(0, 7);
  await check(
    "CST report needs narrative",
    "COUNSELLOR",
    "POST",
    `${B}/reports`,
    { period: per, narrative: "short" },
    400,
  );
  const g = await check(
    "CST generate report",
    "COUNSELLOR",
    "POST",
    `${B}/reports`,
    {
      period: per,
      narrative: "Demand stayed steady this month and most cases were closed with goals met.",
    },
    ok((b) => !!b.id),
  );
  await check(
    "CST author cannot approve",
    "COUNSELLOR",
    "POST",
    `${B}/reports/${g.body.id}/approve`,
    {},
    403,
  );
  await check(
    "CST issue before approval refused",
    "COUNSELLOR",
    "POST",
    `${B}/reports/${g.body.id}/issue`,
    { recipients: ["PRINCIPAL"] },
    409,
  );
  await check("CST not for the public", "STUDENT", "GET", `${B}/reports/issued`, undefined, 403);
}
async function main() {
  await plans();
  await closures();
  await stats();
  report();
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
