import { defineService, ensure, needRt, notFound } from "../../core/service";
/** Retry-queue operations for staff: summary by type/status, list the dead jobs with their last error, redrive one (or all of a type, capped), or discard with a reason. Everything is audited. */
type In =
  | { op: "summary" }
  | { op: "dead"; type?: string; limit?: number }
  | { op: "redrive"; jobId?: string; type?: string; max?: number }
  | { op: "discard"; jobId: string; reason: string };
export default defineService<In, any>(
  {
    code: "POE-OPS-012",
    name: "Support retry queues where required",
    roles: ["system_admin", "institution_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const jobs = () => rt.store.list<any>("queue.jobs").map((x) => x.doc);
    if (i.op === "summary") {
      const t: Record<string, Record<string, number>> = {};
      for (const j of jobs()) {
        (t[j.type] ??= {})[j.status] = ((t[j.type] ??= {})[j.status] ?? 0) + 1;
      }
      return { stats: rt.queue.stats(), byType: t };
    }
    if (i.op === "dead")
      return {
        jobs: jobs()
          .filter((j) => j.status === "dead" && (!i.type || j.type === i.type))
          .slice(0, i.limit ?? 100)
          .map((j) => ({
            id: j.id,
            type: j.type,
            attempts: j.attempts,
            lastError: j.lastError,
            updatedAt: j.updatedAt,
          })),
      };
    if (i.op === "discard") {
      ensure(i.reason.trim().length >= 5, "give a reason");
      const j = rt.queue.get(i.jobId);
      if (!j) throw notFound("job not found");
      ensure(j.status === "dead", "only dead jobs can be discarded");
      rt.store.put("queue.jobs", j.id, {
        ...j,
        status: "failed",
        history: [
          ...j.history,
          { at: ctx.now().toISOString(), event: "discarded", note: i.reason },
        ],
      });
      rt.audit({
        actor: ctx.actor.id,
        action: "job.discarded",
        entity: "job",
        entityId: j.id,
        data: { type: j.type, reason: i.reason },
      });
      return { discarded: true };
    }
    const targets = i.jobId
      ? [i.jobId]
      : jobs()
          .filter((j) => j.status === "dead" && (!i.type || j.type === i.type))
          .slice(0, Math.min(i.max ?? 50, 200))
          .map((j) => j.id);
    ensure(targets.length > 0, "nothing to redrive");
    const done = targets.map((id) => rt.queue.redrive(id).id);
    rt.audit({
      actor: ctx.actor.id,
      action: "job.redriven",
      entity: "job",
      entityId: done[0],
      data: { count: done.length },
    });
    return { redriven: done };
  },
);
