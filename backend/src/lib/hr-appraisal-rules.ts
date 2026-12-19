// B2 HRM-015 — performance appraisal. Pure.
export type Goal = {
  title: string;
  weight: number;
  selfScore?: number | null;
  managerScore?: number | null;
};
export const RATINGS = [
  { min: 4.5, label: "Outstanding" },
  { min: 3.5, label: "Exceeds expectations" },
  { min: 2.5, label: "Meets expectations" },
  { min: 1.5, label: "Needs improvement" },
  { min: 0, label: "Unsatisfactory" },
];

export function goalsProblem(goals: Goal[]): string | null {
  if (goals.length < 1 || goals.length > 8) return "Set between 1 and 8 goals.";
  if (goals.some((g) => g.title.trim().length < 4)) return "Each goal needs a clear title.";
  if (goals.some((g) => !(g.weight > 0))) return "Each goal needs a weight above zero.";
  const total = goals.reduce((a, g) => a + g.weight, 0);
  if (Math.round(total) !== 100)
    return `Goal weights must add up to 100 (they add up to ${Math.round(total)}).`;
  return null;
}

const validScore = (n: number | null | undefined) => typeof n === "number" && n >= 1 && n <= 5;
export function selfSubmitProblem(goals: Goal[], comment: string): string | null {
  if (goals.some((g) => !validScore(g.selfScore))) return "Score every goal from 1 to 5.";
  if (comment.trim().length < 20) return "Write a short self-assessment (at least 20 characters).";
  return null;
}
export function reviewProblem(
  goals: Goal[],
  comment: string,
  reviewerId: string,
  staffId: string,
): string | null {
  if (reviewerId === staffId) return "You cannot review your own appraisal.";
  if (goals.some((g) => !validScore(g.managerScore))) return "Score every goal from 1 to 5.";
  if (comment.trim().length < 20) return "Write the manager's comment (at least 20 characters).";
  return null;
}

export const weighted = (goals: Goal[], key: "selfScore" | "managerScore") => {
  const total = goals.reduce((a, g) => a + g.weight, 0) || 1;
  return Math.round((goals.reduce((a, g) => a + (g[key] ?? 0) * g.weight, 0) / total) * 100) / 100;
};
export const ratingFor = (score: number) => RATINGS.find((r) => score >= r.min)!.label;

/** A gap of 1.5 or more between self and manager scores should be talked through before finalising. */
export const calibrationGap = (goals: Goal[]) =>
  Math.round(Math.abs(weighted(goals, "selfScore") - weighted(goals, "managerScore")) * 100) / 100;
export const needsCalibration = (goals: Goal[]) => calibrationGap(goals) >= 1.5;

const NEXT: Record<string, string> = {
  draft: "self_submitted",
  self_submitted: "reviewed",
  reviewed: "finalised",
  finalised: "acknowledged",
};
export const nextStatus = (s: string) => NEXT[s] ?? null;
export function cycleProblem(i: { name: string; start: Date; end: Date }): string | null {
  if (i.name.trim().length < 4) return "Name the cycle, e.g. 2027 mid-year.";
  if (i.end.getTime() <= i.start.getTime()) return "The cycle must end after it starts.";
  return null;
}
