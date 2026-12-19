// B3 ADS-003 / APP-003 — pure rules for a programme's required-document checklist.
import { requiredDocuments, type RequiredDoc } from "./applicant-document-rules.js";

export type ChecklistItem = {
  category: string;
  label: string;
  hint: string;
  mandatory: boolean;
  appliesWhen: "always" | "prior_learning";
  acceptedFormats: string[];
  maxSizeMb: number;
  sortOrder: number;
};
export const DOC_CATEGORIES = [
  { id: "id_document", label: "National ID or birth certificate" },
  { id: "certificate", label: "Academic certificate" },
  { id: "evidence", label: "Evidence of prior learning" },
  { id: "passport_photo", label: "Passport photo" },
  { id: "recommendation", label: "Recommendation letter" },
  { id: "transcript", label: "Transcript or result slip" },
  { id: "kra_pin", label: "KRA PIN certificate" },
  { id: "sponsor_letter", label: "Sponsor or employer letter" },
  { id: "other", label: "Other supporting document" },
] as const;
export const FORMATS = ["pdf", "jpg", "png", "docx"] as const;
export const DEFAULT_FORMATS = ["pdf", "jpg", "png"];

/** The checklist used when a programme has none configured: the college's standing rule. */
export function defaultChecklist(): ChecklistItem[] {
  const base = requiredDocuments({ priorLearningClaim: true });
  return base.map((d, i) => ({
    category: d.category,
    label: d.label,
    hint: d.hint,
    mandatory: true,
    appliesWhen: d.category === "evidence" ? "prior_learning" : "always",
    acceptedFormats: DEFAULT_FORMATS,
    maxSizeMb: 5,
    sortOrder: i,
  }));
}

export function checklistProblem(items: ChecklistItem[]): string | null {
  if (items.length === 0) return "A checklist needs at least one document.";
  if (items.length > 15) return "A checklist can list at most 15 documents.";
  const seen = new Set<string>();
  for (const it of items) {
    if (!it.category.trim()) return "Every row needs a document type.";
    if (seen.has(it.category)) return `"${it.label || it.category}" is listed twice.`;
    seen.add(it.category);
    if (it.label.trim().length < 3) return "Give every document a name of at least 3 characters.";
    if (it.maxSizeMb < 1 || it.maxSizeMb > 25)
      return `${it.label}: the size limit must be between 1 and 25 MB.`;
    if (it.acceptedFormats.length === 0)
      return `${it.label}: choose at least one accepted file type.`;
    if (it.acceptedFormats.some((f) => !(FORMATS as readonly string[]).includes(f)))
      return `${it.label}: a file type is not supported.`;
  }
  if (!items.some((i) => i.mandatory && i.appliesWhen === "always"))
    return "At least one document must be required from every applicant.";
  return null;
}

export type ChecklistChange = {
  category: string;
  label: string;
  kind: "added" | "removed" | "changed";
  detail: string;
};
export function diffChecklist(before: ChecklistItem[], after: ChecklistItem[]): ChecklistChange[] {
  const out: ChecklistChange[] = [];
  for (const b of before)
    if (!after.some((a) => a.category === b.category))
      out.push({
        category: b.category,
        label: b.label,
        kind: "removed",
        detail: "No longer requested",
      });
  for (const a of after) {
    const b = before.find((x) => x.category === a.category);
    if (!b) {
      out.push({
        category: a.category,
        label: a.label,
        kind: "added",
        detail: a.mandatory ? "Required" : "Optional",
      });
      continue;
    }
    const bits: string[] = [];
    if (b.mandatory !== a.mandatory) bits.push(a.mandatory ? "now required" : "now optional");
    if (b.appliesWhen !== a.appliesWhen)
      bits.push(
        a.appliesWhen === "prior_learning"
          ? "only with a prior-learning claim"
          : "for every applicant",
      );
    if (b.maxSizeMb !== a.maxSizeMb) bits.push(`size limit ${b.maxSizeMb} to ${a.maxSizeMb} MB`);
    if ([...b.acceptedFormats].sort().join() !== [...a.acceptedFormats].sort().join())
      bits.push(`file types ${a.acceptedFormats.join(", ")}`);
    if (b.label !== a.label) bits.push("renamed");
    if (bits.length)
      out.push({ category: a.category, label: a.label, kind: "changed", detail: bits.join("; ") });
  }
  return out;
}

export const applicableItems = (items: ChecklistItem[], priorLearningClaim: boolean) =>
  items.filter((i) => i.appliesWhen === "always" || priorLearningClaim);
export const toRequired = (items: ChecklistItem[]): RequiredDoc[] =>
  items.map((i) => ({ category: i.category, label: i.label, hint: i.hint }));

export function uploadProblem(
  item: ChecklistItem | undefined,
  fileName: string,
  sizeBytes: number,
): string | null {
  if (!item) return null;
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  const normal = ext === "jpeg" ? "jpg" : ext;
  if (!item.acceptedFormats.includes(normal))
    return `${item.label} must be a ${item.acceptedFormats.join(", ").toUpperCase()} file. This one is .${ext || "unknown"}.`;
  if (sizeBytes > item.maxSizeMb * 1024 * 1024)
    return `${item.label} must be smaller than ${item.maxSizeMb} MB. This file is ${(sizeBytes / 1048576).toFixed(1)} MB.`;
  if (sizeBytes <= 0) return "This file is empty.";
  return null;
}
