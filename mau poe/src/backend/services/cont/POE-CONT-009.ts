import { defineService } from "../../core/service";
export default defineService<
  {
    requirements: {
      totalHours: number;
      requiredTaskTypes: string[];
      minSupervisorSignedPct: number;
    };
    logs: Array<{ hours: number; taskTypes: string[]; supervisorSigned: boolean }>;
  },
  {
    hours: number;
    hoursRemaining: number;
    missingTaskTypes: string[];
    signedPct: number;
    onTrack: boolean;
    blockers: string[];
  }
>(
  { code: "POE-CONT-009", name: "Track evidence required from workplace learning", roles: "any" },
  ({ requirements: r, logs }) => {
    const hours = logs.reduce((a, l) => a + l.hours, 0);
    const signed = logs.filter((l) => l.supervisorSigned).reduce((a, l) => a + l.hours, 0);
    const pct = hours ? Math.round((signed / hours) * 1000) / 10 : 0;
    const have = new Set(logs.flatMap((l) => l.taskTypes));
    const missing = r.requiredTaskTypes.filter((t) => !have.has(t));
    const blockers: string[] = [];
    if (hours < r.totalHours) blockers.push(`${r.totalHours - hours} hours outstanding`);
    if (missing.length) blockers.push(`task types not yet evidenced: ${missing.join(", ")}`);
    if (pct < r.minSupervisorSignedPct)
      blockers.push(`only ${pct}% of hours signed (need ${r.minSupervisorSignedPct}%)`);
    return {
      hours,
      hoursRemaining: Math.max(0, r.totalHours - hours),
      missingTaskTypes: missing,
      signedPct: pct,
      onTrack: !blockers.length,
      blockers,
    };
  },
);
