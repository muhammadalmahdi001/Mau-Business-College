// A42 ANA039 — model monitoring. Compares today's learner data with the data the active model was trained on (population stability per feature), checks the model's age and accuracy trend, flags the run when drift is serious, and compares stored predictions with what actually happened.
import { prisma } from "./prisma.js";
import {
  driftReport,
  monitoringSummary,
  type FeatureStats,
  type Metrics,
} from "./a42-ana-rules.js";
import { ANA_ROLES, featureRows, loadLearners } from "./a42-ana-data.js";
import { activeRun, validateLive } from "./completion-prediction-service.js";
import { audit, mustBeRole, notify, activeUsersWithRole, type Actor } from "./a42-kit.js";
export async function check(actor: Actor | null, now = new Date()) {
  if (actor) mustBeRole(actor, ANA_ROLES, "Model monitoring is for senior academic staff.");
  const run = await activeRun();
  if (!run) return { status: "no_model", issues: ["No model has been trained yet."] };
  const learners = await loadLearners({ academicStatus: "ACTIVE" }, 3000);
  const rows = [...(await featureRows(learners, now)).values()];
  const drift =
    rows.length >= 20 ? driftReport(run.featureStats as unknown as FeatureStats, rows) : null;
  if (drift) {
    await prisma.predictionModelRun.update({
      where: { id: run.id },
      data: { driftScore: drift.score, driftFlag: drift.flag },
    });
    if (drift.flag && !run.driftFlag)
      for (const u of await activeUsersWithRole("QA_OFFICER", 3))
        await notify(
          u,
          "Prediction model drift",
          `Learner data has drifted from the data the model was trained on (PSI ${drift.score}). Consider retraining.`,
        );
  }
  const all = await prisma.predictionModelRun.findMany({
    where: { kind: "completion", status: { in: ["active", "superseded"] } },
    orderBy: { version: "desc" },
    take: 10,
  });
  const sum = monitoringSummary(
    all.map((r) => ({
      version: r.version,
      trainedAt: r.trainedAt,
      metrics: r.metrics as unknown as Metrics,
      driftScore: r.id === run.id && drift ? drift.score : r.driftScore,
      driftFlag: r.id === run.id && drift ? drift.flag : r.driftFlag,
    })),
    now,
  );
  if (actor)
    await audit(actor.id, "ana.model.monitor", "PredictionModelRun", run.id, {
      status: sum.status,
    });
  return {
    ...sum,
    modelVersion: run.version,
    drift,
    learnersChecked: rows.length,
    driftNote:
      rows.length < 20
        ? "Fewer than 20 active learners, so drift cannot be judged yet."
        : undefined,
    live: actor ? await validateLive(actor).catch(() => null) : null,
  };
}
export const sweep = (now = new Date()) => check(null, now);
