import { defineService } from "../../core/service";
export default defineService<
  {
    dispute: {
      raisedBy: "assessor" | "verifier" | "learner";
      daysOpen: number;
      priorEscalations: number;
      involvesAllegation: boolean;
      outcomeAtStake: "competence" | "process" | "both";
    };
    policy: {
      levels: Array<{ level: string; handler: string; maxDays: number }>;
      allegationHandler: string;
    };
  },
  { level: string; handler: string; reason: string; overdue: boolean }
>(
  {
    code: "POE-VER-019",
    name: "Escalate unresolved assessment disputes",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator"],
    covers: ["POE-VER-028"],
  },
  ({ dispute: d, policy }) => {
    if (d.involvesAllegation)
      return {
        level: "formal_procedure",
        handler: policy.allegationHandler,
        reason: "allegations are routed to the formal procedure, not resolved in moderation",
        overdue: false,
      };
    let idx = Math.min(d.priorEscalations, policy.levels.length - 1);
    const cur = policy.levels[idx];
    const over = d.daysOpen > cur.maxDays;
    if (over && idx < policy.levels.length - 1) idx++;
    const t = policy.levels[idx];
    return {
      level: t.level,
      handler: t.handler,
      reason: over
        ? `time allowance of ${cur.maxDays} days at ${cur.level} exceeded`
        : `current level: ${cur.level}`,
      overdue: over,
    };
  },
);
