import { defineService } from "../../core/service";
export interface Obs {
  criterionId: string;
  rating: "competent" | "not_yet" | "not_observed";
  comment?: string;
}
/** Examiner observation sheet rules: every criterion on the task is rated; "not yet" needs a specific comment; comments on unobserved criteria are contradictions; blanket copy-paste comments are flagged. */
export default defineService<
  { taskCriterionIds: string[]; observations: Obs[]; minCommentWords?: number },
  {
    complete: boolean;
    unrated: string[];
    needsComment: string[];
    contradictions: string[];
    duplicatedComments: string[];
    summary: { competent: number; notYet: number; notObserved: number };
  }
>(
  {
    code: "POE-NITA-026",
    name: "Support examiner observations and comments",
    roles: ["internal_assessor", "external_assessor", "centre_manager"],
  },
  ({ taskCriterionIds, observations, minCommentWords = 5 }) => {
    const seen = new Map(observations.map((o) => [o.criterionId, o]));
    const words = (s?: string) => (s ?? "").trim().split(/\s+/).filter(Boolean).length;
    const unrated = taskCriterionIds.filter((c) => !seen.has(c));
    const needs = observations
      .filter((o) => o.rating === "not_yet" && words(o.comment) < minCommentWords)
      .map((o) => o.criterionId);
    const contra = observations
      .filter(
        (o) =>
          o.rating === "not_observed" &&
          words(o.comment) > 0 &&
          /\b(competent|performed well|correctly|satisfactor)/i.test(o.comment ?? ""),
      )
      .map((o) => o.criterionId);
    const byText = new Map<string, string[]>();
    for (const o of observations) {
      const t = (o.comment ?? "").trim().toLowerCase();
      if (words(t) >= 3) (byText.get(t) ?? byText.set(t, []).get(t)!).push(o.criterionId);
    }
    const dup = [...byText.values()].filter((v) => v.length >= 3).flat();
    const n = (r: Obs["rating"]) => observations.filter((o) => o.rating === r).length;
    return {
      complete: !unrated.length && !needs.length && !contra.length,
      unrated,
      needsComment: needs,
      contradictions: contra,
      duplicatedComments: dup,
      summary: { competent: n("competent"), notYet: n("not_yet"), notObserved: n("not_observed") },
    };
  },
);
