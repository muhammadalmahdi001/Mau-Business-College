// A41 GAM010 — private progress comparisons. A learner sees only a band ("top quarter", "above the middle", "around the middle", "building up") for their last 30 days of points against the course, never anyone else's score or name. Needs at least 5 learners in the course so a band cannot identify a person, and is hidden for learners who hid game features or chose the cooperative view.
import { prisma } from "./prisma.js";
import { percentileBand } from "./a41-gam-rules.js";
import { addDays, fail, mustBeStudent, scopeOf, type Actor } from "./a41-kit.js";
export async function compare(actor: Actor, courseId: string, now = new Date()) {
  const st = await mustBeStudent(actor),
    scope = await scopeOf(actor);
  if (!scope.courseIds.includes(courseId)) return fail(403, "You are not enrolled in that course.");
  const pref = await prisma.gamificationPreference.findUnique({ where: { studentId: st.id } });
  if (pref?.hideAll || pref?.cooperativeOnly)
    return { available: false as const, reason: "You chose not to see comparisons." };
  const enrolled = (
      await prisma.enrollment.findMany({
        where: { courseId, status: { not: "withdrawn" } },
        select: { studentId: true },
        take: 2000,
      })
    ).map((e) => e.studentId),
    sums = await prisma.pointEvent.groupBy({
      by: ["studentId"],
      where: { courseId, studentId: { in: enrolled }, createdAt: { gte: addDays(now, -30) } },
      _sum: { points: true },
    }),
    by = new Map(sums.map((s) => [s.studentId, s._sum.points ?? 0]));
  const cohort = enrolled.map((id) => by.get(id) ?? 0);
  return percentileBand(by.get(st.id) ?? 0, cohort);
}
