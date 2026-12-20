import { defineService } from "../../core/service";
import { daysBetween } from "../../core/validate";

export interface PlannedObservation {
  id: string;
  date: string;
  observerId: string;
  criterionIds: string[];
  setting: "workplace" | "workshop" | "simulated";
}
export interface ObservationPlanInput {
  learnerId: string;
  observations: PlannedObservation[];
  criterionIds: string[];
  minObservations: number;
  minGapDays?: number;
  qualifiedObserverIds: string[];
}
export interface ObservationPlanOutput {
  valid: boolean;
  problems: string[];
  uncovered: string[];
  criteriaObservedOnlyOnce: string[];
  tooClose: Array<{ a: string; b: string }>;
}

/** Validates an observation plan: enough observations, by qualified observers who are not the learner, spaced out, covering every criterion. */
export default defineService<ObservationPlanInput, ObservationPlanOutput>(
  {
    code: "POE-ASMT-009",
    name: "Support observation-based assessment",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor", "trainer"],
  },
  ({
    learnerId,
    observations,
    criterionIds,
    minObservations,
    minGapDays = 0,
    qualifiedObserverIds,
  }) => {
    const problems: string[] = [];
    if (observations.length < minObservations)
      problems.push(
        `${observations.length} observation(s) planned; at least ${minObservations} are required`,
      );
    observations.forEach((o) => {
      if (o.observerId === learnerId)
        problems.push(`${o.id}: a learner cannot observe their own performance`);
      else if (!qualifiedObserverIds.includes(o.observerId))
        problems.push(`${o.id}: observer ${o.observerId} is not on the qualified list`);
      o.criterionIds
        .filter((c) => !criterionIds.includes(c))
        .forEach((c) => problems.push(`${o.id}: criterion ${c} is not part of this assessment`));
    });
    const count = new Map<string, number>();
    observations.forEach((o) =>
      new Set(o.criterionIds).forEach((c) => count.set(c, (count.get(c) ?? 0) + 1)),
    );
    const uncovered = criterionIds.filter((c) => !count.has(c));
    if (uncovered.length) problems.push(`criteria never observed: ${uncovered.join(", ")}`);
    const criteriaObservedOnlyOnce = criterionIds.filter((c) => count.get(c) === 1);
    const sorted = [...observations].sort((a, b) => a.date.localeCompare(b.date));
    const tooClose: ObservationPlanOutput["tooClose"] = [];
    for (let i = 1; i < sorted.length; i++)
      if (daysBetween(sorted[i - 1].date, sorted[i].date) < minGapDays)
        tooClose.push({ a: sorted[i - 1].id, b: sorted[i].id });
    if (tooClose.length)
      problems.push(`${tooClose.length} observation pair(s) are closer than ${minGapDays} day(s)`);
    return {
      valid: problems.length === 0,
      problems,
      uncovered,
      criteriaObservedOnlyOnce,
      tooClose,
    };
  },
);
