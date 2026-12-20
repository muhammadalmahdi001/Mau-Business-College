import { defineService, ensure } from "../../core/service";
import { seededShuffle } from "../../core/prng";

export interface SamplePortfolio {
  id: string;
  assessorId: string;
  risk: "low" | "medium" | "high";
  previouslySampledThisCycle?: boolean;
}
export interface SamplingInput {
  portfolios: SamplePortfolio[];
  standardPct: number;
  newAssessorPct: number;
  newAssessorIds: string[];
  minPerAssessor: number;
  seed: string;
}
export interface SamplingOutput {
  selected: string[];
  perAssessor: Array<{
    assessorId: string;
    population: number;
    target: number;
    selected: number;
    forcedHighRisk: number;
  }>;
  seed: string;
  algorithm: "risk-first-seeded-shuffle-v1";
}

/** Reproducible sample selection: all high-risk portfolios, a higher rate for new assessors, never fewer than the minimum, ties broken by a recorded seed. */
export default defineService<SamplingInput, SamplingOutput>(
  {
    code: "POE-VER-005",
    name: "Select portfolios for sampling",
    roles: ["internal_verifier", "qa_officer", "external_verifier"],
  },
  ({ portfolios, standardPct, newAssessorPct, newAssessorIds, minPerAssessor, seed }) => {
    ensure(
      seed.trim().length >= 4,
      "record a seed of at least 4 characters so the sample can be reproduced",
    );
    ensure(
      standardPct >= 0 && standardPct <= 100 && newAssessorPct >= 0 && newAssessorPct <= 100,
      "percentages must be between 0 and 100",
    );
    const assessors = [...new Set(portfolios.map((p) => p.assessorId))].sort();
    const selected: string[] = [];
    const perAssessor: SamplingOutput["perAssessor"] = [];
    for (const a of assessors) {
      const mine = portfolios
        .filter((p) => p.assessorId === a)
        .sort((x, y) => x.id.localeCompare(y.id));
      const pct = newAssessorIds.includes(a) ? newAssessorPct : standardPct;
      const target = Math.min(
        mine.length,
        Math.max(minPerAssessor, Math.ceil((mine.length * pct) / 100)),
      );
      const forced = mine.filter((p) => p.risk === "high");
      const chosen = forced.map((p) => p.id);
      const rest = seededShuffle(
        mine.filter((p) => p.risk !== "high"),
        `${seed}|${a}`,
      ).sort(
        (x, y) =>
          Number(!!x.previouslySampledThisCycle) - Number(!!y.previouslySampledThisCycle) ||
          (y.risk === "medium" ? 1 : 0) - (x.risk === "medium" ? 1 : 0),
      );
      for (const p of rest) {
        if (chosen.length >= target) break;
        chosen.push(p.id);
      }
      selected.push(...chosen);
      perAssessor.push({
        assessorId: a,
        population: mine.length,
        target,
        selected: chosen.length,
        forcedHighRisk: forced.length,
      });
    }
    return {
      selected: selected.sort(),
      perAssessor,
      seed,
      algorithm: "risk-first-seeded-shuffle-v1",
    };
  },
);
