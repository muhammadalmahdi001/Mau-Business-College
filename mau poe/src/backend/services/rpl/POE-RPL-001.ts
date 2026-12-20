import { defineService, conflict, ensure, forbidden } from "../../core/service";
export interface Rpl {
  status:
    | "declared"
    | "evidence_gathering"
    | "evidence_review"
    | "assessment"
    | "recommendation"
    | "decided"
    | "closed";
  learnerId: string;
  assessorId?: string;
  log: Array<{ at: string; by: string; to: string }>;
}
const NEXT: Record<string, string[]> = {
  declared: ["evidence_gathering"],
  evidence_gathering: ["evidence_review"],
  evidence_review: ["assessment", "evidence_gathering"],
  assessment: ["recommendation", "evidence_gathering"],
  recommendation: ["decided"],
  decided: ["closed"],
  closed: [],
};
export default defineService<{ rpl: Rpl; to: Rpl["status"]; eligibilityPassed?: boolean }, Rpl>(
  {
    code: "POE-RPL-001",
    name: "Support a configurable RPL portfolio workflow",
    roles: ["rpl_assessor", "programme_coordinator", "student"],
  },
  ({ rpl, to, eligibilityPassed }, ctx) => {
    if (!NEXT[rpl.status].includes(to)) throw conflict(`cannot move ${rpl.status} -> ${to}`);
    if (rpl.status === "declared")
      ensure(!!eligibilityPassed, "eligibility must be confirmed first (POE-RPL-016)");
    if (
      ["evidence_review", "assessment", "recommendation", "decided"].includes(to) &&
      !ctx.actor.roles.some((r) => ["rpl_assessor", "programme_coordinator"].includes(r))
    )
      throw forbidden("only assessors/coordinators can move the RPL beyond evidence gathering");
    if (to === "decided" && ctx.actor.id === rpl.learnerId)
      throw forbidden("candidate cannot decide their own RPL");
    return {
      ...rpl,
      status: to,
      log: [...rpl.log, { at: ctx.now().toISOString(), by: ctx.actor.id, to }],
    };
  },
);
