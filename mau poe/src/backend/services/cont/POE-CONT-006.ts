import { defineService } from "../../core/service";
export default defineService<
  {
    attempts: Array<{ at: string; outcome: string }>;
    maxAttempts: number;
    coolingOffDays?: number;
    asOf?: string;
    policyBlocked?: boolean;
  },
  { eligible: boolean; attemptsUsed: number; nextEligibleOn?: string; reason?: string }
>(
  {
    code: "POE-CONT-006",
    name: "Record reassessment opportunities",
    roles: ["trainer", "internal_assessor", "programme_coordinator"],
    covers: ["POE-CONT-020"],
  },
  ({ attempts, maxAttempts, coolingOffDays = 0, asOf, policyBlocked }, ctx) => {
    const used = attempts.length;
    if (policyBlocked)
      return { eligible: false, attemptsUsed: used, reason: "blocked by programme policy" };
    if (used >= maxAttempts)
      return {
        eligible: false,
        attemptsUsed: used,
        reason: "maximum attempts reached; refer to programme coordinator",
      };
    const last = attempts
      .map((a) => a.at)
      .sort()
      .pop();
    const now = new Date(asOf ?? ctx.now().toISOString());
    if (last && coolingOffDays) {
      const next = new Date(new Date(last).getTime() + coolingOffDays * 86400000);
      if (next > now)
        return {
          eligible: false,
          attemptsUsed: used,
          nextEligibleOn: next.toISOString().slice(0, 10),
          reason: "cooling-off period",
        };
    }
    return { eligible: true, attemptsUsed: used };
  },
);
