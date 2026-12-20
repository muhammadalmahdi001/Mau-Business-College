import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    decisions: Array<{ criterionId: string; outcome: string }>;
    attemptsUsed: number;
    maxAttempts: number;
    competentValues?: string[];
    remediationDone: boolean;
  },
  {
    recommendation: {
      scope: string[];
      conditions: string[];
      attemptNo: number;
      lastAttempt: boolean;
    } | null;
    reason: string;
  }
>(
  {
    code: "POE-ASSR-019",
    name: "Support reassessment recommendations",
    roles: ["internal_assessor", "rpl_assessor"],
  },
  ({ decisions, attemptsUsed, maxAttempts, competentValues = ["competent"], remediationDone }) => {
    const nyc = decisions
      .filter((d) => !competentValues.includes(d.outcome))
      .map((d) => d.criterionId);
    if (!nyc.length)
      return { recommendation: null, reason: "all criteria competent; no reassessment needed" };
    if (attemptsUsed >= maxAttempts)
      return {
        recommendation: null,
        reason: "maximum attempts used; refer to programme coordinator",
      };
    const cond = remediationDone ? [] : ["complete agreed improvement actions before reassessment"];
    return {
      recommendation: {
        scope: nyc,
        conditions: cond,
        attemptNo: attemptsUsed + 1,
        lastAttempt: attemptsUsed + 1 === maxAttempts,
      },
      reason: "reassess only criteria not yet competent",
    };
  },
);
