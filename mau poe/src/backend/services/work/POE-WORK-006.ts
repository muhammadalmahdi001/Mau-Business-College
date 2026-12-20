import { defineService } from "../../core/service";
import { DAY } from "../../core/validate";

export interface ActivityLogEntry {
  date: string;
  hours: number;
  taskCodes: string[];
  supervisorSignedOn?: string;
}
export interface ActivityLogOutput {
  totalHours: number;
  weeks: Array<{ weekStart: string; hours: number; entries: number }>;
  problems: string[];
  unsignedOlderThanLimit: string[];
  signedSharePct: number;
}

const weekStart = (iso: string) => {
  const d = new Date(iso.slice(0, 10) + "T00:00:00Z");
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - back * DAY).toISOString().slice(0, 10);
};

/** Validates a learner's workplace activity log: daily and weekly hour caps, no future or duplicate days, and supervisor signatures kept up to date. */
export default defineService<
  {
    entries: ActivityLogEntry[];
    asOf: string;
    maxHoursPerDay: number;
    maxHoursPerWeek: number;
    signWithinDays: number;
  },
  ActivityLogOutput
>(
  {
    code: "POE-WORK-006",
    name: "Support workplace activity logs",
    roles: ["student", "attachment_supervisor", "trainer", "internal_assessor"],
  },
  ({ entries, asOf, maxHoursPerDay, maxHoursPerWeek, signWithinDays }) => {
    const problems: string[] = [];
    const days = new Set<string>();
    const weeks = new Map<string, { hours: number; entries: number }>();
    for (const e of entries) {
      const d = e.date.slice(0, 10);
      if (Date.parse(d) > Date.parse(asOf)) problems.push(`${d}: dated in the future`);
      if (days.has(d)) problems.push(`${d}: two entries for the same day`);
      days.add(d);
      if (e.hours <= 0 || e.hours > maxHoursPerDay)
        problems.push(`${d}: ${e.hours} hours is outside 0..${maxHoursPerDay}`);
      if (e.taskCodes.length === 0) problems.push(`${d}: no task recorded`);
      if (e.supervisorSignedOn && Date.parse(e.supervisorSignedOn) < Date.parse(d))
        problems.push(`${d}: signed before the work was done`);
      const w = weeks.get(weekStart(d)) ?? { hours: 0, entries: 0 };
      w.hours += e.hours;
      w.entries++;
      weeks.set(weekStart(d), w);
    }
    const weekRows = [...weeks]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([weekStartIso, v]) => ({ weekStart: weekStartIso, ...v }));
    weekRows
      .filter((w) => w.hours > maxHoursPerWeek)
      .forEach((w) =>
        problems.push(`week of ${w.weekStart}: ${w.hours} hours exceeds ${maxHoursPerWeek}`),
      );
    const unsigned = entries
      .filter(
        (e) =>
          !e.supervisorSignedOn && (Date.parse(asOf) - Date.parse(e.date)) / DAY > signWithinDays,
      )
      .map((e) => e.date.slice(0, 10))
      .sort();
    return {
      totalHours: entries.reduce((a, e) => a + e.hours, 0),
      weeks: weekRows,
      problems,
      unsignedOlderThanLimit: unsigned,
      signedSharePct: entries.length
        ? Math.round((entries.filter((e) => e.supervisorSignedOn).length / entries.length) * 1000) /
          10
        : 0,
    };
  },
);
