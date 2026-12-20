import { defineService } from "../../core/service";

export interface SimulationPolicy {
  unitCode: string;
  simulationPermitted: boolean;
  maxSimulatedPct: number;
  realismChecklist: string[];
  requiresRealWorkCriteria: string[];
}
export interface SimulationAssessmentInput {
  policy: SimulationPolicy;
  criteria: string[];
  plannedSimulated: string[];
  realismConfirmed: string[];
  assessorOnSite: boolean;
}
export interface SimulationAssessmentOutput {
  permitted: boolean;
  reasons: string[];
  simulatedPct: number;
  mustUseRealWork: string[];
  realismGaps: string[];
}

/** Decides whether simulation may be used to assess a unit: policy permission, real-work criteria, share limit and realism checklist. */
export default defineService<SimulationAssessmentInput, SimulationAssessmentOutput>(
  {
    code: "POE-ASMT-018",
    name: "Support simulation-based assessment where permitted",
    roles: ["internal_assessor", "programme_coordinator", "internal_verifier", "qa_officer"],
  },
  ({ policy, criteria, plannedSimulated, realismConfirmed, assessorOnSite }) => {
    const reasons: string[] = [];
    if (!policy.simulationPermitted && plannedSimulated.length)
      reasons.push(`simulation is not permitted for unit ${policy.unitCode}`);
    const mustUseRealWork = plannedSimulated.filter((c) =>
      policy.requiresRealWorkCriteria.includes(c),
    );
    if (mustUseRealWork.length)
      reasons.push(
        `criteria that require real work cannot be simulated: ${mustUseRealWork.join(", ")}`,
      );
    const outside = plannedSimulated.filter((c) => !criteria.includes(c));
    if (outside.length) reasons.push(`planned criteria not in the unit: ${outside.join(", ")}`);
    const simulatedPct = criteria.length
      ? Math.round(
          (plannedSimulated.filter((c) => criteria.includes(c)).length / criteria.length) * 1000,
        ) / 10
      : 0;
    if (simulatedPct > policy.maxSimulatedPct)
      reasons.push(`${simulatedPct}% simulated exceeds the ${policy.maxSimulatedPct}% limit`);
    const realismGaps = plannedSimulated.length
      ? policy.realismChecklist.filter((r) => !realismConfirmed.includes(r))
      : [];
    if (realismGaps.length) reasons.push(`realism checks not confirmed: ${realismGaps.join(", ")}`);
    if (plannedSimulated.length && !assessorOnSite)
      reasons.push("an assessor must be present when simulation is used");
    return { permitted: reasons.length === 0, reasons, simulatedPct, mustUseRealWork, realismGaps };
  },
);
