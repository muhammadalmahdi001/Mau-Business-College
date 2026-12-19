// A6b (CRS027) — rules for a course's grading configuration (category weights).
//
// Gaps these close:
//  * weights could be changed after the examination office approved results, which silently changed every student's
//    overall grade and bypassed the marks lock (grade-lock.ts) and the results-amendment workflow;
//  * weights could be edited on an archived course;
//  * once any weight was set, work in a category left at 0% was silently left out of the overall grade, with no warning;
//  * weights such as 33.333333 were stored as typed.
// Pure functions, no database imports.

export type WeightContext = { archivedAt?: Date | null; approvedAssessments: number };

export const WEIGHTS_LOCKED_MESSAGE =
  "Results for this course have already been approved, so its grade weights are locked. Use the results-amendment process to change an approved grade.";

/** Why the weights cannot be changed right now, or null. */
export function weightsChangeProblem(c: WeightContext): string | null {
  if (c.archivedAt) return "This course is archived. Restore it before changing its grade weights.";
  if (c.approvedAssessments > 0) return WEIGHTS_LOCKED_MESSAGE;
  return null;
}

/** Weights rounded to two decimals; zero or negative entries are dropped (a category with no weight simply isn't listed). */
export function cleanWeights(
  weights: { category: string; weightPercent: number }[],
): { category: string; weightPercent: number }[] {
  return weights
    .map((w) => ({ category: w.category, weightPercent: Math.round(w.weightPercent * 100) / 100 }))
    .filter((w) => w.weightPercent > 0);
}

/**
 * Categories that have graded work but no weight, while other categories do have weights. Those items are left out of the
 * overall grade, so the trainer needs to be told. With no weights at all every item counts equally, so nothing is left out.
 */
export function uncountedCategories(
  usedCategories: string[],
  weights: Record<string, number>,
): string[] {
  const total = Object.values(weights).reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (total <= 0) return [];
  return [...new Set(usedCategories)].filter((c) => !(weights[c] > 0)).sort();
}
