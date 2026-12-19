// A45 INT003 — assessment-specific permitted-resource declarations: the trainer states whether an assessment is open book, which resources are allowed and whether learners may work together; learners see it in plain words, and it is checked against the AI declaration for contradictions.
import { prisma } from "./prisma.js";
import {
  resourceProblem,
  resourceSummary,
  aiResourceConflict,
  type ResourceDecl,
  type AiDecl,
} from "./a45-int-rules.js";
import {
  fail,
  audit,
  assessmentCtx,
  mustTeachCourse,
  mustOpenCourse,
  type Actor,
} from "./a45-int-kit.js";

export const toDecl = (r: {
  openBook: boolean;
  resources: unknown;
  collaboration: string;
}): ResourceDecl => ({
  openBook: r.openBook,
  resources: Array.isArray(r.resources) ? (r.resources as string[]) : [],
  collaboration: r.collaboration,
});
export async function declared(assessmentId: string): Promise<ResourceDecl | null> {
  const r = await prisma.a45IntResourceDeclaration.findUnique({ where: { assessmentId } });
  return r ? toDecl(r) : null;
}
export async function set(
  actor: Actor,
  assessmentId: string,
  i: ResourceDecl & { notes?: string | null },
) {
  const a = await assessmentCtx(assessmentId);
  await mustTeachCourse(actor, a.courseId);
  const bad = resourceProblem(i);
  if (bad) fail(400, bad);
  const ai = await prisma.a45IntAiDeclaration.findUnique({ where: { assessmentId } });
  const conflict = aiResourceConflict(
    i,
    ai
      ? ({
          level: ai.level,
          allowedUses: ai.allowedUses as string[],
          disclosureRequired: ai.disclosureRequired,
        } as AiDecl)
      : null,
  );
  const data = {
    openBook: i.openBook,
    resources: i.resources as never,
    collaboration: i.collaboration,
    notes: i.notes ?? null,
    setById: actor.id,
    updatedAt: new Date(),
  };
  const row = await prisma.a45IntResourceDeclaration.upsert({
    where: { assessmentId },
    create: { assessmentId, ...data },
    update: data,
  });
  await audit(actor.id, "int.resources.set", "A45IntResourceDeclaration", row.id, { assessmentId });
  return { ...row, warning: conflict };
}
export async function view(actor: Actor, assessmentId: string) {
  const a = await assessmentCtx(assessmentId);
  await mustOpenCourse(actor, a.courseId);
  const r = await prisma.a45IntResourceDeclaration.findUnique({ where: { assessmentId } });
  return r
    ? { ...toDecl(r), notes: r.notes, summary: resourceSummary(toDecl(r)) }
    : {
        declared: false,
        summary: "The trainer has not said which resources are allowed. Ask before you start.",
      };
}
export async function courseCoverage(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const as = await prisma.assessment.findMany({
    where: { courseId },
    select: { id: true, title: true },
    take: 500,
  });
  const have = new Set(
    (
      await prisma.a45IntResourceDeclaration.findMany({
        where: { assessmentId: { in: as.map((x) => x.id) } },
        select: { assessmentId: true },
      })
    ).map((r) => r.assessmentId),
  );
  return { total: as.length, declared: have.size, missing: as.filter((x) => !have.has(x.id)) };
}
