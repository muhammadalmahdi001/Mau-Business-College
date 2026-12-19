// A40 CAL007 — revision sessions. A learner books their own; a trainer schedules one for every learner enrolled on a course they teach. Each booking is checked against the learner's whole agenda; clashing learners are named back and not booked.
import { prisma } from "./prisma.js";
import { audit, fail, notify, enrolledStudentIds } from "./a35-kit.js";
import { canTeachCourse } from "./course-access.js";
import { conflictsWith, studyEventProblem } from "./a40-cal-rules.js";
import { fullAgenda, spanOf } from "./student-calendar-kit.js";
type Actor = { id: string; role: string };
async function book(
  userId: string,
  s: { title: string; startsAt: Date; endsAt: Date; courseId: string | null; by: string | null },
  now: Date,
) {
  const clash = conflictsWith(
    s,
    (await fullAgenda(userId, 60, now))
      .filter((i) => !i.allDay && i.kind !== "academic")
      .map(spanOf),
  );
  if (clash.length) return { booked: false as const, userId, clashes: clash.map((c) => c.title) };
  const row = await prisma.studyEvent.create({
    data: {
      userId,
      kind: "revision",
      title: s.title.trim(),
      courseId: s.courseId,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      scheduledById: s.by,
    },
  });
  return { booked: true as const, userId, id: row.id };
}
export async function bookMine(
  actor: Actor,
  o: { title: string; startsAt: Date; endsAt: Date; courseId?: string },
  now = new Date(),
) {
  const bad = studyEventProblem({ ...o, kind: "revision" }, now);
  if (bad) return fail(400, bad);
  const r = await book(actor.id, { ...o, courseId: o.courseId ?? null, by: null }, now);
  if (!r.booked) return fail(409, `That clashes with: ${r.clashes.join("; ")}.`);
  await audit(actor.id, "REVISION_BOOKED", "StudyEvent", r.id, {});
  return r;
}
export async function scheduleForCourse(
  actor: Actor,
  o: { courseId: string; title: string; startsAt: Date; endsAt: Date },
  now = new Date(),
) {
  if (
    !["TRAINER", "PROGRAMME_COORDINATOR", "SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(
      actor.role,
    )
  )
    return fail(403, "Not allowed.");
  if (actor.role === "TRAINER" && !(await canTeachCourse(actor, o.courseId)))
    return fail(403, "You don't teach this course.");
  const bad = studyEventProblem({ ...o, kind: "revision" }, now);
  if (bad) return fail(400, bad);
  const users = (
    await Promise.all(
      (await enrolledStudentIds(o.courseId)).map(
        async (id) =>
          (await prisma.student.findUnique({ where: { id }, select: { userId: true } }))?.userId,
      ),
    )
  ).filter((x): x is string => !!x);
  const results = [];
  for (const u of users) {
    const r = await book(u, { ...o, courseId: o.courseId, by: actor.id }, now);
    results.push(r);
    if (r.booked)
      await notify(
        u,
        "Revision session scheduled",
        `${o.title.trim()} — ${o.startsAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
      );
  }
  await audit(actor.id, "REVISION_SCHEDULED_FOR_COURSE", "Course", o.courseId, {
    booked: results.filter((r) => r.booked).length,
  });
  return {
    learners: users.length,
    booked: results.filter((r) => r.booked).length,
    clashed: results
      .filter((r) => !r.booked)
      .map((r) => ({ userId: r.userId, clashes: (r as { clashes: string[] }).clashes })),
  };
}
export const mine = (userId: string, now = new Date()) =>
  prisma.studyEvent.findMany({
    where: { userId, kind: "revision", endsAt: { gte: now } },
    orderBy: { startsAt: "asc" },
    take: 100,
  });
