// A18 — external examiner appointments (IAM008, EXT007, EXT011). Pure: no database.
// An examiner is appointed to a programme or a course for a period. Access to papers exists only while the appointment
// is active: the examiner has declared any conflict of interest, accepted confidentiality, and today is inside the dates.

export type AssignmentRow = {
  id: string;
  examinerUserId: string;
  programmeId: string | null;
  courseId: string | null;
  validFrom: Date;
  validTo: Date;
  status: string; // invited | active | declined | revoked
  conflictOfInterest: boolean | null;
  confidentialityAcceptedAt: Date | null;
};

export type AssignmentState =
  | "invited"
  | "upcoming"
  | "active"
  | "expired"
  | "declined"
  | "revoked";

export const MAX_APPOINTMENT_DAYS = 800; // a little over two years: one full examining cycle plus a resit period
export const MIN_COMMENT = 10;

/** What an appointment is right now. Anything but "active" gives no access to papers. */
export function assignmentState(
  a: Pick<
    AssignmentRow,
    "status" | "validFrom" | "validTo" | "conflictOfInterest" | "confidentialityAcceptedAt"
  >,
  now: Date,
): AssignmentState {
  if (a.status === "revoked") return "revoked";
  if (a.status === "declined") return "declined";
  if (a.validTo.getTime() < now.getTime()) return "expired";
  if (a.status !== "active") return "invited";
  if (a.conflictOfInterest !== false || !a.confidentialityAcceptedAt) return "invited"; // never reached by the service, but a bad row must not open access
  if (a.validFrom.getTime() > now.getTime()) return "upcoming";
  return "active";
}

export function appointmentProblem(
  input: { programmeId?: string | null; courseId?: string | null; validFrom: Date; validTo: Date },
  now: Date,
): string | null {
  if (!input.programmeId && !input.courseId)
    return "Appoint the examiner to a programme or a course.";
  if (input.programmeId && input.courseId)
    return "Appoint to a programme or to one course, not both.";
  if (Number.isNaN(input.validFrom.getTime()) || Number.isNaN(input.validTo.getTime()))
    return "Give valid start and end dates.";
  if (input.validTo.getTime() <= input.validFrom.getTime())
    return "The appointment must end after it starts.";
  if (input.validTo.getTime() < now.getTime()) return "The appointment would already be over.";
  const days = (input.validTo.getTime() - input.validFrom.getTime()) / 86_400_000;
  if (days > MAX_APPOINTMENT_DAYS)
    return "An appointment can run for at most about two years. Renew it instead.";
  return null;
}

export type Course = { id: string; programmeId: string };
export const coversCourse = (
  a: Pick<AssignmentRow, "programmeId" | "courseId">,
  course: Course,
): boolean =>
  (!!a.courseId && a.courseId === course.id) ||
  (!!a.programmeId && a.programmeId === course.programmeId);

/** The appointment that lets this examiner see this course's assessments today, if there is one. */
export function findGrant<T extends AssignmentRow>(rows: T[], course: Course, now: Date): T | null {
  return rows.find((a) => assignmentState(a, now) === "active" && coversCourse(a, course)) ?? null;
}

export function overlapProblem(
  existing: Pick<AssignmentRow, "programmeId" | "courseId" | "validFrom" | "validTo" | "status">[],
  candidate: {
    programmeId?: string | null;
    courseId?: string | null;
    validFrom: Date;
    validTo: Date;
  },
): string | null {
  for (const e of existing) {
    if (e.status === "revoked" || e.status === "declined") continue;
    const sameScope =
      (!!candidate.programmeId && e.programmeId === candidate.programmeId) ||
      (!!candidate.courseId && e.courseId === candidate.courseId);
    if (!sameScope) continue;
    if (
      e.validFrom.getTime() <= candidate.validTo.getTime() &&
      candidate.validFrom.getTime() <= e.validTo.getTime()
    )
      return "This examiner already has an appointment for that scope in those dates.";
  }
  return null;
}

export type AcceptInput = {
  conflictOfInterest?: boolean;
  conflictNote?: string | null;
  confidentialityAccepted?: boolean;
};
/** What accepting or declining needs. Declining for a conflict needs a stated reason. */
export function responseProblem(r: AcceptInput): string | null {
  if (typeof r.conflictOfInterest !== "boolean")
    return "Say whether you have a conflict of interest.";
  if (r.conflictOfInterest)
    return (r.conflictNote ?? "").trim().length >= MIN_COMMENT
      ? null
      : `Describe the conflict in at least ${MIN_COMMENT} characters.`;
  if (r.confidentialityAccepted !== true)
    return "Accept the confidentiality terms to take up the appointment.";
  return null;
}

export const CONFIDENTIALITY_TERMS = [
  "Examination papers, marking guides and student work are confidential and are used only for this moderation.",
  "I will not copy, share or keep papers or marking guides after the appointment ends.",
  "I will tell the college at once if I find a conflict of interest, or if I believe a paper has been disclosed.",
] as const;

export const OUTCOMES = ["approved", "changes_requested"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export function feedbackProblem(input: { comments: string; outcome?: string }): string | null {
  const c = input.comments.trim();
  if (c.length < 2) return "Write your comments on the paper.";
  if (c.length > 5000) return "Comments can be at most 5000 characters.";
  if (input.outcome && !(OUTCOMES as readonly string[]).includes(input.outcome))
    return "The outcome must be approved or changes requested.";
  if (input.outcome === "changes_requested" && c.length < MIN_COMMENT)
    return `Say what has to change, in at least ${MIN_COMMENT} characters.`;
  return null;
}

/** A recorded outcome is part of the moderation record; it is not edited afterwards. */
export function outcomeProblem(
  review: { outcome: string; examinerId: string },
  actorId: string,
): string | null {
  if (review.examinerId !== actorId)
    return "Only the examiner who wrote this review can record its outcome.";
  if (review.outcome !== "pending")
    return "The outcome of this review is already recorded. Add a new review to change your view.";
  return null;
}

export const MANAGER_ROLES = [
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "QA_OFFICER",
  "SUPER_ADMIN",
] as const;
export const mayManageExaminers = (role: string) =>
  (MANAGER_ROLES as readonly string[]).includes(role);
/** Roles that may read moderation results for an assessment. */
export const mayReadModeration = (role: string) =>
  mayManageExaminers(role) ||
  role === "PRINCIPAL" ||
  role === "DEPUTY_PRINCIPAL" ||
  role === "AUDITOR";

export type AppointmentView = AssignmentRow & { state: AssignmentState; daysLeft: number | null };
export function describe(a: AssignmentRow, now: Date): AppointmentView {
  const state = assignmentState(a, now);
  return {
    ...a,
    state,
    daysLeft:
      state === "active" || state === "upcoming"
        ? Math.max(0, Math.ceil((a.validTo.getTime() - now.getTime()) / 86_400_000))
        : null,
  };
}
