import { defineService } from "../../core/service";
export default defineService<
  {
    appeal: {
      stage: "centre_review" | "institutional_panel" | "external_body";
      outcome?: "upheld" | "partially_upheld" | "dismissed";
      learnerSatisfied?: boolean;
      filedAt: string;
      stageStartedAt: string;
    };
    policy: { stageDays: Record<string, number>; escalationAllowedStages: string[] };
    asOf: string;
  },
  { canEscalate: boolean; nextStage: string | null; overdue: boolean; reason: string }
>(
  {
    code: "POE-APPEAL-013",
    name: "Support escalation under applicable policy",
    roles: ["qa_officer", "programme_coordinator", "institution_admin", "student"],
  },
  ({ appeal: a, policy, asOf }) => {
    const order = ["centre_review", "institutional_panel", "external_body"];
    const next = order[order.indexOf(a.stage) + 1] ?? null;
    const allowed = Math.floor((Date.parse(asOf) - Date.parse(a.stageStartedAt)) / 86400000);
    const overdue = allowed > (policy.stageDays[a.stage] ?? Infinity) && !a.outcome;
    if (!policy.escalationAllowedStages.includes(a.stage))
      return {
        canEscalate: false,
        nextStage: null,
        overdue,
        reason: "policy does not allow escalation from this stage",
      };
    if (!next)
      return { canEscalate: false, nextStage: null, overdue, reason: "final stage reached" };
    if (a.outcome && a.outcome !== "dismissed" && a.learnerSatisfied !== false)
      return { canEscalate: false, nextStage: null, overdue, reason: "outcome accepted" };
    if (!a.outcome && !overdue)
      return {
        canEscalate: false,
        nextStage: null,
        overdue,
        reason: "stage still within its time allowance",
      };
    return {
      canEscalate: true,
      nextStage: next,
      overdue,
      reason: overdue ? "stage time allowance exceeded" : "learner not satisfied with outcome",
    };
  },
);
