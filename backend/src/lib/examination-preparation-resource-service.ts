// A41 WEL005 — examination preparation resources. For each upcoming scheduled assessment in the learner's courses it works out days left and the phase (early, revision, final week, final day) and offers resources whose tags fit that phase (memory and practice during revision, anxiety management in the final week).
import { prisma } from "./prisma.js";
import * as kit from "./wellbeing-resource-kit.js";
import { PHASE_TAGS, examCountdown } from "./a41-wel-rules.js";
import { scopeOf, addDays, type Actor } from "./a41-kit.js";
export const publish = (actor: Actor, o: Parameters<typeof kit.create>[2]) =>
  kit.create(actor, "exam_preparation", o);
export async function forMe(actor: Actor, now = new Date()) {
  const scope = await scopeOf(actor),
    rows = await kit.listKind("exam_preparation", kit.audiencesFor(actor.role));
  if (!scope.courseIds.length) return { upcoming: [], resources: rows };
  const exams = await prisma.assessment.findMany({
    where: {
      courseId: { in: scope.courseIds },
      isDraft: false,
      scheduledAt: { gte: now, lte: addDays(now, 60) },
    },
    orderBy: { scheduledAt: "asc" },
    take: 20,
    select: {
      id: true,
      title: true,
      scheduledAt: true,
      durationMinutes: true,
      course: { select: { title: true } },
    },
  });
  const upcoming = exams.map((e) => {
    const c = examCountdown(e.scheduledAt as Date, now),
      tags = PHASE_TAGS[c.phase];
    return {
      assessmentId: e.id,
      title: e.title,
      course: e.course.title,
      scheduledAt: e.scheduledAt,
      durationMinutes: e.durationMinutes,
      ...c,
      suggested: rows
        .filter((r) => ((r.tags as string[]) ?? []).some((t) => tags.includes(t)))
        .slice(0, 5)
        .map((r) => ({ id: r.id, title: r.title, url: r.url })),
    };
  });
  return { upcoming, resources: rows };
}
