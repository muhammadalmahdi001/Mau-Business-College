// A35 COM028 — urgent announcement classification: a trainer or officer marks an announcement "urgent" (role and wording checked; the system only suggests it, never upgrades silently). Urgent notices go out in-app, email and push at once, ignore quiet hours and muted categories (never withdrawn consent), and are escalated to a manager if still unread after 4 hours (COM032).
import { prisma } from "./prisma.js";
import { priorityOfImportance, suggestUrgent, urgentProblem } from "./a35-com-rules.js";
import { canTeachCourse } from "./course-access.js";
import { postCourseAnnouncement } from "./course-announcement-service.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const classifyAnnouncement = (title: string, body: string) => ({
  suggestUrgent: suggestUrgent(title, body),
  why: suggestUrgent(title, body)
    ? "The wording suggests something that can't wait (cancellation, change of venue, safety…)."
    : null,
});
export async function postUrgentAnnouncement(
  actor: Actor,
  i: { courseId: string; title: string; content: string },
) {
  const bad = urgentProblem(actor.role, `${i.title} ${i.content}`);
  if (bad) fail(bad.startsWith("Your role") ? 403 : 400, bad);
  if (
    !(await canTeachCourse(actor, i.courseId)) &&
    !["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"].includes(actor.role)
  )
    fail(403, "You can mark urgent only for a course you teach.");
  const course = await prisma.course.findUnique({
    where: { id: i.courseId },
    select: { trainerId: true },
  });
  const trainerId =
    course?.trainerId ??
    (await prisma.trainer.findUnique({ where: { userId: actor.id }, select: { id: true } }))?.id;
  if (!trainerId) fail(409, "This course has no trainer to post under.");
  const r = await postCourseAnnouncement({
    courseId: i.courseId,
    trainerId: trainerId!,
    actorId: actor.id,
    title: i.title,
    content: i.content,
    importance: "urgent",
  });
  if (!r.ok) return fail(r.status, r.message);
  await audit(actor.id, "COMM_URGENT_ANNOUNCEMENT", "CourseAnnouncement", r.announcement.id, {
    courseId: i.courseId,
  });
  return r;
}
export async function setImportance(
  announcementId: string,
  importance: "normal" | "urgent",
  actor: Actor,
) {
  const a = await prisma.courseAnnouncement.findUnique({ where: { id: announcementId } });
  if (!a) return fail(404, "Announcement not found.");
  if (
    !(await canTeachCourse(actor, a.courseId)) &&
    !["PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"].includes(actor.role)
  )
    fail(403, "You can't change this announcement.");
  if (importance === "urgent") {
    const bad = urgentProblem(actor.role, `${a.title} ${a.content}`);
    if (bad) fail(400, bad);
  }
  await audit(actor.id, "COMM_IMPORTANCE_SET", "CourseAnnouncement", a.id, {
    from: a.importance,
    to: importance,
  });
  return prisma.courseAnnouncement.update({ where: { id: a.id }, data: { importance } });
}
export const urgentOnes = (courseId: string) =>
  prisma.courseAnnouncement.findMany({
    where: { courseId, importance: "urgent" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
export { priorityOfImportance };
