// A42 ANA012 — completion prediction with validation. A plain, explainable logistic model trained on past graduates and withdrawals, validated on held-out learners (accuracy against "always guess the common outcome", recall of non-completers, calibration) before it can be used; active learners are then scored with the three biggest reasons. Scores are for staff, to start a conversation, never to decide about a learner.
import { prisma } from "./prisma.js";
import {
  evaluate,
  explain,
  band,
  featureStats,
  fitStandardisation,
  predict,
  split,
  trainLogistic,
  trainingProblem,
  usable,
  riskRecall,
  liveValidation,
  driftReport,
  FEATURES,
  type Metrics,
  type Standardisation,
  type Weights,
  type FeatureStats,
} from "./a42-ana-rules.js";
import { ANA_ROLES, featureRows, labelledRows, loadLearners, labelOf } from "./a42-ana-data.js";
import { fail, audit, mustBeRole, type Actor } from "./a42-kit.js";
export async function activeRun() {
  return prisma.predictionModelRun.findFirst({
    where: { kind: "completion", status: "active" },
    orderBy: { trainedAt: "desc" },
  });
}
export async function train(actor: Actor, now = new Date()) {
  mustBeRole(actor, ANA_ROLES, "Training the prediction model is for senior academic staff.");
  const { rows } = await labelledRows(now);
  const bad = trainingProblem(rows);
  if (bad) return fail(422, bad);
  const { train: tr, test } = split(rows);
  const s = fitStandardisation(tr.map((r) => r.x));
  const m = trainLogistic(tr, s);
  const ev = evaluate(m, s, test);
  const u = usable(ev);
  const prev = await prisma.predictionModelRun.findFirst({
    where: { kind: "completion" },
    orderBy: { version: "desc" },
  });
  const version = (prev?.version ?? 0) + 1;
  const stats = featureStats(tr.map((r) => r.x));
  if (u.usable)
    await prisma.predictionModelRun.updateMany({
      where: { kind: "completion", status: "active" },
      data: { status: "superseded" },
    });
  const run = await prisma.predictionModelRun.create({
    data: {
      kind: "completion",
      version,
      weights: m as unknown as object,
      standardisation: s as unknown as object,
      metrics: { ...ev, riskRecall: riskRecall(ev) } as unknown as object,
      sampleSize: rows.length,
      trainSize: tr.length,
      testSize: test.length,
      featureStats: stats as unknown as object,
      status: u.usable ? "active" : "rejected",
      trainedById: actor.id,
      trainedAt: now,
    },
  });
  await audit(actor.id, "ana.model.train", "PredictionModelRun", run.id, {
    version,
    accuracy: ev.accuracy,
    usable: u.usable,
  });
  return {
    id: run.id,
    version,
    status: run.status,
    usable: u.usable,
    reasonsNotUsable: u.reasons,
    samples: { total: rows.length, train: tr.length, test: test.length },
    metrics: { ...ev, riskRecall: riskRecall(ev) },
    weights: m.w,
    limits: LIMITS,
  };
}
export const LIMITS =
  "Trained on past graduates and withdrawals only; it cannot see why a learner left. Inactivity is the longest gap in the record because past snapshots are not stored. Use it to prioritise conversations, not to decide anything about a learner.";
