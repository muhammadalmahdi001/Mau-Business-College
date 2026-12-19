// A30 CMP032 — pure rules for RPL evidence. No prisma here so they can be tested directly.
export const RPL_EVIDENCE_STATUSES = ["pending", "accepted", "rejected"] as const;

export function checkEvidenceInput(i: {
  title?: string;
  description?: string;
  evidenceUrl?: string | null;
  fileAssetId?: string | null;
}): string | null {
  if (!i.title || i.title.trim().length < 3) return "Give the evidence a short title.";
  if (!i.description || i.description.trim().length < 10)
    return "Describe what this evidence shows (at least 10 characters).";
  if (!i.evidenceUrl && !i.fileAssetId) return "Attach a file or give a link to the evidence.";
  if (i.evidenceUrl && !/^https?:\/\//i.test(i.evidenceUrl))
    return "The evidence link must start with http:// or https://.";
  return null;
}

export function canAddEvidence(applicationStatus: string): string | null {
  if (applicationStatus === "decided") return "This application has already been decided.";
  return null;
}

export function checkReview(i: { status: string; note?: string | null }): string | null {
  if (i.status !== "accepted" && i.status !== "rejected")
    return "Review must accept or reject the evidence.";
  if (i.status === "rejected" && (!i.note || i.note.trim().length < 5))
    return "Say why the evidence was rejected.";
  return null;
}

// Credit may only be granted on assessed evidence: at least one accepted item, none still pending.
export function checkDecision(i: {
  decision: string;
  creditedUnits: string[];
  evidence: { status: string }[];
}): string | null {
  if (i.decision === "denied") return null;
  if (i.evidence.length === 0)
    return "Attach and accept at least one piece of evidence before granting credit.";
  if (i.evidence.some((e) => e.status === "pending"))
    return "Review every piece of evidence before deciding.";
  if (!i.evidence.some((e) => e.status === "accepted"))
    return "No evidence was accepted, so credit cannot be granted.";
  if (i.creditedUnits.length === 0) return "Name the unit(s) being credited.";
  return null;
}

export function newTrackingCode(rand: () => number = Math.random): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "RPL-";
  for (let n = 0; n < 8; n++) out += alphabet[Math.floor(rand() * alphabet.length)];
  return out;
}
