// A41 WEL002 — academic difficulty reporting. A learner tells support they are struggling (comprehension, workload, language, practical skills, attendance, resources, exam anxiety) for a course they are enrolled in. High severity also opens a support intervention for the course; the course trainer and learning support are notified; staff acknowledge and resolve with a written response the learner sees.
import { prisma } from "./prisma.js";
import {
  DIFFICULTY_CATEGORIES,
  MAX_OPEN_PER_COURSE,
  difficultyProblem,
  reportMoveProblem,
} from "./a41-wel-rules.js";
import { audit, fail, mustBeStudent, notify, scopeOf, type Actor } from "./a41-kit.js";
export const categories = () => DIFFICULTY_CATEGORIES;
export async function submit(
  actor: Actor,
  o: { courseId?: string; category: string; severity: string; description: string },
) {
  const st = await mustBeStudent(actor),
    bad = difficultyProblem(o);
  if (bad) return fail(400, bad);
  const scope = await scopeOf(actor);
  if (o.courseId && !scope.courseIds.includes(o.courseId))
    return fail(403, "You can report difficulty only in a course you are enrolled in.");
  const open = await prisma.academicDifficultyReport.count({
    where: { studentId: st.id, courseId: o.courseId ?? null, status: { not: "resolved" } },
  });
  if (open >= MAX_OPEN_PER_COURSE)
    return fail(
      409,
      `You already have ${open} open reports for this course. Wait for a reply or add to one of them.`,
    );
  const row = await prisma.academicDifficultyReport.create({
    data: {
      studentId: st.id,
      courseId: o.courseId ?? null,
      category: o.category,
      severity: o.severity,
      description: o.description.trim(),
    },
  });
  let interventionId: string | null = null;
  if (o.severity === "high" && o.courseId) {
    const iv = await prisma.supportIntervention.create({
      data: {
        courseId: o.courseId,
        studentUserId: actor.id,
        openedById: actor.id,
        reason: `Student reported high-severity difficulty: ${o.category}`,
      },
    });
    interventionId = iv.id;
  }
  if (o.courseId) {
    const c = await prisma.course.findUnique({
      where: { id: o.courseId },
      select: { title: true, trainer: { select: { userId: true } } },
    });
    if (c?.trainer?.userId)
      await notify(
        c.trainer.userId,
        "A learner reported difficulty",
        `A learner in ${c.title} reported a ${o.severity} ${o.category.replace("_", " ")} difficulty. Open the support screen to respond.`,
      );
  }
  await audit(actor.id, "ACADEMIC_DIFFICULTY_REPORTED", "AcademicDifficultyReport", row.id, {
    category: o.category,
    severity: o.severity,
    interventionId,
  });
  return { ...row, interventionId };
}
export async function mine(actor: Actor) {
  const st = await mustBeStudent(actor);
  return prisma.academicDifficultyReport.findMany({
    where: { studentId: st.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function queue(actor: Actor, status = "open") {
  const scope = await scopeOf(actor);
  if (!scope.staff) return fail(403, "Not allowed.");
  const where = { status, ...(scope.all ? {} : { courseId: { in: scope.courseIds } }) };
  const rows = await prisma.academicDifficultyReport.findMany({
    where,
    orderBy: [{ createdAt: "asc" }],
    take: 200,
  });
  const names = new Map(
    (
      await prisma.student.findMany({
        where: { id: { in: rows.map((r) => r.studentId) } },
        select: { id: true, fullName: true },
      })
    ).map((s) => [s.id, s.fullName]),
  );
  const sevRank: Record<string, number> = { high: 0, medium: 1, low: 2 };
  return rows
    .map((r) => ({ ...r, studentName: names.get(r.studentId) ?? "Learner" }))
    .sort(
      (a, b) =>
        (sevRank[a.severity] ?? 3) - (sevRank[b.severity] ?? 3) ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
}
export async function respond(actor: Actor, id: string, to: string, response?: string) {
  const scope = await scopeOf(actor);
  if (!scope.staff) return fail(403, "Not allowed.");
  const r = await prisma.academicDifficultyReport.findUnique({ where: { id } });
  if (!r) return fail(404, "Report not found.");
  if (!scope.all && !(r.courseId && scope.courseIds.includes(r.courseId)))
    return fail(403, "This report is not for your courses.");
  const bad = reportMoveProblem(r.status, to, response);
  if (bad) return fail(409, bad);
  const u = await prisma.academicDifficultyReport.update({
    where: { id },
    data: {
      status: to,
      handledById: actor.id,
      response: response?.trim() || r.response,
      ...(to === "resolved" ? { resolvedAt: new Date() } : {}),
    },
  });
  const owner = await prisma.student.findUnique({
    where: { id: r.studentId },
    select: { userId: true },
  });
  if (owner)
    await notify(
      owner.userId,
      to === "resolved" ? "Your difficulty report was resolved" : "Your difficulty report was seen",
      response ? response.slice(0, 280) : "Someone from your course team has seen your report.",
    );
  await audit(
    actor.id,
    "ACADEMIC_DIFFICULTY_" + to.toUpperCase(),
    "AcademicDifficultyReport",
    id,
    {},
  );
  return u;
}
