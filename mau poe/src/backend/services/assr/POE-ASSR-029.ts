import { defineService, ensure, forbidden, conflict } from "../../core/service";
export default defineService<
  {
    feedback: { id: string; learnerId: string; issuedAt: string; acknowledgedAt?: string };
    response?: { agree: boolean; comment?: string };
  },
  {
    feedback: {
      id: string;
      acknowledgedAt: string;
      response?: { agree: boolean; comment?: string };
    };
    appealAdvised: boolean;
  }
>(
  {
    code: "POE-ASSR-029",
    name: "Support feedback acknowledgement by learners",
    roles: ["student"],
  },
  ({ feedback, response }, ctx) => {
    if (ctx.actor.id !== feedback.learnerId)
      throw forbidden("only the learner can acknowledge their feedback");
    if (feedback.acknowledgedAt) throw conflict("feedback already acknowledged");
    if (response && !response.agree)
      ensure((response.comment ?? "").trim().length >= 10, "explain why you disagree");
    return {
      feedback: { id: feedback.id, acknowledgedAt: ctx.now().toISOString(), response },
      appealAdvised: !!response && !response.agree,
    };
  },
);
