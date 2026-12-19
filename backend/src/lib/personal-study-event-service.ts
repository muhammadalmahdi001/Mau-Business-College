// A40 CAL017 — a learner's own study events on their calendar (not visible to anyone else).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { reminderProblem, studyEventProblem } from "./a40-cal-rules.js";
import { learnerOf } from "./student-calendar-kit.js";
export async function create(
  userId: string,
  o: {
    title: string;
    startsAt: Date;
    endsAt: Date;
    courseId?: string;
    note?: string;
    reminderMinutes?: number;
  },
  now = new Date(),
) {
  await learnerOf(userId);
  const bad = studyEventProblem({ ...o, kind: "study" }, now) ?? reminderProblem(o.reminderMinutes);
  if (bad) return fail(400, bad);
  if (
    (await prisma.studyEvent.count({ where: { userId, kind: "study", startsAt: { gte: now } } })) >=
    200
  )
    return fail(409, "You have 200 upcoming study events; remove some first.");
  const row = await prisma.studyEvent.create({
    data: {
      userId,
      kind: "study",
      title: o.title.trim(),
      courseId: o.courseId ?? null,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      note: o.note?.slice(0, 500) ?? null,
      reminderMinutes: o.reminderMinutes ?? null,
    },
  });
  await audit(userId, "STUDY_EVENT_CREATED", "StudyEvent", row.id, {});
  return row;
}
export const list = (userId: string, now = new Date()) =>
  prisma.studyEvent.findMany({
    where: { userId, kind: "study", endsAt: { gte: now } },
    orderBy: { startsAt: "asc" },
    take: 200,
  });
export async function remove(userId: string, id: string) {
  const r = await prisma.studyEvent.deleteMany({ where: { id, userId, kind: "study" } });
  if (!r.count) return fail(404, "Study event not found.");
  await audit(userId, "STUDY_EVENT_REMOVED", "StudyEvent", id, {});
  return { removed: true };
}
