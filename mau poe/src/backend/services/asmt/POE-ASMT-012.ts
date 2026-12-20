import { defineService } from "../../core/service";

export interface DemoStep {
  id: string;
  label: string;
  order: number;
  critical: boolean;
  performed: boolean;
  correct: boolean;
  performedAtOrder?: number;
  startedAt?: string;
  endedAt?: string;
}
export interface DemoOutput {
  outcomeIndicator: "all_critical_met" | "critical_step_failed" | "incomplete";
  failedCritical: string[];
  outOfSequence: string[];
  skipped: string[];
  elapsedMin: number | null;
  overTime: boolean;
  problems: string[];
}

/** Evaluates a practical demonstration: every critical step must be performed correctly; order and time are reported separately. */
export default defineService<{ steps: DemoStep[]; timeLimitMin?: number }, DemoOutput>(
  {
    code: "POE-ASMT-012",
    name: "Support practical demonstrations",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ steps, timeLimitMin }) => {
    const problems: string[] = [];
    const orders = steps.map((s) => s.order);
    if (new Set(orders).size !== orders.length)
      problems.push("two steps share the same order number");
    const skipped = steps.filter((s) => !s.performed).map((s) => s.id);
    const failedCritical = steps
      .filter((s) => s.critical && s.performed && !s.correct)
      .map((s) => s.id);
    const skippedCritical = steps.filter((s) => s.critical && !s.performed).map((s) => s.id);
    const performed = steps.filter((s) => s.performed && s.performedAtOrder !== undefined);
    const outOfSequence = performed.filter((s) => s.performedAtOrder !== s.order).map((s) => s.id);
    const times = steps
      .filter((s) => s.startedAt && s.endedAt)
      .map((s) => [Date.parse(s.startedAt!), Date.parse(s.endedAt!)] as const);
    if (times.some(([a, b]) => b < a)) problems.push("a step ends before it starts");
    const elapsedMin = times.length
      ? Math.round(
          (Math.max(...times.map((t) => t[1])) - Math.min(...times.map((t) => t[0]))) / 60000,
        )
      : null;
    const overTime = timeLimitMin !== undefined && elapsedMin !== null && elapsedMin > timeLimitMin;
    const outcomeIndicator = failedCritical.length
      ? "critical_step_failed"
      : skippedCritical.length
        ? "incomplete"
        : "all_critical_met";
    return {
      outcomeIndicator,
      failedCritical: [...failedCritical, ...skippedCritical],
      outOfSequence,
      skipped,
      elapsedMin,
      overTime,
      problems,
    };
  },
);
