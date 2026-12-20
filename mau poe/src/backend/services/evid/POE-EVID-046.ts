import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export default defineService<
  { evidence: Evidence[]; criteriaUnit: Record<string, string> },
  Array<{ unitId: string; folio: number; evidenceIds: string[] }>
>(
  { code: "POE-EVID-046", name: "Support evidence grouping by unit and folio", roles: "any" },
  ({ evidence, criteriaUnit }) => {
    const g = new Map<string, string[]>();
    for (const e of evidence) {
      const units = [...new Set(e.criterionIds.map((c) => criteriaUnit[c]).filter(Boolean))];
      for (const u of units.length ? units : ["__unmapped__"])
        g.set(u, [...(g.get(u) ?? []), e.id]);
    }
    return [...g]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([unitId, ids], i) => ({ unitId, folio: i + 1, evidenceIds: ids.sort() }));
  },
);
