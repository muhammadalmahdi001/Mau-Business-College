import { defineService } from "../../core/service";
import { TRANSITIONS } from "../../core/lifecycle";
import type { PortfolioState } from "../../core/types";
/** Lists the lifecycle transitions available to the calling actor from a given state (drives UI buttons from server truth). */
export default defineService<
  { state: PortfolioState },
  Array<{ to: PortfolioState; requiresReason: boolean }>
>(
  {
    code: "POE-CORE-011",
    name: "Support draft, active, submitted, under-review, returned, verified, archived and withdrawn states",
    roles: "any",
  },
  ({ state }, ctx) =>
    TRANSITIONS.filter(
      (t) => t.from === state && t.roles.some((r) => ctx.actor.roles.includes(r)),
    ).map((t) => ({ to: t.to, requiresReason: !!t.requiresReason })),
);
