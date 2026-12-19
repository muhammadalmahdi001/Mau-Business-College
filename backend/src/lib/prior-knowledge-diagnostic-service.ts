// A42 PATH021 — prior-knowledge diagnostics. Staff set a short diagnostic per path (questions mapped to units); a learner takes it, scores per unit are computed, and units they clearly know can be skipped while borderline ones are fast-tracked. The answer key never leaves the server.
import { prisma } from "./prisma.js";
import { diagnosticProblem, placement, type DiagQuestion } from "./a42-path-rules.js";
import { fail, audit, mustBeStudent, mustManagePath, type Actor } from "./a42-kit.js";
import { loadPath } from "./a42-path-core.js";
export async function setQuestions(
  actor: Actor,
  pathId: string,
  questions: DiagQuestion[],
  skipAtPct = 80,
  fastTrackAtPct = 50,
) {
  mustManagePath(actor);
  const p = await loadPath(pathId);
  const bad = diagnosticProblem(questions);
  if (bad) return fail(400, bad);
  if (questions.some((q) => !p.steps.some((s) => s.unitId === q.unitId)))
    return fail(400, "Every question must map to a unit on this path.");
  if (new Set(questions.map((q) => q.id)).size !== questions.length)
    return fail(400, "Question ids must be unique.");
  if (!(fastTrackAtPct < skipAtPct && skipAtPct <= 100 && fastTrackAtPct >= 1))
    return fail(400, "Fast-track must be below the skip score, both between 1 and 100.");
  const row = await prisma.pathDiagnosticSet.upsert({
    where: { pathId },
    create: {
      pathId,
      questions: questions as object,
      skipAtPct,
      fastTrackAtPct,
      updatedById: actor.id,
    },
    update: {
      questions: questions as object,
      skipAtPct,
      fastTrackAtPct,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "path.diagnostic.set", "LearningPath", pathId, { n: questions.length });
  return { pathId, questions: questions.length, id: row.id };
}
export async function forLearner(actor: Actor, pathId: string) {
  await mustBeStudent(actor);
  const s = await prisma.pathDiagnosticSet.findUnique({ where: { pathId } });
  if (!s) return fail(404, "This path has no diagnostic.");
  return {
    pathId,
    questions: (s.questions as unknown as DiagQuestion[]).map((q) => ({
      id: q.id,
      prompt: q.prompt,
      options: q.options,
    })),
  };
}
export async function submit(actor: Actor, pathId: string, answers: Record<string, number>) {
  const st = await mustBeStudent(actor);
  const s = await prisma.pathDiagnosticSet.findUnique({ where: { pathId } });
  if (!s) return fail(404, "This path has no diagnostic.");
  if (
    await prisma.pathDiagnostic.count({
      where: { studentId: st.id, pathId, takenAt: { gte: new Date(Date.now() - 86_400_000) } },
    })
  )
    return fail(429, "You can take this diagnostic once a day.");
  const qs = s.questions as unknown as DiagQuestion[];
  const r = placement(qs, answers, s.skipAtPct, s.fastTrackAtPct);
  const row = await prisma.pathDiagnostic.create({
    data: {
      studentId: st.id,
      pathId,
      answers: answers as object,
      scorePct: r.scorePct,
      placement: r.placement,
      skippedUnitIds: r.skippedUnitIds as object,
    },
  });
  return {
    id: row.id,
    scorePct: r.scorePct,
    placement: r.placement,
    units: r.units,
    skippableUnitIds: r.skippedUnitIds,
    fastTrackUnitIds: r.fastTrackUnitIds,
    note: "Skippable units are only suggestions until a trainer confirms them.",
  };
}
export async function confirmSkips(actor: Actor, diagnosticId: string) {
  mustManagePath(actor);
  const d = await prisma.pathDiagnostic.findUnique({ where: { id: diagnosticId } });
  if (!d) return fail(404, "Diagnostic result not found.");
  const steps = await prisma.learningPathStep.findMany({
    where: {
      pathId: d.pathId,
      unitId: { in: (d.skippedUnitIds as string[]) ?? [] },
      isOptional: false,
    },
    select: { unitId: true },
  });
  await audit(actor.id, "path.diagnostic.confirm", "PathDiagnostic", diagnosticId, {
    units: steps.map((s) => s.unitId),
  });
  return {
    confirmedUnitIds: steps.map((s) => s.unitId),
    note: "Record these units as credited through RPL or competency evidence so the path counts them.",
  };
}
