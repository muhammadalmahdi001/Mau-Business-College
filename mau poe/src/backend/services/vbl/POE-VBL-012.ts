import { defineService } from "../../core/service";

export interface VblDemonstration {
  id: string;
  learnerId: string;
  taskId: string;
  performedAt: string;
  assessorId: string;
  assessorObservedLive: boolean;
  recordingSha256?: string;
  checklistComplete: boolean;
  steps: Array<{ id: string; correct: boolean; critical: boolean }>;
}
export interface DemoLinkOutput {
  linkable: boolean;
  problems: string[];
  criticalMet: boolean;
  evidence: {
    kind: "practical_demonstration";
    source: "vbl";
    simulated: true;
    externalId: string;
  } | null;
}

/** Links an approved VBL practical demonstration to an evidence record when an assessor watched it, it was recorded and checked, and critical steps were done correctly. */
export default defineService<
  { demo: VblDemonstration; approvedTaskIds: string[]; expectedLearnerId: string },
  DemoLinkOutput
>(
  {
    code: "POE-VBL-012",
    name: "Link approved practical demonstrations to evidence records",
    roles: ["trainer", "internal_assessor", "system_admin"],
  },
  ({ demo, approvedTaskIds, expectedLearnerId }) => {
    const problems: string[] = [];
    if (!approvedTaskIds.includes(demo.taskId))
      problems.push(`task '${demo.taskId}' is not an approved demonstration task`);
    if (demo.learnerId !== expectedLearnerId)
      problems.push("the demonstration belongs to a different learner");
    if (!demo.assessorObservedLive) problems.push("no assessor observed the demonstration live");
    if (demo.assessorId === demo.learnerId)
      problems.push("the learner cannot be the assessor of their own demonstration");
    if (!/^[a-f0-9]{64}$/.test(demo.recordingSha256 ?? ""))
      problems.push("there is no hashed recording of the demonstration");
    if (!demo.checklistComplete) problems.push("the observation checklist is incomplete");
    const criticalMet = demo.steps.filter((s) => s.critical).every((s) => s.correct);
    return {
      linkable: problems.length === 0,
      problems,
      criticalMet,
      evidence:
        problems.length === 0
          ? {
              kind: "practical_demonstration",
              source: "vbl",
              simulated: true,
              externalId: `vbl:${demo.id}:${demo.learnerId}`,
            }
          : null,
    };
  },
);
