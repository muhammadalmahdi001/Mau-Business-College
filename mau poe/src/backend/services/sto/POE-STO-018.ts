import { defineService } from "../../core/service";

export interface StorageVolume {
  id: string;
  kind: "database" | "object_store" | "file_share";
  holdsEvidence: boolean;
  sizeGb: number;
  growthGbPerMonth: number;
}
export interface BackupJob {
  volumeId: string;
  frequencyHours: number;
  retentionDays: number;
  lastSuccessAt?: string;
  encrypted: boolean;
  offsite: boolean;
  restoreTestedOn?: string;
}
export interface BackupPolicy {
  rpoHours: number;
  minRetentionDays: number;
  requireOffsite: boolean;
  requireEncrypted: boolean;
  restoreTestWithinDays: number;
}
export interface BackupPlanOutput {
  gaps: Array<{ volumeId: string; gap: string }>;
  evidenceVolumesUncovered: string[];
  projectedBackupGbIn12Months: number;
  compliant: boolean;
}

/** Checks every volume holding portfolio evidence is covered by a backup that meets the RPO, retention, encryption, offsite and restore-test policy, and projects backup storage growth. */
export default defineService<
  { volumes: StorageVolume[]; jobs: BackupJob[]; policy: BackupPolicy; asOf: string },
  BackupPlanOutput
>(
  {
    code: "POE-STO-018",
    name: "Ensure evidence storage is included in backup planning",
    roles: ["system_admin", "institution_admin", "qa_officer", "auditor"],
  },
  ({ volumes, jobs, policy, asOf }) => {
    const gaps: BackupPlanOutput["gaps"] = [];
    const uncovered: string[] = [];
    const now = Date.parse(asOf);
    for (const v of volumes) {
      const mine = jobs.filter((j) => j.volumeId === v.id);
      if (mine.length === 0) {
        if (v.holdsEvidence) uncovered.push(v.id);
        gaps.push({ volumeId: v.id, gap: "no backup job" });
        continue;
      }
      const j = [...mine].sort((a, b) => a.frequencyHours - b.frequencyHours)[0];
      if (j.frequencyHours > policy.rpoHours)
        gaps.push({
          volumeId: v.id,
          gap: `runs every ${j.frequencyHours}h but the RPO is ${policy.rpoHours}h`,
        });
      if (!j.lastSuccessAt) gaps.push({ volumeId: v.id, gap: "no successful run recorded" });
      else if ((now - Date.parse(j.lastSuccessAt)) / 3600000 > policy.rpoHours)
        gaps.push({ volumeId: v.id, gap: `last success was more than ${policy.rpoHours}h ago` });
      if (j.retentionDays < policy.minRetentionDays)
        gaps.push({
          volumeId: v.id,
          gap: `keeps ${j.retentionDays} days; policy needs ${policy.minRetentionDays}`,
        });
      if (policy.requireEncrypted && !j.encrypted)
        gaps.push({ volumeId: v.id, gap: "backup is not encrypted" });
      if (policy.requireOffsite && !j.offsite)
        gaps.push({ volumeId: v.id, gap: "no offsite copy" });
      if (
        !j.restoreTestedOn ||
        (now - Date.parse(j.restoreTestedOn)) / 86400000 > policy.restoreTestWithinDays
      )
        gaps.push({
          volumeId: v.id,
          gap: `no restore test in the last ${policy.restoreTestWithinDays} days`,
        });
    }
    const projected = volumes.reduce((a, v) => {
      const copies = jobs.filter((j) => j.volumeId === v.id).length || 1;
      return a + (v.sizeGb + 12 * v.growthGbPerMonth) * copies;
    }, 0);
    return {
      gaps,
      evidenceVolumesUncovered: uncovered,
      projectedBackupGbIn12Months: Math.round(projected * 10) / 10,
      compliant: gaps.length === 0,
    };
  },
);
