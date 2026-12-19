// B3 DIR-015 — risk scoring, ratings, review dates and incident escalation. Pure.
export const CATEGORIES = [
  "regulatory",
  "financial",
  "academic",
  "operational",
  "reputational",
  "safety",
  "technology",
] as const;
export const INCIDENT_CATEGORIES = [
  "academic",
  "safety",
  "security",
  "data",
  "conduct",
  "facilities",
  "other",
] as const;
export const SEVERITIES = ["low", "medium", "high", "critical"] as const;
export const score = (likelihood: number, impact: number) => likelihood * impact;
export type Rating = "low" | "medium" | "high" | "extreme";
export const ratingOf = (s: number): Rating =>
  s >= 20 ? "extreme" : s >= 12 ? "high" : s >= 6 ? "medium" : "low";
export const LEVEL_WORD: Record<number, string> = {
  1: "Very low",
  2: "Low",
  3: "Medium",
  4: "High",
  5: "Very high",
};

export function riskProblem(i: {
  title: string;
  description: string;
  category: string;
  likelihood: number;
  impact: number;
  reviewDate: Date;
  now: Date;
}): string | null {
  if (i.title.trim().length < 5) return "Give the risk a title of at least 5 characters.";
  if (i.description.trim().length < 20) return "Describe the risk in at least 20 characters.";
  if (!(CATEGORIES as readonly string[]).includes(i.category)) return "Choose a risk category.";
  for (const [n, v] of [
    ["likelihood", i.likelihood],
    ["impact", i.impact],
  ] as const)
    if (!Number.isInteger(v) || v < 1 || v > 5) return `Choose ${n} from 1 to 5.`;
  if (Number.isNaN(i.reviewDate.getTime()) || i.reviewDate.getTime() < i.now.getTime() - 86_400_000)
    return "Choose a review date that is today or later.";
  return null;
}

export function rescoreProblem(i: {
  status: string;
  likelihood: number;
  impact: number;
  reason: string;
  from: number;
}): string | null {
  if (i.status === "closed") return "A closed risk cannot be re-scored.";
  if (![i.likelihood, i.impact].every((v) => Number.isInteger(v) && v >= 1 && v <= 5))
    return "Choose likelihood and impact from 1 to 5.";
  if (score(i.likelihood, i.impact) === i.from) return "That gives the same score as before.";
  if (i.reason.trim().length < 10) return "Say why the score changed, in at least 10 characters.";
  return null;
}

export function closeProblem(i: {
  status: string;
  openActions: number;
  note: string;
}): string | null {
  if (i.status === "closed") return "This risk is already closed.";
  if (i.openActions > 0)
    return `Finish or cancel the ${i.openActions} open action${i.openActions === 1 ? "" : "s"} first.`;
  if (i.note.trim().length < 10)
    return "Say why the risk can be closed, in at least 10 characters.";
  return null;
}

export function actionProblem(i: {
  title: string;
  due: Date;
  now: Date;
  riskStatus: string;
}): string | null {
  if (i.riskStatus === "closed") return "This risk is closed.";
  if (i.title.trim().length < 5) return "Describe the action in at least 5 characters.";
  if (Number.isNaN(i.due.getTime()) || i.due.getTime() < i.now.getTime() - 86_400_000)
    return "Choose a due date that is today or later.";
  return null;
}

export type HeatCell = { likelihood: number; impact: number; count: number; rating: Rating };
export function heatmap(risks: { likelihood: number; impact: number }[]): HeatCell[] {
  const cells: HeatCell[] = [];
  for (let l = 5; l >= 1; l--)
    for (let i = 1; i <= 5; i++)
      cells.push({
        likelihood: l,
        impact: i,
        count: risks.filter((r) => r.likelihood === l && r.impact === i).length,
        rating: ratingOf(l * i),
      });
  return cells;
}

export const reviewOverdue = (reviewDate: Date, status: string, now: Date) =>
  status !== "closed" && reviewDate < now;

export function incidentProblem(i: {
  title: string;
  description: string;
  category: string;
  severity: string;
  occurredAt: Date;
  now: Date;
}): string | null {
  if (i.title.trim().length < 5) return "Give the incident a title of at least 5 characters.";
  if (i.description.trim().length < 20) return "Describe what happened in at least 20 characters.";
  if (!(INCIDENT_CATEGORIES as readonly string[]).includes(i.category))
    return "Choose an incident category.";
  if (!(SEVERITIES as readonly string[]).includes(i.severity)) return "Choose a severity.";
  if (Number.isNaN(i.occurredAt.getTime()) || i.occurredAt > i.now)
    return "The incident cannot have happened in the future.";
  return null;
}
/** High and critical incidents go to the Principal automatically. */
export const mustEscalate = (severity: string) => severity === "high" || severity === "critical";
export const incidentRef = (year: number, seq: number) =>
  `INC-${year}-${String(seq).padStart(4, "0")}`;
export function resolveIncidentProblem(status: string, resolution: string): string | null {
  if (status === "resolved") return "This incident is already resolved.";
  if (resolution.trim().length < 10) return "Say how it was resolved, in at least 10 characters.";
  return null;
}
