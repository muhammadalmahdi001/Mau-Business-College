import { defineService } from "../../core/service";
export interface Finding {
  id: string;
  area: string;
  severity: "minor" | "major" | "critical";
  description: string;
  raisedOn: string;
  dueOn?: string;
  closedOn?: string;
}
/** Inspection findings: scores the inspection, tracks which corrective actions are overdue, and decides whether a re-inspection is needed (any critical open, or 3+ major). A closed finding needs a closure date after it was raised. */
export default defineService<
  {
    findings: Finding[];
    asOf: string;
    closeWithinDays: Record<"minor" | "major" | "critical", number>;
  },
  {
    score: number;
    open: number;
    overdue: Array<{ id: string; daysOverdue: number }>;
    reinspectionRequired: boolean;
    reasons: string[];
    invalid: string[];
  }
>(
  {
    code: "POE-NITA-036",
    name: "Support testing-centre inspection records",
    roles: ["qa_officer", "centre_manager", "programme_coordinator"],
  },
  ({ findings, asOf, closeWithinDays }) => {
    const W = { minor: 1, major: 4, critical: 10 } as const;
    const invalid: string[] = [];
    const overdue: Array<{ id: string; daysOverdue: number }> = [];
    let pen = 0;
    let open = 0;
    let openMajor = 0;
    let openCritical = 0;
    for (const f of findings) {
      if (f.closedOn && f.closedOn < f.raisedOn) {
        invalid.push(`${f.id}: closed before it was raised`);
        continue;
      }
      if (f.closedOn) continue;
      open++;
      pen += W[f.severity];
      if (f.severity === "major") openMajor++;
      if (f.severity === "critical") openCritical++;
      const due =
        f.dueOn ??
        new Date(Date.parse(f.raisedOn) + closeWithinDays[f.severity] * 86400000)
          .toISOString()
          .slice(0, 10);
      if (due < asOf)
        overdue.push({
          id: f.id,
          daysOverdue: Math.floor((Date.parse(asOf) - Date.parse(due)) / 86400000),
        });
    }
    const reasons: string[] = [];
    if (openCritical) reasons.push(`${openCritical} critical finding(s) open`);
    if (openMajor >= 3) reasons.push(`${openMajor} major findings open`);
    if (overdue.some((o) => findings.find((f) => f.id === o.id)?.severity !== "minor"))
      reasons.push("major/critical corrective actions are overdue");
    return {
      score: Math.max(0, 100 - pen * 2),
      open,
      overdue,
      reinspectionRequired: reasons.length > 0,
      reasons,
      invalid,
    };
  },
);
