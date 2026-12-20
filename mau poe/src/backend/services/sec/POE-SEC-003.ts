import { defineService } from "../../core/service";

export type LearnerAction =
  | "view"
  | "edit"
  | "upload_evidence"
  | "withdraw_evidence"
  | "submit"
  | "view_decisions"
  | "download_export"
  | "view_other_learner";
export interface LearnerAccessInput {
  actorId: string;
  portfolio: { learnerId: string; state: string; outcomesReleased: boolean };
  action: LearnerAction;
}
export interface AccessDecision {
  allowed: boolean;
  reason: string;
}

const EDITABLE = new Set(["draft", "active", "returned"]);

/** Policy check for a learner's own portfolio: owner-only, edits limited to editable states, decisions visible only once released. */
export default defineService<LearnerAccessInput, AccessDecision>(
  {
    code: "POE-SEC-003",
    name: "Support student-specific portfolio permissions",
    roles: ["student"],
  },
  ({ actorId, portfolio, action }) => {
    if (action === "view_other_learner" || actorId !== portfolio.learnerId)
      return { allowed: false, reason: "a learner can only reach their own portfolio" };
    switch (action) {
      case "view":
        return { allowed: true, reason: "owner may view" };
      case "edit":
      case "upload_evidence":
      case "withdraw_evidence":
        return EDITABLE.has(portfolio.state)
          ? { allowed: true, reason: "portfolio is editable" }
          : { allowed: false, reason: `portfolio is ${portfolio.state}; it cannot be changed now` };
      case "submit":
        return portfolio.state === "active" || portfolio.state === "returned"
          ? { allowed: true, reason: "ready to submit" }
          : { allowed: false, reason: `a ${portfolio.state} portfolio cannot be submitted` };
      case "view_decisions":
        return portfolio.outcomesReleased
          ? { allowed: true, reason: "outcomes have been released" }
          : { allowed: false, reason: "outcomes have not been released yet" };
      case "download_export":
        return portfolio.state === "draft"
          ? { allowed: false, reason: "nothing has been submitted to export yet" }
          : { allowed: true, reason: "owner may export" };
      default:
        return { allowed: false, reason: "unknown action" };
    }
  },
);
