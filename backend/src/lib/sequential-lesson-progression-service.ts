// A42 PATH003 — sequential lesson progression. Turns lesson-by-lesson sequencing on or off for a course, and gives a learner the state of every lesson (done, available, locked) with the next lesson to open. Builds on the existing lesson-sequence rules that already gate lesson delivery.
import { prisma } from "./prisma.js";
import { loadSequenceContext } from "./lesson-sequence-db.js";
import { sequenceState, neighbours, isLocked, LOCKED_MESSAGE } from "./lesson-sequence.js";
import { fail, audit, mustBeStudent, mustBeRole, type Actor } from "./a42-kit.js";
import { teachingCourse } from "./a42-kit.js";
export async function setSequential(actor: Actor, courseId: string, sequential: boolean) {
  await teachingCourse(actor, courseId);
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    select: { sequentialLessons: true },
  });
  if (!c) return fail(404, "Course not found.");
  if (c.sequentialLessons !== sequential) {
    await prisma.course.update({
      where: { id: courseId },
      data: { sequentialLessons: sequential },
    });
    await audit(actor.id, "COURSE_SEQUENCING_CHANGED", "Course", courseId, {
      from: c.sequentialLessons,
      to: sequential,
    });
  }
  return { courseId, sequential };
}
export async function mine(actor: Actor, courseId: string) {
  mustBeRole(actor, ["STUDENT"], "This is for learners.");
  const st = await mustBeStudent(actor);
  const ctx = await loadSequenceContext(courseId, st.id);
  if (!ctx) return fail(404, "Course not found.");
  const lessons = await prisma.lesson.findMany({
    where: { id: { in: ctx.flat } },
    select: { id: true, title: true, contentType: true },
  });
  const state = sequenceState(ctx.flat, ctx.completed, ctx.sequential);
  return {
    sequential: ctx.sequential,
    state,
    message: ctx.sequential ? LOCKED_MESSAGE : null,
    lessons: ctx.flat.map((id) => ({
      id,
      title: lessons.find((l) => l.id === id)?.title ?? "",
      type: lessons.find((l) => l.id === id)?.contentType ?? "",
      status: ctx.completed.has(id)
        ? "completed"
        : isLocked(ctx.flat, ctx.completed, ctx.sequential, id)
          ? "locked"
          : "available",
      ...neighbours(ctx.flat, id),
    })),
  };
}
