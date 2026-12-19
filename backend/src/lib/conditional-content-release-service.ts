// A42 PATH006 — conditional content release. A step can open on a date, a number of days after another step is completed, or once attendance reaches a minimum; the learner sees why it is closed and when it opens.
import { loadPath, stepFacts, myFacts, titles } from "./a42-path-core.js";
import { pathState } from "./a42-path-rules.js";
import { fail, audit, mustManagePath, type Actor } from "./a42-kit.js";
import { upsertRule } from "./path-rule-store.js";
export async function setRelease(
  actor: Actor,
  pathId: string,
  stepId: string,
  i: {
    releaseAt?: Date | null;
    releaseAfterStepId?: string | null;
    releaseAfterDays?: number | null;
    minAttendancePct?: number | null;
  },
) {
  mustManagePath(actor);
  const p = await loadPath(pathId);
  const row = await upsertRule(
    actor,
    p,
    stepId,
    {
      releaseAt: i.releaseAt ?? null,
      releaseAfterStepId: i.releaseAfterStepId ?? null,
      releaseAfterDays: i.releaseAfterDays ?? null,
      minAttendancePct: i.minAttendancePct ?? null,
    },
    "Release condition changed",
  );
  await audit(
    actor.id,
    "path.release.set",
    "LearningPathStep",
    stepId,
    i as Record<string, unknown>,
  );
  return row;
}
export async function mine(actor: Actor, pathId: string) {
  const p = await loadPath(pathId);
  const { facts } = await myFacts(actor, p);
  const s = pathState(stepFacts(p), facts, titles(p));
  return s.steps
    .filter((x) => x.reasons.some((r) => r.code === "release" || r.code === "attendance"))
    .map((x) => ({
      stepId: x.stepId,
      unit: titles(p)(x.unitId),
      status: x.status,
      opensAt: x.releasesAt,
      conditions: x.reasons
        .filter((r) => r.code === "release" || r.code === "attendance")
        .map((r) => ({ met: r.met, detail: r.detail })),
    }));
}
