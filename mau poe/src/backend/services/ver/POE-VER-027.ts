import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface SampleResult {
  portfolioId: string;
  assessorId: string;
  outcome: "confirmed" | "amended" | "overturned";
}
export interface SamplingFollowUpOutput {
  perAssessor: Array<{
    assessorId: string;
    sampled: number;
    amended: number;
    overturned: number;
    errorPct: number;
    action: "none" | "extend_sample" | "full_review";
    followUpBy: string | null;
  }>;
  overallErrorPct: number;
}

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso.slice(0, 10)) + n * 86400000).toISOString().slice(0, 10);

/** Turns sampling results into follow-up: any overturned decision or an amendment rate over the threshold triggers a wider review with a deadline. */
export default defineService<
  {
    results: SampleResult[];
    extendAtErrorPct: number;
    fullReviewAtErrorPct: number;
    asOf: string;
    extendWithinDays?: number;
    fullReviewWithinDays?: number;
  },
  SamplingFollowUpOutput
>(
  {
    code: "POE-VER-027",
    name: "Support verification sampling outcomes and follow-up",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator"],
  },
  ({
    results,
    extendAtErrorPct,
    fullReviewAtErrorPct,
    asOf,
    extendWithinDays = 14,
    fullReviewWithinDays = 7,
  }) => {
    ensure(isoOk(asOf), "asOf must be a valid date");
    ensure(
      extendAtErrorPct < fullReviewAtErrorPct,
      "the extension threshold must be below the full-review threshold",
    );
    const assessors = [...new Set(results.map((r) => r.assessorId))].sort();
    const perAssessor = assessors.map((assessorId) => {
      const mine = results.filter((r) => r.assessorId === assessorId);
      const amended = mine.filter((r) => r.outcome === "amended").length,
        overturned = mine.filter((r) => r.outcome === "overturned").length;
      const errorPct = Math.round(((amended + overturned) / mine.length) * 1000) / 10;
      const action =
        overturned > 0 || errorPct >= fullReviewAtErrorPct
          ? "full_review"
          : errorPct >= extendAtErrorPct
            ? "extend_sample"
            : "none";
      return {
        assessorId,
        sampled: mine.length,
        amended,
        overturned,
        errorPct,
        action: action as "none" | "extend_sample" | "full_review",
        followUpBy:
          action === "none"
            ? null
            : addDays(asOf, action === "full_review" ? fullReviewWithinDays : extendWithinDays),
      };
    });
    const wrong = results.filter((r) => r.outcome !== "confirmed").length;
    return {
      perAssessor,
      overallErrorPct: results.length ? Math.round((wrong / results.length) * 1000) / 10 : 0,
    };
  },
);
