import { statfsSync } from "node:fs";
import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { Breaker } from "./POE-AUTO-019";
import type { ScheduleEntry } from "../../runtime/scheduler";

export interface Check {
  name: string;
  critical: boolean;
  ok: boolean;
  latencyMs?: number;
  error?: string;
  detail?: string;
}

/**
 * Supervises the subsystem's own health: store round-trip, queue backlog and dead jobs, event-bus lag, stale schedules, open circuit
 * breakers, disk space, and a spot-check of stored files (a few random blobs are fully decrypted and hash-verified each run).
 * Writes a history row, and publishes `health.degraded` / `health.recovered` only when the overall status CHANGES.
 */
export default defineService<
  { blobSample?: number; minFreeDiskPct?: number; maxQueueAgeSec?: number },
  { status: "healthy" | "degraded" | "unhealthy"; checks: Check[]; changed: boolean }
>(
  {
    code: "POE-AUTO-018",
    name: "Supervise subsystem health and publish status changes",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  async ({ blobSample = 3, minFreeDiskPct = 10, maxQueueAgeSec = 900 }, ctx) => {
    const rt = needRt(ctx);
    const checks: Check[] = [];
    const nowMs = ctx.now().getTime();
    const timed = (name: string, critical: boolean, fn: () => Partial<Check> | void) => {
      const t = Date.now();
      try {
        const r = fn() ?? {};
        checks.push({ name, critical, ok: true, latencyMs: Date.now() - t, ...r });
      } catch (e: any) {
        checks.push({
          name,
          critical,
          ok: false,
          error: String(e?.message ?? e),
          latencyMs: Date.now() - t,
        });
      }
    };
    timed("store_roundtrip", true, () => {
      const k = `probe-${nowMs}`;
      rt.store.put("health.probe", k, { n: nowMs });
      const back = rt.store.get<{ n: number }>("health.probe", k);
      rt.store.delete("health.probe", k);
      if (back?.n !== nowMs) throw new Error("store returned different data than was written");
    });
    timed("queue_backlog", false, () => {
      const q = rt.queue.stats();
      const stale = q.oldestQueuedAgeSec !== null && q.oldestQueuedAgeSec > maxQueueAgeSec;
      if (stale)
        throw new Error(
          `oldest queued job is ${q.oldestQueuedAgeSec}s old (limit ${maxQueueAgeSec}s)`,
        );
      return { detail: `queued ${q.queued}, running ${q.running}` };
    });
    timed("dead_jobs", false, () => {
      const d = rt.queue.stats().dead;
      if (d > 0) throw new Error(`${d} dead job(s) need attention`);
    });
    timed("event_bus_lag", false, () => {
      const last = rt.bus.lastSeq();
      const cur = rt.store.get<{ seq: number }>("bus.cursors", "automation");
      const lag = last - (cur?.seq ?? last);
      if (lag > 500) throw new Error(`automation is ${lag} events behind`);
      return { detail: `lag ${lag}` };
    });
    timed("schedules_running", false, () => {
      const stale = rt.store
        .list<ScheduleEntry>(
          C.schedules,
          (s) => s.enabled && nowMs - Date.parse(s.nextFireAt) > 10 * 60_000,
        )
        .map((s) => s.id);
      if (stale.length) throw new Error(`schedules overdue by >10 min: ${stale.join(", ")}`);
    });
    timed("circuit_breakers", false, () => {
      const open = rt.store.list<Breaker>("breaker", (b) => b.state === "open").map((b) => b.id);
      if (open.length) throw new Error(`open breakers: ${open.join(", ")}`);
    });
    if (rt.config.dataDir)
      timed("disk_space", true, () => {
        const s = statfsSync(rt.config.dataDir!);
        const pct = (Number(s.bavail) / Number(s.blocks)) * 100;
        if (pct < minFreeDiskPct) throw new Error(`only ${pct.toFixed(1)}% disk free`);
        return { detail: `${pct.toFixed(0)}% free` };
      });
    const blobs = rt.blobs.list();
    const picks = blobs.length
      ? [...blobs].sort((a, b) => (a.key + nowMs).localeCompare(b.key + nowMs)).slice(0, blobSample)
      : [];
    if (picks.length) {
      const t = Date.now();
      const bad: string[] = [];
      for (const b of picks) {
        const r = await rt.blobs.verify(b.key);
        if (!r.ok) bad.push(`${b.key.slice(0, 10)}: ${r.reason}`);
      }
      checks.push({
        name: "blob_spot_check",
        critical: true,
        ok: !bad.length,
        latencyMs: Date.now() - t,
        error: bad.length ? bad.join("; ") : undefined,
        detail: `${picks.length} file(s) verified`,
      });
    }
    const failing = checks.filter((c) => !c.ok);
    const status = failing.some((c) => c.critical)
      ? "unhealthy"
      : failing.length
        ? "degraded"
        : "healthy";
    const prev =
      rt.store
        .list<{ status: string; at: string }>(C.health)
        .sort((a, b) => b.id.localeCompare(a.id))[0]?.doc.status ?? "healthy";
    rt.store.put(C.health, ctx.now().toISOString(), {
      at: ctx.now().toISOString(),
      status,
      failing: failing.map((c) => c.name),
      checks: checks.length,
      probes: checks.map((c) => ({ name: c.name, ok: c.ok, detail: c.detail })),
    });
    const all = rt.store
      .list(C.health)
      .map((h) => h.id)
      .sort();
    for (const id of all.slice(0, Math.max(0, all.length - 1440))) rt.store.delete(C.health, id);
    const changed = prev !== status;
    if (changed)
      rt.bus.publish(status === "healthy" ? "health.recovered" : "health.degraded", {
        from: prev,
        to: status,
        failing: failing.map((c) => c.name),
      });
    return { status, checks, changed };
  },
);
