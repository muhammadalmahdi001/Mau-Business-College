import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    items: Array<{
      evidenceId: string;
      decision: "accept" | "return" | "reject";
      comment?: string;
    }>;
    portfolioState: string;
  },
  {
    returned: string[];
    accepted: string[];
    rejected: string[];
    portfolioNextState: "returned" | "under_review";
    learnerMessageItems: Array<{ evidenceId: string; comment: string }>;
  }
>(
  {
    code: "POE-SUB-014",
    name: "Support partial returns for correction",
    roles: ["internal_assessor", "rpl_assessor"],
    covers: ["POE-ASSR-010", "POE-SUB-013", "POE-ASSR-005"],
  },
  ({ items, portfolioState }) => {
    ensure(portfolioState === "under_review", "portfolio must be under review");
    for (const i of items)
      if (i.decision !== "accept")
        ensure((i.comment ?? "").trim().length >= 10, `comment required for ${i.evidenceId}`);
    const r = items.filter((i) => i.decision === "return");
    const j = items.filter((i) => i.decision === "reject");
    return {
      returned: r.map((i) => i.evidenceId),
      accepted: items.filter((i) => i.decision === "accept").map((i) => i.evidenceId),
      rejected: j.map((i) => i.evidenceId),
      portfolioNextState: r.length || j.length ? "returned" : "under_review",
      learnerMessageItems: [...r, ...j].map((i) => ({
        evidenceId: i.evidenceId,
        comment: i.comment as string,
      })),
    };
  },
);
