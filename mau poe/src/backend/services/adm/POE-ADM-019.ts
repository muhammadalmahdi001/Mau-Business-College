import { defineService, ensure } from "../../core/service";
import { canonicalJson } from "../../core/hash";
export default defineService<
  {
    key: string;
    before: unknown;
    after: unknown;
    reason: string;
    sensitive: boolean;
    approval?: { approvedBy: string };
  },
  {
    entry: {
      key: string;
      before: unknown;
      after: unknown;
      by: string;
      at: string;
      reason: string;
      approvedBy?: string;
    } | null;
    needsApproval: boolean;
  }
>(
  {
    code: "POE-ADM-019",
    name: "Maintain configuration-change history",
    roles: ["institution_admin", "system_admin", "qa_officer"],
    covers: ["POE-ADM-020", "POE-SEC-019", "POE-ADM-024"],
  },
  (i, ctx) => {
    if (canonicalJson(i.before) === canonicalJson(i.after))
      return { entry: null, needsApproval: false };
    ensure(i.reason.trim().length >= 10, "reason required");
    if (i.sensitive) {
      if (!i.approval) return { entry: null, needsApproval: true };
      ensure(
        i.approval.approvedBy !== ctx.actor.id,
        "sensitive changes need a second approver (four-eyes)",
      );
    }
    return {
      entry: {
        key: i.key,
        before: i.before,
        after: i.after,
        by: ctx.actor.id,
        at: ctx.now().toISOString(),
        reason: i.reason,
        approvedBy: i.approval?.approvedBy,
      },
      needsApproval: false,
    };
  },
);
