import { defineService } from "../../core/service";

export interface UnitDecisionInput {
  unitId: string;
  unitOutcome: "competent" | "not_yet_competent";
  criteria: Array<{ id: string; required: boolean; met: boolean | null }>;
  decidedBy: string;
  verifiedBy?: string;
}
export interface UnitDecisionOutput {
  consistent: boolean;
  problems: string[];
  supportedOutcome: "competent" | "not_yet_competent" | "pending";
}

/** Checks a unit-level decision against its criterion results so a unit cannot be called competent over an unmet or undecided required criterion. */
export default defineService<UnitDecisionInput, UnitDecisionOutput>(
  {
    code: "POE-DEC-006",
    name: "Record unit-level decisions",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor", "internal_verifier"],
  },
  ({ unitId, unitOutcome, criteria, decidedBy, verifiedBy }) => {
    const problems: string[] = [];
    const req = criteria.filter((c) => c.required);
    const unmet = req.filter((c) => c.met === false),
      pending = req.filter((c) => c.met === null);
    const supportedOutcome = unmet.length
      ? "not_yet_competent"
      : pending.length
        ? "pending"
        : "competent";
    if (unitOutcome === "competent" && unmet.length)
      problems.push(
        `unit ${unitId} is marked competent but required criteria are not met: ${unmet.map((c) => c.id).join(", ")}`,
      );
    if (unitOutcome === "competent" && pending.length)
      problems.push(
        `unit ${unitId} is marked competent but required criteria are undecided: ${pending.map((c) => c.id).join(", ")}`,
      );
    if (unitOutcome === "not_yet_competent" && supportedOutcome === "competent")
      problems.push(
        `unit ${unitId} is marked not yet competent although every required criterion is met`,
      );
    if (verifiedBy && verifiedBy === decidedBy)
      problems.push("the unit decision cannot be verified by the person who made it");
    return { consistent: problems.length === 0, problems, supportedOutcome };
  },
);
