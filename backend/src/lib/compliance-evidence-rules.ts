// A26 (REG013) — pure rules for compliance evidence attachments (link OR uploaded file).
export const EVIDENCE_UPLOAD_ROLES = ["QA_OFFICER", "SUPER_ADMIN"] as const;
export const EVIDENCE_VIEW_ROLES = [
  "QA_OFFICER",
  "PRINCIPAL",
  "SUPER_ADMIN",
  "REGULATORY_INSPECTOR",
  "AUDITOR",
] as const;

export interface EvidenceInput {
  url?: string;
  fileAssetId?: string;
  note?: string;
}

/** Exactly one of a link or an uploaded file; a short optional note. */
export function evidenceInputProblem(i: EvidenceInput): string | null {
  const hasUrl = !!i.url?.trim();
  const hasFile = !!i.fileAssetId?.trim();
  if (hasUrl === hasFile)
    return "Provide either an evidence link or an uploaded file, not both and not neither.";
  if (hasUrl && !/^https?:\/\//i.test(i.url!.trim()))
    return "The evidence link must start with http:// or https://.";
  if ((i.note ?? "").length > 500) return "The note is too long (500 characters at most).";
  return null;
}

/** Only the uploader (or a super admin) may attach an uploaded file as evidence. */
export function canAttachAsset(
  asset: { ownerUserId: string } | null,
  user: { id: string; role: string },
): string | null {
  if (!asset) return "That file was not found. Upload it again.";
  if (asset.ownerUserId !== user.id && user.role !== "SUPER_ADMIN")
    return "You can only attach files you uploaded yourself.";
  return null;
}

/** The value stored in EvidenceVersion.url for a file version. */
export const fileEvidenceUrl = (assetId: string) => `media:${assetId}`;
export const isFileEvidenceUrl = (url: string) => url.startsWith("media:");
