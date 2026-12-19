// B3 BRD-011 — rules for the register of approved institutional reports that the board reads. Pure.
export const CATEGORIES = [
  { id: "academic", label: "Academic performance" },
  { id: "finance_summary", label: "Finance summary" },
  { id: "hr_summary", label: "Staffing summary" },
  { id: "quality", label: "Quality assurance" },
  { id: "admissions", label: "Admissions" },
  { id: "compliance", label: "Regulatory compliance" },
  { id: "other", label: "Other" },
] as const;
export const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

export type Draft = {
  title: string;
  category: string;
  period: string;
  summary: string;
  fileUrl?: string | null;
};
export function draftProblem(d: Draft): string | null {
  if (d.title.trim().length < 5) return "Give the report a title of at least 5 characters.";
  if (!CATEGORIES.some((c) => c.id === d.category)) return "Choose a report category.";
  if (!d.period.trim()) return "Say which period the report covers, for example Term 2 2026.";
  if (d.summary.trim().length < 30)
    return "Write a summary of at least 30 characters so board members know what they are opening.";
  if (d.fileUrl && !/^https?:\/\//i.test(d.fileUrl.trim()))
    return "The file link must start with http or https.";
  return null;
}

export const EDITABLE = ["draft", "rejected"] as const;
export const isEditable = (status: string) => (EDITABLE as readonly string[]).includes(status);

export function submitProblem(status: string, hasFileOrFigures: boolean): string | null {
  if (!isEditable(status)) return "Only a draft or a rejected report can be submitted.";
  if (!hasFileOrFigures) return "Attach a file link or enter figures before submitting.";
  return null;
}

export function decisionProblem(
  status: string,
  submitterId: string | null,
  deciderId: string,
  decision: "approve" | "reject",
  note: string,
): string | null {
  if (status !== "submitted") return "This report is not waiting for a decision.";
  if (submitterId && submitterId === deciderId)
    return "A different person must approve or reject this report.";
  if (decision === "reject" && note.trim().length < 10)
    return "Say why the report is rejected, in at least 10 characters.";
  return null;
}

export function withdrawProblem(status: string, reason: string): string | null {
  if (status !== "approved") return "Only an approved report can be withdrawn from the board.";
  if (reason.trim().length < 10) return "Say why it is withdrawn, in at least 10 characters.";
  return null;
}

export type VersionLite = { id: string; version: number; status: string };
/** The version the board sees: the highest approved one that has not been withdrawn. */
export function boardVersion(versions: VersionLite[]): VersionLite | null {
  return (
    [...versions].filter((v) => v.status === "approved").sort((a, b) => b.version - a.version)[0] ??
    null
  );
}
export const nextVersion = (versions: VersionLite[]) =>
  Math.max(0, ...versions.map((v) => v.version)) + 1;
