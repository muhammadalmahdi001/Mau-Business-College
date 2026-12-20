import { defineService } from "../../core/service";
export default defineService<
  {
    actions: Array<{
      id: string;
      assigneeId: string;
      dueOn: string;
      status: "open" | "in_progress" | "completed" | "verified_closed";
      severity: string;
    }>;
    asOf: string;
  },
  {
    total: number;
    open: number;
    overdue: Array<{ id: string; assigneeId: string; daysOverdue: number; severity: string }>;
    completionPct: number;
    awaitingClosureVerification: string[];
  }
>(
  {
    code: "POE-VER-014",
    name: "Track corrective-action completion",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator", "institution_admin"],
  },
  ({ actions, asOf }) => {
    const open = actions.filter((a) => ["open", "in_progress"].includes(a.status));
    const day = asOf.slice(0, 10);
    const overdue = open
      .filter((a) => a.dueOn < day)
      .map((a) => ({
        id: a.id,
        assigneeId: a.assigneeId,
        daysOverdue: Math.floor((Date.parse(day) - Date.parse(a.dueOn)) / 86400000),
        severity: a.severity,
      }))
      .sort((a, b) => b.daysOverdue - a.daysOverdue);
    return {
      total: actions.length,
      open: open.length,
      overdue,
      completionPct: actions.length
        ? Math.round(
            (actions.filter((a) => ["completed", "verified_closed"].includes(a.status)).length /
              actions.length) *
              1000,
          ) / 10
        : 100,
      awaitingClosureVerification: actions.filter((a) => a.status === "completed").map((a) => a.id),
    };
  },
);
