// B2 HRM-004 / HRM-005 / HRM-019 / HRM-011 — personnel files, contracts, renewals, department assignments. Pure.
export const DOC_CATEGORIES = [
  "identity",
  "academic",
  "contract",
  "medical",
  "disciplinary",
  "other",
] as const;
export const CONFIDENTIAL_BY_DEFAULT = ["medical", "disciplinary"];
/** A personnel file should hold at least these before it counts as complete. */
export const REQUIRED_FOR_FILE = ["identity", "academic", "contract"] as const;

export function documentProblem(i: {
  category: string;
  title: string;
  fileUrl: string;
  expiresAt: Date | null;
  now: Date;
}): string | null {
  if (!(DOC_CATEGORIES as readonly string[]).includes(i.category))
    return "Choose a document category.";
  if (i.title.trim().length < 3) return "Give the document a title.";
  if (!/^(https?:\/\/|\/)[^\s]+$/.test(i.fileUrl.trim()))
    return "Enter the stored file address (it must start with http, https or /).";
  if (i.expiresAt && i.expiresAt.getTime() <= i.now.getTime())
    return "The expiry date must be in the future.";
  return null;
}

export function fileCompleteness(categories: string[]) {
  const have = new Set(categories);
  const missing = REQUIRED_FOR_FILE.filter((c) => !have.has(c));
  return {
    complete: missing.length === 0,
    missing: [...missing],
    percent: Math.round(
      ((REQUIRED_FOR_FILE.length - missing.length) / REQUIRED_FOR_FILE.length) * 100,
    ),
  };
}

export const expiringSoon = <T extends { expiresAt: Date | null }>(
  docs: T[],
  now: Date,
  days = 60,
) =>
  docs.filter(
    (d) =>
      d.expiresAt &&
      d.expiresAt.getTime() > now.getTime() &&
      d.expiresAt.getTime() - now.getTime() <= days * 86_400_000,
  );

export const CONTRACT_TYPES = [
  "permanent",
  "fixed_term",
  "probation",
  "casual",
  "consultant",
] as const;
export function contractProblem(i: {
  type: string;
  start: Date;
  end: Date | null;
  noticeDays: number;
  hasActive: boolean;
}): string | null {
  if (!(CONTRACT_TYPES as readonly string[]).includes(i.type)) return "Choose a contract type.";
  if (i.type !== "permanent" && !i.end)
    return "A contract that is not permanent needs an end date.";
  if (i.type === "permanent" && i.end) return "A permanent contract has no end date.";
  if (i.end && i.end.getTime() <= i.start.getTime())
    return "The end date must be after the start date.";
  if (i.type === "probation" && i.end && (i.end.getTime() - i.start.getTime()) / 86_400_000 > 183)
    return "Probation cannot run longer than six months.";
  if (!Number.isInteger(i.noticeDays) || i.noticeDays < 0 || i.noticeDays > 180)
    return "Notice must be between 0 and 180 days.";
  if (i.hasActive) return "This person already has an active contract. End or renew it first.";
  return null;
}

export function contractState(
  c: { status: string; endDate: Date | null },
  now: Date,
): { state: "active" | "expiring" | "expired" | "ended"; daysLeft: number | null } {
  if (c.status !== "active")
    return { state: c.status === "expired" ? "expired" : "ended", daysLeft: null };
  if (!c.endDate) return { state: "active", daysLeft: null };
  const left = Math.ceil((c.endDate.getTime() - now.getTime()) / 86_400_000);
  return { state: left < 0 ? "expired" : left <= 90 ? "expiring" : "active", daysLeft: left };
}

export function renewalProblem(i: {
  contractStatus: string;
  endDate: Date | null;
  proposedEnd: Date;
  recommendation: string;
  openRenewal: boolean;
  now: Date;
  contractType: string;
}): string | null {
  if (i.contractStatus !== "active") return "Only an active contract can be renewed.";
  if (i.contractType === "permanent") return "A permanent contract does not need renewing.";
  if (i.openRenewal) return "A renewal is already waiting on this contract.";
  if (i.endDate && i.proposedEnd.getTime() <= i.endDate.getTime())
    return "The new end date must be after the current end date.";
  if (i.proposedEnd.getTime() <= i.now.getTime()) return "The new end date must be in the future.";
  if (i.recommendation.trim().length < 10)
    return "Explain why this contract should be renewed (at least 10 characters).";
  return null;
}
export function renewalDecisionProblem(i: {
  status: string;
  approve: boolean;
  note?: string;
  deciderId: string;
  proposerId: string;
}): string | null {
  if (i.status !== "proposed") return `This renewal is already ${i.status}.`;
  if (i.deciderId === i.proposerId) return "The person who proposed the renewal cannot approve it.";
  if (!i.approve && (i.note ?? "").trim().length < 5) return "Give a reason for declining.";
  return null;
}

export function assignmentProblem(i: {
  position: string;
  start: Date;
  end: Date | null;
  overlappingPrimary: boolean;
  isPrimary: boolean;
  sameDept: boolean;
}): string | null {
  if (i.position.trim().length < 3) return "Enter the position title.";
  if (i.end && i.end.getTime() <= i.start.getTime())
    return "The end date must be after the start date.";
  if (i.sameDept) return "The person is already assigned to this department.";
  if (i.isPrimary && i.overlappingPrimary)
    return "The person already has a primary department. End it first or make this a secondary assignment.";
  return null;
}
