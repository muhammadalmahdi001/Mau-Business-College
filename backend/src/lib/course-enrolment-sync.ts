// A5 (CRS044) — keep Moodle-delivered courses in step with portal enrolments. Registration and withdrawal in the portal
// previously never reached Moodle (only a manual "sync" or a switch of engine did). Best-effort: a Moodle outage must not fail
// a registration, so failures are logged and the course page's "sync" action remains the repair path.
import { prisma } from "./prisma.js";
import { isMoodleConfigured } from "../moodle/client.js";
import { enrolStudent, unenrolStudent } from "../moodle/enrolment.js";
import { recordSyncOutcome } from "./enrolment-sync-failure-service.js"; // A32 ENR030

export async function syncMoodleEnrolment(
  enrollmentId: string,
  action: "enrol" | "unenrol",
): Promise<"synced" | "skipped" | "failed"> {
  try {
    if (!isMoodleConfigured()) return "skipped";
    const e = await prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        courseId: true,
        student: { select: { userId: true } },
        course: { select: { lmsEngine: true } },
      },
    });
    if (!e?.courseId || e.course?.lmsEngine !== "MOODLE") return "skipped";
    if (action === "enrol")
      await enrolStudent({ studentUserId: e.student.userId, courseId: e.courseId });
    else await unenrolStudent({ studentUserId: e.student.userId, courseId: e.courseId });
    await recordSyncOutcome(enrollmentId, "moodle", action, "synced");
    return "synced";
  } catch (err) {
    await recordSyncOutcome(
      enrollmentId,
      "moodle",
      action,
      "failed",
      err instanceof Error ? err.message.slice(0, 400) : "Moodle did not accept the change.",
    );
    // eslint-disable-next-line no-console
    console.error(`Moodle ${action} failed for enrollment ${enrollmentId}`, err);
    return "failed";
  }
}
