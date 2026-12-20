import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
const VERBS =
  /^(apply|assemble|calculate|carry|communicate|construct|demonstrate|describe|design|diagnose|explain|identify|inspect|install|interpret|maintain|measure|operate|plan|prepare|produce|record|repair|select|test|use|analy[sz]e|evaluate|prepare|perform)\b/i;
export default defineService<
  { outcomes: Array<{ id: string; unitId: string; text: string }>; unitIds: string[] },
  { valid: boolean; problems: string[]; perUnit: Record<string, number> }
>(
  {
    code: "POE-MAP-004",
    name: "Maintain learning outcomes",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ outcomes, unitIds }) => {
    const p = new Problems();
    const per: Record<string, number> = {};
    const ids = new Set<string>();
    for (const o of outcomes) {
      p.check(!ids.has(o.id), `duplicate ${o.id}`);
      ids.add(o.id);
      p.check(unitIds.includes(o.unitId), `${o.id}: unknown unit`);
      p.check(VERBS.test(o.text.trim()), `${o.id}: should start with an observable action verb`);
      p.check(words(o.text) >= 5, `${o.id}: too short`);
      per[o.unitId] = (per[o.unitId] ?? 0) + 1;
    }
    for (const u of unitIds) p.check((per[u] ?? 0) > 0, `unit ${u} has no learning outcomes`);
    return { valid: p.ok, problems: p.list, perUnit: per };
  },
);
