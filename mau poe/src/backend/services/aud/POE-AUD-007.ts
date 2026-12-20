import { defineService } from "../../core/service";
export default defineService<
  {
    evidenceId: string;
    before: string[];
    after: string[];
    reason?: string;
    approvedBy?: string;
    evidenceStatus: string;
  },
  {
    entries: Array<{
      at: string;
      by: string;
      evidenceId: string;
      criterionId: string;
      change: "added" | "removed";
      reason?: string;
      approvedBy?: string;
    }>;
    requiresApproval: boolean;
  }
>(
  { code: "POE-AUD-007", name: "Record mappings added or removed", roles: "any" },
  ({ evidenceId, before, after, reason, approvedBy, evidenceStatus }, ctx) => {
    const b = new Set(before);
    const a = new Set(after);
    const e = [
      ...[...a]
        .filter((x) => !b.has(x))
        .sort()
        .map((c) => ({ c, change: "added" as const })),
      ...[...b]
        .filter((x) => !a.has(x))
        .sort()
        .map((c) => ({ c, change: "removed" as const })),
    ];
    const needs = ["submitted", "accepted"].includes(evidenceStatus) && e.length > 0;
    return {
      entries: e.map((x) => ({
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
        evidenceId,
        criterionId: x.c,
        change: x.change,
        reason,
        approvedBy,
      })),
      requiresApproval: needs && !approvedBy,
    };
  },
);
