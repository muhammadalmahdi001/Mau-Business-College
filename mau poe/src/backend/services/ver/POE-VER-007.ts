import { defineService } from "../../core/service";

export interface SamplingPool {
  id: string;
  assessorId: string;
  unitCodes: string[];
}
export interface CoverageOutput {
  perAssessor: Record<string, number>;
  perUnit: Record<string, number>;
  assessorsBelowMinimum: string[];
  unitsBelowMinimum: string[];
  suggestedAdditions: string[];
  stillUncovered: { assessors: string[]; units: string[] };
}

/** Checks a sample covers every assessor and unit to the required minimum, and suggests the fewest extra portfolios that close the gaps. */
export default defineService<
  { sample: string[]; pool: SamplingPool[]; minPerAssessor: number; minPerUnit: number },
  CoverageOutput
>(
  {
    code: "POE-VER-007",
    name: "Sample across assessors and units",
    roles: ["internal_verifier", "qa_officer", "external_verifier"],
  },
  ({ sample, pool, minPerAssessor, minPerUnit }) => {
    const chosen = new Set(sample);
    const byId = new Map(pool.map((p) => [p.id, p]));
    const assessors = [...new Set(pool.map((p) => p.assessorId))].sort();
    const units = [...new Set(pool.flatMap((p) => p.unitCodes))].sort();
    const perAssessor: Record<string, number> = Object.fromEntries(assessors.map((a) => [a, 0]));
    const perUnit: Record<string, number> = Object.fromEntries(units.map((u) => [u, 0]));
    const count = (p: SamplingPool, d = 1) => {
      perAssessor[p.assessorId] += d;
      p.unitCodes.forEach((u) => (perUnit[u] += d));
    };
    chosen.forEach((id) => {
      const p = byId.get(id);
      if (p) count(p);
    });
    const aGap = () => assessors.filter((a) => perAssessor[a] < minPerAssessor);
    const uGap = () => units.filter((u) => perUnit[u] < minPerUnit);
    const assessorsBelowMinimum = aGap(),
      unitsBelowMinimum = uGap();
    const suggestedAdditions: string[] = [];
    let guard = pool.length;
    while ((aGap().length || uGap().length) && guard-- > 0) {
      const gapA = new Set(aGap()),
        gapU = new Set(uGap());
      const best = pool
        .filter((p) => !chosen.has(p.id))
        .map((p) => ({
          p,
          gain: (gapA.has(p.assessorId) ? 1 : 0) + p.unitCodes.filter((u) => gapU.has(u)).length,
        }))
        .filter((x) => x.gain > 0)
        .sort((x, y) => y.gain - x.gain || x.p.id.localeCompare(y.p.id))[0];
      if (!best) break;
      chosen.add(best.p.id);
      count(best.p);
      suggestedAdditions.push(best.p.id);
    }
    return {
      perAssessor,
      perUnit,
      assessorsBelowMinimum,
      unitsBelowMinimum,
      suggestedAdditions,
      stillUncovered: { assessors: aGap(), units: uGap() },
    };
  },
);
