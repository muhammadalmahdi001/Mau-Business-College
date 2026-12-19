// A23 (PORT012, PORT016) — portfolio review workflow and evidence verification. Pure functions, no database imports.
// Before: a portfolio was display-only; nobody could review an item or record that its evidence had been checked.
export const REVIEW_STATUSES = ["draft", "submitted", "approved", "changes_requested"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const REVIEW_DECISIONS = ["approved", "changes_requested"] as const;
export const VERIFY_OUTCOMES = ["verified", "unverifiable", "rejected"] as const;
export const VERIFY_METHODS = [
  "document_check",
  "observed_work",
  "employer_confirmation",
  "other",
] as const;
export const REVIEW_NOTE_MAX = 2000;
export const MAX_PORTFOLIO_FILES = 5;

/** Staff who may review any student's portfolio; a trainer needs to teach the student (checked by the caller). */
export const PORTFOLIO_REVIEW_ANY = new Set([
  "EXAMINATION_OFFICER",
  "PROGRAMME_COORDINATOR",
  "SUPER_ADMIN",
]);
export const PORTFOLIO_REVIEW_ROLES = [
  "TRAINER",
  "EXAMINATION_OFFICER",
  "PROGRAMME_COORDINATOR",
  "SUPER_ADMIN",
] as const;

/** May the student send this item for review? Needs something to review (a description, link or file). */
export function submitProblem(o: {
  status: string;
  description: string | null;
  linkUrl: string | null;
  fileCount: number;
}): string | null {
  if (o.status === "submitted") return "This item is already waiting for review.";
  if (o.status === "approved")
    return "This item is already approved. Edit it first if you want it reviewed again.";
  if (!o.description?.trim() && !o.linkUrl && o.fileCount === 0)
    return "Add a description, a link or a file before sending this for review.";
  return null;
}

export function reviewProblem(o: {
  status: string;
  decision: string;
  note: string | undefined;
  reviewerUserId: string;
  ownerUserId: string;
}): string | null {
  if (o.reviewerUserId === o.ownerUserId) return "You cannot review your own portfolio.";
  if (o.status !== "submitted")
    return "Only an item the student has sent for review can be decided.";
  if (!(REVIEW_DECISIONS as readonly string[]).includes(o.decision))
    return "Choose approve or request changes.";
  if (o.decision === "changes_requested" && !(o.note ?? "").trim())
    return "Say what the student should change.";
  if ((o.note ?? "").length > REVIEW_NOTE_MAX)
    return `A note can be at most ${REVIEW_NOTE_MAX} characters.`;
  return null;
}

export function verifyProblem(o: {
  outcome: string;
  method: string;
  note: string | undefined;
  verifierUserId: string;
  ownerUserId: string;
  hasEvidence: boolean;
}): string | null {
  if (o.verifierUserId === o.ownerUserId) return "You cannot verify your own evidence.";
  if (!(VERIFY_OUTCOMES as readonly string[]).includes(o.outcome))
    return "Choose verified, could not verify, or rejected.";
  if (!(VERIFY_METHODS as readonly string[]).includes(o.method))
    return "Say how the evidence was checked.";
  if (!o.hasEvidence) return "This item has no link or file to verify.";
  if (o.outcome !== "verified" && !(o.note ?? "").trim())
    return "Add a note explaining why the evidence could not be verified.";
  if ((o.note ?? "").length > REVIEW_NOTE_MAX)
    return `A note can be at most ${REVIEW_NOTE_MAX} characters.`;
  return null;
}

/** Content of an approved or submitted item must not change silently: a student edit sends it back to draft. */
export function statusAfterEdit(status: string, contentChanged: boolean): ReviewStatus {
  if (!contentChanged)
    return (REVIEW_STATUSES as readonly string[]).includes(status)
      ? (status as ReviewStatus)
      : "draft";
  return "draft";
}

/** Latest verification outcome wins; no rows means unverified. */
export function currentVerification(rows: { outcome: string; createdAt: Date }[]): string {
  if (rows.length === 0) return "unverified";
  return [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0].outcome;
}

/** Only an approved item with a current "verified" outcome may be shown as verified evidence on a shared portfolio. */
export const isVerifiedEvidence = (
  status: string,
  rows: { outcome: string; createdAt: Date }[],
): boolean => status === "approved" && currentVerification(rows) === "verified";
