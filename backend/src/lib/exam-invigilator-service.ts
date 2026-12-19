// A33 EXM020 — assign invigilators to an assessment; refuses double-booking and reports the candidate-to-invigilator ratio.
import { prisma } from "./prisma.js";
import { invigilationRatio, invigilatorClash, invigilatorProblem } from "./a33-registry-rules.js";
import { audit, fail, notify } from "./a33-kit.js";

export async function assignInvigilator(
  input: { assessmentId: string; userId: string; role: string; venue?: string | null },
  actorId: string,
) {
  const [a, u] = await Promise.all([
    prisma.assessment.findUnique({
      where: { id: input.assessmentId },
      select: { title: true, scheduledAt: true, durationMinutes: true },
    }),
    prisma.user.findUnique({ where: { id: input.userId }, select: { role: true } }),
  ]);
  if (!a || !u) return fail(404, !a ? "Assessment not found." : "Staff member not found.");
  const bad = invigilatorProblem({ role: input.role, staffRole: u.role });
  if (bad) fail(400, bad);
  if (a.scheduledAt) {
    // ExamInvigilatorAssignment has no Prisma relation to Assessment, so the clash check joins by id.
    const mine = await prisma.examInvigilatorAssignment.findMany({
      where: {
        userId: input.userId,
        status: "assigned",
        assessmentId: { not: input.assessmentId },
      },
      select: { assessmentId: true },
      take: 500,
    });
    const mineAssessments = mine.length
      ? await prisma.assessment.findMany({
          where: { id: { in: mine.map((m) => m.assessmentId) } },
          select: { scheduledAt: true, durationMinutes: true },
          take: 500,
        })
      : [];
    const others = mineAssessments
      .filter((m) => m.scheduledAt)
      .map((m) => ({ start: m.scheduledAt!, minutes: m.durationMinutes ?? 120 }));
    if (invigilatorClash({ start: a.scheduledAt, minutes: a.durationMinutes ?? 120 }, others))
      fail(409, "That person is already invigilating another paper at this time.");
  }
  const row = await prisma.examInvigilatorAssignment.upsert({
    where: { assessmentId_userId: { assessmentId: input.assessmentId, userId: input.userId } },
    create: { ...input, venue: input.venue ?? null, assignedById: actorId },
    update: { role: input.role, venue: input.venue ?? null, status: "assigned" },
  });
  await notify(
    input.userId,
    "Invigilation duty",
    `You are assigned as ${input.role} for ${a.title}${a.scheduledAt ? ` on ${a.scheduledAt.toISOString().slice(0, 16).replace("T", " ")}` : ""}.`,
  );
  await audit(actorId, "EXAM_INVIGILATOR_ASSIGNED", "ExamInvigilatorAssignment", row.id);
  return row;
}
export async function releaseInvigilator(assessmentId: string, userId: string, actorId: string) {
  const r = await prisma.examInvigilatorAssignment.findUnique({
    where: { assessmentId_userId: { assessmentId, userId } },
  });
  if (!r) return fail(404, "No such assignment.");
  await audit(actorId, "EXAM_INVIGILATOR_RELEASED", "ExamInvigilatorAssignment", r.id);
  return prisma.examInvigilatorAssignment.update({
    where: { id: r.id },
    data: { status: "released" },
  });
}
export async function invigilationCover(assessmentId: string) {
  const [staff, a] = await Promise.all([
    prisma.examInvigilatorAssignment.findMany({ where: { assessmentId, status: "assigned" } }),
    prisma.assessment.findUnique({ where: { id: assessmentId }, select: { courseId: true } }),
  ]);
  if (!a) return fail(404, "Assessment not found.");
  const c = await prisma.course.findUnique({ where: { id: a.courseId }, select: { unitId: true } });
  const candidates = c
    ? await prisma.enrollment.count({ where: { unitId: c.unitId, status: { not: "withdrawn" } } })
    : 0;
  return {
    assignments: staff,
    candidates,
    ...invigilationRatio(
      candidates,
      staff.filter((s) => s.role !== "reader" && s.role !== "scribe").length,
    ),
    hasChief: staff.some((s) => s.role === "chief"),
  };
}
export async function myInvigilation(userId: string) {
  const rows = await prisma.examInvigilatorAssignment.findMany({
    where: { userId, status: "assigned" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const assessments = rows.length
    ? await prisma.assessment.findMany({
        where: { id: { in: rows.map((r) => r.assessmentId) } },
        select: { id: true, title: true, scheduledAt: true, durationMinutes: true },
        take: 50,
      })
    : [];
  const byId = new Map(assessments.map((a) => [a.id, a]));
  return rows.map((r) => ({
    ...r,
    assessment: byId.get(r.assessmentId)
      ? {
          title: byId.get(r.assessmentId)!.title,
          scheduledAt: byId.get(r.assessmentId)!.scheduledAt,
          durationMinutes: byId.get(r.assessmentId)!.durationMinutes,
        }
      : null,
  }));
}
