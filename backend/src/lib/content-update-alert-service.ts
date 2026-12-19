// A35 COM017 — course-content update alerts: when a published lesson changes or a draft lesson is published, the course's learners are told once per lesson per day (in-app; email is off by default for content so it never feels like spam), skipping changes that still wait for QA approval.
import { prisma } from "./prisma.js";
import { eventNotice } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";
import { courseRecipientUserIds } from "./course-announcement-service.js";

export async function announceLessonUpdate(lessonId: string, kind: "published" | "changed") {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      title: true,
      isPublished: true,
      approvalStatus: true,
      module: { select: { courseId: true, course: { select: { title: true } } } },
    },
  });
  if (!l?.module || !l.isPublished || l.approvalStatus !== "approved")
    return { notified: 0, reason: "not visible to learners yet" };
  const ids = await courseRecipientUserIds(l.module.courseId);
  let told = 0;
  const day = new Date().toISOString().slice(0, 10);
  for (const uid of ids) {
    const lang =
      (
        await prisma.studentPreference.findFirst({
          where: { studentUserId: uid },
          select: { language: true },
        })
      )?.language ?? "en";
    const c = eventNotice("content", lang, { title: l.title, course: l.module.course.title });
    const r = await deliver({
      userId: uid,
      title: kind === "published" ? c.title.replace(/^[^:：]+/, "New lesson") : c.title,
      body: c.body,
      category: "content",
      channels: ["in_app"],
      ref: `lesson:${l.id}:${day}`,
      dedupeWindowMin: 1440,
    });
    if (r.some((x) => x.status === "sent")) told++;
  }
  return { notified: told, learners: ids.length };
}
