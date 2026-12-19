// A32 ENR008 — move a live enrolment to another course of the same unit, keeping Moodle (and history) in step.
import { prisma } from "./prisma.js";
import { transferProblem } from "./enrolment-ops-rules.js";
import { syncMoodleEnrolment } from "./course-enrolment-sync.js";
import { recordStatusEvent } from "./enrolment-status-history-service.js";
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js";
import { activeEnrolmentCount } from "./course-ops.js";
import { registrationBlock } from "./course-lifecycle.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function transferCourse(
  enrollmentId: string,
  toCourseId: string,
  reason: string,
  actorId: string,
) {
  if (!(reason ?? "").trim()) fail(400, "Give a reason for the transfer.");
  const e = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
    select: { id: true, status: true, unitId: true, courseId: true },
  });
  if (!e) return fail(404, "Enrolment not found.");
  const to = await prisma.course.findUnique({
    where: { id: toCourseId },
    include: { catalogueEntry: { select: { credits: true } } },
  });
  if (!to) return fail(404, "Target course not found.");
  const bad = transferProblem({
    status: e.status,
    fromCourseId: e.courseId,
    toCourseId,
    toUnitId: to.unitId,
    unitId: e.unitId,
  });
  if (bad) fail(409, bad);
  const block = registrationBlock(to, new Date(), await activeEnrolmentCount(to.id, to.unitId));
  if (
    block &&
    !(block.code === "NOT_PUBLISHED" || block.code === "NOT_OPEN" || block.code === "CLOSED")
  )
    fail(409, `${to.title}: ${block.message}`);
  // Moodle: remove from the old course while the row still points at it, then add to the new one.
  if (e.courseId) await syncMoodleEnrolment(enrollmentId, "unenrol");
  const updated = await prisma.enrollment.update({
    where: { id: enrollmentId },
    data: { courseId: toCourseId },
  });
  await syncMoodleEnrolment(enrollmentId, "enrol");
  await recordStatusEvent({
    enrollmentId,
    fromStatus: e.status,
    toStatus: e.status,
    reason: `Moved course: ${reason.trim()}`,
    actorId,
    source: "transfer",
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_COURSE_TRANSFERRED",
      entityType: "Enrollment",
      entityId: enrollmentId,
      metadata: { fromCourseId: e.courseId, toCourseId },
    },
  });
  await notifyEnrolmentChange(enrollmentId, "transferred", { to: to.title });
  return updated;
}
