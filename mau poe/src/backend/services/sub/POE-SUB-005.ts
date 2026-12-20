import { defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";

export interface DeclarationRule {
  key: string;
  label: string;
  applies: "always" | "workplace" | "rpl" | "ai_used" | "third_party";
}
export interface SignedDeclaration {
  key: string;
  signedBy: string;
  signedAt: string;
}
export interface DeclarationContext {
  learnerId: string;
  hasWorkplaceEvidence: boolean;
  isRpl: boolean;
  aiUsed: boolean;
  hasThirdPartyEvidence: boolean;
}
export interface DeclarationOutput {
  required: string[];
  missing: string[];
  signedByWrongPerson: string[];
  signedBeforePortfolioLastEdit: string[];
  blocking: boolean;
}

export interface SignInput {
  op: "sign";
  portfolioId: string;
  ownWork: boolean;
  statement?: string;
}
type Check = {
  op?: "check";
  rules: DeclarationRule[];
  signed: SignedDeclaration[];
  context: DeclarationContext;
  lastEditAt: string;
};
export const OWN_WORK_TEXT =
  "I declare that the evidence in this portfolio is my own work, or that I have said clearly where it is not.";

/**
 * Works out which declarations this portfolio needs from its context and reports those missing, signed by someone else, or signed
 * before the last edit. The `sign` operation is how the learner makes the own-work declaration that the readiness check
 * (POE-AUTO-010) looks for: only the portfolio's learner can sign it, only while the portfolio is open to the learner, and signing
 * clears the cached readiness so the next check sees it.
 */
export default defineService<
  Check | SignInput,
  DeclarationOutput | { signed: true; signedBy: string; signedAt: string }
>(
  {
    code: "POE-SUB-005",
    name: "Identify required declarations that are missing",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  (input, ctx) => {
    if ((input as SignInput).op === "sign") {
      const i = input as SignInput;
      const rt = needRt(ctx);
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound(`portfolio ${i.portfolioId} not found`);
      if (ctx.actor.id !== p.learnerId)
        throw forbidden("only the learner can sign their own-work declaration");
      ensure(
        i.ownWork === true,
        "the declaration is only recorded when you confirm it is your own work",
      );
      ensure(
        ["draft", "active", "returned"].includes(p.state),
        `portfolio is ${p.state}; the declaration can be signed while it is open to the learner`,
      );
      const at = ctx.now().toISOString();
      rt.store.put("poe.declaration", p.id, {
        ownWork: true,
        text: OWN_WORK_TEXT,
        statement: i.statement?.trim().slice(0, 500),
        signedBy: ctx.actor.id,
        signedAt: at,
      });
      rt.store.delete("poe.readiness", p.id);
      rt.audit({
        actor: ctx.actor.id,
        action: "declaration.signed",
        entity: "portfolio",
        entityId: p.id,
        data: { kind: "own_work" },
      });
      return { signed: true, signedBy: ctx.actor.id, signedAt: at };
    }
    const { rules, signed, context, lastEditAt } = input as Check;
    const applies = (r: DeclarationRule) =>
      r.applies === "always" ||
      (r.applies === "workplace" && context.hasWorkplaceEvidence) ||
      (r.applies === "rpl" && context.isRpl) ||
      (r.applies === "ai_used" && context.aiUsed) ||
      (r.applies === "third_party" && context.hasThirdPartyEvidence);
    const required = rules.filter(applies);
    const by = new Map(signed.map((s) => [s.key, s]));
    const missing = required.filter((r) => !by.has(r.key)).map((r) => r.key);
    const wrong = required
      .filter((r) => by.has(r.key) && by.get(r.key)!.signedBy !== context.learnerId)
      .map((r) => r.key);
    const stale = required
      .filter(
        (r) =>
          by.has(r.key) &&
          by.get(r.key)!.signedBy === context.learnerId &&
          Date.parse(by.get(r.key)!.signedAt) < Date.parse(lastEditAt),
      )
      .map((r) => r.key);
    return {
      required: required.map((r) => r.key),
      missing,
      signedByWrongPerson: wrong,
      signedBeforePortfolioLastEdit: stale,
      blocking: missing.length + wrong.length + stale.length > 0,
    };
  },
);
