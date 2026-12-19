// A45 INT004 — assessment-specific AI-use declarations: the trainer states how much AI help is acceptable (none, planning, editing, full), what for, and whether learners must disclose it; the level also feeds the AI gateway's assessment policy so the tutor behaves the same way.
import { prisma } from "./prisma.js";
import { aiProblem, aiResourceConflict, AI_LEVELS, AI_USES, type AiDecl } from "./a45-int-rules.js";
import { toDecl } from "./assessment-permitted-resources-service.js";
import {
  fail,
  audit,
  assessmentCtx,
  mustTeachCourse,
  mustOpenCourse,
  type Actor,
} from "./a45-int-kit.js";

export const fromRow = (r: {
  level: string;
  allowedUses: unknown;
  disclosureRequired: boolean;
}): AiDecl => ({
  level: r.level,
  allowedUses: Array.isArray(r.allowedUses) ? (r.allowedUses as string[]) : [],
  disclosureRequired: r.disclosureRequired,
});
export async function declared(assessmentId: string): Promise<AiDecl | null> {
  const r = await prisma.a45IntAiDeclaration.findUnique({ where: { assessmentId } });
  return r ? fromRow(r) : null;
}
export async function set(
  actor: Actor,
  assessmentId: string,
  i: AiDecl & { notes?: string | null },
) {
  const a = await assessmentCtx(assessmentId);
  await mustTeachCourse(actor, a.courseId);
  const bad = aiProblem(i);
  if (bad) fail(400, bad);
  const res = await prisma.a45IntResourceDeclaration.findUnique({ where: { assessmentId } });
  const conflict = aiResourceConflict(res ? toDecl(res) : null, i);
  const data = {
    level: i.level,
    allowedUses: i.allowedUses as never,
    disclosureRequired: i.disclosureRequired,
    notes: i.notes ?? null,
    setById: actor.id,
    updatedAt: new Date(),
  };
  const row = await prisma.a45IntAiDeclaration.upsert({
    where: { assessmentId },
    create: { assessmentId, ...data },
    update: data,
  });
  await audit(actor.id, "int.ai.set", "A45IntAiDeclaration", row.id, {
    assessmentId,
    level: i.level,
  });
  return { ...row, warning: conflict };
}
export async function view(actor: Actor, assessmentId: string) {
  const a = await assessmentCtx(assessmentId);
  await mustOpenCourse(actor, a.courseId);
  const r = await prisma.a45IntAiDeclaration.findUnique({ where: { assessmentId } });
  return r
    ? {
        ...fromRow(r),
        notes: r.notes,
        summary:
          r.level === "none"
            ? "AI help is not allowed in this assessment."
            : `AI may be used for ${fromRow(r)
                .allowedUses.map((u) => u.replace(/_/g, " "))
                .join(", ")}.${r.disclosureRequired ? " You must say how you used it." : ""}`,
      }
    : { declared: false, summary: "No AI rule has been stated. Ask your trainer before using AI." };
}
export const options = () => ({ levels: AI_LEVELS, uses: AI_USES });
export async function courseCoverage(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const as = await prisma.assessment.findMany({
    where: { courseId },
    select: { id: true, title: true },
    take: 500,
  });
  const rows = await prisma.a45IntAiDeclaration.findMany({
    where: { assessmentId: { in: as.map((x) => x.id) } },
    select: { assessmentId: true, level: true },
  });
  const have = new Set(rows.map((r) => r.assessmentId));
  const byLevel: Record<string, number> = {};
  for (const r of rows) byLevel[r.level] = (byLevel[r.level] ?? 0) + 1;
  return {
    total: as.length,
    declared: have.size,
    byLevel,
    missing: as.filter((x) => !have.has(x.id)),
  };
}
