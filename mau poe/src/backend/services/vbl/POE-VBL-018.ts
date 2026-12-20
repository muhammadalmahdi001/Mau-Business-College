import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";
export default defineService<
  {
    bundle: {
      learnerId: string;
      items: Array<{
        activityId: string;
        payloadSha256: string;
        completedAt: string;
        kind: string;
      }>;
      exportedAt: string;
      exportedBy: string;
      bundleSha256?: string;
    };
    approvedKinds: string[];
    alreadyIngested: string[];
  },
  {
    acceptable: Array<{ activityId: string; idempotencyKey: string }>;
    rejected: Array<{ activityId: string; reason: string }>;
    bundleHashOk: boolean | null;
  }
>(
  {
    code: "POE-VBL-018",
    name: "Support approved evidence exports from the VBL",
    roles: ["system_admin", "programme_coordinator"],
  },
  ({ bundle, approvedKinds, alreadyIngested }) => {
    const rej: Array<{ activityId: string; reason: string }> = [];
    const ok: Array<{ activityId: string; idempotencyKey: string }> = [];
    const seen = new Set(alreadyIngested);
    for (const i of bundle.items) {
      const key = `vbl:${i.activityId}:${bundle.learnerId}`;
      if (!approvedKinds.includes(i.kind))
        rej.push({ activityId: i.activityId, reason: "kind not approved" });
      else if (i.completedAt > bundle.exportedAt)
        rej.push({ activityId: i.activityId, reason: "completed after the export time" });
      else if (seen.has(key)) rej.push({ activityId: i.activityId, reason: "already ingested" });
      else {
        seen.add(key);
        ok.push({ activityId: i.activityId, idempotencyKey: key });
      }
    }
    const body = JSON.stringify(bundle.items.map((i) => [i.activityId, i.payloadSha256]));
    return {
      acceptable: ok,
      rejected: rej,
      bundleHashOk: bundle.bundleSha256 ? sha256Hex(body) === bundle.bundleSha256 : null,
    };
  },
);
