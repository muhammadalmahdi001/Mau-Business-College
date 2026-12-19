// A42 PATH022 — RPL path integration. Units credited by an approved recognition-of-prior-learning application count as completed on the learner's path and are marked as credited; staff can preview the effect before a decision.
import { prisma } from "./prisma.js";
import { loadPath, rplCredited, studentById, stepFacts } from "./a42-path-core.js";
import { applyRpl } from "./a42-path-rules.js";
import { mustViewPath, mustBeStudent, type Actor } from "./a42-kit.js";
export async function forStudent(actor: Actor, pathId: string, studentId: string) {
  mustViewPath(actor);
  const s = await studentById(studentId);
  const p = await loadPath(pathId);
  const credited = await rplCredited(studentId, s.programmeId);
  return { learner: s.fullName, ...applyRpl(stepFacts(p), credited), credited };
}
export async function mine(actor: Actor, pathId: string) {
  const st = await mustBeStudent(actor);
  const s = await studentById(st.id);
  const p = await loadPath(pathId);
  const credited = await rplCredited(st.id, s.programmeId);
  const r = applyRpl(stepFacts(p), credited);
  const units = new Map(p.steps.map((x) => [x.id, x.unit.title]));
  return {
    creditedSteps: r.creditedSteps.map((id) => ({ stepId: id, unit: units.get(id) })),
    remainingMandatory: r.remainingMandatory,
  };
}
export async function pendingFor(actor: Actor, programmeId: string) {
  mustViewPath(actor);
  return prisma.rplApplication
    .findMany({
      where: { programmeId, decision: null },
      select: { id: true, applicantName: true, experienceSummary: true },
      take: 100,
    })
    .catch(() => []);
}
