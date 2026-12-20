import { defineService } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface SupplementaryItem {
  criterionId: string;
  method: "practical_task" | "oral_questions" | "written_task" | "workplace_observation";
  dueOn: string;
  attemptNo: number;
}
export interface SupplementaryOutput {
  valid: boolean;
  problems: string[];
  byMethod: Record<string, number>;
  earliestDue: string | null;
  latestDue: string | null;
  attemptsExhausted: string[];
}

/** Plans supplementary assessment for RPL gaps: only for the identified gap criteria, one method each, dated after the decision, within the attempt limit. */
export default defineService<
  {
    gapCriterionIds: string[];
    plan: SupplementaryItem[];
    decisionDate: string;
    maxAttempts: number;
    maxDaysFromDecision: number;
  },
  SupplementaryOutput
>(
  {
    code: "POE-RPL-014",
    name: "Support supplementary assessment",
    roles: ["rpl_assessor", "programme_coordinator"],
  },
  ({ gapCriterionIds, plan, decisionDate, maxAttempts, maxDaysFromDecision }) => {
    const problems: string[] = [];
    const byMethod: Record<string, number> = {};
    const seen = new Set<string>();
    const exhausted: string[] = [];
    for (const p of plan) {
      if (!gapCriterionIds.includes(p.criterionId))
        problems.push(
          `${p.criterionId}: not a gap criterion, so no supplementary assessment is needed`,
        );
      if (seen.has(p.criterionId)) problems.push(`${p.criterionId}: planned twice`);
      seen.add(p.criterionId);
      if (!isoOk(p.dueOn)) {
        problems.push(`${p.criterionId}: invalid due date`);
        continue;
      }
      if (Date.parse(p.dueOn) <= Date.parse(decisionDate))
        problems.push(`${p.criterionId}: due on or before the decision date`);
      if ((Date.parse(p.dueOn) - Date.parse(decisionDate)) / 86400000 > maxDaysFromDecision)
        problems.push(
          `${p.criterionId}: due more than ${maxDaysFromDecision} days after the decision`,
        );
      if (p.attemptNo > maxAttempts) {
        problems.push(
          `${p.criterionId}: attempt ${p.attemptNo} exceeds the limit of ${maxAttempts}`,
        );
        exhausted.push(p.criterionId);
      }
      byMethod[p.method] = (byMethod[p.method] ?? 0) + 1;
    }
    gapCriterionIds
      .filter((g) => !seen.has(g))
      .forEach((g) => problems.push(`${g}: gap has no supplementary assessment planned`));
    const dues = plan
      .map((p) => p.dueOn)
      .filter(isoOk)
      .sort();
    return {
      valid: problems.length === 0,
      problems,
      byMethod,
      earliestDue: dues[0] ?? null,
      latestDue: dues[dues.length - 1] ?? null,
      attemptsExhausted: exhausted,
    };
  },
);
