import { defineService, ensure, forbidden, conflict } from "../../core/service";
import { TRANSITIONS } from "../../core/lifecycle";
import type { PortfolioState } from "../../core/types";
export interface In {
  portfolio: { id: string; state: PortfolioState; learnerId: string; assessorId?: string };
  to: PortfolioState;
  reason?: string;
}
/** Enforces valid transitions, role guards, mandatory reasons, learner ownership and verifier independence. */
export default defineService<
  In,
  { from: PortfolioState; to: PortfolioState; at: string; by: string; reason?: string }
>(
  {
    code: "POE-CORE-012",
    name: "Enforce valid state transitions",
    roles: "any",
    covers: ["POE-CORE-010"],
  },
  ({ portfolio: p, to, reason }, ctx) => {
    const t = TRANSITIONS.find((x) => x.from === p.state && x.to === to);
    if (!t) throw conflict(`transition ${p.state} -> ${to} is not defined`);
    if (!t.roles.some((r) => ctx.actor.roles.includes(r)))
      throw forbidden("actor role cannot perform this transition");
    if (
      t.roles.length &&
      t.roles[0] === "student" &&
      ctx.actor.roles.includes("student") &&
      !ctx.actor.roles.some((r) => r !== "student" && t.roles.includes(r))
    )
      ensure(ctx.actor.id === p.learnerId, "learner may only transition their own portfolio");
    if (
      p.state === "under_review" &&
      to === "returned" &&
      p.assessorId &&
      ctx.actor.id !== p.assessorId &&
      !ctx.actor.roles.some((r) => ["programme_coordinator", "system_admin"].includes(r))
    )
      throw forbidden(
        "only the assessor assigned to this portfolio (or a coordinator) may return it",
      );
    if (to === "verified")
      ensure(ctx.actor.id !== p.assessorId, "verifier must be independent of the assessor");
    if (t.requiresReason)
      ensure(
        !!reason && reason.trim().length >= 5,
        "a reason of at least 5 characters is required",
      );
    return { from: p.state, to, at: ctx.now().toISOString(), by: ctx.actor.id, reason };
  },
);
