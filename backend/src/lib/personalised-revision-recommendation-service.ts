// A42 PATH012 — personalised revision recommendations. From a learner's graded work and per-outcome quiz results, ranks the units and outcomes that need revision, says why in plain words, and points to the lessons that cover them.
import { prisma } from "./prisma.js";
import { unitPerformance, lessonsForUnit, replaceOpen } from "./a42-path-reco.js";
import { revisionPlan } from "./a42-path-rules.js";
import { fail, mustBeStudent, type Actor } from "./a42-kit.js";
export async function forMe(actor: Actor, o: { pathId?: string; programmeWide?: boolean } = {}) {
  const st = await mustBeStudent(actor);
  const full = await prisma.student.findUnique({
    where: { id: st.id },
    select: { programmeId: true },
  });
  const units = o.pathId
    ? (
        await prisma.learningPathStep.findMany({
          where: { pathId: o.pathId },
          select: { unitId: true },
        })
      ).map((s) => s.unitId)
    : (
        await prisma.enrollment.findMany({ where: { studentId: st.id }, select: { unitId: true } })
      ).map((e) => e.unitId);
  if (!units.length) return { items: [], note: "No units yet." };
  void full;
  const plan = revisionPlan(await unitPerformance(st.userId, units));
  const withLessons = await Promise.all(
    plan.map(async (p) => ({
      ...p,
      lessons: (await lessonsForUnit(p.unitId))
        .filter((l) => !p.outcome || l.outcomesCovered.some((c) => p.outcome!.startsWith(c)))
        .slice(0, 4)
        .map((l) => ({ id: l.id, title: l.title, type: l.contentType })),
    })),
  );
  const saved = await replaceOpen(
    st.id,
    "revision",
    withLessons.map((p) => ({
      unitId: p.unitId,
      outcome: p.outcome,
      title: `Revise ${p.title}${p.outcome ? `: ${p.outcome}` : ""}`,
      reason: p.reason,
      resourceRef: p.lessons[0]?.id ?? null,
      rank: p.rank,
    })),
  );
  return { items: withLessons, saved: saved.length };
}
export async function markDone(actor: Actor, id: string, status: "done" | "dismissed") {
  const st = await mustBeStudent(actor);
  const r = await prisma.pathRecommendation.findUnique({ where: { id } });
  if (!r || r.studentId !== st.id) return fail(404, "Recommendation not found.");
  return prisma.pathRecommendation.update({ where: { id }, data: { status } });
}
