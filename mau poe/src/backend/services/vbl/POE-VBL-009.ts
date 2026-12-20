import { defineService } from "../../core/service";

export interface CustomerInteraction {
  id: string;
  firstResponseSec: number;
  resolved: boolean;
  satisfaction?: number;
  escalatedCorrectly?: boolean;
  scriptDeviations: number;
}
export interface ServiceThresholds {
  maxFirstResponseSec: number;
  minResolvedPct: number;
  minAvgSatisfaction: number;
  maxDeviationsPerInteraction: number;
  minInteractions: number;
}
export interface ServiceActivityOutput {
  interactions: number;
  resolvedPct: number;
  avgFirstResponseSec: number;
  avgSatisfaction: number | null;
  indicators: Array<{ key: string; met: boolean; value: number | null; target: number }>;
  sufficientVolume: boolean;
  suggestedCriteria: string[];
}

/** Turns simulated customer-service metrics into criterion indicators; criteria are suggested only with enough interactions and when every indicator is met. */
export default defineService<
  { interactions: CustomerInteraction[]; thresholds: ServiceThresholds; criterionIds: string[] },
  ServiceActivityOutput
>(
  {
    code: "POE-VBL-009",
    name: "Link simulated customer-service activities to applicable criteria",
    roles: ["trainer", "internal_assessor", "system_admin"],
  },
  ({ interactions: xs, thresholds: t, criterionIds }) => {
    const n = xs.length;
    const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const resolvedPct = n ? Math.round((xs.filter((x) => x.resolved).length / n) * 1000) / 10 : 0;
    const sat = xs.filter((x) => x.satisfaction !== undefined).map((x) => x.satisfaction!);
    const avgFirst = r2(avg(xs.map((x) => x.firstResponseSec)));
    const avgSat = sat.length ? r2(avg(sat)) : null;
    const devs = r2(avg(xs.map((x) => x.scriptDeviations)));
    const indicators = [
      {
        key: "first_response",
        met: n > 0 && avgFirst <= t.maxFirstResponseSec,
        value: avgFirst,
        target: t.maxFirstResponseSec,
      },
      {
        key: "resolution",
        met: resolvedPct >= t.minResolvedPct,
        value: resolvedPct,
        target: t.minResolvedPct,
      },
      {
        key: "satisfaction",
        met: avgSat !== null && avgSat >= t.minAvgSatisfaction,
        value: avgSat,
        target: t.minAvgSatisfaction,
      },
      {
        key: "script_discipline",
        met: n > 0 && devs <= t.maxDeviationsPerInteraction,
        value: devs,
        target: t.maxDeviationsPerInteraction,
      },
    ];
    const sufficientVolume = n >= t.minInteractions;
    return {
      interactions: n,
      resolvedPct,
      avgFirstResponseSec: avgFirst,
      avgSatisfaction: avgSat,
      indicators,
      sufficientVolume,
      suggestedCriteria: sufficientVolume && indicators.every((i) => i.met) ? criterionIds : [],
    };
  },
);
