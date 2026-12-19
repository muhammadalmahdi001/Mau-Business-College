// B7 QMS-007 training delivery observations: rubric, band, sharing rules, follow-up deadlines. Pure (no database).
import { DAY } from "./b6-util.js";

export const CRITERIA = [
  {
    id: "planning",
    label: "Planning and preparation",
    hint: "Session plan, outcomes and resources ready.",
  },
  {
    id: "knowledge",
    label: "Subject knowledge",
    hint: "Accurate, current and linked to the occupation.",
  },
  {
    id: "engagement",
    label: "Learner engagement",
    hint: "Learners are active, not just listening.",
  },
  {
    id: "assessment",
    label: "Checking learning",
    hint: "Questions, practice and feedback during the session.",
  },
  { id: "technology", label: "Use of technology", hint: "LMS, live tools and media used well." },
  { id: "inclusion", label: "Inclusion and access", hint: "Needs of all learners considered." },
  { id: "time", label: "Pace and time use", hint: "Starts and ends on time, balanced pace." },
  {
    id: "safety",
    label: "Safety and professional practice",
    hint: "Workshop or workplace standards modelled.",
  },
] as const;
export const MODES = [
  { id: "in_person", label: "In the classroom or workshop" },
  { id: "live_online", label: "Live online session" },
  { id: "recorded", label: "Recorded lesson" },
] as const;
export const BANDS = [
  { id: "outstanding", label: "Outstanding", min: 3.5 },
  { id: "good", label: "Good", min: 2.75 },
  { id: "requires_improvement", label: "Requires improvement", min: 2 },
  { id: "inadequate", label: "Inadequate", min: 0 },
] as const;
export const MAX_PER_MONTH = 3;

export type Scores = Record<string, number>;
export const mean = (s: Scores) => {
  const v = CRITERIA.map((c) => s[c.id]).filter((x) => typeof x === "number");
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
};
export const bandOf = (overall: number | null) =>
  overall === null ? null : BANDS.find((b) => overall >= b.min)!.id;
export const lowCriteria = (s: Scores) =>
  CRITERIA.filter((c) => (s[c.id] ?? 0) > 0 && s[c.id] <= 2);

export type Draft = {
  observedAt: Date;
  durationMin: number;
  unitLabel: string;
  mode: string;
  scores: Scores;
  comments: Record<string, string>;
  strengths: string;
  improvements: string;
};
/** Problems that stop an observation from being shared with the trainer. */
export function shareProblem(d: Draft, now: Date): string | null {
  if (d.observedAt.getTime() > now.getTime() + DAY) return "The observation date is in the future.";
  if (!MODES.some((m) => m.id === d.mode)) return "Choose how the session was delivered.";
  if (d.unitLabel.trim().length < 3) return "Say which unit or topic was observed.";
  if (d.durationMin < 20 || d.durationMin > 240)
    return "Observed time must be between 20 and 240 minutes.";
  for (const c of CRITERIA) {
    const v = d.scores[c.id];
    if (!Number.isInteger(v) || v < 1 || v > 4) return `Score “${c.label}” from 1 to 4.`;
  }
  for (const c of lowCriteria(d.scores))
    if ((d.comments[c.id] ?? "").trim().length < 20)
      return `Explain the low score for “${c.label}” in at least 20 characters.`;
  if (d.strengths.trim().length < 20) return "Describe what went well (20 characters or more).";
  if (d.improvements.trim().length < 20) return "Describe what to improve (20 characters or more).";
  return null;
}
/** Draft observations may be saved with partial scores; only the shape is checked. */
export function draftProblem(d: Draft): string | null {
  for (const [k, v] of Object.entries(d.scores)) {
    if (!CRITERIA.some((c) => c.id === k)) return `Unknown criterion ${k}.`;
    if (!Number.isInteger(v) || v < 1 || v > 4) return "Scores run from 1 to 4.";
  }
  return null;
}
/** Inadequate sessions are seen again within 45 days, those that need improvement within 90. */
export function reobserveBy(band: string | null, observedAt: Date): Date | null {
  if (band === "inadequate") return new Date(observedAt.getTime() + 45 * DAY);
  if (band === "requires_improvement") return new Date(observedAt.getTime() + 90 * DAY);
  return null;
}
export const needsAction = (band: string | null) =>
  band === "inadequate" || band === "requires_improvement";
/** Action deadlines must be soon enough to matter and not beyond the re-observation date. */
export function actionDueProblem(due: Date, observedAt: Date, reobserve: Date | null, now: Date) {
  if (due.getTime() < now.getTime() - DAY) return "The due date has already passed.";
  if (due.getTime() > observedAt.getTime() + 60 * DAY)
    return "Actions must be due within 60 days of the observation.";
  if (reobserve && due.getTime() > reobserve.getTime())
    return "An action must be due before the re-observation.";
  return null;
}
export function acknowledgeState(sharedAt: Date | null, now: Date) {
  if (!sharedAt) return "not_shared";
  const days = Math.floor((now.getTime() - sharedAt.getTime()) / DAY);
  return days > 7 ? "overdue" : "waiting";
}
/** Trainers with no shared observation in the last 12 months. */
export function uncovered(
  trainers: { id: string }[],
  observed: { trainerUserId: string; observedAt: Date }[],
  now: Date,
) {
  const since = now.getTime() - 366 * DAY;
  const seen = new Set(
    observed.filter((o) => o.observedAt.getTime() >= since).map((o) => o.trainerUserId),
  );
  return trainers.filter((t) => !seen.has(t.id));
}
export function criterionAverages(rows: Scores[]) {
  return CRITERIA.map((c) => {
    const v = rows.map((r) => r[c.id]).filter((x) => typeof x === "number");
    return {
      id: c.id,
      label: c.label,
      average: v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null,
      n: v.length,
    };
  });
}
