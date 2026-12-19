// A9 (STU021) — which course announcements a learner may see: sent ones only (a scheduled notice becomes SENT when
// its time comes, a cancelled one never does), and never a future-dated one. The student's all-courses feed
// (/self/announcements) had no such filter, so drafts-in-waiting and cancelled notices appeared there while the
// course page hid them. One definition now serves every learner-facing list.
import type { Prisma } from "@prisma/client";

export function releasedAnnouncementWhere(
  now: Date,
): Prisma.CourseAnnouncementWhereInput & { status: "SENT" } {
  return { status: "SENT", OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] };
}

/** Same rule on a loaded row (for tests and in-memory filtering). */
export function isReleased(a: { status: string; scheduledAt: Date | null }, now: Date): boolean {
  return a.status === "SENT" && (!a.scheduledAt || a.scheduledAt <= now);
}
