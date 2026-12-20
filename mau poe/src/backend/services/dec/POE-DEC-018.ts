import { defineService } from "../../core/service";

export interface ResultRow {
  decisionId: string;
  unitId: string;
  outcome: string;
  status: "recommended" | "final" | "corrected";
  decidedAt: string;
}
export interface ResultIntegrityOutput {
  problems: Array<{
    kind:
      | "missing_unit"
      | "duplicate_final"
      | "orphan_unit"
      | "final_after_verified"
      | "missing_outcome";
    unitId: string;
    detail: string;
  }>;
  unitsWithFinal: string[];
  consistent: boolean;
}

/** Scans a portfolio's result records for gaps and contradictions: units with no final result, two finals for one unit, results for units not in the portfolio, or decisions after verification. */
export default defineService<
  { portfolioUnitIds: string[]; results: ResultRow[]; verifiedAt?: string },
  ResultIntegrityOutput
>(
  {
    code: "POE-DEC-018",
    name: "Detect inconsistent or missing result records",
    roles: ["qa_officer", "internal_verifier", "registrar", "auditor"],
  },
  ({ portfolioUnitIds, results, verifiedAt }) => {
    const problems: ResultIntegrityOutput["problems"] = [];
    const finals = results.filter((r) => r.status === "final" || r.status === "corrected");
    const byUnit = new Map<string, ResultRow[]>();
    finals.forEach((r) => byUnit.set(r.unitId, [...(byUnit.get(r.unitId) ?? []), r]));
    for (const u of portfolioUnitIds)
      if (!byUnit.has(u))
        problems.push({ kind: "missing_unit", unitId: u, detail: "no final result recorded" });
    byUnit.forEach((rows, u) => {
      const live = rows.filter((r) => r.status === "final");
      if (live.length > 1)
        problems.push({
          kind: "duplicate_final",
          unitId: u,
          detail: `${live.length} final results (${live.map((r) => r.decisionId).join(", ")})`,
        });
    });
    results
      .filter((r) => !portfolioUnitIds.includes(r.unitId))
      .forEach((r) =>
        problems.push({
          kind: "orphan_unit",
          unitId: r.unitId,
          detail: `${r.decisionId} refers to a unit not in this portfolio`,
        }),
      );
    results
      .filter((r) => !r.outcome.trim())
      .forEach((r) =>
        problems.push({
          kind: "missing_outcome",
          unitId: r.unitId,
          detail: `${r.decisionId} has no outcome`,
        }),
      );
    if (verifiedAt)
      finals
        .filter((r) => Date.parse(r.decidedAt) > Date.parse(verifiedAt) && r.status === "final")
        .forEach((r) =>
          problems.push({
            kind: "final_after_verified",
            unitId: r.unitId,
            detail: `${r.decisionId} was decided after verification`,
          }),
        );
    return {
      problems,
      unitsWithFinal: [...byUnit.keys()].sort(),
      consistent: problems.length === 0,
    };
  },
);
