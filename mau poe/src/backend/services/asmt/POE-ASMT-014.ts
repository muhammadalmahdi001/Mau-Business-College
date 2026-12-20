import { defineService } from "../../core/service";

export interface Dimension {
  id: string;
  label: string;
  nominal: number;
  tolerance: number;
  measured?: number;
  unit: string;
}
export interface FinishCheck {
  id: string;
  label: string;
  passed?: boolean;
  critical?: boolean;
}
export interface ProductReviewOutput {
  dimensions: Array<{ id: string; deviation: number | null; withinTolerance: boolean | null }>;
  failedDimensions: string[];
  unmeasured: string[];
  failedFinishChecks: string[];
  indicative: "meets_specification" | "does_not_meet_specification" | "incomplete_review";
}

/** Reviews a finished product against drawing tolerances and finish checks; an unmeasured dimension makes the review incomplete, not a pass. */
export default defineService<
  { dimensions: Dimension[]; finishChecks: FinishCheck[] },
  ProductReviewOutput
>(
  {
    code: "POE-ASMT-014",
    name: "Support review of products and work outputs",
    roles: ["internal_assessor", "external_assessor", "rpl_assessor", "trainer"],
  },
  ({ dimensions, finishChecks }) => {
    const rows = dimensions.map((d) => {
      if (d.measured === undefined) return { id: d.id, deviation: null, withinTolerance: null };
      const deviation = Math.round((d.measured - d.nominal) * 1e6) / 1e6;
      return { id: d.id, deviation, withinTolerance: Math.abs(deviation) <= d.tolerance + 1e-9 };
    });
    const failedDimensions = rows.filter((r) => r.withinTolerance === false).map((r) => r.id);
    const unmeasured = rows.filter((r) => r.withinTolerance === null).map((r) => r.id);
    const failedFinishChecks = finishChecks.filter((c) => c.passed === false).map((c) => c.id);
    const unchecked = finishChecks.filter((c) => c.passed === undefined);
    const criticalFinishFail = finishChecks.some((c) => c.passed === false && c.critical);
    const indicative =
      failedDimensions.length || criticalFinishFail
        ? "does_not_meet_specification"
        : unmeasured.length || unchecked.length
          ? "incomplete_review"
          : failedFinishChecks.length
            ? "does_not_meet_specification"
            : "meets_specification";
    return { dimensions: rows, failedDimensions, unmeasured, failedFinishChecks, indicative };
  },
);
