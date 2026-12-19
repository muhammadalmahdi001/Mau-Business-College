// A41 ANA037 — data-quality validation for analytics. Runs eleven checks on the records the analytics features read (orphaned and duplicate enrolments, completed units without a grade, future dates, out-of-range marks, broken threads, progress before enrolment …), stores the run, scores it, and tells reports whether the figures can be trusted. A run looks at up to 20,000 rows per check so it stays fast.
import { prisma } from "./prisma.js";
import { qualityChecks, qualityReliable, qualityScore, type QFacts } from "./a41-ana-rules.js";
import { ADMIN_ONLY, mustRead, table } from "./analytics-report-kit.js";
import { mustBeRole, type Actor } from "./a41-kit.js";
const CAP = 20000;
export async function measure(now = new Date()): Promise<QFacts> {
  const [enrolments, noCourse, dupes, noGrade, futEn, futPost, futProg] = await Promise.all([
    prisma.enrollment.count(),
    prisma.enrollment.count({ where: { courseId: null } }),
    prisma.enrollment.groupBy({
      by: ["studentId", "unitId", "semester"],
      having: { id: { _count: { gt: 1 } } },
      _count: { id: true },
      orderBy: { studentId: "asc" },
      take: CAP,
    }),
    prisma.enrollment.count({
      where: { status: "completed", OR: [{ finalGrade: null }, { finalGrade: "" }] },
    }),
    prisma.enrollment.count({ where: { createdAt: { gt: now } } }),
    prisma.forumPost.count({ where: { createdAt: { gt: now } } }),
    prisma.lessonProgress.count({ where: { completedAt: { gt: now } } }),
  ]);
  const subs = await prisma.submission.findMany({
      where: { score: { not: null }, assignmentId: { not: null } },
      select: { score: true, assignment: { select: { totalMarks: true } } },
      take: CAP,
    }),
    badMarks = subs.filter(
      (s) => (s.score ?? 0) < 0 || (s.assignment && (s.score ?? 0) > s.assignment.totalMarks),
    ).length;
  const views = await prisma.lessonView.findMany({
      select: { lessonId: true },
      distinct: ["lessonId"],
      take: CAP,
    }),
    lessonIds = new Set(
      (
        await prisma.lesson.findMany({
          where: { id: { in: views.map((v) => v.lessonId) } },
          select: { id: true },
        })
      ).map((l) => l.id),
    );
  const viewOrphans = views.filter((v) => !lessonIds.has(v.lessonId)).length;
  const [pids, programmes] = await Promise.all([
      prisma.student.findMany({
        select: { programmeId: true },
        distinct: ["programmeId"],
        take: 5000,
      }),
      prisma.programme.findMany({ select: { id: true }, take: 5000 }),
    ]),
    known = new Set(programmes.map((p) => p.id)),
    noProg = pids.filter((p) => !known.has(p.programmeId)).length
      ? await prisma.student.count({
          where: {
            programmeId: {
              in: pids.filter((p) => !known.has(p.programmeId)).map((p) => p.programmeId),
            },
          },
        })
      : 0;
  const closed = await prisma.supportIntervention.findMany({
      where: { closedAt: { not: null } },
      select: { createdAt: true, closedAt: true },
      take: CAP,
    }),
    closedEarly = closed.filter((c) => c.closedAt! < c.createdAt).length;
  const replies = await prisma.forumPost.findMany({
      where: { parentId: { not: null } },
      select: { parentId: true },
      take: CAP,
    }),
    parents = new Set(
      (
        await prisma.forumPost.findMany({
          where: { id: { in: replies.map((r) => r.parentId!) } },
          select: { id: true },
        })
      ).map((p) => p.id),
    ),
    orphanPosts = replies.filter((r) => !parents.has(r.parentId!)).length;
  const prog = await prisma.lessonProgress.findMany({
      select: {
        studentId: true,
        completedAt: true,
        lesson: { select: { module: { select: { courseId: true } } } },
      },
      take: CAP,
    }),
    en = await prisma.enrollment.findMany({
      where: {
        studentId: { in: [...new Set(prog.map((p) => p.studentId))] },
        courseId: { not: null },
      },
      select: { studentId: true, courseId: true, createdAt: true },
      take: 100000,
    }),
    enAt = new Map<string, Date>();
  for (const e of en) {
    const k = `${e.studentId}|${e.courseId}`,
      cur = enAt.get(k);
    if (!cur || e.createdAt < cur) enAt.set(k, e.createdAt);
  }
  let noEnrol = 0,
    early = 0;
  for (const p of prog) {
    const at = enAt.get(`${p.studentId}|${p.lesson.module.courseId}`);
    if (!at) noEnrol++;
    else if (p.completedAt < new Date(at.getTime() - 86_400_000)) early++;
  }
  return {
    enrolments,
    enrolmentsWithoutCourse: noCourse,
    duplicateEnrolments: dupes.reduce((s, d) => s + d._count.id - 1, 0),
    completedWithoutGrade: noGrade,
    futureDated: futEn + futPost + futProg,
    progressWithoutEnrolment: noEnrol,
    negativeOrOverMarks: badMarks,
    lessonViewsWithoutLesson: viewOrphans,
    studentsWithoutProgramme: noProg,
    closedBeforeOpened: closedEarly,
    forumPostsOrphaned: orphanPosts,
    completionBeforeEnrolment: early,
  };
}
export async function run(actor: Actor, now = new Date()) {
  mustBeRole(actor, [...ADMIN_ONLY, "QA_OFFICER", "REGISTRAR", "PRINCIPAL"], "Not allowed.");
  const checks = qualityChecks(await measure(now)),
    score = qualityScore(checks),
    issueCount = checks.filter((c) => c.affected > 0).length,
    row = await prisma.dataQualityRun.create({
      data: { checks: checks as object, issueCount, runById: actor.id },
    });
  return {
    id: row.id,
    createdAt: row.createdAt,
    score,
    reliable: qualityReliable(checks),
    issueCount,
    checks,
  };
}
export async function history(actor: Actor) {
  mustRead(actor);
  return (await prisma.dataQualityRun.findMany({ orderBy: { createdAt: "desc" }, take: 30 })).map(
    (r) => {
      const checks = r.checks as never as ReturnType<typeof qualityChecks>;
      return {
        id: r.id,
        createdAt: r.createdAt,
        issueCount: r.issueCount,
        score: qualityScore(checks),
        reliable: qualityReliable(checks),
      };
    },
  );
}
export async function latest(actor: Actor) {
  mustRead(actor);
  const r = await prisma.dataQualityRun.findFirst({ orderBy: { createdAt: "desc" } });
  if (!r) return { ran: false as const, message: "No data-quality run yet." };
  const checks = r.checks as never as ReturnType<typeof qualityChecks>;
  return {
    ran: true as const,
    id: r.id,
    createdAt: r.createdAt,
    score: qualityScore(checks),
    reliable: qualityReliable(checks),
    checks,
  };
}
/** Used by the analytics reports: the banner to show when the latest run found high-severity problems. */
export async function banner(maxAgeDays = 14, now = new Date()) {
  const r = await prisma.dataQualityRun.findFirst({ orderBy: { createdAt: "desc" } });
  if (!r) return null;
  const checks = r.checks as never as ReturnType<typeof qualityChecks>,
    stale = now.getTime() - r.createdAt.getTime() > maxAgeDays * 86_400_000;
  const high = checks.filter((c) => c.severity === "high" && c.affected > 0);
  return high.length || stale
    ? { reliable: !high.length, stale, issues: high.map((c) => c.label), checkedAt: r.createdAt }
    : null;
}
export async function asTable(actor: Actor) {
  const l = await latest(actor);
  return table(
    "data-quality",
    "Analytics data quality",
    [
      { key: "label", label: "Check" },
      { key: "severity", label: "Severity" },
      { key: "affected", label: "Affected" },
      { key: "of", label: "Out of" },
      { key: "effect", label: "Effect on analytics" },
    ],
    l.ran ? l.checks : [],
    l.ran
      ? `Score ${l.score}. ${l.reliable ? "Figures can be relied on." : "High-severity problems found: treat analytics with care."}`
      : l.message,
  );
}
