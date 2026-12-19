// B3 WFL-013 — pure rules: what undoing a reversed approval means for each downstream record.
export type CompensationKind =
  | "leave_request"
  | "admission_offer"
  | "hr_renewal"
  | "security_exception"
  | "board_pack"
  | "policy";

export type Plan =
  | { action: "apply"; target: string; explanation: string }
  | { action: "skip"; explanation: string }
  | { action: "manual"; explanation: string };

export const KIND_BY_ENTITY: Record<string, CompensationKind> = {
  leave_request: "leave_request",
  hr_leave: "leave_request",
  admission_offer: "admission_offer",
  contract_renewal: "hr_renewal",
  hr_renewal: "hr_renewal",
  security_exception: "security_exception",
  board_pack: "board_pack",
  policy: "policy",
};

export const KIND_LABEL: Record<CompensationKind, string> = {
  leave_request: "Staff leave request",
  admission_offer: "Admission offer",
  hr_renewal: "Contract renewal",
  security_exception: "Security exception",
  board_pack: "Board pack",
  policy: "Institutional policy",
};

export const kindOf = (entityType: string | null | undefined): CompensationKind | null =>
  entityType ? (KIND_BY_ENTITY[entityType] ?? null) : null;

/** Decide the undo for a record from its current status. Never invents a destructive step. */
export function planCompensation(kind: CompensationKind, status: string): Plan {
  switch (kind) {
    case "leave_request":
      if (status === "approved")
        return {
          action: "apply",
          target: "cancelled",
          explanation:
            "The approved leave was cancelled so the days return to the staff member's balance.",
        };
      if (status === "cancelled" || status === "rejected")
        return { action: "skip", explanation: `The leave request is already ${status}.` };
      return {
        action: "skip",
        explanation: "The leave request was never approved, so nothing needs undoing.",
      };
    case "admission_offer":
      if (status === "issued")
        return {
          action: "apply",
          target: "withdrawn",
          explanation: "The offer was withdrawn because the approval behind it was reversed.",
        };
      if (status === "accepted")
        return {
          action: "manual",
          explanation:
            "The applicant already accepted this offer. Registry must contact them before anything is withdrawn.",
        };
      return { action: "skip", explanation: `The offer is already ${status}.` };
    case "hr_renewal":
      if (status === "approved")
        return {
          action: "apply",
          target: "declined",
          explanation:
            "The approved renewal was set back to declined; the contract keeps its original end date.",
        };
      if (status === "completed")
        return {
          action: "manual",
          explanation:
            "A new contract was already created from this renewal. HR must end or correct that contract.",
        };
      return { action: "skip", explanation: `The renewal is ${status}; nothing to undo.` };
    case "security_exception":
      if (status === "approved")
        return {
          action: "apply",
          target: "revoked",
          explanation: "The security exception was revoked and the control applies again.",
        };
      return { action: "skip", explanation: `The exception is ${status}; nothing to undo.` };
    case "board_pack":
      if (status === "published")
        return {
          action: "apply",
          target: "withdrawn",
          explanation: "The published board pack was withdrawn from members.",
        };
      return { action: "skip", explanation: `The pack is ${status}; nothing to undo.` };
    case "policy":
      if (status === "approved" || status === "published")
        return {
          action: "apply",
          target: "in_review",
          explanation:
            "The policy went back to review. If it was published it is no longer in force.",
        };
      return { action: "skip", explanation: `The policy is ${status}; nothing to undo.` };
  }
}

export type RetryRow = { status: string; attempts: number };
export const MAX_ATTEMPTS = 5;

export function retryProblem(row: RetryRow): string | null {
  if (row.status === "applied" || row.status === "not_required")
    return "This follow-up is already complete.";
  if (row.status === "handled_manually") return "This follow-up was marked as handled by hand.";
  if (row.attempts >= MAX_ATTEMPTS)
    return `Retried ${MAX_ATTEMPTS} times already. Fix the cause or mark it as handled by hand.`;
  return null;
}

export const needsAttention = (status: string) => status === "failed" || status === "pending";

export function manualNoteProblem(note: string): string | null {
  return note.trim().length < 10 ? "Say what you did by hand (at least 10 characters)." : null;
}
