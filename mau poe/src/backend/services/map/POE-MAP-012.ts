import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export interface Req {
  criterionId: string;
  acceptableKinds: string[];
  minItems: number;
  requiresObserved?: boolean;
}
export default defineService<
  { requirements: Req[]; evidence: Evidence[]; observedKinds?: string[] },
  Array<{ criterionId: string; met: boolean; found: number; needed: number; reasons: string[] }>
>(
  { code: "POE-MAP-012", name: "Maintain evidence guides and evidence requirements", roles: "any" },
  ({
    requirements,
    evidence,
    observedKinds = ["observation", "demonstration", "supervisor_observation"],
  }) =>
    requirements.map((r) => {
      const ok = evidence.filter(
        (e) =>
          e.criterionIds.includes(r.criterionId) &&
          ["submitted", "accepted"].includes(e.status) &&
          r.acceptableKinds.includes(e.kind),
      );
      const reasons: string[] = [];
      if (ok.length < r.minItems)
        reasons.push(
          `needs ${r.minItems} item(s) of kind ${r.acceptableKinds.join("/")}, found ${ok.length}`,
        );
      if (r.requiresObserved && !ok.some((e) => observedKinds.includes(e.kind)))
        reasons.push("requires an observed or demonstrated item");
      return {
        criterionId: r.criterionId,
        met: !reasons.length,
        found: ok.length,
        needed: r.minItems,
        reasons,
      };
    }),
);
