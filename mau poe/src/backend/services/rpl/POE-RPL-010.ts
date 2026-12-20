import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    challenge: {
      unitCode: string;
      taskDescription: string;
      venueApproved: boolean;
      assessorId: string;
      learnerId: string;
      criteria: Array<{ criterionId: string; observedOutcome: "met" | "not_met" | "not_observed" }>;
      durationMin: number;
      identityConfirmed: boolean;
    };
  },
  { result: "all_met" | "gaps_remain" | "incomplete"; metCriteria: string[]; gapCriteria: string[] }
>(
  { code: "POE-RPL-010", name: "Support practical challenge assessments", roles: ["rpl_assessor"] },
  ({ challenge: c }) => {
    ensure(c.venueApproved, "practical challenge must be held in an approved environment");
    ensure(c.identityConfirmed, "confirm candidate identity");
    ensure(c.assessorId !== c.learnerId, "assessor cannot assess themselves");
    ensure(c.durationMin >= 15, "duration too short");
    ensure(c.taskDescription.trim().length >= 20, "describe the task");
    const met = c.criteria.filter((x) => x.observedOutcome === "met").map((x) => x.criterionId);
    const gap = c.criteria.filter((x) => x.observedOutcome === "not_met").map((x) => x.criterionId);
    const unobs = c.criteria.filter((x) => x.observedOutcome === "not_observed").length;
    return {
      result: unobs ? "incomplete" : gap.length ? "gaps_remain" : "all_met",
      metCriteria: met,
      gapCriteria: gap,
    };
  },
);
