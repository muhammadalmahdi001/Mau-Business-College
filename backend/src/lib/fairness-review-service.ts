// A42 ANA040 — fairness review. Compares the model's error rates across programmes, intakes and study modes on held-out learners: how often completers are wrongly flagged at risk, how often non-completers are missed, and accuracy. Small groups are hidden; a gap is a flag to investigate, not a verdict, and the review states what it cannot see. A senior reviewer records a decision.
import { prisma } from "./prisma.js";
import {
  FAIR_LIMITS,
  GROUP_FIELDS,
  MIN_GROUP,
  fairDecisionProblem,
  fairnessByGroup,
  predict,
  split,
  type Standardisation,
  type Weights,
} from "./a42-ana-rules.js";
import { ANA_ROLES, labelledRows } from "./a42-ana-data.js";
import { activeRun } from "./completion-prediction-service.js";
import { fail, audit, mustBeRole, type Actor } from "./a42-kit.js";
export async function review(actor: Actor, groupBy: string, now = new Date()) {
  mustBeRole(actor, ANA_ROLES, "Fairness reviews are for senior academic staff.");
  if (!(GROUP_FIELDS as readonly string[]).includes(groupBy))
    return fail(400, `Group by one of: ${GROUP_FIELDS.join(", ")}.`);
  const run = await activeRun();
  if (!run) return fail(409, "No validated model is active.");
  const { rows } = await labelledRows(now);
  const { test } = split(rows);
  if (test.length < 20) return fail(422, "Not enough held-out learners to compare groups.");
  const m = run.weights as unknown as Weights,
    s = run.standardisation as unknown as Standardisation;
  let label = (g: string) => g;
  if (groupBy === "programme") {
    const ps = await prisma.programme.findMany({
      where: { id: { in: [...new Set(test.map((t) => t.groups?.programme ?? ""))] } },
      select: { id: true, name: true },
    });
    label = (g) => ps.find((p) => p.id === g)?.name ?? g;
  }
  const r = fairnessByGroup(
    test.map((t) => ({
      p: predict(m, s, t.x),
      y: t.y,
      group: label(t.groups?.[groupBy] ?? "unknown"),
    })),
    MIN_GROUP,
  );
  const row = await prisma.fairnessReview.create({
    data: {
      runId: run.id,
      groupBy,
      minGroupSize: MIN_GROUP,
      groups: r.groups as unknown as object,
      flags: r.flags as unknown as object,
      limits: FAIR_LIMITS,
      reviewedById: actor.id,
    },
  });
  await audit(actor.id, "ana.fairness.review", "FairnessReview", row.id, {
    groupBy,
    flags: r.flags.length,
  });
  return {
    id: row.id,
    modelVersion: run.version,
    groupBy,
    heldOutLearners: test.length,
    groups: r.groups,
    hiddenSmallGroups: r.suppressed,
    flags: r.flags,
    limits: FAIR_LIMITS,
  };
}
export async function decide(actor: Actor, id: string, decision: string, note: string) {
  mustBeRole(
    actor,
    ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"],
    "Decisions are for the principal and QA.",
  );
  const bad = fairDecisionProblem(decision, note);
  if (bad) return fail(400, bad);
  const r = await prisma.fairnessReview.findUnique({ where: { id } });
  if (!r) return fail(404, "Review not found.");
  if (decision === "retire_model")
    await prisma.predictionModelRun.update({ where: { id: r.runId }, data: { status: "retired" } });
  const u = await prisma.fairnessReview.update({
    where: { id },
    data: { decision, decisionNote: note.trim().slice(0, 600) },
  });
  await audit(actor.id, "ana.fairness.decide", "FairnessReview", id, { decision });
  return u;
}
export const history = async (actor: Actor) => {
  mustBeRole(actor, ANA_ROLES, "Not allowed.");
  return prisma.fairnessReview.findMany({
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, runId: true, groupBy: true, flags: true, decision: true, createdAt: true },
  });
};
