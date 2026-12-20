import { defineService } from "../../core/service";
export default defineService<
  {
    plannedPerAssessor: Record<string, number>;
    sampled: Array<{ assessorId: string; verified: boolean; outcomeConfirmed?: boolean }>;
  },
  {
    byAssessor: Array<{
      assessorId: string;
      planned: number;
      verified: number;
      confirmedPct: number | null;
      shortfall: number;
    }>;
    overallConfirmedPct: number | null;
    assessorsBelowPlan: string[];
  }
>(
  {
    code: "POE-REP-013",
    name: "Report verification sampling results",
    roles: ["internal_verifier", "qa_officer"],
    covers: ["POE-VER-027"],
  },
  ({ plannedPerAssessor, sampled }) => {
    const ids = [
      ...new Set([...Object.keys(plannedPerAssessor), ...sampled.map((s) => s.assessorId)]),
    ].sort();
    const rows = ids.map((id) => {
      const s = sampled.filter((x) => x.assessorId === id && x.verified);
      const conf = s.filter((x) => x.outcomeConfirmed).length;
      return {
        assessorId: id,
        planned: plannedPerAssessor[id] ?? 0,
        verified: s.length,
        confirmedPct: s.length ? Math.round((conf / s.length) * 1000) / 10 : null,
        shortfall: Math.max(0, (plannedPerAssessor[id] ?? 0) - s.length),
      };
    });
    const v = sampled.filter((x) => x.verified);
    return {
      byAssessor: rows,
      overallConfirmedPct: v.length
        ? Math.round((v.filter((x) => x.outcomeConfirmed).length / v.length) * 1000) / 10
        : null,
      assessorsBelowPlan: rows.filter((r) => r.shortfall > 0).map((r) => r.assessorId),
    };
  },
);
