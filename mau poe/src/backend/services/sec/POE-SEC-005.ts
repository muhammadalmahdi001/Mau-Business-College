import { defineService } from "../../core/service";
import type { AccessDecision } from "./POE-SEC-003";

export type VerifierAction =
  | "view"
  | "record_finding"
  | "confirm"
  | "amend"
  | "escalate"
  | "view_assessor_identity"
  | "edit_evidence"
  | "record_original_decision";
export interface VerifierAccessInput {
  verifierId: string;
  verifierCanAmend: boolean;
  sampledPortfolioIds: string[];
  portfolioId: string;
  portfolioAssessorId: string;
  blindVerification: boolean;
  action: VerifierAction;
}

/** Verifier permissions: only sampled portfolios they did not assess; they may confirm, amend (if authorised) or escalate but never edit evidence or make the original decision. */
export default defineService<VerifierAccessInput, AccessDecision>(
  {
    code: "POE-SEC-005",
    name: "Support verifier permissions",
    roles: ["internal_verifier", "external_verifier"],
  },
  (i) => {
    if (i.action === "edit_evidence" || i.action === "record_original_decision")
      return {
        allowed: false,
        reason:
          "verifiers review decisions; they do not edit evidence or make the original decision",
      };
    if (!i.sampledPortfolioIds.includes(i.portfolioId))
      return { allowed: false, reason: "the portfolio is not in the verifier's sample" };
    if (i.verifierId === i.portfolioAssessorId)
      return { allowed: false, reason: "a verifier cannot verify their own assessments" };
    if (i.action === "amend" && !i.verifierCanAmend)
      return { allowed: false, reason: "this verifier may recommend but not amend decisions" };
    if (i.action === "view_assessor_identity" && i.blindVerification)
      return { allowed: false, reason: "blind verification hides the assessor's identity" };
    return { allowed: true, reason: "sampled, independent and permitted" };
  },
);
