import { defineService } from "../../core/service";
export default defineService<
  {
    item: { id: string; assigneeId: string; dueAt: string; remindersSent: number };
    ladder: Array<{ afterHoursOverdue: number; notify: "assignee" | "coordinator" | "qa_officer" }>;
    asOf?: string;
    managers: { coordinator?: string; qa?: string };
  },
  { notify: Array<{ to: string; level: number }>; level: number }
>(
  {
    code: "POE-NOT-019",
    name: "Support escalation for overdue actions",
    roles: "any",
    covers: ["POE-NOT-009", "POE-VER-014"],
  },
  ({ item, ladder, asOf, managers }, ctx) => {
    const over =
      (new Date(asOf ?? ctx.now().toISOString()).getTime() - new Date(item.dueAt).getTime()) /
      3600000;
    const steps = ladder.map((l, i) => ({ ...l, i })).filter((l) => over >= l.afterHoursOverdue);
    const level = steps.length;
    const to = steps
      .filter((s) => s.i >= item.remindersSent)
      .map((s) => ({
        to:
          s.notify === "assignee"
            ? item.assigneeId
            : s.notify === "coordinator"
              ? (managers.coordinator ?? "")
              : (managers.qa ?? ""),
        level: s.i + 1,
      }))
      .filter((n) => n.to);
    return { notify: to, level };
  },
);
