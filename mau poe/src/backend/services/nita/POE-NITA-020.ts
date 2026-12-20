import { defineService } from "../../core/service";
export default defineService<
  {
    steps: Array<{ n: number; required: boolean; completedAt?: string }>;
    startedAt: string;
    endedAt?: string;
    timeLimitMin: number;
  },
  {
    completed: number;
    requiredMissing: number[];
    outOfOrder: number[];
    minutesTaken?: number;
    withinTime?: boolean;
    status: "in_progress" | "complete" | "incomplete";
  }
>(
  {
    code: "POE-NITA-020",
    name: "Support task completion checklists",
    roles: ["internal_assessor", "trainer"],
  },
  ({ steps, startedAt, endedAt, timeLimitMin }) => {
    const done = steps.filter((s) => s.completedAt);
    const miss = steps.filter((s) => s.required && !s.completedAt).map((s) => s.n);
    const ooo: number[] = [];
    let last = "";
    for (const s of [...steps].sort((a, b) => a.n - b.n)) {
      if (s.completedAt) {
        if (last && s.completedAt < last) ooo.push(s.n);
        last = s.completedAt > last ? s.completedAt : last;
      }
    }
    const mins = endedAt
      ? Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60000)
      : undefined;
    return {
      completed: done.length,
      requiredMissing: miss,
      outOfOrder: ooo,
      minutesTaken: mins,
      withinTime: mins === undefined ? undefined : mins <= timeLimitMin,
      status: !endedAt
        ? ("in_progress" as const)
        : miss.length
          ? ("incomplete" as const)
          : ("complete" as const),
    };
  },
);
