import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    rows: Array<{ outcome: string; status: "recommended" | "final" | "corrected" | "provisional" }>;
    reportKind: "official" | "internal_working";
  },
  {
    rows: Array<{ outcome: string; status: string; displayOutcome: string; watermark?: string }>;
    banner: string;
  }
>(
  {
    code: "POE-REP-030",
    name: "Prevent unapproved reports from presenting provisional outcomes as official results",
    roles: "any",
    covers: ["POE-TST-025"],
  },
  ({ rows, reportKind }) => {
    const prov = rows.filter((r) => r.status === "recommended" || r.status === "provisional");
    if (reportKind === "official" && prov.length)
      throw forbidden(`${prov.length} provisional outcome(s) cannot appear in an official report`);
    return {
      rows: rows.map((r) => ({
        ...r,
        displayOutcome:
          r.status === "recommended" || r.status === "provisional"
            ? `${r.outcome} (PROVISIONAL)`
            : r.outcome,
        watermark:
          r.status === "recommended" || r.status === "provisional"
            ? "NOT AN OFFICIAL RESULT"
            : undefined,
      })),
      banner:
        reportKind === "official"
          ? "Official results"
          : "Internal working report - not for issue as results",
    };
  },
);
