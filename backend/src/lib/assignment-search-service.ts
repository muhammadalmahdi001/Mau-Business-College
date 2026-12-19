// A41 SRCH005 — assignment search for the caller's courses: matches title and instructions, filters by due window and (for learners) by whether they have handed in, and never returns drafts to learners.
import { prisma } from "./prisma.js";
import { cleanQuery, normalize, scoreEntry, tokenize, type Entry } from "./a41-srch-rules.js";
import { loadSynonyms, loadWeights } from "./search-engine-kit.js";
import { fail, scopeOf, pageOf, type Actor } from "./a41-kit.js";
export async function search(
  actor: Actor,
  o: {
    q: string;
    courseId?: string;
    dueFrom?: Date;
    dueTo?: Date;
    submitted?: boolean;
    page?: number;
  },
) {
  const { q, problem } = cleanQuery(o.q);
  if (problem) return fail(400, problem);
  const scope = await scopeOf(actor),
    tokens = tokenize(q);
  if (o.courseId && !scope.all && !scope.courseIds.includes(o.courseId))
    return fail(403, "That course is not one of yours.");
  const where: Record<string, unknown> = {
    ...(scope.all ? {} : { courseId: o.courseId ?? { in: scope.courseIds } }),
    ...(o.courseId && scope.all ? { courseId: o.courseId } : {}),
    ...(scope.staff ? {} : { status: "PUBLISHED" }),
    ...(o.dueFrom || o.dueTo
      ? {
          dueAt: { ...(o.dueFrom ? { gte: o.dueFrom } : {}), ...(o.dueTo ? { lte: o.dueTo } : {}) },
        }
      : {}),
  };
  const rows = await prisma.assignment.findMany({
    where,
    take: 800,
    select: {
      id: true,
      title: true,
      instructions: true,
      dueAt: true,
      totalMarks: true,
      courseId: true,
      status: true,
      course: { select: { title: true } },
    },
  });
  const mine = scope.studentId
    ? new Set(
        (
          await prisma.submission.findMany({
            where: { studentUserId: actor.id, assignmentId: { in: rows.map((r) => r.id) } },
            select: { assignmentId: true },
            take: 2000,
          })
        ).map((s) => s.assignmentId),
      )
    : null;
  const [syn, weights] = await Promise.all([loadSynonyms(), loadWeights()]),
    now = new Date();
  const scored = rows
      .map((a) => ({
        a,
        s: scoreEntry(
          {
            kind: "assignment",
            refId: a.id,
            courseId: a.courseId,
            title: a.title,
            body: a.instructions,
            keywords: a.course.title,
            visibility: "enrolled",
            updatedAt: a.dueAt,
          } as Entry,
          tokens,
          syn,
          weights,
          now,
          normalize(q),
        ),
      }))
      .filter(
        (x) => x.s && (o.submitted === undefined || !mine || mine.has(x.a.id) === o.submitted),
      )
      .sort((x, y) => y.s!.score - x.s!.score || x.a.dueAt.getTime() - y.a.dueAt.getTime()),
    pg = pageOf(o.page, 20);
  return {
    q,
    total: scored.length,
    page: pg.page,
    results: scored
      .slice(pg.skip, pg.skip + pg.take)
      .map(({ a, s }) => ({
        assignmentId: a.id,
        title: a.title,
        course: a.course.title,
        courseId: a.courseId,
        dueAt: a.dueAt,
        overdue: a.dueAt < now,
        totalMarks: a.totalMarks,
        status: scope.staff ? a.status : undefined,
        submitted: mine ? mine.has(a.id) : undefined,
        score: s!.score,
      })),
  };
}
