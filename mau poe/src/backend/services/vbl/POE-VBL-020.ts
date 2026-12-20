import { defineService } from "../../core/service";

export interface IncomingVblRecord {
  activityId: string;
  learnerId: string;
  payloadSha256: string;
  completedAt: string;
  version?: number;
}
export interface DedupeOutput {
  accept: IncomingVblRecord[];
  skipAlreadyIngested: string[];
  skipDuplicateInBatch: string[];
  supersedes: Array<{ activityId: string; fromVersion: number; toVersion: number }>;
  conflicts: Array<{ activityId: string; reason: string }>;
}

/** Prevents duplicate evidence ingestion: the same activity is never stored twice, resent identical content is ignored, and changed content is a conflict unless it carries a higher version. */
export default defineService<
  {
    incoming: IncomingVblRecord[];
    existing: Array<{
      activityId: string;
      learnerId: string;
      payloadSha256: string;
      version: number;
    }>;
  },
  DedupeOutput
>(
  {
    code: "POE-VBL-020",
    name: "Prevent duplicate evidence ingestion",
    roles: ["system_admin", "qa_officer", "internal_assessor"],
  },
  ({ incoming, existing }) => {
    const out: DedupeOutput = {
      accept: [],
      skipAlreadyIngested: [],
      skipDuplicateInBatch: [],
      supersedes: [],
      conflicts: [],
    };
    const seen = new Set<string>();
    for (const r of incoming) {
      const key = `${r.activityId}|${r.learnerId}`;
      if (seen.has(key)) {
        out.skipDuplicateInBatch.push(r.activityId);
        continue;
      }
      seen.add(key);
      const prior = existing.find(
        (e) => e.activityId === r.activityId && e.learnerId === r.learnerId,
      );
      if (!prior) {
        if (existing.some((e) => e.activityId === r.activityId))
          out.conflicts.push({
            activityId: r.activityId,
            reason: "the activity id is already used by a different learner",
          });
        else out.accept.push(r);
        continue;
      }
      if (prior.payloadSha256 === r.payloadSha256) {
        out.skipAlreadyIngested.push(r.activityId);
        continue;
      }
      const v = r.version ?? 1;
      if (v > prior.version) {
        out.supersedes.push({ activityId: r.activityId, fromVersion: prior.version, toVersion: v });
        out.accept.push(r);
      } else
        out.conflicts.push({
          activityId: r.activityId,
          reason: "content differs from the stored record but the version is not higher",
        });
    }
    return out;
  },
);
