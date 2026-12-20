import { defineService } from "../../core/service";
export interface Grant {
  actorId: string;
  role: string;
  scope: string;
  from?: string;
  to?: string;
  revokedAt?: string;
}
/** Resolves who currently has access to a portfolio (owner + time-boxed, un-revoked grants) and which grants are stale. */
export default defineService<
  { learnerId: string; grants: Grant[]; asOf?: string },
  {
    effective: Array<{ actorId: string; role: string; scope: string }>;
    expired: string[];
    revoked: string[];
    notYetActive: string[];
  }
>(
  {
    code: "POE-CORE-014",
    name: "Maintain learner ownership and authorised institutional access",
    roles: ["programme_coordinator", "registrar", "institution_admin", "qa_officer", "auditor"],
  },
  ({ learnerId, grants, asOf }, ctx) => {
    const now = asOf ?? ctx.now().toISOString();
    const eff: Array<{ actorId: string; role: string; scope: string }> = [
      { actorId: learnerId, role: "owner", scope: "full" },
    ];
    const expired: string[] = [];
    const revoked: string[] = [];
    const notYet: string[] = [];
    for (const g of grants) {
      if (g.revokedAt && g.revokedAt <= now) revoked.push(g.actorId);
      else if (g.to && g.to < now) expired.push(g.actorId);
      else if (g.from && g.from > now) notYet.push(g.actorId);
      else eff.push({ actorId: g.actorId, role: g.role, scope: g.scope });
    }
    return { effective: eff, expired, revoked, notYetActive: notYet };
  },
);
