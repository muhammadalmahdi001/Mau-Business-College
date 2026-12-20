import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface NotYetInput {
  outcome: string;
  notYetValues: string[];
  gaps: Array<{ criterionId: string; description: string }>;
  feedback: string;
  reassessment: { plan: string; earliestOn: string; attemptNo: number; maxAttempts: number };
  asOf: string;
}
export interface NotYetOutput {
  valid: boolean;
  problems: string[];
  attemptsRemaining: number;
  reassessmentOpensOn: string | null;
}

/** Validates a not-yet-competent (or scheme-equivalent) outcome: it must name the gaps, give feedback and set a realistic reassessment path. */
export default defineService<NotYetInput, NotYetOutput>(
  {
    code: "POE-ASSR-021",
    name: "Support not-yet-competent or equivalent applicable outcomes",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ outcome, notYetValues, gaps, feedback, reassessment, asOf }) => {
    ensure(isoOk(asOf) && isoOk(reassessment.earliestOn), "dates must be valid");
    const problems: string[] = [];
    if (!notYetValues.includes(outcome))
      problems.push(`'${outcome}' is not one of this scheme's not-yet-competent outcomes`);
    if (gaps.length === 0) problems.push("name at least one criterion that was not demonstrated");
    gaps
      .filter((g) => g.description.trim().length < 10)
      .forEach((g) => problems.push(`${g.criterionId}: describe the gap (10+ characters)`));
    if (feedback.trim().length < 30)
      problems.push("feedback for the learner needs at least 30 characters");
    if (reassessment.plan.trim().length < 20)
      problems.push("the reassessment plan needs at least 20 characters");
    if (Date.parse(reassessment.earliestOn) < Date.parse(asOf))
      problems.push("the earliest reassessment date is in the past");
    const attemptsRemaining = Math.max(0, reassessment.maxAttempts - reassessment.attemptNo);
    if (attemptsRemaining === 0)
      problems.push("no reassessment attempts remain; refer to the coordinator");
    return {
      valid: problems.length === 0,
      problems,
      attemptsRemaining,
      reassessmentOpensOn: problems.length === 0 ? reassessment.earliestOn.slice(0, 10) : null,
    };
  },
);
