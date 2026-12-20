import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import sec024 from "../sec/POE-SEC-024";

export interface Proposal {
  id: string;
  portfolioId: string;
  closedAt: string;
  retainUntil: string;
  status: "proposed";
}
/**
 * Finds closed portfolios whose retention period has ended and PROPOSES disposal. It never deletes: disposal needs the approval
 * workflow (POE-STO-016). A legal hold, an open appeal, or an unclosed corrective action involving the learner blocks a proposal.
 */
export default defineService<
  { retentionYears: number; asOf?: string },
  {
    examined: number;
    proposed: Proposal[];
    blocked: Array<{ portfolioId: string; reason: string }>;
    retained: number;
  }
>(
  {
    code: "POE-AUTO-008",
    name: "Sweep for records past retention and propose disposal",
    roles: ["system_admin", "registrar", "institution_admin", "qa_officer"],
  },
  ({ retentionYears, asOf }, ctx) => {
    const rt = needRt(ctx);
    ensure(
      Number.isInteger(retentionYears) && retentionYears >= 1 && retentionYears <= 100,
      "retentionYears must be a whole number 1..100",
    );
    const now = asOf ?? ctx.now().toISOString();
    const proposed: Proposal[] = [];
    const blocked: Array<{ portfolioId: string; reason: string }> = [];
    let retained = 0,
      examined = 0;
    const holds = new Map(
      rt.store
        .list<{
          scope: "portfolio" | "learner";
          targetId: string;
          id: string;
          placedBy: string;
          reason: string;
        }>(C.legalHold)
        .map((h) => [`${h.doc.scope}:${h.doc.targetId}`, h.doc]),
    );
    const openAppeals = new Set(
      rt.store
        .list<{ portfolioId: string; status: string }>(C.appeal, (a) => a.status !== "closed")
        .map((a) => a.doc.portfolioId),
    );
    for (const { doc: p } of rt.store.list<PortfolioDoc>(C.portfolio, (x) =>
      ["archived", "withdrawn"].includes(x.state),
    )) {
      examined++;
      const closedAt = [...(p.stateHistory ?? [])]
        .reverse()
        .find((h) => ["archived", "withdrawn"].includes(h.to))?.at;
      if (!closedAt) {
        blocked.push({ portfolioId: p.id, reason: "no closure date in history" });
        continue;
      }
      const hold = holds.get(`portfolio:${p.id}`) ?? holds.get(`learner:${p.learnerId}`);
      const r = sec024.execute(
        {
          record: {
            id: p.id,
            closedAt,
            retentionYears,
            legalHold: hold ? { id: hold.id, placedBy: hold.placedBy, reason: hold.reason } : null,
          },
          asOf: now,
        },
        ctx,
      );
      if (r.action === "blocked_by_legal_hold") {
        blocked.push({ portfolioId: p.id, reason: r.reason });
        continue;
      }
      if (r.action !== "eligible_for_disposal") {
        retained++;
        continue;
      }
      if (openAppeals.has(p.id)) {
        blocked.push({ portfolioId: p.id, reason: "open appeal" });
        continue;
      }
      const id = `D-${p.id}`;
      if (rt.store.version(C.disposal, id)) continue; // already proposed
      const prop: Proposal = {
        id,
        portfolioId: p.id,
        closedAt,
        retainUntil: r.retainUntil,
        status: "proposed",
      };
      rt.store.put(C.disposal, id, { ...prop, proposedAt: ctx.now().toISOString(), approvals: [] });
      proposed.push(prop);
    }
    if (proposed.length) rt.bus.publish("retention.disposal_proposed", { count: proposed.length });
    return { examined, proposed, blocked, retained };
  },
);
