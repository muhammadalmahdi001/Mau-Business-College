import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    fromAssessorId: string;
    toAssessorId: string;
    portfolioIds: string[];
    openDecisions: Array<{ portfolioId: string; status: string }>;
    reason: string;
  },
  { handover: { portfolioIds: string[]; carriedOpenDecisions: number; notes: string[] } }
>(
  {
    code: "POE-ASSR-023",
    name: "Support assessor handover",
    roles: ["programme_coordinator", "centre_manager", "qa_officer"],
  },
  (i) => {
    ensure(i.fromAssessorId !== i.toAssessorId, "source and target assessor must differ");
    ensure(i.reason.trim().length >= 10, "reason required");
    const open = i.openDecisions.filter(
      (d) => i.portfolioIds.includes(d.portfolioId) && d.status === "recommended",
    );
    return {
      handover: {
        portfolioIds: i.portfolioIds,
        carriedOpenDecisions: open.length,
        notes: open.length
          ? [
              "recommendations by the previous assessor remain recorded and must be re-confirmed by the new assessor",
            ]
          : [],
      },
    };
  },
);
