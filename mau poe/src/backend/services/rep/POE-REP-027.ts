import { defineService } from "../../core/service";

export interface ReportRow {
  qualificationId: string;
  unitId: string;
  cohortId: string;
  [k: string]: unknown;
}
export interface ReportFilter {
  qualificationIds?: string[];
  unitIds?: string[];
  cohortIds?: string[];
}
export interface FilterOutput {
  rows: ReportRow[];
  applied: string[];
  excludedByScope: number;
  warnings: string[];
}

/** Filters report rows by qualification, unit and cohort; the actor's permitted qualifications always bound the result, and the filter can only narrow, never widen, that scope. */
export default defineService<
  { rows: ReportRow[]; filter: ReportFilter; scopeQualificationIds: string[] | "all" },
  FilterOutput
>(
  {
    code: "POE-REP-027",
    name: "Support filtering by qualification, unit and cohort",
    roles: [
      "qa_officer",
      "programme_coordinator",
      "internal_verifier",
      "centre_manager",
      "auditor",
      "registrar",
      "trainer",
    ],
  },
  ({ rows, filter, scopeQualificationIds }) => {
    const warnings: string[] = [];
    const applied: string[] = [];
    const inScope =
      scopeQualificationIds === "all"
        ? rows
        : rows.filter((r) => scopeQualificationIds.includes(r.qualificationId));
    const excludedByScope = rows.length - inScope.length;
    if (filter.qualificationIds?.length && scopeQualificationIds !== "all") {
      const out = filter.qualificationIds.filter((q) => !scopeQualificationIds.includes(q));
      if (out.length)
        warnings.push(`qualification(s) outside your scope were ignored: ${out.join(", ")}`);
    }
    let cur = inScope;
    if (filter.qualificationIds?.length) {
      cur = cur.filter((r) => filter.qualificationIds!.includes(r.qualificationId));
      applied.push("qualification");
    }
    if (filter.unitIds?.length) {
      cur = cur.filter((r) => filter.unitIds!.includes(r.unitId));
      applied.push("unit");
    }
    if (filter.cohortIds?.length) {
      cur = cur.filter((r) => filter.cohortIds!.includes(r.cohortId));
      applied.push("cohort");
    }
    if (cur.length === 0 && rows.length > 0) warnings.push("no rows match the filter");
    return { rows: cur, applied, excludedByScope, warnings };
  },
);
