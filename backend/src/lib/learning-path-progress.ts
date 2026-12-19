// A9 (STU004) — what a student sees on a learning path: one status per step, progress over the required steps, and the
// next step to take. Before, the status of a unit was whichever enrolment row happened to come last (a withdrawn
// attempt hid a completed one), a path from any programme could be opened by id, and there was no "next step".
// Pure functions, no database imports.

export type EnrolmentFact = { unitId: string; status: string };
export type PathStepFact = { unitId: string; order: number; isOptional: boolean };
export type StepStatus = "completed" | "in_progress" | "failed" | "not_registered";

const RANK: Record<string, number> = { completed: 4, in_progress: 3, failed: 2 };

/** Best status per unit across every enrolment; a withdrawn enrolment counts as not registered. */
export function bestStatusByUnit(enrolments: EnrolmentFact[]): Map<string, StepStatus> {
  const out = new Map<string, StepStatus>();
  for (const e of enrolments) {
    const rank = RANK[e.status];
    if (!rank) continue;
    const have = out.get(e.unitId);
    if (!have || RANK[have] < rank) out.set(e.unitId, e.status as StepStatus);
  }
  return out;
}

export function pathProgress(steps: PathStepFact[], status: Map<string, StepStatus>) {
  const ordered = [...steps].sort((a, b) => a.order - b.order);
  const required = ordered.filter((s) => !s.isOptional);
  const done = (s: PathStepFact) => status.get(s.unitId) === "completed";
  const completedRequired = required.filter(done).length;
  // The next step is the first required step not yet completed; a unit already in progress is "continue", otherwise "register".
  const next = required.find((s) => !done(s));
  return {
    totalRequired: required.length,
    completedRequired,
    completedOptional: ordered.filter((s) => s.isOptional && done(s)).length,
    percent: required.length > 0 ? Math.round((completedRequired / required.length) * 100) : 0,
    finished: required.length > 0 && completedRequired === required.length,
    next: next
      ? {
          unitId: next.unitId,
          action:
            status.get(next.unitId) === "in_progress"
              ? ("continue" as const)
              : ("register" as const),
        }
      : null,
  };
}

/** A learner may open a path only for their own programme. Staff are not restricted. */
export function pathInScope(
  role: string,
  pathProgrammeId: string,
  studentProgrammeId: string | null,
): boolean {
  if (role !== "STUDENT" && role !== "ALUMNUS") return true;
  return !!studentProgrammeId && pathProgrammeId === studentProgrammeId;
}
