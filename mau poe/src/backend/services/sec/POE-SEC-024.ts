import { defineService } from "../../core/service";
export default defineService<
  {
    record: {
      id: string;
      closedAt: string;
      retentionYears: number;
      legalHold?: { id: string; placedBy: string; reason: string } | null;
      disposalApprovedBy?: string;
    };
    asOf?: string;
  },
  {
    action: "retain" | "eligible_for_disposal" | "blocked_by_legal_hold" | "disposal_approved";
    retainUntil: string;
    reason: string;
  }
>(
  {
    code: "POE-SEC-024",
    name: "Apply configurable retention policies",
    roles: ["registrar", "institution_admin", "qa_officer", "system_admin"],
    covers: ["POE-SEC-025", "POE-AUD-017", "POE-STO-015", "POE-STO-016"],
  },
  ({ record: r, asOf }, ctx) => {
    const until = new Date(r.closedAt);
    until.setUTCFullYear(until.getUTCFullYear() + r.retentionYears);
    const now = new Date(asOf ?? ctx.now().toISOString());
    const ru = until.toISOString();
    if (r.legalHold)
      return {
        action: "blocked_by_legal_hold",
        retainUntil: ru,
        reason: `legal hold ${r.legalHold.id}`,
      };
    if (now < until)
      return { action: "retain", retainUntil: ru, reason: "within retention period" };
    if (r.disposalApprovedBy)
      return {
        action: "disposal_approved",
        retainUntil: ru,
        reason: `approved by ${r.disposalApprovedBy}`,
      };
    return {
      action: "eligible_for_disposal",
      retainUntil: ru,
      reason: "retention elapsed; awaiting approval",
    };
  },
);
