import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { verifyChain, type ChainLink } from "../../core/chain";
import { C } from "../../runtime/collections";
import type { DecisionDoc } from "../../runtime/domain";
/** Guard against silent edits to approved decisions: an admin-side change request is refused for any decision with status 'final'; the only route is a visible correction (new revision linked by `supersedes`) with a reason, which keeps the original. `inspect` reports the decision's chain and whether it has been tampered with. */
type In =
  | { op: "inspect"; decisionId: string }
  | {
      op: "attempt_change";
      decisionId: string;
      patch: Partial<Pick<DecisionDoc, "outcome" | "rationale" | "decidedBy" | "decidedAt">>;
    };
export default defineService<In, any>(
  {
    code: "POE-ADM-025",
    name: "Prevent administrators from silently altering approved historical assessment decisions",
    roles: ["institution_admin", "system_admin", "qa_officer", "registrar"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const d = rt.store.get<DecisionDoc>(C.decision, i.decisionId);
    if (!d) throw notFound("decision not found");
    const chain: DecisionDoc[] = [d];
    let cur = d;
    const seen = new Set([d.id]);
    while (cur.supersedes) {
      const p = rt.store.get<DecisionDoc>(C.decision, cur.supersedes);
      if (!p || seen.has(p.id)) break;
      chain.push(p);
      seen.add(p.id);
      cur = p;
    }
    if (i.op === "inspect") {
      const links: Array<ChainLink<unknown>> = rt.store
        .list<DecisionDoc>(C.decision, (x) => x.portfolioId === d.portfolioId)
        .map((x) => x.doc)
        .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt) || a.id.localeCompare(b.id))
        .map((x, k) => {
          const { hash: _h, prevHash: _p, status: _s, ...payload } = x;
          return { seq: k + 1, at: x.decidedAt, prevHash: x.prevHash, hash: x.hash, payload };
        });
      const verdict = verifyChain(links);
      const linked = verdict.valid;
      /* the whole portfolio chain is re-hashed: each decision links to the one recorded before it, not to the decision it supersedes */ return {
        decision: d,
        revisions: chain.length,
        chain: chain.map((x) => ({
          id: x.id,
          revision: x.revision,
          status: x.status,
          outcome: x.outcome,
          decidedAt: x.decidedAt,
        })),
        hashLinksIntact: linked,
        chainProblem: verdict.reason,
        editable: d.status === "recommended",
      };
    }
    if (d.status !== "recommended") {
      rt.audit({
        actor: ctx.actor.id,
        action: "decision.alteration_blocked",
        entity: "decision",
        entityId: d.id,
        data: { fields: Object.keys(i.patch) },
      });
      throw forbidden(
        "this decision is final (or has been superseded by a correction) and cannot be edited; record a correction with a reason through the decision service so the original stays visible",
      );
    }
    rt.store.put(C.decision, d.id, { ...d, ...i.patch });
    rt.audit({
      actor: ctx.actor.id,
      action: "decision.draft_changed",
      entity: "decision",
      entityId: d.id,
    });
    return { changed: true };
  },
);
