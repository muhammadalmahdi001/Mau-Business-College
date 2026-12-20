import { defineService } from "../../core/service";

export interface TrackedCriterion {
  id: string;
  unitId: string;
  code: string;
  required: boolean;
  minItems: number;
}
export interface TrackedEvidence {
  id: string;
  criterionIds: string[];
  status: string;
}
export type CriterionProgress = "not_started" | "in_progress" | "sufficient" | "accepted";
export interface TrackOutput {
  rows: Array<{
    criterionId: string;
    code: string;
    progress: CriterionProgress;
    items: number;
    accepted: number;
  }>;
  byUnit: Record<string, { total: number; sufficient: number; pct: number }>;
  nextRequiredGaps: string[];
}

/** Tracks each performance criterion's progress from the evidence mapped to it (submitted/accepted items only). */
export default defineService<
  { criteria: TrackedCriterion[]; evidence: TrackedEvidence[] },
  TrackOutput
>(
  {
    code: "POE-CONT-003",
    name: "Track evidence against performance criteria",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ criteria, evidence }) => {
    const live = evidence.filter((e) => e.status === "submitted" || e.status === "accepted");
    const rows = criteria.map((c) => {
      const mine = live.filter((e) => e.criterionIds.includes(c.id));
      const accepted = mine.filter((e) => e.status === "accepted").length;
      const progress: CriterionProgress =
        mine.length === 0
          ? "not_started"
          : accepted >= c.minItems
            ? "accepted"
            : mine.length >= c.minItems
              ? "sufficient"
              : "in_progress";
      return { criterionId: c.id, code: c.code, progress, items: mine.length, accepted };
    });
    const byUnit: TrackOutput["byUnit"] = {};
    for (const c of criteria) {
      const r = rows.find((x) => x.criterionId === c.id)!;
      const u = (byUnit[c.unitId] ??= { total: 0, sufficient: 0, pct: 0 });
      u.total++;
      if (r.progress === "sufficient" || r.progress === "accepted") u.sufficient++;
      u.pct = Math.round((u.sufficient / u.total) * 1000) / 10;
    }
    return {
      rows,
      byUnit,
      nextRequiredGaps: criteria
        .filter(
          (c) => c.required && rows.find((r) => r.criterionId === c.id)!.progress === "not_started",
        )
        .map((c) => c.code),
    };
  },
);
