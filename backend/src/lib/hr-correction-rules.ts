// B3 HRM-025 — rules for staff asking HR to correct their own record.
export const CORRECTABLE = [
  { field: "fullName", label: "Full name", kind: "text", needsEvidence: true },
  { field: "title", label: "Job title", kind: "text", needsEvidence: false },
  { field: "department", label: "Department", kind: "text", needsEvidence: false },
  { field: "hireDate", label: "Hire date", kind: "date", needsEvidence: true },
  { field: "contractType", label: "Contract type", kind: "choice", needsEvidence: true },
  { field: "photoUrl", label: "Photo", kind: "url", needsEvidence: false },
] as const;
export type CorrectableField = (typeof CORRECTABLE)[number]["field"];
export const CONTRACT_CHOICES = [
  "permanent",
  "fixed_term",
  "part_time",
  "casual",
  "contract",
] as const;

export const fieldInfo = (f: string) => CORRECTABLE.find((c) => c.field === f) ?? null;

export function validateProposal(
  field: string,
  value: string,
  note: string,
  evidenceUrl?: string | null,
  now = new Date(),
): string | null {
  const info = fieldInfo(field);
  if (!info) return "That detail cannot be corrected here.";
  const v = value.trim();
  if (!v) return "Enter the corrected value.";
  if (note.trim().length < 10) return "Say what is wrong and why, in at least 10 characters.";
  if (info.needsEvidence && !evidenceUrl?.trim() && note.trim().length < 30)
    return "This detail needs evidence: add a link to a document, or explain in more detail.";
  if (info.kind === "date") {
    const t = Date.parse(v);
    if (Number.isNaN(t)) return "The hire date is not a valid date.";
    if (t > now.getTime()) return "The hire date cannot be in the future.";
  }
  if (info.kind === "choice" && !(CONTRACT_CHOICES as readonly string[]).includes(v))
    return "Choose one of the listed contract types.";
  if (info.kind === "url" && !/^https?:\/\//i.test(v))
    return "The photo must be a web address starting with http or https.";
  if (info.kind === "text" && v.length > 120) return "Keep this under 120 characters.";
  if (evidenceUrl && !/^https?:\/\//i.test(evidenceUrl.trim()))
    return "The evidence link must start with http or https.";
  return null;
}

export type Decision = "approve" | "reject";
export function decisionProblem(
  status: string,
  decision: Decision,
  note: string,
  deciderIsSubject: boolean,
): string | null {
  if (status !== "pending") return "This request has already been dealt with.";
  if (deciderIsSubject) return "You cannot decide a correction to your own record.";
  if (decision === "reject" && note.trim().length < 5) return "Say why the correction is rejected.";
  return null;
}

export const sameValue = (a: string | null | undefined, b: string) =>
  (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
export const display = (field: string, v: string | Date | null | undefined) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : (v ?? "");
