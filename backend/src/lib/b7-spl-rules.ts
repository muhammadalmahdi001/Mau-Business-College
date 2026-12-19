// B7 CNL-006 student support plans: goal and adjustment rules, consent-limited sharing, review decisions. Pure (no database).
import { DAY } from "./b6-util.js";

export type Goal = { id: string; goal: string; measure: string; targetDate: string; state: string };
export type Adjustment = { id: string; area: string; arrangement: string; shareWith: string[] };
export const AREAS = [
  { id: "attendance", label: "Attendance and timekeeping" },
  { id: "assessment", label: "Assessment arrangements" },
  { id: "deadlines", label: "Deadlines and workload" },
  { id: "classroom", label: "Classroom or workshop" },
  { id: "online", label: "Online learning" },
  { id: "practical", label: "Practical or placement" },
] as const;
export const SHARE_ROLES = [
  { id: "TRAINER", label: "My trainers" },
  { id: "DEPARTMENT_HEAD", label: "My head of department" },
  { id: "EXAMINATION_OFFICER", label: "The examinations office" },
  { id: "ATTACHMENT_OFFICER", label: "The attachment office" },
] as const;
export const GOAL_STATES = ["not_started", "on_track", "off_track", "met", "dropped"] as const;
export const DECISIONS = [
  { id: "continue", label: "Carry on as planned" },
  { id: "adjust", label: "Change the plan" },
  { id: "complete", label: "Goals reached: finish the plan" },
  { id: "end", label: "End the plan" },
] as const;
export const MAX_WEEKS = 26;

export function planProblem(
  i: { startsOn: Date; reviewOn: Date; goals: Goal[]; adjustments: Adjustment[] },
  now: Date,
): string | null {
  if (i.reviewOn.getTime() <= i.startsOn.getTime())
    return "The review date must be after the start date.";
  const weeks = (i.reviewOn.getTime() - i.startsOn.getTime()) / (7 * DAY);
  if (weeks > MAX_WEEKS) return `A plan can run at most ${MAX_WEEKS} weeks before it is reviewed.`;
  if (i.reviewOn.getTime() < now.getTime() - DAY) return "The review date has passed.";
  if (i.goals.length < 1) return "Add at least one goal.";
  if (i.goals.length > 6) return "Keep a plan to six goals or fewer.";
  for (const g of i.goals) {
    if (g.goal.trim().length < 10)
      return "Each goal needs a clear statement of at least 10 characters.";
    if (g.measure.trim().length < 10)
      return `How will “${g.goal.slice(0, 30)}” be measured? (10 characters or more)`;
    const t = new Date(g.targetDate);
    if (Number.isNaN(t.getTime())) return "Each goal needs a target date.";
    if (t.getTime() > i.reviewOn.getTime() + 14 * DAY)
      return "A goal's target date should fall near or before the review.";
  }
  for (const a of i.adjustments) {
    if (!AREAS.some((x) => x.id === a.area)) return "Choose an area for each adjustment.";
    if (a.arrangement.trim().length < 10)
      return "Describe each adjustment in at least 10 characters.";
    if (a.shareWith.some((r) => !SHARE_ROLES.some((x) => x.id === r)))
      return "An adjustment can only be shared with the listed roles.";
  }
  return null;
}
/** Clinical or personal detail must not appear in adjustments that staff outside counselling can see. */
const SENSITIVE =
  /\b(diagnos\w*|depress\w*|anxiety|suicid\w*|self[- ]harm|abuse\w*|assault\w*|trauma\w*|medicat\w*|prescri\w*|therapy|psychiatr\w*|hiv|pregnan\w*|rape\w*)\b/i;
export function leaks(a: Adjustment): string | null {
  if (a.shareWith.length && SENSITIVE.test(a.arrangement))
    return "A shared adjustment must describe what staff should do, not the reason. Remove health or personal detail, or do not share it.";
  return null;
}
export const needsConsent = (adjustments: Adjustment[]) =>
  adjustments.some((a) => a.shareWith.length > 0);
export function agreeProblem(roles: string[], adjustments: Adjustment[]): string | null {
  const wanted = new Set(adjustments.flatMap((a) => a.shareWith));
  for (const w of wanted)
    if (!roles.includes(w))
      return "The student must agree to every role the adjustments are shared with.";
  return null;
}
/** The adjustments one role may see: only those with student consent for that role. */
export function visibleTo(role: string, consentRoles: string[], adjustments: Adjustment[]) {
  if (!consentRoles.includes(role)) return [];
  return adjustments
    .filter((a) => a.shareWith.includes(role))
    .map((a) => ({ area: a.area, arrangement: a.arrangement }));
}
export function reviewProblem(i: {
  decision: string;
  progress: Record<string, string>;
  goals: Goal[];
  nextReviewOn: Date | null;
  now: Date;
}) {
  if (!DECISIONS.some((d) => d.id === i.decision)) return "Choose a decision.";
  for (const g of i.goals)
    if (!(GOAL_STATES as readonly string[]).includes(i.progress[g.id] ?? ""))
      return `Record progress for “${g.goal.slice(0, 40)}”.`;
  if (
    i.decision === "complete" &&
    i.goals.some((g) => !["met", "dropped"].includes(i.progress[g.id]))
  )
    return "A plan can be completed only when every goal is met or dropped.";
  if (["continue", "adjust"].includes(i.decision)) {
    if (!i.nextReviewOn) return "Set the next review date.";
    if (i.nextReviewOn.getTime() <= i.now.getTime())
      return "The next review must be in the future.";
    if (i.nextReviewOn.getTime() > i.now.getTime() + MAX_WEEKS * 7 * DAY)
      return `The next review must be within ${MAX_WEEKS} weeks.`;
  }
  return null;
}
export function reviewState(reviewOn: Date, now: Date) {
  const d = Math.floor((reviewOn.getTime() - now.getTime()) / DAY);
  return d < 0 ? "overdue" : d <= 14 ? "soon" : "ok";
}
export const newId = (p: string, n: number) => `${p}${n + 1}`;
