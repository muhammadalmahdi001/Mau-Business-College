import { defineService } from "../../core/service";
export default defineService<
  {
    steps: Array<{
      id: string;
      label: string;
      ownerId: string;
      dueOn: string;
      done: boolean;
      evidenceRef?: string;
      dependsOn?: string[];
    }>;
    asOf: string;
  },
  {
    progressPct: number;
    next: string[];
    overdue: string[];
    blocked: Array<{ id: string; waitingFor: string[] }>;
    doneWithoutEvidence: string[];
  }
>(
  {
    code: "POE-NITA-039",
    name: "Support manual workflows when direct integration is unavailable",
    roles: ["centre_manager", "registrar", "programme_coordinator"],
  },
  ({ steps, asOf }) => {
    const done = new Set(steps.filter((s) => s.done).map((s) => s.id));
    const open = steps.filter((s) => !s.done);
    const blocked = open
      .map((s) => ({ id: s.id, waitingFor: (s.dependsOn ?? []).filter((d) => !done.has(d)) }))
      .filter((b) => b.waitingFor.length);
    const bl = new Set(blocked.map((b) => b.id));
    return {
      progressPct: steps.length ? Math.round((done.size / steps.length) * 1000) / 10 : 100,
      next: open.filter((s) => !bl.has(s.id)).map((s) => s.id),
      overdue: open.filter((s) => s.dueOn < asOf.slice(0, 10)).map((s) => s.id),
      blocked,
      doneWithoutEvidence: steps.filter((s) => s.done && !s.evidenceRef).map((s) => s.id),
    };
  },
);
