import { defineService, ensure } from "../../core/service";
export interface In {
  portfolio: { id: string; unitIds: string[]; state: string };
  evidence: Array<{ id: string; unitIds: string[] }>;
  target: { programmeId: string; unitIds: string[] };
  authorisedBy: string;
  reason: string;
}
export default defineService<
  In,
  {
    newUnitIds: string[];
    carriedOver: string[];
    historicalOnly: string[];
    unitsToAdd: string[];
    unitsDropped: string[];
    auditNote: string;
  }
>(
  {
    code: "POE-CORE-016",
    name: "Support programme transfers with authorised portfolio reassignment",
    roles: ["programme_coordinator", "registrar", "institution_admin"],
  },
  (i, ctx) => {
    ensure(
      ["draft", "active", "returned"].includes(i.portfolio.state),
      "portfolio must be draft/active/returned to transfer",
    );
    ensure(i.reason.trim().length >= 10, "transfer reason required");
    ensure(i.authorisedBy && i.authorisedBy !== "", "authorising officer required");
    const tgt = new Set(i.target.unitIds);
    const carried = i.evidence.filter((e) => e.unitIds.some((u) => tgt.has(u))).map((e) => e.id);
    const hist = i.evidence.filter((e) => !carried.includes(e.id)).map((e) => e.id);
    return {
      newUnitIds: [...tgt],
      carriedOver: carried,
      historicalOnly: hist,
      unitsToAdd: i.target.unitIds.filter((u) => !i.portfolio.unitIds.includes(u)),
      unitsDropped: i.portfolio.unitIds.filter((u) => !tgt.has(u)),
      auditNote: `transfer to ${i.target.programmeId} authorised by ${i.authorisedBy}, executed by ${ctx.actor.id}`,
    };
  },
);
