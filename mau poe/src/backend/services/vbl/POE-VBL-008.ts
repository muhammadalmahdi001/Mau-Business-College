import { defineService } from "../../core/service";

export interface RolePlayRecord {
  id: string;
  taskId: string;
  learnerId: string;
  role: string;
  counterpartRole: string;
  observerId?: string;
  observerIsAssessor: boolean;
  recorded: boolean;
  scenarioHash: string;
  scores: Array<{ criterionId: string; met: boolean }>;
}
export interface RolePlayOutput {
  linkable: boolean;
  problems: string[];
  criteriaMet: string[];
  criteriaNotMet: string[];
  demonstratesCompetence: false;
}

/** Links a role-play to an approved assessment task: the scenario must be the approved one and an assessor must have observed; the result supports, but never decides, competence. */
export default defineService<
  {
    record: RolePlayRecord;
    approvedTasks: Array<{
      taskId: string;
      scenarioHash: string;
      roles: string[];
      criterionIds: string[];
    }>;
  },
  RolePlayOutput
>(
  {
    code: "POE-VBL-008",
    name: "Link role-play outcomes to approved assessment tasks",
    roles: ["trainer", "internal_assessor", "system_admin"],
  },
  ({ record, approvedTasks }) => {
    const problems: string[] = [];
    const task = approvedTasks.find((t) => t.taskId === record.taskId);
    if (!task) problems.push(`task '${record.taskId}' is not an approved assessment task`);
    else {
      if (task.scenarioHash !== record.scenarioHash)
        problems.push("the scenario used is not the approved version");
      if (!task.roles.includes(record.role))
        problems.push(`role '${record.role}' is not defined for this task`);
      record.scores
        .filter((s) => !task.criterionIds.includes(s.criterionId))
        .forEach((s) => problems.push(`criterion ${s.criterionId} is not covered by this task`));
    }
    if (!record.observerId) problems.push("no observer recorded");
    else if (record.observerId === record.learnerId)
      problems.push("the learner cannot observe their own role-play");
    if (!record.observerIsAssessor)
      problems.push("the observer is not an assessor, so the outcome is not assessment evidence");
    if (!record.recorded) problems.push("the role-play was not recorded for later review");
    return {
      linkable: problems.length === 0,
      problems,
      criteriaMet: record.scores.filter((s) => s.met).map((s) => s.criterionId),
      criteriaNotMet: record.scores.filter((s) => !s.met).map((s) => s.criterionId),
      demonstratesCompetence: false,
    };
  },
);
