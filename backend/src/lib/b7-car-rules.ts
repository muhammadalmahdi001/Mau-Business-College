// B7 TVC-017 candidate and assessor records for assessment bodies: format checks, licence validity, independence, daily load. Pure.
import { DAY } from "./b6-util.js";

export const BODIES = [
  { id: "CDACC", label: "CDACC" },
  { id: "KNEC", label: "KNEC" },
  { id: "OTHER", label: "Another awarding body" },
] as const;
export const CAND_STATUS = ["registered", "withdrawn", "assessed", "certified"] as const;
export const MAX_PER_DAY = 12;

export function candidateProblem(
  i: { bodyCode: string; regNo: string; qualification: string; level: number; registeredOn: Date },
  now: Date,
): string | null {
  if (!BODIES.some((b) => b.id === i.bodyCode)) return "Choose the awarding body.";
  if (!/^[A-Za-z0-9][A-Za-z0-9/_\-.]{3,29}$/.test(i.regNo.trim()))
    return "A registration number is 4 to 30 letters, digits, slashes, dashes or dots.";
  if (i.qualification.trim().length < 5) return "Name the qualification.";
  if (!Number.isInteger(i.level) || i.level < 1 || i.level > 10)
    return "The level runs from 1 to 10.";
  if (i.registeredOn.getTime() > now.getTime() + DAY)
    return "The registration date is in the future.";
  return null;
}
export function assessorProblem(
  i: { bodyCode: string; licenceNo: string; expiresAt: Date; units: string[] },
  now: Date,
): string | null {
  if (!BODIES.some((b) => b.id === i.bodyCode)) return "Choose the awarding body.";
  if (!/^[A-Za-z0-9][A-Za-z0-9/_\-.]{3,29}$/.test(i.licenceNo.trim()))
    return "A licence number is 4 to 30 letters, digits, slashes, dashes or dots.";
  if (i.expiresAt.getTime() <= now.getTime()) return "That licence has already expired.";
  if (i.expiresAt.getTime() > now.getTime() + 8 * 365 * DAY)
    return "That expiry date is too far ahead to be right.";
  return null;
}
export type Expiry = "expired" | "soon" | "ok";
export const expiryState = (d: Date, now: Date): Expiry =>
  d.getTime() < now.getTime() ? "expired" : d.getTime() - now.getTime() < 60 * DAY ? "soon" : "ok";

export function assignProblem(i: {
  candidateStatus: string;
  assessor: { status: string; expiresAt: Date; units: string[]; userId: string };
  candidateTrainerUserIds: string[];
  sessionDate: Date;
  unitCode: string;
  now: Date;
  assignedThatDay: number;
  alreadyAssigned: boolean;
}): string | null {
  if (i.candidateStatus !== "registered")
    return "Only a registered candidate can be assigned an assessor.";
  if (i.assessor.status !== "active") return "That assessor is not active.";
  if (i.assessor.expiresAt.getTime() < i.sessionDate.getTime())
    return "The assessor's licence expires before the session.";
  if (i.sessionDate.getTime() < i.now.getTime() - DAY) return "The session date has passed.";
  if (i.assessor.units.length && !i.assessor.units.includes(i.unitCode))
    return "That assessor is not licensed for this unit.";
  if (i.candidateTrainerUserIds.includes(i.assessor.userId))
    return "An assessor cannot assess a candidate they teach.";
  if (i.alreadyAssigned) return "This candidate already has an assessor for that unit and day.";
  if (i.assignedThatDay >= MAX_PER_DAY)
    return `That assessor already has ${MAX_PER_DAY} candidates that day.`;
  if (i.unitCode.trim().length < 3) return "Enter the unit code.";
  return null;
}
const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export function exportCsv(
  rows: {
    regNo: string;
    name: string;
    qualification: string;
    level: number;
    registeredOn: Date;
    status: string;
  }[],
) {
  const head = "registration_number,full_name,qualification,level,registered_on,status";
  const problems: string[] = [];
  const seen = new Set<string>();
  const lines = rows.map((r) => {
    if (seen.has(r.regNo)) problems.push(`Duplicate registration number ${r.regNo}`);
    seen.add(r.regNo);
    if (!r.name.trim()) problems.push(`Missing name for ${r.regNo}`);
    return [
      r.regNo,
      r.name,
      r.qualification,
      String(r.level),
      r.registeredOn.toISOString().slice(0, 10),
      r.status,
    ]
      .map(esc)
      .join(",");
  });
  return { csv: [head, ...lines].join("\n"), problems };
}
