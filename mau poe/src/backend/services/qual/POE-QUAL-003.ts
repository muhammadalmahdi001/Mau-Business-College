import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export default defineService<
  { evidence: Evidence[]; maxAgeDays: number; asOf?: string; perKind?: Record<string, number> },
  Array<{
    evidenceId: string;
    current: boolean;
    ageDays: number;
    limitDays: number;
    expired: boolean;
  }>
>(
  {
    code: "POE-QUAL-003",
    name: "Assess evidence currency against applicable rules",
    roles: ["internal_assessor", "internal_verifier", "rpl_assessor", "qa_officer"],
    covers: ["POE-QUAL-022", "POE-QUAL-023"],
  },
  ({ evidence, maxAgeDays, asOf, perKind = {} }, ctx) => {
    const now = new Date(asOf ?? ctx.now().toISOString()).getTime();
    return evidence.map((e) => {
      const age = Math.floor((now - new Date(e.collectedAt).getTime()) / 86400000);
      const lim = perKind[e.kind] ?? maxAgeDays;
      const expired = !!e.validUntil && new Date(e.validUntil).getTime() < now;
      return {
        evidenceId: e.id,
        current: age <= lim && !expired,
        ageDays: age,
        limitDays: lim,
        expired,
      };
    });
  },
);
