// A42 PATH — one place that writes a step's unlock rule (merging fields), validates it, records a path revision and bumps the path version.
import { prisma } from "./prisma.js";
import { fail, audit, type Actor } from "./a42-kit.js";
import { ruleProblem, type StepRule } from "./a42-path-rules.js";
import type { LoadedPath } from "./a42-path-core.js";
import { recordRevision } from "./path-revision-management-service.js";
export async function upsertRule(
  actor: Actor,
  p: LoadedPath,
  stepId: string,
  patch: Partial<StepRule>,
  reason = "Unlock rule changed",
) {
  const step = p.steps.find((s) => s.id === stepId);
  if (!step) return fail(404, "That step is not on this path.");
  const bad = ruleProblem(
    patch,
    p.steps.map((s) => s.unitId),
    step.unitId,
  );
  if (bad) return fail(400, bad);
  if (patch.releaseAfterStepId && !p.steps.some((s) => s.id === patch.releaseAfterStepId))
    return fail(400, "The release step must be on this path.");
  if (patch.releaseAfterStepId === stepId) return fail(400, "A step cannot wait for itself.");
  const before = await recordRevision(actor, p.id, reason);
  const cur = p.rules.find((r) => r.stepId === stepId);
  const data = {
    mode: patch.mode ?? cur?.mode ?? "free",
    prerequisiteUnitIds: (patch.prerequisiteUnitIds ?? cur?.prerequisiteUnitIds ?? []) as object,
    requirePreviousComplete: patch.requirePreviousComplete ?? cur?.requirePreviousComplete ?? false,
    minScore: patch.minScore !== undefined ? patch.minScore : (cur?.minScore ?? null),
    scoreUnitId: patch.scoreUnitId !== undefined ? patch.scoreUnitId : (cur?.scoreUnitId ?? null),
    releaseAt: patch.releaseAt !== undefined ? patch.releaseAt : (cur?.releaseAt ?? null),
    releaseAfterStepId:
      patch.releaseAfterStepId !== undefined
        ? patch.releaseAfterStepId
        : (cur?.releaseAfterStepId ?? null),
    releaseAfterDays:
      patch.releaseAfterDays !== undefined
        ? patch.releaseAfterDays
        : (cur?.releaseAfterDays ?? null),
    minAttendancePct:
      patch.minAttendancePct !== undefined
        ? patch.minAttendancePct
        : (cur?.minAttendancePct ?? null),
    competencyIds: (patch.competencyIds ?? cur?.competencyIds ?? []) as object,
    minCompetencyLevel: patch.minCompetencyLevel ?? cur?.minCompetencyLevel ?? "competent",
    mandatory: patch.mandatory ?? cur?.mandatory ?? !step.isOptional,
    updatedById: actor.id,
    updatedAt: new Date(),
  };
  const row = await prisma.pathStepRule.upsert({
    where: { stepId },
    create: { stepId, pathId: p.id, ...data },
    update: data,
  });
  if (patch.mandatory !== undefined && patch.mandatory === step.isOptional)
    await prisma.learningPathStep.update({
      where: { id: stepId },
      data: { isOptional: !patch.mandatory },
    });
  await audit(actor.id, "path.rule.set", "LearningPathStep", stepId, {
    keys: Object.keys(patch),
    revision: before.version,
  });
  return row;
}
