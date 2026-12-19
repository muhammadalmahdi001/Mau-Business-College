// A14 (COM005/COM006/COM001) — who hears about a course announcement, in one place.
// Before: the trainer announcement form notified EVERY enrolment of the course's unit (withdrawn and failed students,
// students of sibling sections), ignored people's muted/switched-off preferences, stored no announcement (so it never
// appeared in the students' announcements feed), had no length limits and left no audit trail. The course-notice route
// and the scheduled-notice job used the same unit-wide list.
import { prisma } from "./prisma.js";
import { courseRoster } from "./enrolment-service-db.js";
import { notifyOnce } from "./reminder-jobs.js";
import { deliver } from "./delivery-core.js"; // A35 COM028

/** Students on THIS course's class list who have not withdrawn. */
export async function courseRecipientUserIds(courseId: string): Promise<string[]> {
  const roster = await courseRoster(courseId, false);
  return [
    ...new Set((roster?.rows ?? []).filter((r) => r.status !== "withdrawn").map((r) => r.userId)),
  ];
}

/** The class list plus the course's lead trainer and co-trainers: everyone who may follow a discussion on this course. */
export async function courseAudienceUserIds(courseId: string): Promise<string[]> {
  const [students, course] = await Promise.all([
    courseRecipientUserIds(courseId),
    prisma.course.findUnique({
      where: { id: courseId },
      select: {
        trainer: { select: { userId: true } },
        coTrainers: { select: { trainer: { select: { userId: true } } } },
      },
    }),
  ]);
  const staff = [
    course?.trainer?.userId,
    ...(course?.coTrainers ?? []).map((c) => c.trainer.userId),
  ].filter((x): x is string => !!x);
  return [...new Set([...students, ...staff])];
}

export const ANNOUNCEMENT_TITLE_MAX = 100;
export const ANNOUNCEMENT_BODY_MAX = 4000;

export function notificationTitle(courseTitle: string, title: string): string {
  return `${courseTitle}: ${title}`.slice(0, 120);
}

/** In-app notice to the class list; people who muted announcements or switched in-app off are skipped (counted, not errors). */
export async function notifyCourse(
  courseId: string,
  courseTitle: string,
  title: string,
  body: string,
  importance: "normal" | "urgent" = "normal",
) {
  const ids = await courseRecipientUserIds(courseId);
  if (importance === "urgent") {
    // A35 COM028: urgent goes through the delivery pipeline on every channel, ignoring quiet hours and muted categories (never withdrawn consent), and is escalated if unread
    let created = 0,
      skipped = 0;
    for (const userId of ids) {
      const r = await deliver({
        userId,
        title: notificationTitle(courseTitle, title),
        body,
        category: "announcement",
        priority: "urgent",
        channels: ["in_app", "email", "push"],
        ref: `ann:${courseId}:${title}`,
      });
      if (r.some((x) => x.status === "sent" || x.status === "deferred")) created++;
      else skipped++;
    }
    return { recipients: ids.length, created, skipped, muted: 0 };
  }
  const r = await notifyOnce(
    ids.map((userId) => ({ userId, title: notificationTitle(courseTitle, title), body })),
    "announcement",
    0.04,
  );
  return { recipients: ids.length, ...r };
}

/**
 * Posts an announcement the students can see in their feed AND notifies the class list. Used by the trainer
 * announcement form; the course-notice route calls notifyCourse itself (it also handles pinning and scheduling).
 */
export async function postCourseAnnouncement(input: {
  courseId: string;
  trainerId: string;
  actorId: string;
  title: string;
  content: string;
  importance?: "normal" | "urgent";
}) {
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: { title: true, archivedAt: true },
  });
  if (!course) return { ok: false as const, status: 404, message: "Course not found." };
  if (course.archivedAt)
    return {
      ok: false as const,
      status: 409,
      message: "This course is archived, so it can no longer receive announcements.",
    };
  const title = input.title.trim();
  const content = input.content.trim();
  if (title.length < 2 || title.length > ANNOUNCEMENT_TITLE_MAX)
    return {
      ok: false as const,
      status: 400,
      message: `Give the announcement a title of 2 to ${ANNOUNCEMENT_TITLE_MAX} characters.`,
    };
  if (content.length < 2 || content.length > ANNOUNCEMENT_BODY_MAX)
    return {
      ok: false as const,
      status: 400,
      message: `The message must be 2 to ${ANNOUNCEMENT_BODY_MAX} characters.`,
    };
  const announcement = await prisma.courseAnnouncement.create({
    data: {
      courseId: input.courseId,
      trainerId: input.trainerId,
      title,
      content,
      importance: input.importance ?? "normal",
      sentAt: new Date(),
      status: "SENT",
    },
  });
  const sent = await notifyCourse(
    input.courseId,
    course.title,
    title,
    content,
    input.importance ?? "normal",
  );
  await prisma.auditLog
    .create({
      data: {
        userId: input.actorId,
        action: "COURSE_ANNOUNCEMENT_POSTED",
        entityType: "Course",
        entityId: input.courseId,
        metadata: {
          announcementId: announcement.id,
          recipients: sent.recipients,
          muted: sent.muted,
        },
      },
    })
    .catch(() => undefined);
  return { ok: true as const, announcement, ...sent };
}
