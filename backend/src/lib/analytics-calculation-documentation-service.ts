// A41 ANA038 — analytics calculation documentation. Every figure the analytics reports show has a written formula, its data sources, window, exclusions and caveats, plus a version hash so a change in wording is visible. `explain` re-works a figure with its real inputs (numerator and denominator) for a course so a reader can check it by hand.
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { METRICS, docCoverage, metricByKey } from "./a41-ana-rules.js";
import { courseIdsFor, enrolledUsers, mustRead } from "./analytics-report-kit.js";
import { fail, type Actor } from "./a41-kit.js";
export const version = () =>
  createHash("sha256").update(JSON.stringify(METRICS)).digest("hex").slice(0, 12);
export function catalogue(actor: Actor, feature?: string) {
  mustRead(actor);
  return { version: version(), metrics: METRICS.filter((m) => !feature || m.feature === feature) };
}
export function one(actor: Actor, key: string) {
  mustRead(actor);
  return metricByKey(key) ?? fail(404, "No documentation for that figure.");
}
export const coverage = (actor: Actor, implemented: string[]) => {
  mustRead(actor);
  return docCoverage(implemented);
};
const wk = (n: number, d: number) => ({
  numerator: n,
  denominator: d,
  percent: d ? Math.round((n / d) * 1000) / 10 : 0,
});
export async function explain(actor: Actor, key: string, courseId: string, now = new Date()) {
  await courseIdsFor(actor, courseId);
  const doc = metricByKey(key);
  if (!doc) return fail(404, "No documentation for that figure.");
  const people = await enrolledUsers(courseId);
  if (key === "participation.rate") {
    const forums = await prisma.forum.findMany({ where: { courseId }, select: { id: true } }),
      posters = await prisma.forumPost.findMany({
        where: {
          forumId: { in: forums.map((f) => f.id) },
          authorId: { in: people.map((p) => p.userId) },
          createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) },
        },
        select: { authorId: true },
        distinct: ["authorId"],
      });
    return { doc, courseId, window: "last 30 days", worked: wk(posters.length, people.length) };
  }
  if (key === "engagement.viewRate") {
    const v = await prisma.lessonView.findMany({
      where: { courseId, userId: { in: people.map((p) => p.userId) } },
      select: { userId: true },
      distinct: ["userId"],
    });
    return {
      doc,
      courseId,
      window: "all time",
      worked: wk(v.length, people.length),
      note: "Shown across the whole course: learners who opened at least one lesson.",
    };
  }
  if (key === "intervention.improvementRate") {
    const closed = await prisma.supportIntervention.findMany({
        where: { courseId, closedAt: { not: null } },
        select: { outcome: true },
      }),
      good = closed.filter((c) =>
        /improv|resolved|recover|back on track|passed/i.test(c.outcome ?? ""),
      ).length;
    return { doc, courseId, window: "all time", worked: wk(good, closed.length) };
  }
  return {
    doc,
    courseId,
    worked: null,
    note: "This figure is worked at programme or system level; see its formula above.",
  };
}
