// A27 INT007/INT012/INT013/INT018 — pure rules for the integrity case workflow.
export const CASE_VIEW_ROLES = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "REGULATORY_INSPECTOR",
] as const;
export const CASE_ASSIGN_ROLES = ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER"] as const;
export const CASE_DECIDE_ROLES = ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER"] as const;
export const CASE_ASSIGNEE_ROLES = ["REGISTRAR", "EXAMINATION_OFFICER"] as const;
export const CASE_OPEN_ROLES = ["SUPER_ADMIN", "TRAINER", "EXAMINATION_OFFICER"] as const;

export type CaseStatus = "under_review" | "dismissed" | "upheld" | "appealed";
const NEXT: Record<CaseStatus, CaseStatus[]> = {
  under_review: ["dismissed", "upheld"],
  upheld: ["appealed"],
  appealed: ["dismissed", "upheld"],
  dismissed: [],
};
export const transitionProblem = (from: string, to: string): string | null =>
  (NEXT[from as CaseStatus] ?? []).includes(to as CaseStatus)
    ? null
    : `A case that is ${from.replace("_", " ")} cannot move to ${to}.`;

export const assignProblem = (
  actorRole: string,
  assigneeRole: string | null,
  status: string,
): string | null => {
  if (!(CASE_ASSIGN_ROLES as readonly string[]).includes(actorRole))
    return "You cannot assign integrity cases.";
  if (!assigneeRole || !(CASE_ASSIGNEE_ROLES as readonly string[]).includes(assigneeRole))
    return "A case can only be assigned to a Registrar or Examination Officer.";
  if (status === "dismissed") return "A dismissed case cannot be reassigned.";
  return null;
};

export function decisionProblem(i: {
  role: string;
  userId: string;
  assignedToId: string | null;
  from: string;
  to: string;
  sanction?: string | null;
  note?: string | null;
}): string | null {
  if (!(CASE_DECIDE_ROLES as readonly string[]).includes(i.role))
    return "You cannot decide integrity cases.";
  if (i.assignedToId && i.assignedToId !== i.userId && i.role !== "SUPER_ADMIN")
    return "This case is assigned to another reviewer.";
  const t = transitionProblem(i.from, i.to);
  if (t) return t;
  if ((i.note ?? "").trim().length < 10)
    return "Record the reason for the decision (at least 10 characters).";
  if (i.to === "upheld" && !(i.sanction ?? "").trim())
    return "State the sanction when upholding a case.";
  return null;
}

/** Trainers may only open a case on a student of a course they teach (checked by the caller); this checks the payload. */
export const openProblem = (role: string, description: string): string | null =>
  !(CASE_OPEN_ROLES as readonly string[]).includes(role)
    ? "You cannot open integrity cases."
    : description.trim().length < 10
      ? "Describe the concern in at least 10 characters."
      : null;

export const similarityReviewProblem = (
  outcome: string,
  note: string | null | undefined,
): string | null =>
  !["no_concern", "concern"].includes(outcome)
    ? "Outcome must be no_concern or concern."
    : (note ?? "").trim().length < 5
      ? "Add a short review note."
      : null;

export const similarityCaseDescription = (score: number, method: string, assessmentTitle: string) =>
  `Similarity review concern: ${Math.round(score)}% overlap (${method.replace("_", " ")}) on "${assessmentTitle}". Overlap alone is not a finding; review the passages first.`;

// A28 INT025 — escalate an exam-session anomaly flag into an integrity case.
export const flagMarker = (flagId: string) => `[exam-flag:${flagId}]`;
export const flagCaseDescription = (
  flag: { id: string; flagType: string; severity: string; details: string },
  assessmentTitle: string,
  note?: string | null,
) =>
  `${flagMarker(flag.id)} Exam session anomaly (${flag.severity}): ${flag.flagType.replace(/_/g, " ")} on "${assessmentTitle}". ${flag.details}${note?.trim() ? ` Reviewer note: ${note.trim()}` : ""} A flag is advisory and is not a finding; review the session activity first.`;
export const flagEscalationProblem = (role: string): string | null =>
  (CASE_OPEN_ROLES as readonly string[]).includes(role)
    ? null
    : "Only trainers, the examination office and administrators can open an integrity case from a flag.";
