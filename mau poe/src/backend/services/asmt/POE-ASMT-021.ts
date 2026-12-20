import { defineService, forbidden } from "../../core/service";
const PRINCIPLES = ["validity", "reliability", "fairness", "flexibility"] as const;
export default defineService<
  {
    toolId: string;
    toolVersion: number;
    authorId: string;
    ratings: Record<
      (typeof PRINCIPLES)[number],
      { rating: "met" | "partly" | "not_met"; comment: string }
    >;
  },
  {
    record: {
      toolId: string;
      toolVersion: number;
      validatedBy: string;
      at: string;
      outcome: "validated" | "validated_with_actions" | "not_validated";
      actions: string[];
    };
  }
>(
  {
    code: "POE-ASMT-021",
    name: "Support tool validation records",
    roles: ["internal_verifier", "qa_officer"],
  },
  ({ toolId, toolVersion, authorId, ratings }, ctx) => {
    if (ctx.actor.id === authorId) throw forbidden("the author cannot validate their own tool");
    const actions: string[] = [];
    for (const k of PRINCIPLES) {
      const r = ratings[k];
      if (!r) throw forbidden(`rating for ${k} is missing`);
      if (r.rating !== "met") {
        if (r.comment.trim().length < 15)
          throw forbidden(`${k}: explain what must change (15+ characters)`);
        actions.push(`${k}: ${r.comment.trim()}`);
      }
    }
    const notMet = PRINCIPLES.filter((k) => ratings[k].rating === "not_met").length;
    return {
      record: {
        toolId,
        toolVersion,
        validatedBy: ctx.actor.id,
        at: ctx.now().toISOString(),
        outcome: notMet ? "not_validated" : actions.length ? "validated_with_actions" : "validated",
        actions,
      },
    };
  },
);
