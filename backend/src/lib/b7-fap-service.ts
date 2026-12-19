// B7 TVC-033 finance-based LMS access policy: rules are written by finance, approved by someone else, then decide each learner's access.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-fap-rules.js";

export const WORK = [
  "FINANCE_OFFICER",
  "REGISTRAR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const APPROVE = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const READ = [...WORK, "QA_OFFICER", "AUDITOR"] as const;
const toPolicy = (
  p: Awaited<ReturnType<typeof prisma.b7AccessPolicy.findMany>>[number],
): R.Policy => ({
  id: p.id,
  name: p.name,
  scope: p.scope,
  scopeRef: p.scopeRef,
  activities: p.activities,
  minPaidPercent: p.minPaidPercent,
  graceDays: p.graceDays,
  allowPlan: p.allowPlan,
  allowSponsored: p.allowSponsored,
  action: p.action,
  priority: p.priority,
  status: p.status,
  effectiveFrom: p.effectiveFrom,
  effectiveTo: p.effectiveTo,
});

export async function board(actor: Actor) {
  may(READ, actor, "Access policy is for finance and senior staff.");
  const rows = await prisma.b7AccessPolicy.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
  const progs = await prisma.programme.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const courses = await prisma.course.findMany({
    where: { publishedAt: { not: null } },
    select: { id: true, title: true },
    orderBy: { title: "asc" },
    take: 300,
  });
  const who = await people(rows.flatMap((r) => [r.createdById, r.approvedById]));
  const policies = rows.map(toPolicy);
  const recent = await prisma.b7AccessDecision.groupBy({
    by: ["outcome"],
    where: { at: { gte: new Date(Date.now() - 7 * 86_400_000) }, simulated: false },
    _count: { _all: true },
  });
  return {
    activities: R.ACTIVITIES,
    actions: R.ACTIONS,
    scopes: R.SCOPES,
    programmes: progs.map((p) => ({ id: p.id, label: p.name })),
    courses: courses.map((c) => ({ id: c.id, label: c.title })),
    canWrite: (WORK as readonly string[]).includes(actor.role),
    canApprove: (APPROVE as readonly string[]).includes(actor.role),
    week: Object.fromEntries(recent.map((r) => [r.outcome, r._count._all])),
    items: rows.map((r, i) => ({
      id: r.id,
      name: r.name,
      scope: r.scope,
      scopeLabel:
        r.scope === "programme"
          ? progs.find((p) => p.id === r.scopeRef)?.name
          : r.scope === "course"
            ? courses.find((c) => c.id === r.scopeRef)?.title
            : "Whole college",
      activities: r.activities,
      minPaidPercent: r.minPaidPercent,
      graceDays: r.graceDays,
      allowPlan: r.allowPlan,
      allowSponsored: r.allowSponsored,
      action: r.action,
      priority: r.priority,
      status: r.status,
      effectiveFrom: r.effectiveFrom,
      effectiveTo: r.effectiveTo,
      author: nameOf(who, r.createdById),
      authorId: r.createdById,
      approvedBy: r.approvedById ? nameOf(who, r.approvedById) : null,
      conflicts: r.status === "active" ? R.conflicts(policies[i], policies).map((c) => c.name) : [],
    })),
  };
}
type Draft = {
  name: string;
  scope: string;
  scopeRef: string | null;
  activities: string[];
  minPaidPercent: number;
  graceDays: number;
  allowPlan: boolean;
  allowSponsored: boolean;
  action: string;
  priority: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
};
export async function save(actor: Actor, d: Draft, id?: string) {
  may(WORK, actor, "Only finance or senior staff write policies.");
  const bad = R.policyProblem(d);
  if (bad) fail(400, bad);
  if (id) {
    const cur = await prisma.b7AccessPolicy.findUnique({ where: { id } });
    if (!cur) fail(404, "Policy not found.");
    if (cur.status !== "draft")
      fail(409, "Only a draft can be edited. Retire the policy and write a new one.");
    await prisma.b7AccessPolicy.update({ where: { id }, data: d });
    return { id };
  }
  const row = await prisma.b7AccessPolicy.create({ data: { ...d, createdById: actor.id } });
  await audit(actor, "FAP_DRAFT", "B7AccessPolicy", row.id);
  return { id: row.id };
}
export async function submit(actor: Actor, id: string) {
  may(WORK, actor, "Only finance or senior staff submit policies.");
  const p = await prisma.b7AccessPolicy.findUnique({ where: { id } });
  if (!p || p.status !== "draft") fail(409, "Only a draft can be submitted.");
  await prisma.b7AccessPolicy.update({
    where: { id },
    data: { status: "pending", submittedAt: new Date() },
  });
  const to = await prisma.user.findMany({
    where: {
      role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL"] as never[] },
      isActive: true,
      id: { not: p.createdById },
    },
    select: { id: true },
  });
  await notify(
    to.map((u) => u.id),
    "An access policy needs approval",
    `“${p.name}” is waiting for a decision.`,
  );
  return { status: "pending" };
}
export async function decide(actor: Actor, id: string, approve: boolean, note: string) {
  may(APPROVE, actor, "Only the Principal or Deputy Principal approve a policy.");
  const p = await prisma.b7AccessPolicy.findUnique({ where: { id } });
  if (!p || p.status !== "pending") fail(409, "This policy is not waiting for approval.");
  if (!approve) {
    if (note.trim().length < 15) fail(400, "Say why it is returned in at least 15 characters.");
    await prisma.b7AccessPolicy.update({ where: { id }, data: { status: "draft" } });
    await notify([p.createdById], "An access policy was returned", note.trim());
    return { status: "draft" };
  }
  const bad = R.approveProblem(p.createdById, actor.id);
  if (bad) fail(403, bad);
  const all = (await prisma.b7AccessPolicy.findMany({ where: { status: "active" } })).map(toPolicy);
  const clash = R.conflicts({ ...toPolicy(p), status: "active" }, all);
  if (clash.length)
    fail(
      409,
      `This clashes with “${clash[0].name}” (same target and priority). Change the priority or dates.`,
    );
  await prisma.b7AccessPolicy.update({
    where: { id },
    data: { status: "active", approvedById: actor.id, approvedAt: new Date() },
  });
  await audit(actor, "FAP_APPROVE", "B7AccessPolicy", id);
  return { status: "active" };
}
export async function retire(actor: Actor, id: string) {
  may(APPROVE, actor, "Only the Principal or Deputy Principal retire a policy.");
  const p = await prisma.b7AccessPolicy.findUnique({ where: { id } });
  if (!p || !["active", "draft", "pending"].includes(p.status)) fail(409, "Nothing to retire.");
  await prisma.b7AccessPolicy.update({
    where: { id },
    data: { status: "retired", effectiveTo: new Date() },
  });
  await audit(actor, "FAP_RETIRE", "B7AccessPolicy", id);
  return { status: "retired" };
}
export async function facts(
  studentId: string,
  courseId: string | null,
  activity: string,
): Promise<R.Facts> {
  const st = await prisma.student.findUnique({
    where: { id: studentId },
    select: { programmeId: true, userId: true },
  });
  if (!st) fail(404, "Student not found.");
  const [invs, sch, holds] = await Promise.all([
    prisma.invoice.findMany({
      where: { studentId },
      include: { installmentPlans: { include: { items: true } } },
    }),
    prisma.scholarship.findMany({ where: { studentId } }),
    prisma.financialHold.count({ where: { studentId, releasedAt: null } }),
  ]);
  const now = new Date();
  const planOk = invs.some((i) =>
    i.installmentPlans.some(
      (p) => p.items.length > 0 && p.items.every((it) => it.paidAt || it.dueDate >= now),
    ),
  );
  return {
    courseId,
    programmeId: st.programmeId,
    activity,
    now,
    invoices: invs.map((i) => ({
      amountDue: Number(i.amountDue),
      amountPaid: Number(i.amountPaid),
      dueDate: i.dueDate,
    })),
    sponsoredAmount: sch.reduce((a, s) => a + Number(s.amount), 0),
    hasPlanInGoodStanding: planOk,
    hasHold: holds > 0,
    exempt: false,
  };
}
export async function check(
  studentId: string,
  courseId: string | null,
  activity: string,
  simulated: boolean,
) {
  const f = await facts(studentId, courseId, activity);
  const policies = (await prisma.b7AccessPolicy.findMany({ where: { status: "active" } })).map(
    toPolicy,
  );
  const d = R.decide(policies, f);
  await prisma.b7AccessDecision.create({
    data: {
      studentId,
      courseId,
      activity,
      policyId: d.policyId,
      outcome: d.outcome,
      reason: d.reason,
      simulated,
    },
  });
  return d;
}
/** Staff what-if: what would this learner be allowed to do right now? */
export async function simulate(actor: Actor, studentId: string, courseId: string | null) {
  may(READ, actor, "Access policy is for finance and senior staff.");
  const out = [] as { activity: string; label: string; outcome: string; reason: string }[];
  for (const a of R.ACTIVITIES) {
    const d = await check(studentId, courseId, a.id, true);
    out.push({ activity: a.id, label: a.label, outcome: d.outcome, reason: d.reason });
  }
  const f = await facts(studentId, courseId, "view_content");
  return {
    items: out,
    paidPercent: R.paidPercent(f, 0),
    hasPlan: f.hasPlanInGoodStanding,
    hasHold: f.hasHold,
  };
}
export async function mine(actor: Actor, courseId: string | null, activity: string) {
  const s = await prisma.student.findFirst({ where: { userId: actor.id }, select: { id: true } });
  if (!s) fail(403, "This check is for students.");
  if (!R.ACTIVITIES.some((a) => a.id === activity)) fail(400, "Unknown activity.");
  const d = await check(s.id, courseId, activity, false);
  return {
    outcome: d.outcome,
    reason:
      d.outcome === "allow"
        ? null
        : "Your fees need attention. Please see the finance office or open Fees to pay or set up an instalment plan.",
  };
}
export async function students(actor: Actor, q: string) {
  may(READ, actor, "Access policy is for finance and senior staff.");
  const rows = await prisma.student.findMany({
    where: q.trim()
      ? {
          OR: [
            { fullName: { contains: q.trim(), mode: "insensitive" } },
            { studentNumber: { contains: q.trim(), mode: "insensitive" } },
          ],
        }
      : {},
    select: { id: true, fullName: true, studentNumber: true },
    take: 25,
    orderBy: { fullName: "asc" },
  });
  return { items: rows.map((s) => ({ id: s.id, label: `${s.fullName} (${s.studentNumber})` })) };
}
