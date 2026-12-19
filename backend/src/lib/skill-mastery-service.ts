// A42 SKL017 — skill mastery. A running mastery level per skill that weighs recent practice more than old and hard activities more than easy ones; "mastered" needs three attempts so one lucky score is not enough.
import { prisma } from "./prisma.js";
import { mustBeStudent, mustBeRole, fail, type Actor } from "./a42-kit.js";
export async function mine(actor: Actor) {
  const st = await mustBeStudent(actor);
  const rows = await prisma.skillMastery.findMany({
    where: { studentId: st.id },
    orderBy: { level: "desc" },
  });
  return {
    skills: rows.map((r) => ({
      skill: r.skill,
      level: r.level,
      status: r.status,
      attempts: r.attempts,
      lastScorePct: r.lastScorePct,
      updatedAt: r.updatedAt,
    })),
    mastered: rows.filter((r) => r.status === "mastered").length,
  };
}
export async function forStudent(actor: Actor, studentId: string) {
  mustBeRole(
    actor,
    [
      "TRAINER",
      "SUPER_ADMIN",
      "PRINCIPAL",
      "PROGRAMME_COORDINATOR",
      "DEPARTMENT_HEAD",
      "QA_OFFICER",
      "COUNSELLOR",
    ],
    "Not allowed.",
  );
  if (!(await prisma.student.findUnique({ where: { id: studentId }, select: { id: true } })))
    return fail(404, "Learner not found.");
  return prisma.skillMastery.findMany({ where: { studentId }, orderBy: { level: "desc" } });
}
export async function cohort(actor: Actor, skill: string) {
  mustBeRole(
    actor,
    [
      "TRAINER",
      "SUPER_ADMIN",
      "PRINCIPAL",
      "PROGRAMME_COORDINATOR",
      "DEPARTMENT_HEAD",
      "QA_OFFICER",
    ],
    "Not allowed.",
  );
  const g = await prisma.skillMastery.groupBy({
    by: ["status"],
    where: { skill },
    _count: { _all: true },
    _avg: { level: true },
  });
  return {
    skill,
    byStatus: g.map((x) => ({
      status: x.status,
      learners: x._count._all,
      avgLevel: Math.round((x._avg.level ?? 0) * 10) / 10,
    })),
  };
}
