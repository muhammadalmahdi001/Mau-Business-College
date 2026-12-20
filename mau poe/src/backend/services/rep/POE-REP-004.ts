import { defineService } from "../../core/service";
export default defineService<
  {
    plan: { period: string; sampled: number };
    completed: number;
    findings: Array<{ severity: string }>;
    actions: Array<{ status: string; dueOn: string }>;
    asOf: string;
  },
  {
    sampleProgressPct: number;
    remaining: number;
    findingsBySeverity: Record<string, number>;
    actionsOverdue: number;
    actionsOpen: number;
    attention: string[];
  }
>(
  {
    code: "POE-REP-004",
    name: "Provide internal verifier dashboards",
    roles: ["internal_verifier", "qa_officer"],
  },
  ({ plan, completed, findings, actions, asOf }) => {
    const by: Record<string, number> = {};
    for (const f of findings) by[f.severity] = (by[f.severity] ?? 0) + 1;
    const open = actions.filter((a) => !["completed", "verified_closed"].includes(a.status));
    const over = open.filter((a) => a.dueOn < asOf.slice(0, 10)).length;
    const att: string[] = [];
    if ((by.critical ?? 0) > 0) att.push(`${by.critical} critical finding(s)`);
    if (over) att.push(`${over} overdue corrective action(s)`);
    if (plan.sampled && completed / plan.sampled < 0.5)
      att.push("less than half of the sample verified");
    return {
      sampleProgressPct: plan.sampled ? Math.round((completed / plan.sampled) * 1000) / 10 : 100,
      remaining: Math.max(0, plan.sampled - completed),
      findingsBySeverity: by,
      actionsOverdue: over,
      actionsOpen: open.length,
      attention: att,
    };
  },
);
