// B3 DIR-018 — pure rules for an institutional policy moving through approval.
export const POLICY_CATEGORIES = [
  "academic",
  "financial",
  "hr",
  "it",
  "safeguarding",
  "quality",
  "other",
] as const;
export type PolicyStatus =
  | "draft"
  | "in_review"
  | "approved"
  | "rejected"
  | "published"
  | "retired";

export const TRANSITIONS: Record<PolicyStatus, PolicyStatus[]> = {
  draft: ["in_review", "retired"],
  in_review: ["approved", "rejected", "draft"],
  approved: ["published", "in_review", "retired"],
  rejected: ["draft", "retired"],
  published: ["retired", "in_review"],
  retired: [],
};

export const canMove = (from: string, to: string) =>
  (TRANSITIONS[from as PolicyStatus] ?? []).includes(to as PolicyStatus);
export const isEditable = (status: string) => status === "draft" || status === "rejected";

export type PolicyDraft = {
  title: string;
  category: string;
  summary: string;
  documentUrl: string;
  reviewEveryMonths: number;
};

export function draftProblem(d: PolicyDraft): string | null {
  if (d.title.trim().length < 5) return "Give the policy a title of at least 5 characters.";
  if (!(POLICY_CATEGORIES as readonly string[]).includes(d.category)) return "Choose a category.";
  if (d.summary.trim().length < 20)
    return "Summarise what the policy is for (at least 20 characters).";
  if (!/^https?:\/\//i.test(d.documentUrl.trim()) && !d.documentUrl.trim().startsWith("/"))
    return "Attach the policy document (a link or an uploaded file).";
  if (!Number.isInteger(d.reviewEveryMonths) || d.reviewEveryMonths < 1 || d.reviewEveryMonths > 60)
    return "Review cycle must be between 1 and 60 months.";
  return null;
}

export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

export type ReviewState = "none" | "ok" | "due_soon" | "overdue";
export function reviewState(
  nextReviewAt: Date | null,
  status: string,
  now = new Date(),
): ReviewState {
  if (!nextReviewAt || status !== "published") return "none";
  const diff = (nextReviewAt.getTime() - now.getTime()) / 86_400_000;
  return diff < 0 ? "overdue" : diff <= 30 ? "due_soon" : "ok";
}

export function moveProblem(from: string, to: string, note: string): string | null {
  if (!canMove(from, to))
    return `A policy that is ${from.replace("_", " ")} cannot become ${to.replace("_", " ")}.`;
  if (to === "retired" && note.trim().length < 10)
    return "Say why the policy is being retired (at least 10 characters).";
  return null;
}

export const STATUS_TEXT: Record<string, string> = {
  draft: "Draft",
  in_review: "In approval",
  approved: "Approved, not yet published",
  rejected: "Returned",
  published: "In force",
  retired: "Retired",
};
