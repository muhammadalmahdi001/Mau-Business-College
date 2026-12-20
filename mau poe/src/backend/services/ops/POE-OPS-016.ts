import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";

export interface ProbeCheck {
  name: string;
  ok: boolean;
  critical: boolean;
  detail?: string;
}
/** Liveness says "the process is up"; readiness says "send me traffic" (store works, queue not drowning, key material loaded). Maps to the HTTP status a load balancer expects. */
export default defineService<
  { probe: "live" | "ready" },
  {
    probe: string;
    status: "ok" | "degraded" | "failing";
    httpStatus: 200 | 503;
    checks: ProbeCheck[];
    at: string;
  }
>(
  {
    code: "POE-OPS-016",
    name: "Provide health-check endpoints consistent with the existing architecture",
    roles: "any",
  },
  ({ probe }, ctx) => {
    const at = ctx.now().toISOString();
    if (probe === "live") return { probe, status: "ok", httpStatus: 200, checks: [], at };
    const rt = needRt(ctx);
    const checks: ProbeCheck[] = [];
    try {
      const k = `r-${Date.now()}`;
      rt.store.put("health.probe", k, { ok: true });
      rt.store.delete("health.probe", k);
      checks.push({ name: "store_writable", ok: true, critical: true });
    } catch (e: any) {
      checks.push({
        name: "store_writable",
        ok: false,
        critical: true,
        detail: String(e?.message),
      });
    }
    const q = rt.queue.stats();
    checks.push({
      name: "queue",
      ok: q.dead < 50 && (q.oldestQueuedAgeSec ?? 0) < 1800,
      critical: false,
      detail: `queued ${q.queued}, dead ${q.dead}`,
    });
    try {
      rt.keys.derive("readiness");
      checks.push({ name: "key_material", ok: true, critical: true });
    } catch {
      checks.push({ name: "key_material", ok: false, critical: true });
    }
    const last = rt.store
      .list<{ status: string }>(C.health)
      .sort((a, b) => b.id.localeCompare(a.id))[0];
    if (last)
      checks.push({
        name: "supervisor_status",
        ok: last.doc.status !== "unhealthy",
        critical: false,
        detail: last.doc.status,
      });
    const crit = checks.some((c) => c.critical && !c.ok);
    const any = checks.some((c) => !c.ok);
    return {
      probe,
      status: crit ? "failing" : any ? "degraded" : "ok",
      httpStatus: crit ? 503 : 200,
      checks,
      at,
    };
  },
);
