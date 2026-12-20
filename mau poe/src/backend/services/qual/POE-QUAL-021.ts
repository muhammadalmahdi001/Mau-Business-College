import { defineService, conflict, ensure } from "../../core/service";
export interface Task {
  id: string;
  title: string;
  dueOn: string;
  status: "open" | "in_progress" | "done" | "cancelled";
  assigneeId: string;
  completedOn?: string;
}
export default defineService<
  { tasks: Task[]; update?: { id: string; to: Task["status"] }; asOf?: string },
  { tasks: Task[]; overdue: string[]; openCount: number }
>(
  {
    code: "POE-QUAL-021",
    name: "Support evidence-quality remediation tasks",
    roles: [
      "internal_assessor",
      "internal_verifier",
      "trainer",
      "student",
      "programme_coordinator",
    ],
  },
  ({ tasks, update, asOf }, ctx) => {
    let out = tasks;
    const now = (asOf ?? ctx.now().toISOString()).slice(0, 10);
    if (update) {
      const t = tasks.find((x) => x.id === update.id);
      ensure(!!t, "task not found");
      const ok: Record<string, string[]> = {
        open: ["in_progress", "done", "cancelled"],
        in_progress: ["done", "cancelled"],
        done: [],
        cancelled: [],
      };
      if (!ok[t!.status].includes(update.to))
        throw conflict(`cannot move ${t!.status} -> ${update.to}`);
      if (update.to === "done")
        ensure(
          ctx.actor.id === t!.assigneeId || ctx.actor.roles.includes("programme_coordinator"),
          "only the assignee or coordinator can complete",
        );
      out = tasks.map((x) =>
        x.id === update.id
          ? { ...x, status: update.to, completedOn: update.to === "done" ? now : undefined }
          : x,
      );
    }
    return {
      tasks: out,
      overdue: out
        .filter((t) => ["open", "in_progress"].includes(t.status) && t.dueOn < now)
        .map((t) => t.id),
      openCount: out.filter((t) => ["open", "in_progress"].includes(t.status)).length,
    };
  },
);
