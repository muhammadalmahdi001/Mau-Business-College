import { defineService, ensure } from "../../core/service";
export interface P {
  id: string;
  assessorId: string;
  unitId: string;
  programmeId: string;
  newAssessor?: boolean;
  priorFindings?: number;
}
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 100000) / 100000;
  };
}
/** Deterministic (seeded, therefore reproducible/auditable) stratified sampling across assessors and units; new assessors and prior-findings get a higher rate. */
export default defineService<
  {
    population: P[];
    baseRatePct: number;
    minPerAssessor: number;
    seed: string;
    boostNewAssessorPct?: number;
  },
  { sample: string[]; perAssessor: Record<string, number>; rationale: string }
>(
  {
    code: "POE-VER-004",
    name: "Define verification sampling strategies",
    roles: ["internal_verifier", "qa_officer"],
    covers: ["POE-VER-005", "POE-VER-007"],
  },
  ({ population, baseRatePct, minPerAssessor, seed, boostNewAssessorPct = 25 }) => {
    ensure(baseRatePct > 0 && baseRatePct <= 100, "rate must be 1..100");
    const r = rng(seed);
    const by = new Map<string, P[]>();
    for (const p of population) by.set(p.assessorId, [...(by.get(p.assessorId) ?? []), p]);
    const sample: string[] = [];
    const per: Record<string, number> = {};
    for (const [a, ps] of [...by].sort(([x], [y]) => x.localeCompare(y))) {
      const rate = baseRatePct + (ps.some((p) => p.newAssessor) ? boostNewAssessorPct : 0);
      const n = Math.min(ps.length, Math.max(minPerAssessor, Math.ceil((ps.length * rate) / 100)));
      const ranked = ps
        .map((p) => ({ p, k: r() - (p.priorFindings ? 0.2 : 0) }))
        .sort((x, y) => x.k - y.k || x.p.id.localeCompare(y.p.id));
      const picked: P[] = [];
      const units = new Set<string>();
      for (const x of ranked)
        if (picked.length < n && !units.has(x.p.unitId)) {
          picked.push(x.p);
          units.add(x.p.unitId);
        }
      for (const x of ranked) if (picked.length < n && !picked.includes(x.p)) picked.push(x.p);
      per[a] = picked.length;
      sample.push(...picked.map((p) => p.id));
    }
    return {
      sample: sample.sort(),
      perAssessor: per,
      rationale: `seed=${seed}; base ${baseRatePct}%, min ${minPerAssessor}/assessor, unit-diverse selection first`,
    };
  },
);
