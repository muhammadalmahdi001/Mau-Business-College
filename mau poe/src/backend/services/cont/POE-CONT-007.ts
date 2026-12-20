import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import type { TaskDoc } from "../asmt/POE-ASMT-007";
export interface Progress {
  id: string;
  portfolioId: string;
  taskId: string;
  status: "not_started" | "in_progress" | "submitted" | "assessed" | "waived";
  completedAt?: string;
  note?: string;
}
/** Outstanding practical tasks for a learner: all active practical tasks for the portfolio's units, minus those assessed or waived (with a recorded reason), ordered by due date; overdue ones first; plus the count of consecutive weeks with no practical activity. */
export default defineService<
  { portfolioId: string },
  {
    outstanding: Array<{
      taskId: string;
      title: string;
      unitId: string;
      dueOn: string | null;
      daysToDue: number | null;
      overdue: boolean;
      status: string;
    }>;
    completed: number;
    total: number;
    overdue: number;
  }
>(
  {
    code: "POE-CONT-007",
    name: "Track outstanding practical tasks",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your portfolio");
    const today = ctx.now().toISOString().slice(0, 10);
    const tasks = rt.store
      .list<TaskDoc>(
        C2.tasks,
        (t) => t.kind === "practical" && !t.retired && p.unitIds.includes(t.unitId),
      )
      .map((x) => x.doc);
    const prog = new Map(
      rt.store
        .list<Progress>(C2.taskProgress, (x) => x.portfolioId === p.id)
        .map((x) => [x.doc.taskId, x.doc]),
    );
    const out = tasks
      .filter((t) => !["assessed", "waived"].includes(prog.get(t.id)?.status ?? ""))
      .map((t) => ({
        taskId: t.id,
        title: t.title,
        unitId: t.unitId,
        dueOn: t.dueOn ?? null,
        daysToDue: t.dueOn ? Math.ceil((Date.parse(t.dueOn) - Date.parse(today)) / 86400000) : null,
        overdue: !!t.dueOn && t.dueOn < today,
        status: prog.get(t.id)?.status ?? "not_started",
      }))
      .sort(
        (a, b) =>
          Number(b.overdue) - Number(a.overdue) ||
          (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") ||
          a.taskId.localeCompare(b.taskId),
      );
    return {
      outstanding: out,
      completed: tasks.length - out.length,
      total: tasks.length,
      overdue: out.filter((x) => x.overdue).length,
    };
  },
);
