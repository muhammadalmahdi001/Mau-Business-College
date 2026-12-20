import { defineService, ensure, forbidden } from "../../core/service";

export interface SubmitInput {
  portfolio: { id: string; learnerId: string; state: string; versionNo: number };
  declarationAccepted: boolean;
  clientTimeIso?: string;
  maxClientSkewMin?: number;
}
export interface SubmitOutput {
  record: {
    portfolioId: string;
    versionNo: number;
    submittedBy: string;
    submittedAt: string;
    nextState: "submitted";
  };
  clientClockSkewMin: number | null;
  warnings: string[];
}

/** Records who submitted and when, using server time; only the owning learner can submit, and a skewed client clock is noted rather than trusted. */
export default defineService<SubmitInput, SubmitOutput>(
  { code: "POE-SUB-009", name: "Record the submitting learner and timestamp", roles: ["student"] },
  ({ portfolio, declarationAccepted, clientTimeIso, maxClientSkewMin = 5 }, ctx) => {
    if (ctx.actor.id !== portfolio.learnerId)
      throw forbidden("only the portfolio owner can submit it");
    ensure(
      portfolio.state === "active",
      `a portfolio in state '${portfolio.state}' cannot be submitted`,
    );
    ensure(declarationAccepted, "the learner must accept the submission declaration");
    const warnings: string[] = [];
    let skew: number | null = null;
    if (clientTimeIso) {
      skew = Math.round((Date.parse(clientTimeIso) - ctx.now().getTime()) / 60000);
      if (isNaN(skew)) {
        skew = null;
        warnings.push("client time was not a valid date and was ignored");
      } else if (Math.abs(skew) > maxClientSkewMin)
        warnings.push(
          `device clock differs from the server by ${skew} minutes; server time is recorded`,
        );
    }
    return {
      record: {
        portfolioId: portfolio.id,
        versionNo: portfolio.versionNo + 1,
        submittedBy: ctx.actor.id,
        submittedAt: ctx.now().toISOString(),
        nextState: "submitted",
      },
      clientClockSkewMin: skew,
      warnings,
    };
  },
);
