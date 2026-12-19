// B3 BRD-019 — restricted executive reports: who may read, for how long, and what gets logged. Pure.
export const CLASSES = [
  { id: "restricted", label: "Restricted: named readers only" },
  { id: "board_only", label: "Board only: board members and executives" },
] as const;
export const OWNER_ROLES = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const BOARD_ONLY_ROLES = [
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const MAX_GRANT_DAYS = 90;

export function reportProblem(i: {
  title: string;
  classification: string;
  summary: string;
  fileUrl: string;
}): string | null {
  if (i.title.trim().length < 5) return "Give the report a title of at least 5 characters.";
  if (!CLASSES.some((c) => c.id === i.classification)) return "Choose a classification.";
  if (i.summary.trim().length < 20)
    return "Describe the report in at least 20 characters, without including its sensitive details.";
  if (!/^https?:\/\//i.test(i.fileUrl.trim()))
    return "The file link must start with http or https.";
  return null;
}

export function grantProblem(i: {
  reportStatus: string;
  classification: string;
  granteeId: string;
  ownerId: string;
  reason: string;
  days: number;
  alreadyActive: boolean;
}): string | null {
  if (i.reportStatus !== "active") return "This report has been withdrawn.";
  if (i.classification !== "restricted")
    return "Board-only reports are open to the board by role. Named readers apply only to restricted reports.";
  if (i.granteeId === i.ownerId) return "The owner can already read this report.";
  if (i.reason.trim().length < 10)
    return "Say why this person needs to read it, in at least 10 characters.";
  if (!Number.isInteger(i.days) || i.days < 1 || i.days > MAX_GRANT_DAYS)
    return `Access can last 1 to ${MAX_GRANT_DAYS} days.`;
  if (i.alreadyActive) return "This person already has active access.";
  return null;
}

export type Grant = { userId: string; expiresAt: Date; revokedAt: Date | null };
export const grantActive = (g: Grant, now: Date) => !g.revokedAt && g.expiresAt > now;

export function mayRead(i: {
  classification: string;
  status: string;
  role: string;
  userId: string;
  ownerId: string;
  grants: Grant[];
  now: Date;
}): { ok: boolean; why: string } {
  if (i.status !== "active") return { ok: false, why: "This report has been withdrawn." };
  if (i.userId === i.ownerId) return { ok: true, why: "owner" };
  if (i.classification === "board_only")
    return (BOARD_ONLY_ROLES as readonly string[]).includes(i.role)
      ? { ok: true, why: "role" }
      : { ok: false, why: "Only board members and executives can read this report." };
  if (i.grants.some((g) => g.userId === i.userId && grantActive(g, i.now)))
    return { ok: true, why: "grant" };
  return { ok: false, why: "You have not been given access to this report." };
}
