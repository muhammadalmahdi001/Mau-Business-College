// A39 PERF026 — resource exhaustion alerts. sample() reads this server's heap use against its limit, resident memory, event-loop lag and free disk; resourceLevel (rules) turns them into ok / warning / critical with plain reasons. "memory", "disk" and "event_loop_lag" alert rules fire through the shared alert kit when the sampled value reaches their threshold. The sweep samples every minute; readings are kept in memory for the dashboard (last 60).
import { fail } from "./a35-kit.js";
import { resourceLevel } from "./a39-perf-rules.js";
import { sampleProcess } from "./a39-runtime-probes.js";
import {
  PERF_READ,
  fire,
  listRules,
  recentEvents,
  removeRule,
  rulesFor,
  saveRule,
  type RuleInput,
} from "./perf-alert-kit.js";
const history: { at: Date; heapPct: number; eventLoopLagMs: number; diskUsedPct: number | null }[] =
  [];
export const saveResourceRule = (
  actor: { id: string; role: string },
  kind: string,
  r: RuleInput,
) =>
  ["memory", "disk", "event_loop_lag"].includes(kind)
    ? saveRule(kind, actor, r)
    : fail(400, "Kind is memory, disk or event_loop_lag.");
export const removeResourceRule = async (actor: { id: string; role: string }, id: string) => {
  for (const k of ["memory", "disk", "event_loop_lag"]) {
    try {
      return await removeRule(k, actor, id);
    } catch (e) {
      if ((e as { status?: number }).status !== 404) throw e;
    }
  }
  return fail(404, "No such rule.");
};
export const resourceRules = async (actor: { role: string }) =>
  (await Promise.all(["memory", "disk", "event_loop_lag"].map((k) => listRules(k, actor)))).flat();
export const resourceAlerts = async (actor: { role: string }) =>
  (await Promise.all(["memory", "disk", "event_loop_lag"].map((k) => recentEvents(k, actor, 30))))
    .flat()
    .sort((a, b) => b.firedAt.getTime() - a.firedAt.getTime())
    .slice(0, 50);
export async function sample(now = new Date()) {
  const s = await sampleProcess(process.env.UPLOAD_DIR ?? process.cwd()),
    heapPct = s.heapLimitMb ? Math.round((s.heapUsedMb / s.heapLimitMb) * 1000) / 10 : 0;
  history.push({ at: now, heapPct, eventLoopLagMs: s.eventLoopLagMs, diskUsedPct: s.diskUsedPct });
  if (history.length > 60) history.shift();
  return { ...s, heapPct, ...resourceLevel(s) };
}
export async function current(actor: { role: string }) {
  if (!PERF_READ.includes(actor.role)) return fail(403, "Not allowed.");
  return { now: await sample(), recent: history.slice(-30) };
}
export async function evaluate(now = new Date()) {
  const s = await sample(now);
  let fired = 0;
  const val: Record<string, [number | null, string]> = {
    memory: [s.heapPct, `Heap use ${s.heapPct}% (${s.heapUsedMb} of ${s.heapLimitMb} MB).`],
    disk: [s.diskUsedPct, `Disk ${s.diskUsedPct}% full.`],
    event_loop_lag: [s.eventLoopLagMs, `Event loop lag ${s.eventLoopLagMs} ms.`],
  };
  for (const k of Object.keys(val)) {
    const [v, text] = val[k];
    if (v === null) continue;
    for (const rule of await rulesFor(k))
      if (await fire(rule, v >= rule.threshold, v, `${text} Limit ${rule.threshold}.`, now))
        fired++;
  }
  return { level: s.level, fired };
}
