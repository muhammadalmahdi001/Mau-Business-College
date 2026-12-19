// A41 GAM006 — competency milestones. Staff set milestones ("reach competent in 3 competencies"); a competency counts when the learner's record is at "competent" or "advanced" and was verified by a trainer or employer — never self-claimed. Filtering by course counts only competencies mapped to that course's unit.
import { prisma } from "./prisma.js";
import * as kit from "./milestone-kit.js";
import type { Actor } from "./a41-kit.js";
const attained = async (studentId: string, courseId: string | null) => {
  let ids: string[] | undefined;
  if (courseId) {
    const c = await prisma.course.findUnique({ where: { id: courseId }, select: { unitId: true } });
    ids = c
      ? (
          await prisma.unitCompetency.findMany({
            where: { unitId: c.unitId },
            select: { competencyId: true },
            take: 500,
          })
        ).map((u) => u.competencyId)
      : [];
  }
  return prisma.competencyRecord.count({
    where: {
      studentId,
      level: { in: ["competent", "advanced"] },
      OR: [{ trainerVerifiedById: { not: null } }, { industryVerifiedByEmployerId: { not: null } }],
      ...(ids ? { competencyId: { in: ids } } : {}),
    },
  });
};
export const define = (
  actor: Actor,
  o: { courseId?: string; title: string; threshold: number; rewardPoints: number },
) => kit.define(actor, "competency", o);
export const mine = (actor: Actor) =>
  kit.listWithProgress(actor, "competency", (courseId, sid) => attained(sid, courseId));
export const check = (student: { id: string; userId: string }, courseId: string | null) =>
  kit.award(student, "competency", courseId, (c) => attained(student.id, c));
