// A32 ENR022 — when a student meets the course completion rule, the enrolment becomes "completed" (history, notification, audit).
import { prisma } from "./prisma.js";
import { completionReady } from "./enrolment-ops-rules.js";
import { recordStatusEvent } from "./enrolment-status-history-service.js";
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js";
import { autoIssueOnCompletion } from "./certificate-auto-issue-service.js"; // A32 CER001
import { awardEarnedBadges } from "./badge-criteria-service.js"; // A32 CER019

/** `completed` comes from the course completion rule (computeCompletion in routes/content.ts), so the rule lives in one place. */
export async function syncCompletion(
  studentUserId: string,
  courseId: string,
  completed: boolean,
): Promise<"completed" | "unchanged"> {
  if (!completed) return "unchanged";
  // Only courses where staff set an explicit completion rule flip the enrolment on their own; the implicit default never does.
  if (
    !(await prisma.courseCompletionRule.findUnique({
      where: { courseId },
      select: { courseId: true },
    }))
  )
    return "unchanged";
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { unitId: true },
  });
  const student = course
    ? await prisma.student.findUnique({ where: { userId: studentUserId }, select: { id: true } })
    : null;
  if (!course || !student) return "unchanged";
  const e = await prisma.enrollment.findFirst({
    where: { studentId: student.id, unitId: course.unitId, status: "in_progress" },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true },
  });
  if (!e || !completionReady({ status: e.status, percentComplete: 100 })) return "unchanged";
  await prisma.enrollment.update({ where: { id: e.id }, data: { status: "completed" } });
  await recordStatusEvent({
    enrollmentId: e.id,
    fromStatus: "in_progress",
    toStatus: "completed",
    reason: "Course completion rule met",
    actorId: null,
    source: "completion",
  });
  await prisma.auditLog.create({
    data: {
      userId: studentUserId,
      action: "ENROLMENT_COMPLETED_BY_RULE",
      entityType: "Enrollment",
      entityId: e.id,
    },
  });
  await notifyEnrolmentChange(e.id, "status", { to: "completed" });
  await awardEarnedBadges(studentUserId, courseId); // A32 CER019
  await autoIssueOnCompletion(studentUserId, courseId); // A32 CER001 (only when policy autoIssue is on)
  return "completed";
}
