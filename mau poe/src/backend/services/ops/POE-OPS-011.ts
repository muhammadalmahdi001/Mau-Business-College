import { defineService, needRt } from "../../core/service";
/** Integration error monitor: reads recorded integration outcomes (`integration.calls`), computes per-integration error rate, consecutive failures, latency percentiles, and the circuit state from AUTO-019 so operators see one table. */
export default defineService<
  { windowMinutes?: number },
  {
    integrations: Array<{
      name: string;
      calls: number;
      errors: number;
      errorRate: number;
      consecutiveFailures: number;
      p50Ms: number | null;
      p95Ms: number | null;
      lastError?: string;
      circuit?: string;
    }>;
  }
>(
  {
    code: "POE-OPS-011",
    name: "Monitor integration errors",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const since = new Date(ctx.now().getTime() - (i.windowMinutes ?? 60) * 60000).toISOString();
    const calls = rt.store
      .list<{ name: string; at: string; ok: boolean; ms: number; error?: string }>(
        "integration.calls",
        (c) => c.at >= since,
      )
      .map((x) => x.doc)
      .sort((a, b) => a.at.localeCompare(b.at));
    const names = [...new Set(calls.map((c) => c.name))].sort();
    const pct = (a: number[], p: number) =>
      a.length
        ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))]
        : null;
    return {
      integrations: names.map((n) => {
        const c = calls.filter((x) => x.name === n);
        const errs = c.filter((x) => !x.ok);
        let streak = 0;
        for (let k = c.length - 1; k >= 0 && !c[k].ok; k--) streak++;
        const circuit = rt.store.get<{ state: string }>("breaker", n)?.state;
        return {
          name: n,
          calls: c.length,
          errors: errs.length,
          errorRate: Math.round((errs.length / c.length) * 1000) / 1000,
          consecutiveFailures: streak,
          p50Ms: pct(
            c.map((x) => x.ms),
            0.5,
          ),
          p95Ms: pct(
            c.map((x) => x.ms),
            0.95,
          ),
          lastError: errs[errs.length - 1]?.error?.slice(0, 120),
          circuit,
        };
      }),
    };
  },
);
