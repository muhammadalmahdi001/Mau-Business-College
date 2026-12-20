import { defineService, forbidden } from "../../core/service";

export interface AppealEligibilityInput {
  learnerId: string;
  decision: {
    id: string;
    learnerId: string;
    status: string;
    outcomeNotifiedAt: string;
    adverse: boolean;
  };
  grounds: string[];
  allowedGrounds: string[];
  windowDays: number;
  priorAppealsOnDecision: number;
  informalResolutionTried: boolean;
  requireInformalFirst: boolean;
  asOf: string;
}
export interface AppealEligibilityOutput {
  eligible: boolean;
  reasons: string[];
  deadline: string;
  daysLeft: number;
}

/** Decides whether a learner may open an appeal: their own, final, adverse decision, valid grounds, inside the window, and not already appealed. */
export default defineService<AppealEligibilityInput, AppealEligibilityOutput>(
  {
    code: "POE-APPEAL-001",
    name: "Allow learners to initiate an authorised assessment appeal",
    roles: ["student"],
  },
  (i, ctx) => {
    if (ctx.actor.id !== i.learnerId || i.decision.learnerId !== i.learnerId)
      throw forbidden("learners can appeal only their own decisions");
    const reasons: string[] = [];
    if (!["final", "corrected"].includes(i.decision.status))
      reasons.push("only final decisions can be appealed");
    if (!i.decision.adverse) reasons.push("the decision was not adverse to the learner");
    if (i.grounds.length === 0) reasons.push("state at least one ground of appeal");
    i.grounds
      .filter((g) => !i.allowedGrounds.includes(g))
      .forEach((g) => reasons.push(`'${g}' is not a recognised ground of appeal`));
    const deadlineMs = Date.parse(i.decision.outcomeNotifiedAt) + i.windowDays * 86400000;
    const daysLeft = Math.ceil((deadlineMs - Date.parse(i.asOf)) / 86400000);
    if (daysLeft < 0)
      reasons.push(`the ${i.windowDays}-day appeal window closed ${-daysLeft} day(s) ago`);
    if (i.priorAppealsOnDecision > 0) reasons.push("this decision has already been appealed");
    if (i.requireInformalFirst && !i.informalResolutionTried)
      reasons.push("informal resolution with the assessor must be tried first");
    return {
      eligible: reasons.length === 0,
      reasons,
      deadline: new Date(deadlineMs).toISOString().slice(0, 10),
      daysLeft,
    };
  },
);
