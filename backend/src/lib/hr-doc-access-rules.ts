// B3 HRM-023 — pure rules for asking for, granting and using access to confidential personnel documents.
export const CATEGORIES = [
  { id: "identity", label: "Identity documents" },
  { id: "academic", label: "Academic certificates" },
  { id: "contract", label: "Contract papers" },
  { id: "medical", label: "Medical records" },
  { id: "disciplinary", label: "Disciplinary records" },
  { id: "other", label: "Other confidential papers" },
] as const;
export const MAX_DAYS = 14;
export const DEFAULT_DAYS = 3;
/** Categories HR alone may not release: the Principal must approve. */
export const PRINCIPAL_ONLY = ["medical", "disciplinary"] as const;
export const REQUESTER_ROLES = [
  "HR_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "AUDITOR",
  "QA_OFFICER",
  "SUPER_ADMIN",
] as const;

export function requestProblem(i: {
  category: string;
  reason: string;
  ownerUserId: string;
  requesterId: string;
}): string | null {
  if (!CATEGORIES.some((c) => c.id === i.category)) return "Choose the kind of document you need.";
  if (i.ownerUserId === i.requesterId)
    return "This is your own file. You can already read it from your personnel page.";
  if (i.reason.trim().length < 20)
    return "Explain why you need these documents (at least 20 characters).";
  if (i.reason.trim().length > 800) return "Keep the reason under 800 characters.";
  return null;
}

export function mayDecide(
  category: string,
  approverRole: string,
  approverId: string,
  requesterId: string,
  ownerId: string,
): string | null {
  if (approverId === requesterId) return "You cannot approve your own request.";
  if (approverId === ownerId)
    return "The file belongs to you. Someone else must decide this request.";
  if (!["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"].includes(approverRole))
    return "Only HR or the Principal can decide access requests.";
  if (
    (PRINCIPAL_ONLY as readonly string[]).includes(category) &&
    !["PRINCIPAL", "SUPER_ADMIN"].includes(approverRole)
  )
    return "Only the Principal can release medical or disciplinary papers.";
  return null;
}

export function expiryFor(
  days: number | undefined,
  now: Date,
): { at: Date | null; problem: string | null } {
  const d = days ?? DEFAULT_DAYS;
  if (!Number.isInteger(d) || d < 1 || d > MAX_DAYS)
    return { at: null, problem: `Access can last from 1 to ${MAX_DAYS} days.` };
  return { at: new Date(now.getTime() + d * 86_400_000), problem: null };
}

export type Grant = {
  status: string;
  expiresAt: Date | null;
  requesterId: string;
  ownerUserId: string;
  category: string;
};
export type Effective = "pending" | "active" | "declined" | "revoked" | "expired";
export function effectiveStatus(g: Pick<Grant, "status" | "expiresAt">, now: Date): Effective {
  if (g.status === "approved")
    return g.expiresAt && g.expiresAt.getTime() <= now.getTime() ? "expired" : "active";
  return g.status as Effective;
}

/** May this person open this document through this grant right now? */
export function viewProblem(
  g: Grant,
  doc: { userId: string; category: string; confidential: boolean; supersededAt: Date | null },
  viewerId: string,
  now: Date,
): string | null {
  if (g.requesterId !== viewerId) return "This grant belongs to someone else.";
  const s = effectiveStatus(g, now);
  if (s !== "active")
    return s === "expired"
      ? "Your access has expired. Ask again if you still need it."
      : `Your access is ${s}.`;
  if (doc.userId !== g.ownerUserId)
    return "This document is not in the file you were given access to.";
  if (doc.category !== g.category)
    return "This document is in a different category from the one you were given.";
  if (doc.supersededAt) return "This document was replaced by a newer one.";
  return null;
}

export function revokeProblem(status: string, reason: string): string | null {
  if (status !== "approved") return "Only access that is currently granted can be withdrawn.";
  return reason.trim().length < 10
    ? "Say why access is being withdrawn (at least 10 characters)."
    : null;
}

export function declineProblem(status: string, note: string): string | null {
  if (status !== "pending") return "This request was already decided.";
  return note.trim().length < 10 ? "Tell the requester why (at least 10 characters)." : null;
}
