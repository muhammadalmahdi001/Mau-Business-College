import { defineService, ensure } from "../../core/service";
import type { Role } from "../../core/types";

export interface RecommendationRecord {
  id: string;
  portfolioId: string;
  outcome: string;
  byId: string;
  byRole: Role;
  rationale: string;
}
export interface FinalRecord {
  outcome: string;
  byId: string;
  byRole: Role;
  recommendationId: string;
  departureReason?: string;
}
export interface RecommendationOutput {
  status:
    | "recommendation_only"
    | "final_matches_recommendation"
    | "final_differs_from_recommendation";
  problems: string[];
  finalIsAuthoritative: boolean;
}

/** Keeps a verifier's recommendation separate from the final outcome: only authorised roles finalise, never by the recommender, and a departure needs a reason. */
export default defineService<
  { recommendation: RecommendationRecord; final?: FinalRecord; finalAuthorisedRoles: Role[] },
  RecommendationOutput
>(
  {
    code: "POE-VER-029",
    name: "Record verifier recommendations separately from final outcomes",
    roles: ["internal_verifier", "external_verifier", "qa_officer", "programme_coordinator"],
  },
  ({ recommendation, final, finalAuthorisedRoles }) => {
    ensure(
      recommendation.rationale.trim().length >= 20,
      "a recommendation needs a rationale of at least 20 characters",
    );
    if (!final) return { status: "recommendation_only", problems: [], finalIsAuthoritative: false };
    const problems: string[] = [];
    if (final.recommendationId !== recommendation.id)
      problems.push("the final record refers to a different recommendation");
    if (!finalAuthorisedRoles.includes(final.byRole))
      problems.push(`role ${final.byRole} may not record final outcomes`);
    if (final.byId === recommendation.byId)
      problems.push("the recommender cannot also record the final outcome");
    const differs = final.outcome !== recommendation.outcome;
    if (differs && (final.departureReason ?? "").trim().length < 20)
      problems.push("departing from the recommendation needs a reason of at least 20 characters");
    return {
      status: differs ? "final_differs_from_recommendation" : "final_matches_recommendation",
      problems,
      finalIsAuthoritative: problems.length === 0,
    };
  },
);
