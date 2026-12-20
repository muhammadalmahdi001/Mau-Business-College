import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    action: string;
    learnerId: string;
    assessorId?: string;
    verifierId?: string;
    priorDecisionBy?: string;
  },
  { permitted: true }
>(
  {
    code: "POE-ASSR-024",
    name: "Prevent unauthorised self-approval",
    roles: "any",
    covers: ["POE-VER-025"],
  },
  (i, ctx) => {
    if (ctx.actor.id === i.learnerId)
      throw forbidden("a learner cannot approve their own portfolio");
    if (
      i.action.startsWith("verify") &&
      (ctx.actor.id === i.assessorId || ctx.actor.id === i.priorDecisionBy)
    )
      throw forbidden(
        "verification must be by someone other than the assessor who made the decision",
      );
    return { permitted: true };
  },
);
