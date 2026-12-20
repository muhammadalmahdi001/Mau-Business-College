import { defineService } from "../../core/service";

export interface RequiredTask {
  code: string;
  label: string;
  minTimes: number;
  criterionIds: string[];
}
export interface CompletedTask {
  code: string;
  completedOn: string;
  supervisorConfirmed: boolean;
  evidenceIds: string[];
}
export interface TaskCompletionOutput {
  perTask: Array<{
    code: string;
    counted: number;
    needed: number;
    status: "complete" | "partial" | "not_done" | "done_unconfirmed";
  }>;
  criteriaWithWorkplaceSupport: string[];
  unrecognisedTasks: string[];
  completePct: number;
}

/** Counts completed workplace tasks against what the qualification requires; only supervisor-confirmed, evidenced completions count toward the minimum. */
export default defineService<
  { required: RequiredTask[]; completed: CompletedTask[] },
  TaskCompletionOutput
>(
  {
    code: "POE-WORK-011",
    name: "Support evidence of completed workplace tasks",
    roles: ["student", "attachment_supervisor", "internal_assessor", "trainer"],
  },
  ({ required, completed }) => {
    const perTask = required.map((r) => {
      const all = completed.filter((c) => c.code === r.code);
      const counted = all.filter((c) => c.supervisorConfirmed && c.evidenceIds.length > 0).length;
      const status =
        counted >= r.minTimes
          ? "complete"
          : counted > 0
            ? "partial"
            : all.length > 0
              ? "done_unconfirmed"
              : "not_done";
      return {
        code: r.code,
        counted,
        needed: r.minTimes,
        status: status as "complete" | "partial" | "not_done" | "done_unconfirmed",
      };
    });
    const support = required
      .filter((r) => perTask.find((p) => p.code === r.code)!.counted > 0)
      .flatMap((r) => r.criterionIds);
    return {
      perTask,
      criteriaWithWorkplaceSupport: [...new Set(support)].sort(),
      unrecognisedTasks: [
        ...new Set(completed.map((c) => c.code).filter((c) => !required.some((r) => r.code === c))),
      ].sort(),
      completePct: required.length
        ? Math.round(
            (perTask.filter((p) => p.status === "complete").length / required.length) * 1000,
          ) / 10
        : 0,
    };
  },
);
