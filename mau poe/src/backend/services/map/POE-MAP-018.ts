import { defineService } from "../../core/service";
import type { Unit } from "../../core/types";
export default defineService<
  {
    requiredUnits: Unit[];
    portfolioUnitIds: string[];
    waivers?: Array<{ unitId: string; approvedBy: string }>;
  },
  { omitted: Unit[]; waived: string[]; ok: boolean }
>(
  { code: "POE-MAP-018", name: "Prevent unintended omission of required units", roles: "any" },
  ({ requiredUnits, portfolioUnitIds, waivers = [] }) => {
    const have = new Set(portfolioUnitIds);
    const waivedIds = new Set(waivers.filter((w) => w.approvedBy).map((w) => w.unitId));
    const omitted = requiredUnits.filter(
      (u) => u.required && !have.has(u.id) && !waivedIds.has(u.id),
    );
    return { omitted, waived: [...waivedIds], ok: omitted.length === 0 };
  },
);
