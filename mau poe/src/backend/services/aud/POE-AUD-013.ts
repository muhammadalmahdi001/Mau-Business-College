import { defineService } from "../../core/service";

export interface SealedSnapshot {
  versionNo: number;
  contentSha256: string;
  sealedAt: string;
  sealedBy: string;
  approvedBy?: string;
}
export interface SnapshotPreservationOutput {
  preserved: boolean;
  tampered: number[];
  unapproved: number[];
  unsealed: number[];
  missingFromStore: number[];
}

/** Confirms each approved submission snapshot still hashes to the value sealed when it was approved, and flags missing, unapproved or self-approved seals. */
export default defineService<
  { sealed: SealedSnapshot[]; recomputed: Record<number, string>; learnerId: string },
  SnapshotPreservationOutput
>(
  {
    code: "POE-AUD-013",
    name: "Preserve approved submission snapshots",
    roles: ["auditor", "qa_officer", "internal_verifier", "registrar"],
  },
  ({ sealed, recomputed, learnerId }) => {
    const tampered: number[] = [],
      unapproved: number[] = [],
      unsealed: number[] = [],
      missing: number[] = [];
    for (const s of sealed) {
      if (!s.sealedAt || !/^[a-f0-9]{64}$/.test(s.contentSha256)) {
        unsealed.push(s.versionNo);
        continue;
      }
      if (!s.approvedBy || s.approvedBy === learnerId || s.approvedBy === s.sealedBy)
        unapproved.push(s.versionNo);
      const r = recomputed[s.versionNo];
      if (r === undefined) missing.push(s.versionNo);
      else if (r !== s.contentSha256) tampered.push(s.versionNo);
    }
    return {
      preserved: !tampered.length && !unapproved.length && !unsealed.length && !missing.length,
      tampered,
      unapproved,
      unsealed,
      missingFromStore: missing,
    };
  },
);
