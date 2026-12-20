import { defineService } from "../../core/service";
export default defineService<
  {
    portfolios: Array<{
      id: string;
      programmeId: string;
      unitsTotal: number;
      unitsDecidedCompetent: number;
      unitsCovered: number;
    }>;
  },
  Array<{
    programmeId: string;
    portfolios: number;
    avgCoveredPct: number;
    avgCompetentPct: number;
    fullyCompetent: number;
  }>
>(
  {
    code: "POE-MAP-025",
    name: "Generate programme-level competency completion reports",
    roles: [
      "programme_coordinator",
      "qa_officer",
      "registrar",
      "institution_admin",
      "internal_verifier",
    ],
  },
  ({ portfolios }) => {
    const g = new Map<string, typeof portfolios>();
    for (const p of portfolios) g.set(p.programmeId, [...(g.get(p.programmeId) ?? []), p]);
    const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);
    const avg = (xs: number[]) =>
      xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0;
    return [...g].map(([programmeId, ps]) => ({
      programmeId,
      portfolios: ps.length,
      avgCoveredPct: avg(ps.map((p) => pct(p.unitsCovered, p.unitsTotal))),
      avgCompetentPct: avg(ps.map((p) => pct(p.unitsDecidedCompetent, p.unitsTotal))),
      fullyCompetent: ps.filter((p) => p.unitsTotal > 0 && p.unitsDecidedCompetent === p.unitsTotal)
        .length,
    }));
  },
);