export async function scoreActive(
  actor: Actor,
  o: { programmeId?: string; limit?: number } = {},
  now = new Date(),
) {
  mustBeRole(actor, [...ANA_ROLES, "TRAINER", "COUNSELLOR"], "Not allowed.");
  const run = await activeRun();
  if (!run) return fail(409, "No validated model is active. Train one first.");
  const learners = await loadLearners(
    { academicStatus: "ACTIVE", ...(o.programmeId ? { programmeId: o.programmeId } : {}) },
    3000,
  );
  const f = await featureRows(learners, now);
  const m = run.weights as unknown as Weights,
    s = run.standardisation as unknown as Standardisation;
  const names = new Map(
    (
      await prisma.student.findMany({
        where: { id: { in: learners.map((l) => l.id) } },
        select: { id: true, fullName: true, studentNumber: true },
      })
    ).map((x) => [x.id, x]),
  );
  const scored = learners
    .map((l) => {
      const x = f.get(l.id)!;
      const p = predict(m, s, x);
      return {
        studentId: l.id,
        learner: names.get(l.id)?.fullName ?? "",
        studentNumber: names.get(l.id)?.studentNumber ?? "",
        probability: Math.round(p * 1000) / 1000,
        band: band(p),
        factors: explain(m, s, x),
      };
    })
    .sort((a, b) => a.probability - b.probability);
  await prisma.predictionScore.deleteMany({
    where: { runId: run.id, outcome: null, studentId: { in: scored.map((x) => x.studentId) } },
  });
  if (scored.length)
    await prisma.predictionScore.createMany({
      data: scored.map((x) => ({
        runId: run.id,
        studentId: x.studentId,
        probability: x.probability,
        band: x.band,
        factors: x.factors as unknown as object,
        scoredAt: now,
      })),
    });
  return {
    modelVersion: run.version,
    scored: scored.length,
    bands: Object.fromEntries(
      ["high_risk", "at_risk", "watch", "on_track"].map((b) => [
        b,
        scored.filter((x) => x.band === b).length,
      ]),
    ),
    learners: scored.slice(0, Math.min(o.limit ?? 100, 500)),
    limits: LIMITS,
  };
}
export async function forStudent(actor: Actor, studentId: string, now = new Date()) {
  mustBeRole(
    actor,
    [...ANA_ROLES, "TRAINER", "COUNSELLOR"],
    "Predictions are visible to staff only.",
  );
  const run = await activeRun();
  if (!run) return fail(409, "No validated model is active.");
  const [l] = await loadLearners({ id: studentId }, 1);
  if (!l) return fail(404, "Learner not found.");
  const x = (await featureRows([l], now)).get(l.id)!;
  const p = predict(
    run.weights as unknown as Weights,
    run.standardisation as unknown as Standardisation,
    x,
  );
  await audit(actor.id, "ana.prediction.view", "Student", studentId);
  return {
    probability: Math.round(p * 1000) / 1000,
    band: band(p),
    factors: explain(
      run.weights as unknown as Weights,
      run.standardisation as unknown as Standardisation,
      x,
    ),
    features: x,
    modelVersion: run.version,
    limits: LIMITS,
  };
}
export async function resolveOutcomes() {
  const open = await prisma.predictionScore.findMany({
    where: { outcome: null },
    select: { id: true, studentId: true },
    take: 5000,
  });
  const studs = await prisma.student.findMany({
    where: { id: { in: open.map((o) => o.studentId) } },
    select: { id: true, academicStatus: true },
  });
  let n = 0;
  for (const o of open) {
    const st = studs.find((s) => s.id === o.studentId);
    const y = st ? labelOf(st.academicStatus) : null;
    if (y == null) continue;
    await prisma.predictionScore.update({
      where: { id: o.id },
      data: { outcome: y === 1 ? "completed" : "not_completed" },
    });
    n++;
  }
  return { resolved: n };
}
export async function validateLive(actor: Actor) {
  mustBeRole(actor, ANA_ROLES, "Not allowed.");
  await resolveOutcomes();
  const run = await activeRun();
  if (!run) return fail(409, "No validated model is active.");
  return {
    modelVersion: run.version,
    ...liveValidation(
      (
        await prisma.predictionScore.findMany({
          where: { runId: run.id },
          select: { probability: true, outcome: true },
        })
      ).map((s) => ({ probability: s.probability, outcome: s.outcome })),
    ),
  };
}
export const runs = async (actor: Actor) => {
  mustBeRole(actor, ANA_ROLES, "Not allowed.");
  return prisma.predictionModelRun.findMany({
    where: { kind: "completion" },
    orderBy: { version: "desc" },
    take: 20,
    select: {
      id: true,
      version: true,
      status: true,
      metrics: true,
      sampleSize: true,
      trainedAt: true,
      driftScore: true,
      driftFlag: true,
    },
  });
};
export type { Metrics, FeatureStats };
export { FEATURES };
export { driftReport };
