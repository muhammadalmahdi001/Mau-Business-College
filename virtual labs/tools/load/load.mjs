// INT-181 (PRD-PRF-01): a small closed-loop load generator with no dependencies. `run()` keeps `concurrency` requests in flight for
// `durationMs` (or `requests` total) and reports throughput, latency percentiles and error rate. Scenarios live in run-local.mjs.
export const pct = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0;
export async function run({
  name,
  concurrency = 10,
  durationMs = 5000,
  requests = Infinity,
  task,
  warmup = 0,
}) {
  const lat = [],
    errors = new Map();
  let sent = 0,
    ok = 0,
    stop = false;
  const t0 = Date.now();
  setTimeout(() => {
    stop = true;
  }, durationMs).unref?.();
  const worker = async (id) => {
    while (!stop && sent < requests) {
      const n = sent++,
        s = process.hrtime.bigint();
      try {
        const r = await task(n, id);
        const ms = Number(process.hrtime.bigint() - s) / 1e6;
        if (r === true || r === undefined || (typeof r === "number" && r < 400)) {
          ok++;
          if (n >= warmup) lat.push(ms);
        } else errors.set(r, (errors.get(r) || 0) + 1);
      } catch (e) {
        const k = e.code || e.message.slice(0, 40);
        errors.set(k, (errors.get(k) || 0) + 1);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i)));
  const secs = (Date.now() - t0) / 1000,
    sorted = lat.sort((a, b) => a - b),
    total = ok + [...errors.values()].reduce((a, b) => a + b, 0);
  return {
    name,
    concurrency,
    seconds: +secs.toFixed(2),
    requests: total,
    ok,
    error_rate: total ? +(1 - ok / total).toFixed(4) : 0,
    errors: Object.fromEntries(errors),
    rps: +(total / secs).toFixed(1),
    p50_ms: +pct(sorted, 50).toFixed(1),
    p95_ms: +pct(sorted, 95).toFixed(1),
    p99_ms: +pct(sorted, 99).toFixed(1),
    max_ms: +(sorted.at(-1) || 0).toFixed(1),
  };
}
export function judge(result, budget) {
  const f = [];
  if (budget.max_error_rate !== undefined && result.error_rate > budget.max_error_rate)
    f.push(`error rate ${result.error_rate} > ${budget.max_error_rate}`);
  if (
    budget.p95_ms_per_concurrent_signin !== undefined &&
    result.p95_ms > budget.p95_ms_per_concurrent_signin * result.concurrency
  )
    f.push(
      `p95 ${result.p95_ms} ms > ${budget.p95_ms_per_concurrent_signin * result.concurrency} ms (${budget.p95_ms_per_concurrent_signin} ms x ${result.concurrency} simultaneous sign-ins)`,
    );
  if (budget.p95_ms !== undefined && result.p95_ms > budget.p95_ms)
    f.push(`p95 ${result.p95_ms} ms > ${budget.p95_ms} ms`);
  if (budget.min_rps !== undefined && result.rps < budget.min_rps)
    f.push(`throughput ${result.rps}/s < ${budget.min_rps}/s`);
  return f;
}
