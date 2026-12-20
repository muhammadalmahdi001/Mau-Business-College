import { defineService } from "../../core/service";
export default defineService<
  {
    logs: Array<{ date: string; hours: number; supervisorSigned: boolean; tasks: string[] }>;
    placement: { start: string; end: string };
    maxHoursPerDay?: number;
  },
  {
    totalHours: number;
    signedHours: number;
    unsignedDates: string[];
    invalid: Array<{ date: string; problem: string }>;
    weeklyHours: Record<string, number>;
  }
>(
  {
    code: "POE-WORK-007",
    name: "Support daily or periodic work records",
    roles: ["student", "attachment_supervisor", "trainer"],
    covers: ["POE-WORK-006"],
  },
  ({ logs, placement, maxHoursPerDay = 12 }) => {
    const invalid: Array<{ date: string; problem: string }> = [];
    const seen = new Set<string>();
    let total = 0;
    let signed = 0;
    const weekly: Record<string, number> = {};
    const un: string[] = [];
    for (const l of logs) {
      if (l.date < placement.start || l.date > placement.end) {
        invalid.push({ date: l.date, problem: "outside placement period" });
        continue;
      }
      if (seen.has(l.date)) {
        invalid.push({ date: l.date, problem: "duplicate date" });
        continue;
      }
      if (l.hours <= 0 || l.hours > maxHoursPerDay) {
        invalid.push({ date: l.date, problem: `hours must be 0-${maxHoursPerDay}` });
        continue;
      }
      seen.add(l.date);
      total += l.hours;
      if (l.supervisorSigned) signed += l.hours;
      else un.push(l.date);
      const d = new Date(l.date + "T00:00:00Z");
      const wk = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000)
        .toISOString()
        .slice(0, 10);
      weekly[wk] = (weekly[wk] ?? 0) + l.hours;
    }
    return {
      totalHours: total,
      signedHours: signed,
      unsignedDates: un.sort(),
      invalid,
      weeklyHours: weekly,
    };
  },
);
