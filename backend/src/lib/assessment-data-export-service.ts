// A35 DATA028 — assessment export: one row per non-draft assessment with its course, type, marks, pass mark, date, how many scripts were submitted and marked, and the mean and highest percentage. Aggregates only; no student rows.
import { prisma } from "./prisma.js";
import type { JobParams } from "./a35-dex-rules.js";

export const ASSESSMENT_COLS = [
  "assessmentId",
  "courseCode",
  "courseTitle",
  "title",
  "type",
  "totalMarks",
  "passMarkPercent",
  "scheduledAt",
  "submissions",
  "marked",
  "meanPercent",
  "highestPercent",
  "resultsPublished",
];
export async function buildAssessmentExport(p: JobParams) {
  const list = await prisma.assessment.findMany({
    where: {
      isDraft: false,
      ...(p.courseId ? { courseId: p.courseId } : {}),
      ...(p.programmeId ? { course: { unit: { programmeId: p.programmeId } } } : {}),
      ...(p.from || p.to
        ? {
            scheduledAt: {
              ...(p.from ? { gte: new Date(p.from) } : {}),
              ...(p.to ? { lte: new Date(p.to) } : {}),
            },
          }
        : {}),
    },
    select: {
      id: true,
      title: true,
      type: true,
      totalMarks: true,
      passMarkPercent: true,
      scheduledAt: true,
      resultsPublished: true,
      course: { select: { title: true, unit: { select: { code: true } } } },
    },
    orderBy: [{ scheduledAt: "desc" }, { id: "asc" }],
    take: 20001,
  });
  const agg = await prisma.submission.groupBy({
    by: ["assessmentId"],
    where: { assessmentId: { in: list.map((a) => a.id) }, isDraft: false },
    _count: { _all: true, score: true },
    _avg: { score: true },
    _max: { score: true },
  });
  const m = new Map(agg.map((g) => [g.assessmentId, g]));
  return {
    cols: ASSESSMENT_COLS,
    rows: list.map((a) => {
      const g = m.get(a.id);
      const pct = (v: number | null | undefined) =>
        v == null || a.totalMarks <= 0 ? "" : Math.round((v / a.totalMarks) * 1000) / 10;
      return {
        assessmentId: a.id,
        courseCode: a.course.unit?.code,
        courseTitle: a.course.title,
        title: a.title,
        type: a.type,
        totalMarks: a.totalMarks,
        passMarkPercent: a.passMarkPercent ?? "",
        scheduledAt: a.scheduledAt,
        submissions: g?._count._all ?? 0,
        marked: g?._count.score ?? 0,
        meanPercent: pct(g?._avg.score),
        highestPercent: pct(g?._max.score),
        resultsPublished: a.resultsPublished,
      };
    }),
  };
}
