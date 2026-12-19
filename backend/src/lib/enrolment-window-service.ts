// A32 ENR012 — start and end dates for one enrolment's access.
import { prisma } from "./prisma.js";
import { windowProblem } from "./enrolment-ops-rules.js";
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function setWindow(
  enrollmentId: string,
  input: { startsAt?: Date | null; endsAt?: Date | null },
  actorId: string,
) {
  if (!(await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: { id: true } })))
    fail(404, "Enrolment not found.");
  const w = { startsAt: input.startsAt ?? null, endsAt: input.endsAt ?? null };
  const bad = windowProblem(w);
  if (bad) fail(400, bad);
  const row = await prisma.enrolmentWindow.upsert({
    where: { enrollmentId },
    create: { enrollmentId, ...w, setById: actorId },
    update: { ...w, setById: actorId, updatedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_WINDOW_SET",
      entityType: "Enrollment",
      entityId: enrollmentId,
      metadata: { startsAt: w.startsAt, endsAt: w.endsAt },
    },
  });
  await notifyEnrolmentChange(enrollmentId, "window");
  return row;
}
export async function clearWindow(enrollmentId: string, actorId: string) {
  const r = await prisma.enrolmentWindow.deleteMany({ where: { enrollmentId } });
  if (r.count === 0) fail(404, "This enrolment has no dates set.");
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_WINDOW_CLEARED",
      entityType: "Enrollment",
      entityId: enrollmentId,
    },
  });
  await notifyEnrolmentChange(enrollmentId, "window");
  return { ok: true };
}
export async function getWindow(enrollmentId: string) {
  return prisma.enrolmentWindow.findUnique({ where: { enrollmentId } });
}
