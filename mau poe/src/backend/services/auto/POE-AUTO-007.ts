import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import { DAY_MS, type EvidenceDoc, type PortfolioDoc } from "../../runtime/domain";
import core010 from "../core/POE-CORE-010";

export type LifecycleAction = {
  portfolioId: string;
  action: "activate" | "learner_responded" | "dormant";
  detail: string;
};

/** Pure rule table: what should happen to this portfolio given its evidence and activity? Exported for the explainer panel. */
export function evaluateLifecycle(
  p: Pick<PortfolioDoc, "id" | "state" | "lastActivityAt" | "stateHistory">,
  ev: Array<Pick<EvidenceDoc, "status" | "submittedAt" | "collectedAt">>,
  nowMs: number,
  dormantAfterDays = 180,
): LifecycleAction | null {
  const counted = ev.filter((e) => ["staged", "submitted", "accepted"].includes(e.status));
  if (p.state === "draft" && counted.length)
    return {
      portfolioId: p.id,
      action: "activate",
      detail: `${counted.length} evidence item(s) added`,
    };
  if (p.state === "returned") {
    const returnedAt = [...(p.stateHistory ?? [])].reverse().find((h) => h.to === "returned")?.at;
    if (returnedAt && ev.some((e) => (e.submittedAt ?? e.collectedAt) > returnedAt))
      return {
        portfolioId: p.id,
        action: "learner_responded",
        detail: "new evidence after the portfolio was returned",
      };
  }
  if (
    p.state === "active" &&
    p.lastActivityAt &&
    nowMs - Date.parse(p.lastActivityAt) > dormantAfterDays * DAY_MS
  )
    return {
      portfolioId: p.id,
      action: "dormant",
      detail: `no activity for over ${dormantAfterDays} days`,
    };
  return null;
}

/** Moves portfolios along their lifecycle when the facts say so, without a person clicking: draft->active on first evidence; flags learners who respond to a return and portfolios gone dormant. */
export default defineService<
  { portfolioId?: string; dormantAfterDays?: number },
  { examined: number; actions: LifecycleAction[]; transitioned: string[] }
>(
  {
    code: "POE-AUTO-007",
    name: "Advance portfolio lifecycle automatically from the facts",
    roles: ["system_admin", "institution_admin", "programme_coordinator"],
  },
  async ({ portfolioId, dormantAfterDays }, ctx) => {
    const rt = needRt(ctx);
    const actions: LifecycleAction[] = [];
    const transitioned: string[] = [];
    let examined = 0;
    const portfolios = portfolioId
      ? rt.store.list<PortfolioDoc>(C.portfolio, (_, id) => id === portfolioId)
      : rt.store.list<PortfolioDoc>(C.portfolio);
    for (const { doc: p } of portfolios) {
      examined++;
      const ev = rt.store
        .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === p.id)
        .map((e) => e.doc);
      const a = evaluateLifecycle(p, ev, ctx.now().getTime(), dormantAfterDays);
      if (!a) continue;
      actions.push(a);
      if (a.action === "activate") {
        await core010.execute(
          { portfolioId: p.id, to: "active", reason: "first evidence added" },
          ctx,
        );
        transitioned.push(p.id);
      } else if (a.action === "learner_responded")
        rt.bus.publish("portfolio.learner_responded", {
          portfolioId: p.id,
          learnerId: p.learnerId,
          assessorId: p.assessorId,
        });
      else if (
        a.action === "dormant" &&
        !rt.store.version("auto.dormant", `${p.id}:${(p.lastActivityAt ?? "").slice(0, 10)}`)
      ) {
        rt.store.put("auto.dormant", `${p.id}:${(p.lastActivityAt ?? "").slice(0, 10)}`, {
          at: ctx.now().toISOString(),
        });
        rt.bus.publish("portfolio.dormant", { portfolioId: p.id, learnerId: p.learnerId });
      }
    }
    return { examined, actions, transitioned };
  },
);
