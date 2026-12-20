import { defineService } from "../../core/service";

export interface MultiMapping {
  criterionId: string;
  locator?: string;
  rationale: string;
}
export interface MultiMapOutput {
  valid: boolean;
  problems: string[];
  unitsSpanned: string[];
  overclaimRisk: "low" | "medium" | "high";
  needsJustification: boolean;
}

/** Checks that one evidence item mapped to several criteria says where and why it meets each, and is not over-claimed. */
export default defineService<
  {
    evidenceId: string;
    mappings: MultiMapping[];
    criteria: Array<{ id: string; unitId: string }>;
    allowedWithoutJustification?: number;
    justification?: string;
  },
  MultiMapOutput
>(
  {
    code: "POE-EVID-025",
    name: "Support one evidence item mapped to multiple criteria",
    roles: ["student", "trainer", "internal_assessor"],
  },
  ({ mappings, criteria, allowedWithoutJustification = 4, justification }) => {
    const problems: string[] = [];
    const byId = new Map(criteria.map((c) => [c.id, c]));
    const seen = new Set<string>();
    for (const m of mappings) {
      if (!byId.has(m.criterionId))
        problems.push(`${m.criterionId}: criterion is not in this portfolio`);
      if (seen.has(m.criterionId)) problems.push(`${m.criterionId}: mapped twice`);
      seen.add(m.criterionId);
      if (m.rationale.trim().length < 15)
        problems.push(
          `${m.criterionId}: explain in at least 15 characters why the evidence meets this criterion`,
        );
    }
    const located = mappings.filter((m) => (m.locator ?? "").trim()).length;
    if (mappings.length > 1 && located < mappings.length)
      problems.push(
        "each mapping of a multi-criterion item should point to the page, timestamp or section that shows it",
      );
    const needsJustification = mappings.length > allowedWithoutJustification;
    if (needsJustification && (justification ?? "").trim().length < 30)
      problems.push(
        `mapping to more than ${allowedWithoutJustification} criteria needs a justification of at least 30 characters`,
      );
    const unitsSpanned = [
      ...new Set(
        mappings.map((m) => byId.get(m.criterionId)?.unitId).filter((u): u is string => !!u),
      ),
    ].sort();
    const overclaimRisk =
      mappings.length > allowedWithoutJustification * 2 || unitsSpanned.length > 3
        ? "high"
        : needsJustification || unitsSpanned.length > 1
          ? "medium"
          : "low";
    return {
      valid: problems.length === 0,
      problems,
      unitsSpanned,
      overclaimRisk,
      needsJustification,
    };
  },
);
