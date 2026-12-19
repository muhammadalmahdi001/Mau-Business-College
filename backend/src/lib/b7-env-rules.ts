// B7 ATT-003 employer verification: required checks, evidence notes, independent contact, validity, placement readiness. Pure.
import { DAY } from "./b6-util.js";

export const CHECKS = [
  {
    id: "registered",
    label: "Registered business",
    ask: "Business registration certificate or permit was seen. Note the registration reference.",
    required: true,
  },
  {
    id: "premises",
    label: "Safe premises",
    ask: "The workplace was seen (visit or live video) and is safe for learners.",
    required: true,
  },
  {
    id: "supervisor",
    label: "Qualified supervisor",
    ask: "A named supervisor holds the relevant qualification or at least two years' experience.",
    required: true,
  },
  {
    id: "insurance",
    label: "Injury cover",
    ask: "Work injury cover applies to learners. Note the insurer and policy reference, and enter the expiry date.",
    required: true,
  },
  {
    id: "contact",
    label: "Contact confirmed independently",
    ask: "A manager confirmed the arrangement using contact details the learner did not supply.",
    required: true,
  },
  {
    id: "conflict",
    label: "No conflict of interest",
    ask: "The employer is not owned or managed by the learner's relative.",
    required: true,
  },
  {
    id: "tasks",
    label: "Suitable tasks",
    ask: "Work offered matches the programme's competencies.",
    required: false,
  },
] as const;
export const VALID_MONTHS = 12;
export const CHANNELS = ["phone", "email", "visit", "video"] as const;
export type Checks = Record<string, { ok: boolean; note: string; at?: string }>;

export function checkProblem(id: string, c: { ok: boolean; note: string }): string | null {
  const def = CHECKS.find((x) => x.id === id);
  if (!def) return `Unknown check ${id}.`;
  if (c.ok && c.note.trim().length < 10)
    return `Note what you saw for “${def.label}” (10 characters or more).`;
  if (!c.ok && c.note.trim().length < 10) return `Say what is wrong with “${def.label}”.`;
  return null;
}
export function contactProblem(
  c: { channel: string; spokeTo: string; spokeToRole: string; summary: string; contactedAt: Date },
  now: Date,
): string | null {
  if (!(CHANNELS as readonly string[]).includes(c.channel)) return "Choose how you made contact.";
  if (c.spokeTo.trim().length < 3) return "Enter the name of the person you spoke to.";
  if (c.spokeToRole.trim().length < 3) return "Enter their job title.";
  if (c.summary.trim().length < 20) return "Summarise the conversation in at least 20 characters.";
  if (c.contactedAt.getTime() > now.getTime() + 3_600_000)
    return "The contact cannot be in the future.";
  return null;
}
export function readyToDecide(
  checks: Checks,
  independentContacts: number,
): { ok: boolean; missing: string[] } {
  const missing: string[] = CHECKS.filter((c) => c.required && !checks[c.id]).map((c) => c.label);
  if (independentContacts < 1) missing.push("An independent contact record");
  return { ok: missing.length === 0, missing };
}
export function verifyProblem(i: {
  checks: Checks;
  insuranceUntil: Date | null;
  contacts: number;
  requestedById: string;
  deciderId: string;
  now: Date;
}): string | null {
  const r = readyToDecide(i.checks, i.contacts);
  if (!r.ok) return `Still to do: ${r.missing.join(", ")}.`;
  const failed = CHECKS.filter((c) => c.required && !i.checks[c.id]?.ok).map((c) => c.label);
  if (failed.length)
    return `These checks failed, so the employer cannot be verified: ${failed.join(", ")}.`;
  if (!i.insuranceUntil) return "Enter the date the injury cover expires.";
  if (i.insuranceUntil.getTime() < i.now.getTime() + 60 * DAY)
    return "Injury cover must run for at least 60 more days.";
  if (i.requestedById === i.deciderId)
    return "The person who ran the checks cannot also approve the verification.";
  return null;
}
export function validUntil(decidedAt: Date, insuranceUntil: Date | null): Date {
  const y = new Date(decidedAt.getTime());
  y.setUTCMonth(y.getUTCMonth() + VALID_MONTHS);
  return insuranceUntil && insuranceUntil.getTime() < y.getTime() ? insuranceUntil : y;
}
export type Standing = "verified" | "expiring" | "expired" | "pending" | "rejected" | "none";
export function standing(
  v: { status: string; validUntil: Date | null } | null,
  now: Date,
): Standing {
  if (!v) return "none";
  if (v.status === "verified") {
    if (!v.validUntil || v.validUntil.getTime() < now.getTime()) return "expired";
    return v.validUntil.getTime() - now.getTime() < 60 * DAY ? "expiring" : "verified";
  }
  if (v.status === "rejected") return "rejected";
  if (v.status === "expired") return "expired";
  return "pending";
}
/** A placement is ready only if the employer stands verified through the end of the placement and is within its student limit. */
export function readiness(i: {
  standing: Standing;
  validUntil: Date | null;
  placementEnd: Date;
  maxStudents: number;
  activeStudents: number;
}): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (i.standing === "none" || i.standing === "pending")
    reasons.push("The employer has not been verified.");
  if (i.standing === "rejected") reasons.push("The employer failed verification.");
  if (i.standing === "expired") reasons.push("The employer's verification has expired.");
  if (
    (i.standing === "verified" || i.standing === "expiring") &&
    i.validUntil &&
    i.validUntil.getTime() < i.placementEnd.getTime()
  )
    reasons.push("The employer's verification ends before the placement does.");
  if (i.activeStudents >= i.maxStudents)
    reasons.push(
      `The employer already hosts ${i.activeStudents} learners (limit ${i.maxStudents}).`,
    );
  return { ready: reasons.length === 0, reasons };
}
export function limitProblem(n: number) {
  return !Number.isInteger(n) || n < 1 || n > 20
    ? "A host limit must be between 1 and 20 learners."
    : null;
}
