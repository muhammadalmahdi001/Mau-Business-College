import { defineService } from "../../core/service";
import type { Unit } from "../../core/types";
/** Clustered units: a cluster is complete only when all its required members are present; partial clusters are reported. */
export default defineService<
  { units: Unit[]; selectedUnitIds: string[] },
  { complete: string[]; partial: Array<{ clusterId: string; missing: string[] }> }
>(
  {
    code: "POE-MAP-017",
    name: "Support clustered units where permitted",
    roles: ["programme_coordinator", "trainer", "internal_assessor"],
  },
  ({ units, selectedUnitIds }) => {
    const sel = new Set(selectedUnitIds);
    const clusters = new Map<string, Unit[]>();
    for (const u of units)
      if (u.clusterId) clusters.set(u.clusterId, [...(clusters.get(u.clusterId) ?? []), u]);
    const complete: string[] = [];
    const partial: Array<{ clusterId: string; missing: string[] }> = [];
    for (const [id, us] of clusters) {
      const picked = us.filter((u) => sel.has(u.id));
      if (!picked.length) continue;
      const missing = us.filter((u) => u.required && !sel.has(u.id)).map((u) => u.id);
      missing.length ? partial.push({ clusterId: id, missing }) : complete.push(id);
    }
    return { complete, partial };
  },
);
