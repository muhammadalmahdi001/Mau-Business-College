// A31 FDB020 — pure rules for quality-review evidence attached to corrective actions, improvement actions and course evaluations.
export const TARGET_TYPES = [
  "corrective_action",
  "improvement_action",
  "course_evaluation",
] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export type EvidenceInput = {
  targetType: string;
  targetId: string;
  title: string;
  url?: string | null;
  fileAssetId?: string | null;
  note?: string | null;
};

export function checkEvidence(e: EvidenceInput): string | null {
  if (!(TARGET_TYPES as readonly string[]).includes(e.targetType))
    return "Evidence can be attached to a corrective action, an improvement action or a course evaluation.";
  if (!e.targetId?.trim()) return "Say which record the evidence belongs to.";
  const title = (e.title ?? "").trim();
  if (title.length < 3 || title.length > 120)
    return "Give the evidence a title of 3 to 120 characters.";
  if ((e.note ?? "").length > 1000) return "The note can be at most 1000 characters.";
  const url = (e.url ?? "").trim();
  if (!url && !e.fileAssetId) return "Attach a file or give a link.";
  if (url && e.fileAssetId) return "Give either a file or a link, not both.";
  if (url) {
    if (!/^https:\/\//i.test(url)) return "Evidence links must start with https://.";
    if (url.length > 500) return "That link is too long.";
    try {
      new URL(url);
    } catch {
      return "That link is not a valid address.";
    }
  }
  return null;
}

/** A closed action keeps its evidence read-only; removing evidence from a verified record needs a manager. */
export function canRemove(
  isManager: boolean,
  addedById: string,
  actorId: string,
  targetStatus?: string | null,
): string | null {
  const closed =
    targetStatus === "closed" || targetStatus === "verified" || targetStatus === "DONE";
  if (closed && !isManager) return "This record is closed; only a manager can remove its evidence.";
  if (!isManager && addedById !== actorId) return "You can only remove evidence you added.";
  return null;
}

export function summariseEvidence(rows: { status?: string | null }[]) {
  return { count: rows.length };
}
