// A19 (ADM031) — user access review. Pure rules: who is stale, who may decide, what a decision must contain.
export const STAFF_ROLES = [
  "SUPER_ADMIN",
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "QA_OFFICER",
  "ICT_ADMIN",
  "LIBRARIAN",
  "ADMISSIONS_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "TRAINER",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "EXTERNAL_EXAMINER",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
] as const;
/** Roles whose accounts can change other people's access or see everyone's data: stale accounts here are the highest risk. */
export const PRIVILEGED = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "PRINCIPAL",
  "REGISTRAR",
  "HR_OFFICER",
  "FINANCE_OFFICER",
  "AUDITOR",
] as const;
export const REVIEWER_ROLES = ["SUPER_ADMIN", "ICT_ADMIN"] as const;
export const DEFAULT_STALE_DAYS = 90;
export const PRIVILEGED_STALE_DAYS = 45;
export const REVIEW_INTERVAL_DAYS = 180;
export const DECISIONS = ["keep", "deactivate"] as const;
export type Decision = (typeof DECISIONS)[number];

export type ReviewUser = {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  mfaEnabled: boolean;
};
export type Flag = "never_signed_in" | "stale" | "privileged_stale" | "no_mfa" | "review_due";
const DAY = 86_400_000;

export function daysInactive(u: Pick<ReviewUser, "lastLoginAt" | "createdAt">, now: Date): number {
  const since = u.lastLoginAt ?? u.createdAt;
  return Math.max(0, Math.floor((now.getTime() - since.getTime()) / DAY));
}

export const isPrivileged = (role: string) => (PRIVILEGED as readonly string[]).includes(role);
export const mayReview = (role: string) => (REVIEWER_ROLES as readonly string[]).includes(role);

/** Flags for one account. A decision made inside the review interval silences "stale" flags until it falls due again. */
export function flagsFor(
  u: ReviewUser,
  now: Date,
  lastReviewAt: Date | null,
  staleDays = DEFAULT_STALE_DAYS,
): Flag[] {
  if (!u.isActive) return [];
  const out: Flag[] = [];
  const idle = daysInactive(u, now);
  const reviewedRecently =
    !!lastReviewAt && now.getTime() - lastReviewAt.getTime() < REVIEW_INTERVAL_DAYS * DAY;
  if (!u.lastLoginAt && idle >= 14) out.push("never_signed_in");
  if (u.lastLoginAt && !reviewedRecently) {
    if (isPrivileged(u.role) && idle >= PRIVILEGED_STALE_DAYS) out.push("privileged_stale");
    else if (idle >= staleDays) out.push("stale");
  }
  if (isPrivileged(u.role) && !u.mfaEnabled) out.push("no_mfa");
  if (!lastReviewAt || !reviewedRecently) out.push("review_due");
  return out;
}

/** Why this decision cannot be recorded, or null. `lastActiveSuperAdmin` is true when the subject is the only active super administrator. */
export function decisionProblem(a: {
  reviewerId: string;
  reviewerRole: string;
  subjectId: string;
  subjectRole: string;
  subjectActive: boolean;
  decision: string;
  note: string;
  lastActiveSuperAdmin: boolean;
}): string | null {
  if (!mayReview(a.reviewerRole))
    return "Only a super administrator or ICT administrator can record an access review.";
  if (!(DECISIONS as readonly string[]).includes(a.decision)) return "Choose keep or deactivate.";
  if (a.reviewerId === a.subjectId)
    return "You cannot review your own access. Ask another administrator.";
  if (!(STAFF_ROLES as readonly string[]).includes(a.subjectRole))
    return "Access review covers staff accounts only.";
  if (
    a.reviewerRole === "ICT_ADMIN" &&
    (a.subjectRole === "SUPER_ADMIN" || a.subjectRole === "ICT_ADMIN")
  )
    return "Only a super administrator can review a super administrator or ICT administrator account.";
  if (a.decision === "deactivate") {
    if (!a.subjectActive) return "That account is already deactivated.";
    if (a.lastActiveSuperAdmin)
      return "That is the only active super administrator. Appoint another before deactivating it.";
    if (a.note.trim().length < 10)
      return "Say why the account is being deactivated (at least 10 characters).";
  }
  if (a.note.length > 500) return "Keep the note under 500 characters.";
  return null;
}

export type ReviewRow = ReviewUser & {
  daysInactive: number;
  flags: Flag[];
  lastReviewAt: Date | null;
  lastDecision: string | null;
};
export function summarise(rows: ReviewRow[]) {
  const c = (f: Flag) => rows.filter((r) => r.flags.includes(f)).length;
  return {
    accounts: rows.length,
    neverSignedIn: c("never_signed_in"),
    stale: c("stale") + c("privileged_stale"),
    noMfa: c("no_mfa"),
    reviewDue: c("review_due"),
  };
}

export const FLAG_LABEL: Record<Flag, string> = {
  never_signed_in: "Never signed in",
  stale: "No recent sign-in",
  privileged_stale: "Privileged account idle",
  no_mfa: "Privileged, no MFA",
  review_due: "Review due",
};
