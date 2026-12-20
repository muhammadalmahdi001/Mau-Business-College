import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export default defineService<
  { evidence: Evidence[]; criterionIds?: string[] },
  {
    simulated: number;
    realWorkplace: number;
    other: number;
    labelled: Array<{ evidenceId: string; label: "SIMULATED (VBL)" | "WORKPLACE" | "OTHER" }>;
    simulatedOnlyCriteria: string[];
  }
>(
  {
    code: "POE-VBL-015",
    name: "Distinguish simulated evidence from real workplace evidence",
    roles: "any",
  },
  ({ evidence, criterionIds = [] }) => {
    const lab = evidence.map((e) => ({
      evidenceId: e.id,
      label:
        e.simulated || e.source === "vbl"
          ? ("SIMULATED (VBL)" as const)
          : e.source === "supervisor"
            ? ("WORKPLACE" as const)
            : ("OTHER" as const),
    }));
    return {
      simulated: lab.filter((l) => l.label === "SIMULATED (VBL)").length,
      realWorkplace: lab.filter((l) => l.label === "WORKPLACE").length,
      other: lab.filter((l) => l.label === "OTHER").length,
      labelled: lab,
      simulatedOnlyCriteria: criterionIds.filter((c) => {
        const ev = evidence.filter((e) => e.criterionIds.includes(c));
        return ev.length > 0 && ev.every((e) => e.simulated || e.source === "vbl");
      }),
    };
  },
);
