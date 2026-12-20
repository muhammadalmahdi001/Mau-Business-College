import { defineService } from "../../core/service";
export default defineService<
  {
    workplaceEvidence: Array<{
      id: string;
      date: string;
      taskTypes: string[];
      supervisorConfirmed: boolean;
    }>;
    taskTypeToCriteria: Record<string, string[]>;
    unitCriterionIds: string[];
  },
  {
    suggested: Array<{ evidenceId: string; criterionIds: string[] }>;
    unmappableTaskTypes: string[];
    criteriaStillWithoutWorkplaceEvidence: string[];
    requiresSupervisorConfirmation: string[];
  }
>(
  {
    code: "POE-WORK-016",
    name: "Support workplace evidence linked to criteria",
    roles: ["internal_assessor", "trainer", "student", "programme_coordinator"],
  },
  ({ workplaceEvidence, taskTypeToCriteria, unitCriterionIds }) => {
    const unit = new Set(unitCriterionIds);
    const unk = new Set<string>();
    const covered = new Set<string>();
    const sugg = workplaceEvidence.map((e) => {
      const cs = new Set<string>();
      for (const t of e.taskTypes) {
        const m = taskTypeToCriteria[t];
        if (!m) unk.add(t);
        else m.filter((c) => unit.has(c)).forEach((c) => cs.add(c));
      }
      if (e.supervisorConfirmed) cs.forEach((c) => covered.add(c));
      return { evidenceId: e.id, criterionIds: [...cs].sort() };
    });
    return {
      suggested: sugg,
      unmappableTaskTypes: [...unk].sort(),
      criteriaStillWithoutWorkplaceEvidence: unitCriterionIds.filter((c) => !covered.has(c)),
      requiresSupervisorConfirmation: workplaceEvidence
        .filter((e) => !e.supervisorConfirmed)
        .map((e) => e.id),
    };
  },
);
