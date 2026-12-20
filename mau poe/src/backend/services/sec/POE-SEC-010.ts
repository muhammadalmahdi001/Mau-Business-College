import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import sec009 from "./POE-SEC-009";
import { grantsFor } from "./POE-SEC-012";
/** Server-side authorisation gate for sensitive operations. It ignores anything the client claims about itself: it loads the portfolio, derives the caller's real grants from stored data (assignment, trainer link, sample, external grant) and applies SEC-009. Every denial is audited (rate-limited per actor to keep the log useful). */
export default defineService<
  { portfolioId: string; action: "view" | "download" | "edit" | "review" | "verify" | "export" },
  { allowed: true; basis: string }
>(
  {
    code: "POE-SEC-010",
    name: "Enforce server-side authorization for every sensitive operation",
    roles: "any",
    covers: [],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const now = ctx.now().toISOString();
    const coordinated = ctx.actor.roles.includes("programme_coordinator")
      ? rt.store
          .list<{ programmeIds: string[] }>("staff.scope", (s: any) => s.id === ctx.actor.id)
          .flatMap((s) => s.doc.programmeIds)
      : [];
    try {
      const r = sec009.execute(
        {
          portfolio: { id: p.id, learnerId: p.learnerId, programmeId: p.programmeId },
          action: i.action,
          grants: grantsFor(rt, p, ctx.actor.id, now),
          programmeCoordinatorOf: coordinated,
        },
        ctx,
      ) as { allowed: true; basis: string };
      return r;
    } catch (e) {
      const k = `${ctx.actor.id}:${now.slice(0, 13)}`;
      const n = (rt.store.get<{ n: number }>("sec.denials", k)?.n ?? 0) + 1;
      rt.store.put("sec.denials", k, { n });
      if (n <= 5)
        rt.audit({
          actor: ctx.actor.id,
          action: "authz.denied",
          entity: "portfolio",
          entityId: p.id,
          data: { action: i.action },
        });
      throw e instanceof Error ? e : forbidden("access denied");
    }
  },
);
