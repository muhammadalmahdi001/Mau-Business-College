import { defineService } from "../../core/service";
export interface PC {
  id: string;
  unitCode: string;
  text: string;
  mandatory?: boolean;
}
/** Performance-criteria coverage: which criteria have accepted evidence, which only have submitted evidence, which have none; per-unit percentage and the first thing to fix. */
export default defineService<
  {
    criteria: PC[];
    evidence: Array<{ id: string; status: string; criterionIds: string[]; collectedAt: string }>;
    minPerCriterion?: number;
  },
  {
    perUnit: Array<{
      unitCode: string;
      total: number;
      covered: number;
      pending: number;
      missing: number;
      pct: number;
    }>;
    missing: string[];
    pendingOnly: string[];
    mandatoryMissing: string[];
    overallPct: number;
    next?: string;
  }
>(
  {
    code: "POE-CDACC-007",
    name: "Track coverage of relevant performance criteria",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ criteria, evidence, minPerCriterion = 1 }) => {
    const acc = new Map<string, number>();
    const pend = new Map<string, number>();
    for (const e of evidence)
      for (const c of e.criterionIds) {
        if (e.status === "accepted") acc.set(c, (acc.get(c) ?? 0) + 1);
        else if (["submitted", "under_review"].includes(e.status))
          pend.set(c, (pend.get(c) ?? 0) + 1);
      }
    const units = new Map<
      string,
      { total: number; covered: number; pending: number; missing: number }
    >();
    const missing: string[] = [];
    const pendingOnly: string[] = [];
    for (const c of criteria) {
      const u =
        units.get(c.unitCode) ??
        units.set(c.unitCode, { total: 0, covered: 0, pending: 0, missing: 0 }).get(c.unitCode)!;
      u.total++;
      if ((acc.get(c.id) ?? 0) >= minPerCriterion) u.covered++;
      else if ((pend.get(c.id) ?? 0) + (acc.get(c.id) ?? 0) >= minPerCriterion) {
        u.pending++;
        pendingOnly.push(c.id);
      } else {
        u.missing++;
        missing.push(c.id);
      }
    }
    const perUnit = [...units].map(([unitCode, u]) => ({
      unitCode,
      ...u,
      pct: u.total ? Math.round((u.covered / u.total) * 100) : 0,
    }));
    const tot = criteria.length;
    const cov = perUnit.reduce((n, u) => n + u.covered, 0);
    const mm = criteria.filter((c) => c.mandatory && missing.includes(c.id)).map((c) => c.id);
    return {
      perUnit,
      missing,
      pendingOnly,
      mandatoryMissing: mm,
      overallPct: tot ? Math.round((cov / tot) * 100) : 0,
      next: mm[0] ?? missing[0] ?? pendingOnly[0],
    };
  },
);
