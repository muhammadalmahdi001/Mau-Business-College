import { defineService } from "../../core/service";
export interface Gap {
  id: string;
  criterionId: string;
  raisedOn: string;
  raisedBy: string;
  description: string;
  plannedAction?: string;
  dueOn?: string;
  resolvedByEvidenceId?: string;
}
/** Evidence gaps found during assessment preparation: ensures each gap has an action and due date, auto-closes those now backed by accepted evidence on the same criterion, and ranks what to chase first (overdue, then mandatory, then oldest). */
export default defineService<
  {
    gaps: Gap[];
    evidence: Array<{ id: string; status: string; criterionIds: string[]; collectedAt: string }>;
    mandatoryCriteria: string[];
    asOf: string;
  },
  {
    resolved: Array<{ gapId: string; evidenceId: string }>;
    open: Array<Gap & { overdue: boolean; mandatory: boolean; ageDays: number }>;
    problems: string[];
    priority: string[];
  }
>(
  {
    code: "POE-CDACC-022",
    name: "Track evidence gaps identified during assessment preparation",
    roles: ["trainer", "internal_assessor", "programme_coordinator", "student"],
  },
  ({ gaps, evidence, mandatoryCriteria, asOf }) => {
    const resolved: Array<{ gapId: string; evidenceId: string }> = [];
    const open: Array<Gap & { overdue: boolean; mandatory: boolean; ageDays: number }> = [];
    const problems: string[] = [];
    for (const g of gaps) {
      if (g.resolvedByEvidenceId) continue;
      const e = evidence.find(
        (x) =>
          x.status === "accepted" &&
          x.criterionIds.includes(g.criterionId) &&
          x.collectedAt >= g.raisedOn,
      );
      if (e) {
        resolved.push({ gapId: g.id, evidenceId: e.id });
        continue;
      }
      if (!g.plannedAction?.trim()) problems.push(`${g.id}: no planned action`);
      if (!g.dueOn) problems.push(`${g.id}: no due date`);
      open.push({
        ...g,
        overdue: !!g.dueOn && g.dueOn < asOf,
        mandatory: mandatoryCriteria.includes(g.criterionId),
        ageDays: Math.floor((Date.parse(asOf) - Date.parse(g.raisedOn)) / 86400000),
      });
    }
    const priority = [...open]
      .sort(
        (a, b) =>
          Number(b.overdue) - Number(a.overdue) ||
          Number(b.mandatory) - Number(a.mandatory) ||
          b.ageDays - a.ageDays,
      )
      .map((g) => g.id);
    return { resolved, open, problems, priority };
  },
);
