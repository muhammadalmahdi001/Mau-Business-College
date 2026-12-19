// A42 SKL010 — business-planning practice. The learner writes the required plan sections (each marked on development) and the financials, where break-even units and unit margin are recomputed from their own costs and price and compared with what they claim.
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import { breakEvenUnits } from "./a42-skl-rules.js";
import { fail, type Actor } from "./a42-kit.js";
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "business_plan", i);
export const open = forLearner;
export const answer = (
  actor: Actor,
  id: string,
  a: { sections: Record<string, string>; financials?: Record<string, number> },
  startedAt?: Date,
) => submit(actor, id, a, startedAt, "business_plan");
export const browse = (actor: Actor) => list(actor, { kind: "business_plan" });
export function breakEven(fixedCosts: number, price: number, variableCost: number) {
  if (![fixedCosts, price, variableCost].every((n) => Number.isFinite(n) && n >= 0))
    return fail(400, "Use numbers of zero or more.");
  const u = breakEvenUnits(fixedCosts, price, variableCost);
  return u == null
    ? { units: null, message: "Price must be higher than the variable cost per unit." }
    : {
        units: u,
        revenueAtBreakEven: u * price,
        marginPct: Math.round(((price - variableCost) / price) * 1000) / 10,
      };
}
