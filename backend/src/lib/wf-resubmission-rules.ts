// B2 WFL-006 — rejection and resubmission state machine. Pure.
export type InstanceStatus =
  | "in_progress"
  | "returned"
  | "approved"
  | "rejected"
  | "cancelled"
  | "reversed";

/** What a rejection does: return to the starter when the stage allows it, otherwise end the request. */
export function statusAfterReject(allowResubmit: boolean | null | undefined): InstanceStatus {
  return allowResubmit === false ? "rejected" : "returned";
}

export const FINAL_STATUSES: InstanceStatus[] = ["approved", "rejected", "cancelled", "reversed"];
export const isFinal = (s: string) => (FINAL_STATUSES as string[]).includes(s);

export function resubmitProblem(input: {
  status: string;
  actorId: string;
  startedById: string;
  resubmitCount: number;
  maxResubmits?: number;
  note: string;
}): string | null {
  if (input.status !== "returned") return "Only a request that was sent back can be resubmitted.";
  if (input.actorId !== input.startedById)
    return "Only the person who started the request can resubmit it.";
  if (input.note.trim().length < 5) return "Say what you changed (at least a few words).";
  if (input.resubmitCount >= (input.maxResubmits ?? 5))
    return "This request has been resubmitted too many times. Start a new one.";
  return null;
}

export function cancelProblem(input: {
  status: string;
  actorId: string;
  actorRole: string;
  startedById: string;
  approvedStages: number;
  reason: string;
  adminRoles: readonly string[];
}): string | null {
  if (isFinal(input.status)) return `This request is already ${input.status}.`;
  if (input.reason.trim().length < 5) return "Give a reason for cancelling.";
  const admin = input.adminRoles.includes(input.actorRole);
  if (admin) return null;
  if (input.actorId !== input.startedById)
    return "Only the person who started the request, or an administrator, can cancel it.";
  if (input.approvedStages > 0)
    return "A stage has already approved this request, so only an administrator can cancel it.";
  return null;
}

export function reverseProblem(input: {
  status: string;
  actorRole: string;
  reason: string;
  adminRoles: readonly string[];
}): string | null {
  if (!input.adminRoles.includes(input.actorRole))
    return "Only the Principal, Deputy Principal or Super Admin can reverse an approved request.";
  if (input.status === "reversed") return "This request was already reversed.";
  if (input.status !== "approved") return "Only an approved request can be reversed.";
  if (input.reason.trim().length < 10)
    return "Explain why the approval is being reversed (at least 10 characters).";
  return null;
}
