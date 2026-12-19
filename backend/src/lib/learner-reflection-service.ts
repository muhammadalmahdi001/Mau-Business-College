// A34 STU034 — learner reflection: prompts after learning, private entries, a weekly streak and a gentle nudge; a learner may share one entry with a course trainer.
import { prisma } from "./prisma.js";
import { LEARNER_PROMPTS, learnerReflectionProblem, reflectionStreak } from "./a34-stu-rules.js";
import { audit, fail, myCourses } from "./a34-kit.js";

export async function addEntry(
  userId: string,
  input: { prompt: string; body: string; courseId?: string | null },
) {
  const bad = learnerReflectionProblem(input);
  if (bad) fail(400, bad);
  if (
    input.courseId &&
    !(await myCourses(userId)).courses.some((c) => c.courseId === input.courseId)
  )
    fail(404, "You're not enrolled in that course.");
  const row = await prisma.learnerReflection.create({
    data: {
      studentUserId: userId,
      courseId: input.courseId ?? null,
      prompt: input.prompt.trim(),
      body: input.body.trim(),
    },
  });
  await audit(userId, "LEARNER_REFLECTION_ADDED", "LearnerReflection", row.id);
  return row;
}
export async function myEntries(userId: string, courseId?: string) {
  const rows = await prisma.learnerReflection.findMany({
    where: { studentUserId: userId, ...(courseId ? { courseId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const s = reflectionStreak(
    rows.map((r) => r.createdAt),
    new Date(),
  );
  return {
    prompts: LEARNER_PROMPTS,
    entries: rows,
    streak: s,
    nudge: s.thisWeek ? null : "You haven't reflected this week yet.",
  };
}
export async function deleteEntry(userId: string, id: string) {
  const r = await prisma.learnerReflection.findUnique({ where: { id } });
  if (!r || r.studentUserId !== userId) return fail(404, "Entry not found.");
  await prisma.learnerReflection.delete({ where: { id } });
  return { deleted: true };
}
/** The learner chooses to send one entry to their trainer as a message; nothing is shared otherwise. */
export async function shareWithTrainer(userId: string, id: string, trainerUserId: string) {
  const r = await prisma.learnerReflection.findUnique({ where: { id } });
  if (!r || r.studentUserId !== userId) return fail(404, "Entry not found.");
  const { trainersForStudent } = await import("./trainer-student-comms-db.js");
  const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  const ok = ((await trainersForStudent(st!.id)) as { userId: string }[]).some(
    (t) => t.userId === trainerUserId,
  );
  if (!ok) fail(403, "You can share with your own trainers.");
  await prisma.directMessage.create({
    data: {
      senderId: userId,
      recipientId: trainerUserId,
      body: `Shared reflection — ${r.prompt}\n\n${r.body}`.slice(0, 3900),
    },
  });
  return { shared: true };
}
