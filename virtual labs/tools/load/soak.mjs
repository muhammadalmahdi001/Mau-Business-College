#!/usr/bin/env node
// INT-182 (PRD-PRF-05): soak harness. Runs steady mixed traffic against a real stack for --minutes (default 1; the production proof is 1440),
// samples the gateway process (this process: the gateway runs in-process) every few seconds: resident memory, heap, open file descriptors,
// event-loop delay, and fits a line through the second half of each series. FAIL if memory or descriptors keep climbing.
//   node tools/load/soak.mjs [--minutes 1] [--concurrency 10]
import { readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStack } from "../../tests/helpers/stack.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  a = process.argv.slice(2),
  val = (f, d) => {
    const i = a.indexOf(f);
    return i >= 0 ? +a[i + 1] : d;
  };
export const fds = () => {
  try {
    return readdirSync("/proc/self/fd").length;
  } catch {
    return -1;
  }
};
export const slope = (ys) => {
  const n = ys.length;
  if (n < 3) return 0;
  const mx = (n - 1) / 2,
    my = ys.reduce((p, q) => p + q, 0) / n;
  let num = 0,
    den = 0;
  ys.forEach((y, x) => {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  });
  return num / den;
};
export async function soak({ minutes = 1, concurrency = 10, sampleMs = 5000 } = {}) {
  const S = await startStack({ env: { MAU_LOGIN_RATE: "100000", MAU_API_RATE: "100000" } }),
    u = (await S.login("student@demo.test")).json,
    h = monitorEventLoopDelay();
  h.enable();
  const series = [],
    end = Date.now() + minutes * 60000;
  let reqs = 0,
    errs = 0,
    stop = false;
  const paths = [
    "/api/v1/integration/me",
    "/api/v1/integration/me/dashboard",
    "/api/v1/integration/results/mine",
    "/api/v1/vbl/health",
    "/api/v1/vtl/health",
    "/platform/",
  ];
  const workers = Array.from({ length: concurrency }, async (_, w) => {
    for (let i = w; !stop; i++) {
      try {
        const r = await fetch(S.base + paths[i % paths.length], {
          headers: { Authorization: `Bearer ${u.vbl.token}`, "X-VTL-Token": u.vtl.token },
          signal: AbortSignal.timeout(10000),
        });
        await r.arrayBuffer();
        r.status < 500 ? reqs++ : errs++;
      } catch {
        errs++;
      }
    }
  });
  const sampler = setInterval(() => {
    const m = process.memoryUsage();
    series.push({
      t: Math.round((Date.now() - (end - minutes * 60000)) / 1000),
      rss_mb: +(m.rss / 1048576).toFixed(1),
      heap_mb: +(m.heapUsed / 1048576).toFixed(1),
      fds: fds(),
      loop_p99_ms: +(h.percentile(99) / 1e6).toFixed(1),
    });
    h.reset();
  }, sampleMs);
  while (Date.now() < end) await new Promise((r) => setTimeout(r, 500));
  stop = true;
  await Promise.all(workers);
  clearInterval(sampler);
  await S.stop();
  const half = series.slice(Math.floor(series.length / 2)),
    perMin = (k) => +(slope(half.map((s) => s[k])) * (60000 / sampleMs)).toFixed(2);
  return {
    minutes,
    concurrency,
    requests: reqs,
    errors: errs,
    samples: series.length,
    rss_mb_per_min_second_half: perMin("rss_mb"),
    heap_mb_per_min_second_half: perMin("heap_mb"),
    fd_per_min_second_half: perMin("fds"),
    fds_start: series[0]?.fds,
    fds_end: series.at(-1)?.fds,
    rss_end_mb: series.at(-1)?.rss_mb,
    loop_p99_max_ms: Math.max(...series.map((s) => s.loop_p99_ms)),
    series,
  };
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const r = await soak({ minutes: val("--minutes", 1), concurrency: val("--concurrency", 10) }),
    problems = [];
  if (r.errors > r.requests * 0.01) problems.push(`${r.errors} errors`);
  if (r.fd_per_min_second_half > 1)
    problems.push(`file descriptors climbing ${r.fd_per_min_second_half}/min`);
  if (r.heap_mb_per_min_second_half > 8)
    problems.push(`heap climbing ${r.heap_mb_per_min_second_half} MB/min`);
  if (r.fds_end > r.fds_start + 40)
    problems.push(`descriptors grew from ${r.fds_start} to ${r.fds_end}`);
  mkdirSync(join(ROOT, "tests/results"), { recursive: true });
  writeFileSync(
    join(ROOT, "tests/results/soak-report.json"),
    JSON.stringify(
      {
        ...r,
        problems,
        note: `a ${r.minutes}-minute run on the build machine; the 24-hour soak (PRD-PRF-05) has not been executed`,
      },
      null,
      2,
    ),
  );
  console.log(
    `soak ${r.minutes} min: ${r.requests} requests, ${r.errors} errors; RSS ${r.rss_end_mb} MB (slope ${r.rss_mb_per_min_second_half} MB/min), heap slope ${r.heap_mb_per_min_second_half} MB/min, fds ${r.fds_start}->${r.fds_end} (slope ${r.fd_per_min_second_half}/min), event-loop p99 max ${r.loop_p99_max_ms} ms`,
  );
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(problems.length ? 1 : 0);
}
