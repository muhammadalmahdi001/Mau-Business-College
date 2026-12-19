// A39 PERF — one timer that drives the monitoring sweeps: every minute sample resources, evaluate alert rules (latency, errors, backlog, resources) and set the degradation level; every 5 minutes probe availability and evaluate availability rules; daily take capacity snapshots, alert on critical capacity, check SLOs, expire stale uploads and prune slow-query rows. Each task is isolated so one failure never stops the others. Disable with PERF_SWEEP=false.
import { evaluate as latency } from "./api-latency-alert-service.js";
import { evaluate as errors } from "./error-rate-alert-service.js";
import { evaluate as backlog } from "./queue-backlog-service.js";
import { evaluate as resources } from "./resource-exhaustion-service.js";
import { evaluate as availability, probeAll } from "./availability-monitor-service.js";
import { autoTick } from "./graceful-degradation-service.js";
import { alertIfCritical, snapshot as dbSnapshot } from "./database-capacity-service.js";
import { snapshot as storageSnapshot } from "./storage-capacity-service.js";
import { alertBreaches } from "./slo-monitor-service.js";
import { sweep as uploadSweep } from "./chunked-upload-service.js";
import { prune } from "./slow-query-service.js";
let timer: NodeJS.Timeout | null = null,
  n = 0,
  lastDaily = "";
export async function tick(now = new Date()) {
  const out: Record<string, unknown> = {};
  const run = async (k: string, f: () => Promise<unknown>) => {
    try {
      out[k] = await f();
    } catch (e) {
      out[k] = { error: (e as Error).message };
    }
  };
  n++;
  await run("degrade", autoTick);
  await run("latency", () => latency(now));
  await run("errors", () => errors(now));
  await run("backlog", () => backlog(now));
  await run("resources", () => resources(now));
  if (n % 5 === 1) {
    await run("probe", () => probeAll(now));
    await run("availability", () => availability(now));
  }
  const day = now.toISOString().slice(0, 10);
  if (day !== lastDaily && now.getUTCHours() >= 3) {
    lastDaily = day;
    await run("dbCapacity", () => dbSnapshot(null, now));
    await run("storageCapacity", () => storageSnapshot(null, now));
    await run("capacityAlert", () => alertIfCritical(now));
    await run("slo", () => alertBreaches(now));
    await run("uploads", () => uploadSweep(now));
    await run("slowPrune", () => prune(now));
  }
  return out;
}
export const startPerfSweep = () => {
  if (timer || process.env.PERF_SWEEP === "false") return;
  timer = setInterval(() => void tick().catch(() => undefined), 60_000);
  timer.unref?.();
};
export const stopPerfSweep = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
