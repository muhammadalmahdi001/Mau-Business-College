// A33 EXM035 — schedule a candidate's reassessment sitting; refuses clashes with their other sittings and tells them.
import { prisma } from "./prisma.js";
import { slotProblem } from "./a33-registry-rules.js";
import { audit, fail, notify, userIdOfStudent } from "./a33-kit.js";

export async function scheduleReassessment(
  input: {
    assessmentId: string;
    studentId: string;
    scheduledAt: Date;
    venue?: string | null;
    reasonCode: string;
  },
  actorId: string,
) {
  const bad = slotProblem(input, new Date());
  if (bad) fail(400, bad);
  const a = await prisma.assessment.findUnique({
    where: { id: input.assessmentId },
    select: { title: true, durationMinutes: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const mine = await prisma.examReassessmentSlot.findMany({
    where: { studentId: input.studentId, status: "scheduled" },
    select: { scheduledAt: true },
  });
  const len = (a.durationMinutes ?? 120) * 60_000;
  if (mine.some((m) => Math.abs(m.scheduledAt.getTime() - input.scheduledAt.getTime()) < len))
    fail(409, "The candidate already has another sitting at that time.");
  if (
    await prisma.examReassessmentSlot.findFirst({
      where: { assessmentId: input.assessmentId, studentId: input.studentId, status: "scheduled" },
      select: { id: true },
    })
  )
    fail(409, "A sitting is already scheduled for this candidate; cancel it first.");
  const row = await prisma.examReassessmentSlot.create({
    data: { ...input, venue: input.venue?.trim() || null, createdById: actorId },
  });
  const uid = await userIdOfStudent(input.studentId);
  if (uid)
    await notify(
      uid,
      "Reassessment scheduled",
      `${a.title}: ${input.scheduledAt.toISOString().slice(0, 16).replace("T", " ")}${input.venue ? ` at ${input.venue}` : ""}.`,
    );
  await audit(actorId, "EXAM_REASSESSMENT_SCHEDULED", "ExamReassessmentSlot", row.id);
  return row;
}
export async function cancelReassessment(id: string, actorId: string) {
  const s = await prisma.examReassessmentSlot.findUnique({ where: { id } });
  if (!s) return fail(404, "Sitting not found.");
  if (s.status !== "scheduled") fail(409, "Only a scheduled sitting can be cancelled.");
  await audit(actorId, "EXAM_REASSESSMENT_CANCELLED", "ExamReassessmentSlot", id);
  return prisma.examReassessmentSlot.update({ where: { id }, data: { status: "cancelled" } });
}
export const listReassessments = (f: { assessmentId?: string; studentId?: string }) =>
  prisma.examReassessmentSlot.findMany({
    where: {
      ...(f.assessmentId ? { assessmentId: f.assessmentId } : {}),
      ...(f.studentId ? { studentId: f.studentId } : {}),
    },
    orderBy: { scheduledAt: "asc" },
    take: 300,
  });
