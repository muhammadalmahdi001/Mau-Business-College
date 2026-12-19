// A32 ENR013 — every enrolment status change is recorded (who, when, why, from which screen) and the student is told.
import { prisma } from "./prisma.js";
import { requiresReason, transitionProblem } from "./enrolment-ops-rules.js";
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js";
import { syncMoodleEnrolment } from "./course-enrolment-sync.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

/** Writes one history row. Called by the service below and by the older enrol/withdraw paths so history is never missing. */
export async function recordStatusEvent(input: {
  enrollmentId: string;
  fromStatus: string | null;
  toStatus: string;
  reason?: string | null;
  actorId?: string | null;
  source?: string;
}) {
  return prisma.enrolmentStatusEvent.create({
    data: {
      enrollmentId: input.enrollmentId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      reason: input.reason?.trim() || null,
      actorId: input.actorId ?? null,
      source: input.source ?? "manual",
    },
  });
}

export async function changeStatus(
  enrollmentId: string,
  to: string,
  actorId: string,
  reason?: string | null,
) {
  const e = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
    select: { id: true, status: true },
  });
  if (!e) return fail(404, "Enrolment not found.");
  const bad = transitionProblem(e.status, to);
  if (bad) return fail(409, bad);
  if (requiresReason(to) && !(reason ?? "").trim())
    return fail(400, "Give a reason for this change.");
  const updated = await prisma.enrollment.update({
    where: { id: enrollmentId },
    data: { status: to },
  });
  await recordStatusEvent({
    enrollmentId,
    fromStatus: e.status,
    toStatus: to,
    reason,
    actorId,
    source: "registrar",
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_STATUS_CHANGED",
      entityType: "Enrollment",
      entityId: enrollmentId,
      metadata: { from: e.status, to },
    },
  });
  if (to === "withdrawn" || e.status === "withdrawn") {
    const action = to === "withdrawn" ? "unenrol" : "enrol";
    await syncMoodleEnrolment(enrollmentId, action); // records its own failure (ENR030)
  }
  await notifyEnrolmentChange(enrollmentId, "status", { to });
  return updated;
}

export async function history(enrollmentId: string) {
  const rows = await prisma.enrolmentStatusEvent.findMany({
    where: { enrollmentId },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const ids = [...new Set(rows.map((r) => r.actorId).filter(Boolean) as string[])];
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } })
    : [];
  const by = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({ ...r, actorEmail: r.actorId ? (by.get(r.actorId) ?? null) : null }));
}
