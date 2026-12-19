// B2 HRM-001 / HRM-002 — vacancies and the candidate pipeline. Pure.
export const EMPLOYMENT_TYPES = ["permanent", "fixed_term", "casual", "consultant"] as const;
export const STAGES = [
  "applied",
  "shortlisted",
  "interview",
  "offer",
  "hired",
  "rejected",
  "withdrawn",
] as const;
export type Stage = (typeof STAGES)[number];

const NEXT: Record<string, Stage[]> = {
  applied: ["shortlisted", "rejected", "withdrawn"],
  shortlisted: ["interview", "rejected", "withdrawn"],
  interview: ["offer", "rejected", "withdrawn"],
  offer: ["hired", "rejected", "withdrawn"],
};
export const nextStages = (s: string): Stage[] => NEXT[s] ?? [];

export function vacancyProblem(i: {
  title: string;
  employmentType: string;
  headcount: number;
  description: string;
  closesAt: Date | null;
  now: Date;
}): string | null {
  if (i.title.trim().length < 4) return "Give the vacancy a clear title.";
  if (!(EMPLOYMENT_TYPES as readonly string[]).includes(i.employmentType))
    return "Choose an employment type.";
  if (!Number.isInteger(i.headcount) || i.headcount < 1 || i.headcount > 50)
    return "Headcount must be between 1 and 50.";
  if (i.description.trim().length < 30) return "Describe the role in at least 30 characters.";
  if (i.closesAt && i.closesAt.getTime() <= i.now.getTime())
    return "The closing date must be in the future.";
  return null;
}

const VACANCY_NEXT: Record<string, string[]> = {
  draft: ["open", "cancelled"],
  open: ["closed", "filled", "cancelled"],
  closed: ["open", "cancelled"],
};
export function vacancyTransitionProblem(
  from: string,
  to: string,
  hired: number,
  headcount: number,
): string | null {
  if (!(VACANCY_NEXT[from] ?? []).includes(to)) return `A ${from} vacancy cannot become ${to}.`;
  if (to === "filled" && hired < headcount)
    return `Only ${hired} of ${headcount} posts have a hired candidate.`;
  return null;
}

export function candidateAddProblem(i: {
  vacancyStatus: string;
  fullName: string;
  email: string;
  closesAt: Date | null;
  now: Date;
}): string | null {
  if (i.vacancyStatus !== "open") return "Candidates can only be added to an open vacancy.";
  if (i.fullName.trim().split(/\s+/).length < 2)
    return "Enter the candidate's first and last name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email.trim())) return "Enter a valid e-mail address.";
  return null;
}

export function stageProblem(i: {
  from: string;
  to: string;
  reason?: string;
  hasInterviewScores: boolean;
  hiredCount: number;
  headcount: number;
}): string | null {
  if (!nextStages(i.from).includes(i.to as Stage))
    return `A candidate who is ${i.from} cannot move to ${i.to}.`;
  if (i.to === "rejected" && (i.reason ?? "").trim().length < 5)
    return "Give a reason for rejecting the candidate.";
  if (i.to === "offer" && !i.hasInterviewScores)
    return "Record interview scores before making an offer.";
  if (i.to === "hired" && i.hiredCount >= i.headcount)
    return "All posts on this vacancy already have a hired candidate.";
  return null;
}

export type Score = { userId: string; score: number; comment?: string };
export function scoreProblem(scores: Score[], panel: string[]): string | null {
  if (scores.length === 0) return "Enter at least one panel score.";
  for (const s of scores) {
    if (!panel.includes(s.userId)) return "Only panel members can score the interview.";
    if (!Number.isFinite(s.score) || s.score < 1 || s.score > 5) return "Scores run from 1 to 5.";
  }
  if (new Set(scores.map((s) => s.userId)).size !== scores.length)
    return "Each panel member can score once.";
  return null;
}
export const averageScore = (scores: Score[]) =>
  scores.length
    ? Math.round((scores.reduce((a, s) => a + s.score, 0) / scores.length) * 10) / 10
    : null;

export function interviewProblem(i: {
  scheduledAt: Date;
  panel: string[];
  now: Date;
  candidateStage: string;
}): string | null {
  if (i.candidateStage !== "shortlisted" && i.candidateStage !== "interview")
    return "Only shortlisted candidates can be interviewed.";
  if (i.scheduledAt.getTime() <= i.now.getTime()) return "Choose a time in the future.";
  if (i.panel.length < 2) return "An interview panel needs at least two people.";
  if (new Set(i.panel).size !== i.panel.length) return "A person is listed twice on the panel.";
  return null;
}

/** Days a vacancy has been open, and whether it is past its closing date. */
export function vacancyAge(openedAt: Date | null, closesAt: Date | null, now: Date) {
  return {
    daysOpen: openedAt ? Math.floor((now.getTime() - openedAt.getTime()) / 86_400_000) : 0,
    pastClosing: !!closesAt && closesAt.getTime() < now.getTime(),
  };
}
