import { defineService } from "../../core/service";
import { daysBetween, isoOk } from "../../core/validate";

export interface Milestone {
  id: string;
  title: string;
  dueOn: string;
  weightPct: number;
  evidenceId?: string;
  completedOn?: string;
  signedOffBy?: string;
}
export interface ProjectPlanOutput {
  valid: boolean;
  problems: string[];
  completedWeightPct: number;
  nextDue: string | null;
  overdue: Array<{ id: string; daysLate: number }>;
  onTrack: boolean;
}

/** Tracks a project's milestones: weights must total 100, order must be chronological, and completion needs evidence plus sign-off. */
export default defineService<
  { milestones: Milestone[]; asOf: string; projectEnd: string },
  ProjectPlanOutput
>(
  {
    code: "POE-ASMT-013",
    name: "Support projects and structured activities",
    roles: ["trainer", "internal_assessor", "student", "programme_coordinator"],
  },
  ({ milestones, asOf, projectEnd }) => {
    const problems: string[] = [];
    if (milestones.some((m) => !isoOk(m.dueOn)))
      problems.push("a milestone has an invalid due date");
    const total = milestones.reduce((a, m) => a + m.weightPct, 0);
    if (Math.abs(total - 100) > 0.001) problems.push(`milestone weights total ${total}%, not 100%`);
    const sorted = [...milestones]
      .filter((m) => isoOk(m.dueOn))
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
    if (sorted.some((m) => m.dueOn > projectEnd))
      problems.push("a milestone is due after the project end date");
    if (sorted.length && sorted[sorted.length - 1].weightPct < 20)
      problems.push("the final milestone should carry at least 20% so the end product is assessed");
    for (const m of milestones) {
      if (m.completedOn && !m.evidenceId)
        problems.push(`${m.id}: marked complete without evidence`);
      if (m.completedOn && !m.signedOffBy)
        problems.push(`${m.id}: marked complete without sign-off`);
    }
    const done = milestones.filter((m) => m.completedOn && m.evidenceId && m.signedOffBy);
    const open = sorted.filter((m) => !done.includes(m));
    const overdue = open
      .filter((m) => m.dueOn < asOf)
      .map((m) => ({ id: m.id, daysLate: daysBetween(m.dueOn, asOf) }));
    return {
      valid: problems.length === 0,
      problems,
      completedWeightPct: done.reduce((a, m) => a + m.weightPct, 0),
      nextDue: open.find((m) => m.dueOn >= asOf)?.dueOn ?? null,
      overdue,
      onTrack: overdue.length === 0,
    };
  },
);
