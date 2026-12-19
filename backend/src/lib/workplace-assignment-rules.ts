// A31 CBA005 — simulated workplace assignments: pure rules.
export const MAX_SUBMISSIONS = 3;
export type AssignmentInput = {
  title: string;
  brief: string;
  workplaceContext?: string | null;
  competencyId: string;
  dueAt?: Date | null;
  checklistAssessmentId?: string | null;
  simulationSessionRef?: string | null;
};

export function checkAssignment(a: AssignmentInput, now = new Date()): string | null {
  if ((a.title ?? "").trim().length < 3 || a.title.trim().length > 120)
    return "Give the assignment a title of 3 to 120 characters.";
  if ((a.brief ?? "").trim().length < 20)
    return "Describe the workplace task in at least 20 characters.";
  if (a.brief.length > 4000) return "The brief can be at most 4000 characters.";
  if (!a.competencyId) return "Pick the competency this assignment is evidence for.";
  if (a.dueAt && a.dueAt.getTime() < now.getTime() - 86_400_000)
    return "The due date has already passed.";
  return null;
}

export type SubmissionInput = {
  narrative: string;
  evidenceUrl?: string | null;
  fileAssetIds?: string[];
};
export function checkSubmission(s: SubmissionInput): string | null {
  if ((s.narrative ?? "").trim().length < 20)
    return "Describe what you did in at least 20 characters.";
  const url = (s.evidenceUrl ?? "").trim();
  if (url && !/^https:\/\//i.test(url)) return "Evidence links must start with https://.";
  if ((s.fileAssetIds?.length ?? 0) > 5) return "Attach at most 5 files.";
  return null;
}

export type Prior = { status: string }[];
/** Students may resubmit only after a not-yet-competent sign-off, up to the limit; nothing while one is waiting. */
export function canSubmit(prior: Prior): string | null {
  if (prior.some((p) => p.status === "submitted"))
    return "Your last submission is still waiting for the assessor.";
  if (prior.some((p) => p.status === "competent"))
    return "You have already been signed off as competent for this assignment.";
  if (prior.length >= MAX_SUBMISSIONS)
    return `You have used all ${MAX_SUBMISSIONS} attempts; ask your trainer to reopen it.`;
  return null;
}

export function checkSignOff(
  outcome: string,
  feedback: string | null | undefined,
  status: string,
): string | null {
  if (status !== "submitted") return "Only a submission that is waiting can be signed off.";
  if (outcome !== "competent" && outcome !== "not_yet_competent")
    return "Outcome must be competent or not yet competent.";
  if ((feedback ?? "").trim().length < 5)
    return "Give the student a short comment (at least 5 characters).";
  return null;
}

export const isLate = (dueAt: Date | null | undefined, submittedAt: Date) =>
  !!dueAt && submittedAt.getTime() > dueAt.getTime();

/** Level an accepted sign-off should raise the student's record to (never lowers). */
const ORDER = ["developing", "competent", "advanced"];
export function levelAfterSignOff(current: string | null | undefined): string {
  const i = ORDER.indexOf(current ?? "");
  return ORDER[Math.max(1, i)];
}

export function studentView(
  a: {
    id: string;
    title: string;
    brief: string;
    workplaceContext: string | null;
    dueAt: Date | null;
  },
  subs: { status: string; submittedAt: Date; feedback: string | null }[],
  now = new Date(),
) {
  const latest = subs[subs.length - 1];
  return {
    id: a.id,
    title: a.title,
    brief: a.brief,
    workplaceContext: a.workplaceContext,
    dueAt: a.dueAt,
    state: latest ? latest.status : a.dueAt && a.dueAt < now ? "overdue" : "to_do",
    attemptsUsed: subs.length,
    attemptsLeft: Math.max(0, MAX_SUBMISSIONS - subs.length),
    feedback: latest && latest.status !== "submitted" ? latest.feedback : null,
  };
}
