import { defineService } from "../../core/service";
import { Problems, findCycle } from "../../core/validate";
export default defineService<
  {
    units: Array<{
      id: string;
      code: string;
      title: string;
      nominalHours: number;
      prerequisites?: string[];
    }>;
    codePattern?: string;
  },
  { valid: boolean; problems: string[]; cycle: string[] | null; totalHours: number }
>(
  {
    code: "POE-MAP-003",
    name: "Maintain units or modules of competency",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ units, codePattern }) => {
    const p = new Problems();
    const ids = new Set(units.map((u) => u.id));
    const codes = new Set<string>();
    const g: Record<string, string[]> = {};
    const re = codePattern ? new RegExp(codePattern) : null;
    for (const u of units) {
      p.check(!codes.has(u.code), `duplicate code ${u.code}`);
      codes.add(u.code);
      if (re) p.check(re.test(u.code), `${u.code} violates the code pattern`);
      p.check(u.nominalHours > 0, `${u.code}: hours must be positive`);
      p.check(u.title.trim().length >= 5, `${u.code}: title too short`);
      for (const r of u.prerequisites ?? [])
        p.check(ids.has(r) && r !== u.id, `${u.code}: invalid prerequisite ${r}`);
      g[u.id] = (u.prerequisites ?? []).filter((r) => ids.has(r));
    }
    const cycle = findCycle(g);
    p.check(!cycle, `prerequisite cycle: ${cycle?.join(" -> ")}`);
    return {
      valid: p.ok,
      problems: p.list,
      cycle,
      totalHours: units.reduce((a, u) => a + (u.nominalHours > 0 ? u.nominalHours : 0), 0),
    };
  },
);
