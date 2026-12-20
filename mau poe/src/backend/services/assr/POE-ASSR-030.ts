import { defineService, ensure, forbidden } from "../../core/service";
import type { Decision } from "../../core/types";
/** Assessor output is a RECOMMENDATION; promotion to a final decision needs an authorised, different person where policy requires it. */
export default defineService<
  {
    decision: Decision;
    promote: boolean;
    requireIndependentApproval: boolean;
    authorisedFinalRoles?: string[];
  },
  Decision
>(
  {
    code: "POE-ASSR-030",
    name: "Separate assessor recommendations from final authorised decisions",
    roles: ["internal_assessor", "internal_verifier", "programme_coordinator", "rpl_assessor"],
    covers: ["POE-DEC-014", "POE-VER-029"],
  },
  (
    {
      decision,
      promote,
      requireIndependentApproval,
      authorisedFinalRoles = ["internal_verifier", "programme_coordinator"],
    },
    ctx,
  ) => {
    if (!promote) return { ...decision, status: "recommended" };
    ensure(decision.status === "recommended", "only recommendations can be promoted");
    if (requireIndependentApproval) {
      if (ctx.actor.id === decision.decidedBy)
        throw forbidden("final authorisation must be by a different person");
      if (!ctx.actor.roles.some((r) => authorisedFinalRoles.includes(r)))
        throw forbidden("actor is not authorised to finalise decisions");
    }
    return {
      ...decision,
      status: "final",
      decidedBy: decision.decidedBy,
      decidedAt: ctx.now().toISOString(),
    };
  },
);
