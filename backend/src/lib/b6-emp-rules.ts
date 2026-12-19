// B6 employer portal rules: EMP-008 completion confirmation, EMP-010 organisation users, EMP-006 supervisor feedback. Pure (no database).
import { randomBytes, createHash } from "node:crypto";
export const DAY = 86_400_000;
export const INVITE_DAYS = 7;
export const OUTCOMES = [
  { id: "completed", label: "Completed the placement" },
  { id: "completed_with_concerns", label: "Completed, with concerns" },
  { id: "not_completed", label: "Did not complete" },
] as const;
export const LEVELS = [
  { id: "observed", label: "Observed" },
  { id: "developing", label: "Developing" },
  { id: "competent", label: "Competent" },
] as const;
export const DIMENSIONS = [
  { id: "punctuality", label: "Punctuality and attendance" },
  { id: "initiative", label: "Initiative" },
  { id: "technical", label: "Technical skill" },
  { id: "teamwork", label: "Teamwork" },
  { id: "communication", label: "Communication" },
  { id: "safety", label: "Safety and rules" },
] as const;

export function memberProblem(i: { email: string; orgRole: string }): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email.trim())) return "Enter a valid email address.";
  if (!["manager", "supervisor", "viewer"].includes(i.orgRole))
    return "Choose manager, supervisor or viewer. There is one owner.";
  return null;
}
export const newToken = () => randomBytes(24).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const tempPassword = () => `${randomBytes(9).toString("base64url")}!a9`;
export function roleChangeProblem(cur: string, next: string, ownersLeft: number): string | null {
  if (!["owner", "manager", "supervisor", "viewer"].includes(next)) return "Choose a role.";
  if (cur === "owner" && next !== "owner" && ownersLeft <= 1)
    return "An organisation must keep at least one owner. Make someone else an owner first.";
  return null;
}
export const removalProblem = (cur: string, ownersLeft: number, self: boolean) =>
  cur === "owner" && ownersLeft <= 1
    ? "The last owner cannot be removed."
    : self
      ? "You cannot remove yourself. Ask another owner."
      : null;

export type Comp = { name: string; level: string };
export function completionProblem(
  c: {
    hoursCompleted: number;
    daysAbsent: number;
    outcome: string;
    comment: string;
    competencies: Comp[];
  },
  pl: { startDate: Date; endDate: Date; status: string },
  now: Date,
): string | null {
  if (!["active", "completed"].includes(pl.status))
    return `A ${pl.status} placement cannot be confirmed.`;
  if (now.getTime() < pl.endDate.getTime() - 14 * DAY)
    return "Completion can be confirmed only in the last two weeks of the placement or after it.";
  if (!OUTCOMES.some((o) => o.id === c.outcome)) return "Choose how the placement ended.";
  const days = Math.max(1, (pl.endDate.getTime() - pl.startDate.getTime()) / DAY + 1);
  if (!Number.isInteger(c.hoursCompleted) || c.hoursCompleted < 1)
    return "Enter the hours the trainee worked.";
  if (c.hoursCompleted > days * 12)
    return "That is more than 12 hours on every day of the placement. Check the hours.";
  if (!Number.isInteger(c.daysAbsent) || c.daysAbsent < 0 || c.daysAbsent > days)
    return "Check the days absent.";
  if (c.competencies.some((x) => !x.name.trim() || !LEVELS.some((l) => l.id === x.level)))
    return "Every competency needs a name and a level.";
  if (c.competencies.length > 20) return "List at most 20 competencies.";
  if (c.outcome === "completed" && !c.competencies.length)
    return "List at least one competency the trainee showed.";
  const need = c.outcome === "completed" ? 30 : 80;
  if (c.comment.trim().length < need)
    return c.outcome === "completed"
      ? "Write a comment of at least 30 characters."
      : "Explain the concerns or the reason in at least 80 characters.";
  if (c.outcome === "completed" && c.daysAbsent > days * 0.2)
    return "More than a fifth of the days were missed. Choose 'completed with concerns' or 'did not complete'.";
  return null;
}
export function reviewProblem(status: string, accept: boolean, note: string): string | null {
  if (status !== "submitted" && status !== "queried")
    return `A ${status} confirmation cannot be reviewed.`;
  if (!accept && note.trim().length < 15)
    return "Tell the employer what to check, in at least 15 characters.";
  return null;
}
/** The placement is marked completed only if the employer says it was completed and the end date has passed. */
export const shouldMarkCompleted = (outcome: string, endDate: Date, now: Date) =>
  outcome !== "not_completed" && endDate.getTime() <= now.getTime();

export function feedbackProblem(
  f: { periodEnd: Date; ratings: Record<string, number>; strengths: string; improvements: string },
  pl: { startDate: Date; endDate: Date; status: string },
  existing: Date[],
  now: Date,
): string | null {
  if (!["active", "completed"].includes(pl.status))
    return "Feedback can be given on active or completed placements.";
  if (
    Number.isNaN(f.periodEnd.getTime()) ||
    f.periodEnd.getTime() < pl.startDate.getTime() ||
    f.periodEnd.getTime() > Math.min(pl.endDate.getTime(), now.getTime()) + DAY
  )
    return "The period must end between the start of the placement and today.";
  if (existing.some((d) => Math.abs(d.getTime() - f.periodEnd.getTime()) < 6 * DAY))
    return "Feedback was already given for that period.";
  for (const d of DIMENSIONS) {
    const v = f.ratings[d.id];
    if (!Number.isInteger(v) || v < 1 || v > 5) return `Rate "${d.label}" from 1 to 5.`;
  }
  if (f.strengths.trim().length < 20) return "Describe strengths in at least 20 characters.";
  if (f.improvements.trim().length < 20)
    return "Describe what to improve in at least 20 characters.";
  return null;
}
export const feedbackFlags = (r: Record<string, number>) =>
  [
    r.safety <= 2 && "safety",
    r.punctuality <= 2 && "attendance",
    Object.values(r).reduce((a, b) => a + b, 0) / Math.max(1, Object.keys(r).length) <= 2.2 &&
      "overall",
  ].filter((x): x is string => !!x);
export const meanRating = (r: Record<string, number>) => {
  const v = Object.values(r);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0;
};
