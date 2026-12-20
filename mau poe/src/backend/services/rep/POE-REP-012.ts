import { defineService } from "../../core/service";
export default defineService<
  {
    tasks: Array<{
      id: string;
      kind: string;
      status: string;
      dueOn: string;
      completedOn?: string;
      assigneeId: string;
    }>;
    asOf: string;
  },
  {
    open: number;
    overdue: number;
    completedOnTimePct: number;
    byKind: Record<string, { open: number; overdue: number }>;
    oldestOverdueDays: number;
  }
>(
  {
    code: "POE-REP-012",
    name: "Report remediation tasks",
    roles: ["qa_officer", "programme_coordinator", "internal_verifier", "institution_admin"],
  },
  ({ tasks, asOf }) => {
    const day = asOf.slice(0, 10);
    const open = tasks.filter((t) => ["open", "in_progress"].includes(t.status));
    const over = open.filter((t) => t.dueOn < day);
    const done = tasks.filter((t) => t.status === "done" && t.completedOn);
    const ontime = done.filter((t) => t.completedOn! <= t.dueOn).length;
    const by: Record<string, { open: number; overdue: number }> = {};
    for (const t of open) {
      const b = (by[t.kind] ??= { open: 0, overdue: 0 });
      b.open++;
      if (t.dueOn < day) b.overdue++;
    }
    return {
      open: open.length,
      overdue: over.length,
      completedOnTimePct: done.length ? Math.round((ontime / done.length) * 1000) / 10 : 100,
      byKind: by,
      oldestOverdueDays: over.length
        ? Math.floor((Date.parse(day) - Date.parse(over.map((t) => t.dueOn).sort()[0])) / 86400000)
        : 0,
    };
  },
);
