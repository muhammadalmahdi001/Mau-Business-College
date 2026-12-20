import { defineService } from "../../core/service";
type D = "validity" | "sufficiency" | "authenticity" | "currency";
export default defineService<
  {
    evidenceId: string;
    judgements: Record<D, { pass: boolean; reasoning: string }>;
    overall: "accept" | "return" | "reject";
  },
  {
    record: {
      evidenceId: string;
      overall: string;
      judgements: Record<D, { pass: boolean; reasoning: string }>;
      by: string;
      at: string;
    };
    consistent: boolean;
    problems: string[];
  }
>(
  {
    code: "POE-QUAL-005",
    name: "Record the assessor's reasoning for evidence-quality decisions",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier"],
  },
  ({ evidenceId, judgements, overall }, ctx) => {
    const problems: string[] = [];
    for (const d of ["validity", "sufficiency", "authenticity", "currency"] as D[]) {
      const j = judgements[d];
      if (!j) {
        problems.push(`${d}: judgement missing`);
        continue;
      }
      if (!j.pass && j.reasoning.trim().length < 20)
        problems.push(`${d}: explain why it failed (20+ characters)`);
      if (j.pass && j.reasoning.trim().length < 5) problems.push(`${d}: brief reasoning required`);
    }
    const anyFail = Object.values(judgements).some((j) => j && !j.pass);
    if (overall === "accept" && anyFail)
      problems.push("cannot accept evidence with a failed dimension");
    if (overall !== "accept" && !anyFail)
      problems.push("a return/reject needs at least one failed dimension");
    return {
      record: { evidenceId, overall, judgements, by: ctx.actor.id, at: ctx.now().toISOString() },
      consistent: !problems.length,
      problems,
    };
  },
);
