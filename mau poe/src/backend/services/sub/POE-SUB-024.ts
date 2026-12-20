import { defineService, forbidden } from "../../core/service";
import { TRANSITIONS } from "../../core/lifecycle";
/** Server-side gate used by every state-changing endpoint (also exercised by POE-TST-016). */
export default defineService<{ from: string; to: string; ownerId?: string }, { permitted: true }>(
  {
    code: "POE-SUB-024",
    name: "Prevent submission-state changes by unauthorised users",
    roles: "any",
  },
  ({ from, to, ownerId }, ctx) => {
    const t = TRANSITIONS.find((x) => x.from === from && x.to === to);
    if (!t) throw forbidden("undefined transition");
    if (!t.roles.some((r) => ctx.actor.roles.includes(r)))
      throw forbidden("role not permitted for this transition");
    if (t.roles.length === 1 && t.roles[0] === "student" && ctx.actor.id !== ownerId)
      throw forbidden("not the portfolio owner");
    return { permitted: true };
  },
);
