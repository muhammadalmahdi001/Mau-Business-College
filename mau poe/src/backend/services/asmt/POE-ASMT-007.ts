import { conflict, defineService, ensure, needRt, notFound } from "../../core/service";
import { C2 } from "../../runtime/collections";
export interface TaskDoc {
  id: string;
  title: string;
  unitId: string;
  criterionIds: string[];
  method: "observation" | "product" | "questioning" | "third_party" | "portfolio" | "simulation";
  kind: "practical" | "knowledge";
  dueOn?: string;
  tool?: string;
  version: number;
  retired?: boolean;
}
type In =
  | { op: "define"; task: Omit<TaskDoc, "version" | "retired"> }
  | { op: "coverage"; unitId: string }
  | { op: "retire"; id: string; reason: string };
/** Maps assessment tasks to performance criteria. `define` refuses unknown criteria, criteria of other units, empty mappings and duplicate ids (a changed task becomes version+1 so earlier decisions still point at what was assessed). `coverage` reports criteria no active task assesses, criteria assessed only once, and tasks that assess many criteria (over-broad, >8). */
export default defineService<In, any>(
  {
    code: "POE-ASMT-007",
    name: "Map assessment tasks to performance criteria",
    roles: ["programme_coordinator", "internal_assessor", "qa_officer", "trainer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const crit = rt.store
      .list<{ id: string; unitId: string; text: string }>(C2.criteria)
      .map((x) => x.doc);
    const tasks = () => rt.store.list<TaskDoc>(C2.tasks).map((x) => x.doc);
    if (i.op === "coverage") {
      const unit = crit.filter((c) => c.unitId === i.unitId);
      ensure(unit.length > 0, "no criteria are defined for that unit");
      const act = tasks().filter((t) => t.unitId === i.unitId && !t.retired);
      const n = new Map<string, number>();
      for (const t of act) for (const c of t.criterionIds) n.set(c, (n.get(c) ?? 0) + 1);
      return {
        unassessed: unit.filter((c) => !n.get(c.id)).map((c) => c.id),
        assessedOnce: unit.filter((c) => n.get(c.id) === 1).map((c) => c.id),
        overBroadTasks: act.filter((t) => t.criterionIds.length > 8).map((t) => t.id),
        tasks: act.length,
        coveragePct: Math.round((unit.filter((c) => n.get(c.id)).length / unit.length) * 100),
      };
    }
    if (i.op === "retire") {
      const t = rt.store.get<TaskDoc>(C2.tasks, i.id);
      if (!t) throw notFound("task not found");
      ensure(i.reason.trim().length >= 5, "give a reason");
      rt.store.put(C2.tasks, t.id, { ...t, retired: true });
      rt.audit({
        actor: ctx.actor.id,
        action: "task.retired",
        entity: "task",
        entityId: t.id,
        data: { reason: i.reason },
      });
      return { retired: true };
    }
    const t = i.task;
    ensure(/^[A-Za-z0-9_-]{2,40}$/.test(t.id), "task id must be 2-40 safe characters");
    ensure(t.title.trim().length >= 3, "give the task a title");
    ensure(t.criterionIds.length >= 1, "a task must assess at least one criterion");
    const ids = new Set(crit.filter((c) => c.unitId === t.unitId).map((c) => c.id));
    const bad = t.criterionIds.filter((c) => !ids.has(c));
    ensure(!bad.length, `criteria not in unit ${t.unitId}: ${bad.join(", ")}`);
    ensure(new Set(t.criterionIds).size === t.criterionIds.length, "a criterion is listed twice");
    const old = rt.store.get<TaskDoc>(C2.tasks, t.id);
    if (old?.retired) throw conflict("this task id was retired; use a new id");
    const next: TaskDoc = { ...t, title: t.title.trim(), version: (old?.version ?? 0) + 1 };
    if (old) rt.store.put("assess.task_history", `${old.id}@${old.version}`, old);
    rt.store.put(C2.tasks, t.id, next);
    rt.audit({
      actor: ctx.actor.id,
      action: old ? "task.changed" : "task.defined",
      entity: "task",
      entityId: t.id,
      data: { version: next.version },
    });
    return { task: next, previousVersion: old?.version ?? null };
  },
);
