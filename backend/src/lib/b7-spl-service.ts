// B7 CNL-006 student support plans (RESTRICTED-COUNSELLING). Counsellors write plans; students agree and choose who sees the adjustments.
// Audit entries and notifications carry ids and neutral wording only, never goals or arrangements.
import { randomUUID } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode, clean } from "./b6-util.js";
import * as R from "./b7-spl-rules.js";

export const COUNSEL = ["COUNSELLOR"] as const;
const LEAD = ["COUNSELLOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"] as const;
const NEUTRAL = "Student support";

const goalsOf = (j: unknown) => (Array.isArray(j) ? (j as R.Goal[]) : []);
const adjOf = (j: unknown) => (Array.isArray(j) ? (j as R.Adjustment[]) : []);

export async function students(actor: Actor, q: string) {
  may(COUNSEL, actor, "Only counsellors choose a student for a plan.");
  const rows = await prisma.student.findMany({
    where: q.trim()
      ? {
          OR: [
            { fullName: { contains: q.trim(), mode: "insensitive" } },
            { studentNumber: { contains: q.trim(), mode: "insensitive" } },
          ],
        }
      : {},
    select: {
      id: true,
      fullName: true,
      studentNumber: true,
      programme: { select: { name: true } },
    },
    take: 25,
    orderBy: { fullName: "asc" },
  } as never);
  return {
    items: (
      rows as never as {
        id: string;
        fullName: string;
        studentNumber: string;
        programme: { name: string };
      }[]
    ).map((s) => ({
      id: s.id,
      label: `${s.fullName} (${s.studentNumber})`,
      programme: s.programme?.name ?? "",
    })),
  };
}
export async function board(actor: Actor) {
  may(COUNSEL, actor, "Support plans are visible to counsellors.");
  const now = new Date();
  const plans = await prisma.b7SupportPlan.findMany({
    where: { counsellorId: actor.id, status: { in: ["draft", "active"] } },
    orderBy: { reviewOn: "asc" },
    take: 200,
  });
  const stu = await prisma.student.findMany({
    where: { id: { in: plans.map((p) => p.studentId) } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const done = await prisma.b7SupportPlan.count({
    where: { counsellorId: actor.id, status: { in: ["completed", "ended"] } },
  });
  return {
    areas: R.AREAS,
    shareRoles: R.SHARE_ROLES,
    decisions: R.DECISIONS,
    maxWeeks: R.MAX_WEEKS,
    tally: {
      active: plans.filter((p) => p.status === "active").length,
      drafts: plans.filter((p) => p.status === "draft").length,
      overdue: plans.filter(
        (p) => p.status === "active" && R.reviewState(p.reviewOn, now) === "overdue",
      ).length,
      finished: done,
    },
    items: plans.map((p) => {
      const s = stu.find((x) => x.id === p.studentId);
      return {
        id: p.id,
        code: p.code,
        student: s ? `${s.fullName} (${s.studentNumber})` : "Student",
        status: p.status,
        startsOn: p.startsOn,
        reviewOn: p.reviewOn,
        review: p.status === "active" ? R.reviewState(p.reviewOn, now) : "none",
        goals: goalsOf(p.goals),
        adjustments: adjOf(p.adjustments),
        studentAgreed: p.studentAgreed,
        consentRoles: p.consentRoles,
        needsConsent: R.needsConsent(adjOf(p.adjustments)),
      };
    }),
  };
}
type Draft = {
  studentId: string;
  startsOn: Date;
  reviewOn: Date;
  goals: Omit<R.Goal, "id" | "state">[];
  adjustments: Omit<R.Adjustment, "id">[];
};
const withIds = (d: Draft) => ({
  goals: d.goals.map((g) => ({
    ...g,
    id: randomUUID().slice(0, 8),
    state: "not_started",
    goal: clean(g.goal),
    measure: clean(g.measure),
  })),
  adjustments: d.adjustments.map((a) => ({
    ...a,
    id: randomUUID().slice(0, 8),
    arrangement: clean(a.arrangement),
  })),
});
export async function create(actor: Actor, d: Draft) {
  may(COUNSEL, actor, "Only counsellors write support plans.");
  const stu = await prisma.student.findUnique({
    where: { id: d.studentId },
    select: { id: true, userId: true },
  });
  if (!stu) fail(404, "Student not found.");
  if (
    await prisma.b7SupportPlan.findFirst({
      where: { studentId: d.studentId, status: { in: ["draft", "active"] } },
    })
  )
    fail(409, "This student already has a live support plan.");
  const x = withIds(d);
  const bad = R.planProblem({ startsOn: d.startsOn, reviewOn: d.reviewOn, ...x }, new Date());
  if (bad) fail(400, bad);
  for (const a of x.adjustments) {
    const l = R.leaks(a);
    if (l) fail(400, l);
  }
  const code = await nextCode("b7SupportPlan", "SPL");
  const row = await prisma.b7SupportPlan.create({
    data: {
      code,
      studentId: d.studentId,
      counsellorId: actor.id,
      startsOn: d.startsOn,
      reviewOn: d.reviewOn,
      goals: x.goals,
      adjustments: x.adjustments,
    },
  });
  await audit(actor, "SPL_CREATE", "B7SupportPlan", row.id);
  return { id: row.id, code };
}
/** Offer the plan to the student: they must read and agree before it becomes active. */
export async function offer(actor: Actor, id: string) {
  may(COUNSEL, actor, "Only counsellors offer plans.");
  const p = await prisma.b7SupportPlan.findUnique({ where: { id } });
  if (!p || p.counsellorId !== actor.id) fail(404, "Plan not found.");
  if (p.status !== "draft" || p.offeredAt) fail(409, "This plan has already been offered.");
  await prisma.b7SupportPlan.update({ where: { id }, data: { offeredAt: new Date() } });
  const s = await prisma.student.findUnique({
    where: { id: p.studentId },
    select: { userId: true },
  });
  await notify([s?.userId], NEUTRAL, "You have a plan waiting in your student portal.");
  await audit(actor, "SPL_OFFER", "B7SupportPlan", id);
  return { offered: true };
}
/** Student's own view. Nothing here is sent to anyone else. */
export async function mine(actor: Actor) {
  const s = await prisma.student.findFirst({ where: { userId: actor.id }, select: { id: true } });
  if (!s) fail(403, "This page is for students.");
  const p = await prisma.b7SupportPlan.findFirst({
    where: { studentId: s.id, status: { in: ["draft", "active"] }, offeredAt: { not: null } },
    orderBy: { createdAt: "desc" },
  });
  if (!p) return { plan: null };
  const who = await people([p.counsellorId]);
  return {
    shareRoles: R.SHARE_ROLES,
    plan: {
      id: p.id,
      code: p.code,
      status: p.status,
      counsellor: nameOf(who, p.counsellorId),
      startsOn: p.startsOn,
      reviewOn: p.reviewOn,
      goals: goalsOf(p.goals),
      adjustments: adjOf(p.adjustments),
      agreed: p.studentAgreed,
      consentRoles: p.consentRoles,
    },
  };
}
export async function agree(actor: Actor, id: string, roles: string[], agreed: boolean) {
  const s = await prisma.student.findFirst({ where: { userId: actor.id }, select: { id: true } });
  if (!s) fail(403, "This page is for students.");
  const p = await prisma.b7SupportPlan.findUnique({ where: { id } });
  if (!p || p.studentId !== s.id || !p.offeredAt) fail(404, "Plan not found.");
  if (!["draft", "active"].includes(p.status)) fail(409, "This plan is finished.");
  if (!agreed) {
    await prisma.b7SupportPlan.update({
      where: { id },
      data: { studentAgreed: false, consentRoles: [], status: "draft", agreedAt: null },
    });
    await notify([p.counsellorId], NEUTRAL, "A student has asked to talk about their plan.");
    return { agreed: false };
  }
  const bad = R.agreeProblem(roles, adjOf(p.adjustments));
  if (bad) fail(400, bad);
  const keep = roles.filter((r) => R.SHARE_ROLES.some((x) => x.id === r));
  await prisma.b7SupportPlan.update({
    where: { id },
    data: { studentAgreed: true, agreedAt: new Date(), consentRoles: keep, status: "active" },
  });
  await notify([p.counsellorId], NEUTRAL, "A plan was agreed.");
  await audit(actor, "SPL_AGREE", "B7SupportPlan", id);
  return { agreed: true };
}
/** A staff member sees only the adjustments the student agreed to share with their role. */
export async function adjustmentsFor(actor: Actor, studentId: string) {
  may(
    R.SHARE_ROLES.map((r) => r.id),
    actor,
    "Your role does not receive support adjustments.",
  );
  const plans = await prisma.b7SupportPlan.findMany({
    where: { studentId, status: "active", studentAgreed: true },
  });
  const items = plans.flatMap((p) => R.visibleTo(actor.role, p.consentRoles, adjOf(p.adjustments)));
  if (items.length) await audit(actor, "SPL_SHARED_VIEW", "Student", studentId);
  return { items };
}
export async function review(
  actor: Actor,
  id: string,
  i: { progress: Record<string, string>; decision: string; nextReviewOn: Date | null },
) {
  may(COUNSEL, actor, "Only counsellors review plans.");
  const p = await prisma.b7SupportPlan.findUnique({ where: { id } });
  if (!p || p.counsellorId !== actor.id) fail(404, "Plan not found.");
  if (p.status !== "active") fail(409, "Only an active plan can be reviewed.");
  const goals = goalsOf(p.goals);
  const bad = R.reviewProblem({ ...i, goals, now: new Date() });
  if (bad) fail(400, bad);
  const upd = goals.map((g) => ({ ...g, state: i.progress[g.id] ?? g.state }));
  await prisma.b7SupportPlanReview.create({
    data: {
      planId: id,
      reviewedById: actor.id,
      progress: i.progress,
      decision: i.decision,
      nextReviewOn: i.nextReviewOn,
    },
  });
  const finished = i.decision === "complete" || i.decision === "end";
  await prisma.b7SupportPlan.update({
    where: { id },
    data: {
      goals: upd,
      status: finished ? (i.decision === "complete" ? "completed" : "ended") : "active",
      reviewOn: i.nextReviewOn ?? p.reviewOn,
      ...(i.decision === "adjust"
        ? { studentAgreed: false, agreedAt: null, consentRoles: [], status: "draft" }
        : {}),
    },
  });
  await audit(actor, "SPL_REVIEW", "B7SupportPlan", id, { decision: i.decision });
  return {
    decision: i.decision,
    status: finished
      ? i.decision === "complete"
        ? "completed"
        : "ended"
      : i.decision === "adjust"
        ? "draft"
        : "active",
  };
}
export async function editAdjustments(
  actor: Actor,
  id: string,
  adjustments: Omit<R.Adjustment, "id">[],
  goals?: Omit<R.Goal, "id" | "state">[],
) {
  may(COUNSEL, actor, "Only counsellors edit plans.");
  const p = await prisma.b7SupportPlan.findUnique({ where: { id } });
  if (!p || p.counsellorId !== actor.id) fail(404, "Plan not found.");
  if (p.status !== "draft")
    fail(409, "Only a draft plan can be edited. Use a review to change an active plan.");
  const x = withIds({
    studentId: p.studentId,
    startsOn: p.startsOn,
    reviewOn: p.reviewOn,
    goals: goals ?? goalsOf(p.goals),
    adjustments,
  });
  const bad = R.planProblem({ startsOn: p.startsOn, reviewOn: p.reviewOn, ...x }, new Date());
  if (bad) fail(400, bad);
  for (const a of x.adjustments) {
    const l = R.leaks(a);
    if (l) fail(400, l);
  }
  await prisma.b7SupportPlan.update({
    where: { id },
    data: { adjustments: x.adjustments, ...(goals ? { goals: x.goals } : {}) },
  });
  return { saved: true };
}
export const LEADS = LEAD;
