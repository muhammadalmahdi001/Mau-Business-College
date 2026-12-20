import { defineService } from "../../core/service";
export default defineService<
  {
    placement: { start: string; end: string; requiredHours: number; requiredTaskTypes: string[] };
    logs: Array<{ date: string; hours: number; supervisorSigned: boolean; taskTypes: string[] }>;
    supervisorFinalReportReceived: boolean;
    learnerReflectionSubmitted: boolean;
    visits: number;
    minVisits: number;
  },
  {
    completable: boolean;
    hoursAchieved: number;
    signedHours: number;
    missingTaskTypes: string[];
    blockers: string[];
    attendancePct: number;
  }
>(
  {
    code: "POE-WORK-018",
    name: "Support placement completion reports",
    roles: ["programme_coordinator", "internal_assessor", "attachment_supervisor", "trainer"],
  },
  ({
    placement: p,
    logs,
    supervisorFinalReportReceived,
    learnerReflectionSubmitted,
    visits,
    minVisits,
  }) => {
    const inRange = logs.filter((l) => l.date >= p.start && l.date <= p.end);
    const hours = inRange.reduce((a, l) => a + l.hours, 0);
    const signed = inRange.filter((l) => l.supervisorSigned).reduce((a, l) => a + l.hours, 0);
    const have = new Set(inRange.flatMap((l) => l.taskTypes));
    const missing = p.requiredTaskTypes.filter((t) => !have.has(t));
    const b: string[] = [];
    if (signed < p.requiredHours)
      b.push(`${p.requiredHours - signed} supervisor-signed hours outstanding`);
    if (missing.length) b.push(`task types missing: ${missing.join(", ")}`);
    if (!supervisorFinalReportReceived) b.push("supervisor final report not received");
    if (!learnerReflectionSubmitted) b.push("learner reflection not submitted");
    if (visits < minVisits) b.push(`${minVisits - visits} assessment visit(s) outstanding`);
    return {
      completable: !b.length,
      hoursAchieved: hours,
      signedHours: signed,
      missingTaskTypes: missing,
      blockers: b,
      attendancePct: p.requiredHours
        ? Math.round(Math.min(100, (signed / p.requiredHours) * 100) * 10) / 10
        : 100,
    };
  },
);
