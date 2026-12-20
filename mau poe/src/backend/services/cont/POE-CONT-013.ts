import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import type { TaskDoc } from "../asmt/POE-ASMT-007";
import type { Progress } from "./POE-CONT-007";
type In =
  | { op: "start"; portfolioId: string; taskId: string }
  | { op: "complete"; portfolioId: string; taskId: string; completedAt?: string; note?: string }
  | { op: "waive"; portfolioId: string; taskId: string; reason: string }
  | { op: "timeline"; portfolioId: string };
/** Task completion dates. `complete` records the date the learner finished (not before the task was started, not in the future, not after the portfolio was withdrawn) and whether it was late against the task's due date; a later date can never replace an earlier recorded completion without a note. `waive` needs a coordinator and a reason. */
export default defineService<In, any>(
  {
    code: "POE-CONT-013",
    name: "Record task completion dates",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your portfolio");
    const now = ctx.now().toISOString();
    const id = (t: string) => `${p.id}:${t}`;
    const get = (t: string) =>
      rt.store.get<Progress & { startedAt?: string; late?: boolean; daysLate?: number }>(
        C2.taskProgress,
        id(t),
      );
    if (i.op === "timeline")
      return {
        tasks: rt.store
          .list<Progress & { startedAt?: string; late?: boolean }>(
            C2.taskProgress,
            (x) => x.portfolioId === p.id,
          )
          .map((x) => x.doc)
          .sort((a, b) => (a.completedAt ?? "9").localeCompare(b.completedAt ?? "9")),
      };
    const t = rt.store.get<TaskDoc>(C2.tasks, i.taskId);
    if (!t || t.retired) throw notFound("task not found");
    ensure(p.unitIds.includes(t.unitId), "this task is not part of this portfolio");
    ensure(!["withdrawn", "archived"].includes(p.state), `portfolio is ${p.state}`);
    const cur = get(t.id);
    if (i.op === "start") {
      if (cur && cur.status !== "not_started") throw conflict(`task is already ${cur.status}`);
      rt.store.put(C2.taskProgress, id(t.id), {
        id: id(t.id),
        portfolioId: p.id,
        taskId: t.id,
        status: "in_progress",
        startedAt: now,
      });
      return { started: true };
    }
    if (i.op === "waive") {
      ensure(
        ctx.actor.roles.includes("programme_coordinator"),
        "only a programme coordinator waives a task",
      );
      ensure(i.reason.trim().length >= 10, "give a reason of at least 10 characters");
      rt.store.put(C2.taskProgress, id(t.id), {
        id: id(t.id),
        portfolioId: p.id,
        taskId: t.id,
        status: "waived",
        note: i.reason.trim(),
        completedAt: now,
      });
      rt.audit({
        actor: ctx.actor.id,
        action: "task.waived",
        entity: "portfolio",
        entityId: p.id,
        data: { taskId: t.id, reason: i.reason },
      });
      return { waived: true };
    }
    const at = i.completedAt ?? now;
    ensure(!Number.isNaN(Date.parse(at)), "invalid completion date");
    ensure(Date.parse(at) <= Date.parse(now) + 300000, "completion date cannot be in the future");
    if (cur?.startedAt)
      ensure(
        Date.parse(at) >= Date.parse(cur.startedAt) - 60000,
        "completion is before the task was started",
      );
    if (cur?.completedAt && cur.status !== "in_progress") {
      ensure(!!i.note?.trim(), "a completion date already exists; explain the change in a note");
    }
    const late = !!t.dueOn && at.slice(0, 10) > t.dueOn;
    const daysLate = late
      ? Math.ceil((Date.parse(at.slice(0, 10)) - Date.parse(t.dueOn!)) / 86400000)
      : 0;
    rt.store.put(C2.taskProgress, id(t.id), {
      id: id(t.id),
      portfolioId: p.id,
      taskId: t.id,
      status: "submitted",
      completedAt: at,
      note: i.note?.trim(),
      startedAt: cur?.startedAt,
      late,
      daysLate,
    });
    rt.store.put(C.portfolio, p.id, { ...p, lastActivityAt: now });
    return { completedAt: at, late, daysLate };
  },
);
