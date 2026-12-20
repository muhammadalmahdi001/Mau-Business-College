import { defineService } from "../../core/service";
export interface Module {
  id: string;
  title: string;
  hours: number;
  elementIds: string[];
  practical: boolean;
}
/** Checks an industrial-training curriculum against the standard it claims to deliver: every standard element taught, hours and practical share meet the configured minimums, no module teaches nothing. */
export default defineService<
  {
    modules: Module[];
    standardElementIds: string[];
    minTotalHours: number;
    minPracticalPct: number;
  },
  {
    coveredElements: string[];
    uncoveredElements: string[];
    unknownElements: Array<{ moduleId: string; elementId: string }>;
    totalHours: number;
    practicalPct: number;
    emptyModules: string[];
    ok: boolean;
    problems: string[];
  }
>(
  {
    code: "POE-NITA-005",
    name: "Support applicable industrial training curricula",
    roles: ["programme_coordinator", "qa_officer", "centre_manager"],
  },
  ({ modules, standardElementIds, minTotalHours, minPracticalPct }) => {
    const std = new Set(standardElementIds);
    const covered = new Set<string>();
    const unknown: Array<{ moduleId: string; elementId: string }> = [];
    const empty: string[] = [];
    for (const m of modules) {
      if (!m.elementIds.length) empty.push(m.id);
      for (const e of m.elementIds) {
        if (std.has(e)) covered.add(e);
        else unknown.push({ moduleId: m.id, elementId: e });
      }
    }
    const total = modules.reduce((n, m) => n + m.hours, 0);
    const prac = modules.filter((m) => m.practical).reduce((n, m) => n + m.hours, 0);
    const pct = total ? Math.round((prac / total) * 1000) / 10 : 0;
    const uncovered = standardElementIds.filter((e) => !covered.has(e));
    const problems: string[] = [];
    if (uncovered.length) problems.push(`${uncovered.length} standard element(s) are not taught`);
    if (total < minTotalHours) problems.push(`${total}h is below the ${minTotalHours}h minimum`);
    if (pct < minPracticalPct)
      problems.push(`practical share ${pct}% is below ${minPracticalPct}%`);
    if (unknown.length)
      problems.push(`${unknown.length} module element reference(s) are not in the standard`);
    if (empty.length) problems.push(`${empty.length} module(s) map to no element`);
    return {
      coveredElements: [...covered].sort(),
      uncoveredElements: uncovered,
      unknownElements: unknown,
      totalHours: total,
      practicalPct: pct,
      emptyModules: empty,
      ok: !problems.length,
      problems,
    };
  },
);
