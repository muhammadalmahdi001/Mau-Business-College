import { createHash } from "node:crypto";
import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";
import { canAccessPortfolio, loadFolio, makeRef, parseRef, portfolioOrThrow } from "./folio-core";
/** Stable evidence references. `resolve` takes a reference quoted by a person ("P-0001/F007-3FA2") and returns the evidence it names — or says precisely why it cannot: malformed, wrong check characters (typo), portfolio unknown, number never assigned, evidence since disposed (tombstone still resolves). `lookup` gives the reference for an evidence id. References never change when evidence is re-ordered or re-displayed. */
export default defineService<
  { ref?: string; evidenceId?: string },
  {
    found: boolean;
    ref?: string;
    evidenceId?: string;
    folioNo?: number;
    title?: string;
    status?: string;
    reason?: "malformed" | "bad_check" | "unknown_portfolio" | "unassigned" | "not_found";
    hint?: string;
  }
>({ code: "POE-FOL-008", name: "Support stable evidence references", roles: "any" }, (i, ctx) => {
  const rt = needRt(ctx);
  if (i.ref) {
    const r = parseRef(i.ref);
    if (!r)
      return { found: false, reason: "malformed", hint: "A reference looks like P-0001/F007-3FA2" };
    const p = rt.store.get<{ id: string; learnerId: string }>(C.portfolio, r.portfolioId);
    if (!p) return { found: false, reason: "unknown_portfolio" };
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((x) => x === "student"))
      return { found: false, reason: "not_found" };
    const f = loadFolio(ctx, r.portfolioId);
    const e = f.entries.find((x) => x.folioNo === r.folioNo);
    if (!e)
      return { found: false, reason: "unassigned", hint: `Folio numbers run 1 to ${f.nextNo - 1}` };
    if (e.ref.slice(-4) !== r.check)
      return { found: false, reason: "bad_check", hint: `Did you mean ${e.ref}?` };
    const ev = rt.store.get<EvidenceDoc>(C.evidence, e.evidenceId);
    return {
      found: true,
      ref: e.ref,
      evidenceId: e.evidenceId,
      folioNo: e.folioNo,
      title: ev?.title,
      status: ev?.status as string,
    };
  }
  if (i.evidenceId) {
    const ev = rt.store.get<EvidenceDoc>(C.evidence, i.evidenceId);
    if (!ev) return { found: false, reason: "not_found" };
    const p = portfolioOrThrow(ctx, ev.portfolioId);
    if (!canAccessPortfolio(ctx, p)) return { found: false, reason: "not_found" };
    const e = loadFolio(ctx, p.id).entries.find((x) => x.evidenceId === ev.id);
    return e
      ? {
          found: true,
          ref: e.ref,
          evidenceId: ev.id,
          folioNo: e.folioNo,
          title: ev.title,
          status: ev.status as string,
        }
      : {
          found: false,
          reason: "unassigned",
          hint: "this item has no folio number yet (POE-FOL-007)",
        };
  }
  return { found: false, reason: "malformed", hint: "give ref or evidenceId" };
});
