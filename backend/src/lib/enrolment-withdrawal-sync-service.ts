// A32 ENR007 — a withdrawal reaches every connected system (Moodle access removed, history written, student told).
import { syncForCourse } from "./exam-registration-sync-service.js"; // A33 EXM005
import { prisma } from "./prisma.js";
import { syncMoodleEnrolment } from "./course-enrolment-sync.js";
import { recordStatusEvent } from "./enrolment-status-history-service.js";
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js";

export async function afterWithdrawal(
  enrollmentId: string,
  actorId: string,
  reason?: string | null,
) {
  await recordStatusEvent({
    enrollmentId,
    fromStatus: "in_progress",
    toStatus: "withdrawn",
    reason: reason ?? "Withdrawn",
    actorId,
    source: "withdrawal",
  });
  const moodle = await syncMoodleEnrolment(enrollmentId, "unenrol");
  await notifyEnrolmentChange(enrollmentId, "status", { to: "withdrawn" });
  const en = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
    select: { courseId: true },
  });
  if (en?.courseId) await syncForCourse(en.courseId).catch(() => undefined); // A33 EXM005
  return { moodle };
}

/** Repair path: withdrawn enrolments whose Moodle removal never succeeded are retried. */
export async function repairWithdrawals(limit = 50) {
  const failures = await prisma.enrolmentSyncFailure.findMany({
    where: { status: "open", action: "unenrol" },
    take: limit,
    orderBy: { createdAt: "asc" },
  });
  const results: { enrollmentId: string; outcome: string }[] = [];
  for (const f of failures)
    results.push({
      enrollmentId: f.enrollmentId,
      outcome: await syncMoodleEnrolment(f.enrollmentId, "unenrol"),
    });
  return results;
}
