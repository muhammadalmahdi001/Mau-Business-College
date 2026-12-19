// A42 PATH005 — mandatory activities. The steps a learner must finish for the path to count as complete, with progress over mandatory steps only and what is still to do.
import { loadPath, stepFacts, myFacts, titles } from "./a42-path-core.js";
import { pathState } from "./a42-path-rules.js";
import type { Actor } from "./a42-kit.js";
export async function mine(actor: Actor, pathId: string) {
  const p = await loadPath(pathId);
  const { facts } = await myFacts(actor, p);
  const s = pathState(stepFacts(p), facts, titles(p));
  const m = s.steps.filter((x) => x.mandatory);
  return {
    pathId,
    title: p.title,
    mandatoryTotal: s.mandatoryTotal,
    mandatoryDone: s.mandatoryDone,
    progressPct: s.progressPct,
    complete: s.complete,
    remaining: m
      .filter((x) => !x.completed)
      .map((x) => ({
        stepId: x.stepId,
        unit: titles(p)(x.unitId),
        status: x.status,
        blockedBy: x.blockedBy.map((b) => b.detail),
      })),
    next: s.nextStepId,
  };
}
