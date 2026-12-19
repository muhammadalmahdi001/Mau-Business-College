// B6 ATT-015 attachment-evidence retention and CNL-012 counselling case retention and closure. Pure (no database).
import { createHash } from "node:crypto";
export const DAY = 86_400_000;
export const AREAS = [
  {
    id: "attachment_evidence",
    label: "Attachment evidence",
    anchor: "placement_end",
    defaultMonths: 24,
    minMonths: 12,
    maxMonths: 120,
    basis:
      "Placement records are kept for the awarding body's moderation window and for any complaint about the placement.",
    heldClass: "attachment_evidence",
  },
  {
    id: "counselling_case",
    label: "Counselling cases",
    anchor: "case_closed",
    defaultMonths: 84,
    minMonths: 36,
    maxMonths: 240,
    basis:
      "Counselling content is kept no longer than needed. The case record stays for statistics once its content has been disposed.",
    heldClass: "counselling_case",
  },
] as const;
export type AreaId = (typeof AREAS)[number]["id"];
export const areaOf = (id: string) => AREAS.find((a) => a.id === id);

export function policyProblem(area: string, months: number, basis: string): string | null {
  const a = areaOf(area);
  if (!a) return "Choose which records the policy covers.";
  if (!Number.isInteger(months)) return "Months must be a whole number.";
  if (months < a.minMonths) return `${a.label} cannot be kept for less than ${a.minMonths} months.`;
  if (months > a.maxMonths)
    return `${a.label} cannot be kept for more than ${a.maxMonths} months without a legal reason recorded as a hold.`;
  if (basis.trim().length < 30)
    return "State the reason for this period in at least 30 characters.";
  return null;
}
export function addMonths(d: Date, months: number): Date {
  const r = new Date(d);
  r.setUTCMonth(r.getUTCMonth() + months);
  return r;
}
export const dueOn = (anchor: Date, months: number) => addMonths(anchor, months);
export const isDue = (anchor: Date, months: number, now: Date) =>
  dueOn(anchor, months).getTime() <= now.getTime();

export type AttFacts = {
  openIncidents: number;
  openFollowUps: number;
  classHeld: boolean;
  placementHold: boolean;
  completionQueried: boolean;
};
export function attachmentBlocks(f: AttFacts): string[] {
  const out: string[] = [];
  if (f.openIncidents)
    out.push(
      `${f.openIncidents} incident${f.openIncidents === 1 ? " is" : "s are"} not yet resolved`,
    );
  if (f.openFollowUps)
    out.push(
      `${f.openFollowUps} visit follow-up${f.openFollowUps === 1 ? " is" : "s are"} still open`,
    );
  if (f.completionQueried)
    out.push("the employer's completion confirmation is queried and unresolved");
  if (f.classHeld)
    out.push("attachment evidence is under an approved retention exception or legal hold");
  if (f.placementHold) out.push("this placement has its own legal hold");
  return out;
}
export type CnlFacts = { legalHold: boolean; classHeld: boolean; reopened: boolean };
export function counsellingBlocks(f: CnlFacts): string[] {
  const out: string[] = [];
  if (f.legalHold) out.push("a legal hold is set on this case");
  if (f.classHeld)
    out.push("counselling records are under an approved retention exception or legal hold");
  if (f.reopened) out.push("the student has an open request that continues this case");
  return out;
}
export const caseLabel = (id: string, closedAt: Date | null) =>
  `Case ${id.slice(-6).toUpperCase()}${closedAt ? ` (closed ${closedAt.toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })})` : ""}`;

export const CLOSE_CATEGORIES = [
  { id: "goals_met", label: "Goals met" },
  { id: "referred_on", label: "Referred to another service" },
  { id: "student_withdrew", label: "Student chose to stop" },
  { id: "no_contact", label: "No contact after repeated attempts" },
  { id: "other", label: "Another reason" },
] as const;
export function closureProblem(c: {
  category: string;
  status: string;
  hasAppointmentInFuture: boolean;
}): string | null {
  if (!CLOSE_CATEGORIES.some((x) => x.id === c.category)) return "Choose why the case is closed.";
  if (c.status === "completed" || c.status === "referred") return null;
  if (c.hasAppointmentInFuture)
    return "There is still an appointment booked. Cancel or complete it first.";
  return null;
}
export const closedStatusFor = (category: string, status: string) =>
  category === "referred_on" ? "referred" : status === "referred" ? "referred" : "completed";

export const APPROVAL_VALID_DAYS = 30;
export function decisionProblem(
  p: { status: string; proposedById: string },
  actor: { id: string; role: string },
  approve: boolean,
  note: string,
): string | null {
  if (p.status !== "proposed") return `A ${p.status} proposal cannot be decided.`;
  if (actor.role !== "PRINCIPAL") return "Only the Principal can approve disposal.";
  if (p.proposedById === actor.id)
    return "You proposed this; the Principal's decision must be separate.";
  if (!approve && note.trim().length < 15) return "Say why, in at least 15 characters.";
  return null;
}
export function executionProblem(
  p: { status: string; decidedAt: Date | null },
  now: Date,
): string | null {
  if (p.status !== "approved")
    return p.status === "executed"
      ? "Already executed."
      : "Only an approved proposal can be executed.";
  if (!p.decidedAt || now.getTime() - p.decidedAt.getTime() > APPROVAL_VALID_DAYS * DAY)
    return `Approval is valid for ${APPROVAL_VALID_DAYS} days. Propose again.`;
  return null;
}
export function digestOf(ids: string[], at: Date): string {
  return createHash("sha256")
    .update([...ids].sort().join("|") + "@" + at.toISOString())
    .digest("hex");
}
export const proposalCode = (area: string, n: number, now: Date) =>
  `${area === "counselling_case" ? "CDP" : "ADP"}-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
