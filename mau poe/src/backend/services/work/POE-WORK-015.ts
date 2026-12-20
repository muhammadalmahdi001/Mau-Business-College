import { defineService } from "../../core/service";
import { daysBetween } from "../../core/validate";

export interface VisitAction {
  id: string;
  description: string;
  ownerId: string;
  dueOn: string;
  doneOn?: string;
}
export interface VisitReport {
  visitDate: string;
  assessorId: string;
  learnerIds: string[];
  supervisorPresent: boolean;
  summary: string;
  findings: string[];
  actions: VisitAction[];
  submittedOn: string;
}
export interface VisitReportOutput {
  valid: boolean;
  problems: string[];
  openActions: string[];
  overdueActions: Array<{ id: string; daysLate: number }>;
  nextVisitSuggestedBy: string | null;
  reportLateByDays: number;
}

/** Validates a workplace visit report and tracks its follow-up actions; overdue actions and a late report are surfaced, and the next visit is suggested from an interval. */
export default defineService<
  { report: VisitReport; asOf: string; reportWithinDays: number; visitIntervalDays: number },
  VisitReportOutput
>(
  {
    code: "POE-WORK-015",
    name: "Support visit reports and follow-up actions",
    roles: ["internal_assessor", "trainer", "programme_coordinator", "qa_officer"],
  },
  ({ report, asOf, reportWithinDays, visitIntervalDays }) => {
    const problems: string[] = [];
    if (report.learnerIds.length === 0) problems.push("list the learner(s) seen on the visit");
    if (report.summary.trim().length < 30)
      problems.push("the summary needs at least 30 characters");
    if (report.findings.length === 0)
      problems.push('record at least one finding (state "none" if there were none)');
    if (!report.supervisorPresent)
      problems.push(
        "record whether the supervisor was present: it was not, so note who gave workplace information",
      );
    report.actions.forEach((a) => {
      if (!a.ownerId) problems.push(`${a.id}: action has no owner`);
      if (Date.parse(a.dueOn) < Date.parse(report.visitDate))
        problems.push(`${a.id}: due before the visit`);
    });
    const open = report.actions.filter((a) => !a.doneOn);
    const late = Math.max(0, daysBetween(report.visitDate, report.submittedOn) - reportWithinDays);
    return {
      valid: problems.length === 0,
      problems,
      openActions: open.map((a) => a.id),
      overdueActions: open
        .filter((a) => a.dueOn < asOf)
        .map((a) => ({ id: a.id, daysLate: daysBetween(a.dueOn, asOf) })),
      nextVisitSuggestedBy: new Date(
        Date.parse(report.visitDate.slice(0, 10)) + visitIntervalDays * 86400000,
      )
        .toISOString()
        .slice(0, 10),
      reportLateByDays: late,
    };
  },
);
