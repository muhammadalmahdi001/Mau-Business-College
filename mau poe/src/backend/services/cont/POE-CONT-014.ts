import { defineService } from "../../core/service";
export default defineService<
  {
    sessions: Array<{
      id: string;
      learnerId: string;
      status: "present" | "late" | "absent" | "excused";
    }>;
    thresholdPct: number;
    lateCountsAs?: number;
  },
  Array<{ learnerId: string; attendancePct: number; absences: number; belowThreshold: boolean }>
>(
  {
    code: "POE-CONT-014",
    name: "Record assessment attendance where applicable",
    roles: ["trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ sessions, thresholdPct, lateCountsAs = 0.5 }) => {
    const by = new Map<string, typeof sessions>();
    for (const s of sessions) by.set(s.learnerId, [...(by.get(s.learnerId) ?? []), s]);
    return [...by]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([learnerId, ss]) => {
        const counted = ss.filter((s) => s.status !== "excused");
        const score = counted.reduce(
          (a, s) => a + (s.status === "present" ? 1 : s.status === "late" ? lateCountsAs : 0),
          0,
        );
        const pct = counted.length ? Math.round((score / counted.length) * 1000) / 10 : 100;
        return {
          learnerId,
          attendancePct: pct,
          absences: ss.filter((s) => s.status === "absent").length,
          belowThreshold: pct < thresholdPct,
        };
      });
  },
);
