import { defineService } from "../../core/service";
export default defineService<
  {
    incoming: Array<{
      activityId: string;
      learnerId: string;
      completedAt: string;
      kind: string;
      approved?: boolean;
    }>;
    alreadyIngested: string[];
    approvedKinds: string[];
  },
  {
    toIngest: Array<{
      activityId: string;
      learnerId: string;
      completedAt: string;
      kind: string;
      idempotencyKey: string;
    }>;
    skippedDuplicates: string[];
    rejected: Array<{ activityId: string; reason: string }>;
  }
>(
  {
    code: "POE-VBL-003",
    name: "Import approved activity-completion records",
    roles: ["system_admin", "programme_coordinator", "trainer"],
    covers: ["POE-VBL-020", "POE-VBL-013", "POE-VBL-014", "POE-INT-012", "POE-INT-015"],
  },
  ({ incoming, alreadyIngested, approvedKinds }) => {
    const seen = new Set(alreadyIngested);
    const toIngest: Array<{
      activityId: string;
      learnerId: string;
      completedAt: string;
      kind: string;
      idempotencyKey: string;
    }> = [];
    const dups: string[] = [];
    const rej: Array<{ activityId: string; reason: string }> = [];
    for (const r of incoming) {
      const key = `vbl:${r.activityId}:${r.learnerId}`;
      if (seen.has(key)) {
        dups.push(r.activityId);
        continue;
      }
      if (!approvedKinds.includes(r.kind)) {
        rej.push({
          activityId: r.activityId,
          reason: `activity kind ${r.kind} not approved as evidence`,
        });
        continue;
      }
      if (isNaN(new Date(r.completedAt).getTime())) {
        rej.push({ activityId: r.activityId, reason: "invalid completion timestamp" });
        continue;
      }
      seen.add(key);
      toIngest.push({
        activityId: r.activityId,
        learnerId: r.learnerId,
        completedAt: r.completedAt,
        kind: r.kind,
        idempotencyKey: key,
      });
    }
    return { toIngest, skippedDuplicates: dups, rejected: rej };
  },
);
