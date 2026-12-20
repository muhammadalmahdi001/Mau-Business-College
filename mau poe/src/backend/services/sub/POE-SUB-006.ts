import { defineService } from "../../core/service";

export interface QualityWarning {
  id: string;
  evidenceId: string;
  severity: "info" | "warning" | "high";
  message: string;
  reviewedBy?: string;
  resolution?: "accepted_risk" | "fixed" | "not_applicable";
}
export interface QualityWarningsOutput {
  unreviewed: string[];
  reviewedWithoutResolution: string[];
  blocking: string[];
  advisory: string[];
  blocks: boolean;
}

/** Separates quality warnings that must be reviewed before submission (high severity) from advisory ones, and flags reviews with no resolution. */
export default defineService<{ warnings: QualityWarning[] }, QualityWarningsOutput>(
  {
    code: "POE-SUB-006",
    name: "Identify unreviewed evidence-quality warnings",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ warnings }) => {
    const unreviewed = warnings.filter((w) => !w.reviewedBy);
    const noRes = warnings.filter((w) => w.reviewedBy && !w.resolution).map((w) => w.id);
    const blocking = unreviewed.filter((w) => w.severity === "high").map((w) => w.id);
    return {
      unreviewed: unreviewed.map((w) => w.id),
      reviewedWithoutResolution: noRes,
      blocking,
      advisory: unreviewed.filter((w) => w.severity !== "high").map((w) => w.id),
      blocks: blocking.length > 0 || noRes.length > 0,
    };
  },
);
