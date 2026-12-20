import { defineService } from "../../core/service";

export interface RequiredResource {
  key: string;
  label: string;
  quantityPerLearner?: number;
  substitutes?: string[];
  safetyCritical?: boolean;
}
export interface ProvidedResource {
  key: string;
  quantity: number;
  condition?: "serviceable" | "needs_repair" | "unsafe";
}
export interface ResourcesOutput {
  ready: boolean;
  shortages: Array<{ key: string; needed: number; have: number }>;
  substitutions: Array<{ key: string; usedInstead: string }>;
  unsafe: string[];
  blockers: string[];
}

/** Checks that the resources an assessment requires are available for a cohort, using only declared substitutes and never unsafe items. */
export default defineService<
  { required: RequiredResource[]; provided: ProvidedResource[]; learners: number },
  ResourcesOutput
>(
  {
    code: "POE-ASMT-006",
    name: "Record assessment conditions and resources",
    roles: ["internal_assessor", "trainer", "programme_coordinator", "centre_manager"],
  },
  ({ required, provided, learners }) => {
    const usable = (p: ProvidedResource) => (p.condition ?? "serviceable") === "serviceable";
    const stock = new Map<string, number>();
    provided.filter(usable).forEach((p) => stock.set(p.key, (stock.get(p.key) ?? 0) + p.quantity));
    const unsafe = provided.filter((p) => p.condition === "unsafe").map((p) => p.key);
    const shortages: ResourcesOutput["shortages"] = [];
    const substitutions: ResourcesOutput["substitutions"] = [];
    const blockers: string[] = [];
    for (const r of required) {
      const needed = (r.quantityPerLearner ?? 1) * learners;
      let have = stock.get(r.key) ?? 0;
      if (have < needed) {
        for (const s of r.substitutes ?? []) {
          const extra = stock.get(s) ?? 0;
          if (extra > 0) {
            const use = Math.min(extra, needed - have);
            have += use;
            stock.set(s, extra - use);
            substitutions.push({ key: r.key, usedInstead: s });
            if (have >= needed) break;
          }
        }
      }
      if (have < needed) {
        shortages.push({ key: r.key, needed, have });
        if (r.safetyCritical)
          blockers.push(`${r.label}: safety-critical resource short by ${needed - have}`);
      }
      if (unsafe.includes(r.key) && r.safetyCritical)
        blockers.push(`${r.label}: only unsafe units on site`);
    }
    return {
      ready: shortages.length === 0 && blockers.length === 0,
      shortages,
      substitutions,
      unsafe,
      blockers,
    };
  },
);
