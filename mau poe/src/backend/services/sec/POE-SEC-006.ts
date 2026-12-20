import { defineService } from "../../core/service";

export type AdminAction =
  | "configure"
  | "view_audit"
  | "export_data"
  | "reassign_assessor"
  | "view_confidential_evidence"
  | "alter_decision"
  | "delete_evidence"
  | "impersonate_user";
export interface AdminAccessInput {
  action: AdminAction;
  reason?: string;
  secondApproverId?: string;
  actorId: string;
}
export interface AdminAccessOutput {
  allowed: boolean;
  needs: Array<"reason" | "second_approver">;
  reason: string;
  auditRequired: true;
}

/** Institutional-admin permissions: routine administration is allowed; confidential access needs a reason and a second approver; rewriting decisions, deleting evidence and impersonating users are never allowed. */
export default defineService<AdminAccessInput, AdminAccessOutput>(
  {
    code: "POE-SEC-006",
    name: "Support authorised institutional administrator permissions",
    roles: ["institution_admin", "system_admin"],
  },
  ({ action, reason, secondApproverId, actorId }) => {
    const never: Partial<Record<AdminAction, string>> = {
      alter_decision: "decisions are changed only through the controlled correction process",
      delete_evidence: "evidence is removed only through the approved disposal workflow",
      impersonate_user: "administrators cannot act as another user",
    };
    if (never[action])
      return { allowed: false, needs: [], reason: never[action]!, auditRequired: true };
    const needs: AdminAccessOutput["needs"] = [];
    if (action === "view_confidential_evidence" || action === "export_data") {
      if ((reason ?? "").trim().length < 20) needs.push("reason");
      if (
        action === "view_confidential_evidence" &&
        (!secondApproverId || secondApproverId === actorId)
      )
        needs.push("second_approver");
    }
    return {
      allowed: needs.length === 0,
      needs,
      reason: needs.length
        ? `still needed: ${needs.join(", ").replace("_", " ")}`
        : "permitted and will be audited",
      auditRequired: true,
    };
  },
);
