import { defineService, ensure } from "../../core/service";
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
/** Within a sampled portfolio, picks evidence items: at least one per unit, prioritising assessor-accepted items, workplace and simulated evidence. */
export default defineService<
  {
    evidence: Array<{
      id: string;
      unitId: string;
      status: string;
      source: string;
      simulated?: boolean;
    }>;
    perUnitMin: number;
    extraPct: number;
    seed: string;
  },
  { sample: string[]; byUnit: Record<string, number> }
>(
  {
    code: "POE-VER-006",
    name: "Select evidence items for sampling",
    roles: ["internal_verifier", "qa_officer"],
  },
  ({ evidence, perUnitMin, extraPct, seed }) => {
    ensure(perUnitMin >= 1 && extraPct >= 0 && extraPct <= 100, "invalid rates");
    const r = rng(seed);
    const pool = evidence.filter((e) => ["accepted", "submitted"].includes(e.status));
    const by = new Map<string, typeof pool>();
    for (const e of pool) by.set(e.unitId, [...(by.get(e.unitId) ?? []), e]);
    const picked = new Set<string>();
    const weight = (e: (typeof pool)[number]) =>
      r() -
      (e.source === "supervisor" ? 0.15 : 0) -
      (e.simulated ? 0.1 : 0) -
      (e.status === "accepted" ? 0.05 : 0);
    for (const [, es] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
      const ranked = es
        .map((e) => ({ e, k: weight(e) }))
        .sort((a, b) => a.k - b.k || a.e.id.localeCompare(b.e.id));
      ranked.slice(0, perUnitMin).forEach((x) => picked.add(x.e.id));
    }
    const rest = pool
      .filter((e) => !picked.has(e.id))
      .map((e) => ({ e, k: r() }))
      .sort((a, b) => a.k - b.k || a.e.id.localeCompare(b.e.id));
    rest.slice(0, Math.ceil((rest.length * extraPct) / 100)).forEach((x) => picked.add(x.e.id));
    const byUnit: Record<string, number> = {};
    for (const e of pool) if (picked.has(e.id)) byUnit[e.unitId] = (byUnit[e.unitId] ?? 0) + 1;
    return { sample: [...picked].sort(), byUnit };
  },
);
