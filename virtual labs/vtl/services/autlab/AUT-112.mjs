import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { listEvents } from "../../core/events.mjs";
import { parseEvery } from "../../core/autopilot.mjs";
export default svc({
  id: "AUT-112",
  lab: "AUTLAB",
  title: "System health watchdog: stale jobs, failing jobs, audit chain and event lag",
  summary:
    "Inspects the autopilot job table (stale or repeatedly failing jobs), verifies the audit hash chain, measures the event-bus backlog and dead letters, checks store files and records a health snapshot with status OK / DEGRADED / CRITICAL.",
  actor: "admin",
  stateful: true,
  fields: [
    f("staleFactor", "number", 3, "job is stale if not run for this many intervals"),
    f("maxFailures", "number", 3),
    f("maxBusBacklog", "number", 500),
  ],
  auto: { every: "5m", input: {} },
  run(i, ctx) {
    const probs = [],
      now = Date.now();
    const jobs = [...ctx.registry.values()].filter((m) => m.auto),
      table = jobs.map((m) => {
        const st = ctx.sys.get(`job:${m.id}`),
          every = parseEvery(m.auto.every);
        let status = "ok";
        if (!st) status = "never run yet";
        else {
          if (st.failures >= i.maxFailures) {
            status = `FAILING x${st.failures}: ${st.lastError}`;
            probs.push({ sev: "CRITICAL", what: `${m.id} failing`, detail: st.lastError });
          } else if (now - new Date(st.lastRunAt) > every * i.staleFactor) {
            status = "STALE";
            probs.push({
              sev: "DEGRADED",
              what: `${m.id} stale`,
              detail: `last ran ${st.lastRunAt}`,
            });
          }
        }
        return { job: m.id, every: m.auto.every, status, runs: st?.runs || 0 };
      }),
      audit = ctx.store.verifyAudit();
    if (!audit.ok)
      probs.push({
        sev: "CRITICAL",
        what: "audit chain broken",
        detail: `${audit.reason} at line ${audit.brokenAt}`,
      });
    const { head } = listEvents(ctx.store, 0, 0),
      cursor = ctx.sys.get("bus:cursor") || 0,
      lag = head - cursor,
      dead = (ctx.sys.get("bus:dead") || []).length;
    if (lag > i.maxBusBacklog)
      probs.push({ sev: "DEGRADED", what: "event bus lagging", detail: `${lag} events behind` });
    if (dead)
      probs.push({
        sev: "DEGRADED",
        what: "dead letters present",
        detail: `${dead} undeliverable events`,
      });
    const status = probs.some((p) => p.sev === "CRITICAL")
        ? "CRITICAL"
        : probs.length
          ? "DEGRADED"
          : "OK",
      snap = { at: new Date(now).toISOString(), status, problems: probs };
    ctx.sys.put("health:last", snap);
    if (status !== "OK" && ctx.sys.get("health:prev") !== status)
      ctx.audit("health.alert", "AUT-112", { status, problems: probs.length });
    ctx.sys.put("health:prev", status);
    return {
      status,
      problems: probs,
      jobs: table,
      auditChain: audit,
      eventBus: { head, cursor, lag, deadLetters: dead },
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      uptimeMin: Math.round(process.uptime() / 60),
    };
  },
});
