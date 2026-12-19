// A34 TRN030 — learning-support referrals: a trainer refers a learner (reason, category, urgency); support staff acknowledge, work and close it with an outcome; breaches of the response time are flagged. Reading a referral is a sensitive-record read (TRN050): the referring trainer always may.
import { prisma } from "./prisma.js";
import {
  referralBreaches,
  referralDueHours,
  referralProblem,
  referralTransitionProblem,
} from "./a34-trn-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { requireAccess } from "./sensitive-record-access-service.js";
import { canViewCourseAsStaff } from "./course-access.js";

type Actor = { id: string; role: string };
const SUPPORT = [
  "COUNSELLOR",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "DEPARTMENT_HEAD",
];
export async function createReferral(
  input: {
    studentId: string;
    courseId?: string | null;
    category: string;
    reason: string;
    urgency?: string;
  },
  actor: Actor,
) {
  const stu = await prisma.student.findUnique({
    where: { id: input.studentId },
    select: { id: true, userId: true },
  });
  if (!stu) return fail(404, "Learner not found.");
  if (input.courseId) {
    if (!(await canViewCourseAsStaff(actor, input.courseId)))
      fail(403, "You don't teach this course.");
    const c = await prisma.course.findUnique({
      where: { id: input.courseId },
      select: { unitId: true },
    });
    if (
      !c ||
      !(await prisma.enrollment.findFirst({
        where: { studentId: stu.id, unitId: c.unitId },
        select: { id: true },
      }))
    )
      fail(409, "That learner isn't enrolled in this course.");
  }
  const open = await prisma.supportReferral.count({
    where: { studentId: stu.id, status: { not: "closed" } },
  });
  const bad = referralProblem({
    category: input.category,
    reason: input.reason,
    urgency: input.urgency ?? "normal",
    openForStudent: open,
  });
  if (bad) fail(400, bad);
  const row = await prisma.supportReferral.create({
    data: {
      studentId: stu.id,
      trainerUserId: actor.id,
      courseId: input.courseId ?? null,
      category: input.category,
      reason: input.reason.trim(),
      urgency: input.urgency ?? "normal",
    },
  });
  for (const u of await prisma.user.findMany({
    where: { role: "COUNSELLOR", isActive: true },
    select: { id: true },
    take: 20,
  }))
    await notify(
      u.id,
      `${row.urgency === "urgent" ? "URGENT " : ""}Learning-support referral`,
      input.category.replace(/_/g, " "),
    );
  await audit(actor.id, "SUPPORT_REFERRAL_CREATED", "SupportReferral", row.id, {
    studentId: stu.id,
    category: input.category,
    urgency: row.urgency,
  });
  return row;
}
export async function updateReferral(id: string, to: string, outcome: string | null, actor: Actor) {
  if (!SUPPORT.includes(actor.role))
    fail(403, "Only learner-support staff can progress a referral.");
  const r = await prisma.supportReferral.findUnique({ where: { id } });
  if (!r) return fail(404, "Referral not found.");
  const bad = referralTransitionProblem(r.status, to, outcome);
  if (bad) fail(409, bad);
  const row = await prisma.supportReferral.update({
    where: { id },
    data: {
      status: to,
      assignedToId: r.assignedToId ?? actor.id,
      updatedAt: new Date(),
      ...(to === "closed" ? { outcome: outcome!.trim(), closedAt: new Date() } : {}),
    },
  });
  await notify(
    r.trainerUserId,
    `Referral ${to.replace("_", " ")}`,
    to === "closed" ? outcome!.trim() : "Your referral is being looked at.",
  );
  await audit(actor.id, "SUPPORT_REFERRAL_UPDATED", "SupportReferral", id, { from: r.status, to });
  return row;
}
export async function myReferrals(actor: Actor) {
  return prisma.supportReferral.findMany({
    where: { trainerUserId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
export async function supportQueue(actor: Actor) {
  if (!SUPPORT.includes(actor.role)) fail(403, "You can't see the support queue.");
  const rows = await prisma.supportReferral.findMany({
    where: { status: { not: "closed" } },
    orderBy: [{ urgency: "desc" }, { createdAt: "asc" }],
    take: 200,
  });
  const now = new Date();
  return {
    breached: referralBreaches(rows, now),
    queue: rows.map((r) => ({
      ...r,
      dueBy: new Date(r.createdAt.getTime() + referralDueHours(r.urgency) * 3_600_000),
    })),
  };
}
export async function referralsForStudent(studentId: string, actor: Actor) {
  if (actor.role === "TRAINER") {
    const mine = await prisma.supportReferral.findMany({
      where: { studentId, trainerUserId: actor.id },
      orderBy: { createdAt: "desc" },
    });
    if (mine.length) return mine;
    await requireAccess(actor, "support_referral", studentId);
  } else if (!SUPPORT.includes(actor.role)) fail(403, "You can't see this learner's referrals.");
  return prisma.supportReferral.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
