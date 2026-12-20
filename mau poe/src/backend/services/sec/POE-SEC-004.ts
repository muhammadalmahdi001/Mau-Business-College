import { defineService } from "../../core/service";
import type { AccessDecision } from "./POE-SEC-003";

export type StaffAction =
  | "view"
  | "comment"
  | "annotate"
  | "review_evidence"
  | "return_evidence"
  | "record_decision"
  | "edit_evidence";
export interface StaffAccessInput {
  actorId: string;
  actorRole: "trainer" | "internal_assessor" | "rpl_assessor" | "external_assessor";
  assignment: {
    trainerIds: string[];
    assessorIds: string[];
    externalAssessorIds: string[];
    conflictedIds: string[];
  };
  portfolioState: string;
  action: StaffAction;
}
const MATRIX: Record<StaffAccessInput["actorRole"], StaffAction[]> = {
  trainer: ["view", "comment"],
  internal_assessor: [
    "view",
    "comment",
    "annotate",
    "review_evidence",
    "return_evidence",
    "record_decision",
  ],
  rpl_assessor: [
    "view",
    "comment",
    "annotate",
    "review_evidence",
    "return_evidence",
    "record_decision",
  ],
  external_assessor: ["view", "comment", "annotate"],
};

/** Trainer and assessor permissions: only for assigned portfolios, never when conflicted, never editing a learner's evidence, and decisions only during review. */
export default defineService<StaffAccessInput, AccessDecision>(
  {
    code: "POE-SEC-004",
    name: "Support trainer and assessor permissions",
    roles: ["trainer", "internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ actorId, actorRole, assignment, portfolioState, action }) => {
    if (action === "edit_evidence")
      return {
        allowed: false,
        reason: "staff cannot edit a learner's evidence; return it for correction instead",
      };
    if (assignment.conflictedIds.includes(actorId))
      return { allowed: false, reason: "a declared conflict of interest blocks access" };
    const assigned =
      actorRole === "trainer"
        ? assignment.trainerIds
        : actorRole === "external_assessor"
          ? assignment.externalAssessorIds
          : assignment.assessorIds;
    if (!assigned.includes(actorId))
      return { allowed: false, reason: "not assigned to this portfolio" };
    if (!MATRIX[actorRole].includes(action))
      return {
        allowed: false,
        reason: `${actorRole.replace("_", " ")} may not ${action.replace("_", " ")}`,
      };
    if (action === "record_decision" && portfolioState !== "under_review")
      return {
        allowed: false,
        reason: `decisions can only be recorded while under review (state is ${portfolioState})`,
      };
    if (
      (action === "review_evidence" || action === "return_evidence") &&
      !["submitted", "under_review"].includes(portfolioState)
    )
      return {
        allowed: false,
        reason: `evidence cannot be reviewed while the portfolio is ${portfolioState}`,
      };
    return { allowed: true, reason: "assigned and permitted" };
  },
);
