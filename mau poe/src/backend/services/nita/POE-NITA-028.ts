import { defineService, conflict, forbidden } from "../../core/service";
export interface RV {
  status: "submitted" | "verified" | "reconciled" | "returned";
  examinerId: string;
  verifierId?: string;
  reconcilerId?: string;
  log: Array<{ at: string; by: string; to: string }>;
}
const NEXT: Record<string, string[]> = {
  submitted: ["verified", "returned"],
  verified: ["reconciled", "returned"],
  returned: ["submitted"],
  reconciled: [],
};
export default defineService<{ result: RV; to: RV["status"] }, RV>(
  {
    code: "POE-NITA-028",
    name: "Support result verification workflow",
    roles: ["internal_verifier", "qa_officer", "registrar", "internal_assessor"],
  },
  ({ result: r, to }, ctx) => {
    if (!NEXT[r.status].includes(to)) throw conflict(`cannot move ${r.status} -> ${to}`);
    if (to === "verified" && ctx.actor.id === r.examinerId)
      throw forbidden("verifier must differ from the examiner");
    if (to === "reconciled" && [r.examinerId, r.verifierId].includes(ctx.actor.id))
      throw forbidden("reconciler must differ from examiner and verifier");
    return {
      ...r,
      status: to,
      verifierId: to === "verified" ? ctx.actor.id : r.verifierId,
      reconcilerId: to === "reconciled" ? ctx.actor.id : r.reconcilerId,
      log: [...r.log, { at: ctx.now().toISOString(), by: ctx.actor.id, to }],
    };
  },
);
